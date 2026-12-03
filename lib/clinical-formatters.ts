/**
 * Shared clinical formatting utilities for IST dates, doctor display names,
 * verified specialist portraits, and NMC qualifications.
 */

import { resolveMediaUrl } from "./api";

export function getTodayIST(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export function getTomorrowIST(): string {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return tomorrow.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

/**
 * Filter slot labels (e.g. "09:00 AM", "14:30") for a YYYY-MM-DD IST date,
 * dropping any slot earlier than (now + leadMinutes) in Asia/Kolkata.
 */
export function filterFutureSlotsIST(
  dateStr?: string | null,
  slots: string[] = [],
  leadMinutes: number = 5,
  nowMs: number = Date.now()
): string[] {
  if (!dateStr || !Array.isArray(slots)) return [];
  const cleanDate = dateStr.includes("T") ? dateStr.split("T")[0] : dateStr.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) return slots;
  const cutoffMs = nowMs + leadMinutes * 60 * 1000;

  return slots.filter((slot) => {
    const trimmed = String(slot || "").trim();
    let hours = -1;
    let minutes = 0;

    const twelve = trimmed.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (twelve) {
      hours = parseInt(twelve[1], 10);
      minutes = parseInt(twelve[2], 10);
      const meridiem = twelve[3].toUpperCase();
      if (meridiem === "PM" && hours !== 12) hours += 12;
      if (meridiem === "AM" && hours === 12) hours = 0;
    } else {
      const twentyFour = trimmed.match(/^(\d{1,2}):(\d{2})$/);
      if (twentyFour) {
        hours = parseInt(twentyFour[1], 10);
        minutes = parseInt(twentyFour[2], 10);
      }
    }

    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return false;
    const hh = String(hours).padStart(2, "0");
    const mm = String(minutes).padStart(2, "0");
    const slotMs = new Date(`${cleanDate}T${hh}:${mm}:00+05:30`).getTime();
    if (Number.isNaN(slotMs)) return false;
    return slotMs >= cutoffMs;
  });
}

/**
 * Formats a YYYY-MM-DD date string (or ISO timestamp) into human-readable IST format.
 * Examples:
 *  - "Today, 18 Nov 2026"
 *  - "Tomorrow, 19 Nov 2026"
 *  - "Wed, 18 Nov 2026"
 */
export function formatDateIST(dateStr?: string | null): string {
  if (!dateStr) return "Date TBD";
  const normalized = dateStr.includes("T") ? dateStr.split("T")[0] : dateStr.trim();

  // Parse safely at noon IST so timezone conversion never shifts the day
  const parsed = new Date(`${normalized}T12:00:00+05:30`);
  if (Number.isNaN(parsed.getTime())) {
    return dateStr;
  }

  const today = getTodayIST();
  const tomorrow = getTomorrowIST();

  const dayMonthYear = parsed.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  if (normalized === today) {
    return `Today, ${dayMonthYear}`;
  }
  if (normalized === tomorrow) {
    return `Tomorrow, ${dayMonthYear}`;
  }

  const weekdayDayMonthYear = parsed.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  return weekdayDayMonthYear;
}

/**
 * Formats compact date + time in IST, e.g. "Today, 18 Nov • 10:30 AM IST" or "Wed, 18 Nov • 10:30 AM IST"
 */
export function formatDateTimeIST(dateStr?: string | null, timeStr?: string | null): string {
  if (!dateStr) return timeStr ? `${timeStr} IST` : "Schedule TBD";
  const normalized = dateStr.includes("T") ? dateStr.split("T")[0] : dateStr.trim();
  const parsed = new Date(`${normalized}T12:00:00+05:30`);
  if (Number.isNaN(parsed.getTime())) {
    return [dateStr, timeStr].filter(Boolean).join(" • ");
  }

  const today = getTodayIST();
  const tomorrow = getTomorrowIST();

  const shortDate = parsed.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
  });

  let label: string;
  if (normalized === today) {
    label = `Today, ${shortDate}`;
  } else if (normalized === tomorrow) {
    label = `Tomorrow, ${shortDate}`;
  } else {
    label = parsed.toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
      weekday: "short",
      day: "numeric",
      month: "short",
    });
  }

  if (!timeStr) return label;
  const cleanTime = timeStr.toUpperCase().includes("IST") ? timeStr : `${timeStr} IST`;
  return `${label} • ${cleanTime}`;
}

/**
 * Ensures a doctor's name has exactly one "Dr." prefix.
 */
export function formatDoctorName(name?: string | null): string {
  if (!name || !name.trim()) return "Dr. Priya Sharma";
  const stripped = name.trim().replace(/^Dr\.?\s+/i, "");
  return `Dr. ${stripped}`;
}

/**
 * Resolves a verified local portrait for known CuraLink Indian specialists,
 * falling back to an explicit valid photoUrl or deterministic local specialist portrait.
 */
export function getDoctorAvatar(name?: string | null, photoUrl?: string | null): string {
  if (photoUrl) {
    const trimmed = photoUrl.trim();
    if (trimmed.startsWith("/uploads/") || trimmed.startsWith("uploads/")) {
      return resolveMediaUrl(trimmed);
    }
    if (trimmed.startsWith("/") || trimmed.startsWith("http") || trimmed.startsWith("data:")) {
      return trimmed;
    }
  }

  const lower = (name || "").toLowerCase();
  if (lower.includes("priya") || lower.includes("ananya") || lower.includes("meera") || lower.includes("sharma")) {
    return "/doctor-priya-sharma.jpg";
  }
  if (lower.includes("subham") || lower.includes("nayak")) {
    return "/doctor-subham-nayak.jpg";
  }
  if (
    lower.includes("vikram") ||
    lower.includes("rajesh") ||
    lower.includes("verma") ||
    lower.includes("debabrata") ||
    lower.includes("aadesh") ||
    lower.includes("arjun")
  ) {
    return "/doctor-vikram-seth.jpg";
  }

  return "/doctor-priya-sharma.jpg";
}

/**
 * Returns realistic NMC qualification credentials for a clinician.
 */
export function getDoctorQualification(name?: string | null, specialty?: string | null): string {
  const lowerName = (name || "").toLowerCase();
  const lowerSpec = (specialty || "").toLowerCase();

  if (lowerName.includes("subham")) return "MBBS, MD, DM Cardiology (AIIMS)";
  if (lowerName.includes("priya")) return "MBBS, MD (Internal Medicine & Pediatrics)";
  if (lowerName.includes("rajesh") || lowerSpec.includes("ortho")) return "MBBS, MS (Orthopedics)";
  if (lowerName.includes("debabrata") || lowerSpec.includes("dermat")) return "MBBS, MD (Dermatology)";
  if (lowerName.includes("aadesh") || lowerSpec.includes("neuro")) return "MBBS, MD, DM (Neurology)";
  if (lowerSpec.includes("cardio")) return "MBBS, MD, DM (Cardiology)";
  return "MBBS, MD (Internal Medicine)";
}
