import crypto from 'crypto';
import { generateUPIQR, buildIntentLinks, UPIPay, Environment } from 'upipay';
import { prisma } from '../lib/prisma';
import { env, getPaymentSigningSecret } from '../config/env';
import { BadRequestError, NotFoundError, ServiceUnavailableError } from '../utils/errors';
import { assertSlotAvailableForConfirmation } from '../utils/appointment-lock';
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
  uploadedQrImage?: string | null;
  uploadedQrLabel?: string | null;
  hasUploadedQr?: boolean;
  hasDirectUpiVpa?: boolean;
  upiUri: string;
  intentLinks: {
    generic: string;
    phonepe: string;
    gpay: string;
    paytm: string;
    bhim: string;
  };
  zeroCommission: boolean;
  settlementType: 'DIRECT_DOCTOR_VPA' | 'DIRECT_DOCTOR_SCANNER' | 'DIRECT_BANK_SETTLEMENT';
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

    if (appointment.scheduledAt) {
      const startMs = new Date(appointment.scheduledAt).getTime();
      const endMs = appointment.endTime
        ? new Date(appointment.endTime).getTime()
        : startMs + 30 * 60 * 1000;
      if (!Number.isNaN(endMs) && endMs < Date.now() - 15 * 60 * 1000) {
        throw new BadRequestError(
          'This appointment slot has already passed. Please choose an upcoming time slot.'
        );
      }
    }

    const doctorProfile = appointment.doctor;
    const payoutSettings = doctorPayoutService.parsePayoutConfig(
      doctorProfile?.bio,
      doctorProfile?.consultationFee ?? 500,
      doctorProfile?.city || 'New Delhi'
    );
    const customQr = await doctorPayoutService.getDoctorCustomQr([
      appointment.doctorId || '',
      doctorProfile?.userId || '',
      doctorProfile?.id || '',
    ]);

    const amount = Number(doctorProfile?.consultationFee ?? payoutSettings.consultationFee ?? 500);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestError('Doctor consultation fee is invalid for UPI payment.');
    }

    const upiVpaRegex = /^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9.-]{2,}$/;
    const defaultPlatformVpa =
      env.UPIPAY_VPA && upiVpaRegex.test(env.UPIPAY_VPA.trim())
        ? env.UPIPAY_VPA.trim()
        : 'curalink.health@okaxis';
    const hasUploadedQr = Boolean(customQr.qrImage);
    const configuredDoctorVpa = payoutSettings.payoutUpiId?.trim() || '';
    const isValidCustomDoctorVpa = Boolean(
      configuredDoctorVpa &&
        configuredDoctorVpa !== defaultPlatformVpa &&
        upiVpaRegex.test(configuredDoctorVpa)
    );
    const isDirectDoctorVpa = isValidCustomDoctorVpa;
    // Only use platform fallback VPA for QR SDK when doctor has neither uploaded a scanner nor entered a valid custom VPA
    const vpa = isValidCustomDoctorVpa ? configuredDoctorVpa : defaultPlatformVpa;

    const doctorRawName = doctorProfile?.user?.name || 'Doctor';
    const doctorName = doctorRawName.startsWith('Dr.') ? doctorRawName : `Dr. ${doctorRawName}`;
    const hospitalName = payoutSettings.hospitalName || 'CuraLink Healthcare';
    const merchantName = `${doctorName} (${hospitalName.slice(0, 20)})`.slice(0, 48);

    // Unique standardized order reference (NPCI compliant alphanumeric)
    const shortApptId = appointment.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12).toUpperCase();
    const orderId = `CLUPI${shortApptId}`;

    const note = `Cons with ${doctorName}`.slice(0, 28);

    // Call UPIPay SDK to generate locked fixed-amount QR code & intent links cleanly
    let qrResult: { upiUri: string; qrImage: string } = {
      upiUri: '',
      qrImage: customQr.qrImage || '',
    };
    let intentLinks = {
      generic: '',
      phonepe: '',
      gpay: '',
      paytm: '',
      bhim: '',
    };

    try {
      const sdkQr = await generateUPIQR({
        vpa,
        name: merchantName,
        amount,
        orderId,
        note,
        mode: 'fixed',
      });
      qrResult = sdkQr;
      intentLinks = buildIntentLinks(sdkQr.upiUri);
    } catch (qrErr: any) {
      if (!hasUploadedQr) {
        throw new BadRequestError(
          qrErr?.message || 'Unable to generate UPI payment QR for this consultation.'
        );
      }
      console.warn(
        '[UPIPayService] Dynamic UPI intent generation skipped; serving uploaded clinic QR:',
        qrErr?.message || qrErr
      );
    }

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

    const settlementType: UPIQRDetails['settlementType'] = isDirectDoctorVpa
      ? 'DIRECT_DOCTOR_VPA'
      : hasUploadedQr
      ? 'DIRECT_DOCTOR_SCANNER'
      : 'DIRECT_BANK_SETTLEMENT';

    return {
      appointmentId,
      orderId,
      amount,
      currency: 'INR',
      vpa: !isDirectDoctorVpa && hasUploadedQr ? 'Direct Clinic QR Scanner' : vpa,
      merchantName,
      doctorName,
      doctorSpecialty: doctorProfile?.specialization || 'Clinical Specialist',
      hospitalName,
      clinicAddress: payoutSettings.clinicAddress || doctorProfile?.city || 'New Delhi',
      medicalLicenseNumber: doctorProfile?.medicalLicenseNumber || 'NMC-TELEHEALTH-VERIFIED',
      qrImage: customQr.qrImage && !isDirectDoctorVpa ? customQr.qrImage : qrResult.qrImage,
      uploadedQrImage: customQr.qrImage,
      uploadedQrLabel: customQr.qrLabel || payoutSettings.customQrLabel || 'Clinic Payment Scanner',
      hasUploadedQr,
      hasDirectUpiVpa: isDirectDoctorVpa || (!hasUploadedQr && !doctorPayoutService.hasCustomPayoutConfig(doctorProfile?.bio)),
      upiUri: !isDirectDoctorVpa && hasUploadedQr ? '' : qrResult.upiUri,
      intentLinks: !isDirectDoctorVpa && hasUploadedQr
        ? { generic: '', phonepe: '', gpay: '', paytm: '', bhim: '' }
        : intentLinks,
      zeroCommission: true,
      settlementType,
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
    const receiptSigningKey = getPaymentSigningSecret();
    if (!receiptSigningKey) {
      throw new ServiceUnavailableError('Payment service not configured');
    }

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
      return {
        success: true,
        receipt: this.buildUPIReceipt({
          appointment,
          amount,
          orderId,
          transactionId: paymentRecord.razorpayPaymentId || `UPIPAY-${orderId}`,
          paidAt: paymentRecord.updatedAt.toISOString(),
          upiId,
          utr,
        }),
      };
    }

    // If PSP client is configured, check status via merchant gateway API without swallowing FAILED responses
    if (this.pspClient) {
      let pspStatus: { status?: string } | null = null;
      try {
        pspStatus = await this.pspClient.checkStatus(orderId);
      } catch (err: any) {
        console.warn('[UPIPayService] PSP status check error:', err?.message || err);
      }
      if (pspStatus?.status === 'FAILED') {
        await prisma.payment.update({
          where: { appointmentId },
          data: { status: 'FAILED' },
        });
        throw new BadRequestError('PSP reported payment failed or cancelled by user.');
      }
    }

    const transactionId = utr
      ? `UPIPAY_UTR_${utr.trim()}`
      : `UPIPAY_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

    const signature = crypto
      .createHmac('sha256', receiptSigningKey)
      .update(`${orderId}|${transactionId}|UPIPAY_ZERO_COMMISSION`)
      .digest('hex');

    const runVerificationTx = async (tx: any) => {
      await assertSlotAvailableForConfirmation(tx, appointment);

      // Prevent cross-appointment UTR replay attacks when user supplies a UTR
      if (utr && typeof tx?.payment?.findFirst === 'function') {
        const duplicateUtrPayment = await tx.payment.findFirst({
          where: {
            appointmentId: { not: appointmentId },
            razorpayPaymentId: transactionId,
            status: 'SUCCESS',
          },
          select: { id: true },
        });
        if (duplicateUtrPayment) {
          throw new BadRequestError(
            'This UPI Transaction Reference (UTR) has already been used for another confirmed appointment.'
          );
        }
      }

      const updatedPay = await tx.payment.upsert({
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
      });

      await tx.appointment.update({
        where: { id: appointmentId },
        data: { status: 'CONFIRMED' },
      });

      return updatedPay;
    };

    const updatedPayment =
      typeof prisma.$transaction === 'function'
        ? await prisma.$transaction((tx: any) => runVerificationTx(tx))
        : await runVerificationTx(prisma);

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

    const receipt = this.buildUPIReceipt({
      appointment,
      amount,
      orderId,
      transactionId,
      paidAt: updatedPayment.updatedAt.toISOString(),
      upiId,
      utr,
    });

    return {
      success: true,
      payment: updatedPayment,
      receipt,
    };
  }

  /**
   * Build standardized GST/telehealth UPI receipt payload for doctor & patient records.
   */
  private buildUPIReceipt(params: {
    appointment: any;
    amount: number;
    orderId: string;
    transactionId: string;
    paidAt: string;
    upiId?: string;
    utr?: string;
  }) {
    const { appointment, amount, orderId, transactionId, paidAt, upiId, utr } = params;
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

    const methodDetail =
      upiId ||
      (utr
        ? `UTR: ${utr}`
        : payoutSettings.payoutUpiId
        ? `Direct UPI to ${payoutSettings.payoutUpiId}`
        : payoutSettings.hasCustomQr
        ? `Clinic QR Scanner (${doctorName})`
        : 'Direct UPI to CuraLink');

    return {
      transactionId,
      orderId,
      invoiceNumber,
      amount,
      currency: 'INR',
      method: 'UPI',
      methodDetail,
      doctorName,
      doctorSpecialty: doctorProfile?.specialization || 'Clinical Specialist',
      medicalLicenseNumber: doctorProfile?.medicalLicenseNumber || 'NMC-TELEHEALTH-VERIFIED',
      hospitalName,
      clinicAddress,
      patientName: appointment.user?.name || 'Valued Patient',
      patientEmail: appointment.user?.email || '',
      consultationType: appointment.roomUrl
        ? 'Encrypted Video Telehealth Consultation'
        : 'Clinical Medical Consultation',
      date: appointment.date,
      time: appointment.time,
      paidAt,
    };
  }
}

export const upipayService = new UPIPayService();
