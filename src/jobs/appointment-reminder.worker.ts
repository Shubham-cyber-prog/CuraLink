import prisma from '../lib/prisma';
import { emailService } from '../services/email/email.service';
import { DEFAULT_APP_TIMEZONE, zonedTimeToUtc } from '../utils/timezone';

export type ReminderLeadType = '24H' | '2H' | '1H' | '30M' | '15M' | '5M';

export const DEFAULT_REMINDER_LEADS: ReminderLeadType[] = ['24H', '2H', '1H', '30M', '15M', '5M'];

interface LeadWindow {
  type: ReminderLeadType;
  minMinutes: number;
  maxMinutes: number;
}

const LEAD_WINDOWS: LeadWindow[] = [
  { type: '24H', minMinutes: 22 * 60, maxMinutes: 25 * 60 },
  { type: '2H', minMinutes: 105, maxMinutes: 135 },
  { type: '1H', minMinutes: 50, maxMinutes: 70 },
  { type: '30M', minMinutes: 25, maxMinutes: 35 },
  { type: '15M', minMinutes: 12, maxMinutes: 18 },
  { type: '5M', minMinutes: 1, maxMinutes: 7 },
];

/**
 * Parses appointment date ('YYYY-MM-DD') and time ('HH:MM AM/PM') into a UTC Date object
 * using the appointment's configured IANA timezone (default Asia/Kolkata).
 */
export function parseAppointmentDateTime(
  dateStr: string,
  timeStr: string,
  timezone = DEFAULT_APP_TIMEZONE
): Date | null {
  try {
    return zonedTimeToUtc(dateStr, timeStr, timezone || DEFAULT_APP_TIMEZONE);
  } catch {
    return null;
  }
}

/**
 * Worker that processes and dispatches multi-stage appointment reminders (24H, 2H, 1H, 30M, 15M, 5M).
 * Idempotently tracks dispatches in appointment_reminders to prevent duplicates.
 */
export class AppointmentReminderWorker {
  private timer: NodeJS.Timeout | null = null;
  private isProcessing = false;

  start(intervalMs = 60 * 1000) { // default 1 minute for accurate 30M/15M/5M timing alerts
    console.log('⏰ [AppointmentReminderWorker] Initialized (1m precision sweep: 24H, 2H, 1H, 30M, 15M, 5M).');
    setTimeout(() => this.processReminders().catch((err) => console.error('[AppointmentReminderWorker] Initial scan error:', err)), 5000);
    this.timer = setInterval(() => this.processReminders().catch((err) => console.error('[AppointmentReminderWorker] Interval error:', err)), intervalMs);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async getUserEnabledLeads(userId: string): Promise<Set<ReminderLeadType> | null> {
    try {
      const latestPref = await prisma.auditLog.findFirst({
        where: { userId, action: 'NOTIFICATION_PREFERENCES' },
        orderBy: { createdAt: 'desc' },
      });
      if (!latestPref?.metadata) return new Set(DEFAULT_REMINDER_LEADS);

      const parsed = JSON.parse(latestPref.metadata);
      if (parsed.emailReminders === false) {
        return null;
      }
      if (Array.isArray(parsed.leadTimings)) {
        return new Set(
          parsed.leadTimings.filter((t: string): t is ReminderLeadType =>
            DEFAULT_REMINDER_LEADS.includes(t as ReminderLeadType)
          )
        );
      }
      return new Set(DEFAULT_REMINDER_LEADS);
    } catch {
      return new Set(DEFAULT_REMINDER_LEADS);
    }
  }

  async processReminders() {
    if (this.isProcessing) return;
    this.isProcessing = true;

    try {
      const now = new Date();
      const todayStr = now.toLocaleDateString('en-CA', { timeZone: DEFAULT_APP_TIMEZONE });
      const tomorrowStr = new Date(now.getTime() + 24 * 60 * 60 * 1000).toLocaleDateString('en-CA', {
        timeZone: DEFAULT_APP_TIMEZONE,
      });

      const appointments = await prisma.appointment.findMany({
        where: {
          status: 'CONFIRMED',
          date: { in: [todayStr, tomorrowStr] },
        },
        include: {
          reminders: true,
        },
      });

      for (const apt of appointments) {
        const aptDateTime =
          apt.scheduledAt || parseAppointmentDateTime(apt.date, apt.time, apt.timezone || DEFAULT_APP_TIMEZONE);
        if (!aptDateTime) continue;

        const diffMinutes = (aptDateTime.getTime() - now.getTime()) / (1000 * 60);
        if (diffMinutes <= 0) continue;

        const enabledLeads = await this.getUserEnabledLeads(apt.userId);
        if (!enabledLeads || enabledLeads.size === 0) continue;

        for (const win of LEAD_WINDOWS) {
          if (!enabledLeads.has(win.type)) continue;
          if (diffMinutes >= win.minMinutes && diffMinutes <= win.maxMinutes) {
            await this.dispatchReminder(apt.id, win.type, aptDateTime);
          }
        }
      }
    } catch (err: any) {
      console.error('[AppointmentReminderWorker] Error in reminder sweep:', err?.message || err);
    } finally {
      this.isProcessing = false;
    }
  }

  private async dispatchReminder(appointmentId: string, reminderType: ReminderLeadType, aptDateTime: Date) {
    try {
      const existing = await prisma.appointmentReminder.findUnique({
        where: {
          appointmentId_reminderType: {
            appointmentId,
            reminderType,
          },
        },
      });

      if (existing) {
        return;
      }

      const reminder = await prisma.appointmentReminder.create({
        data: {
          appointmentId,
          reminderType,
          scheduledFor: aptDateTime,
          status: 'PENDING',
        },
      });

      await emailService.sendAppointmentReminderEmail(appointmentId, reminderType);

      await prisma.appointmentReminder.update({
        where: { id: reminder.id },
        data: {
          status: 'SENT',
          sentAt: new Date(),
        },
      });

      console.log(`[AppointmentReminderWorker] Dispatched ${reminderType} reminder for appointment ${appointmentId}`);
    } catch (err: any) {
      if (err?.code === 'P2002') {
        return;
      }
      console.error(`[AppointmentReminderWorker] Failed to dispatch ${reminderType} reminder for ${appointmentId}:`, err?.message || err);
    }
  }
}

export const appointmentReminderWorker = new AppointmentReminderWorker();
