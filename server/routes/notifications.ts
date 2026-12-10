import { Router, type Response } from 'express';
import { db } from '../db.ts';
import {
  mapUserRow,
  parseNotificationPrefs,
  requireAuth,
  type AuthenticatedRequest,
  type DbUserRow,
} from '../auth.ts';
import {
  getUnreadNotificationCount,
  listUserNotifications,
  pushToUser,
} from '../notifications.ts';

export const notificationsRouter = Router();

const USER_SELECT_COLS =
  'id, email, display_name, avatar_id, bio, role, status, theme, reading_prefs_json, notification_prefs_json, created_at';

// List current user's notifications only
notificationsRouter.get('/', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const type = typeof req.query.type === 'string' ? req.query.type : undefined;
  const limit = parseInt(String(req.query.limit || '30'), 10) || 30;
  const offset = parseInt(String(req.query.offset || '0'), 10) || 0;

  const data = listUserNotifications(userId, { type, limit, offset });
  res.json(data);
});

// Unread count only
notificationsRouter.get('/unread-count', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ unreadCount: getUnreadNotificationCount(req.user!.id) });
});

// Mark all unread notifications as read
notificationsRouter.post('/read-all', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  db.prepare('UPDATE notifications SET is_read = 1 WHERE recipient_id = ? AND is_read = 0').run(
    userId
  );
  pushToUser(userId, {
    type: 'notification:read',
    ids: [],
    allRead: true,
    unreadCount: 0,
  });
  res.json({ ok: true, unreadCount: 0 });
});

// Update personal notification preferences
notificationsRouter.patch(
  '/preferences',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const raw =
      req.body && typeof req.body === 'object' ? JSON.stringify(req.body) : undefined;
    const prefs = parseNotificationPrefs(raw);

    db.prepare('UPDATE users SET notification_prefs_json = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(prefs),
      new Date().toISOString(),
      userId
    );

    const updated = db
      .prepare(`SELECT ${USER_SELECT_COLS} FROM users WHERE id = ?`)
      .get(userId) as DbUserRow;
    const mapped = mapUserRow(updated);
    res.json({ notificationPrefs: mapped.notificationPrefs, user: mapped });
  }
);

// Mark single notification as read (ownership enforced in WHERE clause)
notificationsRouter.patch('/:id/read', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const notifId = req.params.id;
  const result = db
    .prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND recipient_id = ?')
    .run(notifId, userId);

  if (result.changes === 0) {
    res.status(404).json({ error: 'Không tìm thấy thông báo.' });
    return;
  }

  const unreadCount = getUnreadNotificationCount(userId);
  pushToUser(userId, {
    type: 'notification:read',
    ids: [notifId],
    allRead: false,
    unreadCount,
  });

  res.json({ ok: true, unreadCount });
});

// Delete single notification (ownership enforced in WHERE clause)
notificationsRouter.delete('/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const notifId = req.params.id;
  const result = db
    .prepare('DELETE FROM notifications WHERE id = ? AND recipient_id = ?')
    .run(notifId, userId);

  if (result.changes === 0) {
    res.status(404).json({ error: 'Không tìm thấy thông báo.' });
    return;
  }

  const unreadCount = getUnreadNotificationCount(userId);
  pushToUser(userId, {
    type: 'notification:deleted',
    id: notifId,
    unreadCount,
  });

  res.json({ ok: true, unreadCount });
});
