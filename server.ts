import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import {
  BOOTSTRAP_SUPER_ADMIN_EMAIL,
  attachAuthUser,
  clearSessionCookie,
  createUserSession,
  getClientIp,
  hashPassword,
  hashSecretCode,
  rateLimitMiddleware,
  requireAuth,
  revokeAllUserSessions,
  revokeSessionById,
  revokeUserSession,
  setSessionCookie,
  verifyFirebaseIdToken,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import { realtimeHub } from './server/realtime.ts';
import { registerEconomyAndAdminRoutes } from './server/routes/economy-admin.ts';
import { pushNotification, registerSocialRoutes } from './server/routes/social.ts';
import {
  AVATARS_DIR,
  CHUNKS_DIR,
  COVERS_DIR,
  DEFAULT_USER_PREFERENCES,
  GIFTS_DIR,
  IS_EXTERNAL_DATA_ROOT,
  MESSAGES_DIR,
  POSTERS_DIR,
  STORIES_DIR,
  VIDEOS_DIR,
  VOICEOVERS_DIR,
  appendAuditLog,
  ensureStorageDirectories,
  extractHashtags,
  extractMentions,
  generateId,
  hydrateVideo,
  isVideoPublishedNow,
  loadDb,
  safeDeleteMediaFile,
  saveDb,
  toPublicUser,
  verifyImageMagicBytes,
  verifyVideoMagicBytes,
} from './server/storage.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MAX_VIDEO_MB = Math.max(10, Math.min(250, Number(process.env.MAX_VIDEO_MB || 100)));
const MAX_VIDEO_BYTES = MAX_VIDEO_MB * 1024 * 1024;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

const ALLOWED_VIDEO_MIMES: Record<string, string> = {
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
};

const ALLOWED_IMAGE_MIMES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const SAFE_MEDIA_FILENAME_RE = /^[a-zA-Z0-9_-]{6,90}\.(mp4|webm|mov|jpg|jpeg|png|webp|gif|ogg|mp3|m4a|wav)$/;

function isValidUsername(username: string): boolean {
  return /^[a-z0-9_.]{3,24}$/.test(username);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 120;
}

function isValidPhone(phone: string): boolean {
  return /^\+?[0-9]{7,16}$/.test(phone.replace(/[\s()-]/g, ''));
}

function sanitizeSafeUrl(raw: unknown): string | undefined {
  const str = String(raw || '').trim();
  if (!str) return undefined;
  try {
    const parsed = new URL(str.startsWith('http') ? str : `https://${str}`);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString().slice(0, 200);
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function getMimeFromFilename(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.mp4') return 'video/mp4';
  if (ext === '.webm') return 'video/webm';
  if (ext === '.mov') return 'video/quicktime';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.ogg') return 'audio/ogg';
  if (ext === '.mp3') return 'audio/mpeg';
  if (ext === '.m4a') return 'audio/mp4';
  if (ext === '.wav') return 'audio/wav';
  return 'application/octet-stream';
}

function resolveConfinedFile(baseDir: string, rawFilename: string): string | null {
  const filename = String(rawFilename || '').trim();
  if (!SAFE_MEDIA_FILENAME_RE.test(filename)) return null;
  const resolved = path.resolve(baseDir, filename);
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}

function canViewVideo(
  db: ReturnType<typeof loadDb>,
  video: { authorId: string; visibility: 'public' | 'followers' | 'private'; status: string; scheduledAt?: number | null },
  viewerId: string | null
): boolean {
  if (video.status === 'removed') return false;
  if (viewerId && video.authorId === viewerId) return true;
  if (!isVideoPublishedNow(video as Parameters<typeof isVideoPublishedNow>[0])) return false;
  if (video.visibility === 'private') return false;
  if (viewerId && db.blocks.some((b) => (b.blockerId === video.authorId && b.targetId === viewerId) || (b.blockerId === viewerId && b.targetId === video.authorId))) {
    return false;
  }
  if (video.visibility === 'public') return true;
  if (!viewerId) return false;
  return db.follows.some((f) => f.followerId === viewerId && f.followingId === video.authorId);
}

function streamRangeFile(req: Request, res: Response, filePath: string, cacheHeader: string): void {
  const stat = fs.statSync(filePath);
  const totalSize = stat.size;
  const contentType = getMimeFromFilename(filePath);
  const rangeHeader = req.headers.range;

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', cacheHeader);

  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
      return;
    }
    const start = match[1] ? Number.parseInt(match[1], 10) : 0;
    const end = match[2]
      ? Math.min(totalSize - 1, Number.parseInt(match[2], 10))
      : Math.min(totalSize - 1, start + 2 * 1024 * 1024);
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalSize) {
      res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
      return;
    }
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${totalSize}`,
      'Content-Length': end - start + 1,
      'Content-Type': contentType,
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Length': totalSize,
    'Content-Type': contentType,
  });
  fs.createReadStream(filePath).pipe(res);
}

async function startServer() {
  ensureStorageDirectories();
  loadDb();

  const app = express();
  app.set('trust proxy', 1);
  const PORT = Number(process.env.PORT || 3000);

  app.use(express.json({ limit: '4mb' }));
  app.use(attachAuthUser);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // ── Multer Uploaders ─────────────────────────────────────────────────────
  const videoUpload = multer({
    storage: multer.diskStorage({
      destination: (_req, file, cb) => {
        ensureStorageDirectories();
        cb(null, file.fieldname === 'poster' ? POSTERS_DIR : VIDEOS_DIR);
      },
      filename: (_req, file, cb) => {
        const ext =
          file.fieldname === 'poster'
            ? ALLOWED_IMAGE_MIMES[file.mimetype] || '.jpg'
            : ALLOWED_VIDEO_MIMES[file.mimetype] || '.mp4';
        cb(null, `${Date.now().toString(36)}_${crypto.randomBytes(8).toString('hex')}${ext}`);
      },
    }),
    limits: { fileSize: MAX_VIDEO_BYTES, files: 2 },
    fileFilter: (_req, file, cb) => {
      if (file.fieldname === 'video') {
        if (!ALLOWED_VIDEO_MIMES[file.mimetype]) {
          cb(new Error('Supported video formats: MP4, WebM, or MOV.'));
          return;
        }
        cb(null, true);
        return;
      }
      if (file.fieldname === 'poster') {
        if (!ALLOWED_IMAGE_MIMES[file.mimetype]) {
          cb(new Error('Cover image must be JPG, PNG, or WebP.'));
          return;
        }
        cb(null, true);
        return;
      }
      cb(new Error('Unexpected upload field.'));
    },
  });

  const makeImageUpload = (destDir: string, prefix: string) =>
    multer({
      storage: multer.diskStorage({
        destination: (_req, _file, cb) => {
          ensureStorageDirectories();
          cb(null, destDir);
        },
        filename: (_req, file, cb) => {
          const ext = ALLOWED_IMAGE_MIMES[file.mimetype] || '.jpg';
          cb(null, `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(8).toString('hex')}${ext}`);
        },
      }),
      limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
      fileFilter: (_req, file, cb) => {
        if (!ALLOWED_IMAGE_MIMES[file.mimetype]) {
          cb(new Error('Image must be JPG, PNG, or WebP.'));
          return;
        }
        cb(null, true);
      },
    });

  const avatarUpload = makeImageUpload(AVATARS_DIR, 'av');
  const coverUpload = makeImageUpload(COVERS_DIR, 'cv');

  // ── Health & Platform Config ─────────────────────────────────────────────
  app.get('/api/health', (_req, res) => {
    const db = loadDb();
    res.json({
      ok: true,
      usersCount: db.users.filter((u) => u.status === 'active').length,
      videosCount: db.videos.filter((v) => isVideoPublishedNow(v)).length,
      liveRoomsCount: db.liveRooms.filter((r) => r.status === 'live').length,
      maxVideoMb: MAX_VIDEO_MB,
      maxVideoDurationSec: db.settings.maxVideoDurationSec || 600,
      externalStorageActive: IS_EXTERNAL_DATA_ROOT,
      categories: db.settings.categories,
      announcements: db.settings.announcements.filter((a) => a.active).slice(0, 3),
    });
  });

  // ── Authentication (Email, Phone, Google Firebase, 2FA, OTP, Reset, Recovery) ─
  app.post('/api/auth/register', rateLimitMiddleware('auth_register', 12), (req: AuthenticatedRequest, res: Response) => {
    const displayName = String(req.body?.displayName || '').trim().slice(0, 48);
    const username = String(req.body?.username || '').trim().toLowerCase().replace(/^@+/, '');
    const email = String(req.body?.email || '').trim().toLowerCase();
    const phoneRaw = String(req.body?.phone || '').trim();
    const phone = phoneRaw ? phoneRaw.replace(/[\s()-]/g, '') : null;
    const password = String(req.body?.password || '');

    if (displayName.length < 2) {
      res.status(400).json({ ok: false, error: 'Display name must be at least 2 characters.' });
      return;
    }
    if (!isValidUsername(username)) {
      res.status(400).json({ ok: false, error: 'Username must be 3–24 lowercase letters, numbers, _ or .' });
      return;
    }
    if (!email && !phone) {
      res.status(400).json({ ok: false, error: 'Provide either an email address or a phone number.' });
      return;
    }
    if (email && !isValidEmail(email)) {
      res.status(400).json({ ok: false, error: 'Enter a valid email address.' });
      return;
    }
    if (phone && !isValidPhone(phone)) {
      res.status(400).json({ ok: false, error: 'Enter a valid phone number (e.g. +255712345678).' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ ok: false, error: 'Password must be at least 6 characters.' });
      return;
    }

    const db = loadDb();
    if (db.users.some((u) => u.username === username)) {
      res.status(409).json({ ok: false, error: 'That username is already taken.' });
      return;
    }
    if (email && db.users.some((u) => u.email === email)) {
      res.status(409).json({ ok: false, error: 'That email is already registered.' });
      return;
    }
    if (phone && db.users.some((u) => u.phone === phone)) {
      res.status(409).json({ ok: false, error: 'That phone number is already registered.' });
      return;
    }

    const isBootstrapAdmin = email === BOOTSTRAP_SUPER_ADMIN_EMAIL;
    const user = {
      id: generateId('usr'),
      firebaseUid: null,
      username,
      displayName,
      email: email || `${username}@phone.aratraders.local`,
      phone,
      passwordHash: hashPassword(password),
      emailVerified: false,
      phoneVerified: false,
      twoFactorEnabled: false,
      twoFactorCodeHash: null,
      role: (isBootstrapAdmin ? 'super_admin' : 'user') as 'super_admin' | 'user',
      status: 'active' as const,
      deletedAt: null,
      bio: '',
      avatarUrl: null,
      coverUrl: null,
      socialLinks: {},
      verified: isBootstrapAdmin,
      privateAccount: false,
      allowMessages: 'everyone' as const,
      profileVisits: 0,
      coinBalance: 0,
      creatorEarningsCoins: 0,
      monetizationEnabled: false,
      premiumTier: 'free' as const,
      createdAt: Date.now(),
    };
    db.users.push(user);
    appendAuditLog(db, {
      actorId: user.id,
      action: 'user_registered',
      targetType: 'user',
      targetId: user.id,
      details: `Registered @${user.username}`,
      ip: getClientIp(req),
    });
    saveDb(db);

    const session = createUserSession(user.id, req);
    setSessionCookie(req, res, session.rawToken);

    res.status(201).json({
      ok: true,
      token: session.rawToken,
      user: toPublicUser(db, user, user.id, realtimeHub.getOnlineUserIds()),
    });
  });

  // Real Google Sign-In via Firebase ID Token verification
  app.post('/api/auth/google', rateLimitMiddleware('auth_google', 15), async (req: AuthenticatedRequest, res: Response) => {
    try {
      const idToken = String(req.body?.idToken || '').trim();
      if (!idToken) {
        res.status(400).json({ ok: false, error: 'Missing Google sign-in token.' });
        return;
      }
      const verified = await verifyFirebaseIdToken(idToken);
      const db = loadDb();
      let user = db.users.find(
        (u) => u.firebaseUid === verified.uid || (verified.email && u.email === verified.email)
      );

      if (user) {
        if (user.status === 'suspended' || user.status === 'banned') {
          res.status(403).json({ ok: false, error: `Account is ${user.status}.` });
          return;
        }
        if (user.status === 'deleted') {
          user.status = 'active';
          user.deletedAt = null;
        }
        user.firebaseUid = verified.uid;
        if (verified.emailVerified) user.emailVerified = true;
        if (verified.email === BOOTSTRAP_SUPER_ADMIN_EMAIL && verified.emailVerified) {
          user.role = 'super_admin';
          user.verified = true;
        }
        if (!user.avatarUrl && verified.picture) {
          user.avatarUrl = sanitizeSafeUrl(verified.picture) || null;
        }
      } else {
        const baseHandle = (verified.email.split('@')[0] || 'creator')
          .toLowerCase()
          .replace(/[^a-z0-9_.]/g, '')
          .slice(0, 18);
        let candidate = baseHandle.length >= 3 ? baseHandle : `user_${crypto.randomBytes(3).toString('hex')}`;
        while (db.users.some((u) => u.username === candidate)) {
          candidate = `${baseHandle.slice(0, 14)}_${crypto.randomBytes(2).toString('hex')}`;
        }
        const isBootstrap = verified.email === BOOTSTRAP_SUPER_ADMIN_EMAIL && verified.emailVerified;
        user = {
          id: generateId('usr'),
          firebaseUid: verified.uid,
          username: candidate,
          displayName: (verified.name || candidate).trim().slice(0, 48),
          email: verified.email,
          phone: null,
          passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
          emailVerified: verified.emailVerified,
          phoneVerified: false,
          twoFactorEnabled: false,
          twoFactorCodeHash: null,
          role: isBootstrap ? 'super_admin' : 'user',
          status: 'active',
          deletedAt: null,
          bio: '',
          avatarUrl: sanitizeSafeUrl(verified.picture) || null,
          coverUrl: null,
          socialLinks: {},
          verified: isBootstrap,
          privateAccount: false,
          allowMessages: 'everyone',
          profileVisits: 0,
          coinBalance: 0,
          creatorEarningsCoins: 0,
          monetizationEnabled: false,
          premiumTier: 'free',
          createdAt: Date.now(),
        };
        db.users.push(user);
      }

      saveDb(db);
      const session = createUserSession(user.id, req);
      setSessionCookie(req, res, session.rawToken);

      res.json({
        ok: true,
        token: session.rawToken,
        user: toPublicUser(db, user, user.id, realtimeHub.getOnlineUserIds()),
      });
    } catch (err) {
      res.status(401).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Google authentication failed.',
      });
    }
  });

  app.post('/api/auth/login', rateLimitMiddleware('auth_login', 15), (req: AuthenticatedRequest, res: Response) => {
    const identifier = String(req.body?.identifier || '').trim().toLowerCase().replace(/^@+/, '');
    const password = String(req.body?.password || '');
    const twoFactorCode = String(req.body?.twoFactorCode || '').trim();

    if (!identifier || !password) {
      res.status(400).json({ ok: false, error: 'Enter your email, phone, or username and password.' });
      return;
    }

    const db = loadDb();
    const cleanPhone = identifier.replace(/[\s()-]/g, '');
    const user = db.users.find(
      (u) => u.email === identifier || u.username === identifier || (u.phone && u.phone === cleanPhone)
    );
    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ ok: false, error: 'Invalid credentials.' });
      return;
    }
    if (user.status === 'suspended' || user.status === 'banned') {
      res.status(403).json({ ok: false, error: `This account is ${user.status}.` });
      return;
    }
    if (user.status === 'deleted') {
      res.status(403).json({
        ok: false,
        code: 'ACCOUNT_DEACTIVATED',
        error: 'Account is deactivated. Click "Recover Account" to restore it.',
      });
      return;
    }

    if (user.twoFactorEnabled) {
      if (!twoFactorCode) {
        const otp = String(crypto.randomInt(100000, 999999));
        db.verificationCodes.unshift({
          id: generateId('vc'),
          userId: user.id,
          purpose: 'two_factor',
          codeHash: hashSecretCode(otp),
          target: user.email,
          expiresAt: Date.now() + 10 * 60 * 1000,
          used: false,
          createdAt: Date.now(),
        });
        saveDb(db);
        res.status(202).json({
          ok: true,
          requiresTwoFactor: true,
          message: 'Two-factor authentication code issued.',
          deliveryHint: `Security code: ${otp} (configure SMTP/SMS gateway in production to deliver out-of-band)`,
        });
        return;
      }
      const hashed = hashSecretCode(twoFactorCode);
      const match = db.verificationCodes.find(
        (c) => c.userId === user.id && c.purpose === 'two_factor' && !c.used && c.expiresAt > Date.now() && c.codeHash === hashed
      );
      if (!match) {
        res.status(401).json({ ok: false, error: 'Invalid or expired 2FA security code.' });
        return;
      }
      match.used = true;
      saveDb(db);
    }

    const session = createUserSession(user.id, req);
    setSessionCookie(req, res, session.rawToken);

    res.json({
      ok: true,
      token: session.rawToken,
      user: toPublicUser(db, user, user.id, realtimeHub.getOnlineUserIds()),
    });
  });

  app.post('/api/auth/logout', (req: AuthenticatedRequest, res: Response) => {
    revokeUserSession(req.authToken || null);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req: AuthenticatedRequest, res: Response) => {
    if (!req.authUser || req.authUser.status !== 'active') {
      res.json({ ok: true, user: null, unreadNotifications: 0, unreadMessages: 0 });
      return;
    }
    const db = loadDb();
    const uid = req.authUser.id;
    const unreadNotifications = db.notifications.filter((n) => n.recipientId === uid && !n.read).length;
    const userConvIds = new Set(db.conversations.filter((c) => c.participantIds.includes(uid)).map((c) => c.id));
    const unreadMessages = db.directMessages.filter(
      (m) => userConvIds.has(m.conversationId) && m.senderId !== uid && !m.readByIds.includes(uid) && !m.deleted
    ).length;

    res.json({
      ok: true,
      user: toPublicUser(db, req.authUser, uid, realtimeHub.getOnlineUserIds()),
      unreadNotifications,
      unreadMessages,
    });
  });

  // Password Reset, Email Verification, Phone OTP, 2FA, Recovery & Session/Device Management
  app.post('/api/auth/password-reset/request', rateLimitMiddleware('pw_reset', 6), (req: Request, res: Response) => {
    const identifier = String(req.body?.identifier || '').trim().toLowerCase();
    const db = loadDb();
    const user = db.users.find((u) => u.email === identifier || u.username === identifier);
    if (!user) {
      res.json({ ok: true, message: 'If an account matches, a reset code has been generated.' });
      return;
    }
    const code = String(crypto.randomInt(100000, 999999));
    db.verificationCodes.unshift({
      id: generateId('vc'),
      userId: user.id,
      purpose: 'password_reset',
      codeHash: hashSecretCode(code),
      target: user.email,
      expiresAt: Date.now() + 15 * 60 * 1000,
      used: false,
      createdAt: Date.now(),
    });
    saveDb(db);
    res.json({
      ok: true,
      message: 'Password reset code generated.',
      deliveryHint: `Reset code: ${code}`,
    });
  });

  app.post('/api/auth/password-reset/confirm', rateLimitMiddleware('pw_reset_confirm', 8), (req: Request, res: Response) => {
    const identifier = String(req.body?.identifier || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length < 6 || newPassword.length > 128) {
      res.status(400).json({ ok: false, error: 'New password must be at least 6 characters.' });
      return;
    }
    const db = loadDb();
    const user = db.users.find((u) => u.email === identifier || u.username === identifier);
    if (!user) {
      res.status(400).json({ ok: false, error: 'Invalid reset request.' });
      return;
    }
    const hashed = hashSecretCode(code);
    const record = db.verificationCodes.find(
      (c) => c.userId === user.id && c.purpose === 'password_reset' && !c.used && c.expiresAt > Date.now() && c.codeHash === hashed
    );
    if (!record) {
      res.status(400).json({ ok: false, error: 'Invalid or expired reset code.' });
      return;
    }
    record.used = true;
    user.passwordHash = hashPassword(newPassword);
    revokeAllUserSessions(user.id);
    pushNotification(db, {
      recipientId: user.id,
      actorId: user.id,
      type: 'security',
      text: 'Your account password was changed and active sessions were signed out.',
    });
    saveDb(db);
    res.json({ ok: true, message: 'Password updated. Sign in with your new password.' });
  });

  app.post('/api/auth/recover', rateLimitMiddleware('acct_recover', 8), (req: AuthenticatedRequest, res: Response) => {
    const identifier = String(req.body?.identifier || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const db = loadDb();
    const user = db.users.find((u) => (u.email === identifier || u.username === identifier) && u.status === 'deleted');
    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ ok: false, error: 'Could not verify deactivated account credentials.' });
      return;
    }
    user.status = 'active';
    user.deletedAt = null;
    saveDb(db);
    const session = createUserSession(user.id, req);
    setSessionCookie(req, res, session.rawToken);
    res.json({
      ok: true,
      token: session.rawToken,
      user: toPublicUser(db, user, user.id, realtimeHub.getOnlineUserIds()),
    });
  });

  app.post('/api/auth/verify/request', requireAuth, rateLimitMiddleware('verify_req', 8), (req: AuthenticatedRequest, res: Response) => {
    const channel = req.body?.channel === 'phone' ? 'phone_otp' : 'email_verify';
    const target =
      channel === 'phone_otp'
        ? String(req.body?.phone || req.authUser!.phone || '').replace(/[\s()-]/g, '')
        : req.authUser!.email;
    if (channel === 'phone_otp' && !isValidPhone(target)) {
      res.status(400).json({ ok: false, error: 'Enter a valid phone number first.' });
      return;
    }
    const db = loadDb();
    const code = String(crypto.randomInt(100000, 999999));
    db.verificationCodes.unshift({
      id: generateId('vc'),
      userId: req.authUser!.id,
      purpose: channel,
      codeHash: hashSecretCode(code),
      target,
      expiresAt: Date.now() + 10 * 60 * 1000,
      used: false,
      createdAt: Date.now(),
    });
    saveDb(db);
    res.json({
      ok: true,
      message: channel === 'phone_otp' ? 'Phone OTP generated.' : 'Email verification code generated.',
      deliveryHint: `Verification code: ${code}`,
    });
  });

  app.post('/api/auth/verify/confirm', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const channel = req.body?.channel === 'phone' ? 'phone_otp' : 'email_verify';
    const code = String(req.body?.code || '').trim();
    const db = loadDb();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ ok: false, error: 'Account not found.' });
      return;
    }
    const hashed = hashSecretCode(code);
    const record = db.verificationCodes.find(
      (c) => c.userId === user.id && c.purpose === channel && !c.used && c.expiresAt > Date.now() && c.codeHash === hashed
    );
    if (!record) {
      res.status(400).json({ ok: false, error: 'Invalid or expired verification code.' });
      return;
    }
    record.used = true;
    if (channel === 'phone_otp') {
      user.phone = record.target;
      user.phoneVerified = true;
    } else {
      user.emailVerified = true;
    }
    saveDb(db);
    res.json({ ok: true, user: toPublicUser(db, user, user.id, realtimeHub.getOnlineUserIds()) });
  });

  app.post('/api/auth/2fa', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const enabled = Boolean(req.body?.enabled);
    const db = loadDb();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ ok: false, error: 'Account not found.' });
      return;
    }
    user.twoFactorEnabled = enabled;
    pushNotification(db, {
      recipientId: user.id,
      actorId: user.id,
      type: 'security',
      text: enabled ? 'Two-factor authentication enabled.' : 'Two-factor authentication disabled.',
    });
    saveDb(db);
    res.json({ ok: true, user: toPublicUser(db, user, user.id, realtimeHub.getOnlineUserIds()) });
  });

  app.get('/api/auth/sessions', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const sessions = db.sessions
      .filter((s) => s.userId === req.authUser!.id && s.expiresAt > Date.now())
      .map((s) => ({
        id: s.id,
        deviceLabel: s.deviceLabel,
        ip: s.ip,
        createdAt: s.createdAt,
        lastActiveAt: s.lastActiveAt,
        current: s.id === req.authSessionId,
      }));
    res.json({ ok: true, sessions });
  });

  app.delete('/api/auth/sessions/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const removed = revokeSessionById(req.authUser!.id, String(req.params.id || ''));
    res.json({ ok: true, removed });
  });

  app.post('/api/auth/sessions/revoke-others', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    revokeAllUserSessions(req.authUser!.id, req.authToken);
    res.json({ ok: true });
  });

  // ── Profiles, Cover, Privacy, Block, Mute & Following ────────────────────
  app.patch('/api/users/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ ok: false, error: 'Account not found.' });
      return;
    }

    if (typeof req.body?.displayName === 'string') {
      const nextName = req.body.displayName.trim().slice(0, 48);
      if (nextName.length < 2) {
        res.status(400).json({ ok: false, error: 'Display name must be at least 2 characters.' });
        return;
      }
      user.displayName = nextName;
    }
    if (typeof req.body?.bio === 'string') {
      user.bio = req.body.bio.trim().slice(0, 180);
    }
    if (typeof req.body?.privateAccount === 'boolean') {
      user.privateAccount = req.body.privateAccount;
    }
    if (['everyone', 'followers', 'none'].includes(req.body?.allowMessages)) {
      user.allowMessages = req.body.allowMessages;
    }
    if (req.body?.socialLinks && typeof req.body.socialLinks === 'object') {
      user.socialLinks = {
        website: sanitizeSafeUrl(req.body.socialLinks.website),
        instagram: sanitizeSafeUrl(req.body.socialLinks.instagram),
        youtube: sanitizeSafeUrl(req.body.socialLinks.youtube),
        x: sanitizeSafeUrl(req.body.socialLinks.x),
      };
    }

    saveDb(db);
    res.json({ ok: true, user: toPublicUser(db, user, user.id, realtimeHub.getOnlineUserIds()) });
  });

  app.delete('/api/users/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const password = String(req.body?.password || '');
    const db = loadDb();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ ok: false, error: 'Account not found.' });
      return;
    }
    if (!user.firebaseUid && !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ ok: false, error: 'Confirm your password to deactivate this account.' });
      return;
    }
    user.status = 'deleted';
    user.deletedAt = Date.now();
    revokeAllUserSessions(user.id);
    clearSessionCookie(req, res);
    saveDb(db);
    res.json({ ok: true, message: 'Account deactivated. You can recover it anytime using Account Recovery.' });
  });

  app.post('/api/users/me/avatar', requireAuth, rateLimitMiddleware('avatar_upload', 10), (req: AuthenticatedRequest, res: Response) => {
    avatarUpload.single('avatar')(req, res, (err) => {
      if (err) {
        res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Avatar upload failed.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ ok: false, error: 'Select an image file.' });
        return;
      }
      const db = loadDb();
      const user = db.users.find((u) => u.id === req.authUser!.id);
      if (!user) {
        safeDeleteMediaFile(AVATARS_DIR, req.file.filename);
        res.status(404).json({ ok: false, error: 'Account not found.' });
        return;
      }
      if (user.avatarUrl?.startsWith('/api/media/avatars/')) {
        safeDeleteMediaFile(AVATARS_DIR, path.basename(user.avatarUrl));
      }
      user.avatarUrl = `/api/media/avatars/${encodeURIComponent(req.file.filename)}`;
      saveDb(db);
      res.json({ ok: true, user: toPublicUser(db, user, user.id, realtimeHub.getOnlineUserIds()) });
    });
  });

  app.post('/api/users/me/cover', requireAuth, rateLimitMiddleware('cover_upload', 10), (req: AuthenticatedRequest, res: Response) => {
    coverUpload.single('cover')(req, res, (err) => {
      if (err) {
        res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Cover upload failed.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ ok: false, error: 'Select a cover image.' });
        return;
      }
      const db = loadDb();
      const user = db.users.find((u) => u.id === req.authUser!.id);
      if (!user) {
        safeDeleteMediaFile(COVERS_DIR, req.file.filename);
        res.status(404).json({ ok: false, error: 'Account not found.' });
        return;
      }
      if (user.coverUrl?.startsWith('/api/media/covers/')) {
        safeDeleteMediaFile(COVERS_DIR, path.basename(user.coverUrl));
      }
      user.coverUrl = `/api/media/covers/${encodeURIComponent(req.file.filename)}`;
      saveDb(db);
      res.json({ ok: true, user: toPublicUser(db, user, user.id, realtimeHub.getOnlineUserIds()) });
    });
  });

  app.get('/api/users/me/blocked', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const uid = req.authUser!.id;
    const onlineIds = realtimeHub.getOnlineUserIds();
    const blocked = db.blocks
      .filter((b) => b.blockerId === uid)
      .map((b) => db.users.find((u) => u.id === b.targetId))
      .filter((u): u is NonNullable<typeof u> => Boolean(u))
      .map((u) => toPublicUser(db, u, uid, onlineIds));
    const muted = db.mutes
      .filter((m) => m.muterId === uid)
      .map((m) => db.users.find((u) => u.id === m.targetId))
      .filter((u): u is NonNullable<typeof u> => Boolean(u))
      .map((u) => toPublicUser(db, u, uid, onlineIds));
    res.json({ ok: true, blocked, muted });
  });

  app.get('/api/users/me/settings', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ ok: false, error: 'Account not found.' });
      return;
    }
    res.json({
      ok: true,
      preferences: { ...DEFAULT_USER_PREFERENCES, ...(user.preferences || {}) },
      privateAccount: user.privateAccount,
      allowMessages: user.allowMessages,
    });
  });

  app.patch('/api/users/me/settings', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ ok: false, error: 'Account not found.' });
      return;
    }
    const current = { ...DEFAULT_USER_PREFERENCES, ...(user.preferences || {}) };
    const body = (req.body || {}) as Record<string, unknown>;

    if (body.language === 'en' || body.language === 'sw') current.language = body.language;
    if (typeof body.autoPlayNext === 'boolean') current.autoPlayNext = body.autoPlayNext;
    if (typeof body.autoCaptions === 'boolean') current.autoCaptions = body.autoCaptions;
    if (body.defaultQuality === 'auto' || body.defaultQuality === 'high' || body.defaultQuality === 'saver') {
      current.defaultQuality = body.defaultQuality;
    }
    if (typeof body.restrictedMode === 'boolean') current.restrictedMode = body.restrictedMode;
    if (typeof body.showOnlineStatus === 'boolean') current.showOnlineStatus = body.showOnlineStatus;
    if (typeof body.reducedMotion === 'boolean') current.reducedMotion = body.reducedMotion;
    if (typeof body.defaultAllowComments === 'boolean') current.defaultAllowComments = body.defaultAllowComments;
    if (typeof body.defaultAllowDuet === 'boolean') current.defaultAllowDuet = body.defaultAllowDuet;
    if (typeof body.defaultAllowStitch === 'boolean') current.defaultAllowStitch = body.defaultAllowStitch;
    if (typeof body.defaultAllowDownload === 'boolean') current.defaultAllowDownload = body.defaultAllowDownload;
    if (typeof body.notifyLikes === 'boolean') current.notifyLikes = body.notifyLikes;
    if (typeof body.notifyComments === 'boolean') current.notifyComments = body.notifyComments;
    if (typeof body.notifyFollows === 'boolean') current.notifyFollows = body.notifyFollows;
    if (typeof body.notifyMessages === 'boolean') current.notifyMessages = body.notifyMessages;
    if (typeof body.notifyLive === 'boolean') current.notifyLive = body.notifyLive;
    if (typeof body.notifyGifts === 'boolean') current.notifyGifts = body.notifyGifts;
    if (typeof body.giftSoundEffects === 'boolean') current.giftSoundEffects = body.giftSoundEffects;
    if (Array.isArray(body.commentFilterWords)) {
      current.commentFilterWords = Array.from(
        new Set(
          body.commentFilterWords
            .map((w) => String(w || '').trim().toLowerCase().slice(0, 40))
            .filter(Boolean)
        )
      ).slice(0, 50);
    }

    if (typeof body.privateAccount === 'boolean') user.privateAccount = body.privateAccount;
    if (body.allowMessages === 'everyone' || body.allowMessages === 'followers' || body.allowMessages === 'none') {
      user.allowMessages = body.allowMessages;
    }

    user.preferences = current;
    saveDb(db);
    res.json({
      ok: true,
      preferences: current,
      user: toPublicUser(db, user, user.id, realtimeHub.getOnlineUserIds()),
    });
  });

  app.get('/api/users/me/export', requireAuth, rateLimitMiddleware('data_export', 5), (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const uid = req.authUser!.id;
    const user = db.users.find((u) => u.id === uid);
    if (!user) {
      res.status(404).json({ ok: false, error: 'Account not found.' });
      return;
    }
    const payload = {
      exportedAt: new Date().toISOString(),
      platform: 'ARATRADERS',
      account: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        email: user.email,
        phone: user.phone || null,
        bio: user.bio,
        verified: user.verified,
        role: user.role,
        privateAccount: user.privateAccount,
        allowMessages: user.allowMessages,
        coinBalance: user.coinBalance,
        creatorEarningsCoins: user.creatorEarningsCoins,
        preferences: { ...DEFAULT_USER_PREFERENCES, ...(user.preferences || {}) },
        createdAt: user.createdAt,
      },
      videos: db.videos.filter((v) => v.authorId === uid).map((v) => ({
        id: v.id,
        caption: v.caption,
        category: v.category,
        visibility: v.visibility,
        status: v.status,
        viewsCount: v.viewsCount,
        createdAt: v.createdAt,
      })),
      transactions: db.transactions.filter((t) => t.userId === uid),
      payoutRequests: db.payoutRequests.filter((p) => p.creatorId === uid),
      sessions: db.sessions
        .filter((s) => s.userId === uid)
        .map((s) => ({
          id: s.id,
          deviceLabel: s.deviceLabel,
          ip: s.ip,
          createdAt: s.createdAt,
          lastActiveAt: s.lastActiveAt,
        })),
    };
    res.setHeader('Content-Disposition', `attachment; filename="aratraders-data-${user.username}.json"`);
    res.json({ ok: true, data: payload });
  });

  app.post('/api/support/report-problem', requireAuth, rateLimitMiddleware('support_report', 8), (req: AuthenticatedRequest, res: Response) => {
    const category = String(req.body?.category || 'General').trim().slice(0, 40);
    const details = String(req.body?.details || '').trim().slice(0, 600);
    if (details.length < 5) {
      res.status(400).json({ ok: false, error: 'Please describe the issue in at least 5 characters.' });
      return;
    }
    const db = loadDb();
    const report = {
      id: generateId('rep'),
      targetType: 'support' as const,
      targetId: category,
      reporterId: req.authUser!.id,
      reason: `[${category}] ${details}`,
      status: 'open' as const,
      createdAt: Date.now(),
    };
    db.reports.unshift(report);
    appendAuditLog(db, {
      actorId: req.authUser!.id,
      action: 'support_report_created',
      targetType: 'support',
      targetId: report.id,
      details: report.reason.slice(0, 140),
      ip: getClientIp(req),
    });
    saveDb(db);
    res.status(201).json({ ok: true, reportId: report.id });
  });

  app.post('/api/users/:id/block', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const targetId = String(req.params.id || '').trim();
    const actorId = req.authUser!.id;
    if (targetId === actorId) {
      res.status(400).json({ ok: false, error: 'Cannot block yourself.' });
      return;
    }
    const db = loadDb();
    const idx = db.blocks.findIndex((b) => b.blockerId === actorId && b.targetId === targetId);
    let blocked: boolean;
    if (idx >= 0) {
      db.blocks.splice(idx, 1);
      blocked = false;
    } else {
      db.blocks.push({ blockerId: actorId, targetId, createdAt: Date.now() });
      db.follows = db.follows.filter(
        (f) => !(f.followerId === actorId && f.followingId === targetId) && !(f.followerId === targetId && f.followingId === actorId)
      );
      blocked = true;
    }
    saveDb(db);
    res.json({ ok: true, blocked });
  });

  app.post('/api/users/:id/mute', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const targetId = String(req.params.id || '').trim();
    const actorId = req.authUser!.id;
    if (targetId === actorId) {
      res.status(400).json({ ok: false, error: 'Cannot mute yourself.' });
      return;
    }
    const db = loadDb();
    const idx = db.mutes.findIndex((m) => m.muterId === actorId && m.targetId === targetId);
    let muted: boolean;
    if (idx >= 0) {
      db.mutes.splice(idx, 1);
      muted = false;
    } else {
      db.mutes.push({ muterId: actorId, targetId, createdAt: Date.now() });
      muted = true;
    }
    saveDb(db);
    res.json({ ok: true, muted });
  });

  app.get('/api/users/:username', (req: AuthenticatedRequest, res: Response) => {
    const cleanUsername = String(req.params.username || '').trim().toLowerCase().replace(/^@+/, '');
    const db = loadDb();
    const user = db.users.find((u) => u.username === cleanUsername && u.status === 'active');
    if (!user) {
      res.status(404).json({ ok: false, error: 'User not found.' });
      return;
    }
    const viewerId = req.authUser?.id || null;
    const isSelf = viewerId === user.id;
    const onlineIds = realtimeHub.getOnlineUserIds();

    if (!isSelf) {
      user.profileVisits += 1;
      saveDb(db);
    }

    const visibleVideos = db.videos
      .filter((v) => v.authorId === user.id && v.status === 'published' && canViewVideo(db, v, viewerId))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((v) => hydrateVideo(db, v, viewerId, onlineIds))
      .filter(Boolean);

    const privateVideos = isSelf
      ? db.videos
          .filter((v) => v.authorId === user.id && (v.visibility === 'private' || v.status === 'draft' || v.status === 'scheduled'))
          .sort((a, b) => b.createdAt - a.createdAt)
          .map((v) => hydrateVideo(db, v, viewerId, onlineIds))
          .filter(Boolean)
      : [];

    const likedVideoIds = new Set(
      db.likes
        .filter((l) => l.userId === user.id)
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((l) => l.videoId)
    );
    const likedVideos = Array.from(likedVideoIds)
      .map((vid) => db.videos.find((v) => v.id === vid))
      .filter((v): v is NonNullable<typeof v> => Boolean(v && canViewVideo(db, v, viewerId)))
      .map((v) => hydrateVideo(db, v, viewerId, onlineIds))
      .filter(Boolean);

    const bookmarkedVideos = isSelf
      ? db.bookmarks
          .filter((b) => b.userId === user.id)
          .sort((a, b) => b.createdAt - a.createdAt)
          .map((b) => db.videos.find((v) => v.id === b.videoId))
          .filter((v): v is NonNullable<typeof v> => Boolean(v && canViewVideo(db, v, viewerId)))
          .map((v) => hydrateVideo(db, v, viewerId, onlineIds))
          .filter(Boolean)
      : [];

    const repostedVideos = db.reposts
      .filter((r) => r.userId === user.id)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((r) => db.videos.find((v) => v.id === r.videoId))
      .filter((v): v is NonNullable<typeof v> => Boolean(v && canViewVideo(db, v, viewerId)))
      .map((v) => hydrateVideo(db, v, viewerId, onlineIds))
      .filter(Boolean);

    res.json({
      ok: true,
      profile: toPublicUser(db, user, viewerId, onlineIds),
      videos: visibleVideos,
      privateVideos,
      likedVideos,
      bookmarkedVideos,
      repostedVideos,
    });
  });

  app.post('/api/users/:id/follow', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const targetId = String(req.params.id || '').trim();
    const actorId = req.authUser!.id;
    if (targetId === actorId) {
      res.status(400).json({ ok: false, error: 'You cannot follow yourself.' });
      return;
    }
    const db = loadDb();
    const targetUser = db.users.find((u) => u.id === targetId && u.status === 'active');
    if (!targetUser) {
      res.status(404).json({ ok: false, error: 'User not found.' });
      return;
    }
    const existingIdx = db.follows.findIndex((f) => f.followerId === actorId && f.followingId === targetId);
    let following: boolean;
    if (existingIdx >= 0) {
      db.follows.splice(existingIdx, 1);
      following = false;
    } else {
      db.follows.push({ followerId: actorId, followingId: targetId, createdAt: Date.now() });
      following = true;
      pushNotification(db, {
        recipientId: targetId,
        actorId,
        type: 'follow',
        text: 'started following you',
      });
    }
    saveDb(db);
    res.json({
      ok: true,
      following,
      followersCount: db.follows.filter((f) => f.followingId === targetId).length,
    });
  });

  // ── Videos Feed, Upload, Drafts, Schedule, Edit, Duet/Stitch, Repost, Download ─
  app.get('/api/videos', (req: AuthenticatedRequest, res: Response) => {
    const tab = String(req.query.tab || 'foryou').toLowerCase();
    const tag = String(req.query.tag || '').trim().toLowerCase().replace(/^#+/, '');
    const category = String(req.query.category || '').trim();
    const sound = String(req.query.sound || '').trim().toLowerCase();
    const country = String(req.query.country || '').trim().toLowerCase();
    const language = String(req.query.language || '').trim().toLowerCase();
    const q = String(req.query.q || '').trim().toLowerCase();
    const limit = Math.max(1, Math.min(60, Number.parseInt(String(req.query.limit || '30'), 10) || 30));
    const offset = Math.max(0, Number.parseInt(String(req.query.cursor || '0'), 10) || 0);

    const db = loadDb();
    const viewerId = req.authUser?.id || null;
    const onlineIds = realtimeHub.getOnlineUserIds();
    const followingIds = viewerId
      ? new Set(db.follows.filter((f) => f.followerId === viewerId).map((f) => f.followingId))
      : new Set<string>();
    const mutedIds = viewerId
      ? new Set(db.mutes.filter((m) => m.muterId === viewerId).map((m) => m.targetId))
      : new Set<string>();

    let list = db.videos.filter((v) => {
      if (!canViewVideo(db, v, viewerId)) return false;
      if (mutedIds.has(v.authorId)) return false;
      if (tab === 'following') {
        if (!viewerId || !followingIds.has(v.authorId)) return false;
      }
      if (tag && !v.hashtags.includes(tag)) return false;
      if (category && category !== 'All' && v.category.toLowerCase() !== category.toLowerCase()) return false;
      if (sound && !v.soundTitle.toLowerCase().includes(sound)) return false;
      if (country && country !== 'all' && (v.country || '').toLowerCase() !== country) return false;
      if (language && language !== 'all' && (v.language || '').toLowerCase() !== language) return false;
      if (q) {
        const author = db.users.find((u) => u.id === v.authorId);
        const hay = `${v.id} ${v.caption} ${v.soundTitle} ${v.category} ${v.hashtags.join(' ')} ${author?.username || ''} ${author?.displayName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (tab === 'explore' || tab === 'trending') {
      list = list.sort((a, b) => {
        const likesA = db.likes.filter((l) => l.videoId === a.id).length;
        const likesB = db.likes.filter((l) => l.videoId === b.id).length;
        const scoreA = likesA * 4 + a.sharesCount * 3 + a.viewsCount + a.createdAt / 1e10;
        const scoreB = likesB * 4 + b.sharesCount * 3 + b.viewsCount + b.createdAt / 1e10;
        return scoreB - scoreA;
      });
    } else if (tab === 'latest') {
      list = list.sort((a, b) => b.createdAt - a.createdAt);
    } else {
      list = list.sort((a, b) => b.createdAt - a.createdAt);
    }

    const totalCount = list.length;
    const pageSlice = list.slice(offset, offset + limit);
    const hydrated = pageSlice
      .map((v) => hydrateVideo(db, v, viewerId, onlineIds))
      .filter(Boolean);
    const nextOffset = offset + pageSlice.length;
    const hasMore = nextOffset < totalCount;

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      videos: hydrated,
      totalCount,
      hasMore,
      nextCursor: hasMore ? String(nextOffset) : null,
    });
  });

  app.get('/api/videos/mine', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const uid = req.authUser!.id;
    const onlineIds = realtimeHub.getOnlineUserIds();
    const statusFilter = String(req.query.status || 'all').toLowerCase();
    const videos = db.videos
      .filter((v) => {
        if (v.authorId !== uid) return false;
        if (statusFilter === 'all') return v.status !== 'removed';
        return v.status === statusFilter;
      })
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((v) => hydrateVideo(db, v, uid, onlineIds))
      .filter(Boolean);
    res.json({ ok: true, videos });
  });

  app.get('/api/videos/:id/related', (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const target = db.videos.find((v) => v.id === req.params.id);
    if (!target) {
      res.json({ ok: true, videos: [] });
      return;
    }
    const viewerId = req.authUser?.id || null;
    const onlineIds = realtimeHub.getOnlineUserIds();
    const tagSet = new Set(target.hashtags);
    const related = db.videos
      .filter((v) => v.id !== target.id && canViewVideo(db, v, viewerId))
      .map((v) => {
        let score = 0;
        if (v.category === target.category) score += 3;
        if (v.authorId === target.authorId) score += 2;
        for (const h of v.hashtags) {
          if (tagSet.has(h)) score += 4;
        }
        return { v, score };
      })
      .sort((a, b) => b.score - a.score || b.v.createdAt - a.v.createdAt)
      .slice(0, 12)
      .map((item) => hydrateVideo(db, item.v, viewerId, onlineIds))
      .filter(Boolean);
    res.json({ ok: true, videos: related });
  });

  app.get('/api/videos/:id', (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const video = db.videos.find((v) => v.id === req.params.id);
    if (!video) {
      res.status(404).json({ ok: false, error: 'Video not found.' });
      return;
    }
    const viewerId = req.authUser?.id || null;
    if (!canViewVideo(db, video, viewerId)) {
      res.status(403).json({ ok: false, error: 'You do not have permission to view this video.' });
      return;
    }
    res.json({ ok: true, video: hydrateVideo(db, video, viewerId, realtimeHub.getOnlineUserIds()) });
  });

  app.patch('/api/videos/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const video = db.videos.find((v) => v.id === req.params.id);
    if (!video) {
      res.status(404).json({ ok: false, error: 'Video not found.' });
      return;
    }
    if (video.authorId !== req.authUser!.id) {
      res.status(403).json({ ok: false, error: 'You can only edit your own videos.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    if (typeof body.caption === 'string') {
      video.caption = body.caption.trim().slice(0, 500);
      video.hashtags = extractHashtags(video.caption);
    }
    if (typeof body.soundTitle === 'string' && body.soundTitle.trim()) {
      video.soundTitle = body.soundTitle.trim().slice(0, 90);
    }
    if (typeof body.category === 'string' && body.category.trim()) {
      video.category = body.category.trim().slice(0, 32);
    }
    if (body.visibility === 'public' || body.visibility === 'followers' || body.visibility === 'private') {
      video.visibility = body.visibility;
    }
    if (body.status === 'published' || body.status === 'draft') {
      video.status = body.status;
      if (body.status === 'published') video.scheduledAt = null;
    }
    if (typeof body.allowComments === 'boolean') video.allowComments = body.allowComments;
    if (typeof body.allowDuet === 'boolean') video.allowDuet = body.allowDuet;
    if (typeof body.allowStitch === 'boolean') video.allowStitch = body.allowStitch;
    if (typeof body.allowDownload === 'boolean') video.allowDownload = body.allowDownload;
    if (typeof body.overlayText === 'string') video.overlayText = body.overlayText.trim().slice(0, 140);
    if (typeof body.subtitles === 'string') video.subtitles = body.subtitles.trim().slice(0, 1000);
    if (typeof body.filterPreset === 'string') video.filterPreset = body.filterPreset.slice(0, 24);
    if (typeof body.country === 'string') video.country = body.country.trim().slice(0, 32);
    if (typeof body.language === 'string') video.language = body.language.trim().slice(0, 16);
    video.updatedAt = Date.now();

    appendAuditLog(db, {
      actorId: req.authUser!.id,
      action: 'video_updated',
      targetType: 'video',
      targetId: video.id,
      details: `visibility=${video.visibility} status=${video.status}`,
      ip: getClientIp(req),
    });
    saveDb(db);
    res.json({ ok: true, video: hydrateVideo(db, video, req.authUser!.id, realtimeHub.getOnlineUserIds()) });
  });

  // ── Sound Library (Real Public Creator Audio + Saved & Recent Sounds) ─────
  app.get('/api/sounds', (req: AuthenticatedRequest, res: Response) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const db = loadDb();
    const viewerId = req.authUser?.id || null;
    const viewer = viewerId ? db.users.find((u) => u.id === viewerId) : null;
    const savedSet = new Set(viewer?.savedSounds || []);
    const recentList = viewer?.recentSounds || [];

    const soundMap = new Map<
      string,
      {
        title: string;
        videosCount: number;
        totalLikes: number;
        sampleVideoId: string;
        sampleVideoUrl: string;
        samplePosterUrl: string | null;
        creatorUsername: string;
        creatorDisplayName: string;
        durationSec: number;
        isSaved: boolean;
        isRecent: boolean;
      }
    >();

    for (const v of db.videos) {
      if (v.visibility !== 'public' || !isVideoPublishedNow(v) || !v.allowDuet) continue;
      const title = (v.soundTitle || '').trim();
      if (!title) continue;
      if (q && !title.toLowerCase().includes(q)) continue;
      const author = db.users.find((u) => u.id === v.authorId && u.status === 'active');
      if (!author) continue;
      const likes = db.likes.filter((l) => l.videoId === v.id).length;
      const existing = soundMap.get(title);
      if (existing) {
        existing.videosCount += 1;
        existing.totalLikes += likes;
      } else {
        soundMap.set(title, {
          title,
          videosCount: 1,
          totalLikes: likes,
          sampleVideoId: v.id,
          sampleVideoUrl: `/api/media/videos/${encodeURIComponent(v.videoFilename)}`,
          samplePosterUrl: v.posterFilename
            ? `/api/media/posters/${encodeURIComponent(v.posterFilename)}`
            : null,
          creatorUsername: author.username,
          creatorDisplayName: author.displayName,
          durationSec: v.durationSec || 0,
          isSaved: savedSet.has(title),
          isRecent: recentList.includes(title),
        });
      }
    }

    const all = Array.from(soundMap.values()).sort(
      (a, b) => b.videosCount * 3 + b.totalLikes - (a.videosCount * 3 + a.totalLikes)
    );
    const saved = Array.from(savedSet).map((title) => {
      const found = soundMap.get(title);
      return (
        found || {
          title,
          videosCount: 0,
          totalLikes: 0,
          sampleVideoId: '',
          sampleVideoUrl: '',
          samplePosterUrl: null,
          creatorUsername: '',
          creatorDisplayName: 'Original audio',
          durationSec: 0,
          isSaved: true,
          isRecent: recentList.includes(title),
        }
      );
    });
    const recent = recentList.map((title) => {
      const found = soundMap.get(title);
      return (
        found || {
          title,
          videosCount: 0,
          totalLikes: 0,
          sampleVideoId: '',
          sampleVideoUrl: '',
          samplePosterUrl: null,
          creatorUsername: '',
          creatorDisplayName: 'Original audio',
          durationSec: 0,
          isSaved: savedSet.has(title),
          isRecent: true,
        }
      );
    });

    res.json({
      ok: true,
      trending: all.slice(0, 30),
      recommended: all.slice(0, 15),
      saved,
      recent,
    });
  });

  app.post('/api/sounds/save', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const title = String(req.body?.title || '').trim().slice(0, 90);
    if (!title) {
      res.status(400).json({ ok: false, error: 'Sound title is required.' });
      return;
    }
    const db = loadDb();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ ok: false, error: 'User not found.' });
      return;
    }
    const list = Array.isArray(user.savedSounds) ? [...user.savedSounds] : [];
    const idx = list.indexOf(title);
    let saved = false;
    if (idx >= 0) {
      list.splice(idx, 1);
      saved = false;
    } else {
      list.unshift(title);
      saved = true;
    }
    user.savedSounds = list.slice(0, 100);
    saveDb(db);
    res.json({ ok: true, saved, savedSounds: user.savedSounds });
  });

  // ── Resumable Chunked Video Upload (cPanel / 5G Safe: ~1.5 MB per request) ──
  const chunkUploadSessions = new Map<
    string,
    {
      uploadId: string;
      userId: string;
      mimeType: string;
      ext: string;
      totalSize: number;
      totalChunks: number;
      receivedChunks: Set<number>;
      createdAt: number;
    }
  >();
  const SAFE_UPLOAD_ID_RE = /^up_[a-z0-9_]{8,48}$/;
  const MAX_CHUNK_BYTES = 4 * 1024 * 1024;

  const chunkMulter = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_CHUNK_BYTES, files: 1 },
  });

  function cleanupStaleChunkSessions(): void {
    const cutoff = Date.now() - 2 * 60 * 60 * 1000;
    for (const [id, sess] of chunkUploadSessions.entries()) {
      if (sess.createdAt < cutoff) {
        chunkUploadSessions.delete(id);
        const dir = path.resolve(CHUNKS_DIR, id);
        if (dir.startsWith(CHUNKS_DIR + path.sep)) {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      }
    }
  }

  app.post(
    '/api/videos/upload/init',
    requireAuth,
    rateLimitMiddleware('video_upload_init', 30),
    (req: AuthenticatedRequest, res: Response) => {
      cleanupStaleChunkSessions();
      const rawMime = String(req.body?.mimeType || 'video/mp4').split(';')[0].trim().toLowerCase();
      const ext = ALLOWED_VIDEO_MIMES[rawMime];
      if (!ext) {
        res.status(400).json({ ok: false, error: 'Unsupported video format. Use MP4, WebM, or MOV.' });
        return;
      }
      const totalSize = Math.floor(Number(req.body?.totalSize || 0));
      const totalChunks = Math.floor(Number(req.body?.totalChunks || 0));
      if (totalSize <= 0 || totalSize > MAX_VIDEO_BYTES) {
        res.status(400).json({
          ok: false,
          error: `Video size must be between 1 byte and ${MAX_VIDEO_MB} MB.`,
        });
        return;
      }
      if (totalChunks < 1 || totalChunks > 250) {
        res.status(400).json({ ok: false, error: 'Invalid chunk count for video upload.' });
        return;
      }

      ensureStorageDirectories();
      const uploadId = `up_${Date.now().toString(36)}_${crypto.randomBytes(8).toString('hex')}`;
      const sessionDir = path.resolve(CHUNKS_DIR, uploadId);
      if (!sessionDir.startsWith(CHUNKS_DIR + path.sep)) {
        res.status(400).json({ ok: false, error: 'Invalid upload directory.' });
        return;
      }
      fs.mkdirSync(sessionDir, { recursive: true });
      chunkUploadSessions.set(uploadId, {
        uploadId,
        userId: req.authUser!.id,
        mimeType: rawMime,
        ext,
        totalSize,
        totalChunks,
        receivedChunks: new Set<number>(),
        createdAt: Date.now(),
      });
      res.status(201).json({ ok: true, uploadId, chunkSizeLimit: MAX_CHUNK_BYTES });
    }
  );

  app.post(
    '/api/videos/upload/chunk',
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      chunkMulter.single('chunk')(req, res, (err) => {
        if (err) {
          res.status(400).json({
            ok: false,
            error: err instanceof Error ? err.message : 'Chunk upload failed.',
          });
          return;
        }
        const uploadId = String(req.body?.uploadId || req.query.uploadId || '').trim();
        const chunkIndex = Number.parseInt(String(req.body?.chunkIndex ?? req.query.chunkIndex ?? '-1'), 10);
        if (!SAFE_UPLOAD_ID_RE.test(uploadId)) {
          res.status(400).json({ ok: false, error: 'Invalid upload session ID.' });
          return;
        }
        const sess = chunkUploadSessions.get(uploadId);
        if (!sess || sess.userId !== req.authUser!.id) {
          res.status(404).json({ ok: false, error: 'Upload session expired or not found.' });
          return;
        }
        if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= sess.totalChunks) {
          res.status(400).json({ ok: false, error: 'Invalid chunk index.' });
          return;
        }
        if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
          res.status(400).json({ ok: false, error: 'Missing chunk payload.' });
          return;
        }
        const sessionDir = path.resolve(CHUNKS_DIR, uploadId);
        const partPath = path.resolve(sessionDir, `${String(chunkIndex).padStart(5, '0')}.part`);
        if (!partPath.startsWith(sessionDir + path.sep)) {
          res.status(400).json({ ok: false, error: 'Invalid chunk path.' });
          return;
        }
        fs.writeFileSync(partPath, req.file.buffer);
        sess.receivedChunks.add(chunkIndex);
        res.json({
          ok: true,
          chunkIndex,
          receivedCount: sess.receivedChunks.size,
          totalChunks: sess.totalChunks,
        });
      });
    }
  );

  const completeUploadMulter = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 12 * 1024 * 1024, files: 2 },
  });

  app.post(
    '/api/videos/upload/complete',
    requireAuth,
    rateLimitMiddleware('video_upload_complete', 20),
    (req: AuthenticatedRequest, res: Response) => {
      completeUploadMulter.fields([
        { name: 'poster', maxCount: 1 },
        { name: 'voiceover', maxCount: 1 },
      ])(req, res, async (err) => {
        if (err) {
          res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Invalid upload attachment.' });
          return;
        }
        const dbPre = loadDb();
        const idempotencyKey = String(req.body?.idempotencyKey || '').trim().slice(0, 80) || null;
        if (idempotencyKey) {
          const existing = dbPre.videos.find(
            (v) => v.authorId === req.authUser!.id && v.idempotencyKey === idempotencyKey
          );
          if (existing) {
            res.status(200).json({
              ok: true,
              deduplicated: true,
              video: hydrateVideo(dbPre, existing, req.authUser!.id, realtimeHub.getOnlineUserIds()),
            });
            return;
          }
        }

        const uploadId = String(req.body?.uploadId || '').trim();
        if (!SAFE_UPLOAD_ID_RE.test(uploadId)) {
          res.status(400).json({ ok: false, error: 'Invalid upload session ID.' });
          return;
        }
        const sess = chunkUploadSessions.get(uploadId);
        if (!sess || sess.userId !== req.authUser!.id) {
          res.status(404).json({ ok: false, error: 'Upload session not found or expired.' });
          return;
        }
        const sessionDir = path.resolve(CHUNKS_DIR, uploadId);
        if (!sessionDir.startsWith(CHUNKS_DIR + path.sep)) {
          res.status(400).json({ ok: false, error: 'Invalid session path.' });
          return;
        }
        for (let i = 0; i < sess.totalChunks; i++) {
          const partPath = path.resolve(sessionDir, `${String(i).padStart(5, '0')}.part`);
          if (!fs.existsSync(partPath)) {
            res.status(400).json({ ok: false, error: `Missing chunk ${i + 1} of ${sess.totalChunks}.` });
            return;
          }
        }

        const maxDur = dbPre.settings.maxVideoDurationSec || 600;
        const durationSec = Math.max(0, Math.round(Number(req.body?.durationSec || 0)));
        if (durationSec > maxDur + 5) {
          res.status(400).json({
            ok: false,
            error: `Video duration exceeds the platform limit of ${Math.round(maxDur / 60)} minutes.`,
          });
          return;
        }

        ensureStorageDirectories();
        const videoFilename = `vid_${Date.now().toString(36)}_${crypto.randomBytes(8).toString('hex')}${sess.ext}`;
        const finalVideoPath = path.resolve(VIDEOS_DIR, videoFilename);
        if (!finalVideoPath.startsWith(VIDEOS_DIR + path.sep)) {
          res.status(500).json({ ok: false, error: 'Failed to resolve output path.' });
          return;
        }

        let assembledBytes = 0;
        try {
          const writeStream = fs.createWriteStream(finalVideoPath);
          for (let i = 0; i < sess.totalChunks; i++) {
            const partPath = path.resolve(sessionDir, `${String(i).padStart(5, '0')}.part`);
            const buf = fs.readFileSync(partPath);
            assembledBytes += buf.length;
            if (assembledBytes > MAX_VIDEO_BYTES) {
              writeStream.destroy();
              safeDeleteMediaFile(VIDEOS_DIR, videoFilename);
              fs.rmSync(sessionDir, { recursive: true, force: true });
              chunkUploadSessions.delete(uploadId);
              res.status(400).json({ ok: false, error: `Video exceeds ${MAX_VIDEO_MB} MB limit.` });
              return;
            }
            if (!writeStream.write(buf)) {
              await new Promise<void>((resolve) => writeStream.once('drain', resolve));
            }
          }
          await new Promise<void>((resolve, reject) => {
            writeStream.end();
            writeStream.once('finish', resolve);
            writeStream.once('error', reject);
          });
        } catch {
          safeDeleteMediaFile(VIDEOS_DIR, videoFilename);
          fs.rmSync(sessionDir, { recursive: true, force: true });
          chunkUploadSessions.delete(uploadId);
          res.status(500).json({ ok: false, error: 'Failed to assemble uploaded video.' });
          return;
        }

        // Verify real video file signature (magic bytes) to block spoofed files
        if (!verifyVideoMagicBytes(finalVideoPath)) {
          safeDeleteMediaFile(VIDEOS_DIR, videoFilename);
          fs.rmSync(sessionDir, { recursive: true, force: true });
          chunkUploadSessions.delete(uploadId);
          res.status(400).json({
            ok: false,
            error: 'Uploaded file failed video signature verification. Please upload a valid MP4, WebM, or MOV video.',
          });
          return;
        }

        fs.rmSync(sessionDir, { recursive: true, force: true });
        chunkUploadSessions.delete(uploadId);

        const files = (req.files || {}) as {
          poster?: Express.Multer.File[];
          voiceover?: Express.Multer.File[];
        };
        const posterFile = files.poster?.[0];
        const voiceoverFile = files.voiceover?.[0];

        let posterFilename: string | null = null;
        if (
          posterFile &&
          posterFile.buffer &&
          ALLOWED_IMAGE_MIMES[posterFile.mimetype] &&
          verifyImageMagicBytes(posterFile.buffer)
        ) {
          const pExt = ALLOWED_IMAGE_MIMES[posterFile.mimetype];
          posterFilename = `pst_${Date.now().toString(36)}_${crypto.randomBytes(8).toString('hex')}${pExt}`;
          const posterPath = path.resolve(POSTERS_DIR, posterFilename);
          if (posterPath.startsWith(POSTERS_DIR + path.sep)) {
            fs.writeFileSync(posterPath, posterFile.buffer);
          } else {
            posterFilename = null;
          }
        }

        let voiceOverFilename: string | null = null;
        if (
          voiceoverFile &&
          voiceoverFile.buffer &&
          voiceoverFile.buffer.length > 0 &&
          voiceoverFile.mimetype.startsWith('audio/')
        ) {
          const voExt = voiceoverFile.mimetype.includes('ogg')
            ? '.ogg'
            : voiceoverFile.mimetype.includes('mp4') || voiceoverFile.mimetype.includes('m4a')
            ? '.m4a'
            : '.webm';
          voiceOverFilename = `vo_${Date.now().toString(36)}_${crypto.randomBytes(8).toString('hex')}${voExt}`;
          const voPath = path.resolve(VOICEOVERS_DIR, voiceOverFilename);
          if (voPath.startsWith(VOICEOVERS_DIR + path.sep)) {
            fs.writeFileSync(voPath, voiceoverFile.buffer);
          } else {
            voiceOverFilename = null;
          }
        }

        const caption = String(req.body?.caption || '').trim().slice(0, 500);
        const soundTitle =
          String(req.body?.soundTitle || '').trim().slice(0, 90) ||
          `Original sound - @${req.authUser!.username}`;
        const category = String(req.body?.category || 'General').trim().slice(0, 32);
        const visibility =
          req.body?.visibility === 'followers' || req.body?.visibility === 'private'
            ? req.body.visibility
            : 'public';
        const saveAsDraft =
          req.body?.saveAsDraft === 'true' ||
          req.body?.saveAsDraft === true ||
          req.body?.status === 'draft';
        const scheduledAtRaw = req.body?.scheduledAt ? Number(req.body.scheduledAt) : null;
        const scheduledAt = scheduledAtRaw && scheduledAtRaw > Date.now() ? scheduledAtRaw : null;
        const status = saveAsDraft ? 'draft' : scheduledAt ? 'scheduled' : 'published';

        const trimStartSec = Math.max(0, Number(req.body?.trimStartSec || 0));
        const trimEndSec = Math.max(0, Number(req.body?.trimEndSec || 0));
        const speedRate = Math.max(0.5, Math.min(2, Number(req.body?.speedRate || 1)));
        const brightness = Math.max(50, Math.min(180, Number(req.body?.brightness ?? 100)));
        const contrast = Math.max(50, Math.min(180, Number(req.body?.contrast ?? 100)));
        const saturation = Math.max(0, Math.min(200, Number(req.body?.saturation ?? 100)));
        const rotationDeg = [0, 90, 180, 270].includes(Number(req.body?.rotationDeg))
          ? Number(req.body?.rotationDeg)
          : 0;
        const cropAspect =
          req.body?.cropAspect === '1:1' || req.body?.cropAspect === '4:5' || req.body?.cropAspect === '16:9'
            ? req.body.cropAspect
            : '9:16';
        const textAnimation =
          req.body?.textAnimation === 'bounce' ||
          req.body?.textAnimation === 'pulse' ||
          req.body?.textAnimation === 'slide'
            ? req.body.textAnimation
            : 'none';
        const originalVolume = Math.max(0, Math.min(100, Number(req.body?.originalVolume ?? 100)));
        const musicVolume = Math.max(0, Math.min(100, Number(req.body?.musicVolume ?? 60)));
        const soundStartSec = Math.max(0, Number(req.body?.soundStartSec || 0));

        const db = loadDb();
        const now = Date.now();
        const record = {
          id: generateId('vid'),
          authorId: req.authUser!.id,
          caption,
          soundTitle,
          hashtags: extractHashtags(caption),
          category,
          videoFilename,
          posterFilename,
          mimeType: sess.mimeType,
          sizeBytes: assembledBytes,
          durationSec,
          visibility: visibility as 'public' | 'followers' | 'private',
          status: status as 'published' | 'draft' | 'scheduled',
          scheduledAt,
          allowDownload: req.body?.allowDownload !== 'false',
          allowDuet: req.body?.allowDuet !== 'false',
          allowStitch: req.body?.allowStitch !== 'false',
          allowComments: req.body?.allowComments !== 'false',
          duetOfVideoId: req.body?.duetOfVideoId ? String(req.body.duetOfVideoId).slice(0, 80) : null,
          stitchOfVideoId: req.body?.stitchOfVideoId ? String(req.body.stitchOfVideoId).slice(0, 80) : null,
          filterPreset: String(req.body?.filterPreset || 'normal').slice(0, 24),
          speedRate,
          brightness,
          contrast,
          saturation,
          rotationDeg,
          cropAspect: cropAspect as '9:16' | '1:1' | '4:5' | '16:9',
          overlayText: String(req.body?.overlayText || '').trim().slice(0, 140),
          textAnimation: textAnimation as 'none' | 'bounce' | 'pulse' | 'slide',
          stickerOverlay: String(req.body?.stickerOverlay || '').trim().slice(0, 16),
          subtitles: String(req.body?.subtitles || '').trim().slice(0, 1000),
          trimStartSec,
          trimEndSec,
          originalVolume,
          musicVolume,
          voiceOverFilename,
          soundStartSec,
          country: String(req.body?.country || '').trim().slice(0, 32),
          language: String(req.body?.language || '').trim().slice(0, 16),
          idempotencyKey,
          uploadVerifiedAt: now,
          updatedAt: null,
          isSponsored: req.body?.isSponsored === 'true',
          viewsCount: 0,
          sharesCount: 0,
          createdAt: now,
        };

        db.videos.unshift(record);
        db.uploadRecords.unshift({
          id: generateId('upl'),
          userId: req.authUser!.id,
          videoId: record.id,
          filename: videoFilename,
          sizeBytes: assembledBytes,
          mimeType: sess.mimeType,
          status: 'verified',
          createdAt: now,
        });

        // Track creator's recently used sound
        const author = db.users.find((u) => u.id === req.authUser!.id);
        if (author && soundTitle) {
          author.recentSounds = [
            soundTitle,
            ...(author.recentSounds || []).filter((s) => s !== soundTitle),
          ].slice(0, 30);
        }

        if (status === 'published') {
          const notifiedSet = new Set<string>([req.authUser!.id]);
          for (const handle of extractMentions(caption)) {
            const mentioned = db.users.find((u) => u.username === handle);
            if (mentioned && !notifiedSet.has(mentioned.id)) {
              notifiedSet.add(mentioned.id);
              pushNotification(db, {
                recipientId: mentioned.id,
                actorId: req.authUser!.id,
                type: 'mention',
                videoId: record.id,
                text: caption.slice(0, 100),
              });
            }
          }
          // Notify eligible followers when a public or followers-visible video is published
          if (visibility === 'public' || visibility === 'followers') {
            const followers = db.follows
              .filter((f) => f.followingId === req.authUser!.id)
              .slice(0, 200);
            for (const f of followers) {
              if (notifiedSet.has(f.followerId)) continue;
              const followerUser = db.users.find((u) => u.id === f.followerId && u.status === 'active');
              if (!followerUser || followerUser.preferences?.notifyFollows === false) continue;
              notifiedSet.add(f.followerId);
              pushNotification(db, {
                recipientId: f.followerId,
                actorId: req.authUser!.id,
                type: 'follow',
                videoId: record.id,
                text: `posted a new video: ${caption.slice(0, 70) || soundTitle}`,
              });
            }
          }
        }
        saveDb(db);
        const hydratedNewVideo = hydrateVideo(db, record, req.authUser!.id, realtimeHub.getOnlineUserIds());
        if (record.status === 'published' && record.visibility === 'public' && hydratedNewVideo) {
          realtimeHub.broadcastAll({
            type: 'feed:new_video',
            videoId: record.id,
            authorUsername: req.authUser!.username,
            caption: record.caption,
          });
        }
        res.status(201).json({
          ok: true,
          video: hydratedNewVideo,
        });
      });
    }
  );

  app.post('/api/videos/upload', requireAuth, rateLimitMiddleware('video_upload', 15), (req: AuthenticatedRequest, res: Response) => {
    videoUpload.fields([
      { name: 'video', maxCount: 1 },
      { name: 'poster', maxCount: 1 },
    ])(req, res, (err) => {
      if (err) {
        res.status(400).json({
          ok: false,
          error:
            err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
              ? `Video exceeds the ${MAX_VIDEO_MB} MB server limit.`
              : err instanceof Error
              ? err.message
              : 'Video upload failed.',
        });
        return;
      }

      const files = (req.files || {}) as {
        video?: Express.Multer.File[];
        poster?: Express.Multer.File[];
      };
      const videoFile = files.video?.[0];
      const posterFile = files.poster?.[0];

      if (!videoFile) {
        if (posterFile) safeDeleteMediaFile(POSTERS_DIR, posterFile.filename);
        res.status(400).json({ ok: false, error: 'Please select or record a video file.' });
        return;
      }
      if (posterFile && posterFile.size > MAX_IMAGE_BYTES) {
        safeDeleteMediaFile(VIDEOS_DIR, videoFile.filename);
        safeDeleteMediaFile(POSTERS_DIR, posterFile.filename);
        res.status(400).json({ ok: false, error: 'Cover image exceeds 8 MB.' });
        return;
      }

      const caption = String(req.body?.caption || '').trim().slice(0, 500);
      const soundTitle =
        String(req.body?.soundTitle || '').trim().slice(0, 80) ||
        `Original sound - @${req.authUser!.username}`;
      const category = String(req.body?.category || 'General').trim().slice(0, 32);
      const visibility =
        req.body?.visibility === 'followers' || req.body?.visibility === 'private'
          ? req.body.visibility
          : 'public';
      const saveAsDraft = req.body?.saveAsDraft === 'true' || req.body?.saveAsDraft === true;
      const scheduledAtRaw = req.body?.scheduledAt ? Number(req.body.scheduledAt) : null;
      const scheduledAt = scheduledAtRaw && scheduledAtRaw > Date.now() ? scheduledAtRaw : null;
      const status = saveAsDraft ? 'draft' : scheduledAt ? 'scheduled' : 'published';

      const durationSec = Math.max(0, Math.min(3600, Math.round(Number(req.body?.durationSec || 0))));
      const trimStartSec = Math.max(0, Number(req.body?.trimStartSec || 0));
      const trimEndSec = Math.max(0, Number(req.body?.trimEndSec || 0));
      const speedRate = Math.max(0.5, Math.min(2, Number(req.body?.speedRate || 1)));

      const db = loadDb();
      const record = {
        id: generateId('vid'),
        authorId: req.authUser!.id,
        caption,
        soundTitle,
        hashtags: extractHashtags(caption),
        category,
        videoFilename: videoFile.filename,
        posterFilename: posterFile ? posterFile.filename : null,
        mimeType: videoFile.mimetype,
        sizeBytes: videoFile.size,
        durationSec,
        visibility: visibility as 'public' | 'followers' | 'private',
        status: status as 'published' | 'draft' | 'scheduled',
        scheduledAt,
        allowDownload: req.body?.allowDownload !== 'false',
        allowDuet: req.body?.allowDuet !== 'false',
        allowStitch: req.body?.allowStitch !== 'false',
        allowComments: req.body?.allowComments !== 'false',
        duetOfVideoId: req.body?.duetOfVideoId ? String(req.body.duetOfVideoId).slice(0, 80) : null,
        stitchOfVideoId: req.body?.stitchOfVideoId ? String(req.body.stitchOfVideoId).slice(0, 80) : null,
        filterPreset: String(req.body?.filterPreset || 'normal').slice(0, 24),
        speedRate,
        overlayText: String(req.body?.overlayText || '').trim().slice(0, 140),
        subtitles: String(req.body?.subtitles || '').trim().slice(0, 1000),
        trimStartSec,
        trimEndSec,
        isSponsored: req.body?.isSponsored === 'true',
        viewsCount: 0,
        sharesCount: 0,
        createdAt: Date.now(),
      };

      db.videos.unshift(record);

      // Notify mentioned users in caption
      if (status === 'published') {
        for (const handle of extractMentions(caption)) {
          const mentioned = db.users.find((u) => u.username === handle);
          if (mentioned && mentioned.id !== req.authUser!.id) {
            pushNotification(db, {
              recipientId: mentioned.id,
              actorId: req.authUser!.id,
              type: 'mention',
              videoId: record.id,
              text: caption.slice(0, 100),
            });
          }
        }
      }

      saveDb(db);
      const hydratedUploaded = hydrateVideo(db, record, req.authUser!.id, realtimeHub.getOnlineUserIds());
      if (record.status === 'published' && record.visibility === 'public' && hydratedUploaded) {
        realtimeHub.broadcastAll({
          type: 'feed:new_video',
          videoId: record.id,
          authorUsername: req.authUser!.username,
          caption: record.caption,
        });
      }
      res.status(201).json({
        ok: true,
        video: hydratedUploaded,
      });
    });
  });

  app.post('/api/videos/:id/publish', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const video = db.videos.find((v) => v.id === req.params.id);
    if (!video || video.authorId !== req.authUser!.id) {
      res.status(404).json({ ok: false, error: 'Draft video not found.' });
      return;
    }
    video.status = 'published';
    video.scheduledAt = null;
    if (video.visibility === 'private') video.visibility = 'public';
    saveDb(db);
    const hydratedPub = hydrateVideo(db, video, req.authUser!.id, realtimeHub.getOnlineUserIds());
    if (video.visibility === 'public' && hydratedPub) {
      realtimeHub.broadcastAll({
        type: 'feed:new_video',
        videoId: video.id,
        authorUsername: req.authUser!.username,
        caption: video.caption,
      });
    }
    res.json({ ok: true, video: hydratedPub });
  });

  app.delete('/api/videos/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const idx = db.videos.findIndex((v) => v.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ ok: false, error: 'Video not found.' });
      return;
    }
    const video = db.videos[idx];
    const isAdmin = ['super_admin', 'admin', 'moderator'].includes(req.authUser!.role);
    if (video.authorId !== req.authUser!.id && !isAdmin) {
      res.status(403).json({ ok: false, error: 'You can only delete your own videos.' });
      return;
    }

    db.videos.splice(idx, 1);
    db.likes = db.likes.filter((l) => l.videoId !== video.id);
    db.bookmarks = db.bookmarks.filter((b) => b.videoId !== video.id);
    db.reposts = db.reposts.filter((r) => r.videoId !== video.id);
    db.comments = db.comments.filter((c) => c.videoId !== video.id);
    db.notifications = db.notifications.filter((n) => n.videoId !== video.id);
    for (const ur of db.uploadRecords) {
      if (ur.videoId === video.id) ur.status = 'deleted';
    }
    appendAuditLog(db, {
      actorId: req.authUser!.id,
      action: 'video_deleted',
      targetType: 'video',
      targetId: video.id,
      details: video.videoFilename,
      ip: getClientIp(req),
    });
    saveDb(db);

    safeDeleteMediaFile(VIDEOS_DIR, video.videoFilename);
    safeDeleteMediaFile(POSTERS_DIR, video.posterFilename);
    safeDeleteMediaFile(VOICEOVERS_DIR, video.voiceOverFilename);
    res.json({ ok: true, deletedId: video.id });
  });

  app.post('/api/videos/:id/like', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const video = db.videos.find((v) => v.id === req.params.id);
    if (!video) {
      res.status(404).json({ ok: false, error: 'Video not found.' });
      return;
    }
    const userId = req.authUser!.id;
    if (!canViewVideo(db, video, userId)) {
      res.status(403).json({ ok: false, error: 'Restricted video.' });
      return;
    }
    const idx = db.likes.findIndex((l) => l.userId === userId && l.videoId === video.id);
    let liked: boolean;
    if (idx >= 0) {
      db.likes.splice(idx, 1);
      liked = false;
    } else {
      db.likes.push({ userId, videoId: video.id, createdAt: Date.now() });
      liked = true;
      pushNotification(db, { recipientId: video.authorId, actorId: userId, type: 'like', videoId: video.id });
    }
    saveDb(db);
    res.json({ ok: true, liked, likesCount: db.likes.filter((l) => l.videoId === video.id).length });
  });

  app.post('/api/videos/:id/bookmark', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const video = db.videos.find((v) => v.id === req.params.id);
    if (!video || !canViewVideo(db, video, req.authUser!.id)) {
      res.status(404).json({ ok: false, error: 'Video not found.' });
      return;
    }
    const userId = req.authUser!.id;
    const idx = db.bookmarks.findIndex((b) => b.userId === userId && b.videoId === video.id);
    let bookmarked: boolean;
    if (idx >= 0) {
      db.bookmarks.splice(idx, 1);
      bookmarked = false;
    } else {
      db.bookmarks.push({ userId, videoId: video.id, createdAt: Date.now() });
      bookmarked = true;
    }
    saveDb(db);
    res.json({ ok: true, bookmarked, bookmarksCount: db.bookmarks.filter((b) => b.videoId === video.id).length });
  });

  app.post('/api/videos/:id/repost', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const video = db.videos.find((v) => v.id === req.params.id);
    if (!video || !canViewVideo(db, video, req.authUser!.id)) {
      res.status(404).json({ ok: false, error: 'Video not found.' });
      return;
    }
    const userId = req.authUser!.id;
    const idx = db.reposts.findIndex((r) => r.userId === userId && r.videoId === video.id);
    let reposted: boolean;
    if (idx >= 0) {
      db.reposts.splice(idx, 1);
      reposted = false;
    } else {
      db.reposts.push({ userId, videoId: video.id, createdAt: Date.now() });
      reposted = true;
      pushNotification(db, { recipientId: video.authorId, actorId: userId, type: 'repost', videoId: video.id });
    }
    saveDb(db);
    res.json({ ok: true, reposted, repostsCount: db.reposts.filter((r) => r.videoId === video.id).length });
  });

  app.get('/api/videos/:id/download', (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const video = db.videos.find((v) => v.id === req.params.id);
    if (!video || !canViewVideo(db, video, req.authUser?.id || null)) {
      res.status(404).json({ ok: false, error: 'Video not found.' });
      return;
    }
    if (!video.allowDownload && video.authorId !== req.authUser?.id) {
      res.status(403).json({ ok: false, error: 'Creator has disabled downloads for this video.' });
      return;
    }
    const filePath = resolveConfinedFile(VIDEOS_DIR, video.videoFilename);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).end();
      return;
    }
    res.download(filePath, `aratraders_${video.id}${path.extname(video.videoFilename)}`);
  });

  app.post('/api/videos/:id/view', rateLimitMiddleware('video_view', 80), (req: Request, res: Response) => {
    const db = loadDb();
    const video = db.videos.find((v) => v.id === req.params.id);
    if (!video) {
      res.status(404).json({ ok: false, error: 'Video not found.' });
      return;
    }
    video.viewsCount += 1;
    saveDb(db);
    res.json({ ok: true, viewsCount: video.viewsCount });
  });

  app.post('/api/videos/:id/share', rateLimitMiddleware('video_share', 30), (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const video = db.videos.find((v) => v.id === req.params.id);
    if (!video) {
      res.status(404).json({ ok: false, error: 'Video not found.' });
      return;
    }
    video.sharesCount += 1;
    if (req.authUser) {
      pushNotification(db, { recipientId: video.authorId, actorId: req.authUser.id, type: 'share', videoId: video.id });
    }
    saveDb(db);
    res.json({ ok: true, sharesCount: video.sharesCount });
  });

  app.post('/api/videos/:id/report', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const reason = String(req.body?.reason || '').trim().slice(0, 240);
    if (reason.length < 3) {
      res.status(400).json({ ok: false, error: 'Provide a reason for reporting.' });
      return;
    }
    const db = loadDb();
    const video = db.videos.find((v) => v.id === req.params.id);
    if (!video) {
      res.status(404).json({ ok: false, error: 'Video not found.' });
      return;
    }
    db.reports.unshift({
      id: generateId('rep'),
      targetType: 'video',
      targetId: video.id,
      videoId: video.id,
      reporterId: req.authUser!.id,
      reason,
      status: 'open',
      createdAt: Date.now(),
    });
    saveDb(db);
    res.status(201).json({ ok: true });
  });

  // ── Comments & Nested Replies ─────────────────────────────────────────────
  app.get('/api/videos/:id/comments', (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const video = db.videos.find((v) => v.id === req.params.id);
    if (!video) {
      res.status(404).json({ ok: false, error: 'Video not found.' });
      return;
    }
    const viewerId = req.authUser?.id || null;
    if (!canViewVideo(db, video, viewerId)) {
      res.status(403).json({ ok: false, error: 'Restricted video.' });
      return;
    }
    const onlineIds = realtimeHub.getOnlineUserIds();
    const comments = db.comments
      .filter((c) => c.videoId === video.id)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((c) => {
        const author = db.users.find((u) => u.id === c.authorId);
        if (!author) return null;
        return {
          id: c.id,
          videoId: c.videoId,
          parentId: c.parentId || null,
          text: c.text,
          likesCount: c.likedByIds.length,
          isLiked: Boolean(viewerId && c.likedByIds.includes(viewerId)),
          createdAt: c.createdAt,
          canDelete: Boolean(viewerId && (viewerId === c.authorId || viewerId === video.authorId)),
          author: toPublicUser(db, author, viewerId, onlineIds),
        };
      })
      .filter(Boolean);

    res.json({ ok: true, comments });
  });

  app.post('/api/videos/:id/comments', requireAuth, rateLimitMiddleware('comment_create', 25), (req: AuthenticatedRequest, res: Response) => {
    const text = String(req.body?.text || '').trim().slice(0, 500);
    const parentId = req.body?.parentId ? String(req.body.parentId).trim() : null;
    if (!text) {
      res.status(400).json({ ok: false, error: 'Write a comment first.' });
      return;
    }
    const db = loadDb();
    const video = db.videos.find((v) => v.id === req.params.id);
    if (!video || !canViewVideo(db, video, req.authUser!.id)) {
      res.status(404).json({ ok: false, error: 'Video not found.' });
      return;
    }
    if (!video.allowComments && video.authorId !== req.authUser!.id) {
      res.status(403).json({ ok: false, error: 'Comments are turned off for this video.' });
      return;
    }
    const parentComment = parentId ? db.comments.find((c) => c.id === parentId && c.videoId === video.id) : null;
    const comment = {
      id: generateId('cmt'),
      videoId: video.id,
      authorId: req.authUser!.id,
      parentId: parentComment ? parentComment.id : null,
      text,
      likedByIds: [],
      createdAt: Date.now(),
    };
    db.comments.unshift(comment);

    if (parentComment && parentComment.authorId !== req.authUser!.id) {
      pushNotification(db, {
        recipientId: parentComment.authorId,
        actorId: req.authUser!.id,
        type: 'reply',
        videoId: video.id,
        text: text.slice(0, 120),
      });
    } else if (video.authorId !== req.authUser!.id) {
      pushNotification(db, {
        recipientId: video.authorId,
        actorId: req.authUser!.id,
        type: 'comment',
        videoId: video.id,
        text: text.slice(0, 120),
      });
    }

    for (const handle of extractMentions(text)) {
      const mentioned = db.users.find((u) => u.username === handle);
      if (mentioned && mentioned.id !== req.authUser!.id) {
        pushNotification(db, {
          recipientId: mentioned.id,
          actorId: req.authUser!.id,
          type: 'mention',
          videoId: video.id,
          text: text.slice(0, 120),
        });
      }
    }

    saveDb(db);
    res.status(201).json({
      ok: true,
      comment: {
        id: comment.id,
        videoId: comment.videoId,
        parentId: comment.parentId,
        text: comment.text,
        likesCount: 0,
        isLiked: false,
        createdAt: comment.createdAt,
        canDelete: true,
        author: toPublicUser(db, req.authUser!, req.authUser!.id, realtimeHub.getOnlineUserIds()),
      },
      commentsCount: db.comments.filter((c) => c.videoId === video.id).length,
    });
  });

  app.post('/api/videos/:id/comments/:commentId/like', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const comment = db.comments.find((c) => c.id === req.params.commentId && c.videoId === req.params.id);
    if (!comment) {
      res.status(404).json({ ok: false, error: 'Comment not found.' });
      return;
    }
    const uid = req.authUser!.id;
    const idx = comment.likedByIds.indexOf(uid);
    let liked: boolean;
    if (idx >= 0) {
      comment.likedByIds.splice(idx, 1);
      liked = false;
    } else {
      comment.likedByIds.push(uid);
      liked = true;
    }
    saveDb(db);
    res.json({ ok: true, liked, likesCount: comment.likedByIds.length });
  });

  app.delete('/api/videos/:id/comments/:commentId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const video = db.videos.find((v) => v.id === req.params.id);
    const idx = db.comments.findIndex((c) => c.id === req.params.commentId && c.videoId === req.params.id);
    if (idx < 0 || !video) {
      res.status(404).json({ ok: false, error: 'Comment not found.' });
      return;
    }
    const comment = db.comments[idx];
    if (comment.authorId !== req.authUser!.id && video.authorId !== req.authUser!.id) {
      res.status(403).json({ ok: false, error: 'Forbidden.' });
      return;
    }
    db.comments.splice(idx, 1);
    saveDb(db);
    res.json({ ok: true, commentsCount: db.comments.filter((c) => c.videoId === video.id).length });
  });

  // ── Discovery: Hashtags, Sounds, Trending Creators, Search & History ─────
  app.get('/api/hashtags', (_req, res) => {
    const db = loadDb();
    const counts = new Map<string, number>();
    for (const v of db.videos) {
      if (v.visibility !== 'public' || !isVideoPublishedNow(v)) continue;
      for (const t of v.hashtags) {
        counts.set(t, (counts.get(t) || 0) + 1);
      }
    }
    const hashtags = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 24)
      .map(([tag, count]) => ({ tag, count }));
    res.json({ ok: true, hashtags, categories: db.settings.categories });
  });

  app.get('/api/discover/overview', (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const viewerId = req.authUser?.id || null;
    const onlineIds = realtimeHub.getOnlineUserIds();

    const soundMap = new Map<string, number>();
    for (const v of db.videos) {
      if (v.visibility === 'public' && isVideoPublishedNow(v) && v.soundTitle) {
        soundMap.set(v.soundTitle, (soundMap.get(v.soundTitle) || 0) + 1);
      }
    }
    const sounds = Array.from(soundMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([title, videosCount]) => ({ title, videosCount }));

    const creators = db.users
      .filter((u) => u.status === 'active' && u.id !== viewerId)
      .map((u) => toPublicUser(db, u, viewerId, onlineIds))
      .sort((a, b) => b.followersCount + b.totalLikes - (a.followersCount + a.totalLikes))
      .slice(0, 12);

    const searchHistory = viewerId
      ? db.searchHistory
          .filter((s) => s.userId === viewerId)
          .sort((a, b) => b.createdAt - a.createdAt)
          .slice(0, 10)
          .map((s) => s.query)
      : [];

    res.json({
      ok: true,
      sounds,
      creators,
      categories: db.settings.categories,
      searchHistory,
    });
  });

  app.get('/api/search/suggestions', (req: AuthenticatedRequest, res: Response) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const db = loadDb();
    const suggestions: Array<{ type: 'hashtag' | 'user' | 'sound' | 'category'; label: string; query: string }> = [];
    const seen = new Set<string>();

    for (const cat of db.settings.categories) {
      if (!q || cat.toLowerCase().includes(q)) {
        const key = `cat:${cat.toLowerCase()}`;
        if (!seen.has(key)) {
          seen.add(key);
          suggestions.push({ type: 'category', label: cat, query: cat });
        }
      }
    }
    const tagCounts = new Map<string, number>();
    for (const v of db.videos) {
      if (v.visibility !== 'public' || !isVideoPublishedNow(v)) continue;
      for (const t of v.hashtags) {
        if (!q || t.includes(q.replace(/^#+/, ''))) {
          tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
        }
      }
    }
    for (const [t] of Array.from(tagCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8)) {
      const key = `tag:${t}`;
      if (!seen.has(key)) {
        seen.add(key);
        suggestions.push({ type: 'hashtag', label: `#${t}`, query: `#${t}` });
      }
    }
    for (const u of db.users) {
      if (u.status !== 'active') continue;
      if (!q || u.username.includes(q.replace(/^@+/, '')) || u.displayName.toLowerCase().includes(q)) {
        const key = `usr:${u.username}`;
        if (!seen.has(key)) {
          seen.add(key);
          suggestions.push({ type: 'user', label: `@${u.username}`, query: u.username });
          if (suggestions.length >= 16) break;
        }
      }
    }
    res.json({ ok: true, suggestions: suggestions.slice(0, 12) });
  });

  app.get('/api/search', (req: AuthenticatedRequest, res: Response) => {
    const rawQ = String(req.query.q || '').trim();
    const q = rawQ.toLowerCase();
    const country = String(req.query.country || '').trim().toLowerCase();
    const language = String(req.query.language || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim().toLowerCase();
    const db = loadDb();
    const viewerId = req.authUser?.id || null;
    const onlineIds = realtimeHub.getOnlineUserIds();
    if (!q) {
      res.json({ ok: true, users: [], videos: [], sounds: [], hashtags: [] });
      return;
    }

    // Extract direct video ID when user pastes a full ARATRADERS URL (e.g. https://aratraders.space/v/vid_...)
    const urlIdMatch = rawQ.match(/\/v\/(vid_[a-z0-9_]+)/i) || rawQ.match(/\b(vid_[a-z0-9_]+)\b/i);
    const directVideoId = urlIdMatch ? urlIdMatch[1] : null;
    const cleanHandle = q.replace(/^@+/, '');
    const cleanTag = q.replace(/^#+/, '');

    if (viewerId && q.length >= 2) {
      db.searchHistory = db.searchHistory.filter((s) => !(s.userId === viewerId && s.query === q));
      db.searchHistory.unshift({ userId: viewerId, query: q.slice(0, 60), createdAt: Date.now() });
      if (db.searchHistory.length > 500) db.searchHistory = db.searchHistory.slice(0, 500);
      saveDb(db);
    }

    const users = db.users
      .filter(
        (u) =>
          u.status === 'active' &&
          (u.username.toLowerCase().includes(cleanHandle) ||
            u.displayName.toLowerCase().includes(q) ||
            u.bio.toLowerCase().includes(q))
      )
      .slice(0, 20)
      .map((u) => toPublicUser(db, u, viewerId, onlineIds));

    const videos = db.videos
      .filter((v) => {
        if (!canViewVideo(db, v, viewerId)) return false;
        if (country && country !== 'all' && (v.country || '').toLowerCase() !== country) return false;
        if (language && language !== 'all' && (v.language || '').toLowerCase() !== language) return false;
        if (category && category !== 'all' && v.category.toLowerCase() !== category) return false;
        if (directVideoId && v.id === directVideoId) return true;
        const author = db.users.find((u) => u.id === v.authorId);
        const hay = `${v.id} ${v.caption} ${v.soundTitle} ${v.category} ${v.hashtags.join(' ')} ${author?.username || ''} ${author?.displayName || ''}`.toLowerCase();
        return hay.includes(q) || hay.includes(cleanTag) || hay.includes(cleanHandle);
      })
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 40)
      .map((v) => hydrateVideo(db, v, viewerId, onlineIds))
      .filter(Boolean);

    const soundMap = new Map<string, number>();
    const hashtagMap = new Map<string, number>();
    for (const v of db.videos) {
      if (v.visibility !== 'public' || !isVideoPublishedNow(v)) continue;
      if (v.soundTitle.toLowerCase().includes(q)) {
        soundMap.set(v.soundTitle, (soundMap.get(v.soundTitle) || 0) + 1);
      }
      for (const h of v.hashtags) {
        if (h.includes(cleanTag)) {
          hashtagMap.set(h, (hashtagMap.get(h) || 0) + 1);
        }
      }
    }
    const sounds = Array.from(soundMap.entries()).map(([title, videosCount]) => ({ title, videosCount }));
    const hashtags = Array.from(hashtagMap.entries())
      .map(([tag, videosCount]) => ({ tag, videosCount }))
      .sort((a, b) => b.videosCount - a.videosCount)
      .slice(0, 15);

    res.json({ ok: true, users, videos, sounds, hashtags });
  });

  app.delete('/api/search/history', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    db.searchHistory = db.searchHistory.filter((s) => s.userId !== req.authUser!.id);
    saveDb(db);
    res.json({ ok: true });
  });

  // ── Notifications ─────────────────────────────────────────────────────────
  app.get('/api/notifications', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const db = loadDb();
    const userId = req.authUser!.id;
    const onlineIds = realtimeHub.getOnlineUserIds();
    const notifications = db.notifications
      .filter((n) => n.recipientId === userId)
      .slice(0, 80)
      .map((n) => {
        const actor = db.users.find((u) => u.id === n.actorId);
        if (!actor) return null;
        const video = n.videoId ? db.videos.find((v) => v.id === n.videoId) : null;
        return {
          id: n.id,
          type: n.type,
          read: n.read,
          createdAt: n.createdAt,
          text: n.text,
          commentText: n.text,
          videoId: n.videoId,
          roomId: n.roomId,
          conversationId: n.conversationId,
          videoPosterUrl: video?.posterFilename
            ? `/api/media/posters/${encodeURIComponent(video.posterFilename)}`
            : null,
          actor: toPublicUser(db, actor, userId, onlineIds),
        };
      })
      .filter(Boolean);

    res.json({ ok: true, notifications });
  });

  app.post('/api/notifications/read', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const db = loadDb();
    const userId = req.authUser!.id;
    let changed = false;
    for (const n of db.notifications) {
      if (n.recipientId === userId && !n.read) {
        n.read = true;
        changed = true;
      }
    }
    if (changed) saveDb(db);
    res.json({ ok: true });
  });

  // ── Mount Modular Social, Live, DM, Economy, AI & Admin Routes ───────────
  registerSocialRoutes(app);
  registerEconomyAndAdminRoutes(app);

  // ── Strictly Confined Media Streaming Routes ─────────────────────────────
  app.get('/api/media/videos/:filename', (req: Request, res: Response) => {
    const filePath = resolveConfinedFile(VIDEOS_DIR, String(req.params.filename || ''));
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).end();
      return;
    }
    streamRangeFile(req, res, filePath, 'public, max-age=86400');
  });

  app.get('/api/media/stories/:filename', (req: Request, res: Response) => {
    const filePath = resolveConfinedFile(STORIES_DIR, String(req.params.filename || ''));
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).end();
      return;
    }
    streamRangeFile(req, res, filePath, 'public, max-age=3600');
  });

  app.get('/api/media/messages/:filename', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const filename = String(req.params.filename || '');
    const db = loadDb();
    const uid = req.authUser!.id;
    const msg = db.directMessages.find((m) => m.mediaFilename === filename);
    if (!msg) {
      res.status(404).end();
      return;
    }
    const conv = db.conversations.find((c) => c.id === msg.conversationId && c.participantIds.includes(uid));
    if (!conv) {
      res.status(403).end();
      return;
    }
    const filePath = resolveConfinedFile(MESSAGES_DIR, filename);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).end();
      return;
    }
    streamRangeFile(req, res, filePath, 'private, max-age=3600');
  });

  app.get('/api/media/voiceovers/:filename', (req: Request, res: Response) => {
    const filePath = resolveConfinedFile(VOICEOVERS_DIR, String(req.params.filename || ''));
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).end();
      return;
    }
    streamRangeFile(req, res, filePath, 'public, max-age=86400');
  });

  app.get('/api/media/gifts/:filename', (req: Request, res: Response) => {
    const filePath = resolveConfinedFile(GIFTS_DIR, String(req.params.filename || ''));
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).end();
      return;
    }
    streamRangeFile(req, res, filePath, 'public, max-age=604800');
  });

  for (const [route, dir] of [
    ['/api/media/posters/:filename', POSTERS_DIR],
    ['/api/media/avatars/:filename', AVATARS_DIR],
    ['/api/media/covers/:filename', COVERS_DIR],
  ] as const) {
    app.get(route, (req: Request, res: Response) => {
      const filePath = resolveConfinedFile(dir, String(req.params.filename || ''));
      if (!filePath || !fs.existsSync(filePath)) {
        res.status(404).end();
        return;
      }
      res.setHeader('Content-Type', getMimeFromFilename(filePath));
      res.setHeader('Cache-Control', 'public, max-age=604800');
      fs.createReadStream(filePath).pipe(res);
    });
  }

  // ── Global Public SEO: robots.txt, Dynamic sitemap.xml & Share Card Meta ──
  function getPublicBaseUrl(req: Request): string {
    const configured = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
    if (configured) return configured;
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'aratraders.space')
      .split(',')[0]
      .trim();
    return `${proto}://${host}`;
  }

  function escapeHtmlAttr(val: string): string {
    return val
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function escapeXml(val: string): string {
    return val
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function injectDynamicSeoHtml(html: string, req: Request): string {
    const baseUrl = getPublicBaseUrl(req);
    const db = loadDb();
    let title = 'ARATRADERS — Global Short-Video Community & LIVE';
    let description =
      'Create, edit, stream LIVE, and discover real short videos from real creators worldwide on ARATRADERS.';
    let canonical = `${baseUrl}/`;
    let ogType = 'website';
    let ogImage = `${baseUrl}/pwa-512x512.png`;
    let robotsTag = 'index, follow';
    let jsonLd: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'ARATRADERS',
      url: baseUrl,
      applicationCategory: 'SocialNetworkingApplication',
      operatingSystem: 'All',
      description,
    };

    const videoMatch = req.path.match(/^\/v\/(vid_[a-z0-9_]+)$/i);
    const profileMatch = req.path.match(/^\/@([a-z0-9_.]{3,24})$/i);

    if (videoMatch) {
      const video = db.videos.find((v) => v.id === videoMatch[1]);
      const author = video ? db.users.find((u) => u.id === video.authorId && u.status === 'active') : null;
      if (video && author && video.visibility === 'public' && isVideoPublishedNow(video) && !author.privateAccount) {
        const cleanCap = video.caption.trim() || `Short video by @${author.username}`;
        title = `${cleanCap.slice(0, 56)} | ARATRADERS`;
        description = `${cleanCap.slice(0, 130)} — Watch @${author.username} on ARATRADERS.`;
        canonical = `${baseUrl}/v/${encodeURIComponent(video.id)}`;
        ogType = 'video.other';
        if (video.posterFilename) {
          ogImage = `${baseUrl}/api/media/posters/${encodeURIComponent(video.posterFilename)}`;
        }
        const likesCount = db.likes.filter((l) => l.videoId === video.id).length;
        jsonLd = {
          '@context': 'https://schema.org',
          '@type': 'VideoObject',
          name: cleanCap.slice(0, 110),
          description: cleanCap,
          thumbnailUrl: ogImage,
          contentUrl: `${baseUrl}/api/media/videos/${encodeURIComponent(video.videoFilename)}`,
          uploadDate: new Date(video.createdAt).toISOString(),
          duration: video.durationSec > 0 ? `PT${video.durationSec}S` : undefined,
          author: {
            '@type': 'Person',
            name: author.displayName,
            url: `${baseUrl}/@${encodeURIComponent(author.username)}`,
          },
          interactionStatistic: [
            {
              '@type': 'InteractionCounter',
              interactionType: { '@type': 'WatchAction' },
              userInteractionCount: video.viewsCount,
            },
            {
              '@type': 'InteractionCounter',
              interactionType: { '@type': 'LikeAction' },
              userInteractionCount: likesCount,
            },
          ],
        };
      } else {
        robotsTag = 'noindex, nofollow';
      }
    } else if (profileMatch) {
      const handle = profileMatch[1].toLowerCase();
      const user = db.users.find((u) => u.username === handle && u.status === 'active');
      if (user && !user.privateAccount) {
        title = `${user.displayName} (@${user.username}) | ARATRADERS`;
        description = user.bio
          ? `${user.bio.slice(0, 130)} — Follow @${user.username} on ARATRADERS.`
          : `Watch short videos and LIVE streams from ${user.displayName} (@${user.username}) on ARATRADERS.`;
        canonical = `${baseUrl}/@${encodeURIComponent(user.username)}`;
        ogType = 'profile';
        if (user.avatarUrl && user.avatarUrl.startsWith('/')) {
          ogImage = `${baseUrl}${user.avatarUrl}`;
        }
        jsonLd = {
          '@context': 'https://schema.org',
          '@type': 'Person',
          name: user.displayName,
          alternateName: `@${user.username}`,
          url: canonical,
          image: ogImage,
          description: user.bio || undefined,
        };
      } else {
        robotsTag = 'noindex, nofollow';
      }
    }

    const safeJsonLd = JSON.stringify(jsonLd).replace(/</g, '\\u003c');
    const seoBlock = [
      `<meta name="robots" content="${escapeHtmlAttr(robotsTag)}" />`,
      `<link rel="canonical" href="${escapeHtmlAttr(canonical)}" />`,
      `<meta property="og:type" content="${escapeHtmlAttr(ogType)}" />`,
      `<meta property="og:site_name" content="ARATRADERS" />`,
      `<meta property="og:url" content="${escapeHtmlAttr(canonical)}" />`,
      `<meta property="og:image" content="${escapeHtmlAttr(ogImage)}" />`,
      `<meta name="twitter:card" content="summary_large_image" />`,
      `<meta name="twitter:title" content="${escapeHtmlAttr(title)}" />`,
      `<meta name="twitter:description" content="${escapeHtmlAttr(description)}" />`,
      `<meta name="twitter:image" content="${escapeHtmlAttr(ogImage)}" />`,
      `<script type="application/ld+json">${safeJsonLd}</script>`,
    ].join('\n    ');

    return html
      .replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtmlAttr(title)}</title>`)
      .replace(
        /<meta\s+name="description"[^>]*>/i,
        `<meta name="description" content="${escapeHtmlAttr(description)}" />`
      )
      .replace(
        /<meta\s+property="og:title"[^>]*>/i,
        `<meta property="og:title" content="${escapeHtmlAttr(title)}" />`
      )
      .replace(
        /<meta\s+property="og:description"[^>]*>/i,
        `<meta property="og:description" content="${escapeHtmlAttr(description)}" />`
      )
      .replace('</head>', `    ${seoBlock}\n  </head>`);
  }

  app.get('/robots.txt', (req: Request, res: Response) => {
    const baseUrl = getPublicBaseUrl(req);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(
      [
        'User-agent: *',
        'Allow: /',
        'Allow: /v/',
        'Allow: /@',
        'Disallow: /api/',
        'Disallow: /admin',
        `Sitemap: ${baseUrl}/sitemap.xml`,
      ].join('\n')
    );
  });

  app.get('/sitemap.xml', (req: Request, res: Response) => {
    const baseUrl = getPublicBaseUrl(req);
    const db = loadDb();
    const urls: string[] = [
      `<url><loc>${escapeXml(baseUrl + '/')}</loc><changefreq>hourly</changefreq><priority>1.0</priority></url>`,
    ];

    for (const v of db.videos) {
      if (v.visibility !== 'public' || !isVideoPublishedNow(v)) continue;
      const author = db.users.find((u) => u.id === v.authorId && u.status === 'active');
      if (!author || author.privateAccount) continue;
      const lastmod = new Date(v.updatedAt || v.createdAt).toISOString();
      urls.push(
        `<url><loc>${escapeXml(`${baseUrl}/v/${encodeURIComponent(v.id)}`)}</loc><lastmod>${lastmod}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>`
      );
    }

    for (const u of db.users) {
      if (u.status !== 'active' || u.privateAccount) continue;
      const lastmod = new Date(u.createdAt).toISOString();
      urls.push(
        `<url><loc>${escapeXml(`${baseUrl}/@${encodeURIComponent(u.username)}`)}</loc><lastmod>${lastmod}</lastmod><changefreq>daily</changefreq><priority>0.7</priority></url>`
      );
    }

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`
    );
  });

  const httpServer = http.createServer(app);
  realtimeHub.attach(httpServer);

  // ── Vite Dev Middleware / Production Dist Static ─────────────────────────
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: {
          server: httpServer,
          path: '/__vite_hmr',
        },
      },
      appType: 'spa',
    });

    // Dynamic SSR SEO meta for public /v/:id & /@:username pages even in dev mode
    app.get(['/v/:id', '/@:username'], async (req: Request, res: Response, next) => {
      try {
        const rawHtml = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(injectDynamicSeoHtml(transformed, req));
      } catch (e) {
        next(e);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('index.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('manifest.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ ok: false, error: 'API route not found.' });
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        const rawHtml = fs.readFileSync(indexFile, 'utf8');
        res
          .status(200)
          .setHeader('Content-Type', 'text/html; charset=utf-8')
          .setHeader('Cache-Control', 'no-cache, no-store, must-revalidate')
          .send(injectDynamicSeoHtml(rawHtml, req));
      } else {
        res.status(503).send('Production build missing. Run npm run build.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`ARATRADERS Platform + WebSockets listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
