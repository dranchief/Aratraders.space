import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { parseCookies, resolveUserByRawToken } from './auth.ts';
import { generateId, loadDb, saveDb } from './storage.ts';

interface ClientSocketMeta {
  socketId: string;
  ws: WebSocket;
  userId: string | null;
  username: string | null;
  roomId: string | null;
}

class RealtimeHub {
  private wss: WebSocketServer | null = null;
  private clients = new Map<string, ClientSocketMeta>();
  private userSockets = new Map<string, Set<string>>();
  private roomSockets = new Map<string, Set<string>>();

  attach(server: HttpServer): void {
    this.wss = new WebSocketServer({ noServer: true });

    server.on('upgrade', (req, socket, head) => {
      const pathname = new URL(req.url || '/', 'http://localhost').pathname;
      if (pathname !== '/ws') {
        return;
      }
      this.wss?.handleUpgrade(req, socket, head, (ws) => {
        this.wss?.emit('connection', ws, req);
      });
    });

    this.wss.on('connection', (ws, req) => {
      const socketId = generateId('ws');
      const url = new URL(req.url || '/ws', 'http://localhost');
      const queryToken = url.searchParams.get('token');
      const cookies = parseCookies(req.headers.cookie);
      const token = queryToken || cookies.aratraders_sid || null;
      const user = resolveUserByRawToken(token);

      const meta: ClientSocketMeta = {
        socketId,
        ws,
        userId: user?.id || null,
        username: user?.username || null,
        roomId: null,
      };
      this.clients.set(socketId, meta);

      if (meta.userId) {
        this.bindUser(socketId, meta.userId);
      }

      this.sendJson(ws, {
        type: 'ws:ready',
        socketId,
        authenticated: Boolean(meta.userId),
        onlineUserIds: this.getOnlineUserIdsArray(),
      });

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(String(raw || '{}')) as Record<string, unknown>;
          this.handleMessage(meta, msg);
        } catch {
          // Ignore malformed frame
        }
      });

      ws.on('close', () => {
        this.cleanupClient(meta);
      });
    });
  }

  private bindUser(socketId: string, userId: string): void {
    let set = this.userSockets.get(userId);
    const wasOffline = !set || set.size === 0;
    if (!set) {
      set = new Set();
      this.userSockets.set(userId, set);
    }
    set.add(socketId);
    if (wasOffline) {
      this.broadcastAll({ type: 'presence:update', userId, online: true });
    }
  }

  private cleanupClient(meta: ClientSocketMeta): void {
    if (meta.roomId) {
      this.leaveLiveRoom(meta);
    }
    this.clients.delete(meta.socketId);
    if (meta.userId) {
      const set = this.userSockets.get(meta.userId);
      if (set) {
        set.delete(meta.socketId);
        if (set.size === 0) {
          this.userSockets.delete(meta.userId);
          this.broadcastAll({ type: 'presence:update', userId: meta.userId, online: false });
        }
      }
    }
  }

  private sendJson(ws: WebSocket, payload: unknown): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  private broadcastAll(payload: unknown): void {
    const serialized = JSON.stringify(payload);
    for (const c of this.clients.values()) {
      if (c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(serialized);
      }
    }
  }

  sendToUser(userId: string, payload: unknown): void {
    const socketIds = this.userSockets.get(userId);
    if (!socketIds) return;
    const serialized = JSON.stringify(payload);
    for (const sid of socketIds) {
      const client = this.clients.get(sid);
      if (client && client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(serialized);
      }
    }
  }

  broadcastToRoom(roomId: string, payload: unknown, excludeSocketId?: string): void {
    const socketIds = this.roomSockets.get(roomId);
    if (!socketIds) return;
    const serialized = JSON.stringify(payload);
    for (const sid of socketIds) {
      if (excludeSocketId && sid === excludeSocketId) continue;
      const client = this.clients.get(sid);
      if (client && client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(serialized);
      }
    }
  }

  getOnlineUserIds(): Set<string> {
    return new Set(this.userSockets.keys());
  }

  getOnlineUserIdsArray(): string[] {
    return Array.from(this.userSockets.keys());
  }

  getLiveViewerCount(roomId: string): number {
    return this.roomSockets.get(roomId)?.size || 0;
  }

  getLiveViewerUserIds(roomId: string): string[] {
    const socketIds = this.roomSockets.get(roomId);
    if (!socketIds) return [];
    const seen = new Set<string>();
    for (const sid of socketIds) {
      const client = this.clients.get(sid);
      if (client?.userId) seen.add(client.userId);
    }
    return Array.from(seen);
  }

  private leaveLiveRoom(meta: ClientSocketMeta): void {
    if (!meta.roomId) return;
    const roomId = meta.roomId;
    meta.roomId = null;
    const set = this.roomSockets.get(roomId);
    if (set) {
      set.delete(meta.socketId);
      if (set.size === 0) {
        this.roomSockets.delete(roomId);
      }
    }
    this.broadcastToRoom(roomId, {
      type: 'live:viewers',
      roomId,
      viewerCount: this.getLiveViewerCount(roomId),
      leftSocketId: meta.socketId,
    });
  }

  private handleMessage(meta: ClientSocketMeta, msg: Record<string, unknown>): void {
    const type = String(msg.type || '');

    if (type === 'auth' && typeof msg.token === 'string') {
      const user = resolveUserByRawToken(msg.token);
      if (user) {
        meta.userId = user.id;
        meta.username = user.username;
        this.bindUser(meta.socketId, user.id);
        this.sendJson(meta.ws, { type: 'ws:authenticated', userId: user.id });
      }
      return;
    }

    if (type === 'live:join' && typeof msg.roomId === 'string') {
      const roomId = msg.roomId.trim();
      const db = loadDb();
      const room = db.liveRooms.find((r) => r.id === roomId && r.status === 'live');
      if (!room) return;
      if (meta.userId && room.blockedUserIds.includes(meta.userId)) {
        this.sendJson(meta.ws, { type: 'live:blocked', roomId });
        return;
      }
      if (meta.roomId && meta.roomId !== roomId) {
        this.leaveLiveRoom(meta);
      }
      meta.roomId = roomId;
      let set = this.roomSockets.get(roomId);
      if (!set) {
        set = new Set();
        this.roomSockets.set(roomId, set);
      }
      set.add(meta.socketId);
      const count = set.size;
      let dirty = false;
      if (count > room.peakViewers) {
        room.peakViewers = count;
        dirty = true;
      }
      if (meta.userId) {
        if (!Array.isArray(room.uniqueViewerIds)) room.uniqueViewerIds = [];
        if (!room.uniqueViewerIds.includes(meta.userId)) {
          room.uniqueViewerIds.push(meta.userId);
          dirty = true;
        }
      }
      if (dirty) saveDb(db);
      this.broadcastToRoom(roomId, {
        type: 'live:viewers',
        roomId,
        viewerCount: count,
        joinedSocketId: meta.socketId,
        joinedUserId: meta.userId,
        joinedUsername: meta.username,
      });
      return;
    }

    if (type === 'live:leave') {
      this.leaveLiveRoom(meta);
      return;
    }

    // Real WebRTC Signaling (Offer / Answer / ICE) strictly confined to members in the same room
    if (
      (type === 'webrtc:offer' || type === 'webrtc:answer' || type === 'webrtc:ice') &&
      typeof msg.targetSocketId === 'string' &&
      meta.roomId
    ) {
      const target = this.clients.get(msg.targetSocketId);
      if (target && target.roomId === meta.roomId) {
        this.sendJson(target.ws, {
          type,
          roomId: meta.roomId,
          fromSocketId: meta.socketId,
          fromUserId: meta.userId,
          payload: msg.payload,
        });
      }
      return;
    }

    // Real-time DM Typing Indicators
    if (type === 'dm:typing' && meta.userId && typeof msg.conversationId === 'string') {
      const db = loadDb();
      const conv = db.conversations.find(
        (c) => c.id === msg.conversationId && c.participantIds.includes(meta.userId!)
      );
      if (!conv) return;
      for (const pid of conv.participantIds) {
        if (pid !== meta.userId) {
          this.sendToUser(pid, {
            type: 'dm:typing',
            conversationId: conv.id,
            userId: meta.userId,
            username: meta.username,
            isTyping: Boolean(msg.isTyping),
          });
        }
      }
    }
  }
}

export const realtimeHub = new RealtimeHub();
