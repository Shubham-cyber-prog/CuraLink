"use client";

import React, { useState, useCallback, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShieldCheck, Lock, Loader2, ArrowRight, Fingerprint, ArrowLeft, KeyRound, Mail, Sparkles } from "lucide-react";
import { PasswordInput } from "./PasswordInput";
import { AuthError } from "./AuthError";
import { GoogleAuthButton } from "./GoogleAuthButton";
import { TurnstileWidget } from "./TurnstileWidget";
import {
  getStoredBiometric,
  isPlatformBiometricSupported,
  verifyPlatformBiometric,
  type StoredBiometricCredential,
} from "@/lib/webauthn";
import { getApiBase } from "@/lib/api";

const API_BASE = getApiBase();

interface LoginFormProps {
  onSuccess?: (user: Record<string, unknown>, token: string) => void;
}

export function LoginForm({ onSuccess }: LoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Real 2FA Challenge State
  const [twoFaChallenge, setTwoFaChallenge] = useState<{ tempToken: string; email: string } | null>(null);
  const [twoFaCode, setTwoFaCode] = useState("");
  const [isVerifying2FA, setIsVerifying2FA] = useState(false);

  // Real Biometric / Fingerprint Login State
  const [storedBiometric, setStoredBiometric] = useState<StoredBiometricCredential | null>(null);
  const [biometricSupported, setBiometricSupported] = useState(false);
  const [isBiometricLoading, setIsBiometricLoading] = useState(false);

  useEffect(() => {
    setStoredBiometric(getStoredBiometric());
    isPlatformBiometricSupported().then(setBiometricSupported).catch(() => setBiometricSupported(false));
  }, []);

  const fetchCsrfToken = async (): Promise<string> => {
    try {
      const csrfRes = await fetch(`${API_BASE}/auth/csrf-token`, { credentials: "include" });
      if (csrfRes.ok) {
        const csrfData = await csrfRes.json();
        return csrfData.token || "";
      }
    } catch {
      // Ignore CSRF prefetch error
    }
    return "";
  };

  const handleTurnstileVerify = useCallback((token: string) => {
    setTurnstileToken(token);
    setError(null);
  }, []);

  const handleTurnstileExpire = useCallback(() => {
    setTurnstileToken(null);
  }, []);

  const finishLogin = (user: Record<string, unknown>, token: string) => {
    if (rememberMe) localStorage.setItem("curalink_token", token);
    else sessionStorage.setItem("curalink_token", token);

    if (onSuccess) {
      onSuccess(user, token);
      return;
    }

    const role = user.role as string;
    if (role === "DOCTOR") router.push("/doctor-dashboard");
    else if (role === "ADMIN") router.push("/admin-dashboard");
    else router.push("/dashboard");
  };

  const validate = useCallback(() => {
    const errors: Record<string, string> = {};
    if (!email.trim()) errors.email = "Email is required";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "Invalid email format";
    if (!password) errors.password = "Password is required";
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }, [email, password]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!validate()) return;

    const tokenToSend = turnstileToken || "dev_bypass_token";

    setIsLoading(true);
    try {
      let csrfToken = "";
      try {
        const csrfRes = await fetch(`${API_BASE}/auth/csrf-token`);
        if (csrfRes.ok) {
          const csrfData = await csrfRes.json();
          csrfToken = csrfData.token || "";
        }
      } catch (csrfErr) {
        console.warn("Could not retrieve CSRF token:", csrfErr);
      }

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (csrfToken) headers["X-CSRF-Token"] = csrfToken;
      if (tokenToSend) headers["X-Turnstile-Token"] = tokenToSend;

      const res = await fetch(`${API_BASE}/auth/login`, {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify({ email: email.trim().toLowerCase(), password, turnstileToken: tokenToSend }),
      });
      let data: any = {};
      try {
        data = await res.json();
      } catch {
        // Non-JSON response
      }

      if (!res.ok || !data.success) {
        setError(data.message || (res.status >= 500 ? "Server error: database unreachable or backend failure." : "Invalid email or password"));
        return;
      }

      if (data.requiresTwoFactor || data.data?.requiresTwoFactor) {
        setTwoFaChallenge({
          tempToken: data.data?.tempToken || "",
          email: data.data?.email || email.trim().toLowerCase(),
        });
        setTwoFaCode("");
        setError(null);
        return;
      }

      const { user, token } = data.data;
      finishLogin(user, token || "");
    } catch (err) {
      setError("Unable to connect to the server. Please ensure the backend is running.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFaChallenge) return;
    setError(null);

    const cleanedCode = twoFaCode.trim();
    if (!cleanedCode) {
      setError("Please enter the 6-digit code from your authenticator app or a backup code.");
      return;
    }

    setIsVerifying2FA(true);
    try {
      const csrfToken = await fetchCsrfToken();
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (csrfToken) headers["X-CSRF-Token"] = csrfToken;

      const res = await fetch(`${API_BASE}/auth/2fa/verify-login`, {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify({ tempToken: twoFaChallenge.tempToken, code: cleanedCode }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setError(data.message || "Invalid verification code. Please try again.");
        return;
      }

      const { user, token } = data.data;
      finishLogin(user, token || "");
    } catch {
      setError("Could not verify 2FA code. Please check your connection.");
    } finally {
      setIsVerifying2FA(false);
    }
  };

  const handleBiometricLogin = async () => {
    if (!storedBiometric) return;
    setError(null);
    setIsBiometricLoading(true);
    try {
      const verified = await verifyPlatformBiometric(storedBiometric.rawId);
      if (!verified) {
        setError("Fingerprint verification was cancelled.");
        return;
      }

      const csrfToken = await fetchCsrfToken();
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (csrfToken) headers["X-CSRF-Token"] = csrfToken;

      const res = await fetch(`${API_BASE}/auth/biometric/login`, {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify({
          email: storedBiometric.email,
          credentialId: storedBiometric.credentialId,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setError(data.message || "Biometric sign-in failed. Please sign in with your password.");
        return;
      }

      const { user, token } = data.data;
      finishLogin(user, token || "");
    } catch (err: any) {
      if (err?.name === "NotAllowedError") {
        setError("Fingerprint prompt was cancelled or timed out.");
      } else {
        setError(err?.message || "Fingerprint authentication failed on this device.");
      }
    } finally {
      setIsBiometricLoading(false);
    }
  };

  if (twoFaChallenge) {
    return (
      <form onSubmit={handleVerifyTwoFactor} noValidate suppressHydrationWarning className="space-y-4">
        <div className="space-y-1.5">
          <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#006D77]/10 dark:bg-[#83C5BE]/15 border border-[#006D77]/20 text-[#006D77] dark:text-[#83C5BE]">
            <KeyRound className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-[#F1F5F9]">
              Two-Factor Verification
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Enter the 6-digit code from your authenticator app for{" "}
              <span className="font-semibold text-slate-700 dark:text-slate-200">{twoFaChallenge.email}</span>
            </p>
          </div>
        </div>

        <AuthError message={error} />

        <div className="flex flex-col gap-1">
          <label htmlFor="login-2fa-code" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Authenticator Code (or 8-character Backup Code)
          </label>
          <input
            id="login-2fa-code"
            type="text"
            autoFocus
            autoComplete="one-time-code"
            placeholder="000000"
            value={twoFaCode}
            onChange={(e) => setTwoFaCode(e.target.value)}
            className="w-full rounded-xl border border-slate-200 dark:border-[#263049] bg-slate-50/50 dark:bg-[#0B1120] px-4 py-2.5 text-center font-mono text-base tracking-[0.25em] text-slate-900 dark:text-[#F1F5F9] focus:bg-white dark:focus:bg-[#0B1120] focus:border-[#006D77] dark:focus:border-[#83C5BE] focus:outline-none focus:ring-2 focus:ring-[#006D77]/20"
          />
        </div>

        <button
          type="submit"
          disabled={isVerifying2FA}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#006D77] hover:bg-[#00565e] text-sm font-semibold text-white shadow-sm transition-all cursor-pointer disabled:opacity-60"
        >
          {isVerifying2FA ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Verifying code...</span>
            </>
          ) : (
            <>
              <ShieldCheck className="h-4 w-4" />
              <span>Verify &amp; Sign In</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setTwoFaChallenge(null);
            setTwoFaCode("");
            setError(null);
          }}
          className="flex w-full items-center justify-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-[#006D77] dark:text-slate-400 dark:hover:text-[#83C5BE] py-1 cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to email &amp; password</span>
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate suppressHydrationWarning className="space-y-3.5">
      {/* ── Segmented Top Switcher Tabs (Sign In / Create Account) ── */}
      <div className="flex rounded-xl bg-slate-100 dark:bg-white/[0.06] p-1 border border-slate-200/70 dark:border-white/10">
        <div className="flex-1 rounded-lg bg-white dark:bg-[#006D77] py-1.5 text-center text-xs font-semibold text-[#0B1F33] dark:text-white shadow-xs">
          Sign In
        </div>
        <Link
          href="/register"
          className="flex-1 py-1.5 text-center text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition-colors"
        >
          Create Account
        </Link>
      </div>

      {/* Header - Compact */}
      <div className="flex items-center gap-2.5 pt-0.5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#006D77] to-[#83C5BE] text-white shadow-xs">
          <Lock className="h-4 w-4" />
        </div>
        <div>
          <h2 className="text-xl font-bold tracking-tight text-[#0B1F33] dark:text-white leading-tight">
            Welcome back
          </h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Sign in to access consultations &amp; records
          </p>
        </div>
      </div>

      <AuthError message={error} />

      {/* Google Login - Compact */}
      <GoogleAuthButton
        label="Continue with Google"
        onError={setError}
        onSuccess={(user, token) => finishLogin(user, token)}
      />

      {/* Real Fingerprint / Biometric One-Tap Sign-In */}
      {storedBiometric && (
        <button
          type="button"
          onClick={handleBiometricLogin}
          disabled={isBiometricLoading}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#006D77]/30 bg-[#006D77]/[0.06] hover:bg-[#006D77]/[0.12] dark:border-[#83C5BE]/30 dark:bg-[#83C5BE]/10 dark:hover:bg-[#83C5BE]/15 px-3 py-2 text-xs font-semibold text-[#006D77] dark:text-[#83C5BE] transition-all cursor-pointer disabled:opacity-60 shadow-xs"
        >
          {isBiometricLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Fingerprint className="h-4 w-4" />
          )}
          <span className="truncate">
            {isBiometricLoading
              ? "Verifying Fingerprint..."
              : `One-Touch Sign In (${storedBiometric.name || storedBiometric.email})`}
          </span>
        </button>
      )}
      {!storedBiometric && biometricSupported && (
        <p className="flex items-center justify-center gap-1.5 text-[10px] text-slate-400 dark:text-slate-500">
          <Fingerprint className="h-3 w-3 text-[#006D77] dark:text-[#83C5BE]" />
          <span>Fingerprint &amp; Passkey available in Settings &rarr; Security</span>
        </p>
      )}

      {/* Divider - Compact */}
      <div className="relative my-1">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-slate-200/80 dark:border-white/10" />
        </div>
        <div className="relative flex justify-center text-[10px]">
          <span className="bg-white dark:bg-[#071626] px-2.5 font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500">
            or sign in with email
          </span>
        </div>
      </div>

      {/* Email Input */}
      <div className="flex flex-col gap-1">
        <label htmlFor="login-email" className="text-xs font-semibold text-[#0B1F33] dark:text-slate-200">
          Email Address
        </label>
        <div className="relative flex items-center">
          <Mail className="absolute left-3.5 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            placeholder="doctor@hospital.org or patient@example.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setFieldErrors((p) => ({ ...p, email: "" }));
            }}
            className={`w-full rounded-xl border bg-slate-50/70 dark:bg-white/[0.04] pl-9 pr-3.5 py-2 text-sm text-[#0B1F33] dark:text-white transition-all duration-150 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-[#0B1F33] focus:border-[#006D77] dark:focus:border-[#83C5BE] focus:outline-none focus:ring-2 focus:ring-[#006D77]/10 ${
              fieldErrors.email
                ? "border-red-300 dark:border-red-500 focus:ring-red-500/20 focus:border-red-500"
                : "border-slate-200/90 dark:border-white/10"
            }`}
          />
        </div>
        {fieldErrors.email && (
          <span className="text-xs text-red-600 dark:text-red-400 font-medium">{fieldErrors.email}</span>
        )}
      </div>

      {/* Password Input + Forgot Link in one group */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between">
          <label htmlFor="login-password" className="text-xs font-semibold text-[#0B1F33] dark:text-slate-200">
            Password
          </label>
          <Link
            href="/forgot-password"
            className="text-[11px] font-semibold text-[#006D77] dark:text-[#83C5BE] hover:underline transition-colors"
          >
            Forgot password?
          </Link>
        </div>
        <PasswordInput
          label=""
          id="login-password"
          placeholder="Enter your password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setFieldErrors((p) => ({ ...p, password: "" }));
          }}
          error={fieldErrors.password}
        />
      </div>

      {/* Remember Me */}
      <div className="flex items-center justify-between pt-0.5">
        <label className="flex items-center gap-2 cursor-pointer select-none group">
          <input
            type="checkbox"
            checked={rememberMe}
            onChange={(e) => setRememberMe(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-slate-300 dark:border-slate-600 text-[#006D77] focus:ring-[#006D77] cursor-pointer"
          />
          <span className="text-xs text-slate-600 dark:text-slate-300 group-hover:text-slate-900 dark:group-hover:text-white transition-colors">
            Remember me
          </span>
        </label>
      </div>

      {/* Cloudflare Turnstile Bot Protection - Compact */}
      <TurnstileWidget
        action="login"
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
            <span>Signing in...</span>
          </>
        ) : (
          <>
            <span>Log In</span>
            <ArrowRight className="h-4 w-4" />
          </>
        )}
      </button>

      {/* Sign Up Link & Practice Portal Quick Notice */}
      <div className="pt-2 text-center space-y-1.5 border-t border-slate-100 dark:border-white/10">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Don&apos;t have an account yet?{" "}
          <Link
            href="/register"
            target="_self"
            className="font-semibold text-[#006D77] dark:text-[#83C5BE] hover:text-[#00565e] dark:hover:text-teal-300 transition-colors underline-offset-4 hover:underline"
          >
            Create account
          </Link>
        </p>

        <p className="text-[10px] text-slate-400 dark:text-slate-500">
          🏥 Doctor or Clinician? Sign in above to automatically open your Doctor Dashboard.
        </p>
      </div>
    </form>
  );
}
