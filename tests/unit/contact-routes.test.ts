import request from 'supertest';
import app from '../../src/app';
import prisma from '../../src/lib/prisma';
import { resendClient } from '../../src/services/email/resend.client';
import { generateToken } from '../../src/utils/jwt';

jest.mock('../../src/lib/prisma', () => ({
  __esModule: true,
  default: {
    auditLog: {
      create: jest.fn(),
      findMany: jest.fn(),
    },
    notificationLog: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
  },
}));

describe('Contact Us API (/api/contact)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects invalid submission with 400 validation message', async () => {
    const res = await request(app).post('/api/contact').send({
      name: 'A',
      email: 'not-an-email',
      subject: 'Hi',
      message: 'short',
    });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect((prisma.auditLog.create as jest.Mock)).not.toHaveBeenCalled();
  });

  it('silently ignores honeypot spam without storing or emailing', async () => {
    const emailSpy = jest.spyOn(resendClient, 'sendEmail');

    const res = await request(app).post('/api/contact').send({
      name: 'Bot User',
      email: 'bot@example.com',
      category: 'GENERAL',
      subject: 'Spam inquiry',
      message: 'This is an automated spam submission for testing honeypot.',
      website: 'https://spam.invalid',
    });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect((prisma.auditLog.create as jest.Mock)).not.toHaveBeenCalled();
    expect(emailSpy).not.toHaveBeenCalled();
  });

  it('persists public contact inquiry and dispatches emails cleanly', async () => {
    (prisma.auditLog.create as jest.Mock).mockResolvedValueOnce({
      id: 'audit-contact-1',
      createdAt: new Date(),
    });
    const emailSpy = jest.spyOn(resendClient, 'sendEmail').mockResolvedValue({
      success: true,
      messageId: 'msg-123',
      status: 'SENT',
    });

    const res = await request(app).post('/api/contact').send({
      name: 'Aarav Sharma',
      email: 'aarav@example.com',
      phone: '+91 9876543210',
      category: 'PAYMENT',
      subject: 'UPI payment confirmation check',
      message: 'Paid via UPI for 5 PM slot <script>alert(1)</script> please verify.',
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.ticketId).toMatch(/^CL-SUP-[A-F0-9]{8}$/);
    expect(res.body.data.emailStatus).toEqual({
      supportNotified: true,
      userConfirmed: true,
    });

    expect(prisma.auditLog.create).toHaveBeenCalledTimes(1);
    const createArg = (prisma.auditLog.create as jest.Mock).mock.calls[0][0];
    expect(createArg.data.resource).toBe('CONTACT_INQUIRY');
    expect(createArg.data.resourceId).toBe(res.body.data.ticketId);
    expect(createArg.data.userId).toBeNull();

    // Escaped script tag in HTML emails
    expect(emailSpy).toHaveBeenCalledTimes(2);
    expect(emailSpy.mock.calls[0][0].html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(emailSpy.mock.calls[1][0].to).toBe('aarav@example.com');
  });

  it('requires authentication for GET /api/contact/my-tickets and returns user tickets', async () => {
    const unauth = await request(app).get('/api/contact/my-tickets');
    expect(unauth.status).toBe(401);

    const token = generateToken({
      id: 'user-patient-1',
      email: 'patient@example.com',
      role: 'PATIENT',
    });

    (prisma.auditLog.findMany as jest.Mock).mockResolvedValueOnce([
      {
        id: 'audit-1',
        resourceId: 'CL-SUP-1234ABCD',
        metadata: JSON.stringify({
          ticketId: 'CL-SUP-1234ABCD',
          name: 'Patient One',
          email: 'patient@example.com',
          category: 'APPOINTMENT',
          subject: 'Slot help',
          message: 'Need to reschedule tomorrow evening appointment.',
          status: 'OPEN',
          submittedAt: '2026-12-07T03:50:00.000Z',
        }),
        createdAt: new Date('2026-12-07T03:50:00.000Z'),
      },
    ]);

    const res = await request(app)
      .get('/api/contact/my-tickets')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].ticketId).toBe('CL-SUP-1234ABCD');
    expect(res.body.data[0].subject).toBe('Slot help');
  });
});
