/**
 * Shared IST date & slot time utilities for CuraLink Mobile App.
 * Ensures past time slots in Asia/Kolkata are hidden consistently across booking,
 * doctor discovery, and rescheduling flows regardless of device local timezone.
 */

const IST_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function getTodayISTIso(nowMs: number = Date.now()): string {
  return IST_DATE_FORMATTER.format(new Date(nowMs));
}

export function parseSlotTimeTo24H(timeStr: string): { hours: number; minutes: number } | null {
  const cleaned = timeStr.trim();
  const twelveHourMatch = cleaned.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (twelveHourMatch) {
    let hours = parseInt(twelveHourMatch[1], 10);
    const minutes = parseInt(twelveHourMatch[2], 10);
    const meridiem = twelveHourMatch[3].toUpperCase();
    if (meridiem === 'PM' && hours !== 12) hours += 12;
    if (meridiem === 'AM' && hours === 12) hours = 0;
    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
    return { hours, minutes };
  }

  const twentyFourMatch = cleaned.match(/^(\d{1,2}):(\d{2})$/);
  if (twentyFourMatch) {
    const hours = parseInt(twentyFourMatch[1], 10);
    const minutes = parseInt(twentyFourMatch[2], 10);
    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
    return { hours, minutes };
  }

  return null;
}

export function slotToIstTimestampMs(dateIso: string, slot: string): number | null {
  const cleanDate = dateIso.includes('T') ? dateIso.split('T')[0] : dateIso.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) return null;
  const parsed = parseSlotTimeTo24H(slot);
  if (!parsed) return null;
  const hh = String(parsed.hours).padStart(2, '0');
  const mm = String(parsed.minutes).padStart(2, '0');
  const ts = new Date(`${cleanDate}T${hh}:${mm}:00+05:30`).getTime();
  return Number.isNaN(ts) ? null : ts;
}

export function filterFutureSlotsIST(
  dateIso: string | undefined | null,
  slots: string[] = [],
  leadMinutes: number = 5,
  nowMs: number = Date.now()
): string[] {
  if (!dateIso || !Array.isArray(slots)) return [];
  const cutoffMs = nowMs + leadMinutes * 60 * 1000;
  return slots.filter((slot) => {
    const slotMs = slotToIstTimestampMs(dateIso, slot);
    if (slotMs === null) return false;
    return slotMs >= cutoffMs;
  });
}

export function formatNextAvailableIST(doctor: any, nowMs: number = Date.now()): string {
  const availabilitySlots: Array<{ date: string; slots?: string[] }> = Array.isArray(
    doctor?.availabilitySlots
  )
    ? doctor.availabilitySlots
    : [];

  for (const day of availabilitySlots) {
    const future = filterFutureSlotsIST(day.date, day.slots || [], 5, nowMs);
    if (future.length > 0) {
      const todayIso = getTodayISTIso(nowMs);
      const tmrwIso = getTodayISTIso(nowMs + 24 * 60 * 60 * 1000);
      const dayLabel =
        day.date === todayIso
          ? 'Today'
          : day.date === tmrwIso
          ? 'Tomorrow'
          : day.date;
      return `${dayLabel}, ${future[0]}`;
    }
  }

  if (doctor?.nextAvailableDate && doctor?.nextAvailableTime) {
    const slotMs = slotToIstTimestampMs(doctor.nextAvailableDate, doctor.nextAvailableTime);
    if (slotMs === null || slotMs >= nowMs + 5 * 60 * 1000) {
      return `${doctor.nextAvailableDate}, ${doctor.nextAvailableTime}`;
    }
  }

  return 'Check Calendar';
}
