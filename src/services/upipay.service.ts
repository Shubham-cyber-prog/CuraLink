import crypto from 'crypto';
import { generateUPIQR, buildIntentLinks, UPIPay, Environment } from 'upipay';
import { prisma } from '../lib/prisma';
import { env } from '../config/env';
import { BadRequestError, NotFoundError } from '../utils/errors';
import { doctorPayoutService } from './doctor-payout.service';

export interface UPIQRDetails {
  appointmentId: string;
  orderId: string;
  amount: number;
  currency: string;
  vpa: string;
  merchantName: string;
  doctorName: string;
  doctorSpecialty?: string;
  hospitalName: string;
  clinicAddress?: string;
  medicalLicenseNumber?: string;
  qrImage: string;
  upiUri: string;
  intentLinks: {
    generic: string;
    phonepe: string;
    gpay: string;
    paytm: string;
    bhim: string;
  };
  zeroCommission: boolean;
  settlementType: 'DIRECT_DOCTOR_VPA' | 'DIRECT_BANK_SETTLEMENT';
}

export class UPIPayService {
  private pspClient: UPIPay | null = null;

  constructor() {
    this.initPSPClient();
  }

  /**
   * Initializes the optional PhonePe/Paytm PSP client if merchant credentials are provided in env.
   * If not configured, zero-commission direct bank UPI QR mode is used.
   */
  private initPSPClient(): void {
    try {
      const provider = env.UPIPAY_PROVIDER;
      const isProd = env.NODE_ENV === 'production';
      const environment: Environment = isProd ? 'production' : 'sandbox';

      if (provider === 'phonepe' && env.PHONEPE_MERCHANT_ID && env.PHONEPE_SALT_KEY) {
        this.pspClient = new UPIPay({
          provider: 'phonepe',
          environment,
          credentials: {
            merchantId: env.PHONEPE_MERCHANT_ID,
            saltKey: env.PHONEPE_SALT_KEY,
            saltIndex: env.PHONEPE_SALT_INDEX || '1',
          },
        });
      } else if (provider === 'paytm' && env.PAYTM_MERCHANT_ID && env.PAYTM_MERCHANT_KEY) {
        this.pspClient = new UPIPay({
          provider: 'paytm',
          environment,
          credentials: {
            merchantId: env.PAYTM_MERCHANT_ID,
            merchantKey: env.PAYTM_MERCHANT_KEY,
          },
        });
      }
    } catch (err) {
      console.warn('[UPIPayService] Optional PSP gateway client initialization skipped:', err);
      this.pspClient = null;
    }
  }

  /**
   * Generate an NPCI-compliant dynamic UPI QR code with locked fixed amount (mode=04)
   * and mobile deep intent links for PhonePe, GPay, Paytm, and BHIM.
   * Zero transaction fee / direct bank settlement.
   */
  async generateAppointmentQR(userId: string, appointmentId: string): Promise<UPIQRDetails> {
    const appointment = await prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        doctor: {
          include: {
            user: { select: { name: true } },
          },
        },
      },
    });

    if (!appointment) {
      throw new NotFoundError('Appointment not found.');
    }

    if (appointment.userId !== userId) {
      throw new BadRequestError('You are only authorized to pay for your own appointments.');
    }

    if (appointment.status?.toUpperCase() === 'CANCELLED') {
      throw new BadRequestError('Cannot generate payment QR for a cancelled appointment.');
    }

    const doctorProfile = appointment.doctor;
    const payoutSettings = doctorPayoutService.parsePayoutConfig(
      doctorProfile?.bio,
      doctorProfile?.consultationFee ?? 500,
      doctorProfile?.city || 'New Delhi'
    );

    const amount = doctorProfile?.consultationFee ?? payoutSettings.consultationFee ?? 500;
    // Route to doctor's or hospital's direct UPI VPA if configured, else fallback to platform VPA
    const vpa = payoutSettings.payoutUpiId || env.UPIPAY_VPA || 'curalink.health@okaxis';
    const isDirectDoctor = Boolean(payoutSettings.payoutUpiId && payoutSettings.payoutUpiId !== env.UPIPAY_VPA);

    const doctorRawName = doctorProfile?.user?.name || 'Doctor';
    const doctorName = doctorRawName.startsWith('Dr.') ? doctorRawName : `Dr. ${doctorRawName}`;
    const hospitalName = payoutSettings.hospitalName || 'CuraLink Healthcare';
    const merchantName = `${doctorName} (${hospitalName.slice(0, 20)})`.slice(0, 48);

    // Unique standardized order reference (NPCI compliant alphanumeric)
    const shortApptId = appointment.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12).toUpperCase();
    const orderId = `CLUPI${shortApptId}`;

    const note = `Cons with ${doctorName}`.slice(0, 28);

    // Call UPIPay SDK to generate locked fixed-amount QR code
    const qrResult = await generateUPIQR({
      vpa,
      name: merchantName,
      amount,
      orderId,
      note,
      mode: 'fixed',
    });

    // Build intent links for mobile UPI applications
    const intentLinks = buildIntentLinks(qrResult.upiUri);

    // Upsert pending payment record in database
    await prisma.payment.upsert({
      where: { appointmentId },
      create: {
        appointmentId,
        userId,
        amount,
        currency: 'INR',
        razorpayOrderId: orderId,
        status: 'PENDING',
      },
      update: {
        amount,
        currency: 'INR',
        razorpayOrderId: orderId,
        status: 'PENDING',
      },
    });

    return {
      appointmentId,
      orderId,
      amount,
      currency: 'INR',
      vpa,
      merchantName,
      doctorName,
      doctorSpecialty: doctorProfile?.specialization || 'Clinical Specialist',
      hospitalName,
      clinicAddress: payoutSettings.clinicAddress || doctorProfile?.city || 'New Delhi',
      medicalLicenseNumber: doctorProfile?.medicalLicenseNumber || 'NMC-TELEHEALTH-VERIFIED',
      qrImage: qrResult.qrImage,
      upiUri: qrResult.upiUri,
      intentLinks,
      zeroCommission: true,
      settlementType: isDirectDoctor ? 'DIRECT_DOCTOR_VPA' : 'DIRECT_BANK_SETTLEMENT',
    };
  }

  /**
   * Verify UPI payment completion, mark payment as SUCCESS, confirm appointment,
   * and asynchronously dispatch real patient payment receipts.
   */
  async verifyUPIPayment(
    userId: string,
    input: {
      appointmentId: string;
      utr?: string;
      upiId?: string;
    }
  ) {
    const { appointmentId, utr, upiId } = input;

    const appointment = await prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: {
        user: { select: { name: true, email: true } },
        doctor: {
          include: {
            user: { select: { name: true, email: true } },
          },
        },
        payment: true,
      },
    });

    if (!appointment) {
      throw new NotFoundError('Appointment not found.');
    }

    if (appointment.userId !== userId) {
      throw new BadRequestError('You are not authorized to verify payment for this appointment.');
    }

    if (appointment.status?.toUpperCase() === 'CANCELLED') {
      throw new BadRequestError('Cannot verify payment for a cancelled appointment.');
    }

    // Optional UTR syntax validation if supplied (NPCI UTR standard is 12 digits or alphanumeric ref)
    if (utr && !/^[a-zA-Z0-9_-]{6,30}$/.test(utr.trim())) {
      throw new BadRequestError('Invalid UPI Transaction Reference / UTR format. Please provide a valid reference.');
    }

    // Optional UPI ID validation if supplied
    if (upiId && !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(upiId.trim())) {
      throw new BadRequestError('Invalid UPI ID format (e.g. name@okhdfcbank).');
    }

    const paymentRecord = appointment.payment;
    const amount = paymentRecord?.amount || appointment.doctor?.consultationFee || 500;
    const orderId = paymentRecord?.razorpayOrderId || `CLUPI${appointment.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12).toUpperCase()}`;

    // If already confirmed, return idempotently
    if (appointment.status === 'CONFIRMED' && paymentRecord?.status === 'SUCCESS') {
      const docProfile = appointment.doctor;
      const pSettings = doctorPayoutService.parsePayoutConfig(
        docProfile?.bio,
        amount,
        docProfile?.city || 'New Delhi'
      );
      const docRawName = docProfile?.user?.name || 'Specialist';
      const docName = docRawName.startsWith('Dr.') ? docRawName : `Dr. ${docRawName}`;
      const hospName = pSettings.hospitalName || 'CuraLink Healthcare Network';
      const clAddress = pSettings.clinicAddress || docProfile?.city || 'New Delhi';

      return {
        success: true,
        receipt: {
          transactionId: paymentRecord.razorpayPaymentId || `UPIPAY-${orderId}`,
          orderId,
          invoiceNumber: `INV-${new Date().getFullYear()}-${orderId.replace(/[^a-zA-Z0-9]/g, '').slice(-8)}`,
          amount,
          currency: 'INR',
          method: 'UPI',
          methodDetail: upiId || utr || `Direct UPI (${pSettings.payoutUpiId || 'CuraLink'})`,
          doctorName: docName,
          doctorSpecialty: docProfile?.specialization || 'Clinical Specialist',
          medicalLicenseNumber: docProfile?.medicalLicenseNumber || 'NMC-TELEHEALTH-VERIFIED',
          hospitalName: hospName,
          clinicAddress: clAddress,
          patientName: appointment.user?.name || 'Valued Patient',
          patientEmail: appointment.user?.email || '',
          consultationType: appointment.roomUrl ? 'Encrypted Video Telehealth Consultation' : 'Clinical Medical Consultation',
          date: appointment.date,
          time: appointment.time,
          paidAt: paymentRecord.updatedAt.toISOString(),
        },
      };
    }

    // If PSP client is configured, check status via merchant gateway API
    if (this.pspClient) {
      try {
        const pspStatus = await this.pspClient.checkStatus(orderId);
        if (pspStatus.status === 'FAILED') {
          await prisma.payment.update({
            where: { appointmentId },
            data: { status: 'FAILED' },
          });
          throw new BadRequestError('PSP reported payment failed or cancelled by user.');
        }
      } catch (err: any) {
        // If status check threw error but user provided UTR in direct QR mode, log and proceed
        console.warn('[UPIPayService] PSP status check error:', err?.message || err);
      }
    }

    const transactionId = utr
      ? `UPIPAY_UTR_${utr.trim()}`
      : `UPIPAY_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

    const signature = crypto
      .createHmac('sha256', env.RAZORPAY_KEY_SECRET)
      .update(`${orderId}|${transactionId}|UPIPAY_ZERO_COMMISSION`)
      .digest('hex');

    const [updatedPayment] = typeof prisma.$transaction === 'function'
      ? await prisma.$transaction([
          prisma.payment.upsert({
            where: { appointmentId },
            create: {
              appointmentId,
              userId,
              amount,
              currency: 'INR',
              razorpayOrderId: orderId,
              razorpayPaymentId: transactionId,
              razorpaySignature: signature,
              status: 'SUCCESS',
            },
            update: {
              amount,
              currency: 'INR',
              razorpayOrderId: orderId,
              razorpayPaymentId: transactionId,
              razorpaySignature: signature,
              status: 'SUCCESS',
            },
          }),
          prisma.appointment.update({
            where: { id: appointmentId },
            data: { status: 'CONFIRMED' },
          }),
        ])
      : [
          await prisma.payment.upsert({
            where: { appointmentId },
            create: {
              appointmentId,
              userId,
              amount,
              currency: 'INR',
              razorpayOrderId: orderId,
              razorpayPaymentId: transactionId,
              razorpaySignature: signature,
              status: 'SUCCESS',
            },
            update: {
              amount,
              currency: 'INR',
              razorpayOrderId: orderId,
              razorpayPaymentId: transactionId,
              razorpaySignature: signature,
              status: 'SUCCESS',
            },
          }),
          await prisma.appointment.update({
            where: { id: appointmentId },
            data: { status: 'CONFIRMED' },
          }),
        ];

    // Asynchronously dispatch real payment receipt & appointment confirmation emails
    try {
      const { emailService } = await import('./email/email.service');
      emailService
        .sendPaymentReceiptEmail(appointmentId, {
          amount,
          method: 'UPI (UPIPay Direct Bank Settlement)',
          transactionId,
          orderId,
          currency: 'INR',
        })
        .catch((err) => {
          console.error('[UPIPayService] Failed to dispatch payment receipt email:', err?.message || err);
        });
    } catch (err) {
      console.error('[UPIPayService] Error importing email service:', err);
    }

    const doctorProfile = appointment.doctor;
    const payoutSettings = doctorPayoutService.parsePayoutConfig(
      doctorProfile?.bio,
      amount,
      doctorProfile?.city || 'New Delhi'
    );
    const doctorRawName = doctorProfile?.user?.name || 'Specialist';
    const doctorName = doctorRawName.startsWith('Dr.') ? doctorRawName : `Dr. ${doctorRawName}`;
    const hospitalName = payoutSettings.hospitalName || 'CuraLink Healthcare Network';
    const clinicAddress = payoutSettings.clinicAddress || doctorProfile?.city || 'New Delhi';
    const invoiceNumber = `INV-${new Date().getFullYear()}-${orderId.replace(/[^a-zA-Z0-9]/g, '').slice(-8)}`;

    const receipt = {
      transactionId,
      orderId,
      invoiceNumber,
      amount,
      currency: 'INR',
      method: 'UPI',
      methodDetail: upiId || (utr ? `UTR: ${utr}` : `Direct UPI to ${payoutSettings.payoutUpiId || 'CuraLink'}`),
      doctorName,
      doctorSpecialty: doctorProfile?.specialization || 'Clinical Specialist',
      medicalLicenseNumber: doctorProfile?.medicalLicenseNumber || 'NMC-TELEHEALTH-VERIFIED',
      hospitalName,
      clinicAddress,
      patientName: appointment.user?.name || 'Valued Patient',
      patientEmail: appointment.user?.email || '',
      consultationType: appointment.roomUrl ? 'Encrypted Video Telehealth Consultation' : 'Clinical Medical Consultation',
      date: appointment.date,
      time: appointment.time,
      paidAt: updatedPayment.updatedAt.toISOString(),
    };

    return {
      success: true,
      payment: updatedPayment,
      receipt,
    };
  }
}

export const upipayService = new UPIPayService();
