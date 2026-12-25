import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { autoUpdate, flip, offset, shift, size, useFloating } from '@floating-ui/react';
import {
  Bell,
  Bookmark,
  Check,
  CheckCheck,
  Heart,
  Lightbulb,
  MessageCircle,
  Settings,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import type { AppNotification, NotificationType } from '../shared/moods';
import { UserAvatar } from './AuthMedia';
import { RefreshButton } from './RefreshButton';

type FilterKind = 'all' | NotificationType;

function formatRelativeTimeVi(isoDate: string): string {
  const ts = Date.parse(isoDate);
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return 'Vừa xong';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} giờ trước`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Hôm qua';
  if (diffDays < 7) return `${diffDays} ngày trước`;
  return new Date(ts).toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function getNotificationMessage(n: AppNotification): string {
  if (n.type === 'comment_like') return 'đã thích bình luận của bạn';
  if (n.type === 'post_bookmark') return 'đã lưu bài viết của bạn';
  if (n.type === 'comment') return 'đã bình luận bài viết của bạn';
  if (n.type === 'reply') return 'đã trả lời bình luận của bạn';
  if (n.type === 'follow') return 'đã bắt đầu theo dõi bạn';
  if (n.type === 'system') return 'đã phản hồi ý tưởng của bạn';
  return 'đã thích bài viết của bạn';
}

export function NotificationBell({
  compact = false,
  onOpenChange,
  externalCloseKey = 0,
}: {
  compact?: boolean;
  onOpenChange?: (open: boolean) => void;
  externalCloseKey?: number;
}) {
  const {
    user,
    notifications,
    unreadNotificationCount,
    notificationsLoading,
    refreshNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    updateNotificationPrefs,
    openCommunityPost,
    openIdeaModal,
    navigate,
    showToast,
    readingPanelOpen,
  } = useApp();

  const [open, setOpen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [filter, setFilter] = useState<FilterKind>('all');
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  const prevOpenRef = useRef(false);

  const { refs: floatingRefs, floatingStyles } = useFloating({
    open: open && isDesktop,
    onOpenChange: setOpen,
    placement: 'bottom-end',
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(8),
      flip({ padding: 12 }),
      shift({ padding: 12 }),
      size({
        padding: 12,
        apply({ availableHeight, elements }) {
          elements.floating.style.setProperty('--notif-max-h', `${Math.max(260, availableHeight)}px`);
        },
      }),
    ],
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  onOpenChangeRef.current = onOpenChange;

  useEffect(() => {
    if (prevOpenRef.current !== open) {
      prevOpenRef.current = open;
      onOpenChangeRef.current?.(open);
    }
  }, [open]);

  useBodyScrollLock(compact && open);

  useEffect(() => {
    if (readingPanelOpen && open) {
      setOpen(false);
    }
  }, [open, readingPanelOpen]);

  useEffect(() => {
    if (externalCloseKey > 0) {
      setOpen(false);
    }
  }, [externalCloseKey]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (!user) return null;

  const filtered =
    filter === 'all'
      ? notifications
      : filter === 'comment'
        ? notifications.filter((n) => n.type === 'comment' || n.type === 'reply')
        : notifications.filter((n) => n.type === filter);

  const handleOpenNotification = (n: AppNotification) => {
    if (!n.isRead) {
      markNotificationRead(n.id);
    }
    if (!n.entryId) {
      if (n.type === 'system') {
        setOpen(false);
        openIdeaModal();
        return;
      }
      if (n.type === 'follow') {
        setOpen(false);
        if (n.actorId) {
          navigate('profile', { profileUserId: n.actorId });
        }
        return;
      }
      showToast('Bài viết hoặc bình luận liên quan đã được gỡ bỏ.', 'info');
      return;
    }
    setOpen(false);
    openCommunityPost(
      n.entryId,
      n.type === 'comment_like' || n.type === 'comment' || n.type === 'reply' ? n.commentId : null
    );
  };

  const prefs = user.notificationPrefs;

  const togglePref = (key: keyof typeof prefs) => {
    updateNotificationPrefs({
      ...prefs,
      [key]: !prefs[key],
    });
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={floatingRefs.setReference}
        type="button"
        aria-expanded={open}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) {
            setShowSettings(false);
            refreshNotifications();
          }
        }}
        className={`relative flex items-center justify-center rounded-xl transition-colors active:scale-[0.97] ${
          compact
            ? 'min-w-[32px] min-[400px]:min-w-[40px] min-h-[44px] text-[#52605A] dark:text-[#9EB0A8]'
            : 'min-w-[40px] min-h-[40px] bg-white/95 dark:bg-[#19201E] border border-[#DCE4DF] dark:border-[#2B3632] text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28]'
        }`}
        aria-label={`Thông báo${unreadNotificationCount > 0 ? ` (${unreadNotificationCount} chưa đọc)` : ''}`}
      >
        <Bell className={compact ? 'w-[18px] h-[18px]' : 'w-4 h-4'} />
        {unreadNotificationCount > 0 && (
          <>
            <span
              className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#C9685D] text-white text-[10px] font-semibold font-mono-nums flex items-center justify-center shadow-xs"
              aria-hidden="true"
            >
              {unreadNotificationCount > 99 ? '99+' : unreadNotificationCount}
            </span>
          </>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <>
            {/* Mobile backdrop */}
            {!isDesktop && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.14 }}
                onClick={() => setOpen(false)}
                className="fixed inset-0 z-40 bg-black/35 backdrop-blur-[1px]"
              />
            )}

            <div
              ref={isDesktop ? floatingRefs.setFloating : undefined}
              style={isDesktop ? floatingStyles : undefined}
              className={
                isDesktop
                  ? 'z-50'
                  : 'fixed inset-x-3 top-14 z-50'
              }
            >
            <motion.div
              initial={{ opacity: 0, y: 6, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4, scale: 0.96 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className={`flex flex-col rounded-2xl bg-white dark:bg-[#19201E] border border-[#DCE4DF] dark:border-[#2B3632] shadow-lg shadow-black/10 dark:shadow-black/35 overflow-hidden ${
                isDesktop
                  ? 'origin-top-right w-[410px] max-h-[min(540px,var(--notif-max-h,calc(100dvh-5.5rem)))]'
                  : 'origin-top w-full max-h-[calc(100dvh-5rem)]'
              }`}
            >
              {/* Header */}
              <div className="px-4 py-3.5 border-b border-[#DCE4DF] dark:border-[#2B3632] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="font-serif-display text-base font-semibold text-[#18221E] dark:text-[#EEF3F0] whitespace-nowrap">
                    {showSettings ? 'Cài đặt thông báo' : 'Thông báo'}
                  </h2>
                  {!showSettings && unreadNotificationCount > 0 && (
                    <span className="text-xs font-mono-nums text-[#B55654] dark:text-[#E58E87] whitespace-nowrap">
                      · {unreadNotificationCount} mới
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {!showSettings && (
                    <RefreshButton
                      compact
                      label="Làm mới"
                      onRefresh={() => refreshNotifications({ silent: false, throwOnError: true })}
                      ariaLabel="Làm mới danh sách thông báo"
                    />
                  )}
                  {!showSettings && unreadNotificationCount > 0 && (
                    <button
                      type="button"
                      onClick={() => markAllNotificationsRead()}
                      className="px-2.5 py-1.5 min-h-[34px] rounded-lg text-[11px] font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28] inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                      <span>Đọc tất cả</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowSettings((v) => !v)}
                    className={`p-2 min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center transition-colors ${
                      showSettings
                        ? 'bg-[#EBF0ED] dark:bg-[#222B28] text-[#18221E] dark:text-[#EEF3F0]'
                        : 'text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28]'
                    }`}
                    aria-label="Cài đặt thông báo"
                    title="Cài đặt thông báo"
                  >
                    <Settings className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="md:hidden p-2 min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-[#52605A] dark:text-[#9EB0A8]"
                    aria-label="Đóng thông báo"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <AnimatePresence mode="wait" initial={false}>
              {showSettings ? (
                <motion.div
                  key="notif-settings"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  className="p-4 space-y-3 overflow-y-auto overscroll-contain"
                >
                  {[
                    {
                      key: 'inAppEnabled' as const,
                      label: 'Nhận thông báo trong website',
                      desc: 'Hiển thị thông báo tương tác ở biểu tượng chuông.',
                    },
                    {
                      key: 'postLikes' as const,
                      label: 'Lượt thích bài viết',
                      desc: 'Thông báo khi có người thả tim bài viết của bạn.',
                    },
                    {
                      key: 'comments' as const,
                      label: 'Lượt bình luận bài viết',
                      desc: 'Thông báo khi có người bình luận dưới bài viết của bạn.',
                    },
                    {
                      key: 'commentLikes' as const,
                      label: 'Lượt thích bình luận',
                      desc: 'Thông báo khi có người thích bình luận bạn viết.',
                    },
                    {
                      key: 'postBookmarks' as const,
                      label: 'Lượt lưu bài viết',
                      desc: 'Thông báo khi có người lưu bài viết của bạn.',
                    },
                    {
                      key: 'soundEnabled' as const,
                      label: 'Âm thanh thông báo',
                      desc: 'Phát âm báo khi có thông báo mới.',
                    },
                  ].map((item) => {
                    const checked = prefs[item.key] ?? true;
                    const disabled = item.key !== 'inAppEnabled' && !prefs.inAppEnabled;
                    return (
                      <label
                        key={item.key}
                        className={`flex items-center justify-between gap-3 p-3 rounded-xl border border-[#DCE4DF] dark:border-[#2B3632] bg-[#F6F8F7]/80 dark:bg-[#111615] cursor-pointer ${
                          disabled ? 'opacity-50' : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                            {item.label}
                          </p>
                          <p className="text-[11px] text-[#52605A] dark:text-[#9EB0A8]">
                            {item.desc}
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          disabled={disabled}
                          checked={checked}
                          onChange={() => togglePref(item.key)}
                          className="w-4 h-4 accent-[#4C7E6D] shrink-0"
                        />
                      </label>
                    );
                  })}
                  <p className="text-[11px] text-[#52605A] dark:text-[#9EB0A8] leading-relaxed pt-1">
                    Thông báo chỉ hiển thị trực tiếp trên website, không tự gửi email hay thông báo ra ngoài thiết bị.
                  </p>
                </motion.div>
              ) : (
                <motion.div
                  key="notif-list-shell"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  className="flex flex-col min-h-0 flex-1 overflow-hidden"
                >
                  {/* Category Filter Tabs */}
                  <div className="px-4 border-b border-[#DCE4DF] dark:border-[#2B3632] flex items-center gap-4 overflow-x-auto no-scrollbar shrink-0">
                    {(
                      [
                        { id: 'all', label: 'Tất cả' },
                        { id: 'post_like', label: 'Thích bài' },
                        { id: 'comment', label: 'Bình luận' },
                        { id: 'comment_like', label: 'Thích bình luận' },
                        { id: 'post_bookmark', label: 'Lưu bài' },
                        { id: 'follow', label: 'Theo dõi' },
                      ] as { id: FilterKind; label: string }[]
                    ).map((tab) => {
                      const active = filter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setFilter(tab.id)}
                          className={`relative py-2.5 min-h-[38px] text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? 'text-[#18221E] dark:text-[#EEF3F0]'
                              : 'text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0]'
                          }`}
                        >
                          {tab.label}
                          {active && (
                            <motion.span
                              layoutId="notif-tab-underline"
                              transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                              className="absolute left-0 right-0 bottom-0 h-[2px] rounded-full bg-[var(--accent-sage-deep)]"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Notifications List */}
                  <div className="overflow-y-auto overscroll-contain flex-1">
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.div
                        key={filter}
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, transition: { duration: 0.08 } }}
                        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                        className={
                          filtered.length > 0 && !(notificationsLoading && notifications.length === 0)
                            ? 'divide-y divide-[#DCE4DF]/70 dark:divide-[#2B3632]'
                            : undefined
                        }
                      >
                    {notificationsLoading && notifications.length === 0 ? (
                      <div className="p-6 space-y-3">
                        <div className="h-14 rounded-xl bg-[#EBF0ED] dark:bg-[#222B28] animate-pulse" />
                        <div className="h-14 rounded-xl bg-[#EBF0ED] dark:bg-[#222B28] animate-pulse" />
                      </div>
                    ) : filtered.length === 0 ? (
                      <div className="py-12 px-6 text-center">
                        <Bell className="w-7 h-7 text-[#6E7D76] mx-auto mb-2.5 opacity-70" />
                        <p className="text-sm font-medium text-[#18221E] dark:text-[#EEF3F0]">
                          Chưa có thông báo nào
                        </p>
                        <p className="mt-1 text-xs text-[#52605A] dark:text-[#9EB0A8]">
                          Khi có người thích, bình luận hoặc lưu chia sẻ của bạn, thông báo sẽ hiện tại đây.
                        </p>
                      </div>
                    ) : (
                      filtered.map((n) => {
                        const isBookmark = n.type === 'post_bookmark';
                        const isComment = n.type === 'comment' || n.type === 'reply';
                        const isFollow = n.type === 'follow';
                        const isSystem = n.type === 'system';
                        return (
                          <div
                            key={n.id}
                            className={`p-3.5 transition-colors flex items-start gap-3 ${
                              !n.isRead
                                ? 'bg-[#EBF0ED]/65 dark:bg-[#222B28]'
                                : 'hover:bg-[#F6F8F7] dark:hover:bg-[#1E2623]'
                            }`}
                          >
                            {/* Actor Avatar + Interaction Mini Icon */}
                            <button
                              type="button"
                              onClick={() => handleOpenNotification(n)}
                              className="relative shrink-0 mt-0.5"
                            >
                              <UserAvatar
                                avatarId={n.actor.avatarId}
                                name={n.actor.displayName}
                                sizeClass="w-10 h-10"
                                thumb
                              />
                              <span
                                className={`absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full border border-white dark:border-[#19201E] flex items-center justify-center ${
                                  isBookmark || isComment || isFollow || isSystem
                                    ? 'bg-[#4C7E6D] text-white'
                                    : 'bg-[#C9685D] text-white'
                                }`}
                                aria-hidden="true"
                              >
                                {isBookmark ? (
                                  <Bookmark className="w-2.5 h-2.5 fill-current" />
                                ) : isComment ? (
                                  <MessageCircle className="w-2.5 h-2.5 fill-current" />
                                ) : isFollow ? (
                                  <UserPlus className="w-2.5 h-2.5" />
                                ) : isSystem ? (
                                  <Lightbulb className="w-2.5 h-2.5" />
                                ) : (
                                  <Heart className="w-2.5 h-2.5 fill-current" />
                                )}
                              </span>
                            </button>

                            {/* Notification Text & Controls */}
                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => handleOpenNotification(n)}
                                className="text-left block w-full"
                              >
                                <p className="text-xs leading-relaxed text-[#18221E] dark:text-[#EEF3F0]">
                                  <span className="font-semibold">{n.actor.displayName}</span>{' '}
                                  <span>{getNotificationMessage(n)}</span>
                                </p>

                                {(n.type === 'comment_like' || n.type === 'comment' || n.type === 'reply' || n.type === 'system') && n.commentExcerpt && (
                                  <p className="mt-1 text-[11px] text-[#52605A] dark:text-[#9EB0A8] italic line-clamp-2">
                                    “{n.commentExcerpt}”
                                  </p>
                                )}

                                {n.type !== 'comment_like' && n.postTitle && (
                                  <p className="mt-0.5 text-[11px] text-[#52605A] dark:text-[#9EB0A8] truncate">
                                    {n.postTitle}
                                  </p>
                                )}
                              </button>

                              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[11px] font-mono-nums text-[#6E7D76] dark:text-[#9EB0A8] inline-flex items-center gap-1.5">
                                  {!n.isRead && (
                                    <span
                                      className="w-1.5 h-1.5 rounded-full bg-[#C9685D]"
                                      aria-label="Chưa đọc"
                                    />
                                  )}
                                  <span>{formatRelativeTimeVi(n.createdAt)}</span>
                                </span>

                                <div className="flex items-center gap-1">
                                  {n.entryId ? (
                                    <button
                                      type="button"
                                      onClick={() => handleOpenNotification(n)}
                                      className="px-2 py-1 rounded-md text-[11px] font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:bg-[#EBF0ED]/80 dark:hover:bg-[#222B28] whitespace-nowrap"
                                    >
                                      {n.type === 'comment_like' || n.type === 'comment' || n.type === 'reply'
                                        ? 'Xem bình luận'
                                        : 'Xem bài viết'}
                                    </button>
                                  ) : (
                                    n.type === 'system' ? (
                                      <button
                                        type="button"
                                        onClick={() => handleOpenNotification(n)}
                                        className="px-2 py-1 rounded-md text-[11px] font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:bg-[#EBF0ED]/80 dark:hover:bg-[#222B28] whitespace-nowrap"
                                      >
                                        Xem phản hồi
                                      </button>
                                    ) : (
                                      n.type === 'follow' &&
                                      n.actorId && (
                                        <button
                                          type="button"
                                          onClick={() => handleOpenNotification(n)}
                                          className="px-2 py-1 rounded-md text-[11px] font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:bg-[#EBF0ED]/80 dark:hover:bg-[#222B28] whitespace-nowrap"
                                        >
                                          Xem trang cá nhân
                                        </button>
                                      )
                                    )
                                  )}

                                  {!n.isRead && (
                                    <button
                                      type="button"
                                      onClick={() => markNotificationRead(n.id)}
                                      className="p-1.5 rounded-md text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED]/80 dark:hover:bg-[#222B28]"
                                      aria-label="Đánh dấu đã đọc"
                                      title="Đánh dấu đã đọc"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => deleteNotification(n.id)}
                                    className="p-1.5 rounded-md text-[#6E7D76] dark:text-[#9EB0A8] hover:text-[#B55654] dark:hover:text-[#E58E87] hover:bg-[#FDF5F4] dark:hover:bg-[#332020]"
                                    aria-label="Xóa thông báo"
                                    title="Xóa thông báo"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                      </motion.div>
                    </AnimatePresence>
                  </div>
                </motion.div>
              )}
              </AnimatePresence>
            </motion.div>
            </div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
