import crypto from 'crypto';
import type { Server as HttpServer, IncomingMessage } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { db } from './db.ts';
import {
  extractCookieSessionToken,
  parseNotificationPrefs,
  verifySessionTokenForWs,
} from './auth.ts';
import type { AppNotification, NotificationType } from '../src/shared/moods.ts';

const COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes anti-spam cooldown for repeat toggle

interface DbNotificationRow {
  id: string;
  recipient_id: string;
  actor_id: string;
  type: string;
  entry_id: string | null;
  comment_id: string | null;
  post_title: string;
  comment_excerpt: string;
  is_read: number;
  created_at: string;
  actor_display_name: string;
  actor_avatar_id: string | null;
}

function mapNotificationRow(row: DbNotificationRow): AppNotification {
  const safeType: NotificationType =
    row.type === 'comment_like' || row.type === 'post_bookmark' ? row.type : 'post_like';
  return {
    id: row.id,
    recipientId: row.recipient_id,
    actorId: row.actor_id,
    type: safeType,
    entryId: row.entry_id,
    commentId: row.comment_id,
    postTitle: row.post_title || '',
    commentExcerpt: row.comment_excerpt || '',
    isRead: row.is_read === 1,
    createdAt: row.created_at,
    actor: {
      id: row.actor_id,
      displayName: row.actor_display_name,
      avatarId: row.actor_avatar_id,
    },
  };
}

// Connected WebSocket clients per authenticated userId
const userSockets = new Map<string, Set<WebSocket>>();
// All connected WebSocket clients (guests + members + admins) for shared data sync
const allSockets = new Set<WebSocket>();

function addUserSocket(userId: string, ws: WebSocket): void {
  let set = userSockets.get(userId);
  if (!set) {
    set = new Set();
    userSockets.set(userId, set);
  }
  set.add(ws);
}

function removeUserSocket(userId: string, ws: WebSocket): void {
  const set = userSockets.get(userId);
  if (!set) return;
  set.delete(ws);
  if (set.size === 0) {
    userSockets.delete(userId);
  }
}

export function pushToUser(userId: string, payload: Record<string, unknown>): void {
  const set = userSockets.get(userId);
  if (!set || set.size === 0) return;
  const serialized = JSON.stringify(payload);
  for (const ws of set) {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(serialized);
      } catch {
        // Ignore closed socket errors
      }
    }
  }
}

export type PublicSyncEvent =
  | {
      type: 'community:changed';
      action: 'created' | 'updated' | 'deleted' | 'comment_added' | 'comment_deleted' | 'reaction';
      postId?: string;
      commentId?: string;
      authorId?: string;
    }
  | {
      type: 'music:changed';
      action: 'uploaded' | 'updated' | 'deleted' | 'reordered' | 'playlist_changed';
      trackId?: string;
    }
  | {
      type: 'site:changed';
      scope: 'appearance' | 'branding' | 'all';
    }
  | {
      type: 'profile:changed';
      userId: string;
    };

export type SyncScope = 'community' | 'music' | 'site' | 'profile';

export interface SyncVersionsPayload {
  community: number;
  music: number;
  site: number;
  profile: number;
}

function scopeForEventType(type: PublicSyncEvent['type']): SyncScope {
  if (type === 'music:changed') return 'music';
  if (type === 'site:changed') return 'site';
  if (type === 'profile:changed') return 'profile';
  return 'community';
}

export function bumpSyncVersion(scope: SyncScope): number {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO sync_versions (scope, version, updated_at)
     VALUES (?, 2, ?)
     ON CONFLICT(scope) DO UPDATE SET
       version = sync_versions.version + 1,
       updated_at = excluded.updated_at`
  ).run(scope, now);
  const row = db
    .prepare('SELECT version FROM sync_versions WHERE scope = ?')
    .get(scope) as { version: number } | undefined;
  return row?.version ?? 1;
}

export function getSyncVersions(): SyncVersionsPayload {
  const rows = db
    .prepare('SELECT scope, version FROM sync_versions')
    .all() as { scope: string; version: number }[];
  const out: SyncVersionsPayload = { community: 1, music: 1, site: 1, profile: 1 };
  for (const r of rows) {
    if (r.scope === 'community' || r.scope === 'music' || r.scope === 'site' || r.scope === 'profile') {
      out[r.scope] = Number(r.version) || 1;
    }
  }
  return out;
}

export function broadcastPublicEvent(payload: PublicSyncEvent): void {
  const version = bumpSyncVersion(scopeForEventType(payload.type));
  if (allSockets.size === 0) return;
  const serialized = JSON.stringify({
    ...payload,
    version,
    ts: Date.now(),
  });
  for (const ws of allSockets) {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(serialized);
      } catch {
        // Ignore closed socket errors
      }
    }
  }
}

export function getUnreadNotificationCount(userId: string): number {
  const row = db
    .prepare('SELECT COUNT(*) as c FROM notifications WHERE recipient_id = ? AND is_read = 0')
    .get(userId) as { c: number } | undefined;
  return row?.c ?? 0;
}

export function listUserNotifications(
  userId: string,
  options: { type?: string; limit?: number; offset?: number } = {}
): { notifications: AppNotification[]; unreadCount: number; total: number } {
  const limit = Math.min(50, Math.max(1, options.limit ?? 30));
  const offset = Math.max(0, options.offset ?? 0);
  const validType =
    options.type === 'post_like' ||
    options.type === 'comment_like' ||
    options.type === 'post_bookmark'
      ? options.type
      : null;

  const whereClause = validType
    ? 'n.recipient_id = ? AND n.type = ?'
    : 'n.recipient_id = ?';
  const params = validType ? [userId, validType] : [userId];

  const rows = db
    .prepare(
      `SELECT n.id, n.recipient_id, n.actor_id, n.type, n.entry_id, n.comment_id,
              n.post_title, n.comment_excerpt, n.is_read, n.created_at,
              u.display_name AS actor_display_name, u.avatar_id AS actor_avatar_id
       FROM notifications n
       JOIN users u ON u.id = n.actor_id
       WHERE ${whereClause}
       ORDER BY n.created_at DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset) as DbNotificationRow[];

  const totalRow = db
    .prepare(`SELECT COUNT(*) as c FROM notifications n WHERE ${whereClause}`)
    .get(...params) as { c: number };

  return {
    notifications: rows.map(mapNotificationRow),
    unreadCount: getUnreadNotificationCount(userId),
    total: totalRow.c,
  };
}

export function createInteractionNotification(input: {
  recipientId: string;
  actorId: string;
  type: NotificationType;
  entryId: string;
  commentId?: string | null;
  postTitle: string;
  commentExcerpt?: string;
}): AppNotification | null {
  const { recipientId, actorId, type, entryId, commentId = null, postTitle, commentExcerpt = '' } = input;

  // Never notify self
  if (!recipientId || !actorId || recipientId === actorId) {
    return null;
  }

  // Verify recipient exists and is active
  const recipientRow = db
    .prepare("SELECT id, status, notification_prefs_json FROM users WHERE id = ? AND status = 'active'")
    .get(recipientId) as
    | { id: string; status: string; notification_prefs_json: string | null }
    | undefined;
  if (!recipientRow) {
    return null;
  }

  // Respect recipient's personal notification settings
  const prefs = parseNotificationPrefs(recipientRow.notification_prefs_json);
  if (!prefs.inAppEnabled) return null;
  if (type === 'post_like' && !prefs.postLikes) return null;
  if (type === 'comment_like' && !prefs.commentLikes) return null;
  if (type === 'post_bookmark' && !prefs.postBookmarks) return null;

  // Verify actor exists and is active
  const actorRow = db
    .prepare("SELECT id, display_name, avatar_id FROM users WHERE id = ? AND status = 'active'")
    .get(actorId) as { id: string; display_name: string; avatar_id: string | null } | undefined;
  if (!actorRow) {
    return null;
  }

  // Rule: At most 1 active notification for the same interaction
  const existing = db
    .prepare(
      `SELECT id FROM notifications
       WHERE recipient_id = ? AND actor_id = ? AND type = ?
         AND COALESCE(entry_id, '') = ? AND COALESCE(comment_id, '') = ?`
    )
    .get(recipientId, actorId, type, entryId, commentId || '') as { id: string } | undefined;
  if (existing) {
    return null;
  }

  // Rule: Anti-spam cooldown if user unlikes/unbookmarks and re-triggers repeatedly
  const targetId = type === 'comment_like' && commentId ? commentId : entryId;
  const cooldownRow = db
    .prepare(
      `SELECT last_notified_at FROM notification_cooldowns
       WHERE actor_id = ? AND recipient_id = ? AND type = ? AND target_id = ?`
    )
    .get(actorId, recipientId, type, targetId) as { last_notified_at: string } | undefined;

  if (cooldownRow) {
    const elapsed = Date.now() - Date.parse(cooldownRow.last_notified_at);
    if (!Number.isNaN(elapsed) && elapsed < COOLDOWN_MS) {
      return null;
    }
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const cleanPostTitle = postTitle.trim().slice(0, 120);
  const cleanExcerpt = commentExcerpt.trim().slice(0, 140);

  db.prepare(
    `INSERT INTO notifications
      (id, recipient_id, actor_id, type, entry_id, comment_id, post_title, comment_excerpt, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(id, recipientId, actorId, type, entryId, commentId, cleanPostTitle, cleanExcerpt, now);

  db.prepare(
    `INSERT OR REPLACE INTO notification_cooldowns
      (actor_id, recipient_id, type, target_id, last_notified_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(actorId, recipientId, type, targetId, now);

  const notification: AppNotification = {
    id,
    recipientId,
    actorId,
    type,
    entryId,
    commentId,
    postTitle: cleanPostTitle,
    commentExcerpt: cleanExcerpt,
    isRead: false,
    createdAt: now,
    actor: {
      id: actorRow.id,
      displayName: actorRow.display_name,
      avatarId: actorRow.avatar_id,
    },
  };

  const unreadCount = getUnreadNotificationCount(recipientId);
  pushToUser(recipientId, {
    type: 'notification:new',
    notification,
    unreadCount,
  });

  return notification;
}

export function revokeInteractionNotification(input: {
  recipientId: string;
  actorId: string;
  type: NotificationType;
  entryId: string;
  commentId?: string | null;
}): void {
  const { recipientId, actorId, type, entryId, commentId = null } = input;
  if (!recipientId || !actorId || recipientId === actorId) return;

  const rows = db
    .prepare(
      `SELECT id FROM notifications
       WHERE recipient_id = ? AND actor_id = ? AND type = ?
         AND COALESCE(entry_id, '') = ? AND COALESCE(comment_id, '') = ?`
    )
    .all(recipientId, actorId, type, entryId, commentId || '') as { id: string }[];

  if (rows.length === 0) return;

  for (const r of rows) {
    db.prepare('DELETE FROM notifications WHERE id = ? AND recipient_id = ?').run(r.id, recipientId);
  }
  const unreadCount = getUnreadNotificationCount(recipientId);
  for (const r of rows) {
    pushToUser(recipientId, {
      type: 'notification:deleted',
      id: r.id,
      unreadCount,
    });
  }
}

export function attachNotificationWebSocketServer(httpServer: HttpServer): void {
  const wss = new WebSocketServer({ noServer: true });

  const heartbeatInterval = setInterval(() => {
    for (const client of wss.clients) {
      const ext = client as WebSocket & { isAlive?: boolean };
      if (ext.isAlive === false) {
        ext.terminate();
        continue;
      }
      ext.isAlive = false;
      try {
        ext.ping();
      } catch {
        // ignore
      }
    }
  }, 30000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  httpServer.on('upgrade', (req: IncomingMessage, socket, head) => {
    let pathname = '';
    try {
      const parsed = new URL(req.url || '/', 'http://localhost');
      pathname = parsed.pathname;
    } catch {
      return;
    }

    if (pathname !== '/ws/notifications') {
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const ext = ws as WebSocket & { isAlive?: boolean; userId?: string };
    ext.isAlive = true;
    allSockets.add(ws);

    ws.on('pong', () => {
      ext.isAlive = true;
    });

    const bindUser = (userId: string) => {
      if (ext.userId === userId) return;
      if (ext.userId) {
        removeUserSocket(ext.userId, ws);
      }
      ext.userId = userId;
      addUserSocket(userId, ws);
      try {
        ws.send(
          JSON.stringify({
            type: 'notification:connected',
            unreadCount: getUnreadNotificationCount(userId),
          })
        );
      } catch {
        // ignore
      }
    };

    const unbindUser = () => {
      if (ext.userId) {
        removeUserSocket(ext.userId, ws);
        ext.userId = undefined;
      }
    };

    // Attempt cookie auth immediately on upgrade
    const cookieToken = extractCookieSessionToken(req.headers.cookie);
    let authenticated = false;
    if (cookieToken) {
      const user = verifySessionTokenForWs(cookieToken);
      if (user) {
        bindUser(user.id);
        authenticated = true;
      }
    }
    if (!authenticated) {
      try {
        ws.send(JSON.stringify({ type: 'sync:connected' }));
      } catch {
        // ignore
      }
    }

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; token?: string };
        if (msg?.type === 'auth' && typeof msg.token === 'string') {
          const user = verifySessionTokenForWs(msg.token);
          if (user) {
            bindUser(user.id);
          } else {
            ws.send(JSON.stringify({ type: 'notification:auth_error' }));
          }
        } else if (msg?.type === 'logout') {
          unbindUser();
        }
      } catch {
        // ignore malformed client messages
      }
    });

    ws.on('close', () => {
      allSockets.delete(ws);
      unbindUser();
    });

    ws.on('error', () => {
      allSockets.delete(ws);
      unbindUser();
    });
  });
}
