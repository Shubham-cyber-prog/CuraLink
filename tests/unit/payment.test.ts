import request from 'supertest';
import app from '../../src/app';
import { paymentService } from '../../src/services/payment.service';
import { prisma } from '../../src/lib/prisma';
import { generateToken } from '../../src/utils/jwt';
import { Role } from '../../src/types/role';
import { ServiceUnavailableError } from '../../src/utils/errors';
import crypto from 'crypto';

jest.mock('../../src/lib/prisma', () => {
  const mockInstance: any = {
    payment: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      upsert: jest.fn(),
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

describe('Payment Service Unit & Gateway Guard Tests', () => {
  const originalEnv = process.env.NODE_ENV;
  const originalKeyId = process.env.RAZORPAY_KEY_ID;
  const originalKeySecret = process.env.RAZORPAY_KEY_SECRET;
  const originalSigningSecret = process.env.PAYMENT_SIGNING_SECRET;

  const patientToken = generateToken({
    id: 'user-1',
    email: 'patient.pay@test.com',
    role: Role.PATIENT,
  });

  beforeEach(() => {
    (prisma.$transaction as jest.Mock).mockImplementation((input: any) =>
      Array.isArray(input) ? Promise.all(input) : input(prisma)
    );
  });

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
    if (originalKeyId === undefined) delete process.env.RAZORPAY_KEY_ID;
    else process.env.RAZORPAY_KEY_ID = originalKeyId;
    if (originalKeySecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
    else process.env.RAZORPAY_KEY_SECRET = originalKeySecret;
    if (originalSigningSecret === undefined) delete process.env.PAYMENT_SIGNING_SECRET;
    else process.env.PAYMENT_SIGNING_SECRET = originalSigningSecret;
    jest.clearAllMocks();
  });

  it('should compute and verify valid Razorpay HMAC SHA256 signature', () => {
    const secret = 'curalink_rzp_secret_test_2026';
    const razorpayOrderId = 'order_1234567890';
    const razorpayPaymentId = 'pay_9876543210';

    const signature = crypto
      .createHmac('sha256', secret)
      .update(`${razorpayOrderId}|${razorpayPaymentId}`)
      .digest('hex');

    const isValid = paymentService.verifyHMACSignature(razorpayOrderId, razorpayPaymentId, signature, secret);
    expect(isValid).toBe(true);
  });

  it('should reject invalid Razorpay HMAC signature', () => {
    const secret = 'curalink_rzp_secret_test_2026';
    const razorpayOrderId = 'order_1234567890';
    const razorpayPaymentId = 'pay_9876543210';
    const invalidSignature = 'invalid_signature_hash_12345';

    const isValid = paymentService.verifyHMACSignature(razorpayOrderId, razorpayPaymentId, invalidSignature, secret);
    expect(isValid).toBe(false);
  });

  it('should reject test_sig_ in production and throw BadRequestError when Razorpay is enabled', async () => {
    process.env.NODE_ENV = 'production';
    process.env.RAZORPAY_KEY_ID = 'rzp_live_unit_123';
    process.env.RAZORPAY_KEY_SECRET = 'rzp_secret_unit_123';

    (prisma.payment.findUnique as jest.Mock).mockResolvedValueOnce({
      id: 'pay-1',
      appointmentId: 'apt-1',
      userId: 'user-1',
      status: 'PENDING',
    });

    await expect(
      paymentService.verifyPayment('user-1', {
        appointmentId: 'apt-1',
        razorpayOrderId: 'order_123',
        razorpayPaymentId: 'pay_123',
        razorpaySignature: 'test_sig_bypass_token',
      })
    ).rejects.toThrow('Invalid Razorpay payment signature');
  });

  it('should allow test_sig_ in development environment when Razorpay is enabled', async () => {
    process.env.NODE_ENV = 'development';
    process.env.RAZORPAY_KEY_ID = 'rzp_test_unit_123';
    process.env.RAZORPAY_KEY_SECRET = 'rzp_secret_unit_123';

    (prisma.payment.findUnique as jest.Mock).mockResolvedValueOnce({
      id: 'pay-1',
      appointmentId: 'apt-1',
      userId: 'user-1',
      status: 'PENDING',
    });

    (prisma.payment.update as jest.Mock).mockResolvedValueOnce({
      id: 'pay-1',
      status: 'SUCCESS',
    });

    (prisma.appointment.update as jest.Mock).mockResolvedValueOnce({
      id: 'apt-1',
      status: 'CONFIRMED',
    });

    const result = await paymentService.verifyPayment('user-1', {
      appointmentId: 'apt-1',
      razorpayOrderId: 'order_123',
      razorpayPaymentId: 'pay_123',
      razorpaySignature: 'test_sig_bypass_token',
    });

    expect(result.status).toBe('SUCCESS');
    expect(prisma.$transaction).toHaveBeenCalled();
  });

  it('should throw 503 ServiceUnavailableError from createOrder and verifyPayment when Razorpay is disabled', async () => {
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;

    await expect(
      paymentService.createOrder('user-1', {
        appointmentId: 'apt-1',
        amount: 500,
        currency: 'INR',
      })
    ).rejects.toMatchObject({
      statusCode: 503,
      message: 'Payment service not configured',
    });

    await expect(
      paymentService.verifyPayment('user-1', {
        appointmentId: 'apt-1',
        razorpayOrderId: 'order_123',
        razorpayPaymentId: 'pay_123',
        razorpaySignature: 'sig_123',
      })
    ).rejects.toBeInstanceOf(ServiceUnavailableError);

    expect(() =>
      paymentService.verifyHMACSignature('order_123', 'pay_123', 'sig_123')
    ).toThrow('Payment service not configured');
  });

  it('should preserve CSRF & 401 authentication on Razorpay endpoints and return 503 when authenticated while disabled', async () => {
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;

    const noCsrfRes = await request(app)
      .post('/api/payments/create-order')
      .send({ appointmentId: 'apt-1', amount: 500 });
    expect(noCsrfRes.status).toBe(403);

    const unauthRes = await request(app)
      .post('/api/payments/create-order')
      .set('X-Client-Platform', 'mobile')
      .send({ appointmentId: 'apt-1', amount: 500 });
    expect(unauthRes.status).toBe(401);

    const createOrderRes = await request(app)
      .post('/api/payments/create-order')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ appointmentId: 'apt-1', amount: 500 });
    expect(createOrderRes.status).toBe(503);
    expect(createOrderRes.body.success).toBe(false);
    expect(createOrderRes.body.message).toBe('Payment service not configured');

    const verifyRes = await request(app)
      .post('/api/payments/verify')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        appointmentId: 'apt-1',
        razorpayOrderId: 'order_123',
        razorpayPaymentId: 'pay_123',
        razorpaySignature: 'sig_123',
      });
    expect(verifyRes.status).toBe(503);
    expect(verifyRes.body.success).toBe(false);
    expect(verifyRes.body.message).toBe('Payment service not configured');

    // Non-Razorpay read route continues working cleanly when Razorpay is disabled
    (prisma.payment.findMany as jest.Mock).mockResolvedValueOnce([]);
    const historyRes = await request(app)
      .get('/api/payments/my-payments')
      .set('Authorization', `Bearer ${patientToken}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.success).toBe(true);
  });

  it('should reject internal checkout with 503 when neither PAYMENT_SIGNING_SECRET nor RAZORPAY_KEY_SECRET is set, and succeed with dedicated PAYMENT_SIGNING_SECRET', async () => {
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    delete process.env.PAYMENT_SIGNING_SECRET;

    const disabledCheckoutRes = await request(app)
      .post('/api/payments/checkout')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ appointmentId: 'apt-1', method: 'CARD' });
    expect(disabledCheckoutRes.status).toBe(503);
    expect(disabledCheckoutRes.body.message).toBe('Payment service not configured');

    // Enable only dedicated PAYMENT_SIGNING_SECRET while Razorpay remains completely disabled
    process.env.PAYMENT_SIGNING_SECRET = 'dedicated_checkout_signing_secret_2026';

    (prisma.appointment.findUnique as jest.Mock).mockResolvedValueOnce({
      id: 'apt-1',
      userId: 'user-1',
      status: 'PENDING',
      date: '2026-12-10',
      time: '11:00 AM',
      roomUrl: null,
      user: { name: 'Pat Test', email: 'pat@test.com' },
      doctor: {
        consultationFee: 600,
        specialization: 'Cardiology',
        medicalLicenseNumber: 'NMC-1234',
        city: 'Delhi',
        bio: null,
        user: { name: 'Doc Test' },
      },
    });
    (prisma.payment.upsert as jest.Mock).mockResolvedValueOnce({
      id: 'pay-chk-1',
      appointmentId: 'apt-1',
      amount: 600,
      currency: 'INR',
      status: 'SUCCESS',
    });
    (prisma.appointment.update as jest.Mock).mockResolvedValueOnce({
      id: 'apt-1',
      status: 'CONFIRMED',
    });

    const okCheckoutRes = await request(app)
      .post('/api/payments/checkout')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ appointmentId: 'apt-1', method: 'CARD', cardLast4: '4242' });

    expect(okCheckoutRes.status).toBe(200);
    expect(okCheckoutRes.body.success).toBe(true);
    expect(okCheckoutRes.body.data.receipt.amount).toBe(600);
  });
});
