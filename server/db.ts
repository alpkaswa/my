import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import {
  DEFAULT_APPEARANCE,
  DEFAULT_BRANDING,
  DEFAULT_NOTIFICATION_PREFS,
  DEFAULT_READING_PREFS,
} from '../src/shared/moods.ts';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOAD_ROOT = path.resolve(DATA_DIR, 'uploads');
export const UPLOAD_IMAGES_DIR = path.resolve(UPLOAD_ROOT, 'images');
export const UPLOAD_AVATARS_DIR = path.resolve(UPLOAD_ROOT, 'avatars');
export const UPLOAD_AUDIO_DIR = path.resolve(UPLOAD_ROOT, 'audio');
export const UPLOAD_MUSIC_DIR = path.resolve(UPLOAD_ROOT, 'music');
export const UPLOAD_SITE_MUSIC_DIR = path.resolve(UPLOAD_ROOT, 'site_music');
export const UPLOAD_SITE_ASSETS_DIR = path.resolve(UPLOAD_ROOT, 'site_assets');

for (const dir of [
  DATA_DIR,
  UPLOAD_ROOT,
  UPLOAD_IMAGES_DIR,
  UPLOAD_AVATARS_DIR,
  UPLOAD_AUDIO_DIR,
  UPLOAD_MUSIC_DIR,
  UPLOAD_SITE_MUSIC_DIR,
  UPLOAD_SITE_ASSETS_DIR,
]) {
  fs.mkdirSync(dir, { recursive: true });
}

export function resolveSafeFile(baseDir: string, filename: string): string | null {
  if (!filename || typeof filename !== 'string') return null;
  const cleanName = path.basename(filename);
  const resolved = path.resolve(baseDir, cleanName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

const dbPath = path.resolve(DATA_DIR, 'goc-rieng.db');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Base tables (preserving v1 schema)
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    avatar_id TEXT,
    theme TEXT NOT NULL DEFAULT 'light',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

  CREATE TABLE IF NOT EXISTS diary_entries (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    entry_date TEXT NOT NULL,
    moods_json TEXT NOT NULL DEFAULT '[]',
    tags_json TEXT NOT NULL DEFAULT '[]',
    images_json TEXT NOT NULL DEFAULT '[]',
    voice_recording_id TEXT,
    is_private INTEGER NOT NULL DEFAULT 1,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    word_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_entries_user_date ON diary_entries(user_id, entry_date DESC);

  CREATE TABLE IF NOT EXISTS diary_drafts (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    editing_entry_id TEXT,
    title TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL DEFAULT '',
    entry_date TEXT NOT NULL,
    moods_json TEXT NOT NULL DEFAULT '[]',
    tags_json TEXT NOT NULL DEFAULT '[]',
    images_json TEXT NOT NULL DEFAULT '[]',
    is_private INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS voice_recordings (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    transcript TEXT NOT NULL DEFAULT '',
    audio_filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    moods_json TEXT NOT NULL DEFAULT '[]',
    recorded_date TEXT NOT NULL,
    diary_entry_id TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_voice_user_date ON voice_recordings(user_id, recorded_date DESC);

  CREATE TABLE IF NOT EXISTS music_tracks (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    artist TEXT NOT NULL DEFAULT 'Nhạc cá nhân',
    filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL DEFAULT 0,
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_music_user ON music_tracks(user_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS media_files (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    filename TEXT NOT NULL,
    original_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_media_user ON media_files(user_id);
`);

// Safe incremental migrations for v2 features (zero data loss)
function ensureColumn(table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn('users', 'role', "TEXT NOT NULL DEFAULT 'member'");
ensureColumn('users', 'status', "TEXT NOT NULL DEFAULT 'active'");
ensureColumn('users', 'bio', "TEXT NOT NULL DEFAULT ''");
ensureColumn('users', 'reading_prefs_json', `TEXT NOT NULL DEFAULT '${JSON.stringify(DEFAULT_READING_PREFS)}'`);
ensureColumn(
  'users',
  'notification_prefs_json',
  `TEXT NOT NULL DEFAULT '${JSON.stringify(DEFAULT_NOTIFICATION_PREFS)}'`
);

ensureColumn('diary_entries', 'visibility', "TEXT NOT NULL DEFAULT 'private'");
ensureColumn('diary_entries', 'hidden_by_admin', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('diary_entries', 'likes_count', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('diary_entries', 'comments_count', 'INTEGER NOT NULL DEFAULT 0');

ensureColumn('diary_drafts', 'visibility', "TEXT NOT NULL DEFAULT 'public'");
ensureColumn('media_files', 'thumb_filename', 'TEXT');

// New tables for Community, Shared Website Music, Site Appearance & Admin Governance
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_entries_public_feed
    ON diary_entries(visibility, hidden_by_admin, entry_date DESC, created_at DESC);

  CREATE TABLE IF NOT EXISTS entry_likes (
    entry_id TEXT NOT NULL REFERENCES diary_entries(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (entry_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS entry_bookmarks (
    entry_id TEXT NOT NULL REFERENCES diary_entries(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (entry_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS entry_comments (
    id TEXT PRIMARY KEY,
    entry_id TEXT NOT NULL REFERENCES diary_entries(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    is_hidden INTEGER NOT NULL DEFAULT 0,
    likes_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_comments_entry ON entry_comments(entry_id, created_at ASC);

  CREATE TABLE IF NOT EXISTS user_follows (
    follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    following_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (follower_id, following_id)
  );

  CREATE TABLE IF NOT EXISTS content_reports (
    id TEXT PRIMARY KEY,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    resolved_by TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_reports_status ON content_reports(status, created_at DESC);

  CREATE TABLE IF NOT EXISTS site_playlists (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS site_music_tracks (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    artist TEXT NOT NULL DEFAULT 'Không rõ',
    playlist_id TEXT REFERENCES site_playlists(id) ON DELETE SET NULL,
    cover_media_id TEXT,
    filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL DEFAULT 0,
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    is_default INTEGER NOT NULL DEFAULT 0,
    uploaded_by TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_site_music_order ON site_music_tracks(sort_order ASC, created_at DESC);

  CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS admin_logs (
    id TEXT PRIMARY KEY,
    admin_id TEXT NOT NULL,
    action TEXT NOT NULL,
    target_type TEXT,
    target_id TEXT,
    detail TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_admin_logs_time ON admin_logs(created_at DESC);

  CREATE TABLE IF NOT EXISTS comment_likes (
    comment_id TEXT NOT NULL REFERENCES entry_comments(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (comment_id, user_id)
  );

  CREATE INDEX IF NOT EXISTS idx_comment_likes_comment ON comment_likes(comment_id);

  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    entry_id TEXT REFERENCES diary_entries(id) ON DELETE SET NULL,
    comment_id TEXT REFERENCES entry_comments(id) ON DELETE SET NULL,
    post_title TEXT NOT NULL DEFAULT '',
    comment_excerpt TEXT NOT NULL DEFAULT '',
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(recipient_id, is_read);

  CREATE TABLE IF NOT EXISTS notification_cooldowns (
    actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    last_notified_at TEXT NOT NULL,
    PRIMARY KEY (actor_id, recipient_id, type, target_id)
  );

  CREATE TABLE IF NOT EXISTS password_reset_otps (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    otp_hash TEXT NOT NULL,
    otp_salt TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 5,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    reset_token_hash TEXT,
    reset_token_expires_at TEXT,
    reset_completed_at TEXT,
    request_ip TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_pwd_reset_email_time
    ON password_reset_otps(email, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_pwd_reset_token_hash
    ON password_reset_otps(reset_token_hash);

  CREATE TABLE IF NOT EXISTS password_reset_cooldowns (
    email TEXT PRIMARY KEY,
    last_requested_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS password_reset_logs (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    user_id TEXT,
    event_type TEXT NOT NULL,
    ip_address TEXT NOT NULL DEFAULT '',
    detail TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_pwd_reset_logs_time
    ON password_reset_logs(created_at DESC);

  CREATE TABLE IF NOT EXISTS sync_versions (
    scope TEXT PRIMARY KEY,
    version INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_entries_user_vis
    ON diary_entries(user_id, visibility, hidden_by_admin, entry_date DESC);
  CREATE INDEX IF NOT EXISTS idx_entry_likes_user
    ON entry_likes(user_id);
  CREATE INDEX IF NOT EXISTS idx_entry_bookmarks_user
    ON entry_bookmarks(user_id);
  CREATE INDEX IF NOT EXISTS idx_follows_following
    ON user_follows(following_id);
  CREATE INDEX IF NOT EXISTS idx_follows_follower
    ON user_follows(follower_id);
`);

ensureColumn('entry_comments', 'likes_count', 'INTEGER NOT NULL DEFAULT 0');

// Seed default site settings and sync scopes if missing
const nowIso = new Date().toISOString();
db.prepare(
  'INSERT OR IGNORE INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?)'
).run('appearance', JSON.stringify(DEFAULT_APPEARANCE), nowIso);

db.prepare(
  'INSERT OR IGNORE INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?)'
).run('branding', JSON.stringify(DEFAULT_BRANDING), nowIso);

for (const scope of ['community', 'music', 'site', 'profile']) {
  db.prepare(
    'INSERT OR IGNORE INTO sync_versions (scope, version, updated_at) VALUES (?, 1, ?)'
  ).run(scope, nowIso);
}

export function getDirectorySizeBytes(dirPath: string): number {
  let total = 0;
  if (!fs.existsSync(dirPath)) return 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += getDirectorySizeBytes(full);
    } else if (entry.isFile()) {
      try {
        total += fs.statSync(full).size;
      } catch {
        // ignore
      }
    }
  }
  return total;
}
