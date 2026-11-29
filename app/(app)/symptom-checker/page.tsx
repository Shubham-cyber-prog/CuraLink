"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  UserCheck,
  Video,
} from "lucide-react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/Badge";

interface MatchedDoctorSummary {
  id: string;
  name: string;
  specialization: string;
  experienceYears: number;
  consultationFee: number;
  consultationModes: string[];
  city?: string | null;
}

interface SymptomAnalysis {
  urgencyLevel: "LOW" | "MEDIUM" | "MODERATE" | "HIGH" | "EMERGENCY";
  triageCategory: "GREEN" | "YELLOW" | "RED";
  urgencyLabel?: string;
  summary: string;
  recommendedSpecialist?: string;
  possibleCauses: string[];
  recommendedAction: string;
  redFlagsToWatch?: string[];
  selfCareTips?: string[];
  questionsForDoctor?: string[];
  matchedDoctors?: MatchedDoctorSummary[];
  suggestBooking?: boolean;
  disclaimer?: string;
  isEmergency?: boolean;
  mlPrediction?: {
    urgencyLevel: string;
    confidence: number;
    confidencePercentage?: number;
    modelType?: string;
  } | null;
}

const SYMPTOM_QUICK_CHIPS = [
  "Fever & body ache",
  "Persistent dry cough & throat soreness",
  "Throbbing headache & light sensitivity",
  "Lower back / joint pain",
  "Stomach cramps & nausea",
  "Skin rash or itching",
];

export default function SymptomCheckerPage() {
  const shouldReduceMotion = useReducedMotion();

  // Multi-step assessment state: 1 = Symptoms, 2 = Clarifying Questions, 3 = Assessment
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1: Symptoms Intake
  const [primarySymptoms, setPrimarySymptoms] = useState("");
  const [duration, setDuration] = useState("a-few-days");
  const [severity, setSeverity] = useState<"mild" | "moderate" | "severe">("moderate");

  // Step 2: Clinical Context & Optional Live Vitals
  const [associatedFever, setAssociatedFever] = useState<"no" | "mild" | "high">("no");
  const [existingConditions, setExistingConditions] = useState("");
  const [vitalsTemp, setVitalsTemp] = useState("");
  const [vitalsSpo2, setVitalsSpo2] = useState("");
  const [vitalsBp, setVitalsBp] = useState("");
  const [vitalsHr, setVitalsHr] = useState("");

  // Step 3: Analysis Result
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<SymptomAnalysis | null>(null);

  const handleRunAssessment = async () => {
    if (!primarySymptoms.trim()) {
      setError("Please describe your symptoms to begin clinical triage.");
      return;
    }

    setIsLoading(true);
    setError(null);

    // Build synthesized clinical query
    const durationLabel =
      duration === "today"
        ? "started today"
        : duration === "a-few-days"
        ? "lasting 2-3 days"
        : duration === "weeks"
        ? "lasting multiple weeks"
        : "chronic (over a month)";

    const feverLabel =
      associatedFever === "high"
        ? "with high fever"
        : associatedFever === "mild"
        ? "with low-grade fever"
        : "no fever";

    const vitalsParts: string[] = [];
    if (vitalsTemp.trim()) vitalsParts.push(`Temp: ${vitalsTemp.trim()}°F`);
    if (vitalsSpo2.trim()) vitalsParts.push(`SpO2: ${vitalsSpo2.trim()}%`);
    if (vitalsBp.trim()) vitalsParts.push(`BP: ${vitalsBp.trim()} mmHg`);
    if (vitalsHr.trim()) vitalsParts.push(`Heart Rate: ${vitalsHr.trim()} bpm`);

    const fullMessage = `${primarySymptoms.trim()}. Duration: ${durationLabel}. Severity: ${severity}. Fever: ${feverLabel}.${
      vitalsParts.length > 0 ? ` Recorded vitals: ${vitalsParts.join(", ")}.` : ""
    }${
      existingConditions.trim() ? ` Prior medical history: ${existingConditions.trim()}.` : ""
    }`;

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (typeof window !== "undefined") {
        const token =
          localStorage.getItem("curalink_token") || sessionStorage.getItem("curalink_token");
        if (token) headers["Authorization"] = `Bearer ${token}`;
      }

      const res = await fetch("/api/symptoms/analyze", {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify({
          symptoms: fullMessage,
          messages: [{ role: "user", content: fullMessage }],
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.message || data.error || "Unable to complete clinical triage assessment.");
      }

      const result = data.data || data;
      setAnalysis(result);
      setStep(3);
    } catch (err: any) {
      console.error("Symptom assessment error:", err);
      setError(err.message || "Failed to reach clinical evaluation service. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleReset = () => {
    setStep(1);
    setPrimarySymptoms("");
    setDuration("a-few-days");
    setSeverity("moderate");
    setAssociatedFever("no");
    setExistingConditions("");
    setVitalsTemp("");
    setVitalsSpo2("");
    setVitalsBp("");
    setVitalsHr("");
    setAnalysis(null);
    setError(null);
  };

  return (
    <div className="mx-auto max-w-3xl py-6 px-4 sm:px-6 space-y-6">
      {/* Top Header */}
      <div className="border-b border-slate-200/80 dark:border-slate-800 pb-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="flex h-2 w-2 rounded-full bg-emerald-500" />
              <span className="text-xs font-semibold text-[#0D9488] dark:text-[#14B8A6] uppercase tracking-wider">
                Clinical Triage Tool
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
              Symptom Assessment &amp; Triage
            </h1>
          </div>

          <Badge variant="info">
            <ShieldCheck className="h-3.5 w-3.5 text-slate-500" />
            <span>Encrypted &amp; Confidential</span>
          </Badge>
        </div>
        <p className="mt-2 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          Answer a few clinical questions to evaluate urgency, explore possible explanations, and connect with the right medical specialist.
        </p>

        {/* Step Progression Bar */}
        <div className="grid grid-cols-3 gap-2 mt-5">
          {[
            { num: 1, label: "1. Primary Symptoms" },
            { num: 2, label: "2. Clinical Context" },
            { num: 3, label: "3. Triage & Guidance" },
          ].map((s) => (
            <div
              key={s.num}
              className={`rounded-lg border p-2 text-xs font-medium transition-colors ${
                step === s.num
                  ? "border-[#0D9488] bg-teal-50/60 dark:bg-teal-950/40 text-[#0D9488] dark:text-[#14B8A6] font-semibold"
                  : step > s.num
                  ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50/30 text-emerald-800 dark:text-emerald-300"
                  : "border-slate-200 dark:border-slate-800 text-slate-400"
              }`}
            >
              {s.label}
            </div>
          ))}
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Step Content */}
      <AnimatePresence mode="wait">
        {step === 1 && (
          <motion.div
            key="step1"
            initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            className="space-y-6"
          >
            {/* Primary complaint */}
            <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <label className="text-sm font-semibold text-slate-900 dark:text-white block">
                What are your main symptoms?
              </label>
              <textarea
                value={primarySymptoms}
                onChange={(e) => setPrimarySymptoms(e.target.value)}
                placeholder="e.g. Throbbing pain behind my forehead and eyes since yesterday morning, sensitive to bright light."
                rows={4}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-3.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#0D9488]"
              />
              <div className="flex flex-wrap gap-1.5 pt-1">
                {SYMPTOM_QUICK_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() =>
                      setPrimarySymptoms((prev) =>
                        prev.trim() ? `${prev.trim()}, ${chip.toLowerCase()}` : chip
                      )
                    }
                    className="rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:border-[#0D9488] hover:text-[#0D9488] cursor-pointer transition-colors"
                  >
                    + {chip}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-slate-400">
                Please include where you feel discomfort and how it started.
              </p>
            </div>

            {/* Duration */}
            <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <label className="text-sm font-semibold text-slate-900 dark:text-white block">
                How long have these symptoms persisted?
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { key: "today", label: "Started Today" },
                  { key: "a-few-days", label: "2 - 3 Days" },
                  { key: "weeks", label: "1 - 3 Weeks" },
                  { key: "chronic", label: "Over a Month" },
                ].map((d) => (
                  <button
                    key={d.key}
                    type="button"
                    onClick={() => setDuration(d.key)}
                    className={`rounded-xl p-3 text-xs font-medium border text-center transition-colors cursor-pointer ${
                      duration === d.key
                        ? "border-[#0D9488] bg-teal-50 dark:bg-teal-950/50 text-[#0D9488] dark:text-[#14B8A6] font-semibold"
                        : "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100"
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Severity scale */}
            <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <label className="text-sm font-semibold text-slate-900 dark:text-white block">
                How would you rate the intensity?
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { key: "mild", label: "Mild", desc: "Noticeable but doesn't interrupt daily routine" },
                  { key: "moderate", label: "Moderate", desc: "Disrupts focus, work, or sleep" },
                  { key: "severe", label: "Severe", desc: "Significant pain or intense discomfort" },
                ].map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => setSeverity(s.key as any)}
                    className={`rounded-xl p-3 text-left border transition-colors cursor-pointer ${
                      severity === s.key
                        ? "border-[#0D9488] bg-teal-50 dark:bg-teal-950/50 text-[#0D9488] dark:text-[#14B8A6]"
                        : "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                    }`}
                  >
                    <p className="text-xs font-semibold">{s.label}</p>
                    <p className="text-[10px] text-slate-400 mt-1 leading-normal">{s.desc}</p>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <Button
                onClick={() => {
                  if (!primarySymptoms.trim()) {
                    setError("Please describe your symptoms before proceeding.");
                    return;
                  }
                  setError(null);
                  setStep(2);
                }}
                className="bg-[#0D9488] hover:bg-[#0F766E] text-white"
              >
                <span>Continue to Clinical Details</span>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </motion.div>
        )}

        {step === 2 && (
          <motion.div
            key="step2"
            initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            className="space-y-6"
          >
            {/* Fever check */}
            <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <label className="text-sm font-semibold text-slate-900 dark:text-white block">
                Do you have a fever or elevated temperature?
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { key: "no", label: "No Fever", desc: "Normal body temperature" },
                  { key: "mild", label: "Low-Grade Fever", desc: "Under 101°F (38.3°C)" },
                  { key: "high", label: "High Fever", desc: "Over 101°F (38.3°C) or chills" },
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setAssociatedFever(f.key as any)}
                    className={`rounded-xl p-3 text-left border transition-colors cursor-pointer ${
                      associatedFever === f.key
                        ? "border-[#0D9488] bg-teal-50 dark:bg-teal-950/50 text-[#0D9488] dark:text-[#14B8A6]"
                        : "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                    }`}
                  >
                    <p className="text-xs font-semibold">{f.label}</p>
                    <p className="text-[10px] text-slate-400 mt-1 leading-normal">{f.desc}</p>
                  </button>
                ))}
              </div>
            </div>

            {/* Optional Current Vitals */}
            <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-sm font-semibold text-slate-900 dark:text-white block">
                  Current Measured Vitals (Optional — Improves AI Triage Accuracy)
                </label>
                <Activity className="h-4 w-4 text-[#0D9488]" />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="text-[11px] text-slate-500 block mb-1">Temp (°F)</label>
                  <input
                    type="text"
                    value={vitalsTemp}
                    onChange={(e) => setVitalsTemp(e.target.value)}
                    placeholder="e.g. 100.4"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[#0D9488]"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-500 block mb-1">SpO2 (%)</label>
                  <input
                    type="text"
                    value={vitalsSpo2}
                    onChange={(e) => setVitalsSpo2(e.target.value)}
                    placeholder="e.g. 98"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[#0D9488]"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-500 block mb-1">BP (mmHg)</label>
                  <input
                    type="text"
                    value={vitalsBp}
                    onChange={(e) => setVitalsBp(e.target.value)}
                    placeholder="e.g. 122/82"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[#0D9488]"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-500 block mb-1">Pulse (bpm)</label>
                  <input
                    type="text"
                    value={vitalsHr}
                    onChange={(e) => setVitalsHr(e.target.value)}
                    placeholder="e.g. 76"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[#0D9488]"
                  />
                </div>
              </div>
            </div>

            {/* Medical context */}
            <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <label className="text-sm font-semibold text-slate-900 dark:text-white block">
                Relevant Medical History or Medications (Optional)
              </label>
              <textarea
                value={existingConditions}
                onChange={(e) => setExistingConditions(e.target.value)}
                placeholder="e.g. Asthma, hypertension, taking daily antihistamines, or pregnant."
                rows={3}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-3.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#0D9488]"
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              <Button variant="outline" onClick={() => setStep(1)} disabled={isLoading}>
                <ChevronLeft className="h-4 w-4" />
                <span>Back</span>
              </Button>

              <Button
                onClick={handleRunAssessment}
                disabled={isLoading}
                className="bg-[#0D9488] hover:bg-[#0F766E] text-white px-6 font-semibold"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                    <span>Analyzing Clinical Profile...</span>
                  </>
                ) : (
                  <span>Generate Assessment</span>
                )}
              </Button>
            </div>
          </motion.div>
        )}

        {step === 3 && analysis && (
          <motion.div
            key="step3"
            initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            className="space-y-6"
          >
            {/* Triage Card */}
            <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 shadow-xs">
              {/* Urgency Badge Header */}
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block mb-1">
                    Clinical Triage Evaluation
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {(analysis.urgencyLevel === "EMERGENCY" || analysis.isEmergency) && (
                      <Badge variant="emergency">🚨 Emergency · Immediate Care Required</Badge>
                    )}
                    {analysis.urgencyLevel !== "EMERGENCY" && !analysis.isEmergency && analysis.triageCategory === "GREEN" && (
                      <Badge variant="verified">Green · Routine Care / Low Urgency</Badge>
                    )}
                    {analysis.urgencyLevel !== "EMERGENCY" && !analysis.isEmergency && analysis.triageCategory === "YELLOW" && (
                      <Badge variant="pending">Yellow · Consultation Recommended</Badge>
                    )}
                    {analysis.urgencyLevel !== "EMERGENCY" && !analysis.isEmergency && analysis.triageCategory === "RED" && (
                      <Badge variant="emergency">Red · Urgent Clinical Attention Advised</Badge>
                    )}
                    {analysis.recommendedSpecialist && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 px-3 py-1 text-[11px] font-semibold text-[#006D77] dark:text-[#83C5BE]">
                        <Stethoscope className="h-3 w-3" />
                        Recommended: {analysis.recommendedSpecialist}
                      </span>
                    )}
                    {analysis.mlPrediction?.confidencePercentage && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                        <Sparkles className="h-3 w-3" />
                        ML Confidence: {analysis.mlPrediction.confidencePercentage}%
                      </span>
                    )}
                  </div>
                </div>

                <Button variant="outline" size="sm" onClick={handleReset} className="self-start sm:self-auto">
                  <RotateCcw className="h-3.5 w-3.5 mr-1" />
                  New Assessment
                </Button>
              </div>

              {/* Clinical Summary */}
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                  Clinical Summary
                </h3>
                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed bg-slate-50 dark:bg-slate-800/50 p-4 rounded-xl border border-slate-100 dark:border-slate-800">
                  {analysis.summary}
                </p>
              </div>

              {/* Possible Explanations */}
              {analysis.possibleCauses && analysis.possibleCauses.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                    Possible Explanations to Discuss with a Clinician
                  </h3>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {analysis.possibleCauses.map((cause, idx) => (
                      <div
                        key={idx}
                        className="flex items-start gap-2.5 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 text-xs font-medium text-slate-800 dark:text-slate-200"
                      >
                        <CheckCircle2 className="h-4 w-4 text-[#0D9488] shrink-0 mt-0.5" />
                        <span>{cause}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Recommended Action */}
              <div className="pt-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                  Recommended Action Plan
                </h3>
                <p className="text-sm font-medium text-slate-900 dark:text-white leading-relaxed">
                  {analysis.recommendedAction}
                </p>
              </div>

              {/* Red Flags & Self-Care & Questions Grid */}
              <div className="grid gap-4 sm:grid-cols-2">
                {analysis.redFlagsToWatch && analysis.redFlagsToWatch.length > 0 && (
                  <div className="rounded-xl border border-rose-200/80 dark:border-rose-900/60 bg-rose-50/50 dark:bg-rose-950/20 p-4 space-y-2">
                    <h4 className="text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Red Flags to Watch For
                    </h4>
                    <ul className="space-y-1 text-xs text-rose-900 dark:text-rose-200 list-disc pl-4">
                      {analysis.redFlagsToWatch.map((rf, idx) => (
                        <li key={idx}>{rf}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {analysis.selfCareTips && analysis.selfCareTips.length > 0 && (
                  <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 p-4 space-y-2">
                    <h4 className="text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Safe Supportive Self-Care
                    </h4>
                    <ul className="space-y-1 text-xs text-emerald-900 dark:text-emerald-200 list-disc pl-4">
                      {analysis.selfCareTips.map((tip, idx) => (
                        <li key={idx}>{tip}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {analysis.questionsForDoctor && analysis.questionsForDoctor.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 p-4 space-y-2">
                  <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    Questions to Ask Your Clinician
                  </h4>
                  <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300 list-disc pl-4">
                    {analysis.questionsForDoctor.map((q, idx) => (
                      <li key={idx}>{q}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Matched Verified Doctors Directly from PostgreSQL */}
              {analysis.matchedDoctors && analysis.matchedDoctors.length > 0 ? (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Recommended Verified CuraLink Specialists
                    </h3>
                    <Link href="/find-doctor" className="text-xs font-semibold text-[#0D9488] hover:underline">
                      View All Doctors &rarr;
                    </Link>
                  </div>
                  <div className="grid gap-3">
                    {analysis.matchedDoctors.map((doc) => (
                      <div
                        key={doc.id}
                        className="rounded-xl border border-teal-200/80 dark:border-teal-800/60 bg-teal-50/40 dark:bg-teal-950/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-slate-900 dark:text-white">
                              Dr. {doc.name.replace(/^Dr\.\s*/i, "")}
                            </span>
                            <span className="rounded-full bg-white dark:bg-slate-900 border border-teal-200 dark:border-teal-800 px-2 py-0.5 text-[10px] font-bold text-[#0D9488]">
                              {doc.specialization}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                            <span>{doc.experienceYears} yrs exp</span>
                            <span>₹{doc.consultationFee} fee</span>
                            {doc.city && <span>{doc.city}</span>}
                            <span className="inline-flex items-center gap-1">
                              {doc.consultationModes.includes("VIDEO") ? <Video className="h-3 w-3" /> : <UserCheck className="h-3 w-3" />}
                              {doc.consultationModes.join(", ")}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Button asChild variant="outline" size="sm">
                            <Link href={`/doctors/${doc.id}`}>Profile</Link>
                          </Button>
                          <Button asChild size="sm" className="bg-[#0D9488] hover:bg-[#0F766E] text-white">
                            <Link href={`/doctors/${doc.id}/book`}>Book Now</Link>
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-teal-200 dark:border-teal-800/80 bg-teal-50/60 dark:bg-teal-950/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0D9488] text-white shrink-0">
                      <Stethoscope className="h-5 w-5" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                        Speak with a Licensed Doctor
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Share this triage summary directly with a specialist over video consultation.
                      </p>
                    </div>
                  </div>

                  <Button asChild className="bg-[#0D9488] hover:bg-[#0F766E] text-white shrink-0">
                    <Link href="/find-doctor">Browse Verified Doctors</Link>
                  </Button>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Prominent Medical Disclaimer Banner */}
      <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4 text-xs text-slate-500 dark:text-slate-400 leading-relaxed flex items-start gap-3">
        <Info className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold text-slate-700 dark:text-slate-300 block mb-0.5">
            Clinical Information Disclaimer
          </span>
          This tool provides informational guidance and does not replace professional medical evaluation. It does not prescribe medications. For life-threatening emergencies, chest pain, or severe breathing difficulties, immediately contact local emergency services (112 / 911).
        </div>
      </div>
    </div>
  );
}
