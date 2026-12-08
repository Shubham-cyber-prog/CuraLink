"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useTheme } from "next-themes";
import {
  Search,
  ArrowRight,
  ChevronDown,
  Activity,
  Heart,
  Baby,
  Smile,
  Stethoscope,
  CheckCircle2,
  Sun,
  Moon,
  Menu,
  X,
  Sparkles,
  ArrowUpRight,
} from "lucide-react";
import { motion, AnimatePresence, LayoutGroup } from "framer-motion";
import { Logo } from "@/components/brand/Logo";
import { CLINICAL_EASE, CLINICAL_SPRING } from "@/components/landing/MotionPrimitives";

const SPECIALTIES = [
  { name: "General Medicine", desc: "Fevers, seasonal flu & infections", price: "₹199", wait: "< 2 min", icon: Stethoscope, href: "/find-doctor?specialty=general" },
  { name: "Endocrinology", desc: "Type 1 & 2 diabetes, thyroid, HbA1c", price: "₹299", wait: "< 4 min", icon: Activity, href: "/find-doctor?specialty=endocrinology" },
  { name: "Cardiology", desc: "High blood pressure, ECG & heart health", price: "₹499", wait: "< 8 min", icon: Heart, href: "/find-doctor?specialty=cardiology" },
  { name: "Dermatology", desc: "Acne, eczema, rashes & hair fall", price: "₹299", wait: "< 5 min", icon: Sparkles, href: "/find-doctor?specialty=dermatology" },
  { name: "Pediatrics", desc: "Infant wellness, fevers & vaccines", price: "₹349", wait: "< 3 min", icon: Baby, href: "/find-doctor?specialty=pediatrics" },
  { name: "Mental Health", desc: "Anxiety, stress, therapy & insomnia", price: "₹499", wait: "< 10 min", icon: Smile, href: "/find-doctor?specialty=psychiatry" },
];

const NAV_LINKS = [
  { id: "doctors", label: "Find Doctors", href: "/find-doctor" },
  { id: "how-it-works", label: "How It Works", href: "/#how-it-works" },
  { id: "for-doctors", label: "For Doctors", href: "/#for-doctors", badge: "0% Fee" },
  { id: "contact", label: "Contact", href: "/contact" },
];

const SEARCH_DATABASE = [
  { title: "Dr. Subham Nayak, MD", type: "Doctor", subtitle: "AIIMS New Delhi · Internal Medicine (12 yrs exp)", href: "/find-doctor?doctor=Dr.%20Subham%20Nayak" },
  { title: "Dr. Priya Sharma, MD", type: "Doctor", subtitle: "Apollo Hospitals · Endocrinology (9 yrs exp)", href: "/find-doctor?doctor=Dr.%20Priya%20Sharma" },
  { title: "Type-2 Diabetes Management", type: "Condition", subtitle: "HbA1c > 7.0, Insulin therapy", href: "/find-doctor?specialty=endocrinology" },
  { title: "High Blood Pressure (Hypertension)", type: "Condition", subtitle: "BP Readings > 130/85", href: "/find-doctor?specialty=cardiology" },
  { title: "AI Symptom Triage Tool", type: "Free AI", subtitle: "Check urgency in 60 seconds", href: "/symptom-checker" },
  { title: "Contact CuraLink Support", type: "Support", subtitle: "Appointments, UPI payments & clinical help", href: "/contact" },
];

export function Navbar() {
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isSpecialtiesOpen, setIsSpecialtiesOpen] = useState(false);
  const [hoveredNav, setHoveredNav] = useState<string | null>(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const dropdownTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const { setTheme, resolvedTheme } = useTheme();

  const mounted = React.useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 20);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setIsSearchOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setIsSearchOpen(false);
        setIsSpecialtiesOpen(false);
        setIsMobileOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    if (isSearchOpen) {
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 100);
    }
  }, [isSearchOpen]);

  const handleMouseEnter = () => {
    if (dropdownTimeoutRef.current) clearTimeout(dropdownTimeoutRef.current);
    setHoveredNav("specialties");
    setIsSpecialtiesOpen(true);
  };

  const handleMouseLeave = () => {
    setHoveredNav(null);
    dropdownTimeoutRef.current = setTimeout(() => {
      setIsSpecialtiesOpen(false);
    }, 140);
  };

  const toggleTheme = () => {
    setTheme(resolvedTheme === "dark" ? "light" : "dark");
  };

  const filteredResults = searchQuery.trim()
    ? SEARCH_DATABASE.filter(
        (item) =>
          item.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
          item.subtitle.toLowerCase().includes(searchQuery.toLowerCase()) ||
          item.type.toLowerCase().includes(searchQuery.toLowerCase())
      )
    : SEARCH_DATABASE.slice(0, 5);

  return (
    <>
      {/* ─── FLOATING EXECUTIVE GLASSMORPHISM NAVBAR ─── */}
      <header className="fixed inset-x-0 top-3 sm:top-4 z-50 flex justify-center px-3 sm:px-6 pointer-events-none">
        <motion.nav
          initial={{ opacity: 0, y: -14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: CLINICAL_EASE }}
          className={`pointer-events-auto relative flex items-center justify-between gap-3 sm:gap-5 rounded-full transition-all duration-300 w-full ${
            isScrolled
              ? "max-w-5xl px-4 sm:px-5 py-2 bg-white/88 dark:bg-[#071626]/90 backdrop-blur-2xl border border-slate-200/90 dark:border-white/[0.12] shadow-[0_16px_42px_-12px_rgba(11,31,51,0.18)] dark:shadow-[0_16px_42px_-12px_rgba(0,0,0,0.6)] ring-1 ring-inset ring-white/70 dark:ring-white/[0.06]"
              : "max-w-6xl px-4 sm:px-6 py-2.5 sm:py-3 bg-white/72 dark:bg-[#0B1F33]/72 backdrop-blur-xl border border-slate-200/70 dark:border-white/[0.09] shadow-[0_8px_30px_rgba(11,31,51,0.06)] ring-1 ring-inset ring-white/50 dark:ring-white/[0.05]"
          }`}
        >
          {/* Subtle Top Specular Edge */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-teal-500/35 to-transparent"
          />

          {/* Brand Logo */}
          <div className="flex items-center gap-3 shrink-0">
            <Logo href="/" size="sm" />
            <span className="hidden xl:inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Live Clinic
            </span>
          </div>

          {/* Centered Desktop Nav Links with Magnetic Pill */}
          <LayoutGroup id="landing-navbar">
          <div
            onMouseLeave={() => setHoveredNav(null)}
            className="hidden lg:flex items-center gap-0.5 text-sm font-medium"
          >
            {/* Specialties with Mega-Dropdown */}
            <div
              className="relative"
              onMouseEnter={handleMouseEnter}
              onMouseLeave={handleMouseLeave}
            >
              <button
                type="button"
                aria-expanded={isSpecialtiesOpen}
                className="relative inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full transition-colors cursor-pointer text-xs sm:text-[13px] text-slate-700 dark:text-slate-200 hover:text-[#006D77] dark:hover:text-[#83C5BE]"
              >
                {(hoveredNav === "specialties" || isSpecialtiesOpen) && (
                  <motion.span
                    layoutId="landing-nav-pill"
                    transition={CLINICAL_SPRING}
                    className="absolute inset-0 rounded-full bg-[#006D77]/10 dark:bg-white/[0.08] -z-10"
                  />
                )}
                <span>Specialties</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform duration-200 ${
                    isSpecialtiesOpen ? "rotate-180 text-[#006D77] dark:text-[#83C5BE]" : ""
                  }`}
                />
              </button>

              <AnimatePresence>
                {isSpecialtiesOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 10, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 8, scale: 0.97 }}
                    transition={CLINICAL_SPRING}
                    className="absolute left-0 mt-3 w-[560px] rounded-3xl border border-slate-200/90 dark:border-white/[0.12] bg-white/95 dark:bg-[#081726]/95 backdrop-blur-2xl shadow-[0_24px_60px_-15px_rgba(11,31,51,0.28)] p-4 z-50 ring-1 ring-inset ring-white/50 dark:ring-white/[0.06]"
                  >
                    <div className="grid grid-cols-2 gap-2">
                      {SPECIALTIES.map((spec) => (
                        <Link
                          key={spec.name}
                          href={spec.href}
                          onClick={() => setIsSpecialtiesOpen(false)}
                          className="flex items-start gap-2.5 p-2.5 rounded-2xl hover:bg-[#006D77]/8 dark:hover:bg-white/[0.06] transition-colors group"
                        >
                          <div className="h-8.5 w-8.5 rounded-xl bg-[#006D77]/10 text-[#006D77] dark:text-[#83C5BE] flex items-center justify-center shrink-0 mt-0.5 group-hover:bg-[#006D77] group-hover:text-white transition-colors">
                            <spec.icon className="h-4 w-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <h5 className="text-xs font-bold text-slate-900 dark:text-white group-hover:text-[#006D77] dark:group-hover:text-[#83C5BE]">
                                {spec.name}
                              </h5>
                              <span className="text-[10px] font-mono font-bold text-emerald-600 dark:text-emerald-400">
                                {spec.price}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {spec.desc}
                            </p>
                          </div>
                        </Link>
                      ))}
                    </div>

                    <div className="mt-3 pt-3 border-t border-slate-100 dark:border-white/[0.08] flex items-center justify-between text-xs px-1">
                      <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                        <span>380+ NMC Verified Doctors Online</span>
                      </span>
                      <Link
                        href="/find-doctor"
                        onClick={() => setIsSpecialtiesOpen(false)}
                        className="font-bold text-[#006D77] dark:text-[#83C5BE] hover:underline flex items-center gap-1"
                      >
                        <span>View all 20+</span>
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {NAV_LINKS.map((item) => (
              <Link
                key={item.id}
                href={item.href}
                onMouseEnter={() => setHoveredNav(item.id)}
                className="relative inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs sm:text-[13px] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors"
              >
                {hoveredNav === item.id && (
                  <motion.span
                    layoutId="landing-nav-pill"
                    transition={CLINICAL_SPRING}
                    className="absolute inset-0 rounded-full bg-slate-900/[0.05] dark:bg-white/[0.08] -z-10"
                  />
                )}
                <span>{item.label}</span>
                {item.badge && (
                  <span className="text-[9px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold px-1.5 py-0.5 rounded-full">
                    {item.badge}
                  </span>
                )}
              </Link>
            ))}
          </div>
          </LayoutGroup>

          {/* Right Action Elements */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Quick Search Button */}
            <motion.button
              type="button"
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.97 }}
              onClick={() => setIsSearchOpen(true)}
              className="flex items-center gap-1.5 rounded-full border border-slate-200/80 dark:border-white/[0.1] bg-slate-50/80 dark:bg-white/[0.04] px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:border-[#83C5BE]/60 transition-colors cursor-pointer"
              aria-label="Search doctors"
            >
              <Search className="h-3.5 w-3.5 text-[#006D77] dark:text-[#83C5BE]" />
              <span className="hidden md:inline font-medium">Search</span>
              <kbd className="hidden sm:inline text-[9px] bg-white dark:bg-white/10 border border-slate-200 dark:border-white/10 px-1.5 py-0.5 rounded font-mono text-slate-500 dark:text-slate-300">
                ⌘K
              </kbd>
            </motion.button>

            {/* Theme Toggle */}
            {mounted && (
              <motion.button
                type="button"
                whileHover={{ scale: 1.06 }}
                whileTap={{ scale: 0.94 }}
                onClick={toggleTheme}
                className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-slate-200/80 dark:border-white/[0.1] bg-slate-50/80 dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                aria-label="Toggle theme"
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={resolvedTheme === "dark" ? "sun" : "moon"}
                    initial={{ opacity: 0, rotate: -45, scale: 0.8 }}
                    animate={{ opacity: 1, rotate: 0, scale: 1 }}
                    exit={{ opacity: 0, rotate: 45, scale: 0.8 }}
                    transition={{ duration: 0.18 }}
                  >
                    {resolvedTheme === "dark" ? (
                      <Sun className="h-4 w-4 text-[#83C5BE]" />
                    ) : (
                      <Moon className="h-4 w-4" />
                    )}
                  </motion.span>
                </AnimatePresence>
              </motion.button>
            )}

            {/* Sign In Link */}
            <Link
              href="/login"
              className="hidden sm:inline-flex items-center px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-[#006D77] dark:hover:text-[#83C5BE] transition-colors"
            >
              Sign In
            </Link>

            {/* High-Contrast Pill CTA: Consult · ₹199 */}
            <motion.div whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}>
              <Link
                href="/find-doctor"
                className="group relative overflow-hidden inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#006D77] to-[#0A8896] hover:from-[#005a63] hover:to-[#08727e] px-4 sm:px-5 py-2 text-xs sm:text-[13px] font-bold text-white shadow-md shadow-teal-700/25 hover:shadow-lg hover:shadow-teal-700/35 transition-all duration-200"
              >
                <span className="relative z-10">Consult · ₹199</span>
                <ArrowRight className="relative z-10 h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </Link>
            </motion.div>

            {/* Mobile Hamburger Toggle */}
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() => setIsMobileOpen(!isMobileOpen)}
              className="lg:hidden flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-slate-200/80 dark:border-white/[0.1] bg-slate-50/80 dark:bg-white/[0.04] text-slate-700 dark:text-slate-200 cursor-pointer"
              aria-label="Toggle menu"
            >
              {isMobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </motion.button>
          </div>
        </motion.nav>
      </header>

      {/* ─── QUICK SEARCH MODAL (⌘K) ─── */}
      <AnimatePresence>
        {isSearchOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setIsSearchOpen(false)}
            className="fixed inset-0 z-50 flex items-start justify-center pt-20 sm:pt-28 px-4 bg-[#071320]/65 backdrop-blur-md"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: -10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: -10 }}
              transition={CLINICAL_SPRING}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xl rounded-3xl border border-slate-200/80 dark:border-white/[0.12] bg-white dark:bg-[#081726] shadow-2xl overflow-hidden ring-1 ring-inset ring-white/50 dark:ring-white/[0.06]"
            >
              <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-100 dark:border-white/[0.08]">
                <Search className="h-4 w-4 text-[#006D77] dark:text-[#83C5BE]" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search doctors, conditions (e.g. Diabetes, Fever, Support)..."
                  className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setIsSearchOpen(false)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-white/10 px-2 py-0.5 text-[10px] font-mono text-muted hover:text-foreground cursor-pointer"
                >
                  <span>ESC</span>
                </button>
              </div>

              <div className="p-2.5 max-h-80 overflow-y-auto space-y-1">
                {filteredResults.length === 0 ? (
                  <p className="px-3 py-6 text-center text-xs text-muted">
                    No direct match. Try searching &ldquo;Diabetes&rdquo; or{" "}
                    <Link
                      href="/find-doctor"
                      onClick={() => setIsSearchOpen(false)}
                      className="text-[#006D77] dark:text-[#83C5BE] font-semibold underline"
                    >
                      browse all specialists
                    </Link>
                    .
                  </p>
                ) : (
                  filteredResults.map((item, idx) => (
                    <motion.div
                      key={item.title}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: idx * 0.03 }}
                    >
                      <Link
                        href={item.href}
                        onClick={() => setIsSearchOpen(false)}
                        className="flex items-center justify-between p-2.5 rounded-2xl hover:bg-slate-100/80 dark:hover:bg-white/[0.06] transition-colors group"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-foreground group-hover:text-[#006D77] dark:group-hover:text-[#83C5BE]">
                              {item.title}
                            </span>
                            <span className="text-[9px] font-semibold bg-teal-500/10 text-[#006D77] dark:text-[#83C5BE] px-2 py-0.5 rounded-full">
                              {item.type}
                            </span>
                          </div>
                          <p className="text-[11px] text-muted mt-0.5">{item.subtitle}</p>
                        </div>
                        <ArrowUpRight className="h-3.5 w-3.5 text-muted group-hover:text-[#006D77] dark:group-hover:text-[#83C5BE] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                      </Link>
                    </motion.div>
                  ))
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ─── MOBILE DRAWER MENU ─── */}
      <AnimatePresence>
        {isMobileOpen && (
          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.98 }}
            transition={CLINICAL_SPRING}
            className="fixed inset-x-3 top-16 z-40 lg:hidden rounded-3xl border border-slate-200/90 dark:border-white/[0.12] bg-white/95 dark:bg-[#081726]/95 backdrop-blur-2xl p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <span className="text-xs font-bold text-[#006D77] dark:text-[#83C5BE] flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>Live Consults · &lt; 2 Min Wait</span>
              </span>
              <span className="text-[10px] bg-red-500/15 text-red-500 font-bold px-2 py-0.5 rounded-full">
                Emergency: 112
              </span>
            </div>

            <div className="space-y-1">
              <Link
                href="/find-doctor"
                onClick={() => setIsMobileOpen(false)}
                className="block rounded-xl px-2 py-2 text-sm font-bold text-foreground hover:bg-slate-100/70 dark:hover:bg-white/[0.05]"
              >
                Find Doctors (380+ Verified)
              </Link>
              <Link
                href="/symptom-checker"
                onClick={() => setIsMobileOpen(false)}
                className="block rounded-xl px-2 py-2 text-sm font-semibold text-foreground hover:bg-slate-100/70 dark:hover:bg-white/[0.05]"
              >
                AI Symptom Triage
              </Link>
              <Link
                href="/#how-it-works"
                onClick={() => setIsMobileOpen(false)}
                className="block rounded-xl px-2 py-2 text-sm text-muted hover:bg-slate-100/70 dark:hover:bg-white/[0.05]"
              >
                How It Works
              </Link>
              <Link
                href="/#for-doctors"
                onClick={() => setIsMobileOpen(false)}
                className="block rounded-xl px-2 py-2 text-sm text-muted hover:bg-slate-100/70 dark:hover:bg-white/[0.05]"
              >
                Join as Doctor (0% Fee)
              </Link>
              <Link
                href="/contact"
                onClick={() => setIsMobileOpen(false)}
                className="block rounded-xl px-2 py-2 text-sm font-medium text-foreground hover:bg-slate-100/70 dark:hover:bg-white/[0.05]"
              >
                Contact Us &amp; Support
              </Link>
            </div>

            <div className="pt-3 border-t border-border flex flex-col gap-2">
              <Link
                href="/find-doctor"
                onClick={() => setIsMobileOpen(false)}
                className="w-full text-center py-2.5 rounded-xl bg-gradient-to-r from-[#006D77] to-[#0A8896] text-white text-xs font-bold shadow-sm"
              >
                Consult Doctor for ₹199
              </Link>
              <Link
                href="/login"
                onClick={() => setIsMobileOpen(false)}
                className="w-full text-center py-2 rounded-xl border border-border text-foreground text-xs font-medium"
              >
                Patient &amp; Doctor Sign In
              </Link>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
