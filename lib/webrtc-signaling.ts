import { api, getApiBase } from "./api";

export interface RoomPeerInfo {
  peerId: string;
  userId: string;
  name: string;
  role: "DOCTOR" | "PATIENT" | "ADMIN";
  micOn: boolean;
  cameraOn: boolean;
  isScreenSharing: boolean;
  joinedAt?: number;
}

export type SignalingEvent =
  | { type: "welcome"; peerId: string; self: RoomPeerInfo; peers: RoomPeerInfo[] }
  | { type: "peer-joined"; peer: RoomPeerInfo }
  | { type: "peer-left"; peerId: string }
  | { type: "media-state"; peerId: string; micOn: boolean; cameraOn: boolean; isScreenSharing: boolean }
  | { type: "offer"; fromPeerId: string; fromName?: string; fromRole?: string; sdp: RTCSessionDescriptionInit }
  | { type: "answer"; fromPeerId: string; sdp: RTCSessionDescriptionInit }
  | { type: "ice-candidate"; fromPeerId: string; candidate: RTCIceCandidateInit }
  | { type: "renegotiate"; fromPeerId: string }
  | { type: "chat"; id: string; fromPeerId: string; fromUserId?: string; fromName: string; fromRole: string; content: string; createdAt: string }
  | { type: "reaction"; peerId: string; fromName: string; fromRole: string; reaction: string }
  | { type: "error"; message: string };

export function buildConsultationWsUrl(params: {
  appointmentId: string;
  token: string;
  peerId: string;
  micOn: boolean;
  cameraOn: boolean;
  wsPath?: string;
}): string {
  const apiBase = getApiBase(); // e.g., http://localhost:5000/api or https://curalink-056t.onrender.com/api
  const originBase = apiBase.replace(/\/api\/?$/, "");
  const wsOrigin = originBase
    .replace(/^https:\/\//i, "wss://")
    .replace(/^http:\/\//i, "ws://");

  const path = params.wsPath || "/ws/consultation";
  const qs = new URLSearchParams({
    appointmentId: params.appointmentId,
    token: params.token,
    peerId: params.peerId,
    mic: String(params.micOn),
    cam: String(params.cameraOn),
  });

  return `${wsOrigin}${path}?${qs.toString()}`;
}

export class ConsultationSignalingClient {
  private ws: WebSocket | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectWsTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;
  private usingFallback = false;

  constructor(
    private config: {
      appointmentId: string;
      token: string;
      peerId: string;
      wsPath?: string;
      micOn: boolean;
      cameraOn: boolean;
      onEvent: (event: SignalingEvent) => void;
      onTransportChange?: (mode: "websocket" | "http-fallback" | "connecting") => void;
    }
  ) {}

  start(): void {
    this.closed = false;
    this.connectWebSocket();
  }

  private connectWebSocket(isRetryFromFallback = false): void {
    if (this.closed || typeof window === "undefined") return;
    if (!isRetryFromFallback) {
      this.config.onTransportChange?.("connecting");
    }

    try {
      const url = buildConsultationWsUrl({
        appointmentId: this.config.appointmentId,
        token: this.config.token,
        peerId: this.config.peerId,
        micOn: this.config.micOn,
        cameraOn: this.config.cameraOn,
        wsPath: this.config.wsPath,
      });

      const ws = new WebSocket(url);
      this.ws = ws;

      const connectTimeout = setTimeout(() => {
        if (ws.readyState !== WebSocket.OPEN && !this.closed) {
          ws.close();
          this.activateHttpFallback();
        }
      }, 10000);

      ws.onopen = () => {
        clearTimeout(connectTimeout);
        if (this.reconnectWsTimer) {
          clearTimeout(this.reconnectWsTimer);
          this.reconnectWsTimer = null;
        }
        this.usingFallback = false;
        this.stopPolling();
        this.config.onTransportChange?.("websocket");

        if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping" }));
          }
        }, 20000);
      };

      ws.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(String(evt.data));
          if (parsed && parsed.type && parsed.type !== "pong") {
            this.config.onEvent(parsed as SignalingEvent);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onerror = () => {
        clearTimeout(connectTimeout);
      };

      ws.onclose = () => {
        clearTimeout(connectTimeout);
        if (this.heartbeatTimer) {
          clearInterval(this.heartbeatTimer);
          this.heartbeatTimer = null;
        }
        if (!this.closed) {
          this.activateHttpFallback();
        }
      };
    } catch {
      this.activateHttpFallback();
    }
  }

  private async activateHttpFallback(): Promise<void> {
    if (this.closed) return;
    if (!this.reconnectWsTimer) {
      this.reconnectWsTimer = setTimeout(() => {
        this.reconnectWsTimer = null;
        if (!this.closed && this.usingFallback) {
          this.connectWebSocket(true);
        }
      }, 20000);
    }
    if (this.usingFallback) return;
    this.usingFallback = true;
    this.config.onTransportChange?.("http-fallback");

    try {
      const res = await api.post(`/consultations/${this.config.appointmentId}/signal`, {
        peerId: this.config.peerId,
        type: "join",
        micOn: this.config.micOn,
        cameraOn: this.config.cameraOn,
      });
      if (res?.success && res.data?.peers) {
        this.config.onEvent({
          type: "welcome",
          peerId: this.config.peerId,
          self: {
            peerId: this.config.peerId,
            userId: "",
            name: "You",
            role: "PATIENT",
            micOn: this.config.micOn,
            cameraOn: this.config.cameraOn,
            isScreenSharing: false,
          },
          peers: res.data.peers,
        });
      }
    } catch {
      // Poll loop will retry cleanly
    }

    this.stopPolling();
    this.pollTimer = setInterval(async () => {
      if (this.closed) return;
      try {
        const res = await api.get(`/consultations/${this.config.appointmentId}/signal`, {
          params: { peerId: this.config.peerId },
        });
        if (res?.success && res.data) {
          const signals = res.data.signals || [];
          for (const sig of signals) {
            this.config.onEvent({
              type: sig.type,
              fromPeerId: sig.fromPeerId,
              fromName: sig.fromName,
              fromRole: sig.fromRole,
              ...(sig.payload || {}),
            } as SignalingEvent);
          }
        }
      } catch {
        // Silent retry on transient drop
      }
    }, 1800);
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  send(msg: Record<string, any>): void {
    if (this.closed) return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
      return;
    }

    // Fallback HTTP signal post
    api
      .post(`/consultations/${this.config.appointmentId}/signal`, {
        peerId: this.config.peerId,
        type: msg.type,
        targetPeerId: msg.targetPeerId,
        micOn: msg.micOn,
        cameraOn: msg.cameraOn,
        isScreenSharing: msg.isScreenSharing,
        payload: msg,
      })
      .catch(() => {});
  }

  close(): void {
    this.closed = true;
    this.stopPolling();
    if (this.reconnectWsTimer) {
      clearTimeout(this.reconnectWsTimer);
      this.reconnectWsTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    } else if (this.usingFallback) {
      api
        .post(`/consultations/${this.config.appointmentId}/signal`, {
          peerId: this.config.peerId,
          type: "leave",
        })
        .catch(() => {});
    }
  }
}
