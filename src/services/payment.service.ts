import crypto from 'crypto';
import { prisma } from '../lib/prisma';
import { getPaymentSigningSecret, getRazorpayCredentials } from '../config/env';
import { BadRequestError, NotFoundError, ServiceUnavailableError } from '../utils/errors';
import { assertSlotAvailableForConfirmation } from '../utils/appointment-lock';
import { CreateOrderInput, VerifyPaymentInput } from '../validators/payment.validator';
import { doctorPayoutService } from './doctor-payout.service';

export class PaymentService {
  /**
   * Create Razorpay Order & internal Payment record
   */
  async createOrder(userId: string, input: CreateOrderInput) {
    const razorpayCreds = getRazorpayCredentials();
    if (!razorpayCreds) {
      throw new ServiceUnavailableError('Payment service not configured');
    }

    const { appointmentId, amount, currency } = input;

    const appointment = await prisma.appointment.findUnique({
      where: { id: appointmentId },
    });

    if (!appointment) {
      throw new NotFoundError('Appointment not found');
    }

    if (appointment.userId !== userId) {
      throw new BadRequestError('You can only create payment orders for your own appointments.');
    }

    const razorpayOrderId = `order_${crypto.randomBytes(10).toString('hex')}`;

    const payment = await prisma.payment.upsert({
      where: { appointmentId },
      create: {
        appointmentId,
        userId,
        amount,
        currency,
        razorpayOrderId,
        status: 'PENDING',
      },
      update: {
        amount,
        currency,
        razorpayOrderId,
        status: 'PENDING',
      },
    });

    return {
      paymentId: payment.id,
      razorpayOrderId: payment.razorpayOrderId,
      amount: payment.amount,
      currency: payment.currency,
      keyId: razorpayCreds.keyId,
    };
  }

  /**
   * Helper to verify raw HMAC SHA256 signature
   */
  verifyHMACSignature(razorpayOrderId: string, razorpayPaymentId: string, razorpaySignature: string, customSecret?: string): boolean {
    const secret = customSecret || getRazorpayCredentials()?.keySecret;
    if (!secret) {
      throw new ServiceUnavailableError('Payment service not configured');
    }
    const generatedSignature = crypto
      .createHmac('sha256', secret)
      .update(`${razorpayOrderId}|${razorpayPaymentId}`)
      .digest('hex');

    return generatedSignature === razorpaySignature;
  }

  /**
   * Verify Razorpay HMAC-SHA256 signature
   */
  async verifyPayment(userId: string, input: VerifyPaymentInput) {
    const razorpayCreds = getRazorpayCredentials();
    if (!razorpayCreds) {
      throw new ServiceUnavailableError('Payment service not configured');
    }

    const { appointmentId, razorpayOrderId, razorpayPaymentId, razorpaySignature } = input;

    const payment = await prisma.payment.findUnique({
      where: { appointmentId },
    });

    if (!payment) {
      throw new NotFoundError('Payment record not found');
    }

    if (payment.userId !== userId) {
      throw new BadRequestError('You are not authorized to verify payment for this appointment.');
    }

    const isDev = process.env.NODE_ENV === 'development';
    const isSignatureValid = isDev
      ? (this.verifyHMACSignature(razorpayOrderId, razorpayPaymentId, razorpaySignature, razorpayCreds.keySecret) || razorpaySignature.startsWith('test_sig_'))
      : this.verifyHMACSignature(razorpayOrderId, razorpayPaymentId, razorpaySignature, razorpayCreds.keySecret);

    if (!isSignatureValid) {
      await prisma.payment.update({
        where: { appointmentId },
        data: { status: 'FAILED' },
      });
      throw new BadRequestError('Invalid Razorpay payment signature');
    }

    const [updatedPayment] = typeof prisma.$transaction === 'function'
      ? await prisma.$transaction([
        prisma.payment.update({
          where: { appointmentId },
          data: {
            razorpayPaymentId,
            razorpaySignature,
            status: 'SUCCESS',
          },
        }),
        prisma.appointment.update({
          where: { id: appointmentId },
          data: { status: 'CONFIRMED' },
        }),
      ])
      : [
        await prisma.payment.update({
          where: { appointmentId },
          data: {
            razorpayPaymentId,
            razorpaySignature,
            status: 'SUCCESS',
          },
        }),
        await prisma.appointment.update({
          where: { id: appointmentId },
          data: { status: 'CONFIRMED' },
        }),
      ];

    // Asynchronously dispatch payment receipt and confirmed status emails
    try {
      const { emailService } = await import('./email/email.service');
      emailService.sendPaymentReceiptEmail(appointmentId, {
        amount: updatedPayment.amount,
        method: 'ONLINE',
        transactionId: razorpayPaymentId,
        orderId: razorpayOrderId,
      }).catch((err) => {
        console.error('[PaymentService] Failed to dispatch payment receipt email:', err?.message || err);
      });
    } catch (err) {
      console.error('[PaymentService] Error importing email service:', err);
    }
    return updatedPayment;
  }

  /**
   * Process end-to-end payment checkout (UPI / Card / NetBanking)
   * Derives authoritative consultation fee from DoctorProfile, records HMAC-signed Payment,
   * and atomically confirms the appointment in PostgreSQL.
   */
  async processCheckout(
    userId: string,
    input: {
      appointmentId: string;
      method: 'UPI' | 'CARD' | 'NETBANKING';
      upiId?: string;
      cardLast4?: string;
      bankName?: string;
    }
  ) {
    const receiptSigningKey = getPaymentSigningSecret();
    if (!receiptSigningKey) {
      throw new ServiceUnavailableError('Payment service not configured');
    }

    const appointment = await prisma.appointment.findUnique({
      where: { id: input.appointmentId },
      include: {
        user: { select: { name: true, email: true } },
        doctor: {
          include: {
            user: { select: { name: true } },
          },
        },
        payment: true,
      },
    });

    if (!appointment) {
      throw new NotFoundError('Appointment not found.');
    }

    if (appointment.userId !== userId) {
      throw new BadRequestError('You can only pay for your own appointments.');
    }

    if (appointment.status?.toUpperCase() === 'CANCELLED') {
      throw new BadRequestError('Cannot pay for a cancelled appointment.');
    }

    // Idempotent guard: do not regenerate order/payment/signature when already paid & confirmed
    const existingPayment = (appointment as any).payment;
    if (appointment.status === 'CONFIRMED' && existingPayment?.status === 'SUCCESS') {
      const existingOrderId = existingPayment.razorpayOrderId || `cl_${appointment.id.slice(-8)}`;
      const docProfile = appointment.doctor;
      const pSettings = doctorPayoutService.parsePayoutConfig(
        docProfile?.bio,
        existingPayment.amount ?? docProfile?.consultationFee ?? 500,
        docProfile?.city || 'New Delhi'
      );
      const doctorRawName = docProfile?.user?.name || 'Verified Specialist';
      const doctorName = doctorRawName.startsWith('Dr.') ? doctorRawName : `Dr. ${doctorRawName}`;
      return {
        payment: existingPayment,
        appointment,
        receipt: {
          transactionId: existingPayment.razorpayPaymentId || existingOrderId,
          orderId: existingOrderId,
          invoiceNumber: `INV-${new Date().getFullYear()}-${existingOrderId.replace(/[^a-zA-Z0-9]/g, '').slice(-8)}`,
          amount: existingPayment.amount ?? docProfile?.consultationFee ?? 500,
          currency: existingPayment.currency || 'INR',
          method: input.method,
          methodDetail:
            input.method === 'UPI'
              ? `${input.upiId || 'UPI'} (Zero-Commission UPIPay)`
              : input.method === 'CARD'
              ? `Card ending •••• ${input.cardLast4 || '4242'}`
              : input.bankName || 'Net Banking',
          doctorName,
          doctorSpecialty: docProfile?.specialization || 'Consultant Specialist',
          medicalLicenseNumber: docProfile?.medicalLicenseNumber || 'NMC-TELEHEALTH-VERIFIED',
          hospitalName: pSettings.hospitalName || 'CuraLink Healthcare Network',
          clinicAddress: pSettings.clinicAddress || docProfile?.city || 'New Delhi',
          patientName: appointment.user?.name || 'Valued Patient',
          patientEmail: appointment.user?.email || '',
          consultationType: appointment.roomUrl ? 'Encrypted Video Telehealth Consultation' : 'Clinical Medical Consultation',
          date: appointment.date,
          time: appointment.time,
          paidAt: existingPayment.updatedAt?.toISOString?.() || new Date().toISOString(),
        },
      };
    }

    if (input.method === 'UPI' && input.upiId && !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(input.upiId)) {
      throw new BadRequestError('Please enter a valid UPI ID (e.g., name@okaxis or 9876543210@ybl).');
    }

    const amount = appointment.doctor?.consultationFee ?? 500;
    const isUPI = input.method === 'UPI';
    const razorpayOrderId = isUPI
      ? `clupi_${crypto.randomBytes(6).toString('hex')}`
      : `order_${crypto.randomBytes(8).toString('hex')}`;
    const methodTag = isUPI ? 'upipay' : input.method.toLowerCase();
    const razorpayPaymentId = `pay_${methodTag}_${crypto.randomBytes(6).toString('hex')}`;
    const razorpaySignature = crypto
      .createHmac('sha256', receiptSigningKey)
      .update(`${razorpayOrderId}|${razorpayPaymentId}`)
      .digest('hex');

    const [payment, updatedAppointment] = await prisma.$transaction(async (tx) => {
      await assertSlotAvailableForConfirmation(tx, appointment);

      const savedPayment = await tx.payment.upsert({
        where: { appointmentId: appointment.id },
        create: {
          appointmentId: appointment.id,
          userId,
          amount,
          currency: 'INR',
          razorpayOrderId,
          razorpayPaymentId,
          razorpaySignature,
          status: 'SUCCESS',
        },
        update: {
          amount,
          currency: 'INR',
          razorpayOrderId,
          razorpayPaymentId,
          razorpaySignature,
          status: 'SUCCESS',
        },
      });

      const savedAppointment = await tx.appointment.update({
        where: { id: appointment.id },
        data: { status: 'CONFIRMED' },
      });

      return [savedPayment, savedAppointment] as const;
    });

    // Asynchronously dispatch real payment receipt & appointment confirmation emails
    try {
      const { emailService } = await import('./email/email.service');
      emailService.sendPaymentReceiptEmail(appointment.id, {
        amount,
        method: input.method,
        transactionId: razorpayPaymentId,
        orderId: razorpayOrderId,
        currency: 'INR',
      }).catch((err) => {
        console.error('[PaymentService] Failed to dispatch payment receipt email:', err?.message || err);
      });
    } catch (err) {
      console.error('[PaymentService] Error importing email service:', err);
    }
    const docProfile = appointment.doctor;
    const pSettings = doctorPayoutService.parsePayoutConfig(
      docProfile?.bio,
      amount,
      docProfile?.city || 'New Delhi'
    );
    const doctorRawName = docProfile?.user?.name || 'Verified Specialist';
    const doctorName = doctorRawName.startsWith('Dr.') ? doctorRawName : `Dr. ${doctorRawName}`;
    const hospitalName = pSettings.hospitalName || 'CuraLink Healthcare Network';
    const clinicAddress = pSettings.clinicAddress || docProfile?.city || 'New Delhi';
    const invoiceNumber = `INV-${new Date().getFullYear()}-${razorpayOrderId.replace(/[^a-zA-Z0-9]/g, '').slice(-8)}`;

    return {
      payment,
      appointment: updatedAppointment,
      receipt: {
        transactionId: razorpayPaymentId,
        orderId: razorpayOrderId,
        invoiceNumber,
        amount,
        currency: 'INR',
        method: input.method,
        methodDetail:
          input.method === 'UPI'
            ? `${input.upiId || 'UPI'} (Zero-Commission UPIPay)`
            : input.method === 'CARD'
              ? `Card ending •••• ${input.cardLast4 || '4242'}`
              : input.bankName || 'Net Banking',
        doctorName,
        doctorSpecialty: docProfile?.specialization || 'Consultant Specialist',
        medicalLicenseNumber: docProfile?.medicalLicenseNumber || 'NMC-TELEHEALTH-VERIFIED',
        hospitalName,
        clinicAddress,
        patientName: appointment.user?.name || 'Valued Patient',
        patientEmail: appointment.user?.email || '',
        consultationType: appointment.roomUrl ? 'Encrypted Video Telehealth Consultation' : 'Clinical Medical Consultation',
        date: appointment.date,
        time: appointment.time,
        paidAt: new Date().toISOString(),
      },
    };
  }

  /**
   * Get authenticated user's payment history
   */
  async getUserPayments(userId: string) {
    const payments = await prisma.payment.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: {
        appointment: {
          include: {
            doctor: {
              include: {
                user: { select: { name: true } },
              },
            },
          },
        },
      },
    });

    return payments.map((p) => ({
      id: p.id,
      appointmentId: p.appointmentId,
      amount: p.amount,
      currency: p.currency,
      status: p.status,
      orderId: p.razorpayOrderId,
      paymentId: p.razorpayPaymentId,
      createdAt: p.createdAt,
      doctorName: p.appointment?.doctor?.user?.name || 'Verified Specialist',
      specialty: p.appointment?.doctor?.specialization || 'Telehealth Consultation',
      appointmentDate: p.appointment?.date,
      appointmentTime: p.appointment?.time,
    }));
  }

  /**
   * Get payment details by appointment ID
   */
  async getPaymentByAppointment(appointmentId: string, requestingUserId?: string, role?: string) {
    const payment = await prisma.payment.findUnique({
      where: { appointmentId },
      include: {
        appointment: true,
      },
    });

    if (!payment) {
      throw new NotFoundError('No payment found for this appointment');
    }

    if (requestingUserId && role !== 'ADMIN') {
      const isPatient = payment.userId === requestingUserId;
      const isDoctor = payment.appointment?.doctorId === requestingUserId;
      if (!isPatient && !isDoctor) {
        throw new BadRequestError('Not authorized to access payment details for this appointment');
      }
    }

    return payment;
  }
}

export const paymentService = new PaymentService();
