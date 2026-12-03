"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  Send,
  Video,
  MessageSquare,
  Calendar,
  Clock,
  Search,
  FileText,
  AlertCircle,
  Loader2,
  CheckCheck,
  Paperclip,
  Image as ImageIcon,
  Download,
  X,
  FileSpreadsheet,
  Wifi,
  RefreshCw,
} from "lucide-react";
import { Skeleton } from "@/components/ui/Skeleton";
import { api, getApiOrigin, getCachedCurrentUser, getStoredAccessToken, resolveMediaUrl } from "@/lib/api";
import { MessagesWsClient, MessagesWsStatus } from "@/lib/messages-ws";
import {
  formatDateIST,
  formatDoctorName,
  getDoctorAvatar,
} from "@/lib/clinical-formatters";

export interface MedicalAttachment {
  type: "IMAGE" | "DOCUMENT";
  name: string;
  url: string;
  size?: string;
  mimeType?: string;
}

interface ChatMessage {
  id: string;
  sender: "self" | "other";
  text: string;
  attachment?: MedicalAttachment;
  time: string;
  read?: boolean;
}

interface ChatContact {
  id: string;
  name: string;
  subtitle: string;
  avatarUrl?: string;
  appointmentId?: string;
  date?: string;
  time?: string;
  status?: string;
  unreadCount?: number;
}

function parseMessageContent(raw: string): { text: string; attachment?: MedicalAttachment } {
  if (typeof raw !== "string") return { text: "" };
  const trimmed = raw.trim();
  if (trimmed.startsWith("{") && trimmed.includes('"attachment"')) {
    try {
      const parsed = JSON.parse(trimmed);
      return {
        text: parsed.text || "",
        attachment: parsed.attachment,
      };
    } catch {
      return { text: raw };
    }
  }
  return { text: raw };
}

function formatAttachmentMessage(text: string, attachment?: MedicalAttachment): string {
  if (!attachment) return text;
  return JSON.stringify({
    text: text.trim(),
    attachment,
  });
}

export default function MessagesPage() {
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [contacts, setContacts] = useState<ChatContact[]>([]);
  const [selectedContact, setSelectedContact] = useState<ChatContact | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [realRxAttachments, setRealRxAttachments] = useState<MedicalAttachment[]>([]);
  const [input, setInput] = useState("");
  const [contactSearch, setContactSearch] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [wsStatus, setWsStatus] = useState<MessagesWsStatus>("connecting");
  const [isCounterpartTyping, setIsCounterpartTyping] = useState(false);
  const [selectedAttachment, setSelectedAttachment] = useState<MedicalAttachment | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const wsClientRef = useRef<MessagesWsClient | null>(null);
  const selectedContactRef = useRef<ChatContact | null>(null);
  const currentUserRef = useRef<any>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const consecutiveFetchFailuresRef = useRef(0);

  selectedContactRef.current = selectedContact;
  currentUserRef.current = currentUser;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const mapServerMessage = useCallback((m: any, viewerId: string): ChatMessage => {
    const parsed = parseMessageContent(m.content);
    return {
      id: m.id,
      sender: m.senderId === viewerId ? "self" : "other",
      text: parsed.text,
      attachment: parsed.attachment,
      read: Boolean(m.read),
      time: new Date(m.createdAt).toLocaleTimeString("en-IN", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
      }),
    };
  }, []);

  const loadContacts = useCallback(async (preserveSelection = false) => {
    try {
      if (!preserveSelection) setIsLoading(true);
      setLoadError(null);
      const user = await getCachedCurrentUser();
      if (!user) return;
      setCurrentUser(user);

      const queryApptId =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("appointmentId")
          : null;

      const [convRes, rxRes] = await Promise.all([
        api.get("/messages/conversations?limit=50"),
        user.role === "PATIENT"
          ? api.get("/prescriptions/my-prescriptions").catch(() => null)
          : Promise.resolve(null),
      ]);

      if (rxRes?.success && Array.isArray(rxRes.data)) {
        const rxAttachList: MedicalAttachment[] = rxRes.data.slice(0, 3).map((rx: any) => {
          const diag = (rx.diagnosis || "E-Prescription").slice(0, 34);
          const summaryContent = `Diagnosis: ${rx.diagnosis || "Consultation"}\nDoctor: ${rx.doctor?.name || "Attending Physician"}\nNotes: ${rx.notes || "As prescribed"}`;
          const dataUri = `data:text/plain;charset=utf-8,${encodeURIComponent(summaryContent)}`;
          const protectedRxUrl = rx.id ? `/api/prescriptions/${rx.id}/download` : "";
          return {
            type: "DOCUMENT" as const,
            name: `Rx_${diag.replace(/[^a-zA-Z0-9]+/g, "_")}.${rx.pdfUrl ? "pdf" : "txt"}`,
            url: rx.pdfUrl && protectedRxUrl ? resolveMediaUrl(protectedRxUrl) : dataUri,
            size: rx.pdfUrl ? "Verified E-Rx PDF" : "Clinical Rx Summary",
            mimeType: rx.pdfUrl ? "application/pdf" : "text/plain",
          };
        });
        setRealRxAttachments(rxAttachList);
      }

      if (convRes?.success && Array.isArray(convRes.data)) {
        // Group strictly by canonical conversation order from /messages/conversations
        // so Doctor (laptop) and Patient (phone) always resolve to the exact same appointmentId.
        const map = new Map<string, ChatContact>();

        for (const conv of convRes.data) {
          const apptId = conv.appointmentId || conv.id;
          const counterpartId = conv.contact?.id || apptId;
          const isDocCounterpart = conv.contact?.role === "DOCTOR" || user.role !== "DOCTOR";
          const rawName = conv.contact?.name || (isDocCounterpart ? "Attending Specialist" : "Patient");
          const displayName = isDocCounterpart ? formatDoctorName(rawName) : rawName;
          const resolvedAvatar = resolveMediaUrl(conv.contact?.avatarUrl);
          const contactEntry: ChatContact = {
            id: counterpartId,
            name: displayName,
            subtitle: isDocCounterpart
              ? conv.contact?.specialty || "Specialist Consultation"
              : `${formatDateIST(conv.date)} • ${conv.time} IST`,
            avatarUrl: isDocCounterpart
              ? resolvedAvatar || getDoctorAvatar(displayName)
              : resolvedAvatar || undefined,
            appointmentId: apptId,
            date: conv.date,
            time: conv.time,
            status: (conv.status || "PENDING").toUpperCase(),
            unreadCount: conv.unreadCount || 0,
          };

          // Prefer explicitly requested ?appointmentId= if present, else first (most recent activity)
          if (!map.has(counterpartId) || (queryApptId && apptId === queryApptId)) {
            map.set(counterpartId, contactEntry);
          }
        }

        const list = Array.from(map.values());
        setContacts(list);

        if (preserveSelection && selectedContactRef.current) {
          const refreshed =
            list.find((c) => c.appointmentId === selectedContactRef.current?.appointmentId) ||
            list.find((c) => c.id === selectedContactRef.current?.id);
          if (refreshed) {
            setSelectedContact(refreshed);
            return;
          }
        }

        const matched = queryApptId
          ? list.find((c) => c.appointmentId === queryApptId)
          : undefined;
        if (matched) setSelectedContact(matched);
        else if (list.length > 0) setSelectedContact(list[0]);
      }
    } catch (err: any) {
      console.warn("Error loading chat contacts:", err);
      if (!preserveSelection) {
        setLoadError(err?.message || "Could not load conversations. Please retry.");
      }
    } finally {
      if (!preserveSelection) setIsLoading(false);
    }
  }, []);

  // 1. Load authenticated user & unified conversations
  useEffect(() => {
    loadContacts(false);
  }, [loadContacts]);

  // 2. Fetch messages helper for active appointment thread
  const fetchMessages = useCallback(async () => {
    const apptId = selectedContactRef.current?.appointmentId;
    const viewer = currentUserRef.current;
    if (!apptId || !viewer) return;

    try {
      const data = await api.get(`/messages?appointmentId=${encodeURIComponent(apptId)}&limit=100`);
      if (data?.success && Array.isArray(data.data)) {
        consecutiveFetchFailuresRef.current = 0;
        const mapped = data.data.map((m: any) => mapServerMessage(m, viewer.id));
        setMessages(mapped);
        setContacts((prev) =>
          prev.map((c) => (c.appointmentId === apptId ? { ...c, unreadCount: 0 } : c))
        );
      }
    } catch (err: any) {
      consecutiveFetchFailuresRef.current += 1;
      if (consecutiveFetchFailuresRef.current >= 2) {
        setSendError(err?.message || "Connection interrupted. Syncing messages...");
      }
    }
  }, [mapServerMessage]);

  // 3. Persistent Real-time WebSocket client + reconnect synchronization
  useEffect(() => {
    if (!currentUser?.id) return;

    const client = new MessagesWsClient({
      onStatusChange: (status) => {
        setWsStatus(status);
        if (status === "connected") {
          setSendError((prev) => (prev?.includes("Syncing") ? null : prev));
          fetchMessages();
        }
      },
      onEvent: (event) => {
        const viewer = currentUserRef.current;
        if (!viewer) return;

        if (event.type === "new_message" && event.message && event.appointmentId) {
          const activeApptId = selectedContactRef.current?.appointmentId;
          if (event.appointmentId === activeApptId) {
            const mapped = mapServerMessage(event.message, viewer.id);
            setMessages((prev) => {
              if (prev.some((m) => m.id === mapped.id)) return prev;
              return [...prev, mapped];
            });
            setIsCounterpartTyping(false);
          } else {
            let foundInContacts = false;
            setContacts((prev) =>
              prev.map((c) => {
                if (c.appointmentId === event.appointmentId) {
                  foundInContacts = true;
                  return { ...c, unreadCount: (c.unreadCount || 0) + 1 };
                }
                return c;
              })
            );
            if (!foundInContacts) {
              loadContacts(true);
            }
          }
        } else if (event.type === "messages_read") {
          if (event.appointmentId === selectedContactRef.current?.appointmentId && event.readerId !== viewer.id) {
            setMessages((prev) => prev.map((m) => (m.sender === "self" ? { ...m, read: true } : m)));
          }
        } else if (event.type === "typing") {
          if (event.appointmentId === selectedContactRef.current?.appointmentId && event.userId !== viewer.id) {
            setIsCounterpartTyping(Boolean(event.isTyping));
          }
        }
      },
    });

    wsClientRef.current = client;
    client.connect();

    return () => {
      client.disconnect();
      wsClientRef.current = null;
    };
  }, [currentUser?.id, fetchMessages, loadContacts, mapServerMessage]);

  // 4. Subscribe WebSocket + fetch history when active thread changes + reconnect/visibility sync
  useEffect(() => {
    const apptId = selectedContact?.appointmentId || null;
    wsClientRef.current?.subscribe(apptId);
    setIsCounterpartTyping(false);

    if (!apptId || !currentUser?.id) {
      setMessages([]);
      return;
    }

    setSendError(null);
    consecutiveFetchFailuresRef.current = 0;
    fetchMessages();

    const pollMs = wsStatus === "connected" ? 15000 : 3500;
    const interval = setInterval(() => {
      if (typeof document === "undefined" || !document.hidden) {
        fetchMessages();
      }
    }, pollMs);

    const handleSync = () => {
      if (typeof document === "undefined" || !document.hidden) {
        fetchMessages();
      }
    };

    window.addEventListener("focus", handleSync);
    window.addEventListener("online", handleSync);
    document.addEventListener("visibilitychange", handleSync);

    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", handleSync);
      window.removeEventListener("online", handleSync);
      document.removeEventListener("visibilitychange", handleSync);
    };
  }, [selectedContact?.appointmentId, currentUser?.id, wsStatus, fetchMessages]);

  // 3. Handle file selection from local device (3.5 MB limit for encrypted JSON transport)
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 3.5 * 1024 * 1024) {
      setSendError("Attachment exceeds 3.5 MB limit. Please upload a smaller image or PDF.");
      e.target.value = "";
      return;
    }

    setSendError(null);
    const isImg = file.type.startsWith("image/");
    const reader = new FileReader();
    reader.onload = () => {
      const sizeText =
        file.size >= 1024 * 1024
          ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
          : `${Math.max(1, Math.round(file.size / 1024))} KB`;
      setSelectedAttachment({
        type: isImg ? "IMAGE" : "DOCUMENT",
        name: file.name,
        url: reader.result as string,
        size: sizeText,
        mimeType: file.type,
      });
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  // 4. Send message with text and/or attachment
  const sendMessage = async (textToSend: string, attachToSend = selectedAttachment) => {
    if ((!textToSend.trim() && !attachToSend) || !selectedContact?.appointmentId || !currentUser || isSending) return;

    const rawText = textToSend.trim();
    const formattedContent = formatAttachmentMessage(rawText, attachToSend || undefined);

    setInput("");
    setSelectedAttachment(null);
    setSendError(null);
    setIsSending(true);

    try {
      const data = await api.post("/messages", {
        appointmentId: selectedContact.appointmentId,
        content: formattedContent,
      });

      if (!data?.success || !data.data) {
        throw new Error(data?.message || "Could not send message.");
      }

      const parsed = parseMessageContent(data.data.content);
      setMessages((prev) => {
        if (prev.some((m) => m.id === data.data.id)) return prev;
        return [
          ...prev,
          {
            id: data.data.id,
            sender: "self",
            text: parsed.text,
            attachment: parsed.attachment,
            read: false,
            time: new Date(data.data.createdAt).toLocaleTimeString("en-IN", {
              timeZone: "Asia/Kolkata",
              hour: "2-digit",
              minute: "2-digit",
            }),
          },
        ];
      });
    } catch (err: any) {
      setInput(rawText);
      setSelectedAttachment(attachToSend);
      setSendError(err?.message || "Failed to send message. Please try again.");
    } finally {
      setIsSending(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendMessage(input);
  };

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) => c.name.toLowerCase().includes(q) || c.subtitle.toLowerCase().includes(q)
    );
  }, [contacts, contactSearch]);

  const quickReplies =
    currentUser?.role === "DOCTOR"
      ? [
          "Please join the video room when ready.",
          "Your digital prescription has been uploaded.",
          "Kindly share your latest BP / glucose reading.",
        ]
      : [
          "Hello Doctor, I am ready for the consultation.",
          "I have attached my latest lab report.",
          "I have uploaded my latest vitals.",
          "Quick question about my prescribed dosage.",
        ];

  return (
    <div className="space-y-7">
      {/* Hidden file input */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileChange}
        accept="image/*,.pdf,.doc,.docx,.txt"
        className="hidden"
      />

      {/* Header */}
      <div className="pb-6 border-b border-slate-200/80 dark:border-white/[0.08] flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-[#006D77] dark:text-[#83C5BE] mb-1">
            Direct Care Desk
          </p>
          <h1 className="font-serif text-3xl sm:text-[36px] leading-tight font-normal tracking-[-0.015em] text-[#0B1F33] dark:text-white">
            Messages &amp; Clinical Attachments
          </h1>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
            Full-mode encrypted communication: send messages, photos, prescriptions, and PDF lab documents.
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 dark:border-white/[0.1] bg-white dark:bg-[#0B1F33] px-3 py-1 text-xs font-medium text-slate-600 dark:text-slate-300">
          <span
            className={`h-2 w-2 rounded-full ${
              wsStatus === "connected"
                ? "bg-emerald-500"
                : wsStatus === "connecting" || wsStatus === "reconnecting"
                ? "bg-amber-400 animate-pulse"
                : "bg-slate-400"
            }`}
          />
          <span>
            {wsStatus === "connected"
              ? "Live sync active"
              : wsStatus === "reconnecting"
              ? "Reconnecting..."
              : "Connecting..."}
          </span>
        </div>
      </div>

      {loadError ? (
        <div className="rounded-[24px] border border-rose-200 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/30 p-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-sm text-rose-800 dark:text-rose-200">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => loadContacts(false)}
            className="inline-flex items-center gap-1.5 rounded-full bg-rose-700 hover:bg-rose-800 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      ) : isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 h-[580px] rounded-[24px] border border-slate-200/75 dark:border-white/[0.08] bg-white dark:bg-[#0B1F33] p-5">
          <div className="md:col-span-4 space-y-3">
            <Skeleton className="h-10 w-full rounded-full" />
            <Skeleton className="h-16 w-full rounded-2xl" />
            <Skeleton className="h-16 w-full rounded-2xl" />
          </div>
          <div className="md:col-span-8 space-y-3">
            <Skeleton className="h-12 w-full rounded-2xl" />
            <Skeleton className="h-72 w-full rounded-2xl" />
          </div>
        </div>
      ) : contacts.length === 0 ? (
        <div className="rounded-[24px] border border-slate-200/75 dark:border-white/[0.08] bg-white dark:bg-[#0B1F33] py-16 px-4 text-center shadow-[0_2px_16px_-4px_rgba(11,31,51,0.05)]">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F4F7F8] dark:bg-white/[0.06] text-[#006D77] dark:text-[#83C5BE] mx-auto mb-3">
            <MessageSquare className="h-6 w-6" />
          </div>
          <h3 className="font-serif text-xl text-[#0B1F33] dark:text-white">
            No conversations yet
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
            {currentUser?.role === "DOCTOR"
              ? "Conversations appear once patients book consultations with your practice."
              : "Direct messaging opens automatically after you book an appointment with a doctor."}
          </p>
          <Link
            href={currentUser?.role === "DOCTOR" ? "/doctor-dashboard" : "/find-doctor"}
            className="mt-5 inline-flex items-center h-10 px-5 rounded-full bg-[#006D77] hover:bg-[#005860] text-sm font-medium text-white shadow-sm"
          >
            {currentUser?.role === "DOCTOR" ? "Go to Dashboard" : "Book Appointment"}
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-12 h-[660px] rounded-[24px] border border-slate-200/75 dark:border-white/[0.08] bg-white dark:bg-[#0B1F33] overflow-hidden shadow-[0_4px_24px_-6px_rgba(11,31,51,0.07)]">
          {/* Sidebar */}
          <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-slate-100 dark:border-white/[0.08] bg-[#F7FAFB] dark:bg-[#071320]/60 p-4 flex flex-col gap-3.5 overflow-y-auto">
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={contactSearch}
                onChange={(e) => setContactSearch(e.target.value)}
                placeholder="Search conversations..."
                className="w-full h-10 rounded-full border border-slate-200/80 dark:border-white/[0.1] bg-white dark:bg-[#0B1F33] pl-9 pr-4 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#006D77] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5 flex-1 overflow-y-auto">
              {filteredContacts.map((c) => {
                const isSelected = selectedContact?.id === c.id;
                return (
                  <button
                    type="button"
                    key={c.id}
                    onClick={() => setSelectedContact(c)}
                    className={`w-full text-left flex items-center gap-3 rounded-2xl p-3 border transition-all cursor-pointer ${
                      isSelected
                        ? "bg-white dark:bg-[#0B1F33] border-slate-200/90 dark:border-white/[0.12] shadow-xs"
                        : "border-transparent hover:bg-white/70 dark:hover:bg-white/[0.04]"
                    }`}
                  >
                    <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-xs font-semibold text-slate-700 dark:text-slate-200">
                      {c.avatarUrl ? (
                        <Image
                          src={c.avatarUrl}
                          alt={c.name}
                          width={44}
                          height={44}
                          className="h-full w-full object-cover object-top"
                        />
                      ) : (
                        <span>{c.name.replace(/^Dr\.\s*/i, "").charAt(0)}</span>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-[#0B1F33] dark:text-white truncate">
                          {c.name}
                        </p>
                        {(c.unreadCount ?? 0) > 0 && (
                          <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#006D77] px-1.5 text-[10px] font-bold text-white">
                            {c.unreadCount}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#006D77] dark:text-[#83C5BE] truncate">
                        {c.subtitle}
                      </p>
                      {c.date && (
                        <p className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1">
                          <Calendar className="h-3 w-3" />
                          {formatDateIST(c.date)}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Chat Thread */}
          {selectedContact ? (
            <div className="md:col-span-8 flex flex-col h-full bg-white dark:bg-[#0B1F33]">
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-white/[0.08] px-6 py-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-slate-200/80 dark:border-white/[0.1] bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {selectedContact.avatarUrl ? (
                      <Image
                        src={selectedContact.avatarUrl}
                        alt={selectedContact.name}
                        width={40}
                        height={40}
                        className="h-full w-full object-cover object-top"
                      />
                    ) : (
                      <span>{selectedContact.name.replace(/^Dr\.\s*/i, "").charAt(0)}</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-serif text-lg leading-tight text-[#0B1F33] dark:text-white truncate">
                      {selectedContact.name}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {isCounterpartTyping
                        ? "Typing..."
                        : selectedContact.date
                        ? `${formatDateIST(selectedContact.date)}${selectedContact.time ? ` • ${selectedContact.time} IST` : ""}`
                        : selectedContact.subtitle}
                    </p>
                  </div>
                </div>

                {selectedContact.status === "CONFIRMED" && selectedContact.appointmentId ? (
                  <Link
                    href={`/consultation/${selectedContact.appointmentId}`}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[#006D77] hover:bg-[#005860] text-xs font-medium text-white shadow-xs whitespace-nowrap transition-colors"
                  >
                    <Video className="h-3.5 w-3.5" />
                    <span>Join Video Call</span>
                  </Link>
                ) : selectedContact.status === "PENDING" ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-1 text-xs font-medium text-amber-700 dark:text-amber-300 whitespace-nowrap">
                    <Clock className="h-3.5 w-3.5" />
                    Pending Confirmation
                  </span>
                ) : currentUser?.role === "PATIENT" ? (
                  <Link
                    href="/records"
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full border border-slate-200 dark:border-white/[0.12] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.06] whitespace-nowrap"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span>View e-Rx</span>
                  </Link>
                ) : null}
              </div>

              {/* Messages List */}
              <div className="flex-1 overflow-y-auto p-6 space-y-3.5 bg-[#F7FAFB] dark:bg-[#071320]">
                {messages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full text-center text-slate-400 p-6">
                    <MessageSquare className="h-7 w-7 mb-2 text-slate-300 dark:text-slate-600" />
                    <p className="text-xs">
                      Send a message, prescription photo, or lab report to {selectedContact.name}.
                    </p>
                  </div>
                ) : (
                  messages.map((m) => (
                    <div
                      key={m.id}
                      className={`flex flex-col ${m.sender === "self" ? "items-end" : "items-start"}`}
                    >
                      <div
                        className={`max-w-[85%] sm:max-w-md rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                          m.sender === "self"
                            ? "bg-[#006D77] text-white rounded-br-sm shadow-xs"
                            : "bg-white dark:bg-[#0B1F33] text-[#0B1F33] dark:text-slate-100 border border-slate-200/80 dark:border-white/[0.08] rounded-bl-sm shadow-2xs"
                        }`}
                      >
                        {/* Image Attachment in Bubble */}
                        {m.attachment?.type === "IMAGE" && (
                          <div
                            onClick={() => setPreviewImage(m.attachment?.url || null)}
                            className="cursor-pointer mb-2 rounded-xl overflow-hidden border border-black/10 hover:opacity-90 transition-opacity"
                          >
                            <img
                              src={m.attachment.url}
                              alt={m.attachment.name}
                              className="max-h-56 w-full object-cover"
                            />
                            <div className="p-1.5 text-[11px] font-semibold truncate flex items-center justify-between">
                              <span>{m.attachment.name}</span>
                              <span className="opacity-70 text-[10px]">{m.attachment.size}</span>
                            </div>
                          </div>
                        )}

                        {/* Document Attachment in Bubble */}
                        {m.attachment?.type === "DOCUMENT" && (
                          <a
                            href={resolveMediaUrl(m.attachment.url) || m.attachment.url}
                            download={m.attachment.name}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={async (e) => {
                              const rawUrl = m.attachment?.url || "";
                              if (rawUrl.includes("/api/prescriptions/") || rawUrl.includes("/uploads/prescriptions/")) {
                                e.preventDefault();
                                try {
                                  const match = rawUrl.match(/prescriptions\/([^/.?]+)/);
                                  const fetchUrl =
                                    rawUrl.includes("/api/prescriptions/")
                                      ? resolveMediaUrl(rawUrl)
                                      : match?.[1]
                                      ? `${getApiOrigin()}/api/prescriptions/${match[1]}/download`
                                      : resolveMediaUrl(rawUrl);
                                  const token = getStoredAccessToken();
                                  const resp = await fetch(fetchUrl, {
                                    credentials: "include",
                                    headers: token ? { Authorization: `Bearer ${token}` } : {},
                                  });
                                  if (!resp.ok) throw new Error("Unable to download protected E-Rx");
                                  const blob = await resp.blob();
                                  const objectUrl = URL.createObjectURL(blob);
                                  const link = document.createElement("a");
                                  link.href = objectUrl;
                                  link.download = m.attachment?.name || "CuraLink-Rx.pdf";
                                  document.body.appendChild(link);
                                  link.click();
                                  link.remove();
                                  setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
                                } catch (err: any) {
                                  setSendError(err?.message || "Failed to download protected prescription.");
                                }
                              }
                            }}
                            className={`flex items-center gap-3 p-2.5 rounded-xl mb-2 border transition-colors ${
                              m.sender === "self"
                                ? "bg-white/15 border-white/20 text-white hover:bg-white/25"
                                : "bg-slate-50 dark:bg-[#112A44] border-slate-200 dark:border-slate-700 text-[#0B1F33] dark:text-white hover:bg-slate-100"
                            }`}
                          >
                            <div className="h-9 w-9 rounded-lg bg-teal-100 dark:bg-teal-900/60 flex items-center justify-center shrink-0">
                              <FileText className="h-5 w-5 text-[#006D77] dark:text-[#83C5BE]" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold truncate">{m.attachment.name}</p>
                              <p className="text-[10px] opacity-75">{m.attachment.size || "Document"}</p>
                            </div>
                            <Download className="h-4 w-4 shrink-0 opacity-80" />
                          </a>
                        )}

                        {Boolean(m.text) && <p>{m.text}</p>}
                      </div>
                      <span className="mt-1 text-[11px] text-slate-400 px-1 inline-flex items-center gap-1">
                        {m.time} IST
                        {m.sender === "self" && (
                          <CheckCheck
                            className={`h-3 w-3 ${
                              m.read ? "text-[#006D77] dark:text-[#83C5BE]" : "text-slate-400"
                            }`}
                          />
                        )}
                      </span>
                    </div>
                  ))
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Error banner if send fails */}
              {sendError && (
                <div className="px-4 py-2 bg-rose-50 dark:bg-rose-950/40 border-t border-rose-200 dark:border-rose-900 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{sendError}</span>
                </div>
              )}

              {/* Selected Attachment Pre-Send Chip */}
              {selectedAttachment && (
                <div className="px-4 py-2 bg-teal-50 dark:bg-teal-950/40 border-t border-teal-200 dark:border-teal-800 flex items-center justify-between">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {selectedAttachment.type === "IMAGE" ? (
                      <ImageIcon className="h-4 w-4 text-[#006D77] shrink-0" />
                    ) : (
                      <FileText className="h-4 w-4 text-[#006D77] shrink-0" />
                    )}
                    <span className="text-xs font-bold text-[#006D77] dark:text-[#83C5BE] truncate">
                      {selectedAttachment.name} ({selectedAttachment.size})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedAttachment(null)}
                    className="h-5 w-5 rounded-full hover:bg-teal-200/60 dark:hover:bg-teal-900/60 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Real Attachments & Quick Replies Bar */}
              <div className="px-4 pt-2 pb-1 bg-white dark:bg-[#0B1F33] border-t border-slate-100 dark:border-white/[0.06] flex items-center gap-2 overflow-x-auto">
                <button
                  type="button"
                  disabled={isSending}
                  onClick={() => fileInputRef.current?.click()}
                  className="whitespace-nowrap shrink-0 rounded-full border border-teal-200/80 dark:border-teal-800/80 bg-teal-50/70 dark:bg-teal-950/40 px-3 py-1 text-[11px] font-semibold text-[#006D77] dark:text-[#83C5BE] hover:bg-teal-100 transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <Paperclip className="h-3 w-3" />
                  <span>Attach File / Report</span>
                </button>
                {realRxAttachments.map((rxAttach) => (
                  <button
                    key={rxAttach.name}
                    type="button"
                    disabled={isSending}
                    onClick={() => setSelectedAttachment(rxAttach)}
                    className="whitespace-nowrap shrink-0 rounded-full border border-emerald-200/80 dark:border-emerald-800/80 bg-emerald-50/70 dark:bg-emerald-950/40 px-3 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <FileText className="h-3 w-3" />
                    <span>Share {rxAttach.name.replace(/\.(pdf|txt)$/i, "").slice(0, 22)}</span>
                  </button>
                ))}
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 shrink-0 ml-1">
                  Replies:
                </span>
                {quickReplies.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={isSending}
                    onClick={() => sendMessage(q)}
                    className="whitespace-nowrap shrink-0 rounded-full border border-slate-200/80 dark:border-white/[0.1] bg-[#F4F7F8] dark:bg-white/[0.04] px-3 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:border-[#006D77]/40 hover:text-[#006D77] dark:hover:text-[#83C5BE] transition-colors cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>

              {/* Input Footer */}
              <form
                onSubmit={handleSend}
                className="flex items-center gap-2 p-4 pt-2 bg-white dark:bg-[#0B1F33]"
              >
                {/* Upload File Button */}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-200 dark:border-white/[0.1] text-slate-500 hover:text-[#006D77] hover:bg-slate-50 dark:hover:bg-white/[0.04] transition-colors cursor-pointer"
                  title="Upload Photo or Document (PDF / Lab Report)"
                >
                  <Paperclip className="h-4 w-4" />
                </button>

                <input
                  type="text"
                  value={input}
                  onChange={(e) => {
                    setInput(e.target.value);
                    if (selectedContact?.appointmentId) {
                      wsClientRef.current?.sendTyping(selectedContact.appointmentId, e.target.value.trim().length > 0);
                      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
                      typingTimeoutRef.current = setTimeout(() => {
                        if (selectedContact?.appointmentId) {
                          wsClientRef.current?.sendTyping(selectedContact.appointmentId, false);
                        }
                      }, 1500);
                    }
                  }}
                  placeholder={`Message ${selectedContact.name} or send attachment...`}
                  className="flex-1 h-10 rounded-full border border-slate-200 dark:border-white/[0.1] bg-[#F4F7F8] dark:bg-[#071320] px-4 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#006D77] focus:bg-white dark:focus:bg-[#0B1F33] focus:outline-none"
                />

                <button
                  type="submit"
                  disabled={(!input.trim() && !selectedAttachment) || isSending}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#006D77] hover:bg-[#005860] text-white disabled:opacity-40 shadow-xs transition-colors cursor-pointer"
                  aria-label="Send message"
                >
                  {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                </button>
              </form>
            </div>
          ) : null}
        </div>
      )}

      {/* Full-Screen Image Lightbox Modal */}
      {previewImage && (
        <div
          onClick={() => setPreviewImage(null)}
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4 cursor-pointer"
        >
          <button
            type="button"
            onClick={() => setPreviewImage(null)}
            className="absolute top-5 right-5 text-white/80 hover:text-white h-10 w-10 rounded-full bg-white/10 flex items-center justify-center"
          >
            <X className="h-6 w-6" />
          </button>
          <img
            src={previewImage}
            alt="Medical Scan"
            className="max-h-[85vh] max-w-[90vw] object-contain rounded-xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
