import { Router, Request, Response, NextFunction } from 'express';
import prisma from '../lib/prisma';
import { authenticate } from '../middleware/auth.middleware';
import { Role } from '../types/role';
import { DEFAULT_APP_TIMEZONE, zonedTimeToUtc } from '../utils/timezone';
import { DEFAULT_REMINDER_LEADS, ReminderLeadType } from '../jobs/appointment-reminder.worker';

const router = Router();
router.use(authenticate);

export interface NotificationPreferences {
  leadTimings: ReminderLeadType[];
  emailReminders: boolean;
  browserAlerts: boolean;
  soundAlerts: boolean;
}

const DEFAULT_PREFERENCES: NotificationPreferences = {
  leadTimings: [...DEFAULT_REMINDER_LEADS],
  emailReminders: true,
  browserAlerts: true,
  soundAlerts: true,
};

async function loadUserPreferences(userId: string): Promise<NotificationPreferences> {
  try {
    const latest = await prisma.auditLog.findFirst({
      where: { userId, action: 'NOTIFICATION_PREFERENCES' },
      orderBy: { createdAt: 'desc' },
    });
    if (!latest?.metadata) return { ...DEFAULT_PREFERENCES };

    const parsed = JSON.parse(latest.metadata);
    return {
      leadTimings: Array.isArray(parsed.leadTimings)
        ? parsed.leadTimings.filter((t: string): t is ReminderLeadType =>
            DEFAULT_REMINDER_LEADS.includes(t as ReminderLeadType)
          )
        : [...DEFAULT_REMINDER_LEADS],
      emailReminders: parsed.emailReminders !== false,
      browserAlerts: parsed.browserAlerts !== false,
      soundAlerts: parsed.soundAlerts !== false,
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

function formatCountdownText(minutes: number): string {
  if (minutes <= 1) return 'Starting now';
  if (minutes < 60) return `In ${Math.round(minutes)} mins`;
  const hrs = Math.floor(minutes / 60);
  const remMins = Math.round(minutes % 60);
  if (hrs >= 24) {
    const days = Math.floor(hrs / 24);
    const remHrs = hrs % 24;
    return remHrs > 0 ? `In ${days}d ${remHrs}h` : `In ${days} day${days > 1 ? 's' : ''}`;
  }
  return remMins > 0 ? `In ${hrs}h ${remMins}m` : `In ${hrs} hr${hrs > 1 ? 's' : ''}`;
}

/**
 * GET /api/notifications/preferences
 */
router.get('/preferences', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const prefs = await loadUserPreferences(req.user!.id);
    res.status(200).json({ success: true, data: prefs });
  } catch (err) {
    next(err);
  }
});

/**
 * PUT /api/notifications/preferences
 */
router.put('/preferences', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = req.body || {};
    const validLeads = Array.isArray(body.leadTimings)
      ? Array.from(
          new Set<ReminderLeadType>(
            body.leadTimings.filter((t: string): t is ReminderLeadType =>
              DEFAULT_REMINDER_LEADS.includes(t as ReminderLeadType)
            )
          )
        )
      : [...DEFAULT_REMINDER_LEADS];

    const prefs: NotificationPreferences = {
      leadTimings: validLeads,
      emailReminders: body.emailReminders !== false,
      browserAlerts: body.browserAlerts !== false,
      soundAlerts: body.soundAlerts !== false,
    };

    await prisma.auditLog.create({
      data: {
        userId: req.user!.id,
        action: 'NOTIFICATION_PREFERENCES',
        resource: 'notification_preferences',
        resourceId: req.user!.id,
        metadata: JSON.stringify(prefs),
      },
    });

    res.status(200).json({
      success: true,
      message: 'Notification reminder timing preferences saved',
      data: prefs,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/notifications
 * Returns real PostgreSQL notifications: consultation countdowns, dispatched reminders, Rx updates, unread messages, and security events.
 */
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const userRole = req.user!.role;
    const now = new Date();

    const doctorProfile =
      userRole === Role.DOCTOR
        ? await prisma.doctorProfile.findUnique({ where: { userId } })
        : null;
    const doctorIds = doctorProfile ? [userId, doctorProfile.id] : [userId];

    const [preferences, appointments, prescriptions, unreadMessageCount, emailLogs] = await Promise.all([
      loadUserPreferences(userId),
      prisma.appointment.findMany({
        where: userRole === Role.DOCTOR ? { doctorId: { in: doctorIds } } : { userId },
        include: {
          user: { select: { id: true, name: true, email: true } },
          doctor: { include: { user: { select: { id: true, name: true } } } },
          reminders: { orderBy: { createdAt: 'desc' } },
          payment: { select: { status: true, amount: true, updatedAt: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
      prisma.prescription.findMany({
        where: userRole === Role.DOCTOR ? { doctorId: { in: doctorIds } } : { patientId: userId },
        include: {
          patient: { select: { name: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      prisma.message.count({
        where: { receiverId: userId, read: false },
      }),
      prisma.notificationLog.findMany({
        where: { recipientId: userId },
        orderBy: { createdAt: 'desc' },
        take: 15,
      }),
    ]);

    const items: Array<{
      id: string;
      title: string;
      desc: string;
      time: string;
      createdAt: string;
      badge: string;
      href: string;
      type: 'appointment' | 'reminder' | 'prescription' | 'payment' | 'message' | 'security';
      urgent?: boolean;
    }> = [];

    const upcomingCountdowns: Array<{
      appointmentId: string;
      counterpartName: string;
      date: string;
      time: string;
      status: string;
      minutesUntil: number;
      countdownLabel: string;
      href: string;
    }> = [];

    for (const apt of appointments) {
      const doctorDisplay = apt.doctor?.user?.name
        ? `Dr. ${apt.doctor.user.name.replace(/^Dr\.\s*/i, '')}`
        : 'Attending Doctor';
      const counterpartName = userRole === Role.DOCTOR ? apt.user?.name || 'Patient' : doctorDisplay;

      let scheduledUtc: Date | null = apt.scheduledAt;
      if (!scheduledUtc) {
        try {
          scheduledUtc = zonedTimeToUtc(apt.date, apt.time, apt.timezone || DEFAULT_APP_TIMEZONE);
        } catch {
          scheduledUtc = null;
        }
      }

      if (scheduledUtc && (apt.status === 'CONFIRMED' || apt.status === 'PENDING')) {
        const diffMinutes = (scheduledUtc.getTime() - now.getTime()) / (1000 * 60);
        if (diffMinutes >= -10 && diffMinutes <= 48 * 60) {
          const countdownLabel = formatCountdownText(Math.max(0, diffMinutes));
          const isImminent = diffMinutes <= 30;
          upcomingCountdowns.push({
            appointmentId: apt.id,
            counterpartName,
            date: apt.date,
            time: apt.time,
            status: apt.status,
            minutesUntil: Math.round(diffMinutes),
            countdownLabel,
            href: apt.status === 'CONFIRMED' ? `/consultation/${apt.id}` : '/appointments',
          });

          if (apt.status === 'CONFIRMED' && diffMinutes <= 180) {
            items.push({
              id: `countdown_${apt.id}`,
              title: `${isImminent ? 'Starting Soon' : 'Upcoming Consultation'}: ${counterpartName}`,
              desc: `${countdownLabel} (${apt.date} at ${apt.time} IST). Click to enter the telehealth room.`,
              time: countdownLabel,
              createdAt: now.toISOString(),
              badge: isImminent ? 'Urgent Timing Alert' : 'Upcoming',
              href: `/consultation/${apt.id}`,
              type: 'reminder',
              urgent: isImminent,
            });
          }
        }
      }

      items.push({
        id: `appt_${apt.id}`,
        title: `Consultation: ${counterpartName}`,
        desc: `${apt.date} at ${apt.time} • Status: ${apt.status}`,
        time: apt.date,
        createdAt: apt.updatedAt.toISOString(),
        badge: apt.status,
        href: apt.status === 'CONFIRMED' ? `/consultation/${apt.id}` : userRole === Role.DOCTOR ? '/doctor-dashboard/appointments' : '/appointments',
        type: 'appointment',
      });

      for (const rem of apt.reminders || []) {
        if (rem.status === 'SENT') {
          items.push({
            id: `rem_${rem.id}`,
            title: `${rem.reminderType} Reminder Delivered — ${counterpartName}`,
            desc: `Scheduled reminder dispatched before your ${apt.date} ${apt.time} consultation.`,
            time: (rem.sentAt || rem.createdAt).toISOString(),
            createdAt: (rem.sentAt || rem.createdAt).toISOString(),
            badge: `${rem.reminderType} Reminder`,
            href: `/consultation/${apt.id}`,
            type: 'reminder',
          });
        }
      }

      if (apt.payment && apt.payment.status === 'SUCCESS') {
        items.push({
          id: `pay_${apt.id}`,
          title: `Payment Confirmed: ₹${apt.payment.amount}`,
          desc: `Consultation fee settled for ${counterpartName} (${apt.date}).`,
          time: apt.payment.updatedAt.toISOString(),
          createdAt: apt.payment.updatedAt.toISOString(),
          badge: 'Paid',
          href: userRole === Role.DOCTOR ? '/doctor-dashboard/earnings' : '/appointments',
          type: 'payment',
        });
      }
    }

    for (const rx of prescriptions) {
      items.push({
        id: `rx_${rx.id}`,
        title: `Digital E-Prescription: ${rx.diagnosis}`,
        desc:
          userRole === Role.DOCTOR
            ? `Issued for ${rx.patient?.name || 'Patient'}`
            : `Signed digital prescription available in Health Records`,
        time: rx.createdAt.toISOString(),
        createdAt: rx.createdAt.toISOString(),
        badge: 'E-Rx',
        href: '/records',
        type: 'prescription',
      });
    }

    if (unreadMessageCount > 0) {
      items.unshift({
        id: `unread_msgs_${unreadMessageCount}`,
        title: `${unreadMessageCount} Unread Direct Message${unreadMessageCount > 1 ? 's' : ''}`,
        desc: 'New encrypted clinical messages or attachments waiting in Direct Care Desk.',
        time: 'Now',
        createdAt: now.toISOString(),
        badge: `${unreadMessageCount} Unread`,
        href: '/messages',
        type: 'message',
        urgent: true,
      });
    }

    for (const log of emailLogs) {
      if (log.eventType.startsWith('REMINDER_')) continue; // Avoid duplicating appointment reminders above
      items.push({
        id: `nlog_${log.id}`,
        title: log.subject,
        desc: `Notification event: ${log.eventType} (${log.status})`,
        time: log.createdAt.toISOString(),
        createdAt: log.createdAt.toISOString(),
        badge: log.status,
        href: '/notifications',
        type: 'security',
      });
    }

    items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    upcomingCountdowns.sort((a, b) => a.minutesUntil - b.minutesUntil);

    res.status(200).json({
      success: true,
      data: {
        items,
        upcomingCountdowns,
        preferences,
        unreadMessageCount,
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
