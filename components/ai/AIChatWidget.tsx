"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  X,
  Send,
  Bot,
  Sparkles,
  Minimize2,
  AlertTriangle,
  RotateCcw,
  Mic,
  MicOff,
  Stethoscope,
  Search,
  Pill,
  Hospital,
  ChevronDown,
} from "lucide-react";
import { usePathname } from "next/navigation";
import ReactMarkdown from "react-markdown";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
}

const QUICK_SUGGESTIONS = [
  { label: "Check symptoms", icon: Stethoscope, prompt: "Can you help me analyze mild fever, sore throat, and fatigue?" },
  { label: "Find a doctor", icon: Search, prompt: "How do I find and book an appointment with a verified cardiologist or physician on CuraLink?" },
  { label: "Medication advice", icon: Pill, prompt: "What are general precautions when taking prescribed antibiotics and paracetamol?" },
  { label: "Hospital OPD triage", icon: Hospital, prompt: "How does CuraLink generate instant OPD tokens for offline hospital visits?" },
];

export function AIChatWidget() {
  const pathname = usePathname();
  const [mounted, setMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [hasUnreadAlert, setHasUnreadAlert] = useState(true);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "Hello! I am your **CuraLink AI Medical Assistant**, powered by Google Gemini.\n\nI can help you with:\n• **Clinical triage & symptom checks**\n• **Finding & booking verified doctors**\n• **Medication precautions & hospital OPD passes**\n\nHow can I help you today?",
    },
  ]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  useEffect(() => {
    if (isOpen && inputRef.current) {
      setTimeout(() => inputRef.current?.focus(), 250);
      setHasUnreadAlert(false);
    }
  }, [isOpen]);

  // Voice dictation setup
  const toggleSpeechRecognition = () => {
    if (typeof window === "undefined") return;

    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      alert("Voice input is not supported in this browser. Please use Chrome, Edge, or Safari.");
      return;
    }

    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = "en-IN";

      recognition.onstart = () => setIsListening(true);
      recognition.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        if (transcript) {
          setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      recognition.onerror = () => setIsListening(false);
      recognition.onend = () => setIsListening(false);

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsListening(false);
    }
  };

  const clearChat = () => {
    setMessages([
      {
        id: "welcome",
        role: "assistant",
        content:
          "Conversation cleared! I am your **CuraLink AI Medical Assistant**.\n\nAsk me about your symptoms, medications, or booking appointments with specialists.",
      },
    ]);
    setInput("");
  };

  const handleSendMessage = useCallback(
    async (textToSend: string) => {
      const trimmed = textToSend.trim();
      if (!trimmed || isLoading) return;

      const userMsg: ChatMessage = {
        id: `usr_${Date.now()}`,
        role: "user",
        content: trimmed,
      };

      setMessages((prev) => [...prev, userMsg]);
      setInput("");
      setIsLoading(true);

      try {
        const res = await fetch("/api/ai/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: [...messages, userMsg]
              .filter((m) => m.id !== "welcome")
              .map((m) => ({
                role: m.role,
                content: m.content,
              })),
          }),
        });

        if (!res.ok) {
          throw new Error("Unable to connect to AI assistant");
        }

        const reader = res.body?.getReader();
        const decoder = new TextDecoder();
        let fullText = "";

        const assistantMsgId = `ai_${Date.now()}`;
        setMessages((prev) => [
          ...prev,
          { id: assistantMsgId, role: "assistant", content: "" },
        ]);

        if (reader) {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            const chunk = decoder.decode(value, { stream: true });
            fullText += chunk;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, content: fullText } : m
              )
            );
          }
        }

        if (!fullText) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    content:
                      "I'm here to help! Could you please describe your health concern or question?",
                  }
                : m
            )
          );
        }
      } catch (err: any) {
        setMessages((prev) => [
          ...prev,
          {
            id: `ai_err_${Date.now()}`,
            role: "assistant",
            content: `I apologize, but I could not process your query at this moment. You can also visit our dedicated [AI Symptom Checker](/symptom-checker) or [Find Verified Doctors](/find-doctor) directly.`,
          },
        ]);
      } finally {
        setIsLoading(false);
      }
    },
    [isLoading, messages]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleSendMessage(input);
  };

  // Don't render until mounted on client to prevent SSR hydration mismatches
  if (!mounted) return null;

  // Hide floating widget during active video consultation to avoid overlaying controls
  if (pathname?.startsWith("/consultation/")) return null;

  return (
    <div className="print:hidden">
      {/* ── Circular Floating Launcher Button (Bottom Right Corner) ── */}
      {!isOpen && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-3">
          {/* Interactive Speech Bubble Prompt */}
          {hasUnreadAlert && (
            <div
              onClick={() => setIsOpen(true)}
              className="group hidden sm:flex items-center gap-2 rounded-2xl border border-[#006D77]/25 dark:border-white/10 bg-white/95 dark:bg-[#071626]/95 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 shadow-[0_8px_24px_-4px_rgba(0,0,0,0.12)] backdrop-blur-md cursor-pointer transition-all hover:scale-[1.02] animate-bounce [animation-duration:3s]"
            >
              <span className="flex h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>
                Need health help? <strong className="text-[#006D77] dark:text-[#83C5BE]">Ask CuraLink AI</strong>
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setHasUnreadAlert(false);
                }}
                className="ml-1 text-slate-400 hover:text-slate-600 dark:hover:text-white"
                aria-label="Dismiss alert"
              >
                <X size={12} />
              </button>
            </div>
          )}

          {/* Premium Circular Launcher Button */}
          <div className="group relative flex items-center justify-center">
            {/* Ambient Pulsing Aura Glow */}
            <div className="absolute -inset-1 rounded-full bg-gradient-to-tr from-[#006D77] via-[#83C5BE] to-[#0A8894] blur-md opacity-75 group-hover:opacity-100 group-hover:blur-lg transition-all duration-300 animate-pulse pointer-events-none" />

            <button
              type="button"
              onClick={() => setIsOpen(true)}
              id="ai-assistant-launcher-btn"
              className="relative flex h-14 w-14 sm:h-15 sm:w-15 items-center justify-center rounded-full bg-gradient-to-br from-[#006D77] via-[#0A7B87] to-[#042832] text-white shadow-[0_16px_36px_-6px_rgba(0,109,119,0.55)] border-2 border-[#83C5BE]/60 group-hover:border-white transition-all duration-300 group-hover:scale-105 active:scale-95 cursor-pointer"
              aria-label="Open CuraLink AI Health Assistant"
              title="Open CuraLink AI Health Assistant"
            >
              {/* Concentric subtle inner ring */}
              <div className="absolute inset-1 rounded-full border border-white/20 pointer-events-none" />

              {/* Bot Icon with Sparkle */}
              <div className="relative flex items-center justify-center">
                <Bot className="h-7 w-7 text-white drop-shadow-[0_2px_8px_rgba(255,255,255,0.4)] transition-transform duration-300 group-hover:rotate-12 group-hover:scale-110" />
                <Sparkles className="absolute -top-1.5 -right-1.5 h-3.5 w-3.5 text-amber-300 animate-pulse" />
              </div>

              {/* Live Online Badge Beacon */}
              <span className="absolute top-0 right-0 flex h-3.5 w-3.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-80" />
                <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-emerald-500 ring-2 ring-white dark:ring-[#071626]" />
              </span>
            </button>
          </div>
        </div>
      )}

      {/* ── Active Chat Window Panel ── */}
      {isOpen && (
        <div
          role="dialog"
          aria-label="CuraLink AI Assistant Chat Window"
          className="fixed bottom-5 right-5 z-50 flex flex-col w-[380px] max-w-[calc(100vw-2rem)] h-[580px] max-h-[calc(100vh-5rem)] rounded-3xl border border-[#006D77]/30 dark:border-white/15 bg-white dark:bg-[#071626] shadow-[0_24px_64px_-12px_rgba(0,0,0,0.35)] overflow-hidden backdrop-blur-2xl transition-all duration-200 animate-in fade-in slide-in-from-bottom-5 duration-300"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-white/10 bg-gradient-to-r from-[#006D77] via-[#034C55] to-[#0B1F33] px-4 py-3 text-white">
            <div className="flex items-center gap-2.5">
              <div className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 border border-[#83C5BE]/30 backdrop-blur-md">
                <Bot className="h-5 w-5 text-[#83C5BE]" />
                <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-[#006D77]" />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <h3 className="text-sm font-bold tracking-tight text-white leading-tight">
                    CuraLink AI
                  </h3>
                  <span className="rounded-full bg-emerald-500/25 px-1.5 py-0.2 text-[9px] font-bold text-emerald-300 border border-emerald-400/30">
                    Gemini Live
                  </span>
                </div>
                <p className="text-[10px] text-slate-300">
                  Clinical Intake &amp; Health Concierge
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={clearChat}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
                title="Restart chat"
                aria-label="Restart chat"
              >
                <RotateCcw size={14} />
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
                title="Minimize chat"
                aria-label="Minimize chat"
              >
                <Minimize2 size={14} />
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
                title="Close chat"
                aria-label="Close chat"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* Messages Container */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3.5 bg-[#F8FAFC] dark:bg-[#050E18]">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex gap-2.5 ${m.role === "user" ? "justify-end" : "justify-start"}`}
              >
                {m.role === "assistant" && (
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#006D77]/10 dark:bg-[#83C5BE]/15 text-[#006D77] dark:text-[#83C5BE] border border-[#006D77]/20">
                    <Bot className="h-4 w-4" />
                  </div>
                )}
                <div
                  className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    m.role === "user"
                      ? "bg-gradient-to-r from-[#006D77] to-[#00545C] text-white rounded-br-xs shadow-sm"
                      : "bg-white dark:bg-[#0B1F33] text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-white/10 rounded-bl-xs shadow-xs"
                  }`}
                >
                  {m.role === "assistant" ? (
                    <div className="prose-xs prose-slate dark:prose-invert max-w-none [&>p]:mb-1.5 [&>p:last-child]:mb-0 [&>ul]:mb-1.5 [&>ul]:pl-3.5 [&>ul>li]:text-[12px] [&>strong]:text-[#006D77] dark:[&>strong]:text-[#83C5BE]">
                      <ReactMarkdown>{m.content}</ReactMarkdown>
                    </div>
                  ) : (
                    <p className="whitespace-pre-line font-medium">{m.content}</p>
                  )}
                </div>
              </div>
            ))}

            {/* Quick Prompt Suggestion Chips (rendered when messages count is low) */}
            {messages.length <= 2 && !isLoading && (
              <div className="pt-2">
                <p className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 mb-2 px-1">
                  Suggested inquiries:
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {QUICK_SUGGESTIONS.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => handleSendMessage(item.prompt)}
                        className="flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/10 bg-white/90 dark:bg-[#0B1F33] p-2 text-left text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-[#006D77] dark:hover:border-[#83C5BE] hover:bg-[#006D77]/5 transition-all cursor-pointer shadow-2xs"
                      >
                        <Icon size={13} className="text-[#006D77] dark:text-[#83C5BE] shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Typing Loader Indicator */}
            {isLoading && (
              <div className="flex gap-2.5 justify-start items-center">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#006D77]/10 dark:bg-[#83C5BE]/15 text-[#006D77] dark:text-[#83C5BE]">
                  <Bot className="h-4 w-4 animate-pulse" />
                </div>
                <div className="flex items-center gap-1.5 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1F33] px-3.5 py-2 shadow-xs">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#006D77] dark:bg-[#83C5BE] animate-bounce [animation-delay:0ms]" />
                  <span className="h-1.5 w-1.5 rounded-full bg-[#006D77] dark:bg-[#83C5BE] animate-bounce [animation-delay:150ms]" />
                  <span className="h-1.5 w-1.5 rounded-full bg-[#006D77] dark:bg-[#83C5BE] animate-bounce [animation-delay:300ms]" />
                  <span className="text-[11px] font-medium text-slate-400 pl-1">Consulting clinical AI...</span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Clinical Disclaimer Banner */}
          <div className="flex items-center gap-1.5 border-t border-slate-200/80 dark:border-white/10 bg-amber-50/80 dark:bg-amber-950/30 px-3 py-1.5 text-[10px] font-medium text-amber-800 dark:text-amber-300">
            <AlertTriangle className="h-3 w-3 shrink-0 text-amber-500" />
            <span className="truncate">AI guidance only. For medical emergencies call 112 immediately.</span>
          </div>

          {/* Input Box with Voice & Send */}
          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-2 border-t border-slate-200/80 dark:border-white/10 p-2.5 bg-white dark:bg-[#071626]"
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={isListening ? "Listening... Speak now" : "Ask health questions, symptoms, doctors..."}
              className={`flex-1 rounded-xl border bg-slate-50 dark:bg-[#0B1F33] px-3.5 py-2 text-xs text-[#0B1F33] dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-[#0B1F33] focus:outline-none focus:ring-2 focus:ring-[#006D77]/20 transition-all ${
                isListening
                  ? "border-emerald-500 ring-2 ring-emerald-500/20 bg-emerald-50/50"
                  : "border-slate-200 dark:border-white/10 focus:border-[#006D77] dark:focus:border-[#83C5BE]"
              }`}
              disabled={isLoading}
            />

            {/* Voice Dictation Button */}
            <button
              type="button"
              onClick={toggleSpeechRecognition}
              className={`flex h-8.5 w-8.5 items-center justify-center rounded-xl transition-all cursor-pointer ${
                isListening
                  ? "bg-rose-500 text-white animate-pulse"
                  : "bg-slate-100 hover:bg-slate-200 dark:bg-white/10 dark:hover:bg-white/15 text-slate-600 dark:text-slate-300"
              }`}
              title={isListening ? "Stop listening" : "Voice input"}
              aria-label="Voice input"
            >
              {isListening ? <MicOff size={14} /> : <Mic size={14} />}
            </button>

            {/* Send Button */}
            <button
              type="submit"
              disabled={isLoading || !input.trim()}
              className="flex h-8.5 w-8.5 items-center justify-center rounded-xl bg-gradient-to-r from-[#006D77] to-[#00545C] hover:from-[#005860] hover:to-[#00474F] text-white disabled:opacity-40 transition-all cursor-pointer shadow-xs active:scale-95 shrink-0"
              aria-label="Send message"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
