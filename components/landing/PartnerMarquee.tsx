"use client";

import React from "react";
import { ShieldCheck, Award, Newspaper, Building2, Sparkles } from "lucide-react";

const PARTNERS = [
  { name: "Apollo Hospitals", type: "Clinical Network", icon: Building2 },
  { name: "Max Healthcare", type: "Hospital Partner", icon: Building2 },
  { name: "HDFC ERGO", type: "Cashless Health Insurance", icon: ShieldCheck },
  { name: "Star Health", type: "Insurance Partner", icon: ShieldCheck },
  { name: "Fortis Escorts", type: "Cardiac Care Network", icon: Building2 },
  { name: "Care Health Insurance", type: "TPA Partner", icon: ShieldCheck },
  { name: "HIPAA Compliant", type: "Global Standard", icon: Award },
  { name: "DPDP Act 2023", type: "Indian Data Privacy", icon: Award },
  { name: "Forbes Health", type: "Featured 'Top Telehealth 2025'", icon: Newspaper },
  { name: "TechCrunch", type: "Press Mention", icon: Newspaper },
  { name: "The Economic Times", type: "Digital Health Leader", icon: Newspaper },
  { name: "Medanta - The Medicity", type: "Super Specialty Partner", icon: Building2 },
];

export function PartnerMarquee() {
  const renderCard = (partner: typeof PARTNERS[0], key: string) => {
    const Icon = partner.icon;
    return (
      <div
        key={key}
        className="group/card flex items-center gap-3.5 rounded-2xl border border-slate-200/90 dark:border-white/10 bg-white/90 dark:bg-[#071626]/90 px-5 py-3 shadow-[0_4px_16px_-4px_rgba(0,0,0,0.05)] hover:border-[#006D77] dark:hover:border-[#83C5BE] hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 shrink-0 cursor-default select-none backdrop-blur-sm"
      >
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#006D77]/10 dark:bg-[#83C5BE]/15 text-[#006D77] dark:text-[#83C5BE] border border-[#006D77]/20 group-hover/card:bg-[#006D77] group-hover/card:text-white transition-colors duration-200">
          <Icon className="h-4.5 w-4.5" />
        </div>
        <div className="text-left">
          <p className="text-xs font-bold text-[#0B1F33] dark:text-white tracking-tight whitespace-nowrap">
            {partner.name}
          </p>
          <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {partner.type}
          </p>
        </div>
      </div>
    );
  };

  return (
    <section className="py-8 sm:py-10 border-y border-slate-200/80 dark:border-white/10 bg-gradient-to-b from-slate-50/60 to-white/40 dark:from-[#060F1A]/70 dark:to-[#040B12]/80 overflow-hidden relative">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 mb-5 text-center">
        <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
          <Sparkles className="h-3 w-3 text-[#006D77] dark:text-[#83C5BE]" />
          <span>Trusted by Premier Healthcare Institutions, Leading Insurers &amp; National Media</span>
        </div>
      </div>

      {/* ── Seamless Infinite Scrolling Marquee ── */}
      <div className="group relative flex w-full overflow-hidden select-none py-2">
        {/* Left Edge Fade Mask */}
        <div className="pointer-events-none absolute left-0 top-0 bottom-0 w-20 sm:w-36 bg-gradient-to-r from-[#F7F9FA] dark:from-[#060D17] to-transparent z-10" />

        {/* First Marquee Track */}
        <div
          className="flex shrink-0 items-center gap-5 pr-5 animate-marquee will-change-transform group-hover:[animation-play-state:paused]"
          style={{ animation: "marquee 32s linear infinite" }}
        >
          {PARTNERS.map((partner, index) => renderCard(partner, `track1-${partner.name}-${index}`))}
        </div>

        {/* Second Duplicate Marquee Track (Seamless Loop) */}
        <div
          aria-hidden="true"
          className="flex shrink-0 items-center gap-5 pr-5 animate-marquee will-change-transform group-hover:[animation-play-state:paused]"
          style={{ animation: "marquee 32s linear infinite" }}
        >
          {PARTNERS.map((partner, index) => renderCard(partner, `track2-${partner.name}-${index}`))}
        </div>

        {/* Right Edge Fade Mask */}
        <div className="pointer-events-none absolute right-0 top-0 bottom-0 w-20 sm:w-36 bg-gradient-to-l from-[#F7F9FA] dark:from-[#060D17] to-transparent z-10" />
      </div>
    </section>
  );
}
