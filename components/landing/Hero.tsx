"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  ArrowRight,
  ShieldCheck,
  Clock,
  CheckCircle2,
  Sparkles,
  Star,
  Mic,
  MicOff,
  Video,
  VideoOff,
  PhoneOff,
  Heart,
  Volume2,
  Calendar,
  Thermometer,
  FileCheck2,
  RotateCcw,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { ThreeHeroCanvas } from "@/components/landing/ThreeHeroCanvas";
import { CLINICAL_EASE, CLINICAL_SPRING } from "@/components/landing/MotionPrimitives";

const HERO_CONTAINER_VARIANTS = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: {
      staggerChildren: 0.08,
      delayChildren: 0.05,
    },
  },
};

const HERO_ITEM_VARIANTS = {
  hidden: { opacity: 0, y: 18 },
  show: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.55,
      ease: CLINICAL_EASE,
    },
  },
};

const DEMO_SLOTS = ["10:30 AM", "11:15 AM", "02:30 PM"] as const;

export function Hero() {
  const [timeLeft, setTimeLeft] = useState({ hours: 2, minutes: 45, seconds: 18 });

  // Interactive WebRTC Consultation Stage State
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isCamOff, setIsCamOff] = useState(false);
  const [sessionEndedPreview, setSessionEndedPreview] = useState(false);
  const [callDuration, setCallDuration] = useState(262);
  const [heartRate, setHeartRate] = useState(72);
  const [activeTelemetryTab, setActiveTelemetryTab] = useState<"vitals" | "notes">("vitals");
  const [selectedSlot, setSelectedSlot] = useState<string>("10:30 AM");

  useEffect(() => {
    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev.seconds > 0) return { ...prev, seconds: prev.seconds - 1 };
        if (prev.minutes > 0) return { ...prev, minutes: prev.minutes - 1, seconds: 59 };
        if (prev.hours > 0) return { hours: prev.hours - 1, minutes: 59, seconds: 59 };
        return { hours: 2, minutes: 59, seconds: 59 };
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const callTimer = setInterval(() => {
      if (!sessionEndedPreview) {
        setCallDuration((prev) => prev + 1);
      }
      setHeartRate(72 + Math.floor(Math.sin(Date.now() / 2000) * 2));
    }, 1000);
    return () => clearInterval(callTimer);
  }, [sessionEndedPreview]);

  const formatCallTime = (secs: number) => {
    const m = Math.floor(secs / 60).toString().padStart(2, "0");
    const s = (secs % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  };

  return (
    <section
      data-gsap-hero-section
      className="relative pt-32 sm:pt-40 md:pt-44 pb-20 sm:pb-28 overflow-hidden bg-background"
    >
      {/* Real Interactive Three.js WebGL 3D DNA Double-Helix & Particle Field */}
      <ThreeHeroCanvas />

      {/* Subtle architectural radial glow & fine clinical grid mask */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
        <div
          className="absolute inset-0 opacity-[0.35] dark:opacity-[0.18]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 1px 1px, rgba(0, 109, 119, 0.22) 1px, transparent 0)",
            backgroundSize: "28px 28px",
            maskImage: "radial-gradient(ellipse 75% 60% at 50% 20%, black 35%, transparent 100%)",
            WebkitMaskImage:
              "radial-gradient(ellipse 75% 60% at 50% 20%, black 35%, transparent 100%)",
          }}
        />
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[1100px] h-[640px] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(0,109,119,0.12),rgba(131,197,190,0.06),transparent_70%)]" />
      </div>

      {/* Floating Healthcare Badges (GSAP Scroll Parallax wrapper + Framer Motion Spring Float child) */}
      <div data-gsap-parallax="45" className="hidden xl:block absolute top-52 left-10 z-20 pointer-events-none">
        <motion.div
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0, y: [0, -9, 0] }}
          transition={{
            opacity: { duration: 0.5, delay: 0.35 },
            x: { duration: 0.5, delay: 0.35, ease: CLINICAL_EASE },
            y: { duration: 5.5, repeat: Infinity, ease: "easeInOut" },
          }}
          className="flex items-center gap-3 rounded-2xl border border-slate-200/90 dark:border-white/[0.1] bg-white/88 dark:bg-[#0B1F33]/88 backdrop-blur-xl px-4 py-2.5 shadow-[0_14px_34px_-10px_rgba(11,31,51,0.16)]"
        >
          <div className="flex h-8.5 w-8.5 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="h-4.5 w-4.5" />
          </div>
          <div>
            <p className="text-[11px] font-bold text-slate-900 dark:text-white">NMC Board Verified</p>
            <p className="text-[10px] text-slate-500 dark:text-slate-400">100% Licensed Clinicians</p>
          </div>
        </motion.div>
      </div>

      <div data-gsap-parallax="65" className="hidden xl:block absolute top-60 right-10 z-20 pointer-events-none">
        <motion.div
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0, y: [0, 9, 0] }}
          transition={{
            opacity: { duration: 0.5, delay: 0.45 },
            x: { duration: 0.5, delay: 0.45, ease: CLINICAL_EASE },
            y: { duration: 6.5, repeat: Infinity, ease: "easeInOut", delay: 1 },
          }}
          className="flex items-center gap-3 rounded-2xl border border-slate-200/90 dark:border-white/[0.1] bg-white/88 dark:bg-[#0B1F33]/88 backdrop-blur-xl px-4 py-2.5 shadow-[0_14px_34px_-10px_rgba(11,31,51,0.16)]"
        >
          <div className="flex h-8.5 w-8.5 items-center justify-center rounded-xl bg-teal-500/15 text-[#006D77] dark:text-[#83C5BE]">
            <Clock className="h-4.5 w-4.5" />
          </div>
          <div>
            <p className="text-[11px] font-bold text-slate-900 dark:text-white">&lt; 2 Mins Wait Time</p>
            <p className="text-[10px] text-slate-500 dark:text-slate-400">Instant Video Connect</p>
          </div>
        </motion.div>
      </div>

      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        {/* ─── 1. TOP BADGES & SOCIAL PROOF ─── */}
        <div data-gsap-hero-copy>
        <motion.div
          variants={HERO_CONTAINER_VARIANTS}
          initial="hidden"
          animate="show"
          className="flex flex-col items-center text-center max-w-4xl mx-auto"
        >
          <motion.div
            variants={HERO_ITEM_VARIANTS}
            className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3"
          >
            {/* Clinical Launch Pricing Pill */}
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 shadow-2xs">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span>
                Introductory Consults at <strong>₹199</strong> (60% Off)
              </span>
            </div>

            {/* Countdown Discount Timer */}
            <div className="inline-flex items-center gap-2 rounded-full border border-slate-200/90 dark:border-white/[0.1] bg-white/80 dark:bg-[#0B1F33]/80 backdrop-blur-md px-3.5 py-1 text-xs font-medium text-muted shadow-2xs">
              <Clock className="h-3.5 w-3.5 text-[#006D77] dark:text-[#83C5BE]" />
              <span>Offer window:</span>
              <span className="font-mono tabular-nums font-bold text-foreground">
                {String(timeLeft.hours).padStart(2, "0")}:{String(timeLeft.minutes).padStart(2, "0")}:
                {String(timeLeft.seconds).padStart(2, "0")}
              </span>
            </div>
          </motion.div>

          {/* Headline */}
          <motion.h1
            variants={HERO_ITEM_VARIANTS}
            className="mt-6 text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-[#0B1F33] dark:text-white leading-[1.12]"
          >
            Clinical precision.{" "}
            <span className="font-serif italic font-normal text-[#006D77] dark:text-[#83C5BE]">
              Quiet care.
            </span>
            <span className="block mt-2 text-3xl sm:text-4xl lg:text-5xl font-extrabold">
              Talk to India&apos;s top doctors{" "}
              <span className="bg-gradient-to-r from-[#006D77] to-[#0D9488] dark:from-[#83C5BE] dark:to-emerald-300 bg-clip-text text-transparent">
                in 2 minutes.
              </span>
            </span>
          </motion.h1>

          {/* Subheading */}
          <motion.p
            variants={HERO_ITEM_VARIANTS}
            className="mt-5 text-base sm:text-lg text-muted max-w-2xl leading-relaxed"
          >
            Consult board-certified specialists for diabetes, heart health, pediatrics, and everyday sick visits.
            Browser-native HD video, real-time vitals monitoring, and instant verified prescriptions.
          </motion.p>

          {/* Social Proof Row */}
          <motion.div
            variants={HERO_ITEM_VARIANTS}
            className="mt-6 flex flex-wrap items-center justify-center gap-4 sm:gap-8"
          >
            <div className="flex items-center gap-3">
              <div className="flex -space-x-2.5 overflow-hidden">
                {[
                  "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=80&q=80",
                  "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=80&q=80",
                  "https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=80&q=80",
                  "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=80&q=80",
                ].map((src, i) => (
                  <div
                    key={i}
                    className="relative h-8 w-8 rounded-full border-2 border-white dark:border-[#0B1F33] overflow-hidden shadow-xs"
                  >
                    <Image
                      src={src}
                      alt="Verified patient"
                      fill
                      unoptimized
                      className="object-cover"
                    />
                  </div>
                ))}
              </div>
              <div className="text-left text-xs">
                <p className="font-bold text-foreground">
                  <span data-gsap-counter="100000" data-gsap-suffix="+">100,000+</span> Patients
                </p>
                <p className="text-[11px] text-muted">Treated across 18+ Indian States</p>
              </div>
            </div>

            <div className="h-6 w-px bg-border hidden sm:block" />

            <div className="flex items-center gap-2 text-xs">
              <div className="flex items-center gap-0.5">
                {[...Array(5)].map((_, i) => (
                  <Star key={i} className="h-4 w-4 fill-emerald-500 text-emerald-500" />
                ))}
              </div>
              <div className="text-left">
                <span className="font-bold text-foreground">4.9 / 5</span>
                <span className="text-muted ml-1 text-[11px]">on Trustpilot (12,400+ reviews)</span>
              </div>
            </div>
          </motion.div>

          {/* Primary Action Buttons */}
          <motion.div
            variants={HERO_ITEM_VARIANTS}
            className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3.5 w-full sm:w-auto"
          >
            <motion.div whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }} className="w-full sm:w-auto">
              <Link
                href="/find-doctor"
                className="group relative overflow-hidden inline-flex h-12 w-full sm:w-auto items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#006D77] via-[#0D9488] to-[#0A8896] hover:from-[#005a63] hover:to-[#08727e] px-8 text-sm font-bold text-white shadow-lg shadow-teal-700/25 hover:shadow-xl hover:shadow-teal-700/35 transition-all duration-200"
              >
                <motion.span
                  animate={{ x: ["-100%", "250%"] }}
                  transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut", repeatDelay: 2 }}
                  className="pointer-events-none absolute inset-0 w-1/3 bg-gradient-to-r from-transparent via-white/25 to-transparent skew-x-12"
                />
                <span className="relative z-10">Consult Doctor for ₹199</span>
                <ArrowRight className="relative z-10 h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </Link>
            </motion.div>

            <motion.div whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }} className="w-full sm:w-auto">
              <Link
                href="/symptom-checker"
                className="inline-flex h-12 w-full sm:w-auto items-center justify-center gap-2 rounded-2xl border border-slate-200/90 dark:border-white/[0.12] bg-white/80 dark:bg-[#0B1F33]/70 backdrop-blur-md px-7 text-sm font-semibold text-foreground hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:border-[#006D77]/40 transition-all shadow-xs"
              >
                <Sparkles className="h-4 w-4 text-[#006D77] dark:text-[#83C5BE]" />
                <span>AI Symptom Triage (Free)</span>
              </Link>
            </motion.div>
          </motion.div>
        </motion.div>
        </div>

        {/* ─── 2. INTERACTIVE SIMULATED WEBRTC CONSULTATION STAGE ─── */}
        <motion.div
          data-gsap-hero-stage
          initial={{ opacity: 0, y: 36 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.65, delay: 0.25, ease: CLINICAL_EASE }}
          className="mt-14 sm:mt-16 max-w-5xl mx-auto will-change-transform relative"
        >
          {/* Ambient halo under stage */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-4 rounded-[2.2rem] bg-gradient-to-b from-[#006D77]/15 via-transparent to-transparent blur-2xl -z-10"
          />

          <div className="relative rounded-3xl border border-slate-800/80 dark:border-white/[0.12] bg-[#0B1F33] text-white shadow-[0_30px_90px_rgba(11,31,51,0.42)] overflow-hidden ring-1 ring-inset ring-white/15">
            {/* Subtle top glass reflection */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#83C5BE]/60 to-transparent z-20"
            />

            {/* Top WebRTC Stage Status Bar */}
            <div className="flex flex-wrap items-center justify-between px-5 py-3.5 bg-[#071320] border-b border-white/10 gap-2">
              <div className="flex items-center gap-3">
                <span className="flex h-2.5 w-2.5 rounded-full bg-emerald-400 animate-pulse" />
                <span className="text-xs font-semibold text-white/90">
                  Live WebRTC Clinical Session #MED-8842
                </span>
                <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 px-2.5 py-0.5 text-[10px] font-mono font-bold">
                  <ShieldCheck className="h-3 w-3" />
                  E2E 256-Bit AES
                </span>
              </div>

              <div className="flex items-center gap-4 text-xs font-mono text-white/70">
                <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-emerald-400">
                  <span className="flex gap-0.5 items-end h-3">
                    <span className="w-0.5 h-1.5 bg-emerald-400 rounded-full" />
                    <span className="w-0.5 h-2 bg-emerald-400 rounded-full" />
                    <span className="w-0.5 h-2.5 bg-emerald-400 rounded-full" />
                    <span className="w-0.5 h-3 bg-emerald-400 rounded-full" />
                  </span>
                  <span>HD 1080p · Adaptive WebRTC</span>
                </div>

                <div className="flex items-center gap-1.5 bg-white/5 px-2.5 py-1 rounded-lg border border-white/10">
                  <Clock className="h-3.5 w-3.5 text-[#83C5BE]" />
                  <span className="tabular-nums">
                    Duration: <strong className="text-white">{formatCallTime(callDuration)}</strong>
                  </span>
                </div>
              </div>
            </div>

            {/* Video Consultation Main Grid */}
            <div className="grid lg:grid-cols-12 gap-0 relative">
              {/* Doctor Main Video Stream Area (8 cols) */}
              <div className="lg:col-span-8 relative aspect-video bg-slate-950 overflow-hidden flex items-center justify-center">
                <Image
                  src="/doctor-consultation.jpg"
                  alt="Dr. Priya Sharma, MD - Live Consultation"
                  fill
                  priority
                  className={`object-cover object-center transition-all duration-500 ${
                    sessionEndedPreview ? "opacity-35 blur-xs scale-105" : "opacity-95"
                  }`}
                />

                <div className="absolute inset-0 bg-gradient-to-t from-[#071320] via-transparent to-transparent opacity-80" />

                {/* Interactive E-Rx Summary Toast when user clicks End Consultation */}
                <AnimatePresence>
                  {sessionEndedPreview && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.94, y: 12 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.94, y: 12 }}
                      transition={CLINICAL_SPRING}
                      className="relative z-20 mx-4 max-w-md rounded-2xl border border-[#83C5BE]/30 bg-[#081726]/95 backdrop-blur-xl p-5 shadow-2xl text-left"
                    >
                      <div className="flex items-center gap-2 text-xs font-bold text-emerald-300">
                        <FileCheck2 className="h-4 w-4" />
                        <span>Consultation Preview Complete</span>
                      </div>
                      <h4 className="mt-1.5 text-base font-bold text-white">
                        Digitally Signed E-Prescription Generated
                      </h4>
                      <p className="mt-1 text-xs text-white/75 leading-relaxed">
                        In a real session, your signed PDF prescription (#RX-8842) unlocks immediately with QR pharmacy verification.
                      </p>
                      <div className="mt-4 flex flex-wrap items-center gap-2.5">
                        <Link
                          href="/find-doctor"
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#006D77] hover:bg-[#0A8896] px-3.5 py-2 text-xs font-bold text-white transition-colors"
                        >
                          <span>Book Live Doctor</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => setSessionEndedPreview(false)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 px-3 py-2 text-xs font-semibold text-white/90 cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Resume Demo</span>
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Doctor Overlay Info & Live Audio Meters */}
                {!sessionEndedPreview && (
                  <div className="absolute bottom-4 left-4 right-4 flex items-end justify-between z-10">
                    <div className="flex items-center gap-3 bg-[#0B1F33]/90 backdrop-blur-md border border-white/15 rounded-2xl p-2.5 shadow-lg">
                      <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-[#006D77] to-[#0A8896] flex items-center justify-center font-bold text-white text-xs shadow-xs ring-2 ring-teal-500/30">
                        Dr
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-white tracking-tight">Dr. Priya Sharma, MD</span>
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                          <span className="text-[10px] bg-emerald-500/20 text-emerald-300 px-1.5 py-0.5 rounded-full font-bold flex items-center gap-1">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                            Speaking
                          </span>
                        </div>
                        <p className="text-[10px] text-white/75 mt-0.5">Endocrinologist · AIIMS Faculty (12 yrs exp)</p>
                      </div>

                      <div className="ml-2 pl-3 border-l border-white/20 hidden sm:flex items-center gap-1.5" title="Real-time audio meter">
                        <Volume2 className="h-3.5 w-3.5 text-[#83C5BE]" />
                        <div className="flex items-end gap-0.5 h-4">
                          <span className="w-1 bg-[#83C5BE] rounded-full animate-[pulse_0.6s_ease-in-out_infinite] h-3" />
                          <span className="w-1 bg-[#83C5BE] rounded-full animate-[pulse_0.4s_ease-in-out_infinite] h-4" />
                          <span className="w-1 bg-[#83C5BE] rounded-full animate-[pulse_0.8s_ease-in-out_infinite] h-2" />
                          <span className="w-1 bg-[#83C5BE] rounded-full animate-[pulse_0.5s_ease-in-out_infinite] h-3.5" />
                        </div>
                      </div>
                    </div>

                    {/* Patient Picture-in-Picture Stream */}
                    <div className="hidden sm:block relative w-36 h-26 rounded-2xl border-2 border-teal-500/40 overflow-hidden shadow-2xl bg-black ring-2 ring-black/40">
                      {isCamOff ? (
                        <div className="w-full h-full flex flex-col items-center justify-center bg-slate-900 text-white/60">
                          <VideoOff className="h-5 w-5 mb-1 text-slate-400" />
                          <span className="text-[10px] font-medium">Camera Off</span>
                        </div>
                      ) : (
                        <Image
                          src="/patient-webcam.jpg"
                          alt="Patient preview"
                          fill
                          className="object-cover"
                        />
                      )}
                      <span className="absolute bottom-1.5 left-1.5 bg-black/70 backdrop-blur-xs text-[10px] px-2 py-0.5 rounded-md text-white font-semibold flex items-center gap-1">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        You (HD)
                      </span>
                    </div>
                  </div>
                )}

                {/* WebRTC Interactive Control Bar */}
                <div className="absolute top-4 right-4 flex items-center gap-2 bg-[#0B1F33]/90 backdrop-blur-md border border-white/15 rounded-2xl p-1.5 z-10 shadow-lg">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.9 }}
                    onClick={() => setIsMicMuted(!isMicMuted)}
                    className={`flex h-8.5 w-8.5 items-center justify-center rounded-xl text-xs transition-all cursor-pointer ${
                      isMicMuted ? "bg-red-500/80 text-white" : "bg-white/10 hover:bg-white/20 text-white"
                    }`}
                    title={isMicMuted ? "Unmute Microphone" : "Mute Microphone"}
                  >
                    {isMicMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  </motion.button>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.9 }}
                    onClick={() => setIsCamOff(!isCamOff)}
                    className={`flex h-8.5 w-8.5 items-center justify-center rounded-xl text-xs transition-all cursor-pointer ${
                      isCamOff ? "bg-red-500/80 text-white" : "bg-white/10 hover:bg-white/20 text-white"
                    }`}
                    title={isCamOff ? "Turn Camera On" : "Turn Camera Off"}
                  >
                    {isCamOff ? <VideoOff className="h-4 w-4" /> : <Video className="h-4 w-4" />}
                  </motion.button>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.9 }}
                    onClick={() => setSessionEndedPreview((prev) => !prev)}
                    className="flex h-8.5 w-8.5 items-center justify-center rounded-xl bg-red-600 hover:bg-red-700 text-white transition-all cursor-pointer shadow-sm"
                    title="Preview End Consultation"
                  >
                    <PhoneOff className="h-4 w-4" />
                  </motion.button>
                </div>
              </div>

              {/* Live Clinical Telemetry & Slot Booker (4 cols) */}
              <div className="lg:col-span-4 p-5 sm:p-6 bg-[#071320] border-t lg:border-t-0 lg:border-l border-white/10 flex flex-col justify-between">
                <div>
                  {/* Telemetry Tabs with Shared Sliding Pill */}
                  <div className="grid grid-cols-2 gap-1 bg-white/5 p-1 rounded-2xl border border-white/10 text-xs">
                    {(["vitals", "notes"] as const).map((tab) => {
                      const active = activeTelemetryTab === tab;
                      return (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => setActiveTelemetryTab(tab)}
                          className={`relative py-2 rounded-xl font-bold transition-colors cursor-pointer ${
                            active ? "text-white" : "text-white/65 hover:text-white"
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="hero-telemetry-tab"
                              transition={CLINICAL_SPRING}
                              className="absolute inset-0 rounded-xl bg-gradient-to-r from-[#006D77] to-[#0A8896] shadow-sm -z-0"
                            />
                          )}
                          <span className="relative z-10">
                            {tab === "vitals" ? "Live Vitals" : "Doctor Notes"}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <AnimatePresence mode="wait">
                    {activeTelemetryTab === "vitals" ? (
                      <motion.div
                        key="vitals"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.18 }}
                        className="mt-4 space-y-3"
                      >
                        {/* Heart Rate Metric with Animated ECG Trace */}
                        <div className="p-3.5 rounded-2xl border border-white/10 bg-white/[0.04]">
                          <div className="flex items-center justify-between text-xs">
                            <span className="flex items-center gap-1.5 text-white/70 font-medium">
                              <Heart className="h-3.5 w-3.5 text-rose-400 animate-pulse" />
                              <span>Heart Rate (PPG)</span>
                            </span>
                            <span className="font-mono text-[10px] text-emerald-400 font-bold bg-emerald-500/15 px-2 py-0.5 rounded-full">
                              Normal Sinus
                            </span>
                          </div>
                          <div className="mt-1 flex items-baseline justify-between">
                            <div className="flex items-baseline gap-2">
                              <span className="text-3xl font-mono tabular-nums font-extrabold text-white">
                                {heartRate}
                              </span>
                              <span className="text-xs text-white/60 font-mono">BPM</span>
                            </div>
                            <div className="w-28 h-6 overflow-hidden">
                              <svg className="w-full h-full text-[#83C5BE]" viewBox="0 0 100 20" fill="none">
                                <motion.path
                                  d="M 0 10 L 20 10 L 24 8 L 28 10 L 32 10 L 36 2 L 40 18 L 44 6 L 48 10 L 56 10 L 60 8 L 64 10 L 100 10"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  initial={{ pathLength: 0.2, opacity: 0.6 }}
                                  animate={{ pathLength: 1, opacity: [0.6, 1, 0.7] }}
                                  transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
                                />
                              </svg>
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div className="p-3 rounded-2xl border border-white/10 bg-white/[0.04]">
                            <span className="text-[10px] text-white/60 uppercase font-semibold block">Blood Oxygen</span>
                            <div className="mt-1 flex items-baseline gap-1">
                              <span className="text-2xl font-mono font-extrabold text-white">98%</span>
                              <span className="text-[10px] text-emerald-400 font-mono font-bold">SpO2</span>
                            </div>
                            <span className="text-[10px] text-slate-400 mt-0.5 block">Room air saturation</span>
                          </div>

                          <div className="p-3 rounded-2xl border border-white/10 bg-white/[0.04]">
                            <span className="text-[10px] text-white/60 uppercase font-semibold block">Blood Pressure</span>
                            <div className="mt-1 flex items-baseline gap-1">
                              <span className="text-2xl font-mono font-extrabold text-white">120/80</span>
                              <span className="text-[10px] text-white/60 font-mono">mmHg</span>
                            </div>
                            <span className="text-[10px] text-emerald-400 mt-0.5 block">Normotensive</span>
                          </div>
                        </div>

                        <div className="p-3 rounded-2xl border border-white/10 bg-white/[0.04] flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Thermometer className="h-4 w-4 text-amber-400" />
                            <span className="text-xs text-white/80 font-medium">Core Temperature</span>
                          </div>
                          <span className="font-mono text-xs font-bold text-white bg-white/10 px-2 py-0.5 rounded-md">
                            98.4 °F (Afebrile)
                          </span>
                        </div>
                      </motion.div>
                    ) : (
                      <motion.div
                        key="notes"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.18 }}
                        className="mt-4 p-4 rounded-2xl border border-white/10 bg-white/[0.04] text-xs text-white/80 space-y-2.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-white flex items-center gap-1.5">
                            <CheckCircle2 className="h-3.5 w-3.5 text-[#83C5BE]" />
                            Clinical Assessment:
                          </span>
                          <span className="text-[10px] font-mono text-emerald-300 bg-emerald-500/20 px-2 py-0.5 rounded-full">
                            AIIMS Protocol
                          </span>
                        </div>
                        <p className="text-[11px] text-white/70 leading-relaxed">
                          Patient presenting with postprandial fatigue and elevated fasting glucose (128 mg/dL).
                          Initiating clinical management protocol.
                        </p>
                        <div className="p-2 rounded-xl bg-white/5 border border-white/10 text-[11px] space-y-1">
                          <p className="font-bold text-white">Prescribed:</p>
                          <p className="text-[#83C5BE] font-mono">• Tab. Metformin 500mg (Daily)</p>
                          <p className="text-[#83C5BE] font-mono">• HbA1c Lab Panel (Ordered)</p>
                        </div>
                        <div className="pt-2 border-t border-white/10 text-[10px] text-emerald-300 font-semibold flex items-center gap-1">
                          <CheckCircle2 className="h-3 w-3" />
                          <span>NMC Digital Rx Ready (Cryptographically Signed)</span>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Instant Consult Booking Action */}
                <div className="mt-6 pt-4 border-t border-white/10">
                  <div className="flex items-center justify-between text-xs mb-2.5">
                    <span className="text-white/80 font-medium">Available Slots Today:</span>
                    <span className="text-emerald-400 font-bold bg-emerald-500/15 px-2 py-0.5 rounded-full">₹199 only</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 mb-3.5">
                    {DEMO_SLOTS.map((slot) => {
                      const active = selectedSlot === slot;
                      return (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => setSelectedSlot(slot)}
                          className={`relative py-2 text-xs rounded-xl font-bold transition-colors cursor-pointer ${
                            active ? "text-white" : "bg-white/5 border border-white/10 text-white/80 hover:bg-white/10"
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="hero-slot-pill"
                              transition={CLINICAL_SPRING}
                              className="absolute inset-0 rounded-xl bg-gradient-to-r from-[#006D77] to-[#0A8896] ring-2 ring-[#83C5BE]/50 shadow-sm"
                            />
                          )}
                          <span className="relative z-10">{slot}</span>
                        </button>
                      );
                    })}
                  </div>

                  <motion.div whileHover={{ scale: 1.01 }} whileTap={{ scale: 0.99 }}>
                    <Link
                      href={`/find-doctor?doctor=Dr.%20Priya%20Sharma&slot=${encodeURIComponent(selectedSlot)}`}
                      className="w-full flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#006D77] via-[#0D9488] to-[#0A8896] hover:from-[#005a63] hover:to-[#08727e] py-3.5 px-4 text-xs sm:text-sm font-bold text-white shadow-lg shadow-teal-900/40 hover:shadow-teal-700/60 transition-all group"
                    >
                      <Calendar className="h-4 w-4 text-[#83C5BE] transition-transform group-hover:scale-110" />
                      <span>Confirm Consultation ({selectedSlot})</span>
                      <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                    </Link>
                  </motion.div>
                </div>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
