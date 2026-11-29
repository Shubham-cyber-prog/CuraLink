import { upipayService } from '../../src/services/upipay.service';
import { prisma } from '../../src/lib/prisma';

jest.mock('../../src/lib/prisma', () => {
  const mockInstance: any = {
    payment: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
    },
    appointment: {
      findUnique: jest.fn(),
      update: jest.fn(),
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

  it('should verify UPI payment and confirm appointment atomically', async () => {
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
  });
});
