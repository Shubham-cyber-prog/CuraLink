"use client";

import React from "react";
import Link from "next/link";
import { Mail, MessageSquare, Clock, ArrowUpRight } from "lucide-react";
import { ContactSupportForm } from "@/components/support/ContactSupportForm";

export default function HelpSupportPage() {
  const faqs = [
    {
      q: "How do video consultations work on CuraLink?",
      a: "Once your appointment is confirmed, open your Dashboard or Appointments tab at the scheduled IST time and click 'Join Consultation' to enter the encrypted video room.",
    },
    {
      q: "What should I do if a UPI payment succeeded but the slot isn't confirmed?",
      a: "Submit a ticket below under 'UPI Payment & Refunds' with your appointment date and 12-digit UTR reference number so our team can verify and reconcile it.",
    },
    {
      q: "Can I download my digital prescription after the call?",
      a: "Yes. Verified doctors issue signed e-prescriptions accessible directly from your Medical Records tab and appointment chat thread.",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-white/[0.08] pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Help &amp; Support
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Submit a real support ticket, check your ticket status, or browse common questions.
          </p>
        </div>
        <Link
          href="/contact"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#151B2E] px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#006D77] transition-colors self-start"
        >
          <span>Open Public Contact Page</span>
          <ArrowUpRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-slate-200/80 dark:border-[#263049] bg-white dark:bg-[#151B2E] p-5 shadow-xs">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 dark:bg-teal-950/60 text-[#006D77] dark:text-[#83C5BE]">
            <MessageSquare className="h-5 w-5" />
          </div>
          <h3 className="mt-4 text-sm font-bold text-slate-900 dark:text-white">
            Tracked Support Tickets
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Log billing, video, or scheduling questions below and receive a ticket ID instantly.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 dark:border-[#263049] bg-white dark:bg-[#151B2E] p-5 shadow-xs">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400">
            <Mail className="h-5 w-5" />
          </div>
          <h3 className="mt-4 text-sm font-bold text-slate-900 dark:text-white">
            Email Support
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Reach our care operations team directly via email.
          </p>
          <a
            href="mailto:support@curalink.health"
            className="mt-2.5 inline-block text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline"
          >
            support@curalink.health
          </a>
        </div>

        <div className="rounded-2xl border border-slate-200/80 dark:border-[#263049] bg-white dark:bg-[#151B2E] p-5 shadow-xs">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400">
            <Clock className="h-5 w-5" />
          </div>
          <h3 className="mt-4 text-sm font-bold text-slate-900 dark:text-white">
            Response Hours (IST)
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Mon – Sat, 8:00 AM – 10:00 PM IST. Urgent queries prioritized within 24 hours.
          </p>
        </div>
      </div>

      <ContactSupportForm />

      <div className="rounded-3xl border border-slate-200/80 dark:border-[#263049] bg-white dark:bg-[#151B2E] p-6 shadow-xs space-y-4">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          Frequently Asked Questions
        </h2>
        <div className="divide-y divide-slate-100 dark:divide-[#263049]">
          {faqs.map((faq, i) => (
            <div key={i} className="py-4 first:pt-0 last:pb-0">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{faq.q}</h3>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {faq.a}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
