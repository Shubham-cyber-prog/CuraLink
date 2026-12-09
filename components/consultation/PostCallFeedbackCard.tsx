"use client";

import React, { useState } from "react";
import { Star, CheckCircle2, Sparkles, Loader2, MessageSquareHeart } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { api } from "@/lib/api";

interface PostCallFeedbackCardProps {
  doctorId: string;
  doctorName: string;
  doctorSpecialty?: string;
  appointmentId: string;
  onSubmitted?: () => void;
}

const RATING_LABELS: Record<number, { title: string; subtitle: string; badge: string }> = {
  1: { title: "Needs Improvement", subtitle: "Sorry to hear that — tell us what went wrong", badge: "Poor" },
  2: { title: "Could Be Better", subtitle: "Help us improve your next consultation", badge: "Fair" },
  3: { title: "Good Consultation", subtitle: "What could make it a 5-star visit?", badge: "Good" },
  4: { title: "Very Good Care", subtitle: "Glad the consultation was helpful", badge: "Great" },
  5: { title: "Exceptional Care!", subtitle: "Share what stood out with your doctor", badge: "Top Rated" },
};

const POSITIVE_TAGS = [
  "Listened patiently",
  "Clear diagnosis & steps",
  "Joined on time",
  "Crisp audio & video",
  "Helpful e-Rx plan",
  "Very reassuring",
];

const IMPROVEMENT_TAGS = [
  "Audio or video lag",
  "Started late",
  "Felt rushed",
  "Needed clearer instructions",
  "Network disconnection",
];

export function PostCallFeedbackCard({
  doctorId,
  doctorName,
  doctorSpecialty,
  appointmentId,
  onSubmitted,
}: PostCallFeedbackCardProps) {
  const [rating, setRating] = useState<number>(5);
  const [hoveredStar, setHoveredStar] = useState<number | null>(null);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeStar = hoveredStar ?? rating;
  const labelInfo = RATING_LABELS[activeStar] || RATING_LABELS[5];
  const tagPool = rating >= 4 ? POSITIVE_TAGS : IMPROVEMENT_TAGS;

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || isSubmitted) return;
    setErrorMsg(null);
    setIsSubmitting(true);

    const tagSummary = selectedTags.length > 0 ? selectedTags.join(" • ") : "";
    const userNote = comment.trim();
    const combinedComment = [tagSummary, userNote].filter(Boolean).join(" — ") || labelInfo.title;

    try {
      const res = await api.post("/reviews", {
        doctorId,
        appointmentId,
        rating,
        comment: combinedComment,
      });

      if (!res?.success) {
        throw new Error(res?.message || "Could not submit your feedback.");
      }

      setIsSubmitted(true);
      onSubmitted?.();
    } catch (err: any) {
      const msg = String(err?.message || "");
      if (msg.toLowerCase().includes("already submitted")) {
        setIsSubmitted(true);
        onSubmitted?.();
      } else {
        setErrorMsg(msg || "Unable to save feedback right now. Please try again.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="rounded-3xl border border-slate-200/90 dark:border-white/[0.1] bg-white dark:bg-[#0B1F33] p-6 shadow-[0_12px_36px_-10px_rgba(11,31,51,0.12)] text-left">
      <AnimatePresence mode="wait">
        {isSubmitted ? (
          <motion.div
            key="submitted"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            className="py-4 text-center space-y-3"
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#0B1F33] dark:text-white">
                Thanks for rating {doctorName}!
              </h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Your {rating}-star feedback helps patients discover trusted clinicians on CuraLink.
              </p>
            </div>
            <div className="flex items-center justify-center gap-1 pt-1">
              {[1, 2, 3, 4, 5].map((s) => (
                <Star
                  key={s}
                  className={`h-5 w-5 ${
                    s <= rating ? "fill-amber-400 text-amber-400" : "text-slate-300 dark:text-slate-600"
                  }`}
                />
              ))}
            </div>
          </motion.div>
        ) : (
          <motion.form
            key="form"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            onSubmit={handleSubmit}
            className="space-y-5"
          >
            {/* Swiggy / Blinkit-style Expressive Top Strip */}
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/12 border border-amber-500/25 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                  <Sparkles className="h-3 w-3" />
                  Quick Care Feedback
                </span>
                <h3 className="mt-2 text-lg font-bold text-[#0B1F33] dark:text-white leading-tight">
                  How was your consultation with {doctorName}?
                </h3>
                {doctorSpecialty && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {doctorSpecialty}
                  </p>
                )}
              </div>
              <span className="shrink-0 rounded-full bg-[#006D77]/10 dark:bg-[#83C5BE]/15 px-3 py-1 text-[11px] font-bold text-[#006D77] dark:text-[#83C5BE]">
                {labelInfo.badge}
              </span>
            </div>

            {/* Interactive Animated 1-5 Gold Stars */}
            <div className="rounded-2xl bg-[#F7FAFB] dark:bg-[#071320] border border-slate-100 dark:border-white/[0.08] py-4 px-3 text-center space-y-2">
              <div className="flex items-center justify-center gap-2 sm:gap-3">
                {[1, 2, 3, 4, 5].map((starNum) => {
                  const filled = starNum <= activeStar;
                  return (
                    <motion.button
                      key={starNum}
                      type="button"
                      whileHover={{ scale: 1.18 }}
                      whileTap={{ scale: 0.9 }}
                      onMouseEnter={() => setHoveredStar(starNum)}
                      onMouseLeave={() => setHoveredStar(null)}
                      onClick={() => {
                        setRating(starNum);
                        setSelectedTags([]);
                      }}
                      aria-label={`Rate ${starNum} star${starNum > 1 ? "s" : ""}`}
                      className="p-1 cursor-pointer focus:outline-none"
                    >
                      <Star
                        className={`h-8 w-8 sm:h-9 sm:w-9 transition-colors ${
                          filled
                            ? "fill-amber-400 text-amber-400 drop-shadow-[0_2px_6px_rgba(245,158,11,0.35)]"
                            : "text-slate-300 dark:text-slate-600"
                        }`}
                      />
                    </motion.button>
                  );
                })}
              </div>
              <p className="text-xs font-bold text-[#0B1F33] dark:text-white">{labelInfo.title}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{labelInfo.subtitle}</p>
            </div>

            {/* Quick-Tap Swiggy/Blinkit Style Feedback Tags */}
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                What stood out? (Tap to select)
              </p>
              <div className="flex flex-wrap gap-2">
                {tagPool.map((tag) => {
                  const selected = selectedTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      className={`rounded-full px-3 py-1.5 text-xs font-medium border transition-all cursor-pointer ${
                        selected
                          ? "bg-[#006D77] border-[#006D77] text-white shadow-2xs"
                          : "bg-white dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.12] text-slate-700 dark:text-slate-200 hover:border-[#006D77]/50"
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional Note */}
            <div>
              <textarea
                rows={2}
                maxLength={500}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder={`Optional feedback for ${doctorName}...`}
                className="w-full rounded-2xl border border-slate-200 dark:border-white/[0.12] bg-[#F7FAFB] dark:bg-[#071320] px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#006D77] focus:outline-none resize-none"
              />
            </div>

            {errorMsg && (
              <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">{errorMsg}</p>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#006D77] to-[#0A8896] hover:from-[#005860] hover:to-[#08727e] py-3 text-sm font-bold text-white shadow-md shadow-teal-700/20 disabled:opacity-60 transition-all cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Submitting Rating...</span>
                </>
              ) : (
                <>
                  <MessageSquareHeart className="h-4 w-4" />
                  <span>Submit {rating}-Star Feedback</span>
                </>
              )}
            </button>
          </motion.form>
        )}
      </AnimatePresence>
    </div>
  );
}
