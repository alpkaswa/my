import { Router, type Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import {
  db,
  resolveSafeFile,
  UPLOAD_AVATARS_DIR,
  UPLOAD_IMAGES_DIR,
  UPLOAD_SITE_ASSETS_DIR,
  UPLOAD_SITE_MUSIC_DIR,
} from '../db.ts';
import {
  checkRateLimit,
  optionalAuth,
  requireAuth,
  type AuthenticatedRequest,
} from '../auth.ts';
import {
  getSiteSettings,
  isValidDateString,
  mapEntryRow,
  mapSiteMusicRow,
  streamMediaFileWithRange,
  VALID_MOOD_IDS,
  type DbEntryRow,
  type DbSiteMusicRow,
} from '../helpers.ts';
import {
  broadcastPublicEvent,
  createInteractionNotification,
  getSyncVersions,
  pushToUser,
  revokeInteractionNotification,
} from '../notifications.ts';
import type { CommunityPost, MoodId, PostComment, SitePlaylist } from '../../src/shared/moods.ts';

export const publicRouter = Router();
export const communityRouter = Router();

interface DbPostWithAuthor extends DbEntryRow {
  author_display_name: string;
  author_avatar_id: string | null;
  author_bio: string;
  author_created_at: string;
  author_status: string;
}

function hydrateCommunityPosts(rows: DbPostWithAuthor[], viewerId: string | null): CommunityPost[] {
  if (rows.length === 0) return [];
  const likedSet = new Set<string>();
  const bookmarkedSet = new Set<string>();

  if (viewerId) {
    const likes = db
      .prepare('SELECT entry_id FROM entry_likes WHERE user_id = ?')
      .all(viewerId) as { entry_id: string }[];
    for (const r of likes) likedSet.add(r.entry_id);

    const marks = db
      .prepare('SELECT entry_id FROM entry_bookmarks WHERE user_id = ?')
      .all(viewerId) as { entry_id: string }[];
    for (const r of marks) bookmarkedSet.add(r.entry_id);
  }

  return rows.map((row) => {
    const base = mapEntryRow(row);
    return {
      ...base,
      likesCount: row.likes_count || 0,
      commentsCount: row.comments_count || 0,
      likedByMe: likedSet.has(row.id),
      bookmarkedByMe: bookmarkedSet.has(row.id),
      author: {
        id: row.user_id,
        displayName: row.author_display_name,
        avatarId: row.author_avatar_id,
        bio: row.author_bio || '',
        joinedAt: row.author_created_at,
      },
    };
  });
}

// ==================== PUBLIC SITE CONFIG & SHARED MUSIC ====================
publicRouter.get('/sync-version', (_req, res: Response) => {
  res.json(getSyncVersions());
});

publicRouter.get('/site', (_req, res: Response) => {
  const settings = getSiteSettings();
  const adminRow = db
    .prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'admin'")
    .get() as { cnt: number };
  res.json({
    appearance: settings.appearance,
    branding: settings.branding,
    hasAdmin: adminRow.cnt > 0,
  });
});

publicRouter.get('/music', (_req, res: Response) => {
  const playlists = db
    .prepare('SELECT id, name, description, sort_order, created_at FROM site_playlists ORDER BY sort_order ASC, created_at ASC')
    .all() as {
    id: string;
    name: string;
    description: string;
    sort_order: number;
    created_at: string;
  }[];

  const tracks = (
    db
      .prepare(
        'SELECT * FROM site_music_tracks WHERE is_enabled = 1 ORDER BY is_default DESC, sort_order ASC, created_at DESC'
      )
      .all() as DbSiteMusicRow[]
  ).map(mapSiteMusicRow);

  const mappedPlaylists: SitePlaylist[] = playlists.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    sortOrder: p.sort_order,
    createdAt: p.created_at,
  }));

  res.json({ playlists: mappedPlaylists, tracks });
});

publicRouter.get('/music/:id/stream', (req, res: Response) => {
  const row = db
    .prepare('SELECT * FROM site_music_tracks WHERE id = ? AND is_enabled = 1')
    .get(req.params.id) as DbSiteMusicRow | undefined;

  if (!row) {
    res.status(404).json({ error: 'Bản nhạc không tồn tại hoặc đang tạm ẩn.' });
    return;
  }

  const fullPath = resolveSafeFile(UPLOAD_SITE_MUSIC_DIR, row.filename);
  if (!fullPath) {
    res.status(404).json({ error: 'Tệp nhạc không hợp lệ.' });
    return;
  }
  streamMediaFileWithRange(req, res, fullPath, row.mime_type || 'audio/mpeg');
});

publicRouter.get('/media/:id', optionalAuth, (req: AuthenticatedRequest, res: Response) => {
  const row = db
    .prepare('SELECT id, user_id, kind, filename, thumb_filename, mime_type FROM media_files WHERE id = ?')
    .get(req.params.id) as
    | {
        id: string;
        user_id: string;
        kind: string;
        filename: string;
        thumb_filename: string | null;
        mime_type: string;
      }
    | undefined;

  if (!row) {
    res.status(404).json({ error: 'Không tìm thấy tệp phương tiện.' });
    return;
  }

  // Enforce DB privacy: private diary images are strictly owner-only (Admin cannot view private diary photos)!
  let ownerOnlyAccess = false;
  if (row.kind === 'image') {
    const isOwner = req.user?.id === row.user_id;
    const isAdmin = req.user?.role === 'admin';
    if (!isOwner) {
      const publicMatches = db
        .prepare(
          isAdmin
            ? `SELECT images_json FROM diary_entries WHERE user_id = ? AND visibility = 'public'`
            : `SELECT images_json FROM diary_entries WHERE user_id = ? AND visibility = 'public' AND hidden_by_admin = 0`
        )
        .all(row.user_id) as { images_json: string }[];
      const referencedPublicly = publicMatches.some((r) => r.images_json.includes(row.id));
      if (!referencedPublicly) {
        res.status(403).json({ error: 'Hình ảnh này thuộc bài viết riêng tư.' });
        return;
      }
    } else {
      ownerOnlyAccess = true;
    }
  }

  const dir =
    row.kind === 'avatar'
      ? UPLOAD_AVATARS_DIR
      : row.kind === 'site_bg' || row.kind === 'site_logo' || row.kind === 'music_cover'
        ? UPLOAD_SITE_ASSETS_DIR
        : UPLOAD_IMAGES_DIR;

  const wantThumb = req.query.size === 'thumb' && row.thumb_filename;
  const thumbPath = wantThumb ? resolveSafeFile(dir, row.thumb_filename!) : null;
  const fullPath =
    thumbPath && fs.existsSync(thumbPath) ? thumbPath : resolveSafeFile(dir, row.filename);

  if (!fullPath || !fs.existsSync(fullPath)) {
    res.status(404).json({ error: 'Tệp hình ảnh không tồn tại.' });
    return;
  }

  res.setHeader('Content-Type', row.mime_type);
  res.setHeader(
    'Cache-Control',
    ownerOnlyAccess ? 'private, no-store' : 'public, max-age=60, must-revalidate'
  );
  fs.createReadStream(fullPath).pipe(res);
});

// ==================== COMMUNITY FEED ====================
communityRouter.get('/posts', optionalAuth, (req: AuthenticatedRequest, res: Response) => {
  const tab =
    req.query.tab === 'featured' ||
    req.query.tab === 'most_liked' ||
    req.query.tab === 'saved'
      ? req.query.tab
      : 'latest';
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const moodFilter = typeof req.query.mood === 'string' ? req.query.mood.trim() : '';
  const tagFilter = typeof req.query.tag === 'string' ? req.query.tag.trim().toLowerCase() : '';
  const from = isValidDateString(req.query.from) ? req.query.from : '';
  const to = isValidDateString(req.query.to) ? req.query.to : '';
  const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
  const limit = Math.min(25, Math.max(1, parseInt(String(req.query.limit || '10'), 10) || 10));

  if (tab === 'saved' && !req.user) {
    res.json({ posts: [], total: 0, page: 1, totalPages: 1 });
    return;
  }

  let orderClause = 'e.entry_date DESC, e.created_at DESC';
  if (tab === 'featured') {
    orderClause = '(e.likes_count * 2 + e.comments_count * 3) DESC, e.created_at DESC';
  } else if (tab === 'most_liked') {
    orderClause = 'e.likes_count DESC, e.created_at DESC';
  }

  const sql = `
    SELECT e.*, u.display_name AS author_display_name, u.avatar_id AS author_avatar_id,
           u.bio AS author_bio, u.created_at AS author_created_at, u.status AS author_status
    FROM diary_entries e
    JOIN users u ON u.id = e.user_id
    WHERE e.visibility = 'public' AND e.hidden_by_admin = 0 AND u.status = 'active'
    ORDER BY ${orderClause}
  `;

  const rawRows = db.prepare(sql).all() as DbPostWithAuthor[];
  let hydrated = hydrateCommunityPosts(rawRows, req.user?.id || null);

  if (tab === 'saved') {
    hydrated = hydrated.filter((p) => p.bookmarkedByMe);
  }
  if (q) {
    hydrated = hydrated.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.content.toLowerCase().includes(q) ||
        p.author.displayName.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
    );
  }
  if (moodFilter && VALID_MOOD_IDS.has(moodFilter)) {
    hydrated = hydrated.filter((p) => p.moods.includes(moodFilter as MoodId));
  }
  if (tagFilter) {
    hydrated = hydrated.filter((p) => p.tags.some((t) => t.toLowerCase() === tagFilter));
  }
  if (from) {
    hydrated = hydrated.filter((p) => p.entryDate >= from);
  }
  if (to) {
    hydrated = hydrated.filter((p) => p.entryDate <= to);
  }

  const total = hydrated.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * limit;
  const paged = hydrated.slice(offset, offset + limit);

  res.json({ posts: paged, total, page: safePage, totalPages });
});

communityRouter.get('/posts/:id', optionalAuth, (req: AuthenticatedRequest, res: Response) => {
  const row = db
    .prepare(
      `SELECT e.*, u.display_name AS author_display_name, u.avatar_id AS author_avatar_id,
              u.bio AS author_bio, u.created_at AS author_created_at, u.status AS author_status
       FROM diary_entries e
       JOIN users u ON u.id = e.user_id
       WHERE e.id = ?`
    )
    .get(req.params.id) as DbPostWithAuthor | undefined;

  if (!row) {
    res.status(404).json({ error: 'Không tìm thấy bài viết.' });
    return;
  }

  const isOwner = req.user?.id === row.user_id;
  const isAdmin = req.user?.role === 'admin';
  if (row.visibility !== 'public' && !isOwner) {
    res.status(403).json({ error: 'Bài viết này ở chế độ riêng tư.' });
    return;
  }
  if (row.hidden_by_admin === 1 && !isOwner && !isAdmin) {
    res.status(403).json({ error: 'Bài viết này tạm thời không hiển thị công khai.' });
    return;
  }

  const [post] = hydrateCommunityPosts([row], req.user?.id || null);

  const commentRows = db
    .prepare(
      `SELECT c.id, c.entry_id, c.user_id, c.content, c.likes_count, c.created_at,
              u.display_name, u.avatar_id
       FROM entry_comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.entry_id = ? AND c.is_hidden = 0 AND u.status = 'active'
       ORDER BY c.created_at ASC`
    )
    .all(row.id) as {
    id: string;
    entry_id: string;
    user_id: string;
    content: string;
    likes_count: number;
    created_at: string;
    display_name: string;
    avatar_id: string | null;
  }[];

  const likedCommentsSet = new Set<string>();
  if (req.user && commentRows.length > 0) {
    const likedRows = db
      .prepare('SELECT comment_id FROM comment_likes WHERE user_id = ?')
      .all(req.user.id) as { comment_id: string }[];
    for (const r of likedRows) likedCommentsSet.add(r.comment_id);
  }

  const comments: PostComment[] = commentRows.map((c) => ({
    id: c.id,
    entryId: c.entry_id,
    userId: c.user_id,
    parentCommentId: null,
    content: c.content,
    createdAt: c.created_at,
    updatedAt: c.created_at,
    likesCount: c.likes_count || 0,
    likedByMe: likedCommentsSet.has(c.id),
    author: {
      id: c.user_id,
      displayName: c.display_name,
      avatarId: c.avatar_id,
    },
  }));

  res.json({ post, comments });
});

communityRouter.post('/posts/:id/like', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const entry = db
    .prepare(
      "SELECT id, user_id, title FROM diary_entries WHERE id = ? AND visibility = 'public' AND hidden_by_admin = 0"
    )
    .get(req.params.id) as { id: string; user_id: string; title: string } | undefined;

  if (!entry) {
    res.status(404).json({ error: 'Không tìm thấy bài viết công khai.' });
    return;
  }

  const tx = db.transaction(() => {
    const existing = db
      .prepare('SELECT 1 FROM entry_likes WHERE entry_id = ? AND user_id = ?')
      .get(entry.id, userId);

    if (existing) {
      db.prepare('DELETE FROM entry_likes WHERE entry_id = ? AND user_id = ?').run(entry.id, userId);
    } else {
      db.prepare('INSERT INTO entry_likes (entry_id, user_id, created_at) VALUES (?, ?, ?)').run(
        entry.id,
        userId,
        new Date().toISOString()
      );
    }

    const cnt = db
      .prepare('SELECT COUNT(*) as c FROM entry_likes WHERE entry_id = ?')
      .get(entry.id) as { c: number };
    db.prepare('UPDATE diary_entries SET likes_count = ? WHERE id = ?').run(cnt.c, entry.id);

    return { liked: !existing, likesCount: cnt.c };
  });

  const result = tx();

  if (result.liked) {
    createInteractionNotification({
      recipientId: entry.user_id,
      actorId: userId,
      type: 'post_like',
      entryId: entry.id,
      postTitle: entry.title,
    });
  } else {
    revokeInteractionNotification({
      recipientId: entry.user_id,
      actorId: userId,
      type: 'post_like',
      entryId: entry.id,
    });
  }

  broadcastPublicEvent({
    type: 'community:changed',
    action: 'reaction',
    postId: entry.id,
  });

  res.json(result);
});

communityRouter.post('/posts/:id/bookmark', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const entry = db
    .prepare(
      "SELECT id, user_id, title FROM diary_entries WHERE id = ? AND visibility = 'public' AND hidden_by_admin = 0"
    )
    .get(req.params.id) as { id: string; user_id: string; title: string } | undefined;

  if (!entry) {
    res.status(404).json({ error: 'Không tìm thấy bài viết công khai.' });
    return;
  }

  const tx = db.transaction(() => {
    const existing = db
      .prepare('SELECT 1 FROM entry_bookmarks WHERE entry_id = ? AND user_id = ?')
      .get(entry.id, userId);

    if (existing) {
      db.prepare('DELETE FROM entry_bookmarks WHERE entry_id = ? AND user_id = ?').run(
        entry.id,
        userId
      );
    } else {
      db.prepare('INSERT INTO entry_bookmarks (entry_id, user_id, created_at) VALUES (?, ?, ?)').run(
        entry.id,
        userId,
        new Date().toISOString()
      );
    }
    return { bookmarked: !existing };
  });

  const result = tx();

  if (result.bookmarked) {
    createInteractionNotification({
      recipientId: entry.user_id,
      actorId: userId,
      type: 'post_bookmark',
      entryId: entry.id,
      postTitle: entry.title,
    });
  } else {
    revokeInteractionNotification({
      recipientId: entry.user_id,
      actorId: userId,
      type: 'post_bookmark',
      entryId: entry.id,
    });
  }

  pushToUser(userId, {
    type: 'community:changed',
    action: 'reaction',
    postId: entry.id,
  });

  res.json(result);
});

communityRouter.post('/posts/:id/comments', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  if (!checkRateLimit(`comment:${userId}`, 12, 5 * 60 * 1000)) {
    res.status(429).json({ error: 'Bạn bình luận hơi nhanh, hãy nghỉ một chút rồi thử lại nhé.' });
    return;
  }

  const entry = db
    .prepare("SELECT id FROM diary_entries WHERE id = ? AND visibility = 'public' AND hidden_by_admin = 0")
    .get(req.params.id) as { id: string } | undefined;

  if (!entry) {
    res.status(404).json({ error: 'Không tìm thấy bài viết công khai.' });
    return;
  }

  const content = typeof req.body?.content === 'string' ? req.body.content.trim().slice(0, 1500) : '';
  if (!content) {
    res.status(400).json({ error: 'Vui lòng nhập nội dung bình luận.' });
    return;
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO entry_comments (id, entry_id, user_id, content, is_hidden, created_at) VALUES (?, ?, ?, ?, 0, ?)'
  ).run(id, entry.id, userId, content, now);

  const cnt = db
    .prepare('SELECT COUNT(*) as c FROM entry_comments WHERE entry_id = ? AND is_hidden = 0')
    .get(entry.id) as { c: number };
  db.prepare('UPDATE diary_entries SET comments_count = ? WHERE id = ?').run(cnt.c, entry.id);

  broadcastPublicEvent({
    type: 'community:changed',
    action: 'comment_added',
    postId: entry.id,
    commentId: id,
  });

  res.status(201).json({
    comment: {
      id,
      entryId: entry.id,
      userId,
      content,
      createdAt: now,
      likesCount: 0,
      likedByMe: false,
      author: {
        id: req.user!.id,
        displayName: req.user!.displayName,
        avatarId: req.user!.avatarId,
      },
    },
    commentsCount: cnt.c,
  });
});

communityRouter.post(
  '/comments/:commentId/like',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const comment = db
      .prepare(
        `SELECT c.id, c.entry_id, c.user_id, c.content, e.title AS post_title
         FROM entry_comments c
         JOIN diary_entries e ON e.id = c.entry_id
         WHERE c.id = ? AND c.is_hidden = 0 AND e.visibility = 'public' AND e.hidden_by_admin = 0`
      )
      .get(req.params.commentId) as
      | { id: string; entry_id: string; user_id: string; content: string; post_title: string }
      | undefined;

    if (!comment) {
      res.status(404).json({ error: 'Không tìm thấy bình luận công khai.' });
      return;
    }

    const tx = db.transaction(() => {
      const existing = db
        .prepare('SELECT 1 FROM comment_likes WHERE comment_id = ? AND user_id = ?')
        .get(comment.id, userId);

      if (existing) {
        db.prepare('DELETE FROM comment_likes WHERE comment_id = ? AND user_id = ?').run(
          comment.id,
          userId
        );
      } else {
        db.prepare(
          'INSERT INTO comment_likes (comment_id, user_id, created_at) VALUES (?, ?, ?)'
        ).run(comment.id, userId, new Date().toISOString());
      }

      const cnt = db
        .prepare('SELECT COUNT(*) as c FROM comment_likes WHERE comment_id = ?')
        .get(comment.id) as { c: number };
      db.prepare('UPDATE entry_comments SET likes_count = ? WHERE id = ?').run(cnt.c, comment.id);

      return { liked: !existing, likesCount: cnt.c };
    });

    const result = tx();

    if (result.liked) {
      createInteractionNotification({
        recipientId: comment.user_id,
        actorId: userId,
        type: 'comment_like',
        entryId: comment.entry_id,
        commentId: comment.id,
        postTitle: comment.post_title,
        commentExcerpt: comment.content,
      });
    } else {
      revokeInteractionNotification({
        recipientId: comment.user_id,
        actorId: userId,
        type: 'comment_like',
        entryId: comment.entry_id,
        commentId: comment.id,
      });
    }

  broadcastPublicEvent({
    type: 'community:changed',
    action: 'reaction',
    postId: comment.entry_id,
    commentId: comment.id,
  });

  res.json(result);
  }
);

communityRouter.delete('/comments/:commentId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const comment = db
    .prepare('SELECT id, entry_id, user_id FROM entry_comments WHERE id = ?')
    .get(req.params.commentId) as { id: string; entry_id: string; user_id: string } | undefined;

  if (!comment) {
    res.status(404).json({ error: 'Không tìm thấy bình luận.' });
    return;
  }

  const post = db
    .prepare('SELECT user_id FROM diary_entries WHERE id = ?')
    .get(comment.entry_id) as { user_id: string } | undefined;

  const canDelete =
    comment.user_id === userId || post?.user_id === userId || req.user!.role === 'admin';
  if (!canDelete) {
    res.status(403).json({ error: 'Bạn không có quyền xóa bình luận này.' });
    return;
  }

  db.prepare('DELETE FROM entry_comments WHERE id = ?').run(comment.id);
  const cnt = db
    .prepare('SELECT COUNT(*) as c FROM entry_comments WHERE entry_id = ? AND is_hidden = 0')
    .get(comment.entry_id) as { c: number };
  db.prepare('UPDATE diary_entries SET comments_count = ? WHERE id = ?').run(cnt.c, comment.entry_id);

  broadcastPublicEvent({
    type: 'community:changed',
    action: 'comment_deleted',
    postId: comment.entry_id,
    commentId: comment.id,
  });

  res.json({ ok: true, commentsCount: cnt.c });
});

communityRouter.post('/reports', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  if (!checkRateLimit(`report:${userId}`, 5, 10 * 60 * 1000)) {
    res.status(429).json({ error: 'Bạn đã gửi nhiều báo cáo gần đây, vui lòng chờ vài phút.' });
    return;
  }

  const targetType = req.body?.targetType === 'comment' ? 'comment' : 'post';
  const targetId = typeof req.body?.targetId === 'string' ? req.body.targetId.trim() : '';
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';

  if (!targetId || !reason) {
    res.status(400).json({ error: 'Vui lòng nêu lý do báo cáo nội dung.' });
    return;
  }

  db.prepare(
    'INSERT INTO content_reports (id, target_type, target_id, reporter_id, reason, status, resolved_by, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)'
  ).run(crypto.randomUUID(), targetType, targetId, userId, reason, 'pending', new Date().toISOString());

  res.status(201).json({ ok: true });
});

// ==================== PUBLIC PROFILES & FOLLOW ====================
communityRouter.get('/profiles/:userId', optionalAuth, (req: AuthenticatedRequest, res: Response) => {
  const targetId = req.params.userId;
  const userRow = db
    .prepare('SELECT id, display_name, avatar_id, bio, created_at, status FROM users WHERE id = ?')
    .get(targetId) as
    | {
        id: string;
        display_name: string;
        avatar_id: string | null;
        bio: string;
        created_at: string;
        status: string;
      }
    | undefined;

  if (!userRow || userRow.status === 'locked') {
    res.status(404).json({ error: 'Không tìm thấy hồ sơ thành viên này.' });
    return;
  }

  const postRows = db
    .prepare(
      `SELECT e.*, u.display_name AS author_display_name, u.avatar_id AS author_avatar_id,
              u.bio AS author_bio, u.created_at AS author_created_at, u.status AS author_status
       FROM diary_entries e
       JOIN users u ON u.id = e.user_id
       WHERE e.user_id = ? AND e.visibility = 'public' AND e.hidden_by_admin = 0
       ORDER BY e.entry_date DESC, e.created_at DESC`
    )
    .all(targetId) as DbPostWithAuthor[];

  const posts = hydrateCommunityPosts(postRows, req.user?.id || null);
  const followersCount = (
    db.prepare('SELECT COUNT(*) as c FROM user_follows WHERE following_id = ?').get(targetId) as {
      c: number;
    }
  ).c;
  const followingCount = (
    db.prepare('SELECT COUNT(*) as c FROM user_follows WHERE follower_id = ?').get(targetId) as {
      c: number;
    }
  ).c;
  const isFollowing = req.user
    ? Boolean(
        db
          .prepare('SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ?')
          .get(req.user.id, targetId)
      )
    : false;

  // Never expose email or private entries!
  res.json({
    profile: {
      id: userRow.id,
      displayName: userRow.display_name,
      avatarId: userRow.avatar_id,
      bio: userRow.bio || '',
      joinedAt: userRow.created_at,
      publicPostCount: posts.length,
      followersCount,
      followingCount,
      isFollowing,
      posts,
    },
  });
});

communityRouter.post('/profiles/:userId/follow', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const followerId = req.user!.id;
  const followingId = req.params.userId;

  if (followerId === followingId) {
    res.status(400).json({ error: 'Bạn không thể tự theo dõi chính mình.' });
    return;
  }

  const target = db
    .prepare("SELECT id FROM users WHERE id = ? AND status = 'active'")
    .get(followingId);
  if (!target) {
    res.status(404).json({ error: 'Không tìm thấy thành viên này.' });
    return;
  }

  const existing = db
    .prepare('SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ?')
    .get(followerId, followingId);

  if (existing) {
    db.prepare('DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?').run(
      followerId,
      followingId
    );
  } else {
    db.prepare('INSERT INTO user_follows (follower_id, following_id, created_at) VALUES (?, ?, ?)').run(
      followerId,
      followingId,
      new Date().toISOString()
    );
  }

  const followersCount = (
    db.prepare('SELECT COUNT(*) as c FROM user_follows WHERE following_id = ?').get(followingId) as {
      c: number;
    }
  ).c;

  broadcastPublicEvent({
    type: 'profile:changed',
    userId: followingId,
  });

  res.json({ isFollowing: !existing, followersCount });
});
