import { getInMemoryAuthToken } from './api';

export type WsEventPayload = Record<string, unknown> & { type: string };
type WsListener = (event: WsEventPayload) => void;

class RealtimeClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<WsListener>();
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private pendingQueue: Record<string, unknown>[] = [];
  private activeRoomId: string | null = null;
  private socketId: string | null = null;
  private active = false;
  private reconnectAttempt = 0;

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

      ws.onopen = () => {
        this.reconnectAttempt = 0;
        const freshToken = getInMemoryAuthToken();
        if (freshToken) {
          ws.send(JSON.stringify({ type: 'auth', token: freshToken }));
        }
        // Always rejoin active LIVE room immediately on open/reconnect!
        if (this.activeRoomId) {
          ws.send(JSON.stringify({ type: 'live:join', roomId: this.activeRoomId }));
        }
        // Flush queued frames that were sent while CONNECTING
        while (this.pendingQueue.length > 0 && ws.readyState === WebSocket.OPEN) {
          const item = this.pendingQueue.shift();
          if (item) {
            ws.send(JSON.stringify(item));
          }
        }
        // Client keepalive every 20s so reverse proxies & mobile NATs stay open
        if (this.heartbeatTimer) window.clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = window.setInterval(() => {
          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ type: 'ws:ping' }));
          }
        }, 20000);
      };

      ws.onmessage = (ev) => {
        try {
          const data = JSON.parse(String(ev.data || '{}')) as WsEventPayload;
          if (data.type === 'ws:ready' && typeof data.socketId === 'string') {
            this.socketId = data.socketId;
          }
          if (data.type === 'ws:pong') return;
          for (const listener of this.listeners) {
            listener(data);
          }
        } catch {
          // Ignore invalid JSON frame
        }
      };

      ws.onclose = () => {
        if (this.heartbeatTimer) {
          window.clearInterval(this.heartbeatTimer);
          this.heartbeatTimer = null;
        }
        this.ws = null;
        if (this.active) {
          const delay = Math.min(5000, 800 * Math.pow(1.4, this.reconnectAttempt));
          this.reconnectAttempt = Math.min(8, this.reconnectAttempt + 1);
          this.reconnectTimer = window.setTimeout(() => this.connect(), delay);
        }
      };

      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          // ignore
        }
      };
    } catch {
      // Ignore WS connection errors during offline transitions
    }
  }

  authenticate(token: string | null): void {
    this.send({ type: 'auth', token: token || '' });
  }

  joinLiveRoom(roomId: string): void {
    this.activeRoomId = roomId;
    this.connect();
    this.send({ type: 'live:join', roomId });
  }

  leaveLiveRoom(): void {
    this.activeRoomId = null;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'live:leave' }));
    }
  }

  isConnected(): boolean {
    return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  disconnect(): void {
    this.active = false;
    this.activeRoomId = null;
    this.pendingQueue = [];
    if (this.reconnectTimer) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.heartbeatTimer) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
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
      return;
    }
    // Buffer important frames (like live:join, auth, rtc_request) while WS is connecting
    if (this.pendingQueue.length < 40) {
      this.pendingQueue.push(payload);
    }
    if (this.active) {
      this.connect();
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
