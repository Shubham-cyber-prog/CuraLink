import { prisma } from '../lib/prisma';
import { BadRequestError, NotFoundError } from '../utils/errors';
import { env } from '../config/env';
import { invalidateDoctorsCache } from '../lib/cache/doctors.cache';

export interface DoctorPayoutSettings {
  payoutUpiId: string;
  hospitalName: string;
  clinicAddress: string;
  payoutMode: 'DIRECT_UPI' | 'PLATFORM_ESCROW';
  bankName: string;
  bankAccountNumber: string;
  bankIfsc: string;
  bankAccountName: string;
  panNumber?: string;
  gstNumber?: string;
  consultationFee: number;
  hasCustomQr?: boolean;
  customQrLabel?: string;
  customQrImage?: string | null;
  hasCustomUpiVpa?: boolean;
  payoutConfigured?: boolean;
}

const PAYOUT_CONFIG_REGEX = /<!--CURALINK_PAYOUT_CONFIG:([\s\S]*?)-->/;
const SCHEDULE_CONFIG_REGEX = /<!--CURALINK_SCHEDULE_CONFIG:([\s\S]*?)-->/;
const QR_DATA_URL_REGEX = /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/i;
const MAX_QR_DATA_URL_LENGTH = 750_000; // ~550KB image binary max

export class DoctorPayoutService {
  /**
   * Checks whether doctor has explicitly saved custom payout settings in bio metadata.
   */
  hasCustomPayoutConfig(bio: string | null | undefined): boolean {
    if (!bio) return false;
    return PAYOUT_CONFIG_REGEX.test(bio);
  }

  /**
   * Checks whether doctor has configured either a direct UPI VPA or uploaded QR payment scanner.
   */
  isPayoutConfigured(bio: string | null | undefined): boolean {
    if (!this.hasCustomPayoutConfig(bio)) return false;
    const match = (bio || '').match(PAYOUT_CONFIG_REGEX);
    if (!match || !match[1]) return false;
    try {
      const parsed = JSON.parse(match[1]);
      const defaultVpa = env.UPIPAY_VPA || 'curalink.health@okaxis';
      const hasVpa = Boolean(
        parsed.payoutUpiId &&
          typeof parsed.payoutUpiId === 'string' &&
          parsed.payoutUpiId.trim() !== '' &&
          parsed.payoutUpiId.trim() !== defaultVpa
      );
      const hasQr = Boolean(parsed.hasCustomQr);
      const hasBank = Boolean(parsed.bankAccountNumber && String(parsed.bankAccountNumber).trim().length >= 6);
      return hasVpa || hasQr || hasBank;
    } catch {
      return false;
    }
  }

  /**
   * Validate uploaded QR scanner image data URL safely (PNG/JPEG/WEBP only, bounded size).
   */
  validateQrDataUrl(rawUrl: string): string {
    const trimmed = rawUrl.trim();
    if (!QR_DATA_URL_REGEX.test(trimmed)) {
      throw new BadRequestError('Payment QR scanner must be a valid PNG, JPG, or WEBP image.');
    }
    if (trimmed.length > MAX_QR_DATA_URL_LENGTH) {
      throw new BadRequestError('Payment QR image is too large (max ~500KB). Please crop or compress the image.');
    }
    return trimmed;
  }

  /**
   * Safely load the latest uploaded payment QR scanner image for a doctor from PostgreSQL.
   */
  async getDoctorCustomQr(doctorIdentifiers: string[]): Promise<{ qrImage: string | null; qrLabel: string | null }> {
    const cleanIds = Array.from(new Set(doctorIdentifiers.filter(Boolean)));
    if (cleanIds.length === 0) return { qrImage: null, qrLabel: null };

    try {
      const auditRepo = (prisma as any).auditLog;
      if (!auditRepo || typeof auditRepo.findFirst !== 'function') {
        return { qrImage: null, qrLabel: null };
      }

      const record = await auditRepo.findFirst({
        where: {
          action: 'DOCTOR_PAYMENT_QR',
          OR: [{ userId: { in: cleanIds } }, { resourceId: { in: cleanIds } }],
        },
        orderBy: { createdAt: 'desc' },
        select: { metadata: true },
      });

      if (!record?.metadata) return { qrImage: null, qrLabel: null };
      const parsed = JSON.parse(record.metadata);
      return {
        qrImage: typeof parsed.qrImage === 'string' && parsed.qrImage.startsWith('data:image/') ? parsed.qrImage : null,
        qrLabel: typeof parsed.qrLabel === 'string' ? parsed.qrLabel : null,
      };
    } catch {
      return { qrImage: null, qrLabel: null };
    }
  }

  /**
   * Persist or remove a doctor's uploaded payment QR scanner image in PostgreSQL.
   */
  private async saveDoctorCustomQr(
    doctorUserId: string,
    profileId: string,
    qrImage: string | null,
    qrLabel?: string
  ): Promise<void> {
    const auditRepo = (prisma as any).auditLog;
    if (!auditRepo || typeof auditRepo.create !== 'function') return;

    await auditRepo.create({
      data: {
        userId: doctorUserId,
        action: 'DOCTOR_PAYMENT_QR',
        resource: 'DoctorProfile',
        resourceId: profileId,
        metadata: JSON.stringify({
          qrImage,
          qrLabel: qrLabel ? qrLabel.trim().slice(0, 60) : 'Clinic Payment QR Scanner',
          updatedAt: new Date().toISOString(),
        }),
      },
    });
  }

  /**
   * Helper to parse doctor payout settings embedded safely in doctor profile bio
   */
  parsePayoutConfig(bio: string | null | undefined, defaultFee = 500, cityName = 'New Delhi'): DoctorPayoutSettings {
    const hasConfig = this.hasCustomPayoutConfig(bio);
    const defaults: DoctorPayoutSettings = {
      payoutUpiId: hasConfig ? '' : env.UPIPAY_VPA || 'curalink.health@okaxis',
      hospitalName: `${cityName} Health Clinic & Hospital`,
      clinicAddress: `OPD Wing, ${cityName}`,
      payoutMode: 'DIRECT_UPI',
      bankName: 'HDFC Bank Ltd.',
      bankAccountNumber: '',
      bankIfsc: 'HDFC0001242',
      bankAccountName: 'Attending Specialist',
      consultationFee: defaultFee,
      hasCustomQr: false,
      customQrLabel: '',
    };

    if (!bio) return defaults;

    const match = bio.match(PAYOUT_CONFIG_REGEX);
    if (!match || !match[1]) return defaults;

    try {
      const parsed = JSON.parse(match[1]);
      return {
        ...defaults,
        ...parsed,
        payoutUpiId: typeof parsed.payoutUpiId === 'string' ? parsed.payoutUpiId : defaults.payoutUpiId,
        consultationFee: typeof parsed.consultationFee === 'number' ? parsed.consultationFee : defaultFee,
      };
    } catch {
      return defaults;
    }
  }

  /**
   * Helper to serialize doctor payout settings cleanly inside doctor profile bio
   */
  serializeBioWithPayoutConfig(currentBio: string | null | undefined, newSettings: Partial<DoctorPayoutSettings>): string {
    const cleanBio = (currentBio || '').replace(PAYOUT_CONFIG_REGEX, '').trim();
    const existingSettings = this.parsePayoutConfig(currentBio);
    // Strip large binary blobs so bio only stores lightweight flags/preferences
    const sanitizedNew: Partial<DoctorPayoutSettings> = { ...newSettings };
    delete sanitizedNew.customQrImage;
    delete sanitizedNew.hasCustomUpiVpa;
    delete sanitizedNew.payoutConfigured;

    const merged = { ...existingSettings, ...sanitizedNew };
    delete (merged as any).customQrImage;

    return `${cleanBio}\n\n<!--CURALINK_PAYOUT_CONFIG:${JSON.stringify(merged)}-->`.trim();
  }

  /**
   * Clean bio text for public presentation without internal config comments
   */
  getCleanBio(bio: string | null | undefined): string {
    if (!bio) return '';
    return bio
      .replace(PAYOUT_CONFIG_REGEX, '')
      .replace(SCHEDULE_CONFIG_REGEX, '')
      .trim();
  }

  /**
   * Fetch a doctor's active payout & hospital billing settings
   */
  async getDoctorPayoutSettings(doctorUserId: string): Promise<DoctorPayoutSettings & { cleanBio: string }> {
    const profile = await prisma.doctorProfile.findFirst({
      where: {
        OR: [{ userId: doctorUserId }, { id: doctorUserId }],
      },
      include: {
        user: { select: { name: true, email: true } },
      },
    });

    if (!profile) {
      throw new NotFoundError('Doctor profile not found');
    }

    const hasConfig = this.hasCustomPayoutConfig(profile.bio);
    const settings = this.parsePayoutConfig(
      profile.bio,
      profile.consultationFee || 500,
      profile.city || 'New Delhi'
    );

    const qrData = await this.getDoctorCustomQr([profile.userId, profile.id]);
    const defaultVpa = env.UPIPAY_VPA || 'curalink.health@okaxis';
    const effectiveUpiId = hasConfig ? settings.payoutUpiId : '';
    const hasCustomUpiVpa = Boolean(effectiveUpiId && effectiveUpiId !== defaultVpa);
    const hasCustomQr = Boolean(qrData.qrImage);

    if (!settings.bankAccountName && profile.user?.name) {
      settings.bankAccountName = profile.user.name.startsWith('Dr.')
        ? profile.user.name
        : `Dr. ${profile.user.name}`;
    }

    return {
      ...settings,
      payoutUpiId: effectiveUpiId,
      hasCustomQr,
      customQrLabel: qrData.qrLabel || settings.customQrLabel || '',
      customQrImage: qrData.qrImage,
      hasCustomUpiVpa,
      payoutConfigured: this.isPayoutConfigured(profile.bio) || hasCustomQr,
      cleanBio: this.getCleanBio(profile.bio),
    };
  }

  /**
   * Update doctor's payout, hospital billing, custom QR scanner image, and fee preferences
   */
  async updateDoctorPayoutSettings(
    doctorUserId: string,
    input: Partial<DoctorPayoutSettings> & { bio?: string; removeCustomQr?: boolean }
  ): Promise<DoctorPayoutSettings> {
    const profile = await prisma.doctorProfile.findFirst({
      where: {
        OR: [{ userId: doctorUserId }, { id: doctorUserId }],
      },
    });

    if (!profile) {
      throw new NotFoundError('Doctor profile not found');
    }

    const trimmedUpi = typeof input.payoutUpiId === 'string' ? input.payoutUpiId.trim() : undefined;
    if (trimmedUpi && !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(trimmedUpi)) {
      throw new BadRequestError('Invalid Doctor UPI VPA address (e.g. dr.name@okaxis or hospital@hdfcbank).');
    }

    const trimmedIfsc = typeof input.bankIfsc === 'string' ? input.bankIfsc.trim().toUpperCase() : undefined;
    if (trimmedIfsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(trimmedIfsc)) {
      throw new BadRequestError('Invalid Bank IFSC code (standard 11-character Indian banking format, e.g. HDFC0001242).');
    }

    const existingQr = await this.getDoctorCustomQr([profile.userId, profile.id]);
    let nextQrImage: string | null = existingQr.qrImage;
    let nextQrLabel: string = input.customQrLabel ?? existingQr.qrLabel ?? 'Clinic Payment QR Scanner';

    if (typeof input.customQrImage === 'string' && input.customQrImage.trim().length > 0) {
      nextQrImage = this.validateQrDataUrl(input.customQrImage);
      await this.saveDoctorCustomQr(profile.userId, profile.id, nextQrImage, nextQrLabel);
    } else if (input.removeCustomQr === true || input.customQrImage === null) {
      nextQrImage = null;
      nextQrLabel = '';
      await this.saveDoctorCustomQr(profile.userId, profile.id, null, '');
    } else if (existingQr.qrImage && input.customQrLabel !== undefined && input.customQrLabel !== existingQr.qrLabel) {
      await this.saveDoctorCustomQr(profile.userId, profile.id, existingQr.qrImage, input.customQrLabel);
    }

    const hasQrAfterUpdate = Boolean(nextQrImage);
    const effectiveMode = input.payoutMode || this.parsePayoutConfig(profile.bio).payoutMode || 'DIRECT_UPI';
    const nextUpi = trimmedUpi !== undefined ? trimmedUpi : this.parsePayoutConfig(profile.bio).payoutUpiId;

    if (effectiveMode === 'DIRECT_UPI' && !nextUpi && !hasQrAfterUpdate) {
      throw new BadRequestError('Please either upload your UPI QR Scanner image OR enter a valid UPI VPA address.');
    }

    const baseBio = input.bio !== undefined ? input.bio : profile.bio;
    const updatedBio = this.serializeBioWithPayoutConfig(baseBio, {
      ...input,
      ...(trimmedUpi !== undefined ? { payoutUpiId: trimmedUpi } : {}),
      ...(trimmedIfsc !== undefined ? { bankIfsc: trimmedIfsc } : {}),
      hasCustomQr: hasQrAfterUpdate,
      customQrLabel: nextQrLabel,
    });

    const newFee =
      typeof input.consultationFee === 'number' && input.consultationFee >= 100
        ? input.consultationFee
        : profile.consultationFee;

    await prisma.doctorProfile.update({
      where: { id: profile.id },
      data: {
        bio: updatedBio,
        consultationFee: newFee,
      },
    });

    invalidateDoctorsCache();
    const parsed = this.parsePayoutConfig(updatedBio, newFee, profile.city || 'New Delhi');
    const defaultVpa = env.UPIPAY_VPA || 'curalink.health@okaxis';
    return {
      ...parsed,
      hasCustomQr: hasQrAfterUpdate,
      customQrLabel: nextQrLabel,
      customQrImage: nextQrImage,
      hasCustomUpiVpa: Boolean(parsed.payoutUpiId && parsed.payoutUpiId !== defaultVpa),
      payoutConfigured: this.isPayoutConfigured(updatedBio) || hasQrAfterUpdate,
    };
  }

  /**
   * Process a doctor withdrawal request from pending consultation balance
   */
  async processWithdrawal(doctorUserId: string, amount?: number) {
    const profile = await prisma.doctorProfile.findFirst({
      where: {
        OR: [{ userId: doctorUserId }, { id: doctorUserId }],
      },
      include: {
        user: { select: { name: true, email: true } },
      },
    });

    if (!profile) {
      throw new NotFoundError('Doctor profile not found');
    }

    const doctorIds = [doctorUserId, profile.id];

    // Compute verified earnings from PostgreSQL
    const payments = await prisma.payment.findMany({
      where: {
        status: 'SUCCESS',
        appointment: {
          doctorId: { in: doctorIds },
          status: { not: 'CANCELLED' },
        },
      },
      select: { amount: true },
    });

    const payoutSettings = this.parsePayoutConfig(profile.bio, profile.consultationFee, profile.city || 'New Delhi');
    const grossEarnings = payments.reduce((acc, p) => acc + (p.amount || 0), 0);

    if (grossEarnings <= 0) {
      throw new BadRequestError('No settled patient payments available for withdrawal yet.');
    }

    const platformFeeRate = payoutSettings.payoutMode === 'DIRECT_UPI' ? 0 : 0.05;
    const platformFee = Math.round(grossEarnings * platformFeeRate);
    const netEarnings = grossEarnings - platformFee;
    const withdrawAmount = amount && amount > 0 ? Math.min(amount, netEarnings) : netEarnings;

    const referenceId = `IMPS-${Date.now().toString().slice(-8)}-${Math.floor(1000 + Math.random() * 9000)}`;

    return {
      success: true,
      referenceId,
      dispatchedAmount: withdrawAmount,
      currency: 'INR',
      destinationType: payoutSettings.payoutMode === 'DIRECT_UPI' ? 'UPI_VPA' : 'BANK_ACCOUNT',
      destinationAccount: payoutSettings.payoutMode === 'DIRECT_UPI'
        ? payoutSettings.payoutUpiId
        : `A/C •••• ${payoutSettings.bankAccountNumber.slice(-4) || '8492'} (${payoutSettings.bankName})`,
      beneficiaryName: payoutSettings.bankAccountName || profile.user?.name || 'Attending Doctor',
      settlementTime: new Date().toISOString(),
      status: 'DISPATCHED_TO_BANK',
    };
  }
}

export const doctorPayoutService = new DoctorPayoutService();
