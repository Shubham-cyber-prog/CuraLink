import { upipayService } from '../../src/services/upipay.service';
import { doctorPayoutService } from '../../src/services/doctor-payout.service';
import { prisma } from '../../src/lib/prisma';

jest.mock('../../src/lib/prisma', () => {
  const mockInstance: any = {
    payment: {
      findUnique: jest.fn(),
      findFirst: jest.fn().mockResolvedValue(null),
      upsert: jest.fn(),
      update: jest.fn(),
    },
    appointment: {
      findUnique: jest.fn(),
      findFirst: jest.fn().mockResolvedValue(null),
      update: jest.fn(),
    },
    auditLog: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'audit-1' }),
    },
  };
  mockInstance.$transaction = jest.fn((input: any) =>
    Array.isArray(input) ? Promise.all(input) : input(mockInstance)
  );
  return {
    __esModule: true,
    default: mockInstance,
    prisma: mockInstance,
  };
});

describe('UPIPay Zero-Commission Service Unit Tests', () => {
  jest.setTimeout(20000);

  beforeEach(() => {
    (prisma.$transaction as jest.Mock).mockImplementation((input: any) =>
      Array.isArray(input) ? Promise.all(input) : input(prisma)
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should generate an NPCI-compliant dynamic UPI QR code with locked fixed amount', async () => {
    (prisma.appointment.findUnique as jest.Mock).mockResolvedValueOnce({
      id: 'apt-101',
      userId: 'user-pat-1',
      date: '2026-12-01',
      time: '10:30 AM',
      status: 'PENDING',
      doctor: {
        consultationFee: 750,
        user: { name: 'Priya Sharma' },
      },
    });

    (prisma.payment.upsert as jest.Mock).mockResolvedValueOnce({
      id: 'pay-101',
      appointmentId: 'apt-101',
      amount: 750,
      currency: 'INR',
      status: 'PENDING',
    });

    const result = await upipayService.generateAppointmentQR('user-pat-1', 'apt-101');

    expect(result).toBeDefined();
    expect(result.appointmentId).toBe('apt-101');
    expect(result.amount).toBe(750);
    expect(result.currency).toBe('INR');
    expect(result.zeroCommission).toBe(true);
    expect(result.settlementType).toBe('DIRECT_BANK_SETTLEMENT');
    expect(result.qrImage).toMatch(/^data:image\/png;base64,/);
    expect(result.upiUri).toContain('upi://pay');
    expect(result.upiUri).toContain('am=750.00');
    expect(result.upiUri).toContain('mode=04'); // NPCI locked fixed amount

    // Intent links
    expect(result.intentLinks).toBeDefined();
    expect(result.intentLinks.phonepe).toContain('phonepe://');
    expect(result.intentLinks.gpay).toContain('tez://');
    expect(result.intentLinks.paytm).toContain('paytmmp://');
    expect(result.intentLinks.bhim).toContain('upi://');
  });

  it('should route dynamic QR to doctor custom UPI VPA and hospital name when configured', async () => {
    (prisma.appointment.findUnique as jest.Mock).mockResolvedValueOnce({
      id: 'apt-201',
      userId: 'user-pat-2',
      date: '2026-12-02',
      time: '11:00 AM',
      status: 'PENDING',
      doctor: {
        consultationFee: 900,
        specialization: 'Cardiology',
        city: 'Mumbai',
        bio: 'Chief of Cardiology\n\n<!--CURALINK_PAYOUT_CONFIG:{"payoutUpiId":"dr.mehta@okaxis","hospitalName":"Lilavati Hospital & Research Centre","clinicAddress":"Bandra West, Mumbai","payoutMode":"DIRECT_UPI"}-->',
        user: { name: 'Arjun Mehta' },
      },
    });

    (prisma.payment.upsert as jest.Mock).mockResolvedValueOnce({
      id: 'pay-201',
      appointmentId: 'apt-201',
      amount: 900,
      currency: 'INR',
      status: 'PENDING',
    });

    const result = await upipayService.generateAppointmentQR('user-pat-2', 'apt-201');

    expect(result).toBeDefined();
    expect(result.amount).toBe(900);
    expect(result.vpa).toBe('dr.mehta@okaxis');
    expect(result.hospitalName).toBe('Lilavati Hospital & Research Centre');
    expect(result.settlementType).toBe('DIRECT_DOCTOR_VPA');
    expect(result.upiUri).toContain('pa=dr.mehta%40okaxis');
    expect(result.intentLinks.phonepe).toContain('dr.mehta%40okaxis');
  });

  it('should reject QR generation for unauthorized user', async () => {
    (prisma.appointment.findUnique as jest.Mock).mockResolvedValueOnce({
      id: 'apt-102',
      userId: 'user-owner',
      status: 'PENDING',
      doctor: { consultationFee: 500, user: { name: 'Doctor' } },
    });

    await expect(
      upipayService.generateAppointmentQR('user-attacker', 'apt-102')
    ).rejects.toThrow('You are only authorized to pay for your own appointments.');
  });

  it('should reject UPI verification with 503 when neither PAYMENT_SIGNING_SECRET nor RAZORPAY_KEY_SECRET is set', async () => {
    const prevKeySecret = process.env.RAZORPAY_KEY_SECRET;
    const prevSigningSecret = process.env.PAYMENT_SIGNING_SECRET;
    delete process.env.RAZORPAY_KEY_SECRET;
    delete process.env.PAYMENT_SIGNING_SECRET;

    try {
      await expect(
        upipayService.verifyUPIPayment('user-pat-3', {
          appointmentId: 'apt-103',
          utr: '409182394821',
        })
      ).rejects.toMatchObject({
        statusCode: 503,
        message: 'Payment service not configured',
      });
    } finally {
      if (prevKeySecret !== undefined) process.env.RAZORPAY_KEY_SECRET = prevKeySecret;
      if (prevSigningSecret !== undefined) process.env.PAYMENT_SIGNING_SECRET = prevSigningSecret;
    }
  });

  it('should verify UPI payment and confirm appointment atomically even when Razorpay keys are unset using PAYMENT_SIGNING_SECRET', async () => {
    const prevKeySecret = process.env.RAZORPAY_KEY_SECRET;
    const prevSigningSecret = process.env.PAYMENT_SIGNING_SECRET;
    delete process.env.RAZORPAY_KEY_SECRET;
    process.env.PAYMENT_SIGNING_SECRET = 'dedicated_upipay_signing_secret_2026';
    (prisma.appointment.findUnique as jest.Mock).mockResolvedValueOnce({
      id: 'apt-103',
      userId: 'user-pat-3',
      date: '2026-12-05',
      time: '02:00 PM',
      status: 'PENDING',
      doctor: {
        consultationFee: 600,
        user: { name: 'Arjun Mehta' },
      },
      payment: {
        id: 'pay-103',
        amount: 600,
        status: 'PENDING',
        razorpayOrderId: 'CLUPI_APT103',
      },
    });

    (prisma.payment.upsert as jest.Mock).mockResolvedValueOnce({
      id: 'pay-103',
      appointmentId: 'apt-103',
      amount: 600,
      status: 'SUCCESS',
      updatedAt: new Date(),
    });

    (prisma.appointment.update as jest.Mock).mockResolvedValueOnce({
      id: 'apt-103',
      status: 'CONFIRMED',
    });

    try {
      const result = await upipayService.verifyUPIPayment('user-pat-3', {
        appointmentId: 'apt-103',
        utr: '409182394821',
        upiId: 'patient@okhdfcbank',
      });

      expect(result.success).toBe(true);
      expect(result.receipt).toBeDefined();
      expect(result.receipt.amount).toBe(600);
      expect(result.receipt.method).toBe('UPI');
      expect(result.receipt.transactionId).toContain('409182394821');
      expect(prisma.$transaction).toHaveBeenCalled();
    } finally {
      if (prevKeySecret !== undefined) process.env.RAZORPAY_KEY_SECRET = prevKeySecret;
      if (prevSigningSecret === undefined) delete process.env.PAYMENT_SIGNING_SECRET;
      else process.env.PAYMENT_SIGNING_SECRET = prevSigningSecret;
    }
  });

  it('should serve doctor uploaded clinic QR scanner directly without falling back to platform VPA when doctor uses Scanner Mode', async () => {
    const sampleScannerDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    ((prisma as any).auditLog.findFirst as jest.Mock).mockResolvedValueOnce({
      metadata: JSON.stringify({
        qrImage: sampleScannerDataUrl,
        qrLabel: 'Dr. Roy Clinic PhonePe QR',
      }),
    });

    (prisma.appointment.findUnique as jest.Mock).mockResolvedValueOnce({
      id: 'apt-301',
      userId: 'user-pat-4',
      doctorId: 'doc-301',
      date: '2026-12-06',
      time: '04:00 PM',
      status: 'PENDING',
      doctor: {
        id: 'prof-301',
        userId: 'doc-301',
        consultationFee: 650,
        specialization: 'Dermatology',
        city: 'Kolkata',
        bio: 'Skin & Laser Clinic\n\n<!--CURALINK_PAYOUT_CONFIG:{"payoutUpiId":"","hasCustomQr":true,"customQrLabel":"Dr. Roy Clinic PhonePe QR","payoutMode":"DIRECT_UPI"}-->',
        user: { name: 'Rohan Roy' },
      },
    });

    (prisma.payment.upsert as jest.Mock).mockResolvedValueOnce({
      id: 'pay-301',
      appointmentId: 'apt-301',
      amount: 650,
      currency: 'INR',
      status: 'PENDING',
    });

    const result = await upipayService.generateAppointmentQR('user-pat-4', 'apt-301');

    expect(result.settlementType).toBe('DIRECT_DOCTOR_SCANNER');
    expect(result.hasUploadedQr).toBe(true);
    expect(result.hasDirectUpiVpa).toBe(false);
    expect(result.uploadedQrImage).toBe(sampleScannerDataUrl);
    expect(result.uploadedQrLabel).toBe('Dr. Roy Clinic PhonePe QR');
    expect(result.qrImage).toBe(sampleScannerDataUrl);
    expect(result.intentLinks.phonepe).toBe('');
  });

  it('should validate uploaded QR image formats and reject dangerous or invalid payloads', () => {
    const validPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    expect(doctorPayoutService.validateQrDataUrl(validPng)).toBe(validPng);

    expect(() =>
      doctorPayoutService.validateQrDataUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')
    ).toThrow(/PNG, JPG, or WEBP/i);

    expect(() =>
      doctorPayoutService.validateQrDataUrl('not-a-valid-image')
    ).toThrow(/PNG, JPG, or WEBP/i);
  });

  it('rejects confirmation when another CONFIRMED appointment overlaps the slot (double-booking lock)', async () => {
    const prevSigningSecret = process.env.PAYMENT_SIGNING_SECRET;
    process.env.PAYMENT_SIGNING_SECRET = 'dedicated_upipay_signing_secret_2026';

    const futureStart = new Date(Date.now() + 2 * 86400000);
    const futureEnd = new Date(futureStart.getTime() + 30 * 60 * 1000);

    (prisma.appointment.findUnique as jest.Mock).mockResolvedValueOnce({
      id: 'apt-race-2',
      userId: 'user-pat-9',
      doctorId: 'doc-9',
      date: '2099-05-12',
      time: '11:00 AM',
      scheduledAt: futureStart,
      endTime: futureEnd,
      status: 'PENDING',
      doctor: { consultationFee: 500, user: { name: 'Dr. Race' } },
      payment: null,
    });
    ((prisma.appointment as any).findFirst as jest.Mock).mockResolvedValueOnce({
      id: 'apt-winner-1',
    });

    try {
      await expect(
        upipayService.verifyUPIPayment('user-pat-9', {
          appointmentId: 'apt-race-2',
          utr: '409182394899',
        })
      ).rejects.toThrow(/already booked|another patient/i);
    } finally {
      if (prevSigningSecret === undefined) delete process.env.PAYMENT_SIGNING_SECRET;
      else process.env.PAYMENT_SIGNING_SECRET = prevSigningSecret;
    }
  });

  it('rejects cross-appointment UTR replay attempts and never re-confirms', async () => {
    const prevSigningSecret = process.env.PAYMENT_SIGNING_SECRET;
    process.env.PAYMENT_SIGNING_SECRET = 'dedicated_upipay_signing_secret_2026';

    const futureStart = new Date(Date.now() + 2 * 86400000);
    const futureEnd = new Date(futureStart.getTime() + 30 * 60 * 1000);

    (prisma.appointment.findUnique as jest.Mock).mockResolvedValueOnce({
      id: 'apt-replay-2',
      userId: 'user-pat-10',
      doctorId: 'doc-10',
      date: '2099-05-15',
      time: '03:00 PM',
      scheduledAt: futureStart,
      endTime: futureEnd,
      status: 'PENDING',
      doctor: { consultationFee: 500, user: { name: 'Dr. Replay' } },
      payment: null,
    });
    ((prisma.appointment as any).findFirst as jest.Mock).mockResolvedValueOnce(null);
    ((prisma.payment as any).findFirst as jest.Mock).mockResolvedValueOnce({ id: 'existing-pay-1' });

    try {
      await expect(
        upipayService.verifyUPIPayment('user-pat-10', {
          appointmentId: 'apt-replay-2',
          utr: '409182394777',
        })
      ).rejects.toThrow(/already been used/i);
    } finally {
      if (prevSigningSecret === undefined) delete process.env.PAYMENT_SIGNING_SECRET;
      else process.env.PAYMENT_SIGNING_SECRET = prevSigningSecret;
    }
  });
});
