"use client";

import React from "react";
import Link from "next/link";
import {
  ShieldCheck,
  CheckCircle2,
  Printer,
  Download,
  Building2,
  Calendar,
  Clock,
  Video,
  User,
  FileText,
  Lock,
  Sparkles,
  QrCode,
  ArrowRight,
  Stethoscope,
} from "lucide-react";
import { formatDateIST } from "@/lib/clinical-formatters";

export interface ClinicalReceiptData {
  transactionId: string;
  orderId: string;
  invoiceNumber?: string;
  amount: number;
  currency?: string;
  method: string;
  methodDetail?: string;
  doctorName: string;
  doctorSpecialty?: string;
  medicalLicenseNumber?: string;
  hospitalName?: string;
  clinicAddress?: string;
  patientName?: string;
  patientEmail?: string;
  consultationType?: string;
  date: string;
  time: string;
  paidAt: string;
  appointmentId?: string;
}

interface ClinicalReceiptProps {
  receipt: ClinicalReceiptData;
  onClose?: () => void;
  showActions?: boolean;
}

export function ClinicalReceipt({
  receipt,
  onClose,
  showActions = true,
}: ClinicalReceiptProps) {
  const currency = receipt.currency || "INR";
  const invNumber =
    receipt.invoiceNumber ||
    `INV-${new Date().getFullYear()}-${receipt.orderId.replace(/[^a-zA-Z0-9]/g, "").slice(-8)}`;

  const handlePrint = () => {
    if (typeof window !== "undefined") {
      window.print();
    }
  };

  return (
    <div className="w-full space-y-6">
      {/* ── PRINT-OPTIMIZED CLINICAL INVOICE CONTAINER ── */}
      <div
        id="clinical-invoice-print-root"
        className="relative rounded-3xl bg-white dark:bg-[#0B1F33] border border-slate-200/90 dark:border-white/[0.1] shadow-xl overflow-hidden p-6 sm:p-8 space-y-6 text-slate-800 dark:text-slate-200 print:shadow-none print:border-none print:p-0 print:m-0 print:bg-white print:text-black"
      >
        {/* Subtle Watermark for Authenticity */}
        <div className="absolute inset-0 flex items-center justify-center opacity-[0.03] dark:opacity-[0.02] pointer-events-none select-none">
          <span className="font-serif text-8xl font-black rotate-[-25deg] text-[#006D77]">
            CURALINK VERIFIED
          </span>
        </div>

        {/* ── 1. HEADER & ISSUER BANNER ── */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200/80 dark:border-white/[0.08] pb-6">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <div className="h-9 w-9 rounded-xl bg-gradient-to-tr from-[#006D77] to-[#83C5BE] flex items-center justify-center text-white shadow-xs">
                <Stethoscope className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-serif font-bold text-[#0B1F33] dark:text-white leading-tight">
                  CuraLink Healthcare
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  National Telemedicine &amp; Clinical Consultation Network
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-[#006D77] dark:text-[#83C5BE]">
                {receipt.hospitalName || "Apollo Multi-Speciality Hospital Network"}
              </span>
              <span>&bull;</span>
              <span>{receipt.clinicAddress || "New Delhi OPD Campus"}</span>
            </div>
          </div>

          <div className="sm:text-right space-y-1 shrink-0">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>OFFICIAL TAX INVOICE &bull; PAID</span>
            </div>
            <p className="font-mono text-xs font-bold text-slate-700 dark:text-slate-200">
              {invNumber}
            </p>
            <p className="text-[10px] text-slate-400">
              Issued: {new Date(receipt.paidAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" })} at {new Date(receipt.paidAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })} IST
            </p>
          </div>
        </div>

        {/* ── 2. DOCTOR & PATIENT BI-LATERAL PARTICULARS ── */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          {/* Treating Doctor Particulars */}
          <div className="rounded-2xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/[0.06] p-4 space-y-2">
            <span className="text-[10px] uppercase font-bold text-[#006D77] dark:text-[#83C5BE] tracking-wider block">
              Medical Officer / Specialist
            </span>
            <div>
              <p className="text-sm font-bold text-[#0B1F33] dark:text-white">
                {receipt.doctorName}
              </p>
              <p className="text-slate-600 dark:text-slate-300 font-medium">
                {receipt.doctorSpecialty || "Consultant Specialist"}
              </p>
            </div>
            <div className="pt-1 text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5 border-t border-slate-200/50 dark:border-white/[0.04]">
              <p>
                <strong className="text-slate-700 dark:text-slate-300">NMC / Reg No:</strong>{" "}
                <span className="font-mono">{receipt.medicalLicenseNumber || "NMC-TELEHEALTH-VERIFIED"}</span>
              </p>
              <p>
                <strong className="text-slate-700 dark:text-slate-300">Facility:</strong>{" "}
                {receipt.hospitalName || "Apollo Partner Network"}
              </p>
            </div>
          </div>

          {/* Patient Details & Schedule */}
          <div className="rounded-2xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/[0.06] p-4 space-y-2">
            <span className="text-[10px] uppercase font-bold text-[#006D77] dark:text-[#83C5BE] tracking-wider block">
              Patient Particulars &amp; Schedule
            </span>
            <div>
              <p className="text-sm font-bold text-[#0B1F33] dark:text-white">
                {receipt.patientName || "Attending Patient"}
              </p>
              {receipt.patientEmail && (
                <p className="text-slate-500 dark:text-slate-400 text-[11px]">
                  {receipt.patientEmail}
                </p>
              )}
            </div>
            <div className="pt-1 text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5 border-t border-slate-200/50 dark:border-white/[0.04]">
              <p className="flex items-center gap-1.5">
                <Calendar className="h-3 w-3 text-[#006D77]" />
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  {formatDateIST(receipt.date)} &bull; {receipt.time} IST
                </span>
              </p>
              <p className="flex items-center gap-1.5">
                <Video className="h-3 w-3 text-[#006D77]" />
                <span>{receipt.consultationType || "Encrypted HD Telehealth Video"}</span>
              </p>
            </div>
          </div>
        </div>

        {/* ── 3. ITEMIZED CLINICAL BILLING TABLE ── */}
        <div className="space-y-2">
          <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
            Itemized Clinical Statement
          </h4>
          <div className="rounded-2xl border border-slate-200/80 dark:border-white/[0.08] overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100/80 dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 border-b border-slate-200/70 dark:border-white/[0.08]">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Service Description</th>
                  <th className="py-2.5 px-4 font-semibold text-center">SAC Code</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Amount ({currency})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.04]">
                <tr>
                  <td className="py-3 px-4">
                    <p className="font-semibold text-slate-900 dark:text-white">
                      Professional Medical Consultation
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Doctor consultation with {receipt.doctorName}
                    </p>
                  </td>
                  <td className="py-3 px-4 text-center font-mono text-slate-500">999312</td>
                  <td className="py-3 px-4 text-right font-mono font-semibold">
                    ₹{receipt.amount.toLocaleString("en-IN")}.00
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4">
                    <p className="font-medium text-slate-700 dark:text-slate-300">
                      Encrypted Clinical Records &amp; E-Prescription Archival
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Tamper-evident HMAC-SHA256 signed digital health record
                    </p>
                  </td>
                  <td className="py-2.5 px-4 text-center font-mono text-slate-400">998311</td>
                  <td className="py-2.5 px-4 text-right font-mono text-emerald-600 font-medium">
                    ₹0.00 (Free)
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4">
                    <p className="font-medium text-slate-700 dark:text-slate-300">
                      UPIPay Zero-Commission Payment Gateway Processing
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Direct Bank Settlement &bull; Zero commission charged
                    </p>
                  </td>
                  <td className="py-2.5 px-4 text-center font-mono text-slate-400">997119</td>
                  <td className="py-2.5 px-4 text-right font-mono text-emerald-600 font-medium">
                    ₹0.00 (Waived)
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* ── 4. FINANCIAL SUMMARY BREAKDOWN ── */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-slate-50 dark:bg-white/[0.02] p-4 rounded-2xl border border-slate-200/60 dark:border-white/[0.06] text-xs">
          <div className="space-y-1">
            <p className="text-slate-500 text-[11px]">
              <strong className="text-slate-700 dark:text-slate-300">GST Exemption Note:</strong> Healthcare services by clinical establishments or authorized medical practitioners are 100% exempt from GST under GST Notification No. 12/2017 - Central Tax (Rate).
            </p>
            <p className="text-[10px] text-slate-400">
              Eligible for medical expense deduction under Section 80D of the Income Tax Act.
            </p>
          </div>

          <div className="sm:text-right shrink-0 min-w-[200px] space-y-1">
            <div className="flex justify-between sm:justify-end gap-6 text-slate-500">
              <span>Subtotal:</span>
              <span className="font-mono">₹{receipt.amount.toLocaleString("en-IN")}.00</span>
            </div>
            <div className="flex justify-between sm:justify-end gap-6 text-slate-500">
              <span>GST (0% Exempt):</span>
              <span className="font-mono">₹0.00</span>
            </div>
            <div className="flex justify-between sm:justify-end gap-6 pt-1 border-t border-slate-200 dark:border-white/[0.1] text-sm font-bold text-[#006D77] dark:text-[#83C5BE]">
              <span>Total Paid:</span>
              <span className="font-mono font-bold text-base text-emerald-600 dark:text-emerald-400">
                ₹{receipt.amount.toLocaleString("en-IN")} INR
              </span>
            </div>
          </div>
        </div>

        {/* ── 5. TRANSACTION AUDIT & NPCI SETTLEMENT DETAILS ── */}
        <div className="rounded-2xl border border-slate-200/70 dark:border-white/[0.06] p-4 bg-white dark:bg-[#071320] text-xs grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <span className="text-[10px] text-slate-400 block uppercase font-medium">Payment Mode</span>
            <span className="font-semibold text-slate-800 dark:text-slate-200">{receipt.method}</span>
          </div>

          <div>
            <span className="text-[10px] text-slate-400 block uppercase font-medium">Method / VPA</span>
            <span className="font-medium text-slate-800 dark:text-slate-200 truncate block">
              {receipt.methodDetail || "Direct Bank Transfer"}
            </span>
          </div>

          <div>
            <span className="text-[10px] text-slate-400 block uppercase font-medium">Txn Reference / UTR</span>
            <span className="font-mono font-bold text-[#006D77] dark:text-[#83C5BE] truncate block">
              {receipt.transactionId}
            </span>
          </div>

          <div>
            <span className="text-[10px] text-slate-400 block uppercase font-medium">Settlement Status</span>
            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-bold">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>CONFIRMED</span>
            </span>
          </div>
        </div>

        {/* ── 6. STATUTORY COMPLIANCE & AUTHORIZATION FOOTER ── */}
        <div className="pt-3 border-t border-slate-200/70 dark:border-white/[0.08] flex flex-col sm:flex-row items-center justify-between gap-3 text-[10px] text-slate-400">
          <div className="flex items-center gap-2">
            <Lock className="h-3.5 w-3.5 text-[#006D77]" />
            <span>
              Electronically verified via CuraLink Telehealth Protocol &bull; National Medical Commission (NMC) Practice Guidelines Compliant.
            </span>
          </div>
          <div className="font-mono text-slate-400">
            Audit Checksum: {receipt.transactionId.slice(-10)}
          </div>
        </div>
      </div>

      {/* ── 7. ACTIONS (PRINT / DOWNLOAD / JOIN / APPOINTMENTS) ── */}
      {showActions && (
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            >
              <Printer className="h-4 w-4" />
              <span>Print Official Invoice</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.1] text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            >
              <Download className="h-4 w-4" />
              <span>Save as PDF</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/appointments"
              className="inline-flex items-center gap-1.5 h-10 px-5 rounded-full border border-slate-200 dark:border-white/[0.1] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.04] transition-all cursor-pointer"
            >
              <span>View in My Appointments</span>
            </Link>

            {receipt.appointmentId && (
              <Link
                href={`/consultation/${receipt.appointmentId}`}
                onClick={onClose}
                className="inline-flex items-center gap-1.5 h-10 px-5 rounded-full bg-[#006D77] hover:bg-[#005860] text-xs font-semibold text-white shadow-xs transition-all cursor-pointer"
              >
                <span>Enter Video Room</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center h-10 px-4 rounded-full border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
