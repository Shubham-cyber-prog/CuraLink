"use client";

import React, { useState, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { User, Stethoscope, Check, Mail, Lock, ArrowRight, UserPlus, Loader2 } from "lucide-react";
import { PasswordInput } from "./PasswordInput";
import { PasswordStrength } from "./PasswordStrength";
import { AuthError } from "./AuthError";
import { GoogleAuthButton } from "./GoogleAuthButton";
import { TurnstileWidget } from "./TurnstileWidget";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api";

type RoleOption = "PATIENT" | "DOCTOR";

export function SignupForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [role, setRole] = useState<RoleOption>("PATIENT");
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const clearFieldError = (field: string) => {
    setFieldErrors((prev) => {
      const copy = { ...prev };
      delete copy[field];
      return copy;
    });
  };

  const handleTurnstileVerify = useCallback((token: string) => {
    setTurnstileToken(token);
    setFieldErrors((prev) => {
      if (!prev.turnstile) return prev;
      const copy = { ...prev };
      delete copy.turnstile;
      return copy;
    });
  }, []);

  const handleTurnstileExpire = useCallback(() => {
    setTurnstileToken(null);
  }, []);

  const validate = useCallback(() => {
    const errors: Record<string, string> = {};
    if (!name.trim()) errors.name = "Full name is required";
    else if (name.trim().length < 2) errors.name = "Name must be at least 2 characters";
    if (!email.trim()) errors.email = "Email is required";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "Invalid email format";
    if (!password) errors.password = "Password is required";
    else if (password.length < 8) errors.password = "Password must be at least 8 characters";
    else if (!/[a-zA-Z]/.test(password)) errors.password = "Must contain letters";
    else if (!/[0-9]/.test(password)) errors.password = "Must contain a number";
    if (!confirmPassword) errors.confirmPassword = "Confirm password";
    else if (password !== confirmPassword) errors.confirmPassword = "Passwords do not match";
    if (!agreedToTerms) errors.terms = "You must agree to the terms";
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }, [name, email, password, confirmPassword, agreedToTerms]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!validate()) return;

    if (!turnstileToken) {
      setError("Please complete the bot security check to continue.");
      return;
    }

    setIsLoading(true);
    try {
      const csrfRes = await fetch(`${API_BASE}/auth/csrf-token`);
      const csrfData = await csrfRes.json();
      const csrfToken = csrfData.token;

      const res = await fetch(`${API_BASE}/auth/register`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
          "X-Turnstile-Token": turnstileToken,
        },
        credentials: "include",
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim().toLowerCase(),
          password,
          role,
          turnstileToken,
        }),
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        setError(data.message || "Registration failed. Please try again.");
        return;
      }

      router.push("/login?registered=true");
    } catch (err) {
      setError("Unable to connect to the server. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleRoleSelect = (selectedRole: RoleOption) => {
    setRole(selectedRole);
    if (typeof window !== "undefined") {
      sessionStorage.setItem("curalink_signup_role", selectedRole);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate suppressHydrationWarning className="space-y-3">
      {/* ── Segmented Top Switcher Tabs (Sign In / Create Account) ── */}
      <div className="flex rounded-xl bg-slate-100 dark:bg-white/[0.06] p-1 border border-slate-200/70 dark:border-white/10">
        <Link
          href="/login"
          className="flex-1 py-1.5 text-center text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition-colors"
        >
          Sign In
        </Link>
        <div className="flex-1 rounded-lg bg-white dark:bg-[#006D77] py-1.5 text-center text-xs font-semibold text-[#0B1F33] dark:text-white shadow-xs">
          Create Account
        </div>
      </div>

      {/* Header - Compact */}
      <div className="flex items-center gap-2.5 pt-0.5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#006D77] to-[#83C5BE] text-white shadow-xs">
          <UserPlus className="h-4 w-4" />
        </div>
        <div>
          <h2 className="text-xl font-bold tracking-tight text-[#0B1F33] dark:text-white leading-tight">
            Join CuraLink
          </h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Select profile type to begin consultations or clinical practice
          </p>
        </div>
      </div>

      <AuthError message={error} />

      {/* Interactive Role Cards (Compact Side-by-Side) */}
      <div className="grid grid-cols-2 gap-2">
        {[
          {
            id: "PATIENT" as RoleOption,
            label: "Patient",
            subtitle: "Book consults & OPD visits",
            icon: User,
          },
          {
            id: "DOCTOR" as RoleOption,
            label: "Doctor / Clinic",
            subtitle: "Practice & e-Rx portal",
            icon: Stethoscope,
          },
        ].map((r) => {
          const active = role === r.id;
          const Icon = r.icon;
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => handleRoleSelect(r.id)}
              className={`flex items-center gap-2 rounded-xl border p-2 text-left transition-all cursor-pointer ${
                active
                  ? "border-[#006D77] dark:border-[#83C5BE] bg-[#006D77]/[0.08] dark:bg-[#83C5BE]/15 shadow-xs ring-1 ring-[#006D77]/30"
                  : "border-slate-200/90 dark:border-white/10 bg-slate-50/60 dark:bg-white/[0.03] hover:border-slate-300 dark:hover:border-white/20"
              }`}
            >
              <div
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                  active
                    ? "bg-[#006D77] text-white dark:bg-[#83C5BE] dark:text-[#0B1F33]"
                    : "bg-slate-200/70 dark:bg-white/10 text-slate-500 dark:text-slate-400"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#0B1F33] dark:text-white truncate">
                    {r.label}
                  </span>
                  {active && (
                    <Check className="h-3 w-3 stroke-[3] text-[#006D77] dark:text-[#83C5BE]" />
                  )}
                </div>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                  {r.subtitle}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Google Signup Button - Compact */}
      <GoogleAuthButton label="Sign up with Google" role={role} onError={setError} />

      {/* Divider */}
      <div className="relative my-0.5">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-slate-200/80 dark:border-white/10" />
        </div>
        <div className="relative flex justify-center text-[10px]">
          <span className="bg-white dark:bg-[#071626] px-2 font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500">
            or register with email
          </span>
        </div>
      </div>

      {/* Row 1: Full Name & Email Address Side by Side */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {/* Full Name */}
        <div className="flex flex-col gap-1">
          <label htmlFor="signup-name" className="text-xs font-semibold text-[#0B1F33] dark:text-slate-200">
            Full Name
          </label>
          <div className="relative flex items-center">
            <User className="absolute left-3 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
            <input
              id="signup-name"
              type="text"
              autoComplete="name"
              placeholder={role === "DOCTOR" ? "Dr. Sharma" : "Rahul Verma"}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                clearFieldError("name");
              }}
              className={`w-full rounded-xl border bg-slate-50/70 dark:bg-white/[0.04] pl-8 pr-2.5 py-1.5 text-sm text-[#0B1F33] dark:text-white transition-all duration-150 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-[#0B1F33] focus:border-[#006D77] dark:focus:border-[#83C5BE] focus:outline-none focus:ring-2 focus:ring-[#006D77]/10 ${
                fieldErrors.name
                  ? "border-red-300 dark:border-red-500 focus:ring-red-500/20 focus:border-red-500"
                  : "border-slate-200/90 dark:border-white/10"
              }`}
            />
          </div>
          {fieldErrors.name && (
            <span className="text-[11px] text-red-600 dark:text-red-400 font-medium">{fieldErrors.name}</span>
          )}
        </div>

        {/* Email */}
        <div className="flex flex-col gap-1">
          <label htmlFor="signup-email" className="text-xs font-semibold text-[#0B1F33] dark:text-slate-200">
            Email Address
          </label>
          <div className="relative flex items-center">
            <Mail className="absolute left-3 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
            <input
              id="signup-email"
              type="email"
              autoComplete="email"
              placeholder="user@example.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                clearFieldError("email");
              }}
              className={`w-full rounded-xl border bg-slate-50/70 dark:bg-white/[0.04] pl-8 pr-2.5 py-1.5 text-sm text-[#0B1F33] dark:text-white transition-all duration-150 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-[#0B1F33] focus:border-[#006D77] dark:focus:border-[#83C5BE] focus:outline-none focus:ring-2 focus:ring-[#006D77]/10 ${
                fieldErrors.email
                  ? "border-red-300 dark:border-red-500 focus:ring-red-500/20 focus:border-red-500"
                  : "border-slate-200/90 dark:border-white/10"
              }`}
            />
          </div>
          {fieldErrors.email && (
            <span className="text-[11px] text-red-600 dark:text-red-400 font-medium">{fieldErrors.email}</span>
          )}
        </div>
      </div>

      {/* Row 2: Password + Confirm Password Side by Side */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <PasswordInput
            label="Password"
            id="signup-password"
            autoComplete="new-password"
            placeholder="Min. 8 chars"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              clearFieldError("password");
            }}
            error={fieldErrors.password}
          />
          <PasswordStrength password={password} />
        </div>
        <PasswordInput
          label="Confirm Password"
          id="signup-confirm-password"
          autoComplete="new-password"
          placeholder="Repeat password"
          value={confirmPassword}
          onChange={(e) => {
            setConfirmPassword(e.target.value);
            clearFieldError("confirmPassword");
          }}
          error={fieldErrors.confirmPassword}
        />
      </div>

      {/* Terms & Privacy checkbox - Compact */}
      <label className="flex items-center gap-2 cursor-pointer group select-none pt-0.5">
        <input
          type="checkbox"
          checked={agreedToTerms}
          onChange={(e) => {
            setAgreedToTerms(e.target.checked);
            clearFieldError("terms");
          }}
          className="h-3.5 w-3.5 rounded border-slate-300 dark:border-slate-600 text-[#006D77] focus:ring-[#006D77] cursor-pointer"
        />
        <span
          className={`text-[11px] leading-tight ${
            fieldErrors.terms ? "text-red-600 dark:text-red-400" : "text-slate-500 dark:text-slate-400"
          }`}
        >
          I agree to CuraLink&apos;s{" "}
          <Link href="/terms-of-service" target="_self" className="font-semibold text-[#006D77] dark:text-[#83C5BE] hover:underline">
            Terms
          </Link>{" "}
          &amp;{" "}
          <Link href="/privacy-policy" target="_self" className="font-semibold text-[#006D77] dark:text-[#83C5BE] hover:underline">
            Privacy Policy
          </Link>
        </span>
      </label>
      {fieldErrors.terms && (
        <span className="text-[11px] text-red-600 dark:text-red-400 font-medium -mt-1 block">
          {fieldErrors.terms}
        </span>
      )}

      {/* Cloudflare Turnstile Bot Protection - Compact */}
      <TurnstileWidget
        action="signup"
        onVerify={handleTurnstileVerify}
        onExpire={handleTurnstileExpire}
        onError={handleTurnstileExpire}
      />

      {/* Submit Button - Compact Height (h-10) */}
      <button
        type="submit"
        disabled={isLoading}
        className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#006D77] to-[#00545C] hover:from-[#005860] hover:to-[#00474F] text-sm font-semibold text-white shadow-sm shadow-[#006D77]/25 transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-[#006D77]/25 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
      >
        {isLoading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin text-white" />
            <span>Creating account...</span>
          </>
        ) : (
          <>
            <span>Create Account</span>
            <ArrowRight className="h-4 w-4" />
          </>
        )}
      </button>
    </form>
  );
}
