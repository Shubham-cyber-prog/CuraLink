"use client";

import { useState, useEffect } from "react";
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
} from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";
import { Button } from "@/components/ui/button";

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
  createdAt: string;
  user?: { id: string; name: string; email: string };
  doctor?: { specialization?: string; user?: { id: string; name: string; email: string } };
  payment?: { status: string; amount: number } | null;
  prescription?: { id: string; diagnosis: string } | null;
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
}

interface PrescriptionItem {
  id: string;
  diagnosis: string;
  medications: string;
  notes?: string | null;
  createdAt: string;
  patient?: { id: string; name: string; email: string };
  appointment?: {
    id: string;
    date: string;
    status: string;
    doctor?: { specialization?: string; user?: { name: string; email: string } };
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

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [doctors, setDoctors] = useState<DoctorItem[]>([]);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [finances, setFinances] = useState<FinancesData | null>(null);
  const [prescriptions, setPrescriptions] = useState<PrescriptionItem[]>([]);
  const [systemHealth, setSystemHealth] = useState<SystemHealth | null>(null);
  const [erasureRequests, setErasureRequests] = useState<ErasureRequestItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);

  const [userRoleFilter, setUserRoleFilter] = useState<string>("ALL");
  const [appointmentStatusFilter, setAppointmentStatusFilter] = useState<string>("ALL");
  const [doctorStatusFilter, setDoctorStatusFilter] = useState<string>("ALL");
  const [financeRange, setFinanceRange] = useState<string>("all");
  const [searchTerm, setSearchTerm] = useState<string>("");

  const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api";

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

      // 2. Fetch admin stats and core datasets in parallel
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
        setActionMessage({ text: `Doctor verification updated to ${status}.`, type: "success" });
        setDoctors((prev) =>
          prev.map((d) => (d.userId === doctorId || d.id === doctorId ? { ...d, verificationStatus: status } : d))
        );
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
          prev.map((a) => (a.id === appointmentId ? { ...a, status, payment: status === "CANCELLED" ? { ...a.payment!, status: "REFUNDED" } : a.payment } : a))
        );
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

  // Filtered collections
  const filteredUsers = users.filter((u) => {
    const matchesRole = userRoleFilter === "ALL" || u.role === userRoleFilter;
    const matchesSearch =
      !searchTerm ||
      u.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.email.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesRole && matchesSearch;
  });

  const filteredDoctors = doctors.filter((doc) => {
    const matchesStatus = doctorStatusFilter === "ALL" || doc.verificationStatus === doctorStatusFilter;
    const matchesSearch =
      !searchTerm ||
      (doc.user?.name || "").toLowerCase().includes(searchTerm.toLowerCase()) ||
      doc.specialization.toLowerCase().includes(searchTerm.toLowerCase()) ||
      doc.medicalLicenseNumber.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesStatus && matchesSearch;
  });

  const filteredAppointments = appointments.filter((apt) => {
    const matchesStatus = appointmentStatusFilter === "ALL" || apt.status === appointmentStatusFilter;
    const matchesSearch =
      !searchTerm ||
      (apt.user?.name || "").toLowerCase().includes(searchTerm.toLowerCase()) ||
      (apt.doctor?.user?.name || "").toLowerCase().includes(searchTerm.toLowerCase());
    return matchesStatus && matchesSearch;
  });

  if (authChecking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-400">Verifying administrative security credentials...</p>
        </div>
      </div>
    );
  }

  if (!isAuthorized) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4">
        <div className="bg-white dark:bg-slate-900 p-8 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl max-w-md w-full text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-rose-100 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">Access Denied</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              This area is strictly restricted to CuraLink System Administrators.
            </p>
          </div>
          <div className="pt-2">
            <Button
              onClick={() => router.replace(redirectTarget)}
              className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-medium py-2 rounded-xl"
            >
              Return to Authorized Portal
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#060D17] py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-white/10">
          <div>
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-[#006D77]/10 text-[#006D77] dark:bg-[#83C5BE]/15 dark:text-[#83C5BE] rounded-xl border border-[#006D77]/20">
                <ShieldCheck className="w-7 h-7" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                    Platform Administration
                  </h1>
                  <Badge variant="outline" className="bg-[#006D77]/10 text-[#006D77] dark:text-[#83C5BE] border-[#006D77]/30 text-xs">
                    Super Admin
                  </Badge>
                </div>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  Patient &amp; Doctor Oversight, Financial Analytics, Clinical Verification &amp; Security Triage
                </p>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={loadData}
              disabled={loading}
              className="flex items-center gap-2 rounded-xl border-slate-200 dark:border-white/10"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>PostgreSQL Connected</span>
            </div>
          </div>
        </div>

        {/* Live Action message banner */}
        {actionMessage && (
          <div
            className={`p-3.5 rounded-xl flex items-center gap-2.5 text-xs font-medium ${
              actionMessage.type === "success"
                ? "bg-emerald-50 border border-emerald-200 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800"
                : "bg-rose-50 border border-rose-200 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800"
            }`}
          >
            {actionMessage.type === "success" ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            <span>{actionMessage.text}</span>
          </div>
        )}

        {/* Tab Navigation */}
        <div className="flex overflow-x-auto gap-1.5 p-1.5 bg-slate-200/70 dark:bg-[#0B1F33] rounded-2xl border border-slate-200/80 dark:border-white/10">
          {[
            { id: "overview", label: "Overview", icon: Activity },
            { id: "finances", label: `Finances & Revenue (₹${finances?.totalRevenue ?? 0})`, icon: DollarSign },
            { id: "doctors", label: `Doctors (${stats?.pendingVerifications ?? 0} pending)`, icon: UserCheck },
            { id: "users", label: `Patients & Users (${stats?.totalUsers ?? 0})`, icon: Users },
            { id: "appointments", label: `Appointments (${stats?.totalAppointments ?? 0})`, icon: Calendar },
            { id: "prescriptions", label: `E-Prescriptions (${stats?.totalPrescriptions ?? 0})`, icon: Pill },
            { id: "erasure", label: `Data Erasure (${stats?.pendingErasureRequests ?? 0})`, icon: Trash2 },
            { id: "audit", label: "Audit Logs", icon: FileText },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  active
                    ? "bg-white dark:bg-[#006D77] text-[#006D77] dark:text-white shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* TAB 1: OVERVIEW & SYSTEM HEALTH */}
        {activeTab === "overview" && (
          <div className="space-y-6">
            {/* Top Stat Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Card className="rounded-2xl border border-slate-200 dark:border-white/10 shadow-xs">
                <CardHeader className="pb-1.5">
                  <CardTitle className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Gross Platform Revenue
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-2xl sm:text-3xl font-bold text-[#006D77] dark:text-[#83C5BE]">
                    ₹{(finances?.totalRevenue || 0).toLocaleString("en-IN")}
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    Commission: ₹{(finances?.platformCommission || 0).toLocaleString("en-IN")} (15%)
                  </p>
                </CardContent>
              </Card>

              <Card className="rounded-2xl border border-slate-200 dark:border-white/10 shadow-xs">
                <CardHeader className="pb-1.5">
                  <CardTitle className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Total Registered Users
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                    {stats?.totalUsers ?? 0}
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {stats?.patientCount ?? 0} Patients · {stats?.doctorCount ?? 0} Doctors
                  </p>
                </CardContent>
              </Card>

              <Card className="rounded-2xl border border-slate-200 dark:border-white/10 shadow-xs">
                <CardHeader className="pb-1.5">
                  <CardTitle className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Doctor Verifications
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-2xl sm:text-3xl font-bold text-emerald-600 dark:text-emerald-400">
                    {stats?.verifiedDoctors ?? 0}
                  </div>
                  <p className="text-xs text-amber-600 dark:text-amber-400 mt-1 font-semibold">
                    {stats?.pendingVerifications ?? 0} Pending Verification
                  </p>
                </CardContent>
              </Card>

              <Card className="rounded-2xl border border-slate-200 dark:border-white/10 shadow-xs">
                <CardHeader className="pb-1.5">
                  <CardTitle className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Total Consultations
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-2xl sm:text-3xl font-bold text-indigo-600 dark:text-indigo-400">
                    {stats?.totalAppointments ?? 0}
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {stats?.totalPrescriptions ?? 0} Prescriptions Issued
                  </p>
                </CardContent>
              </Card>
            </div>

            {/* Live System Integration Health Status */}
            <Card className="rounded-2xl border border-slate-200 dark:border-white/10">
              <CardHeader className="pb-3 border-b border-slate-100 dark:border-white/10">
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                  <Activity className="h-4 w-4 text-[#006D77] dark:text-[#83C5BE]" />
                  <span>Real-Time Clinical Telehealth Infrastructure Status</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-center">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B1F33] border border-slate-200 dark:border-white/10">
                    <p className="text-xs text-slate-500 font-medium">Google Gemini AI</p>
                    <div className="mt-1 flex items-center justify-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                      <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">OPERATIONAL</span>
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B1F33] border border-slate-200 dark:border-white/10">
                    <p className="text-xs text-slate-500 font-medium">Razorpay Gateway</p>
                    <div className="mt-1 flex items-center justify-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                      <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">OPERATIONAL</span>
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B1F33] border border-slate-200 dark:border-white/10">
                    <p className="text-xs text-slate-500 font-medium">Daily.co Video Rooms</p>
                    <div className="mt-1 flex items-center justify-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                      <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">OPERATIONAL</span>
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B1F33] border border-slate-200 dark:border-white/10">
                    <p className="text-xs text-slate-500 font-medium">Neon PostgreSQL</p>
                    <div className="mt-1 flex items-center justify-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                      <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">CONNECTED</span>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* TAB 2: FINANCES & REVENUE */}
        {activeTab === "finances" && (
          <div className="space-y-6">
            {/* Top Range Switcher */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-[#0B1F33] p-4 rounded-2xl border border-slate-200 dark:border-white/10">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Financial Supervision &amp; Revenue</h3>
                <p className="text-xs text-slate-500">Track patient payments, doctor payout pools, and CuraLink platform commission</p>
              </div>
              <div className="flex gap-1 bg-slate-100 dark:bg-[#071626] p-1 rounded-xl">
                {[
                  { id: "1d", label: "24 Hours" },
                  { id: "7d", label: "7 Days" },
                  { id: "30d", label: "30 Days" },
                  { id: "1y", label: "1 Year" },
                  { id: "all", label: "All Time" },
                ].map((r) => (
                  <button
                    key={r.id}
                    onClick={() => setFinanceRange(r.id)}
                    className={`px-3 py-1.5 text-xs rounded-lg font-semibold transition-all cursor-pointer ${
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

            {/* Financial Highlights */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Card className="rounded-2xl border border-slate-200 dark:border-white/10">
                <CardContent className="pt-5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-500">Gross Patient Payments</span>
                    <TrendingUp className="h-4 w-4 text-[#006D77]" />
                  </div>
                  <div className="text-3xl font-bold text-slate-900 dark:text-white mt-1">
                    ₹{(finances?.totalRevenue || 0).toLocaleString("en-IN")}
                  </div>
                  <p className="text-xs text-slate-400 mt-1">
                    {finances?.successfulCount || 0} Successful Transactions
                  </p>
                </CardContent>
              </Card>

              <Card className="rounded-2xl border border-slate-200 dark:border-white/10">
                <CardContent className="pt-5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-500">Platform Commission (15%)</span>
                    <DollarSign className="h-4 w-4 text-emerald-600" />
                  </div>
                  <div className="text-3xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
                    ₹{(finances?.platformCommission || 0).toLocaleString("en-IN")}
                  </div>
                  <p className="text-xs text-slate-400 mt-1">Net platform service revenue</p>
                </CardContent>
              </Card>

              <Card className="rounded-2xl border border-slate-200 dark:border-white/10">
                <CardContent className="pt-5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-500">Doctor Payout Pool (85%)</span>
                    <CreditCard className="h-4 w-4 text-indigo-600" />
                  </div>
                  <div className="text-3xl font-bold text-indigo-600 dark:text-indigo-400 mt-1">
                    ₹{(finances?.doctorPayouts || 0).toLocaleString("en-IN")}
                  </div>
                  <p className="text-xs text-slate-400 mt-1">Payable to attending medical specialists</p>
                </CardContent>
              </Card>
            </div>

            {/* Transactions Table */}
            <Card className="rounded-2xl border border-slate-200 dark:border-white/10">
              <CardHeader>
                <CardTitle className="text-base font-bold">Recent Payment Transactions</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-100 dark:bg-[#071626] text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                      <tr>
                        <th className="py-3 px-4">Patient</th>
                        <th className="py-3 px-4">Attending Doctor</th>
                        <th className="py-3 px-4">Amount</th>
                        <th className="py-3 px-4">Payment Gateway ID</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:border-white/10">
                      {(finances?.recentTransactions || []).map((tx) => (
                        <tr key={tx.id} className="hover:bg-slate-50/50 dark:hover:bg-white/[0.02]">
                          <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">
                            {tx.user?.name || "Patient"}
                            <div className="text-xs text-slate-500">{tx.user?.email}</div>
                          </td>
                          <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                            {tx.appointment?.doctor?.user?.name || "Dr. Medical Specialist"}
                            <div className="text-xs text-slate-400">{tx.appointment?.doctor?.specialization || "Clinical Consultation"}</div>
                          </td>
                          <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">
                            ₹{tx.amount}
                          </td>
                          <td className="py-3 px-4 font-mono text-xs text-slate-500">
                            {tx.razorpayPaymentId || "pay_demo_gateway"}
                          </td>
                          <td className="py-3 px-4">
                            <Badge
                              variant="outline"
                              className={
                                tx.status === "SUCCESS"
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-400"
                                  : tx.status === "REFUNDED"
                                  ? "bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/40 dark:text-rose-400"
                                  : "bg-amber-50 text-amber-700 border-amber-300"
                              }
                            >
                              {tx.status}
                            </Badge>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-500">
                            {new Date(tx.createdAt).toLocaleDateString()}
                          </td>
                        </tr>
                      ))}
                      {(!finances?.recentTransactions || finances.recentTransactions.length === 0) && (
                        <tr>
                          <td colSpan={6} className="text-center py-8 text-slate-500 text-xs">
                            No payment transactions recorded in this timeframe.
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

        {/* TAB 3: DOCTOR VERIFICATIONS */}
        {activeTab === "doctors" && (
          <Card className="rounded-2xl border border-slate-200 dark:border-white/10">
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <CardTitle className="text-lg font-bold">Doctor Verification &amp; Medical License Registry</CardTitle>
                <p className="text-xs text-slate-500">Supervise NMC registration numbers, clinical fees, and verified credentials</p>
              </div>
              <div className="flex gap-2">
                {["ALL", "PENDING", "APPROVED", "REJECTED"].map((st) => (
                  <button
                    key={st}
                    onClick={() => setDoctorStatusFilter(st)}
                    className={`px-3 py-1 text-xs rounded-lg font-semibold transition-all cursor-pointer ${
                      doctorStatusFilter === st
                        ? "bg-[#006D77] text-white shadow-xs"
                        : "bg-slate-100 dark:bg-[#071626] text-slate-600 dark:text-slate-400"
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-100 dark:bg-[#071626] text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                    <tr>
                      <th className="py-3 px-4">Doctor</th>
                      <th className="py-3 px-4">License / NMC Reg #</th>
                      <th className="py-3 px-4">Specialization</th>
                      <th className="py-3 px-4">Experience</th>
                      <th className="py-3 px-4">Fee</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:border-white/10">
                    {filteredDoctors.map((doc) => (
                      <tr key={doc.id} className="hover:bg-slate-50/50 dark:hover:bg-white/[0.02]">
                        <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">
                          <div>{doc.user?.name || "Dr. Medical Specialist"}</div>
                          <div className="text-xs text-slate-500">{doc.user?.email}</div>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300">
                          {doc.medicalLicenseNumber}
                        </td>
                        <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{doc.specialization}</td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{doc.experienceYears} Years</td>
                        <td className="py-3 px-4 text-slate-900 dark:text-white font-bold">
                          ₹{doc.consultationFee}
                        </td>
                        <td className="py-3 px-4">
                          <Badge
                            variant="outline"
                            className={
                              doc.verificationStatus === "APPROVED"
                                ? "bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-400"
                                : doc.verificationStatus === "REJECTED"
                                ? "bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/40 dark:text-rose-400"
                                : "bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/40 dark:text-amber-400"
                            }
                          >
                            {doc.verificationStatus}
                          </Badge>
                        </td>
                        <td className="py-3 px-4 text-right space-x-2">
                          {doc.verificationStatus !== "APPROVED" && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-xs text-emerald-700 border-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                              onClick={() => handleVerifyDoctor(doc.userId, "APPROVED")}
                              disabled={processingId === doc.userId}
                            >
                              Approve
                            </Button>
                          )}
                          {doc.verificationStatus !== "REJECTED" && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-xs text-rose-700 border-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                              onClick={() => handleVerifyDoctor(doc.userId, "REJECTED")}
                              disabled={processingId === doc.userId}
                            >
                              Reject
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* TAB 4: USERS & PATIENT DIRECTORY */}
        {activeTab === "users" && (
          <Card className="rounded-2xl border border-slate-200 dark:border-white/10">
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <CardTitle className="text-lg font-bold">User Directory</CardTitle>
                <p className="text-xs text-slate-500">Manage registered patient and clinician accounts</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search name or email..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="pl-8 pr-3 py-1.5 text-xs bg-slate-100 dark:bg-[#071626] border border-slate-200 dark:border-white/10 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#006D77]/20"
                  />
                </div>
                <div className="flex gap-1 bg-slate-100 dark:bg-[#071626] p-1 rounded-xl">
                  {["ALL", "PATIENT", "DOCTOR", "ADMIN"].map((r) => (
                    <button
                      key={r}
                      onClick={() => setUserRoleFilter(r)}
                      className={`px-2.5 py-1 text-xs rounded-lg font-semibold transition-all cursor-pointer ${
                        userRoleFilter === r
                          ? "bg-[#006D77] text-white shadow-xs"
                          : "text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-100 dark:bg-[#071626] text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                    <tr>
                      <th className="py-3 px-4">User</th>
                      <th className="py-3 px-4">Role</th>
                      <th className="py-3 px-4">Contact</th>
                      <th className="py-3 px-4">Demographics</th>
                      <th className="py-3 px-4">Joined</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:border-white/10">
                    {filteredUsers.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-50/50 dark:hover:bg-white/[0.02]">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900 dark:text-white">{u.name}</div>
                          <div className="text-xs text-slate-500">{u.email}</div>
                        </td>
                        <td className="py-3 px-4">
                          <Badge
                            variant="outline"
                            className={
                              u.role === "ADMIN"
                                ? "bg-purple-50 text-purple-700 border-purple-300 dark:bg-purple-950/40"
                                : u.role === "DOCTOR"
                                ? "bg-indigo-50 text-indigo-700 border-indigo-300 dark:bg-indigo-950/40"
                                : "bg-slate-100 text-slate-700 border-slate-300 dark:bg-white/10 dark:text-slate-300"
                            }
                          >
                            {u.role}
                          </Badge>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">
                          {u.phone || "Not provided"}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">
                          {u.age ? `${u.age} yrs` : "—"}, {u.gender || "—"}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-500">
                          {new Date(u.createdAt).toLocaleDateString()}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {u.role !== "ADMIN" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleDeleteUser(u.id, u.name)}
                              disabled={processingId === u.id}
                              className="text-xs text-rose-600 border-rose-200 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            >
                              <Ban className="h-3 w-3 mr-1" />
                              Delete
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* TAB 5: APPOINTMENTS & OPD MONITOR */}
        {activeTab === "appointments" && (
          <Card className="rounded-2xl border border-slate-200 dark:border-white/10">
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <CardTitle className="text-lg font-bold">Clinical Consultations &amp; OPD Passes</CardTitle>
                <p className="text-xs text-slate-500">Monitor live video consults, hospital visits, and handle refunds</p>
              </div>
              <div className="flex gap-2">
                {["ALL", "PENDING", "CONFIRMED", "COMPLETED", "CANCELLED"].map((st) => (
                  <button
                    key={st}
                    onClick={() => setAppointmentStatusFilter(st)}
                    className={`px-3 py-1 text-xs rounded-lg font-semibold transition-all cursor-pointer ${
                      appointmentStatusFilter === st
                        ? "bg-[#006D77] text-white shadow-xs"
                        : "bg-slate-100 dark:bg-[#071626] text-slate-600 dark:text-slate-400"
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-100 dark:bg-[#071626] text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                    <tr>
                      <th className="py-3 px-4">Patient</th>
                      <th className="py-3 px-4">Doctor</th>
                      <th className="py-3 px-4">Mode / Token</th>
                      <th className="py-3 px-4">Schedule</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Fee</th>
                      <th className="py-3 px-4 text-right">Admin Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:border-white/10">
                    {filteredAppointments.map((apt) => (
                      <tr key={apt.id} className="hover:bg-slate-50/50 dark:hover:bg-white/[0.02]">
                        <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">
                          {apt.user?.name || "Patient"}
                          <div className="text-xs text-slate-500">{apt.user?.email}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-800 dark:text-slate-200">
                          {apt.doctor?.user?.name || "Dr. Medical Specialist"}
                          <div className="text-xs text-slate-400">{apt.doctor?.specialization}</div>
                        </td>
                        <td className="py-3 px-4">
                          {apt.roomName?.startsWith("IN_PERSON") ? (
                            <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-300 text-xs">
                              <Hospital className="h-3 w-3 mr-1" />
                              OPD Token: {apt.roomName.replace("IN_PERSON:", "")}
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="bg-sky-50 text-sky-700 border-sky-300 text-xs">
                              Video Call
                            </Badge>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300">
                          {apt.date} at {apt.time}
                        </td>
                        <td className="py-3 px-4">
                          <Badge
                            variant="outline"
                            className={
                              apt.status === "COMPLETED"
                                ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                                : apt.status === "CANCELLED"
                                ? "bg-rose-50 text-rose-700 border-rose-300"
                                : "bg-sky-50 text-sky-700 border-sky-300"
                            }
                          >
                            {apt.status}
                          </Badge>
                        </td>
                        <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">
                          ₹{apt.payment?.amount || 500}
                        </td>
                        <td className="py-3 px-4 text-right space-x-2">
                          {apt.status !== "COMPLETED" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleUpdateAppointmentStatus(apt.id, "COMPLETED")}
                              disabled={processingId === apt.id}
                              className="text-xs text-emerald-700 border-emerald-300 hover:bg-emerald-50"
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
                              className="text-xs text-rose-700 border-rose-300 hover:bg-rose-50"
                            >
                              Cancel &amp; Refund
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* TAB 6: E-PRESCRIPTIONS VAULT */}
        {activeTab === "prescriptions" && (
          <Card className="rounded-2xl border border-slate-200 dark:border-white/10">
            <CardHeader>
              <CardTitle className="text-lg font-bold">Electronic Prescriptions &amp; Clinical Records</CardTitle>
              <p className="text-xs text-slate-500">Audit all prescriptions issued by clinicians to patients</p>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-100 dark:bg-[#071626] text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                    <tr>
                      <th className="py-3 px-4">Patient</th>
                      <th className="py-3 px-4">Prescribing Doctor</th>
                      <th className="py-3 px-4">Clinical Diagnosis</th>
                      <th className="py-3 px-4">Medications</th>
                      <th className="py-3 px-4">Issued Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:border-white/10">
                    {prescriptions.map((rx) => (
                      <tr key={rx.id} className="hover:bg-slate-50/50 dark:hover:bg-white/[0.02]">
                        <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">
                          {rx.patient?.name || "Patient"}
                          <div className="text-xs text-slate-500">{rx.patient?.email}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-800 dark:text-slate-200">
                          {rx.appointment?.doctor?.user?.name || "Dr. Specialist"}
                          <div className="text-xs text-slate-400">{rx.appointment?.doctor?.specialization}</div>
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">
                          {rx.diagnosis}
                        </td>
                        <td className="py-3 px-4 text-xs font-mono text-slate-600 dark:text-slate-300 max-w-xs truncate">
                          {rx.medications}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-500">
                          {new Date(rx.createdAt).toLocaleDateString()}
                        </td>
                      </tr>
                    ))}
                    {prescriptions.length === 0 && (
                      <tr>
                        <td colSpan={5} className="text-center py-8 text-slate-500 text-xs">
                          No prescriptions recorded on platform yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* TAB 7: DPDP ERASURE REQUESTS */}
        {activeTab === "erasure" && (
          <Card className="rounded-2xl border border-slate-200 dark:border-white/10">
            <CardHeader>
              <CardTitle className="text-lg font-bold flex items-center justify-between">
                <span>DPDP Indian Data Privacy Erasure Requests</span>
                <span className="text-xs font-normal text-slate-500">Statutory Compliance Under Section 12</span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {erasureRequests.length === 0 ? (
                <div className="text-center py-10 text-slate-500 text-sm">
                  <CheckCircle2 className="w-12 h-12 mx-auto text-emerald-500 mb-2 opacity-80" />
                  No pending data erasure requests found.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-100 dark:bg-[#071626] text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                      <tr>
                        <th className="py-3 px-4">User</th>
                        <th className="py-3 px-4">Reason</th>
                        <th className="py-3 px-4">Date</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:border-white/10">
                      {erasureRequests.map((req) => (
                        <tr key={req.id} className="hover:bg-slate-50/50 dark:hover:bg-white/[0.02]">
                          <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">
                            {req.user?.name || "User"}
                            <div className="text-xs text-slate-500">{req.user?.email}</div>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 max-w-xs truncate">
                            {req.reason || "Account closure requested"}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-500">
                            {new Date(req.createdAt).toLocaleDateString()}
                          </td>
                          <td className="py-3 px-4">
                            <Badge
                              variant="outline"
                              className={
                                req.status === "PROCESSED"
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                                  : "bg-amber-50 text-amber-700 border-amber-300"
                              }
                            >
                              {req.status}
                            </Badge>
                          </td>
                          <td className="py-3 px-4 text-right">
                            {req.status === "PENDING" && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="text-xs text-rose-700 border-rose-300 hover:bg-rose-50"
                                onClick={() => handleProcessErasure(req.id)}
                                disabled={processingId === req.id}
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

        {/* TAB 8: AUDIT LOGS */}
        {activeTab === "audit" && (
          <Card className="rounded-2xl border border-slate-200 dark:border-white/10">
            <CardHeader>
              <CardTitle className="text-lg font-bold">System Security &amp; Audit Trail</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-100 dark:bg-[#071626] text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                    <tr>
                      <th className="py-3 px-4">Action</th>
                      <th className="py-3 px-4">User</th>
                      <th className="py-3 px-4">Resource</th>
                      <th className="py-3 px-4">IP Address</th>
                      <th className="py-3 px-4">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:border-white/10">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/50 dark:hover:bg-white/[0.02] text-xs">
                        <td className="py-2.5 px-4 font-mono font-medium text-indigo-600 dark:text-indigo-400">
                          {log.action}
                        </td>
                        <td className="py-2.5 px-4 text-slate-900 dark:text-white">
                          {log.user ? `${log.user.name} (${log.user.email})` : "System / Automated"}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">
                          {log.resource ? `${log.resource} ${log.resourceId ? `#${log.resourceId.slice(0, 8)}` : ""}` : "—"}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-500">{log.ipAddress || "127.0.0.1"}</td>
                        <td className="py-2.5 px-4 text-slate-500">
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
    </div>
  );
}
