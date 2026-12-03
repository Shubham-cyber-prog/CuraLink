import { api, getApiOrigin, getStoredAccessToken } from "./api";

export type MessagesWsStatus = "connecting" | "connected" | "reconnecting" | "disconnected";

export interface MessagesWsEvent {
  type: string;
  appointmentId?: string;
  clientId?: string;
  readerId?: string;
  userId?: string;
  isTyping?: boolean;
  message?: any;
  [key: string]: any;
}

export class MessagesWsClient {
  private ws: WebSocket | null = null;
  private isDisposed = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectAttempt = 0;
  private subscribedAppointmentId: string | null = null;
  private onEvent: (event: MessagesWsEvent) => void;
  private onStatusChange?: (status: MessagesWsStatus) => void;

  constructor(options: {
    onEvent: (event: MessagesWsEvent) => void;
    onStatusChange?: (status: MessagesWsStatus) => void;
  }) {
    this.onEvent = options.onEvent;
    this.onStatusChange = options.onStatusChange;
  }

  public subscribe(appointmentId: string | null): void {
    this.subscribedAppointmentId = appointmentId;
    if (appointmentId && this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: "subscribe", appointmentId }));
      } catch {}
    }
  }

  public sendTyping(appointmentId: string, isTyping: boolean): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: "typing", appointmentId, isTyping }));
      } catch {}
    }
  }

  public async connect(): Promise<void> {
    if (this.isDisposed || typeof window === "undefined") return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.onStatusChange?.(this.reconnectAttempt > 0 ? "reconnecting" : "connecting");

    let wsToken = getStoredAccessToken() || "";
    try {
      const tokenRes = await api.get<{ token: string }>("/messages/ws-token");
      if (tokenRes?.success && tokenRes.data?.token) {
        wsToken = tokenRes.data.token;
      }
    } catch {
      // Fall back to stored access token or HttpOnly cookie
    }

    if (this.isDisposed) return;

    const wsOrigin = getApiOrigin().replace(/^http/i, "ws");
    const wsUrl = wsToken
      ? `${wsOrigin}/ws/messages?token=${encodeURIComponent(wsToken)}`
      : `${wsOrigin}/ws/messages`;

    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        if (this.isDisposed) {
          ws.close();
          return;
        }
        this.reconnectAttempt = 0;
        this.onStatusChange?.("connected");

        if (this.subscribedAppointmentId) {
          try {
            ws.send(JSON.stringify({ type: "subscribe", appointmentId: this.subscribedAppointmentId }));
          } catch {}
        }

        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            try {
              ws.send(JSON.stringify({ type: "ping" }));
            } catch {}
          }
        }, 20000);
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data && typeof data.type === "string") {
            if (data.type === "connected" || data.type === "new_message" || data.type === "messages_read" || data.type === "typing") {
              this.onEvent(data);
            }
          }
        } catch {}
      };

      ws.onclose = () => {
        if (this.pingTimer) {
          clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        this.ws = null;
        if (!this.isDisposed) {
          this.onStatusChange?.("reconnecting");
          this.scheduleReconnect();
        } else {
          this.onStatusChange?.("disconnected");
        }
      };

      ws.onerror = () => {
        // Handled cleanly by onclose
      };
    } catch {
      this.onStatusChange?.("reconnecting");
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.isDisposed || this.reconnectTimer) return;
    const delay = Math.min(15000, 1200 * Math.pow(1.6, this.reconnectAttempt));
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  public disconnect(): void {
    this.isDisposed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, "Client closed");
      } catch {}
      this.ws = null;
    }
    this.onStatusChange?.("disconnected");
  }
}
