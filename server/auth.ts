import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { db } from './db.ts';
import {
  DEFAULT_NOTIFICATION_PREFS,
  DEFAULT_READING_PREFS,
  type NotificationPreferences,
  type ReadingPreferences,
  type UserProfile,
} from '../src/shared/moods.ts';

export const SESSION_COOKIE_NAME = 'gocrieng_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createSession(userId: string): { token: string; expiresAt: string } {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();

  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, userId, expiresAt, now.toISOString());

  return { token, expiresAt };
}

export function deleteSessionByToken(token: string): void {
  const tokenHash = hashToken(token);
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

export function deleteAllUserSessions(userId: string): number {
  const result = db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  return result.changes;
}

export function hashOtpCode(email: string, otp: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const normalized = `${email.trim().toLowerCase()}:${otp.trim()}`;
  const hash = crypto.scryptSync(normalized, salt, 32).toString('hex');
  return { salt, hash };
}

export function verifyOtpCode(
  email: string,
  otp: string,
  salt: string,
  storedHashHex: string
): boolean {
  if (!salt || !storedHashHex) return false;
  try {
    const normalized = `${email.trim().toLowerCase()}:${otp.trim()}`;
    const derived = crypto.scryptSync(normalized, salt, 32);
    const expected = Buffer.from(storedHashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function isHttpsRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') {
    return true;
  }
  return req.secure === true;
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=None; Partitioned`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; SameSite=Lax`
    );
  }
}

export function clearSessionCookie(req: Request, res: Response): void {
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`
    );
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function extractTokenFromRequest(req: Request): {
  token: string | null;
  viaCookie: boolean;
} {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice('Bearer '.length).trim();
    if (bearer) return { token: bearer, viaCookie: false };
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) return { token: cookieToken, viaCookie: true };
  return { token: null, viaCookie: false };
}

export interface AuthenticatedRequest extends Request {
  user?: UserProfile;
  authToken?: string;
}

export interface DbUserRow {
  id: string;
  email: string;
  display_name: string;
  avatar_id: string | null;
  bio: string;
  role: string;
  status: string;
  theme: string;
  reading_prefs_json: string;
  notification_prefs_json?: string;
  created_at: string;
}

export function parseNotificationPrefs(
  raw: string | null | undefined
): NotificationPreferences {
  if (!raw) return { ...DEFAULT_NOTIFICATION_PREFS };
  try {
    const obj = JSON.parse(raw) as Partial<NotificationPreferences>;
    return {
      inAppEnabled:
        typeof obj.inAppEnabled === 'boolean'
          ? obj.inAppEnabled
          : DEFAULT_NOTIFICATION_PREFS.inAppEnabled,
      postLikes:
        typeof obj.postLikes === 'boolean' ? obj.postLikes : DEFAULT_NOTIFICATION_PREFS.postLikes,
      commentLikes:
        typeof obj.commentLikes === 'boolean'
          ? obj.commentLikes
          : DEFAULT_NOTIFICATION_PREFS.commentLikes,
      postBookmarks:
        typeof obj.postBookmarks === 'boolean'
          ? obj.postBookmarks
          : DEFAULT_NOTIFICATION_PREFS.postBookmarks,
      soundEnabled:
        typeof obj.soundEnabled === 'boolean'
          ? obj.soundEnabled
          : DEFAULT_NOTIFICATION_PREFS.soundEnabled,
    };
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFS };
  }
}

export function parseReadingPrefs(raw: string | null | undefined): ReadingPreferences {
  if (!raw) return { ...DEFAULT_READING_PREFS };
  try {
    const obj = JSON.parse(raw) as Partial<ReadingPreferences>;
    return {
      fontFamily:
        obj.fontFamily === 'lora' ||
        obj.fontFamily === 'playfair' ||
        obj.fontFamily === 'jakarta' ||
        obj.fontFamily === 'be-vietnam'
          ? obj.fontFamily
          : DEFAULT_READING_PREFS.fontFamily,
      fontSize:
        typeof obj.fontSize === 'number' && obj.fontSize >= 14 && obj.fontSize <= 22
          ? obj.fontSize
          : DEFAULT_READING_PREFS.fontSize,
      lineHeight:
        typeof obj.lineHeight === 'number' && obj.lineHeight >= 1.4 && obj.lineHeight <= 2.2
          ? obj.lineHeight
          : DEFAULT_READING_PREFS.lineHeight,
      maxWidth:
        obj.maxWidth === 'narrow' || obj.maxWidth === 'wide' || obj.maxWidth === 'medium'
          ? obj.maxWidth
          : DEFAULT_READING_PREFS.maxWidth,
      readableMode: Boolean(obj.readableMode),
    };
  } catch {
    return { ...DEFAULT_READING_PREFS };
  }
}

export function mapUserRow(row: DbUserRow): UserProfile {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    avatarId: row.avatar_id,
    bio: row.bio || '',
    role: row.role === 'admin' ? 'admin' : 'member',
    status: row.status === 'locked' ? 'locked' : 'active',
    theme: row.theme === 'dark' ? 'dark' : 'light',
    readingPrefs: parseReadingPrefs(row.reading_prefs_json),
    notificationPrefs: parseNotificationPrefs(row.notification_prefs_json),
    createdAt: row.created_at,
  };
}

function isOriginAllowedForMutation(req: Request): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') return true;
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '')
    .toString()
    .split(',')[0]
    .trim();
  if (!origin || !host) return false;
  try {
    const parsed = new URL(origin);
    return parsed.host === host;
  } catch {
    return false;
  }
}

function resolveSessionUser(req: Request): {
  user?: UserProfile;
  token?: string;
  viaCookie: boolean;
  errorStatus?: number;
  errorMessage?: string;
} {
  const { token, viaCookie } = extractTokenFromRequest(req);
  if (!token) {
    return { viaCookie, errorStatus: 401, errorMessage: 'Vui lòng đăng nhập để tiếp tục.' };
  }

  if (viaCookie && !isOriginAllowedForMutation(req)) {
    return { viaCookie, errorStatus: 403, errorMessage: 'Yêu cầu không hợp lệ.' };
  }

  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.display_name, u.avatar_id, u.bio, u.role, u.status, u.theme, u.reading_prefs_json, u.notification_prefs_json, u.created_at, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as (DbUserRow & { expires_at: string }) | undefined;

  if (!row) {
    return {
      viaCookie,
      errorStatus: 401,
      errorMessage: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
    };
  }

  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return {
      viaCookie,
      errorStatus: 401,
      errorMessage: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
    };
  }

  if (row.status === 'locked') {
    return {
      viaCookie,
      errorStatus: 403,
      errorMessage: 'Tài khoản của bạn đã bị tạm khóa bởi quản trị viên.',
    };
  }

  return { user: mapUserRow(row), token, viaCookie };
}

export function verifySessionTokenForWs(token: string | null | undefined): UserProfile | null {
  if (!token || typeof token !== 'string') return null;
  const tokenHash = hashToken(token.trim());
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.display_name, u.avatar_id, u.bio, u.role, u.status, u.theme, u.reading_prefs_json, u.notification_prefs_json, u.created_at, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as (DbUserRow & { expires_at: string }) | undefined;
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  if (row.status === 'locked') return null;
  return mapUserRow(row);
}

export function extractCookieSessionToken(cookieHeader: string | undefined): string | null {
  const cookies = parseCookies(cookieHeader);
  return cookies[SESSION_COOKIE_NAME] || null;
}

export function optionalAuth(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): void {
  const result = resolveSessionUser(req);
  if (result.user) {
    req.user = result.user;
    req.authToken = result.token;
  }
  next();
}

export function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const result = resolveSessionUser(req);
  if (!result.user) {
    res.status(result.errorStatus || 401).json({
      error: result.errorMessage || 'Vui lòng đăng nhập để tiếp tục.',
    });
    return;
  }
  req.user = result.user;
  req.authToken = result.token;
  next();
}

export function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    res.status(401).json({ error: 'Vui lòng đăng nhập.' });
    return;
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({ error: 'Bạn không có quyền truy cập khu vực Quản trị viên.' });
    return;
  }
  next();
}

// Sliding-window anti-spam rate limiter
const rateBuckets = new Map<string, number[]>();

export function checkRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowMs: number
): boolean {
  const now = Date.now();
  const prev = rateBuckets.get(bucketKey) || [];
  const active = prev.filter((ts) => now - ts < windowMs);
  if (active.length >= maxRequests) {
    rateBuckets.set(bucketKey, active);
    return false;
  }
  active.push(now);
  rateBuckets.set(bucketKey, active);
  return true;
}
