import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Save,
  ImagePlus,
  X,
  Lock,
  Globe2,
  FileEdit,
  Trash2,
  Plus,
  Check,
  RotateCcw,
  Calendar,
  Mic,
  Maximize2,
  Minimize2,
  Sparkles,
  Timer,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Users,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { getTodayIsoDate } from '../lib/api';
import { getFriendlyFirebaseErrorMessage } from '../lib/firebase';
import { uploadImageAssetToFirestore } from '../lib/firebaseMedia';
import { getCachedWeatherForecast, getSavedWeatherPreference } from '../lib/weatherApi';
import {
  deleteCurrentDraft,
  deleteDiaryEntry,
  fetchCurrentDraft,
  fetchMyCloseFriendIds,
  fetchMyDiaryEntries,
  fetchMyDiaryEntry,
  saveCurrentDraft,
  saveDiaryEntry,
} from '../lib/firebaseService';
import {
  MOOD_LIST,
  SUGGESTED_TAGS,
  type DiaryEntry,
  type MediaAttachment,
  type MoodId,
  type PostVisibility,
} from '../shared/moods';
import { DIARY_WRITING_PROMPTS, isLikelyTestNoiseEntry } from '../shared/contentFilter';
import { ProtectedImage } from '../components/AuthMedia';
import { CloseFriendsManagerModal } from '../components/SocialYouthFeatures';

const VISIBILITY_OPTIONS: {
  id: PostVisibility;
  label: string;
  desc: string;
  icon: typeof Globe2;
}[] = [
  {
    id: 'public',
    label: 'Công khai',
    desc: 'Mọi người có thể đọc trên Cộng đồng',
    icon: Globe2,
  },
  {
    id: 'friends',
    label: 'Bạn thân',
    desc: 'Chỉ danh sách Bạn thân bạn chọn mới xem được',
    icon: Users,
  },
  {
    id: 'private',
    label: 'Riêng tư',
    desc: 'Chỉ mình bạn xem được trong Kỷ niệm',
    icon: Lock,
  },
  {
    id: 'draft',
    label: 'Bản nháp',
    desc: 'Lưu tạm, chưa đăng lên website',
    icon: FileEdit,
  },
];

const FOCUS_PRESET_MINUTES = [5, 10, 15, 25] as const;

function playSoftFocusChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [528, 660].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = now + idx * 0.22;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.04, start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.75);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.8);
    });
    window.setTimeout(() => void ctx.close().catch(() => {}), 1400);
  } catch {
    // Ignore browser audio restrictions
  }
}

export function DiaryEditorPage() {
  const {
    user,
    editEntryId,
    setEditEntryId,
    prefillDate,
    setPrefillDate,
    diaryPrefill,
    setDiaryPrefill,
    navigate,
    bumpCommunityVersion,
    currentTrack,
    isPlaying,
    currentAmbientTrack,
    ambientIsPlaying,
    showToast,
    confirmAction,
  } = useApp();

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [entryDate, setEntryDate] = useState(() => prefillDate || getTodayIsoDate());
  const [moods, setMoods] = useState<MoodId[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [images, setImages] = useState<MediaAttachment[]>([]);
  const [visibility, setVisibility] = useState<PostVisibility>('public');
  const [editIsFavorite, setEditIsFavorite] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [restoredDraftVis, setRestoredDraftVis] = useState<'friends' | 'private' | 'draft' | null>(null);
  const [closeFriendIds, setCloseFriendIds] = useState<string[]>([]);
  const [closeFriendsModalOpen, setCloseFriendsModalOpen] = useState(false);
  const [recentList, setRecentList] = useState<DiaryEntry[]>([]);
  const [showPrompts, setShowPrompts] = useState(true);
  const [zenMode, setZenMode] = useState(false);
  const [focusTimerOpen, setFocusTimerOpen] = useState(false);
  const [focusMinutes, setFocusMinutes] = useState<number>(10);
  const [focusSecondsLeft, setFocusSecondsLeft] = useState<number>(10 * 60);
  const [focusRunning, setFocusRunning] = useState(false);
  const [focusChimeOn, setFocusChimeOn] = useState(true);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const contentTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const hydratedRef = useRef(false);
  const diaryPrefillRef = useRef(diaryPrefill);
  diaryPrefillRef.current = diaryPrefill;
  const prefillDateRef = useRef(prefillDate);
  prefillDateRef.current = prefillDate;

  useEffect(() => {
    if (!focusRunning) return;
    const timer = window.setInterval(() => {
      setFocusSecondsLeft((prev) => {
        if (prev > 1) return prev - 1;
        setFocusRunning(false);
        if (focusChimeOn) playSoftFocusChime();
        showToast('Đã hoàn thành phiên tập trung viết bài.', 'success');
        return 0;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [focusChimeOn, focusRunning, showToast]);

  const loadRecent = async () => {
    if (!user) return;
    try {
      const list = await fetchMyDiaryEntries(user.id, { maxCount: 10 });
      setRecentList(list.filter((e) => !isLikelyTestNoiseEntry(e)).slice(0, 6));
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    let active = true;
    hydratedRef.current = false;
    setLoading(true);

    const activePrefill = diaryPrefillRef.current;
    const activePrefillDate = prefillDateRef.current;

    const load = async () => {
      try {
        if (editEntryId) {
          const entry = await fetchMyDiaryEntry(editEntryId);
          if (!active) return;
          setTitle(entry.title);
          setContent(entry.content);
          setEntryDate(entry.entryDate);
          setMoods(entry.moods);
          setTags(entry.tags);
          setImages(entry.images);
          setVisibility(entry.visibility || (entry.isPrivate ? 'private' : 'public'));
          setEditIsFavorite(Boolean(entry.isFavorite));
          setDraftSavedAt(null);
          setRestoredDraftVis(null);
        } else if (activePrefill) {
          setEditIsFavorite(false);
          setTitle(activePrefill.title || '');
          setContent(activePrefill.content || '');
          setEntryDate(activePrefillDate || getTodayIsoDate());
          setMoods(activePrefill.moods || []);
          setTags(activePrefill.tags || []);
          setImages([]);
          setVisibility('public');
          setRestoredDraftVis(null);
          setDraftSavedAt(null);
          setDiaryPrefill(null);
        } else {
          setEditIsFavorite(false);
          const draft = await fetchCurrentDraft(user.id);
          if (!active) return;
          if (
            draft &&
            !draft.editingEntryId &&
            (draft.title || draft.content || draft.images.length > 0)
          ) {
            const restoredVis = draft.visibility || (draft.isPrivate ? 'private' : 'public');
            setTitle(draft.title);
            setContent(draft.content);
            setEntryDate(activePrefillDate || draft.entryDate || getTodayIsoDate());
            setMoods(draft.moods);
            setTags(draft.tags);
            setImages(draft.images);
            setVisibility(restoredVis);
            setRestoredDraftVis(restoredVis === 'public' ? null : restoredVis);
            setDraftSavedAt(
              new Date(draft.updatedAt).toLocaleTimeString('vi-VN', {
                hour: '2-digit',
                minute: '2-digit',
              })
            );
          } else {
            setTitle('');
            setContent('');
            setEntryDate(activePrefillDate || getTodayIsoDate());
            setMoods([]);
            setTags([]);
            setImages([]);
            setVisibility('public');
            setRestoredDraftVis(null);
            setDraftSavedAt(null);
          }
        }
        if (activePrefillDate) setPrefillDate(null);
        await Promise.all([
          loadRecent(),
          fetchMyCloseFriendIds(user.id)
            .then((ids) => {
              if (active) setCloseFriendIds(ids);
            })
            .catch(() => {}),
        ]);
      } catch (err) {
        showToast(
          getFriendlyFirebaseErrorMessage(err, 'Không thể tải trình soạn thảo.'),
          'error'
        );
      } finally {
        if (active) {
          setLoading(false);
          hydratedRef.current = true;
        }
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [editEntryId, setDiaryPrefill, setPrefillDate, showToast, user?.id]);

  // Apply late prefill updates if editor is already mounted without re-running draft hydration
  useEffect(() => {
    if (loading || !hydratedRef.current || editEntryId || !diaryPrefill) return;
    setEditIsFavorite(false);
    setTitle(diaryPrefill.title || '');
    setContent(diaryPrefill.content || '');
    setMoods(diaryPrefill.moods || []);
    setTags(diaryPrefill.tags || []);
    setImages([]);
    setVisibility('public');
    setRestoredDraftVis(null);
    setDraftSavedAt(null);
    setDiaryPrefill(null);
  }, [diaryPrefill, editEntryId, loading, setDiaryPrefill]);

  useEffect(() => {
    if (loading || !hydratedRef.current || editEntryId || !prefillDate) return;
    setEntryDate(prefillDate);
    setPrefillDate(null);
  }, [prefillDate, editEntryId, loading, setPrefillDate]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!loading && !saving) {
          formRef.current?.requestSubmit();
        }
        return;
      }
      if (e.key === 'Escape' && zenMode) {
        setZenMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [loading, saving, zenMode]);

  // Debounced auto-save draft to Firestore (1.2s)
  const userId = user?.id;
  useEffect(() => {
    if (!hydratedRef.current || loading || !userId) return;
    const hasContent =
      title.trim().length > 0 ||
      content.trim().length > 0 ||
      moods.length > 0 ||
      tags.length > 0 ||
      images.length > 0;
    if (!hasContent) return;

    const timer = setTimeout(async () => {
      try {
        const res = await saveCurrentDraft(userId, {
          editingEntryId: editEntryId,
          title,
          content,
          entryDate,
          moods,
          tags,
          images,
          visibility,
          isPrivate: visibility !== 'public',
        });
        setDraftSavedAt(
          new Date(res.updatedAt).toLocaleTimeString('vi-VN', {
            hour: '2-digit',
            minute: '2-digit',
          })
        );
      } catch {
        // Silent auto-save failure
      }
    }, 1200);

    return () => clearTimeout(timer);
  }, [title, content, entryDate, moods, tags, images, visibility, editEntryId, loading, userId]);

  const toggleMood = (id: MoodId) => {
    setMoods((prev) => {
      if (prev.includes(id)) return prev.filter((m) => m !== id);
      if (prev.length >= 4) {
        showToast('Chỉ chọn được tối đa 4 cảm xúc cho mỗi bài.', 'info');
        return prev;
      }
      return [...prev, id];
    });
  };

  const addTag = (raw: string) => {
    const cleaned = raw.trim().slice(0, 40);
    if (!cleaned) return;
    if (tags.length >= 8) {
      showToast('Bạn có thể gắn tối đa 8 thẻ phân loại.', 'info');
      setTagInput('');
      return;
    }
    if (!tags.includes(cleaned)) {
      setTags((prev) => [...prev, cleaned]);
    }
    setTagInput('');
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!user) return;
    const files = e.target.files;
    if (!files || files.length === 0) return;
    if (images.length >= 6) {
      showToast('Mỗi bài viết đính kèm tối đa 6 hình ảnh.', 'info');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setUploadingImage(true);
    try {
      const remainingSlots = Math.max(0, 6 - images.length);
      for (const file of Array.from(files).slice(0, remainingSlots)) {
        const uploaded = await uploadImageAssetToFirestore({
          file,
          originalName: file.name,
          ownerId: user.id,
          kind: 'diary',
          visibility: visibility === 'public' ? 'public' : 'private',
        });
        setImages((prev) => [...prev, uploaded].slice(0, 6));
      }
      showToast('Đã thêm hình ảnh vào bài viết.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tải ảnh lên.', 'error');
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!title.trim() && !content.trim()) {
      showToast('Hãy nhập tiêu đề hoặc nội dung trước khi lưu.', 'error');
      return;
    }

    setSaving(true);
    try {
      await saveDiaryEntry(user, {
        id: editEntryId,
        title,
        content,
        entryDate,
        moods,
        tags,
        images,
        visibility,
        allowedViewerIds: visibility === 'friends' ? closeFriendIds : undefined,
        isFavorite: editEntryId ? editIsFavorite : false,
      });

      if (!editEntryId) {
        await deleteCurrentDraft(user.id);
      }

      if (editEntryId) {
        showToast('Đã cập nhật bài viết.', 'success');
      } else {
        showToast(
          visibility === 'public'
            ? 'Bài viết đã được chia sẻ lên Cộng đồng.'
            : visibility === 'friends'
              ? 'Bài viết đã được chia sẻ với Bạn thân.'
              : visibility === 'draft'
                ? 'Đã lưu vào Bản nháp cá nhân.'
                : 'Đã lưu nhật ký riêng tư.',
          'success'
        );
      }

      setEditEntryId(null);
      setTitle('');
      setContent('');
      setMoods([]);
      setTags([]);
      setImages([]);
      setEntryDate(getTodayIsoDate());
      setVisibility('public');
      setEditIsFavorite(false);
      setRestoredDraftVis(null);
      setDraftSavedAt(null);
      bumpCommunityVersion();
      await loadRecent();
    } catch (err) {
      showToast(getFriendlyFirebaseErrorMessage(err, 'Không thể lưu bài viết.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetEditor = async () => {
    if (user) {
      try {
        await deleteCurrentDraft(user.id);
      } catch {
        // Ignore remote draft cleanup failure when clearing local form
      }
    }
    setEditEntryId(null);
    setTitle('');
    setContent('');
    setEntryDate(getTodayIsoDate());
    setMoods([]);
    setTags([]);
    setImages([]);
    setVisibility('public');
    setEditIsFavorite(false);
    setRestoredDraftVis(null);
    setDraftSavedAt(null);
    setShowPrompts(true);
  };

  const handleDeleteCurrent = () => {
    if (!editEntryId || !user) return;
    confirmAction({
      title: 'Xóa bài viết này?',
      description:
        'Bài viết và hình ảnh đính kèm sẽ bị xóa vĩnh viễn và không thể hoàn tác.',
      confirmLabel: 'Xóa bài viết',
      dangerous: true,
      onConfirm: async () => {
        await deleteDiaryEntry(editEntryId, user.id);
        bumpCommunityVersion();
        showToast('Đã xóa bài viết.', 'info');
        await handleResetEditor();
        await loadRecent();
      },
    });
  };

  const wordCount = content.trim() ? content.trim().split(/\s+/).length : 0;
  const readingMinutes = Math.max(1, Math.ceil(wordCount / 180));
  const activeVis = VISIBILITY_OPTIONS.find((v) => v.id === visibility) || VISIBILITY_OPTIONS[0];
  const ActiveVisIcon = activeVis.icon;
  const focusClockText = `${String(Math.floor(focusSecondsLeft / 60)).padStart(2, '0')}:${String(
    focusSecondsLeft % 60
  ).padStart(2, '0')}`;

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-12 w-64 rounded-xl bg-[#EBF0ED] dark:bg-[#222B28] animate-pulse" />
        <div className="h-[460px] rounded-2xl site-paper-sheet border animate-pulse" />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
      {/* Main Spacious Manuscript Editor */}
      <form
        ref={formRef}
        onSubmit={handleSaveEntry}
        className={`${
          zenMode ? 'lg:col-span-12 max-w-3xl mx-auto w-full' : 'lg:col-span-8'
        } site-paper-sheet rounded-2xl border p-4 sm:p-7 lg:p-9 space-y-5 sm:space-y-6`}
      >
        {/* Top bar inside editor */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b site-hairline">
          <div>
            <h1 className="font-serif-display text-2xl sm:text-3xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
              {editEntryId ? 'Chỉnh sửa bài viết' : 'Viết nhật ký & chia sẻ'}
            </h1>
            <p className="mt-1 text-xs text-[#52605A] dark:text-[#9EB0A8] font-mono-nums">
              {wordCount} từ
              {wordCount > 0 && ` · ~${readingMinutes} phút đọc`}
              {draftSavedAt && ` · Đã tự động lưu nháp lúc ${draftSavedAt}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setZenMode((v) => !v)}
              className={`px-3 py-2 min-h-[40px] rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                zenMode
                  ? 'border-[#4C7E6D] bg-[#EAF2EE] dark:bg-[#1D2C27] text-[#4C7E6D] dark:text-[#62B89A]'
                  : 'site-hairline text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]'
              }`}
              title={zenMode ? 'Thoát chế độ tập trung (Esc)' : 'Ẩn cột bên để tập trung viết'}
            >
              {zenMode ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
              <span>{zenMode ? 'Thoát tập trung' : 'Tập trung viết'}</span>
            </button>

            <button
              type="button"
              onClick={() => setFocusTimerOpen((v) => !v)}
              className={`px-3 py-2 min-h-[40px] rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                focusRunning || focusTimerOpen
                  ? 'border-[#4C7E6D] bg-[#EAF2EE] dark:bg-[#1D2C27] text-[#4C7E6D] dark:text-[#62B89A]'
                  : 'site-hairline text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]'
              }`}
              title="Đồng hồ đếm ngược giúp tập trung viết bài"
            >
              <Timer className="w-3.5 h-3.5" />
              <span className={focusRunning ? 'font-mono-nums' : ''}>
                {focusRunning ? focusClockText : 'Hẹn giờ viết'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => navigate('voice')}
              className="px-3.5 py-2 min-h-[40px] rounded-xl border site-hairline text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Mic className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
              <span>Ghi âm giọng nói</span>
            </button>

            {(editEntryId || title || content) && (
              <button
                type="button"
                onClick={handleResetEditor}
                className="px-3 py-2 min-h-[40px] rounded-xl border site-hairline text-xs text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                title="Viết trang mới"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Trang mới</span>
              </button>
            )}
          </div>
        </div>

        <AnimatePresence initial={false}>
          {focusTimerOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
            >
              <div className="rounded-xl bg-[#F6F8F7] dark:bg-[#141A18] border site-hairline px-3.5 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-[#52605A] dark:text-[#9EB0A8]">
                    Phiên tĩnh tâm:
                  </span>
                  <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[#EBF0ED] dark:bg-[#1D2421]">
                    {FOCUS_PRESET_MINUTES.map((mins) => {
                      const active = focusMinutes === mins;
                      return (
                        <button
                          key={mins}
                          type="button"
                          onClick={() => {
                            setFocusRunning(false);
                            setFocusMinutes(mins);
                            setFocusSecondsLeft(mins * 60);
                          }}
                          className={`px-2.5 py-1 min-h-[30px] rounded-md text-xs font-mono-nums transition-colors ${
                            active
                              ? 'bg-white dark:bg-[#222B28] text-[#18221E] dark:text-[#EEF3F0] font-medium shadow-xs'
                              : 'text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0]'
                          }`}
                        >
                          {mins}p
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center gap-2 ml-auto">
                  <span className="font-mono-nums text-base font-semibold text-[#18221E] dark:text-[#EEF3F0] px-1">
                    {focusClockText}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (focusSecondsLeft === 0) {
                        setFocusSecondsLeft(focusMinutes * 60);
                      }
                      setFocusRunning((v) => !v);
                    }}
                    className="px-3 py-1.5 min-h-[34px] rounded-lg site-btn-primary text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    {focusRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{focusRunning ? 'Tạm dừng' : 'Bắt đầu'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFocusRunning(false);
                      setFocusSecondsLeft(focusMinutes * 60);
                    }}
                    className="p-2 min-w-[34px] min-h-[34px] rounded-lg border site-hairline text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] flex items-center justify-center"
                    aria-label="Đặt lại đồng hồ"
                    title="Đặt lại"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setFocusChimeOn((v) => !v)}
                    className={`p-2 min-w-[34px] min-h-[34px] rounded-lg border site-hairline flex items-center justify-center transition-colors ${
                      focusChimeOn
                        ? 'text-[#4C7E6D] dark:text-[#62B89A] bg-[#EAF2EE]/70 dark:bg-[#1D2C27]'
                        : 'text-[#52605A] dark:text-[#9EB0A8]'
                    }`}
                    aria-label={focusChimeOn ? 'Tắt chuông báo hết giờ' : 'Bật chuông báo hết giờ'}
                    title={focusChimeOn ? 'Đang bật chuông nhẹ' : 'Đã tắt chuông'}
                  >
                    {focusChimeOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setFocusTimerOpen(false)}
                    className="p-2 min-w-[34px] min-h-[34px] rounded-lg text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] flex items-center justify-center"
                    aria-label="Ẩn thanh hẹn giờ"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {restoredDraftVis && !editEntryId && (
          <div className="rounded-xl border border-[#D4E6DD] dark:border-[#244337] bg-[#F1F7F4] dark:bg-[#14221D] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#18221E] dark:text-[#EEF3F0]">
            <span>
              Đã khôi phục bản nháp trước đó (đang ở chế độ{' '}
              <strong>
                {restoredDraftVis === 'draft'
                  ? 'Bản nháp'
                  : restoredDraftVis === 'friends'
                    ? 'Bạn thân'
                    : 'Riêng tư'}
              </strong>{' '}
              nên chưa hiển thị trên Cộng đồng công khai).
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setVisibility('public');
                  setRestoredDraftVis(null);
                }}
                className="px-2.5 py-1 rounded-lg site-btn-primary text-[11px] font-medium"
              >
                Chuyển sang Công khai
              </button>
              <button
                type="button"
                onClick={() => setRestoredDraftVis(null)}
                className="p-1 rounded-md text-[#52605A] dark:text-[#9EB0A8] hover:bg-black/5 dark:hover:bg-white/10"
                aria-label="Đóng thông báo"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Clean Inline Segmented Visibility Selector */}
        <div className="space-y-3 pb-5 border-b site-hairline">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div
              role="radiogroup"
              aria-label="Chế độ hiển thị bài viết"
              className="grid grid-cols-2 sm:inline-flex items-center gap-1 rounded-xl bg-[#EBF0ED] dark:bg-[#111615] p-1 border site-hairline w-full sm:w-auto sm:self-start"
            >
              {VISIBILITY_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const selected = visibility === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => {
                      setVisibility(opt.id);
                      if (opt.id === 'public') setRestoredDraftVis(null);
                    }}
                    className={`relative px-2.5 sm:px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                      selected
                        ? 'text-[#18221E] dark:text-[#EEF3F0]'
                        : 'text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0]'
                    }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId="diary-visibility-pill"
                        transition={{ type: 'spring', stiffness: 520, damping: 42, mass: 0.8 }}
                        className="absolute inset-0 rounded-lg bg-white dark:bg-[#222B28] shadow-xs"
                      />
                    )}
                    <Icon
                      className={`relative z-10 w-3.5 h-3.5 ${
                        selected ? 'text-[#4C7E6D] dark:text-[#62B89A]' : ''
                      }`}
                    />
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <p className="text-xs text-[#52605A] dark:text-[#9EB0A8] inline-flex items-center gap-1.5">
              <ActiveVisIcon className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A] shrink-0" />
              <span>{activeVis.desc}</span>
            </p>
          </div>

          {visibility === 'friends' && (
            <div className="rounded-xl bg-[#F6F8F7] dark:bg-[#141A18] border site-hairline px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[#52605A] dark:text-[#9EB0A8]">
                Hiện có{' '}
                <strong className="font-mono-nums text-[#18221E] dark:text-[#EEF3F0]">
                  {closeFriendIds.length}
                </strong>{' '}
                người trong danh sách Bạn thân của bạn.
              </span>
              <button
                type="button"
                onClick={() => setCloseFriendsModalOpen(true)}
                className="px-3 py-1.5 min-h-[34px] rounded-lg border site-hairline bg-white dark:bg-[#19201E] text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:bg-[#EAF2EE] dark:hover:bg-[#1D2C27] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Users className="w-3.5 h-3.5" />
                <span>Chọn Bạn thân</span>
              </button>
            </div>
          )}
        </div>

        {/* Date Picker & Writing Context Snapshot */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <label
                htmlFor="diary-date"
                className="inline-flex items-center gap-2 text-xs font-medium text-[#52605A] dark:text-[#9EB0A8]"
              >
                <Calendar className="w-4 h-4 text-[#6E7D76] dark:text-[#9EB0A8]" />
                <span>Ngày viết:</span>
              </label>
              <input
                id="diary-date"
                type="date"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                className="px-3.5 py-2 min-h-[40px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm font-mono-nums text-[#18221E] dark:text-[#EEF3F0] focus:outline-none focus:border-[#4C7E6D]"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                const now = new Date();
                const hour = now.getHours();
                const periodLabel =
                  hour >= 5 && hour < 9
                    ? 'Sáng sớm'
                    : hour >= 9 && hour < 12
                      ? 'Buổi sáng'
                      : hour >= 12 && hour < 14
                        ? 'Buổi trưa'
                        : hour >= 14 && hour < 18
                          ? 'Buổi chiều'
                          : hour >= 18 && hour < 22
                            ? 'Buổi tối'
                            : 'Đêm muộn';
                const timeStr = `${String(hour).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
                const parts: string[] = [`${periodLabel} (${timeStr})`];

                const cachedWeather = getCachedWeatherForecast(getSavedWeatherPreference());
                if (cachedWeather?.weather) {
                  const w = cachedWeather.weather;
                  parts.push(
                    `${w.location.name}: ${Math.round(w.current.temperature)}°C, ${w.current.conditionLabel.toLowerCase()}`
                  );
                }

                if (isPlaying && currentTrack) {
                  parts.push(
                    `Đang nghe: ${currentTrack.title}${currentTrack.artist ? ` – ${currentTrack.artist}` : ''}`
                  );
                }
                if (ambientIsPlaying && currentAmbientTrack) {
                  parts.push(`Âm thanh nền: ${currentAmbientTrack.title}`);
                }

                const snapshotLine = `🌿 ${parts.join(' · ')}`;
                const nextContent = !content.trim()
                  ? `${snapshotLine}\n\n`
                  : `${content.replace(/\s+$/, '')}\n\n${snapshotLine}\n\n`;
                setContent(nextContent);
                showToast('Đã chèn bối cảnh hiện tại vào trang viết.', 'info');
                requestAnimationFrame(() => {
                  const el = contentTextareaRef.current;
                  if (el) {
                    el.focus();
                    const len = nextContent.length;
                    el.setSelectionRange(len, len);
                  }
                });
              }}
              className="px-3.5 py-2 min-h-[38px] rounded-xl border site-hairline bg-[#F6F8F7] dark:bg-[#141A18] hover:border-[#4C7E6D] dark:hover:border-[#62B89A] text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-1.5 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
              <span>Chèn bối cảnh hôm nay</span>
            </button>
          </div>

          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            placeholder="Tiêu đề cho ngày hôm nay..."
            aria-label="Tiêu đề nhật ký"
            className="w-full font-serif-display text-2xl sm:text-3xl font-medium bg-transparent border-0 border-b border-transparent focus:border-[#DCE4DF] dark:focus:border-[#2B3632] pb-2 text-[#18221E] dark:text-[#EEF3F0] placeholder:text-[#86948E] focus:outline-none"
          />

          <AnimatePresence initial={false}>
            {!editEntryId && !content.trim() && showPrompts && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden"
              >
                <div className="rounded-xl bg-[#F6F8F7] dark:bg-[#141A18] border site-hairline p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-[#52605A] dark:text-[#9EB0A8]">
                      Gợi mở nhẹ để bắt đầu viết
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowPrompts(false)}
                      className="text-[11px] text-[#6E7D76] dark:text-[#9EB0A8] hover:underline"
                    >
                      Ẩn gợi ý
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {DIARY_WRITING_PROMPTS.map((prompt) => (
                      <button
                        key={prompt.title}
                        type="button"
                        onClick={() => {
                          if (!title.trim()) setTitle(prompt.title);
                          setContent(prompt.starter);
                          requestAnimationFrame(() => {
                            const el = contentTextareaRef.current;
                            if (el) {
                              el.focus();
                              const len = prompt.starter.length;
                              el.setSelectionRange(len, len);
                            }
                          });
                        }}
                        className="px-3 py-1.5 min-h-[34px] rounded-lg bg-white dark:bg-[#19201E] border site-hairline text-xs text-[#18221E] dark:text-[#EEF3F0] hover:border-[#4C7E6D] dark:hover:border-[#62B89A] transition-colors text-left"
                      >
                        {prompt.title}
                      </button>
                    ))}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <textarea
            ref={contentTextareaRef}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={12}
            placeholder="Viết những điều bạn muốn ghi lại hôm nay..."
            aria-label="Nội dung nhật ký"
            className="w-full resize-y min-h-[260px] bg-transparent reading-prose text-[#18221E] dark:text-[#EEF3F0] placeholder:text-[#86948E] focus:outline-none"
          />
        </div>

        {/* Image Gallery Preview */}
        {images.length > 0 && (
          <div className="pt-4 border-t site-hairline">
            <p className="text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] mb-3">
              Hình ảnh đính kèm ({images.length})
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {images.map((img) => (
                <div
                  key={img.id}
                  className="relative group aspect-4/3 rounded-2xl overflow-hidden border site-hairline"
                >
                  <ProtectedImage
                    mediaId={img.id}
                    alt={img.originalName}
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setImages((prev) => prev.filter((item) => item.id !== img.id))}
                    className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                    aria-label="Gỡ hình ảnh"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Attachments & Save Actions */}
        <div className="pt-5 border-t site-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              multiple
              onChange={handleImageUpload}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploadingImage}
              onClick={() => fileInputRef.current?.click()}
              className="flex-1 sm:flex-initial justify-center px-4 py-2.5 min-h-[44px] rounded-xl border site-hairline hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] text-sm font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-2 transition-colors whitespace-nowrap disabled:opacity-60"
            >
              <ImagePlus className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A]" />
              <span>{uploadingImage ? 'Đang tải ảnh...' : 'Thêm hình ảnh'}</span>
            </button>

            {editEntryId && (
              <button
                type="button"
                onClick={handleDeleteCurrent}
                className="px-4 py-2.5 min-h-[44px] rounded-xl border border-[#ECCAC7] dark:border-[#543130] text-sm font-medium text-[#B55654] dark:text-[#E58E87] hover:bg-[#FDF5F4] dark:hover:bg-[#332020] inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-4 h-4" />
                <span>Xóa bài</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto">
            <span className="hidden lg:inline text-[11px] font-mono-nums text-[#6E7D76] dark:text-[#9EB0A8]">
              Ctrl+S lưu nhanh
            </span>
            <button
              type="submit"
              disabled={saving}
              className="w-full sm:w-auto justify-center px-6 py-2.5 min-h-[46px] rounded-xl site-btn-primary text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>
                {saving
                  ? 'Đang lưu...'
                  : editEntryId
                    ? 'Cập nhật bài viết'
                    : visibility === 'public'
                      ? 'Đăng bài công khai'
                      : visibility === 'friends'
                        ? 'Chia sẻ với Bạn thân'
                        : visibility === 'draft'
                          ? 'Lưu bản nháp'
                          : 'Lưu nhật ký riêng tư'}
              </span>
            </button>
          </div>
        </div>
      </form>

      {/* Right Column: Mood Picker, Tags & Quick Switch */}
      <AnimatePresence initial={false}>
      {!zenMode && (
      <motion.aside
        key="diary-sidebar"
        initial={{ opacity: 0, x: 10 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: 10, transition: { duration: 0.12 } }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        className="lg:col-span-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 gap-5 sm:gap-6"
      >
        {/* Multi-select Mood Selector */}
        <section className="site-paper-sheet rounded-2xl border p-5 sm:p-6">
          <h2 className="font-serif-display text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0]">
            Cảm xúc hiện tại
          </h2>
          <p className="mt-1 text-xs text-[#52605A] dark:text-[#9EB0A8]">
            Có thể chọn tối đa 4 cảm xúc.
          </p>

          <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-2 gap-2">
            {MOOD_LIST.map((m) => {
              const selected = moods.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => toggleMood(m.id)}
                  style={
                    selected
                      ? {
                          borderColor: m.dotColor,
                          backgroundColor: `color-mix(in srgb, ${m.dotColor} 14%, var(--bg-surface))`,
                        }
                      : undefined
                  }
                  className={`px-3 py-2.5 min-h-[42px] rounded-xl border text-left text-xs font-medium flex items-center gap-2 transition-[transform,background-color,border-color] duration-150 active:scale-[0.97] ${
                    selected
                      ? 'text-[#18221E] dark:text-[#EEF3F0] shadow-xs'
                      : 'bg-[#F6F8F7] dark:bg-[#111615] site-hairline text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]'
                  }`}
                >
                  <span className="text-base leading-none shrink-0" aria-hidden="true">
                    {m.emoji}
                  </span>
                  <span className="truncate flex-1">{m.label}</span>
                  {selected ? (
                    <Check
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: m.dotColor }}
                    />
                  ) : (
                    <span
                      className="w-2 h-2 rounded-full shrink-0 opacity-70"
                      style={{ backgroundColor: m.dotColor }}
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* Tags */}
        <section className="site-paper-sheet rounded-2xl border p-5 sm:p-6">
          <h2 className="font-serif-display text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0]">
            Chủ đề & thẻ phân loại
          </h2>

          <div className="mt-3 flex gap-2">
            <input
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addTag(tagInput);
                }
              }}
              maxLength={32}
              placeholder="Thêm thẻ mới..."
              className="flex-1 min-w-0 px-3.5 py-2 min-h-[42px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm text-[#18221E] dark:text-[#EEF3F0] placeholder:text-[#7E8D86] focus:outline-none focus:border-[#4C7E6D]"
            />
            <button
              type="button"
              onClick={() => addTag(tagInput)}
              className="px-3.5 min-h-[42px] rounded-xl bg-[#EBF0ED] dark:bg-[#222B28] text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#DDE6E1] dark:hover:bg-[#2B3632] transition-colors shrink-0"
              aria-label="Thêm thẻ"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {tags.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setTags((prev) => prev.filter((t) => t !== tag))}
                  className="px-2.5 py-1.5 rounded-lg bg-[#EAF2EE] dark:bg-[#1D2C27] text-xs font-medium text-[#4C7E6D] dark:text-[#73C7A9] inline-flex items-center gap-1.5 hover:bg-[#DCEADF] dark:hover:bg-[#253B33] transition-colors"
                >
                  <span>#{tag}</span>
                  <X className="w-3 h-3" />
                </button>
              ))}
            </div>
          )}

          <div className="mt-4 pt-3 border-t site-hairline">
            <p className="text-[11px] text-[#52605A] dark:text-[#9EB0A8] mb-2">Gợi ý nhanh:</p>
            <div className="flex flex-wrap gap-1.5">
              {SUGGESTED_TAGS.filter((t) => !tags.includes(t)).map((sug) => (
                <button
                  key={sug}
                  type="button"
                  onClick={() => addTag(sug)}
                  className="px-2.5 py-1 rounded-lg border site-hairline text-xs text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors"
                >
                  + {sug}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Quick Edit Recent Entries */}
        {recentList.length > 0 && (
          <section className="site-paper-sheet rounded-2xl border p-5 sm:p-6 md:col-span-2 lg:col-span-1">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-serif-display text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                Mở nhanh gần đây
              </h2>
              <button
                type="button"
                onClick={() => navigate('memories')}
                className="text-xs text-[#4C7E6D] dark:text-[#62B89A] hover:underline"
              >
                Xem hết
              </button>
            </div>
            <ul className="divide-y site-hairline">
              {recentList.map((item) => (
                <li key={item.id} className="py-2.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setEditEntryId(item.id)}
                    className={`text-left min-w-0 flex-1 text-xs font-medium truncate hover:underline ${
                      editEntryId === item.id
                        ? 'text-[#4C7E6D] dark:text-[#62B89A]'
                        : 'text-[#18221E] dark:text-[#EEF3F0]'
                    }`}
                  >
                    {item.title}
                  </button>
                  <span className="text-[11px] font-mono-nums text-[#52605A] dark:text-[#9EB0A8] shrink-0">
                    {item.visibility === 'public'
                      ? 'Công khai'
                      : item.visibility === 'friends'
                        ? 'Bạn thân'
                        : item.visibility === 'draft'
                          ? 'Nháp'
                          : 'Riêng tư'}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </motion.aside>
      )}
      </AnimatePresence>

      <CloseFriendsManagerModal
        open={closeFriendsModalOpen}
        onClose={() => setCloseFriendsModalOpen(false)}
        onSaved={(ids) => setCloseFriendIds(ids)}
      />
    </div>
  );
}
