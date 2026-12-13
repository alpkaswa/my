import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Search,
  Heart,
  MessageCircle,
  Bookmark,
  Flag,
  PenLine,
  X,
  Trash2,
  Send,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  AlertCircle,
  Download,
  Copy,
  MessageSquare,
  Users,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { formatVietnameseDateFull } from '../lib/api';
import { getFriendlyFirebaseErrorMessage } from '../lib/firebase';
import { exportQuoteCardPng, formatQuoteCopyText } from '../lib/quoteCardExport';
import {
  addPostComment,
  deletePostComment,
  fetchCommunityFeed,
  fetchCommunityPostDetail,
  fetchPublicProfilesDirectory,
  submitContentReport,
  toggleCommentLike,
  togglePostBookmark,
  togglePostLike,
} from '../lib/firebaseService';
import {
  MOOD_LIST,
  MOOD_MAP,
  SUGGESTED_TAGS,
  type CommunityPost,
  type PostComment,
  type PublicMemberSummary,
} from '../shared/moods';
import { PublicMediaImage, UserAvatar } from '../components/AuthMedia';
import { getReadingWidthClass } from '../components/PageBackgroundLayer';
import { RefreshButton } from '../components/RefreshButton';

type FeedTab = 'latest' | 'featured' | 'most_liked' | 'saved';

export function CommunityPage() {
  const {
    user,
    navigate,
    openAuthModal,
    readingPrefs,
    setReadingPanelOpen,
    appearance,
    branding,
    pendingPostTarget,
    clearPendingPostTarget,
    communityVersion,
    profileVersion,
    refreshSiteConfig,
    refreshSiteMusic,
    refreshNotifications,
    openMessages,
    showToast,
    confirmAction,
  } = useApp();

  const [tab, setTab] = useState<FeedTab>('latest');

  useEffect(() => {
    if (!user && tab === 'saved') {
      setTab('latest');
      setPage(1);
    }
  }, [tab, user]);
  const [query, setQuery] = useState('');
  const [moodFilter, setMoodFilter] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [page, setPage] = useState(1);

  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [feedError, setFeedError] = useState<string | null>(null);

  // Reading & Comments Modal
  const [activePost, setActivePost] = useState<CommunityPost | null>(null);
  const [deletedPostNotice, setDeletedPostNotice] = useState<string | null>(null);
  const [exportingCard, setExportingCard] = useState(false);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentsError, setCommentsError] = useState<string | null>(null);
  const [commentText, setCommentText] = useState('');
  const [sendingComment, setSendingComment] = useState(false);
  const [highlightedCommentId, setHighlightedCommentId] = useState<string | null>(null);

  // Report Modal
  const [reportTarget, setReportTarget] = useState<{
    type: 'post' | 'comment';
    id: string;
    label: string;
  } | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [sendingReport, setSendingReport] = useState(false);

  const [communityMembers, setCommunityMembers] = useState<PublicMemberSummary[]>([]);

  const feedReqSeqRef = useRef(0);
  const detailReqSeqRef = useRef(0);

  const hasCustomBg = !appearance.useSharedBg
    ? appearance.communityBgType !== 'default'
    : appearance.homeBgType !== 'default';

  const fetchFeed = useCallback(
    async (silent = false, options?: { throwOnError?: boolean }) => {
      const reqSeq = ++feedReqSeqRef.current;
      setFeedError(null);
      if (!silent) setLoading(true);
      try {
        const res = await fetchCommunityFeed({
          viewerId: user?.id ?? null,
          tab,
          page,
          limit: 8,
          q: query.trim() || undefined,
          mood: moodFilter || undefined,
          tag: tagFilter.trim() || undefined,
          from: fromDate || undefined,
          to: toDate || undefined,
        });

        if (reqSeq !== feedReqSeqRef.current) return;
        setPosts(res.posts);
        setTotal(res.total);
        setTotalPages(res.totalPages);
      } catch (err) {
        if (reqSeq !== feedReqSeqRef.current) return;
        const msg = getFriendlyFirebaseErrorMessage(err, 'Không thể tải bài viết cộng đồng.');
        setFeedError(msg);
        if (options?.throwOnError) {
          throw err;
        }
        if (!silent) {
          showToast(msg, 'error');
        }
      } finally {
        if (!silent && reqSeq === feedReqSeqRef.current) setLoading(false);
      }
    },
    [fromDate, moodFilter, page, query, showToast, tab, tagFilter, toDate, user?.id]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchFeed(false);
    }, 180);
    return () => clearTimeout(timer);
  }, [fetchFeed]);

  useEffect(() => {
    let active = true;
    fetchPublicProfilesDirectory(null, 12)
      .then((list) => {
        if (active) setCommunityMembers(list);
      })
      .catch(() => {
        // Silent best-effort directory load
      });
    return () => {
      active = false;
    };
  }, [profileVersion, user?.id]);

  const activePostIdRef = useRef<string | null>(null);
  useEffect(() => {
    activePostIdRef.current = activePost?.id ?? null;
  }, [activePost?.id]);

  const closePostModal = useCallback(() => {
    activePostIdRef.current = null;
    detailReqSeqRef.current += 1;
    setActivePost(null);
    setDeletedPostNotice(null);
    setComments([]);
    setCommentsError(null);
    setLoadingComments(false);
    setHighlightedCommentId(null);
  }, []);

  useEffect(() => {
    if (communityVersion === 0 && profileVersion === 0) return;
    fetchFeed(true);
    const openId = activePostIdRef.current;
    if (openId) {
      const reqSeq = detailReqSeqRef.current;
      fetchCommunityPostDetail(openId, user?.id ?? null, user?.role === 'admin')
        .then((res) => {
          if (activePostIdRef.current === openId && detailReqSeqRef.current === reqSeq) {
            setDeletedPostNotice(null);
            setCommentsError(null);
            setActivePost(res.post);
            setComments(res.comments);
          }
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : '';
          if (
            activePostIdRef.current === openId &&
            detailReqSeqRef.current === reqSeq &&
            /không còn tồn tại|không còn công khai|đã được ẩn/i.test(msg)
          ) {
            setDeletedPostNotice(msg || 'Bài viết này không còn tồn tại hoặc đã bị gỡ bỏ.');
            setComments([]);
            setPosts((prev) => prev.filter((p) => p.id !== openId));
            setTotal((prev) => Math.max(0, prev - 1));
          }
        });
    }
  }, [communityVersion, profileVersion, fetchFeed, user?.id, user?.role]);

  useEffect(() => {
    if (!user) return;
    setPosts((prev) =>
      prev.map((p) =>
        p.author.id === user.id
          ? {
              ...p,
              author: {
                ...p.author,
                avatarId: user.avatarId,
                displayName: user.displayName,
              },
            }
          : p
      )
    );
    setActivePost((prev) =>
      prev && prev.author.id === user.id
        ? {
            ...prev,
            author: {
              ...prev.author,
              avatarId: user.avatarId,
              displayName: user.displayName,
            },
          }
        : prev
    );
    setComments((prev) =>
      prev.map((c) =>
        c.author.id === user.id
          ? {
              ...c,
              author: {
                ...c.author,
                avatarId: user.avatarId,
                displayName: user.displayName,
              },
            }
          : c
      )
    );
  }, [user?.id, user?.avatarId, user?.displayName]);

  useBodyScrollLock(Boolean(activePost || reportTarget));

  useEffect(() => {
    if (!activePost && !reportTarget) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (reportTarget) {
          setReportTarget(null);
        } else {
          closePostModal();
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('keydown', handleKey);
    };
  }, [activePost, closePostModal, reportTarget]);

  useEffect(() => {
    setReportReason('');
  }, [reportTarget?.type, reportTarget?.id]);

  // Open post & scroll to comment when deep-linked from a notification
  useEffect(() => {
    if (!pendingPostTarget) return;
    const { postId, commentId } = pendingPostTarget;
    clearPendingPostTarget();

    const reqSeq = ++detailReqSeqRef.current;
    activePostIdRef.current = postId;
    setDeletedPostNotice(null);
    setCommentsError(null);
    setLoadingComments(true);
    setComments([]);

    const matchedInFeed = posts.find((p) => p.id === postId);
    if (matchedInFeed) {
      setActivePost(matchedInFeed);
    }

    fetchCommunityPostDetail(postId, user?.id ?? null, user?.role === 'admin')
      .then((res) => {
        if (detailReqSeqRef.current !== reqSeq || activePostIdRef.current !== postId) return;
        setDeletedPostNotice(null);
        setCommentsError(null);
        setActivePost(res.post);
        setComments(res.comments);
        if (commentId) {
          setHighlightedCommentId(commentId);
          setTimeout(() => {
            const el = document.getElementById(`comment-${commentId}`);
            el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }, 180);
          setTimeout(() => {
            setHighlightedCommentId((curr) => (curr === commentId ? null : curr));
          }, 4200);
        }
      })
      .catch((err) => {
        if (detailReqSeqRef.current !== reqSeq || activePostIdRef.current !== postId) return;
        const rawMsg = err instanceof Error ? err.message : '';
        if (/không còn tồn tại|không còn công khai|đã được ẩn/i.test(rawMsg)) {
          setPosts((prev) => prev.filter((p) => p.id !== postId));
          showToast(
            rawMsg || 'Bài viết hoặc bình luận liên quan không còn tồn tại hoặc đã chuyển sang riêng tư.',
            'info'
          );
          if (matchedInFeed) {
            setDeletedPostNotice(rawMsg);
          } else {
            activePostIdRef.current = null;
          }
        } else {
          const friendly = getFriendlyFirebaseErrorMessage(err, 'Không thể tải bài viết và bình luận.');
          setCommentsError(friendly);
          showToast(friendly, 'error');
        }
      })
      .finally(() => {
        if (detailReqSeqRef.current === reqSeq) {
          setLoadingComments(false);
        }
      });
  }, [clearPendingPostTarget, pendingPostTarget, posts, showToast, user?.id, user?.role]);

  const openPostDetail = async (post: CommunityPost) => {
    const reqSeq = ++detailReqSeqRef.current;
    activePostIdRef.current = post.id;
    setDeletedPostNotice(null);
    setCommentsError(null);
    setActivePost(post);
    setLoadingComments(true);
    setComments([]);
    setHighlightedCommentId(null);
    try {
      const res = await fetchCommunityPostDetail(
        post.id,
        user?.id ?? null,
        user?.role === 'admin'
      );
      if (detailReqSeqRef.current === reqSeq && activePostIdRef.current === post.id) {
        setDeletedPostNotice(null);
        setCommentsError(null);
        setActivePost(res.post);
        setComments(res.comments);
      }
    } catch (err) {
      if (detailReqSeqRef.current !== reqSeq || activePostIdRef.current !== post.id) return;
      const msg = err instanceof Error ? err.message : '';
      if (/không còn tồn tại|không còn công khai|đã được ẩn/i.test(msg)) {
        setPosts((prev) => prev.filter((p) => p.id !== post.id));
        setTotal((prev) => Math.max(0, prev - 1));
        setDeletedPostNotice(msg || 'Bài viết này không còn tồn tại hoặc đã bị gỡ bỏ.');
        setComments([]);
      } else {
        const friendly = getFriendlyFirebaseErrorMessage(err, 'Không thể tải bình luận của bài viết.');
        setCommentsError(friendly);
        showToast(friendly, 'error');
      }
    } finally {
      if (detailReqSeqRef.current === reqSeq) {
        setLoadingComments(false);
      }
    }
  };

  const handleManualRefresh = useCallback(async () => {
    const tasks: Promise<unknown>[] = [
      fetchFeed(false, { throwOnError: true }),
      refreshSiteConfig({ throwOnError: true }),
      refreshSiteMusic({ throwOnError: true }),
    ];
    if (user) {
      tasks.push(refreshNotifications({ silent: true, throwOnError: true }));
    }
    const openId = activePostIdRef.current;
    if (openId && !deletedPostNotice) {
      const reqSeq = detailReqSeqRef.current;
      tasks.push(
        fetchCommunityPostDetail(openId, user?.id ?? null, user?.role === 'admin')
          .then((res) => {
            if (activePostIdRef.current === openId && detailReqSeqRef.current === reqSeq) {
              setDeletedPostNotice(null);
              setCommentsError(null);
              setActivePost(res.post);
              setComments(res.comments);
            }
          })
          .catch((err) => {
            const msg = err instanceof Error ? err.message : '';
            if (/không còn tồn tại|không còn công khai|đã được ẩn/i.test(msg)) {
              if (activePostIdRef.current === openId && detailReqSeqRef.current === reqSeq) {
                setDeletedPostNotice(msg || 'Bài viết này không còn tồn tại hoặc đã bị gỡ bỏ.');
                setComments([]);
                setPosts((prev) => prev.filter((p) => p.id !== openId));
                setTotal((prev) => Math.max(0, prev - 1));
              }
              return;
            }
            throw err;
          })
      );
    }
    await Promise.all(tasks);
  }, [
    deletedPostNotice,
    fetchFeed,
    refreshNotifications,
    refreshSiteConfig,
    refreshSiteMusic,
    user,
  ]);

  const handleToggleLike = async (post: CommunityPost) => {
    if (!user) {
      openAuthModal('Đăng nhập để thích bài viết này.');
      return;
    }
    try {
      const res = await togglePostLike(post.id, user);
      setPosts((prev) =>
        prev.map((p) =>
          p.id === post.id ? { ...p, likedByMe: res.liked, likesCount: res.likesCount } : p
        )
      );
      if (activePost?.id === post.id) {
        setActivePost((prev) =>
          prev ? { ...prev, likedByMe: res.liked, likesCount: res.likesCount } : null
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể thả tim bài viết.', 'error');
    }
  };

  const handleToggleBookmark = async (post: CommunityPost) => {
    if (!user) {
      openAuthModal('Đăng nhập để lưu lại những bài viết bạn yêu thích.');
      return;
    }
    try {
      const res = await togglePostBookmark(post.id, user);
      setPosts((prev) => {
        const updated = prev.map((p) =>
          p.id === post.id ? { ...p, bookmarkedByMe: res.bookmarked } : p
        );
        return tab === 'saved' && !res.bookmarked
          ? updated.filter((p) => p.id !== post.id)
          : updated;
      });
      if (tab === 'saved' && !res.bookmarked) {
        setTotal((t) => Math.max(0, t - 1));
      }
      if (activePost?.id === post.id) {
        setActivePost((prev) => (prev ? { ...prev, bookmarkedByMe: res.bookmarked } : null));
      }
      showToast(
        res.bookmarked ? 'Đã lưu bài viết vào danh sách yêu thích.' : 'Đã bỏ lưu bài viết.',
        'info'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể lưu bài viết.', 'error');
    }
  };

  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePost) return;
    if (!user) {
      openAuthModal('Đăng nhập để gửi bình luận.');
      return;
    }
    if (!commentText.trim()) return;
    setSendingComment(true);
    try {
      const res = await addPostComment(activePost.id, commentText.trim(), user);
      setComments((prev) => [...prev, res.comment]);
      setCommentText('');
      setActivePost((prev) => (prev ? { ...prev, commentsCount: res.commentsCount } : null));
      setPosts((prev) =>
        prev.map((p) =>
          p.id === activePost.id ? { ...p, commentsCount: res.commentsCount } : p
        )
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể gửi bình luận.', 'error');
    } finally {
      setSendingComment(false);
    }
  };

  const handleToggleCommentLike = async (comment: PostComment) => {
    if (!activePost) return;
    if (!user) {
      openAuthModal('Đăng nhập để thích bình luận này.');
      return;
    }
    try {
      const res = await toggleCommentLike(activePost.id, comment.id, user);
      setComments((prev) =>
        prev.map((c) =>
          c.id === comment.id ? { ...c, likedByMe: res.liked, likesCount: res.likesCount } : c
        )
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể thích bình luận.', 'error');
    }
  };

  const handleDeleteComment = (comment: PostComment) => {
    if (!activePost) return;
    const entryId = activePost.id;
    confirmAction({
      title: 'Xóa bình luận này?',
      description: 'Bình luận sẽ được gỡ bỏ khỏi bài viết.',
      confirmLabel: 'Xóa bình luận',
      dangerous: true,
      onConfirm: async () => {
        const res = await deletePostComment(entryId, comment.id);
        setComments((prev) => prev.filter((c) => c.id !== comment.id));
        setActivePost((prev) => (prev ? { ...prev, commentsCount: res.commentsCount } : null));
        setPosts((prev) =>
          prev.map((p) =>
            p.id === entryId ? { ...p, commentsCount: res.commentsCount } : p
          )
        );
        showToast('Đã xóa bình luận.', 'info');
      },
    });
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTarget) return;
    if (!user) {
      openAuthModal('Đăng nhập để báo cáo nội dung không phù hợp.');
      return;
    }
    if (reportReason.trim().length < 3) {
      showToast('Vui lòng nhập lý do báo cáo tối thiểu 3 ký tự.', 'error');
      return;
    }
    setSendingReport(true);
    try {
      await submitContentReport({
        reporterId: user.id,
        targetType: reportTarget.type,
        targetId: reportTarget.id,
        reason: reportReason.trim(),
      });
      setReportTarget(null);
      setReportReason('');
      showToast('Cảm ơn bạn. Báo cáo đã được gửi đến quản trị viên.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể gửi báo cáo.', 'error');
    } finally {
      setSendingReport(false);
    }
  };

  const handleSelectTab = (nextTab: FeedTab) => {
    if (nextTab === 'saved' && !user) {
      openAuthModal('Đăng nhập để xem lại những bài viết bạn đã lưu.');
      return;
    }
    setTab(nextTab);
    setPage(1);
  };

  const resetAllFilters = () => {
    setQuery('');
    setMoodFilter('');
    setTagFilter('');
    setFromDate('');
    setToDate('');
    setPage(1);
  };

  const readingModalWidth = getReadingWidthClass(readingPrefs.maxWidth);

  return (
    <div className="space-y-8 relative">
      {/* Editorial Masthead */}
      <div
        className={`${
          hasCustomBg
            ? 'site-paper-sheet rounded-2xl border p-6 sm:p-8'
            : 'pb-6 border-b site-hairline'
        } flex flex-col sm:flex-row sm:items-end justify-between gap-4`}
      >
        <div>
          <h1 className="font-serif-display text-3xl sm:text-4xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
            Cộng đồng
          </h1>
          <p className="mt-2 text-sm sm:text-base text-[#52605A] dark:text-[#9EB0A8] max-w-xl">
            Đọc và chia sẻ câu chuyện, tâm sự hằng ngày của mọi người.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <RefreshButton
            onRefresh={handleManualRefresh}
            ariaLabel="Làm mới danh sách bài viết cộng đồng"
          />
          <button
            type="button"
            onClick={() =>
              user
                ? navigate('diary')
                : openAuthModal('Đăng nhập để viết và chia sẻ bài mới.')
            }
            className="px-5 py-2.5 min-h-[44px] rounded-xl site-btn-primary text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap"
          >
            <PenLine className="w-4 h-4" />
            <span>Viết bài mới</span>
          </button>
        </div>
      </div>

      {/* Tabs + Search + Collapsible Filter Strip */}
      <section
        className={
          hasCustomBg
            ? 'site-paper-sheet rounded-2xl border p-5 space-y-4'
            : 'space-y-4'
        }
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b site-hairline pb-3">
          {/* Hairline Underline Tabs */}
          <div className="flex items-center gap-5 overflow-x-auto no-scrollbar -mx-1 px-1">
            {[
              { id: 'latest' as FeedTab, label: 'Mới nhất' },
              { id: 'featured' as FeedTab, label: 'Nổi bật' },
              { id: 'most_liked' as FeedTab, label: 'Được yêu thích' },
              { id: 'saved' as FeedTab, label: 'Đã lưu' },
            ].map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  className={`relative pb-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-[#18221E] dark:text-[#EEF3F0]'
                      : 'text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0]'
                  }`}
                >
                  {item.label}
                  {active && (
                    <motion.span
                      layoutId="community-tab-underline"
                      transition={{ type: 'spring', stiffness: 520, damping: 42, mass: 0.8 }}
                      className="absolute left-0 right-0 -bottom-[1px] h-[2px] bg-[#4C7E6D] dark:bg-[#62B89A]"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Search & Filter Toggle */}
          <div className="flex items-center gap-2 w-full lg:max-w-md">
            <div className="relative min-w-0 flex-1">
              <Search className="w-4 h-4 text-[#6E7D76] dark:text-[#9EB0A8] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Tìm tiêu đề, nội dung, tác giả, #thẻ..."
                className="w-full pl-10 pr-4 py-2 min-h-[42px] rounded-xl bg-white/95 dark:bg-[#19201E] border site-hairline text-sm text-[#18221E] dark:text-[#EEF3F0] placeholder:text-[#7E8D86] focus:outline-none focus:border-[#4C7E6D]"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              className={`px-3.5 py-2 min-h-[42px] rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                showFilters || moodFilter || tagFilter || fromDate || toDate
                  ? 'border-[#4C7E6D] bg-[#EAF2EE] dark:bg-[#1D2C27] text-[#18221E] dark:text-[#EEF3F0]'
                  : 'site-hairline bg-white/90 dark:bg-[#19201E] text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED]/60 dark:hover:bg-[#222B28]'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>Bộ lọc</span>
            </button>
          </div>
        </div>

        {/* Collapsible Filters */}
        <AnimatePresence initial={false}>
          {showFilters && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
            >
              <div className="rounded-2xl site-paper-sheet border p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] text-[#52605A] dark:text-[#9EB0A8] mb-1">
                      Theo cảm xúc
                    </label>
                    <select
                      value={moodFilter}
                      onChange={(e) => {
                        setMoodFilter(e.target.value);
                        setPage(1);
                      }}
                      className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-xs text-[#18221E] dark:text-[#EEF3F0]"
                    >
                      <option value="">Tất cả cảm xúc</option>
                      {MOOD_LIST.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.emoji} {m.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] text-[#52605A] dark:text-[#9EB0A8] mb-1">
                      Theo chủ đề
                    </label>
                    <select
                      value={tagFilter}
                      onChange={(e) => {
                        setTagFilter(e.target.value);
                        setPage(1);
                      }}
                      className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-xs text-[#18221E] dark:text-[#EEF3F0]"
                    >
                      <option value="">Tất cả chủ đề</option>
                      {SUGGESTED_TAGS.map((t) => (
                        <option key={t} value={t}>
                          #{t}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] text-[#52605A] dark:text-[#9EB0A8] mb-1">
                      Từ ngày
                    </label>
                    <input
                      type="date"
                      value={fromDate}
                      onChange={(e) => {
                        setFromDate(e.target.value);
                        setPage(1);
                      }}
                      className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-xs font-mono-nums text-[#18221E] dark:text-[#EEF3F0]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-[#52605A] dark:text-[#9EB0A8] mb-1">
                      Đến ngày
                    </label>
                    <input
                      type="date"
                      value={toDate}
                      onChange={(e) => {
                        setToDate(e.target.value);
                        setPage(1);
                      }}
                      className="w-full px-3 py-2 min-h-[40px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-xs font-mono-nums text-[#18221E] dark:text-[#EEF3F0]"
                    />
                  </div>
                </div>

                {(query || moodFilter || tagFilter || fromDate || toDate) && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className="text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:underline"
                    >
                      Đặt lại tất cả bộ lọc
                    </button>
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      {/* Desktop 2-Column Reading Canvas */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
        {/* Story Stream */}
        <div className="lg:col-span-8">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`${tab}-${page}-${loading ? 'loading' : feedError && posts.length === 0 ? 'error' : posts.length === 0 ? 'empty' : 'list'}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            >
          {loading ? (
            <div className="space-y-5">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-44 rounded-2xl site-paper-sheet border animate-pulse"
                />
              ))}
            </div>
          ) : feedError && posts.length === 0 ? (
            <div className="site-paper-sheet rounded-2xl border p-10 text-center space-y-3">
              <AlertCircle className="w-8 h-8 text-[#B55654] dark:text-[#E58E87] mx-auto" />
              <p className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                Không thể tải bài viết cộng đồng
              </p>
              <p className="text-sm text-[#52605A] dark:text-[#9EB0A8] max-w-md mx-auto">
                {feedError}
              </p>
              <button
                type="button"
                onClick={() => void fetchFeed(false)}
                className="px-5 py-2.5 min-h-[42px] rounded-xl site-btn-primary text-xs font-medium"
              >
                Thử lại
              </button>
            </div>
          ) : posts.length === 0 ? (
            <div className="site-paper-sheet rounded-2xl border p-10 text-center">
              <p className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                {tab === 'saved'
                  ? 'Bạn chưa lưu bài viết yêu thích nào'
                  : 'Chưa tìm thấy bài viết phù hợp'}
              </p>
              <p className="mt-2 text-sm text-[#52605A] dark:text-[#9EB0A8]">
                {tab === 'saved'
                  ? 'Nhấn nút Lưu ở các bài viết để xem lại sau.'
                  : 'Thử đổi từ khóa tìm kiếm hoặc viết bài chia sẻ đầu tiên.'}
              </p>
              {(query || moodFilter || tagFilter || fromDate || toDate) && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="mt-4 px-4 py-2 rounded-xl border site-hairline text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:bg-[#EBF0ED]/60 dark:hover:bg-[#222B28]"
                >
                  Xóa bộ lọc hiện tại
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              {posts.map((post, idx) => {
                const isLead = page === 1 && idx === 0;
                const firstMood = post.moods[0] ? MOOD_MAP[post.moods[0]] : null;
                const moodText = post.moods
                  .map((m) => (MOOD_MAP[m] ? `${MOOD_MAP[m].emoji} ${MOOD_MAP[m].label}` : m))
                  .join(' · ');

                return (
                  <motion.article
                    key={post.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.24,
                      delay: Math.min(idx, 5) * 0.03,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    className={`site-paper-sheet site-card-hover rounded-2xl border hover:border-[#B5C6BD] dark:hover:border-[#3A4A43] ${
                      isLead ? 'p-4 sm:p-7 lg:p-8' : 'p-4 sm:p-6 lg:p-7'
                    }`}
                  >
                    {/* Author Header */}
                    <div className="flex items-start justify-between gap-4">
                      <button
                        type="button"
                        onClick={() => navigate('profile', { profileUserId: post.author.id })}
                        className="flex items-center gap-3 text-left group min-w-0"
                      >
                        <UserAvatar
                          avatarId={post.author.avatarId}
                          name={post.author.displayName}
                          sizeClass="w-10 h-10"
                          thumb
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#18221E] dark:text-[#EEF3F0] group-hover:underline truncate">
                            {post.author.displayName}
                          </p>
                          <p className="text-xs text-[#52605A] dark:text-[#9EB0A8] flex flex-wrap items-center gap-x-2">
                            <span>{formatVietnameseDateFull(post.entryDate)}</span>
                            {moodText && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1.5">
                                  {firstMood && (
                                    <span
                                      className="w-2 h-2 rounded-full shrink-0"
                                      style={{ backgroundColor: firstMood.dotColor }}
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span>{moodText}</span>
                                </span>
                              </>
                            )}
                          </p>
                        </div>
                      </button>

                      {user?.id === post.userId ? (
                        <button
                          type="button"
                          onClick={() => navigate('diary', { editEntryId: post.id })}
                          className="px-3 py-1.5 rounded-lg border site-hairline text-xs text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] whitespace-nowrap transition-colors shrink-0"
                        >
                          Chỉnh sửa
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            openMessages({
                              id: post.author.id,
                              displayName: post.author.displayName,
                              avatarId: post.author.avatarId,
                            })
                          }
                          className="px-3 py-1.5 min-h-[34px] rounded-xl border site-hairline text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors shrink-0"
                          title={`Nhắn tin cho ${post.author.displayName}`}
                        >
                          <MessageSquare className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                          <span className="hidden sm:inline">Nhắn tin</span>
                        </button>
                      )}
                    </div>

                    {/* Title & Content */}
                    <div className="mt-4">
                      <button
                        type="button"
                        onClick={() => openPostDetail(post)}
                        className="text-left block w-full group"
                      >
                        <h2
                          className={`font-serif-display font-semibold text-[#18221E] dark:text-[#EEF3F0] group-hover:text-[#4C7E6D] dark:group-hover:text-[#62B89A] transition-colors ${
                            isLead ? 'text-2xl sm:text-[26px] leading-snug' : 'text-xl sm:text-2xl'
                          }`}
                        >
                          {post.title}
                        </h2>
                        <p className="mt-2.5 reading-prose max-w-2xl text-[#3E4C46] dark:text-[#CFDAD4] line-clamp-4 whitespace-pre-wrap">
                          {post.content}
                        </p>
                      </button>
                    </div>

                    {/* Images */}
                    {post.images.length > 0 && (
                      <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                        {post.images.slice(0, 3).map((img, idx) => (
                          <button
                            key={img.id}
                            type="button"
                            onClick={() => openPostDetail(post)}
                            className="relative aspect-4/3 rounded-xl overflow-hidden border site-hairline"
                          >
                            <PublicMediaImage
                              mediaId={img.id}
                              alt={img.originalName}
                              className="w-full h-full object-cover"
                            />
                            {idx === 2 && post.images.length > 3 && (
                              <span className="absolute inset-0 bg-black/45 text-white font-semibold text-sm flex items-center justify-center">
                                +{post.images.length - 3}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Tags inline (unboxed editorial text) */}
                    {post.tags.length > 0 && (
                      <div className="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6E7D76] dark:text-[#9EB0A8]">
                        {post.tags.map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => {
                              setTagFilter(t);
                              setPage(1);
                            }}
                            className="hover:text-[#4C7E6D] dark:hover:text-[#62B89A] hover:underline"
                          >
                            #{t}
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Action Footer */}
                    <div className="mt-5 pt-3.5 border-t site-hairline flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleToggleLike(post)}
                          className={`px-3 py-1.5 min-h-[38px] rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                            post.likedByMe
                              ? 'bg-[#FDF5F4] dark:bg-[#332020] text-[#B55654] dark:text-[#E58E87]'
                              : 'hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] text-[#52605A] dark:text-[#9EB0A8]'
                          }`}
                        >
                          <Heart className={`w-4 h-4 ${post.likedByMe ? 'fill-current' : ''}`} />
                          <span className="font-mono-nums">{post.likesCount}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => openPostDetail(post)}
                          className="px-3 py-1.5 min-h-[38px] rounded-xl text-xs font-medium inline-flex items-center gap-1.5 text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors"
                        >
                          <MessageCircle className="w-4 h-4" />
                          <span className="font-mono-nums">{post.commentsCount}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleBookmark(post)}
                          className={`px-3 py-1.5 min-h-[38px] rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                            post.bookmarkedByMe
                              ? 'bg-[#EAF2EE] dark:bg-[#1D2C27] text-[#4C7E6D] dark:text-[#62B89A]'
                              : 'text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]'
                          }`}
                          aria-label={post.bookmarkedByMe ? 'Bỏ lưu bài viết' : 'Lưu bài viết'}
                        >
                          <Bookmark className={`w-4 h-4 ${post.bookmarkedByMe ? 'fill-current' : ''}`} />
                          <span className="hidden sm:inline">
                            {post.bookmarkedByMe ? 'Đã lưu' : 'Lưu'}
                          </span>
                        </button>

                        {user?.id !== post.userId && (
                          <button
                            type="button"
                            onClick={() =>
                              user
                                ? setReportTarget({ type: 'post', id: post.id, label: post.title })
                                : openAuthModal('Đăng nhập để báo cáo nội dung không phù hợp.')
                            }
                            className="p-2 min-h-[38px] rounded-xl text-[#6E7D76] hover:text-[#B55654] hover:bg-[#FDF5F4] dark:hover:bg-[#332020] transition-colors"
                            aria-label="Báo cáo bài viết"
                            title="Báo cáo bài viết"
                          >
                            <Flag className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => openPostDetail(post)}
                        className="text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:underline whitespace-nowrap"
                      >
                        Xem bài & bình luận
                      </button>
                    </div>
                  </motion.article>
                );
              })}

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-2">
                  <span className="text-xs font-mono-nums text-[#52605A] dark:text-[#9EB0A8]">
                    Trang {page} / {totalPages} · {total} bài viết
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="px-3.5 py-2 min-h-[40px] rounded-xl site-paper-sheet border text-xs font-medium inline-flex items-center gap-1 disabled:opacity-40"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      <span>Trang trước</span>
                    </button>
                    <button
                      type="button"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="px-3.5 py-2 min-h-[40px] rounded-xl site-paper-sheet border text-xs font-medium inline-flex items-center gap-1 disabled:opacity-40"
                    >
                      <span>Trang sau</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Sticky Editorial Reading Rail (Desktop; 2-col on Tablet) */}
        <aside className="lg:col-span-4 lg:sticky lg:top-24 space-y-6">
          <div className="site-paper-sheet rounded-2xl border p-5 sm:p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 gap-5">
            <div>
              <h2 className="font-serif-display text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                Cỡ chữ & hiển thị
              </h2>
              <p className="mt-1 text-xs text-[#52605A] dark:text-[#9EB0A8] leading-relaxed">
                Tùy chỉnh cỡ chữ, khoảng cách dòng và kiểu chữ khi đọc bài.
              </p>
              <button
                type="button"
                onClick={() => setReadingPanelOpen(true)}
                className="mt-3 w-full px-4 py-2.5 min-h-[44px] rounded-xl border site-hairline text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] inline-flex items-center justify-center gap-2 transition-colors"
              >
                <span className="font-serif-display font-semibold">Aa</span>
                <span>Cài đặt chữ & đọc</span>
              </button>
            </div>

            <div className="pt-4 border-t md:pt-0 md:border-t-0 md:border-l md:pl-5 lg:border-l-0 lg:pl-0 lg:pt-4 lg:border-t site-hairline">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  Chủ đề gợi ý
                </h3>
                {tagFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setTagFilter('');
                      setPage(1);
                    }}
                    className="text-[11px] text-[#4C7E6D] dark:text-[#62B89A] hover:underline"
                  >
                    Bỏ lọc
                  </button>
                )}
              </div>
              <div className="mt-3 flex flex-wrap gap-x-3.5 gap-y-2 text-xs">
                {SUGGESTED_TAGS.map((t) => {
                  const selected = tagFilter === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setTagFilter(selected ? '' : t);
                        setPage(1);
                      }}
                      className={`py-0.5 transition-colors ${
                        selected
                          ? 'font-semibold text-[#4C7E6D] dark:text-[#62B89A] underline underline-offset-4'
                          : 'text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0]'
                      }`}
                    >
                      #{t}
                    </button>
                  );
                })}
              </div>
            </div>

            {communityMembers.length > 0 && (
              <div className="md:col-span-2 lg:col-span-1 pt-4 border-t site-hairline">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h3 className="text-sm font-semibold text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A]" />
                    <span>Bạn viết cộng đồng</span>
                  </h3>
                  <span className="text-[11px] font-mono-nums text-[#6E7D76] dark:text-[#9EB0A8]">
                    {communityMembers.length}
                  </span>
                </div>
                <ul className="space-y-1.5">
                  {communityMembers.slice(0, 8).map((member) => (
                    <li
                      key={member.id}
                      className="flex items-center justify-between gap-2 py-1"
                    >
                      <button
                        type="button"
                        onClick={() => navigate('profile', { profileUserId: member.id })}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left group"
                      >
                        <UserAvatar
                          avatarId={member.avatarId}
                          name={member.displayName}
                          sizeClass="w-7 h-7"
                          thumb
                        />
                        <span className="text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] truncate group-hover:underline">
                          {member.displayName}
                        </span>
                      </button>
                      {member.id !== user?.id && (
                        <button
                          type="button"
                          onClick={() =>
                            openMessages({
                              id: member.id,
                              displayName: member.displayName,
                              avatarId: member.avatarId,
                            })
                          }
                          className="p-1.5 min-w-[32px] min-h-[32px] rounded-lg text-[#52605A] dark:text-[#9EB0A8] hover:text-[#4C7E6D] dark:hover:text-[#62B89A] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] flex items-center justify-center transition-colors shrink-0"
                          aria-label={`Nhắn tin cho ${member.displayName}`}
                          title={`Nhắn tin cho ${member.displayName}`}
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="md:col-span-2 lg:col-span-1 pt-4 border-t site-hairline">
              <p className="text-xs italic text-[#6E7D76] dark:text-[#9EB0A8] leading-relaxed">
                Hãy bình luận lịch sự và tôn trọng câu chuyện của nhau.
              </p>
            </div>
          </div>
        </aside>
      </div>

      {/* Post Reading & Comments Modal */}
      <AnimatePresence>
        {activePost && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
            onClick={closePostModal}
          >
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.985 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              className={`w-full ${readingModalWidth} max-h-[92dvh] sm:max-h-[88dvh] overflow-y-auto overscroll-contain rounded-t-2xl sm:rounded-2xl bg-[#FFFFFF] dark:bg-[#19201E] border site-hairline p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-8 lg:p-10 shadow-xl shadow-black/15 space-y-6`}
            >
              {deletedPostNotice ? (
                <div className="py-8 text-center space-y-4">
                  <div className="w-12 h-12 rounded-full bg-[#FDF5F4] dark:bg-[#332020] text-[#B55654] dark:text-[#E58E87] flex items-center justify-center mx-auto">
                    <AlertCircle className="w-6 h-6" />
                  </div>
                  <div className="space-y-1.5 max-w-md mx-auto">
                    <h2 className="font-serif-display text-2xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                      Bài viết không còn tồn tại
                    </h2>
                    <p className="text-sm text-[#52605A] dark:text-[#9EB0A8]">
                      {deletedPostNotice}
                    </p>
                  </div>
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        closePostModal();
                        fetchFeed(false);
                      }}
                      className="px-5 py-2.5 min-h-[42px] rounded-xl site-btn-primary text-xs font-medium"
                    >
                      Đóng &amp; cập nhật danh sách
                    </button>
                  </div>
                </div>
              ) : (
                <>
              {/* Modal Header */}
              <div className="flex items-start justify-between gap-4 pb-5 border-b site-hairline">
                <button
                  type="button"
                  onClick={() => {
                    const authorId = activePost.author.id;
                    closePostModal();
                    navigate('profile', { profileUserId: authorId });
                  }}
                  className="flex items-center gap-3 text-left group"
                >
                  <UserAvatar
                    avatarId={activePost.author.avatarId}
                    name={activePost.author.displayName}
                    sizeClass="w-11 h-11"
                    thumb
                  />
                  <div>
                    <p className="text-sm font-semibold text-[#18221E] dark:text-[#EEF3F0] group-hover:underline">
                      {activePost.author.displayName}
                    </p>
                    <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">
                      {formatVietnameseDateFull(activePost.entryDate)}
                      {activePost.moods.length > 0 &&
                        ` · ${activePost.moods
                          .map((m) => (MOOD_MAP[m] ? `${MOOD_MAP[m].emoji} ${MOOD_MAP[m].label}` : m))
                          .join(' · ')}`}
                    </p>
                  </div>
                </button>

                <div className="flex items-center gap-2 shrink-0">
                  {activePost.author.id !== user?.id && (
                    <button
                      type="button"
                      onClick={() => {
                        const author = activePost.author;
                        closePostModal();
                        openMessages({
                          id: author.id,
                          displayName: author.displayName,
                          avatarId: author.avatarId,
                        });
                      }}
                      className="px-3 py-1.5 min-h-[38px] rounded-xl border site-hairline text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                      <span>Nhắn tin</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={closePostModal}
                    className="w-10 h-10 flex items-center justify-center rounded-xl text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
                    aria-label="Đóng bài viết"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Post Body */}
              <div>
                <h2 className="font-serif-display text-2xl sm:text-3xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  {activePost.title}
                </h2>
                <div className="mt-5 reading-prose text-[#18221E] dark:text-[#EEF3F0] whitespace-pre-wrap">
                  {activePost.content}
                </div>
              </div>

              {/* Full Images */}
              {activePost.images.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {activePost.images.map((img) => (
                    <div
                      key={img.id}
                      className="rounded-xl overflow-hidden border site-hairline"
                    >
                      <PublicMediaImage
                        mediaId={img.id}
                        alt={img.originalName}
                        className="w-full h-60 object-cover"
                      />
                    </div>
                  ))}
                </div>
              )}

              {/* Interaction Bar inside modal */}
              <div className="flex flex-wrap items-center justify-between gap-3 py-4 border-y site-hairline">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleLike(activePost)}
                    className={`px-3.5 py-2 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                      activePost.likedByMe
                        ? 'border-[#ECCAC7] dark:border-[#543130] bg-[#FDF5F4] dark:bg-[#332020] text-[#B55654] dark:text-[#E58E87]'
                        : 'site-hairline text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${activePost.likedByMe ? 'fill-current' : ''}`} />
                    <span className="font-mono-nums">{activePost.likesCount} Thích</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleBookmark(activePost)}
                    className={`px-3.5 py-2 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                      activePost.bookmarkedByMe
                        ? 'border-[#B9D5C9] dark:border-[#2E4A3F] bg-[#EAF2EE] dark:bg-[#1D2C27] text-[#4C7E6D] dark:text-[#62B89A]'
                        : 'site-hairline text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]'
                    }`}
                  >
                    <Bookmark
                      className={`w-4 h-4 ${activePost.bookmarkedByMe ? 'fill-current' : ''}`}
                    />
                    <span>{activePost.bookmarkedByMe ? 'Đã lưu' : 'Lưu bài viết'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(
                          formatQuoteCopyText({
                            title: activePost.title,
                            content: activePost.content,
                            authorName: activePost.author.displayName,
                            entryDate: activePost.entryDate,
                            moods: activePost.moods,
                            siteName: branding.siteName,
                          })
                        );
                        showToast('Đã sao chép đoạn trích dẫn.', 'success');
                      } catch {
                        showToast('Không thể sao chép vào bảng nhớ tạm.', 'error');
                      }
                    }}
                    className="px-3 py-2 rounded-xl border site-hairline text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Chép trích dẫn</span>
                  </button>
                  <button
                    type="button"
                    disabled={exportingCard}
                    onClick={async () => {
                      setExportingCard(true);
                      try {
                        await exportQuoteCardPng({
                          title: activePost.title,
                          content: activePost.content,
                          authorName: activePost.author.displayName,
                          entryDate: activePost.entryDate,
                          moods: activePost.moods,
                          siteName: branding.siteName,
                        });
                        showToast('Đã tải xuống thẻ ảnh trích dẫn PNG.', 'success');
                      } catch (err) {
                        showToast(
                          err instanceof Error ? err.message : 'Không thể xuất thẻ trích dẫn.',
                          'error'
                        );
                      } finally {
                        setExportingCard(false);
                      }
                    }}
                    className="px-3 py-2 rounded-xl border site-hairline text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                    <span>{exportingCard ? 'Đang tạo ảnh...' : 'Tải thẻ ảnh'}</span>
                  </button>
                </div>

                {activePost.tags.length > 0 && (
                  <span className="text-xs text-[#6E7D76] dark:text-[#9EB0A8]">
                    {activePost.tags.map((t) => `#${t}`).join(' · ')}
                  </span>
                )}
              </div>

              {/* Comments Section (Hairline-divided rows) */}
              <div className="space-y-4">
                <h3 className="font-serif-display text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  Bình luận ({Math.max(activePost.commentsCount, comments.length)})
                </h3>

                {user ? (
                  <form onSubmit={handleSendComment} className="flex gap-2">
                    <input
                      type="text"
                      maxLength={1500}
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder="Viết bình luận..."
                      className="min-w-0 flex-1 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm text-[#18221E] dark:text-[#EEF3F0]"
                    />
                    <button
                      type="submit"
                      disabled={sendingComment || !commentText.trim()}
                      className="px-4 py-2.5 min-h-[44px] rounded-xl site-btn-primary text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Gửi</span>
                    </button>
                  </form>
                ) : (
                  <div className="p-4 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">
                      Đăng nhập để để lại bình luận hoặc thả tim cho bài viết này.
                    </p>
                    <button
                      type="button"
                      onClick={() => openAuthModal('Đăng nhập để bình luận bài viết.')}
                      className="px-3.5 py-2 rounded-xl site-btn-primary text-xs font-medium whitespace-nowrap"
                    >
                      Đăng nhập
                    </button>
                  </div>
                )}

                {loadingComments ? (
                  <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">Đang tải bình luận...</p>
                ) : commentsError ? (
                  <div className="p-4 rounded-xl border border-[#ECCAC7] dark:border-[#543130] bg-[#FDF5F4] dark:bg-[#332020] flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-[#B55654] dark:text-[#E58E87]">{commentsError}</p>
                    <button
                      type="button"
                      onClick={() => void openPostDetail(activePost)}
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
                    {comments.map((c) => {
                      const canDelete =
                        user &&
                        (user.id === c.userId ||
                          user.id === activePost.userId ||
                          user.role === 'admin');
                      const isHighlighted = highlightedCommentId === c.id;
                      return (
                        <li
                          id={`comment-${c.id}`}
                          key={c.id}
                          className={`py-4 first:pt-2 last:pb-1 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 sm:gap-3 transition-colors ${
                            isHighlighted
                              ? 'bg-[#EAF2EE]/90 dark:bg-[#1D2C27] px-3 rounded-xl ring-1 ring-[#4C7E6D]/40'
                              : ''
                          }`}
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <button
                              type="button"
                              onClick={() => {
                                const authorId = c.author.id;
                                closePostModal();
                                navigate('profile', { profileUserId: authorId });
                              }}
                              className="shrink-0 rounded-full"
                            >
                              <UserAvatar
                                avatarId={c.author.avatarId}
                                name={c.author.displayName}
                                sizeClass="w-8 h-8"
                                thumb
                              />
                            </button>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-x-2 text-xs">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const authorId = c.author.id;
                                    closePostModal();
                                    navigate('profile', { profileUserId: authorId });
                                  }}
                                  className="font-semibold text-[#18221E] dark:text-[#EEF3F0] hover:underline"
                                >
                                  {c.author.displayName}
                                </button>
                                <span className="text-[#6E7D76] dark:text-[#9EB0A8] font-mono-nums">
                                  {new Date(c.createdAt).toLocaleDateString('vi-VN')}
                                </span>
                              </div>
                              <p className="mt-1 text-sm text-[#18221E] dark:text-[#EEF3F0] leading-relaxed whitespace-pre-wrap">
                                {c.content}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleToggleCommentLike(c)}
                              className={`px-2 py-1 min-h-[32px] rounded-lg text-xs inline-flex items-center gap-1 transition-colors ${
                                c.likedByMe
                                  ? 'bg-[#FDF5F4] dark:bg-[#332020] text-[#B55654] dark:text-[#E58E87]'
                                  : 'text-[#6E7D76] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]'
                              }`}
                              aria-label={c.likedByMe ? 'Bỏ thích bình luận' : 'Thích bình luận'}
                            >
                              <Heart className={`w-3.5 h-3.5 ${c.likedByMe ? 'fill-current' : ''}`} />
                              {(c.likesCount ?? 0) > 0 && (
                                <span className="font-mono-nums text-[11px]">{c.likesCount}</span>
                              )}
                            </button>
                            {user && user.id !== c.userId && (
                              <button
                                type="button"
                                onClick={() =>
                                  setReportTarget({
                                    type: 'comment',
                                    id: c.id,
                                    label: c.content.slice(0, 60),
                                  })
                                }
                                className="p-1.5 rounded-lg text-[#6E7D76] hover:text-[#B55654]"
                                aria-label="Báo cáo bình luận"
                              >
                                <Flag className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => handleDeleteComment(c)}
                                className="p-1.5 rounded-lg text-[#B55654] dark:text-[#E58E87] hover:bg-[#FDF5F4] dark:hover:bg-[#332020]"
                                aria-label="Xóa bình luận"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Report Modal */}
      <AnimatePresence>
        {reportTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs p-0 sm:p-4"
            onClick={() => setReportTarget(null)}
          >
            <motion.form
              initial={{ opacity: 0, y: 12, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.985 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleSubmitReport}
              className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-[#FFFFFF] dark:bg-[#19201E] border site-hairline p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-6 space-y-4 shadow-xl shadow-black/15"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  Báo cáo nội dung
                </h3>
                <button
                  type="button"
                  onClick={() => setReportTarget(null)}
                  className="w-9 h-9 flex items-center justify-center rounded-lg text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-[#52605A] dark:text-[#9EB0A8] line-clamp-2">
                Mục báo cáo: “{reportTarget.label}”
              </p>
              <textarea
                required
                minLength={3}
                rows={3}
                maxLength={400}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="Vui lòng mô tả lý do bạn muốn báo cáo nội dung này (tối thiểu 3 ký tự)..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm text-[#18221E] dark:text-[#EEF3F0]"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReportTarget(null)}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-[#52605A] dark:text-[#9EB0A8]"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={sendingReport || reportReason.trim().length < 3}
                  className="px-4 py-2 rounded-xl bg-[#B55654] hover:bg-[#A54B49] text-white text-xs font-medium disabled:opacity-50"
                >
                  {sendingReport ? 'Đang gửi...' : 'Gửi báo cáo'}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
