import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Response } from 'express';
import multer from 'multer';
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
  GIFTS_DIR,
  POSTERS_DIR,
  VIDEOS_DIR,
  appendAuditLog,
  createDatabaseBackup,
  ensureStorageDirectories,
  generateId,
  getStorageHealthSummary,
  hydrateVideo,
  listDatabaseBackups,
  loadDb,
  safeDeleteMediaFile,
  saveDb,
  toPublicUser,
  verifyImageMagicBytes,
  verifyVideoMagicBytes,
  type GiftAnimationStyle,
  type GiftCategory,
  type GiftDisplayStyle,
  type GiftItemRecord,
  type GiftRarity,
  type LiveGiftEventRecord,
  type UserRole,
} from '../storage.ts';
import { pushNotification } from './social.ts';

const ALLOWED_GIFT_ASSET_MIMES: Record<string, { ext: string; kind: 'image' | 'animation' | 'audio' }> = {
  'image/png': { ext: '.png', kind: 'image' },
  'image/webp': { ext: '.webp', kind: 'image' },
  'image/jpeg': { ext: '.jpg', kind: 'image' },
  'image/gif': { ext: '.gif', kind: 'animation' },
  'video/webm': { ext: '.webm', kind: 'animation' },
  'video/mp4': { ext: '.mp4', kind: 'animation' },
  'audio/mpeg': { ext: '.mp3', kind: 'audio' },
  'audio/ogg': { ext: '.ogg', kind: 'audio' },
  'audio/wav': { ext: '.wav', kind: 'audio' },
  'audio/mp4': { ext: '.m4a', kind: 'audio' },
};

function isGiftCurrentlyAvailable(gift: GiftItemRecord, now = Date.now()): boolean {
  if (!gift.enabled) return false;
  if (gift.startsAt && gift.startsAt > now) return false;
  if (gift.endsAt && gift.endsAt < now) return false;
  return true;
}

const COIN_PACKS = [
  { id: 'pack_100', coins: 100, priceUsdCents: 149, label: 'Starter Pack' },
  { id: 'pack_500', coins: 500, priceUsdCents: 699, label: 'Creator Boost' },
  { id: 'pack_1500', coins: 1500, priceUsdCents: 1999, label: 'Super Fan' },
  { id: 'pack_5000', coins: 5000, priceUsdCents: 6499, label: 'VIP Vault' },
];

export function registerEconomyAndAdminRoutes(app: Express): void {
  // ── Virtual Economy: Coins, Gifts, Leaderboards & Payouts ────────────────
  app.get('/api/wallet/catalog', (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const now = Date.now();
    const gifts = db.gifts
      .filter((g) => isGiftCurrentlyAvailable(g, now))
      .sort((a, b) => (a.sortOrder ?? 90) - (b.sortOrder ?? 90) || a.coinCost - b.coinCost);

    const viewer = req.authUser ? db.users.find((u) => u.id === req.authUser!.id) : null;
    const sendCounts = new Map<string, number>();
    for (const ev of db.liveGiftEvents || []) {
      sendCounts.set(ev.giftId, (sendCounts.get(ev.giftId) || 0) + ev.quantity);
    }
    for (const tx of db.transactions) {
      if (tx.type === 'gift_sent' && tx.giftId && !sendCounts.has(tx.giftId)) {
        sendCounts.set(tx.giftId, (sendCounts.get(tx.giftId) || 0) + 1);
      }
    }
    const popularGiftIds = Array.from(sendCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([id]) => id);

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      gifts,
      favoriteGiftIds: viewer?.favoriteGiftIds || [],
      recentGiftIds: viewer?.recentGiftIds || [],
      popularGiftIds,
      coinPacks: COIN_PACKS,
      creatorSharePercent: db.settings.creatorSharePercent,
      coinRateUsdCentsPer100: db.settings.coinRateUsdCentsPer100,
    });
  });

  app.post('/api/gifts/favorite', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const giftId = String(req.body?.giftId || '').trim();
    const db = loadDb();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ ok: false, error: 'Account not found.' });
      return;
    }
    if (!db.gifts.some((g) => g.id === giftId)) {
      res.status(404).json({ ok: false, error: 'Gift not found.' });
      return;
    }
    const favs = new Set(user.favoriteGiftIds || []);
    let favorited: boolean;
    if (favs.has(giftId)) {
      favs.delete(giftId);
      favorited = false;
    } else {
      favs.add(giftId);
      favorited = true;
    }
    user.favoriteGiftIds = Array.from(favs).slice(0, 60);
    saveDb(db);
    res.json({ ok: true, favorited, favoriteGiftIds: user.favoriteGiftIds });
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
  // Server-side combo state: groups rapid repeated sends by same viewer+gift+room visually while keeping every financial transaction strictly atomic & separate
  const activeGiftCombos = new Map<string, { comboCount: number; lastAt: number }>();

  // Backend-authoritative Gift Send (Live Stream or Video)
  app.post(
    '/api/gifts/send',
    requireAuth,
    rateLimitMiddleware('gift_send', 45),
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

      const giftId = String(req.body?.giftId || '').trim();
      const recipientId = String(req.body?.recipientId || '').trim();
      const roomId = req.body?.roomId ? String(req.body.roomId).trim() : null;
      const videoId = req.body?.videoId ? String(req.body.videoId).trim() : null;
      const rawQty = Number(req.body?.quantity ?? 1);
      if (!Number.isFinite(rawQty) || rawQty < 1 || rawQty > 99) {
        res.status(400).json({ ok: false, error: 'Gift quantity must be between 1 and 99.' });
        return;
      }
      const quantity = Math.floor(rawQty);

      const db = loadDb();
      const now = Date.now();
      const sender = db.users.find((u) => u.id === req.authUser!.id && u.status === 'active');
      const recipient = db.users.find((u) => u.id === recipientId && u.status === 'active');
      const gift = db.gifts.find((g) => g.id === giftId);

      if (!sender || !recipient) {
        res.status(404).json({ ok: false, error: 'Recipient not found.' });
        return;
      }
      if (sender.id === recipient.id) {
        res.status(400).json({ ok: false, error: 'You cannot send a gift to yourself.' });
        return;
      }
      if (!gift || !isGiftCurrentlyAvailable(gift, now)) {
        res.status(404).json({ ok: false, error: 'Selected gift is unavailable or expired.' });
        return;
      }

      let activeRoom: (typeof db.liveRooms)[number] | null = null;
      if (roomId) {
        const room = db.liveRooms.find((r) => r.id === roomId);
        if (!room || room.status !== 'live') {
          res.status(400).json({ ok: false, error: 'This LIVE stream has already ended.' });
          return;
        }
        if (room.blockedUserIds.includes(sender.id)) {
          res.status(403).json({ ok: false, error: 'You cannot send gifts in this LIVE room.' });
          return;
        }
        if (room.allowGifts === false) {
          res.status(403).json({ ok: false, error: 'Gifts are currently turned off for this LIVE.' });
          return;
        }
        activeRoom = room;
      }

      // Server-authoritative pricing (never trusts client price or balance)
      const totalCost = gift.coinCost * quantity;
      if (sender.coinBalance < totalCost) {
        res.status(400).json({
          ok: false,
          code: 'INSUFFICIENT_COINS',
          error: `Insufficient coin balance. Need ${totalCost} coins, available ${sender.coinBalance}.`,
        });
        return;
      }

      // Atomic server-side ledger transfer
      const creatorShare = Math.max(1, Math.floor((totalCost * db.settings.creatorSharePercent) / 100));
      const platformCommission = Math.max(0, totalCost - creatorShare);
      sender.coinBalance -= totalCost;
      recipient.creatorEarningsCoins += creatorShare;

      // Track sender's recently used gifts
      sender.recentGiftIds = [
        gift.id,
        ...(sender.recentGiftIds || []).filter((id) => id !== gift.id),
      ].slice(0, 20);

      const senderTxId = generateId('tx');
      db.transactions.unshift(
        {
          id: senderTxId,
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

      let hydratedGiftEvent: (LiveGiftEventRecord & {
        eventId: string;
        supporterRank: number | null;
        sender: ReturnType<typeof toPublicUser>;
      }) | null = null;

      if (activeRoom) {
        activeRoom.totalGiftsCoins += totalCost;
        if (!activeRoom.supporterTotals || typeof activeRoom.supporterTotals !== 'object') {
          activeRoom.supporterTotals = {};
        }
        activeRoom.supporterTotals[sender.id] = (activeRoom.supporterTotals[sender.id] || 0) + totalCost;
        if (activeRoom.goalUnit === 'coins') {
          activeRoom.goalProgress = (activeRoom.goalProgress || 0) + totalCost;
        } else if (activeRoom.goalUnit !== 'likes') {
          activeRoom.goalProgress = (activeRoom.goalProgress || 0) + quantity;
        }

        if (activeRoom.pkOpponentId && (!activeRoom.pkEndsAt || activeRoom.pkEndsAt > now)) {
          if (recipient.id === activeRoom.pkOpponentId) {
            activeRoom.pkOpponentScore += totalCost;
          } else {
            activeRoom.pkHostScore += totalCost;
          }
        }

        // Compute combo count within 5s window for same viewer + gift + room
        const comboKey = `${activeRoom.id}:${sender.id}:${gift.id}`;
        const prevCombo = activeGiftCombos.get(comboKey);
        const comboCount =
          prevCombo && now - prevCombo.lastAt <= 5500 ? prevCombo.comboCount + quantity : quantity;
        activeGiftCombos.set(comboKey, { comboCount, lastAt: now });
        if (activeGiftCombos.size > 500) {
          for (const [ck, cv] of activeGiftCombos.entries()) {
            if (now - cv.lastAt > 15000) activeGiftCombos.delete(ck);
          }
        }

        const sortedSupporters = Object.entries(activeRoom.supporterTotals)
          .filter(([, v]) => v > 0)
          .sort((a, b) => b[1] - a[1]);
        const sIdx = sortedSupporters.findIndex(([uid]) => uid === sender.id);
        const supporterRank = sIdx >= 0 && sIdx < 10 ? sIdx + 1 : null;

        const eventRecord: LiveGiftEventRecord = {
          id: generateId('gevt'),
          roomId: activeRoom.id,
          senderId: sender.id,
          recipientId: recipient.id,
          giftId: gift.id,
          giftName: gift.name,
          giftIcon: gift.icon,
          giftCategory: gift.category,
          animationStyle: gift.animationStyle,
          effectKey: gift.effectKey,
          displayStyle: gift.displayStyle,
          rarity: gift.rarity,
          durationMs: gift.durationMs,
          priority: gift.priority,
          thumbnailUrl: gift.thumbnailUrl || null,
          animationAssetUrl: gift.animationAssetUrl || null,
          soundAssetUrl: gift.soundAssetUrl || null,
          quantity,
          unitCoinCost: gift.coinCost,
          totalCoins: totalCost,
          creatorEarningsCoins: creatorShare,
          platformCommissionCoins: platformCommission,
          comboCount,
          comboKey,
          txId: senderTxId,
          createdAt: now,
        };
        if (!Array.isArray(db.liveGiftEvents)) db.liveGiftEvents = [];
        db.liveGiftEvents.push(eventRecord);

        const onlineIds = realtimeHub.getOnlineUserIds();
        const senderPublic = toPublicUser(db, sender, sender.id, onlineIds);
        hydratedGiftEvent = {
          ...eventRecord,
          eventId: eventRecord.id,
          supporterRank,
          sender: senderPublic,
        };

        const liveMsg = {
          id: generateId('lmsg'),
          roomId: activeRoom.id,
          senderId: sender.id,
          text: `sent ${gift.icon} ${gift.name}${comboCount > 1 ? ` ×${comboCount}` : ''} (${totalCost} coins)`,
          type: 'gift' as const,
          giftName: gift.name,
          giftCoins: totalCost,
          createdAt: now,
        };
        db.liveMessages.push(liveMsg);

        // Guaranteed immediate delivery to ALL viewers in room AND the host!
        realtimeHub.broadcastToRoomAndHost(activeRoom.id, activeRoom.hostId, {
          type: 'live:gift',
          eventId: eventRecord.id,
          roomId: activeRoom.id,
          giftEvent: hydratedGiftEvent,
          gift: { ...gift, quantity, totalCost, comboCount },
          sender: senderPublic,
          supporterRank,
          message: {
            ...liveMsg,
            supporterRank,
            sender: senderPublic,
          },
          pkHostScore: activeRoom.pkHostScore,
          pkOpponentScore: activeRoom.pkOpponentScore,
          totalGiftsCoins: activeRoom.totalGiftsCoins,
          goalProgress: activeRoom.goalProgress,
          goalTarget: activeRoom.goalTarget,
        });
      }

      pushNotification(db, {
        recipientId: recipient.id,
        actorId: sender.id,
        type: 'gift',
        roomId: roomId || undefined,
        videoId: videoId || undefined,
        text: `sent you ${quantity}× ${gift.icon} ${gift.name} (+${creatorShare} creator coins)`,
      });

      saveDb(db);

      // Instant live wallet sync for both sender and recipient
      realtimeHub.sendToUser(sender.id, {
        type: 'wallet:updated',
        coinBalance: sender.coinBalance,
      });
      realtimeHub.sendToUser(recipient.id, {
        type: 'wallet:updated',
        creatorEarningsCoins: recipient.creatorEarningsCoins,
      });

      res.json({
        ok: true,
        coinBalance: sender.coinBalance,
        giftEvent: hydratedGiftEvent,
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

  // ── Admin Gift Management Studio & Persistent Gift Assets ─────────────────
  const giftAssetUpload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => {
        ensureStorageDirectories();
        cb(null, GIFTS_DIR);
      },
      filename: (_req, file, cb) => {
        const meta = ALLOWED_GIFT_ASSET_MIMES[file.mimetype];
        const ext = meta?.ext || '.bin';
        cb(null, `gasset_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}${ext}`);
      },
    }),
    limits: { fileSize: 15 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => {
      if (!ALLOWED_GIFT_ASSET_MIMES[file.mimetype]) {
        cb(new Error('Unsupported gift asset format. Use PNG, WebP, JPG, GIF, WebM, MP4, MP3, OGG, or WAV.'));
        return;
      }
      cb(null, true);
    },
  });

  app.post(
    '/api/admin/gifts/upload-asset',
    requireRole(['super_admin', 'admin']),
    (req: AuthenticatedRequest, res: Response) => {
      giftAssetUpload.single('asset')(req, res, (err) => {
        if (err) {
          res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Asset upload failed.' });
          return;
        }
        if (!req.file) {
          res.status(400).json({ ok: false, error: 'Select an asset file to upload.' });
          return;
        }
        const meta = ALLOWED_GIFT_ASSET_MIMES[req.file.mimetype];
        const filePath = path.resolve(GIFTS_DIR, req.file.filename);
        if (!filePath.startsWith(GIFTS_DIR + path.sep)) {
          safeDeleteMediaFile(GIFTS_DIR, req.file.filename);
          res.status(400).json({ ok: false, error: 'Invalid asset path.' });
          return;
        }
        // Magic-byte verification for images and video animations
        if (meta?.kind === 'image' || req.file.mimetype === 'image/gif') {
          const head = fs.readFileSync(filePath).subarray(0, 16);
          if (!verifyImageMagicBytes(head)) {
            safeDeleteMediaFile(GIFTS_DIR, req.file.filename);
            res.status(400).json({ ok: false, error: 'Uploaded image failed file signature validation.' });
            return;
          }
        } else if (req.file.mimetype.startsWith('video/')) {
          if (!verifyVideoMagicBytes(filePath)) {
            safeDeleteMediaFile(GIFTS_DIR, req.file.filename);
            res.status(400).json({ ok: false, error: 'Uploaded video animation failed signature validation.' });
            return;
          }
        }
        const url = `/api/media/gifts/${encodeURIComponent(req.file.filename)}`;
        res.status(201).json({
          ok: true,
          url,
          kind: meta?.kind || 'image',
          filename: req.file.filename,
          sizeBytes: req.file.size,
        });
      });
    }
  );

  app.get(
    '/api/admin/gifts/analytics',
    requireRole(['super_admin', 'admin', 'moderator']),
    (_req: AuthenticatedRequest, res: Response) => {
      const db = loadDb();
      const statsByGift = new Map<
        string,
        {
          giftId: string;
          giftName: string;
          giftIcon: string;
          totalQuantity: number;
          totalCoins: number;
          creatorEarningsCoins: number;
          platformCommissionCoins: number;
          eventsCount: number;
        }
      >();
      let grandTotalCoins = 0;
      let grandTotalGifts = 0;
      let grandCreatorCoins = 0;
      let grandCommissionCoins = 0;

      for (const ev of db.liveGiftEvents || []) {
        grandTotalCoins += ev.totalCoins;
        grandTotalGifts += ev.quantity;
        grandCreatorCoins += ev.creatorEarningsCoins;
        grandCommissionCoins += ev.platformCommissionCoins;
        const cur = statsByGift.get(ev.giftId) || {
          giftId: ev.giftId,
          giftName: ev.giftName,
          giftIcon: ev.giftIcon,
          totalQuantity: 0,
          totalCoins: 0,
          creatorEarningsCoins: 0,
          platformCommissionCoins: 0,
          eventsCount: 0,
        };
        cur.totalQuantity += ev.quantity;
        cur.totalCoins += ev.totalCoins;
        cur.creatorEarningsCoins += ev.creatorEarningsCoins;
        cur.platformCommissionCoins += ev.platformCommissionCoins;
        cur.eventsCount += 1;
        statsByGift.set(ev.giftId, cur);
      }

      res.json({
        ok: true,
        summary: {
          totalGiftEvents: (db.liveGiftEvents || []).length,
          totalGiftQuantity: grandTotalGifts,
          totalCoinsVolume: grandTotalCoins,
          creatorEarningsCoins: grandCreatorCoins,
          platformCommissionCoins: grandCommissionCoins,
          activeCatalogCount: db.gifts.filter((g) => g.enabled).length,
          totalCatalogCount: db.gifts.length,
        },
        topGifts: Array.from(statsByGift.values()).sort((a, b) => b.totalCoins - a.totalCoins).slice(0, 30),
      });
    }
  );

  app.post('/api/admin/gifts', requireRole(['super_admin', 'admin']), (req: AuthenticatedRequest, res: Response) => {
    const name = String(req.body?.name || '').trim().slice(0, 40);
    const icon = String(req.body?.icon || '🎁').trim().slice(0, 8);
    const coinCost = Math.max(1, Math.min(500000, Math.floor(Number(req.body?.coinCost || 10))));
    const category = (
      ['basic', 'premium', 'super', 'seasonal', 'custom'].includes(req.body?.category)
        ? req.body.category
        : 'custom'
    ) as GiftCategory;
    const animationStyle = (
      ['basic', 'premium', 'super', 'cosmic'].includes(req.body?.animationStyle)
        ? req.body.animationStyle
        : coinCost >= 2500
        ? 'cosmic'
        : coinCost >= 500
        ? 'super'
        : coinCost >= 100
        ? 'premium'
        : 'basic'
    ) as GiftAnimationStyle;
    const displayStyle = (
      ['pill', 'banner', 'fullscreen'].includes(req.body?.displayStyle)
        ? req.body.displayStyle
        : animationStyle === 'super' || animationStyle === 'cosmic'
        ? 'fullscreen'
        : animationStyle === 'premium'
        ? 'banner'
        : 'pill'
    ) as GiftDisplayStyle;
    const rarity = (
      ['common', 'rare', 'epic', 'legendary', 'mythic'].includes(req.body?.rarity)
        ? req.body.rarity
        : coinCost >= 2500
        ? 'mythic'
        : coinCost >= 500
        ? 'legendary'
        : coinCost >= 199
        ? 'epic'
        : coinCost >= 50
        ? 'rare'
        : 'common'
    ) as GiftRarity;
    const animationType = (
      ['sparkle', 'burst', 'crown', 'rocket'].includes(req.body?.animationType)
        ? req.body.animationType
        : animationStyle === 'super' || animationStyle === 'cosmic'
        ? 'rocket'
        : animationStyle === 'premium'
        ? 'crown'
        : 'sparkle'
    ) as 'sparkle' | 'burst' | 'crown' | 'rocket';
    const effectKey = String(req.body?.effectKey || 'generic').trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 40) || 'generic';
    const durationMs = Math.max(1500, Math.min(12000, Math.floor(Number(req.body?.durationMs || (animationStyle === 'cosmic' ? 6500 : animationStyle === 'super' ? 5200 : animationStyle === 'premium' ? 4000 : 2800)))));
    const priority = Math.max(1, Math.min(100, Math.floor(Number(req.body?.priority || (animationStyle === 'cosmic' ? 95 : animationStyle === 'super' ? 80 : animationStyle === 'premium' ? 48 : 15)))));

    if (!name) {
      res.status(400).json({ ok: false, error: 'Gift name is required.' });
      return;
    }
    const db = loadDb();
    const safeAssetUrl = (raw: unknown): string | null => {
      const s = String(raw || '').trim();
      if (!s) return null;
      if (s.startsWith('/api/media/gifts/')) return s.slice(0, 220);
      return null;
    };
    const gift: GiftItemRecord = {
      id: generateId('gift'),
      name,
      icon,
      coinCost,
      animationType,
      category,
      thumbnailUrl: safeAssetUrl(req.body?.thumbnailUrl),
      animationAssetUrl: safeAssetUrl(req.body?.animationAssetUrl),
      soundAssetUrl: safeAssetUrl(req.body?.soundAssetUrl),
      animationStyle,
      effectKey,
      durationMs,
      priority,
      displayStyle,
      rarity,
      eventTag: req.body?.eventTag ? String(req.body.eventTag).trim().slice(0, 32) : null,
      startsAt: typeof req.body?.startsAt === 'number' ? req.body.startsAt : null,
      endsAt: typeof req.body?.endsAt === 'number' ? req.body.endsAt : null,
      sortOrder: typeof req.body?.sortOrder === 'number' ? Math.floor(req.body.sortOrder) : 80,
      enabled: req.body?.enabled !== false,
    };
    db.gifts.push(gift);
    appendAuditLog(db, {
      actorId: req.authUser!.id,
      action: 'gift_created',
      targetType: 'gift',
      targetId: gift.id,
      details: `${gift.icon} ${gift.name} (${gift.coinCost} coins, ${gift.category}/${gift.animationStyle})`,
      ip: getClientIp(req),
    });
    saveDb(db);
    res.status(201).json({ ok: true, gift });
  });

  app.patch('/api/admin/gifts/:id', requireRole(['super_admin', 'admin']), (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const gift = db.gifts.find((g) => g.id === req.params.id);
    if (!gift) {
      res.status(404).json({ ok: false, error: 'Gift not found.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    if (typeof body.name === 'string' && body.name.trim()) gift.name = body.name.trim().slice(0, 40);
    if (typeof body.icon === 'string' && body.icon.trim()) gift.icon = body.icon.trim().slice(0, 8);
    if (typeof body.coinCost === 'number' && Number.isFinite(body.coinCost)) {
      gift.coinCost = Math.max(1, Math.min(500000, Math.floor(body.coinCost)));
    }
    if (typeof body.category === 'string' && ['basic', 'premium', 'super', 'seasonal', 'custom'].includes(body.category)) {
      gift.category = body.category as GiftCategory;
    }
    if (typeof body.animationStyle === 'string' && ['basic', 'premium', 'super', 'cosmic'].includes(body.animationStyle)) {
      gift.animationStyle = body.animationStyle as GiftAnimationStyle;
    }
    if (typeof body.displayStyle === 'string' && ['pill', 'banner', 'fullscreen'].includes(body.displayStyle)) {
      gift.displayStyle = body.displayStyle as GiftDisplayStyle;
    }
    if (typeof body.rarity === 'string' && ['common', 'rare', 'epic', 'legendary', 'mythic'].includes(body.rarity)) {
      gift.rarity = body.rarity as GiftRarity;
    }
    if (typeof body.effectKey === 'string' && body.effectKey.trim()) {
      gift.effectKey = body.effectKey.trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 40) || gift.effectKey;
    }
    if (typeof body.durationMs === 'number' && Number.isFinite(body.durationMs)) {
      gift.durationMs = Math.max(1500, Math.min(12000, Math.floor(body.durationMs)));
    }
    if (typeof body.priority === 'number' && Number.isFinite(body.priority)) {
      gift.priority = Math.max(1, Math.min(100, Math.floor(body.priority)));
    }
    if (typeof body.enabled === 'boolean') gift.enabled = body.enabled;
    if (body.eventTag === null || typeof body.eventTag === 'string') {
      gift.eventTag = body.eventTag ? body.eventTag.trim().slice(0, 32) : null;
    }
    if (body.startsAt === null || typeof body.startsAt === 'number') gift.startsAt = body.startsAt ?? null;
    if (body.endsAt === null || typeof body.endsAt === 'number') gift.endsAt = body.endsAt ?? null;
    if (body.thumbnailUrl === null || (typeof body.thumbnailUrl === 'string' && body.thumbnailUrl.startsWith('/api/media/gifts/'))) {
      gift.thumbnailUrl = body.thumbnailUrl ? body.thumbnailUrl.slice(0, 220) : null;
    }
    if (body.animationAssetUrl === null || (typeof body.animationAssetUrl === 'string' && body.animationAssetUrl.startsWith('/api/media/gifts/'))) {
      gift.animationAssetUrl = body.animationAssetUrl ? body.animationAssetUrl.slice(0, 220) : null;
    }
    if (body.soundAssetUrl === null || (typeof body.soundAssetUrl === 'string' && body.soundAssetUrl.startsWith('/api/media/gifts/'))) {
      gift.soundAssetUrl = body.soundAssetUrl ? body.soundAssetUrl.slice(0, 220) : null;
    }

    appendAuditLog(db, {
      actorId: req.authUser!.id,
      action: 'gift_updated',
      targetType: 'gift',
      targetId: gift.id,
      details: `${gift.icon} ${gift.name} (${gift.coinCost}c, enabled=${gift.enabled})`,
      ip: getClientIp(req),
    });
    saveDb(db);
    res.json({ ok: true, gift });
  });

  app.delete('/api/admin/gifts/:id', requireRole(['super_admin', 'admin']), (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const gift = db.gifts.find((g) => g.id === req.params.id);
    if (!gift) {
      res.status(404).json({ ok: false, error: 'Gift not found.' });
      return;
    }
    // Never destroy historical ledger references: disable/archive instead
    gift.enabled = false;
    appendAuditLog(db, {
      actorId: req.authUser!.id,
      action: 'gift_disabled',
      targetType: 'gift',
      targetId: gift.id,
      details: `Disabled ${gift.name}`,
      ip: getClientIp(req),
    });
    saveDb(db);
    res.json({ ok: true, gift });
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
