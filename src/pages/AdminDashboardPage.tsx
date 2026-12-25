import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  LayoutDashboard,
  Users,
  FileText,
  Music,
  Palette,
  Database,
  Search,
  Lock,
  Unlock,
  Shield,
  Trash2,
  Eye,
  EyeOff,
  ArrowUp,
  ArrowDown,
  Star,
  Upload,
  RotateCcw,
  Download,
  Check,
  X,
  Plus,
  Image as ImageIcon,
  ShieldCheck,
  Edit3,
  AudioLines,
  ChevronDown,
  ChevronUp,
  Lightbulb,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { formatDuration } from '../lib/api';
import { getFriendlyFirebaseErrorMessage } from '../lib/firebase';
import { uploadImageAssetToFirestore } from '../lib/firebaseMedia';
import {
  adminCreatePlaylist,
  adminDeleteAmbientTrack,
  adminDeleteMusicTrack,
  adminDeletePlaylist,
  adminDeletePublicComment,
  adminDeletePublicPost,
  adminDeleteSiteIdea,
  adminDeleteUserAccountData,
  adminExportSystemBackup,
  adminFetchSystemLogs,
  adminLoadAmbientTracks,
  adminLoadMusicLibrary,
  adminReorderAmbientTracks,
  adminReorderMusicTracks,
  adminResetAppearance,
  adminResolveReport,
  adminRestoreSiteSettings,
  adminSaveSiteSettings,
  adminSetUserRole,
  adminSetUserStatus,
  adminToggleFeaturePost,
  adminToggleHidePost,
  adminUpdateAmbientTrack,
  adminUpdateMusicTrack,
  adminUpdateSiteIdea,
  adminUploadAmbientTrack,
  adminUploadMusicTrack,
  fetchAdminModerationData,
  fetchAdminOverview,
  fetchAdminSiteIdeas,
  fetchAdminUsers,
  fetchMyDiaryEntry,
  saveDiaryEntry,
  type AdminCommentRow,
  type AdminLogRow,
  type AdminOverviewStats,
  type AdminPlaylistRow,
  type AdminPostRow,
  type AdminReportRow,
  type AdminUserRow,
} from '../lib/firebaseService';
import {
  DEFAULT_APPEARANCE,
  DEFAULT_BRANDING,
  FONT_OPTIONS,
  SITE_IDEA_CATEGORIES,
  SITE_IDEA_STATUS_META,
  THEME_PRESETS,
  type DiaryEntry,
  type PostVisibility,
  type SiteAmbientTrack,
  type SiteAppearanceConfig,
  type SiteBrandingConfig,
  type SiteIdea,
  type SiteIdeaCategory,
  type SiteIdeaStatus,
  type SiteMusicTrack,
  type ThemePresetId,
} from '../shared/moods';
import { PublicMediaImage, UserAvatar } from '../components/AuthMedia';
import { BrandLogo } from '../components/BrandLogo';
import { IdeaStatusIcon } from '../components/IdeaFeedback';
import { RefreshButton } from '../components/RefreshButton';

type AdminTab = 'overview' | 'users' | 'moderation' | 'ideas' | 'music' | 'appearance' | 'system';

function toSafeHexColor(value: string | undefined, fallback: string): string {
  const trimmed = (value || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function detectAudioDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    let settled = false;
    const finish = (dur: number) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(dur);
    };
    const timer = window.setTimeout(() => finish(0), 1500);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const dur = Number.isFinite(audio.duration) ? Math.round(audio.duration) : 0;
      finish(dur);
    };
    audio.onerror = () => finish(0);
    audio.src = url;
  });
}

export function AdminDashboardPage() {
  const {
    user,
    navigate,
    appearance,
    branding,
    refreshSiteConfig,
    refreshSiteMusic,
    refreshAmbientMusic,
    communityVersion,
    bumpCommunityVersion,
    musicVersion,
    profileVersion,
    openCommunityPost,
    showToast,
    confirmAction,
  } = useApp();

  const [tab, setTab] = useState<AdminTab>('overview');

  // Overview
  const [stats, setStats] = useState<AdminOverviewStats | null>(null);
  const [recentLogs, setRecentLogs] = useState<AdminLogRow[]>([]);
  const [logsExpanded, setLogsExpanded] = useState(false);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  // Users
  const [userSearch, setUserSearch] = useState('');
  const [usersList, setUsersList] = useState<AdminUserRow[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);

  // Moderation
  const [postSearch, setPostSearch] = useState('');
  const [postVisFilter, setPostVisFilter] = useState('');
  const [postsList, setPostsList] = useState<AdminPostRow[]>([]);
  const [commentsList, setCommentsList] = useState<AdminCommentRow[]>([]);
  const [reportsList, setReportsList] = useState<AdminReportRow[]>([]);
  const [moderationLoading, setModerationLoading] = useState(false);
  const [moderationError, setModerationError] = useState<string | null>(null);
  const [editingPost, setEditingPost] = useState<AdminPostRow | null>(null);
  const [editingFullEntry, setEditingFullEntry] = useState<DiaryEntry | null>(null);
  const [editPostTitle, setEditPostTitle] = useState('');
  const [editPostContent, setEditPostContent] = useState('');
  const [editPostVis, setEditPostVis] = useState<PostVisibility>('public');
  const [loadingEditEntry, setLoadingEditEntry] = useState(false);
  const [savingPostEdit, setSavingPostEdit] = useState(false);

  useBodyScrollLock(Boolean(editingPost));

  useEffect(() => {
    if (!editingPost) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !savingPostEdit) {
        setEditingPost(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingPost, savingPostEdit]);

  // Music
  const [playlists, setPlaylists] = useState<AdminPlaylistRow[]>([]);
  const [musicTracks, setMusicTracks] = useState<SiteMusicTrack[]>([]);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [trackTitle, setTrackTitle] = useState('');
  const [trackArtist, setTrackArtist] = useState('');
  const [trackPlaylistId, setTrackPlaylistId] = useState('');
  const [pendingCoverFile, setPendingCoverFile] = useState<File | null>(null);
  const [uploadingMusic, setUploadingMusic] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    fileName: string;
    index: number;
    total: number;
    percent: number;
  } | null>(null);
  const [editingTrackId, setEditingTrackId] = useState<string | null>(null);
  const [editTrackTitle, setEditTrackTitle] = useState('');
  const [editTrackArtist, setEditTrackArtist] = useState('');
  const [musicLoading, setMusicLoading] = useState(false);
  const [musicError, setMusicError] = useState<string | null>(null);

  // Independent Ambient Background Music (Nhạc nền)
  const [ambientTracksList, setAmbientTracksList] = useState<SiteAmbientTrack[]>([]);
  const [ambientTitle, setAmbientTitle] = useState('');
  const [uploadingAmbient, setUploadingAmbient] = useState(false);
  const [ambientUploadProgress, setAmbientUploadProgress] = useState<{
    fileName: string;
    index: number;
    total: number;
    percent: number;
  } | null>(null);
  const [editingAmbientId, setEditingAmbientId] = useState<string | null>(null);
  const [editAmbientTitle, setEditAmbientTitle] = useState('');

  // Appearance & Branding Drafts
  const [draftApp, setDraftApp] = useState<SiteAppearanceConfig>(appearance);
  const [draftBrand, setDraftBrand] = useState<SiteBrandingConfig>(branding);
  const [savingApp, setSavingApp] = useState(false);
  const [savingBrand, setSavingBrand] = useState(false);
  const [uploadingAsset, setUploadingAsset] = useState<'home_bg' | 'community_bg' | 'logo' | null>(
    null
  );

  // Ideas & Feedback
  const [ideasList, setIdeasList] = useState<SiteIdea[]>([]);
  const [ideasLoading, setIdeasLoading] = useState(false);
  const [ideasError, setIdeasError] = useState<string | null>(null);
  const [ideaSearch, setIdeaSearch] = useState('');
  const [ideaStatusFilter, setIdeaStatusFilter] = useState<'all' | SiteIdeaStatus>('all');
  const [ideaCategoryFilter, setIdeaCategoryFilter] = useState<'all' | SiteIdeaCategory>('all');
  const [ideaNoteDrafts, setIdeaNoteDrafts] = useState<Record<string, string>>({});
  const [savingIdeaId, setSavingIdeaId] = useState<string | null>(null);

  // System logs & backup
  const [allLogs, setAllLogs] = useState<AdminLogRow[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);

  const musicFileRef = useRef<HTMLInputElement | null>(null);
  const ambientFileRef = useRef<HTMLInputElement | null>(null);
  const coverFileRef = useRef<HTMLInputElement | null>(null);
  const homeBgFileRef = useRef<HTMLInputElement | null>(null);
  const commBgFileRef = useRef<HTMLInputElement | null>(null);
  const logoFileRef = useRef<HTMLInputElement | null>(null);
  const restoreFileRef = useRef<HTMLInputElement | null>(null);

  const draftAppDirtyRef = useRef(false);
  const draftBrandDirtyRef = useRef(false);

  useEffect(() => {
    if (!draftAppDirtyRef.current) {
      setDraftApp(appearance);
    }
    if (!draftBrandDirtyRef.current) {
      setDraftBrand(branding);
    }
  }, [appearance, branding]);

  const updateDraftApp = useCallback(
    (updater: SiteAppearanceConfig | ((prev: SiteAppearanceConfig) => SiteAppearanceConfig)) => {
      draftAppDirtyRef.current = true;
      setDraftApp(updater);
    },
    []
  );

  const loadOverview = useCallback(
    async (options?: { throwOnError?: boolean }) => {
      if (!user?.id) return;
      setOverviewLoading(true);
      setOverviewError(null);
      try {
        const res = await fetchAdminOverview(user.id);
        setStats(res.stats);
        setRecentLogs(res.recentLogs);
      } catch (err) {
        const msg = getFriendlyFirebaseErrorMessage(err, 'Không thể tải thống kê quản trị.');
        setOverviewError(msg);
        if (options?.throwOnError) throw err;
        showToast(msg, 'error');
      } finally {
        setOverviewLoading(false);
      }
    },
    [showToast, user?.id]
  );

  const loadUsers = useCallback(
    async (options?: { throwOnError?: boolean }) => {
      setUsersLoading(true);
      setUsersError(null);
      try {
        const users = await fetchAdminUsers(userSearch);
        setUsersList(users);
      } catch (err) {
        const msg = getFriendlyFirebaseErrorMessage(err, 'Không thể tải danh sách thành viên.');
        setUsersError(msg);
        if (options?.throwOnError) throw err;
        showToast(msg, 'error');
      } finally {
        setUsersLoading(false);
      }
    },
    [showToast, userSearch]
  );

  const loadModeration = useCallback(
    async (options?: { throwOnError?: boolean }) => {
      if (!user?.id) return;
      setModerationLoading(true);
      setModerationError(null);
      try {
        const res = await fetchAdminModerationData(user.id, {
          search: postSearch,
        });
        let filteredPosts = res.posts;
        if (postVisFilter === 'visible') {
          filteredPosts = filteredPosts.filter(
            (p) => p.visibility === 'public' && !p.hiddenByAdmin
          );
        } else if (postVisFilter === 'hidden') {
          filteredPosts = filteredPosts.filter((p) => Boolean(p.hiddenByAdmin));
        } else if (postVisFilter === 'private') {
          filteredPosts = filteredPosts.filter((p) => p.visibility !== 'public');
        }
        setPostsList(filteredPosts);
        setCommentsList(res.comments);
        setReportsList(res.reports);
      } catch (err) {
        const msg = getFriendlyFirebaseErrorMessage(err, 'Không thể tải dữ liệu kiểm duyệt bài viết.');
        setModerationError(msg);
        if (options?.throwOnError) throw err;
        showToast(msg, 'error');
      } finally {
        setModerationLoading(false);
      }
    },
    [postSearch, postVisFilter, showToast, user?.id]
  );

  const loadMusic = useCallback(
    async (options?: { throwOnError?: boolean }) => {
      setMusicLoading(true);
      setMusicError(null);
      try {
        const [res, ambientRes] = await Promise.all([
          adminLoadMusicLibrary(),
          adminLoadAmbientTracks(),
        ]);
        setPlaylists(res.playlists);
        setMusicTracks(res.tracks);
        setAmbientTracksList(ambientRes);
      } catch (err) {
        const msg = getFriendlyFirebaseErrorMessage(err, 'Không thể tải thư viện nhạc.');
        setMusicError(msg);
        if (options?.throwOnError) throw err;
        showToast(msg, 'error');
      } finally {
        setMusicLoading(false);
      }
    },
    [showToast]
  );

  const loadIdeas = useCallback(
    async (options?: { throwOnError?: boolean }) => {
      setIdeasLoading(true);
      setIdeasError(null);
      try {
        const items = await fetchAdminSiteIdeas();
        setIdeasList(items);
        setIdeaNoteDrafts((prev) => {
          const next = { ...prev };
          items.forEach((item) => {
            if (!(item.id in next)) {
              next[item.id] = item.adminNote;
            }
          });
          return next;
        });
      } catch (err) {
        const msg = getFriendlyFirebaseErrorMessage(err, 'Không thể tải danh sách ý tưởng góp ý.');
        setIdeasError(msg);
        if (options?.throwOnError) throw err;
        showToast(msg, 'error');
      } finally {
        setIdeasLoading(false);
      }
    },
    [showToast]
  );

  const loadLogs = useCallback(
    async (options?: { throwOnError?: boolean }) => {
      setLogsLoading(true);
      setLogsError(null);
      try {
        const logs = await adminFetchSystemLogs();
        setAllLogs(logs);
      } catch (err) {
        const msg = getFriendlyFirebaseErrorMessage(err, 'Không thể tải nhật ký hệ thống.');
        setLogsError(msg);
        if (options?.throwOnError) throw err;
        showToast(msg, 'error');
      } finally {
        setLogsLoading(false);
      }
    },
    [showToast]
  );

  const handleRefreshAdmin = useCallback(async () => {
    const tasks: Promise<unknown>[] = [
      refreshSiteConfig({ throwOnError: true }),
      refreshSiteMusic({ throwOnError: true }),
      refreshAmbientMusic({ throwOnError: true }),
    ];
    if (tab === 'overview') tasks.push(loadOverview({ throwOnError: true }));
    if (tab === 'users') tasks.push(loadUsers({ throwOnError: true }));
    if (tab === 'moderation') tasks.push(loadModeration({ throwOnError: true }));
    if (tab === 'ideas') tasks.push(loadIdeas({ throwOnError: true }));
    if (tab === 'music') tasks.push(loadMusic({ throwOnError: true }));
    if (tab === 'system') tasks.push(loadLogs({ throwOnError: true }));
    await Promise.all(tasks);
  }, [
    loadIdeas,
    loadLogs,
    loadModeration,
    loadMusic,
    loadOverview,
    loadUsers,
    refreshAmbientMusic,
    refreshSiteConfig,
    refreshSiteMusic,
    tab,
  ]);

  useEffect(() => {
    if (tab === 'overview') void loadOverview();
    if (tab === 'users') void loadUsers();
    if (tab === 'moderation') void loadModeration();
    if (tab === 'ideas') void loadIdeas();
    if (tab === 'music') void loadMusic();
    if (tab === 'system') void loadLogs();
  }, [tab, loadOverview, loadUsers, loadModeration, loadIdeas, loadMusic, loadLogs]);

  useEffect(() => {
    if (communityVersion === 0 && musicVersion === 0 && profileVersion === 0) return;
    if (tab === 'overview') void loadOverview();
    if (tab === 'users') void loadUsers();
    if (tab === 'moderation') void loadModeration();
    if (tab === 'ideas') void loadIdeas();
    if (tab === 'music') void loadMusic();
    if (tab === 'system') void loadLogs();
  }, [communityVersion, musicVersion, profileVersion, tab, loadOverview, loadUsers, loadModeration, loadIdeas, loadMusic, loadLogs]);

  useEffect(() => {
    if (!user) return;
    setUsersList((prev) =>
      prev.map((u) =>
        u.id === user.id ? { ...u, avatarId: user.avatarId, displayName: user.displayName } : u
      )
    );
  }, [user?.id, user?.avatarId, user?.displayName]);

  if (!user || user.role !== 'admin') {
    return (
      <div className="max-w-xl mx-auto site-paper-sheet rounded-2xl border p-8 text-center">
        <p className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
          Quyền truy cập hạn chế
        </p>
        <p className="mt-2 text-sm text-[#52605A] dark:text-[#9EB0A8]">
          Trang này chỉ dành cho Quản trị viên của hệ thống.
        </p>
      </div>
    );
  }

  // User Actions
  const handleToggleLockUser = async (target: AdminUserRow) => {
    const nextStatus = target.status === 'locked' ? 'active' : 'locked';
    try {
      await adminSetUserStatus(user, target.id, nextStatus);
      showToast(
        nextStatus === 'locked'
          ? `Đã tạm khóa tài khoản ${target.displayName}.`
          : `Đã mở khóa tài khoản ${target.displayName}.`,
        'info'
      );
      await loadUsers();
      bumpCommunityVersion();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể cập nhật trạng thái.', 'error');
    }
  };

  const handleToggleRoleUser = async (target: AdminUserRow) => {
    const nextRole = target.role === 'admin' ? 'member' : 'admin';
    confirmAction({
      title: nextRole === 'admin' ? 'Cấp quyền Quản trị viên?' : 'Hạ về Thành viên thường?',
      description: `Bạn muốn đổi quyền của ${target.displayName} (${target.email}) thành ${
        nextRole === 'admin' ? 'Quản trị viên' : 'Thành viên'
      }?`,
      confirmLabel: 'Xác nhận đổi quyền',
      onConfirm: async () => {
        await adminSetUserRole(user, target.id, nextRole);
        showToast('Đã cập nhật vai trò tài khoản.', 'success');
        await loadUsers();
        bumpCommunityVersion();
      },
    });
  };

  const handleDeleteUser = (target: AdminUserRow) => {
    confirmAction({
      title: `Xóa hồ sơ tài khoản ${target.displayName}?`,
      description: 'Hồ sơ và các bài viết công khai của tài khoản này sẽ bị xóa khỏi hệ thống.',
      confirmLabel: 'Xóa hồ sơ',
      dangerous: true,
      onConfirm: async () => {
        await adminDeleteUserAccountData(user, target);
        showToast('Đã xóa hồ sơ tài khoản.', 'info');
        await loadUsers();
        bumpCommunityVersion();
      },
    });
  };

  // Moderation Actions
  const openEditPostModal = async (post: AdminPostRow) => {
    setEditingPost(post);
    setEditingFullEntry(null);
    setEditPostTitle(post.title);
    setEditPostContent(post.content);
    setEditPostVis(post.visibility);
    setLoadingEditEntry(true);
    try {
      const full = await fetchMyDiaryEntry(post.id);
      setEditingFullEntry(full);
    } catch {
      // Fallback to basic row metadata
    } finally {
      setLoadingEditEntry(false);
    }
  };

  const handleSavePostEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPost || loadingEditEntry) return;
    setSavingPostEdit(true);
    try {
      await saveDiaryEntry(user, {
        id: editingPost.id,
        title: editPostTitle.trim(),
        content: editPostContent.trim(),
        entryDate: editingFullEntry?.entryDate || editingPost.entryDate,
        moods: editingFullEntry?.moods || [],
        tags: editingFullEntry?.tags || [],
        images: editingFullEntry?.images || [],
        visibility: editPostVis,
        allowedViewerIds: editPostVis === 'friends' ? editingFullEntry?.allowedViewerIds : undefined,
        isFavorite: editingFullEntry?.isFavorite ?? false,
      });
      setEditingPost(null);
      setEditingFullEntry(null);
      await loadModeration();
      bumpCommunityVersion();
      showToast('Đã cập nhật bài viết.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể sửa bài viết.', 'error');
    } finally {
      setSavingPostEdit(false);
    }
  };

  const handleToggleHidePost = async (post: AdminPostRow) => {
    try {
      await adminToggleHidePost(user, post);
      const nextHidden = !post.hiddenByAdmin;
      setPostsList((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, hiddenByAdmin: nextHidden } : p))
      );
      bumpCommunityVersion();
      showToast(nextHidden ? 'Đã ẩn bài viết khỏi Cộng đồng.' : 'Đã hiện lại bài viết.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lỗi cập nhật bài viết.', 'error');
    }
  };

  const handleToggleFeaturePost = async (post: AdminPostRow) => {
    try {
      await adminToggleFeaturePost(user, post);
      const nextFeatured = !post.isFeatured;
      setPostsList((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, isFeatured: nextFeatured } : p))
      );
      bumpCommunityVersion();
      showToast(
        nextFeatured ? 'Đã ghim bài viết lên mục Nổi bật.' : 'Đã bỏ ghim Nổi bật.',
        'info'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lỗi cập nhật nổi bật.', 'error');
    }
  };

  const handleDeletePost = (post: AdminPostRow) => {
    confirmAction({
      title: 'Xóa bài viết này?',
      description: `Bài "${post.title || '(Không tiêu đề)'}" của ${post.authorName} sẽ bị xóa vĩnh viễn trên mọi tài khoản.`,
      confirmLabel: 'Xóa bài viết',
      dangerous: true,
      onConfirm: async () => {
        await adminDeletePublicPost(user, post);
        setPostsList((prev) => prev.filter((p) => p.id !== post.id));
        bumpCommunityVersion();
        showToast('Đã xóa bài viết.', 'info');
      },
    });
  };

  const handleDeleteComment = async (comment: AdminCommentRow) => {
    try {
      await adminDeletePublicComment(user, comment);
      setCommentsList((prev) => prev.filter((c) => c.id !== comment.id));
      bumpCommunityVersion();
      showToast('Đã xóa bình luận.', 'info');
    } catch {
      showToast('Không thể xóa bình luận.', 'error');
    }
  };

  const handleReportStatus = async (id: string, status: 'resolved' | 'dismissed') => {
    try {
      await adminResolveReport(user, id, status);
      setReportsList((prev) => prev.map((r) => (r.id === id ? { ...r, status } : r)));
      bumpCommunityVersion();
      showToast('Đã xử lý báo cáo.', 'success');
    } catch {
      showToast('Không thể cập nhật báo cáo.', 'error');
    }
  };

  // Ideas Actions
  const handleUpdateIdea = async (idea: SiteIdea, nextStatus: SiteIdeaStatus) => {
    const draftNote = ideaNoteDrafts[idea.id] ?? idea.adminNote;
    setSavingIdeaId(idea.id);
    try {
      const updated = await adminUpdateSiteIdea(user, idea, {
        status: nextStatus,
        adminNote: draftNote,
      });
      setIdeasList((prev) => prev.map((item) => (item.id === idea.id ? updated : item)));
      setIdeaNoteDrafts((prev) => ({ ...prev, [idea.id]: updated.adminNote }));
      void loadOverview();
      showToast('Đã cập nhật trạng thái và phản hồi ý tưởng.', 'success');
    } catch (err) {
      showToast(
        getFriendlyFirebaseErrorMessage(err, 'Không thể cập nhật ý tưởng.'),
        'error'
      );
    } finally {
      setSavingIdeaId(null);
    }
  };

  const handleDeleteIdea = (idea: SiteIdea) => {
    confirmAction({
      title: 'Xóa ý tưởng góp ý này?',
      description: `Ý tưởng "${idea.title}" sẽ bị xóa khỏi hòm thư quản trị.`,
      confirmLabel: 'Xóa ý tưởng',
      dangerous: true,
      onConfirm: async () => {
        await adminDeleteSiteIdea(user, idea);
        setIdeasList((prev) => prev.filter((item) => item.id !== idea.id));
        void loadOverview();
        showToast('Đã xóa ý tưởng.', 'info');
      },
    });
  };

  // Music Actions
  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlaylistName.trim()) return;
    try {
      await adminCreatePlaylist(user, newPlaylistName.trim(), '');
      setNewPlaylistName('');
      await Promise.all([loadMusic(), refreshSiteMusic()]);
      showToast('Đã tạo playlist mới.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tạo playlist.', 'error');
    }
  };

  const handleDeletePlaylist = async (pl: AdminPlaylistRow) => {
    try {
      await adminDeletePlaylist(user, pl);
      await Promise.all([loadMusic(), refreshSiteMusic()]);
      showToast('Đã xóa playlist.', 'info');
    } catch {
      showToast('Không thể xóa playlist.', 'error');
    }
  };

  const handleSelectCoverFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      showToast('Ảnh bìa chỉ hỗ trợ JPG, PNG hoặc WEBP.', 'error');
      return;
    }
    setPendingCoverFile(file);
    showToast(`Đã chọn ảnh bìa: ${file.name}`, 'info');
  };

  const handleUploadMusicFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploadingMusic(true);
    try {
      const pickedFiles = Array.from(files);
      for (const file of pickedFiles) {
        if (file.size > 24 * 1024 * 1024) {
          throw new Error(`Tệp "${file.name}" vượt quá giới hạn 24MB.`);
        }
      }

      let sharedCoverMediaId: string | null = null;
      if (pendingCoverFile) {
        setUploadProgress({
          fileName: 'Đang nén và tải ảnh bìa...',
          index: 1,
          total: pickedFiles.length,
          percent: 5,
        });
        const uploadedCover = await uploadImageAssetToFirestore({
          file: pendingCoverFile,
          originalName: pendingCoverFile.name,
          ownerId: user.id,
          kind: 'music_cover',
          visibility: 'public',
          maxDimension: 600,
        });
        sharedCoverMediaId = uploadedCover.id;
      }

      const baseSortOrder = musicTracks.length;
      for (let i = 0; i < pickedFiles.length; i++) {
        const file = pickedFiles[i];
        setUploadProgress({
          fileName: file.name,
          index: i + 1,
          total: pickedFiles.length,
          percent: 5,
        });
        const dur = await detectAudioDuration(file);
        await adminUploadMusicTrack(user, {
          audioFile: file,
          preUploadedCoverMediaId: sharedCoverMediaId,
          sortOrder: baseSortOrder + i,
          title:
            pickedFiles.length === 1 && trackTitle.trim()
              ? trackTitle.trim()
              : file.name.replace(/\.[^/.]+$/, ''),
          artist: trackArtist.trim() || 'Góc Riêng',
          playlistId: trackPlaylistId || null,
          durationSeconds: dur,
          isDefault: false,
          onProgress: (percent) => {
            setUploadProgress({
              fileName: file.name,
              index: i + 1,
              total: pickedFiles.length,
              percent,
            });
          },
        });
      }

      setTrackTitle('');
      setTrackArtist('');
      setPendingCoverFile(null);
      if (coverFileRef.current) coverFileRef.current.value = '';
      await loadMusic();
      void refreshSiteMusic();
      showToast('Đã thêm nhạc vào thư viện chung của website.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tải nhạc lên.', 'error');
    } finally {
      setUploadingMusic(false);
      setUploadProgress(null);
      if (musicFileRef.current) musicFileRef.current.value = '';
    }
  };

  const handleUpdateTrack = async (
    trackId: string,
    patch: Partial<
      Pick<
        SiteMusicTrack,
        'title' | 'artist' | 'playlistId' | 'coverMediaId' | 'isEnabled' | 'isDefault' | 'sortOrder'
      >
    >
  ) => {
    const nextPatch = { ...patch };
    if ('title' in nextPatch) {
      const trimmedTitle = (nextPatch.title || '').trim();
      if (!trimmedTitle) {
        showToast('Vui lòng nhập tên bài hát.', 'error');
        return;
      }
      nextPatch.title = trimmedTitle;
    }
    if ('artist' in nextPatch) {
      nextPatch.artist = (nextPatch.artist || '').trim() || 'Góc Riêng';
    }
    try {
      await adminUpdateMusicTrack(user, trackId, nextPatch);
      await loadMusic();
      void refreshSiteMusic();
      setEditingTrackId(null);
      if ('title' in nextPatch || 'artist' in nextPatch) {
        showToast('Đã cập nhật bài hát.', 'success');
      }
    } catch {
      showToast('Không thể cập nhật bài hát.', 'error');
    }
  };

  const handleMoveTrack = async (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= musicTracks.length) return;
    const prevTracks = musicTracks;
    const copy = [...musicTracks];
    const [moved] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, moved);
    setMusicTracks(copy);
    try {
      await adminReorderMusicTracks(user, prevTracks, idx, nextIdx);
      void refreshSiteMusic();
    } catch {
      showToast('Không thể thay đổi thứ tự bài hát.', 'error');
      await loadMusic();
    }
  };

  const handleDeleteTrack = (track: SiteMusicTrack) => {
    confirmAction({
      title: `Xóa bản nhạc "${track.title}"?`,
      description: 'Bài hát sẽ bị gỡ khỏi trình phát nhạc chung của toàn website.',
      confirmLabel: 'Xóa bài hát',
      dangerous: true,
      onConfirm: async () => {
        await adminDeleteMusicTrack(user, track);
        setMusicTracks((prev) => prev.filter((t) => t.id !== track.id));
        void refreshSiteMusic();
        showToast('Đã xóa bài hát.', 'info');
      },
    });
  };

  // Independent Background Music (Nhạc nền) Actions
  const handleUploadAmbientFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploadingAmbient(true);
    try {
      const pickedFiles = Array.from(files);
      for (const file of pickedFiles) {
        if (file.size > 24 * 1024 * 1024) {
          throw new Error(`Tệp "${file.name}" vượt quá giới hạn 24MB.`);
        }
      }

      const baseSortOrder = ambientTracksList.length;
      for (let i = 0; i < pickedFiles.length; i++) {
        const file = pickedFiles[i];
        setAmbientUploadProgress({
          fileName: file.name,
          index: i + 1,
          total: pickedFiles.length,
          percent: 5,
        });
        const dur = await detectAudioDuration(file);
        await adminUploadAmbientTrack(user, {
          audioFile: file,
          sortOrder: baseSortOrder + i,
          title:
            pickedFiles.length === 1 && ambientTitle.trim()
              ? ambientTitle.trim()
              : file.name.replace(/\.[^/.]+$/, ''),
          durationSeconds: dur,
          isDefault: ambientTracksList.length === 0 && i === 0,
          onProgress: (percent) => {
            setAmbientUploadProgress({
              fileName: file.name,
              index: i + 1,
              total: pickedFiles.length,
              percent,
            });
          },
        });
      }

      setAmbientTitle('');
      await loadMusic();
      void refreshAmbientMusic();
      showToast('Đã tải lên nhạc nền riêng cho website.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tải nhạc nền lên.', 'error');
    } finally {
      setUploadingAmbient(false);
      setAmbientUploadProgress(null);
      if (ambientFileRef.current) ambientFileRef.current.value = '';
    }
  };

  const handleUpdateAmbient = async (
    trackId: string,
    patch: Partial<Pick<SiteAmbientTrack, 'title' | 'isEnabled' | 'isDefault' | 'sortOrder'>>
  ) => {
    const nextPatch = { ...patch };
    if ('title' in nextPatch) {
      const trimmedTitle = (nextPatch.title || '').trim();
      if (!trimmedTitle) {
        showToast('Vui lòng nhập tên bản nhạc nền.', 'error');
        return;
      }
      nextPatch.title = trimmedTitle;
    }
    try {
      await adminUpdateAmbientTrack(user, trackId, nextPatch);
      await loadMusic();
      void refreshAmbientMusic();
      setEditingAmbientId(null);
      if ('title' in nextPatch) {
        showToast('Đã cập nhật nhạc nền.', 'success');
      }
    } catch {
      showToast('Không thể cập nhật nhạc nền.', 'error');
    }
  };

  const handleMoveAmbient = async (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= ambientTracksList.length) return;
    const prevTracks = ambientTracksList;
    const copy = [...ambientTracksList];
    const [moved] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, moved);
    setAmbientTracksList(copy);
    try {
      await adminReorderAmbientTracks(user, prevTracks, idx, nextIdx);
      void refreshAmbientMusic();
    } catch {
      showToast('Không thể thay đổi thứ tự nhạc nền.', 'error');
      await loadMusic();
    }
  };

  const handleDeleteAmbient = (track: SiteAmbientTrack) => {
    confirmAction({
      title: `Xóa nhạc nền "${track.title}"?`,
      description: 'Bản nhạc nền này sẽ bị gỡ khỏi khung nhạc nền riêng của website.',
      confirmLabel: 'Xóa nhạc nền',
      dangerous: true,
      onConfirm: async () => {
        await adminDeleteAmbientTrack(user, track);
        setAmbientTracksList((prev) => prev.filter((t) => t.id !== track.id));
        void refreshAmbientMusic();
        showToast('Đã xóa bản nhạc nền.', 'info');
      },
    });
  };

  // Appearance & Branding Actions
  const handleSelectPreset = (presetId: ThemePresetId) => {
    const p = THEME_PRESETS[presetId];
    updateDraftApp((prev) => ({
      ...prev,
      preset: presetId,
      primaryColor: p.primaryColor,
      bgColor: p.bgColor,
      textColor: p.textColor,
      buttonColor: p.buttonColor,
      cardColor: p.cardColor,
      borderColor: p.borderColor,
    }));
  };

  const handleUploadAsset = async (
    file: File | undefined,
    target: 'home_bg' | 'community_bg' | 'logo'
  ) => {
    if (!file) return;
    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowedMimes.includes(file.type)) {
      showToast('Chỉ hỗ trợ ảnh định dạng JPG, PNG, WEBP hoặc GIF.', 'error');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      showToast('Dung lượng ảnh tối đa là 12MB.', 'error');
      return;
    }

    setUploadingAsset(target);
    try {
      const uploaded = await uploadImageAssetToFirestore({
        file,
        originalName: file.name,
        ownerId: user.id,
        kind: target === 'logo' ? 'site_logo' : 'site_bg',
        visibility: 'public',
      });
      if (target === 'logo') {
        draftBrandDirtyRef.current = true;
        setDraftBrand((prev) => ({ ...prev, logoMediaId: uploaded.id }));
        showToast('Đã tải logo lên. Nhấn "Lưu thông tin thương hiệu" để áp dụng.', 'info');
      } else {
        const nextApp: SiteAppearanceConfig =
          target === 'home_bg'
            ? { ...draftApp, homeBgType: 'image', homeBgMediaId: uploaded.id }
            : { ...draftApp, communityBgType: 'image', communityBgMediaId: uploaded.id };
        draftAppDirtyRef.current = false;
        setDraftApp(nextApp);
        await adminSaveSiteSettings(user, 'appearance', nextApp);
        await refreshSiteConfig();
        showToast('Đã tải và áp dụng hình nền website.', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tải ảnh.', 'error');
    } finally {
      setUploadingAsset(null);
    }
  };

  const handleRemoveBgImage = async (target: 'home_bg' | 'community_bg') => {
    setSavingApp(true);
    try {
      const nextApp: SiteAppearanceConfig =
        target === 'home_bg'
          ? { ...draftApp, homeBgMediaId: null, homeBgType: 'default' }
          : { ...draftApp, communityBgMediaId: null, communityBgType: 'default' };
      draftAppDirtyRef.current = false;
      setDraftApp(nextApp);
      await adminSaveSiteSettings(user, 'appearance', nextApp);
      await refreshSiteConfig();
      showToast('Đã gỡ hình nền tùy chỉnh.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể gỡ hình nền.', 'error');
    } finally {
      setSavingApp(false);
    }
  };

  const handleSaveAppearance = async () => {
    setSavingApp(true);
    try {
      await adminSaveSiteSettings(user, 'appearance', draftApp);
      draftAppDirtyRef.current = false;
      await refreshSiteConfig();
      showToast('Đã lưu giao diện và màu sắc website.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể lưu giao diện.', 'error');
    } finally {
      setSavingApp(false);
    }
  };

  const handleResetAppearance = async () => {
    try {
      await adminResetAppearance(user);
      draftAppDirtyRef.current = false;
      setDraftApp({ ...DEFAULT_APPEARANCE });
      await refreshSiteConfig();
      showToast('Đã khôi phục giao diện mặc định.', 'info');
    } catch {
      showToast('Không thể đặt lại giao diện.', 'error');
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBrand(true);
    try {
      await adminSaveSiteSettings(user, 'branding', draftBrand);
      draftBrandDirtyRef.current = false;
      await refreshSiteConfig();
      showToast('Đã cập nhật thông tin thương hiệu website.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể lưu thương hiệu.', 'error');
    } finally {
      setSavingBrand(false);
    }
  };

  const handleDownloadSystemBackup = async () => {
    try {
      const data = await adminExportSystemBackup();
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `goc-rieng-system-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Đã tải xuống bản sao lưu toàn hệ thống.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lỗi tải sao lưu.', 'error');
    }
  };

  const handleRestoreSettingsBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as {
        appearance?: Partial<SiteAppearanceConfig>;
        branding?: Partial<SiteBrandingConfig>;
        settings?: { key?: string; value?: unknown }[];
      };

      let appPatch = parsed.appearance;
      let brandPatch = parsed.branding;

      if (!appPatch && !brandPatch && Array.isArray(parsed.settings)) {
        for (const item of parsed.settings) {
          if (item.key === 'appearance' && item.value && typeof item.value === 'object') {
            appPatch = item.value as Partial<SiteAppearanceConfig>;
          }
          if (item.key === 'branding' && item.value && typeof item.value === 'object') {
            brandPatch = item.value as Partial<SiteBrandingConfig>;
          }
        }
      }

      if (!appPatch && !brandPatch) {
        throw new Error('Không tìm thấy cấu hình giao diện/thương hiệu hợp lệ trong tệp.');
      }

      await adminRestoreSiteSettings(user, {
        appearance: appPatch,
        branding: brandPatch,
      });
      draftAppDirtyRef.current = false;
      draftBrandDirtyRef.current = false;
      await refreshSiteConfig();
      showToast('Đã khôi phục cấu hình giao diện & thương hiệu thành công.', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Tệp sao lưu cấu hình không hợp lệ.',
        'error'
      );
    } finally {
      if (restoreFileRef.current) restoreFileRef.current.value = '';
    }
  };

  const tabs: { id: AdminTab; label: string; icon: typeof LayoutDashboard; count?: number }[] = [
    { id: 'overview', label: 'Tổng quan', icon: LayoutDashboard },
    { id: 'users', label: 'Tài khoản', icon: Users },
    { id: 'moderation', label: 'Nội dung & Báo cáo', icon: FileText },
    {
      id: 'ideas',
      label: 'Ý tưởng góp ý',
      icon: Lightbulb,
      count: stats?.newIdeasCount || undefined,
    },
    { id: 'music', label: 'Nhạc & Nhạc nền', icon: Music },
    { id: 'appearance', label: 'Giao diện & Thương hiệu', icon: Palette },
    { id: 'system', label: 'Nhật ký & Sao lưu', icon: Database },
  ];

  const filteredIdeas = ideasList.filter((item) => {
    if (ideaStatusFilter !== 'all' && item.status !== ideaStatusFilter) return false;
    if (ideaCategoryFilter !== 'all' && item.category !== ideaCategoryFilter) return false;
    const q = ideaSearch.trim().toLowerCase();
    if (!q) return true;
    const authorLabel = item.isAnonymous ? 'ẩn danh' : item.authorName.toLowerCase();
    return (
      item.title.toLowerCase().includes(q) ||
      item.content.toLowerCase().includes(q) ||
      authorLabel.includes(q) ||
      item.adminNote.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-3xl sm:text-4xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
            Bảng điều khiển Quản trị viên
          </h1>
          <p className="mt-2 text-sm sm:text-base text-[#52605A] dark:text-[#9EB0A8]">
            Quản lý thành viên, kiểm duyệt cộng đồng, đọc ý tưởng góp ý, thư viện nhạc nền và tùy biến giao diện website.
          </p>
        </div>
        <RefreshButton
          onRefresh={handleRefreshAdmin}
          ariaLabel="Làm mới dữ liệu quản trị"
        />
      </div>

      {/* Hairline Underline Sub-navigation Tabs */}
      <div className="flex items-center gap-5 sm:gap-6 overflow-x-auto no-scrollbar border-b site-hairline -mx-1 px-1">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`relative pb-3 min-h-[42px] text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'text-[#18221E] dark:text-[#EEF3F0]'
                  : 'text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0]'
              }`}
            >
              <Icon className={`w-4 h-4 ${active ? 'text-[#4C7E6D] dark:text-[#62B89A]' : ''}`} />
              <span>{t.label}</span>
              {typeof t.count === 'number' && t.count > 0 && (
                <span className="font-mono-nums text-[11px] font-semibold text-[#4C7E6D] dark:text-[#62B89A]">
                  ({t.count})
                </span>
              )}
              {active && (
                <motion.span
                  layoutId="admin-tab-underline"
                  transition={{ type: 'spring', stiffness: 520, damping: 42, mass: 0.8 }}
                  className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#4C7E6D] dark:bg-[#62B89A]"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Active Admin Tab Content */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        >
      {/* TAB 1: OVERVIEW */}
      {tab === 'overview' && !stats && (
        <div className="site-paper-sheet rounded-2xl border p-6 space-y-4">
          {overviewLoading ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-24 rounded-xl bg-[#EBF0ED] dark:bg-[#222B28] animate-pulse" />
              ))}
            </div>
          ) : overviewError ? (
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-[#B55654] dark:text-[#E58E87]">
              <span>{overviewError}</span>
              <button
                type="button"
                onClick={() => void loadOverview()}
                className="px-4 py-2 rounded-xl site-btn-primary text-xs font-medium text-white"
              >
                Thử tải lại
              </button>
            </div>
          ) : null}
        </div>
      )}
      {tab === 'overview' && stats && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-[#DCE4DF] dark:bg-[#2B3632] rounded-2xl border site-hairline overflow-hidden shadow-xs">
            {[
              { label: 'Tổng người dùng', val: stats.totalUsers, sub: `+${stats.newUsers7d} tuần này` },
              {
                label: 'Bài viết công khai',
                val: stats.publicPosts,
                sub: `${stats.privatePosts} riêng tư · ${stats.draftPosts} nháp`,
              },
              {
                label: 'Tương tác & Báo cáo',
                val: stats.totalLikes + stats.totalComments,
                sub: `${stats.pendingReports} báo cáo chờ xử lý`,
              },
              {
                label: 'Nhạc chung & Dung lượng',
                val: `${stats.totalMusicTracks} bài`,
                sub: formatBytes(stats.storageBytes),
              },
            ].map((kpi) => (
              <div key={kpi.label} className="bg-[var(--bg-surface)] dark:bg-[#19201E] p-4 sm:p-6">
                <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">{kpi.label}</p>
                <p className="mt-2 font-serif-display text-2xl sm:text-3xl font-semibold text-[#18221E] dark:text-[#EEF3F0] font-mono-nums">
                  {kpi.val}
                </p>
                <p className="mt-1 text-[11px] text-[#6E7D76] dark:text-[#9EB0A8]">{kpi.sub}</p>
              </div>
            ))}
          </div>

          <section className="site-paper-sheet rounded-2xl border p-4 sm:p-5">
            <button
              type="button"
              onClick={() => setLogsExpanded((prev) => !prev)}
              aria-expanded={logsExpanded}
              className="flex w-full items-center justify-between gap-3 text-left rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4C7E6D]/40"
            >
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
                <h2 className="font-serif-display text-base font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  Hoạt động quản trị gần đây
                </h2>
                <span className="text-xs font-mono-nums text-[#6E7D76] dark:text-[#9EB0A8]">
                  {recentLogs.length === 0 ? 'Chưa có nhật ký' : `${recentLogs.length} mục`}
                </span>
              </div>
              <span className="inline-flex items-center gap-1 shrink-0 text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A]">
                {logsExpanded ? 'Thu gọn' : 'Mở rộng'}
                {logsExpanded ? (
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                )}
              </span>
            </button>

            <AnimatePresence initial={false}>
              {logsExpanded && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <div className="mt-3 pt-3 border-t border-[#DCE4DF] dark:border-[#2B3632]">
                  {recentLogs.length === 0 ? (
                    <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">
                      Chưa có nhật ký hoạt động nào.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#DCE4DF] dark:divide-[#2B3632]">
                      {recentLogs.slice(0, 8).map((log) => (
                        <li key={log.id} className="py-1.5 flex items-center justify-between gap-3 text-xs">
                          <span className="text-[#18221E] dark:text-[#EEF3F0] truncate">
                            <strong>{log.admin_name || 'Admin'}</strong>: {log.detail}
                          </span>
                          <span className="font-mono-nums text-[11px] text-[#6E7D76] dark:text-[#9EB0A8] shrink-0">
                            {new Date(log.created_at).toLocaleString('vi-VN')}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </section>

          <section className="site-paper-sheet rounded-2xl border p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-[#EAF2EE] dark:bg-[#1E2E28] text-[#4C7E6D] dark:text-[#62B89A] flex items-center justify-center shrink-0">
                <Lightbulb className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  Hòm thư ý tưởng từ mọi người
                </p>
                <p className="text-xs text-[#52605A] dark:text-[#9EB0A8] font-mono-nums">
                  {stats.newIdeasCount > 0
                    ? `${stats.newIdeasCount} ý tưởng mới đang chờ bạn đọc và phản hồi`
                    : 'Chưa có ý tưởng mới nào chờ đọc'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setTab('ideas')}
              className="px-4 py-2 min-h-[40px] rounded-xl border site-hairline text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors whitespace-nowrap"
            >
              Mở mục Ý tưởng góp ý
            </button>
          </section>
        </div>
      )}

      {/* TAB 2: USERS */}
      {tab === 'users' && (
        <section className="site-paper-sheet rounded-2xl border p-4 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-serif-display text-xl font-semibold">
              Danh sách thành viên ({usersList.length})
            </h2>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-[#6E7D76] dark:text-[#9EB0A8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadUsers()}
                placeholder="Tìm tên hoặc email..."
                className="w-full pl-9 pr-3 py-2 min-h-[42px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-xs"
              />
            </div>
          </div>

          {usersError && (
            <div className="rounded-xl border border-[#ECCAC7] dark:border-[#543130] bg-[#FDF5F4] dark:bg-[#332020] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[#B55654] dark:text-[#E58E87]">
              <span>{usersError}</span>
              <button
                type="button"
                onClick={() => void loadUsers()}
                className="px-3 py-1.5 rounded-lg site-btn-primary text-xs font-medium text-white"
              >
                Thử tải lại
              </button>
            </div>
          )}

          {usersLoading && usersList.length === 0 ? (
            <div className="space-y-3 py-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-14 rounded-xl bg-[#EBF0ED] dark:bg-[#222B28] animate-pulse" />
              ))}
            </div>
          ) : usersList.length === 0 ? (
            <p className="py-4 text-xs text-[#52605A] dark:text-[#9EB0A8]">
              {userSearch.trim() ? 'Không tìm thấy thành viên nào khớp từ khóa.' : 'Chưa có thành viên nào.'}
            </p>
          ) : (
            <>
          {/* Mobile Card List */}
          <div className="md:hidden divide-y divide-[#DCE4DF] dark:divide-[#2B3632]">
            {usersList.map((u) => (
              <div key={u.id} className="py-3.5 first:pt-1 last:pb-1 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <UserAvatar
                      avatarId={u.avatarId}
                      name={u.displayName}
                      sizeClass="w-10 h-10"
                      thumb
                    />
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => navigate('profile', { profileUserId: u.id })}
                        className="text-sm font-semibold text-[#18221E] dark:text-[#EEF3F0] hover:underline block truncate text-left"
                      >
                        {u.displayName}
                      </button>
                      <span className="text-[11px] text-[#52605A] dark:text-[#9EB0A8] truncate block">
                        {u.email}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-medium shrink-0 ${
                      u.status === 'locked'
                        ? 'text-[#B55654] dark:text-[#E58E87]'
                        : 'text-[#4C7E6D] dark:text-[#62B89A]'
                    }`}
                  >
                    {u.status === 'locked' ? 'Đã khóa' : 'Hoạt động'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 text-xs text-[#52605A] dark:text-[#9EB0A8]">
                  <span>
                    {u.role === 'admin' ? 'Quản trị viên' : 'Thành viên'} ·{' '}
                    <span className="font-mono-nums">{u.publicPostCount} công khai</span>
                  </span>
                  {u.id !== user.id ? (
                    <div className="inline-flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleLockUser(u)}
                        className="p-2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border border-[#DCE4DF] dark:border-[#2B3632] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors"
                        title={u.status === 'locked' ? 'Mở khóa' : 'Khóa tài khoản'}
                      >
                        {u.status === 'locked' ? (
                          <Unlock className="w-3.5 h-3.5" />
                        ) : (
                          <Lock className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleRoleUser(u)}
                        className="p-2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border border-[#DCE4DF] dark:border-[#2B3632] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors"
                        title={u.role === 'admin' ? 'Hạ về Thành viên' : 'Cấp quyền Admin'}
                      >
                        <Shield className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteUser(u)}
                        className="p-2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border border-[#ECCAC7] dark:border-[#543130] text-[#B55654] dark:text-[#E58E87] hover:bg-[#FDF5F4] dark:hover:bg-[#332020] transition-colors"
                        title="Xóa hồ sơ tài khoản"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-[#6E7D76] dark:text-[#9EB0A8]">
                      Đang đăng nhập
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Desktop & Tablet Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#DCE4DF] dark:border-[#2B3632] text-[#52605A] dark:text-[#9EB0A8]">
                  <th className="py-3 pr-4">Thành viên</th>
                  <th className="py-3 pr-4">Vai trò</th>
                  <th className="py-3 pr-4">Trạng thái</th>
                  <th className="py-3 pr-4">Bài viết</th>
                  <th className="py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE4DF] dark:divide-[#2B3632]">
                {usersList.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3.5 pr-4">
                      <div className="flex items-center gap-3">
                        <UserAvatar
                          avatarId={u.avatarId}
                          name={u.displayName}
                          sizeClass="w-9 h-9"
                          thumb
                        />
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => navigate('profile', { profileUserId: u.id })}
                            className="font-semibold text-[#18221E] dark:text-[#EEF3F0] hover:underline block truncate"
                          >
                            {u.displayName}
                          </button>
                          <span className="text-[11px] text-[#52605A] dark:text-[#9EB0A8] truncate block">
                            {u.email}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 pr-4">
                      {u.role === 'admin' ? 'Quản trị viên' : 'Thành viên'}
                    </td>
                    <td className="py-3.5 pr-4">
                      <span
                        className={
                          u.status === 'locked'
                            ? 'text-[#B55654] dark:text-[#E58E87] font-medium'
                            : 'text-[#4C7E6D] dark:text-[#62B89A] font-medium'
                        }
                      >
                        {u.status === 'locked' ? 'Đã khóa' : 'Hoạt động'}
                      </span>
                    </td>
                    <td className="py-3.5 pr-4 font-mono-nums">
                      {u.publicPostCount} công khai
                    </td>
                    <td className="py-3.5 text-right">
                      {u.id !== user.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleToggleLockUser(u)}
                            className="p-2 rounded-lg border border-[#DCE4DF] dark:border-[#2B3632] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors"
                            title={u.status === 'locked' ? 'Mở khóa' : 'Khóa tài khoản'}
                          >
                            {u.status === 'locked' ? (
                              <Unlock className="w-3.5 h-3.5" />
                            ) : (
                              <Lock className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleRoleUser(u)}
                            className="p-2 rounded-lg border border-[#DCE4DF] dark:border-[#2B3632] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors"
                            title={u.role === 'admin' ? 'Hạ về Thành viên' : 'Cấp quyền Admin'}
                          >
                            <Shield className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteUser(u)}
                            className="p-2 rounded-lg border border-[#ECCAC7] dark:border-[#543130] text-[#B55654] dark:text-[#E58E87] hover:bg-[#FDF5F4] dark:hover:bg-[#332020] transition-colors"
                            title="Xóa hồ sơ tài khoản"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-[#6E7D76] dark:text-[#9EB0A8]">Bạn đang đăng nhập</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            </>
          )}
        </section>
      )}

      {/* TAB 3: MODERATION */}
      {tab === 'moderation' && (
        <div className="space-y-6">
          {moderationError && (
            <div className="rounded-xl border border-[#ECCAC7] dark:border-[#543130] bg-[#FDF5F4] dark:bg-[#332020] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[#B55654] dark:text-[#E58E87]">
              <span>{moderationError}</span>
              <button
                type="button"
                onClick={() => void loadModeration()}
                className="px-3 py-1.5 rounded-lg site-btn-primary text-xs font-medium text-white"
              >
                Thử tải lại
              </button>
            </div>
          )}

          {/* Reports */}
          <section className="site-paper-sheet rounded-2xl border p-6 space-y-4">
            <h2 className="font-serif-display text-xl font-semibold">
              Báo cáo nội dung ({reportsList.filter((r) => r.status === 'open').length} chờ xử lý)
            </h2>
            {reportsList.length === 0 ? (
              <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">Chưa có báo cáo vi phạm nào.</p>
            ) : (
              <ul className="divide-y divide-[#DCE4DF] dark:divide-[#2B3632]">
                {reportsList.map((r) => (
                  <li key={r.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-medium text-[#18221E] dark:text-[#EEF3F0]">
                        [{r.target_type === 'post' ? 'Bài viết' : 'Bình luận'}] {r.reason}
                      </p>
                      <p className="text-[11px] text-[#52605A] dark:text-[#9EB0A8]">
                        Người báo cáo: {r.reporter_name} · Trạng thái:{' '}
                        <strong>
                          {r.status === 'open'
                            ? 'Chờ xử lý'
                            : r.status === 'resolved'
                              ? 'Đã xử lý'
                              : 'Bỏ qua'}
                        </strong>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {r.target_type === 'post' && r.target_id && (
                        <button
                          type="button"
                          onClick={() => openCommunityPost(r.target_id)}
                          className="px-3 py-1.5 rounded-lg border border-[#DCE4DF] dark:border-[#2B3632] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] text-xs inline-flex items-center gap-1 transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" /> Xem bài
                        </button>
                      )}
                      {r.status === 'open' && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleReportStatus(r.id, 'resolved')}
                            className="px-3 py-1.5 rounded-lg site-btn-primary text-xs inline-flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" /> Đã xử lý
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReportStatus(r.id, 'dismissed')}
                            className="px-3 py-1.5 rounded-lg border border-[#DCE4DF] dark:border-[#2B3632] text-xs inline-flex items-center gap-1"
                          >
                            <X className="w-3.5 h-3.5" /> Bỏ qua
                          </button>
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Posts Moderation */}
          <section className="site-paper-sheet rounded-2xl border p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-serif-display text-xl font-semibold">
                  Quản lý bài viết ({postsList.length})
                </h2>
                <p className="mt-1 text-xs text-[#52605A] dark:text-[#9EB0A8]">
                  Hiển thị toàn bộ bài viết công khai của cộng đồng (kể cả bài đang bị ẩn) và bài viết riêng tư / bản nháp của bạn.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => navigate('diary')}
                  className="px-3.5 py-2 rounded-xl site-btn-primary text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Viết bài mới</span>
                </button>
                <input
                  type="text"
                  value={postSearch}
                  onChange={(e) => setPostSearch(e.target.value)}
                  placeholder="Tìm tiêu đề hoặc tác giả..."
                  className="px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-xs"
                />
                <select
                  value={postVisFilter}
                  onChange={(e) => setPostVisFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-xs"
                >
                  <option value="">Tất cả bài viết</option>
                  <option value="visible">Đang hiển thị công khai</option>
                  <option value="hidden">Đang bị ẩn</option>
                  <option value="private">Riêng tư / Bản nháp của bạn</option>
                </select>
              </div>
            </div>

            {moderationError && (
              <div className="rounded-xl border border-[#ECCAC7] dark:border-[#543130] bg-[#FDF5F4] dark:bg-[#332020] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[#B55654] dark:text-[#E58E87]">
                <span>{moderationError}</span>
                <button
                  type="button"
                  onClick={() => void loadModeration()}
                  className="px-3 py-1.5 rounded-lg site-btn-primary text-xs font-medium text-white"
                >
                  Thử lại
                </button>
              </div>
            )}

            {moderationLoading && postsList.length === 0 ? (
              <div className="space-y-3 py-2">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-14 rounded-xl bg-[#EBF0ED] dark:bg-[#222B28] animate-pulse" />
                ))}
              </div>
            ) : postsList.length === 0 ? (
              <p className="py-4 text-xs text-[#52605A] dark:text-[#9EB0A8]">
                {postSearch.trim() || postVisFilter
                  ? 'Không có bài viết nào khớp với bộ lọc hiện tại.'
                  : 'Chưa có bài viết công khai nào từ người dùng hoặc bài viết cá nhân của bạn.'}
              </p>
            ) : (
            <ul className="divide-y divide-[#DCE4DF] dark:divide-[#2B3632]">
              {postsList.map((p) => (
                <li key={p.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-sm text-[#18221E] dark:text-[#EEF3F0] truncate">
                      {p.title || '(Không tiêu đề)'}
                    </p>
                    <p className="text-[#52605A] dark:text-[#9EB0A8]">
                      {p.authorName} · {p.entryDate} ·{' '}
                      {p.visibility === 'public'
                        ? 'Công khai'
                        : p.visibility === 'friends'
                          ? 'Bạn thân'
                          : p.visibility === 'draft'
                            ? 'Bản nháp'
                            : 'Riêng tư'}
                      {p.isFeatured && ' · Nổi bật'}
                      {p.hiddenByAdmin && ' · Đang ẩn khỏi cộng đồng'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {p.userId === user.id && (
                      <button
                        type="button"
                        onClick={() => openEditPostModal(p)}
                        className="px-3 py-1.5 rounded-lg border border-[#DCE4DF] dark:border-[#2B3632] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] inline-flex items-center gap-1 transition-colors"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Sửa</span>
                      </button>
                    )}
                    {p.visibility === 'public' && (
                      <button
                        type="button"
                        onClick={() => handleToggleFeaturePost(p)}
                        className={`px-3 py-1.5 rounded-lg border inline-flex items-center gap-1 transition-colors ${
                          p.isFeatured
                            ? 'border-[#E6B87A] text-[#B86814] bg-[#FFF6EA] dark:border-[#6B4A21] dark:text-[#F2AE52] dark:bg-[#2B2114]'
                            : 'border-[#DCE4DF] dark:border-[#2B3632] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]'
                        }`}
                        title={p.isFeatured ? 'Bỏ ghim Nổi bật' : 'Ghim lên mục Nổi bật'}
                      >
                        <Star className={`w-3.5 h-3.5 ${p.isFeatured ? 'fill-current' : ''}`} />
                        <span>{p.isFeatured ? 'Nổi bật' : 'Ghim'}</span>
                      </button>
                    )}
                    {p.visibility === 'public' && (
                      <button
                        type="button"
                        onClick={() => handleToggleHidePost(p)}
                        className="px-3 py-1.5 rounded-lg border border-[#DCE4DF] dark:border-[#2B3632] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] inline-flex items-center gap-1 transition-colors"
                      >
                        {p.hiddenByAdmin ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        <span>{p.hiddenByAdmin ? 'Hiện lại' : 'Ẩn bài'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeletePost(p)}
                      className="p-2 rounded-lg border border-[#ECCAC7] dark:border-[#543130] text-[#B55654] dark:text-[#E58E87] hover:bg-[#FDF5F4] dark:hover:bg-[#332020] transition-colors"
                      aria-label="Xóa bài"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            )}
          </section>

          {/* Recent Comments */}
          <section className="site-paper-sheet rounded-2xl border p-6 space-y-4">
            <h2 className="font-serif-display text-xl font-semibold">
              Bình luận gần đây ({commentsList.length})
            </h2>
            {commentsList.length === 0 ? (
              <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">Chưa có bình luận nào.</p>
            ) : (
              <ul className="divide-y divide-[#DCE4DF] dark:divide-[#2B3632]">
                {commentsList.map((c) => (
                  <li key={c.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-[#18221E] dark:text-[#EEF3F0]">
                        {c.author_name} · <span className="text-[#6E7D76] dark:text-[#9EB0A8]">trên “{c.post_title}”</span>
                      </p>
                      <p className="mt-1 text-[#52605A] dark:text-[#9EB0A8]">{c.content}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {c.entry_id && (
                        <button
                          type="button"
                          onClick={() => openCommunityPost(c.entry_id, c.id)}
                          className="px-2.5 py-1.5 rounded-lg border border-[#DCE4DF] dark:border-[#2B3632] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] text-xs inline-flex items-center gap-1 transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Xem</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteComment(c)}
                        className="p-1.5 rounded-lg text-[#B55654] dark:text-[#E58E87] hover:bg-[#FDF5F4] dark:hover:bg-[#332020] shrink-0 transition-colors"
                        aria-label="Xóa bình luận"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* TAB 3.5: MEMBER IDEAS & FEEDBACK */}
      {tab === 'ideas' && (
        <div className="space-y-6">
          <section className="site-paper-sheet rounded-2xl border p-4 sm:p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h2 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  Ý tưởng &amp; Góp ý từ thành viên ({filteredIdeas.length})
                </h2>
                <p className="mt-1 text-xs text-[#52605A] dark:text-[#9EB0A8] font-mono-nums">
                  {ideasList.filter((i) => i.status === 'new').length} chờ đọc ·{' '}
                  {ideasList.filter((i) => i.status === 'reviewing').length} đang xem xét ·{' '}
                  {ideasList.filter((i) => i.status === 'accepted').length} tiếp nhận ·{' '}
                  {ideasList.filter((i) => i.status === 'done').length} đã thực hiện
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[200px] sm:w-56">
                  <Search className="w-4 h-4 text-[#6E7D76] dark:text-[#9EB0A8] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={ideaSearch}
                    onChange={(e) => setIdeaSearch(e.target.value)}
                    placeholder="Tìm tiêu đề, nội dung..."
                    className="w-full pl-9 pr-3 py-2 min-h-[40px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-xs"
                  />
                </div>
                <select
                  value={ideaStatusFilter}
                  onChange={(e) => setIdeaStatusFilter(e.target.value as 'all' | SiteIdeaStatus)}
                  className="px-3 py-2 min-h-[40px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-xs"
                  aria-label="Lọc theo trạng thái ý tưởng"
                >
                  <option value="all">Tất cả trạng thái</option>
                  <option value="new">Chờ Admin đọc</option>
                  <option value="reviewing">Đang xem xét</option>
                  <option value="accepted">Đã tiếp nhận</option>
                  <option value="done">Đã thực hiện</option>
                </select>
                <select
                  value={ideaCategoryFilter}
                  onChange={(e) => setIdeaCategoryFilter(e.target.value as 'all' | SiteIdeaCategory)}
                  className="px-3 py-2 min-h-[40px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-xs"
                  aria-label="Lọc theo chủ đề ý tưởng"
                >
                  <option value="all">Tất cả chủ đề</option>
                  <option value="feature">{SITE_IDEA_CATEGORIES.feature.label}</option>
                  <option value="ui">{SITE_IDEA_CATEGORIES.ui.label}</option>
                  <option value="bug">{SITE_IDEA_CATEGORIES.bug.label}</option>
                  <option value="other">{SITE_IDEA_CATEGORIES.other.label}</option>
                </select>
              </div>
            </div>

            {ideasError && (
              <div className="rounded-xl border border-[#ECCAC7] dark:border-[#543130] bg-[#FDF5F4] dark:bg-[#332020] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[#B55654] dark:text-[#E58E87]">
                <span>{ideasError}</span>
                <button
                  type="button"
                  onClick={() => void loadIdeas()}
                  className="px-3 py-1.5 rounded-lg site-btn-primary text-xs font-medium text-white"
                >
                  Thử tải lại
                </button>
              </div>
            )}

            {ideasLoading && ideasList.length === 0 ? (
              <div className="space-y-3 py-2">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-28 rounded-xl bg-[#EBF0ED] dark:bg-[#222B28] animate-pulse" />
                ))}
              </div>
            ) : filteredIdeas.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <Lightbulb className="w-7 h-7 text-[#6E7D76] mx-auto opacity-70" />
                <p className="text-sm font-medium text-[#18221E] dark:text-[#EEF3F0]">
                  Chưa có ý tưởng phù hợp bộ lọc
                </p>
                <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">
                  Khi thành viên gửi góp ý ở trang chủ hoặc hòm thư ý tưởng, toàn bộ nội dung sẽ xuất hiện tại đây.
                </p>
              </div>
            ) : (
              <div className="divide-y site-hairline">
                {filteredIdeas.map((idea) => {
                  const statusMeta = SITE_IDEA_STATUS_META[idea.status];
                  const draftNote = ideaNoteDrafts[idea.id] ?? idea.adminNote;
                  const noteDirty = draftNote.trim() !== idea.adminNote.trim();
                  const busy = savingIdeaId === idea.id;

                  return (
                    <article key={idea.id} className="py-5 first:pt-1 last:pb-1 space-y-3.5">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          {idea.isAnonymous ? (
                            <div className="w-9 h-9 rounded-full bg-[#EBF0ED] dark:bg-[#222B28] border site-hairline flex items-center justify-center text-xs font-semibold text-[#52605A] dark:text-[#9EB0A8] shrink-0">
                              ?
                            </div>
                          ) : (
                            <UserAvatar
                              avatarId={idea.authorAvatarId}
                              name={idea.authorName}
                              sizeClass="w-9 h-9"
                              thumb
                            />
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#52605A] dark:text-[#9EB0A8]">
                              {idea.isAnonymous ? (
                                <span className="font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                                  Thành viên ẩn danh
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => navigate('profile', { profileUserId: idea.authorId })}
                                  className="font-semibold text-[#18221E] dark:text-[#EEF3F0] hover:underline"
                                >
                                  {idea.authorName}
                                </button>
                              )}
                              <span aria-hidden="true">·</span>
                              <span>{SITE_IDEA_CATEGORIES[idea.category].label}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-nums">
                                {new Date(idea.createdAt).toLocaleString('vi-VN')}
                              </span>
                            </div>
                            <h3 className="mt-1 font-serif-display text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0] leading-snug">
                              {idea.title}
                            </h3>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 self-start shrink-0">
                          <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${statusMeta.toneClass}`}>
                            <IdeaStatusIcon status={idea.status} className="w-3.5 h-3.5" />
                            <span>{statusMeta.label}</span>
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDeleteIdea(idea)}
                            className="p-2 min-w-[36px] min-h-[36px] rounded-lg text-[#B55654] dark:text-[#E58E87] hover:bg-[#FDF5F4] dark:hover:bg-[#332020] transition-colors disabled:opacity-50"
                            title="Xóa ý tưởng"
                            aria-label="Xóa ý tưởng"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <p className="text-sm text-[#18221E] dark:text-[#EEF3F0] leading-relaxed whitespace-pre-wrap pl-12">
                        {idea.content}
                      </p>

                      <div className="pl-12 space-y-2.5">
                        <textarea
                          rows={2}
                          maxLength={1000}
                          value={draftNote}
                          onChange={(e) =>
                            setIdeaNoteDrafts((prev) => ({
                              ...prev,
                              [idea.id]: e.target.value,
                            }))
                          }
                          placeholder="Viết phản hồi hoặc ghi chú gửi lại người góp ý (nếu có)..."
                          className="w-full px-3.5 py-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-xs text-[#18221E] dark:text-[#EEF3F0] placeholder:text-[#6E7D76]/80"
                        />

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(
                              [
                                { id: 'new', label: 'Chờ đọc' },
                                { id: 'reviewing', label: 'Đang xem xét' },
                                { id: 'accepted', label: 'Tiếp nhận' },
                                { id: 'done', label: 'Đã thực hiện' },
                              ] as { id: SiteIdeaStatus; label: string }[]
                            ).map((st) => {
                              const current = idea.status === st.id;
                              return (
                                <button
                                  key={st.id}
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleUpdateIdea(idea, st.id)}
                                  className={`px-3 py-1.5 min-h-[36px] rounded-lg border text-xs font-medium transition-colors disabled:opacity-50 ${
                                    current
                                      ? 'site-btn-primary border-transparent text-white'
                                      : 'site-hairline text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]'
                                  }`}
                                >
                                  {st.label}
                                </button>
                              );
                            })}
                          </div>

                          {noteDirty && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleUpdateIdea(idea, idea.status)}
                              className="px-3.5 py-1.5 min-h-[36px] rounded-lg site-btn-primary text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{busy ? 'Đang lưu...' : 'Lưu phản hồi'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 4: SHARED WEBSITE MUSIC LIBRARY & INDEPENDENT AMBIENT MUSIC */}
      {tab === 'music' && (
        <div className="space-y-8">
          {musicError && (
            <div className="rounded-xl border border-[#ECCAC7] dark:border-[#543130] bg-[#FDF5F4] dark:bg-[#332020] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[#B55654] dark:text-[#E58E87]">
              <span>{musicError}</span>
              <button
                type="button"
                onClick={() => void loadMusic()}
                className="px-3 py-1.5 rounded-lg site-btn-primary text-xs font-medium text-white"
              >
                Thử tải lại
              </button>
            </div>
          )}

          {/* Section A: Independent Background Music (Nhạc nền riêng) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-5 site-paper-sheet rounded-2xl border p-6 space-y-4">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl bg-[#EBF0ED] dark:bg-[#222B28] flex items-center justify-center text-[#4C7E6D] dark:text-[#62B89A] shrink-0">
                  <AudioLines className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="font-serif-display text-lg font-semibold leading-tight">
                    Tải nhạc nền riêng (Bật / Dừng độc lập)
                  </h2>
                  <p className="text-[11px] text-[#52605A] dark:text-[#9EB0A8]">
                    Tách biệt hoàn toàn với khung nhạc bên phải
                  </p>
                </div>
              </div>

              <p className="text-xs text-[#52605A] dark:text-[#9EB0A8] leading-relaxed">
                Hỗ trợ MP3, WAV, OGG (tối đa 24MB). Người truy cập có thể bật, dừng hoặc nhấn tiếp tục
                lại đúng đoạn đang nghe ở góc riêng của nhạc nền.
              </p>

              <input
                type="text"
                value={ambientTitle}
                onChange={(e) => setAmbientTitle(e.target.value)}
                placeholder="Tên bản nhạc nền (để trống nếu lấy tên tệp)"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-xs"
              />

              <div>
                <input
                  ref={ambientFileRef}
                  type="file"
                  accept=".mp3,.wav,.ogg,audio/*"
                  multiple
                  onChange={handleUploadAmbientFiles}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingAmbient}
                  onClick={() => ambientFileRef.current?.click()}
                  className="w-full px-4 py-2.5 rounded-xl site-btn-primary text-xs font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  <AudioLines className="w-3.5 h-3.5" />
                  <span>
                    {uploadingAmbient
                      ? ambientUploadProgress
                        ? `Đang tải nhạc nền (${ambientUploadProgress.percent}%)`
                        : 'Đang chuẩn bị...'
                      : 'Chọn tệp nhạc nền tải lên'}
                  </span>
                </button>
              </div>

              {uploadingAmbient && ambientUploadProgress && (
                <div className="rounded-xl border border-[#DCE4DF] dark:border-[#2B3632] bg-[#F6F8F7] dark:bg-[#111615] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="truncate font-medium text-[#18221E] dark:text-[#EEF3F0]">
                      {ambientUploadProgress.total > 1
                        ? `Bản ${ambientUploadProgress.index}/${ambientUploadProgress.total}: `
                        : ''}
                      {ambientUploadProgress.fileName}
                    </span>
                    <span className="font-mono-nums font-semibold text-[#4C7E6D] dark:text-[#62B89A] shrink-0">
                      {ambientUploadProgress.percent}%
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#DCE4DF] dark:bg-[#2B3632] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-[width] duration-200"
                      style={{
                        width: `${Math.max(4, ambientUploadProgress.percent)}%`,
                        backgroundColor: 'var(--accent-sage-deep)',
                      }}
                    />
                  </div>
                </div>
              )}
            </section>

            <section className="lg:col-span-7 site-paper-sheet rounded-2xl border p-4 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-serif-display text-xl font-semibold">
                  Danh sách nhạc nền ({ambientTracksList.length})
                </h2>
              </div>
              {musicLoading && ambientTracksList.length === 0 ? (
                <div className="space-y-2.5 py-2">
                  {[0, 1].map((i) => (
                    <div key={i} className="h-14 rounded-xl bg-[#EBF0ED] dark:bg-[#222B28] animate-pulse" />
                  ))}
                </div>
              ) : ambientTracksList.length === 0 ? (
                <p className="text-xs text-[#52605A] dark:text-[#9EB0A8] py-6">
                  Chưa có bản nhạc nền riêng nào. Hãy tải lên bản nhạc nhẹ nhàng để hiển thị ở khung nhạc nền.
                </p>
              ) : (
                <ul className="divide-y divide-[#DCE4DF] dark:divide-[#2B3632]">
                  {ambientTracksList.map((tr, idx) => (
                    <li key={tr.id} className="py-3.5 space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="w-10 h-10 rounded-xl bg-[#EBF0ED] dark:bg-[#222B28] shrink-0 flex items-center justify-center">
                            <AudioLines className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A]" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium truncate">
                              {tr.title} {tr.isDefault && '· Mặc định'}
                            </p>
                            <p className="text-xs text-[#52605A] dark:text-[#9EB0A8] truncate">
                              Nhạc nền · {formatDuration(tr.durationSeconds)} ·{' '}
                              {tr.isEnabled ? 'Đang bật' : 'Đang ẩn'}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 flex-wrap shrink-0 self-end sm:self-auto">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMoveAmbient(idx, -1)}
                            className="p-2 min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg border border-[#DCE4DF] dark:border-[#2B3632] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] disabled:opacity-30 transition-colors"
                            title="Đưa lên"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === ambientTracksList.length - 1}
                            onClick={() => handleMoveAmbient(idx, 1)}
                            className="p-2 min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg border border-[#DCE4DF] dark:border-[#2B3632] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] disabled:opacity-30 transition-colors"
                            title="Đưa xuống"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdateAmbient(tr.id, { isDefault: !tr.isDefault })}
                            className={`p-2 min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg border border-[#DCE4DF] dark:border-[#2B3632] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors ${
                              tr.isDefault ? 'text-[#D9822B] dark:text-[#F2AE52]' : 'text-[#52605A] dark:text-[#9EB0A8]'
                            }`}
                            title="Đặt làm nhạc nền mặc định"
                          >
                            <Star className={`w-3.5 h-3.5 ${tr.isDefault ? 'fill-current' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdateAmbient(tr.id, { isEnabled: !tr.isEnabled })}
                            className="p-2 min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg border border-[#DCE4DF] dark:border-[#2B3632] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors"
                            title={tr.isEnabled ? 'Ẩn nhạc nền' : 'Bật nhạc nền'}
                          >
                            {tr.isEnabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingAmbientId(editingAmbientId === tr.id ? null : tr.id);
                              setEditAmbientTitle(tr.title);
                            }}
                            className="px-2.5 min-h-[34px] rounded-lg border border-[#DCE4DF] dark:border-[#2B3632] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] text-[11px] transition-colors"
                          >
                            Sửa
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteAmbient(tr)}
                            className="p-2 min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-[#B55654] dark:text-[#E58E87] hover:bg-[#FDF5F4] dark:hover:bg-[#332020] transition-colors"
                            title="Xóa nhạc nền"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {editingAmbientId === tr.id && (
                        <div className="pt-2 flex flex-wrap gap-2">
                          <input
                            type="text"
                            maxLength={140}
                            value={editAmbientTitle}
                            onChange={(e) => setEditAmbientTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleUpdateAmbient(tr.id, { title: editAmbientTitle });
                              } else if (e.key === 'Escape') {
                                setEditingAmbientId(null);
                              }
                            }}
                            placeholder="Tên bản nhạc nền..."
                            className="flex-1 px-3 py-1.5 rounded-lg bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-xs"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateAmbient(tr.id, {
                                title: editAmbientTitle,
                              })
                            }
                            className="px-3 py-1.5 rounded-lg site-btn-primary text-xs"
                          >
                            Lưu
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Section B: Main Website Music Player Library */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Playlists & Upload */}
            <div className="lg:col-span-5 space-y-6">
              <section className="site-paper-sheet rounded-2xl border p-6 space-y-4">
                <h2 className="font-serif-display text-lg font-semibold">Tải nhạc lên trình phát chính (Góc phải)</h2>
                <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">
                  Hỗ trợ MP3, WAV, OGG (tối đa 24MB). Toàn bộ người dùng và khách đều nghe được đồng bộ
                  theo thời gian thực các bài đang bật.
                </p>

                <input
                  type="text"
                  value={trackTitle}
                  onChange={(e) => setTrackTitle(e.target.value)}
                  placeholder="Tên bài hát (để trống nếu lấy tên tệp)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-xs"
                />
                <input
                  type="text"
                  value={trackArtist}
                  onChange={(e) => setTrackArtist(e.target.value)}
                  placeholder="Tên nghệ sĩ (mặc định: Góc Riêng)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-xs"
                />
                <select
                  value={trackPlaylistId}
                  onChange={(e) => setTrackPlaylistId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-xs"
                >
                  <option value="">Không thuộc playlist riêng</option>
                  {playlists.map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.name}
                    </option>
                  ))}
                </select>

                <div className="flex flex-wrap gap-2">
                  <input
                    ref={coverFileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleSelectCoverFile}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingMusic}
                    onClick={() => coverFileRef.current?.click()}
                    className="px-3.5 py-2 rounded-xl border border-[#DCE4DF] dark:border-[#2B3632] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] text-xs font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{pendingCoverFile ? 'Đã chọn ảnh bìa ✓' : 'Ảnh bìa (tùy chọn)'}</span>
                  </button>

                  <input
                    ref={musicFileRef}
                    type="file"
                    accept=".mp3,.wav,.ogg,audio/*"
                    multiple
                    onChange={handleUploadMusicFiles}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingMusic}
                    onClick={() => musicFileRef.current?.click()}
                    className="flex-1 px-4 py-2.5 rounded-xl site-btn-primary text-xs font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                  >
                    <Music className="w-3.5 h-3.5" />
                    <span>
                      {uploadingMusic
                        ? uploadProgress
                          ? `Đang tải (${uploadProgress.percent}%)`
                          : 'Đang chuẩn bị...'
                        : 'Chọn tệp nhạc'}
                    </span>
                  </button>
                </div>

                {uploadingMusic && uploadProgress && (
                  <div className="rounded-xl border border-[#DCE4DF] dark:border-[#2B3632] bg-[#F6F8F7] dark:bg-[#111615] p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate font-medium text-[#18221E] dark:text-[#EEF3F0]">
                        {uploadProgress.total > 1
                          ? `Bài ${uploadProgress.index}/${uploadProgress.total}: `
                          : ''}
                        {uploadProgress.fileName}
                      </span>
                      <span className="font-mono-nums font-semibold text-[#4C7E6D] dark:text-[#62B89A] shrink-0">
                        {uploadProgress.percent}%
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-[#DCE4DF] dark:bg-[#2B3632] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-[width] duration-200"
                        style={{
                          width: `${Math.max(4, uploadProgress.percent)}%`,
                          backgroundColor: 'var(--accent-sage-deep)',
                        }}
                      />
                    </div>
                  </div>
                )}
              </section>

              {/* Playlists Manager */}
              <section className="site-paper-sheet rounded-2xl border p-6 space-y-4">
                <h2 className="font-serif-display text-lg font-semibold">Danh sách phát (Playlists)</h2>
                <form onSubmit={handleCreatePlaylist} className="flex gap-2">
                  <input
                    type="text"
                    value={newPlaylistName}
                    onChange={(e) => setNewPlaylistName(e.target.value)}
                    placeholder="Tên playlist mới..."
                    className="flex-1 px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-xs"
                  />
                  <button
                    type="submit"
                    className="px-3 py-2 rounded-xl site-btn-primary text-xs inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Tạo
                  </button>
                </form>
                {playlists.length > 0 && (
                  <ul className="divide-y divide-[#DCE4DF] dark:divide-[#2B3632]">
                    {playlists.map((pl) => (
                      <li key={pl.id} className="py-2 flex items-center justify-between text-xs">
                        <span>{pl.name}</span>
                        <button
                          type="button"
                          onClick={() => handleDeletePlaylist(pl)}
                          className="text-[#B55654] dark:text-[#E58E87] p-1 rounded-lg hover:bg-[#FDF5F4] dark:hover:bg-[#332020] transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            {/* Tracks List */}
            <section className="lg:col-span-7 site-paper-sheet rounded-2xl border p-4 sm:p-6 space-y-4">
              <h2 className="font-serif-display text-xl font-semibold">
                Danh sách bài hát hệ thống ({musicTracks.length})
              </h2>
              {musicLoading && musicTracks.length === 0 ? (
                <div className="space-y-2.5 py-2">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-14 rounded-xl bg-[#EBF0ED] dark:bg-[#222B28] animate-pulse" />
                  ))}
                </div>
              ) : musicTracks.length === 0 ? (
                <p className="text-xs text-[#52605A] dark:text-[#9EB0A8] py-6">Chưa có bài hát chung nào.</p>
              ) : (
                <ul className="divide-y divide-[#DCE4DF] dark:divide-[#2B3632]">
                  {musicTracks.map((tr, idx) => (
                    <li key={tr.id} className="py-3.5 space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="w-10 h-10 rounded-xl overflow-hidden bg-[#EBF0ED] dark:bg-[#222B28] shrink-0 flex items-center justify-center">
                            {tr.coverMediaId ? (
                              <PublicMediaImage
                                mediaId={tr.coverMediaId}
                                alt={tr.title}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Music className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A]" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium truncate">
                              {tr.title} {tr.isDefault && '· Mặc định'}
                            </p>
                            <p className="text-xs text-[#52605A] dark:text-[#9EB0A8] truncate">
                              {tr.artist} · {formatDuration(tr.durationSeconds)} ·{' '}
                              {tr.isEnabled ? 'Đang bật' : 'Đang ẩn'}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 flex-wrap shrink-0 self-end sm:self-auto">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMoveTrack(idx, -1)}
                            className="p-2 min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg border border-[#DCE4DF] dark:border-[#2B3632] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] disabled:opacity-30 transition-colors"
                            title="Đưa lên"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === musicTracks.length - 1}
                            onClick={() => handleMoveTrack(idx, 1)}
                            className="p-2 min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg border border-[#DCE4DF] dark:border-[#2B3632] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] disabled:opacity-30 transition-colors"
                            title="Đưa xuống"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdateTrack(tr.id, { isDefault: !tr.isDefault })}
                            className={`p-2 min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg border border-[#DCE4DF] dark:border-[#2B3632] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors ${
                              tr.isDefault ? 'text-[#D9822B] dark:text-[#F2AE52]' : 'text-[#52605A] dark:text-[#9EB0A8]'
                            }`}
                            title="Đặt làm bài mặc định"
                          >
                            <Star className={`w-3.5 h-3.5 ${tr.isDefault ? 'fill-current' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdateTrack(tr.id, { isEnabled: !tr.isEnabled })}
                            className="p-2 min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg border border-[#DCE4DF] dark:border-[#2B3632] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors"
                            title={tr.isEnabled ? 'Ẩn bài hát' : 'Bật bài hát'}
                          >
                            {tr.isEnabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTrackId(editingTrackId === tr.id ? null : tr.id);
                              setEditTrackTitle(tr.title);
                              setEditTrackArtist(tr.artist);
                            }}
                            className="px-2.5 min-h-[34px] rounded-lg border border-[#DCE4DF] dark:border-[#2B3632] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] text-[11px] transition-colors"
                          >
                            Sửa
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTrack(tr)}
                            className="p-2 min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-[#B55654] dark:text-[#E58E87] hover:bg-[#FDF5F4] dark:hover:bg-[#332020] transition-colors"
                            title="Xóa bài hát"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {editingTrackId === tr.id && (
                        <div className="pt-2 flex flex-wrap gap-2">
                          <input
                            type="text"
                            maxLength={140}
                            value={editTrackTitle}
                            onChange={(e) => setEditTrackTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleUpdateTrack(tr.id, {
                                  title: editTrackTitle,
                                  artist: editTrackArtist,
                                });
                              } else if (e.key === 'Escape') {
                                setEditingTrackId(null);
                              }
                            }}
                            placeholder="Tên bài hát..."
                            className="flex-1 px-3 py-1.5 rounded-lg bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-xs"
                          />
                          <input
                            type="text"
                            maxLength={120}
                            value={editTrackArtist}
                            onChange={(e) => setEditTrackArtist(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleUpdateTrack(tr.id, {
                                  title: editTrackTitle,
                                  artist: editTrackArtist,
                                });
                              } else if (e.key === 'Escape') {
                                setEditingTrackId(null);
                              }
                            }}
                            placeholder="Nghệ sĩ..."
                            className="flex-1 px-3 py-1.5 rounded-lg bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-xs"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateTrack(tr.id, {
                                title: editTrackTitle,
                                artist: editTrackArtist,
                              })
                            }
                            className="px-3 py-1.5 rounded-lg site-btn-primary text-xs"
                          >
                            Lưu
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}

      {/* TAB 5: APPEARANCE & BRANDING */}
      {tab === 'appearance' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Theme Presets, Colors & Background Controls */}
            <section className="lg:col-span-7 site-paper-sheet rounded-2xl border p-6 space-y-6">
              <div className="flex items-center justify-between">
                <h2 className="font-serif-display text-xl font-semibold">
                  Bảng màu &amp; Hình nền website
                </h2>
                <button
                  type="button"
                  onClick={handleResetAppearance}
                  className="text-xs text-[#52605A] dark:text-[#9EB0A8] hover:underline inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Mặc định
                </button>
              </div>

              {/* 5 Presets */}
              <div>
                <p className="text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] mb-2">
                  Mẫu màu gợi ý (5 Preset)
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {(Object.keys(THEME_PRESETS) as ThemePresetId[]).map((pid) => {
                    const p = THEME_PRESETS[pid];
                    const selected = draftApp.preset === pid;
                    return (
                      <button
                        key={pid}
                        type="button"
                        onClick={() => handleSelectPreset(pid)}
                        className={`p-3 rounded-xl border text-left text-xs flex items-center gap-2.5 transition-colors ${
                          selected
                            ? 'border-[#4C7E6D] dark:border-[#62B89A] bg-[#EAF2EE]/80 dark:bg-[#1D2C27] font-semibold'
                            : 'border-[#DCE4DF] dark:border-[#2B3632] hover:bg-[#F6F8F7] dark:hover:bg-[#1E2623]'
                        }`}
                      >
                        <span className="inline-flex items-center -space-x-1.5 shrink-0">
                          <span
                            className="w-4 h-4 rounded-full border border-black/15 dark:border-white/20"
                            style={{ backgroundColor: p.bgColor }}
                          />
                          <span
                            className="w-4 h-4 rounded-full border border-black/15 dark:border-white/20"
                            style={{ backgroundColor: p.cardColor }}
                          />
                          <span
                            className="w-4 h-4 rounded-full border border-black/15 dark:border-white/20"
                            style={{ backgroundColor: p.primaryColor }}
                          />
                        </span>
                        <span className="truncate">{p.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Individual Color Pickers */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {[
                  { key: 'primaryColor' as const, label: 'Màu chủ đạo' },
                  { key: 'bgColor' as const, label: 'Màu nền trang' },
                  { key: 'cardColor' as const, label: 'Màu nền thẻ' },
                  { key: 'textColor' as const, label: 'Màu chữ chính' },
                  { key: 'buttonColor' as const, label: 'Màu nút bấm' },
                  { key: 'borderColor' as const, label: 'Màu đường viền' },
                ].map((c) => (
                  <label key={c.key} className="block space-y-1">
                    <span className="text-[11px] text-[#52605A] dark:text-[#9EB0A8]">{c.label}</span>
                    <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632]">
                      <input
                        type="color"
                        value={toSafeHexColor(draftApp[c.key], DEFAULT_APPEARANCE[c.key])}
                        onChange={(e) => updateDraftApp({ ...draftApp, [c.key]: e.target.value })}
                        className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent"
                      />
                      <span className="text-xs font-mono-nums">{draftApp[c.key]}</span>
                    </div>
                  </label>
                ))}
              </div>

              {/* Default Font */}
              <div>
                <label className="block text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] mb-1.5">
                  Phông chữ mặc định của website
                </label>
                <select
                  value={draftApp.defaultFont}
                  onChange={(e) =>
                    updateDraftApp({
                      ...draftApp,
                      defaultFont: e.target.value as SiteAppearanceConfig['defaultFont'],
                      fontVersion: 2,
                    })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-xs"
                >
                  {FONT_OPTIONS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Background Settings */}
              <div className="pt-4 border-t border-[#DCE4DF] dark:border-[#2B3632] space-y-5">
                <div className="rounded-2xl border border-[#DCE4DF] dark:border-[#2B3632] bg-[#F6F8F7] dark:bg-[#111615] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                        Hình nền ảnh của website
                      </p>
                      <p className="text-[11px] text-[#52605A] dark:text-[#9EB0A8]">
                        Hỗ trợ JPG, PNG, WEBP, GIF (tối đa 12MB). Tải lên sẽ áp dụng ngay làm nền web.
                      </p>
                    </div>
                  </div>

                  <div className="relative aspect-video w-full rounded-xl overflow-hidden border border-[#DCE4DF] dark:border-[#2B3632] bg-[#EBF0ED]/60 dark:bg-[#222B28]">
                    {draftApp.homeBgMediaId ? (
                      <>
                        <div
                          className="w-full h-full"
                          style={{
                            filter: `brightness(${draftApp.bgBrightness}%) blur(${draftApp.bgBlur ?? 0}px)`,
                            transform: (draftApp.bgBlur ?? 0) > 0 ? 'scale(1.04)' : undefined,
                          }}
                        >
                          <PublicMediaImage
                            mediaId={draftApp.homeBgMediaId}
                            alt="Hình nền website hiện tại"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div
                          aria-hidden="true"
                          style={{ opacity: draftApp.overlayOpacity, backgroundColor: draftApp.bgColor }}
                          className="absolute inset-0 pointer-events-none"
                        />
                      </>
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-[#52605A] dark:text-[#9EB0A8] p-4 text-center">
                        <ImageIcon className="w-7 h-7 mb-2 opacity-60" />
                        <p className="text-xs font-medium">Chưa có ảnh nền tùy chỉnh</p>
                        <p className="text-[11px] opacity-80 mt-0.5">
                          Chọn một ảnh để làm hình nền cho website
                        </p>
                      </div>
                    )}
                  </div>

                  <input
                    ref={homeBgFileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    onChange={(e) => {
                      const picked = e.target.files?.[0];
                      e.target.value = '';
                      handleUploadAsset(picked, 'home_bg');
                    }}
                    className="hidden"
                  />

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={uploadingAsset === 'home_bg' || savingApp}
                      onClick={() => homeBgFileRef.current?.click()}
                      className="min-h-[42px] px-4 py-2 rounded-xl site-btn-primary text-xs font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-60"
                    >
                      <Upload className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {uploadingAsset === 'home_bg'
                          ? 'Đang tải lên...'
                          : draftApp.homeBgMediaId
                            ? 'Đổi ảnh nền web'
                            : 'Tải ảnh làm hình nền web'}
                      </span>
                    </button>

                    {draftApp.homeBgMediaId && (
                      <button
                        type="button"
                        disabled={savingApp || uploadingAsset === 'home_bg'}
                        onClick={() => handleRemoveBgImage('home_bg')}
                        className="min-h-[42px] px-3.5 py-2 rounded-xl border border-[#DCE4DF] dark:border-[#2B3632] text-xs font-medium text-[#B55654] dark:text-[#E58E87] hover:bg-[#FDF5F4] dark:hover:bg-[#332020] inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-60 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Gỡ ảnh nền</span>
                      </button>
                    )}
                  </div>
                </div>

                <label className="flex items-center gap-2.5 text-xs font-medium cursor-pointer min-h-[36px]">
                  <input
                    type="checkbox"
                    checked={draftApp.useSharedBg}
                    onChange={(e) => updateDraftApp({ ...draftApp, useSharedBg: e.target.checked })}
                    className="w-4 h-4 accent-[#4C7E6D]"
                  />
                  <span>Áp dụng hình nền này cho toàn bộ website</span>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <p className="text-xs font-medium">Kiểu nền chính (Trang chủ / Toàn web)</p>
                    <select
                      value={draftApp.homeBgType}
                      onChange={(e) => {
                        const nextType = e.target.value as SiteAppearanceConfig['homeBgType'];
                        let nextVal = draftApp.homeBgValue;
                        if (nextType === 'solid') {
                          nextVal = toSafeHexColor(nextVal, '#EBF0ED');
                        } else if (
                          nextType === 'gradient' &&
                          (!nextVal.trim() || /^#[0-9a-fA-F]{6}$/.test(nextVal.trim()))
                        ) {
                          nextVal = 'linear-gradient(135deg, #F6F8F7, #DCEAE3)';
                        }
                        updateDraftApp({
                          ...draftApp,
                          homeBgType: nextType,
                          homeBgValue: nextVal,
                        });
                      }}
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-xs"
                    >
                      <option value="default">Mặc định tối giản</option>
                      <option value="solid">Màu đơn sắc</option>
                      <option value="gradient">Chuyển sắc (Gradient)</option>
                      <option value="image">Ảnh tải lên</option>
                    </select>
                    {draftApp.homeBgType === 'solid' && (
                      <input
                        type="color"
                        value={toSafeHexColor(draftApp.homeBgValue, '#EBF0ED')}
                        onChange={(e) => updateDraftApp({ ...draftApp, homeBgValue: e.target.value })}
                        className="w-full h-9 rounded-lg cursor-pointer"
                      />
                    )}
                    {draftApp.homeBgType === 'gradient' && (
                      <input
                        type="text"
                        value={draftApp.homeBgValue}
                        onChange={(e) => updateDraftApp({ ...draftApp, homeBgValue: e.target.value })}
                        placeholder="linear-gradient(135deg, #F6F8F7, #DCEAE3)"
                        className="w-full px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-xs"
                      />
                    )}
                  </div>

                  {!draftApp.useSharedBg && (
                    <div className="space-y-2">
                      <p className="text-xs font-medium">Nền riêng trang Cộng đồng</p>
                      <select
                        value={draftApp.communityBgType}
                        onChange={(e) => {
                          const nextType = e.target
                            .value as SiteAppearanceConfig['communityBgType'];
                          let nextVal = draftApp.communityBgValue;
                          if (nextType === 'solid') {
                            nextVal = toSafeHexColor(nextVal, '#EBF0ED');
                          } else if (
                            nextType === 'gradient' &&
                            (!nextVal.trim() || /^#[0-9a-fA-F]{6}$/.test(nextVal.trim()))
                          ) {
                            nextVal = 'linear-gradient(135deg, #F6F8F7, #DCEAE3)';
                          }
                          updateDraftApp({
                            ...draftApp,
                            communityBgType: nextType,
                            communityBgValue: nextVal,
                          });
                        }}
                        className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-xs"
                      >
                        <option value="default">Mặc định tối giản</option>
                        <option value="solid">Màu đơn sắc</option>
                        <option value="gradient">Chuyển sắc (Gradient)</option>
                        <option value="image">Ảnh tải lên</option>
                      </select>
                      {draftApp.communityBgType === 'solid' && (
                        <input
                          type="color"
                          value={toSafeHexColor(draftApp.communityBgValue, '#EBF0ED')}
                          onChange={(e) =>
                            updateDraftApp({ ...draftApp, communityBgValue: e.target.value })
                          }
                          className="w-full h-9 rounded-lg cursor-pointer"
                        />
                      )}
                      {draftApp.communityBgType === 'gradient' && (
                        <input
                          type="text"
                          value={draftApp.communityBgValue}
                          onChange={(e) =>
                            updateDraftApp({ ...draftApp, communityBgValue: e.target.value })
                          }
                          placeholder="linear-gradient(135deg, #F6F8F7, #DCEAE3)"
                          className="w-full px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-xs"
                        />
                      )}
                      {draftApp.communityBgType === 'image' && (
                        <div className="space-y-2">
                          {draftApp.communityBgMediaId && (
                            <div className="aspect-video w-full rounded-xl overflow-hidden border border-[#DCE4DF] dark:border-[#2B3632]">
                              <PublicMediaImage
                                mediaId={draftApp.communityBgMediaId}
                                alt="Hình nền Cộng đồng"
                                className="w-full h-full object-cover"
                              />
                            </div>
                          )}
                          <input
                            ref={commBgFileRef}
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/gif"
                            onChange={(e) => {
                              const picked = e.target.files?.[0];
                              e.target.value = '';
                              handleUploadAsset(picked, 'community_bg');
                            }}
                            className="hidden"
                          />
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={uploadingAsset === 'community_bg' || savingApp}
                              onClick={() => commBgFileRef.current?.click()}
                              className="flex-1 min-h-[40px] px-3 py-2 rounded-xl border border-[#DCE4DF] dark:border-[#2B3632] text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                            >
                              <Upload className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                {uploadingAsset === 'community_bg'
                                  ? 'Đang tải...'
                                  : 'Tải ảnh nền Cộng đồng'}
                              </span>
                            </button>
                            {draftApp.communityBgMediaId && (
                              <button
                                type="button"
                                disabled={savingApp}
                                onClick={() => handleRemoveBgImage('community_bg')}
                                className="min-h-[40px] px-3 py-2 rounded-xl border border-[#DCE4DF] dark:border-[#2B3632] text-xs text-[#B55654] dark:text-[#E58E87] inline-flex items-center justify-center gap-1 whitespace-nowrap"
                              >
                                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                <span>Gỡ</span>
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Overlay, Brightness & Blur Sliders */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span>Độ mờ lớp phủ</span>
                      <span className="font-mono-nums">{Math.round(draftApp.overlayOpacity * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.85}
                      step={0.05}
                      value={draftApp.overlayOpacity}
                      onChange={(e) =>
                        updateDraftApp({ ...draftApp, overlayOpacity: Number(e.target.value) })
                      }
                      className="w-full accent-[#4C7E6D]"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span>Độ sáng nền</span>
                      <span className="font-mono-nums">{draftApp.bgBrightness}%</span>
                    </div>
                    <input
                      type="range"
                      min={50}
                      max={130}
                      step={5}
                      value={draftApp.bgBrightness}
                      onChange={(e) =>
                        updateDraftApp({ ...draftApp, bgBrightness: Number(e.target.value) })
                      }
                      className="w-full accent-[#4C7E6D]"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span>Độ mờ nhòe (Blur)</span>
                      <span className="font-mono-nums">{draftApp.bgBlur ?? 0}px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={12}
                      step={1}
                      value={draftApp.bgBlur ?? 0}
                      onChange={(e) =>
                        updateDraftApp({ ...draftApp, bgBlur: Number(e.target.value) })
                      }
                      className="w-full accent-[#4C7E6D]"
                    />
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={savingApp}
                onClick={handleSaveAppearance}
                className="w-full min-h-[44px] py-3 rounded-xl site-btn-primary text-sm font-medium whitespace-nowrap"
              >
                {savingApp ? 'Đang lưu giao diện...' : 'Lưu cấu hình giao diện'}
              </button>
            </section>

            {/* Right Column: Live Preview & Branding */}
            <div className="lg:col-span-5 space-y-6">
              {/* Live Mini Preview */}
              <section className="site-paper-sheet rounded-2xl border p-6 space-y-3">
                <p className="text-xs font-medium text-[#52605A] dark:text-[#9EB0A8]">
                  Xem trước giao diện trực tiếp
                </p>
                <div
                  style={{
                    backgroundColor:
                      draftApp.homeBgType === 'solid' && draftApp.homeBgValue
                        ? draftApp.homeBgValue
                        : draftApp.bgColor,
                    backgroundImage:
                      draftApp.homeBgType === 'gradient' && draftApp.homeBgValue
                        ? draftApp.homeBgValue
                        : undefined,
                    color: draftApp.textColor,
                    borderColor: draftApp.borderColor,
                  }}
                  className="relative rounded-2xl border p-5 overflow-hidden"
                >
                  {draftApp.homeBgType === 'image' && draftApp.homeBgMediaId && (
                    <div
                      className="absolute inset-0 overflow-hidden"
                      style={{
                        filter: `brightness(${draftApp.bgBrightness}%) blur(${draftApp.bgBlur ?? 0}px)`,
                        transform: (draftApp.bgBlur ?? 0) > 0 ? 'scale(1.04)' : undefined,
                      }}
                    >
                      <PublicMediaImage
                        mediaId={draftApp.homeBgMediaId}
                        alt="Xem trước hình nền"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}
                  <div
                    aria-hidden="true"
                    style={{
                      opacity: draftApp.overlayOpacity,
                      backgroundColor: draftApp.bgColor,
                    }}
                    className="absolute inset-0 pointer-events-none"
                  />
                  <div
                    style={{
                      backgroundColor: draftApp.cardColor,
                      borderColor: draftApp.borderColor,
                    }}
                    className="relative z-10 rounded-xl border p-4 space-y-2 shadow-sm"
                  >
                    <div className="flex items-center gap-2.5">
                      <BrandLogo
                        logoMediaId={draftBrand.logoMediaId}
                        siteName={draftBrand.siteName}
                        sizeClass="w-7 h-7"
                      />
                      <p className="font-serif-display text-base font-semibold">
                        {draftBrand.siteName}
                      </p>
                    </div>
                    <p className="text-xs opacity-80">{draftBrand.heroGreeting}</p>
                    <span
                      style={{ backgroundColor: draftApp.buttonColor }}
                      className="inline-block px-3 py-1.5 rounded-lg text-[11px] font-medium text-white"
                    >
                      Nút hành động mẫu
                    </span>
                  </div>
                </div>
              </section>

              {/* Branding Form */}
              <form
                onSubmit={handleSaveBranding}
                className="site-paper-sheet rounded-2xl border p-6 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <h2 className="font-serif-display text-lg font-semibold">Thông tin thương hiệu</h2>
                  <button
                    type="button"
                    onClick={() => {
                      draftBrandDirtyRef.current = true;
                      setDraftBrand(DEFAULT_BRANDING);
                    }}
                    className="text-xs text-[#52605A] dark:text-[#9EB0A8] hover:underline"
                  >
                    Đặt lại
                  </button>
                </div>

                <div>
                  <label className="block text-[11px] text-[#52605A] dark:text-[#9EB0A8] mb-1">Tên website</label>
                  <input
                    type="text"
                    required
                    maxLength={60}
                    value={draftBrand.siteName}
                    onChange={(e) => {
                      draftBrandDirtyRef.current = true;
                      setDraftBrand({ ...draftBrand, siteName: e.target.value });
                    }}
                    className="w-full px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#52605A] dark:text-[#9EB0A8] mb-1">Slogan</label>
                  <input
                    type="text"
                    maxLength={140}
                    value={draftBrand.slogan}
                    onChange={(e) => {
                      draftBrandDirtyRef.current = true;
                      setDraftBrand({ ...draftBrand, slogan: e.target.value });
                    }}
                    className="w-full px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#52605A] dark:text-[#9EB0A8] mb-1">Lời chào trang chủ</label>
                  <input
                    type="text"
                    maxLength={180}
                    value={draftBrand.heroGreeting}
                    onChange={(e) => {
                      draftBrandDirtyRef.current = true;
                      setDraftBrand({ ...draftBrand, heroGreeting: e.target.value });
                    }}
                    className="w-full px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#52605A] dark:text-[#9EB0A8] mb-1">Mô tả chào mừng</label>
                  <textarea
                    rows={2}
                    maxLength={400}
                    value={draftBrand.heroDescription}
                    onChange={(e) => {
                      draftBrandDirtyRef.current = true;
                      setDraftBrand({ ...draftBrand, heroDescription: e.target.value });
                    }}
                    className="w-full px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-xs"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <BrandLogo
                    logoMediaId={draftBrand.logoMediaId}
                    siteName={draftBrand.siteName}
                    sizeClass="w-8 h-8"
                  />
                  <input
                    ref={logoFileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => handleUploadAsset(e.target.files?.[0], 'logo')}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => logoFileRef.current?.click()}
                    className="px-3.5 py-2 rounded-xl border border-[#DCE4DF] dark:border-[#2B3632] text-xs inline-flex items-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" /> Tải Logo riêng
                  </button>
                  {draftBrand.logoMediaId ? (
                    <button
                      type="button"
                      onClick={() => {
                        draftBrandDirtyRef.current = true;
                        setDraftBrand({ ...draftBrand, logoMediaId: null });
                      }}
                      className="text-xs text-[#B55654] dark:text-[#E58E87] hover:underline"
                    >
                      Dùng logo mặc định
                    </button>
                  ) : (
                    <span className="text-[11px] text-[#6E7D76] dark:text-[#9EB0A8]">
                      Đang dùng biểu tượng mặc định của web
                    </span>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={savingBrand}
                  className="w-full py-2.5 rounded-xl site-btn-primary text-xs font-medium"
                >
                  {savingBrand ? 'Đang lưu...' : 'Lưu thông tin thương hiệu'}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: SYSTEM LOGS & BACKUP */}
      {tab === 'system' && (
        <div className="space-y-6">
          <section className="site-paper-sheet rounded-2xl border p-6 space-y-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#4C7E6D] dark:text-[#62B89A]" />
              <h2 className="font-serif-display text-xl font-semibold">
                Đồng bộ dữ liệu dùng chung thời gian thực
              </h2>
            </div>
            <p className="text-xs leading-relaxed text-[#52605A] dark:text-[#9EB0A8]">
              Mọi tài khoản Quản trị viên, Thành viên và Khách truy cập đều kết nối cùng một cơ sở
              dữ liệu đám mây dùng chung. Bài viết cộng đồng, thư viện nhạc nền và giao diện website
              sẽ tự động đồng bộ tức thời giữa tất cả trình duyệt và phiên bản chia sẻ.
            </p>
          </section>

          <section className="site-paper-sheet rounded-2xl border p-6 space-y-4">
            <h2 className="font-serif-display text-xl font-semibold">
              Sao lưu &amp; Khôi phục hệ thống
            </h2>
            <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">
              Tải về bản sao lưu toàn bộ bài viết công khai, danh sách thành viên, thư viện nhạc và
              cấu hình website, hoặc khôi phục cấu hình giao diện từ tệp JSON.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleDownloadSystemBackup}
                className="px-4 py-2.5 rounded-xl site-btn-primary text-xs font-medium inline-flex items-center gap-2"
              >
                <Download className="w-4 h-4" /> Tải bản sao lưu toàn hệ thống (.JSON)
              </button>

              <input
                ref={restoreFileRef}
                type="file"
                accept="application/json,.json"
                onChange={handleRestoreSettingsBackup}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => restoreFileRef.current?.click()}
                className="px-4 py-2.5 rounded-xl border border-[#DCE4DF] dark:border-[#2B3632] text-xs font-medium inline-flex items-center gap-2"
              >
                <Upload className="w-4 h-4" /> Khôi phục cấu hình từ JSON
              </button>
            </div>
          </section>

          <section className="site-paper-sheet rounded-2xl border p-6 space-y-4">
            <h2 className="font-serif-display text-xl font-semibold">
              Nhật ký thao tác quản trị ({allLogs.length})
            </h2>
            {logsError && (
              <div className="rounded-xl border border-[#ECCAC7] dark:border-[#543130] bg-[#FDF5F4] dark:bg-[#332020] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[#B55654] dark:text-[#E58E87]">
                <span>{logsError}</span>
                <button
                  type="button"
                  onClick={() => void loadLogs()}
                  className="px-3 py-1.5 rounded-lg site-btn-primary text-xs font-medium text-white"
                >
                  Thử tải lại
                </button>
              </div>
            )}
            {logsLoading && allLogs.length === 0 ? (
              <div className="space-y-2.5 py-2">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-10 rounded-xl bg-[#EBF0ED] dark:bg-[#222B28] animate-pulse" />
                ))}
              </div>
            ) : allLogs.length === 0 ? (
              <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">Chưa có nhật ký nào.</p>
            ) : (
              <ul className="divide-y divide-[#DCE4DF] dark:divide-[#2B3632]">
                {allLogs.map((l) => (
                  <li key={l.id} className="py-2.5 flex items-center justify-between gap-4 text-xs">
                    <span>
                      <strong>{l.admin_name || 'Admin'}</strong> · {l.action} · {l.detail}
                    </span>
                    <span className="font-mono-nums text-[#6E7D76] dark:text-[#9EB0A8] shrink-0">
                      {new Date(l.created_at).toLocaleString('vi-VN')}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
        </motion.div>
      </AnimatePresence>

      {/* Edit Post Modal (Author Admin's own post) */}
      <AnimatePresence>
        {editingPost && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs p-0 sm:p-4"
            onClick={() => !savingPostEdit && setEditingPost(null)}
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.98, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.98, y: 10 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleSavePostEdit}
              role="dialog"
              aria-modal="true"
              className="w-full max-w-lg max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-2xl sm:rounded-2xl bg-[#FFFFFF] dark:bg-[#19201E] border site-hairline p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-6 space-y-4 shadow-xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  Chỉnh sửa bài viết
                </h3>
                <button
                  type="button"
                  disabled={savingPostEdit}
                  onClick={() => setEditingPost(null)}
                  className="w-9 h-9 flex items-center justify-center rounded-lg text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
                  aria-label="Đóng"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] mb-1">
                  Tiêu đề
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={editPostTitle}
                  onChange={(e) => setEditPostTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] mb-1">
                  Nội dung
                </label>
                <textarea
                  rows={5}
                  maxLength={50000}
                  value={editPostContent}
                  onChange={(e) => setEditPostContent(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] mb-1">
                  Chế độ hiển thị
                </label>
                <select
                  value={editPostVis}
                  onChange={(e) =>
                    setEditPostVis(e.target.value as PostVisibility)
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm"
                >
                  <option value="public">Công khai</option>
                  <option value="friends">Bạn thân</option>
                  <option value="private">Riêng tư</option>
                  <option value="draft">Bản nháp</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={savingPostEdit}
                  onClick={() => setEditingPost(null)}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={savingPostEdit || loadingEditEntry}
                  className="px-5 py-2 rounded-xl site-btn-primary text-xs font-medium disabled:opacity-50"
                >
                  {loadingEditEntry
                    ? 'Đang tải...'
                    : savingPostEdit
                      ? 'Đang lưu...'
                      : 'Lưu thay đổi'}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
