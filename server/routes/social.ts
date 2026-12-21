import crypto from 'node:crypto';
import type { Express, Response } from 'express';
import multer from 'multer';
import {
  getClientIp,
  rateLimitMiddleware,
  requireAuth,
  type AuthenticatedRequest,
} from '../auth.ts';
import { realtimeHub } from '../realtime.ts';
import {
  MESSAGES_DIR,
  STORIES_DIR,
  ensureStorageDirectories,
  generateId,
  loadDb,
  safeDeleteMediaFile,
  saveDb,
  toPublicUser,
  type NotificationRecord,
  type PlatformDatabase,
} from '../storage.ts';

const ALLOWED_STORY_MIMES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
};

const ALLOWED_MESSAGE_MIMES: Record<string, { ext: string; mediaType: 'image' | 'video' | 'voice' }> = {
  'image/jpeg': { ext: '.jpg', mediaType: 'image' },
  'image/png': { ext: '.png', mediaType: 'image' },
  'image/webp': { ext: '.webp', mediaType: 'image' },
  'video/mp4': { ext: '.mp4', mediaType: 'video' },
  'video/webm': { ext: '.webm', mediaType: 'video' },
  'audio/webm': { ext: '.webm', mediaType: 'voice' },
  'audio/ogg': { ext: '.ogg', mediaType: 'voice' },
  'audio/mpeg': { ext: '.mp3', mediaType: 'voice' },
  'audio/mp4': { ext: '.m4a', mediaType: 'voice' },
};

function formatNotificationSummary(
  actorName: string,
  payload: Omit<NotificationRecord, 'id' | 'read' | 'createdAt'>
): string {
  if (payload.text) {
    return `${actorName} ${payload.text}`;
  }
  switch (payload.type) {
    case 'follow':
      return `${actorName} started following you`;
    case 'like':
      return `${actorName} liked your video`;
    case 'comment':
      return `${actorName} commented on your video`;
    case 'reply':
      return `${actorName} replied to your comment`;
    case 'mention':
      return `${actorName} mentioned you`;
    case 'share':
      return `${actorName} shared your video`;
    case 'repost':
      return `${actorName} reposted your video`;
    case 'message':
      return `${actorName} sent you a message`;
    case 'live_invite':
      return `${actorName} invited you to LIVE`;
    case 'gift':
      return `${actorName} sent you a gift`;
    case 'earnings':
      return 'Creator earnings updated';
    case 'verification':
      return 'Account verification status updated';
    case 'security':
      return 'Security alert on your ARATRADERS account';
    default:
      return `${actorName} sent an update`;
  }
}

export function pushNotification(
  db: PlatformDatabase,
  payload: Omit<NotificationRecord, 'id' | 'read' | 'createdAt'>
): void {
  if (payload.recipientId === payload.actorId && payload.type !== 'security' && payload.type !== 'verification' && payload.type !== 'earnings') {
    return;
  }
  const ntf: NotificationRecord = {
    id: generateId('ntf'),
    ...payload,
    read: false,
    createdAt: Date.now(),
  };
  db.notifications.unshift(ntf);
  const actor = db.users.find((u) => u.id === payload.actorId);
  const actorPublic = actor ? toPublicUser(db, actor, payload.recipientId, realtimeHub.getOnlineUserIds()) : null;
  const actorLabel = actor ? `@${actor.username}` : 'Someone';
  const summaryText = formatNotificationSummary(actorLabel, payload);
  realtimeHub.sendToUser(payload.recipientId, {
    type: 'notification:new',
    text: summaryText,
    notification: {
      ...ntf,
      actor: actorPublic,
    },
  });
}

export function registerSocialRoutes(app: Express): void {
  const storyUpload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => {
        ensureStorageDirectories();
        cb(null, STORIES_DIR);
      },
      filename: (_req, file, cb) => {
        const ext = ALLOWED_STORY_MIMES[file.mimetype] || '.jpg';
        cb(null, `st_${Date.now().toString(36)}_${crypto.randomBytes(8).toString('hex')}${ext}`);
      },
    }),
    limits: { fileSize: 40 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => {
      if (!ALLOWED_STORY_MIMES[file.mimetype]) {
        cb(new Error('Unsupported story file format. Use JPG, PNG, WebP, MP4, WebM, or MOV.'));
        return;
      }
      cb(null, true);
    },
  });

  const messageUpload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => {
        ensureStorageDirectories();
        cb(null, MESSAGES_DIR);
      },
      filename: (_req, file, cb) => {
        const meta = ALLOWED_MESSAGE_MIMES[file.mimetype];
        cb(null, `dm_${Date.now().toString(36)}_${crypto.randomBytes(8).toString('hex')}${meta?.ext || '.bin'}`);
      },
    }),
    limits: { fileSize: 25 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => {
      if (!ALLOWED_MESSAGE_MIMES[file.mimetype]) {
        cb(new Error('Unsupported attachment format. Use image, video, or audio voice message.'));
        return;
      }
      cb(null, true);
    },
  });

  // ── 24-Hour Stories ───────────────────────────────────────────────────────
  app.get('/api/stories', (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const now = Date.now();
    const viewerId = req.authUser?.id || null;
    const onlineIds = realtimeHub.getOnlineUserIds();

    // Auto-purge expired stories (> 24h)
    const expired = db.stories.filter((s) => s.expiresAt <= now);
    if (expired.length > 0) {
      for (const s of expired) {
        if (s.mediaFilename) safeDeleteMediaFile(STORIES_DIR, s.mediaFilename);
      }
      db.stories = db.stories.filter((s) => s.expiresAt > now);
      saveDb(db);
    }

    const blockedByViewer = new Set(
      viewerId ? db.blocks.filter((b) => b.blockerId === viewerId).map((b) => b.targetId) : []
    );
    const followingIds = new Set(
      viewerId ? db.follows.filter((f) => f.followerId === viewerId).map((f) => f.followingId) : []
    );

    const activeStories = db.stories
      .filter((s) => {
        if (blockedByViewer.has(s.authorId)) return false;
        if (s.visibility === 'followers') {
          if (!viewerId) return false;
          if (s.authorId !== viewerId && !followingIds.has(s.authorId)) return false;
        }
        return true;
      })
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((s) => {
        const author = db.users.find((u) => u.id === s.authorId && u.status === 'active');
        if (!author) return null;
        const isOwner = Boolean(viewerId && viewerId === s.authorId);
        return {
          id: s.id,
          type: s.type,
          mediaUrl: s.mediaFilename ? `/api/media/stories/${encodeURIComponent(s.mediaFilename)}` : null,
          mimeType: s.mimeType,
          textContent: s.textContent,
          bgGradient: s.bgGradient,
          soundTitle: s.soundTitle,
          visibility: s.visibility,
          viewsCount: s.viewerIds.length,
          hasViewed: Boolean(viewerId && s.viewerIds.includes(viewerId)),
          viewers: isOwner
            ? s.viewerIds
                .map((vid) => db.users.find((u) => u.id === vid))
                .filter((u): u is NonNullable<typeof u> => Boolean(u))
                .map((u) => toPublicUser(db, u, viewerId, onlineIds))
            : [],
          reactions: s.reactions.slice(-20),
          createdAt: s.createdAt,
          expiresAt: s.expiresAt,
          isOwner,
          author: toPublicUser(db, author, viewerId, onlineIds),
        };
      })
      .filter(Boolean);

    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, stories: activeStories });
  });

  app.post(
    '/api/stories',
    requireAuth,
    rateLimitMiddleware('story_create', 15),
    (req: AuthenticatedRequest, res: Response) => {
      storyUpload.single('media')(req, res, (err) => {
        if (err) {
          res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Story upload failed.' });
          return;
        }
        const textContent = String(req.body?.textContent || '').trim().slice(0, 280);
        const bgGradient = String(req.body?.bgGradient || 'from-[#fe2c55] to-[#7c3aed]').slice(0, 80);
        const soundTitle = String(req.body?.soundTitle || '').trim().slice(0, 80);
        const visibility = req.body?.visibility === 'followers' ? 'followers' : 'public';

        if (!req.file && !textContent) {
          res.status(400).json({ ok: false, error: 'Add a photo, video, or text for your story.' });
          return;
        }

        const storyType: 'photo' | 'video' | 'text' = req.file
          ? req.file.mimetype.startsWith('video/')
            ? 'video'
            : 'photo'
          : 'text';

        const now = Date.now();
        const db = loadDb();
        const story = {
          id: generateId('sty'),
          authorId: req.authUser!.id,
          type: storyType,
          mediaFilename: req.file ? req.file.filename : null,
          mimeType: req.file ? req.file.mimetype : null,
          textContent,
          bgGradient,
          soundTitle,
          visibility: visibility as 'public' | 'followers',
          viewerIds: [req.authUser!.id],
          reactions: [],
          createdAt: now,
          expiresAt: now + 24 * 60 * 60 * 1000,
        };
        db.stories.unshift(story);
        saveDb(db);

        if (story.visibility === 'public') {
          realtimeHub.broadcastAll({
            type: 'feed:new_story',
            storyId: story.id,
            authorUsername: req.authUser!.username,
          });
        }

        res.status(201).json({
          ok: true,
          story: {
            ...story,
            mediaUrl: story.mediaFilename ? `/api/media/stories/${encodeURIComponent(story.mediaFilename)}` : null,
            viewsCount: 1,
            hasViewed: true,
            viewers: [],
            isOwner: true,
            author: toPublicUser(db, req.authUser!, req.authUser!.id, realtimeHub.getOnlineUserIds()),
          },
        });
      });
    }
  );

  app.post('/api/stories/:id/view', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const story = db.stories.find((s) => s.id === req.params.id && s.expiresAt > Date.now());
    if (!story) {
      res.status(404).json({ ok: false, error: 'Story not found or expired.' });
      return;
    }
    if (!story.viewerIds.includes(req.authUser!.id)) {
      story.viewerIds.push(req.authUser!.id);
      saveDb(db);
    }
    res.json({ ok: true, viewsCount: story.viewerIds.length });
  });

  app.post('/api/stories/:id/react', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const emoji = String(req.body?.emoji || '').trim().slice(0, 8);
    if (!emoji) {
      res.status(400).json({ ok: false, error: 'Select a reaction emoji.' });
      return;
    }
    const db = loadDb();
    const story = db.stories.find((s) => s.id === req.params.id && s.expiresAt > Date.now());
    if (!story) {
      res.status(404).json({ ok: false, error: 'Story not found or expired.' });
      return;
    }
    story.reactions.push({ userId: req.authUser!.id, emoji, createdAt: Date.now() });
    if (story.reactions.length > 200) story.reactions = story.reactions.slice(-200);
    pushNotification(db, {
      recipientId: story.authorId,
      actorId: req.authUser!.id,
      type: 'like',
      text: `reacted ${emoji} to your story`,
    });
    saveDb(db);
    res.json({ ok: true, reactions: story.reactions.slice(-20) });
  });

  app.delete('/api/stories/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const idx = db.stories.findIndex((s) => s.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ ok: false, error: 'Story not found.' });
      return;
    }
    const story = db.stories[idx];
    if (story.authorId !== req.authUser!.id && !['admin', 'super_admin', 'moderator'].includes(req.authUser!.role)) {
      res.status(403).json({ ok: false, error: 'Cannot delete another user story.' });
      return;
    }
    if (story.mediaFilename) safeDeleteMediaFile(STORIES_DIR, story.mediaFilename);
    db.stories.splice(idx, 1);
    saveDb(db);
    res.json({ ok: true });
  });

  // ── Real-Time Live Streaming Rooms ────────────────────────────────────────
  const liveChatCooldowns = new Map<string, number>();

  function computeDailyHostRanks(db: PlatformDatabase): Map<string, number> {
    const startOfDay = Date.now() - 24 * 60 * 60 * 1000;
    const hostTotals = new Map<string, number>();
    for (const r of db.liveRooms) {
      if (r.createdAt >= startOfDay || r.status === 'live') {
        hostTotals.set(r.hostId, (hostTotals.get(r.hostId) || 0) + (r.totalGiftsCoins || 0) + (r.likesCount || 0));
      }
    }
    const sorted = Array.from(hostTotals.entries()).sort((a, b) => b[1] - a[1]);
    const rankMap = new Map<string, number>();
    sorted.forEach(([hostId], i) => rankMap.set(hostId, i + 1));
    return rankMap;
  }

  function getSupporterRank(room: { supporterTotals?: Record<string, number> }, userId: string): number | null {
    const totals = room.supporterTotals || {};
    const val = totals[userId] || 0;
    if (val <= 0) return null;
    const sorted = Object.entries(totals)
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1]);
    const idx = sorted.findIndex(([uid]) => uid === userId);
    return idx >= 0 && idx < 10 ? idx + 1 : null;
  }

  app.get('/api/live', (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const viewerId = req.authUser?.id || null;
    const onlineIds = realtimeHub.getOnlineUserIds();
    const includeEnded = req.query.includeEnded === '1';
    const dailyRanks = computeDailyHostRanks(db);

    const rooms = db.liveRooms
      .filter((r) => includeEnded || r.status === 'live')
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 40)
      .map((r) => {
        const host = db.users.find((u) => u.id === r.hostId);
        if (!host) return null;
        const pkOpponent = r.pkOpponentId ? db.users.find((u) => u.id === r.pkOpponentId) : null;
        const activeIds = r.status === 'live' ? realtimeHub.getLiveViewerUserIds(r.id) : [];
        const activeViewerAvatars = activeIds
          .filter((uid) => uid !== r.hostId)
          .slice(0, 3)
          .map((uid) => db.users.find((u) => u.id === uid))
          .filter((u): u is NonNullable<typeof u> => Boolean(u))
          .map((u) => ({
            id: u.id,
            username: u.username,
            displayName: u.displayName,
            avatarUrl: u.avatarUrl,
          }));
        return {
          ...r,
          viewerCount: r.status === 'live' ? realtimeHub.getLiveViewerCount(r.id) : 0,
          dailyRank: dailyRanks.get(r.hostId) || null,
          activeViewerAvatars,
          host: toPublicUser(db, host, viewerId, onlineIds),
          pkOpponent: pkOpponent ? toPublicUser(db, pkOpponent, viewerId, onlineIds) : null,
          isHost: Boolean(viewerId && viewerId === r.hostId),
          isModerator: Boolean(viewerId && (viewerId === r.hostId || r.moderatorIds.includes(viewerId))),
        };
      })
      .filter(Boolean);

    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, rooms });
  });

  app.post('/api/live/start', requireAuth, rateLimitMiddleware('live_start', 8), (req: AuthenticatedRequest, res: Response) => {
    const title = String(req.body?.title || '').trim().slice(0, 120);
    const category = String(req.body?.category || 'General').trim().slice(0, 40);
    if (title.length < 2) {
      res.status(400).json({ ok: false, error: 'Enter a title for your live stream.' });
      return;
    }
    const goalTitle = String(req.body?.goalTitle || 'LIVE Goal').trim().slice(0, 40) || 'LIVE Goal';
    const goalTarget = Math.max(1, Math.min(100000, Math.floor(Number(req.body?.goalTarget || 20))));
    const goalUnit =
      req.body?.goalUnit === 'coins' || req.body?.goalUnit === 'likes' ? req.body.goalUnit : 'gifts';
    const slowModeSec = Math.max(0, Math.min(60, Math.floor(Number(req.body?.slowModeSec || 0))));
    const blockedWords = Array.isArray(req.body?.blockedWords)
      ? req.body.blockedWords
          .map((w: unknown) => String(w || '').trim().toLowerCase().slice(0, 32))
          .filter(Boolean)
          .slice(0, 30)
      : [];

    const db = loadDb();
    for (const r of db.liveRooms) {
      if (r.hostId === req.authUser!.id && r.status === 'live') {
        r.status = 'ended';
        r.endedAt = Date.now();
      }
    }
    const room = {
      id: generateId('live'),
      hostId: req.authUser!.id,
      title,
      category,
      status: 'live' as const,
      pinnedMessage: '',
      pkOpponentId: null,
      pkHostScore: 0,
      pkOpponentScore: 0,
      pkEndsAt: null,
      moderatorIds: [],
      mutedUserIds: [],
      blockedUserIds: [],
      guestIds: [],
      guestRequests: [],
      likesCount: 0,
      sharesCount: 0,
      totalComments: 0,
      goalTitle,
      goalTarget,
      goalProgress: 0,
      goalUnit: goalUnit as 'gifts' | 'coins' | 'likes',
      allowComments: req.body?.allowComments !== false,
      allowGifts: req.body?.allowGifts !== false,
      allowGuests: req.body?.allowGuests !== false,
      allowPk: req.body?.allowPk !== false,
      slowModeSec,
      blockedWords,
      uniqueViewerIds: [req.authUser!.id],
      supporterTotals: {},
      peakViewers: 1,
      totalGiftsCoins: 0,
      replayVideoId: null,
      createdAt: Date.now(),
      endedAt: null,
    };
    db.liveRooms.unshift(room);

    const followers = db.follows.filter((f) => f.followingId === req.authUser!.id).slice(0, 100);
    for (const f of followers) {
      pushNotification(db, {
        recipientId: f.followerId,
        actorId: req.authUser!.id,
        type: 'live_invite',
        roomId: room.id,
        text: `went LIVE: "${title}"`,
      });
    }

    saveDb(db);
    res.status(201).json({
      ok: true,
      room: {
        ...room,
        viewerCount: 1,
        dailyRank: computeDailyHostRanks(db).get(room.hostId) || 1,
        activeViewerAvatars: [],
        host: toPublicUser(db, req.authUser!, req.authUser!.id, realtimeHub.getOnlineUserIds()),
        pkOpponent: null,
        isHost: true,
        isModerator: true,
      },
    });
  });

  app.get('/api/live/:id/viewers', (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const room = db.liveRooms.find((r) => r.id === req.params.id);
    if (!room) {
      res.status(404).json({ ok: false, error: 'Live room not found.' });
      return;
    }
    const viewerId = req.authUser?.id || null;
    const onlineIds = realtimeHub.getOnlineUserIds();
    const connectedIds = room.status === 'live' ? realtimeHub.getLiveViewerUserIds(room.id) : [];
    const supporterTotals = room.supporterTotals || {};

    const viewers = connectedIds
      .map((uid) => {
        const u = db.users.find((x) => x.id === uid && x.status === 'active');
        if (!u) return null;
        return {
          user: toPublicUser(db, u, viewerId, onlineIds),
          giftsCoins: supporterTotals[uid] || 0,
          rank: getSupporterRank(room, uid),
          isGuest: room.guestIds.includes(uid),
          isModerator: room.moderatorIds.includes(uid) || room.hostId === uid,
        };
      })
      .filter(Boolean)
      .sort((a, b) => (b?.giftsCoins || 0) - (a?.giftsCoins || 0));

    const topSupporters = Object.entries(supporterTotals)
      .filter(([, coins]) => coins > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .map(([uid, coins], i) => {
        const u = db.users.find((x) => x.id === uid && x.status === 'active');
        if (!u) return null;
        return {
          rank: i + 1,
          coins,
          user: toPublicUser(db, u, viewerId, onlineIds),
        };
      })
      .filter(Boolean);

    const dailyStart = Date.now() - 24 * 60 * 60 * 1000;
    const hostScores = new Map<string, number>();
    for (const r of db.liveRooms) {
      if (r.createdAt >= dailyStart || r.status === 'live') {
        hostScores.set(r.hostId, (hostScores.get(r.hostId) || 0) + (r.totalGiftsCoins || 0) + (r.likesCount || 0));
      }
    }
    const dailyRanking = Array.from(hostScores.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .map(([hid, points], idx) => {
        const h = db.users.find((u) => u.id === hid);
        if (!h) return null;
        return {
          rank: idx + 1,
          points,
          user: toPublicUser(db, h, viewerId, onlineIds),
        };
      })
      .filter(Boolean);

    const guestRequests = (room.guestRequests || [])
      .map((uid) => db.users.find((u) => u.id === uid && u.status === 'active'))
      .filter((u): u is NonNullable<typeof u> => Boolean(u))
      .map((u) => toPublicUser(db, u, viewerId, onlineIds));

    const activeGuests = room.guestIds
      .map((uid) => db.users.find((u) => u.id === uid && u.status === 'active'))
      .filter((u): u is NonNullable<typeof u> => Boolean(u))
      .map((u) => toPublicUser(db, u, viewerId, onlineIds));

    res.json({
      ok: true,
      viewerCount: room.status === 'live' ? realtimeHub.getLiveViewerCount(room.id) : 0,
      viewers,
      topSupporters,
      dailyRanking,
      guestRequests,
      activeGuests,
    });
  });

  app.post('/api/live/:id/like', requireAuth, rateLimitMiddleware('live_like', 60), (req: AuthenticatedRequest, res: Response) => {
    const count = Math.max(1, Math.min(25, Math.floor(Number(req.body?.count || 1))));
    const db = loadDb();
    const room = db.liveRooms.find((r) => r.id === req.params.id && r.status === 'live');
    if (!room) {
      res.status(404).json({ ok: false, error: 'Live stream has ended.' });
      return;
    }
    room.likesCount = (room.likesCount || 0) + count;
    if (room.goalUnit === 'likes') {
      room.goalProgress = (room.goalProgress || 0) + count;
    }
    saveDb(db);
    realtimeHub.broadcastToRoomAndHost(room.id, room.hostId, {
      type: 'live:like',
      roomId: room.id,
      likesCount: room.likesCount,
      goalProgress: room.goalProgress,
      goalTarget: room.goalTarget,
      delta: count,
      userId: req.authUser!.id,
    });
    res.json({ ok: true, likesCount: room.likesCount, goalProgress: room.goalProgress });
  });

  app.post('/api/live/:id/share', rateLimitMiddleware('live_share', 30), (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const room = db.liveRooms.find((r) => r.id === req.params.id && r.status === 'live');
    if (!room) {
      res.status(404).json({ ok: false, error: 'Live stream not found.' });
      return;
    }
    room.sharesCount = (room.sharesCount || 0) + 1;
    saveDb(db);
    realtimeHub.broadcastToRoom(room.id, {
      type: 'live:share',
      roomId: room.id,
      sharesCount: room.sharesCount,
    });
    res.json({ ok: true, sharesCount: room.sharesCount });
  });

  app.post('/api/live/:id/guest-request', requireAuth, rateLimitMiddleware('live_guest_req', 10), (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const room = db.liveRooms.find((r) => r.id === req.params.id && r.status === 'live');
    if (!room) {
      res.status(404).json({ ok: false, error: 'Live room not found.' });
      return;
    }
    if (room.allowGuests === false) {
      res.status(403).json({ ok: false, error: 'The host has disabled multi-guest requests.' });
      return;
    }
    if (room.blockedUserIds.includes(req.authUser!.id)) {
      res.status(403).json({ ok: false, error: 'You cannot request to join this LIVE.' });
      return;
    }
    if (!Array.isArray(room.guestRequests)) room.guestRequests = [];
    if (!room.guestRequests.includes(req.authUser!.id) && !room.guestIds.includes(req.authUser!.id)) {
      room.guestRequests.push(req.authUser!.id);
      pushNotification(db, {
        recipientId: room.hostId,
        actorId: req.authUser!.id,
        type: 'live_invite',
        roomId: room.id,
        text: `requested to join your LIVE as a guest`,
      });
      saveDb(db);
      realtimeHub.broadcastToRoom(room.id, {
        type: 'live:guest_request',
        roomId: room.id,
        requester: toPublicUser(db, req.authUser!, room.hostId, realtimeHub.getOnlineUserIds()),
        guestRequestsCount: room.guestRequests.length,
      });
    }
    res.json({ ok: true, requested: true });
  });

  app.post('/api/live/:id/report', requireAuth, rateLimitMiddleware('live_report', 8), (req: AuthenticatedRequest, res: Response) => {
    const reason = String(req.body?.reason || '').trim().slice(0, 300);
    if (reason.length < 3) {
      res.status(400).json({ ok: false, error: 'Select or enter a report reason.' });
      return;
    }
    const db = loadDb();
    const room = db.liveRooms.find((r) => r.id === req.params.id);
    if (!room) {
      res.status(404).json({ ok: false, error: 'Live room not found.' });
      return;
    }
    db.reports.unshift({
      id: generateId('rep'),
      targetType: 'live',
      targetId: room.id,
      reporterId: req.authUser!.id,
      reason,
      status: 'open',
      createdAt: Date.now(),
    });
    saveDb(db);
    res.status(201).json({ ok: true });
  });

  app.get('/api/live/:id/messages', (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const room = db.liveRooms.find((r) => r.id === req.params.id);
    if (!room) {
      res.status(404).json({ ok: false, error: 'Live room not found.' });
      return;
    }
    const viewerId = req.authUser?.id || null;
    const onlineIds = realtimeHub.getOnlineUserIds();
    const messages = db.liveMessages
      .filter((m) => m.roomId === room.id)
      .slice(-100)
      .map((m) => {
        const sender = db.users.find((u) => u.id === m.senderId);
        return {
          ...m,
          supporterRank: getSupporterRank(room, m.senderId),
          sender: sender ? toPublicUser(db, sender, viewerId, onlineIds) : null,
        };
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, messages });
  });

  // Incremental gift-events catch-up endpoint for reconnection recovery & proxy-safe real-time fallback
  app.get('/api/live/:id/gift-events', (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const room = db.liveRooms.find((r) => r.id === req.params.id);
    if (!room) {
      res.status(404).json({ ok: false, error: 'Live room not found.' });
      return;
    }
    const since = Math.max(0, Number(req.query.since || 0));
    const viewerId = req.authUser?.id || null;
    const onlineIds = realtimeHub.getOnlineUserIds();
    const events = (db.liveGiftEvents || [])
      .filter((e) => e.roomId === room.id && e.createdAt > since)
      .slice(-50)
      .map((e) => {
        const sender = db.users.find((u) => u.id === e.senderId);
        return {
          ...e,
          eventId: e.id,
          supporterRank: getSupporterRank(room, e.senderId),
          sender: sender ? toPublicUser(db, sender, viewerId, onlineIds) : null,
        };
      });
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      roomStatus: room.status,
      viewerCount: room.status === 'live' ? realtimeHub.getLiveViewerCount(room.id) : 0,
      likesCount: room.likesCount || 0,
      totalGiftsCoins: room.totalGiftsCoins || 0,
      goalProgress: room.goalProgress || 0,
      goalTarget: room.goalTarget || 20,
      pkHostScore: room.pkHostScore || 0,
      pkOpponentScore: room.pkOpponentScore || 0,
      events,
    });
  });

  app.post('/api/live/:id/messages', requireAuth, rateLimitMiddleware('live_chat', 40), (req: AuthenticatedRequest, res: Response) => {
    const text = String(req.body?.text || '').trim().slice(0, 300);
    if (!text) {
      res.status(400).json({ ok: false, error: 'Enter a chat message.' });
      return;
    }
    const db = loadDb();
    const room = db.liveRooms.find((r) => r.id === req.params.id && r.status === 'live');
    if (!room) {
      res.status(404).json({ ok: false, error: 'Live stream has ended or does not exist.' });
      return;
    }
    const isHostOrMod = room.hostId === req.authUser!.id || room.moderatorIds.includes(req.authUser!.id);
    if (room.allowComments === false && !isHostOrMod) {
      res.status(403).json({ ok: false, error: 'Comments are turned off for this LIVE.' });
      return;
    }
    if (room.blockedUserIds.includes(req.authUser!.id) || room.mutedUserIds.includes(req.authUser!.id)) {
      res.status(403).json({ ok: false, error: 'You are muted or blocked in this live room.' });
      return;
    }
    if (!isHostOrMod && room.slowModeSec && room.slowModeSec > 0) {
      const key = `${room.id}:${req.authUser!.id}`;
      const lastTs = liveChatCooldowns.get(key) || 0;
      const waitMs = room.slowModeSec * 1000 - (Date.now() - lastTs);
      if (waitMs > 0) {
        res.status(429).json({
          ok: false,
          error: `Slow mode is on. Wait ${Math.ceil(waitMs / 1000)}s before commenting again.`,
        });
        return;
      }
      liveChatCooldowns.set(key, Date.now());
    }

    const lower = text.toLowerCase();
    const blockedWords = room.blockedWords || [];
    if (!isHostOrMod && blockedWords.some((w) => w && lower.includes(w))) {
      res.status(400).json({
        ok: false,
        error: 'Your comment was filtered by this LIVE room safety settings.',
      });
      return;
    }

    const msg = {
      id: generateId('lmsg'),
      roomId: room.id,
      senderId: req.authUser!.id,
      text,
      type: 'chat' as const,
      createdAt: Date.now(),
    };
    db.liveMessages.push(msg);
    room.totalComments = (room.totalComments || 0) + 1;
    if (db.liveMessages.length > 5000) db.liveMessages = db.liveMessages.slice(-5000);
    saveDb(db);

    const hydrated = {
      ...msg,
      supporterRank: getSupporterRank(room, req.authUser!.id),
      sender: toPublicUser(db, req.authUser!, req.authUser!.id, realtimeHub.getOnlineUserIds()),
    };
    realtimeHub.broadcastToRoomAndHost(room.id, room.hostId, { type: 'live:message', roomId: room.id, message: hydrated });
    res.status(201).json({ ok: true, message: hydrated });
  });

  app.post('/api/live/:id/moderate', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const room = db.liveRooms.find((r) => r.id === req.params.id && r.status === 'live');
    if (!room) {
      res.status(404).json({ ok: false, error: 'Live room not found.' });
      return;
    }
    const actorId = req.authUser!.id;
    const isHostOrMod =
      room.hostId === actorId ||
      room.moderatorIds.includes(actorId) ||
      ['admin', 'super_admin', 'moderator'].includes(req.authUser!.role);
    if (!isHostOrMod) {
      res.status(403).json({ ok: false, error: 'Only host or moderators can manage this live room.' });
      return;
    }

    const action = String(req.body?.action || '');
    const targetUserId = String(req.body?.targetUserId || '').trim();

    if (action === 'pin') {
      room.pinnedMessage = String(req.body?.text || '').trim().slice(0, 240);
      realtimeHub.broadcastToRoom(room.id, { type: 'live:pin', roomId: room.id, pinnedMessage: room.pinnedMessage });
    } else if (action === 'mute' && targetUserId && targetUserId !== room.hostId) {
      if (!room.mutedUserIds.includes(targetUserId)) room.mutedUserIds.push(targetUserId);
    } else if (action === 'block' && targetUserId && targetUserId !== room.hostId) {
      if (!room.blockedUserIds.includes(targetUserId)) room.blockedUserIds.push(targetUserId);
      realtimeHub.sendToUser(targetUserId, { type: 'live:blocked', roomId: room.id });
    } else if (action === 'add_mod' && targetUserId && room.hostId === actorId) {
      if (!room.moderatorIds.includes(targetUserId)) room.moderatorIds.push(targetUserId);
    } else if ((action === 'invite_guest' || action === 'approve_guest') && targetUserId && room.hostId === actorId) {
      if (!room.guestIds.includes(targetUserId)) room.guestIds.push(targetUserId);
      room.guestRequests = (room.guestRequests || []).filter((id) => id !== targetUserId);
      pushNotification(db, {
        recipientId: targetUserId,
        actorId,
        type: 'live_invite',
        roomId: room.id,
        text:
          action === 'approve_guest'
            ? `approved your request to join LIVE "${room.title}"`
            : `invited you to join LIVE as a guest in "${room.title}"`,
      });
      realtimeHub.broadcastToRoom(room.id, { type: 'live:guest_update', roomId: room.id, guestIds: room.guestIds });
    } else if (action === 'reject_guest' && targetUserId && room.hostId === actorId) {
      room.guestRequests = (room.guestRequests || []).filter((id) => id !== targetUserId);
    } else if (action === 'remove_guest' && targetUserId && room.hostId === actorId) {
      room.guestIds = room.guestIds.filter((id) => id !== targetUserId);
      realtimeHub.broadcastToRoom(room.id, { type: 'live:guest_update', roomId: room.id, guestIds: room.guestIds });
    } else if (action === 'start_pk' && targetUserId && room.hostId === actorId) {
      room.pkOpponentId = targetUserId;
      room.pkHostScore = 0;
      room.pkOpponentScore = 0;
      room.pkEndsAt = Date.now() + 3 * 60 * 1000;
      pushNotification(db, {
        recipientId: targetUserId,
        actorId,
        type: 'live_invite',
        roomId: room.id,
        text: `started a 3-minute LIVE PK Battle with you!`,
      });
      realtimeHub.broadcastToRoom(room.id, {
        type: 'live:pk_update',
        roomId: room.id,
        pkOpponentId: targetUserId,
        pkHostScore: 0,
        pkOpponentScore: 0,
        pkEndsAt: room.pkEndsAt,
      });
    } else if (action === 'end_pk' && room.hostId === actorId) {
      room.pkOpponentId = null;
      room.pkEndsAt = null;
      realtimeHub.broadcastToRoom(room.id, {
        type: 'live:pk_update',
        roomId: room.id,
        pkOpponentId: null,
        pkHostScore: room.pkHostScore,
        pkOpponentScore: room.pkOpponentScore,
        pkEndsAt: null,
      });
    } else if (action === 'slow_mode') {
      room.slowModeSec = Math.max(0, Math.min(60, Math.floor(Number(req.body?.seconds || 0))));
      realtimeHub.broadcastToRoom(room.id, { type: 'live:settings', roomId: room.id, slowModeSec: room.slowModeSec });
    } else if (action === 'toggle_comments') {
      room.allowComments = req.body?.enabled !== false;
      realtimeHub.broadcastToRoom(room.id, { type: 'live:settings', roomId: room.id, allowComments: room.allowComments });
    } else if (action === 'toggle_gifts') {
      room.allowGifts = req.body?.enabled !== false;
      realtimeHub.broadcastToRoom(room.id, { type: 'live:settings', roomId: room.id, allowGifts: room.allowGifts });
    } else if (action === 'set_words') {
      room.blockedWords = Array.isArray(req.body?.words)
        ? req.body.words.map((w: unknown) => String(w || '').trim().toLowerCase().slice(0, 32)).filter(Boolean).slice(0, 30)
        : [];
    } else if (action === 'set_goal' && room.hostId === actorId) {
      room.goalTitle = String(req.body?.goalTitle || room.goalTitle || 'LIVE Goal').trim().slice(0, 40);
      room.goalTarget = Math.max(1, Math.min(100000, Math.floor(Number(req.body?.goalTarget || 20))));
      if (req.body?.goalUnit === 'gifts' || req.body?.goalUnit === 'coins' || req.body?.goalUnit === 'likes') {
        room.goalUnit = req.body.goalUnit;
      }
      realtimeHub.broadcastToRoom(room.id, {
        type: 'live:settings',
        roomId: room.id,
        goalTitle: room.goalTitle,
        goalTarget: room.goalTarget,
        goalUnit: room.goalUnit,
        goalProgress: room.goalProgress,
      });
    } else {
      res.status(400).json({ ok: false, error: 'Unsupported moderation action.' });
      return;
    }

    saveDb(db);
    res.json({ ok: true, room });
  });

  app.post('/api/live/:id/end', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const room = db.liveRooms.find((r) => r.id === req.params.id);
    if (!room) {
      res.status(404).json({ ok: false, error: 'Live room not found.' });
      return;
    }
    if (room.hostId !== req.authUser!.id && !['admin', 'super_admin', 'moderator'].includes(req.authUser!.role)) {
      res.status(403).json({ ok: false, error: 'Only the host or an admin can end this stream.' });
      return;
    }
    const endedAt = Date.now();
    room.status = 'ended';
    room.endedAt = endedAt;
    if (typeof req.body?.replayVideoId === 'string' && req.body.replayVideoId.trim()) {
      room.replayVideoId = req.body.replayVideoId.trim();
    }
    const report = {
      roomId: room.id,
      durationSec: Math.max(1, Math.round((endedAt - room.createdAt) / 1000)),
      totalViewers: Math.max(room.peakViewers || 1, (room.uniqueViewerIds || []).length),
      peakViewers: room.peakViewers || 1,
      totalLikes: room.likesCount || 0,
      totalComments: room.totalComments || db.liveMessages.filter((m) => m.roomId === room.id && m.type === 'chat').length,
      totalGiftsCoins: room.totalGiftsCoins || 0,
      eligibleEarningsCoins: Math.floor(((room.totalGiftsCoins || 0) * db.settings.creatorSharePercent) / 100),
      sharesCount: room.sharesCount || 0,
    };
    saveDb(db);
    realtimeHub.broadcastToRoom(room.id, { type: 'live:ended', roomId: room.id, report });
    res.json({ ok: true, room, report });
  });

  // ── Real-Time Direct Messages (1-on-1, Groups, Requests, Media, Voice) ───
  app.get('/api/messages/conversations', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const userId = req.authUser!.id;
    const onlineIds = realtimeHub.getOnlineUserIds();

    const list = db.conversations
      .filter((c) => c.participantIds.includes(userId))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((c) => {
        const msgs = db.directMessages.filter((m) => m.conversationId === c.id);
        const lastMsg = msgs[msgs.length - 1] || null;
        const unreadCount = msgs.filter(
          (m) => m.senderId !== userId && !m.readByIds.includes(userId) && !m.deleted
        ).length;
        const participants = c.participantIds
          .map((pid) => db.users.find((u) => u.id === pid))
          .filter((u): u is NonNullable<typeof u> => Boolean(u))
          .map((u) => toPublicUser(db, u, userId, onlineIds));

        return {
          ...c,
          isRequest: !c.acceptedByIds.includes(userId),
          unreadCount,
          participants,
          lastMessage: lastMsg
            ? {
                id: lastMsg.id,
                senderId: lastMsg.senderId,
                text: lastMsg.deleted ? 'Message deleted' : lastMsg.text,
                mediaType: lastMsg.mediaType || null,
                createdAt: lastMsg.createdAt,
              }
            : null,
        };
      });

    res.json({ ok: true, conversations: list });
  });

  app.post('/api/messages/conversations', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const actorId = req.authUser!.id;
    const rawTargets: string[] = Array.isArray(req.body?.participantIds)
      ? req.body.participantIds.map((id: unknown) => String(id).trim()).filter(Boolean)
      : req.body?.targetUserId
      ? [String(req.body.targetUserId).trim()]
      : [];

    const uniqueTargets: string[] = Array.from(new Set(rawTargets.filter((id) => id !== actorId)));
    if (uniqueTargets.length === 0) {
      res.status(400).json({ ok: false, error: 'Select at least one recipient.' });
      return;
    }
    if (uniqueTargets.length > 20) {
      res.status(400).json({ ok: false, error: 'Group conversations support up to 20 members.' });
      return;
    }

    for (const tid of uniqueTargets) {
      const targetUser = db.users.find((u) => u.id === tid && u.status === 'active');
      if (!targetUser) {
        res.status(404).json({ ok: false, error: 'One or more users were not found.' });
        return;
      }
      const blocked = db.blocks.some(
        (b) =>
          (b.blockerId === tid && b.targetId === actorId) ||
          (b.blockerId === actorId && b.targetId === tid)
      );
      if (blocked) {
        res.status(403).json({ ok: false, error: 'Messaging is unavailable due to block settings.' });
        return;
      }
      if (targetUser.allowMessages === 'none') {
        res.status(403).json({ ok: false, error: `@${targetUser.username} does not accept direct messages.` });
        return;
      }
    }

    const isGroup = uniqueTargets.length > 1 || Boolean(req.body?.isGroup);
    const participantIds = [actorId, ...uniqueTargets];

    if (!isGroup) {
      const existingConv = db.conversations.find(
        (c) =>
          !c.isGroup &&
          c.participantIds.length === 2 &&
          c.participantIds.includes(actorId) &&
          c.participantIds.includes(uniqueTargets[0])
      );
      if (existingConv) {
        res.json({ ok: true, conversation: existingConv });
        return;
      }
    }

    // Determine message requests: if target follows actor, auto-accept; otherwise starts as message request for target
    const acceptedByIds = [actorId];
    for (const tid of uniqueTargets) {
      const targetFollowsActor = db.follows.some((f) => f.followerId === tid && f.followingId === actorId);
      if (targetFollowsActor) acceptedByIds.push(tid);
    }

    const now = Date.now();
    const conversation = {
      id: generateId('conv'),
      isGroup,
      title: isGroup ? String(req.body?.title || 'Group Chat').trim().slice(0, 60) : '',
      participantIds,
      acceptedByIds,
      createdBy: actorId,
      createdAt: now,
      updatedAt: now,
    };
    db.conversations.unshift(conversation);
    saveDb(db);
    res.status(201).json({ ok: true, conversation });
  });

  app.post('/api/messages/conversations/:id/accept', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const conv = db.conversations.find(
      (c) => c.id === req.params.id && c.participantIds.includes(req.authUser!.id)
    );
    if (!conv) {
      res.status(404).json({ ok: false, error: 'Conversation not found.' });
      return;
    }
    if (!conv.acceptedByIds.includes(req.authUser!.id)) {
      conv.acceptedByIds.push(req.authUser!.id);
      saveDb(db);
    }
    res.json({ ok: true });
  });

  app.get('/api/messages/conversations/:id/messages', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const userId = req.authUser!.id;
    const conv = db.conversations.find((c) => c.id === req.params.id && c.participantIds.includes(userId));
    if (!conv) {
      res.status(404).json({ ok: false, error: 'Conversation not found.' });
      return;
    }
    const onlineIds = realtimeHub.getOnlineUserIds();
    let changed = false;
    const msgs = db.directMessages
      .filter((m) => m.conversationId === conv.id)
      .slice(-100)
      .map((m) => {
        if (!m.readByIds.includes(userId)) {
          m.readByIds.push(userId);
          changed = true;
        }
        const sender = db.users.find((u) => u.id === m.senderId);
        return {
          ...m,
          mediaUrl: m.mediaFilename ? `/api/media/messages/${encodeURIComponent(m.mediaFilename)}` : null,
          sender: sender ? toPublicUser(db, sender, userId, onlineIds) : null,
        };
      });

    if (changed) {
      saveDb(db);
      for (const pid of conv.participantIds) {
        if (pid !== userId) {
          realtimeHub.sendToUser(pid, { type: 'dm:read', conversationId: conv.id, readerId: userId });
        }
      }
    }

    res.json({ ok: true, messages: msgs });
  });

  app.post(
    '/api/messages/conversations/:id/messages',
    requireAuth,
    rateLimitMiddleware('dm_send', 45),
    (req: AuthenticatedRequest, res: Response) => {
      messageUpload.single('media')(req, res, (err) => {
        if (err) {
          res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Attachment upload failed.' });
          return;
        }
        const db = loadDb();
        const userId = req.authUser!.id;
        const conv = db.conversations.find((c) => c.id === req.params.id && c.participantIds.includes(userId));
        if (!conv) {
          if (req.file) safeDeleteMediaFile(MESSAGES_DIR, req.file.filename);
          res.status(404).json({ ok: false, error: 'Conversation not found.' });
          return;
        }

        const text = String(req.body?.text || '').trim().slice(0, 1000);
        if (!text && !req.file) {
          res.status(400).json({ ok: false, error: 'Write a message or attach media.' });
          return;
        }

        const mediaMeta = req.file ? ALLOWED_MESSAGE_MIMES[req.file.mimetype] : null;
        const now = Date.now();
        const msg = {
          id: generateId('msg'),
          conversationId: conv.id,
          senderId: userId,
          text,
          mediaType: mediaMeta?.mediaType || null,
          mediaFilename: req.file ? req.file.filename : null,
          reactions: [],
          readByIds: [userId],
          deleted: false,
          createdAt: now,
        };
        db.directMessages.push(msg);
        conv.updatedAt = now;
        if (!conv.acceptedByIds.includes(userId)) conv.acceptedByIds.push(userId);

        const hydrated = {
          ...msg,
          mediaUrl: msg.mediaFilename ? `/api/media/messages/${encodeURIComponent(msg.mediaFilename)}` : null,
          sender: toPublicUser(db, req.authUser!, userId, realtimeHub.getOnlineUserIds()),
        };

        for (const pid of conv.participantIds) {
          if (pid !== userId) {
            realtimeHub.sendToUser(pid, {
              type: 'dm:message',
              conversationId: conv.id,
              message: hydrated,
            });
            pushNotification(db, {
              recipientId: pid,
              actorId: userId,
              type: 'message',
              conversationId: conv.id,
              text: text ? text.slice(0, 100) : `sent a ${mediaMeta?.mediaType || 'media'} attachment`,
            });
          }
        }

        saveDb(db);
        res.status(201).json({ ok: true, message: hydrated });
      });
    }
  );

  app.post('/api/messages/:messageId/react', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const emoji = String(req.body?.emoji || '').trim().slice(0, 8);
    if (!emoji) {
      res.status(400).json({ ok: false, error: 'Emoji required.' });
      return;
    }
    const db = loadDb();
    const userId = req.authUser!.id;
    const msg = db.directMessages.find((m) => m.id === req.params.messageId);
    if (!msg) {
      res.status(404).json({ ok: false, error: 'Message not found.' });
      return;
    }
    const conv = db.conversations.find((c) => c.id === msg.conversationId && c.participantIds.includes(userId));
    if (!conv) {
      res.status(403).json({ ok: false, error: 'Forbidden.' });
      return;
    }
    const existingIdx = msg.reactions.findIndex((r) => r.userId === userId && r.emoji === emoji);
    if (existingIdx >= 0) {
      msg.reactions.splice(existingIdx, 1);
    } else {
      msg.reactions.push({ userId, emoji });
    }
    saveDb(db);
    for (const pid of conv.participantIds) {
      realtimeHub.sendToUser(pid, {
        type: 'dm:reaction',
        conversationId: conv.id,
        messageId: msg.id,
        reactions: msg.reactions,
      });
    }
    res.json({ ok: true, reactions: msg.reactions });
  });

  app.delete('/api/messages/:messageId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const userId = req.authUser!.id;
    const msg = db.directMessages.find((m) => m.id === req.params.messageId);
    if (!msg) {
      res.status(404).json({ ok: false, error: 'Message not found.' });
      return;
    }
    if (msg.senderId !== userId) {
      res.status(403).json({ ok: false, error: 'You can only delete your own messages.' });
      return;
    }
    if (msg.mediaFilename) {
      safeDeleteMediaFile(MESSAGES_DIR, msg.mediaFilename);
      msg.mediaFilename = null;
      msg.mediaType = null;
    }
    msg.text = '';
    msg.deleted = true;
    saveDb(db);
    const conv = db.conversations.find((c) => c.id === msg.conversationId);
    if (conv) {
      for (const pid of conv.participantIds) {
        realtimeHub.sendToUser(pid, { type: 'dm:deleted', conversationId: conv.id, messageId: msg.id });
      }
    }
    res.json({ ok: true });
  });

  app.post('/api/messages/conversations/:id/report', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const reason = String(req.body?.reason || '').trim().slice(0, 240);
    if (reason.length < 3) {
      res.status(400).json({ ok: false, error: 'Provide a reason for reporting.' });
      return;
    }
    const db = loadDb();
    const conv = db.conversations.find(
      (c) => c.id === req.params.id && c.participantIds.includes(req.authUser!.id)
    );
    if (!conv) {
      res.status(404).json({ ok: false, error: 'Conversation not found.' });
      return;
    }
    db.reports.unshift({
      id: generateId('rep'),
      targetType: 'conversation',
      targetId: conv.id,
      reporterId: req.authUser!.id,
      reason,
      status: 'open',
      createdAt: Date.now(),
    });
    saveDb(db);
    res.status(201).json({ ok: true, ip: getClientIp(req) });
  });
}
