import { getApiBase } from './api-config';
import { getToken } from './secure-store';
import { api } from './api';

export type MobileMessagesWsStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface MobileMessagesWsEvent {
  type: string;
  appointmentId?: string;
  clientId?: string;
  readerId?: string;
  userId?: string;
  isTyping?: boolean;
  message?: any;
}

export class MobileMessagesWsClient {
  private ws: WebSocket | null = null;
  private disposed = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectAttempt = 0;
  private subscribedAppointmentId: string | null = null;
  private onEvent: (event: MobileMessagesWsEvent) => void;
  private onStatusChange?: (status: MobileMessagesWsStatus) => void;

  constructor(options: {
    onEvent: (event: MobileMessagesWsEvent) => void;
    onStatusChange?: (status: MobileMessagesWsStatus) => void;
  }) {
    this.onEvent = options.onEvent;
    this.onStatusChange = options.onStatusChange;
  }

  public subscribe(appointmentId: string | null): void {
    this.subscribedAppointmentId = appointmentId;
    if (appointmentId && this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: 'subscribe', appointmentId }));
      } catch {}
    }
  }

  public async connect(): Promise<void> {
    if (this.disposed) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.onStatusChange?.(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting');

    let token = (await getToken()) || '';
    try {
      const res = await api.get<{ token: string }>('/messages/ws-token');
      if (res?.success && res.data?.token) {
        token = res.data.token;
      }
    } catch {
      // Fallback to stored access token
    }

    if (this.disposed || !token) {
      if (!token) {
        this.onStatusChange?.('reconnecting');
        this.scheduleReconnect();
      }
      return;
    }

    const origin = getApiBase().replace(/\/api\/?$/i, '').replace(/^http/i, 'ws');
    const url = `${origin}/ws/messages?token=${encodeURIComponent(token)}`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        if (this.disposed) {
          ws.close();
          return;
        }
        this.reconnectAttempt = 0;
        this.onStatusChange?.('connected');

        if (this.subscribedAppointmentId) {
          try {
            ws.send(JSON.stringify({ type: 'subscribe', appointmentId: this.subscribedAppointmentId }));
          } catch {}
        }

        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            try {
              ws.send(JSON.stringify({ type: 'ping' }));
            } catch {}
          }
        }, 20000);
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data && typeof data.type === 'string') {
            this.onEvent(data);
          }
        } catch {}
      };

      ws.onclose = () => {
        if (this.pingTimer) {
          clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        this.ws = null;
        if (!this.disposed) {
          this.onStatusChange?.('reconnecting');
          this.scheduleReconnect();
        } else {
          this.onStatusChange?.('disconnected');
        }
      };

      ws.onerror = () => {
        // Managed by onclose
      };
    } catch {
      this.onStatusChange?.('reconnecting');
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.reconnectTimer) return;
    const delay = Math.min(15000, 1500 * Math.pow(1.6, this.reconnectAttempt));
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  public disconnect(): void {
    this.disposed = true;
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
        this.ws.close(1000, 'Client closed');
      } catch {}
      this.ws = null;
    }
    this.onStatusChange?.('disconnected');
  }
}
