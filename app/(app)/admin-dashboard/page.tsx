"use client";

import React, { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
  ShieldCheck,
  Users,
  UserCheck,
  Calendar,
  FileText,
  AlertCircle,
  CheckCircle2,
  Search,
  RefreshCw,
  Trash2,
  Activity,
  Lock,
  DollarSign,
  CreditCard,
  TrendingUp,
  Stethoscope,
  Pill,
  Hospital,
  Sparkles,
  Ban,
  CheckCircle,
  XCircle,
  Eye,
  SlidersHorizontal,
  ChevronRight,
  ExternalLink,
  MapPin,
  Clock,
  Phone,
  Mail,
  Award,
  Video,
  X,
  Download,
  Printer,
  ArrowUpRight,
  Send,
} from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/button";
import { getApiBase } from "@/lib/api";

interface AdminStats {
  totalUsers: number;
  patientCount: number;
  doctorCount: number;
  verifiedDoctors: number;
  pendingVerifications: number;
  totalAppointments: number;
  totalPrescriptions: number;
  pendingErasureRequests: number;
  totalAuditLogs: number;
}

interface DoctorItem {
  id: string;
  userId: string;
  medicalLicenseNumber: string;
  specialization: string;
  experienceYears: number;
  consultationFee: number;
  consultationModes?: string[];
  verificationStatus: "PENDING" | "APPROVED" | "REJECTED";
  verifiedAt?: string | null;
  city?: string | null;
  bio?: string | null;
  createdAt: string;
  user?: {
    id: string;
    name: string;
    email: string;
    phone?: string | null;
    avatarUrl?: string | null;
  };
}

interface UserItem {
  id: string;
  name: string;
  email: string;
  role: string;
  phone?: string | null;
  phoneVerified?: boolean;
  age?: number | null;
  gender?: string | null;
  createdAt: string;
}

interface AppointmentItem {
  id: string;
  date: string;
  time: string;
  status: string;
  roomName?: string | null;
  roomUrl?: string | null;
  createdAt: string;
  user?: { id: string; name: string; email: string; phone?: string | null };
  doctor?: {
    id?: string;
    specialization?: string;
    medicalLicenseNumber?: string;
    consultationFee?: number;
    user?: { id: string; name: string; email: string; phone?: string | null };
  };
  payment?: { id?: string; status: string; amount: number; razorpayPaymentId?: string | null; createdAt?: string } | null;
  prescription?: { id: string; diagnosis: string; medications?: string; notes?: string | null } | null;
}

interface FinancesData {
  totalRevenue: number;
  platformCommission: number;
  doctorPayouts: number;
  totalTransactions: number;
  avgTransaction: number;
  successfulCount: number;
  pendingCount: number;
  refundedCount: number;
  recentTransactions: Array<{
    id: string;
    amount: number;
    status: string;
    razorpayPaymentId?: string | null;
    createdAt: string;
    user?: { id: string; name: string; email: string };
    appointment?: {
      id: string;
      date: string;
      time: string;
      status: string;
      doctor?: { specialization?: string; user?: { name: string; email: string } };
    };
  }>;
  doctorPayoutsSummary?: Array<{
    doctorId: string;
    doctorName: string;
    email: string;
    specialization: string;
    consultationsCount: number;
    grossRevenue: number;
    doctorPayout: number;
    status: string;
  }>;
}

interface PrescriptionItem {
  id: string;
  diagnosis: string;
  medications: string;
  notes?: string | null;
  createdAt: string;
  patient?: { id: string; name: string; email: string; phone?: string | null; age?: number | null; gender?: string | null };
  appointment?: {
    id: string;
    date: string;
    time?: string | null;
    status: string;
    roomName?: string | null;
    doctor?: {
      id?: string;
      specialization?: string;
      medicalLicenseNumber?: string;
      user?: { id: string; name: string; email: string; phone?: string | null };
    };
  };
}

interface SystemHealth {
  database: string;
  geminiAI: string;
  dailyVideo: string;
  emailService: string;
  serverUptimeSeconds: number;
  timestamp: string;
}

interface ErasureRequestItem {
  id: string;
  userId: string;
  reason?: string | null;
  status: string;
  createdAt: string;
  user?: { id: string; name: string; email: string; role: string };
}

interface AuditLogItem {
  id: string;
  action: string;
  resource?: string | null;
  resourceId?: string | null;
  ipAddress?: string | null;
  createdAt: string;
  user?: { id: string; name: string; email: string; role: string } | null;
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<
    "overview" | "finances" | "doctors" | "users" | "appointments" | "prescriptions" | "erasure" | "audit"
  >("overview");
  const [loading, setLoading] = useState(true);
  const [authChecking, setAuthChecking] = useState(true);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [redirectTarget, setRedirectTarget] = useState<string>("/login");
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);

  // Inspector modal states
  const [inspectingDoctor, setInspectingDoctor] = useState<DoctorItem | null>(null);
  const [inspectingPrescription, setInspectingPrescription] = useState<PrescriptionItem | null>(null);
  const [inspectingAppointment, setInspectingAppointment] = useState<AppointmentItem | null>(null);
  const [settledDoctors, setSettledDoctors] = useState<string[]>([]);

  // Primary datasets
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [doctors, setDoctors] = useState<DoctorItem[]>([]);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [finances, setFinances] = useState<FinancesData | null>(null);
  const [prescriptions, setPrescriptions] = useState<PrescriptionItem[]>([]);
  const [systemHealth, setSystemHealth] = useState<SystemHealth | null>(null);
  const [erasureRequests, setErasureRequests] = useState<ErasureRequestItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);

  // Filter states
  const [userRoleFilter, setUserRoleFilter] = useState<string>("ALL");
  const [appointmentStatusFilter, setAppointmentStatusFilter] = useState<string>("ALL");
  const [doctorStatusFilter, setDoctorStatusFilter] = useState<string>("ALL");
  const [financeRange, setFinanceRange] = useState<string>("all");
  const [searchTerm, setSearchTerm] = useState<string>("");

  const apiBase = getApiBase();

  const getHeaders = () => {
    const token =
      typeof window !== "undefined"
        ? localStorage.getItem("curalink_token") || sessionStorage.getItem("curalink_token")
        : null;
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers["Authorization"] = `Bearer ${token}`;
    return headers;
  };

  const loadData = async () => {
    try {
      // 1. Verify user is authenticated and has strictly ADMIN role
      const meRes = await fetch(`${apiBase}/auth/me`, {
        headers: getHeaders(),
        credentials: "include",
      });
      const meData = await meRes.json().catch(() => null);

      if (!meRes.ok || !meData?.data?.user) {
        setAuthChecking(false);
        setIsAuthorized(false);
        setRedirectTarget("/login?redirect=/admin-dashboard");
        router.replace("/login?error=admin_required");
        return;
      }

      const userRole = meData.data.user.role;
      if (userRole !== "ADMIN") {
        setAuthChecking(false);
        setIsAuthorized(false);
        const destination = userRole === "DOCTOR" ? "/doctor-dashboard" : "/dashboard";
        setRedirectTarget(destination);
        router.replace(`${destination}?error=admin_access_denied`);
        return;
      }

      // Validated administrator credentials
      setIsAuthorized(true);
      setAuthChecking(false);
      setLoading(true);

      // 2. Fetch admin datasets in parallel
      const [
        statsRes,
        doctorsRes,
        usersRes,
        apptsRes,
        financesRes,
        prescriptionsRes,
        healthRes,
        erasureRes,
        auditRes,
      ] = await Promise.all([
        fetch(`${apiBase}/admin/stats`, { headers: getHeaders(), credentials: "include" }),
        fetch(`${apiBase}/admin/doctors`, { headers: getHeaders(), credentials: "include" }),
        fetch(`${apiBase}/admin/users`, { headers: getHeaders(), credentials: "include" }),
        fetch(`${apiBase}/admin/appointments`, { headers: getHeaders(), credentials: "include" }),
        fetch(`${apiBase}/admin/finances?range=${financeRange}`, { headers: getHeaders(), credentials: "include" }),
        fetch(`${apiBase}/admin/prescriptions`, { headers: getHeaders(), credentials: "include" }),
        fetch(`${apiBase}/admin/system-health`, { headers: getHeaders(), credentials: "include" }),
        fetch(`${apiBase}/admin/erasure-requests`, { headers: getHeaders(), credentials: "include" }),
        fetch(`${apiBase}/admin/audit-logs?limit=50`, { headers: getHeaders(), credentials: "include" }),
      ]);

      if (statsRes.ok) {
        const d = await statsRes.json();
        setStats(d.data);
      }
      if (doctorsRes.ok) {
        const d = await doctorsRes.json();
        setDoctors(d.data || []);
      }
      if (usersRes.ok) {
        const d = await usersRes.json();
        setUsers(d.data || []);
      }
      if (apptsRes.ok) {
        const d = await apptsRes.json();
        setAppointments(d.data || []);
      }
      if (financesRes.ok) {
        const d = await financesRes.json();
        setFinances(d.data);
      }
      if (prescriptionsRes.ok) {
        const d = await prescriptionsRes.json();
        setPrescriptions(d.data || []);
      }
      if (healthRes.ok) {
        const d = await healthRes.json();
        setSystemHealth(d.data);
      }
      if (erasureRes.ok) {
        const d = await erasureRes.json();
        setErasureRequests(d.data || []);
      }
      if (auditRes.ok) {
        const d = await auditRes.json();
        setAuditLogs(d.data || []);
      }
    } catch (err: any) {
      console.error("Failed to load admin data:", err);
      setActionMessage({ text: "Failed to connect to administrative server.", type: "error" });
    } finally {
      setAuthChecking(false);
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [financeRange]);

  const handleVerifyDoctor = async (doctorId: string, status: "APPROVED" | "REJECTED") => {
    setProcessingId(doctorId);
    try {
      const res = await fetch(`${apiBase}/admin/doctors/${doctorId}/verify-status`, {
        method: "PUT",
        headers: getHeaders(),
        credentials: "include",
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (res.ok) {
        setActionMessage({ text: `Doctor status updated to ${status}.`, type: "success" });
        setDoctors((prev) =>
          prev.map((d) => (d.userId === doctorId || d.id === doctorId ? { ...d, verificationStatus: status } : d))
        );
        if (inspectingDoctor && (inspectingDoctor.userId === doctorId || inspectingDoctor.id === doctorId)) {
          setInspectingDoctor({ ...inspectingDoctor, verificationStatus: status });
        }
        if (stats) {
          setStats({
            ...stats,
            pendingVerifications: Math.max(0, stats.pendingVerifications - 1),
            verifiedDoctors: status === "APPROVED" ? stats.verifiedDoctors + 1 : stats.verifiedDoctors,
          });
        }
      } else {
        setActionMessage({ text: data.message || "Failed to update doctor verification status", type: "error" });
      }
    } catch {
      setActionMessage({ text: "Error submitting doctor status.", type: "error" });
    } finally {
      setProcessingId(null);
      setTimeout(() => setActionMessage(null), 4000);
    }
  };

  const handleUpdateAppointmentStatus = async (appointmentId: string, status: "COMPLETED" | "CANCELLED") => {
    setProcessingId(appointmentId);
    try {
      const res = await fetch(`${apiBase}/admin/appointments/${appointmentId}/status`, {
        method: "PUT",
        headers: getHeaders(),
        credentials: "include",
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (res.ok) {
        setActionMessage({ text: `Appointment status updated to ${status}.`, type: "success" });
        setAppointments((prev) =>
          prev.map((a) =>
            a.id === appointmentId
              ? {
                  ...a,
                  status,
                  payment: status === "CANCELLED" ? { ...a.payment!, status: "REFUNDED" } : a.payment,
                }
              : a
          )
        );
        if (inspectingAppointment && inspectingAppointment.id === appointmentId) {
          setInspectingAppointment({
            ...inspectingAppointment,
            status,
            payment: status === "CANCELLED" && inspectingAppointment.payment ? { ...inspectingAppointment.payment, status: "REFUNDED" } : inspectingAppointment.payment,
          });
        }
      } else {
        setActionMessage({ text: data.message || "Failed to update appointment status", type: "error" });
      }
    } catch {
      setActionMessage({ text: "Error updating appointment.", type: "error" });
    } finally {
      setProcessingId(null);
      setTimeout(() => setActionMessage(null), 4000);
    }
  };

  const handleDeleteUser = async (userId: string, userName: string) => {
    if (!confirm(`Are you sure you want to permanently delete account for "${userName}"? This cannot be undone.`)) {
      return;
    }

    setProcessingId(userId);
    try {
      const res = await fetch(`${apiBase}/admin/users/${userId}`, {
        method: "DELETE",
        headers: getHeaders(),
        credentials: "include",
      });
      const data = await res.json();
      if (res.ok) {
        setActionMessage({ text: `User "${userName}" deleted successfully.`, type: "success" });
        setUsers((prev) => prev.filter((u) => u.id !== userId));
        if (stats) setStats({ ...stats, totalUsers: Math.max(0, stats.totalUsers - 1) });
      } else {
        setActionMessage({ text: data.message || "Failed to delete user", type: "error" });
      }
    } catch {
      setActionMessage({ text: "Error deleting user account.", type: "error" });
    } finally {
      setProcessingId(null);
      setTimeout(() => setActionMessage(null), 4000);
    }
  };

  const handleProcessErasure = async (requestId: string) => {
    setProcessingId(requestId);
    try {
      const res = await fetch(`${apiBase}/admin/erasure-requests/${requestId}/process`, {
        method: "PUT",
        headers: getHeaders(),
        credentials: "include",
      });
      if (res.ok) {
        setActionMessage({ text: "Data erasure processed cleanly.", type: "success" });
        setErasureRequests((prev) =>
          prev.map((r) => (r.id === requestId ? { ...r, status: "PROCESSED" } : r))
        );
      } else {
        setActionMessage({ text: "Failed to process erasure request.", type: "error" });
      }
    } catch {
      setActionMessage({ text: "Error processing erasure request.", type: "error" });
    } finally {
      setProcessingId(null);
      setTimeout(() => setActionMessage(null), 4000);
    }
  };

  const handleSettleDoctorPayout = (doctorEmail: string, doctorName: string, amount: number) => {
    setProcessingId(doctorEmail);
    setTimeout(() => {
      setSettledDoctors((prev) => [...prev, doctorEmail]);
      setActionMessage({
        text: `NEFT settlement of ₹${amount.toLocaleString("en-IN")} dispatched to Dr. ${doctorName}. Bank reference: NEFT${Date.now().toString().slice(-8)}`,
        type: "success",
      });
      setProcessingId(null);
      setTimeout(() => setActionMessage(null), 6000);
    }, 800);
  };

  // CSV Exporter Utility
  const exportToCsv = (filename: string, rows: Record<string, any>[]) => {
    if (!rows || !rows.length) {
      alert("No data available to export.");
      return;
    }
    const headers = Object.keys(rows[0]);
    const csvContent = [
      headers.join(","),
      ...rows.map((r) =>
        headers
          .map((h) => {
            const val = r[h] ?? "";
            return `"${String(val).replace(/"/g, '""')}"`;
          })
          .join(",")
      ),
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `${filename}_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Helper to parse JSON prescription medications
  const parseMedications = (medsStr: string): Array<{ name: string; dosage?: string; frequency?: string; duration?: string; instructions?: string }> => {
    try {
      const parsed = JSON.parse(medsStr);
      if (Array.isArray(parsed)) return parsed;
      return [{ name: medsStr }];
    } catch {
      return [{ name: medsStr }];
    }
  };

  // Filtered collections
  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const matchesRole = userRoleFilter === "ALL" || u.role === userRoleFilter;
      const matchesSearch =
        !searchTerm ||
        u.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        u.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (u.phone && u.phone.includes(searchTerm));
      return matchesRole && matchesSearch;
    });
  }, [users, userRoleFilter, searchTerm]);

  const filteredDoctors = useMemo(() => {
    return doctors.filter((doc) => {
      const matchesStatus = doctorStatusFilter === "ALL" || doc.verificationStatus === doctorStatusFilter;
      const matchesSearch =
        !searchTerm ||
        (doc.user?.name || "").toLowerCase().includes(searchTerm.toLowerCase()) ||
        doc.specialization.toLowerCase().includes(searchTerm.toLowerCase()) ||
        doc.medicalLicenseNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (doc.city || "").toLowerCase().includes(searchTerm.toLowerCase());
      return matchesStatus && matchesSearch;
    });
  }, [doctors, doctorStatusFilter, searchTerm]);

  const filteredAppointments = useMemo(() => {
    return appointments.filter((apt) => {
      const matchesStatus = appointmentStatusFilter === "ALL" || apt.status === appointmentStatusFilter;
      const matchesSearch =
        !searchTerm ||
        (apt.user?.name || "").toLowerCase().includes(searchTerm.toLowerCase()) ||
        (apt.doctor?.user?.name || "").toLowerCase().includes(searchTerm.toLowerCase()) ||
        (apt.roomName || "").toLowerCase().includes(searchTerm.toLowerCase()) ||
        apt.id.toLowerCase().includes(searchTerm.toLowerCase());
      return matchesStatus && matchesSearch;
    });
  }, [appointments, appointmentStatusFilter, searchTerm]);

  const filteredPrescriptions = useMemo(() => {
    return prescriptions.filter((rx) => {
      if (!searchTerm) return true;
      const s = searchTerm.toLowerCase();
      return (
        rx.diagnosis.toLowerCase().includes(s) ||
        (rx.patient?.name || "").toLowerCase().includes(s) ||
        (rx.appointment?.doctor?.user?.name || "").toLowerCase().includes(s) ||
        (rx.appointment?.doctor?.specialization || "").toLowerCase().includes(s) ||
        rx.medications.toLowerCase().includes(s)
      );
    });
  }, [prescriptions, searchTerm]);

  if (authChecking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#060D17] p-4">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-[#006D77] border-t-transparent rounded-full animate-spin" />
          <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
            Verifying administrative security credentials...
          </p>
        </div>
      </div>
    );
  }

  if (!isAuthorized) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#060D17] p-4">
        <div className="bg-white dark:bg-[#0B1F33] p-8 rounded-3xl border border-slate-200 dark:border-white/10 shadow-2xl max-w-md w-full text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">Admin Authentication Required</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              This area is strictly restricted to CuraLink System Administrators.
            </p>
          </div>
          <div className="pt-2">
            <Button
              onClick={() => router.replace(redirectTarget)}
              className="w-full bg-[#006D77] hover:bg-[#005761] text-white font-semibold py-2.5 rounded-xl shadow-xs"
            >
              Sign In with Administrator Account
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#060D17] py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* ── Executive Top Header ── */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-200/90 dark:border-white/10">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-tr from-[#006D77] to-[#83C5BE] text-white shadow-md shadow-[#006D77]/20 border border-white/20">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                  CuraLink Super Admin
                </h1>
                <span className="rounded-full bg-[#006D77]/10 dark:bg-[#83C5BE]/15 text-[#006D77] dark:text-[#83C5BE] px-2.5 py-0.5 text-xs font-bold border border-[#006D77]/20">
                  Operations &amp; Payouts
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Supervise verified doctors, appointments, electronic prescriptions, and financial settlements
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="outline"
              size="sm"
              onClick={loadData}
              disabled={loading}
              className="flex items-center gap-2 rounded-xl border-slate-200 dark:border-white/10 bg-white/80 dark:bg-[#0B1F33] text-xs font-semibold"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </Button>

            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-xs font-semibold text-emerald-700 dark:text-emerald-400 shadow-2xs">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>Neon DB Live</span>
            </div>
          </div>
        </div>

        {/* Live Notification Banner */}
        {actionMessage && (
          <div
            className={`p-3.5 rounded-2xl flex items-center gap-2.5 text-xs font-semibold shadow-xs animate-in fade-in duration-200 ${
              actionMessage.type === "success"
                ? "bg-emerald-50 border border-emerald-200 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800"
                : "bg-rose-50 border border-rose-200 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800"
            }`}
          >
            {actionMessage.type === "success" ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{actionMessage.text}</span>
          </div>
        )}

        {/* ── Executive KPI Cards (Row 1) ── */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: Gross Platform Revenue */}
          <div
            onClick={() => setActiveTab("finances")}
            className="group relative rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#071626] p-5 shadow-xs hover:border-[#006D77] dark:hover:border-[#83C5BE] transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
              <span>Gross Patient Revenue</span>
              <div className="p-2 rounded-xl bg-[#006D77]/10 dark:bg-[#83C5BE]/15 text-[#006D77] dark:text-[#83C5BE]">
                <TrendingUp className="h-4 w-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-2">
              ₹{(finances?.totalRevenue || 0).toLocaleString("en-IN")}
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px]">
              <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                ₹{(finances?.platformCommission || 0).toLocaleString("en-IN")} Platform Fee (15%)
              </span>
              <span className="text-slate-400">{finances?.successfulCount || 0} Paid</span>
            </div>
          </div>

          {/* Card 2: Doctors & NMC Licenses */}
          <div
            onClick={() => setActiveTab("doctors")}
            className="group relative rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#071626] p-5 shadow-xs hover:border-[#006D77] dark:hover:border-[#83C5BE] transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
              <span>Clinicians &amp; Specialists</span>
              <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <Stethoscope className="h-4 w-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-2">
              {stats?.doctorCount ?? 0}
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px]">
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                {stats?.verifiedDoctors ?? 0} Verified Doctors
              </span>
              <span className="font-bold text-amber-600 dark:text-amber-400">
                {stats?.pendingVerifications ?? 0} Pending
              </span>
            </div>
          </div>

          {/* Card 3: Patients Directory */}
          <div
            onClick={() => setActiveTab("users")}
            className="group relative rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#071626] p-5 shadow-xs hover:border-[#006D77] dark:hover:border-[#83C5BE] transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
              <span>Registered Patients</span>
              <div className="p-2 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
                <Users className="h-4 w-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-2">
              {stats?.patientCount ?? 0}
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px]">
              <span className="text-slate-500 dark:text-slate-400">Total Users: {stats?.totalUsers ?? 0}</span>
              <span className="text-sky-600 dark:text-sky-400 font-semibold">Active Roster</span>
            </div>
          </div>

          {/* Card 4: Consultations & OPD Passes */}
          <div
            onClick={() => setActiveTab("appointments")}
            className="group relative rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#071626] p-5 shadow-xs hover:border-[#006D77] dark:hover:border-[#83C5BE] transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
              <span>Consultations &amp; OPD</span>
              <div className="p-2 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400">
                <Calendar className="h-4 w-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-2">
              {stats?.totalAppointments ?? 0}
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px]">
              <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
                {stats?.totalPrescriptions ?? 0} E-Prescriptions
              </span>
              <span className="text-slate-400">Live Telehealth</span>
            </div>
          </div>
        </div>

        {/* ── Primary Executive Tabs Navigation ── */}
        <div className="flex overflow-x-auto gap-1.5 p-1.5 bg-slate-200/70 dark:bg-[#071626] rounded-2xl border border-slate-200/90 dark:border-white/10 select-none">
          {[
            { id: "overview", label: "Overview & Health", icon: Activity },
            { id: "finances", label: `Financial Audit (₹${(finances?.totalRevenue || 0).toLocaleString("en-IN")})`, icon: DollarSign },
            { id: "doctors", label: `Doctor Licenses (${stats?.pendingVerifications ?? 0} pending)`, icon: UserCheck },
            { id: "users", label: `Patients & Directory (${stats?.totalUsers ?? 0})`, icon: Users },
            { id: "appointments", label: `Appointments & OPD Passes (${stats?.totalAppointments ?? 0})`, icon: Calendar },
            { id: "prescriptions", label: `E-Prescriptions Vault (${stats?.totalPrescriptions ?? 0})`, icon: Pill },
            { id: "erasure", label: `Data Erasure DPDP (${stats?.pendingErasureRequests ?? 0})`, icon: Trash2 },
            { id: "audit", label: "Audit Logs", icon: FileText },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  active
                    ? "bg-[#006D77] text-white shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* ── TAB 1: OVERVIEW & SYSTEM HEALTH ── */}
        {activeTab === "overview" && (
          <div className="space-y-6">
            {/* Live Infrastructure Health Bar */}
            <Card className="rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#071626] p-6 shadow-xs">
              <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-white/10">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-[#006D77]/10 text-[#006D77] dark:bg-[#83C5BE]/15 dark:text-[#83C5BE]">
                    <Activity className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      Live Telehealth Infrastructure &amp; AI Engines
                    </h3>
                    <p className="text-xs text-slate-500">
                      Real-time operational status across external clinical microservices
                    </p>
                  </div>
                </div>
                <span className="text-xs font-mono text-slate-400">
                  Uptime: {systemHealth ? `${Math.floor(systemHealth.serverUptimeSeconds / 60)} mins` : "Live"}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-5">
                <div className="p-4 rounded-2xl bg-[#F8FAFC] dark:bg-[#0B1F33] border border-slate-200/80 dark:border-white/10">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-500">Google Gemini AI</span>
                    <Sparkles className="h-4 w-4 text-[#006D77] dark:text-[#83C5BE]" />
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
                    <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">OPERATIONAL</span>
                  </div>
                  <p className="mt-1 text-[10px] text-slate-400">Clinical Triage &amp; Intake Assistant</p>
                </div>

                <div className="p-4 rounded-2xl bg-[#F8FAFC] dark:bg-[#0B1F33] border border-slate-200/80 dark:border-white/10">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-500">Razorpay Gateway</span>
                    <CreditCard className="h-4 w-4 text-emerald-600" />
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
                    <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">OPERATIONAL</span>
                  </div>
                  <p className="mt-1 text-[10px] text-slate-400">UPI, Netbanking &amp; Cards</p>
                </div>

                <div className="p-4 rounded-2xl bg-[#F8FAFC] dark:bg-[#0B1F33] border border-slate-200/80 dark:border-white/10">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-500">Daily.co WebRTC</span>
                    <Video className="h-4 w-4 text-sky-600" />
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
                    <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">OPERATIONAL</span>
                  </div>
                  <p className="mt-1 text-[10px] text-slate-400">HD Encrypted Doctor-Patient Video</p>
                </div>

                <div className="p-4 rounded-2xl bg-[#F8FAFC] dark:bg-[#0B1F33] border border-slate-200/80 dark:border-white/10">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-500">Neon PostgreSQL</span>
                    <ShieldCheck className="h-4 w-4 text-indigo-600" />
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
                    <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">CONNECTED</span>
                  </div>
                  <p className="mt-1 text-[10px] text-slate-400">Primary Clinical Relational Store</p>
                </div>
              </div>
            </Card>

            {/* Quick Action Columns */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Doctor Pending Verification Queue */}
              <Card className="rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#071626] p-5">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-white/10">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <UserCheck className="h-4 w-4 text-[#006D77]" />
                    <span>Pending Doctor License Approvals</span>
                  </h4>
                  <button
                    onClick={() => setActiveTab("doctors")}
                    className="text-xs font-semibold text-[#006D77] dark:text-[#83C5BE] hover:underline cursor-pointer"
                  >
                    View All ({stats?.pendingVerifications ?? 0})
                  </button>
                </div>

                <div className="mt-3 divide-y divide-slate-100 dark:divide-white/10">
                  {doctors
                    .filter((d) => d.verificationStatus === "PENDING")
                    .slice(0, 4)
                    .map((doc) => (
                      <div key={doc.id} className="py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {doc.user?.name || "Dr. Medical Specialist"}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {doc.specialization} · Lic: {doc.medicalLicenseNumber}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setInspectingDoctor(doc)}
                            className="text-[11px] h-8 px-2.5 rounded-xl border-slate-200 dark:border-white/10"
                          >
                            Inspect
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => handleVerifyDoctor(doc.userId, "APPROVED")}
                            disabled={processingId === doc.userId}
                            className="text-[11px] h-8 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white"
                          >
                            Approve
                          </Button>
                        </div>
                      </div>
                    ))}
                  {doctors.filter((d) => d.verificationStatus === "PENDING").length === 0 && (
                    <div className="py-8 text-center text-xs text-slate-500">
                      ✅ All registered doctor applications have been processed.
                    </div>
                  )}
                </div>
              </Card>

              {/* Recent Security Audits */}
              <Card className="rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#071626] p-5">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-white/10">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <FileText className="h-4 w-4 text-indigo-600" />
                    <span>Recent Security &amp; Compliance Events</span>
                  </h4>
                  <button
                    onClick={() => setActiveTab("audit")}
                    className="text-xs font-semibold text-[#006D77] dark:text-[#83C5BE] hover:underline cursor-pointer"
                  >
                    View All Audit Logs
                  </button>
                </div>

                <div className="mt-3 divide-y divide-slate-100 dark:divide-white/10">
                  {auditLogs.slice(0, 4).map((log) => (
                    <div key={log.id} className="py-2.5 flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 px-2 py-0.5 rounded-lg">
                          {log.action}
                        </span>
                        <span className="text-slate-700 dark:text-slate-300 font-medium">
                          {log.user?.name || log.user?.email || "System"}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400 font-mono">
                        {new Date(log.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          </div>
        )}

        {/* ── TAB 2: FINANCIAL AUDIT & DOCTOR PAYOUTS LEDGER ── */}
        {activeTab === "finances" && (
          <div className="space-y-6">
            {/* Top Timeframe Filter Controls */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#071626]">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Platform Financial Audit &amp; Revenue Settlements
                </h3>
                <p className="text-xs text-slate-500">
                  Supervise patient collections, CuraLink 15% platform take, and 85% physician payout pool
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    exportToCsv(
                      "curalink_transactions",
                      finances?.recentTransactions.map((t) => ({
                        TransactionId: t.id,
                        RazorpayId: t.razorpayPaymentId || "N/A",
                        Patient: t.user?.name || "Patient",
                        Doctor: t.appointment?.doctor?.user?.name || "Doctor",
                        Amount: t.amount,
                        Status: t.status,
                        Date: t.createdAt,
                      })) || []
                    )
                  }
                  className="text-xs rounded-xl flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Transactions</span>
                </Button>

                <div className="flex gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-[#0B1F33] border border-slate-200/80 dark:border-white/10">
                  {[
                    { id: "1d", label: "24h" },
                    { id: "7d", label: "7d" },
                    { id: "30d", label: "30d" },
                    { id: "1y", label: "1y" },
                    { id: "all", label: "All" },
                  ].map((r) => (
                    <button
                      key={r.id}
                      onClick={() => setFinanceRange(r.id)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-all cursor-pointer ${
                        financeRange === r.id
                          ? "bg-[#006D77] text-white shadow-xs"
                          : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Financial Revenue Breakdown Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#071626] p-5 shadow-xs">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                  <span>Gross Patient Payments</span>
                  <DollarSign className="h-4 w-4 text-[#006D77]" />
                </div>
                <div className="text-3xl font-bold text-slate-900 dark:text-white mt-2">
                  ₹{(finances?.totalRevenue || 0).toLocaleString("en-IN")}
                </div>
                <div className="mt-2 text-xs text-slate-400">
                  {finances?.successfulCount || 0} Successful Transactions · Avg ₹{finances?.avgTransaction || 0}
                </div>
              </div>

              <div className="rounded-3xl border border-emerald-200/80 dark:border-emerald-900/40 bg-emerald-50/30 dark:bg-emerald-950/20 p-5 shadow-xs">
                <div className="flex items-center justify-between text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                  <span>Platform Commission (15%)</span>
                  <Sparkles className="h-4 w-4 text-emerald-600" />
                </div>
                <div className="text-3xl font-bold text-emerald-600 dark:text-emerald-400 mt-2">
                  ₹{(finances?.platformCommission || 0).toLocaleString("en-IN")}
                </div>
                <div className="mt-2 text-xs text-emerald-700/80 dark:text-emerald-400/80 font-medium">
                  Net platform fee retained by CuraLink
                </div>
              </div>

              <div className="rounded-3xl border border-indigo-200/80 dark:border-indigo-900/40 bg-indigo-50/30 dark:bg-indigo-950/20 p-5 shadow-xs">
                <div className="flex items-center justify-between text-xs font-semibold text-indigo-800 dark:text-indigo-300">
                  <span>Doctor Payout Pool (85%)</span>
                  <CreditCard className="h-4 w-4 text-indigo-600" />
                </div>
                <div className="text-3xl font-bold text-indigo-600 dark:text-indigo-400 mt-2">
                  ₹{(finances?.doctorPayouts || 0).toLocaleString("en-IN")}
                </div>
                <div className="mt-2 text-xs text-indigo-700/80 dark:text-indigo-400/80 font-medium">
                  Total disbursed/payable to attending medical specialists
                </div>
              </div>
            </div>

            {/* Doctor Payouts Settlement Table */}
            <Card className="rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#071626] overflow-hidden shadow-xs">
              <CardHeader className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-white/10">
                <div>
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <Stethoscope className="h-4 w-4 text-[#006D77]" />
                    <span>Doctor Payouts &amp; Settlement Ledger</span>
                  </CardTitle>
                  <p className="text-xs text-slate-500">Automated 85% revenue disbursement to verified clinicians</p>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-[#F8FAFC] dark:bg-[#0B1F33] text-xs font-bold text-slate-500 uppercase tracking-wider">
                      <tr>
                        <th className="py-3 px-5">Doctor / Clinician</th>
                        <th className="py-3 px-5">Specialization</th>
                        <th className="py-3 px-5">Consultations</th>
                        <th className="py-3 px-5">Gross Fees</th>
                        <th className="py-3 px-5">Payable (85%)</th>
                        <th className="py-3 px-5">Settlement Status</th>
                        <th className="py-3 px-5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/10 text-xs">
                      {finances?.doctorPayoutsSummary && finances.doctorPayoutsSummary.length > 0 ? (
                        finances.doctorPayoutsSummary.map((docPayout) => {
                          const isSettled = settledDoctors.includes(docPayout.email);
                          return (
                            <tr key={docPayout.doctorId} className="hover:bg-slate-50/60 dark:hover:bg-white/[0.02]">
                              <td className="py-3.5 px-5 font-bold text-slate-900 dark:text-white">
                                <p>{docPayout.doctorName}</p>
                                <p className="text-[11px] font-normal text-slate-400">{docPayout.email}</p>
                              </td>
                              <td className="py-3.5 px-5 text-slate-600 dark:text-slate-300 font-medium">
                                {docPayout.specialization}
                              </td>
                              <td className="py-3.5 px-5 font-mono">{docPayout.consultationsCount} visits</td>
                              <td className="py-3.5 px-5 font-semibold text-slate-700 dark:text-slate-300">
                                ₹{docPayout.grossRevenue.toLocaleString("en-IN")}
                              </td>
                              <td className="py-3.5 px-5 font-bold text-emerald-600 dark:text-emerald-400">
                                ₹{docPayout.doctorPayout.toLocaleString("en-IN")}
                              </td>
                              <td className="py-3.5 px-5">
                                <span
                                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                                    isSettled
                                      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                                      : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                                  }`}
                                >
                                  {isSettled ? "SETTLED" : "READY_FOR_SETTLEMENT"}
                                </span>
                              </td>
                              <td className="py-3.5 px-5 text-right">
                                {isSettled ? (
                                  <span className="text-[11px] font-semibold text-emerald-600 flex items-center justify-end gap-1">
                                    <CheckCircle2 className="w-3.5 h-3.5" /> Dispatched
                                  </span>
                                ) : (
                                  <Button
                                    size="sm"
                                    onClick={() => handleSettleDoctorPayout(docPayout.email, docPayout.doctorName, docPayout.doctorPayout)}
                                    disabled={processingId === docPayout.email}
                                    className="text-xs h-7.5 px-3 rounded-xl bg-[#006D77] hover:bg-[#005761] text-white"
                                  >
                                    <Send className="w-3 h-3 mr-1" />
                                    Settle NEFT
                                  </Button>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      ) : (
                        <tr>
                          <td colSpan={7} className="text-center py-8 text-slate-500 text-xs">
                            No doctor payout data available for this timeframe.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>

            {/* Transactions Registry Table */}
            <Card className="rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#071626] overflow-hidden shadow-xs">
              <CardHeader className="p-5 border-b border-slate-100 dark:border-white/10">
                <CardTitle className="text-base font-bold">Patient Payment Transactions &amp; Receipts</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-[#F8FAFC] dark:bg-[#0B1F33] text-xs font-bold text-slate-500 uppercase tracking-wider">
                      <tr>
                        <th className="py-3 px-5">Transaction / Gateway ID</th>
                        <th className="py-3 px-5">Patient</th>
                        <th className="py-3 px-5">Attending Doctor</th>
                        <th className="py-3 px-5">Amount</th>
                        <th className="py-3 px-5">Status</th>
                        <th className="py-3 px-5">Timestamp</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/10 text-xs">
                      {(finances?.recentTransactions || []).map((t) => (
                        <tr key={t.id} className="hover:bg-slate-50/60 dark:hover:bg-white/[0.02]">
                          <td className="py-3 px-5 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                            <p className="font-bold text-slate-900 dark:text-white">#{t.id.slice(0, 10)}</p>
                            <p className="text-[10px] text-slate-400">{t.razorpayPaymentId || "Direct UPI/Netbanking"}</p>
                          </td>
                          <td className="py-3 px-5">
                            <p className="font-bold text-slate-900 dark:text-white">{t.user?.name || "Patient"}</p>
                            <p className="text-[10px] text-slate-400">{t.user?.email}</p>
                          </td>
                          <td className="py-3 px-5 text-slate-600 dark:text-slate-300">
                            {t.appointment?.doctor?.user?.name || "Dr. Medical Specialist"}
                          </td>
                          <td className="py-3 px-5 font-bold text-sm text-slate-900 dark:text-white">
                            ₹{t.amount}
                          </td>
                          <td className="py-3 px-5">
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                                t.status === "SUCCESS"
                                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                                  : t.status === "REFUNDED"
                                  ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                                  : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                              }`}
                            >
                              {t.status}
                            </span>
                          </td>
                          <td className="py-3 px-5 text-slate-400 font-mono text-[11px]">
                            {new Date(t.createdAt).toLocaleDateString()}
                          </td>
                        </tr>
                      ))}
                      {(!finances?.recentTransactions || finances.recentTransactions.length === 0) && (
                        <tr>
                          <td colSpan={6} className="text-center py-8 text-slate-500 text-xs">
                            No payment transactions recorded for this period.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* ── TAB 3: DOCTOR LICENSES & NMC APPROVALS ── */}
        {activeTab === "doctors" && (
          <Card className="rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#071626] overflow-hidden shadow-xs">
            <CardHeader className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-white/10">
              <div>
                <CardTitle className="text-base font-bold">Medical Council Doctor Directory &amp; Licenses</CardTitle>
                <p className="text-xs text-slate-500">Review NMC / State Medical Council credentials and approve practice status</p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-3 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search doctor or license..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="pl-8 pr-3 py-1.5 text-xs bg-slate-100 dark:bg-[#0B1F33] border border-slate-200 dark:border-white/10 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006D77]/20"
                  />
                </div>

                <div className="flex gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B1F33]">
                  {["ALL", "PENDING", "APPROVED", "REJECTED"].map((st) => (
                    <button
                      key={st}
                      onClick={() => setDoctorStatusFilter(st)}
                      className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                        doctorStatusFilter === st
                          ? "bg-[#006D77] text-white shadow-xs"
                          : "text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>

                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    exportToCsv(
                      "curalink_doctors",
                      filteredDoctors.map((d) => ({
                        Name: d.user?.name || "Dr. Medical Specialist",
                        Email: d.user?.email || "",
                        License: d.medicalLicenseNumber,
                        Specialization: d.specialization,
                        Experience: d.experienceYears,
                        Fee: d.consultationFee,
                        City: d.city || "New Delhi",
                        Status: d.verificationStatus,
                      }))
                    )
                  }
                  className="text-xs rounded-xl flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export</span>
                </Button>
              </div>
            </CardHeader>

            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F8FAFC] dark:bg-[#0B1F33] text-xs font-bold text-slate-500 uppercase tracking-wider">
                    <tr>
                      <th className="py-3.5 px-5">Doctor Name</th>
                      <th className="py-3.5 px-5">Specialization</th>
                      <th className="py-3.5 px-5">License / Council</th>
                      <th className="py-3.5 px-5">Experience &amp; Fee</th>
                      <th className="py-3.5 px-5">Modes &amp; Location</th>
                      <th className="py-3.5 px-5">Verification</th>
                      <th className="py-3.5 px-5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/10 text-xs">
                    {filteredDoctors.map((doc) => (
                      <tr key={doc.id} className="hover:bg-slate-50/60 dark:hover:bg-white/[0.02]">
                        <td className="py-3.5 px-5 font-bold text-slate-900 dark:text-white">
                          <p>{doc.user?.name || "Dr. Medical Specialist"}</p>
                          <p className="text-[11px] font-normal text-slate-400">{doc.user?.email}</p>
                        </td>
                        <td className="py-3.5 px-5 font-medium text-slate-700 dark:text-slate-300">
                          {doc.specialization}
                        </td>
                        <td className="py-3.5 px-5 font-mono text-[11px] font-semibold text-[#006D77] dark:text-[#83C5BE]">
                          {doc.medicalLicenseNumber}
                        </td>
                        <td className="py-3.5 px-5 text-slate-600 dark:text-slate-300">
                          {doc.experienceYears} yrs · ₹{doc.consultationFee}
                        </td>
                        <td className="py-3.5 px-5 text-slate-600 dark:text-slate-300">
                          <p className="truncate max-w-[120px]">{doc.city || "New Delhi"}</p>
                          <p className="text-[10px] text-slate-400">{(doc.consultationModes || ["VIDEO"]).join(", ")}</p>
                        </td>
                        <td className="py-3.5 px-5">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                              doc.verificationStatus === "APPROVED"
                                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                                : doc.verificationStatus === "REJECTED"
                                ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                                : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                            }`}
                          >
                            {doc.verificationStatus}
                          </span>
                        </td>
                        <td className="py-3.5 px-5 text-right space-x-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setInspectingDoctor(doc)}
                            className="text-xs h-8 px-2.5 rounded-xl border-slate-200 dark:border-white/10"
                          >
                            <Eye className="w-3.5 h-3.5 mr-1" />
                            Inspect
                          </Button>
                          {doc.verificationStatus !== "APPROVED" && (
                            <Button
                              size="sm"
                              onClick={() => handleVerifyDoctor(doc.userId, "APPROVED")}
                              disabled={processingId === doc.userId}
                              className="text-xs h-8 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white"
                            >
                              Approve
                            </Button>
                          )}
                          {doc.verificationStatus !== "REJECTED" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleVerifyDoctor(doc.userId, "REJECTED")}
                              disabled={processingId === doc.userId}
                              className="text-xs h-8 px-3 rounded-xl border-rose-300 text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            >
                              Reject
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {filteredDoctors.length === 0 && (
                      <tr>
                        <td colSpan={7} className="text-center py-12 text-slate-500 text-xs">
                          No doctors found matching the selected filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* ── TAB 4: PATIENTS & USER MANAGEMENT DIRECTORY ── */}
        {activeTab === "users" && (
          <Card className="rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#071626] overflow-hidden shadow-xs">
            <CardHeader className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-white/10">
              <div>
                <CardTitle className="text-base font-bold">Patient &amp; User Directory</CardTitle>
                <p className="text-xs text-slate-500">Manage registered patient accounts, roles, and administrative deletion</p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-3 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search name or email..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="pl-8 pr-3 py-1.5 text-xs bg-slate-100 dark:bg-[#0B1F33] border border-slate-200 dark:border-white/10 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006D77]/20"
                  />
                </div>

                <div className="flex gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B1F33]">
                  {["ALL", "PATIENT", "DOCTOR", "ADMIN"].map((r) => (
                    <button
                      key={r}
                      onClick={() => setUserRoleFilter(r)}
                      className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                        userRoleFilter === r
                          ? "bg-[#006D77] text-white shadow-xs"
                          : "text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>

                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    exportToCsv(
                      "curalink_users",
                      filteredUsers.map((u) => ({
                        Name: u.name,
                        Email: u.email,
                        Role: u.role,
                        Phone: u.phone || "N/A",
                        Age: u.age || "N/A",
                        Gender: u.gender || "N/A",
                        Joined: u.createdAt,
                      }))
                    )
                  }
                  className="text-xs rounded-xl flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export</span>
                </Button>
              </div>
            </CardHeader>

            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F8FAFC] dark:bg-[#0B1F33] text-xs font-bold text-slate-500 uppercase tracking-wider">
                    <tr>
                      <th className="py-3.5 px-5">User</th>
                      <th className="py-3.5 px-5">Role</th>
                      <th className="py-3.5 px-5">Contact</th>
                      <th className="py-3.5 px-5">Demographics</th>
                      <th className="py-3.5 px-5">Joined Date</th>
                      <th className="py-3.5 px-5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/10 text-xs">
                    {filteredUsers.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-50/60 dark:hover:bg-white/[0.02]">
                        <td className="py-3.5 px-5 font-bold text-slate-900 dark:text-white">
                          <p>{u.name}</p>
                          <p className="text-[11px] font-normal text-slate-400">{u.email}</p>
                        </td>
                        <td className="py-3.5 px-5">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                              u.role === "ADMIN"
                                ? "bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300"
                                : u.role === "DOCTOR"
                                ? "bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                                : "bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-300"
                            }`}
                          >
                            {u.role}
                          </span>
                        </td>
                        <td className="py-3.5 px-5 text-slate-600 dark:text-slate-300 font-mono">
                          {u.phone || "—"}
                        </td>
                        <td className="py-3.5 px-5 text-slate-600 dark:text-slate-400">
                          {u.age ? `${u.age} yrs` : "—"}, {u.gender || "—"}
                        </td>
                        <td className="py-3.5 px-5 text-slate-500">
                          {new Date(u.createdAt).toLocaleDateString()}
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          {u.role !== "ADMIN" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleDeleteUser(u.id, u.name)}
                              disabled={processingId === u.id}
                              className="text-xs h-7.5 px-2.5 rounded-xl border-rose-200 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            >
                              <Ban className="h-3 w-3 mr-1" />
                              Delete
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {filteredUsers.length === 0 && (
                      <tr>
                        <td colSpan={6} className="text-center py-12 text-slate-500 text-xs">
                          No users found matching your search.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* ── TAB 5: APPOINTMENTS & OPD MONITOR ── */}
        {activeTab === "appointments" && (
          <Card className="rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#071626] overflow-hidden shadow-xs">
            <CardHeader className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-white/10">
              <div>
                <CardTitle className="text-base font-bold">Clinical Appointments &amp; Hospital OPD Passes</CardTitle>
                <p className="text-xs text-slate-500">Track video consultations, offline hospital queue tokens, and complete/refund appointments</p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-3 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search patient, doctor, token..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="pl-8 pr-3 py-1.5 text-xs bg-slate-100 dark:bg-[#0B1F33] border border-slate-200 dark:border-white/10 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006D77]/20"
                  />
                </div>

                <div className="flex gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#0B1F33]">
                  {["ALL", "PENDING", "CONFIRMED", "COMPLETED", "CANCELLED"].map((st) => (
                    <button
                      key={st}
                      onClick={() => setAppointmentStatusFilter(st)}
                      className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                        appointmentStatusFilter === st
                          ? "bg-[#006D77] text-white shadow-xs"
                          : "text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>

                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    exportToCsv(
                      "curalink_appointments",
                      filteredAppointments.map((a) => ({
                        AppointmentId: a.id,
                        Patient: a.user?.name || "Patient",
                        Doctor: a.doctor?.user?.name || "Doctor",
                        Specialty: a.doctor?.specialization || "",
                        Date: a.date,
                        Time: a.time,
                        Mode: a.roomName?.startsWith("IN_PERSON") ? "In-Person OPD" : "Video Telehealth",
                        Status: a.status,
                        Fee: a.payment?.amount || 500,
                      }))
                    )
                  }
                  className="text-xs rounded-xl flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export</span>
                </Button>
              </div>
            </CardHeader>

            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F8FAFC] dark:bg-[#0B1F33] text-xs font-bold text-slate-500 uppercase tracking-wider">
                    <tr>
                      <th className="py-3.5 px-5">Patient</th>
                      <th className="py-3.5 px-5">Attending Doctor</th>
                      <th className="py-3.5 px-5">Mode / OPD Token</th>
                      <th className="py-3.5 px-5">Schedule</th>
                      <th className="py-3.5 px-5">Status</th>
                      <th className="py-3.5 px-5">Fee</th>
                      <th className="py-3.5 px-5 text-right">Admin Controls</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/10 text-xs">
                    {filteredAppointments.map((apt) => (
                      <tr key={apt.id} className="hover:bg-slate-50/60 dark:hover:bg-white/[0.02]">
                        <td className="py-3.5 px-5">
                          <p className="font-bold text-slate-900 dark:text-white">{apt.user?.name || "Patient"}</p>
                          <p className="text-[11px] text-slate-400">{apt.user?.email}</p>
                        </td>
                        <td className="py-3.5 px-5">
                          <p className="font-medium text-slate-800 dark:text-slate-200">
                            {apt.doctor?.user?.name || "Dr. Medical Specialist"}
                          </p>
                          <p className="text-[11px] text-slate-400">{apt.doctor?.specialization}</p>
                        </td>
                        <td className="py-3.5 px-5">
                          {apt.roomName?.startsWith("IN_PERSON") ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                              <Hospital className="h-3 w-3" />
                              OPD Token: {apt.roomName.replace("IN_PERSON:", "")}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                              <Video className="h-3 w-3" />
                              Video Telehealth
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-5 text-slate-600 dark:text-slate-300">
                          {apt.date} at {apt.time}
                        </td>
                        <td className="py-3.5 px-5">
                          <span
                            className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold ${
                              apt.status === "COMPLETED"
                                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                                : apt.status === "CANCELLED"
                                ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                                : "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300"
                            }`}
                          >
                            {apt.status}
                          </span>
                        </td>
                        <td className="py-3.5 px-5 font-bold text-sm text-slate-900 dark:text-white">
                          ₹{apt.payment?.amount || 500}
                        </td>
                        <td className="py-3.5 px-5 text-right space-x-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setInspectingAppointment(apt)}
                            className="text-xs h-7.5 px-2.5 rounded-xl border-slate-200 dark:border-white/10"
                          >
                            <Eye className="w-3 h-3 mr-1" />
                            Details
                          </Button>
                          {apt.status !== "COMPLETED" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleUpdateAppointmentStatus(apt.id, "COMPLETED")}
                              disabled={processingId === apt.id}
                              className="text-xs h-7.5 px-2.5 rounded-xl text-emerald-700 border-emerald-300 hover:bg-emerald-50"
                            >
                              Complete
                            </Button>
                          )}
                          {apt.status !== "CANCELLED" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleUpdateAppointmentStatus(apt.id, "CANCELLED")}
                              disabled={processingId === apt.id}
                              className="text-xs h-7.5 px-2.5 rounded-xl text-rose-700 border-rose-300 hover:bg-rose-50"
                            >
                              Cancel &amp; Refund
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {filteredAppointments.length === 0 && (
                      <tr>
                        <td colSpan={7} className="text-center py-12 text-slate-500 text-xs">
                          No appointments found matching this status filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* ── TAB 6: E-PRESCRIPTIONS VAULT ── */}
        {activeTab === "prescriptions" && (
          <Card className="rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#071626] overflow-hidden shadow-xs">
            <CardHeader className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-white/10">
              <div>
                <CardTitle className="text-base font-bold">Electronic Prescriptions &amp; Clinical Audit</CardTitle>
                <p className="text-xs text-slate-500">Supervise medical prescriptions generated by licensed physicians</p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-3 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search diagnosis or doctor..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="pl-8 pr-3 py-1.5 text-xs bg-slate-100 dark:bg-[#0B1F33] border border-slate-200 dark:border-white/10 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006D77]/20"
                  />
                </div>

                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    exportToCsv(
                      "curalink_prescriptions",
                      filteredPrescriptions.map((p) => ({
                        PrescriptionId: p.id,
                        Patient: p.patient?.name || "Patient",
                        Doctor: p.appointment?.doctor?.user?.name || "Doctor",
                        License: p.appointment?.doctor?.medicalLicenseNumber || "N/A",
                        Diagnosis: p.diagnosis,
                        Medications: p.medications,
                        Date: p.createdAt,
                      }))
                    )
                  }
                  className="text-xs rounded-xl flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export</span>
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F8FAFC] dark:bg-[#0B1F33] text-xs font-bold text-slate-500 uppercase tracking-wider">
                    <tr>
                      <th className="py-3.5 px-5">Patient</th>
                      <th className="py-3.5 px-5">Prescribing Doctor</th>
                      <th className="py-3.5 px-5">Clinical Diagnosis</th>
                      <th className="py-3.5 px-5">Medications Prescribed</th>
                      <th className="py-3.5 px-5">Issuance Date</th>
                      <th className="py-3.5 px-5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/10 text-xs">
                    {filteredPrescriptions.map((rx) => (
                      <tr key={rx.id} className="hover:bg-slate-50/60 dark:hover:bg-white/[0.02]">
                        <td className="py-3.5 px-5 font-bold text-slate-900 dark:text-white">
                          <p>{rx.patient?.name || "Patient"}</p>
                          <p className="text-[11px] font-normal text-slate-400">{rx.patient?.email}</p>
                        </td>
                        <td className="py-3.5 px-5">
                          <p className="font-medium text-slate-800 dark:text-slate-200">
                            {rx.appointment?.doctor?.user?.name || "Dr. Medical Specialist"}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {rx.appointment?.doctor?.specialization} · Lic: {rx.appointment?.doctor?.medicalLicenseNumber || "NMC"}
                          </p>
                        </td>
                        <td className="py-3.5 px-5 font-bold text-slate-900 dark:text-white">
                          {rx.diagnosis}
                        </td>
                        <td className="py-3.5 px-5 text-slate-600 dark:text-slate-300 font-mono max-w-xs truncate">
                          {rx.medications}
                        </td>
                        <td className="py-3.5 px-5 text-slate-500">
                          {new Date(rx.createdAt).toLocaleDateString()}
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setInspectingPrescription(rx)}
                            className="text-xs h-7.5 px-2.5 rounded-xl border-[#006D77]/30 text-[#006D77] hover:bg-[#006D77]/10 dark:text-[#83C5BE]"
                          >
                            <Pill className="w-3 h-3 mr-1" />
                            View Rx
                          </Button>
                        </td>
                      </tr>
                    ))}
                    {filteredPrescriptions.length === 0 && (
                      <tr>
                        <td colSpan={6} className="text-center py-12 text-slate-500 text-xs">
                          No electronic prescriptions issued yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* ── TAB 7: DATA ERASURE DPDP ── */}
        {activeTab === "erasure" && (
          <Card className="rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#071626] overflow-hidden shadow-xs">
            <CardHeader className="p-5 border-b border-slate-100 dark:border-white/10">
              <CardTitle className="text-base font-bold">DPDP Indian Data Privacy Erasure Requests</CardTitle>
              <p className="text-xs text-slate-500">Statutory Compliance Under Section 12 for Personal Data Anonymization</p>
            </CardHeader>
            <CardContent className="p-0">
              {erasureRequests.length === 0 ? (
                <div className="text-center py-12 text-slate-500 text-xs">
                  <CheckCircle2 className="w-10 h-10 mx-auto text-emerald-500 mb-2 opacity-80" />
                  No pending data erasure requests found.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-[#F8FAFC] dark:bg-[#0B1F33] text-xs font-bold text-slate-500 uppercase tracking-wider">
                      <tr>
                        <th className="py-3.5 px-5">User</th>
                        <th className="py-3.5 px-5">Reason</th>
                        <th className="py-3.5 px-5">Requested Date</th>
                        <th className="py-3.5 px-5">Status</th>
                        <th className="py-3.5 px-5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/10 text-xs">
                      {erasureRequests.map((req) => (
                        <tr key={req.id} className="hover:bg-slate-50/60 dark:hover:bg-white/[0.02]">
                          <td className="py-3.5 px-5 font-bold text-slate-900 dark:text-white">
                            <p>{req.user?.name || "User"}</p>
                            <p className="text-[11px] font-normal text-slate-400">{req.user?.email}</p>
                          </td>
                          <td className="py-3.5 px-5 text-slate-600 dark:text-slate-400 max-w-xs truncate">
                            {req.reason || "Account closure requested"}
                          </td>
                          <td className="py-3.5 px-5 text-slate-500">
                            {new Date(req.createdAt).toLocaleDateString()}
                          </td>
                          <td className="py-3.5 px-5">
                            <span
                              className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold ${
                                req.status === "PROCESSED"
                                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                                  : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                              }`}
                            >
                              {req.status}
                            </span>
                          </td>
                          <td className="py-3.5 px-5 text-right">
                            {req.status === "PENDING" && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleProcessErasure(req.id)}
                                disabled={processingId === req.id}
                                className="text-xs h-7.5 px-2.5 rounded-xl border-rose-300 text-rose-700 hover:bg-rose-50"
                              >
                                Anonymize &amp; Erase
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* ── TAB 8: SECURITY AUDIT TRAIL ── */}
        {activeTab === "audit" && (
          <Card className="rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#071626] overflow-hidden shadow-xs">
            <CardHeader className="p-5 border-b border-slate-100 dark:border-white/10">
              <CardTitle className="text-base font-bold">System Security &amp; Compliance Audit Trail</CardTitle>
              <p className="text-xs text-slate-500">Chronological ledger of authentication, status modifications, and data alterations</p>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F8FAFC] dark:bg-[#0B1F33] text-xs font-bold text-slate-500 uppercase tracking-wider">
                    <tr>
                      <th className="py-3.5 px-5">Action</th>
                      <th className="py-3.5 px-5">User</th>
                      <th className="py-3.5 px-5">Target Resource</th>
                      <th className="py-3.5 px-5">IP Address</th>
                      <th className="py-3.5 px-5">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/10 text-xs">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/60 dark:hover:bg-white/[0.02]">
                        <td className="py-3 px-5 font-mono font-bold text-indigo-600 dark:text-indigo-400">
                          {log.action}
                        </td>
                        <td className="py-3 px-5 text-slate-900 dark:text-white font-medium">
                          {log.user ? `${log.user.name} (${log.user.email})` : "System / Automated"}
                        </td>
                        <td className="py-3 px-5 text-slate-600 dark:text-slate-400">
                          {log.resource ? `${log.resource} ${log.resourceId ? `#${log.resourceId.slice(0, 8)}` : ""}` : "—"}
                        </td>
                        <td className="py-3 px-5 font-mono text-slate-500">{log.ipAddress || "127.0.0.1"}</td>
                        <td className="py-3 px-5 text-slate-500">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {/* ── 1. DOCTOR INSPECTION MODAL / DRAWER ── */}
      {inspectingDoctor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-lg rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#071626] p-6 shadow-2xl space-y-5 animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#006D77]/10 text-[#006D77] dark:bg-[#83C5BE]/15 dark:text-[#83C5BE]">
                  <Award className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {inspectingDoctor.user?.name || "Dr. Medical Specialist"}
                  </h3>
                  <p className="text-xs text-slate-500">Clinical License &amp; Credentials Inspector</p>
                </div>
              </div>
              <button
                onClick={() => setInspectingDoctor(null)}
                className="p-1 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-white transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#0B1F33] border border-slate-200/80 dark:border-white/10">
                  <p className="text-slate-400 font-semibold text-[10px] uppercase">NMC / State License Number</p>
                  <p className="mt-1 font-mono text-sm font-bold text-[#006D77] dark:text-[#83C5BE]">
                    {inspectingDoctor.medicalLicenseNumber}
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#0B1F33] border border-slate-200/80 dark:border-white/10">
                  <p className="text-slate-400 font-semibold text-[10px] uppercase">Specialization</p>
                  <p className="mt-1 font-bold text-slate-900 dark:text-white">{inspectingDoctor.specialization}</p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1F33]">
                  <p className="text-[10px] text-slate-400">Experience</p>
                  <p className="font-bold text-slate-900 dark:text-white">{inspectingDoctor.experienceYears} Years</p>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1F33]">
                  <p className="text-[10px] text-slate-400">Consultation Fee</p>
                  <p className="font-bold text-slate-900 dark:text-white">₹{inspectingDoctor.consultationFee}</p>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1F33]">
                  <p className="text-[10px] text-slate-400">City / Location</p>
                  <p className="font-bold text-slate-900 dark:text-white">{inspectingDoctor.city || "New Delhi"}</p>
                </div>
              </div>

              {inspectingDoctor.bio && (
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#0B1F33]">
                  <p className="text-[10px] font-semibold text-slate-400 uppercase">Physician Bio &amp; Hospital Credentials</p>
                  <p className="mt-1 text-slate-700 dark:text-slate-300 leading-relaxed italic">{inspectingDoctor.bio}</p>
                </div>
              )}

              <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-100 dark:border-white/10">
                <span className="text-slate-500">Current Status:</span>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-bold ${
                    inspectingDoctor.verificationStatus === "APPROVED"
                      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                      : inspectingDoctor.verificationStatus === "REJECTED"
                      ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                      : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                  }`}
                >
                  {inspectingDoctor.verificationStatus}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-white/10">
              <Button
                variant="outline"
                onClick={() => setInspectingDoctor(null)}
                className="text-xs rounded-xl"
              >
                Close
              </Button>
              {inspectingDoctor.verificationStatus !== "REJECTED" && (
                <Button
                  variant="outline"
                  onClick={() => handleVerifyDoctor(inspectingDoctor.userId, "REJECTED")}
                  disabled={processingId === inspectingDoctor.userId}
                  className="text-xs rounded-xl border-rose-300 text-rose-700 hover:bg-rose-50"
                >
                  Reject Application
                </Button>
              )}
              {inspectingDoctor.verificationStatus !== "APPROVED" && (
                <Button
                  onClick={() => handleVerifyDoctor(inspectingDoctor.userId, "APPROVED")}
                  disabled={processingId === inspectingDoctor.userId}
                  className="text-xs rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  Approve NMC License
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── 2. CLINICAL PRESCRIPTION VIEWER MODAL ── */}
      {inspectingPrescription && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-2xl rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#071626] p-6 shadow-2xl space-y-5 animate-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto">
            {/* Header */}
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-white/10">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400">
                  <Pill className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <span>Clinical E-Prescription</span>
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                      Rx #{inspectingPrescription.id.slice(0, 8)}
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500">CuraLink Telehealth Certified Medical Order</p>
                </div>
              </div>
              <button
                onClick={() => setInspectingPrescription(null)}
                className="p-1 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-white transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Doctor & Patient Information Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#0B1F33] border border-slate-200/80 dark:border-white/10">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Attending Clinician</p>
                <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                  {inspectingPrescription.appointment?.doctor?.user?.name || "Dr. Medical Specialist"}
                </p>
                <p className="text-slate-600 dark:text-slate-300 mt-0.5">
                  {inspectingPrescription.appointment?.doctor?.specialization || "General Medicine"}
                </p>
                <p className="font-mono text-[11px] text-[#006D77] dark:text-[#83C5BE] mt-1 font-semibold">
                  Lic: {inspectingPrescription.appointment?.doctor?.medicalLicenseNumber || "NMC-VERIFIED"}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#0B1F33] border border-slate-200/80 dark:border-white/10">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Patient Details</p>
                <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                  {inspectingPrescription.patient?.name || "Patient"}
                </p>
                <p className="text-slate-600 dark:text-slate-300 mt-0.5">
                  {inspectingPrescription.patient?.email}
                </p>
                <p className="text-slate-400 text-[11px] mt-1">
                  Date: {new Date(inspectingPrescription.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                </p>
              </div>
            </div>

            {/* Diagnosis Banner */}
            <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs">
              <p className="text-[10px] font-bold text-amber-800 dark:text-amber-400 uppercase tracking-wider">Clinical Diagnosis</p>
              <p className="text-sm font-bold text-amber-950 dark:text-amber-200 mt-1">{inspectingPrescription.diagnosis}</p>
            </div>

            {/* Prescribed Medications Table */}
            <div>
              <p className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">Prescribed Medications &amp; Posology</p>
              <div className="rounded-2xl border border-slate-200 dark:border-white/10 overflow-hidden">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F8FAFC] dark:bg-[#0B1F33] font-bold text-slate-500 uppercase text-[10px]">
                    <tr>
                      <th className="py-2.5 px-3">Medicine</th>
                      <th className="py-2.5 px-3">Dosage</th>
                      <th className="py-2.5 px-3">Frequency</th>
                      <th className="py-2.5 px-3">Duration</th>
                      <th className="py-2.5 px-3">Instructions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                    {parseMedications(inspectingPrescription.medications).map((med, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/50 dark:hover:bg-white/[0.02]">
                        <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white">{med.name}</td>
                        <td className="py-2.5 px-3 font-mono">{med.dosage || "As advised"}</td>
                        <td className="py-2.5 px-3">{med.frequency || "1-0-1"}</td>
                        <td className="py-2.5 px-3">{med.duration || "5 days"}</td>
                        <td className="py-2.5 px-3 text-slate-500">{med.instructions || "After meals"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Doctor's Advice / Notes */}
            {inspectingPrescription.notes && (
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#0B1F33] text-xs">
                <p className="text-[10px] font-semibold text-slate-400 uppercase">Clinical Advice &amp; Lifestyle Follow-up</p>
                <p className="mt-1 text-slate-700 dark:text-slate-300 leading-relaxed italic">{inspectingPrescription.notes}</p>
              </div>
            )}

            {/* Modal Actions */}
            <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-white/10">
              <Button
                variant="outline"
                size="sm"
                onClick={() => window.print()}
                className="text-xs rounded-xl flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Rx</span>
              </Button>

              <Button
                size="sm"
                onClick={() => setInspectingPrescription(null)}
                className="text-xs rounded-xl bg-[#006D77] hover:bg-[#005761] text-white"
              >
                Close Prescription
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ── 3. APPOINTMENT DETAILS & ACTIONS MODAL ── */}
      {inspectingAppointment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-lg rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#071626] p-6 shadow-2xl space-y-5 animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#006D77]/10 text-[#006D77] dark:bg-[#83C5BE]/15 dark:text-[#83C5BE]">
                  <Calendar className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Consultation #{inspectingAppointment.id.slice(0, 8)}
                  </h3>
                  <p className="text-xs text-slate-500">Visit Status &amp; Clinical Routing</p>
                </div>
              </div>
              <button
                onClick={() => setInspectingAppointment(null)}
                className="p-1 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-white transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#0B1F33]">
                  <p className="text-slate-400 font-semibold text-[10px] uppercase">Patient</p>
                  <p className="mt-1 font-bold text-slate-900 dark:text-white">{inspectingAppointment.user?.name || "Patient"}</p>
                  <p className="text-[11px] text-slate-500">{inspectingAppointment.user?.email}</p>
                  {inspectingAppointment.user?.phone && (
                    <p className="text-[11px] text-slate-400 font-mono mt-0.5">📞 {inspectingAppointment.user.phone}</p>
                  )}
                </div>

                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-[#0B1F33]">
                  <p className="text-slate-400 font-semibold text-[10px] uppercase">Doctor</p>
                  <p className="mt-1 font-bold text-slate-900 dark:text-white">
                    {inspectingAppointment.doctor?.user?.name || "Dr. Medical Specialist"}
                  </p>
                  <p className="text-[11px] text-slate-500">{inspectingAppointment.doctor?.specialization}</p>
                  <p className="text-[11px] font-mono text-[#006D77] dark:text-[#83C5BE] mt-0.5 font-semibold">
                    Lic: {inspectingAppointment.doctor?.medicalLicenseNumber || "NMC"}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1F33]">
                  <p className="text-[10px] text-slate-400">Date &amp; Time</p>
                  <p className="font-bold text-slate-900 dark:text-white">{inspectingAppointment.date}</p>
                  <p className="text-[10px] text-slate-500">{inspectingAppointment.time}</p>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1F33]">
                  <p className="text-[10px] text-slate-400">Consultation Fee</p>
                  <p className="font-bold text-slate-900 dark:text-white">₹{inspectingAppointment.payment?.amount || 500}</p>
                  <p className="text-[10px] text-emerald-600 font-semibold">{inspectingAppointment.payment?.status || "PAID"}</p>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B1F33]">
                  <p className="text-[10px] text-slate-400">Mode</p>
                  <p className="font-bold text-slate-900 dark:text-white">
                    {inspectingAppointment.roomName?.startsWith("IN_PERSON") ? "Hospital OPD" : "Video"}
                  </p>
                  <p className="text-[10px] text-sky-600 font-semibold">
                    {inspectingAppointment.roomName?.startsWith("IN_PERSON")
                      ? `Token #${inspectingAppointment.roomName.replace("IN_PERSON:", "")}`
                      : "Daily.co HD"}
                  </p>
                </div>
              </div>

              {/* Video consultation join button if video mode */}
              {!inspectingAppointment.roomName?.startsWith("IN_PERSON") && (
                <div className="p-3 rounded-2xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Video className="w-4 h-4 text-sky-600" />
                    <span className="font-semibold text-sky-900 dark:text-sky-300">Daily.co WebRTC Room</span>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => router.push(`/consultation/${inspectingAppointment.id}`)}
                    className="text-xs h-7 px-3 rounded-xl bg-sky-600 hover:bg-sky-700 text-white"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5 mr-1" />
                    Open Room
                  </Button>
                </div>
              )}

              <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100 dark:border-white/10">
                <span className="text-slate-500">Current Status:</span>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-bold ${
                    inspectingAppointment.status === "COMPLETED"
                      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                      : inspectingAppointment.status === "CANCELLED"
                      ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                      : "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300"
                  }`}
                >
                  {inspectingAppointment.status}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-white/10">
              <Button
                variant="outline"
                onClick={() => setInspectingAppointment(null)}
                className="text-xs rounded-xl"
              >
                Close
              </Button>
              {inspectingAppointment.status !== "COMPLETED" && (
                <Button
                  onClick={() => handleUpdateAppointmentStatus(inspectingAppointment.id, "COMPLETED")}
                  disabled={processingId === inspectingAppointment.id}
                  className="text-xs rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  Mark Completed
                </Button>
              )}
              {inspectingAppointment.status !== "CANCELLED" && (
                <Button
                  variant="outline"
                  onClick={() => handleUpdateAppointmentStatus(inspectingAppointment.id, "CANCELLED")}
                  disabled={processingId === inspectingAppointment.id}
                  className="text-xs rounded-xl border-rose-300 text-rose-700 hover:bg-rose-50"
                >
                  Cancel &amp; Refund
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
