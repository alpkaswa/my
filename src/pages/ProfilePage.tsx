import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Calendar,
  UserPlus,
  UserCheck,
  Edit3,
  Heart,
  MessageCircle,
  BookOpen,
  PenLine,
  X,
  Camera,
  ArrowRight,
  AlertCircle,
  MessageSquare,
  Users,
  Bookmark,
  Flame,
  Music,
  Play,
  Pause,
  Sparkles,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { formatVietnameseDateFull } from '../lib/api';
import { getFriendlyFirebaseErrorMessage } from '../lib/firebase';
import {
  addPostComment,
  deletePostComment,
  fetchCommunityPostDetail,
  fetchMyCloseFriendIds,
  fetchMyDiaryEntries,
  fetchProfileConnections,
  fetchProfileShowcase,
  fetchPublicProfile,
  saveMyCloseFriendIds,
  saveMyNote24h,
  saveMyPinnedTrack,
  setPostReaction,
  toggleCommentLike,
  toggleFollowUser,
  togglePostBookmark,
  togglePostLike,
  updateMyProfile,
  updatePostComment,
} from '../lib/firebaseService';
import {
  MOOD_LIST,
  MOOD_MAP,
  REACTION_OPTIONS,
  calculateWritingStreak,
  isNoteWithin24h,
  type CommunityPost,
  type MoodId,
  type PostComment,
  type ProfileShowcase,
  type PublicMemberSummary,
  type PublicProfileData,
  type ReactionId,
} from '../shared/moods';
import { PublicMediaImage, UserAvatar } from '../components/AuthMedia';
import { CommentsThreadSection } from '../components/CommentsThreadSection';
import { getReadingWidthClass } from '../components/PageBackgroundLayer';
import { RefreshButton } from '../components/RefreshButton';
import {
  CloseFriendsManagerModal,
  PostReactionsBar,
  ProfileQaSection,
} from '../components/SocialYouthFeatures';

export function ProfilePage() {
  const {
    user,
    profileUserId,
    navigate,
    openAuthModal,
    openAvatarModal,
    updateUserState,
    readingPrefs,
    appearance,
    communityVersion,
    profileVersion,
    refreshSiteConfig,
    refreshSiteMusic,
    openMessages,
    unreadMessageCount,
    siteTracks,
    currentTrack,
    isPlaying,
    playTrack,
    togglePlay,
    showToast,
    confirmAction,
  } = useApp();

  const targetId = profileUserId || user?.id || null;

  const [profile, setProfile] = useState<PublicProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [followBusy, setFollowBusy] = useState(false);

  const [showcase, setShowcase] = useState<ProfileShowcase | null>(null);
  const [writingStreak, setWritingStreak] = useState(0);
  const [myCloseFriends, setMyCloseFriends] = useState<string[]>([]);
  const [closeFriendsBusy, setCloseFriendsBusy] = useState(false);
  const [closeFriendsModalOpen, setCloseFriendsModalOpen] = useState(false);

  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteMood, setNoteMood] = useState<MoodId | null>(null);
  const [savingNote, setSavingNote] = useState(false);

  const [trackModalOpen, setTrackModalOpen] = useState(false);
  const [savingTrack, setSavingTrack] = useState(false);

  const [editingBio, setEditingBio] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftBio, setDraftBio] = useState('');
  const [savingBio, setSavingBio] = useState(false);

  const [readingPost, setReadingPost] = useState<CommunityPost | null>(null);
  const [deletedReadingNotice, setDeletedReadingNotice] = useState<string | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentsError, setCommentsError] = useState<string | null>(null);

  const [connectionsKind, setConnectionsKind] = useState<'followers' | 'following' | null>(null);
  const [connectionsList, setConnectionsList] = useState<PublicMemberSummary[]>([]);
  const [connectionsLoading, setConnectionsLoading] = useState(false);

  const profileReqSeqRef = useRef(0);
  const detailReqSeqRef = useRef(0);
  const editingBioRef = useRef(false);
  const readingPostIdRef = useRef<string | null>(null);
  const hasLoadedProfileRef = useRef(false);
  const lastVersionRef = useRef({ communityVersion, profileVersion });

  useEffect(() => {
    hasLoadedProfileRef.current = Boolean(profile);
  }, [profile]);

  useEffect(() => {
    editingBioRef.current = editingBio;
  }, [editingBio]);

  useEffect(() => {
    readingPostIdRef.current = readingPost?.id ?? null;
  }, [readingPost?.id]);

  const closeReadingModal = useCallback(() => {
    readingPostIdRef.current = null;
    detailReqSeqRef.current += 1;
    setReadingPost(null);
    setDeletedReadingNotice(null);
    setComments([]);
    setCommentsError(null);
    setLoadingComments(false);
  }, []);

  useEffect(() => {
    setConnectionsKind(null);
    setConnectionsList([]);
    closeReadingModal();
    setEditingBio(false);
    setNoteModalOpen(false);
    setTrackModalOpen(false);
  }, [closeReadingModal, targetId]);

  useBodyScrollLock(Boolean(readingPost || connectionsKind || noteModalOpen || trackModalOpen || closeFriendsModalOpen));

  useEffect(() => {
    if (!readingPost && !connectionsKind && !noteModalOpen && !trackModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (noteModalOpen) {
          setNoteModalOpen(false);
        } else if (trackModalOpen) {
          setTrackModalOpen(false);
        } else if (connectionsKind) {
          setConnectionsKind(null);
        } else {
          closeReadingModal();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [closeReadingModal, connectionsKind, noteModalOpen, readingPost, trackModalOpen]);

  const hasCustomBg = appearance.useSharedBg && appearance.homeBgType !== 'default';

  const loadProfile = useCallback(
    async (silent = false, options?: { throwOnError?: boolean }) => {
      if (!targetId) {
        setProfile(null);
        setShowcase(null);
        setWritingStreak(0);
        setLoadError(null);
        setLoading(false);
        return;
      }
      const reqSeq = ++profileReqSeqRef.current;
      if (!silent) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const [fetched, fetchedShowcase, myEntries, friendIds] = await Promise.all([
          fetchPublicProfile(targetId, user?.id ?? null),
          fetchProfileShowcase(targetId).catch(() => null),
          user?.id === targetId
            ? fetchMyDiaryEntries(user.id, { maxCount: 90 }).catch(() => null)
            : Promise.resolve(null),
          user?.id ? fetchMyCloseFriendIds(user.id).catch(() => [] as string[]) : Promise.resolve([] as string[]),
        ]);
        if (reqSeq !== profileReqSeqRef.current) return;
        setProfile(fetched);
        setShowcase(fetchedShowcase);
        if (user?.id) setMyCloseFriends(friendIds);
        setWritingStreak(
          myEntries
            ? calculateWritingStreak(myEntries.map((e) => e.entryDate))
            : calculateWritingStreak(fetched.posts.map((p) => p.entryDate))
        );
        setLoadError(null);
        if (!editingBioRef.current) {
          setDraftName(fetched.displayName);
          setDraftBio(fetched.bio);
        }
        const openId = readingPostIdRef.current;
        if (openId) {
          const freshPost = fetched.posts.find((p) => p.id === openId);
          if (freshPost) {
            setDeletedReadingNotice(null);
            setReadingPost(freshPost);
            const dSeq = detailReqSeqRef.current;
            fetchCommunityPostDetail(openId, user?.id ?? null, user?.role === 'admin')
              .then((res) => {
                if (readingPostIdRef.current === openId && detailReqSeqRef.current === dSeq) {
                  setReadingPost(res.post);
                  setComments(res.comments);
                  setCommentsError(null);
                }
              })
              .catch(() => {
                // Keep existing post & comments on silent profile refresh
              });
          } else {
            setDeletedReadingNotice(
              'Bài viết này không còn tồn tại hoặc đã chuyển sang chế độ riêng tư.'
            );
            setComments([]);
          }
        }
      } catch (err) {
        if (reqSeq !== profileReqSeqRef.current) return;
        const msg = getFriendlyFirebaseErrorMessage(err, 'Không thể tải trang cá nhân.');
        if (options?.throwOnError) {
          throw err;
        }
        if (!silent || !hasLoadedProfileRef.current) {
          setLoadError(msg);
          showToast(msg, 'error');
          setProfile(null);
        }
      } finally {
        if (reqSeq === profileReqSeqRef.current) setLoading(false);
      }
    },
    [showToast, targetId, user?.id, user?.role]
  );

  const openProfilePost = async (post: CommunityPost) => {
    const reqSeq = ++detailReqSeqRef.current;
    readingPostIdRef.current = post.id;
    setDeletedReadingNotice(null);
    setCommentsError(null);
    setReadingPost(post);
    setLoadingComments(true);
    setComments([]);
    try {
      const res = await fetchCommunityPostDetail(
        post.id,
        user?.id ?? null,
        user?.role === 'admin'
      );
      if (detailReqSeqRef.current === reqSeq && readingPostIdRef.current === post.id) {
        setDeletedReadingNotice(null);
        setCommentsError(null);
        setReadingPost(res.post);
        setComments(res.comments);
      }
    } catch (err) {
      if (detailReqSeqRef.current !== reqSeq || readingPostIdRef.current !== post.id) return;
      const msg = err instanceof Error ? err.message : '';
      if (/không còn tồn tại|không còn công khai|đã được ẩn/i.test(msg)) {
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                posts: prev.posts.filter((p) => p.id !== post.id),
                publicPostCount: Math.max(0, prev.publicPostCount - 1),
              }
            : prev
        );
        setDeletedReadingNotice(msg || 'Bài viết này không còn tồn tại hoặc đã bị gỡ bỏ.');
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

  const handleToggleReadingLike = async (post: CommunityPost) => {
    if (!user) {
      openAuthModal('Đăng nhập để thích bài viết này.');
      return;
    }
    try {
      const res = await togglePostLike(post.id, user);
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              posts: prev.posts.map((p) =>
                p.id === post.id ? { ...p, likedByMe: res.liked, likesCount: res.likesCount } : p
              ),
            }
          : prev
      );
      setReadingPost((prev) =>
        prev && prev.id === post.id
          ? { ...prev, likedByMe: res.liked, likesCount: res.likesCount }
          : prev
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể thả tim bài viết.', 'error');
    }
  };

  const handleToggleReadingBookmark = async (post: CommunityPost) => {
    if (!user) {
      openAuthModal('Đăng nhập để lưu lại những bài viết bạn yêu thích.');
      return;
    }
    try {
      const res = await togglePostBookmark(post.id, user);
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              posts: prev.posts.map((p) =>
                p.id === post.id ? { ...p, bookmarkedByMe: res.bookmarked } : p
              ),
            }
          : prev
      );
      setReadingPost((prev) =>
        prev && prev.id === post.id ? { ...prev, bookmarkedByMe: res.bookmarked } : prev
      );
      showToast(
        res.bookmarked ? 'Đã lưu bài viết vào danh sách yêu thích.' : 'Đã bỏ lưu bài viết.',
        'info'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể lưu bài viết.', 'error');
    }
  };

  const handleReactReadingPost = async (post: CommunityPost, emoji: ReactionId) => {
    if (!user) {
      openAuthModal('Đăng nhập để thả biểu cảm vào bài viết.');
      return;
    }
    try {
      const res = await setPostReaction(post.id, user, emoji);
      const applyReaction = (p: CommunityPost): CommunityPost => {
        const prevSummary = p.reactions ?? {
          counts: { hug: 0, sparkle: 0, relate: 0, clap: 0, smile: 0 },
          total: 0,
          myReaction: null,
        };
        const nextCounts = { ...prevSummary.counts };
        let nextTotal = prevSummary.total;
        if (prevSummary.myReaction) {
          nextCounts[prevSummary.myReaction] = Math.max(
            0,
            (nextCounts[prevSummary.myReaction] || 0) - 1
          );
          nextTotal = Math.max(0, nextTotal - 1);
        }
        if (res.myReaction) {
          nextCounts[res.myReaction] = (nextCounts[res.myReaction] || 0) + 1;
          nextTotal += 1;
        }
        return {
          ...p,
          reactions: {
            counts: nextCounts,
            total: nextTotal,
            myReaction: res.myReaction,
          },
        };
      };

      setProfile((prev) =>
        prev
          ? {
              ...prev,
              posts: prev.posts.map((p) => (p.id === post.id ? applyReaction(p) : p)),
            }
          : prev
      );
      setReadingPost((prev) => (prev && prev.id === post.id ? applyReaction(prev) : prev));
    } catch (err) {
      showToast(getFriendlyFirebaseErrorMessage(err, 'Không thể thả biểu cảm.'), 'error');
    }
  };

  const handleAddComment = async (
    text: string,
    parentComment: { id: string; userId: string } | null
  ) => {
    if (!readingPost) return;
    if (!user) {
      openAuthModal('Đăng nhập để gửi bình luận.');
      return;
    }
    try {
      const res = await addPostComment(readingPost.id, text, user, parentComment);
      setComments((prev) => [...prev, res.comment]);
      setReadingPost((prev) => (prev ? { ...prev, commentsCount: res.commentsCount } : null));
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              posts: prev.posts.map((p) =>
                p.id === readingPost.id ? { ...p, commentsCount: res.commentsCount } : p
              ),
            }
          : prev
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể gửi bình luận.', 'error');
      throw err;
    }
  };

  const handleEditComment = async (commentId: string, nextContent: string) => {
    if (!readingPost || !user) return;
    try {
      const res = await updatePostComment(readingPost.id, commentId, nextContent, user);
      setComments((prev) =>
        prev.map((c) =>
          c.id === commentId ? { ...c, content: res.content, updatedAt: res.updatedAt } : c
        )
      );
      showToast('Đã cập nhật bình luận.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể sửa bình luận.', 'error');
      throw err;
    }
  };

  const handleToggleCommentLike = async (comment: PostComment) => {
    if (!readingPost) return;
    if (!user) {
      openAuthModal('Đăng nhập để thích bình luận này.');
      return;
    }
    try {
      const res = await toggleCommentLike(readingPost.id, comment.id, user);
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
    if (!readingPost) return;
    const entryId = readingPost.id;
    confirmAction({
      title: 'Xóa bình luận này?',
      description: 'Bình luận sẽ được gỡ bỏ khỏi bài viết.',
      confirmLabel: 'Xóa bình luận',
      dangerous: true,
      onConfirm: async () => {
        const res = await deletePostComment(entryId, comment.id);
        setComments((prev) => prev.filter((c) => c.id !== comment.id));
        setReadingPost((prev) => (prev ? { ...prev, commentsCount: res.commentsCount } : null));
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                posts: prev.posts.map((p) =>
                  p.id === entryId ? { ...p, commentsCount: res.commentsCount } : p
                ),
              }
            : prev
        );
        showToast('Đã xóa bình luận.', 'info');
      },
    });
  };

  const handleRefreshProfile = useCallback(async () => {
    await Promise.all([
      loadProfile(false, { throwOnError: true }),
      refreshSiteConfig({ throwOnError: true }),
      refreshSiteMusic({ throwOnError: true }),
    ]);
  }, [loadProfile, refreshSiteConfig, refreshSiteMusic]);

  useEffect(() => {
    lastVersionRef.current = { communityVersion, profileVersion };
    loadProfile(false);
  }, [loadProfile]);

  useEffect(() => {
    const prev = lastVersionRef.current;
    if (
      prev.communityVersion === communityVersion &&
      prev.profileVersion === profileVersion
    ) {
      return;
    }
    lastVersionRef.current = { communityVersion, profileVersion };
    loadProfile(true);
  }, [communityVersion, profileVersion, loadProfile]);

  useEffect(() => {
    if (!user) return;
    setProfile((prev) => {
      if (!prev || prev.id !== user.id) return prev;
      return {
        ...prev,
        avatarId: user.avatarId,
        displayName: user.displayName,
        posts: prev.posts.map((p) =>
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
        ),
      };
    });
  }, [user?.id, user?.avatarId, user?.displayName]);

  const handleToggleFollow = async () => {
    if (!profile) return;
    if (!user) {
      openAuthModal('Đăng nhập để theo dõi tác giả này.');
      return;
    }
    setFollowBusy(true);
    try {
      const res = await toggleFollowUser(profile.id, user);
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              isFollowing: res.isFollowing,
              followersCount: res.followersCount,
            }
          : null
      );
      showToast(
        res.isFollowing
          ? `Đã theo dõi ${profile.displayName}.`
          : `Đã bỏ theo dõi ${profile.displayName}.`,
        'info'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể cập nhật theo dõi.', 'error');
    } finally {
      setFollowBusy(false);
    }
  };

  const handleToggleCloseFriend = async () => {
    if (!profile) return;
    if (!user) {
      openAuthModal('Đăng nhập để thêm vào danh sách Bạn thân.');
      return;
    }
    const isCloseFriend = myCloseFriends.includes(profile.id);
    if (!isCloseFriend && myCloseFriends.length >= 50) {
      showToast('Danh sách bạn thân hỗ trợ tối đa 50 thành viên.', 'info');
      return;
    }
    const nextIds = isCloseFriend
      ? myCloseFriends.filter((id) => id !== profile.id)
      : [...myCloseFriends, profile.id];

    setCloseFriendsBusy(true);
    try {
      const saved = await saveMyCloseFriendIds(user.id, nextIds);
      setMyCloseFriends(saved);
      showToast(
        isCloseFriend
          ? `Đã gỡ ${profile.displayName} khỏi danh sách Bạn thân.`
          : `Đã thêm ${profile.displayName} vào danh sách Bạn thân.`,
        'success'
      );
    } catch (err) {
      showToast(
        getFriendlyFirebaseErrorMessage(err, 'Không thể cập nhật danh sách Bạn thân.'),
        'error'
      );
    } finally {
      setCloseFriendsBusy(false);
    }
  };

  const handleSaveNote24h = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingNote(true);
    try {
      const updated = await saveMyNote24h(user, noteDraft, noteMood);
      setShowcase(updated);
      setNoteModalOpen(false);
      showToast(
        updated.noteText ? 'Đã đăng ghi chú 24h lên hồ sơ của bạn.' : 'Đã xóa ghi chú 24h.',
        'success'
      );
    } catch (err) {
      showToast(getFriendlyFirebaseErrorMessage(err, 'Không thể lưu ghi chú 24h.'), 'error');
    } finally {
      setSavingNote(false);
    }
  };

  const handleSelectPinnedTrack = async (track: { id: string; title: string } | null) => {
    if (!user) return;
    setSavingTrack(true);
    try {
      const updated = await saveMyPinnedTrack(user, track);
      setShowcase(updated);
      setTrackModalOpen(false);
      showToast(track ? `Đã ghim bài hát "${track.title}".` : 'Đã gỡ bài hát tủ.', 'success');
    } catch (err) {
      showToast(getFriendlyFirebaseErrorMessage(err, 'Không thể cập nhật bài hát tủ.'), 'error');
    } finally {
      setSavingTrack(false);
    }
  };

  const openConnectionsModal = async (kind: 'followers' | 'following') => {
    if (!profile) return;
    setConnectionsKind(kind);
    setConnectionsList([]);
    setConnectionsLoading(true);
    try {
      const list = await fetchProfileConnections(profile.id, kind);
      setConnectionsList(list);
    } catch (err) {
      showToast(
        getFriendlyFirebaseErrorMessage(err, 'Không thể tải danh sách kết nối.'),
        'error'
      );
    } finally {
      setConnectionsLoading(false);
    }
  };

  const handleSaveOwnProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!draftName.trim()) {
      showToast('Tên hiển thị không được để trống.', 'error');
      return;
    }
    setSavingBio(true);
    try {
      const updated = await updateMyProfile(user.id, {
        displayName: draftName.trim(),
        bio: draftBio.trim(),
      });
      updateUserState(updated);
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              displayName: updated.displayName,
              bio: updated.bio,
            }
          : null
      );
      setEditingBio(false);
      showToast('Đã cập nhật trang cá nhân.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể lưu thay đổi.', 'error');
    } finally {
      setSavingBio(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="h-44 rounded-2xl site-paper-sheet border animate-pulse" />
        <div className="h-52 rounded-2xl site-paper-sheet border animate-pulse" />
      </div>
    );
  }

  if (!profile) {
    if (!targetId && !user) {
      return (
        <div className="max-w-2xl mx-auto site-paper-sheet rounded-2xl border p-10 text-center space-y-4">
          <h1 className="font-serif-display text-2xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
            Đăng nhập để xem trang cá nhân của bạn
          </h1>
          <p className="text-sm text-[#52605A] dark:text-[#9EB0A8]">
            Đăng nhập để quản lý hồ sơ tác giả, theo dõi bạn bè và lưu giữ các trang viết chia sẻ.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => openAuthModal('Đăng nhập để tạo và xem trang cá nhân của bạn.')}
              className="px-5 py-2.5 rounded-xl site-btn-primary text-sm font-medium"
            >
              Đăng nhập ngay
            </button>
            <button
              type="button"
              onClick={() => navigate('community')}
              className="px-5 py-2.5 rounded-xl border site-hairline text-sm font-medium text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
            >
              Quay lại Cộng đồng
            </button>
          </div>
        </div>
      );
    }

    if (loadError) {
      return (
        <div className="max-w-2xl mx-auto site-paper-sheet rounded-2xl border p-10 text-center space-y-4">
          <AlertCircle className="w-8 h-8 text-[#B55654] dark:text-[#E58E87] mx-auto" />
          <h1 className="font-serif-display text-2xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
            Không thể tải trang cá nhân
          </h1>
          <p className="text-sm text-[#B55654] dark:text-[#E58E87]">{loadError}</p>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadProfile(false)}
              className="px-5 py-2.5 rounded-xl site-btn-primary text-sm font-medium"
            >
              Thử tải lại
            </button>
            <button
              type="button"
              onClick={() => navigate('community')}
              className="px-5 py-2.5 rounded-xl border site-hairline text-sm font-medium text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
            >
              Quay lại Cộng đồng
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="max-w-2xl mx-auto site-paper-sheet rounded-2xl border p-10 text-center space-y-4">
        <h1 className="font-serif-display text-2xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
          Không tìm thấy trang cá nhân
        </h1>
        <p className="text-sm text-[#52605A] dark:text-[#9EB0A8]">
          Hồ sơ này có thể không tồn tại hoặc đang tạm khóa.
        </p>
        <button
          type="button"
          onClick={() => navigate('community')}
          className="px-5 py-2.5 rounded-xl site-btn-primary text-sm font-medium"
        >
          Quay lại Cộng đồng
        </button>
      </div>
    );
  }

  const isOwnProfile = user?.id === profile.id;
  const activeNote24h =
    showcase && showcase.noteText.trim() && isNoteWithin24h(showcase.noteUpdatedAt)
      ? showcase
      : null;
  const pinnedTrack = showcase?.pinnedTrackId
    ? siteTracks.find((t) => t.id === showcase.pinnedTrackId) || null
    : null;
  const isPinnedTrackPlaying = Boolean(
    pinnedTrack && currentTrack?.id === pinnedTrack.id && isPlaying
  );
  const isProfileInCloseFriends = myCloseFriends.includes(profile.id);

  return (
    <div className="max-w-4xl mx-auto space-y-10">
      {/* Author Monograph Header */}
      <section
        className={
          hasCustomBg
            ? 'site-paper-sheet rounded-2xl border p-4 sm:p-7 lg:p-8'
            : 'pb-8 border-b site-hairline'
        }
      >
        <div className="flex flex-col sm:flex-row sm:items-start gap-6">
          <div className="flex flex-col items-start shrink-0">
            {activeNote24h && (
              <button
                type="button"
                onClick={() => {
                  if (isOwnProfile) {
                    setNoteDraft(activeNote24h.noteText);
                    setNoteMood(activeNote24h.noteMood);
                    setNoteModalOpen(true);
                  }
                }}
                className={`mb-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-2xl bg-[#F6F8F7] dark:bg-[#222B28] border site-hairline text-xs text-[#18221E] dark:text-[#EEF3F0] shadow-xs max-w-[230px] text-left ${
                  isOwnProfile ? 'hover:border-[#4C7E6D] cursor-pointer' : 'cursor-default'
                }`}
              >
                {activeNote24h.noteMood && MOOD_MAP[activeNote24h.noteMood] && (
                  <span className="shrink-0">{MOOD_MAP[activeNote24h.noteMood].emoji}</span>
                )}
                <span className="truncate">{activeNote24h.noteText}</span>
              </button>
            )}
            <div className="relative self-start">
              <UserAvatar
                avatarId={profile.avatarId}
                name={profile.displayName}
                sizeClass="w-24 h-24"
                thumb={false}
              />
              {isOwnProfile && (
                <button
                  type="button"
                  onClick={openAvatarModal}
                  aria-label="Đổi ảnh đại diện"
                  title="Đổi hoặc cắt ảnh đại diện"
                  className="absolute -bottom-1 -right-1 w-9 h-9 rounded-full bg-white dark:bg-[#222B28] border site-hairline shadow-sm flex items-center justify-center text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#2B3632] transition-colors"
                >
                  <Camera className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h1 className="font-serif-display text-3xl sm:text-4xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  {profile.displayName}
                </h1>
                <p className="mt-1.5 text-xs text-[#52605A] dark:text-[#9EB0A8] inline-flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                  <span>
                    Tham gia từ{' '}
                    <span className="font-mono-nums">
                      {new Date(profile.joinedAt).toLocaleDateString('vi-VN')}
                    </span>
                  </span>
                </p>
              </div>

              {isOwnProfile ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setNoteDraft(activeNote24h?.noteText || '');
                      setNoteMood(activeNote24h?.noteMood || null);
                      setNoteModalOpen(true);
                    }}
                    className="px-3.5 py-2 min-h-[40px] rounded-xl border site-hairline text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-1.5 hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                    <span>Ghi chú 24h</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCloseFriendsModalOpen(true)}
                    className="px-3.5 py-2 min-h-[40px] rounded-xl border site-hairline text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-1.5 hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors whitespace-nowrap"
                  >
                    <Users className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                    <span>Bạn thân</span>
                    <span className="font-mono-nums text-[#52605A] dark:text-[#9EB0A8]">
                      ({myCloseFriends.length})
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openMessages()}
                    className="px-3.5 py-2 min-h-[40px] rounded-xl border site-hairline text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-1.5 hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors whitespace-nowrap"
                  >
                    <MessageSquare className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                    <span>Tin nhắn</span>
                    {unreadMessageCount > 0 && (
                      <span className="font-mono-nums font-semibold text-[#4C7E6D] dark:text-[#62B89A]">
                        ({unreadMessageCount})
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingBio((v) => !v)}
                    className="px-4 py-2 min-h-[40px] rounded-xl border site-hairline text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-1.5 hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-[#52605A] dark:text-[#9EB0A8]" />
                    <span>{editingBio ? 'Đóng chỉnh sửa' : 'Chỉnh sửa hồ sơ'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('diary')}
                    className="px-4 py-2 min-h-[40px] rounded-xl site-btn-primary text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <PenLine className="w-3.5 h-3.5" />
                    <span>Viết bài mới</span>
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      openMessages({
                        id: profile.id,
                        displayName: profile.displayName,
                        avatarId: profile.avatarId,
                      })
                    }
                    className="px-4 py-2 min-h-[40px] rounded-xl site-btn-primary text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Nhắn tin</span>
                  </button>
                  <button
                    type="button"
                    disabled={followBusy}
                    onClick={handleToggleFollow}
                    className={`px-4 py-2 min-h-[40px] rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-[transform,background-color] duration-150 active:scale-[0.97] whitespace-nowrap ${
                      profile.isFollowing
                        ? 'border site-hairline bg-[#EBF0ED] dark:bg-[#222B28] text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#DDE6E1] dark:hover:bg-[#2B3632]'
                        : 'border site-hairline text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]'
                    }`}
                  >
                    {profile.isFollowing ? (
                      <>
                        <UserCheck className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                        <span>Đang theo dõi</span>
                      </>
                    ) : (
                      <>
                        <UserPlus className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                        <span>Theo dõi</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={closeFriendsBusy}
                    onClick={handleToggleCloseFriend}
                    className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-[transform,background-color,border-color] duration-150 active:scale-[0.97] whitespace-nowrap ${
                      isProfileInCloseFriends
                        ? 'border border-[#4C7E6D] dark:border-[#62B89A] bg-[#EAF2EE] dark:bg-[#1D2C27] text-[#18221E] dark:text-[#EEF3F0]'
                        : 'border site-hairline text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                    <span>{isProfileInCloseFriends ? 'Đã thêm Bạn thân' : 'Thêm Bạn thân'}</span>
                  </button>
                </div>
              )}
            </div>

            <p className="mt-4 max-w-2xl text-sm sm:text-base text-[#2E3B35] dark:text-[#D2DCD7] leading-relaxed">
              {profile.bio ||
                (isOwnProfile
                  ? 'Chưa có giới thiệu bản thân.'
                  : 'Chưa có giới thiệu.')}
            </p>

            {/* Pinned Signature Track */}
            {(pinnedTrack || showcase?.pinnedTrackTitle || isOwnProfile) && (
              <div className="mt-4 inline-flex flex-wrap items-center gap-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#141A18] border site-hairline px-3 py-2 text-xs">
                <Music className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A] shrink-0" />
                <span className="text-[#52605A] dark:text-[#9EB0A8]">Bài hát tủ:</span>
                <span className="font-medium text-[#18221E] dark:text-[#EEF3F0]">
                  {pinnedTrack
                    ? `${pinnedTrack.title}${pinnedTrack.artist ? ` – ${pinnedTrack.artist}` : ''}`
                    : showcase?.pinnedTrackTitle || 'Chưa chọn bài hát tủ'}
                </span>
                {pinnedTrack && (
                  <button
                    type="button"
                    onClick={() =>
                      isPinnedTrackPlaying ? togglePlay() : playTrack(pinnedTrack.id)
                    }
                    className="px-2.5 py-1 min-h-[28px] rounded-lg site-btn-primary text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    {isPinnedTrackPlaying ? (
                      <>
                        <Pause className="w-3 h-3" />
                        <span>Tạm dừng</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3 h-3" />
                        <span>Nghe</span>
                      </>
                    )}
                  </button>
                )}
                {isOwnProfile && (
                  <button
                    type="button"
                    onClick={() => setTrackModalOpen(true)}
                    className="text-[11px] font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:underline whitespace-nowrap"
                  >
                    {pinnedTrack || showcase?.pinnedTrackTitle ? 'Đổi bài' : 'Chọn bài hát'}
                  </button>
                )}
              </div>
            )}

            {/* Public Stats */}
            <div className="mt-5 pt-4 border-t site-hairline flex flex-wrap items-center gap-6 text-xs text-[#52605A] dark:text-[#9EB0A8]">
              <span>
                <strong className="font-mono-nums text-sm text-[#18221E] dark:text-[#EEF3F0]">
                  {profile.publicPostCount}
                </strong>{' '}
                bài viết chia sẻ
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Flame className="w-3.5 h-3.5 text-[#CF8A23] dark:text-[#E8B15B]" />
                <strong className="font-mono-nums text-sm text-[#18221E] dark:text-[#EEF3F0]">
                  {writingStreak}
                </strong>{' '}
                ngày viết liên tiếp
              </span>
              <button
                type="button"
                onClick={() => openConnectionsModal('followers')}
                className="text-left hover:text-[#18221E] dark:hover:text-[#EEF3F0] hover:underline transition-colors"
              >
                <strong className="font-mono-nums text-sm text-[#18221E] dark:text-[#EEF3F0]">
                  {profile.followersCount}
                </strong>{' '}
                người theo dõi
              </button>
              <button
                type="button"
                onClick={() => openConnectionsModal('following')}
                className="text-left hover:text-[#18221E] dark:hover:text-[#EEF3F0] hover:underline transition-colors"
              >
                Đang theo dõi{' '}
                <strong className="font-mono-nums text-sm text-[#18221E] dark:text-[#EEF3F0]">
                  {profile.followingCount}
                </strong>
              </button>
            </div>
          </div>
        </div>

        {/* Inline Edit Bio Form (Owner Only) */}
        <AnimatePresence>
          {editingBio && isOwnProfile && (
            <motion.form
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              onSubmit={handleSaveOwnProfile}
              className="mt-6 pt-6 border-t site-hairline space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] mb-1">
                  Tên hiển thị
                </label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className="w-full max-w-md px-4 py-2.5 rounded-xl bg-white dark:bg-[#111615] border site-hairline text-sm text-[#18221E] dark:text-[#EEF3F0] focus:outline-none focus:border-[#4C7E6D]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] mb-1">
                  Giới thiệu ngắn (hiển thị công khai)
                </label>
                <textarea
                  rows={3}
                  maxLength={300}
                  value={draftBio}
                  onChange={(e) => setDraftBio(e.target.value)}
                  placeholder="Viết vài dòng giới thiệu về bạn..."
                  className="w-full px-4 py-2.5 rounded-xl bg-white dark:bg-[#111615] border site-hairline text-sm text-[#18221E] dark:text-[#EEF3F0] focus:outline-none focus:border-[#4C7E6D]"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={savingBio}
                  className="px-5 py-2.5 min-h-[42px] rounded-xl site-btn-primary text-xs font-medium"
                >
                  {savingBio ? 'Đang lưu...' : 'Lưu giới thiệu'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDraftName(profile.displayName);
                    setDraftBio(profile.bio);
                    setEditingBio(false);
                  }}
                  className="px-4 py-2.5 min-h-[42px] rounded-xl text-xs text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
                >
                  Hủy
                </button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>
      </section>

      {/* Chronological Literary Bibliography */}
      <section className={hasCustomBg ? 'site-paper-sheet rounded-2xl border p-4 sm:p-7 lg:p-8' : 'space-y-4'}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-baseline gap-3">
            <h2 className="font-serif-display text-xl sm:text-2xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
              Bài viết đã chia sẻ
            </h2>
            <span className="text-xs font-mono-nums text-[#6E7D76] dark:text-[#9EB0A8]">
              {profile.posts.length} bài viết
            </span>
          </div>
          <RefreshButton
            compact
            onRefresh={handleRefreshProfile}
            ariaLabel="Làm mới danh sách bài viết trang cá nhân"
          />
        </div>

        {profile.posts.length === 0 ? (
          <div className="py-10 text-center border-t site-hairline">
            <BookOpen className="w-7 h-7 text-[#6E7D76] dark:text-[#9EB0A8] mx-auto mb-3" />
            <p className="text-sm text-[#52605A] dark:text-[#9EB0A8] max-w-md mx-auto">
              {isOwnProfile
                ? 'Bạn chưa đăng bài viết công khai nào. Các trang nhật ký riêng tư của bạn luôn được giữ kín tại mục Kỷ niệm.'
                : 'Tác giả này chưa chia sẻ bài viết công khai nào.'}
            </p>
          </div>
        ) : (
          <div className="divide-y site-hairline">
            {profile.posts.map((post) => {
              const firstMood = post.moods[0] ? MOOD_MAP[post.moods[0]] : undefined;
              const moodText = post.moods
                .map((m) => (MOOD_MAP[m] ? `${MOOD_MAP[m].emoji} ${MOOD_MAP[m].label}` : m))
                .join(' · ');

              return (
                <article
                  key={post.id}
                  onClick={() => openProfilePost(post)}
                  className="group cursor-pointer py-6 first:pt-2 last:pb-0 rounded-xl px-2 -mx-2 hover:bg-[#EBF0ED]/45 dark:hover:bg-[#222B28]/45 transition-colors"
                >
                  <div className="flex flex-wrap items-center gap-x-2.5 text-xs text-[#52605A] dark:text-[#9EB0A8]">
                    <span>{formatVietnameseDateFull(post.entryDate)}</span>
                    {post.visibility === 'friends' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-[#4C7E6D] dark:text-[#62B89A] font-medium">
                          <Users className="w-3 h-3" />
                          <span>Bạn thân</span>
                        </span>
                      </>
                    )}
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
                  </div>
                  <h3 className="mt-2 font-serif-display text-xl sm:text-2xl font-semibold text-[#18221E] dark:text-[#EEF3F0] group-hover:text-[#4C7E6D] dark:group-hover:text-[#62B89A] transition-colors">
                    {post.title}
                  </h3>
                  <p className="mt-2 reading-prose max-w-2xl text-[#2E3B35] dark:text-[#D2DCD7] line-clamp-3 whitespace-pre-wrap">
                    {post.content}
                  </p>
                  <div className="mt-4 flex items-center justify-between text-xs text-[#52605A] dark:text-[#9EB0A8]">
                    <span className="inline-flex items-center gap-4 font-mono-nums">
                      <span className="inline-flex items-center gap-1">
                        <Heart className="w-3.5 h-3.5 text-[#C9685D] dark:text-[#E58E87]" />{' '}
                        {post.likesCount}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MessageCircle className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />{' '}
                        {post.commentsCount}
                      </span>
                      {post.reactions && post.reactions.total > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <span>
                            {REACTION_OPTIONS.filter((opt) => (post.reactions?.counts[opt.id] || 0) > 0)
                              .slice(0, 3)
                              .map((opt) => opt.emoji)
                              .join('')}
                          </span>
                          <span>{post.reactions.total}</span>
                        </span>
                      )}
                    </span>
                    <span className="text-[#4C7E6D] dark:text-[#62B89A] font-medium inline-flex items-center gap-1 group-hover:underline">
                      <span>Đọc bài viết</span>
                      <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Anonymous & Named Profile Q&A Box */}
      <ProfileQaSection
        targetUserId={profile.id}
        targetDisplayName={profile.displayName}
        isOwnProfile={isOwnProfile}
        hasCustomBg={hasCustomBg}
      />

      {/* Reading Modal */}
      <AnimatePresence>
        {readingPost && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
            onClick={closeReadingModal}
          >
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.985 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              className={`w-full ${getReadingWidthClass(readingPrefs.maxWidth)} max-h-[92dvh] sm:max-h-[86dvh] overflow-y-auto overscroll-contain rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#19201E] border site-hairline p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-8 lg:p-10 shadow-xl shadow-black/15 space-y-5`}
            >
              {deletedReadingNotice ? (
                <div className="py-8 text-center space-y-4">
                  <div className="w-12 h-12 rounded-full bg-[#FDF5F4] dark:bg-[#332020] text-[#B55654] dark:text-[#E58E87] flex items-center justify-center mx-auto">
                    <AlertCircle className="w-6 h-6" />
                  </div>
                  <div className="space-y-1.5 max-w-md mx-auto">
                    <h2 className="font-serif-display text-2xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                      Bài viết không còn tồn tại
                    </h2>
                    <p className="text-sm text-[#52605A] dark:text-[#9EB0A8]">
                      {deletedReadingNotice}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      closeReadingModal();
                      loadProfile(false);
                    }}
                    className="px-5 py-2.5 min-h-[42px] rounded-xl site-btn-primary text-xs font-medium"
                  >
                    Đóng &amp; cập nhật trang
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex items-start justify-between gap-4 pb-4 border-b site-hairline">
                    <div>
                      <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">
                        {formatVietnameseDateFull(readingPost.entryDate)}
                        {readingPost.visibility === 'friends' && ' · Bạn thân'}
                      </p>
                      <h2 className="mt-1 font-serif-display text-2xl sm:text-3xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                        {readingPost.title}
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={closeReadingModal}
                      className="w-10 h-10 flex items-center justify-center rounded-xl text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
                      aria-label="Đóng bài viết"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                  <div className="reading-prose text-[#18221E] dark:text-[#EEF3F0] whitespace-pre-wrap">
                    {readingPost.content}
                  </div>
                  {readingPost.images.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                      {readingPost.images.map((img) => (
                        <div key={img.id} className="rounded-xl overflow-hidden border site-hairline">
                          <PublicMediaImage
                            mediaId={img.id}
                            alt={img.originalName}
                            className="w-full h-56 object-cover"
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Multi-Emoji Reactions Bar */}
                  <div className="pt-2">
                    <PostReactionsBar post={readingPost} onReact={handleReactReadingPost} />
                  </div>

                  {/* Like & Bookmark Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 py-4 border-y site-hairline">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleReadingLike(readingPost)}
                        className={`px-3.5 py-2 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                          readingPost.likedByMe
                            ? 'border-[#ECCAC7] dark:border-[#543130] bg-[#FDF5F4] dark:bg-[#332020] text-[#B55654] dark:text-[#E58E87]'
                            : 'site-hairline text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]'
                        }`}
                      >
                        <Heart className={`w-4 h-4 ${readingPost.likedByMe ? 'fill-current' : ''}`} />
                        <span className="font-mono-nums">{readingPost.likesCount} Thích</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleReadingBookmark(readingPost)}
                        className={`px-3.5 py-2 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                          readingPost.bookmarkedByMe
                            ? 'border-[#B9D5C9] dark:border-[#2E4A3F] bg-[#EAF2EE] dark:bg-[#1D2C27] text-[#4C7E6D] dark:text-[#62B89A]'
                            : 'site-hairline text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]'
                        }`}
                      >
                        <Bookmark
                          className={`w-4 h-4 ${readingPost.bookmarkedByMe ? 'fill-current' : ''}`}
                        />
                        <span>{readingPost.bookmarkedByMe ? 'Đã lưu' : 'Lưu bài viết'}</span>
                      </button>
                    </div>
                    {readingPost.tags.length > 0 && (
                      <span className="text-xs text-[#6E7D76] dark:text-[#9EB0A8]">
                        {readingPost.tags.map((t) => `#${t}`).join(' · ')}
                      </span>
                    )}
                  </div>

                  {/* Comments Section (Threaded & Editable) */}
                  <CommentsThreadSection
                    key={readingPost.id}
                    comments={comments}
                    commentsCount={readingPost.commentsCount}
                    postOwnerId={readingPost.userId}
                    user={user}
                    loading={loadingComments}
                    error={commentsError}
                    onRetry={() => void openProfilePost(readingPost)}
                    onOpenAuth={(reason) => openAuthModal(reason)}
                    onSelectAuthor={(authorId) => {
                      closeReadingModal();
                      navigate('profile', { profileUserId: authorId });
                    }}
                    onAddComment={handleAddComment}
                    onEditComment={handleEditComment}
                    onToggleCommentLike={handleToggleCommentLike}
                    onDeleteComment={handleDeleteComment}
                  />
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Followers / Following Modal */}
      <AnimatePresence>
        {connectionsKind && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs p-0 sm:p-4"
            onClick={() => setConnectionsKind(null)}
          >
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.985 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              className="w-full max-w-md max-h-[82dvh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#19201E] border site-hairline shadow-xl shadow-black/15 overflow-hidden"
            >
              <div className="px-5 py-4 border-b site-hairline flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Users className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A] shrink-0" />
                  <h3 className="font-serif-display text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0] truncate">
                    {connectionsKind === 'followers' ? 'Người theo dõi' : 'Đang theo dõi'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setConnectionsKind(null)}
                  className="w-9 h-9 flex items-center justify-center rounded-xl text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
                  aria-label="Đóng danh sách"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto overscroll-contain p-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
                {connectionsLoading ? (
                  <p className="py-8 text-center text-xs text-[#52605A] dark:text-[#9EB0A8]">
                    Đang tải danh sách...
                  </p>
                ) : connectionsList.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#52605A] dark:text-[#9EB0A8]">
                    {connectionsKind === 'followers'
                      ? 'Chưa có người theo dõi nào.'
                      : 'Chưa theo dõi thành viên nào.'}
                  </p>
                ) : (
                  <ul className="divide-y site-hairline">
                    {connectionsList.map((member) => (
                      <li
                        key={member.id}
                        className="py-2.5 px-1.5 flex items-center justify-between gap-3"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setConnectionsKind(null);
                            navigate('profile', { profileUserId: member.id });
                          }}
                          className="flex items-center gap-3 min-w-0 flex-1 text-left group"
                        >
                          <UserAvatar
                            avatarId={member.avatarId}
                            name={member.displayName}
                            sizeClass="w-10 h-10"
                            thumb
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[#18221E] dark:text-[#EEF3F0] truncate group-hover:underline">
                              {member.displayName}
                            </p>
                            {member.bio && (
                              <p className="text-xs text-[#52605A] dark:text-[#9EB0A8] truncate">
                                {member.bio}
                              </p>
                            )}
                          </div>
                        </button>
                        {member.id !== user?.id && (
                          <button
                            type="button"
                            onClick={() => {
                              setConnectionsKind(null);
                              openMessages({
                                id: member.id,
                                displayName: member.displayName,
                                avatarId: member.avatarId,
                              });
                            }}
                            className="px-3 py-1.5 min-h-[36px] rounded-xl border site-hairline text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                          >
                            <MessageSquare className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                            <span>Nhắn tin</span>
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Edit 24h Note Modal */}
      <AnimatePresence>
        {noteModalOpen && isOwnProfile && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs p-0 sm:p-4"
            onClick={() => setNoteModalOpen(false)}
          >
            <motion.form
              initial={{ opacity: 0, y: 12, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.985 }}
              transition={{ duration: 0.16 }}
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleSaveNote24h}
              className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#19201E] border site-hairline p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-6 space-y-4 shadow-xl shadow-black/15"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  Ghi chú 24h của bạn
                </h3>
                <button
                  type="button"
                  onClick={() => setNoteModalOpen(false)}
                  className="w-9 h-9 flex items-center justify-center rounded-xl text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">
                Chia sẻ một dòng trạng thái ngắn hiển thị trong 24 giờ trên hồ sơ và Cộng đồng.
              </p>
              <div>
                <input
                  type="text"
                  maxLength={60}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder="Ví dụ: Đang nghe mưa rơi ngoài hiên..."
                  className="w-full px-3.5 py-2.5 min-h-[42px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm text-[#18221E] dark:text-[#EEF3F0]"
                />
                <p className="mt-1 text-right text-[11px] font-mono-nums text-[#6E7D76] dark:text-[#9EB0A8]">
                  {noteDraft.length}/60
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {MOOD_LIST.slice(0, 8).map((m) => {
                  const selected = noteMood === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setNoteMood(selected ? null : m.id)}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs inline-flex items-center gap-1 transition-colors ${
                        selected
                          ? 'border-[#4C7E6D] bg-[#EAF2EE] dark:bg-[#1D2C27] text-[#18221E] dark:text-[#EEF3F0] font-medium'
                          : 'site-hairline text-[#52605A] dark:text-[#9EB0A8]'
                      }`}
                    >
                      <span>{m.emoji}</span>
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t site-hairline">
                <button
                  type="button"
                  disabled={savingNote}
                  onClick={async () => {
                    if (!user) return;
                    setSavingNote(true);
                    try {
                      const updated = await saveMyNote24h(user, '', null);
                      setShowcase(updated);
                      setNoteDraft('');
                      setNoteMood(null);
                      setNoteModalOpen(false);
                      showToast('Đã gỡ ghi chú 24h.', 'info');
                    } catch (err) {
                      showToast(getFriendlyFirebaseErrorMessage(err, 'Không thể xóa ghi chú.'), 'error');
                    } finally {
                      setSavingNote(false);
                    }
                  }}
                  className="px-3 py-2 rounded-xl text-xs font-medium text-[#B55654] dark:text-[#E58E87] hover:bg-[#FDF5F4] dark:hover:bg-[#332020]"
                >
                  Xóa ghi chú
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setNoteModalOpen(false)}
                    className="px-4 py-2 rounded-xl text-xs font-medium text-[#52605A] dark:text-[#9EB0A8]"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={savingNote}
                    className="px-5 py-2 min-h-[40px] rounded-xl site-btn-primary text-xs font-medium disabled:opacity-50"
                  >
                    {savingNote ? 'Đang lưu...' : 'Đăng ghi chú'}
                  </button>
                </div>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Pinned Signature Track Picker Modal */}
      <AnimatePresence>
        {trackModalOpen && isOwnProfile && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs p-0 sm:p-4"
            onClick={() => setTrackModalOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.985 }}
              transition={{ duration: 0.16 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md max-h-[80dvh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#19201E] border site-hairline shadow-xl shadow-black/15 overflow-hidden"
            >
              <div className="px-5 py-4 border-b site-hairline flex items-center justify-between gap-3">
                <h3 className="font-serif-display text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-2">
                  <Music className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A]" />
                  <span>Chọn bài hát tủ trên hồ sơ</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setTrackModalOpen(false)}
                  className="w-9 h-9 flex items-center justify-center rounded-xl text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4 space-y-2 pb-[calc(1rem+env(safe-area-inset-bottom))]">
                {siteTracks.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#6E7D76] dark:text-[#9EB0A8]">
                    Hiện chưa có bản nhạc nào trong thư viện phát của trang web.
                  </p>
                ) : (
                  siteTracks.map((t) => {
                    const selected = showcase?.pinnedTrackId === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        disabled={savingTrack}
                        onClick={() => void handleSelectPinnedTrack({ id: t.id, title: t.title })}
                        className={`w-full p-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                          selected
                            ? 'border-[#4C7E6D] bg-[#EAF2EE]/80 dark:bg-[#1D2C27]'
                            : 'site-hairline hover:bg-[#F6F8F7] dark:hover:bg-[#141A18]'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#18221E] dark:text-[#EEF3F0] truncate">
                            {t.title}
                          </p>
                          {t.artist && (
                            <p className="text-[11px] text-[#6E7D76] dark:text-[#9EB0A8] truncate">
                              {t.artist}
                            </p>
                          )}
                        </div>
                        <span className="text-[11px] font-medium text-[#4C7E6D] dark:text-[#62B89A] shrink-0">
                          {selected ? 'Đang ghim' : 'Chọn'}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
              {(showcase?.pinnedTrackId || showcase?.pinnedTrackTitle) && (
                <div className="px-5 py-3 border-t site-hairline flex justify-end">
                  <button
                    type="button"
                    disabled={savingTrack}
                    onClick={() => void handleSelectPinnedTrack(null)}
                    className="px-3.5 py-2 rounded-xl text-xs font-medium text-[#B55654] dark:text-[#E58E87] hover:bg-[#FDF5F4] dark:hover:bg-[#332020]"
                  >
                    Gỡ bài hát tủ
                  </button>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <CloseFriendsManagerModal
        open={closeFriendsModalOpen}
        onClose={() => setCloseFriendsModalOpen(false)}
        onSaved={(ids) => setMyCloseFriends(ids)}
      />
    </div>
  );
}
