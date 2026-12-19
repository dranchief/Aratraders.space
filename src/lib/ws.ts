import { getInMemoryAuthToken } from './api';

export type WsEventPayload = Record<string, unknown> & { type: string };
type WsListener = (event: WsEventPayload) => void;

class RealtimeClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<WsListener>();
  private reconnectTimer: number | null = null;
  private socketId: string | null = null;
  private active = false;

  connect(): void {
    this.active = true;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const token = getInMemoryAuthToken();
    const qs = token ? `?token=${encodeURIComponent(token)}` : '';
    const url = `${protocol}//${window.location.host}/ws${qs}`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onmessage = (ev) => {
        try {
          const data = JSON.parse(String(ev.data || '{}')) as WsEventPayload;
          if (data.type === 'ws:ready' && typeof data.socketId === 'string') {
            this.socketId = data.socketId;
          }
          for (const listener of this.listeners) {
            listener(data);
          }
        } catch {
          // Ignore invalid JSON frame
        }
      };

      ws.onclose = () => {
        this.ws = null;
        if (this.active) {
          this.reconnectTimer = window.setTimeout(() => this.connect(), 2500);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    } catch {
      // Ignore WS connection errors during offline transitions
    }
  }

  authenticate(token: string | null): void {
    if (!token) return;
    this.send({ type: 'auth', token });
  }

  disconnect(): void {
    this.active = false;
    if (this.reconnectTimer) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  getSocketId(): string | null {
    return this.socketId;
  }

  send(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  subscribe(listener: WsListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const wsClient = new RealtimeClient();
