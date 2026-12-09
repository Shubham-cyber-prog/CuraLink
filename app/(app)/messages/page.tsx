"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Send,
  Video,
  Phone,
  MoreVertical,
  User,
  BellOff,
  Bell,
  Trash2,
  Star,
  Ban,
  ShieldCheck,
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
  RefreshCw,
  ArrowLeft,
  Mail,
  MapPin,
  Stethoscope,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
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

interface ConversationPreferences {
  muted: boolean;
  starred: boolean;
  blocked: boolean;
  blockedByMe: boolean;
  blockedByUserId?: string | null;
  clearedAt?: string | null;
}

interface ChatContact {
  id: string;
  name: string;
  subtitle: string;
  role: "DOCTOR" | "PATIENT";
  email?: string;
  phone?: string | null;
  specialty?: string;
  city?: string | null;
  experienceYears?: number | null;
  verificationStatus?: string | null;
  avatarUrl?: string;
  appointmentId?: string;
  date?: string;
  time?: string;
  status?: string;
  unreadCount?: number;
  lastMessagePreview?: string;
  lastMessageTime?: string;
  preferences: ConversationPreferences;
}

const DEFAULT_PREFS: ConversationPreferences = {
  muted: false,
  starred: false,
  blocked: false,
  blockedByMe: false,
  blockedByUserId: null,
  clearedAt: null,
};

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

function summarizeLastMessage(rawMsg: any): string {
  if (!rawMsg?.content) return "";
  const parsed = parseMessageContent(rawMsg.content);
  if (parsed.attachment && !parsed.text) {
    return parsed.attachment.type === "IMAGE"
      ? `Photo: ${parsed.attachment.name}`
      : `Document: ${parsed.attachment.name}`;
  }
  return parsed.text || "";
}

function ContactAvatar({
  src,
  name,
  sizeClass = "h-11 w-11",
}: {
  src?: string;
  name: string;
  sizeClass?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const initial = name.replace(/^Dr\.\s*/i, "").trim().charAt(0).toUpperCase() || "C";

  return (
    <div
      className={`${sizeClass} shrink-0 overflow-hidden rounded-2xl border border-slate-200/80 dark:border-white/[0.12] bg-gradient-to-br from-[#006D77]/15 to-[#83C5BE]/25 dark:from-[#006D77]/35 dark:to-[#0A8896]/25 flex items-center justify-center text-xs font-bold text-[#006D77] dark:text-[#83C5BE]`}
    >
      {src && !failed ? (
        <img
          src={src}
          alt={name}
          onError={() => setFailed(true)}
          className="h-full w-full object-cover object-top"
        />
      ) : (
        <span>{initial}</span>
      )}
    </div>
  );
}

export default function MessagesPage() {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [contacts, setContacts] = useState<ChatContact[]>([]);
  const [selectedContact, setSelectedContact] = useState<ChatContact | null>(null);
  const [mobilePane, setMobilePane] = useState<"list" | "chat">("list");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [realRxAttachments, setRealRxAttachments] = useState<MedicalAttachment[]>([]);
  const [input, setInput] = useState("");
  const [contactSearch, setContactSearch] = useState("");
  const [sidebarFilter, setSidebarFilter] = useState<"all" | "starred" | "unread">("all");
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [actionToast, setActionToast] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [wsStatus, setWsStatus] = useState<MessagesWsStatus>("connecting");
  const [isCounterpartTyping, setIsCounterpartTyping] = useState(false);
  const [selectedAttachment, setSelectedAttachment] = useState<MedicalAttachment | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  // 3-Dot Menu & Action Panels
  const [menuOpen, setMenuOpen] = useState(false);
  const [showContactDrawer, setShowContactDrawer] = useState(false);
  const [confirmAction, setConfirmAction] = useState<"clear" | "block" | "unblock" | null>(null);
  const [isProcessingAction, setIsProcessingAction] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const wsClientRef = useRef<MessagesWsClient | null>(null);
  const selectedContactRef = useRef<ChatContact | null>(null);
  const currentUserRef = useRef<any>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const consecutiveFetchFailuresRef = useRef(0);

  selectedContactRef.current = selectedContact;
  currentUserRef.current = currentUser;

  const showToast = useCallback((msg: string) => {
    setActionToast(msg);
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    toastTimeoutRef.current = setTimeout(() => setActionToast(null), 3200);
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Close 3-dot dropdown on outside click or Escape
  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [menuOpen]);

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
            role: isDocCounterpart ? "DOCTOR" : "PATIENT",
            email: conv.contact?.email || undefined,
            phone: conv.contact?.phone || null,
            specialty: conv.contact?.specialty || undefined,
            city: conv.contact?.city || null,
            experienceYears: conv.contact?.experienceYears ?? null,
            verificationStatus: conv.contact?.verificationStatus || null,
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
            lastMessagePreview: summarizeLastMessage(conv.lastMessage),
            lastMessageTime: conv.lastMessage?.createdAt
              ? new Date(conv.lastMessage.createdAt).toLocaleTimeString("en-IN", {
                  timeZone: "Asia/Kolkata",
                  hour: "2-digit",
                  minute: "2-digit",
                })
              : undefined,
            preferences: { ...DEFAULT_PREFS, ...(conv.preferences || {}) },
          };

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
        if (matched) {
          setSelectedContact(matched);
          setMobilePane("chat");
        } else if (list.length > 0) {
          setSelectedContact(list[0]);
        }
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

  useEffect(() => {
    loadContacts(false);
  }, [loadContacts]);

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

        const nextPrefs = data.preferences ? { ...DEFAULT_PREFS, ...data.preferences } : null;
        setContacts((prev) =>
          prev.map((c) =>
            c.appointmentId === apptId
              ? {
                  ...c,
                  unreadCount: 0,
                  preferences: nextPrefs || c.preferences,
                }
              : c
          )
        );
        if (nextPrefs && selectedContactRef.current?.appointmentId === apptId) {
          setSelectedContact((prev) => (prev ? { ...prev, preferences: nextPrefs } : prev));
        }
      }
    } catch (err: any) {
      consecutiveFetchFailuresRef.current += 1;
      if (consecutiveFetchFailuresRef.current >= 2) {
        setSendError(err?.message || "Connection interrupted. Syncing messages...");
      }
    }
  }, [mapServerMessage]);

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
          const previewText = summarizeLastMessage(event.message);
          const timeStr = new Date(event.message.createdAt || Date.now()).toLocaleTimeString("en-IN", {
            timeZone: "Asia/Kolkata",
            hour: "2-digit",
            minute: "2-digit",
          });

          if (event.appointmentId === activeApptId) {
            const mapped = mapServerMessage(event.message, viewer.id);
            setMessages((prev) => {
              if (prev.some((m) => m.id === mapped.id)) return prev;
              return [...prev, mapped];
            });
            setIsCounterpartTyping(false);
            setContacts((prev) =>
              prev.map((c) =>
                c.appointmentId === event.appointmentId
                  ? { ...c, lastMessagePreview: previewText, lastMessageTime: timeStr }
                  : c
              )
            );
          } else {
            let foundInContacts = false;
            setContacts((prev) =>
              prev.map((c) => {
                if (c.appointmentId === event.appointmentId) {
                  foundInContacts = true;
                  return {
                    ...c,
                    lastMessagePreview: previewText,
                    lastMessageTime: timeStr,
                    unreadCount: c.preferences.muted ? c.unreadCount || 0 : (c.unreadCount || 0) + 1,
                  };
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
        } else if (event.type === "conversation_blocked" && event.appointmentId) {
          const nextBlocked = Boolean(event.blocked);
          const blockedByMe = Boolean(nextBlocked && event.blockedByUserId === viewer.id);
          const applyBlock = (prefs: ConversationPreferences): ConversationPreferences => ({
            ...prefs,
            blocked: nextBlocked,
            blockedByMe,
            blockedByUserId: event.blockedByUserId || null,
          });
          setContacts((prev) =>
            prev.map((c) =>
              c.appointmentId === event.appointmentId ? { ...c, preferences: applyBlock(c.preferences) } : c
            )
          );
          if (selectedContactRef.current?.appointmentId === event.appointmentId) {
            setSelectedContact((prev) => (prev ? { ...prev, preferences: applyBlock(prev.preferences) } : prev));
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

  useEffect(() => {
    const apptId = selectedContact?.appointmentId || null;
    wsClientRef.current?.subscribe(apptId);
    setIsCounterpartTyping(false);
    setMenuOpen(false);
    setConfirmAction(null);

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

  const sendMessage = async (textToSend: string, attachToSend = selectedAttachment) => {
    if ((!textToSend.trim() && !attachToSend) || !selectedContact?.appointmentId || !currentUser || isSending) return;
    if (selectedContact.preferences.blocked) {
      setSendError(
        selectedContact.preferences.blockedByMe
          ? "Unblock this contact from the 3-dot menu to send messages."
          : "This conversation has been blocked."
      );
      return;
    }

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
      const timeStr = new Date(data.data.createdAt).toLocaleTimeString("en-IN", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
      });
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
            time: timeStr,
          },
        ];
      });
      setContacts((prev) =>
        prev.map((c) =>
          c.appointmentId === selectedContact.appointmentId
            ? { ...c, lastMessagePreview: summarizeLastMessage(data.data), lastMessageTime: timeStr }
            : c
        )
      );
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

  // ── 3-Dot Menu Actions (Persisted via Backend) ──
  const updateSelectedPrefsInState = (apptId: string, nextPrefs: ConversationPreferences, clearMessages = false) => {
    setContacts((prev) =>
      prev.map((c) =>
        c.appointmentId === apptId
          ? {
              ...c,
              preferences: nextPrefs,
              ...(clearMessages ? { lastMessagePreview: "", lastMessageTime: undefined } : {}),
            }
          : c
      )
    );
    setSelectedContact((prev) =>
      prev && prev.appointmentId === apptId
        ? {
            ...prev,
            preferences: nextPrefs,
            ...(clearMessages ? { lastMessagePreview: "", lastMessageTime: undefined } : {}),
          }
        : prev
    );
    if (clearMessages) {
      setMessages([]);
    }
  };

  const handleTogglePreference = async (field: "muted" | "starred") => {
    if (!selectedContact?.appointmentId || isProcessingAction) return;
    const apptId = selectedContact.appointmentId;
    const nextValue = !selectedContact.preferences[field];
    setMenuOpen(false);
    setIsProcessingAction(true);
    try {
      const res = await api.put(`/messages/conversations/${apptId}/preferences`, {
        [field]: nextValue,
      });
      if (!res?.success || !res.data) {
        throw new Error(res?.message || "Could not update conversation preference.");
      }
      updateSelectedPrefsInState(apptId, { ...DEFAULT_PREFS, ...res.data });
      if (field === "muted") {
        showToast(nextValue ? "Notifications muted for this chat" : "Notifications unmuted");
      } else {
        showToast(nextValue ? "Added to Starred contacts" : "Removed from Starred contacts");
      }
    } catch (err: any) {
      setSendError(err?.message || "Failed to update conversation settings.");
    } finally {
      setIsProcessingAction(false);
    }
  };

  const handleClearChatConfirmed = async () => {
    if (!selectedContact?.appointmentId || isProcessingAction) return;
    const apptId = selectedContact.appointmentId;
    setIsProcessingAction(true);
    try {
      const res = await api.post(`/messages/conversations/${apptId}/clear`, {});
      if (!res?.success || !res.data) {
        throw new Error(res?.message || "Could not clear chat.");
      }
      updateSelectedPrefsInState(apptId, { ...DEFAULT_PREFS, ...res.data }, true);
      setConfirmAction(null);
      showToast("Chat history cleared for your view");
    } catch (err: any) {
      setSendError(err?.message || "Failed to clear chat messages.");
    } finally {
      setIsProcessingAction(false);
    }
  };

  const handleBlockConfirmed = async (blocked: boolean) => {
    if (!selectedContact?.appointmentId || isProcessingAction) return;
    const apptId = selectedContact.appointmentId;
    setIsProcessingAction(true);
    try {
      const res = await api.put(`/messages/conversations/${apptId}/block`, { blocked });
      if (!res?.success || !res.data) {
        throw new Error(res?.message || "Could not update block status.");
      }
      updateSelectedPrefsInState(apptId, { ...DEFAULT_PREFS, ...res.data });
      setConfirmAction(null);
      showToast(blocked ? `${selectedContact.name} blocked` : `${selectedContact.name} unblocked`);
    } catch (err: any) {
      setSendError(err?.message || "Could not update block setting.");
    } finally {
      setIsProcessingAction(false);
    }
  };

  const handleLaunchCall = (mode: "video" | "voice") => {
    if (!selectedContact?.appointmentId) return;
    if (selectedContact.preferences.blocked) {
      setSendError("Unblock this contact before starting a call.");
      return;
    }
    if (selectedContact.status !== "CONFIRMED") {
      showToast("Calls open once your appointment is Confirmed.");
      return;
    }
    const targetUrl =
      mode === "voice"
        ? `/consultation/${selectedContact.appointmentId}?mode=voice`
        : `/consultation/${selectedContact.appointmentId}`;
    router.push(targetUrl);
  };

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    return contacts.filter((c) => {
      if (sidebarFilter === "starred" && !c.preferences.starred) return false;
      if (sidebarFilter === "unread" && !(c.unreadCount && c.unreadCount > 0)) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.subtitle.toLowerCase().includes(q) ||
        (c.lastMessagePreview || "").toLowerCase().includes(q)
      );
    });
  }, [contacts, contactSearch, sidebarFilter]);

  const starredCount = useMemo(
    () => contacts.filter((c) => c.preferences.starred).length,
    [contacts]
  );
  const unreadThreadsCount = useMemo(
    () => contacts.filter((c) => (c.unreadCount || 0) > 0).length,
    [contacts]
  );

  const quickReplies =
    currentUser?.role === "DOCTOR"
      ? [
          "Please join the call room when ready.",
          "Your digital prescription has been uploaded.",
          "Kindly share your latest BP / glucose reading.",
        ]
      : [
          "Hello Doctor, I am ready for the consultation.",
          "I have attached my latest lab report.",
          "Quick question about my prescribed dosage.",
        ];

  return (
    <div className="space-y-6">
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileChange}
        accept="image/*,.pdf,.doc,.docx,.txt"
        className="hidden"
      />

      {/* Modern Executive Direct Care Desk Header */}
      <div className="rounded-3xl border border-slate-200/80 dark:border-white/[0.08] bg-gradient-to-r from-white via-[#F6FBFC] to-white dark:from-[#0B1F33] dark:via-[#081A2C] dark:to-[#0B1F33] px-6 py-5 shadow-[0_6px_28px_-8px_rgba(11,31,51,0.08)] flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-[#006D77]/10 dark:bg-[#83C5BE]/15 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.12em] text-[#006D77] dark:text-[#83C5BE] mb-2">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Direct Care Desk</span>
          </div>
          <h1 className="font-serif text-2xl sm:text-3xl leading-tight font-normal tracking-[-0.015em] text-[#0B1F33] dark:text-white">
            Clinical Messages &amp; Telehealth Desk
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Encrypted patient–clinician desk with instant Voice &amp; HD Video calls, lab file sharing, and priority starring.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {actionToast && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#006D77] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm"
            >
              <span>{actionToast}</span>
            </motion.div>
          )}
          <div className="inline-flex items-center gap-2 rounded-full border border-slate-200/90 dark:border-white/[0.1] bg-white dark:bg-[#071320] px-3.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 shadow-2xs">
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
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 h-[620px] rounded-[28px] border border-slate-200/75 dark:border-white/[0.08] bg-white dark:bg-[#0B1F33] p-5">
          <div className="md:col-span-4 space-y-3">
            <Skeleton className="h-10 w-full rounded-full" />
            <Skeleton className="h-16 w-full rounded-2xl" />
            <Skeleton className="h-16 w-full rounded-2xl" />
          </div>
          <div className="md:col-span-8 space-y-3">
            <Skeleton className="h-14 w-full rounded-2xl" />
            <Skeleton className="h-80 w-full rounded-2xl" />
          </div>
        </div>
      ) : contacts.length === 0 ? (
        <div className="rounded-[28px] border border-slate-200/75 dark:border-white/[0.08] bg-white dark:bg-[#0B1F33] py-16 px-4 text-center shadow-[0_2px_16px_-4px_rgba(11,31,51,0.05)]">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F4F7F8] dark:bg-white/[0.06] text-[#006D77] dark:text-[#83C5BE] mx-auto mb-3">
            <MessageSquare className="h-6 w-6" />
          </div>
          <h3 className="font-serif text-xl text-[#0B1F33] dark:text-white">
            No conversations yet
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
            {currentUser?.role === "DOCTOR"
              ? "Conversations appear once patients book consultations with your practice."
              : "Direct Care messaging opens automatically after you book an appointment with a doctor."}
          </p>
          <Link
            href={currentUser?.role === "DOCTOR" ? "/doctor-dashboard" : "/find-doctor"}
            className="mt-5 inline-flex items-center h-10 px-5 rounded-full bg-[#006D77] hover:bg-[#005860] text-sm font-medium text-white shadow-sm"
          >
            {currentUser?.role === "DOCTOR" ? "Go to Dashboard" : "Book Appointment"}
          </Link>
        </div>
      ) : (
        <div className="relative grid grid-cols-1 md:grid-cols-12 h-[680px] rounded-[28px] border border-slate-200/80 dark:border-white/[0.1] bg-white dark:bg-[#0B1F33] overflow-hidden shadow-[0_12px_40px_-10px_rgba(11,31,51,0.12)]">
          {/* ─── LEFT SIDEBAR: CONVERSATIONS LIST ─── */}
          <div
            className={`md:col-span-4 border-b md:border-b-0 md:border-r border-slate-100 dark:border-white/[0.08] bg-[#F8FBFC] dark:bg-[#071320]/80 p-4 flex-col gap-3 overflow-hidden ${
              mobilePane === "chat" && selectedContact ? "hidden md:flex" : "flex"
            }`}
          >
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={contactSearch}
                onChange={(e) => setContactSearch(e.target.value)}
                placeholder="Search doctors, patients, messages..."
                className="w-full h-10 rounded-full border border-slate-200/90 dark:border-white/[0.1] bg-white dark:bg-[#0B1F33] pl-9 pr-4 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#006D77] focus:outline-none shadow-2xs"
              />
            </div>

            {/* Filter Pills */}
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: "all", label: `All (${contacts.length})` },
                  { id: "starred", label: `Starred (${starredCount})` },
                  { id: "unread", label: `Unread (${unreadThreadsCount})` },
                ] as const
              ).map((tab) => {
                const active = sidebarFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSidebarFilter(tab.id)}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-all cursor-pointer ${
                      active
                        ? "bg-[#006D77] text-white shadow-2xs"
                        : "bg-white dark:bg-white/[0.05] text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-white/[0.08] hover:border-[#006D77]/40"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5 flex-1 overflow-y-auto pr-0.5">
              {filteredContacts.length === 0 ? (
                <p className="text-center text-xs text-slate-400 py-8">
                  No matching conversations.
                </p>
              ) : (
                filteredContacts.map((c) => {
                  const isSelected = selectedContact?.id === c.id;
                  return (
                    <button
                      type="button"
                      key={c.id}
                      onClick={() => {
                        setSelectedContact(c);
                        setMobilePane("chat");
                      }}
                      className={`w-full text-left flex items-center gap-3 rounded-2xl p-3 border transition-all cursor-pointer ${
                        isSelected
                          ? "bg-white dark:bg-[#0B1F33] border-[#006D77]/35 dark:border-[#83C5BE]/35 shadow-sm ring-1 ring-[#006D77]/10"
                          : "border-transparent hover:bg-white/80 dark:hover:bg-white/[0.05]"
                      }`}
                    >
                      <div className="relative">
                        <ContactAvatar src={c.avatarUrl} name={c.name} sizeClass="h-11 w-11" />
                        {c.status === "CONFIRMED" && !c.preferences.blocked && (
                          <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#0B1F33]" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1 min-w-0">
                            <p className="text-sm font-semibold text-[#0B1F33] dark:text-white truncate">
                              {c.name}
                            </p>
                            {c.preferences.starred && (
                              <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" />
                            )}
                            {c.preferences.muted && (
                              <BellOff className="h-3 w-3 shrink-0 text-slate-400" />
                            )}
                          </div>
                          {c.lastMessageTime && (
                            <span className="text-[10px] text-slate-400 shrink-0">
                              {c.lastMessageTime}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {c.preferences.blocked
                              ? "Blocked conversation"
                              : c.lastMessagePreview || c.subtitle}
                          </p>
                          {(c.unreadCount ?? 0) > 0 && !c.preferences.muted && (
                            <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#006D77] px-1.5 text-[10px] font-bold text-white shrink-0">
                              {c.unreadCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* ─── RIGHT ACTIVE CHAT THREAD ─── */}
          {selectedContact ? (
            <div
              className={`md:col-span-8 flex-col h-full bg-white dark:bg-[#0B1F33] overflow-hidden ${
                mobilePane === "list" ? "hidden md:flex" : "flex"
              }`}
            >
              {/* Modern Chat Thread Toolbar */}
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-white/[0.08] px-4 sm:px-6 py-3.5 bg-white/95 dark:bg-[#0B1F33]/95 backdrop-blur-md">
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobilePane("list")}
                    className="md:hidden flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-white/[0.06] text-slate-600 dark:text-slate-300 cursor-pointer"
                    aria-label="Back to conversations"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowContactDrawer(true)}
                    className="flex items-center gap-3 min-w-0 text-left group cursor-pointer"
                  >
                    <ContactAvatar src={selectedContact.avatarUrl} name={selectedContact.name} sizeClass="h-10 w-10" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h3 className="font-serif text-lg leading-tight text-[#0B1F33] dark:text-white group-hover:text-[#006D77] dark:group-hover:text-[#83C5BE] transition-colors truncate">
                          {selectedContact.name}
                        </h3>
                        {selectedContact.preferences.starred && (
                          <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" />
                        )}
                        {selectedContact.preferences.muted && (
                          <BellOff className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {selectedContact.preferences.blocked ? (
                          <span className="text-rose-500 font-medium">Blocked conversation</span>
                        ) : isCounterpartTyping ? (
                          <span className="text-[#006D77] dark:text-[#83C5BE] font-medium">Typing...</span>
                        ) : selectedContact.date ? (
                          `${formatDateIST(selectedContact.date)}${selectedContact.time ? ` • ${selectedContact.time} IST` : ""}`
                        ) : (
                          selectedContact.subtitle
                        )}
                      </p>
                    </div>
                  </button>
                </div>

                {/* Voice Call + Video Call + 3-Dot Action Menu */}
                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                  {selectedContact.status === "PENDING" && (
                    <span className="hidden xl:inline-flex items-center gap-1 rounded-full border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                      <Clock className="h-3 w-3" />
                      Pending Slot
                    </span>
                  )}

                  {/* Voice Call Button */}
                  <button
                    type="button"
                    onClick={() => handleLaunchCall("voice")}
                    disabled={selectedContact.preferences.blocked}
                    title={
                      selectedContact.preferences.blocked
                        ? "Unblock contact to call"
                        : "Start encrypted voice call"
                    }
                    aria-label="Voice Call"
                    className="inline-flex h-9 w-9 sm:w-auto sm:px-3.5 items-center justify-center gap-1.5 rounded-full border border-slate-200 dark:border-white/[0.12] bg-slate-50/80 dark:bg-white/[0.05] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#006D77]/50 hover:text-[#006D77] dark:hover:text-[#83C5BE] disabled:opacity-45 transition-colors cursor-pointer"
                  >
                    <Phone className="h-3.5 w-3.5" />
                    <span className="hidden lg:inline">Voice Call</span>
                  </button>

                  {/* Video Call Button */}
                  <button
                    type="button"
                    onClick={() => handleLaunchCall("video")}
                    disabled={selectedContact.preferences.blocked}
                    title={
                      selectedContact.preferences.blocked
                        ? "Unblock contact to start video call"
                        : "Start HD WebRTC video call"
                    }
                    aria-label="Video Call"
                    className="inline-flex h-9 w-9 sm:w-auto sm:px-3.5 items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#006D77] to-[#0A8896] hover:from-[#005860] hover:to-[#08727e] text-xs font-semibold text-white shadow-xs disabled:opacity-45 transition-all cursor-pointer"
                  >
                    <Video className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Video Call</span>
                  </button>

                  {/* 3-Dot Overflow Menu */}
                  <div className="relative" ref={menuContainerRef}>
                    <button
                      type="button"
                      onClick={() => setMenuOpen((prev) => !prev)}
                      aria-label="Conversation options"
                      aria-expanded={menuOpen}
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200/80 dark:border-white/[0.12] bg-white dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>

                    <AnimatePresence>
                      {menuOpen && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.95, y: -4 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          exit={{ opacity: 0, scale: 0.95, y: -4 }}
                          transition={{ duration: 0.14 }}
                          className="absolute right-0 mt-2 w-56 rounded-2xl border border-slate-200/90 dark:border-white/[0.12] bg-white dark:bg-[#081726] p-1.5 shadow-2xl z-30"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpen(false);
                              setShowContactDrawer(true);
                            }}
                            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-white/[0.06] cursor-pointer"
                          >
                            <User className="h-4 w-4 text-[#006D77] dark:text-[#83C5BE]" />
                            <span>View Contact</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleTogglePreference("muted")}
                            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-white/[0.06] cursor-pointer"
                          >
                            {selectedContact.preferences.muted ? (
                              <>
                                <Bell className="h-4 w-4 text-emerald-500" />
                                <span>Unmute Notification</span>
                              </>
                            ) : (
                              <>
                                <BellOff className="h-4 w-4 text-slate-500" />
                                <span>Mute Notification</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleTogglePreference("starred")}
                            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-white/[0.06] cursor-pointer"
                          >
                            <Star
                              className={`h-4 w-4 ${
                                selectedContact.preferences.starred
                                  ? "fill-amber-400 text-amber-400"
                                  : "text-amber-500"
                              }`}
                            />
                            <span>
                              {selectedContact.preferences.starred ? "Remove Star" : "Add Star"}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setMenuOpen(false);
                              setConfirmAction("clear");
                            }}
                            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-white/[0.06] cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4 text-slate-500" />
                            <span>Clear Chat</span>
                          </button>

                          <div className="my-1 border-t border-slate-100 dark:border-white/[0.08]" />

                          {(!selectedContact.preferences.blocked || selectedContact.preferences.blockedByMe) && (
                            <button
                              type="button"
                              onClick={() => {
                                setMenuOpen(false);
                                setConfirmAction(selectedContact.preferences.blocked ? "unblock" : "block");
                              }}
                              className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold cursor-pointer ${
                                selectedContact.preferences.blocked
                                  ? "text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                                  : "text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                              }`}
                            >
                              {selectedContact.preferences.blocked ? (
                                <>
                                  <ShieldCheck className="h-4 w-4" />
                                  <span>Unblock Contact</span>
                                </>
                              ) : (
                                <>
                                  <Ban className="h-4 w-4" />
                                  <span>Block Contact</span>
                                </>
                              )}
                            </button>
                          )}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </div>

              {/* Inline Confirmation Bar for Clear Chat / Block */}
              <AnimatePresence>
                {confirmAction && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="border-b border-amber-200 dark:border-amber-800/60 bg-amber-50/90 dark:bg-amber-950/40 px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <p className="font-medium text-amber-900 dark:text-amber-200">
                      {confirmAction === "clear"
                        ? "Clear all messages from your view? Clinical consultation records remain safely archived."
                        : confirmAction === "block"
                        ? `Block ${selectedContact.name}? Neither participant can send messages while blocked.`
                        : `Unblock ${selectedContact.name} to resume messaging and calls?`}
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isProcessingAction}
                        onClick={() => setConfirmAction(null)}
                        className="rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-[#0B1F33] px-3 py-1.5 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isProcessingAction}
                        onClick={() => {
                          if (confirmAction === "clear") handleClearChatConfirmed();
                          else if (confirmAction === "block") handleBlockConfirmed(true);
                          else handleBlockConfirmed(false);
                        }}
                        className={`rounded-lg px-3 py-1.5 font-semibold text-white cursor-pointer ${
                          confirmAction === "unblock"
                            ? "bg-emerald-600 hover:bg-emerald-700"
                            : "bg-rose-600 hover:bg-rose-700"
                        }`}
                      >
                        {isProcessingAction
                          ? "Updating..."
                          : confirmAction === "clear"
                          ? "Clear Chat"
                          : confirmAction === "block"
                          ? "Confirm Block"
                          : "Unblock"}
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Messages Feed */}
              <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-3.5 bg-gradient-to-b from-[#F7FAFB] to-[#F1F6F8] dark:from-[#071320] dark:to-[#050E18]">
                {messages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full text-center text-slate-400 p-6">
                    <div className="h-12 w-12 rounded-2xl bg-white dark:bg-[#0B1F33] border border-slate-200/80 dark:border-white/[0.08] flex items-center justify-center mb-3 shadow-xs">
                      <MessageSquare className="h-5 w-5 text-[#006D77] dark:text-[#83C5BE]" />
                    </div>
                    <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                      Direct Care Encryption Active
                    </p>
                    <p className="text-xs mt-1 max-w-xs">
                      Send symptoms, prescription PDFs, or lab reports directly to {selectedContact.name}.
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
                            ? "bg-gradient-to-br from-[#006D77] to-[#0A8896] text-white rounded-br-sm shadow-sm"
                            : "bg-white dark:bg-[#0B1F33] text-[#0B1F33] dark:text-slate-100 border border-slate-200/80 dark:border-white/[0.08] rounded-bl-sm shadow-2xs"
                        }`}
                      >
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

              {sendError && (
                <div className="px-4 py-2 bg-rose-50 dark:bg-rose-950/40 border-t border-rose-200 dark:border-rose-900 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{sendError}</span>
                </div>
              )}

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

              {/* Blocked Banner OR Normal Input Composer */}
              {selectedContact.preferences.blocked ? (
                <div className="p-4 bg-slate-50 dark:bg-[#071320] border-t border-slate-200/80 dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                    <Ban className="h-4 w-4 text-rose-500 shrink-0" />
                    <span>
                      {selectedContact.preferences.blockedByMe
                        ? `You blocked ${selectedContact.name}. Unblock to resume chat or calls.`
                        : "This conversation has been blocked and messaging is disabled."}
                    </span>
                  </div>
                  {selectedContact.preferences.blockedByMe && (
                    <button
                      type="button"
                      onClick={() => handleBlockConfirmed(false)}
                      disabled={isProcessingAction}
                      className="rounded-full bg-[#006D77] hover:bg-[#005860] px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      Unblock Contact
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/* Quick Actions & Prescriptions Bar */}
                  <div className="px-4 pt-2.5 pb-1 bg-white dark:bg-[#0B1F33] border-t border-slate-100 dark:border-white/[0.06] flex items-center gap-2 overflow-x-auto">
                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() => fileInputRef.current?.click()}
                      className="whitespace-nowrap shrink-0 rounded-full border border-teal-200/80 dark:border-teal-800/80 bg-teal-50/70 dark:bg-teal-950/40 px-3 py-1 text-[11px] font-semibold text-[#006D77] dark:text-[#83C5BE] hover:bg-teal-100 transition-colors flex items-center gap-1 cursor-pointer"
                    >
                      <Paperclip className="h-3 w-3" />
                      <span>Attach File</span>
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

                  {/* Composer */}
                  <form
                    onSubmit={handleSend}
                    className="flex items-center gap-2 p-4 pt-2 bg-white dark:bg-[#0B1F33]"
                  >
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
                      placeholder={`Message ${selectedContact.name}...`}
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
                </>
              )}
            </div>
          ) : null}
        </div>
      )}

      {/* ─── VIEW CONTACT DETAILS MODAL / DRAWER ─── */}
      <AnimatePresence>
        {showContactDrawer && selectedContact && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShowContactDrawer(false)}
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-3xl border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#0B1F33] p-6 shadow-2xl space-y-5"
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3.5">
                  <ContactAvatar src={selectedContact.avatarUrl} name={selectedContact.name} sizeClass="h-16 w-16" />
                  <div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-teal-500/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#006D77] dark:text-[#83C5BE]">
                      {selectedContact.role === "DOCTOR" ? "Verified Doctor" : "Patient"}
                    </span>
                    <h3 className="mt-1 font-serif text-xl text-[#0B1F33] dark:text-white">
                      {selectedContact.name}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {selectedContact.specialty || selectedContact.subtitle}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowContactDrawer(false)}
                  className="h-8 w-8 rounded-full hover:bg-slate-100 dark:hover:bg-white/[0.08] flex items-center justify-center text-slate-500 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="rounded-2xl border border-slate-100 dark:border-white/[0.08] bg-[#F8FBFC] dark:bg-[#071320] p-4 space-y-3 text-xs">
                {selectedContact.email && (
                  <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-300">
                    <Mail className="h-4 w-4 text-[#006D77] dark:text-[#83C5BE] shrink-0" />
                    <span className="truncate">{selectedContact.email}</span>
                  </div>
                )}
                {selectedContact.phone && (
                  <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-300">
                    <Phone className="h-4 w-4 text-[#006D77] dark:text-[#83C5BE] shrink-0" />
                    <span>{selectedContact.phone}</span>
                  </div>
                )}
                {selectedContact.city && (
                  <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-300">
                    <MapPin className="h-4 w-4 text-[#006D77] dark:text-[#83C5BE] shrink-0" />
                    <span>{selectedContact.city}</span>
                  </div>
                )}
                {selectedContact.experienceYears != null && selectedContact.role === "DOCTOR" && (
                  <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-300">
                    <Stethoscope className="h-4 w-4 text-[#006D77] dark:text-[#83C5BE] shrink-0" />
                    <span>{selectedContact.experienceYears}+ yrs clinical experience</span>
                  </div>
                )}
                {selectedContact.date && (
                  <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-300">
                    <Calendar className="h-4 w-4 text-[#006D77] dark:text-[#83C5BE] shrink-0" />
                    <span>
                      Next Appointment: {formatDateIST(selectedContact.date)}
                      {selectedContact.time ? ` • ${selectedContact.time} IST` : ""}
                    </span>
                  </div>
                )}
              </div>

              {/* Quick Actions Inside Contact Card */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleTogglePreference("starred")}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/[0.1] py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.05] cursor-pointer"
                >
                  <Star
                    className={`h-3.5 w-3.5 ${
                      selectedContact.preferences.starred ? "fill-amber-400 text-amber-400" : "text-amber-500"
                    }`}
                  />
                  <span>{selectedContact.preferences.starred ? "Starred" : "Add Star"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleTogglePreference("muted")}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/[0.1] py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.05] cursor-pointer"
                >
                  {selectedContact.preferences.muted ? (
                    <>
                      <Bell className="h-3.5 w-3.5 text-emerald-500" />
                      <span>Unmute</span>
                    </>
                  ) : (
                    <>
                      <BellOff className="h-3.5 w-3.5 text-slate-500" />
                      <span>Mute</span>
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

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
