import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { authenticate } from '../middleware/auth.middleware';
import { Role } from '../types/role';
import { validateRequest } from '../middleware/validate.middleware';
import { sendMessageSchema, getMessagesQuerySchema } from '../validators/message.validator';
import { parsePaginationParams, buildPaginatedResponse } from '../validators/pagination.validator';
import { broadcastMessageToUsers, mintMessagesWsToken } from '../lib/messages-ws';
import { chatPreferencesService } from '../services/chat-preferences.service';

const router = Router();

// Protect all messaging routes
router.use(authenticate);

const preferencesSchema = z.object({
  muted: z.boolean().optional(),
  starred: z.boolean().optional(),
});

const blockSchema = z.object({
  blocked: z.boolean(),
});

/**
 * GET /api/messages/ws-token
 * Issue a short-lived WebSocket auth token for cross-origin browsers & mobile clients
 */
router.get('/ws-token', (req: Request, res: Response) => {
  const token = mintMessagesWsToken({
    id: req.user!.id,
    email: req.user!.email,
    role: req.user!.role,
  });
  res.status(200).json({
    success: true,
    data: { token },
  });
});

/**
 * Helper to check whether requesting user belongs to the appointment as patient, doctor, or admin
 */
async function getAppointmentAndCheckAccess(appointmentId: string, userId: string, role: string) {
  const appointment = await prisma.appointment.findUnique({
    where: { id: appointmentId },
    include: {
      user: { select: { id: true, name: true, email: true, phone: true, avatarUrl: true } },
      doctor: {
        include: {
          user: { select: { id: true, name: true, email: true, phone: true, avatarUrl: true } },
        },
      },
    },
  });

  if (!appointment) {
    return { appointment: null, error: 'Appointment not found', status: 404 };
  }

  const doctorProfile = await prisma.doctorProfile.findUnique({
    where: { userId },
  });
  const doctorIds = [userId];
  if (doctorProfile) doctorIds.push(doctorProfile.id);

  const isPatient = appointment.userId === userId;
  const isDoctor =
    doctorIds.includes(appointment.doctorId) ||
    (appointment.doctor && (appointment.doctor.userId === userId || appointment.doctor.id === doctorProfile?.id));
  const isAdmin = role === Role.ADMIN;

  if (!isPatient && !isDoctor && !isAdmin) {
    return {
      appointment: null,
      error: 'You do not have permission to message for this appointment. Users cannot message people they have no appointment with.',
      status: 403,
    };
  }

  const resolvedDoctorUserId = appointment.doctor?.userId || appointment.doctorId;

  return {
    appointment,
    isPatient,
    isDoctor,
    resolvedDoctorUserId,
    status: 200,
  };
}

/**
 * GET /api/messages?appointmentId=...
 * Retrieve all messages for a specific consultation/appointment
 */
router.get(
  '/',
  validateRequest({ query: getMessagesQuerySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const appointmentId = String(req.query.appointmentId);
      const { limit, page, cursor, skip } = parsePaginationParams(req.query);
      const effectiveLimit = req.query.limit !== undefined ? limit : 100;

      const access = await getAppointmentAndCheckAccess(appointmentId, req.user!.id, req.user!.role);
      if (!access.appointment) {
        res.status(access.status).json({ success: false, message: access.error });
        return;
      }

      const chatPrefs = await chatPreferencesService.getStateForAppointment(appointmentId, req.user!.id);

      // Mark unread incoming messages as read when thread is opened
      const readUpdate = await prisma.message
        .updateMany({
          where: {
            appointmentId,
            receiverId: req.user!.id,
            read: false,
          },
          data: { read: true },
        })
        .catch(() => ({ count: 0 }));

      if (readUpdate && readUpdate.count > 0) {
        broadcastMessageToUsers([req.user!.id, access.appointment.userId, access.resolvedDoctorUserId], {
          type: 'messages_read',
          appointmentId,
          readerId: req.user!.id,
        });
      }

      const messageWhere = chatPrefs.clearedAt
        ? { appointmentId, createdAt: { gt: new Date(chatPrefs.clearedAt) } }
        : { appointmentId };

      const total = await prisma.message.count({ where: messageWhere });
      const effectiveSkip =
        !cursor && req.query.page === undefined
          ? Math.max(0, total - effectiveLimit)
          : skip;

      const messages = await prisma.message.findMany({
        where: messageWhere,
        orderBy: { createdAt: 'asc' },
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : { skip: effectiveSkip }),
        take: effectiveLimit + 1,
        include: {
          sender: {
            select: { id: true, name: true, role: true, avatarUrl: true },
          },
        },
      });

      res.status(200).json({
        success: true,
        preferences: chatPrefs,
        ...buildPaginatedResponse(messages, total, effectiveLimit, page),
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * POST /api/messages
 * Send a message within an established appointment
 */
router.post(
  '/',
  validateRequest({ body: sendMessageSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { appointmentId, content } = req.body;

      const access = await getAppointmentAndCheckAccess(appointmentId, req.user!.id, req.user!.role);
      if (!access.appointment) {
        res.status(access.status).json({ success: false, message: access.error });
        return;
      }

      const chatPrefs = await chatPreferencesService.getStateForAppointment(appointmentId, req.user!.id);
      if (chatPrefs.blocked) {
        res.status(403).json({
          success: false,
          message: chatPrefs.blockedByMe
            ? 'You have blocked this contact. Unblock them from the menu to send messages.'
            : 'Messaging is disabled because this conversation has been blocked.',
        });
        return;
      }

      const currentUserId = req.user!.id;
      let receiverId = '';
      if (access.isPatient) {
        receiverId = access.resolvedDoctorUserId;
      } else {
        receiverId = access.appointment.userId;
      }

      const clientId =
        typeof req.body?.clientId === 'string' && req.body.clientId.trim().length > 0
          ? req.body.clientId.trim().slice(0, 100)
          : undefined;

      const newMessage = await prisma.message.create({
        data: {
          appointmentId,
          senderId: currentUserId,
          receiverId,
          content: content.trim(),
        },
        include: {
          sender: {
            select: { id: true, name: true, role: true, avatarUrl: true },
          },
        },
      });

      // Keep thread freshness synchronized across doctor and patient conversation lists
      await Promise.resolve(
        prisma.appointment.update({
          where: { id: appointmentId },
          data: { updatedAt: new Date() },
        })
      ).catch(() => {});

      // Push instant real-time event to both participants across Web & Mobile
      broadcastMessageToUsers([currentUserId, receiverId], {
        type: 'new_message',
        appointmentId,
        clientId,
        message: newMessage,
      });

      res.status(201).json({
        success: true,
        data: newMessage,
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * GET /api/messages/conversations
 * Retrieve active message threads/contacts based on user appointments
 */
router.get('/conversations', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const role = req.user!.role;
    const { limit, page, cursor, skip } = parsePaginationParams(req.query);

    const doctorProfile = await prisma.doctorProfile.findUnique({
      where: { userId },
    });
    const doctorIds = [userId];
    if (doctorProfile) doctorIds.push(doctorProfile.id);

    const whereClause = role === Role.DOCTOR
      ? { doctorId: { in: doctorIds } }
      : { userId };

    const [total, appointments, unreadGroups] = await Promise.all([
      prisma.appointment.count({ where: whereClause }),
      prisma.appointment.findMany({
        where: whereClause,
        include: {
          user: { select: { id: true, name: true, email: true, phone: true, avatarUrl: true } },
          doctor: {
            include: {
              user: { select: { id: true, name: true, email: true, phone: true, avatarUrl: true } },
            },
          },
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : { skip }),
        take: limit + 1,
      }),
      prisma.message.groupBy({
        by: ['appointmentId'],
        where: {
          receiverId: userId,
          read: false,
        },
        _count: { id: true },
      }),
    ]);

    const prefsMap = await chatPreferencesService.getStatesForAppointments(
      appointments.map((a) => a.id),
      userId
    );

    const unreadByAppt = new Map<string, number>();
    for (const g of unreadGroups) {
      if (g.appointmentId) unreadByAppt.set(g.appointmentId, g._count.id);
    }

    const statusPriority: Record<string, number> = {
      CONFIRMED: 0,
      PENDING: 1,
      COMPLETED: 2,
      CANCELLED: 3,
    };

    const conversations = appointments.map((appt) => {
      const prefs = prefsMap.get(appt.id);
      const rawLastMessage = appt.messages[0] || null;
      const visibleLastMessage =
        rawLastMessage && prefs?.clearedAt && new Date(rawLastMessage.createdAt).getTime() <= new Date(prefs.clearedAt).getTime()
          ? null
          : rawLastMessage;

      const otherUser =
        role === Role.DOCTOR
          ? {
              id: appt.user.id,
              name: appt.user.name,
              email: appt.user.email,
              phone: appt.user.phone || null,
              avatarUrl: appt.user.avatarUrl || null,
              role: 'PATIENT',
            }
          : {
              id: appt.doctor?.user?.id || appt.doctorId,
              name: appt.doctor?.user?.name ? `Dr. ${appt.doctor.user.name.replace(/^Dr\.\s*/i, '')}` : 'Attending Doctor',
              email: appt.doctor?.user?.email || '',
              phone: appt.doctor?.user?.phone || null,
              avatarUrl: appt.doctor?.user?.avatarUrl || null,
              role: 'DOCTOR',
              specialty: appt.doctor?.specialization || 'Specialist',
              city: appt.doctor?.city || null,
              experienceYears: appt.doctor?.experienceYears ?? null,
              verificationStatus: appt.doctor?.verificationStatus || null,
            };

      return {
        id: appt.id,
        appointmentId: appt.id,
        doctorProfileId: appt.doctor?.id || appt.doctorId,
        date: appt.date,
        time: appt.time,
        status: appt.status,
        scheduledAt: appt.scheduledAt || null,
        updatedAt: appt.updatedAt,
        contact: otherUser,
        lastMessage: visibleLastMessage,
        unreadCount: unreadByAppt.get(appt.id) || 0,
        preferences: prefs || {
          muted: false,
          starred: false,
          blocked: false,
          blockedByMe: false,
          blockedByUserId: null,
          clearedAt: null,
        },
      };
    });

    conversations.sort((a, b) => {
      if (Boolean(a.preferences?.starred) !== Boolean(b.preferences?.starred)) {
        return a.preferences?.starred ? -1 : 1;
      }

      const aMsgTime = a.lastMessage ? new Date(a.lastMessage.createdAt).getTime() : 0;
      const bMsgTime = b.lastMessage ? new Date(b.lastMessage.createdAt).getTime() : 0;
      if (aMsgTime !== bMsgTime) return bMsgTime - aMsgTime;

      const aPriority = statusPriority[a.status] ?? 9;
      const bPriority = statusPriority[b.status] ?? 9;
      if (aPriority !== bPriority) return aPriority - bPriority;

      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });

    res.status(200).json({
      success: true,
      ...buildPaginatedResponse(conversations, total, limit, page),
    });
  } catch (error) {
    next(error);
  }
});

/**
 * PUT /api/messages/conversations/:appointmentId/preferences
 * Toggle muted or starred conversation state for the authenticated participant
 */
router.put(
  '/conversations/:appointmentId/preferences',
  validateRequest({ body: preferencesSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const appointmentId = String(req.params.appointmentId);
      const access = await getAppointmentAndCheckAccess(appointmentId, req.user!.id, req.user!.role);
      if (!access.appointment) {
        res.status(access.status).json({ success: false, message: access.error });
        return;
      }

      const state = await chatPreferencesService.updateUserPreferences(appointmentId, req.user!.id, req.body);
      res.status(200).json({ success: true, data: state });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * POST /api/messages/conversations/:appointmentId/clear
 * Clear chat history for the authenticated participant cleanly without deleting clinical audit records
 */
router.post('/conversations/:appointmentId/clear', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const appointmentId = String(req.params.appointmentId);
    const access = await getAppointmentAndCheckAccess(appointmentId, req.user!.id, req.user!.role);
    if (!access.appointment) {
      res.status(access.status).json({ success: false, message: access.error });
      return;
    }

    const state = await chatPreferencesService.clearChatForUser(appointmentId, req.user!.id);
    res.status(200).json({
      success: true,
      message: 'Chat messages cleared for your view.',
      data: state,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * PUT /api/messages/conversations/:appointmentId/block
 * Block or unblock messaging in a conversation thread
 */
router.put(
  '/conversations/:appointmentId/block',
  validateRequest({ body: blockSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const appointmentId = String(req.params.appointmentId);
      const access = await getAppointmentAndCheckAccess(appointmentId, req.user!.id, req.user!.role);
      if (!access.appointment) {
        res.status(access.status).json({ success: false, message: access.error });
        return;
      }

      const { blocked } = req.body as { blocked: boolean };
      const outcome = await chatPreferencesService.setBlockState(appointmentId, req.user!.id, blocked);

      if (outcome.error) {
        res.status(403).json({ success: false, message: outcome.error });
        return;
      }

      broadcastMessageToUsers([req.user!.id, access.appointment.userId, access.resolvedDoctorUserId], {
        type: 'conversation_blocked',
        appointmentId,
        blocked,
        blockedByUserId: outcome.state.blockedByUserId,
      });

      res.status(200).json({
        success: true,
        message: blocked ? 'Contact blocked.' : 'Contact unblocked.',
        data: outcome.state,
      });
    } catch (error) {
      next(error);
    }
  }
);

export default router;
