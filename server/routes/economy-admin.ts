import type { Express, Response } from 'express';
import {
  getClientIp,
  rateLimitMiddleware,
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../auth.ts';
import {
  generateVideoMetadataAI,
  moderateContentAI,
  rankRecommendationsAI,
} from '../gemini.ts';
import { realtimeHub } from '../realtime.ts';
import {
  POSTERS_DIR,
  VIDEOS_DIR,
  appendAuditLog,
  createDatabaseBackup,
  generateId,
  getStorageHealthSummary,
  hydrateVideo,
  listDatabaseBackups,
  loadDb,
  safeDeleteMediaFile,
  saveDb,
  toPublicUser,
  type UserRole,
} from '../storage.ts';
import { pushNotification } from './social.ts';

const COIN_PACKS = [
  { id: 'pack_100', coins: 100, priceUsdCents: 149, label: 'Starter Pack' },
  { id: 'pack_500', coins: 500, priceUsdCents: 699, label: 'Creator Boost' },
  { id: 'pack_1500', coins: 1500, priceUsdCents: 1999, label: 'Super Fan' },
  { id: 'pack_5000', coins: 5000, priceUsdCents: 6499, label: 'VIP Vault' },
];

export function registerEconomyAndAdminRoutes(app: Express): void {
  // ── Virtual Economy: Coins, Gifts, Leaderboards & Payouts ────────────────
  app.get('/api/wallet/catalog', (_req, res) => {
    const db = loadDb();
    res.json({
      ok: true,
      gifts: db.gifts.filter((g) => g.enabled),
      coinPacks: COIN_PACKS,
      creatorSharePercent: db.settings.creatorSharePercent,
      coinRateUsdCentsPer100: db.settings.coinRateUsdCentsPer100,
    });
  });

  app.get('/api/wallet/summary', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ ok: false, error: 'User not found.' });
      return;
    }
    const transactions = db.transactions
      .filter((t) => t.userId === user.id)
      .slice(0, 80);
    const payouts = db.payoutRequests
      .filter((p) => p.creatorId === user.id)
      .slice(0, 40);

    res.json({
      ok: true,
      coinBalance: user.coinBalance,
      creatorEarningsCoins: user.creatorEarningsCoins,
      estimatedEarningsUsdCents: Math.floor(
        (user.creatorEarningsCoins * db.settings.coinRateUsdCentsPer100) / 100
      ),
      transactions,
      payouts,
    });
  });

  // Backend-authoritative Coin Purchase Order (creates pending order verified/credited by Admin or payment webhook — zero client balance manipulation)
  app.post(
    '/api/wallet/purchase-order',
    requireAuth,
    rateLimitMiddleware('coin_order', 10),
    (req: AuthenticatedRequest, res: Response) => {
      const packId = String(req.body?.packId || '');
      const paymentReference = String(req.body?.paymentReference || '').trim().slice(0, 120);
      const pack = COIN_PACKS.find((p) => p.id === packId);
      if (!pack) {
        res.status(400).json({ ok: false, error: 'Select a valid coin pack.' });
        return;
      }
      if (paymentReference.length < 4) {
        res.status(400).json({
          ok: false,
          error: 'Enter your payment transaction reference so billing can verify and credit your coins.',
        });
        return;
      }

      const db = loadDb();
      const tx = {
        id: generateId('tx'),
        userId: req.authUser!.id,
        type: 'coin_purchase' as const,
        coinsDelta: pack.coins,
        amountUsdCents: pack.priceUsdCents,
        status: 'pending' as const,
        note: `Coin Pack (${pack.coins} coins) · Ref: ${paymentReference}`,
        createdAt: Date.now(),
      };
      db.transactions.unshift(tx);
      appendAuditLog(db, {
        actorId: req.authUser!.id,
        action: 'coin_purchase_order_created',
        targetType: 'transaction',
        targetId: tx.id,
        details: `${pack.coins} coins ($${(pack.priceUsdCents / 100).toFixed(2)}) ref=${paymentReference}`,
        ip: getClientIp(req),
      });
      saveDb(db);

      res.status(201).json({
        ok: true,
        transaction: tx,
        message: 'Purchase order submitted for backend payment verification.',
      });
    }
  );

  const processedGiftKeys = new Map<string, number>();

  // Backend-authoritative Gift Send (Live Stream or Video)
  app.post(
    '/api/gifts/send',
    requireAuth,
    rateLimitMiddleware('gift_send', 30),
    (req: AuthenticatedRequest, res: Response) => {
      const idempotencyKey = String(req.body?.idempotencyKey || '').trim().slice(0, 80);
      if (idempotencyKey) {
        const nowCheck = Date.now();
        for (const [k, ts] of processedGiftKeys.entries()) {
          if (nowCheck - ts > 5 * 60 * 1000) processedGiftKeys.delete(k);
        }
        const scopedKey = `${req.authUser!.id}:${idempotencyKey}`;
        if (processedGiftKeys.has(scopedKey)) {
          res.status(409).json({ ok: false, error: 'Duplicate gift request already processed.' });
          return;
        }
        processedGiftKeys.set(scopedKey, nowCheck);
      }

      const giftId = String(req.body?.giftId || '');
      const recipientId = String(req.body?.recipientId || '');
      const roomId = req.body?.roomId ? String(req.body.roomId) : null;
      const videoId = req.body?.videoId ? String(req.body.videoId) : null;
      const quantity = Math.max(1, Math.min(99, Math.floor(Number(req.body?.quantity || 1))));

      const db = loadDb();
      const sender = db.users.find((u) => u.id === req.authUser!.id);
      const recipient = db.users.find((u) => u.id === recipientId && u.status === 'active');
      const gift = db.gifts.find((g) => g.id === giftId && g.enabled);

      if (!sender || !recipient) {
        res.status(404).json({ ok: false, error: 'Recipient not found.' });
        return;
      }
      if (sender.id === recipient.id) {
        res.status(400).json({ ok: false, error: 'You cannot send a gift to yourself.' });
        return;
      }
      if (!gift) {
        res.status(404).json({ ok: false, error: 'Selected gift is unavailable.' });
        return;
      }

      if (roomId) {
        const activeRoomCheck = db.liveRooms.find((r) => r.id === roomId && r.status === 'live');
        if (activeRoomCheck && activeRoomCheck.allowGifts === false) {
          res.status(403).json({ ok: false, error: 'Gifts are currently turned off for this LIVE.' });
          return;
        }
      }

      const totalCost = gift.coinCost * quantity;
      if (sender.coinBalance < totalCost) {
        res.status(400).json({
          ok: false,
          error: `Insufficient coin balance. Need ${totalCost} coins, available ${sender.coinBalance}.`,
        });
        return;
      }

      // Atomic server-side ledger transfer
      const creatorShare = Math.max(1, Math.floor((totalCost * db.settings.creatorSharePercent) / 100));
      sender.coinBalance -= totalCost;
      recipient.creatorEarningsCoins += creatorShare;

      const now = Date.now();
      db.transactions.unshift(
        {
          id: generateId('tx'),
          userId: sender.id,
          type: 'gift_sent',
          coinsDelta: -totalCost,
          targetUserId: recipient.id,
          roomId,
          videoId,
          giftId: gift.id,
          status: 'completed',
          note: `Sent ${quantity}x ${gift.name} to @${recipient.username}`,
          createdAt: now,
        },
        {
          id: generateId('tx'),
          userId: recipient.id,
          type: 'gift_received',
          coinsDelta: creatorShare,
          targetUserId: sender.id,
          roomId,
          videoId,
          giftId: gift.id,
          status: 'completed',
          note: `Received ${quantity}x ${gift.name} from @${sender.username}`,
          createdAt: now,
        }
      );

      if (roomId) {
        const room = db.liveRooms.find((r) => r.id === roomId && r.status === 'live');
        if (room) {
          room.totalGiftsCoins += totalCost;
          if (!room.supporterTotals || typeof room.supporterTotals !== 'object') {
            room.supporterTotals = {};
          }
          room.supporterTotals[sender.id] = (room.supporterTotals[sender.id] || 0) + totalCost;
          if (room.goalUnit === 'coins') {
            room.goalProgress = (room.goalProgress || 0) + totalCost;
          } else if (room.goalUnit !== 'likes') {
            room.goalProgress = (room.goalProgress || 0) + quantity;
          }

          if (room.pkOpponentId && (!room.pkEndsAt || room.pkEndsAt > now)) {
            if (recipient.id === room.pkOpponentId) {
              room.pkOpponentScore += totalCost;
            } else {
              room.pkHostScore += totalCost;
            }
          }
          const liveMsg = {
            id: generateId('lmsg'),
            roomId: room.id,
            senderId: sender.id,
            text: `sent ${quantity}x ${gift.icon} ${gift.name} (${totalCost} coins)`,
            type: 'gift' as const,
            giftName: gift.name,
            giftCoins: totalCost,
            createdAt: now,
          };
          db.liveMessages.push(liveMsg);
          realtimeHub.broadcastToRoom(room.id, {
            type: 'live:gift',
            roomId: room.id,
            gift: { ...gift, quantity, totalCost },
            sender: toPublicUser(db, sender, sender.id, realtimeHub.getOnlineUserIds()),
            message: {
              ...liveMsg,
              sender: toPublicUser(db, sender, sender.id, realtimeHub.getOnlineUserIds()),
            },
            pkHostScore: room.pkHostScore,
            pkOpponentScore: room.pkOpponentScore,
            totalGiftsCoins: room.totalGiftsCoins,
            goalProgress: room.goalProgress,
            goalTarget: room.goalTarget,
          });
        }
      }

      pushNotification(db, {
        recipientId: recipient.id,
        actorId: sender.id,
        type: 'gift',
        roomId: roomId || undefined,
        videoId: videoId || undefined,
        text: `sent you ${quantity}x ${gift.icon} ${gift.name} (+${creatorShare} creator coins)`,
      });

      saveDb(db);
      res.json({
        ok: true,
        coinBalance: sender.coinBalance,
        giftSent: { gift, quantity, totalCost, creatorShare },
      });
    }
  );

  app.get('/api/gifts/rankings', (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const viewerId = req.authUser?.id || null;
    const onlineIds = realtimeHub.getOnlineUserIds();
    const totals = new Map<string, number>();
    for (const tx of db.transactions) {
      if (tx.type === 'gift_received' && tx.status === 'completed') {
        totals.set(tx.userId, (totals.get(tx.userId) || 0) + tx.coinsDelta);
      }
    }
    const rankings = Array.from(totals.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .map(([userId, coinsEarned]) => {
        const user = db.users.find((u) => u.id === userId && u.status === 'active');
        return user ? { user: toPublicUser(db, user, viewerId, onlineIds), coinsEarned } : null;
      })
      .filter(Boolean);

    res.json({ ok: true, rankings });
  });

  // ── Creator Dashboard, Monetization & Payout Requests ────────────────────
  app.get('/api/creator/dashboard', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const userId = req.authUser!.id;
    const user = db.users.find((u) => u.id === userId);
    if (!user) {
      res.status(404).json({ ok: false, error: 'Account not found.' });
      return;
    }

    const myVideos = db.videos
      .filter((v) => v.authorId === userId && v.status !== 'removed')
      .sort((a, b) => b.createdAt - a.createdAt);

    const videoIds = new Set(myVideos.map((v) => v.id));
    const totalViews = myVideos.reduce((sum, v) => sum + v.viewsCount, 0);
    const totalShares = myVideos.reduce((sum, v) => sum + v.sharesCount, 0);
    const totalLikes = db.likes.filter((l) => videoIds.has(l.videoId)).length;
    const totalComments = db.comments.filter((c) => videoIds.has(c.videoId)).length;
    const totalFollowers = db.follows.filter((f) => f.followingId === userId).length;
    const engagementRate =
      totalViews > 0
        ? Number((((totalLikes + totalComments + totalShares) / totalViews) * 100).toFixed(2))
        : 0;

    const myLiveStreams = db.liveRooms
      .filter((r) => r.hostId === userId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 20);

    const myPayouts = db.payoutRequests
      .filter((p) => p.creatorId === userId)
      .sort((a, b) => b.createdAt - a.createdAt);

    const myTransactions = db.transactions
      .filter((t) => t.userId === userId)
      .slice(0, 50);

    res.json({
      ok: true,
      summary: {
        totalViews,
        totalFollowers,
        profileVisits: user.profileVisits,
        totalLikes,
        totalComments,
        totalShares,
        engagementRate,
        coinBalance: user.coinBalance,
        creatorEarningsCoins: user.creatorEarningsCoins,
        estimatedUsdCents: Math.floor(
          (user.creatorEarningsCoins * db.settings.coinRateUsdCentsPer100) / 100
        ),
        monetizationEnabled: user.monetizationEnabled,
        premiumTier: user.premiumTier,
      },
      videos: myVideos.map((v) => hydrateVideo(db, v, userId)).filter(Boolean),
      liveStreams: myLiveStreams,
      payouts: myPayouts,
      transactions: myTransactions,
    });
  });

  app.post('/api/creator/monetization', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ ok: false, error: 'Account not found.' });
      return;
    }
    user.monetizationEnabled = Boolean(req.body?.enabled);
    if (user.monetizationEnabled && user.role === 'user') {
      user.role = 'creator';
    }
    saveDb(db);
    res.json({ ok: true, user: toPublicUser(db, user, user.id, realtimeHub.getOnlineUserIds()) });
  });

  app.post('/api/creator/payouts', requireAuth, rateLimitMiddleware('payout_req', 5), (req: AuthenticatedRequest, res: Response) => {
    const coinsAmount = Math.floor(Number(req.body?.coinsAmount || 0));
    const method = String(req.body?.method || '').trim().slice(0, 40);
    const destination = String(req.body?.destination || '').trim().slice(0, 120);

    if (coinsAmount < 100) {
      res.status(400).json({ ok: false, error: 'Minimum withdrawal request is 100 creator coins.' });
      return;
    }
    if (!method || destination.length < 4) {
      res.status(400).json({ ok: false, error: 'Specify payout method and destination details.' });
      return;
    }

    const db = loadDb();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ ok: false, error: 'Account not found.' });
      return;
    }
    if (user.creatorEarningsCoins < coinsAmount) {
      res.status(400).json({ ok: false, error: 'Requested amount exceeds available creator earnings.' });
      return;
    }

    const usdCents = Math.floor((coinsAmount * db.settings.coinRateUsdCentsPer100) / 100);
    user.creatorEarningsCoins -= coinsAmount;
    const payout = {
      id: generateId('pay'),
      creatorId: user.id,
      coinsAmount,
      usdCents,
      method,
      destination,
      status: 'pending' as const,
      createdAt: Date.now(),
    };
    db.payoutRequests.unshift(payout);
    db.transactions.unshift({
      id: generateId('tx'),
      userId: user.id,
      type: 'payout_request',
      coinsDelta: -coinsAmount,
      amountUsdCents: usdCents,
      status: 'pending',
      note: `Payout request via ${method} (${destination})`,
      createdAt: Date.now(),
    });
    appendAuditLog(db, {
      actorId: user.id,
      action: 'creator_payout_requested',
      targetType: 'payout',
      targetId: payout.id,
      details: `${coinsAmount} coins ($${(usdCents / 100).toFixed(2)}) via ${method}`,
      ip: getClientIp(req),
    });
    saveDb(db);
    res.status(201).json({ ok: true, payout, remainingEarningsCoins: user.creatorEarningsCoins });
  });

  // ── ARATRADERS Real Gemini AI Routes (Server-Side Only) ──────────────────
  app.post('/api/ai/video-assist', requireAuth, rateLimitMiddleware('ai_assist', 15), async (req: AuthenticatedRequest, res: Response) => {
    try {
      const topic = String(req.body?.topic || '').trim();
      const existingCaption = String(req.body?.existingCaption || '').trim();
      const posterBase64 = typeof req.body?.posterBase64 === 'string' ? req.body.posterBase64.slice(0, 2_000_000) : null;
      const posterMime = typeof req.body?.posterMime === 'string' ? req.body.posterMime : null;
      if (!topic && !existingCaption && !posterBase64) {
        res.status(400).json({ ok: false, error: 'Provide a topic, draft caption, or video preview frame for AI assistance.' });
        return;
      }
      const result = await generateVideoMetadataAI({
        topic: topic || existingCaption || 'Short vertical social video',
        existingCaption,
        posterBase64,
        posterMime,
      });
      res.json({ ok: true, assist: result });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'ARATRADERS AI request failed.',
      });
    }
  });

  app.post('/api/ai/moderate', requireAuth, rateLimitMiddleware('ai_moderate', 20), async (req: AuthenticatedRequest, res: Response) => {
    try {
      const text = String(req.body?.text || '').trim();
      const contentType = (['video', 'comment', 'message', 'profile', 'report'].includes(req.body?.contentType)
        ? req.body.contentType
        : 'video') as 'video' | 'comment' | 'message' | 'profile' | 'report';
      if (!text) {
        res.status(400).json({ ok: false, error: 'Provide text to moderate.' });
        return;
      }
      const result = await moderateContentAI({ text, contentType });
      res.json({ ok: true, moderation: result });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'ARATRADERS AI moderation failed.',
      });
    }
  });

  app.post('/api/ai/recommend', requireAuth, rateLimitMiddleware('ai_recommend', 10), async (req: AuthenticatedRequest, res: Response) => {
    try {
      const db = loadDb();
      const userId = req.authUser!.id;
      const likedIds = new Set(db.likes.filter((l) => l.userId === userId).map((l) => l.videoId));
      const likedTopics = db.videos
        .filter((v) => likedIds.has(v.id))
        .slice(0, 10)
        .map((v) => `${v.category}: ${v.hashtags.join(', ')}`)
        .join('; ');
      const recentSearches = db.searchHistory
        .filter((s) => s.userId === userId)
        .slice(0, 8)
        .map((s) => s.query)
        .join(', ');

      const candidates = db.videos
        .filter((v) => v.status === 'published' && v.visibility === 'public')
        .slice(0, 25);
      if (candidates.length === 0) {
        res.json({ ok: true, rankedIds: [] });
        return;
      }
      const rankedIds = await rankRecommendationsAI({
        viewerContext: `Liked: ${likedTopics || 'none yet'}. Searches: ${recentSearches || 'none'}.`,
        candidates: candidates.map((c) => ({
          id: c.id,
          caption: c.caption,
          category: c.category,
          hashtags: c.hashtags,
        })),
      });
      res.json({ ok: true, rankedIds });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'ARATRADERS AI recommendations unavailable.',
      });
    }
  });

  // ── Secure Admin Control Panel (RBAC: super_admin / admin / moderator) ───
  app.get('/api/admin/bootstrap-status', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const hasSuperAdmin = db.users.some((u) => u.role === 'super_admin' && u.status === 'active');
    res.json({
      ok: true,
      hasSuperAdmin,
      canClaimBootstrap: !hasSuperAdmin || Boolean(process.env.ADMIN_BOOTSTRAP_PASSCODE),
      currentRole: req.authUser!.role,
    });
  });

  app.post('/api/admin/claim', requireAuth, rateLimitMiddleware('admin_claim', 5), (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const hasSuperAdmin = db.users.some((u) => u.role === 'super_admin' && u.status === 'active');
    const configuredPasscode = String(process.env.ADMIN_BOOTSTRAP_PASSCODE || '').trim();
    const suppliedPasscode = String(req.body?.passcode || '').trim();

    if (configuredPasscode) {
      if (suppliedPasscode !== configuredPasscode) {
        res.status(403).json({ ok: false, error: 'Invalid admin bootstrap passcode.' });
        return;
      }
    } else if (hasSuperAdmin) {
      res.status(403).json({
        ok: false,
        error: 'A Super Admin already exists. Ask them to assign your role.',
      });
      return;
    }

    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ ok: false, error: 'User not found.' });
      return;
    }
    user.role = 'super_admin';
    user.verified = true;
    appendAuditLog(db, {
      actorId: user.id,
      action: 'super_admin_claimed',
      targetType: 'user',
      targetId: user.id,
      details: `@${user.username} claimed Super Admin role`,
      ip: getClientIp(req),
    });
    saveDb(db);
    res.json({ ok: true, user: toPublicUser(db, user, user.id, realtimeHub.getOnlineUserIds()) });
  });

  app.get(
    '/api/admin/overview',
    requireRole(['super_admin', 'admin', 'moderator']),
    (req: AuthenticatedRequest, res: Response) => {
      const db = loadDb();
      const onlineIds = realtimeHub.getOnlineUserIds();
      const totalViews = db.videos.reduce((acc, v) => acc + v.viewsCount, 0);
      const pendingOrders = db.transactions.filter((t) => t.type === 'coin_purchase' && t.status === 'pending');
      const pendingPayouts = db.payoutRequests.filter((p) => p.status === 'pending');

      res.json({
        ok: true,
        stats: {
          totalUsers: db.users.length,
          onlineUsers: onlineIds.size,
          totalVideos: db.videos.filter((v) => v.status !== 'removed').length,
          totalViews,
          activeLiveRooms: db.liveRooms.filter((r) => r.status === 'live').length,
          openReports: db.reports.filter((r) => r.status === 'open').length,
          pendingCoinOrders: pendingOrders.length,
          pendingPayouts: pendingPayouts.length,
        },
        users: db.users.slice(0, 150).map((u) => ({
          ...toPublicUser(db, u, req.authUser!.id, onlineIds),
          email: u.email,
          coinBalance: u.coinBalance,
          creatorEarningsCoins: u.creatorEarningsCoins,
        })),
        reports: db.reports.slice(0, 100).map((r) => {
          const reporter = db.users.find((u) => u.id === r.reporterId);
          const video = r.videoId ? db.videos.find((v) => v.id === r.videoId) : null;
          return {
            ...r,
            reporterUsername: reporter?.username || 'unknown',
            videoCaption: video?.caption || null,
          };
        }),
        gifts: db.gifts,
        payoutRequests: db.payoutRequests.slice(0, 100).map((p) => {
          const creator = db.users.find((u) => u.id === p.creatorId);
          return { ...p, creatorUsername: creator?.username || 'unknown' };
        }),
        transactions: db.transactions.slice(0, 120).map((t) => {
          const u = db.users.find((usr) => usr.id === t.userId);
          return { ...t, username: u?.username || 'unknown' };
        }),
        settings: db.settings,
        auditLogs: db.auditLogs.slice(0, 120).map((a) => {
          const actor = db.users.find((u) => u.id === a.actorId);
          return { ...a, actorUsername: actor?.username || 'system' };
        }),
      });
    }
  );

  app.patch(
    '/api/admin/users/:id',
    requireRole(['super_admin', 'admin', 'moderator']),
    (req: AuthenticatedRequest, res: Response) => {
      const db = loadDb();
      const target = db.users.find((u) => u.id === req.params.id);
      if (!target) {
        res.status(404).json({ ok: false, error: 'User not found.' });
        return;
      }
      if (target.role === 'super_admin' && req.authUser!.role !== 'super_admin') {
        res.status(403).json({ ok: false, error: 'Only a Super Admin can modify another Super Admin.' });
        return;
      }

      const changes: string[] = [];
      if (typeof req.body?.verified === 'boolean') {
        target.verified = req.body.verified;
        changes.push(`verified=${target.verified}`);
        pushNotification(db, {
          recipientId: target.id,
          actorId: req.authUser!.id,
          type: 'verification',
          text: target.verified ? 'Your ARATRADERS account is now verified.' : 'Verification badge updated.',
        });
      }
      if (['active', 'suspended', 'banned'].includes(req.body?.status)) {
        target.status = req.body.status;
        changes.push(`status=${target.status}`);
        if (target.status !== 'active') {
          db.sessions = db.sessions.filter((s) => s.userId !== target.id);
        }
      }
      if (
        ['user', 'creator', 'moderator', 'admin', 'super_admin'].includes(req.body?.role) &&
        ['super_admin', 'admin'].includes(req.authUser!.role)
      ) {
        const nextRole = req.body.role as UserRole;
        if (nextRole === 'super_admin' && req.authUser!.role !== 'super_admin') {
          res.status(403).json({ ok: false, error: 'Only Super Admin can grant Super Admin role.' });
          return;
        }
        target.role = nextRole;
        changes.push(`role=${nextRole}`);
      }

      appendAuditLog(db, {
        actorId: req.authUser!.id,
        action: 'admin_user_updated',
        targetType: 'user',
        targetId: target.id,
        details: `@${target.username}: ${changes.join(', ')}`,
        ip: getClientIp(req),
      });
      saveDb(db);
      res.json({ ok: true, user: toPublicUser(db, target, req.authUser!.id, realtimeHub.getOnlineUserIds()) });
    }
  );

  app.post(
    '/api/admin/reports/:id/resolve',
    requireRole(['super_admin', 'admin', 'moderator']),
    (req: AuthenticatedRequest, res: Response) => {
      const action = String(req.body?.action || '');
      const db = loadDb();
      const report = db.reports.find((r) => r.id === req.params.id);
      if (!report) {
        res.status(404).json({ ok: false, error: 'Report not found.' });
        return;
      }

      if (action === 'remove_video' && report.videoId) {
        const vidIdx = db.videos.findIndex((v) => v.id === report.videoId);
        if (vidIdx >= 0) {
          const v = db.videos[vidIdx];
          safeDeleteMediaFile(VIDEOS_DIR, v.videoFilename);
          safeDeleteMediaFile(POSTERS_DIR, v.posterFilename);
          v.status = 'removed';
        }
        report.status = 'resolved';
      } else if (action === 'dismiss') {
        report.status = 'dismissed';
      } else {
        report.status = 'resolved';
      }
      report.resolvedBy = req.authUser!.id;
      if (typeof req.body?.aiSummary === 'string') {
        report.aiModerationSummary = req.body.aiSummary.slice(0, 300);
      }

      appendAuditLog(db, {
        actorId: req.authUser!.id,
        action: `report_${action || 'resolved'}`,
        targetType: report.targetType,
        targetId: report.targetId,
        details: `Report ${report.id} marked ${report.status}`,
        ip: getClientIp(req),
      });
      saveDb(db);
      res.json({ ok: true, report });
    }
  );

  app.post(
    '/api/admin/transactions/:id/verify',
    requireRole(['super_admin', 'admin']),
    (req: AuthenticatedRequest, res: Response) => {
      const approve = Boolean(req.body?.approve);
      const db = loadDb();
      const tx = db.transactions.find((t) => t.id === req.params.id && t.type === 'coin_purchase');
      if (!tx || tx.status !== 'pending') {
        res.status(404).json({ ok: false, error: 'Pending coin order not found.' });
        return;
      }
      const user = db.users.find((u) => u.id === tx.userId);
      if (!user) {
        res.status(404).json({ ok: false, error: 'User not found.' });
        return;
      }

      if (approve) {
        tx.status = 'completed';
        user.coinBalance += tx.coinsDelta;
        pushNotification(db, {
          recipientId: user.id,
          actorId: req.authUser!.id,
          type: 'earnings',
          text: `Your purchase of ${tx.coinsDelta} ARATRADERS coins has been verified and credited.`,
        });
      } else {
        tx.status = 'rejected';
      }

      appendAuditLog(db, {
        actorId: req.authUser!.id,
        action: approve ? 'coin_order_approved' : 'coin_order_rejected',
        targetType: 'transaction',
        targetId: tx.id,
        details: `${tx.coinsDelta} coins for @${user.username}`,
        ip: getClientIp(req),
      });
      saveDb(db);
      res.json({ ok: true, transaction: tx });
    }
  );

  app.post(
    '/api/admin/payouts/:id/review',
    requireRole(['super_admin', 'admin']),
    (req: AuthenticatedRequest, res: Response) => {
      const approve = Boolean(req.body?.approve);
      const note = String(req.body?.note || '').trim().slice(0, 200);
      const db = loadDb();
      const payout = db.payoutRequests.find((p) => p.id === req.params.id && p.status === 'pending');
      if (!payout) {
        res.status(404).json({ ok: false, error: 'Pending payout request not found.' });
        return;
      }
      const creator = db.users.find((u) => u.id === payout.creatorId);
      payout.status = approve ? 'approved' : 'rejected';
      payout.reviewedBy = req.authUser!.id;
      payout.reviewedAt = Date.now();
      payout.note = note;

      if (!approve && creator) {
        // Refund coins back to creator earnings on rejection
        creator.creatorEarningsCoins += payout.coinsAmount;
      }

      if (creator) {
        db.transactions.unshift({
          id: generateId('tx'),
          userId: creator.id,
          type: approve ? 'payout_approved' : 'payout_rejected',
          coinsDelta: approve ? 0 : payout.coinsAmount,
          amountUsdCents: payout.usdCents,
          status: approve ? 'completed' : 'rejected',
          note: note || (approve ? 'Payout approved by finance admin' : 'Payout rejected & refunded'),
          createdAt: Date.now(),
        });
        pushNotification(db, {
          recipientId: creator.id,
          actorId: req.authUser!.id,
          type: 'earnings',
          text: approve
            ? `Your payout request ($${(payout.usdCents / 100).toFixed(2)}) has been approved.`
            : `Your payout request was rejected and ${payout.coinsAmount} coins returned.`,
        });
      }

      appendAuditLog(db, {
        actorId: req.authUser!.id,
        action: approve ? 'payout_approved' : 'payout_rejected',
        targetType: 'payout',
        targetId: payout.id,
        details: `${payout.coinsAmount} coins ($${(payout.usdCents / 100).toFixed(2)})`,
        ip: getClientIp(req),
      });
      saveDb(db);
      res.json({ ok: true, payout });
    }
  );

  app.post('/api/admin/gifts', requireRole(['super_admin', 'admin']), (req: AuthenticatedRequest, res: Response) => {
    const name = String(req.body?.name || '').trim().slice(0, 32);
    const icon = String(req.body?.icon || '🎁').trim().slice(0, 8);
    const coinCost = Math.max(1, Math.min(100000, Math.floor(Number(req.body?.coinCost || 10))));
    const animationType = (['sparkle', 'burst', 'crown', 'rocket'].includes(req.body?.animationType)
      ? req.body.animationType
      : 'sparkle') as 'sparkle' | 'burst' | 'crown' | 'rocket';
    if (!name) {
      res.status(400).json({ ok: false, error: 'Gift name is required.' });
      return;
    }
    const db = loadDb();
    const gift = {
      id: generateId('gift'),
      name,
      icon,
      coinCost,
      animationType,
      enabled: true,
    };
    db.gifts.push(gift);
    appendAuditLog(db, {
      actorId: req.authUser!.id,
      action: 'gift_created',
      targetType: 'gift',
      targetId: gift.id,
      details: `${gift.icon} ${gift.name} (${gift.coinCost} coins)`,
      ip: getClientIp(req),
    });
    saveDb(db);
    res.status(201).json({ ok: true, gift });
  });

  app.patch('/api/admin/settings', requireRole(['super_admin', 'admin']), (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    if (Array.isArray(req.body?.categories)) {
      db.settings.categories = req.body.categories
        .map((c: unknown) => String(c).trim().slice(0, 32))
        .filter(Boolean)
        .slice(0, 20);
    }
    if (Array.isArray(req.body?.featuredHashtags)) {
      db.settings.featuredHashtags = req.body.featuredHashtags
        .map((t: unknown) => String(t).replace(/^#+/, '').toLowerCase().trim().slice(0, 32))
        .filter(Boolean)
        .slice(0, 20);
    }
    if (typeof req.body?.creatorSharePercent === 'number') {
      db.settings.creatorSharePercent = Math.max(10, Math.min(95, Math.round(req.body.creatorSharePercent)));
    }
    if (typeof req.body?.maxVideoDurationSec === 'number') {
      db.settings.maxVideoDurationSec = Math.max(15, Math.min(3600, Math.round(req.body.maxVideoDurationSec)));
    }
    if (req.body?.newAnnouncement && typeof req.body.newAnnouncement.title === 'string') {
      db.settings.announcements.unshift({
        id: generateId('ann'),
        title: String(req.body.newAnnouncement.title).trim().slice(0, 80),
        body: String(req.body.newAnnouncement.body || '').trim().slice(0, 240),
        active: true,
        createdAt: Date.now(),
      });
    }
    appendAuditLog(db, {
      actorId: req.authUser!.id,
      action: 'platform_settings_updated',
      targetType: 'settings',
      targetId: 'global',
      details: `Updated settings (maxDuration=${db.settings.maxVideoDurationSec}s, share=${db.settings.creatorSharePercent}%)`,
      ip: getClientIp(req),
    });
    saveDb(db);
    res.json({ ok: true, settings: db.settings });
  });

  app.get(
    '/api/admin/storage-health',
    requireRole(['super_admin', 'admin']),
    (_req: AuthenticatedRequest, res: Response) => {
      const db = loadDb();
      res.json({
        ok: true,
        health: getStorageHealthSummary(db),
        maxVideoDurationSec: db.settings.maxVideoDurationSec,
      });
    }
  );

  app.get(
    '/api/admin/backups',
    requireRole(['super_admin', 'admin']),
    (_req: AuthenticatedRequest, res: Response) => {
      res.json({ ok: true, backups: listDatabaseBackups() });
    }
  );

  app.post(
    '/api/admin/backups/create',
    requireRole(['super_admin', 'admin']),
    (req: AuthenticatedRequest, res: Response) => {
      const db = loadDb();
      const backup = createDatabaseBackup('admin');
      if (!backup) {
        res.status(500).json({ ok: false, error: 'Could not create database backup.' });
        return;
      }
      appendAuditLog(db, {
        actorId: req.authUser!.id,
        action: 'database_backup_created',
        targetType: 'backup',
        targetId: backup.filename,
        details: `${backup.sizeBytes} bytes`,
        ip: getClientIp(req),
      });
      saveDb(db);
      res.status(201).json({ ok: true, backup, backups: listDatabaseBackups() });
    }
  );
}
