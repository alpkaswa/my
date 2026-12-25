import React, { useMemo, useRef, useState } from 'react';
import { CornerDownRight, Edit3, Flag, Heart, Send, Trash2, X } from 'lucide-react';
import type { PostComment, UserProfile } from '../shared/moods';
import { UserAvatar } from './AuthMedia';

interface CommentsThreadSectionProps {
  comments: PostComment[];
  commentsCount: number;
  postOwnerId: string;
  user: UserProfile | null;
  loading: boolean;
  error: string | null;
  highlightedCommentId?: string | null;
  onRetry: () => void;
  onOpenAuth: (reason: string) => void;
  onSelectAuthor: (authorId: string) => void;
  onAddComment: (
    content: string,
    parentComment: { id: string; userId: string } | null
  ) => Promise<void>;
  onEditComment: (commentId: string, content: string) => Promise<void>;
  onToggleCommentLike: (comment: PostComment) => Promise<void> | void;
  onDeleteComment: (comment: PostComment) => void;
  onReportComment?: (comment: PostComment) => void;
}

function isCommentEdited(c: PostComment): boolean {
  const createdMs = Date.parse(c.createdAt);
  const updatedMs = Date.parse(c.updatedAt);
  if (Number.isNaN(createdMs) || Number.isNaN(updatedMs)) return false;
  return updatedMs - createdMs > 2500;
}

export function CommentsThreadSection({
  comments,
  commentsCount,
  postOwnerId,
  user,
  loading,
  error,
  highlightedCommentId = null,
  onRetry,
  onOpenAuth,
  onSelectAuthor,
  onAddComment,
  onEditComment,
  onToggleCommentLike,
  onDeleteComment,
  onReportComment,
}: CommentsThreadSectionProps) {
  const [commentText, setCommentText] = useState('');
  const [sending, setSending] = useState(false);
  const [replyTarget, setReplyTarget] = useState<{
    threadRootId: string;
    notifyUserId: string;
    authorName: string;
    excerpt: string;
  } | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);

  // Organize comments into top-level threads + chronological replies.
  // Orphaned replies (if parent was deleted) remain visible at top level with a subtle note.
  const { rootComments, repliesByRootId, byId } = useMemo(() => {
    const map = new Map<string, PostComment>();
    comments.forEach((c) => map.set(c.id, c));

    const roots: PostComment[] = [];
    const repliesMap = new Map<string, PostComment[]>();

    for (const c of comments) {
      if (c.parentCommentId && map.has(c.parentCommentId)) {
        // Walk up to root so threads stay cleanly 1-level indented even when replying to a reply
        let rootId = c.parentCommentId;
        const visited = new Set<string>([c.id]);
        while (rootId) {
          if (visited.has(rootId)) break;
          visited.add(rootId);
          const parent = map.get(rootId);
          if (!parent?.parentCommentId || !map.has(parent.parentCommentId)) break;
          rootId = parent.parentCommentId;
        }
        const list = repliesMap.get(rootId) || [];
        list.push(c);
        repliesMap.set(rootId, list);
      } else {
        roots.push(c);
      }
    }

    return { rootComments: roots, repliesByRootId: repliesMap, byId: map };
  }, [comments]);

  const handleStartReply = (c: PostComment, threadRootId: string) => {
    if (!user) {
      onOpenAuth('Đăng nhập để trả lời bình luận.');
      return;
    }
    setReplyTarget({
      threadRootId,
      notifyUserId: c.userId,
      authorName: c.author.displayName,
      excerpt: c.content.slice(0, 70),
    });
    if (c.id !== threadRootId && !commentText.trim().startsWith(`@${c.author.displayName}`)) {
      setCommentText((prev) =>
        prev.trim() ? prev : `@${c.author.displayName} `
      );
    }
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth('Đăng nhập để gửi bình luận.');
      return;
    }
    const clean = commentText.trim();
    if (!clean) return;
    setSending(true);
    try {
      await onAddComment(
        clean,
        replyTarget
          ? { id: replyTarget.threadRootId, userId: replyTarget.notifyUserId }
          : null
      );
      setCommentText('');
      setReplyTarget(null);
    } finally {
      setSending(false);
    }
  };

  const handleSaveEdit = async (commentId: string) => {
    const clean = editingText.trim();
    if (!clean) return;
    setSavingEdit(true);
    try {
      await onEditComment(commentId, clean);
      setEditingId(null);
      setEditingText('');
    } finally {
      setSavingEdit(false);
    }
  };

  const renderCommentItem = (c: PostComment, threadRootId: string, isReply: boolean) => {
    const canDelete =
      user && (user.id === c.userId || user.id === postOwnerId || user.role === 'admin');
    const canEdit = Boolean(user && user.id === c.userId);
    const isHighlighted = highlightedCommentId === c.id;
    const isEditing = editingId === c.id;
    const isOrphanReply = Boolean(!isReply && c.parentCommentId && !byId.has(c.parentCommentId));

    return (
      <div
        id={`comment-${c.id}`}
        key={c.id}
        className={`${
          isReply ? 'py-3 first:pt-2 last:pb-1' : 'py-4 first:pt-2 last:pb-1'
        } flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 sm:gap-3 transition-colors ${
          isHighlighted
            ? 'bg-[#EAF2EE]/90 dark:bg-[#1D2C27] px-3 rounded-xl ring-1 ring-[#4C7E6D]/40'
            : ''
        }`}
      >
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onSelectAuthor(c.author.id)}
            className="shrink-0 rounded-full"
          >
            <UserAvatar
              avatarId={c.author.avatarId}
              name={c.author.displayName}
              sizeClass={isReply ? 'w-7 h-7' : 'w-8 h-8'}
              thumb
            />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 text-xs">
              <button
                type="button"
                onClick={() => onSelectAuthor(c.author.id)}
                className="font-semibold text-[#18221E] dark:text-[#EEF3F0] hover:underline"
              >
                {c.author.displayName}
              </button>
              <span className="text-[#6E7D76] dark:text-[#9EB0A8] font-mono-nums">
                {new Date(c.createdAt).toLocaleDateString('vi-VN')}
              </span>
              {isCommentEdited(c) && (
                <span className="text-[11px] text-[#6E7D76] dark:text-[#9EB0A8] italic">
                  · Đã chỉnh sửa
                </span>
              )}
              {isOrphanReply && (
                <span className="text-[11px] text-[#6E7D76] dark:text-[#9EB0A8] italic">
                  · Phản hồi bình luận trước
                </span>
              )}
            </div>

            {isEditing ? (
              <div className="mt-2 space-y-2">
                <input
                  type="text"
                  maxLength={1500}
                  value={editingText}
                  onChange={(e) => setEditingText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setEditingId(null);
                      setEditingText('');
                    } else if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSaveEdit(c.id);
                    }
                  }}
                  autoFocus
                  className="w-full px-3 py-2 min-h-[38px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm text-[#18221E] dark:text-[#EEF3F0] focus:outline-none focus:border-[#4C7E6D]"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={savingEdit || !editingText.trim()}
                    onClick={() => void handleSaveEdit(c.id)}
                    className="px-3 py-1.5 rounded-lg site-btn-primary text-xs font-medium disabled:opacity-50"
                  >
                    {savingEdit ? 'Đang lưu...' : 'Lưu'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(null);
                      setEditingText('');
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
                  >
                    Hủy
                  </button>
                </div>
              </div>
            ) : (
              <p className="mt-1 text-sm text-[#18221E] dark:text-[#EEF3F0] leading-relaxed whitespace-pre-wrap break-words">
                {c.content}
              </p>
            )}
          </div>
        </div>

        {!isEditing && (
          <div className="flex items-center gap-1 shrink-0 pl-10 sm:pl-0">
            <button
              type="button"
              onClick={() => onToggleCommentLike(c)}
              className={`px-2 py-1 min-h-[32px] rounded-lg text-xs inline-flex items-center gap-1 transition-colors ${
                c.likedByMe
                  ? 'bg-[#FDF5F4] dark:bg-[#332020] text-[#B55654] dark:text-[#E58E87]'
                  : 'text-[#6E7D76] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]'
              }`}
              aria-label={c.likedByMe ? 'Bỏ thích bình luận' : 'Thích bình luận'}
            >
              <Heart className={`w-3.5 h-3.5 ${c.likedByMe ? 'fill-current' : ''}`} />
              {(c.likesCount ?? 0) > 0 && (
                <span className="font-mono-nums text-[11px]">{c.likesCount}</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => handleStartReply(c, threadRootId)}
              className="px-2 py-1 min-h-[32px] rounded-lg text-xs text-[#6E7D76] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] inline-flex items-center gap-1 transition-colors"
              aria-label={`Trả lời ${c.author.displayName}`}
            >
              <CornerDownRight className="w-3.5 h-3.5" />
              <span className="text-[11px]">Trả lời</span>
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(c.id);
                  setEditingText(c.content);
                }}
                className="p-1.5 rounded-lg text-[#6E7D76] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
                aria-label="Chỉnh sửa bình luận"
                title="Chỉnh sửa bình luận"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
            )}
            {onReportComment && user && user.id !== c.userId && (
              <button
                type="button"
                onClick={() => onReportComment(c)}
                className="p-1.5 rounded-lg text-[#6E7D76] hover:text-[#B55654]"
                aria-label="Báo cáo bình luận"
                title="Báo cáo bình luận"
              >
                <Flag className="w-3.5 h-3.5" />
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                onClick={() => onDeleteComment(c)}
                className="p-1.5 rounded-lg text-[#B55654] dark:text-[#E58E87] hover:bg-[#FDF5F4] dark:hover:bg-[#332020]"
                aria-label="Xóa bình luận"
                title="Xóa bình luận"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <h3 className="font-serif-display text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0]">
        Bình luận ({Math.max(commentsCount, comments.length)})
      </h3>

      {user ? (
        <div className="space-y-2">
          {replyTarget && (
            <div className="px-3.5 py-2 rounded-xl bg-[#EAF2EE]/80 dark:bg-[#1D2C27] border border-[#C5DDD3] dark:border-[#2E4A3F] flex items-center justify-between gap-3 text-xs">
              <div className="min-w-0 flex items-center gap-2 text-[#18221E] dark:text-[#EEF3F0]">
                <CornerDownRight className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A] shrink-0" />
                <span className="truncate">
                  Đang trả lời <strong>{replyTarget.authorName}</strong>:{' '}
                  <span className="text-[#52605A] dark:text-[#9EB0A8] italic">
                    “{replyTarget.excerpt}”
                  </span>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                className="p-1 rounded-md text-[#52605A] dark:text-[#9EB0A8] hover:bg-white/60 dark:hover:bg-[#222B28] shrink-0"
                aria-label="Hủy trả lời"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex gap-2">
            <input
              ref={inputRef}
              type="text"
              maxLength={1500}
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder={
                replyTarget
                  ? `Viết phản hồi cho ${replyTarget.authorName}...`
                  : 'Viết bình luận...'
              }
              className="min-w-0 flex-1 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm text-[#18221E] dark:text-[#EEF3F0]"
            />
            <button
              type="submit"
              disabled={sending || !commentText.trim()}
              className="px-4 py-2.5 min-h-[44px] rounded-xl site-btn-primary text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{replyTarget ? 'Trả lời' : 'Gửi'}</span>
            </button>
          </form>
        </div>
      ) : (
        <div className="p-4 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">
            Đăng nhập để để lại bình luận hoặc thả tim cho bài viết này.
          </p>
          <button
            type="button"
            onClick={() => onOpenAuth('Đăng nhập để bình luận bài viết.')}
            className="px-3.5 py-2 rounded-xl site-btn-primary text-xs font-medium whitespace-nowrap"
          >
            Đăng nhập
          </button>
        </div>
      )}

      {loading ? (
        <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">Đang tải bình luận...</p>
      ) : error ? (
        <div className="p-4 rounded-xl border border-[#ECCAC7] dark:border-[#543130] bg-[#FDF5F4] dark:bg-[#332020] flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[#B55654] dark:text-[#E58E87]">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="px-3 py-1.5 rounded-lg site-btn-primary text-xs font-medium whitespace-nowrap"
          >
            Thử tải lại
          </button>
        </div>
      ) : comments.length === 0 ? (
        <p className="text-xs text-[#52605A] dark:text-[#9EB0A8] py-2">
          Chưa có bình luận nào.
        </p>
      ) : (
        <ul className="divide-y site-hairline">
          {rootComments.map((root) => {
            const replies = repliesByRootId.get(root.id) || [];
            return (
              <li key={root.id}>
                {renderCommentItem(root, root.id, false)}
                {replies.length > 0 && (
                  <div className="ml-4 sm:ml-8 px-3 sm:px-4 mb-3 rounded-xl bg-[#F6F8F7]/75 dark:bg-[#141A18]/75 border site-hairline divide-y site-hairline">
                    {replies.map((reply) => renderCommentItem(reply, root.id, true))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
