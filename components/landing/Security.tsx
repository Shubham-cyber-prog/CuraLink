"use client";

import React from "react";
import { Shield, Lock, Server, ShieldCheck } from "lucide-react";
import { MotionSpotlightCard } from "@/components/landing/MotionPrimitives";

const SECURITY_ITEMS = [
  {
    icon: Shield,
    title: "NMC Guidelines Compliant",
    description: "Every doctor is NMC verified. Telemedicine practice standards are strictly followed for all virtual consults.",
  },
  {
    icon: Lock,
    title: "DPDP Act 2023 Protected",
    description: "Your health records are stored with explicit consent protocols. Zero non-consensual sharing or advertising.",
  },
  {
    icon: ShieldCheck,
    title: "256-Bit AES Encryption",
    description: "Video streams, medical chats, and clinical records are end-to-end encrypted in transit and at rest.",
  },
  {
    icon: Server,
    title: "Indian Data Sovereignty",
    description: "All electronic medical records are hosted strictly in domestic, MeitY-empaneled Indian data centers.",
  },
];

export function Security() {
  return (
    <section id="security" className="py-20 sm:py-24 border-b border-border bg-surface-elevated/40">
      <div className="mx-auto max-w-6xl px-6">
        <div data-gsap-heading className="max-w-2xl">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#006D77]">
            Security & Compliance
          </span>
          <h2 className="mt-3 text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
            Your medical privacy, rigorously protected.
          </h2>
          <p className="mt-3 text-base text-muted leading-relaxed">
            Built from the ground up to comply with Indian healthcare regulations and global privacy standards.
          </p>
        </div>

        <div className="mt-14 grid grid-cols-1 md:grid-cols-2 gap-6">
          {SECURITY_ITEMS.map((item, index) => (
            <MotionSpotlightCard
              key={item.title}
              data-gsap-stagger-item
              skipEntrance
              index={index}
              hoverLift={-5}
              className="flex gap-4 p-6 rounded-2xl border border-border bg-surface hover:border-[#006D77]/45 dark:hover:border-[#83C5BE]/45 hover:shadow-[0_16px_40px_-12px_rgba(0,109,119,0.18)] transition-shadow duration-300"
            >
              <div className="h-11 w-11 shrink-0 rounded-xl bg-gradient-to-br from-[#006D77]/15 to-[#83C5BE]/20 text-[#006D77] dark:text-[#83C5BE] flex items-center justify-center transition-transform duration-300 group-hover:scale-105">
                <item.icon className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-foreground">{item.title}</h3>
                <p className="mt-1.5 text-sm text-muted leading-relaxed">{item.description}</p>
              </div>
            </MotionSpotlightCard>
          ))}
        </div>
      </div>
    </section>
  );
}
