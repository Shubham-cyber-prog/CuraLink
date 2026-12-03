"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import {
  Bell,
  Calendar,
  FileText,
  ShieldCheck,
  Clock,
  RefreshCw,
  Video,
  MessageSquare,
  IndianRupee,
  CheckCircle2,
  SlidersHorizontal,
  Loader2,
  AlarmClock,
} from "lucide-react";
import { Skeleton } from "@/components/ui/Skeleton";
import { api } from "@/lib/api";

type LeadTiming = "24H" | "2H" | "1H" | "30M" | "15M" | "5M";

interface NotificationItem {
  id: string;
  title: string;
  desc: string;
  time: string;
  createdAt: string;
  badge: string;
  href?: string;
  type: "appointment" | "reminder" | "prescription" | "payment" | "message" | "security";
  urgent?: boolean;
}

interface UpcomingCountdown {
  appointmentId: string;
  counterpartName: string;
  date: string;
  time: string;
  status: string;
  minutesUntil: number;
  countdownLabel: string;
  href: string;
}

interface NotificationPreferences {
  leadTimings: LeadTiming[];
  emailReminders: boolean;
  browserAlerts: boolean;
  soundAlerts: boolean;
}

const LEAD_OPTIONS: Array<{ key: LeadTiming; label: string; sub: string }> = [
  { key: "24H", label: "24 Hours", sub: "Day-before brief" },
  { key: "2H", label: "2 Hours", sub: "Pre-session prep" },
  { key: "1H", label: "1 Hour", sub: "Consultation soon" },
  { key: "30M", label: "30 Mins", sub: "Check vitals & docs" },
  { key: "15M", label: "15 Mins", sub: "Camera & mic check" },
  { key: "5M", label: "5 Mins", sub: "Final urgent alert" },
];

function formatRelativeTime(dateInput: string): string {
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return dateInput;
  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diffSec >= 0 && diffSec < 60) return "Just now";
  if (diffSec >= 60 && diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec >= 3600 && diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [upcomingCountdowns, setUpcomingCountdowns] = useState<UpcomingCountdown[]>([]);
  const [preferences, setPreferences] = useState<NotificationPreferences>({
    leadTimings: ["24H", "2H", "1H", "30M", "15M", "5M"],
    emailReminders: true,
    browserAlerts: true,
    soundAlerts: true,
  });

  const [activeFilter, setActiveFilter] = useState<
    "ALL" | "reminder" | "appointment" | "prescription" | "payment"
  >("ALL");
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSavingPrefs, setIsSavingPrefs] = useState(false);
  const [prefSavedMsg, setPrefSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadNotifications = useCallback(async (isBackground = false) => {
    if (!isBackground) setIsRefreshing(true);
    try {
      const res = await api.get<{
        items: NotificationItem[];
        upcomingCountdowns: UpcomingCountdown[];
        preferences: NotificationPreferences;
      }>("/notifications");

      if (res?.success && res.data) {
        setNotifications(Array.isArray(res.data.items) ? res.data.items : []);
        setUpcomingCountdowns(
          Array.isArray(res.data.upcomingCountdowns) ? res.data.upcomingCountdowns : []
        );
        if (res.data.preferences) {
          setPreferences(res.data.preferences);
        }
        setErrorMsg(null);
      } else {
        setErrorMsg(res?.message || "Unable to load notifications from server.");
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to connect to notifications service.");
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadNotifications();
    const interval = setInterval(() => {
      if (typeof document === "undefined" || !document.hidden) {
        loadNotifications(true);
      }
    }, 30000);
    return () => clearInterval(interval);
  }, [loadNotifications]);

  const toggleLeadTiming = (timing: LeadTiming) => {
    setPreferences((prev) => {
      const exists = prev.leadTimings.includes(timing);
      const next = exists
        ? prev.leadTimings.filter((t) => t !== timing)
        : [...prev.leadTimings, timing];
      return { ...prev, leadTimings: next };
    });
  };

  const handleToggleBrowserAlerts = async () => {
    const nextVal = !preferences.browserAlerts;
    if (nextVal && typeof window !== "undefined" && "Notification" in window) {
      if (Notification.permission === "default") {
        await Notification.requestPermission().catch(() => {});
      }
    }
    setPreferences((prev) => ({ ...prev, browserAlerts: nextVal }));
  };

  const handleSavePreferences = async () => {
    setIsSavingPrefs(true);
    setPrefSavedMsg(null);
    setErrorMsg(null);
    try {
      const res = await api.put<NotificationPreferences>("/notifications/preferences", preferences);
      if (res?.success && res.data) {
        setPreferences(res.data);
        setPrefSavedMsg("Reminder timing preferences saved and active.");
        setTimeout(() => setPrefSavedMsg(null), 4000);
      } else {
        setErrorMsg(res?.message || "Could not save notification preferences.");
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to save notification preferences.");
    } finally {
      setIsSavingPrefs(false);
    }
  };

  const filteredNotifications = useMemo(() => {
    if (activeFilter === "ALL") return notifications;
    if (activeFilter === "payment") {
      return notifications.filter((n) => n.type === "payment" || n.type === "security");
    }
    return notifications.filter((n) => n.type === activeFilter);
  }, [notifications, activeFilter]);

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E2E8F0] dark:border-[#263049] pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A] dark:text-[#F1F5F9]">
            Notifications &amp; Reminder Timings
          </h1>
          <p className="mt-1 text-sm text-[#64748B] dark:text-[#94A3B8]">
            Live consultation countdowns, multi-stage reminder dispatch settings (24h down to 5m), and clinical updates.
          </p>
        </div>

        <button
          type="button"
          onClick={() => loadNotifications()}
          disabled={isRefreshing}
          className="inline-flex items-center gap-2 self-start sm:self-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#151B2E] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin text-[#006D77]" : ""}`} />
          <span>Refresh Live</span>
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-2xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs font-semibold text-rose-700 dark:text-rose-200 flex items-center justify-between">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => loadNotifications()}
            className="px-3 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Reminder Timing Preferences Card */}
      <div className="rounded-3xl border border-[#E2E8F0] dark:border-[#263049] bg-white dark:bg-[#151B2E] p-6 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 flex items-center justify-center text-[#006D77] dark:text-[#83C5BE] shrink-0">
              <AlarmClock className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                Consultation Reminder Lead Timings
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                Choose exact intervals before your appointment when CuraLink notifies you automatically.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSavePreferences}
            disabled={isSavingPrefs}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#006D77] hover:bg-[#005159] disabled:opacity-60 text-white px-4 py-2 text-xs font-bold cursor-pointer self-start sm:self-auto"
          >
            {isSavingPrefs ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            <span>{isSavingPrefs ? "Saving..." : "Save Timings"}</span>
          </button>
        </div>

        {prefSavedMsg && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            {prefSavedMsg}
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {LEAD_OPTIONS.map((opt) => {
            const active = preferences.leadTimings.includes(opt.key);
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => toggleLeadTiming(opt.key)}
                className={`rounded-2xl border p-3 text-left transition-all cursor-pointer ${
                  active
                    ? "border-[#006D77] bg-teal-50/70 dark:bg-teal-950/50 text-[#006D77] dark:text-[#83C5BE] shadow-xs"
                    : "border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30 text-slate-500"
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-extrabold">{opt.label}</span>
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${
                      active ? "bg-[#006D77]" : "bg-slate-300 dark:bg-slate-700"
                    }`}
                  />
                </div>
                <span className="text-[10px] opacity-80 block">{opt.sub}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
          <button
            type="button"
            onClick={() =>
              setPreferences((p) => ({ ...p, emailReminders: !p.emailReminders }))
            }
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border font-semibold cursor-pointer ${
              preferences.emailReminders
                ? "border-teal-200 bg-teal-50/60 text-[#006D77] dark:border-teal-800 dark:bg-teal-950/40 dark:text-[#83C5BE]"
                : "border-slate-200 dark:border-slate-800 text-slate-500"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Email Reminders: {preferences.emailReminders ? "ON" : "OFF"}</span>
          </button>

          <button
            type="button"
            onClick={handleToggleBrowserAlerts}
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border font-semibold cursor-pointer ${
              preferences.browserAlerts
                ? "border-teal-200 bg-teal-50/60 text-[#006D77] dark:border-teal-800 dark:bg-teal-950/40 dark:text-[#83C5BE]"
                : "border-slate-200 dark:border-slate-800 text-slate-500"
            }`}
          >
            <Bell className="h-3.5 w-3.5" />
            <span>Desktop Alerts: {preferences.browserAlerts ? "ON" : "OFF"}</span>
          </button>
        </div>
      </div>

      {/* Upcoming Live Consultation Countdowns */}
      {upcomingCountdowns.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Upcoming Consultations (Next 48 Hours)
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {upcomingCountdowns.map((c) => (
              <div
                key={c.appointmentId}
                className="rounded-2xl border border-teal-200/80 dark:border-teal-800/60 bg-teal-50/40 dark:bg-teal-950/20 p-4 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#006D77] px-2.5 py-0.5 text-[10px] font-bold text-white">
                      <Clock className="h-3 w-3" />
                      {c.countdownLabel}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500">
                      {c.date} · {c.time}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9] mt-1.5 truncate">
                    {c.counterpartName}
                  </p>
                </div>
                <Link
                  href={c.href}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#006D77] hover:bg-[#005159] px-3.5 py-2 text-xs font-bold text-white shrink-0"
                >
                  <Video className="h-3.5 w-3.5" />
                  <span>{c.status === "CONFIRMED" ? "Join Room" : "View"}</span>
                </Link>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filter Pills */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {(
          [
            { key: "ALL", label: "All Updates" },
            { key: "reminder", label: "Reminders & Alerts" },
            { key: "appointment", label: "Consultations" },
            { key: "prescription", label: "E-Prescriptions" },
            { key: "payment", label: "Payments & Security" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveFilter(tab.key)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
              activeFilter === tab.key
                ? "bg-[#006D77] text-white"
                : "bg-white dark:bg-[#151B2E] border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Feed */}
      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="flex items-start gap-4 rounded-2xl border border-[#E2E8F0] dark:border-[#263049] bg-white dark:bg-[#151B2E] p-5"
            >
              <Skeleton className="h-10 w-10 rounded-xl shrink-0" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-5 w-48 rounded-md" />
                <Skeleton className="h-4 w-64 rounded-md" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredNotifications.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-slate-300 dark:border-[#263049] bg-slate-50/50 dark:bg-[#151B2E]/60 py-20 text-center px-4">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400">
            <Bell className="h-7 w-7" />
          </div>
          <h3 className="text-base font-bold text-[#0F172A] dark:text-[#F1F5F9]">
            You&apos;re All Caught Up
          </h3>
          <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8] max-w-sm">
            Real-time consultation alerts, reminder dispatches, payments, and E-Prescriptions will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredNotifications.map((n) => (
            <Link
              key={n.id}
              href={n.href || "#"}
              className={`flex items-start gap-4 rounded-2xl border p-5 shadow-xs transition-colors ${
                n.urgent
                  ? "border-amber-300 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/20 hover:bg-amber-50"
                  : "border-[#E2E8F0] dark:border-[#263049] bg-white dark:bg-[#151B2E] hover:bg-slate-50/60 dark:hover:bg-[#1C2338]"
              }`}
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 dark:bg-teal-950/60 text-[#006D77] dark:text-[#83C5BE]">
                {n.type === "appointment" ? (
                  <Calendar className="h-5 w-5" />
                ) : n.type === "reminder" ? (
                  <AlarmClock className="h-5 w-5 text-amber-600" />
                ) : n.type === "prescription" ? (
                  <FileText className="h-5 w-5 text-blue-500" />
                ) : n.type === "message" ? (
                  <MessageSquare className="h-5 w-5 text-indigo-500" />
                ) : n.type === "payment" ? (
                  <IndianRupee className="h-5 w-5 text-emerald-600" />
                ) : (
                  <ShieldCheck className="h-5 w-5" />
                )}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9] truncate">
                    {n.title}
                  </h3>
                  <span className="text-xs text-slate-400 shrink-0">
                    {formatRelativeTime(n.createdAt)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8] line-clamp-2">
                  {n.desc}
                </p>
              </div>

              <span className="shrink-0 rounded-full bg-slate-100 dark:bg-[#0f172a] px-2.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-400">
                {n.badge}
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
