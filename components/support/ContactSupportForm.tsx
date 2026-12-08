"use client";

import React, { useEffect, useState } from "react";
import {
  Send,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  Clock,
  Ticket,
  RefreshCw,
} from "lucide-react";
import { api, getCachedCurrentUser, getStoredAccessToken } from "@/lib/api";

export type ContactCategory =
  | "GENERAL"
  | "APPOINTMENT"
  | "PAYMENT"
  | "TECHNICAL"
  | "DOCTOR_ONBOARDING"
  | "PRIVACY";

const CATEGORY_OPTIONS: Array<{ value: ContactCategory; label: string }> = [
  { value: "APPOINTMENT", label: "Appointments & Scheduling" },
  { value: "PAYMENT", label: "UPI Payment & Refunds" },
  { value: "TECHNICAL", label: "Video Call / Chat / App Issue" },
  { value: "DOCTOR_ONBOARDING", label: "Doctor Verification & Practice" },
  { value: "PRIVACY", label: "Privacy, Records & DPDP Request" },
  { value: "GENERAL", label: "General Inquiry" },
];

export interface SupportTicketItem {
  id: string;
  ticketId: string;
  name: string;
  email: string;
  phone?: string | null;
  category: ContactCategory | string;
  subject: string;
  message: string;
  status: string;
  submittedAt: string;
}

interface ContactSupportFormProps {
  defaultCategory?: ContactCategory;
  showTicketHistory?: boolean;
}

export function ContactSupportForm({
  defaultCategory = "GENERAL",
  showTicketHistory = true,
}: ContactSupportFormProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [category, setCategory] = useState<ContactCategory>(defaultCategory);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState(""); // Anti-spam honeypot

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] = useState<{
    ticketId: string;
    subject: string;
    submittedAt: string;
    supportNotified?: boolean;
    userConfirmed?: boolean;
  } | null>(null);
  const [copiedTicket, setCopiedTicket] = useState(false);

  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);
  const [isLoadingTickets, setIsLoadingTickets] = useState(false);

  const loadMyTickets = async () => {
    const token = getStoredAccessToken();
    if (!token) return;
    setIsLoadingTickets(true);
    try {
      const res = await api.get("/contact/my-tickets");
      if (res?.success && Array.isArray(res.data)) {
        setTickets(res.data);
      }
    } catch {
      // Ignore if unauthenticated or endpoint unreachable
    } finally {
      setIsLoadingTickets(false);
    }
  };

  useEffect(() => {
    let active = true;
    const token = getStoredAccessToken();
    if (!token) return;

    setIsAuthenticated(true);
    getCachedCurrentUser()
      .then((res) => {
        if (!active) return;
        const user = res?.data?.user || res?.data;
        if (user) {
          setName((prev) => prev || user.name || "");
          setEmail((prev) => prev || user.email || "");
          setPhone((prev) => prev || user.phone || "");
        }
      })
      .catch(() => {});

    if (showTicketHistory) {
      loadMyTickets();
    }

    return () => {
      active = false;
    };
  }, [showTicketHistory]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (name.trim().length < 2) {
      setErrorMsg("Please enter your full name.");
      return;
    }
    if (!email.trim().includes("@")) {
      setErrorMsg("Please enter a valid email address.");
      return;
    }
    if (subject.trim().length < 3) {
      setErrorMsg("Please enter a short subject.");
      return;
    }
    if (message.trim().length < 10) {
      setErrorMsg("Please describe your question or issue (at least 10 characters).");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await api.post("/contact", {
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        category,
        subject: subject.trim(),
        message: message.trim(),
        website,
      });

      if (!res?.success || !res?.data?.ticketId) {
        throw new Error(res?.message || "Could not submit your inquiry. Please try again.");
      }

      setSubmittedResult({
        ticketId: res.data.ticketId,
        subject: res.data.subject || subject.trim(),
        submittedAt: res.data.submittedAt || new Date().toISOString(),
        supportNotified: res.data.emailStatus?.supportNotified,
        userConfirmed: res.data.emailStatus?.userConfirmed,
      });
      setSubject("");
      setMessage("");

      if (showTicketHistory && getStoredAccessToken()) {
        loadMyTickets();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to submit inquiry. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyTicket = async () => {
    if (!submittedResult?.ticketId) return;
    try {
      await navigator.clipboard.writeText(submittedResult.ticketId);
      setCopiedTicket(true);
      setTimeout(() => setCopiedTicket(false), 2000);
    } catch {
      // Clipboard API blocked
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-slate-200/80 dark:border-[#263049] bg-white dark:bg-[#151B2E] p-6 sm:p-8 shadow-xs">
        <div className="mb-6">
          <h2 className="text-xl font-bold text-slate-900 dark:text-[#F1F5F9]">
            Send Us a Message
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Every inquiry creates a tracked support ticket in CuraLink and notifies our operations team.
          </p>
        </div>

        {submittedResult && (
          <div className="mb-6 rounded-2xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/80 dark:bg-emerald-950/30 p-4 sm:p-5">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                  Inquiry submitted successfully
                </p>
                <p className="mt-1 text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed">
                  Subject: <span className="font-semibold">{submittedResult.subject}</span>
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-white dark:bg-[#0B1120] border border-emerald-200 dark:border-emerald-800/60 px-2.5 py-1 text-xs font-mono font-bold text-emerald-800 dark:text-emerald-300">
                    <Ticket className="h-3.5 w-3.5" />
                    {submittedResult.ticketId}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyTicket}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-white/80 dark:bg-[#0B1120]/60 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-300 hover:bg-white cursor-pointer"
                  >
                    {copiedTicket ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedTicket ? "Copied" : "Copy Ticket ID"}</span>
                  </button>
                </div>
                {submittedResult.userConfirmed && (
                  <p className="mt-2 text-[11px] text-emerald-700 dark:text-emerald-400">
                    A confirmation receipt has been emailed to your address.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="mb-5 flex items-start gap-2.5 rounded-2xl border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/30 p-3.5 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Anti-spam honeypot */}
          <div className="hidden" aria-hidden="true">
            <label htmlFor="contact-website">Website</label>
            <input
              id="contact-website"
              type="text"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="contact-name"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Full Name *
              </label>
              <input
                id="contact-name"
                type="text"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Aarav Sharma"
                className="w-full rounded-xl border border-slate-200 dark:border-[#263049] bg-slate-50/60 dark:bg-[#0B1120] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#006D77] focus:outline-none focus:ring-2 focus:ring-[#006D77]/20"
              />
            </div>

            <div>
              <label
                htmlFor="contact-email"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Email Address *
              </label>
              <input
                id="contact-email"
                type="email"
                required
                maxLength={160}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-slate-200 dark:border-[#263049] bg-slate-50/60 dark:bg-[#0B1120] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#006D77] focus:outline-none focus:ring-2 focus:ring-[#006D77]/20"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="contact-phone"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Phone Number (Optional)
              </label>
              <input
                id="contact-phone"
                type="tel"
                maxLength={25}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full rounded-xl border border-slate-200 dark:border-[#263049] bg-slate-50/60 dark:bg-[#0B1120] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#006D77] focus:outline-none focus:ring-2 focus:ring-[#006D77]/20"
              />
            </div>

            <div>
              <label
                htmlFor="contact-category"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Topic *
              </label>
              <select
                id="contact-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ContactCategory)}
                className="w-full rounded-xl border border-slate-200 dark:border-[#263049] bg-slate-50/60 dark:bg-[#0B1120] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#006D77] focus:outline-none focus:ring-2 focus:ring-[#006D77]/20"
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="contact-subject"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Subject *
            </label>
            <input
              id="contact-subject"
              type="text"
              required
              maxLength={140}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Brief summary of your question or issue"
              className="w-full rounded-xl border border-slate-200 dark:border-[#263049] bg-slate-50/60 dark:bg-[#0B1120] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#006D77] focus:outline-none focus:ring-2 focus:ring-[#006D77]/20"
            />
          </div>

          <div>
            <label
              htmlFor="contact-message"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Message *
            </label>
            <textarea
              id="contact-message"
              required
              rows={5}
              maxLength={2000}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Include your appointment date, transaction UTR/ID (if billing), or device details so we can help faster..."
              className="w-full rounded-xl border border-slate-200 dark:border-[#263049] bg-slate-50/60 dark:bg-[#0B1120] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#006D77] focus:outline-none focus:ring-2 focus:ring-[#006D77]/20 resize-y"
            />
            <p className="mt-1 text-[11px] text-slate-400 text-right">
              {message.length}/2000
            </p>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              For urgent medical emergencies, call <strong className="text-slate-700 dark:text-slate-200">112 / 108</strong> immediately.
            </p>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#006D77] hover:bg-[#005860] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors disabled:opacity-60 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Sending...</span>
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" />
                  <span>Submit Inquiry</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      {showTicketHistory && isAuthenticated && (
        <div className="rounded-3xl border border-slate-200/80 dark:border-[#263049] bg-white dark:bg-[#151B2E] p-6 sm:p-7 shadow-xs">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-[#F1F5F9]">
                Your Recent Support Tickets
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tracked inquiries submitted from your CuraLink account.
              </p>
            </div>
            <button
              type="button"
              onClick={loadMyTickets}
              disabled={isLoadingTickets}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-[#263049] px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.04] cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoadingTickets ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>

          {isLoadingTickets && tickets.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">Loading your tickets...</p>
          ) : tickets.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-3">
              No support tickets submitted yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#263049]">
              {tickets.map((t) => (
                <div key={t.id} className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#006D77] dark:text-[#83C5BE]">
                        {t.ticketId}
                      </span>
                      <span className="rounded-full bg-slate-100 dark:bg-[#0B1120] px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                        {t.category}
                      </span>
                      <span className="rounded-full bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                        {t.status}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {t.subject}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                      {t.message}
                    </p>
                  </div>
                  <div className="shrink-0 flex items-center gap-1 text-[11px] text-slate-400">
                    <Clock className="h-3 w-3" />
                    <span>{new Date(t.submittedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
