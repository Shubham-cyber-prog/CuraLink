"use client";

import React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Mail,
  Clock,
  ShieldCheck,
  Stethoscope,
  CreditCard,
  FileText,
  HelpCircle,
} from "lucide-react";
import { ContactSupportForm } from "@/components/support/ContactSupportForm";

export default function ContactUsPage() {
  return (
    <div className="min-h-screen bg-slate-50/60 dark:bg-[#0B1120] py-12 px-4 sm:px-6 lg:px-8 transition-colors duration-200">
      <div className="mx-auto max-w-5xl space-y-8">
        {/* Back Link */}
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-500 hover:text-teal-700 dark:text-slate-400 dark:hover:text-teal-400 transition-colors"
        >
          <ArrowLeft className="h-4 w-4" /> Back to CuraLink
        </Link>

        {/* Header */}
        <div className="rounded-3xl border border-slate-200/80 dark:border-[#263049] bg-white dark:bg-[#151B2E] p-8 sm:p-10 shadow-xs">
          <div className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-wider text-[#006D77] dark:text-[#83C5BE] mb-3">
            <HelpCircle className="h-4 w-4" />
            <span>CuraLink Care &amp; Operations Desk</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-[#F1F5F9]">
            Contact Us
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Have a question about booking a consultation, UPI payment verification, doctor onboarding, or medical records? Reach our support team directly below.
          </p>
        </div>

        {/* Main Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Support Channels & Quick Links */}
          <div className="lg:col-span-4 space-y-4">
            <div className="rounded-3xl border border-slate-200/80 dark:border-[#263049] bg-white dark:bg-[#151B2E] p-6 shadow-xs space-y-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 dark:bg-teal-950/60 text-[#006D77] dark:text-[#83C5BE]">
                  <Mail className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Direct Email Support
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    For patients, doctors &amp; compliance queries
                  </p>
                  <a
                    href="mailto:support@curalink.health"
                    className="mt-1.5 inline-block text-xs font-semibold text-[#006D77] dark:text-[#83C5BE] hover:underline"
                  >
                    support@curalink.health
                  </a>
                </div>
              </div>

              <div className="flex items-start gap-3 pt-4 border-t border-slate-100 dark:border-[#263049]">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400">
                  <Clock className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Support Hours (IST)
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Mon – Sat: 8:00 AM – 10:00 PM IST
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Target response time: within 24 hours
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 pt-4 border-t border-slate-100 dark:border-[#263049]">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    DPDP &amp; Privacy Officer
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Select &ldquo;Privacy, Records &amp; DPDP Request&rdquo; in the form for data access or erasure requests.
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-3xl border border-slate-200/80 dark:border-[#263049] bg-white dark:bg-[#151B2E] p-6 shadow-xs">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
                Quick Self-Service
              </h2>
              <div className="space-y-2 text-xs">
                <Link
                  href="/find-doctor"
                  className="flex items-center gap-2 rounded-xl px-3 py-2 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.04]"
                >
                  <Stethoscope className="h-4 w-4 text-[#006D77]" />
                  <span>Browse Verified Doctors</span>
                </Link>
                <Link
                  href="/cancellation-policy"
                  className="flex items-center gap-2 rounded-xl px-3 py-2 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.04]"
                >
                  <CreditCard className="h-4 w-4 text-[#006D77]" />
                  <span>Cancellation &amp; Refund Policy</span>
                </Link>
                <Link
                  href="/privacy-policy"
                  className="flex items-center gap-2 rounded-xl px-3 py-2 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.04]"
                >
                  <FileText className="h-4 w-4 text-[#006D77]" />
                  <span>Privacy Policy (DPDP 2023)</span>
                </Link>
                <Link
                  href="/help"
                  className="flex items-center gap-2 rounded-xl px-3 py-2 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.04]"
                >
                  <HelpCircle className="h-4 w-4 text-[#006D77]" />
                  <span>Portal Help &amp; FAQs</span>
                </Link>
              </div>
            </div>
          </div>

          {/* Right Form + Authenticated Ticket History */}
          <div className="lg:col-span-8">
            <ContactSupportForm />
          </div>
        </div>
      </div>
    </div>
  );
}
