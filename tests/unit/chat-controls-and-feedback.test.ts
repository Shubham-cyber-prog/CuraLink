import request from 'supertest';
import app from '../../src/app';
import prisma from '../../src/lib/prisma';
import { generateToken } from '../../src/utils/jwt';

jest.mock('../../src/lib/prisma', () => {
  const mockPrisma = {
    appointment: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    doctorProfile: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
    },
    message: {
      count: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
    },
    auditLog: {
      findMany: jest.fn(),
      create: jest.fn(),
    },
    review: {
      findUnique: jest.fn(),
      create: jest.fn(),
    },
  };
  return {
    __esModule: true,
    default: mockPrisma,
    prisma: mockPrisma,
  };
});

describe('Direct Care Desk Chat Controls & Post-Call Feedback', () => {
  const patientToken = generateToken({
    id: 'pat-1',
    email: 'pat1@curalink.health',
    role: 'PATIENT',
  });
  const doctorToken = generateToken({
    id: 'doc-user-1',
    email: 'doc1@curalink.health',
    role: 'DOCTOR',
  });
  const outsiderToken = generateToken({
    id: 'outsider-1',
    email: 'outsider@curalink.health',
    role: 'PATIENT',
  });

  const sampleAppt = {
    id: 'appt-chat-1',
    userId: 'pat-1',
    doctorId: 'doc-user-1',
    user: { id: 'pat-1', name: 'Patient One', email: 'pat1@curalink.health', phone: '+919999999999', avatarUrl: null },
    doctor: {
      id: 'doc-prof-1',
      userId: 'doc-user-1',
      user: { id: 'doc-user-1', name: 'Dr. Priya Sharma', email: 'doc1@curalink.health', phone: '+918888888888', avatarUrl: null },
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (prisma.doctorProfile.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.appointment.findUnique as jest.Mock).mockResolvedValue(sampleAppt);
    (prisma.auditLog.create as jest.Mock).mockResolvedValue({ id: 'log-1' });
    (prisma.auditLog.findMany as jest.Mock).mockResolvedValue([]);
    (prisma.message.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
  });

  it('allows participant to toggle mute and star preferences while blocking outsiders', async () => {
    const forbidden = await request(app)
      .put('/api/messages/conversations/appt-chat-1/preferences')
      .set('Authorization', `Bearer ${outsiderToken}`)
      .send({ starred: true });
    expect(forbidden.status).toBe(403);

    const res = await request(app)
      .put('/api/messages/conversations/appt-chat-1/preferences')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ muted: true, starred: true });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.muted).toBe(true);
    expect(res.body.data.starred).toBe(true);
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'pat-1',
          resource: 'CHAT_PREFERENCE',
          resourceId: 'appt-chat-1',
        }),
      })
    );
  });

  it('clears chat per-user via clearedAt filter without removing counterpart messages', async () => {
    const clearRes = await request(app)
      .post('/api/messages/conversations/appt-chat-1/clear')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({});

    expect(clearRes.status).toBe(200);
    expect(clearRes.body.data.clearedAt).toBeTruthy();

    const clearedAt = clearRes.body.data.clearedAt;
    (prisma.auditLog.findMany as jest.Mock)
      .mockResolvedValueOnce([{ resourceId: 'appt-chat-1', metadata: JSON.stringify({ clearedAt }) }])
      .mockResolvedValueOnce([]);
    (prisma.message.count as jest.Mock).mockResolvedValueOnce(0);
    (prisma.message.findMany as jest.Mock).mockResolvedValueOnce([]);

    const fetchRes = await request(app)
      .get('/api/messages?appointmentId=appt-chat-1')
      .set('Authorization', `Bearer ${patientToken}`);

    expect(fetchRes.status).toBe(200);
    expect(prisma.message.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          appointmentId: 'appt-chat-1',
          createdAt: { gt: new Date(clearedAt) },
        }),
      })
    );
  });

  it('enforces conversation block on POST /api/messages and restricts unblock to blocker', async () => {
    const blockRes = await request(app)
      .put('/api/messages/conversations/appt-chat-1/block')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ blocked: true });

    expect(blockRes.status).toBe(200);
    expect(blockRes.body.data.blocked).toBe(true);
    expect(blockRes.body.data.blockedByMe).toBe(true);

    // Mock blocked state in AuditLog
    (prisma.auditLog.findMany as jest.Mock)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          resourceId: 'appt-chat-1',
          userId: 'pat-1',
          metadata: JSON.stringify({ blocked: true, blockedBy: 'pat-1' }),
        },
      ]);

    const sendWhileBlocked = await request(app)
      .post('/api/messages')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ appointmentId: 'appt-chat-1', content: 'Hello doctor' });

    expect(sendWhileBlocked.status).toBe(403);
    expect(sendWhileBlocked.body.message).toMatch(/blocked/i);

    // Doctor (non-blocker) cannot unblock on patient's behalf
    (prisma.auditLog.findMany as jest.Mock)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          resourceId: 'appt-chat-1',
          userId: 'pat-1',
          metadata: JSON.stringify({ blocked: true, blockedBy: 'pat-1' }),
        },
      ]);

    const doctorUnblock = await request(app)
      .put('/api/messages/conversations/appt-chat-1/block')
      .set('Authorization', `Bearer ${doctorToken}`)
      .send({ blocked: false });

    expect(doctorUnblock.status).toBe(403);
  });

  it('allows quick-tap Swiggy/Blinkit star feedback submission using DoctorProfile.id', async () => {
    (prisma.doctorProfile.findUnique as jest.Mock).mockResolvedValueOnce(null);
    (prisma.doctorProfile.findFirst as jest.Mock).mockResolvedValueOnce({
      id: 'doc-prof-1',
      userId: 'doc-user-1',
    });
    (prisma.review.findUnique as jest.Mock).mockResolvedValueOnce(null);
    (prisma.review.create as jest.Mock).mockResolvedValueOnce({
      id: 'rev-quick-1',
      appointmentId: 'appt-chat-1',
      doctorId: 'doc-user-1',
      patientId: 'pat-1',
      rating: 5,
      comment: 'Listened patiently • Clear diagnosis',
    });

    const res = await request(app)
      .post('/api/reviews')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        doctorId: 'doc-prof-1',
        appointmentId: 'appt-chat-1',
        rating: 5,
        comment: 'Listened patiently • Clear diagnosis',
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.rating).toBe(5);
  });
});
