import { Router, type Response } from 'express';
import crypto from 'crypto';
import path from 'path';
import multer from 'multer';
import {
  DATA_DIR,
  db,
  getDirectorySizeBytes,
  UPLOAD_AUDIO_DIR,
  UPLOAD_AVATARS_DIR,
  UPLOAD_IMAGES_DIR,
  UPLOAD_MUSIC_DIR,
  UPLOAD_SITE_ASSETS_DIR,
  UPLOAD_SITE_MUSIC_DIR,
} from '../db.ts';
import { requireAdmin, requireAuth, type AuthenticatedRequest } from '../auth.ts';
import {
  getEmailServiceStatus,
  sendAdminTestEmail,
  verifyEmailTransport,
} from '../mailer.ts';
import {
  countWords,
  getSiteSettings,
  hasValidImageMagicBytes,
  isValidDateString,
  logAdminAction,
  mapEntryRow,
  mapSiteMusicRow,
  safeJsonParse,
  sanitizeMoods,
  sanitizeTags,
  sanitizeVisibility,
  unlinkSafe,
  type DbEntryRow,
  type DbSiteMusicRow,
} from '../helpers.ts';
import { broadcastPublicEvent, pushToUser } from '../notifications.ts';
import {
  DEFAULT_APPEARANCE,
  DEFAULT_BRANDING,
  type MediaAttachment,
  type SiteAppearanceConfig,
  type SiteBrandingConfig,
} from '../../src/shared/moods.ts';

export const adminRouter = Router();
adminRouter.use(requireAuth, requireAdmin);

const siteMusicUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_SITE_MUSIC_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '') || '.mp3';
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 30 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const okExt = ['.mp3', '.wav', '.ogg'].includes(ext);
    const okMime = file.mimetype.startsWith('audio/') || file.mimetype === 'application/ogg';
    if (okExt || okMime) cb(null, true);
    else cb(new Error('Chỉ hỗ trợ tệp nhạc MP3, WAV hoặc OGG (tối đa 30MB).'));
  },
});

const siteAssetUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_SITE_ASSETS_DIR),
    filename: (_req, file, cb) => {
      const mimeExt =
        file.mimetype === 'image/png'
          ? '.png'
          : file.mimetype === 'image/webp'
            ? '.webp'
            : file.mimetype === 'image/gif'
              ? '.gif'
              : '.jpg';
      const rawExt = path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '');
      const ext = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(rawExt) ? rawExt : mimeExt;
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 12 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Chỉ hỗ trợ ảnh JPG, PNG, WEBP hoặc GIF (tối đa 12MB).'));
    }
  },
});

// ==================== OVERVIEW & SYSTEM ====================
adminRouter.get('/overview', (_req: AuthenticatedRequest, res: Response) => {
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const totalUsers = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  const newUsers7d = (
    db.prepare('SELECT COUNT(*) as c FROM users WHERE created_at >= ?').get(sevenDaysAgo) as {
      c: number;
    }
  ).c;
  const totalPosts = (db.prepare('SELECT COUNT(*) as c FROM diary_entries').get() as { c: number }).c;
  const publicPosts = (
    db.prepare("SELECT COUNT(*) as c FROM diary_entries WHERE visibility = 'public' AND hidden_by_admin = 0").get() as {
      c: number;
    }
  ).c;
  const privatePosts = (
    db.prepare("SELECT COUNT(*) as c FROM diary_entries WHERE visibility = 'private'").get() as {
      c: number;
    }
  ).c;
  const draftPosts = (
    db.prepare("SELECT COUNT(*) as c FROM diary_entries WHERE visibility = 'draft'").get() as {
      c: number;
    }
  ).c;
  const totalComments = (
    db.prepare('SELECT COUNT(*) as c FROM entry_comments').get() as { c: number }
  ).c;
  const totalLikes = (db.prepare('SELECT COUNT(*) as c FROM entry_likes').get() as { c: number }).c;
  const pendingReports = (
    db.prepare("SELECT COUNT(*) as c FROM content_reports WHERE status = 'pending'").get() as {
      c: number;
    }
  ).c;
  const totalMusicTracks = (
    db.prepare('SELECT COUNT(*) as c FROM site_music_tracks').get() as { c: number }
  ).c;

  const recentLogs = db
    .prepare(
      `SELECT l.*, u.display_name AS admin_name
       FROM admin_logs l
       LEFT JOIN users u ON u.id = l.admin_id
       ORDER BY l.created_at DESC LIMIT 20`
    )
    .all();

  const recentPosts = db
    .prepare(
      `SELECT e.id, e.title, e.visibility, e.created_at, u.display_name AS author_name
       FROM diary_entries e
       JOIN users u ON u.id = e.user_id
       WHERE e.visibility = 'public'
       ORDER BY e.created_at DESC LIMIT 6`
    )
    .all();

  const storageBytes = getDirectorySizeBytes(DATA_DIR);

  res.json({
    stats: {
      totalUsers,
      newUsers7d,
      totalPosts,
      publicPosts,
      privatePosts,
      draftPosts,
      totalComments,
      totalLikes,
      pendingReports,
      totalMusicTracks,
      storageBytes,
    },
    recentLogs,
    recentPosts,
  });
});

// ==================== USER MANAGEMENT ====================
adminRouter.get('/users', (req: AuthenticatedRequest, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const rows = db
    .prepare(
      `SELECT u.id, u.email, u.display_name, u.avatar_id, u.bio, u.role, u.status, u.created_at, u.updated_at,
              (SELECT COUNT(*) FROM diary_entries e WHERE e.user_id = u.id) AS post_count,
              (SELECT COUNT(*) FROM diary_entries e WHERE e.user_id = u.id AND e.visibility = 'public') AS public_post_count
       FROM users u
       ORDER BY u.created_at DESC`
    )
    .all() as {
    id: string;
    email: string;
    display_name: string;
    avatar_id: string | null;
    bio: string;
    role: string;
    status: string;
    created_at: string;
    updated_at: string;
    post_count: number;
    public_post_count: number;
  }[];

  const filtered = q
    ? rows.filter(
        (u) =>
          u.display_name.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.role.toLowerCase().includes(q)
      )
    : rows;

  res.json({
    users: filtered.map((u) => ({
      id: u.id,
      email: u.email,
      displayName: u.display_name,
      avatarId: u.avatar_id,
      bio: u.bio,
      role: u.role === 'admin' ? 'admin' : 'member',
      status: u.status === 'locked' ? 'locked' : 'active',
      createdAt: u.created_at,
      updatedAt: u.updated_at,
      postCount: u.post_count,
      publicPostCount: u.public_post_count,
    })),
  });
});

adminRouter.patch('/users/:id', (req: AuthenticatedRequest, res: Response) => {
  const targetId = req.params.id;
  const adminId = req.user!.id;

  const target = db.prepare('SELECT id, role, status, email FROM users WHERE id = ?').get(targetId) as
    | { id: string; role: string; status: string; email: string }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
    return;
  }

  const nextRole =
    req.body?.role === 'admin' || req.body?.role === 'member' ? req.body.role : undefined;
  const nextStatus =
    req.body?.status === 'active' || req.body?.status === 'locked' ? req.body.status : undefined;

  if (targetId === adminId && (nextRole === 'member' || nextStatus === 'locked')) {
    res.status(400).json({ error: 'Không thể tự khóa hoặc tự hạ quyền tài khoản đang đăng nhập.' });
    return;
  }

  const now = new Date().toISOString();
  if (nextRole) {
    db.prepare('UPDATE users SET role = ?, updated_at = ? WHERE id = ?').run(nextRole, now, targetId);
    logAdminAction(adminId, 'update_role', 'user', targetId, `Đổi quyền ${target.email} -> ${nextRole}`);
  }
  if (nextStatus) {
    db.prepare('UPDATE users SET status = ?, updated_at = ? WHERE id = ?').run(nextStatus, now, targetId);
    if (nextStatus === 'locked') {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
    }
    logAdminAction(adminId, 'update_status', 'user', targetId, `Đổi trạng thái ${target.email} -> ${nextStatus}`);
    broadcastPublicEvent({ type: 'profile:changed', userId: targetId });
    broadcastPublicEvent({ type: 'community:changed', action: 'updated', authorId: targetId });
  }

  res.json({ ok: true });
});

adminRouter.delete('/users/:id', (req: AuthenticatedRequest, res: Response) => {
  const targetId = req.params.id;
  const adminId = req.user!.id;

  if (targetId === adminId) {
    res.status(400).json({ error: 'Không thể tự xóa tài khoản quản trị đang đăng nhập.' });
    return;
  }

  const target = db.prepare('SELECT id, email FROM users WHERE id = ?').get(targetId) as
    | { id: string; email: string }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
    return;
  }

  const mediaRows = db
    .prepare('SELECT kind, filename, thumb_filename FROM media_files WHERE user_id = ?')
    .all(targetId) as { kind: string; filename: string; thumb_filename: string | null }[];
  for (const m of mediaRows) {
    const dir = m.kind === 'avatar' ? UPLOAD_AVATARS_DIR : UPLOAD_IMAGES_DIR;
    unlinkSafe(dir, m.filename);
    unlinkSafe(dir, m.thumb_filename);
  }
  const voiceRows = db
    .prepare('SELECT audio_filename FROM voice_recordings WHERE user_id = ?')
    .all(targetId) as { audio_filename: string }[];
  for (const v of voiceRows) unlinkSafe(UPLOAD_AUDIO_DIR, v.audio_filename);

  const musicRows = db
    .prepare('SELECT filename FROM music_tracks WHERE user_id = ?')
    .all(targetId) as { filename: string }[];
  for (const t of musicRows) unlinkSafe(UPLOAD_MUSIC_DIR, t.filename);

  db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
  logAdminAction(adminId, 'delete_user', 'user', targetId, `Xóa tài khoản ${target.email}`);
  broadcastPublicEvent({ type: 'profile:changed', userId: targetId });
  broadcastPublicEvent({ type: 'community:changed', action: 'deleted', authorId: targetId });
  res.json({ ok: true });
});

// ==================== POSTS, COMMENTS & REPORTS MODERATION ====================
adminRouter.get('/posts', (req: AuthenticatedRequest, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const visibility = typeof req.query.visibility === 'string' ? req.query.visibility : '';
  const authorId = typeof req.query.authorId === 'string' ? req.query.authorId : '';
  const date = typeof req.query.date === 'string' ? req.query.date : '';

  const rows = db
    .prepare(
      `SELECT e.*, u.display_name AS author_name, u.email AS author_email
       FROM diary_entries e
       JOIN users u ON u.id = e.user_id
       WHERE e.visibility = 'public'
       ORDER BY e.created_at DESC`
    )
    .all() as (DbEntryRow & { author_name: string; author_email: string })[];

  let filtered = rows.map((r) => ({
    ...mapEntryRow(r),
    authorName: r.author_name,
    authorEmail: r.author_email,
  }));

  if (q) {
    filtered = filtered.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.content.toLowerCase().includes(q) ||
        p.authorName.toLowerCase().includes(q)
    );
  }
  if (visibility === 'visible') {
    filtered = filtered.filter((p) => !p.hiddenByAdmin);
  } else if (visibility === 'hidden') {
    filtered = filtered.filter((p) => p.hiddenByAdmin);
  }
  if (authorId) {
    filtered = filtered.filter((p) => p.userId === authorId);
  }
  if (date) {
    filtered = filtered.filter((p) => p.entryDate === date);
  }

  res.json({ posts: filtered.slice(0, 120) });
});

adminRouter.patch('/posts/:id/hide', (req: AuthenticatedRequest, res: Response) => {
  const post = db
    .prepare('SELECT id, user_id, title, visibility, hidden_by_admin FROM diary_entries WHERE id = ?')
    .get(req.params.id) as
    | { id: string; user_id: string; title: string; visibility: string; hidden_by_admin: number }
    | undefined;
  if (!post) {
    res.status(404).json({ error: 'Không tìm thấy bài viết.' });
    return;
  }
  if (post.visibility !== 'public') {
    res.status(403).json({ error: 'Không thể kiểm duyệt bài viết riêng tư hoặc bản nháp của thành viên.' });
    return;
  }

  const nextHidden = post.hidden_by_admin === 1 ? 0 : 1;
  db.prepare('UPDATE diary_entries SET hidden_by_admin = ?, updated_at = ? WHERE id = ?').run(
    nextHidden,
    new Date().toISOString(),
    post.id
  );
  logAdminAction(
    req.user!.id,
    nextHidden ? 'hide_post' : 'unhide_post',
    'post',
    post.id,
    `${nextHidden ? 'Ẩn' : 'Hiện lại'} bài viết: ${post.title}`
  );
  broadcastPublicEvent({ type: 'community:changed', action: 'updated', postId: post.id });
  res.json({ hiddenByAdmin: nextHidden === 1 });
});

adminRouter.put('/posts/:id', (req: AuthenticatedRequest, res: Response) => {
  const existing = db.prepare('SELECT * FROM diary_entries WHERE id = ?').get(req.params.id) as
    | DbEntryRow
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Không tìm thấy bài viết.' });
    return;
  }
  if (existing.visibility !== 'public' && existing.user_id !== req.user!.id) {
    res.status(403).json({ error: 'Không thể chỉnh sửa nhật ký riêng tư của thành viên khác.' });
    return;
  }

  const title =
    typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 200) : existing.title;
  const content =
    typeof req.body?.content === 'string'
      ? req.body.content.trim().slice(0, 50000)
      : existing.content;
  const entryDate = isValidDateString(req.body?.entryDate)
    ? req.body.entryDate
    : existing.entry_date;
  const moods =
    req.body?.moods !== undefined
      ? sanitizeMoods(req.body.moods)
      : safeJsonParse(existing.moods_json, []);
  const tags =
    req.body?.tags !== undefined
      ? sanitizeTags(req.body.tags)
      : safeJsonParse<string[]>(existing.tags_json, []);
  const currentVis = sanitizeVisibility(
    existing.visibility,
    existing.is_private === 1 ? 'private' : 'public'
  );
  const visibility =
    req.body?.visibility !== undefined
      ? sanitizeVisibility(req.body.visibility, currentVis)
      : currentVis;
  const isPrivate = visibility !== 'public' ? 1 : 0;

  if (!title && !content) {
    res.status(400).json({ error: 'Tiêu đề và nội dung bài viết không thể để trống hoàn toàn.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE diary_entries
     SET title = ?, content = ?, entry_date = ?, moods_json = ?, tags_json = ?,
         visibility = ?, is_private = ?, word_count = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    title || 'Trang nhật ký không tiêu đề',
    content,
    entryDate,
    JSON.stringify(moods),
    JSON.stringify(tags),
    visibility,
    isPrivate,
    countWords(content),
    now,
    existing.id
  );

  logAdminAction(
    req.user!.id,
    'edit_post',
    'post',
    existing.id,
    `Chỉnh sửa bài viết: ${title || existing.title}`
  );
  if (currentVis === 'public' || visibility === 'public') {
    broadcastPublicEvent({
      type: 'community:changed',
      action: 'updated',
      postId: existing.id,
      authorId: existing.user_id,
    });
  } else {
    pushToUser(existing.user_id, {
      type: 'community:changed',
      action: 'updated',
      postId: existing.id,
      authorId: existing.user_id,
    });
  }

  const updated = db.prepare('SELECT * FROM diary_entries WHERE id = ?').get(existing.id) as DbEntryRow;
  res.json({ post: mapEntryRow(updated) });
});

adminRouter.delete('/posts/:id', (req: AuthenticatedRequest, res: Response) => {
  const post = db.prepare('SELECT * FROM diary_entries WHERE id = ?').get(req.params.id) as
    | DbEntryRow
    | undefined;
  if (!post) {
    res.status(404).json({ error: 'Không tìm thấy bài viết.' });
    return;
  }
  if (post.visibility !== 'public' && post.user_id !== req.user!.id) {
    res.status(403).json({ error: 'Không thể xóa nhật ký riêng tư của thành viên khác.' });
    return;
  }

  const images = safeJsonParse<MediaAttachment[]>(post.images_json, []);
  for (const img of images) {
    const mRow = db
      .prepare('SELECT filename FROM media_files WHERE id = ?')
      .get(img.id) as { filename: string } | undefined;
    if (mRow) {
      unlinkSafe(UPLOAD_IMAGES_DIR, mRow.filename);
      db.prepare('DELETE FROM media_files WHERE id = ?').run(img.id);
    }
  }

  db.prepare('DELETE FROM diary_entries WHERE id = ?').run(post.id);
  logAdminAction(req.user!.id, 'delete_post', 'post', post.id, `Xóa bài viết: ${post.title}`);
  if (post.visibility === 'public') {
    broadcastPublicEvent({
      type: 'community:changed',
      action: 'deleted',
      postId: post.id,
      authorId: post.user_id,
    });
  } else {
    pushToUser(post.user_id, {
      type: 'community:changed',
      action: 'deleted',
      postId: post.id,
      authorId: post.user_id,
    });
  }
  res.json({ ok: true });
});

adminRouter.get('/comments', (_req: AuthenticatedRequest, res: Response) => {
  const comments = db
    .prepare(
      `SELECT c.id, c.entry_id, c.content, c.is_hidden, c.created_at,
              u.display_name AS author_name, e.title AS post_title
       FROM entry_comments c
       JOIN users u ON u.id = c.user_id
       JOIN diary_entries e ON e.id = c.entry_id
       WHERE e.visibility = 'public'
       ORDER BY c.created_at DESC LIMIT 80`
    )
    .all();
  res.json({ comments });
});

adminRouter.delete('/comments/:id', (req: AuthenticatedRequest, res: Response) => {
  const comment = db
    .prepare('SELECT id, entry_id FROM entry_comments WHERE id = ?')
    .get(req.params.id) as { id: string; entry_id: string } | undefined;
  if (!comment) {
    res.status(404).json({ error: 'Không tìm thấy bình luận.' });
    return;
  }
  db.prepare('DELETE FROM entry_comments WHERE id = ?').run(comment.id);
  const cnt = db
    .prepare('SELECT COUNT(*) as c FROM entry_comments WHERE entry_id = ? AND is_hidden = 0')
    .get(comment.entry_id) as { c: number };
  db.prepare('UPDATE diary_entries SET comments_count = ? WHERE id = ?').run(cnt.c, comment.entry_id);
  logAdminAction(req.user!.id, 'delete_comment', 'comment', comment.id, 'Xóa bình luận vi phạm');
  broadcastPublicEvent({
    type: 'community:changed',
    action: 'comment_deleted',
    postId: comment.entry_id,
    commentId: comment.id,
  });
  res.json({ ok: true });
});

adminRouter.get('/reports', (_req: AuthenticatedRequest, res: Response) => {
  const reports = db
    .prepare(
      `SELECT r.*, u.display_name AS reporter_name
       FROM content_reports r
       JOIN users u ON u.id = r.reporter_id
       ORDER BY CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END, r.created_at DESC LIMIT 100`
    )
    .all();
  res.json({ reports });
});

adminRouter.patch('/reports/:id', (req: AuthenticatedRequest, res: Response) => {
  const status = req.body?.status === 'dismissed' ? 'dismissed' : 'resolved';
  db.prepare('UPDATE content_reports SET status = ?, resolved_by = ? WHERE id = ?').run(
    status,
    req.user!.id,
    req.params.id
  );
  logAdminAction(req.user!.id, 'resolve_report', 'report', req.params.id, `Đánh dấu báo cáo: ${status}`);
  res.json({ ok: true });
});

// ==================== SHARED WEBSITE MUSIC MANAGEMENT ====================
adminRouter.get('/music', (_req: AuthenticatedRequest, res: Response) => {
  const playlists = db
    .prepare('SELECT * FROM site_playlists ORDER BY sort_order ASC, created_at ASC')
    .all();
  const tracks = (
    db
      .prepare('SELECT * FROM site_music_tracks ORDER BY sort_order ASC, created_at DESC')
      .all() as DbSiteMusicRow[]
  ).map(mapSiteMusicRow);

  res.json({ playlists, tracks });
});

adminRouter.post('/playlists', (req: AuthenticatedRequest, res: Response) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 80) : '';
  const description =
    typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 200) : '';
  if (!name) {
    res.status(400).json({ error: 'Vui lòng nhập tên danh sách phát.' });
    return;
  }
  const id = crypto.randomUUID();
  const maxOrder = (
    db.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM site_playlists').get() as { m: number }
  ).m;
  db.prepare(
    'INSERT INTO site_playlists (id, name, description, sort_order, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(id, name, description, maxOrder + 1, new Date().toISOString());

  logAdminAction(req.user!.id, 'create_playlist', 'playlist', id, `Tạo playlist: ${name}`);
  broadcastPublicEvent({ type: 'music:changed', action: 'playlist_changed' });
  res.status(201).json({ id, name, description });
});

adminRouter.delete('/playlists/:id', (req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM site_playlists WHERE id = ?').run(req.params.id);
  logAdminAction(req.user!.id, 'delete_playlist', 'playlist', req.params.id, 'Xóa playlist');
  broadcastPublicEvent({ type: 'music:changed', action: 'playlist_changed' });
  res.json({ ok: true });
});

adminRouter.post(
  '/music',
  siteMusicUpload.fields([
    { name: 'track', maxCount: 1 },
    { name: 'cover', maxCount: 1 },
  ]),
  (req: AuthenticatedRequest, res: Response) => {
    const files = req.files as Record<string, Express.Multer.File[]> | undefined;
    const trackFile = files?.track?.[0];
    if (!trackFile) {
      res.status(400).json({ error: 'Vui lòng chọn tệp nhạc MP3, WAV hoặc OGG.' });
      return;
    }

    const fallbackTitle = path.basename(trackFile.originalname, path.extname(trackFile.originalname));
    const title =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim().slice(0, 150)
        : fallbackTitle.slice(0, 150) || 'Bản nhạc không tên';
    const artist =
      typeof req.body?.artist === 'string' && req.body.artist.trim()
        ? req.body.artist.trim().slice(0, 100)
        : 'Góc Riêng';
    const playlistId =
      typeof req.body?.playlistId === 'string' && req.body.playlistId.trim()
        ? req.body.playlistId.trim()
        : null;
    const durationSeconds = Math.max(0, Math.round(Number(req.body?.durationSeconds) || 0));
    const coverMediaId =
      typeof req.body?.coverMediaId === 'string' && req.body.coverMediaId.trim()
        ? req.body.coverMediaId.trim()
        : null;

    const maxOrder = (
      db.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM site_music_tracks').get() as {
        m: number;
      }
    ).m;
    const id = crypto.randomUUID();
    const ext = path.extname(trackFile.originalname).toLowerCase();
    const mimeType =
      trackFile.mimetype ||
      (ext === '.wav' ? 'audio/wav' : ext === '.ogg' ? 'audio/ogg' : 'audio/mpeg');

    db.prepare(
      `INSERT INTO site_music_tracks
       (id, title, artist, playlist_id, cover_media_id, filename, mime_type, size_bytes, duration_seconds, sort_order, is_enabled, is_default, uploaded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`
    ).run(
      id,
      title,
      artist,
      playlistId,
      coverMediaId,
      trackFile.filename,
      mimeType,
      trackFile.size,
      durationSeconds,
      maxOrder + 1,
      req.user!.id,
      new Date().toISOString()
    );

    logAdminAction(req.user!.id, 'upload_site_music', 'music', id, `Tải nhạc chung: ${title}`);
    broadcastPublicEvent({ type: 'music:changed', action: 'uploaded', trackId: id });
    const created = db
      .prepare('SELECT * FROM site_music_tracks WHERE id = ?')
      .get(id) as DbSiteMusicRow;
    res.status(201).json({ track: mapSiteMusicRow(created) });
  }
);

adminRouter.post(
  '/music/cover',
  siteAssetUpload.single('cover'),
  (req: AuthenticatedRequest, res: Response) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Vui lòng chọn ảnh bìa hợp lệ.' });
      return;
    }
    if (!hasValidImageMagicBytes(file.path, file.mimetype)) {
      unlinkSafe(UPLOAD_SITE_ASSETS_DIR, file.filename);
      res.status(400).json({
        error: 'Tệp ảnh bìa không hợp lệ hoặc bị hỏng. Vui lòng chọn ảnh JPG, PNG, WEBP hoặc GIF.',
      });
      return;
    }
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO media_files (id, user_id, kind, filename, original_name, mime_type, size_bytes, created_at)
       VALUES (?, ?, 'music_cover', ?, ?, ?, ?, ?)`
    ).run(id, req.user!.id, file.filename, file.originalname, file.mimetype, file.size, new Date().toISOString());
    res.status(201).json({ mediaId: id });
  }
);

adminRouter.patch('/music/:id', (req: AuthenticatedRequest, res: Response) => {
  const existing = db
    .prepare('SELECT * FROM site_music_tracks WHERE id = ?')
    .get(req.params.id) as DbSiteMusicRow | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Không tìm thấy bản nhạc.' });
    return;
  }

  const title =
    typeof req.body?.title === 'string' && req.body.title.trim()
      ? req.body.title.trim().slice(0, 150)
      : existing.title;
  const artist =
    typeof req.body?.artist === 'string' && req.body.artist.trim()
      ? req.body.artist.trim().slice(0, 100)
      : existing.artist;
  const playlistId =
    req.body?.playlistId !== undefined ? req.body.playlistId || null : existing.playlist_id;
  const coverMediaId =
    req.body?.coverMediaId !== undefined ? req.body.coverMediaId || null : existing.cover_media_id;
  const isEnabled =
    req.body?.isEnabled !== undefined ? (req.body.isEnabled ? 1 : 0) : existing.is_enabled;
  const isDefault = req.body?.isDefault === true ? 1 : req.body?.isDefault === false ? 0 : existing.is_default;
  const sortOrder =
    typeof req.body?.sortOrder === 'number' ? req.body.sortOrder : existing.sort_order;

  if (isDefault === 1) {
    db.prepare('UPDATE site_music_tracks SET is_default = 0').run();
  }

  db.prepare(
    `UPDATE site_music_tracks
     SET title = ?, artist = ?, playlist_id = ?, cover_media_id = ?, is_enabled = ?, is_default = ?, sort_order = ?
     WHERE id = ?`
  ).run(title, artist, playlistId, coverMediaId, isEnabled, isDefault, sortOrder, existing.id);

  logAdminAction(req.user!.id, 'update_site_music', 'music', existing.id, `Cập nhật bài hát: ${title}`);
  broadcastPublicEvent({ type: 'music:changed', action: 'updated', trackId: existing.id });
  const updated = db
    .prepare('SELECT * FROM site_music_tracks WHERE id = ?')
    .get(existing.id) as DbSiteMusicRow;
  res.json({ track: mapSiteMusicRow(updated) });
});

adminRouter.post('/music/reorder', (req: AuthenticatedRequest, res: Response) => {
  const orderedIds = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds : [];
  const stmt = db.prepare('UPDATE site_music_tracks SET sort_order = ? WHERE id = ?');
  const tx = db.transaction(() => {
    orderedIds.forEach((id: unknown, idx: number) => {
      if (typeof id === 'string') stmt.run(idx + 1, id);
    });
  });
  tx();
  broadcastPublicEvent({ type: 'music:changed', action: 'reordered' });
  res.json({ ok: true });
});

adminRouter.delete('/music/:id', (req: AuthenticatedRequest, res: Response) => {
  const existing = db
    .prepare('SELECT * FROM site_music_tracks WHERE id = ?')
    .get(req.params.id) as DbSiteMusicRow | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Không tìm thấy bản nhạc.' });
    return;
  }
  unlinkSafe(UPLOAD_SITE_MUSIC_DIR, existing.filename);
  db.prepare('DELETE FROM site_music_tracks WHERE id = ?').run(existing.id);
  logAdminAction(req.user!.id, 'delete_site_music', 'music', existing.id, `Xóa bài hát: ${existing.title}`);
  broadcastPublicEvent({ type: 'music:changed', action: 'deleted', trackId: existing.id });
  res.json({ ok: true });
});

// ==================== APPEARANCE & BRANDING ====================
function cleanupUnusedSiteBgMedia(keepIds: (string | null | undefined)[]): void {
  const keepSet = new Set(keepIds.filter((id): id is string => Boolean(id)));
  const rows = db
    .prepare("SELECT id, filename, thumb_filename FROM media_files WHERE kind = 'site_bg'")
    .all() as { id: string; filename: string; thumb_filename: string | null }[];
  for (const r of rows) {
    if (!keepSet.has(r.id)) {
      unlinkSafe(UPLOAD_SITE_ASSETS_DIR, r.filename);
      unlinkSafe(UPLOAD_SITE_ASSETS_DIR, r.thumb_filename);
      db.prepare('DELETE FROM media_files WHERE id = ?').run(r.id);
    }
  }
}

adminRouter.post(
  '/appearance/upload',
  siteAssetUpload.single('file'),
  (req: AuthenticatedRequest, res: Response) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Vui lòng chọn tệp ảnh hợp lệ.' });
      return;
    }

    if (!hasValidImageMagicBytes(file.path, file.mimetype)) {
      unlinkSafe(UPLOAD_SITE_ASSETS_DIR, file.filename);
      res.status(400).json({
        error: 'Tệp ảnh không hợp lệ hoặc bị hỏng. Vui lòng chọn ảnh JPG, PNG, WEBP hoặc GIF.',
      });
      return;
    }

    const kind = req.body?.kind === 'site_logo' ? 'site_logo' : 'site_bg';
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO media_files (id, user_id, kind, filename, original_name, mime_type, size_bytes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, req.user!.id, kind, file.filename, file.originalname, file.mimetype, file.size, new Date().toISOString());

    res.status(201).json({ mediaId: id });
  }
);

function sanitizeBgType(
  val: unknown,
  fallback: SiteAppearanceConfig['homeBgType']
): SiteAppearanceConfig['homeBgType'] {
  return val === 'default' || val === 'solid' || val === 'gradient' || val === 'image'
    ? val
    : fallback;
}

function validateSiteBgMediaId(val: unknown, fallback: string | null): string | null {
  if (val === null || val === '') return null;
  if (typeof val !== 'string') return fallback;
  const row = db
    .prepare("SELECT id FROM media_files WHERE id = ? AND kind = 'site_bg'")
    .get(val) as { id: string } | undefined;
  return row ? row.id : fallback;
}

adminRouter.put('/appearance', (req: AuthenticatedRequest, res: Response) => {
  const current = getSiteSettings().appearance;
  const incoming = (req.body || {}) as Partial<SiteAppearanceConfig>;
  const homeBgType = sanitizeBgType(incoming.homeBgType, current.homeBgType);
  const communityBgType = sanitizeBgType(incoming.communityBgType, current.communityBgType);
  const homeBgMediaId =
    incoming.homeBgMediaId !== undefined
      ? validateSiteBgMediaId(incoming.homeBgMediaId, current.homeBgMediaId)
      : current.homeBgMediaId;
  const communityBgMediaId =
    incoming.communityBgMediaId !== undefined
      ? validateSiteBgMediaId(incoming.communityBgMediaId, current.communityBgMediaId)
      : current.communityBgMediaId;

  const next: SiteAppearanceConfig = {
    ...current,
    ...incoming,
    homeBgType,
    communityBgType,
    homeBgMediaId,
    communityBgMediaId,
    overlayOpacity:
      typeof incoming.overlayOpacity === 'number'
        ? Math.max(0, Math.min(0.85, incoming.overlayOpacity))
        : current.overlayOpacity,
    bgBrightness:
      typeof incoming.bgBrightness === 'number'
        ? Math.max(50, Math.min(130, incoming.bgBrightness))
        : current.bgBrightness,
    bgBlur:
      typeof incoming.bgBlur === 'number'
        ? Math.max(0, Math.min(12, Math.round(incoming.bgBlur)))
        : current.bgBlur ?? 0,
  };

  db.prepare(
    'INSERT OR REPLACE INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?)'
  ).run('appearance', JSON.stringify(next), new Date().toISOString());

  cleanupUnusedSiteBgMedia([next.homeBgMediaId, next.communityBgMediaId]);

  logAdminAction(req.user!.id, 'update_appearance', 'settings', 'appearance', `Cập nhật giao diện (${next.preset})`);
  broadcastPublicEvent({ type: 'site:changed', scope: 'appearance' });
  res.json({ appearance: next });
});

adminRouter.post('/appearance/reset', (req: AuthenticatedRequest, res: Response) => {
  db.prepare(
    'INSERT OR REPLACE INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?)'
  ).run('appearance', JSON.stringify(DEFAULT_APPEARANCE), new Date().toISOString());
  cleanupUnusedSiteBgMedia([]);
  logAdminAction(req.user!.id, 'reset_appearance', 'settings', 'appearance', 'Khôi phục giao diện mặc định');
  broadcastPublicEvent({ type: 'site:changed', scope: 'appearance' });
  res.json({ appearance: DEFAULT_APPEARANCE });
});

adminRouter.put('/branding', (req: AuthenticatedRequest, res: Response) => {
  const current = getSiteSettings().branding;
  const b = (req.body || {}) as Partial<SiteBrandingConfig>;
  const next: SiteBrandingConfig = {
    siteName: typeof b.siteName === 'string' && b.siteName.trim() ? b.siteName.trim().slice(0, 60) : current.siteName,
    slogan: typeof b.slogan === 'string' ? b.slogan.trim().slice(0, 140) : current.slogan,
    heroGreeting:
      typeof b.heroGreeting === 'string' && b.heroGreeting.trim()
        ? b.heroGreeting.trim().slice(0, 180)
        : current.heroGreeting,
    heroDescription:
      typeof b.heroDescription === 'string'
        ? b.heroDescription.trim().slice(0, 400)
        : current.heroDescription,
    logoMediaId: b.logoMediaId !== undefined ? b.logoMediaId || null : current.logoMediaId,
  };

  db.prepare(
    'INSERT OR REPLACE INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?)'
  ).run('branding', JSON.stringify(next), new Date().toISOString());

  logAdminAction(req.user!.id, 'update_branding', 'settings', 'branding', `Cập nhật thông tin website: ${next.siteName}`);
  broadcastPublicEvent({ type: 'site:changed', scope: 'branding' });
  res.json({ branding: next });
});

adminRouter.post('/branding/reset', (req: AuthenticatedRequest, res: Response) => {
  db.prepare(
    'INSERT OR REPLACE INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?)'
  ).run('branding', JSON.stringify(DEFAULT_BRANDING), new Date().toISOString());
  broadcastPublicEvent({ type: 'site:changed', scope: 'branding' });
  res.json({ branding: DEFAULT_BRANDING });
});

// ==================== ADMIN BACKUP & LOGS ====================
adminRouter.get('/logs', (_req: AuthenticatedRequest, res: Response) => {
  const logs = db
    .prepare(
      `SELECT l.*, u.display_name AS admin_name
       FROM admin_logs l
       LEFT JOIN users u ON u.id = l.admin_id
       ORDER BY l.created_at DESC LIMIT 80`
    )
    .all();
  res.json({ logs });
});

adminRouter.get('/backup', (req: AuthenticatedRequest, res: Response) => {
  const users = db
    .prepare('SELECT id, email, display_name, bio, role, status, theme, created_at FROM users')
    .all();
  const entries = db.prepare('SELECT * FROM diary_entries').all();
  const comments = db.prepare('SELECT * FROM entry_comments').all();
  const settings = db.prepare('SELECT * FROM site_settings').all();
  const playlists = db.prepare('SELECT * FROM site_playlists').all();

  logAdminAction(req.user!.id, 'export_system_backup', 'system', null, 'Xuất bản sao lưu toàn hệ thống');

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="goc-rieng-system-backup-${new Date().toISOString().slice(0, 10)}.json"`
  );
  res.send(
    JSON.stringify(
      {
        app: 'Góc Riêng – System Backup',
        exportedAt: new Date().toISOString(),
        users,
        entries,
        comments,
        settings,
        playlists,
      },
      null,
      2
    )
  );
});

adminRouter.post('/restore', (req: AuthenticatedRequest, res: Response) => {
  const settings = Array.isArray(req.body?.settings) ? req.body.settings : [];
  let updatedSettings = 0;
  for (const s of settings) {
    if (
      s &&
      typeof s === 'object' &&
      (s.key === 'appearance' || s.key === 'branding') &&
      typeof s.value_json === 'string'
    ) {
      db.prepare(
        'INSERT OR REPLACE INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?)'
      ).run(s.key, s.value_json, new Date().toISOString());
      updatedSettings += 1;
    }
  }
  logAdminAction(
    req.user!.id,
    'restore_system_backup',
    'system',
    null,
    `Khôi phục cấu hình từ bản sao lưu (${updatedSettings} mục)`
  );
  broadcastPublicEvent({ type: 'site:changed', scope: 'all' });
  res.json({ ok: true, updatedSettings });
});

// ==================== ADMIN EMAIL / SMTP DIAGNOSTICS ====================
adminRouter.get('/email-status', (_req: AuthenticatedRequest, res: Response) => {
  const status = getEmailServiceStatus();
  const resetLogs = db
    .prepare(
      `SELECT id, email, event_type, ip_address, detail, created_at
       FROM password_reset_logs
       ORDER BY created_at DESC LIMIT 30`
    )
    .all();
  res.json({ status, resetLogs });
});

adminRouter.post('/email-verify', async (_req: AuthenticatedRequest, res: Response) => {
  const result = await verifyEmailTransport();
  res.json(result);
});

adminRouter.post('/email-test', async (req: AuthenticatedRequest, res: Response) => {
  const rawEmail =
    typeof req.body?.toEmail === 'string' && req.body.toEmail.trim()
      ? req.body.toEmail.trim().toLowerCase()
      : req.user!.email;

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    res.status(400).json({ error: 'Vui lòng nhập địa chỉ email nhận thử nghiệm hợp lệ.' });
    return;
  }

  try {
    await sendAdminTestEmail(rawEmail);
    logAdminAction(
      req.user!.id,
      'send_test_email',
      'system',
      null,
      `Gửi email kiểm tra SMTP tới ${rawEmail}`
    );
    res.json({ ok: true, message: `Đã gửi email kiểm tra thành công tới ${rawEmail}.` });
  } catch (err) {
    res.status(502).json({
      error:
        err instanceof Error
          ? `Không thể gửi email kiểm tra: ${err.message}`
          : 'Không thể gửi email kiểm tra.',
    });
  }
});
