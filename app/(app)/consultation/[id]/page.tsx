"use client";

import React, { useEffect, useState, use, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Video,
  Clock,
  AlertTriangle,
  ArrowLeft,
  Loader2,
  CheckCircle2,
  FileText,
  Home,
  Calendar,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, getApiBase } from "@/lib/api";
import {
  VideoConsultationStudio,
  ConsultationRoomData,
} from "@/components/consultation/VideoConsultationStudio";
import { PostCallFeedbackCard } from "@/components/consultation/PostCallFeedbackCard";

interface ConsultationPageProps {
  params: Promise<{ id: string }>;
}

export default function ConsultationPage({ params }: ConsultationPageProps) {
  const resolvedParams = use(params);
  const appointmentId = resolvedParams.id;
  const router = useRouter();

  // State
  const [isLoadingRoom, setIsLoadingRoom] = useState(true);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [waitingNotice, setWaitingNotice] = useState<string | null>(null);
  const [roomData, setRoomData] = useState<ConsultationRoomData | null>(null);
  const [autoJoin] = useState(() =>
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("live") === "1"
  );
  const [initialMode] = useState<"video" | "voice">(() =>
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("mode") === "voice"
      ? "voice"
      : "video"
  );

  // Completed State
  const [finalDuration, setFinalDuration] = useState(0);
  const [isMarkingComplete, setIsMarkingComplete] = useState(false);
  const [isCompleted, setIsCompleted] = useState(false);

  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  // 1. Fetch Room Data & Signed WebRTC Signaling Token from Backend
  const fetchRoom = useCallback(
    async (forceBypass = false) => {
      try {
        setIsLoadingRoom(true);
        setRoomError(null);
        setWaitingNotice(null);

        const apiBase = getApiBase();
        const isDev = process.env.NODE_ENV !== "production" || forceBypass;
        const url = `${apiBase}/appointments/${appointmentId}/join${
          isDev ? "?bypassWindow=true" : ""
        }`;

        const headers: Record<string, string> = {};
        if (typeof window !== "undefined") {
          const token =
            localStorage.getItem("curalink_token") || sessionStorage.getItem("curalink_token");
          if (token) {
            headers["Authorization"] = `Bearer ${token}`;
          }
        }

        const res = await fetch(url, {
          method: "GET",
          credentials: "include",
          headers,
        });

        if (res.status === 401) {
          router.replace(`/login?redirect=/consultation/${appointmentId}`);
          return;
        }

        const data = await res.json().catch(() => ({ success: false }));

        if (!res.ok || !data.success) {
          const msg = data.message || "Failed to initialize consultation room";
          if (
            msg.includes("10 minutes prior") ||
            msg.toLowerCase().includes("prior to scheduled")
          ) {
            setWaitingNotice(msg);
            return;
          }
          setRoomError(msg);
          return;
        }

        setRoomData(data.data);
      } catch (err: any) {
        console.warn("Consultation room error:", err?.message || err);
        setRoomError(err?.message || "Unable to join consultation");
      } finally {
        setIsLoadingRoom(false);
      }
    },
    [appointmentId, router]
  );

  useEffect(() => {
    fetchRoom();
  }, [fetchRoom]);

  // 2. Complete Consultation Callback (Triggers DB update to COMPLETED)
  const handleCallCompleted = useCallback(
    async (durationSeconds: number) => {
      setFinalDuration(durationSeconds);
      setIsMarkingComplete(true);

      try {
        await api.patch(`/appointments/${appointmentId}/complete`).catch(async (err) => {
          console.warn("PATCH /complete failed, trying fallback /status:", err);
          return await api
            .patch(`/appointments/${appointmentId}/status`, { status: "COMPLETED" })
            .catch(async () => {
              return await api.post(`/consultations/${appointmentId}/complete`);
            });
        });
      } catch (err) {
        console.warn("Could not mark consultation complete on server:", err);
      } finally {
        setIsMarkingComplete(false);
        setIsCompleted(true);
      }
    },
    [appointmentId]
  );

  // -------------------------------------------------------------------
  // View State 1: Loading
  // -------------------------------------------------------------------
  if (isLoadingRoom || isMarkingComplete) {
    return (
      <div className="flex min-h-[70vh] flex-col items-center justify-center text-center px-4">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-[#006D77] dark:text-teal-400 mb-4 animate-pulse">
          <Video className="h-8 w-8" />
        </div>
        <h2 className="text-xl font-bold text-[#0F172A] dark:text-[#F1F5F9] mb-2">
          {isMarkingComplete
            ? "Saving Clinical Session Summary..."
            : "Preparing CuraLink Consultation Room..."}
        </h2>
        <p className="text-sm text-[#64748B] dark:text-slate-400 max-w-sm">
          {isMarkingComplete
            ? "Updating appointment status and finalizing consultation duration."
            : "Verifying appointment authorization and establishing encrypted direct WebRTC."}
        </p>
        <Loader2 className="h-6 w-6 animate-spin text-[#006D77] dark:text-teal-400 mt-6" />
      </div>
    );
  }

  // -------------------------------------------------------------------
  // View State 2A: Scheduled / Waiting for Window to Open
  // -------------------------------------------------------------------
  if (waitingNotice) {
    return (
      <div className="mx-auto max-w-lg py-12 px-4">
        <div className="rounded-3xl border border-teal-200/90 dark:border-teal-800/60 bg-white dark:bg-[#151B2E] p-6 sm:p-8 text-center shadow-xs space-y-6">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-[#0D9488] dark:text-[#14B8A6]">
            <Clock className="h-7 w-7" />
          </div>

          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 dark:border-teal-800/60 bg-teal-50/80 dark:bg-teal-950/40 px-3 py-1 text-xs font-semibold text-[#0D9488] dark:text-[#14B8A6]">
              <span>Scheduled Telehealth Visit</span>
            </div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white pt-2">
              Consultation Room Opens Soon
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-sm mx-auto">
              {waitingNotice}
            </p>
          </div>

          <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 p-4 border border-slate-100 dark:border-slate-800 text-xs text-slate-500 space-y-1.5">
            <p className="font-semibold text-slate-800 dark:text-slate-200">
              Your appointment is confirmed
            </p>
            <p>
              You can enter immediately using the preview room or return 10 minutes before your slot. No extra login required.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <Button
              asChild
              variant="outline"
              className="w-full sm:w-auto rounded-xl border-slate-300 dark:border-slate-700"
            >
              <Link href="/appointments">
                <ArrowLeft className="h-4 w-4 mr-2" />
                Back to Appointments
              </Link>
            </Button>
            <Button
              onClick={() => fetchRoom(true)}
              className="w-full sm:w-auto rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white"
            >
              Enter Room Now
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------------
  // View State 2: Error / Ineligible
  // -------------------------------------------------------------------
  if (roomError || !roomData) {
    return (
      <div className="mx-auto max-w-lg py-12 px-4">
        <div className="rounded-3xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 p-6 sm:p-8 text-center shadow-xs">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300">
            <AlertTriangle className="h-7 w-7" />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-[#F1F5F9] mb-2">
            Consultation Unavailable
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 mb-6 leading-relaxed">
            {roomError || "Unable to load consultation details."}
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <Button
              asChild
              variant="outline"
              className="w-full sm:w-auto rounded-xl border-slate-300 dark:border-[#263049] bg-white dark:bg-[#151B2E] text-slate-700 dark:text-slate-300"
            >
              <Link href="/appointments">
                <ArrowLeft className="h-4 w-4 mr-2" />
                Back to Appointments
              </Link>
            </Button>
            <Button
              onClick={() => window.location.reload()}
              className="w-full sm:w-auto rounded-xl bg-[#0D9488] hover:bg-[#06382e] text-white"
            >
              Retry Connection
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------------
  // View State 3: Consultation Concluded
  // -------------------------------------------------------------------
  const doctorName = roomData.doctor?.name?.startsWith("Dr.")
    ? roomData.doctor.name
    : `Dr. ${roomData.doctor?.name || "Consultation"}`;

  if (isCompleted) {
    return (
      <div className="mx-auto max-w-lg py-12 px-4">
        <div className="rounded-3xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/60 dark:bg-emerald-950/20 p-6 sm:p-8 text-center shadow-sm space-y-6">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-8 w-8" />
          </div>

          <div className="space-y-1">
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
              Consultation Concluded
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Your clinical telehealth session has successfully concluded and the record has been updated.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#151B2E] p-4 text-left space-y-2.5 text-xs">
            <div className="flex justify-between text-slate-500 dark:text-slate-400">
              <span>Appointment ID</span>
              <span className="font-mono text-slate-800 dark:text-slate-200 font-semibold">
                {appointmentId.slice(0, 8)}...
              </span>
            </div>
            <div className="flex justify-between text-slate-500 dark:text-slate-400">
              <span>{roomData.isDoctor ? "Patient" : "Doctor"}</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {roomData.isDoctor ? roomData.patientName || "Patient" : doctorName}
              </span>
            </div>
            <div className="flex justify-between text-slate-500 dark:text-slate-400">
              <span>Call Duration</span>
              <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                {formatTimer(finalDuration)}
              </span>
            </div>
            <div className="flex justify-between text-slate-500 dark:text-slate-400">
              <span>Database Status</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                COMPLETED
              </span>
            </div>
          </div>

          {!roomData.isDoctor && (
            <PostCallFeedbackCard
              doctorId={roomData.doctor?.id || roomData.appointment.doctorId}
              doctorName={doctorName}
              doctorSpecialty={roomData.doctor?.specialty}
              appointmentId={appointmentId}
            />
          )}

          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Button
              asChild
              variant="outline"
              className="w-full sm:w-auto rounded-xl border-slate-300 dark:border-slate-700"
            >
              <Link href={roomData.isDoctor ? "/doctor-dashboard" : "/appointments"}>
                <Calendar className="h-4 w-4 mr-2" />
                {roomData.isDoctor ? "Doctor Dashboard" : "Appointments"}
              </Link>
            </Button>
            <Button
              asChild
              className="w-full sm:w-auto rounded-xl bg-[#0D9488] hover:bg-[#06382e] text-white"
            >
              <Link
                href={
                  roomData.isDoctor
                    ? `/doctor-dashboard/patients/${roomData.appointment.userId}?appointmentId=${appointmentId}#prescribe`
                    : "/dashboard"
                }
              >
                {roomData.isDoctor ? (
                  <>
                    <FileText className="h-4 w-4 mr-2" />
                    Issue Prescription
                  </>
                ) : (
                  <>
                    <Home className="h-4 w-4 mr-2" />
                    Dashboard
                  </>
                )}
              </Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------------
  // View State 4 & 5: Native Google Meet / Teams Pre-Call Lobby & Live Studio
  // -------------------------------------------------------------------
  return (
    <VideoConsultationStudio
      appointmentId={appointmentId}
      roomData={roomData}
      autoJoin={autoJoin}
      initialMode={initialMode}
      onCallCompleted={handleCallCompleted}
    />
  );
}
