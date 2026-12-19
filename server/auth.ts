import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { generateId, loadDb, saveDb, type UserRecord, type UserRole } from './storage.ts';

const SESSION_COOKIE_NAME = 'aratraders_sid';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const FALLBACK_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

export const BOOTSTRAP_SUPER_ADMIN_EMAIL = 'dranchief@gmail.com';

function getSessionSecret(): string {
  return String(process.env.SESSION_SECRET || '').trim() || FALLBACK_SESSION_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = String(storedHash || '').split(':');
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
  } catch {
    return false;
  }
}

export function hashSecretCode(code: string): string {
  return crypto.createHmac('sha256', getSessionSecret()).update(code.trim()).digest('hex');
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHmac('sha256', getSessionSecret()).update(rawToken).digest('hex');
}

export function getClientIp(req: Request): string {
  return (
    String(req.headers['x-forwarded-for'] || '')
      .split(',')[0]
      .trim() ||
    req.ip ||
    'unknown'
  );
}

function detectDeviceLabel(userAgent: string): string {
  const ua = userAgent.toLowerCase();
  if (ua.includes('iphone')) return 'iPhone · Safari/Web';
  if (ua.includes('ipad')) return 'iPad · Tablet';
  if (ua.includes('android')) return 'Android · Mobile';
  if (ua.includes('mac os') || ua.includes('macintosh')) return 'macOS · Desktop';
  if (ua.includes('windows')) return 'Windows · Desktop';
  if (ua.includes('linux')) return 'Linux · Desktop';
  return 'Web Browser';
}

export function createUserSession(
  userId: string,
  req?: Request
): { id: string; rawToken: string; expiresAt: number } {
  const db = loadDb();
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(rawToken);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  const id = generateId('ses');
  db.sessions.push({
    id,
    tokenHash,
    userId,
    deviceLabel: detectDeviceLabel(String(req?.headers['user-agent'] || '')),
    ip: req ? getClientIp(req) : 'unknown',
    createdAt: now,
    lastActiveAt: now,
    expiresAt,
  });
  saveDb(db);
  return { id, rawToken, expiresAt };
}

export function revokeUserSession(rawToken: string | null): void {
  if (!rawToken) return;
  const db = loadDb();
  const tokenHash = hashSessionToken(rawToken);
  const before = db.sessions.length;
  db.sessions = db.sessions.filter((s) => s.tokenHash !== tokenHash);
  if (db.sessions.length !== before) {
    saveDb(db);
  }
}

export function revokeSessionById(userId: string, sessionId: string): boolean {
  const db = loadDb();
  const before = db.sessions.length;
  db.sessions = db.sessions.filter((s) => !(s.userId === userId && s.id === sessionId));
  if (db.sessions.length !== before) {
    saveDb(db);
    return true;
  }
  return false;
}

export function revokeAllUserSessions(userId: string, keepToken?: string | null): void {
  const db = loadDb();
  const keepHash = keepToken ? hashSessionToken(keepToken) : null;
  db.sessions = db.sessions.filter((s) => s.userId !== userId || (keepHash && s.tokenHash === keepHash));
  saveDb(db);
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export function extractSessionToken(req: Request): { token: string | null; viaCookie: boolean } {
  const authHeader = String(req.headers.authorization || '').trim();
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return { token: bearer, viaCookie: false };
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) return { token: cookieToken, viaCookie: true };
  return { token: null, viaCookie: false };
}

export function resolveUserByRawToken(rawToken: string | null): UserRecord | null {
  if (!rawToken) return null;
  const db = loadDb();
  const tokenHash = hashSessionToken(rawToken);
  const now = Date.now();
  const session = db.sessions.find((s) => s.tokenHash === tokenHash && s.expiresAt > now);
  if (!session) return null;
  const user = db.users.find((u) => u.id === session.userId);
  if (!user || user.status !== 'active') return null;
  return user;
}

export function setSessionCookie(req: Request, res: Response, rawToken: string): void {
  const isHttps =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '')
      .toLowerCase()
      .includes('https');
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    `Max-Age=${maxAgeSec}`,
    'HttpOnly',
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) {
    attrs.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isHttps =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '')
      .toLowerCase()
      .includes('https');
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) {
    attrs.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

// ── Real Firebase ID Token Cryptographic Verification (RS256 via Google Certs) ─
let firebaseProjectIdCache: string | null = null;
let googleCertsCache: { certs: Record<string, string>; expiresAt: number } | null = null;

function getConfiguredFirebaseProjectId(): string | null {
  if (firebaseProjectIdCache) return firebaseProjectIdCache;
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
      if (parsed.projectId) {
        firebaseProjectIdCache = parsed.projectId;
        return firebaseProjectIdCache;
      }
    }
  } catch {
    // ignore
  }
  return process.env.FIREBASE_PROJECT_ID || null;
}

async function fetchGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (googleCertsCache && googleCertsCache.expiresAt > now) {
    return googleCertsCache.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Unable to fetch Firebase verification certificates.');
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cc = resp.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cc);
  const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600_000;
  googleCertsCache = { certs, expiresAt: now + Math.min(ttlMs, 3600_000) };
  return certs;
}

export interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
}

export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseToken> {
  const projectId = getConfiguredFirebaseProjectId();
  if (!projectId) {
    throw new Error('Firebase project configuration is missing on the server.');
  }
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported Firebase token signing algorithm.');
  }
  const certs = await fetchGooglePublicCerts();
  const cert = certs[header.kid];
  if (!cert) {
    throw new Error('Unknown Firebase token signing key.');
  }
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigBuf = Buffer.from(sigB64, 'base64url');
  if (!verifier.verify(cert, sigBuf)) {
    throw new Error('Invalid Firebase ID token signature.');
  }

  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
    picture?: string;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) {
    throw new Error('Firebase token audience mismatch.');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Firebase token issuer mismatch.');
  }
  if (!payload.sub || !payload.exp || payload.exp <= nowSec) {
    throw new Error('Firebase token is expired or invalid.');
  }
  if (!payload.email) {
    throw new Error('Google account email is required.');
  }

  return {
    uid: payload.sub,
    email: payload.email.toLowerCase(),
    emailVerified: Boolean(payload.email_verified),
    name: payload.name,
    picture: payload.picture,
  };
}

export interface AuthenticatedRequest extends Request {
  authUser?: UserRecord | null;
  authToken?: string | null;
  authSessionId?: string | null;
  authViaCookie?: boolean;
}

export function attachAuthUser(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  const { token, viaCookie } = extractSessionToken(req);
  req.authToken = token;
  req.authViaCookie = viaCookie;
  req.authUser = null;
  req.authSessionId = null;
  if (!token) {
    next();
    return;
  }
  const db = loadDb();
  const tokenHash = hashSessionToken(token);
  const now = Date.now();
  const session = db.sessions.find((s) => s.tokenHash === tokenHash && s.expiresAt > now);
  if (session) {
    session.lastActiveAt = now;
    req.authSessionId = session.id;
    const found = db.users.find((u) => u.id === session.userId) || null;
    req.authUser = found;
  }
  next();
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ ok: false, error: 'Please sign in to continue.' });
    return;
  }
  if (req.authUser.status === 'suspended' || req.authUser.status === 'banned') {
    res.status(403).json({
      ok: false,
      error: `Account is currently ${req.authUser.status}. Contact support for assistance.`,
    });
    return;
  }
  if (req.authUser.status === 'deleted') {
    res.status(403).json({
      ok: false,
      error: 'Account is deactivated. Use account recovery to restore access.',
    });
    return;
  }

  // CSRF guard on cookie-authenticated mutations
  if (req.authViaCookie && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
    const requestedWith = String(req.headers['x-requested-with'] || '');
    const origin = String(req.headers.origin || '');
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
    let originMatches = false;
    if (origin && host) {
      try {
        originMatches = new URL(origin).host === host;
      } catch {
        originMatches = false;
      }
    }
    if (requestedWith !== 'XMLHttpRequest' && !originMatches) {
      res.status(403).json({ ok: false, error: 'Forbidden cross-site mutation request.' });
      return;
    }
  }
  next();
}

export function requireRole(allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    requireAuth(req, res, () => {
      if (!req.authUser || !allowedRoles.includes(req.authUser.role)) {
        res.status(403).json({ ok: false, error: 'Insufficient role permissions for this action.' });
        return;
      }
      next();
    });
  };
}

const rateBuckets = new Map<string, number[]>();

export function rateLimitMiddleware(bucketName: string, maxPerMinute: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = getClientIp(req);
    const key = `${bucketName}:${ip}`;
    const now = Date.now();
    const recent = (rateBuckets.get(key) || []).filter((ts) => now - ts < 60_000);
    if (recent.length >= maxPerMinute) {
      res.status(429).json({
        ok: false,
        error: 'Too many requests. Please wait a few seconds and try again.',
      });
      return;
    }
    recent.push(now);
    rateBuckets.set(key, recent);
    if (rateBuckets.size > 2000) {
      const oldestKey = rateBuckets.keys().next().value;
      if (oldestKey) rateBuckets.delete(oldestKey);
    }
    next();
  };
}
