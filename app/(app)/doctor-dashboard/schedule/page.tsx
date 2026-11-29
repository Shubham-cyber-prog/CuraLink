"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import {
  Clock,
  Calendar,
  CheckCircle2,
  AlertCircle,
  Plus,
  RefreshCw,
  Video,
  Building2,
  ChevronRight,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Moon,
  Coffee,
  Check,
  Trash2,
  CalendarOff,
  Loader2,
  Save,
  Sparkles,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { api } from "@/lib/api";

export interface DayShiftConfig {
  key: "MON" | "TUE" | "WED" | "THU" | "FRI" | "SAT" | "SUN";
  label: string;
  active: boolean;
  morningStart: string;
  morningEnd: string;
  eveningStart: string;
  eveningEnd: string;
  eveningEnabled: boolean;
}

export interface DoctorScheduleConfig {
  days: DayShiftConfig[];
  slotDurationMinutes: number;
  bufferMinutes: number;
  vacationMode: boolean;
  acceptingEmergency: boolean;
  blockedDates: string[];
  customDateSlots: Record<string, string[]>;
}

interface RealAppointmentItem {
  id: string;
  patientName: string;
  date: string;
  time: string;
  type: string;
  status: string;
}

const DEFAULT_DAYS: DayShiftConfig[] = [
  { key: "MON", label: "Monday", active: true, morningStart: "09:00", morningEnd: "13:00", eveningStart: "16:00", eveningEnd: "19:30", eveningEnabled: true },
  { key: "TUE", label: "Tuesday", active: true, morningStart: "09:00", morningEnd: "13:00", eveningStart: "16:00", eveningEnd: "19:30", eveningEnabled: true },
  { key: "WED", label: "Wednesday", active: true, morningStart: "09:00", morningEnd: "13:00", eveningStart: "16:00", eveningEnd: "19:30", eveningEnabled: true },
  { key: "THU", label: "Thursday", active: true, morningStart: "09:00", morningEnd: "13:00", eveningStart: "16:00", eveningEnd: "19:30", eveningEnabled: true },
  { key: "FRI", label: "Friday", active: true, morningStart: "09:00", morningEnd: "13:00", eveningStart: "16:00", eveningEnd: "19:30", eveningEnabled: true },
  { key: "SAT", label: "Saturday", active: true, morningStart: "10:00", morningEnd: "14:00", eveningStart: "16:00", eveningEnd: "18:00", eveningEnabled: false },
  { key: "SUN", label: "Sunday", active: false, morningStart: "10:00", morningEnd: "13:00", eveningStart: "17:00", eveningEnd: "19:00", eveningEnabled: false },
];

const JS_DAY_TO_KEY: Array<DayShiftConfig["key"]> = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

function toMinutes(hhmm: string): number | null {
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = parseInt(m[1], 10);
  const mins = parseInt(m[2], 10);
  if (h < 0 || h > 23 || mins < 0 || mins > 59) return null;
  return h * 60 + mins;
}

function format12HourSlot(totalMinutes: number): string {
  const h24 = Math.floor(totalMinutes / 60) % 24;
  const mins = totalMinutes % 60;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12.toString().padStart(2, "0")}:${mins.toString().padStart(2, "0")} ${period}`;
}

function parseSlotTimeTo12h(timeValue: string): string {
  const clean = timeValue.trim();
  if (/^\d{1,2}:\d{2}\s*(AM|PM)$/i.test(clean)) {
    const m = clean.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)!;
    return `${m[1].padStart(2, "0")}:${m[2]} ${m[3].toUpperCase()}`;
  }
  const mins = toMinutes(clean);
  if (mins !== null) return format12HourSlot(mins);
  return clean;
}

function computePreviewSlots(config: DoctorScheduleConfig, dateStr: string): string[] {
  if (config.vacationMode || config.blockedDates.includes(dateStr)) return [];
  const custom = config.customDateSlots[dateStr];
  if (Array.isArray(custom) && custom.length > 0) return custom;

  const parsed = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return [];
  const dayKey = JS_DAY_TO_KEY[parsed.getDay()];
  const dayCfg = config.days.find((d) => d.key === dayKey);
  if (!dayCfg || !dayCfg.active) return [];

  const step = Math.max(10, (config.slotDurationMinutes || 30) + (config.bufferMinutes || 0));
  const out: string[] = [];

  const appendWindow = (startStr: string, endStr: string) => {
    const s = toMinutes(startStr);
    const e = toMinutes(endStr);
    if (s === null || e === null || s >= e) return;
    for (let cursor = s; cursor + config.slotDurationMinutes <= e; cursor += step) {
      out.push(format12HourSlot(cursor));
    }
  };

  appendWindow(dayCfg.morningStart, dayCfg.morningEnd);
  if (dayCfg.eveningEnabled) {
    appendWindow(dayCfg.eveningStart, dayCfg.eveningEnd);
  }
  return out;
}

export default function DoctorSchedulePage() {
  const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

  const [days, setDays] = useState<DayShiftConfig[]>(DEFAULT_DAYS);
  const [slotDuration, setSlotDuration] = useState<number>(30);
  const [bufferTime, setBufferTime] = useState<number>(0);
  const [acceptingEmergency, setAcceptingEmergency] = useState<boolean>(true);
  const [isVacationMode, setIsVacationMode] = useState<boolean>(false);
  const [blockedDates, setBlockedDates] = useState<string[]>([]);
  const [customDateSlots, setCustomDateSlots] = useState<Record<string, string[]>>({});

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [savedSuccess, setSavedSuccess] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [todayQueue, setTodayQueue] = useState<RealAppointmentItem[]>([]);
  const [previewDate, setPreviewDate] = useState<string>(todayStr);
  const [newBlockedDate, setNewBlockedDate] = useState<string>(todayStr);

  // Add Custom Date Slot Modal
  const [newSlotModalOpen, setNewSlotModalOpen] = useState(false);
  const [newSlotDate, setNewSlotDate] = useState<string>(todayStr);
  const [newSlotTimeInput, setNewSlotTimeInput] = useState<string>("15:00");
  const [isAddingCustomSlot, setIsAddingCustomSlot] = useState(false);

  const loadScheduleData = useCallback(async () => {
    setIsLoading(true);
    setErrorBanner(null);
    try {
      const [schedRes, apptsRes] = await Promise.all([
        api.get<DoctorScheduleConfig>("/doctor/me/schedule"),
        api.get<RealAppointmentItem[]>("/doctor/me/appointments?limit=50"),
      ]);

      if (schedRes?.success && schedRes.data) {
        const cfg = schedRes.data;
        if (Array.isArray(cfg.days) && cfg.days.length === 7) setDays(cfg.days);
        setSlotDuration(cfg.slotDurationMinutes || 30);
        setBufferTime(typeof cfg.bufferMinutes === "number" ? cfg.bufferMinutes : 0);
        setAcceptingEmergency(cfg.acceptingEmergency !== false);
        setIsVacationMode(Boolean(cfg.vacationMode));
        setBlockedDates(Array.isArray(cfg.blockedDates) ? cfg.blockedDates : []);
        setCustomDateSlots(
          cfg.customDateSlots && typeof cfg.customDateSlots === "object" ? cfg.customDateSlots : {}
        );
      } else {
        setErrorBanner(schedRes?.message || "Could not load your saved schedule configuration.");
      }

      if (apptsRes?.success && Array.isArray(apptsRes.data)) {
        const todays = apptsRes.data.filter(
          (a) => a.date === todayStr && a.status !== "CANCELLED"
        );
        setTodayQueue(todays);
      }
    } catch (err: any) {
      setErrorBanner(err?.message || "Failed to connect to the schedule service.");
    } finally {
      setIsLoading(false);
    }
  }, [todayStr]);

  useEffect(() => {
    loadScheduleData();
  }, [loadScheduleData]);

  const currentConfig: DoctorScheduleConfig = useMemo(
    () => ({
      days,
      slotDurationMinutes: slotDuration,
      bufferMinutes: bufferTime,
      vacationMode: isVacationMode,
      acceptingEmergency,
      blockedDates,
      customDateSlots,
    }),
    [days, slotDuration, bufferTime, isVacationMode, acceptingEmergency, blockedDates, customDateSlots]
  );

  const previewSlots = useMemo(
    () => computePreviewSlots(currentConfig, previewDate),
    [currentConfig, previewDate]
  );

  const toggleDay = (key: DayShiftConfig["key"]) => {
    setDays((prev) => prev.map((d) => (d.key === key ? { ...d, active: !d.active } : d)));
  };

  const updateDayField = <K extends keyof DayShiftConfig>(
    key: DayShiftConfig["key"],
    field: K,
    value: DayShiftConfig[K]
  ) => {
    setDays((prev) => prev.map((d) => (d.key === key ? { ...d, [field]: value } : d)));
  };

  const persistConfig = async (override?: DoctorScheduleConfig, successText?: string) => {
    setIsSaving(true);
    setErrorBanner(null);
    try {
      const payload = override || currentConfig;
      const res = await api.put<DoctorScheduleConfig>("/doctor/me/schedule", payload);
      if (res?.success && res.data) {
        const cfg = res.data;
        if (Array.isArray(cfg.days) && cfg.days.length === 7) setDays(cfg.days);
        setSlotDuration(cfg.slotDurationMinutes);
        setBufferTime(cfg.bufferMinutes);
        setIsVacationMode(cfg.vacationMode);
        setAcceptingEmergency(cfg.acceptingEmergency);
        setBlockedDates(cfg.blockedDates);
        setCustomDateSlots(cfg.customDateSlots || {});
        setSavedSuccess(
          successText || "Schedule saved to database and synced with live patient booking."
        );
        setTimeout(() => setSavedSuccess(null), 4000);
      } else {
        setErrorBanner(res?.message || "Failed to save schedule changes.");
      }
    } catch (err: any) {
      setErrorBanner(err?.message || "Unable to save schedule changes.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveSchedule = () => {
    persistConfig();
  };

  const handleAddBlockedDate = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newBlockedDate)) return;
    if (blockedDates.includes(newBlockedDate)) return;
    const nextBlocked = [...blockedDates, newBlockedDate].sort();
    setBlockedDates(nextBlocked);
    persistConfig(
      { ...currentConfig, blockedDates: nextBlocked },
      `Marked ${newBlockedDate} as blocked / clinic closed.`
    );
  };

  const handleRemoveBlockedDate = (dateToRemove: string) => {
    const nextBlocked = blockedDates.filter((d) => d !== dateToRemove);
    setBlockedDates(nextBlocked);
    persistConfig(
      { ...currentConfig, blockedDates: nextBlocked },
      `Re-opened ${dateToRemove} for patient bookings.`
    );
  };

  const handleAddSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSlotDate || !newSlotTimeInput) return;
    const formatted12h = parseSlotTimeTo12h(newSlotTimeInput);
    setIsAddingCustomSlot(true);
    setErrorBanner(null);
    try {
      const res = await api.post<DoctorScheduleConfig>("/doctor/me/schedule/custom-slot", {
        date: newSlotDate,
        time: formatted12h,
      });
      if (res?.success && res.data) {
        setCustomDateSlots(res.data.customDateSlots || {});
        setPreviewDate(newSlotDate);
        setNewSlotModalOpen(false);
        setSavedSuccess(`Added slot ${formatted12h} on ${newSlotDate} to live booking calendar.`);
        setTimeout(() => setSavedSuccess(null), 4000);
      } else {
        setErrorBanner(res?.message || "Failed to add custom slot.");
      }
    } catch (err: any) {
      setErrorBanner(err?.message || "Unable to add custom slot.");
    } finally {
      setIsAddingCustomSlot(false);
    }
  };

  const handleRemoveCustomSlot = (dateKey: string, slotToRemove: string) => {
    const existing = customDateSlots[dateKey] || [];
    const remaining = existing.filter((s) => s !== slotToRemove);
    const updatedMap = { ...customDateSlots };
    if (remaining.length > 0) {
      updatedMap[dateKey] = remaining;
    } else {
      delete updatedMap[dateKey];
    }
    setCustomDateSlots(updatedMap);
    persistConfig(
      { ...currentConfig, customDateSlots: updatedMap },
      `Removed custom slot ${slotToRemove} on ${dateKey}.`
    );
  };

  const customDateEntries = Object.entries(customDateSlots).sort(([a], [b]) => a.localeCompare(b));

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#071320] text-[#0B1F33] dark:text-slate-100 pb-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6">
        {/* Navigation Breadcrumb */}
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <Link href="/doctor-dashboard" className="hover:text-[#006D77] transition-colors">
            Doctor Cockpit
          </Link>
          <ChevronRight className="h-3 w-3" />
          <span className="font-semibold text-[#006D77] dark:text-[#83C5BE]">
            Availability &amp; Calendar Manager
          </span>
        </div>

        {/* ── 1. HEADER ── */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0B1F33] dark:text-white">
              Consultation Hours &amp; Slot Rules
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
              You decide exact operating days, session times, consultation duration, blocked dates, and custom slots shown live to patients.
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={loadScheduleData}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1F33] px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin text-[#006D77]" : ""}`} />
              <span>Sync</span>
            </button>
            <button
              type="button"
              onClick={() => setNewSlotModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-2xl border border-[#006D77]/30 bg-teal-50/70 dark:bg-teal-950/40 px-4 py-2.5 text-xs font-bold text-[#006D77] dark:text-[#83C5BE] hover:bg-teal-100/70 transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Open Custom Date Slot</span>
            </button>
            <button
              type="button"
              onClick={handleSaveSchedule}
              disabled={isSaving || isLoading}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-[#006D77] hover:bg-[#005159] disabled:opacity-60 text-white px-5 py-2.5 text-xs font-bold shadow-sm transition-all cursor-pointer"
            >
              {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span>{isSaving ? "Saving..." : "Save Schedule"}</span>
            </button>
          </div>
        </div>

        {/* Status Toast & Errors */}
        {errorBanner && (
          <div className="rounded-2xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-4 text-xs font-semibold text-rose-700 dark:text-rose-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
              <span>{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={loadScheduleData}
              className="px-3 py-1 rounded-xl bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        <AnimatePresence>
          {savedSuccess && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-4 text-xs font-semibold text-emerald-800 dark:text-emerald-200 flex items-center gap-3 shadow-xs"
            >
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
              <span>{savedSuccess}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── 2. TWO COLUMN GRID ── */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT: Weekly Schedule & Block Controls (8 cols) */}
          <div className="lg:col-span-8 space-y-6">
            {/* Vacation Mode & Guardrails Bar */}
            <div className="rounded-3xl bg-white dark:bg-[#0B1F33] border border-slate-200/80 dark:border-slate-800 p-6 shadow-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800/80">
                <div className="flex items-start gap-3">
                  <div className="h-10 w-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 flex items-center justify-center text-[#006D77] dark:text-[#83C5BE] shrink-0">
                    <SlidersHorizontal className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-[#0B1F33] dark:text-white">
                      Slot Duration, Rest Buffer &amp; Guardrails
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Automatically slices your morning and evening OPD shifts into live bookable intervals.
                    </p>
                  </div>
                </div>

                {/* Vacation Mode Switch */}
                <button
                  type="button"
                  onClick={() => setIsVacationMode((v) => !v)}
                  className={`flex items-center gap-2.5 px-4 py-2 rounded-2xl border text-xs font-bold transition-all cursor-pointer ${
                    isVacationMode
                      ? "bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300"
                      : "bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  <Coffee className="h-4 w-4" />
                  <span>{isVacationMode ? "Vacation Mode: ON (Bookings Paused)" : "Vacation Mode: OFF"}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-5">
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-2">
                    Consultation Duration
                  </label>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {[15, 20, 30, 45, 60].map((min) => (
                      <button
                        key={min}
                        type="button"
                        onClick={() => setSlotDuration(min)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                          slotDuration === min
                            ? "bg-[#006D77] text-white shadow-xs"
                            : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200"
                        }`}
                      >
                        {min}m
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-2">
                    Rest Buffer Between Visits
                  </label>
                  <div className="flex items-center gap-1.5">
                    {[0, 5, 10, 15].map((buf) => (
                      <button
                        key={buf}
                        type="button"
                        onClick={() => setBufferTime(buf)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                          bufferTime === buf
                            ? "bg-[#006D77] text-white shadow-xs"
                            : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200"
                        }`}
                      >
                        {buf}m
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-2">
                    Urgent Priority Triage
                  </label>
                  <button
                    type="button"
                    onClick={() => setAcceptingEmergency((e) => !e)}
                    className={`w-full py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-between transition-all cursor-pointer ${
                      acceptingEmergency
                        ? "bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300"
                        : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500"
                    }`}
                  >
                    <span>Accept Emergency Consults</span>
                    {acceptingEmergency && <Check className="h-4 w-4 text-emerald-600" />}
                  </button>
                </div>
              </div>
            </div>

            {/* Weekly Shift Matrix */}
            <div className="rounded-3xl bg-white dark:bg-[#0B1F33] border border-slate-200/80 dark:border-slate-800 p-6 shadow-xs">
              <div className="flex items-center justify-between mb-5">
                <div>
                  <h2 className="text-base font-bold text-[#0B1F33] dark:text-white">
                    Weekly OPD Operating Hours
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Pick exact start and end times for morning and evening shifts on each day of the week.
                  </p>
                </div>
              </div>

              {isLoading ? (
                <div className="space-y-3 py-4">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-14 rounded-2xl bg-slate-100 dark:bg-slate-800/50 animate-pulse" />
                  ))}
                </div>
              ) : (
                <div className="space-y-3">
                  {days.map((day) => (
                    <div
                      key={day.key}
                      className={`p-4 rounded-2xl border transition-all flex flex-col xl:flex-row xl:items-center justify-between gap-3 ${
                        day.active
                          ? "border-slate-200/90 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40"
                          : "border-slate-100 dark:border-slate-800/40 bg-slate-100/40 dark:bg-slate-900/10 opacity-70"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-[140px]">
                        <button
                          type="button"
                          onClick={() => toggleDay(day.key)}
                          aria-label={`Toggle ${day.label}`}
                          className={`w-11 h-6 rounded-full p-1 transition-colors flex items-center shrink-0 cursor-pointer ${
                            day.active ? "bg-[#006D77] justify-end" : "bg-slate-300 dark:bg-slate-700 justify-start"
                          }`}
                        >
                          <div className="w-4 h-4 rounded-full bg-white shadow-xs" />
                        </button>
                        <div>
                          <span className="text-sm font-bold text-[#0B1F33] dark:text-white block">
                            {day.label}
                          </span>
                          <span className="text-[10px] font-semibold text-slate-400">
                            {day.active ? "Open for Booking" : "Clinic Closed"}
                          </span>
                        </div>
                      </div>

                      {day.active ? (
                        <div className="flex flex-wrap items-center gap-2.5 text-xs">
                          {/* Morning Window */}
                          <div className="flex items-center gap-1.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800/60 px-2.5 py-1.5 rounded-xl">
                            <Sun className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                            <input
                              type="time"
                              value={day.morningStart}
                              onChange={(e) => updateDayField(day.key, "morningStart", e.target.value)}
                              className="bg-transparent font-semibold text-amber-900 dark:text-amber-200 text-xs focus:outline-none"
                            />
                            <span className="text-amber-500">-</span>
                            <input
                              type="time"
                              value={day.morningEnd}
                              onChange={(e) => updateDayField(day.key, "morningEnd", e.target.value)}
                              className="bg-transparent font-semibold text-amber-900 dark:text-amber-200 text-xs focus:outline-none"
                            />
                          </div>

                          {/* Evening Window */}
                          <div className="flex items-center gap-1.5 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200/70 dark:border-indigo-800/60 px-2.5 py-1.5 rounded-xl">
                            <Moon className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                            <button
                              type="button"
                              onClick={() => updateDayField(day.key, "eveningEnabled", !day.eveningEnabled)}
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md cursor-pointer ${
                                day.eveningEnabled
                                  ? "bg-indigo-600 text-white"
                                  : "bg-slate-200 dark:bg-slate-800 text-slate-500"
                              }`}
                            >
                              {day.eveningEnabled ? "ON" : "OFF"}
                            </button>
                            {day.eveningEnabled && (
                              <>
                                <input
                                  type="time"
                                  value={day.eveningStart}
                                  onChange={(e) => updateDayField(day.key, "eveningStart", e.target.value)}
                                  className="bg-transparent font-semibold text-indigo-900 dark:text-indigo-200 text-xs focus:outline-none"
                                />
                                <span className="text-indigo-400">-</span>
                                <input
                                  type="time"
                                  value={day.eveningEnd}
                                  onChange={(e) => updateDayField(day.key, "eveningEnd", e.target.value)}
                                  className="bg-transparent font-semibold text-indigo-900 dark:text-indigo-200 text-xs focus:outline-none"
                                />
                              </>
                            )}
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs font-medium text-slate-400 italic">
                          No consultations available on {day.label}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Specific Date Overrides: Blocked Dates & Custom Date Slots */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Blocked / Holiday Dates */}
              <div className="rounded-3xl bg-white dark:bg-[#0B1F33] border border-slate-200/80 dark:border-slate-800 p-6 shadow-xs space-y-4">
                <div className="flex items-center gap-2.5">
                  <CalendarOff className="h-4 w-4 text-rose-500" />
                  <h3 className="text-sm font-bold text-[#0B1F33] dark:text-white">
                    Block Specific Dates (Leave / Closed)
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    min={todayStr}
                    value={newBlockedDate}
                    onChange={(e) => setNewBlockedDate(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#006D77]"
                  />
                  <button
                    type="button"
                    onClick={handleAddBlockedDate}
                    className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                  >
                    Block Date
                  </button>
                </div>
                {blockedDates.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No dates blocked. Weekly schedule applies to all future dates.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {blockedDates.map((d) => (
                      <span
                        key={d}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-2.5 py-1 text-xs font-semibold text-rose-700 dark:text-rose-300"
                      >
                        {d}
                        <button
                          type="button"
                          onClick={() => handleRemoveBlockedDate(d)}
                          className="hover:text-rose-900 cursor-pointer"
                          title="Unblock date"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Doctor-Defined Custom Date Slots */}
              <div className="rounded-3xl bg-white dark:bg-[#0B1F33] border border-slate-200/80 dark:border-slate-800 p-6 shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <Sparkles className="h-4 w-4 text-[#006D77]" />
                    <h3 className="text-sm font-bold text-[#0B1F33] dark:text-white">
                      Custom Date Overrides
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setNewSlotModalOpen(true)}
                    className="text-xs font-bold text-[#006D77] dark:text-[#83C5BE] hover:underline cursor-pointer"
                  >
                    + Add Slot
                  </button>
                </div>
                {customDateEntries.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No custom date-specific slots set yet. Use &ldquo;Open Custom Date Slot&rdquo; to publish exact times on any chosen date.
                  </p>
                ) : (
                  <div className="space-y-2.5 max-h-52 overflow-y-auto pr-1">
                    {customDateEntries.map(([dateKey, slotsList]) => (
                      <div
                        key={dateKey}
                        className="rounded-2xl border border-teal-200/70 dark:border-teal-800/60 bg-teal-50/40 dark:bg-teal-950/20 p-3 space-y-1.5"
                      >
                        <div className="text-xs font-bold text-[#006D77] dark:text-[#83C5BE]">
                          {dateKey}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {slotsList.map((slot) => (
                            <span
                              key={slot}
                              className="inline-flex items-center gap-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                            >
                              {slot}
                              <button
                                type="button"
                                onClick={() => handleRemoveCustomSlot(dateKey, slot)}
                                className="text-rose-500 hover:text-rose-700 cursor-pointer"
                                title="Remove slot"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* RIGHT: Live Patient Slot Preview + Today's Real Queue (4 cols) */}
          <div className="lg:col-span-4 space-y-6">
            {/* Live Slot Preview */}
            <div className="rounded-3xl bg-white dark:bg-[#0B1F33] border border-slate-200/80 dark:border-slate-800 p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-[#0B1F33] dark:text-white">
                    Patient Booking Preview
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Exact slots generated for this date
                  </p>
                </div>
                <input
                  type="date"
                  value={previewDate}
                  onChange={(e) => setPreviewDate(e.target.value)}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-white focus:outline-none"
                />
              </div>

              {previewSlots.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                  {isVacationMode
                    ? "Vacation mode is active — all slots hidden."
                    : blockedDates.includes(previewDate)
                      ? `Blocked date (${previewDate}) — no slots shown.`
                      : "Clinic is closed on this day based on your weekly hours."}
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto">
                  {previewSlots.map((slot) => (
                    <span
                      key={slot}
                      className="px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/40 border border-teal-200/70 dark:border-teal-800/60 text-[11px] font-bold text-[#006D77] dark:text-[#83C5BE]"
                    >
                      {slot}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Today's Live DB Timeline */}
            <div className="rounded-3xl bg-white dark:bg-[#0B1F33] border border-slate-200/80 dark:border-slate-800 p-6 shadow-xs space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-[#0B1F33] dark:text-white">
                  Today&apos;s Live Queue
                </h2>
                <span className="text-[11px] font-semibold text-[#006D77] dark:text-[#83C5BE] bg-teal-50 dark:bg-teal-950/60 px-2.5 py-1 rounded-full">
                  {todayQueue.length} {todayQueue.length === 1 ? "Visit" : "Visits"}
                </span>
              </div>

              {todayQueue.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 p-5 text-center space-y-1">
                  <Calendar className="h-6 w-6 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    No appointments scheduled today
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Booked patient slots will appear here automatically in real time.
                  </p>
                </div>
              ) : (
                <div className="space-y-3 relative before:absolute before:left-[11px] before:top-2 before:bottom-2 before:w-[2px] before:bg-slate-200 dark:before:bg-slate-800">
                  {todayQueue.map((item) => (
                    <div key={item.id} className="relative pl-8">
                      <div className="absolute left-0 top-1.5 h-6 w-6 rounded-full border-2 border-white dark:border-[#0B1F33] flex items-center justify-center z-10 bg-teal-500 text-white">
                        {item.type.includes("Video") ? (
                          <Video className="h-3 w-3" />
                        ) : (
                          <Building2 className="h-3 w-3" />
                        )}
                      </div>
                      <div className="p-3.5 rounded-2xl border bg-slate-50/70 dark:bg-slate-900/50 border-slate-200/80 dark:border-slate-800">
                        <div className="flex items-center justify-between text-xs font-bold mb-0.5">
                          <span className="text-[#0B1F33] dark:text-white">{item.time}</span>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-teal-50 dark:bg-teal-950/50 text-[#006D77] dark:text-[#83C5BE]">
                            {item.status}
                          </span>
                        </div>
                        <p className="text-xs font-bold text-[#0B1F33] dark:text-white">
                          {item.patientName}
                        </p>
                        <p className="text-[10px] text-slate-500 mt-0.5">{item.type}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/60 dark:border-slate-800 p-4 text-xs">
                <div className="flex items-center gap-2 font-bold text-[#006D77] dark:text-[#83C5BE] mb-1">
                  <ShieldCheck className="h-4 w-4" />
                  <span>Direct Booking Sync</span>
                </div>
                <p className="text-slate-500 dark:text-slate-400 leading-relaxed text-[11px]">
                  Every shift edit, blocked date, or custom slot saved here updates `/api/doctors/:id/availability` immediately for patients.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Add Custom Date Slot Modal */}
      {newSlotModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#0B1F33] border border-slate-200 dark:border-slate-800 p-6 shadow-xl space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-[#0B1F33] dark:text-white">
                Open Custom Date &amp; Time Slot
              </h3>
              <button
                type="button"
                onClick={() => setNewSlotModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 text-xs font-bold cursor-pointer"
              >
                Close
              </button>
            </div>
            <form onSubmit={handleAddSlot} className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1.5">
                  Select Exact Date
                </label>
                <input
                  type="date"
                  min={todayStr}
                  value={newSlotDate}
                  onChange={(e) => setNewSlotDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#006D77]"
                  required
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1.5">
                  Choose Slot Time
                </label>
                <input
                  type="time"
                  value={newSlotTimeInput}
                  onChange={(e) => setNewSlotTimeInput(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#006D77]"
                  required
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  Patients will see this as <span className="font-bold">{parseSlotTimeTo12h(newSlotTimeInput)}</span> on <span className="font-bold">{newSlotDate}</span>.
                </p>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setNewSlotModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isAddingCustomSlot}
                  className="px-4 py-2 rounded-xl bg-[#006D77] hover:bg-[#005159] disabled:opacity-60 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
                >
                  {isAddingCustomSlot && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Publish Slot</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
