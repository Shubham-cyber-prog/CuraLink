import prisma from '../lib/prisma';
import { NotFoundError, BadRequestError } from '../utils/errors';
import { invalidateDoctorsCache } from '../lib/cache/doctors.cache';
import {
  zonedTimeToUtc,
  isIntervalOverlapping,
  DEFAULT_APP_TIMEZONE,
} from '../utils/timezone';

export interface DayShiftConfig {
  key: 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT' | 'SUN';
  label: string;
  active: boolean;
  morningStart: string; // "09:00" (24h HH:mm)
  morningEnd: string;   // "13:00"
  eveningStart: string; // "16:00"
  eveningEnd: string;   // "20:00"
  eveningEnabled: boolean;
}

export interface DoctorScheduleConfig {
  days: DayShiftConfig[];
  slotDurationMinutes: number; // 15 | 20 | 30 | 45 | 60
  bufferMinutes: number;       // 0 | 5 | 10 | 15
  vacationMode: boolean;
  acceptingEmergency: boolean;
  blockedDates: string[];      // YYYY-MM-DD dates marked clinic-closed / leave
  customDateSlots: Record<string, string[]>; // Specific YYYY-MM-DD -> ["10:00 AM", "03:00 PM"] decided by doctor
}

const SCHEDULE_CONFIG_REGEX = /<!--CURALINK_SCHEDULE_CONFIG:([\s\S]*?)-->/;

const DEFAULT_DAYS: DayShiftConfig[] = [
  { key: 'MON', label: 'Monday', active: true, morningStart: '09:00', morningEnd: '13:00', eveningStart: '16:00', eveningEnd: '19:30', eveningEnabled: true },
  { key: 'TUE', label: 'Tuesday', active: true, morningStart: '09:00', morningEnd: '13:00', eveningStart: '16:00', eveningEnd: '19:30', eveningEnabled: true },
  { key: 'WED', label: 'Wednesday', active: true, morningStart: '09:00', morningEnd: '13:00', eveningStart: '16:00', eveningEnd: '19:30', eveningEnabled: true },
  { key: 'THU', label: 'Thursday', active: true, morningStart: '09:00', morningEnd: '13:00', eveningStart: '16:00', eveningEnd: '19:30', eveningEnabled: true },
  { key: 'FRI', label: 'Friday', active: true, morningStart: '09:00', morningEnd: '13:00', eveningStart: '16:00', eveningEnd: '19:30', eveningEnabled: true },
  { key: 'SAT', label: 'Saturday', active: true, morningStart: '10:00', morningEnd: '14:00', eveningStart: '16:00', eveningEnd: '18:00', eveningEnabled: false },
  { key: 'SUN', label: 'Sunday', active: false, morningStart: '10:00', morningEnd: '13:00', eveningStart: '17:00', eveningEnd: '19:00', eveningEnabled: false },
];

const JS_DAY_TO_KEY: Array<DayShiftConfig['key']> = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

function toMinutes(hhmm: string): number | null {
  const match = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

function format12HourSlot(totalMinutes: number): string {
  const h24 = Math.floor(totalMinutes / 60) % 24;
  const mins = totalMinutes % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')} ${period}`;
}

function parseSlotTimeMinutes(slotLabel: string): number {
  const m = slotLabel.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return 0;
  let h = parseInt(m[1], 10);
  const mins = parseInt(m[2], 10);
  const mod = m[3].toUpperCase();
  if (mod === 'PM' && h < 12) h += 12;
  if (mod === 'AM' && h === 12) h = 0;
  return h * 60 + mins;
}

export class DoctorScheduleService {
  getDefaultConfig(): DoctorScheduleConfig {
    return {
      days: DEFAULT_DAYS.map((d) => ({ ...d })),
      slotDurationMinutes: 30,
      bufferMinutes: 0,
      vacationMode: false,
      acceptingEmergency: true,
      blockedDates: [],
      customDateSlots: {},
    };
  }

  parseScheduleConfig(bio: string | null | undefined): DoctorScheduleConfig {
    const defaults = this.getDefaultConfig();
    if (!bio) return defaults;

    const match = bio.match(SCHEDULE_CONFIG_REGEX);
    if (!match || !match[1]) return defaults;

    try {
      const parsed = JSON.parse(match[1]);
      return {
        ...defaults,
        ...parsed,
        days: Array.isArray(parsed.days) && parsed.days.length === 7 ? parsed.days : defaults.days,
        blockedDates: Array.isArray(parsed.blockedDates) ? parsed.blockedDates : [],
        customDateSlots:
          parsed.customDateSlots && typeof parsed.customDateSlots === 'object'
            ? parsed.customDateSlots
            : {},
      };
    } catch {
      return defaults;
    }
  }

  serializeBioWithSchedule(
    currentBio: string | null | undefined,
    schedule: DoctorScheduleConfig
  ): string {
    const cleanWithoutSchedule = (currentBio || '').replace(SCHEDULE_CONFIG_REGEX, '').trim();
    return `${cleanWithoutSchedule}\n\n<!--CURALINK_SCHEDULE_CONFIG:${JSON.stringify(schedule)}-->`.trim();
  }

  stripScheduleConfig(bio: string | null | undefined): string {
    if (!bio) return '';
    return bio.replace(SCHEDULE_CONFIG_REGEX, '').trim();
  }

  /**
   * Generates all unbooked slots for a specific YYYY-MM-DD date strictly governed by doctor's schedule.
   */
  generateConfiguredSlotsForDate(config: DoctorScheduleConfig, dateStr: string): string[] {
    if (config.vacationMode) return [];
    if (config.blockedDates.includes(dateStr)) return [];

    // 1. Explicit date override defined by the doctor (highest precedence)
    if (Array.isArray(config.customDateSlots[dateStr])) {
      const unique = Array.from(new Set(config.customDateSlots[dateStr].map((s) => s.trim()).filter(Boolean)));
      return unique.sort((a, b) => parseSlotTimeMinutes(a) - parseSlotTimeMinutes(b));
    }

    // 2. Compute weekday shift slots from weekly timetable
    const [y, m, d] = dateStr.split('-').map(Number);
    if (!y || !m || !d) return [];
    const jsDate = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    const dayKey = JS_DAY_TO_KEY[jsDate.getUTCDay()];
    const dayConfig = config.days.find((item) => item.key === dayKey);

    if (!dayConfig || !dayConfig.active) return [];

    const step = Math.max(15, (config.slotDurationMinutes || 30) + (config.bufferMinutes || 0));
    const slots: string[] = [];

    const addWindow = (startStr: string, endStr: string) => {
      const startMin = toMinutes(startStr);
      const endMin = toMinutes(endStr);
      if (startMin === null || endMin === null || endMin <= startMin) return;
      for (let t = startMin; t + (config.slotDurationMinutes || 30) <= endMin; t += step) {
        slots.push(format12HourSlot(t));
      }
    };

    addWindow(dayConfig.morningStart, dayConfig.morningEnd);
    if (dayConfig.eveningEnabled) {
      addWindow(dayConfig.eveningStart, dayConfig.eveningEnd);
    }

    return slots;
  }

  /**
   * Compute live available slots for a date after subtracting active DB appointments and expired times today.
   */
  async getAvailableSlotsForDate(
    doctorUserId: string,
    date: string,
    timezone = DEFAULT_APP_TIMEZONE
  ): Promise<{
    allSlots: string[];
    availableSlots: string[];
    bookedSlots: string[];
    slotDurationMinutes: number;
    isBlockedOrClosed: boolean;
    vacationMode: boolean;
  }> {
    const doctorProfile = await prisma.doctorProfile.findFirst({
      where: {
        OR: [{ userId: doctorUserId }, { id: doctorUserId }],
      },
    });

    if (!doctorProfile) {
      throw new NotFoundError('Doctor not found');
    }

    const config = this.parseScheduleConfig(doctorProfile.bio);
    const allSlots = this.generateConfiguredSlotsForDate(config, date);

    if (allSlots.length === 0) {
      return {
        allSlots: [],
        availableSlots: [],
        bookedSlots: [],
        slotDurationMinutes: config.slotDurationMinutes || 30,
        isBlockedOrClosed: true,
        vacationMode: config.vacationMode,
      };
    }

    const doctorIds = [doctorProfile.userId, doctorProfile.id];
    const bookedAppointments = await prisma.appointment.findMany({
      where: {
        doctorId: { in: doctorIds },
        date,
        status: { not: 'CANCELLED' },
      },
      select: { time: true, scheduledAt: true, endTime: true, status: true, createdAt: true },
    });

    const bookedSlots: string[] = [];
    const availableSlots: string[] = [];
    const nowMs = Date.now();
    const todayIst = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const PENDING_TIMEOUT_MS = 15 * 60 * 1000;

    // Stale abandoned PENDING appointments (> 15 mins) should not block the doctor's calendar
    const activeBookings = bookedAppointments.filter((appt) => {
      const anyAppt = appt as { status?: string; createdAt?: Date };
      if (anyAppt.status === 'CANCELLED') return false;
      if (anyAppt.status === 'PENDING' && anyAppt.createdAt) {
        return nowMs - new Date(anyAppt.createdAt).getTime() <= PENDING_TIMEOUT_MS;
      }
      return true;
    });

    for (const slot of allSlots) {
      const slotStartUtc = zonedTimeToUtc(date, slot, timezone);
      if (!slotStartUtc) continue;

      const slotDurationMs = (config.slotDurationMinutes || 30) * 60 * 1000;
      const slotEndUtc = new Date(slotStartUtc.getTime() + slotDurationMs);

      const isBooked = activeBookings.some((appt) => {
        if (appt.scheduledAt && appt.endTime) {
          return isIntervalOverlapping(slotStartUtc, slotEndUtc, appt.scheduledAt, appt.endTime);
        }
        return appt.time.toLowerCase() === slot.toLowerCase();
      });

      const isPastSlot = slotStartUtc.getTime() < nowMs + 5 * 60 * 1000;

      if (isBooked) {
        bookedSlots.push(slot);
      } else if (!isPastSlot) {
        availableSlots.push(slot);
      }
    }

    return {
      allSlots,
      availableSlots,
      bookedSlots,
      slotDurationMinutes: config.slotDurationMinutes || 30,
      isBlockedOrClosed: false,
      vacationMode: config.vacationMode,
    };
  }

  /**
   * Filter an array of slot strings (e.g. "09:00 AM") for a YYYY-MM-DD date,
   * removing any slot whose start timestamp has already passed (+ lead buffer) using pure UTC math.
   */
  filterUpcomingSlots(
    date: string,
    slots: string[],
    timezone: string = DEFAULT_APP_TIMEZONE,
    nowMs: number = Date.now(),
    leadMinutes: number = 5
  ): string[] {
    const cutoffMs = nowMs + leadMinutes * 60 * 1000;
    return slots.filter((slot) => {
      const slotStartUtc = zonedTimeToUtc(date, slot, timezone);
      if (!slotStartUtc) return false;
      return slotStartUtc.getTime() >= cutoffMs;
    });
  }

  /**
   * Build upcoming multi-day availability calendar for doctor cards and booking flow,
   * strictly excluding elapsed slots in Asia/Kolkata (IST).
   */
  buildUpcomingScheduleSummary(bio: string | null | undefined, daysAhead = 7): Array<{ date: string; slots: string[] }> {
    const config = this.parseScheduleConfig(bio);
    const result: Array<{ date: string; slots: string[] }> = [];
    const nowMs = Date.now();

    for (let i = 0; i < daysAhead + 10 && result.length < daysAhead; i++) {
      const d = new Date(nowMs + i * 86400000);
      const dateStr = d.toLocaleDateString('en-CA', { timeZone: DEFAULT_APP_TIMEZONE });
      const configuredSlots = this.generateConfiguredSlotsForDate(config, dateStr);
      const openSlots = this.filterUpcomingSlots(dateStr, configuredSlots, DEFAULT_APP_TIMEZONE, nowMs, 5);
      if (openSlots.length > 0) {
        result.push({ date: dateStr, slots: openSlots });
      }
    }

    return result;
  }

  async getDoctorSchedule(doctorUserId: string): Promise<DoctorScheduleConfig> {
    const profile = await prisma.doctorProfile.findFirst({
      where: {
        OR: [{ userId: doctorUserId }, { id: doctorUserId }],
      },
    });
    if (!profile) {
      throw new NotFoundError('Doctor profile not found');
    }
    return this.parseScheduleConfig(profile.bio);
  }

  async updateDoctorSchedule(
    doctorUserId: string,
    input: Partial<DoctorScheduleConfig>
  ): Promise<DoctorScheduleConfig> {
    const profile = await prisma.doctorProfile.findFirst({
      where: {
        OR: [{ userId: doctorUserId }, { id: doctorUserId }],
      },
    });
    if (!profile) {
      throw new NotFoundError('Doctor profile not found');
    }

    const current = this.parseScheduleConfig(profile.bio);
    const merged: DoctorScheduleConfig = {
      ...current,
      ...input,
      days: Array.isArray(input.days) && input.days.length === 7 ? input.days : current.days,
      blockedDates: Array.isArray(input.blockedDates)
        ? Array.from(new Set(input.blockedDates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))))
        : current.blockedDates,
      customDateSlots:
        input.customDateSlots && typeof input.customDateSlots === 'object'
          ? input.customDateSlots
          : current.customDateSlots,
      slotDurationMinutes:
        typeof input.slotDurationMinutes === 'number' &&
        input.slotDurationMinutes >= 10 &&
        input.slotDurationMinutes <= 120
          ? input.slotDurationMinutes
          : current.slotDurationMinutes,
      bufferMinutes:
        typeof input.bufferMinutes === 'number' &&
        input.bufferMinutes >= 0 &&
        input.bufferMinutes <= 60
          ? input.bufferMinutes
          : current.bufferMinutes,
    };

    const updatedBio = this.serializeBioWithSchedule(profile.bio, merged);
    await prisma.doctorProfile.update({
      where: { id: profile.id },
      data: { bio: updatedBio },
    });

    invalidateDoctorsCache();
    return merged;
  }

  async addOrUpdateCustomDateSlot(
    doctorUserId: string,
    date: string,
    time: string
  ): Promise<DoctorScheduleConfig> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new BadRequestError('Invalid date format. Use YYYY-MM-DD.');
    }
    if (!/^\d{1,2}:\d{2}\s*(AM|PM)$/i.test(time.trim())) {
      throw new BadRequestError('Invalid slot time format (e.g., 03:00 PM).');
    }

    const current = await this.getDoctorSchedule(doctorUserId);
    const existingForDate = Array.isArray(current.customDateSlots[date])
      ? current.customDateSlots[date]
      : this.generateConfiguredSlotsForDate(current, date);

    const normalizedTime = time.trim().toUpperCase().replace(/\s+/, ' ');
    const updatedForDate = Array.from(new Set([...existingForDate, normalizedTime])).sort(
      (a, b) => parseSlotTimeMinutes(a) - parseSlotTimeMinutes(b)
    );

    const updatedBlocked = current.blockedDates.filter((d) => d !== date);
    return this.updateDoctorSchedule(doctorUserId, {
      blockedDates: updatedBlocked,
      customDateSlots: {
        ...current.customDateSlots,
        [date]: updatedForDate,
      },
    });
  }
}

export const doctorScheduleService = new DoctorScheduleService();
