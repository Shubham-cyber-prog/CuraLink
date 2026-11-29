"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import {
  QrCode,
  Smartphone,
  Copy,
  Check,
  ShieldCheck,
  Sparkles,
  Loader2,
  RefreshCw,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { api } from "@/lib/api";
import { PaymentReceipt } from "./PaymentCheckoutModal";

interface UPIPayCheckoutProps {
  appointmentId: string | null;
  amount: number;
  doctorName: string;
  onPaymentSuccess: (receipt: PaymentReceipt) => void;
  onEnsureAppointment?: () => Promise<string>;
  onAdjustSlot?: () => void;
  defaultUpiId?: string;
  onUpiIdChange?: (id: string) => void;
}

interface UPIQRData {
  appointmentId: string;
  orderId: string;
  amount: number;
  currency: string;
  vpa: string;
  merchantName: string;
  doctorName?: string;
  doctorSpecialty?: string;
  hospitalName?: string;
  clinicAddress?: string;
  qrImage: string;
  uploadedQrImage?: string | null;
  uploadedQrLabel?: string | null;
  hasUploadedQr?: boolean;
  hasDirectUpiVpa?: boolean;
  upiUri: string;
  intentLinks: {
    generic: string;
    phonepe: string;
    gpay: string;
    paytm: string;
    bhim: string;
  };
  zeroCommission: boolean;
  settlementType: string;
}

const UPI_APPS = [
  { label: "Google Pay", suffix: "@okaxis" },
  { label: "PhonePe", suffix: "@ybl" },
  { label: "Paytm", suffix: "@paytm" },
  { label: "BHIM UPI", suffix: "@upi" },
];

export function UPIPayCheckout({
  appointmentId,
  amount,
  doctorName,
  onPaymentSuccess,
  onEnsureAppointment,
  onAdjustSlot,
  defaultUpiId = "",
  onUpiIdChange,
}: UPIPayCheckoutProps) {
  const [activeTab, setActiveTab] = useState<"qr" | "intent" | "manual">("qr");
  const [qrData, setQrData] = useState<UPIQRData | null>(null);
  const [qrDisplayMode, setQrDisplayMode] = useState<"uploaded" | "dynamic">("uploaded");
  const [isLoadingQR, setIsLoadingQR] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedVPA, setCopiedVPA] = useState(false);
  const [utrNumber, setUtrNumber] = useState("");
  const [localUpiId, setLocalUpiId] = useState(defaultUpiId);
  const [currentApptId, setCurrentApptId] = useState<string | null>(appointmentId);

  // Sync prop changes
  useEffect(() => {
    setCurrentApptId(appointmentId);
    if (!appointmentId) {
      setQrData(null);
      setError(null);
    }
  }, [appointmentId]);

  // Generate dynamic locked UPI QR code using UPIPay SDK
  const fetchUPIQRCode = async (targetApptId?: string) => {
    setError(null);
    setIsLoadingQR(true);
    try {
      let resolvedApptId = targetApptId || currentApptId;
      if (!resolvedApptId && onEnsureAppointment) {
        resolvedApptId = await onEnsureAppointment();
        setCurrentApptId(resolvedApptId);
      }

      if (!resolvedApptId) {
        throw new Error("Unable to initialize payment: appointment details missing.");
      }

      const res = await api.post("/payments/upipay/create-qr", {
        appointmentId: resolvedApptId,
      });

      if (!res.success || !res.data) {
        throw new Error(res.message || "Failed to generate dynamic UPI QR.");
      }

      setQrData(res.data);
      setQrDisplayMode(res.data.hasUploadedQr ? "uploaded" : "dynamic");
    } catch (err: any) {
      console.error("UPIPay QR Generation Error:", err);
      setError(err?.message || "Failed to load UPI QR code. Please try manual UPI verification.");
    } finally {
      setIsLoadingQR(false);
    }
  };

  // Auto-fetch dynamic QR when appointmentId is available or when tab changes to QR
  useEffect(() => {
    if (currentApptId && !qrData && (activeTab === "qr" || activeTab === "intent")) {
      fetchUPIQRCode(currentApptId);
    }
  }, [currentApptId, activeTab]);

  const handleCopyVPA = (vpaText: string) => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(vpaText);
      setCopiedVPA(true);
      setTimeout(() => setCopiedVPA(false), 2000);
    }
  };

  const handleVerifyPayment = async () => {
    setError(null);
    setIsVerifying(true);
    try {
      let resolvedApptId = currentApptId;
      if (!resolvedApptId && onEnsureAppointment) {
        resolvedApptId = await onEnsureAppointment();
        setCurrentApptId(resolvedApptId);
      }

      if (!resolvedApptId) {
        throw new Error("Appointment could not be identified for verification.");
      }

      const payload: { appointmentId: string; utr?: string; upiId?: string } = {
        appointmentId: resolvedApptId,
      };

      if (utrNumber.trim()) {
        payload.utr = utrNumber.trim();
      }
      if (localUpiId.trim()) {
        payload.upiId = localUpiId.trim();
      }

      const res = await api.post("/payments/upipay/verify", payload);

      if (!res.success || !res.data?.receipt) {
        throw new Error(res.message || "Payment verification failed. Please check your transaction.");
      }

      onPaymentSuccess(res.data.receipt);
    } catch (err: any) {
      console.error("UPIPay verification error:", err);
      setError(err?.message || "Unable to confirm payment. If money was debited, enter your 12-digit UTR number below.");
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Zero Commission Header Badge */}
      <div className="flex items-center justify-between rounded-xl bg-emerald-500/10 dark:bg-emerald-500/[0.08] border border-emerald-500/25 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-300">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="font-semibold">UPIPay Zero-Commission SDK</span>
        </div>
        <div className="flex items-center gap-1.5 font-medium text-[11px] bg-emerald-600/10 dark:bg-emerald-400/10 px-2 py-0.5 rounded-full">
          <ShieldCheck className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
          <span>₹0 Gateway Fee • Direct Bank Settlement</span>
        </div>
      </div>

      {/* Doctor & Hospital Receiving Destination Card */}
      {qrData && (
        <div className="rounded-xl bg-slate-100/90 dark:bg-white/[0.04] p-3 text-xs flex items-center justify-between border border-slate-200/60 dark:border-white/[0.06]">
          <div className="min-w-0">
            <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
              Settlement Beneficiary
            </span>
            <p className="font-semibold text-slate-800 dark:text-slate-100 truncate">
              {qrData.doctorName || doctorName}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {qrData.hospitalName || "Partner Hospital Facility"}
            </p>
          </div>
          <div className="text-right shrink-0">
            <span className="text-[10px] text-slate-400 block">UPI Routing</span>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-[#006D77] dark:text-[#83C5BE]">
              {qrData.settlementType === 'DIRECT_DOCTOR_SCANNER'
                ? 'Clinic QR Scanner'
                : qrData.settlementType === 'DIRECT_DOCTOR_VPA'
                ? 'Direct Doctor VPA'
                : 'Hospital Direct'}
            </span>
          </div>
        </div>
      )}

      {/* Sub Tabs: QR Code vs Mobile Intent vs Custom UPI ID */}
      <div className="flex rounded-xl bg-slate-100 dark:bg-white/[0.04] p-1 text-xs">
        <button
          type="button"
          onClick={() => {
            setActiveTab("qr");
            if (!qrData && currentApptId) fetchUPIQRCode(currentApptId);
          }}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg font-medium transition-all cursor-pointer ${
            activeTab === "qr"
              ? "bg-white dark:bg-[#0B1F33] text-[#006D77] dark:text-[#83C5BE] shadow-xs font-semibold"
              : "text-slate-600 dark:text-slate-400 hover:text-slate-900"
          }`}
        >
          <QrCode className="h-3.5 w-3.5" />
          <span>Scan Dynamic QR</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab("intent");
            if (!qrData && currentApptId) fetchUPIQRCode(currentApptId);
          }}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg font-medium transition-all cursor-pointer ${
            activeTab === "intent"
              ? "bg-white dark:bg-[#0B1F33] text-[#006D77] dark:text-[#83C5BE] shadow-xs font-semibold"
              : "text-slate-600 dark:text-slate-400 hover:text-slate-900"
          }`}
        >
          <Smartphone className="h-3.5 w-3.5" />
          <span>1-Click App Pay</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("manual")}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg font-medium transition-all cursor-pointer ${
            activeTab === "manual"
              ? "bg-white dark:bg-[#0B1F33] text-[#006D77] dark:text-[#83C5BE] shadow-xs font-semibold"
              : "text-slate-600 dark:text-slate-400 hover:text-slate-900"
          }`}
        >
          <span>Enter UPI ID</span>
        </button>
      </div>

      {/* TAB 1: DYNAMIC LOCKED UPI QR CODE OR DOCTOR'S UPLOADED CLINIC SCANNER */}
      {activeTab === "qr" && (
        <div className="rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-[#F4F7F8]/60 dark:bg-white/[0.02] p-4 text-center space-y-3">
          {isLoadingQR ? (
            <div className="py-10 flex flex-col items-center justify-center space-y-2 text-slate-500">
              <Loader2 className="h-8 w-8 animate-spin text-[#006D77]" />
              <p className="text-xs font-medium">Loading Doctor Payment Scanner...</p>
            </div>
          ) : qrData ? (
            (() => {
              const showingUploadedScanner = Boolean(
                qrData.hasUploadedQr &&
                  qrData.uploadedQrImage &&
                  (qrDisplayMode === "uploaded" || !qrData.hasDirectUpiVpa)
              );
              const activeQrSrc = showingUploadedScanner
                ? qrData.uploadedQrImage!
                : qrData.qrImage;

              return (
                <div className="space-y-3">
                  {/* Switch pill if doctor configured BOTH custom scanner & UPI VPA */}
                  {qrData.hasUploadedQr && qrData.hasDirectUpiVpa && (
                    <div className="inline-flex rounded-full bg-white dark:bg-[#0B1F33] border border-slate-200 dark:border-white/[0.1] p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setQrDisplayMode("uploaded")}
                        className={`px-3 py-1 rounded-full font-semibold transition-all cursor-pointer ${
                          showingUploadedScanner
                            ? "bg-[#006D77] text-white shadow-2xs"
                            : "text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        Doctor&apos;s Clinic Scanner
                      </button>
                      <button
                        type="button"
                        onClick={() => setQrDisplayMode("dynamic")}
                        className={`px-3 py-1 rounded-full font-semibold transition-all cursor-pointer ${
                          !showingUploadedScanner
                            ? "bg-[#006D77] text-white shadow-2xs"
                            : "text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        Amount-Locked QR
                      </button>
                    </div>
                  )}

                  {showingUploadedScanner && (
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>{qrData.uploadedQrLabel || "Doctor's Official Clinic QR Scanner"}</span>
                    </div>
                  )}

                  <div className="inline-block relative p-2.5 bg-white dark:bg-white rounded-2xl shadow-sm border border-slate-200/60">
                    <img
                      src={activeQrSrc}
                      alt={showingUploadedScanner ? "Doctor Uploaded Clinic Payment QR" : "UPIPay Dynamic Locked QR"}
                      className="w-52 h-52 mx-auto object-contain rounded-lg"
                    />
                    <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 bg-[#006D77] text-white text-[10px] font-bold px-3 py-0.5 rounded-full shadow-xs whitespace-nowrap">
                      {showingUploadedScanner
                        ? `Pay Exact Fee: ₹${qrData.amount} INR`
                        : `Amount Locked: ₹${qrData.amount} INR`}
                    </div>
                  </div>

                  <div className="pt-1 text-xs text-slate-600 dark:text-slate-300">
                    <p className="font-semibold text-[#0B1F33] dark:text-white">
                      Scan with GPay, PhonePe, Paytm, or BHIM
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {showingUploadedScanner
                        ? `Scan ${qrData.doctorName || doctorName}'s official scanner, pay ₹${qrData.amount}, then enter your 12-digit UTR below.`
                        : "Amount is locked as per NPCI mode 04. No overcharging or manual typing required."}
                    </p>
                  </div>

                  {/* Merchant VPA details (show Copy VPA only when valid UPI VPA exists) */}
                  {qrData.hasDirectUpiVpa && qrData.vpa && qrData.vpa !== "Direct Clinic QR Scanner" && (
                    <div className="flex items-center justify-between rounded-xl bg-white dark:bg-[#0B1F33] border border-slate-200/70 dark:border-white/[0.08] px-3.5 py-2 text-xs">
                      <div className="text-left">
                        <span className="text-[10px] text-slate-400 uppercase tracking-wider block">Merchant VPA</span>
                        <span className="font-mono font-medium text-slate-800 dark:text-slate-200">{qrData.vpa}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyVPA(qrData.vpa)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.05] text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:text-[#006D77] cursor-pointer"
                      >
                        {copiedVPA ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedVPA ? "Copied" : "Copy"}</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })()
          ) : (
            <div className="py-6 space-y-2">
              <p className="text-xs text-slate-500">Click below to load the doctor&apos;s payment QR scanner.</p>
              <button
                type="button"
                onClick={() => fetchUPIQRCode()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#006D77] text-white text-xs font-semibold cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Load Payment QR Scanner</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: 1-CLICK MOBILE APP INTENT LINKS */}
      {activeTab === "intent" && (
        <div className="rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-[#F4F7F8]/60 dark:bg-white/[0.02] p-4 space-y-3">
          <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">
            Tap your preferred UPI app to open checkout directly with ₹{amount} locked:
          </p>

          {!qrData ? (
            <div className="py-6 text-center space-y-2">
              <p className="text-xs text-slate-500">
                {isLoadingQR ? "Fetching doctor UPI merchant intent links..." : "Generate the locked merchant intent links to launch your UPI app."}
              </p>
              {!isLoadingQR && (
                <button
                  type="button"
                  onClick={() => fetchUPIQRCode()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#006D77] text-white text-xs font-semibold cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Load App Payment Links</span>
                </button>
              )}
            </div>
          ) : !qrData.hasDirectUpiVpa && qrData.hasUploadedQr ? (
            <div className="py-4 text-center space-y-2.5">
              <p className="text-xs text-slate-600 dark:text-slate-300">
                This doctor accepts payments directly via their uploaded Clinic QR Scanner image.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab("qr")}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#006D77] text-white text-xs font-semibold cursor-pointer"
              >
                <QrCode className="h-3.5 w-3.5" />
                <span>Open Doctor&apos;s QR Scanner</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              {[
                {
                  name: "PhonePe",
                  color: "bg-[#5f259f] hover:bg-[#52208a] text-white",
                  link: qrData.intentLinks.phonepe,
                },
                {
                  name: "Google Pay",
                  color: "bg-[#1a73e8] hover:bg-[#1557b0] text-white",
                  link: qrData.intentLinks.gpay,
                },
                {
                  name: "Paytm",
                  color: "bg-[#002e6e] hover:bg-[#002253] text-white",
                  link: qrData.intentLinks.paytm,
                },
                {
                  name: "BHIM / Any UPI",
                  color: "bg-[#006D77] hover:bg-[#005860] text-white",
                  link: qrData.intentLinks.generic || qrData.upiUri,
                },
              ].map((app) => (
                <a
                  key={app.name}
                  href={app.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`flex items-center justify-between p-3 rounded-xl text-xs font-semibold transition-all shadow-xs cursor-pointer ${app.color}`}
                >
                  <span>{app.name}</span>
                  <ExternalLink className="h-3.5 w-3.5 opacity-80" />
                </a>
              ))}
            </div>
          )}

          <p className="text-[11px] text-slate-500 text-center pt-1">
            After completing payment in your UPI app, click &quot;Verify Payment&quot; below.
          </p>
        </div>
      )}

      {/* TAB 3: ENTER UPI ID / VPA */}
      {activeTab === "manual" && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {UPI_APPS.map((app) => (
              <button
                key={app.label}
                type="button"
                onClick={() => {
                  const base = localUpiId.split("@")[0] || "patient";
                  const updated = `${base}${app.suffix}`;
                  setLocalUpiId(updated);
                  onUpiIdChange?.(updated);
                }}
                className="rounded-full border border-slate-200 dark:border-white/[0.1] bg-[#F4F7F8] dark:bg-white/[0.04] px-3 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-[#006D77] hover:text-[#006D77] cursor-pointer"
              >
                {app.label}
              </button>
            ))}
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Your UPI ID / Virtual Payment Address
            </label>
            <input
              type="text"
              value={localUpiId}
              onChange={(e) => {
                setLocalUpiId(e.target.value);
                onUpiIdChange?.(e.target.value);
              }}
              placeholder="e.g. yourname@okhdfcbank"
              className="w-full h-10 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-[#F4F7F8] dark:bg-[#071320] px-4 text-sm text-slate-900 dark:text-white focus:border-[#006D77] focus:bg-white focus:outline-none"
            />
          </div>
        </div>
      )}

      {/* Optional UTR / Bank Reference Input for instant reconciliation */}
      <div className="rounded-xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200/60 dark:border-white/[0.06] p-3 space-y-1.5">
        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400 flex items-center justify-between">
          <span>12-Digit Bank UTR / UPI Reference (Optional)</span>
          <span className="text-[10px] text-slate-400">Instant reconciliation</span>
        </label>
        <input
          type="text"
          value={utrNumber}
          onChange={(e) => setUtrNumber(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ""))}
          placeholder="e.g. 408129384729 or transaction ref"
          className="w-full h-8.5 rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#071320] px-3 text-xs font-mono text-slate-900 dark:text-white focus:border-[#006D77] focus:outline-none"
        />
      </div>

      {/* Error notification if any */}
      {error && (
        <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-3 text-xs text-rose-700 dark:text-rose-300 space-y-2">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{error}</span>
          </div>
          {onAdjustSlot && (
            <div className="pt-0.5">
              <button
                type="button"
                onClick={onAdjustSlot}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-medium text-xs cursor-pointer transition-colors shadow-xs"
              >
                <span>Select a Different Time Slot</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Verification / Confirmation Action */}
      <button
        type="button"
        onClick={handleVerifyPayment}
        disabled={isVerifying}
        className="w-full h-11 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-[0_6px_16px_-4px_rgba(5,150,105,0.4)] flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60"
      >
        {isVerifying ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Verifying UPI Payment with Bank...</span>
          </>
        ) : (
          <>
            <CheckCircle2 className="h-4 w-4" />
            <span>I Have Completed Payment &bull; Verify &amp; Confirm</span>
          </>
        )}
      </button>
    </div>
  );
}
