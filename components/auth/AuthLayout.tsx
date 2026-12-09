"use client";

import React, { useState, useEffect } from "react";
import { GoogleOAuthProvider } from "@react-oauth/google";
import { ShieldCheck, Sparkles, Lock, Stethoscope, ArrowLeft } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/brand/Logo";
import { ThemeToggle } from "@/components/ui/ThemeToggle";

interface AuthLayoutProps {
  children: React.ReactNode;
  subtitle: string;
}

export function AuthLayout({ children, subtitle }: AuthLayoutProps) {
  const [mounted, setMounted] = useState(false);
  const clientId =
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ||
    "498397902593-9h36l23od7sngoejesi3h84m7enrhm0c.apps.googleusercontent.com";

  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <GoogleOAuthProvider clientId={clientId}>
    <div
      suppressHydrationWarning
      className="relative flex min-h-screen lg:h-screen lg:max-h-screen w-full flex-col bg-[#F7F9FA] dark:bg-[#060D17] md:flex-row transition-colors duration-200 overflow-x-hidden lg:overflow-hidden"
    >
      {/* Background Decorative Ambient Gradient Mesh */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden opacity-50 dark:opacity-30"
      >
        <div className="absolute -top-24 right-10 h-96 w-96 rounded-full bg-gradient-to-br from-[#006D77]/25 to-[#83C5BE]/20 blur-3xl animate-pulse" />
        <div className="absolute -bottom-20 right-1/4 h-80 w-80 rounded-full bg-gradient-to-tr from-[#0B253A]/20 to-[#006D77]/20 blur-3xl" />
      </div>

      {/* ── Left Clinical Editorial Panel (Desktop) ── */}
      <div className="relative hidden select-none overflow-hidden bg-gradient-to-br from-[#051824] via-[#072430] to-[#041B1F] p-8 lg:p-10 text-white md:flex md:w-[44%] md:flex-col md:justify-between lg:w-[40%] border-r border-white/10 shadow-2xl">
        {/* Subtle grid pattern overlay */}
        <div
          className="pointer-events-none absolute inset-0 opacity-15"
          style={{
            backgroundImage:
              "radial-gradient(circle at 1px 1px, rgba(131,197,190,0.3) 1px, transparent 0)",
            backgroundSize: "24px 24px",
          }}
        />

        {/* Floating glow orb */}
        <div className="pointer-events-none absolute -bottom-12 -left-12 h-64 w-64 rounded-full bg-[#006D77]/30 blur-3xl" />

        {/* Top Logo & Enterprise Badge */}
        <div className="z-10 flex items-center justify-between">
          <Logo inverted />
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#83C5BE]/30 bg-[#83C5BE]/10 px-2.5 py-0.5 text-[10px] font-semibold text-[#83C5BE] shadow-xs backdrop-blur-md">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span>Healthcare 2.0</span>
          </div>
        </div>

        {/* Center Editorial Content - Compact Sized to fit 100vh */}
        <div className="z-10 my-auto space-y-4 max-w-md py-4">
          <div className="space-y-2.5">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#83C5BE]/25 bg-[#006D77]/20 px-3 py-0.5 text-[11px] font-semibold text-[#83C5BE] backdrop-blur-md">
              <ShieldCheck size={13} className="text-emerald-400" />
              <span>NMC-Compliant Telehealth</span>
            </div>

            <h1 className="text-2xl lg:text-3xl font-serif font-bold tracking-tight text-white leading-tight">
              Next-generation care.
              <br />
              <span className="italic font-normal text-[#83C5BE]">Zero clinical friction.</span>
            </h1>

            <p className="text-xs leading-relaxed text-slate-300">
              Verified clinicians and patients connect in an encrypted workspace with AI-assisted intake, instant hospital OPD pass generation, and real-time electronic prescriptions.
            </p>
          </div>

          {/* Testimonial / Doctor Trust Glass Card */}
          <div className="rounded-2xl border border-white/10 bg-white/[0.05] p-3.5 space-y-2.5 backdrop-blur-xl shadow-md">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="inline-flex items-center gap-1 text-[#83C5BE] uppercase tracking-wider text-[10px]">
                <Sparkles size={12} className="text-amber-400" />
                Verified Physician Network
              </span>
              <span className="rounded-full bg-emerald-500/20 text-emerald-300 px-2 py-0.5 text-[9px] font-bold">
                ★ 4.9 Rating
              </span>
            </div>

            <p className="text-[11px] text-slate-200/90 italic leading-relaxed">
              &ldquo;CuraLink brings clinical precision to digital consultations. Instant verified triage, real payment settlement, and seamless patient communication.&rdquo;
            </p>

            <div className="flex items-center gap-2.5 pt-1 border-t border-white/10">
              <div className="relative flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-tr from-[#006D77] to-[#83C5BE] text-[10px] font-bold text-white shadow-xs">
                DR
                <span className="absolute bottom-0 right-0 h-1.5 w-1.5 rounded-full bg-emerald-400 ring-1 ring-[#072430]" />
              </div>
              <div className="text-[10px] min-w-0">
                <p className="font-semibold text-white">Dr. Priya Sharma, MD</p>
                <p className="text-slate-400 truncate">Senior Consultant • Apollo Hospitals Partner</p>
              </div>
            </div>
          </div>

          {/* Clinical Security Pillars */}
          <div className="grid grid-cols-2 gap-2.5 pt-0.5">
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5 space-y-0.5 backdrop-blur-md">
              <div className="flex items-center gap-1.5 text-[#83C5BE] text-[11px] font-semibold">
                <Lock size={12} />
                <span>256-Bit SSL Vault</span>
              </div>
              <p className="text-[10px] text-slate-300">HIPAA &amp; DISHA compliant data security</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5 space-y-0.5 backdrop-blur-md">
              <div className="flex items-center gap-1.5 text-[#83C5BE] text-[11px] font-semibold">
                <Stethoscope size={12} />
                <span>NMC Certified</span>
              </div>
              <p className="text-[10px] text-slate-300">1,200+ verified medical specialists</p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="z-10 flex items-center justify-between border-t border-white/10 pt-3 text-[11px] text-slate-400">
          <span>&copy; 2026 CuraLink Healthcare</span>
          <span className="capitalize font-medium text-slate-300">{subtitle}</span>
        </div>
      </div>

      {/* ── Right Form Area (Compact & Viewport-Fitted) ── */}
      <div className="relative z-10 flex flex-1 flex-col justify-between items-center px-4 py-3 sm:py-4 md:px-8 lg:px-10 overflow-y-auto">
        {/* Top bar with back to home & theme toggle */}
        <div className="w-full max-w-[480px] flex items-center justify-between mb-2">
          <Link
            href="/"
            className="group inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 dark:border-white/10 bg-white/70 dark:bg-white/[0.04] px-3 py-1 text-xs font-semibold text-slate-600 hover:text-[#0B1F33] dark:text-slate-300 dark:hover:text-white backdrop-blur-md shadow-2xs transition-all hover:scale-[1.02]"
          >
            <ArrowLeft className="h-3.5 w-3.5 transition-transform group-hover:-translate-x-0.5" />
            <span>Back to CuraLink</span>
          </Link>
          <ThemeToggle />
        </div>

        {/* Mobile Header Logo */}
        <div className="mb-2 flex select-none items-center md:hidden">
          <Logo />
        </div>

        {/* The Premium Glass Card Container - Compact padding */}
        <div className="w-full max-w-[480px] my-auto">
          <div
            className={`rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white/95 dark:bg-[#071626]/90 p-5 sm:p-6 shadow-[0_16px_48px_-12px_rgba(11,31,51,0.1)] dark:shadow-[0_16px_48px_-12px_rgba(0,0,0,0.5)] backdrop-blur-2xl transition-all duration-200 ${
              mounted ? "opacity-100 translate-y-0" : "opacity-95"
            }`}
          >
            {children}
          </div>
        </div>

        {/* Compact Footer */}
        <div className="w-full max-w-[480px] flex flex-wrap items-center justify-center gap-2.5 text-center text-[11px] text-slate-400 dark:text-slate-500 pt-2 pb-1">
          <Link
            href="/privacy-policy"
            target="_self"
            className="transition-colors hover:text-slate-700 dark:hover:text-slate-300"
          >
            Privacy Policy
          </Link>
          <span>&bull;</span>
          <Link
            href="/terms-of-service"
            target="_self"
            className="transition-colors hover:text-slate-700 dark:hover:text-slate-300"
          >
            Terms of Service
          </Link>
          <span>&bull;</span>
          <span className="inline-flex items-center gap-1 text-slate-400 dark:text-slate-500">
            <Lock className="h-2.5 w-2.5" /> End-to-End Encrypted
          </span>
        </div>
      </div>
    </div>
    </GoogleOAuthProvider>
  );
}
