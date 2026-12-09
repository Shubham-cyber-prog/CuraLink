"use client";

import React, { useEffect, useState, useRef, useCallback } from "react";
import Link from "next/link";
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  MonitorUp,
  MonitorOff,
  PhoneOff,
  MessageSquare,
  Users,
  ShieldCheck,
  Lock,
  Clock,
  AlertTriangle,
  Maximize2,
  Minimize2,
  ChevronUp,
  Copy,
  Check,
  Send,
  Hand,
  Activity,
  FileText,
  ArrowLeft,
  Loader2,
  LayoutGrid,
  PictureInPicture2,
  Wifi,
  FlipHorizontal,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import {
  ConsultationSignalingClient,
  RoomPeerInfo,
  SignalingEvent,
} from "@/lib/webrtc-signaling";
import { QuickPatientChartDrawer } from "@/components/doctor/QuickPatientChartDrawer";

export interface ConsultationRoomData {
  roomName: string;
  roomUrl: string;
  token?: string;
  provider?: string;
  wsPath?: string;
  iceServers?: RTCIceServer[];
  userName?: string;
  patientName?: string;
  activePeers?: RoomPeerInfo[];
  isDoctor: boolean;
  doctor?: {
    id: string;
    name: string;
    specialty: string;
  };
  appointment: {
    id: string;
    doctorId: string;
    userId: string;
    date: string;
    time: string;
    status: string;
    consultationStatus?: string;
  };
}

interface ChatMessageItem {
  id: string;
  senderName: string;
  senderRole: string;
  content: string;
  createdAt: string;
  isSelf: boolean;
}

interface VideoConsultationStudioProps {
  appointmentId: string;
  roomData: ConsultationRoomData;
  autoJoin?: boolean;
  initialMode?: "video" | "voice";
  onCallCompleted: (durationSeconds: number) => void;
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun2.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];

export function VideoConsultationStudio({
  appointmentId,
  roomData,
  autoJoin = false,
  initialMode = "video",
  onCallCompleted,
}: VideoConsultationStudioProps) {
  const isVoiceMode = initialMode === "voice";
  const doctorName = roomData.doctor?.name?.startsWith("Dr.")
    ? roomData.doctor.name
    : `Dr. ${roomData.doctor?.name || "Clinician"}`;
  const doctorSpecialty = roomData.doctor?.specialty || "Telehealth Specialist";
  const patientName = roomData.patientName || (!roomData.isDoctor ? roomData.userName : "Patient") || "Patient";
  const selfName = roomData.userName || (roomData.isDoctor ? doctorName : patientName);
  const remoteFallbackName = roomData.isDoctor ? patientName : doctorName;

  // Entry state: lobby vs active call
  const [hasJoinedCall, setHasJoinedCall] = useState(autoJoin);
  const [peerId, setPeerId] = useState<string | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [cameraOn, setCameraOn] = useState(!isVoiceMode);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [mirrorSelf, setMirrorSelf] = useState(true);

  // Device selection
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedVideoId, setSelectedVideoId] = useState<string>("");
  const [selectedAudioId, setSelectedAudioId] = useState<string>("");
  const [showDeviceMenu, setShowDeviceMenu] = useState<"audio" | "video" | null>(null);
  const [permissionNotice, setPermissionNotice] = useState<string | null>(null);
  const [isInitializingMedia, setIsInitializingMedia] = useState(true);

  // Audio activity metering
  const [localAudioLevel, setLocalAudioLevel] = useState(0);
  const [remoteAudioLevel, setRemoteAudioLevel] = useState(0);

  // Lobby pre-join presence
  const [lobbyPeers, setLobbyPeers] = useState<RoomPeerInfo[]>(roomData.activePeers || []);

  // In-call WebRTC & Signaling state
  const [transportMode, setTransportMode] = useState<"connecting" | "websocket" | "http-fallback">("connecting");
  const [remotePeer, setRemotePeer] = useState<RoomPeerInfo | null>(null);
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [webrtcState, setWebrtcState] = useState<RTCPeerConnectionState>("new");
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [callDuration, setCallDuration] = useState(0);
  const [layoutMode, setLayoutMode] = useState<"stage" | "grid">("stage");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [remoteReaction, setRemoteReaction] = useState<{ name: string; text: string } | null>(null);
  const [isHandRaised, setIsHandRaised] = useState(false);
  const [remoteHandRaised, setRemoteHandRaised] = useState<{ name: string; text: string } | null>(null);
  const reactionTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sidebars & Modals
  const [sideTab, setSideTab] = useState<"chat" | "people" | null>(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [isSendingChat, setIsSendingChat] = useState(false);
  const [showEndModal, setShowEndModal] = useState(false);
  const [isEndingCall, setIsEndingCall] = useState(false);
  const [showChartDrawer, setShowChartDrawer] = useState(false);

  // Refs
  const studioContainerRef = useRef<HTMLDivElement>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const signalingRef = useRef<ConsultationSignalingClient | null>(null);
  const remotePeerRef = useRef<RoomPeerInfo | null>(null);
  const makingOfferRef = useRef(false);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const micOnRef = useRef(micOn);
  const cameraOnRef = useRef(cameraOn);
  const isScreenSharingRef = useRef(isScreenSharing);

  useEffect(() => {
    setPeerId(`peer_${crypto.randomUUID()}`);
  }, []);

  useEffect(() => {
    micOnRef.current = micOn;
  }, [micOn]);

  useEffect(() => {
    cameraOnRef.current = cameraOn;
  }, [cameraOn]);

  useEffect(() => {
    isScreenSharingRef.current = isScreenSharing;
  }, [isScreenSharing]);

  const formatTimer = (seconds: number) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    if (hrs > 0) {
      return `${hrs}:${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
    }
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  // Attach MediaStream safely to active <video> elements when views mount/switch
  const bindVideoRefs = useCallback(() => {
    if (localVideoRef.current) {
      const targetStream = isScreenSharingRef.current && screenStreamRef.current
        ? screenStreamRef.current
        : localStreamRef.current;
      if (targetStream && localVideoRef.current.srcObject !== targetStream) {
        localVideoRef.current.srcObject = targetStream;
      }
    }
    if (remoteVideoRef.current && remoteStreamRef.current) {
      if (remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
        remoteVideoRef.current.srcObject = remoteStreamRef.current;
      }
    }
  }, []);

  useEffect(() => {
    bindVideoRefs();
  }, [hasJoinedCall, remotePeer, layoutMode, sideTab, hasRemoteVideo, isScreenSharing, cameraOn, bindVideoRefs]);

  // 1. Initialize Local Camera + Microphone cleanly (Never blocks user if webcam missing; voice mode acquires audio-only until camera toggled on)
  const startLocalMedia = useCallback(
    async (videoDeviceId?: string, audioDeviceId?: string, forceVideo = false) => {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setPermissionNotice("Browser media API unavailable. Joining in audio/chat listen mode.");
        setCameraOn(false);
        setMicOn(false);
        setIsInitializingMedia(false);
        return null;
      }

      setIsInitializingMedia(true);
      setPermissionNotice(null);

      // Stop old preview tracks cleanly
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
      }

      const wantVideo = forceVideo || cameraOnRef.current;

      const videoConstraint: boolean | MediaTrackConstraints = !wantVideo
        ? false
        : videoDeviceId
        ? { deviceId: { exact: videoDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } }
        : { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 }, facingMode: "user" };

      const audioConstraint: boolean | MediaTrackConstraints = audioDeviceId
        ? { deviceId: { exact: audioDeviceId }, echoCancellation: true, noiseSuppression: true }
        : { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

      let acquiredStream: MediaStream | null = null;
      let camAvailable = wantVideo;
      let micAvailable = true;

      try {
        acquiredStream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraint,
          audio: audioConstraint,
        });
      } catch {
        // Fallback 1: Audio-only (common on desktops without webcams)
        camAvailable = false;
        try {
          acquiredStream = await navigator.mediaDevices.getUserMedia({
            video: false,
            audio: audioConstraint,
          });
          if (wantVideo) {
            setPermissionNotice("No camera detected or camera blocked — connected cleanly in Voice + HD Screen mode.");
          }
        } catch {
          micAvailable = false;
          setPermissionNotice("Camera & microphone permissions unavailable — connected in View + Live Chat mode.");
        }
      }

      if (acquiredStream) {
        acquiredStream.getAudioTracks().forEach((t) => {
          t.enabled = micOnRef.current;
        });
        acquiredStream.getVideoTracks().forEach((t) => {
          t.enabled = cameraOnRef.current;
        });
        localStreamRef.current = acquiredStream;

        // If RTCPeerConnection is active, smoothly swap tracks via replaceTrack
        if (pcRef.current) {
          const senders = pcRef.current.getSenders();
          const newAudioTrack = acquiredStream.getAudioTracks()[0];
          const newVideoTrack = acquiredStream.getVideoTracks()[0];
          if (newAudioTrack) {
            const aSender = senders.find((s) => s.track?.kind === "audio");
            if (aSender) await aSender.replaceTrack(newAudioTrack);
            else pcRef.current.addTrack(newAudioTrack, acquiredStream);
          }
          if (newVideoTrack && !isScreenSharingRef.current) {
            const vSender = senders.find((s) => s.track?.kind === "video");
            if (vSender) await vSender.replaceTrack(newVideoTrack);
            else pcRef.current.addTrack(newVideoTrack, acquiredStream);
          }
        }
      }

      if (!camAvailable) setCameraOn(false);
      if (!micAvailable) setMicOn(false);

      // Enumerate available cameras & mics after permission grant
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const vids = devices.filter((d) => d.kind === "videoinput");
        const auds = devices.filter((d) => d.kind === "audioinput");
        setVideoDevices(vids);
        setAudioDevices(auds);
        if (!selectedVideoId && vids[0]?.deviceId) setSelectedVideoId(vids[0].deviceId);
        if (!selectedAudioId && auds[0]?.deviceId) setSelectedAudioId(auds[0].deviceId);
      } catch {}

      bindVideoRefs();
      setIsInitializingMedia(false);
      return acquiredStream;
    },
    [bindVideoRefs, selectedAudioId, selectedVideoId]
  );

  useEffect(() => {
    startLocalMedia();
    return () => {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2. Audio Volume Metering (Speaking Ring Animation)
  useEffect(() => {
    let rafId: number;
    let ctx: AudioContext | null = null;
    let localAnalyser: AnalyserNode | null = null;
    let remoteAnalyser: AnalyserNode | null = null;

    const setupAnalyzers = () => {
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return;
        ctx = new AudioCtx();

        if (localStreamRef.current && localStreamRef.current.getAudioTracks().length > 0) {
          const src = ctx.createMediaStreamSource(localStreamRef.current);
          localAnalyser = ctx.createAnalyser();
          localAnalyser.fftSize = 64;
          src.connect(localAnalyser);
        }

        if (remoteStreamRef.current && remoteStreamRef.current.getAudioTracks().length > 0) {
          const rSrc = ctx.createMediaStreamSource(remoteStreamRef.current);
          remoteAnalyser = ctx.createAnalyser();
          remoteAnalyser.fftSize = 64;
          rSrc.connect(remoteAnalyser);
        }
      } catch {}
    };

    setupAnalyzers();
    const buffer = new Uint8Array(32);

    const tick = () => {
      if (localAnalyser && micOnRef.current) {
        localAnalyser.getByteFrequencyData(buffer);
        const avg = buffer.reduce((s, v) => s + v, 0) / buffer.length;
        setLocalAudioLevel(avg);
      } else {
        setLocalAudioLevel(0);
      }

      if (remoteAnalyser) {
        remoteAnalyser.getByteFrequencyData(buffer);
        const avg = buffer.reduce((s, v) => s + v, 0) / buffer.length;
        setRemoteAudioLevel(avg);
      } else {
        setRemoteAudioLevel(0);
      }

      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      if (ctx && ctx.state !== "closed") {
        ctx.close().catch(() => {});
      }
    };
  }, [hasJoinedCall, micOn, hasRemoteVideo]);

  // 3. Lobby Presence Polling (shows if Doctor/Patient is already waiting before clicking Join!)
  useEffect(() => {
    if (hasJoinedCall) return;
    let active = true;

    const pollPresence = async () => {
      try {
        const res = await api.get(`/consultations/${appointmentId}/presence`);
        if (active && res?.success && Array.isArray(res.data?.peers)) {
          setLobbyPeers(res.data.peers);
        }
      } catch {}
    };

    pollPresence();
    const timer = setInterval(pollPresence, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [appointmentId, hasJoinedCall]);

  // 4. Load & Resync Persistent Consultation Chat History
  const loadChatHistory = useCallback(async () => {
    try {
      const res = await api.get("/messages", { params: { appointmentId, limit: 100 } });
      if (!res?.success || !Array.isArray(res.data)) return;
      const mapped: ChatMessageItem[] = res.data.map((m: any) => ({
        id: m.id,
        senderName: m.sender?.name || "Participant",
        senderRole: m.sender?.role || "USER",
        content: m.content,
        createdAt: m.createdAt,
        isSelf: roomData.isDoctor
          ? m.senderId !== roomData.appointment.userId
          : m.senderId === roomData.appointment.userId,
      }));
      setChatMessages((prev) => {
        const merged = [...mapped];
        for (const existing of prev) {
          if (
            existing.id.startsWith("msg_") &&
            !merged.some(
              (m) =>
                m.content === existing.content &&
                m.isSelf === existing.isSelf &&
                Math.abs(new Date(m.createdAt).getTime() - new Date(existing.createdAt).getTime()) < 60_000
            )
          ) {
            merged.push(existing);
          }
        }
        return merged;
      });
    } catch {
      // Non-fatal; retried on reconnect
    }
  }, [appointmentId, roomData.appointment.userId, roomData.isDoctor]);

  useEffect(() => {
    loadChatHistory();
  }, [loadChatHistory]);

  useEffect(() => {
    if (hasJoinedCall && transportMode === "websocket") {
      loadChatHistory();
    }
  }, [hasJoinedCall, transportMode, loadChatHistory]);

  // Auto-scroll chat
  useEffect(() => {
    if (sideTab === "chat") {
      setUnreadChatCount(0);
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [chatMessages, sideTab]);

  // 5. Call Timer
  useEffect(() => {
    if (!hasJoinedCall) return;
    const timer = setInterval(() => {
      setCallDuration((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [hasJoinedCall]);

  // 6. WebRTC RTCPeerConnection + Glare-Free Signaling Lifecycle
  const closePeerConnection = useCallback(() => {
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {}
      pcRef.current = null;
    }
    remoteStreamRef.current = null;
    pendingCandidatesRef.current = [];
    setHasRemoteVideo(false);
    setWebrtcState("new");
    setRttMs(null);
  }, []);

  const ensurePeerConnection = useCallback(
    (targetPeerId: string) => {
      if (pcRef.current && pcRef.current.signalingState !== "closed") {
        return pcRef.current;
      }

      const pc = new RTCPeerConnection({
        iceServers: roomData.iceServers?.length ? roomData.iceServers : DEFAULT_ICE_SERVERS,
        iceCandidatePoolSize: 4,
      });

      pcRef.current = pc;

      // Attach existing local audio/video (or active screen share) tracks
      if (localStreamRef.current) {
        const activeVideoTrack = isScreenSharingRef.current && screenStreamRef.current
          ? screenStreamRef.current.getVideoTracks()[0]
          : localStreamRef.current.getVideoTracks()[0];

        const audioTrack = localStreamRef.current.getAudioTracks()[0];
        if (audioTrack) pc.addTrack(audioTrack, localStreamRef.current);
        if (activeVideoTrack) {
          pc.addTrack(
            activeVideoTrack,
            isScreenSharingRef.current && screenStreamRef.current
              ? screenStreamRef.current
              : localStreamRef.current
          );
        }
      }

      const remoteStream = new MediaStream();
      remoteStreamRef.current = remoteStream;

      pc.ontrack = (event) => {
        if (event.streams && event.streams[0]) {
          event.streams[0].getTracks().forEach((track) => {
            if (!remoteStream.getTracks().some((t) => t.id === track.id)) {
              remoteStream.addTrack(track);
            }
          });
        } else if (event.track) {
          remoteStream.addTrack(event.track);
        }
        setHasRemoteVideo(true);
        bindVideoRefs();
      };

      pc.onicecandidate = (event) => {
        if (event.candidate && signalingRef.current) {
          signalingRef.current.send({
            type: "ice-candidate",
            targetPeerId,
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.onconnectionstatechange = () => {
        setWebrtcState(pc.connectionState);
        if (pc.connectionState === "connected") {
          for (const sender of pc.getSenders()) {
            if (sender.track?.kind === "video") {
              try {
                const params = sender.getParameters();
                if (!params.encodings || params.encodings.length === 0) {
                  params.encodings = [{}];
                }
                params.encodings[0].maxBitrate = 1_200_000;
                (params as any).degradationPreference = "balanced";
                sender.setParameters(params).catch(() => {});
              } catch {}
            }
          }
        }
        if (pc.connectionState === "failed") {
          try {
            pc.restartIce();
          } catch {}
        }
      };

      pc.onnegotiationneeded = async () => {
        if (makingOfferRef.current || pc.signalingState !== "stable") return;
        try {
          makingOfferRef.current = true;
          await pc.setLocalDescription();
          if (pc.localDescription && signalingRef.current) {
            signalingRef.current.send({
              type: "offer",
              targetPeerId,
              sdp: pc.localDescription,
            });
          }
        } catch (err) {
          console.warn("[WebRTC] Negotiation error:", err);
        } finally {
          makingOfferRef.current = false;
        }
      };

      return pc;
    },
    [bindVideoRefs, roomData.iceServers]
  );

  useEffect(() => {
    if (!hasJoinedCall || !peerId) return;

    const myPeerId = peerId;

    const handleSignalingEvent = async (event: SignalingEvent) => {
      if (event.type === "welcome") {
        if (event.peers && event.peers.length > 0) {
          const firstRemote = event.peers[0];
          setRemotePeer(firstRemote);
          remotePeerRef.current = firstRemote;

          // Deterministic initiator strictly symmetric with polite check (`myPeerId < remotePeerId`)
          const pc = ensurePeerConnection(firstRemote.peerId);
          const isInitiator = myPeerId > firstRemote.peerId;
          if (isInitiator) {
            try {
              makingOfferRef.current = true;
              const offer = await pc.createOffer({
                offerToReceiveAudio: true,
                offerToReceiveVideo: true,
              });
              await pc.setLocalDescription(offer);
              signalingRef.current?.send({
                type: "offer",
                targetPeerId: firstRemote.peerId,
                sdp: pc.localDescription,
              });
            } catch (err) {
              console.warn("[WebRTC] Initial offer error:", err);
            } finally {
              makingOfferRef.current = false;
            }
          }
        }
      } else if (event.type === "peer-joined") {
        setRemotePeer(event.peer);
        remotePeerRef.current = event.peer;
        const pc = ensurePeerConnection(event.peer.peerId);

        const isInitiator = myPeerId > event.peer.peerId;
        if (isInitiator) {
          try {
            makingOfferRef.current = true;
            const offer = await pc.createOffer({
              offerToReceiveAudio: true,
              offerToReceiveVideo: true,
            });
            await pc.setLocalDescription(offer);
            signalingRef.current?.send({
              type: "offer",
              targetPeerId: event.peer.peerId,
              sdp: pc.localDescription,
            });
          } catch (err) {
            console.warn("[WebRTC] Peer-joined offer error:", err);
          } finally {
            makingOfferRef.current = false;
          }
        }
      } else if (event.type === "peer-left") {
        if (remotePeerRef.current?.peerId === event.peerId) {
          setRemotePeer(null);
          remotePeerRef.current = null;
          setRemoteHandRaised(null);
          setRemoteReaction(null);
          closePeerConnection();
        }
      } else if (event.type === "media-state") {
        setRemotePeer((prev) =>
          prev && prev.peerId === event.peerId
            ? {
                ...prev,
                micOn: event.micOn,
                cameraOn: event.cameraOn,
                isScreenSharing: event.isScreenSharing,
              }
            : prev
        );
      } else if (event.type === "offer") {
        const pc = ensurePeerConnection(event.fromPeerId);
        if (!remotePeerRef.current) {
          const fallbackPeer: RoomPeerInfo = {
            peerId: event.fromPeerId,
            userId: "",
            name: event.fromName || remoteFallbackName,
            role: (event.fromRole as any) || (roomData.isDoctor ? "PATIENT" : "DOCTOR"),
            micOn: true,
            cameraOn: true,
            isScreenSharing: false,
          };
          setRemotePeer(fallbackPeer);
          remotePeerRef.current = fallbackPeer;
        }

        const polite = myPeerId < event.fromPeerId;
        const offerCollision = makingOfferRef.current || pc.signalingState !== "stable";
        if (offerCollision && !polite) {
          return;
        }

        try {
          await pc.setRemoteDescription(new RTCSessionDescription(event.sdp));
          for (const candidate of pendingCandidatesRef.current) {
            await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
          }
          pendingCandidatesRef.current = [];

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          signalingRef.current?.send({
            type: "answer",
            targetPeerId: event.fromPeerId,
            sdp: pc.localDescription,
          });
        } catch (err) {
          console.warn("[WebRTC] Handle offer error:", err);
        }
      } else if (event.type === "answer") {
        const pc = pcRef.current;
        if (!pc) return;
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(event.sdp));
          for (const candidate of pendingCandidatesRef.current) {
            await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
          }
          pendingCandidatesRef.current = [];
        } catch (err) {
          console.warn("[WebRTC] Handle answer error:", err);
        }
      } else if (event.type === "ice-candidate" && event.candidate) {
        const pc = pcRef.current;
        if (!pc || !pc.remoteDescription) {
          pendingCandidatesRef.current.push(event.candidate);
        } else {
          await pc.addIceCandidate(new RTCIceCandidate(event.candidate)).catch(() => {});
        }
      } else if (event.type === "chat") {
        setChatMessages((prev) => {
          if (prev.some((m) => m.id === event.id)) return prev;
          return [
            ...prev,
            {
              id: event.id,
              senderName: event.fromName,
              senderRole: event.fromRole,
              content: event.content,
              createdAt: event.createdAt,
              isSelf: false,
            },
          ];
        });
        setSideTab((curr) => {
          if (curr !== "chat") setUnreadChatCount((c) => c + 1);
          return curr;
        });
      } else if (event.type === "reaction") {
        if (reactionTimeoutRef.current) {
          clearTimeout(reactionTimeoutRef.current);
          reactionTimeoutRef.current = null;
        }
        const lowered =
          (event as any).handRaised === false ||
          String(event.reaction || "").toLowerCase().includes("lower");
        if (lowered) {
          setRemoteHandRaised(null);
          setRemoteReaction(null);
        } else {
          const payload = {
            name: event.fromName || remoteFallbackName,
            text: event.reaction || "Raised Hand / Ready",
          };
          setRemoteHandRaised(payload);
          setRemoteReaction(payload);
          reactionTimeoutRef.current = setTimeout(() => {
            setRemoteReaction(null);
          }, 10000);
        }
      }
    };

    const client = new ConsultationSignalingClient({
      appointmentId,
      token: roomData.token || "",
      peerId: myPeerId,
      wsPath: roomData.wsPath,
      micOn: micOnRef.current,
      cameraOn: cameraOnRef.current,
      onEvent: handleSignalingEvent,
      onTransportChange: setTransportMode,
    });

    signalingRef.current = client;
    client.start();

    return () => {
      client.close();
      signalingRef.current = null;
      closePeerConnection();
    };
  }, [
    hasJoinedCall,
    appointmentId,
    roomData.token,
    roomData.wsPath,
    roomData.isDoctor,
    remoteFallbackName,
    peerId,
    ensurePeerConnection,
    closePeerConnection,
  ]);

  // 7. WebRTC Network Telemetry (RTT Latency)
  useEffect(() => {
    if (!hasJoinedCall) return;
    const statsTimer = setInterval(async () => {
      const pc = pcRef.current;
      if (!pc || pc.connectionState !== "connected") return;
      try {
        const stats = await pc.getStats();
        stats.forEach((report) => {
          if (report.type === "candidate-pair" && report.state === "succeeded" && report.currentRoundTripTime) {
            setRttMs(Math.round(report.currentRoundTripTime * 1000));
          }
        });
      } catch {}
    }, 3000);
    return () => clearInterval(statsTimer);
  }, [hasJoinedCall]);

  // Toggle Mic & Broadcast state
  const toggleMic = () => {
    const next = !micOn;
    setMicOn(next);
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = next;
      });
    }
    signalingRef.current?.send({
      type: "media-state",
      micOn: next,
      cameraOn,
      isScreenSharing,
    });
  };

  // Toggle Camera & Broadcast state (acquires camera track dynamically if started in voice-only mode)
  const toggleCamera = async () => {
    const next = !cameraOn;
    setCameraOn(next);
    cameraOnRef.current = next;

    const existingVideoTracks = localStreamRef.current?.getVideoTracks() || [];
    if (next && existingVideoTracks.length === 0) {
      await startLocalMedia(selectedVideoId || undefined, selectedAudioId || undefined, true);
    } else if (localStreamRef.current) {
      existingVideoTracks.forEach((t) => {
        t.enabled = next;
      });
    }

    signalingRef.current?.send({
      type: "media-state",
      micOn,
      cameraOn: next,
      isScreenSharing,
    });
  };

  // Toggle Screen Sharing (replaceTrack cleanly on RTCPeerConnection)
  const toggleScreenShare = async () => {
    if (isScreenSharing) {
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
      }
      setIsScreenSharing(false);
      isScreenSharingRef.current = false;

      const camTrack = localStreamRef.current?.getVideoTracks()[0];
      if (pcRef.current && camTrack) {
        const vSender = pcRef.current.getSenders().find((s) => s.track?.kind === "video");
        if (vSender) await vSender.replaceTrack(camTrack);
      }
      signalingRef.current?.send({
        type: "media-state",
        micOn,
        cameraOn,
        isScreenSharing: false,
      });
      bindVideoRefs();
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 30 },
        audio: false,
      });
      const screenTrack = displayStream.getVideoTracks()[0];
      screenStreamRef.current = displayStream;
      setIsScreenSharing(true);
      isScreenSharingRef.current = true;

      if (pcRef.current && screenTrack) {
        const vSender = pcRef.current.getSenders().find((s) => s.track?.kind === "video");
        if (vSender) await vSender.replaceTrack(screenTrack);
        else pcRef.current.addTrack(screenTrack, displayStream);
      }

      signalingRef.current?.send({
        type: "media-state",
        micOn,
        cameraOn,
        isScreenSharing: true,
      });
      bindVideoRefs();

      screenTrack.onended = () => {
        setIsScreenSharing(false);
        isScreenSharingRef.current = false;
        const camTrack = localStreamRef.current?.getVideoTracks()[0];
        if (pcRef.current && camTrack) {
          const vSender = pcRef.current.getSenders().find((s) => s.track?.kind === "video");
          vSender?.replaceTrack(camTrack).catch(() => {});
        }
        signalingRef.current?.send({
          type: "media-state",
          micOn: micOnRef.current,
          cameraOn: cameraOnRef.current,
          isScreenSharing: false,
        });
        bindVideoRefs();
      };
    } catch {
      // User cancelled screen picker
    }
  };

  // Send In-Call Chat Message
  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = chatInput.trim();
    if (!content || isSendingChat) return;

    const tempId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nowIso = new Date().toISOString();

    setChatMessages((prev) => [
      ...prev,
      {
        id: tempId,
        senderName: selfName,
        senderRole: roomData.isDoctor ? "DOCTOR" : "PATIENT",
        content,
        createdAt: nowIso,
        isSelf: true,
      },
    ]);
    setChatInput("");

    // Instant signaling push to remote peer
    signalingRef.current?.send({
      type: "chat",
      id: tempId,
      content,
      createdAt: nowIso,
    });

    // Persist to PostgreSQL messages table
    setIsSendingChat(true);
    try {
      const saved = await api.post("/messages", { appointmentId, content, clientId: tempId });
      if (saved?.data?.id) {
        setChatMessages((prev) =>
          prev.map((m) => (m.id === tempId ? { ...m, id: saved.data.id, createdAt: saved.data.createdAt || m.createdAt } : m))
        );
      }
    } catch {
      setPermissionNotice("Message shown live in call, but failed to save to history. Please check connection.");
    } finally {
      setIsSendingChat(false);
    }
  };

  const handleCopyInviteLink = () => {
    if (typeof window === "undefined") return;
    navigator.clipboard?.writeText(window.location.href);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleToggleFullscreen = () => {
    if (!studioContainerRef.current) return;
    if (!document.fullscreenElement) {
      studioContainerRef.current.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const handleEndCallConfirm = async () => {
    setIsEndingCall(true);
    setShowEndModal(false);

    try {
      signalingRef.current?.close();
      closePeerConnection();
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop());
        screenStreamRef.current = null;
      }
    } finally {
      setIsEndingCall(false);
      onCallCompleted(callDuration);
    }
  };

  const initials = (name: string) =>
    name
      .replace(/^Dr\.\s*/i, "")
      .split(" ")
      .map((s) => s[0])
      .filter(Boolean)
      .slice(0, 2)
      .join("")
      .toUpperCase() || "CL";

  // -------------------------------------------------------------------
  // PRE-CALL LOBBY (GOOGLE MEET / MICROSOFT TEAMS GREENROOM — ZERO LOGIN)
  // -------------------------------------------------------------------
  if (!hasJoinedCall) {
    const otherLobbyPeer = lobbyPeers.find((p) => p.peerId !== peerId);

    return (
      <div className="mx-auto max-w-5xl py-6 px-4">
        {/* Top Navigation Strip */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <Link
            href={roomData.isDoctor ? "/doctor-dashboard" : "/appointments"}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to {roomData.isDoctor ? "Doctor Dashboard" : "Appointments"}</span>
          </Link>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/60 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>CuraLink Direct Live &bull; No External Login</span>
            </span>
          </div>
        </div>

        {/* Google Meet Two-Column Studio Lobby */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* LEFT: Live Video Preview Stage (7 cols) */}
          <div className="lg:col-span-7 space-y-3">
            <div
              className={`relative overflow-hidden rounded-[28px] bg-[#0B1220] aspect-video flex items-center justify-center shadow-2xl border-2 transition-colors ${
                localAudioLevel > 12 && micOn
                  ? "border-emerald-400/90 shadow-emerald-500/15"
                  : "border-slate-800"
              }`}
            >
              {cameraOn ? (
                <video
                  ref={localVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`h-full w-full object-cover transition-transform ${
                    mirrorSelf ? "scale-x-[-1]" : ""
                  }`}
                />
              ) : (
                <div className="flex flex-col items-center gap-3 text-slate-300">
                  <div className="h-24 w-24 rounded-full bg-gradient-to-tr from-[#006D77] to-[#83C5BE] flex items-center justify-center text-3xl font-bold text-white shadow-lg">
                    {initials(selfName)}
                  </div>
                  <span className="text-xs font-medium text-slate-400">
                    {isVoiceMode ? "Encrypted Voice Call Mode" : "Camera is off"}
                  </span>
                </div>
              )}

              {/* Subtle Top-Left Live Name & Mic Ring */}
              <div className="absolute top-4 left-4 flex items-center gap-2 rounded-full bg-black/55 backdrop-blur-md px-3 py-1.5 text-xs font-medium text-white border border-white/10">
                <span
                  className={`h-2 w-2 rounded-full ${
                    micOn && localAudioLevel > 10 ? "bg-emerald-400 animate-ping" : micOn ? "bg-emerald-400" : "bg-rose-500"
                  }`}
                />
                <span>{selfName} (You)</span>
              </div>

              {/* Audio Visualizer Bars at bottom-left */}
              {micOn && (
                <div className="absolute bottom-4 left-4 flex items-end gap-1 h-5 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-md border border-white/10">
                  {[0.4, 0.85, 1, 0.65].map((mult, idx) => (
                    <span
                      key={idx}
                      className="w-1 rounded-full bg-emerald-400 transition-all duration-75"
                      style={{
                        height: `${Math.max(4, Math.min(14, (localAudioLevel / 3) * mult))}px`,
                      }}
                    />
                  ))}
                </div>
              )}

              {/* Bottom-Center Google Meet Media Controls */}
              <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-3">
                <button
                  type="button"
                  onClick={toggleMic}
                  className={`flex h-12 w-12 items-center justify-center rounded-full border transition-all cursor-pointer shadow-lg ${
                    micOn
                      ? "bg-slate-900/80 hover:bg-slate-800 border-white/20 text-white"
                      : "bg-rose-600 hover:bg-rose-700 border-rose-500 text-white"
                  }`}
                  title={micOn ? "Mute Mic" : "Unmute Mic"}
                >
                  {micOn ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
                </button>

                <button
                  type="button"
                  onClick={toggleCamera}
                  className={`flex h-12 w-12 items-center justify-center rounded-full border transition-all cursor-pointer shadow-lg ${
                    cameraOn
                      ? "bg-slate-900/80 hover:bg-slate-800 border-white/20 text-white"
                      : "bg-rose-600 hover:bg-rose-700 border-rose-500 text-white"
                  }`}
                  title={cameraOn ? "Turn Camera Off" : "Turn Camera On"}
                >
                  {cameraOn ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
                </button>

                <button
                  type="button"
                  onClick={() => setMirrorSelf((m) => !m)}
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-900/80 hover:bg-slate-800 border border-white/20 text-white transition-all cursor-pointer shadow-lg"
                  title="Mirror Video"
                >
                  <FlipHorizontal className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Device Selector Row (Exact Google Meet Style) */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {audioDevices.length > 0 && (
                <select
                  value={selectedAudioId}
                  onChange={(e) => {
                    setSelectedAudioId(e.target.value);
                    startLocalMedia(selectedVideoId, e.target.value);
                  }}
                  className="flex-1 min-w-[160px] h-9 rounded-full border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0B1F33] px-3.5 text-slate-700 dark:text-slate-200 focus:outline-none focus:border-[#006D77]"
                  aria-label="Select Microphone"
                >
                  {audioDevices.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      Mic: {d.label || `Microphone ${i + 1}`}
                    </option>
                  ))}
                </select>
              )}

              {videoDevices.length > 0 && (
                <select
                  value={selectedVideoId}
                  onChange={(e) => {
                    setSelectedVideoId(e.target.value);
                    startLocalMedia(e.target.value, selectedAudioId);
                  }}
                  className="flex-1 min-w-[160px] h-9 rounded-full border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0B1F33] px-3.5 text-slate-700 dark:text-slate-200 focus:outline-none focus:border-[#006D77]"
                  aria-label="Select Camera"
                >
                  {videoDevices.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      Cam: {d.label || `Camera ${i + 1}`}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {permissionNotice && (
              <div className="flex items-start gap-2.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 p-3 text-xs text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{permissionNotice}</span>
              </div>
            )}
          </div>

          {/* RIGHT: Join Room Action Card (5 cols) */}
          <div className="lg:col-span-5 rounded-[28px] border border-slate-200/80 dark:border-white/[0.1] bg-white dark:bg-[#0B1F33] p-6 sm:p-8 shadow-sm space-y-6">
            <div className="space-y-2 text-center lg:text-left">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-[#006D77]/10 dark:bg-[#83C5BE]/15 px-3 py-1 text-[11px] font-bold text-[#006D77] dark:text-[#83C5BE]">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Ready to Join Consultation</span>
              </div>

              <h1 className="font-serif text-2xl sm:text-3xl text-[#0B1F33] dark:text-white leading-tight">
                {roomData.isDoctor
                  ? `Session with ${patientName}`
                  : doctorName}
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                {doctorSpecialty} &bull; {roomData.appointment.date} at {roomData.appointment.time} IST
              </p>
            </div>

            {/* Live Room Presence Banner */}
            <div
              className={`rounded-2xl p-4 border text-xs flex items-center gap-3 ${
                otherLobbyPeer
                  ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                  : "bg-slate-50 dark:bg-white/[0.03] border-slate-200/70 dark:border-white/[0.08] text-slate-600 dark:text-slate-300"
              }`}
            >
              <span
                className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                  otherLobbyPeer ? "bg-emerald-500 animate-ping" : "bg-teal-500"
                }`}
              />
              <div>
                {otherLobbyPeer ? (
                  <p className="font-semibold">
                    {otherLobbyPeer.name} is already live in this room!
                  </p>
                ) : (
                  <p className="font-medium">
                    Instant encrypted P2P room is ready. Enter directly — no third-party login required.
                  </p>
                )}
              </div>
            </div>

            {/* Primary 1-Click Live Join Button */}
            <div className="space-y-3 pt-1">
              <Button
                type="button"
                onClick={() => setHasJoinedCall(true)}
                className="w-full h-13 rounded-full bg-[#006D77] hover:bg-[#005860] text-white text-sm font-bold shadow-[0_10px_25px_-6px_rgba(0,109,119,0.5)] transition-all active:scale-[0.98] cursor-pointer"
              >
                {isInitializingMedia ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    <span>Join Now (Finalizing Devices...)</span>
                  </>
                ) : (
                  <>
                    <Video className="h-4 w-4 mr-2" />
                    <span>Join Now &amp; Go Live</span>
                  </>
                )}
              </Button>

              <button
                type="button"
                onClick={handleCopyInviteLink}
                className="w-full h-10 rounded-full border border-slate-200 dark:border-white/[0.1] bg-transparent hover:bg-slate-50 dark:hover:bg-white/[0.04] text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedLink ? "Consultation Link Copied" : "Copy Direct Room Link"}</span>
              </button>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-white/[0.06] flex items-center justify-between text-[11px] text-slate-400">
              <span className="flex items-center gap-1">
                <Lock className="h-3 w-3 text-[#006D77]" />
                DTLS-SRTP Encrypted
              </span>
              <span>DPDP Act 2023 Compliant</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------------
  // ACTIVE IN-CALL STUDIO (MICROSOFT TEAMS / GOOGLE MEET LIVE EXPERIENCE)
  // -------------------------------------------------------------------
  const isPeerLive = Boolean(remotePeer) && (hasRemoteVideo || webrtcState === "connected");

  return (
    <div
      ref={studioContainerRef}
      className="flex flex-col h-[calc(100vh-92px)] min-h-[600px] rounded-[24px] bg-[#0B111D] text-white border border-slate-800/90 shadow-2xl overflow-hidden select-none"
    >
      {/* ── 1. STUDIO TOP TELEMETRY BAR ── */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3 bg-[#0F172A]/95 border-b border-white/[0.08]">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-[#006D77] to-[#83C5BE] text-white shadow-xs">
            <Video className="h-4.5 w-4.5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-sm font-bold text-white">
                {roomData.isDoctor ? `Patient: ${patientName}` : doctorName}
              </h1>

              {isPeerLive ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span>Live Connected &bull; {formatTimer(callDuration)}</span>
                </span>
              ) : remotePeer ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-500/15 border border-teal-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-teal-300">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>Establishing HD Stream... {formatTimer(callDuration)}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-ping" />
                  <span>Live &bull; Waiting for {roomData.isDoctor ? "Patient" : doctorName} ({formatTimer(callDuration)})</span>
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400">
              {doctorSpecialty} &bull; Scheduled {roomData.appointment.time} IST
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Quality & Encryption Pill */}
          <div className="hidden md:flex items-center gap-2 rounded-full bg-white/[0.06] border border-white/[0.08] px-3 py-1 text-[11px] text-slate-300">
            <Wifi className={`h-3.5 w-3.5 ${webrtcState === "connected" ? "text-emerald-400" : "text-teal-400"}`} />
            <span>
              {rttMs !== null ? `HD 720p • ${rttMs}ms` : transportMode === "websocket" ? "HD Live Room" : "Encrypted Relay"}
            </span>
          </div>

          {/* Layout Toggle: Stage vs Split Grid */}
          <button
            type="button"
            onClick={() => setLayoutMode((m) => (m === "stage" ? "grid" : "stage"))}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-medium text-slate-200 transition-colors cursor-pointer"
            title="Switch Layout (Speaker View vs 50/50 Grid)"
          >
            {layoutMode === "stage" ? <LayoutGrid className="h-3.5 w-3.5" /> : <PictureInPicture2 className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{layoutMode === "stage" ? "Grid" : "Stage"}</span>
          </button>

          {/* Doctor Quick Clinical Tools */}
          {roomData.isDoctor && (
            <>
              <button
                type="button"
                onClick={() => setShowChartDrawer(true)}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#006D77]/30 hover:bg-[#006D77]/50 border border-[#83C5BE]/30 text-xs font-semibold text-[#83C5BE] transition-colors cursor-pointer"
              >
                <Activity className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Patient EHR</span>
              </button>
              <Link
                href={`/doctor-dashboard/patients/${roomData.appointment.userId}?appointmentId=${appointmentId}#prescribe`}
                target="_blank"
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-400/30 text-xs font-semibold text-emerald-300 transition-colors"
              >
                <FileText className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Write Rx</span>
              </Link>
            </>
          )}

          <button
            type="button"
            onClick={handleToggleFullscreen}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-slate-200 cursor-pointer"
            title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* ── 2. MAIN STUDIO BODY + COLLAPSIBLE RIGHT DRAWER ── */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Video Stage Canvas */}
        <div className="flex-1 relative p-3 sm:p-4 flex items-center justify-center overflow-hidden">
          {/* Raised Hand / Ping Banner */}
          {(remoteHandRaised || isHandRaised || remoteReaction) && (
            <div className="absolute top-6 left-1/2 -translate-x-1/2 z-30 flex flex-wrap items-center justify-center gap-2">
              {(remoteHandRaised || remoteReaction) && (
                <div className="flex items-center gap-2 rounded-full bg-amber-500 text-slate-950 font-bold text-xs px-4 py-1.5 shadow-xl animate-bounce">
                  <Hand className="h-3.5 w-3.5" />
                  <span>
                    {(remoteHandRaised || remoteReaction)!.name}: {(remoteHandRaised || remoteReaction)!.text}
                  </span>
                </div>
              )}
              {isHandRaised && (
                <div className="flex items-center gap-1.5 rounded-full bg-amber-400/95 text-slate-950 font-semibold text-xs px-3.5 py-1.5 shadow-lg">
                  <Hand className="h-3.5 w-3.5" />
                  <span>You raised your hand</span>
                </div>
              )}
            </div>
          )}

          {layoutMode === "grid" && remotePeer ? (
            /* ── 50/50 MICROSOFT TEAMS GALLERY GRID ── */
            <div className="w-full h-full grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
              {/* Remote Participant Tile */}
              <div
                className={`relative rounded-2xl overflow-hidden bg-[#131C2E] border-2 flex items-center justify-center ${
                  remoteAudioLevel > 12 ? "border-emerald-400" : "border-white/[0.08]"
                }`}
              >
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  className={`w-full h-full ${
                    remotePeer.isScreenSharing ? "object-contain bg-black" : "object-cover"
                  } ${!hasRemoteVideo || !remotePeer.cameraOn ? "opacity-0 pointer-events-none absolute w-px h-px" : ""}`}
                />
                {(!hasRemoteVideo || !remotePeer.cameraOn) && (
                  <div className="flex flex-col items-center gap-3">
                    <div className="h-24 w-24 rounded-full bg-gradient-to-tr from-[#006D77] to-teal-400 flex items-center justify-center text-3xl font-bold text-white shadow-xl">
                      {initials(remotePeer.name || remoteFallbackName)}
                    </div>
                    <p className="text-xs text-slate-400">
                      {hasRemoteVideo ? "Camera paused" : "Connecting media stream..."}
                    </p>
                  </div>
                )}
                <div className="absolute bottom-3 left-3 flex items-center gap-2 rounded-full bg-black/60 backdrop-blur-md px-3 py-1 text-xs font-medium">
                  {!remotePeer.micOn && <MicOff className="h-3.5 w-3.5 text-rose-400" />}
                  <span>{remotePeer.name || remoteFallbackName}</span>
                </div>
              </div>

              {/* Local Self Tile */}
              <div
                className={`relative rounded-2xl overflow-hidden bg-[#131C2E] border-2 flex items-center justify-center ${
                  micOn && localAudioLevel > 12 ? "border-emerald-400" : "border-white/[0.08]"
                }`}
              >
                <video
                  ref={localVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full ${
                    isScreenSharing
                      ? "object-contain bg-black"
                      : `object-cover ${mirrorSelf ? "scale-x-[-1]" : ""}`
                  } ${!cameraOn && !isScreenSharing ? "opacity-0 pointer-events-none absolute w-px h-px" : ""}`}
                />
                {!cameraOn && !isScreenSharing && (
                  <div className="flex flex-col items-center gap-3">
                    <div className="h-24 w-24 rounded-full bg-slate-700 flex items-center justify-center text-3xl font-bold text-white">
                      {initials(selfName)}
                    </div>
                    <p className="text-xs text-slate-400">Camera off</p>
                  </div>
                )}
                <div className="absolute bottom-3 left-3 flex items-center gap-2 rounded-full bg-black/60 backdrop-blur-md px-3 py-1 text-xs font-medium">
                  {!micOn && <MicOff className="h-3.5 w-3.5 text-rose-400" />}
                  <span>{selfName} (You){isScreenSharing ? " • Sharing Screen" : ""}</span>
                </div>
              </div>
            </div>
          ) : (
            /* ── GOOGLE MEET SPEAKER STAGE + FLOATING SELF PIP ── */
            <div className="relative w-full h-full rounded-2xl overflow-hidden bg-[#131C2E] border border-white/[0.08] flex items-center justify-center">
              {remotePeer ? (
                <>
                  {/* Main Remote Video Stage */}
                  <video
                    ref={remoteVideoRef}
                    autoPlay
                    playsInline
                    className={`w-full h-full ${
                      remotePeer.isScreenSharing ? "object-contain bg-black" : "object-cover"
                    } ${!hasRemoteVideo || (!remotePeer.cameraOn && !remotePeer.isScreenSharing) ? "opacity-0 pointer-events-none absolute w-px h-px" : ""}`}
                  />
                  {(!hasRemoteVideo || (!remotePeer.cameraOn && !remotePeer.isScreenSharing)) && (
                    <div className="flex flex-col items-center gap-4 text-center px-6">
                      <div
                        className={`h-28 w-28 rounded-full bg-gradient-to-tr from-[#006D77] to-[#83C5BE] flex items-center justify-center text-4xl font-bold text-white shadow-2xl transition-transform ${
                          remoteAudioLevel > 12 ? "scale-105 ring-4 ring-emerald-400/60" : ""
                        }`}
                      >
                        {initials(remotePeer.name || remoteFallbackName)}
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-white">{remotePeer.name || remoteFallbackName}</h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {hasRemoteVideo ? "Camera turned off • Audio connected" : "Connecting peer video stream..."}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Remote Participant Pill */}
                  <div className="absolute bottom-4 left-4 flex items-center gap-2 rounded-full bg-black/65 backdrop-blur-md px-3.5 py-1.5 text-xs font-semibold border border-white/10">
                    {remotePeer.micOn ? (
                      <span className={`h-2 w-2 rounded-full ${remoteAudioLevel > 10 ? "bg-emerald-400 animate-ping" : "bg-emerald-400"}`} />
                    ) : (
                      <MicOff className="h-3.5 w-3.5 text-rose-400" />
                    )}
                    <span>{remotePeer.name || remoteFallbackName}</span>
                    {remotePeer.isScreenSharing && (
                      <span className="ml-1 rounded-full bg-[#006D77] px-2 py-0.5 text-[10px]">Presenting</span>
                    )}
                  </div>

                  {/* Corner Picture-in-Picture Self Tile */}
                  <div
                    className={`absolute bottom-4 right-4 z-20 w-40 sm:w-56 aspect-video rounded-2xl overflow-hidden bg-slate-900 border-2 shadow-2xl flex items-center justify-center transition-all ${
                      micOn && localAudioLevel > 12 ? "border-emerald-400" : "border-white/20"
                    }`}
                  >
                    <video
                      ref={localVideoRef}
                      autoPlay
                      playsInline
                      muted
                      className={`w-full h-full ${
                        isScreenSharing
                          ? "object-contain bg-black"
                          : `object-cover ${mirrorSelf ? "scale-x-[-1]" : ""}`
                      } ${!cameraOn && !isScreenSharing ? "opacity-0 pointer-events-none absolute w-px h-px" : ""}`}
                    />
                    {!cameraOn && !isScreenSharing && (
                      <div className="h-12 w-12 rounded-full bg-slate-700 flex items-center justify-center text-sm font-bold text-white">
                        {initials(selfName)}
                      </div>
                    )}
                    <div className="absolute bottom-1.5 left-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-medium">
                      {!micOn && <MicOff className="h-2.5 w-2.5 text-rose-400" />}
                      <span>{isScreenSharing ? "Your Screen" : "You"}</span>
                    </div>
                  </div>
                </>
              ) : (
                /* ── ALONE / WAITING FOR DOCTOR OR PATIENT (LIVE SELF VIDEO FILL — ZERO LOGIN WALL) ── */
                <>
                  <video
                    ref={localVideoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`w-full h-full ${
                      isScreenSharing
                        ? "object-contain bg-black"
                        : `object-cover ${mirrorSelf ? "scale-x-[-1]" : ""}`
                    } ${!cameraOn && !isScreenSharing ? "opacity-0 pointer-events-none absolute w-px h-px" : ""}`}
                  />
                  {!cameraOn && !isScreenSharing && (
                    <div className="flex flex-col items-center gap-3">
                      <div className="h-28 w-28 rounded-full bg-gradient-to-tr from-[#006D77] to-[#83C5BE] flex items-center justify-center text-4xl font-bold text-white shadow-2xl">
                        {initials(selfName)}
                      </div>
                      <span className="text-xs text-slate-400">Your camera is off</span>
                    </div>
                  )}

                  {/* Sleek Floating Waiting Overlay Card (Unobtrusive & Transparent like Google Meet) */}
                  <div className="absolute top-4 left-4 right-4 sm:right-auto sm:max-w-md z-20 rounded-2xl bg-slate-950/75 backdrop-blur-md border border-white/15 p-4 flex items-center justify-between gap-4 shadow-xl">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-9 w-9 rounded-xl bg-teal-500/20 text-teal-300 flex items-center justify-center shrink-0">
                        <Users className="h-4.5 w-4.5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white truncate">
                          You&apos;re Live in the Room
                        </p>
                        <p className="text-[11px] text-slate-300 truncate">
                          Waiting for {roomData.isDoctor ? patientName : doctorName} to connect...
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleCopyInviteLink}
                      className="shrink-0 inline-flex items-center gap-1 rounded-full bg-white/10 hover:bg-white/20 px-3 py-1.5 text-[11px] font-semibold text-white transition-colors cursor-pointer"
                    >
                      {copiedLink ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedLink ? "Copied" : "Copy Link"}</span>
                    </button>
                  </div>

                  {/* Self Label at bottom left */}
                  <div className="absolute bottom-4 left-4 flex items-center gap-2 rounded-full bg-black/60 backdrop-blur-md px-3 py-1 text-xs font-medium border border-white/10">
                    <span className={`h-2 w-2 rounded-full ${micOn ? "bg-emerald-400" : "bg-rose-500"}`} />
                    <span>{selfName} (You){isScreenSharing ? " • Sharing Screen" : ""}</span>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* ── RIGHT COLLAPSIBLE PANEL (CHAT / PARTICIPANTS) ── */}
        {sideTab && (
          <div className="w-80 sm:w-96 bg-[#0F172A] border-l border-white/[0.08] flex flex-col shrink-0">
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.08]">
              <div className="flex items-center gap-2 text-xs font-bold">
                {sideTab === "chat" ? (
                  <>
                    <MessageSquare className="h-4 w-4 text-[#83C5BE]" />
                    <span>In-Call Clinical Chat</span>
                  </>
                ) : (
                  <>
                    <Users className="h-4 w-4 text-[#83C5BE]" />
                    <span>Participants ({remotePeer ? 2 : 1})</span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSideTab(null)}
                className="text-xs text-slate-400 hover:text-white px-2 py-1 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                Close
              </button>
            </div>

            {sideTab === "chat" ? (
              <>
                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                  {chatMessages.length === 0 ? (
                    <div className="text-center py-10 space-y-1.5 text-slate-500 text-xs">
                      <MessageSquare className="h-7 w-7 mx-auto opacity-40" />
                      <p>Share symptoms, lab names, or notes securely.</p>
                      <p className="text-[10px]">Messages persist to this appointment record.</p>
                    </div>
                  ) : (
                    chatMessages.map((m) => (
                      <div key={m.id} className={`flex flex-col ${m.isSelf ? "items-end" : "items-start"}`}>
                        <span className="text-[10px] text-slate-400 mb-0.5 px-1">
                          {m.isSelf ? "You" : m.senderName}
                        </span>
                        <div
                          className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed ${
                            m.isSelf
                              ? "bg-[#006D77] text-white rounded-br-sm"
                              : "bg-slate-800 text-slate-100 rounded-bl-sm border border-white/[0.06]"
                          }`}
                        >
                          {m.content}
                        </div>
                      </div>
                    ))
                  )}
                  <div ref={chatEndRef} />
                </div>

                <form onSubmit={handleSendChat} className="p-3 border-t border-white/[0.08] flex gap-2">
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Type a message..."
                    className="flex-1 h-10 rounded-full bg-slate-900 border border-white/10 px-4 text-xs text-white placeholder:text-slate-500 focus:border-[#83C5BE] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!chatInput.trim() || isSendingChat}
                    className="h-10 w-10 rounded-full bg-[#006D77] hover:bg-[#005860] flex items-center justify-center text-white disabled:opacity-40 cursor-pointer shrink-0"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>
              </>
            ) : (
              <div className="p-4 space-y-3 text-xs">
                {/* Self */}
                <div className="flex items-center justify-between rounded-xl bg-white/[0.04] p-3 border border-white/[0.06]">
                  <div className="flex items-center gap-2.5">
                    <div className="h-8 w-8 rounded-full bg-[#006D77] flex items-center justify-center font-bold">
                      {initials(selfName)}
                    </div>
                    <div>
                      <p className="font-semibold text-white">{selfName} (You)</p>
                      <p className="text-[10px] text-slate-400">{roomData.isDoctor ? "Attending Doctor" : "Patient"}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {micOn ? <Mic className="h-3.5 w-3.5 text-emerald-400" /> : <MicOff className="h-3.5 w-3.5 text-rose-400" />}
                    {cameraOn ? <Video className="h-3.5 w-3.5 text-emerald-400" /> : <VideoOff className="h-3.5 w-3.5 text-rose-400" />}
                  </div>
                </div>

                {/* Remote Participant */}
                {remotePeer ? (
                  <div className="flex items-center justify-between rounded-xl bg-white/[0.04] p-3 border border-white/[0.06]">
                    <div className="flex items-center gap-2.5">
                      <div className="h-8 w-8 rounded-full bg-emerald-600 flex items-center justify-center font-bold">
                        {initials(remotePeer.name || remoteFallbackName)}
                      </div>
                      <div>
                        <p className="font-semibold text-white">{remotePeer.name || remoteFallbackName}</p>
                        <p className="text-[10px] text-emerald-400">Live Connected</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {remotePeer.micOn ? <Mic className="h-3.5 w-3.5 text-emerald-400" /> : <MicOff className="h-3.5 w-3.5 text-rose-400" />}
                      {remotePeer.cameraOn ? <Video className="h-3.5 w-3.5 text-emerald-400" /> : <VideoOff className="h-3.5 w-3.5 text-rose-400" />}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-white/10 p-4 text-center text-slate-400 text-[11px]">
                    Waiting for {roomData.isDoctor ? patientName : doctorName} to join...
                  </div>
                )}

                <div className="rounded-xl bg-slate-900/80 border border-white/[0.06] p-3 space-y-1 text-[11px] text-slate-400">
                  <p className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <Lock className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Native CuraLink WebRTC</span>
                  </p>
                  <p>Signaling: {transportMode}</p>
                  <p>ICE State: {webrtcState}</p>
                  {rttMs !== null && <p>Round-Trip Latency: {rttMs} ms</p>}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── 3. BOTTOM FLOATING CONTROL BAR (GOOGLE MEET / TEAMS CONTROLS) ── */}
      <div className="relative px-4 sm:px-6 py-3.5 bg-[#0F172A]/95 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
        {/* Left: Room Time & ID */}
        <div className="hidden lg:flex items-center gap-2 text-xs text-slate-400">
          <Clock className="h-3.5 w-3.5 text-[#83C5BE]" />
          <span className="font-mono font-semibold text-slate-200">{formatTimer(callDuration)}</span>
          <span>&bull;</span>
          <span className="font-mono text-[11px]">{roomData.roomName.slice(0, 18)}</span>
        </div>

        {/* Center Primary Control Cluster */}
        <div className="flex items-center justify-center gap-2.5 sm:gap-3 mx-auto lg:mx-0">
          {/* Mic + Device Menu */}
          <div className="relative flex items-center">
            <button
              type="button"
              onClick={toggleMic}
              className={`flex h-11 px-3.5 items-center justify-center gap-1.5 rounded-l-full border transition-all cursor-pointer ${
                micOn
                  ? "bg-slate-800 hover:bg-slate-700 border-white/10 text-white"
                  : "bg-rose-600 hover:bg-rose-700 border-rose-500 text-white"
              }`}
              title={micOn ? "Mute Mic" : "Unmute Mic"}
            >
              {micOn ? <Mic className="h-4.5 w-4.5" /> : <MicOff className="h-4.5 w-4.5" />}
            </button>
            <button
              type="button"
              onClick={() => setShowDeviceMenu((curr) => (curr === "audio" ? null : "audio"))}
              className={`flex h-11 px-2 items-center justify-center rounded-r-full border border-l-0 transition-all cursor-pointer ${
                micOn
                  ? "bg-slate-800 hover:bg-slate-700 border-white/10 text-slate-300"
                  : "bg-rose-700 hover:bg-rose-800 border-rose-500 text-white"
              }`}
              title="Switch Microphone"
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </button>

            {showDeviceMenu === "audio" && (
              <div className="absolute bottom-14 left-0 z-40 w-64 rounded-2xl bg-slate-900 border border-white/15 p-2 shadow-2xl text-xs space-y-1">
                <p className="px-2 py-1 text-[10px] font-bold uppercase text-slate-400">Microphone</p>
                {audioDevices.map((d, i) => (
                  <button
                    key={d.deviceId || i}
                    type="button"
                    onClick={() => {
                      setSelectedAudioId(d.deviceId);
                      startLocalMedia(selectedVideoId, d.deviceId);
                      setShowDeviceMenu(null);
                    }}
                    className={`w-full text-left px-2.5 py-2 rounded-xl truncate cursor-pointer ${
                      selectedAudioId === d.deviceId ? "bg-[#006D77] text-white" : "text-slate-300 hover:bg-white/10"
                    }`}
                  >
                    {d.label || `Microphone ${i + 1}`}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Camera + Device Menu */}
          <div className="relative flex items-center">
            <button
              type="button"
              onClick={toggleCamera}
              className={`flex h-11 px-3.5 items-center justify-center gap-1.5 rounded-l-full border transition-all cursor-pointer ${
                cameraOn
                  ? "bg-slate-800 hover:bg-slate-700 border-white/10 text-white"
                  : "bg-rose-600 hover:bg-rose-700 border-rose-500 text-white"
              }`}
              title={cameraOn ? "Turn Camera Off" : "Turn Camera On"}
            >
              {cameraOn ? <Video className="h-4.5 w-4.5" /> : <VideoOff className="h-4.5 w-4.5" />}
            </button>
            <button
              type="button"
              onClick={() => setShowDeviceMenu((curr) => (curr === "video" ? null : "video"))}
              className={`flex h-11 px-2 items-center justify-center rounded-r-full border border-l-0 transition-all cursor-pointer ${
                cameraOn
                  ? "bg-slate-800 hover:bg-slate-700 border-white/10 text-slate-300"
                  : "bg-rose-700 hover:bg-rose-800 border-rose-500 text-white"
              }`}
              title="Switch Camera"
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </button>

            {showDeviceMenu === "video" && (
              <div className="absolute bottom-14 left-0 z-40 w-64 rounded-2xl bg-slate-900 border border-white/15 p-2 shadow-2xl text-xs space-y-1">
                <p className="px-2 py-1 text-[10px] font-bold uppercase text-slate-400">Camera</p>
                {videoDevices.map((d, i) => (
                  <button
                    key={d.deviceId || i}
                    type="button"
                    onClick={() => {
                      setSelectedVideoId(d.deviceId);
                      startLocalMedia(d.deviceId, selectedAudioId);
                      setShowDeviceMenu(null);
                    }}
                    className={`w-full text-left px-2.5 py-2 rounded-xl truncate cursor-pointer ${
                      selectedVideoId === d.deviceId ? "bg-[#006D77] text-white" : "text-slate-300 hover:bg-white/10"
                    }`}
                  >
                    {d.label || `Camera ${i + 1}`}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Screen Share */}
          <button
            type="button"
            onClick={toggleScreenShare}
            className={`flex h-11 w-11 sm:w-auto sm:px-4 items-center justify-center gap-2 rounded-full border transition-all cursor-pointer text-xs font-semibold ${
              isScreenSharing
                ? "bg-[#006D77] hover:bg-[#005860] border-[#83C5BE]/50 text-white shadow-lg"
                : "bg-slate-800 hover:bg-slate-700 border-white/10 text-slate-200"
            }`}
            title={isScreenSharing ? "Stop Presenting" : "Present Screen / Reports"}
          >
            {isScreenSharing ? <MonitorOff className="h-4.5 w-4.5" /> : <MonitorUp className="h-4.5 w-4.5" />}
            <span className="hidden md:inline">{isScreenSharing ? "Stop Share" : "Share Screen"}</span>
          </button>

          {/* Raise Hand / Attention Signal */}
          <button
            type="button"
            onClick={() => {
              const nextRaised = !isHandRaised;
              setIsHandRaised(nextRaised);
              signalingRef.current?.send({
                type: "reaction",
                reaction: nextRaised ? "Raised Hand / Ready" : "Hand Lowered",
                handRaised: nextRaised,
              });
            }}
            className={`flex h-11 px-3.5 items-center justify-center gap-1.5 rounded-full border transition-all cursor-pointer text-xs font-semibold ${
              isHandRaised
                ? "bg-amber-500 hover:bg-amber-400 border-amber-300 text-slate-950 shadow-lg shadow-amber-900/30"
                : "bg-slate-800 hover:bg-slate-700 border-white/10 text-slate-200"
            }`}
            title={isHandRaised ? "Lower Hand" : "Raise Hand"}
            aria-pressed={isHandRaised}
          >
            <Hand className="h-4.5 w-4.5" />
            <span className="hidden lg:inline">{isHandRaised ? "Hand Raised" : "Raise Hand"}</span>
          </button>

          {/* End Call Button */}
          <button
            type="button"
            onClick={() => setShowEndModal(true)}
            className="flex h-11 px-5 items-center justify-center gap-2 rounded-full bg-rose-600 hover:bg-rose-700 text-xs font-bold text-white shadow-lg shadow-rose-900/40 transition-all cursor-pointer"
          >
            <PhoneOff className="h-4.5 w-4.5" />
            <span className="hidden sm:inline">End Call</span>
          </button>
        </div>

        {/* Right Side Panel Toggles */}
        <div className="hidden sm:flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSideTab((curr) => (curr === "chat" ? null : "chat"))}
            className={`relative flex h-10 px-3.5 items-center gap-1.5 rounded-full border text-xs font-semibold transition-all cursor-pointer ${
              sideTab === "chat"
                ? "bg-[#006D77] border-[#83C5BE]/40 text-white"
                : "bg-slate-800 hover:bg-slate-700 border-white/10 text-slate-200"
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            <span>Chat</span>
            {unreadChatCount > 0 && (
              <span className="ml-0.5 h-4.5 min-w-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                {unreadChatCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSideTab((curr) => (curr === "people" ? null : "people"))}
            className={`flex h-10 px-3.5 items-center gap-1.5 rounded-full border text-xs font-semibold transition-all cursor-pointer ${
              sideTab === "people"
                ? "bg-[#006D77] border-[#83C5BE]/40 text-white"
                : "bg-slate-800 hover:bg-slate-700 border-white/10 text-slate-200"
            }`}
          >
            <Users className="h-4 w-4" />
            <span>{remotePeer ? 2 : 1}</span>
          </button>
        </div>
      </div>

      {/* Doctor-Only Patient EHR Slide-Over Drawer */}
      {roomData.isDoctor && (
        <QuickPatientChartDrawer
          patientId={showChartDrawer ? roomData.appointment.userId : null}
          onClose={() => setShowChartDrawer(false)}
        />
      )}

      {/* ── END CALL CONFIRMATION MODAL ── */}
      {showEndModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-3xl border border-slate-700 bg-[#0F172A] p-6 shadow-2xl space-y-4 text-white">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-rose-500/20 text-rose-400">
                <PhoneOff className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold">End Consultation?</h3>
                <p className="text-xs text-slate-400">
                  Concludes the encrypted telehealth session with {remoteFallbackName}.
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              The recorded duration (<span className="font-mono font-bold text-emerald-400">{formatTimer(callDuration)}</span>) will be saved and the appointment marked completed.
            </p>

            <div className="flex items-center justify-end gap-3 pt-2">
              <Button
                variant="outline"
                disabled={isEndingCall}
                onClick={() => setShowEndModal(false)}
                className="rounded-xl border-slate-700 bg-transparent text-slate-200 hover:bg-slate-800 text-xs"
              >
                Continue Call
              </Button>
              <Button
                disabled={isEndingCall}
                onClick={handleEndCallConfirm}
                className="rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
              >
                {isEndingCall ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                    Concluding...
                  </>
                ) : (
                  "Yes, End Consultation"
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
