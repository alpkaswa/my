import fs from 'fs';
import crypto from 'crypto';
import type { Request, Response } from 'express';
import { db, resolveSafeFile } from './db.ts';
import {
  DEFAULT_APPEARANCE,
  DEFAULT_BRANDING,
  MOOD_LIST,
  type DiaryEntry,
  type MediaAttachment,
  type MoodId,
  type PostVisibility,
  type SiteAppearanceConfig,
  type SiteBrandingConfig,
  type SiteMusicTrack,
  type VoiceRecording,
} from '../src/shared/moods.ts';

export const VALID_MOOD_IDS = new Set<string>(MOOD_LIST.map((m) => m.id));

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function sanitizeMoods(input: unknown): MoodId[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<MoodId>();
  for (const item of input) {
    if (typeof item === 'string' && VALID_MOOD_IDS.has(item)) {
      seen.add(item as MoodId);
    }
  }
  return Array.from(seen);
}

export function sanitizeTags(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  for (const item of input) {
    if (typeof item === 'string') {
      const cleaned = item.trim().slice(0, 32);
      if (cleaned) seen.add(cleaned);
    }
  }
  return Array.from(seen).slice(0, 15);
}

export function sanitizeImages(input: unknown, userId: string): MediaAttachment[] {
  if (!Array.isArray(input)) return [];
  const valid: MediaAttachment[] = [];
  const checkStmt = db.prepare(
    'SELECT id, original_name, mime_type FROM media_files WHERE id = ? AND user_id = ? AND kind = ?'
  );
  for (const item of input) {
    const id =
      typeof item === 'string'
        ? item
        : item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string'
          ? (item as { id: string }).id
          : null;
    if (!id) continue;
    const row = checkStmt.get(id, userId, 'image') as
      | { id: string; original_name: string; mime_type: string }
      | undefined;
    if (row) {
      valid.push({
        id: row.id,
        originalName: row.original_name,
        mimeType: row.mime_type,
      });
    }
  }
  return valid.slice(0, 10);
}

export function sanitizeVisibility(input: unknown, fallback: PostVisibility = 'public'): PostVisibility {
  if (input === 'public' || input === 'private' || input === 'draft') return input;
  return fallback;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function computeLocalToday(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidDateString(val: unknown): val is string {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val);
}

export interface DbEntryRow {
  id: string;
  user_id: string;
  title: string;
  content: string;
  entry_date: string;
  moods_json: string;
  tags_json: string;
  images_json: string;
  voice_recording_id: string | null;
  visibility: string;
  is_private: number;
  is_favorite: number;
  hidden_by_admin: number;
  likes_count: number;
  comments_count: number;
  word_count: number;
  created_at: string;
  updated_at: string;
}

export function mapEntryRow(row: DbEntryRow): DiaryEntry {
  const visibility: PostVisibility =
    row.visibility === 'public' || row.visibility === 'draft' || row.visibility === 'private'
      ? row.visibility
      : row.is_private === 1
        ? 'private'
        : 'public';
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    content: row.content,
    entryDate: row.entry_date,
    moods: safeJsonParse<MoodId[]>(row.moods_json, []),
    tags: safeJsonParse<string[]>(row.tags_json, []),
    images: safeJsonParse<MediaAttachment[]>(row.images_json, []),
    voiceRecordingId: row.voice_recording_id,
    visibility,
    isPrivate: visibility !== 'public',
    isFavorite: row.is_favorite === 1,
    hiddenByAdmin: row.hidden_by_admin === 1,
    likesCount: row.likes_count || 0,
    commentsCount: row.comments_count || 0,
    wordCount: row.word_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface DbVoiceRow {
  id: string;
  user_id: string;
  title: string;
  transcript: string;
  audio_filename: string;
  mime_type: string;
  duration_seconds: number;
  moods_json: string;
  recorded_date: string;
  diary_entry_id: string | null;
  created_at: string;
}

export function mapVoiceRow(row: DbVoiceRow): VoiceRecording {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    transcript: row.transcript,
    mimeType: row.mime_type,
    durationSeconds: row.duration_seconds,
    moods: safeJsonParse<MoodId[]>(row.moods_json, []),
    recordedDate: row.recorded_date,
    diaryEntryId: row.diary_entry_id,
    createdAt: row.created_at,
  };
}

export interface DbSiteMusicRow {
  id: string;
  title: string;
  artist: string;
  playlist_id: string | null;
  cover_media_id: string | null;
  filename: string;
  mime_type: string;
  size_bytes: number;
  duration_seconds: number;
  sort_order: number;
  is_enabled: number;
  is_default: number;
  created_at: string;
}

export function mapSiteMusicRow(row: DbSiteMusicRow): SiteMusicTrack {
  return {
    id: row.id,
    title: row.title,
    artist: row.artist,
    playlistId: row.playlist_id,
    coverMediaId: row.cover_media_id,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    durationSeconds: row.duration_seconds,
    sortOrder: row.sort_order,
    isEnabled: row.is_enabled === 1,
    isDefault: row.is_default === 1,
    createdAt: row.created_at,
  };
}

export function getSiteSettings(): {
  appearance: SiteAppearanceConfig;
  branding: SiteBrandingConfig;
} {
  const appRow = db
    .prepare('SELECT value_json FROM site_settings WHERE key = ?')
    .get('appearance') as { value_json: string } | undefined;
  const brandRow = db
    .prepare('SELECT value_json FROM site_settings WHERE key = ?')
    .get('branding') as { value_json: string } | undefined;

  return {
    appearance: {
      ...DEFAULT_APPEARANCE,
      ...safeJsonParse<Partial<SiteAppearanceConfig>>(appRow?.value_json, {}),
    },
    branding: {
      ...DEFAULT_BRANDING,
      ...safeJsonParse<Partial<SiteBrandingConfig>>(brandRow?.value_json, {}),
    },
  };
}

export function logAdminAction(
  adminId: string,
  action: string,
  targetType: string | null,
  targetId: string | null,
  detail: string
): void {
  db.prepare(
    'INSERT INTO admin_logs (id, admin_id, action, target_type, target_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(crypto.randomUUID(), adminId, action, targetType, targetId, detail, new Date().toISOString());
}

export function unlinkSafe(baseDir: string, filename: string | null | undefined): void {
  if (!filename) return;
  const fullPath = resolveSafeFile(baseDir, filename);
  if (fullPath && fs.existsSync(fullPath)) {
    try {
      fs.unlinkSync(fullPath);
    } catch {
      // Ignore
    }
  }
}

export function hasValidImageMagicBytes(filePath: string, mimeType: string): boolean {
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, buf, 0, 12, 0);
    if (bytesRead < 3) return false;

    if (mimeType === 'image/jpeg') {
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    }
    if (mimeType === 'image/png') {
      return (
        bytesRead >= 8 &&
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47 &&
        buf[4] === 0x0d &&
        buf[5] === 0x0a &&
        buf[6] === 0x1a &&
        buf[7] === 0x0a
      );
    }
    if (mimeType === 'image/webp') {
      return (
        bytesRead >= 12 &&
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    }
    if (mimeType === 'image/gif') {
      const hdr = buf.subarray(0, 6).toString('ascii');
      return bytesRead >= 6 && (hdr === 'GIF87a' || hdr === 'GIF89a');
    }
    return false;
  } catch {
    return false;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore
      }
    }
  }
}

export function streamMediaFileWithRange(
  req: Request,
  res: Response,
  filePath: string,
  mimeType: string
): void {
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Không tìm thấy tệp âm thanh.' });
    return;
  }
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'private, no-cache, must-revalidate');

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    if (Number.isNaN(start) || start < 0 || start >= fileSize || end >= fileSize || end < start) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    const chunkSize = end - start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', chunkSize);
    res.setHeader('Content-Type', mimeType);
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.status(200);
    res.setHeader('Content-Length', fileSize);
    res.setHeader('Content-Type', mimeType);
    fs.createReadStream(filePath).pipe(res);
  }
}
