import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  HelpCircle,
  ImagePlus,
  Lock,
  MessageSquare,
  Plus,
  Search,
  Send,
  SmilePlus,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { getFriendlyFirebaseErrorMessage } from '../lib/firebase';
import {
  answerProfileQuestion,
  createMoment24h,
  deleteMoment24h,
  deleteProfileQuestion,
  fetchActiveMoments24h,
  fetchActiveNotesFeed,
  fetchMyCloseFriendIds,
  fetchProfileQuestions,
  fetchPublicProfilesDirectory,
  saveMyCloseFriendIds,
  saveMyNote24h,
  sendProfileQuestion,
} from '../lib/firebaseService';
import {
  MOOD_LIST,
  MOOD_MAP,
  REACTION_OPTIONS,
  isNoteWithin24h,
  type CommunityPost,
  type Moment24h,
  type MoodId,
  type ProfileQuestion,
  type ProfileShowcase,
  type PublicMemberSummary,
  type ReactionId,
} from '../shared/moods';
import { PublicMediaImage, UserAvatar } from './AuthMedia';

function formatRelativeHours(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Vừa xong';
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 1) return 'Vừa xong';
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} giờ trước`;
  return 'Hơn 1 ngày';
}

// ==================== 1. 24H NOTES & MOMENTS STRIP ====================

interface NotesAndMomentsStripProps {
  hasCustomBg?: boolean;
  refreshSignal?: number;
}

export function NotesAndMomentsStrip({
  hasCustomBg = false,
  refreshSignal = 0,
}: NotesAndMomentsStripProps) {
  const { user, navigate, openAuthModal, openMessages, showToast, confirmAction } = useApp();

  const [notesFeed, setNotesFeed] = useState<
    { showcase: ProfileShowcase; author: PublicMemberSummary }[]
  >([]);
  const [moments, setMoments] = useState<Moment24h[]>([]);
  const [loading, setLoading] = useState(true);

  // Note Editor Modal
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteMood, setNoteMood] = useState<MoodId | null>(null);
  const [savingNote, setSavingNote] = useState(false);

  // Selected Other User Note Preview
  const [viewingNote, setViewingNote] = useState<{
    showcase: ProfileShowcase;
    author: PublicMemberSummary;
  } | null>(null);

  // Create Moment Modal
  const [createMomentOpen, setCreateMomentOpen] = useState(false);
  const [momentFile, setMomentFile] = useState<File | null>(null);
  const [momentPreviewUrl, setMomentPreviewUrl] = useState<string | null>(null);
  const [momentCaption, setMomentCaption] = useState('');
  const [momentMood, setMomentMood] = useState<MoodId | null>(null);
  const [creatingMoment, setCreatingMoment] = useState(false);
  const momentFileInputRef = useRef<HTMLInputElement | null>(null);

  // Moment Story Viewer Modal
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  const loadStrip = useCallback(async () => {
    try {
      const [notesRes, momentsRes] = await Promise.all([
        fetchActiveNotesFeed(30),
        fetchActiveMoments24h(60),
      ]);
      setNotesFeed(notesRes);
      setMoments(momentsRes);
    } catch {
      // Best-effort strip loading; main feed remains usable
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStrip();
  }, [loadStrip, refreshSignal, user?.id]);

  useEffect(() => {
    return () => {
      if (momentPreviewUrl) {
        URL.revokeObjectURL(momentPreviewUrl);
      }
    };
  }, [momentPreviewUrl]);

  const anyModalOpen = Boolean(
    noteModalOpen || viewingNote || createMomentOpen || viewerIndex !== null
  );
  useBodyScrollLock(anyModalOpen);

  useEffect(() => {
    if (!anyModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (viewerIndex !== null) setViewerIndex(null);
        else if (viewingNote) setViewingNote(null);
        else if (createMomentOpen) setCreateMomentOpen(false);
        else if (noteModalOpen) setNoteModalOpen(false);
      } else if (viewerIndex !== null) {
        if (e.key === 'ArrowRight') {
          setViewerIndex((idx) => (idx === null || idx >= moments.length - 1 ? null : idx + 1));
        } else if (e.key === 'ArrowLeft') {
          setViewerIndex((idx) => (idx === null || idx <= 0 ? 0 : idx - 1));
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [anyModalOpen, createMomentOpen, moments.length, noteModalOpen, viewerIndex, viewingNote]);

  // Auto-advance moment viewer every 6s
  useEffect(() => {
    if (viewerIndex === null) return;
    const timer = window.setTimeout(() => {
      setViewerIndex((idx) => (idx === null || idx >= moments.length - 1 ? null : idx + 1));
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [moments.length, viewerIndex]);

  const myActiveNote = useMemo(
    () => (user ? notesFeed.find((n) => n.showcase.uid === user.id)?.showcase ?? null : null),
    [notesFeed, user]
  );

  const otherNotes = useMemo(
    () => (user ? notesFeed.filter((n) => n.showcase.uid !== user.id) : notesFeed),
    [notesFeed, user]
  );

  const openNoteEditor = () => {
    if (!user) {
      openAuthModal('Đăng nhập để đăng ghi chú 24h lên cộng đồng.');
      return;
    }
    setNoteDraft(myActiveNote && isNoteWithin24h(myActiveNote.noteUpdatedAt) ? myActiveNote.noteText : '');
    setNoteMood(myActiveNote?.noteMood ?? null);
    setNoteModalOpen(true);
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingNote(true);
    try {
      await saveMyNote24h(user, noteDraft, noteMood);
      setNoteModalOpen(false);
      await loadStrip();
      showToast(
        noteDraft.trim() ? 'Đã đăng ghi chú 24h của bạn.' : 'Đã gỡ ghi chú 24h.',
        'success'
      );
    } catch (err) {
      showToast(getFriendlyFirebaseErrorMessage(err, 'Không thể lưu ghi chú 24h.'), 'error');
    } finally {
      setSavingNote(false);
    }
  };

  const handleClearNote = async () => {
    if (!user) return;
    setSavingNote(true);
    try {
      await saveMyNote24h(user, '', null);
      setNoteDraft('');
      setNoteMood(null);
      setNoteModalOpen(false);
      await loadStrip();
      showToast('Đã gỡ ghi chú 24h.', 'info');
    } catch (err) {
      showToast(getFriendlyFirebaseErrorMessage(err, 'Không thể gỡ ghi chú.'), 'error');
    } finally {
      setSavingNote(false);
    }
  };

  const handleSelectMomentFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (momentPreviewUrl) URL.revokeObjectURL(momentPreviewUrl);
    setMomentFile(file);
    setMomentPreviewUrl(URL.createObjectURL(file));
  };

  const handleCreateMoment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!momentFile) {
      showToast('Hãy chọn một bức ảnh cho khoảnh khắc 24h.', 'error');
      return;
    }
    setCreatingMoment(true);
    try {
      await createMoment24h(user, {
        file: momentFile,
        caption: momentCaption,
        mood: momentMood,
      });
      setCreateMomentOpen(false);
      setMomentFile(null);
      if (momentPreviewUrl) URL.revokeObjectURL(momentPreviewUrl);
      setMomentPreviewUrl(null);
      setMomentCaption('');
      setMomentMood(null);
      await loadStrip();
      showToast('Đã chia sẻ khoảnh khắc 24h.', 'success');
    } catch (err) {
      showToast(getFriendlyFirebaseErrorMessage(err, 'Không thể đăng khoảnh khắc 24h.'), 'error');
    } finally {
      setCreatingMoment(false);
    }
  };

  const handleDeleteCurrentMoment = (moment: Moment24h) => {
    confirmAction({
      title: 'Gỡ khoảnh khắc này?',
      description: 'Khoảnh khắc 24h này sẽ biến mất khỏi bảng cộng đồng.',
      confirmLabel: 'Gỡ bỏ',
      dangerous: true,
      onConfirm: async () => {
        await deleteMoment24h(moment);
        setViewerIndex(null);
        await loadStrip();
        showToast('Đã gỡ khoảnh khắc 24h.', 'info');
      },
    });
  };

  const activeMoment = viewerIndex !== null ? moments[viewerIndex] ?? null : null;

  return (
    <>
      <section
        className={`${
          hasCustomBg ? 'site-paper-sheet rounded-2xl border p-4 sm:p-5' : 'pb-6 border-b site-hairline'
        } space-y-3.5`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-baseline gap-2.5">
            <h2 className="font-serif-display text-base sm:text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0]">
              Ghi chú &amp; Khoảnh khắc 24h
            </h2>
            <span className="text-[11px] font-mono-nums text-[#6E7D76] dark:text-[#9EB0A8]">
              {moments.length > 0 || notesFeed.length > 0
                ? `${notesFeed.length} ghi chú · ${moments.length} khoảnh khắc`
                : 'Tự ẩn sau 24 giờ'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openNoteEditor}
              className="px-3 py-1.5 min-h-[36px] rounded-xl border site-hairline text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
              <span>{myActiveNote ? 'Sửa ghi chú' : 'Đăng ghi chú 24h'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (!user) {
                  openAuthModal('Đăng nhập để chia sẻ khoảnh khắc ảnh 24h.');
                  return;
                }
                setCreateMomentOpen(true);
              }}
              className="px-3 py-1.5 min-h-[36px] rounded-xl border site-hairline text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:bg-[#EAF2EE] dark:hover:bg-[#1D2C27] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Khoảnh khắc</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center gap-4 overflow-x-auto no-scrollbar py-1">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="w-20 h-24 rounded-2xl bg-[#EBF0ED] dark:bg-[#222B28] animate-pulse shrink-0" />
            ))}
          </div>
        ) : (
          <div className="flex items-end gap-4 overflow-x-auto no-scrollbar pt-3 pb-1 -mx-1 px-1">
            {/* Own Note Trigger Slot */}
            <button
              type="button"
              onClick={openNoteEditor}
              className="flex flex-col items-center gap-1.5 shrink-0 w-[84px] group text-center"
            >
              <div className="relative pt-4">
                <div className="absolute -top-0.5 left-1/2 -translate-x-1/2 z-10 max-w-[96px] px-2 py-1 rounded-xl bg-white dark:bg-[#222B28] border site-hairline shadow-xs text-[10px] leading-tight text-[#18221E] dark:text-[#EEF3F0] truncate">
                  {myActiveNote ? (
                    <>
                      {myActiveNote.noteMood && MOOD_MAP[myActiveNote.noteMood]?.emoji}{' '}
                      {myActiveNote.noteText}
                    </>
                  ) : (
                    <span className="text-[#6E7D76] dark:text-[#9EB0A8]">Ghi chú...</span>
                  )}
                </div>
                <div className="relative">
                  <UserAvatar
                    avatarId={user?.avatarId}
                    name={user?.displayName || 'Bạn'}
                    sizeClass="w-14 h-14"
                    thumb
                  />
                  <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#4C7E6D] dark:bg-[#62B89A] text-white dark:text-[#0F1513] flex items-center justify-center border-2 border-white dark:border-[#19201E]">
                    <Plus className="w-3 h-3" />
                  </span>
                </div>
              </div>
              <span className="text-[11px] font-medium text-[#52605A] dark:text-[#9EB0A8] truncate w-full group-hover:text-[#18221E] dark:group-hover:text-[#EEF3F0]">
                {user ? 'Ghi chú của bạn' : 'Đăng nhập'}
              </span>
            </button>

            {/* Active 24h Photo Moments */}
            {moments.map((m, idx) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setViewerIndex(idx)}
                className="flex flex-col items-center gap-1.5 shrink-0 w-[84px] group text-center pt-4"
              >
                <div className="relative rounded-full p-[2.5px] bg-gradient-to-tr from-[#4C7E6D] via-[#83B5A4] to-[#C9685D]">
                  <div className="rounded-full p-[2px] bg-white dark:bg-[#19201E]">
                    <div className="w-14 h-14 rounded-full overflow-hidden">
                      <PublicMediaImage
                        mediaId={m.mediaId}
                        alt={m.caption || m.authorName}
                        thumb
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    </div>
                  </div>
                  <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full overflow-hidden border-2 border-white dark:border-[#19201E]">
                    <UserAvatar
                      avatarId={m.authorAvatarId}
                      name={m.authorName}
                      sizeClass="w-full h-full"
                      thumb
                    />
                  </span>
                </div>
                <span className="text-[11px] font-medium text-[#18221E] dark:text-[#EEF3F0] truncate w-full">
                  {m.authorId === user?.id ? 'Khoảnh khắc của bạn' : m.authorName}
                </span>
              </button>
            ))}

            {/* Other Active 24h Notes */}
            {otherNotes.map((item) => (
              <button
                key={item.showcase.uid}
                type="button"
                onClick={() => setViewingNote(item)}
                className="flex flex-col items-center gap-1.5 shrink-0 w-[88px] group text-center"
              >
                <div className="relative pt-4">
                  <div className="absolute -top-0.5 left-1/2 -translate-x-1/2 z-10 max-w-[100px] px-2.5 py-1 rounded-xl bg-white dark:bg-[#222B28] border site-hairline shadow-xs text-[10px] leading-tight text-[#18221E] dark:text-[#EEF3F0] truncate">
                    {item.showcase.noteMood && MOOD_MAP[item.showcase.noteMood]?.emoji}{' '}
                    {item.showcase.noteText}
                  </div>
                  <UserAvatar
                    avatarId={item.author.avatarId}
                    name={item.author.displayName}
                    sizeClass="w-14 h-14"
                    thumb
                  />
                </div>
                <span className="text-[11px] font-medium text-[#52605A] dark:text-[#9EB0A8] truncate w-full group-hover:text-[#18221E] dark:group-hover:text-[#EEF3F0]">
                  {item.author.displayName}
                </span>
              </button>
            ))}

            {moments.length === 0 && otherNotes.length === 0 && (
              <div className="text-xs text-[#6E7D76] dark:text-[#9EB0A8] py-4 pl-2">
                Chưa có khoảnh khắc hay ghi chú nào khác trong 24h qua — hãy là người mở đầu nhẹ nhàng hôm nay.
              </div>
            )}
          </div>
        )}
      </section>

      {/* Edit Own 24h Note Modal */}
      <AnimatePresence>
        {noteModalOpen && (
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
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleSaveNote}
              className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#19201E] border site-hairline p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-6 space-y-4 shadow-xl shadow-black/15"
            >
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  Ghi chú 24h trên avatar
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
                Chia sẻ một câu nghĩ nhanh tối đa 60 ký tự. Ghi chú tự ẩn sau 24 giờ.
              </p>

              <div>
                <input
                  type="text"
                  maxLength={60}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder="Ví dụ: Đang nghe mưa và nhâm nhi trà nóng..."
                  className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm text-[#18221E] dark:text-[#EEF3F0] focus:outline-none focus:border-[#4C7E6D]"
                />
                <p className="mt-1 text-right text-[11px] font-mono-nums text-[#6E7D76] dark:text-[#9EB0A8]">
                  {noteDraft.trim().length}/60
                </p>
              </div>

              <div>
                <p className="text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] mb-2">
                  Cảm xúc đi kèm (không bắt buộc)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {MOOD_LIST.slice(0, 8).map((m) => {
                    const selected = noteMood === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setNoteMood(selected ? null : m.id)}
                        className={`px-2.5 py-1.5 min-h-[34px] rounded-lg border text-xs inline-flex items-center gap-1 transition-colors ${
                          selected
                            ? 'border-[#4C7E6D] bg-[#EAF2EE] dark:bg-[#1D2C27] text-[#18221E] dark:text-[#EEF3F0] font-medium'
                            : 'site-hairline text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]'
                        }`}
                      >
                        <span>{m.emoji}</span>
                        <span>{m.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t site-hairline">
                {myActiveNote ? (
                  <button
                    type="button"
                    disabled={savingNote}
                    onClick={handleClearNote}
                    className="px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-medium text-[#B55654] dark:text-[#E58E87] hover:bg-[#FDF5F4] dark:hover:bg-[#332020]"
                  >
                    Gỡ ghi chú
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setNoteModalOpen(false)}
                    className="px-4 py-2 min-h-[40px] rounded-xl text-xs font-medium text-[#52605A] dark:text-[#9EB0A8]"
                  >
                    Đóng
                  </button>
                  <button
                    type="submit"
                    disabled={savingNote || !noteDraft.trim()}
                    className="px-4 py-2 min-h-[40px] rounded-xl site-btn-primary text-xs font-medium disabled:opacity-50"
                  >
                    {savingNote ? 'Đang lưu...' : 'Đăng ghi chú'}
                  </button>
                </div>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Other Member's 24h Note Preview Modal */}
      <AnimatePresence>
        {viewingNote && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs p-0 sm:p-4"
            onClick={() => setViewingNote(null)}
          >
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.985 }}
              transition={{ duration: 0.16 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#19201E] border site-hairline p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-6 space-y-4 shadow-xl shadow-black/15"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <UserAvatar
                    avatarId={viewingNote.author.avatarId}
                    name={viewingNote.author.displayName}
                    sizeClass="w-11 h-11"
                    thumb
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#18221E] dark:text-[#EEF3F0] truncate">
                      {viewingNote.author.displayName}
                    </p>
                    <p className="text-[11px] text-[#6E7D76] dark:text-[#9EB0A8]">
                      {viewingNote.showcase.noteUpdatedAt
                        ? formatRelativeHours(viewingNote.showcase.noteUpdatedAt)
                        : 'Ghi chú 24h'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingNote(null)}
                  className="w-9 h-9 flex items-center justify-center rounded-xl text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline p-4 text-sm text-[#18221E] dark:text-[#EEF3F0]">
                {viewingNote.showcase.noteMood && MOOD_MAP[viewingNote.showcase.noteMood] && (
                  <p className="text-xs text-[#4C7E6D] dark:text-[#62B89A] mb-1">
                    {MOOD_MAP[viewingNote.showcase.noteMood].emoji}{' '}
                    {MOOD_MAP[viewingNote.showcase.noteMood].label}
                  </p>
                )}
                <p className="leading-relaxed">“{viewingNote.showcase.noteText}”</p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const author = viewingNote.author;
                    setViewingNote(null);
                    navigate('profile', { profileUserId: author.id });
                  }}
                  className="flex-1 px-3.5 py-2.5 min-h-[40px] rounded-xl border site-hairline text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
                >
                  Xem trang cá nhân
                </button>
                {viewingNote.author.id !== user?.id && (
                  <button
                    type="button"
                    onClick={() => {
                      const author = viewingNote.author;
                      setViewingNote(null);
                      openMessages({
                        id: author.id,
                        displayName: author.displayName,
                        avatarId: author.avatarId,
                      });
                    }}
                    className="flex-1 px-3.5 py-2.5 min-h-[40px] rounded-xl site-btn-primary text-xs font-medium inline-flex items-center justify-center gap-1.5"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Nhắn tin</span>
                  </button>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Create 24h Moment Modal */}
      <AnimatePresence>
        {createMomentOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs p-0 sm:p-4"
            onClick={() => setCreateMomentOpen(false)}
          >
            <motion.form
              initial={{ opacity: 0, y: 12, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.985 }}
              transition={{ duration: 0.18 }}
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleCreateMoment}
              className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#19201E] border site-hairline p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-6 space-y-4 shadow-xl shadow-black/15"
            >
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  Chia sẻ khoảnh khắc 24h
                </h3>
                <button
                  type="button"
                  onClick={() => setCreateMomentOpen(false)}
                  className="w-9 h-9 flex items-center justify-center rounded-xl text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <input
                ref={momentFileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={handleSelectMomentFile}
                className="hidden"
              />

              {momentPreviewUrl ? (
                <div className="relative rounded-2xl overflow-hidden border site-hairline aspect-4/3 bg-[#111615]">
                  <img
                    src={momentPreviewUrl}
                    alt="Xem trước khoảnh khắc"
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => momentFileInputRef.current?.click()}
                    className="absolute bottom-3 right-3 px-3 py-1.5 rounded-xl bg-black/65 text-white text-xs font-medium hover:bg-black/80"
                  >
                    Đổi ảnh khác
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => momentFileInputRef.current?.click()}
                  className="w-full aspect-4/3 rounded-2xl border-2 border-dashed site-hairline hover:border-[#4C7E6D] flex flex-col items-center justify-center gap-2 text-[#52605A] dark:text-[#9EB0A8] transition-colors"
                >
                  <ImagePlus className="w-8 h-8 text-[#4C7E6D] dark:text-[#62B89A]" />
                  <span className="text-xs font-medium">Chọn ảnh cho khoảnh khắc hôm nay</span>
                  <span className="text-[11px] opacity-75">Tự động ẩn sau 24 giờ</span>
                </button>
              )}

              <div>
                <input
                  type="text"
                  maxLength={180}
                  value={momentCaption}
                  onChange={(e) => setMomentCaption(e.target.value)}
                  placeholder="Viết vài chữ cho bức ảnh này (không bắt buộc)..."
                  className="w-full px-3.5 py-2.5 min-h-[42px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm text-[#18221E] dark:text-[#EEF3F0]"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {MOOD_LIST.slice(0, 8).map((m) => {
                  const selected = momentMood === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setMomentMood(selected ? null : m.id)}
                      className={`px-2.5 py-1.5 min-h-[34px] rounded-lg border text-xs inline-flex items-center gap-1 transition-colors ${
                        selected
                          ? 'border-[#4C7E6D] bg-[#EAF2EE] dark:bg-[#1D2C27] text-[#18221E] dark:text-[#EEF3F0] font-medium'
                          : 'site-hairline text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]'
                      }`}
                    >
                      <span>{m.emoji}</span>
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t site-hairline">
                <button
                  type="button"
                  onClick={() => setCreateMomentOpen(false)}
                  className="px-4 py-2 min-h-[40px] rounded-xl text-xs font-medium text-[#52605A] dark:text-[#9EB0A8]"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={creatingMoment || !momentFile}
                  className="px-5 py-2 min-h-[40px] rounded-xl site-btn-primary text-xs font-medium disabled:opacity-50"
                >
                  {creatingMoment ? 'Đang đăng...' : 'Đăng khoảnh khắc'}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Fullscreen Moment Story Viewer Modal */}
      <AnimatePresence>
        {activeMoment && viewerIndex !== null && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-2 sm:p-6"
            onClick={() => setViewerIndex(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-md h-[86dvh] max-h-[760px] rounded-2xl overflow-hidden bg-[#111615] border border-white/10 shadow-2xl flex flex-col"
            >
              {/* Story Progress Bars */}
              <div className="absolute top-3 left-3 right-3 z-20 flex gap-1">
                {moments.map((item, idx) => (
                  <div
                    key={item.id}
                    className="flex-1 h-1 rounded-full bg-white/25 overflow-hidden"
                  >
                    <div
                      className={`h-full bg-white transition-[width,opacity] duration-300 ${
                        idx < viewerIndex ? 'w-full' : idx === viewerIndex ? 'w-full opacity-90' : 'w-0'
                      }`}
                    />
                  </div>
                ))}
              </div>

              {/* Header */}
              <div className="absolute top-6 left-3 right-3 z-20 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    const authorId = activeMoment.authorId;
                    setViewerIndex(null);
                    navigate('profile', { profileUserId: authorId });
                  }}
                  className="flex items-center gap-2.5 min-w-0 text-left"
                >
                  <UserAvatar
                    avatarId={activeMoment.authorAvatarId}
                    name={activeMoment.authorName}
                    sizeClass="w-9 h-9"
                    thumb
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate drop-shadow-sm">
                      {activeMoment.authorName}
                    </p>
                    <p className="text-[11px] text-white/75">
                      {formatRelativeHours(activeMoment.createdAt)}
                      {activeMoment.mood && MOOD_MAP[activeMoment.mood]
                        ? ` · ${MOOD_MAP[activeMoment.mood].emoji} ${MOOD_MAP[activeMoment.mood].label}`
                        : ''}
                    </p>
                  </div>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  {(user?.id === activeMoment.authorId || user?.role === 'admin') && (
                    <button
                      type="button"
                      onClick={() => handleDeleteCurrentMoment(activeMoment)}
                      className="w-9 h-9 rounded-full bg-black/45 text-white hover:bg-[#B55654] flex items-center justify-center transition-colors"
                      aria-label="Xóa khoảnh khắc"
                      title="Xóa khoảnh khắc"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setViewerIndex(null)}
                    className="w-9 h-9 rounded-full bg-black/45 text-white hover:bg-black/70 flex items-center justify-center transition-colors"
                    aria-label="Đóng"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Media Frame */}
              <div className="relative flex-1 bg-black flex items-center justify-center overflow-hidden">
                <PublicMediaImage
                  mediaId={activeMoment.mediaId}
                  alt={activeMoment.caption || activeMoment.authorName}
                  className="w-full h-full object-contain"
                />

                {/* Tap Zones */}
                {viewerIndex > 0 && (
                  <button
                    type="button"
                    onClick={() => setViewerIndex((i) => (i !== null && i > 0 ? i - 1 : 0))}
                    className="absolute left-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/40 text-white hover:bg-black/65 flex items-center justify-center"
                    aria-label="Khoảnh khắc trước"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                )}
                {viewerIndex < moments.length - 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setViewerIndex((i) => (i !== null && i < moments.length - 1 ? i + 1 : null))
                    }
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/40 text-white hover:bg-black/65 flex items-center justify-center"
                    aria-label="Khoảnh khắc tiếp"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                )}

                {/* Bottom Scrim + Caption + Reply */}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent pt-12 pb-5 px-4 space-y-3">
                  {activeMoment.caption && (
                    <p className="text-sm text-white leading-relaxed">{activeMoment.caption}</p>
                  )}
                  {activeMoment.authorId !== user?.id && (
                    <button
                      type="button"
                      onClick={() => {
                        const author = activeMoment;
                        setViewerIndex(null);
                        openMessages({
                          id: author.authorId,
                          displayName: author.authorName,
                          avatarId: author.authorAvatarId,
                        });
                      }}
                      className="w-full py-2.5 min-h-[40px] rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 backdrop-blur-xs transition-colors"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Nhắn tin cho {activeMoment.authorName}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

// ==================== 2. MULTI-EMOJI POST REACTIONS BAR ====================

interface PostReactionsBarProps {
  post: CommunityPost;
  compact?: boolean;
  onReact: (post: CommunityPost, emoji: ReactionId) => Promise<void> | void;
}

export function PostReactionsBar({ post, compact = false, onReact }: PostReactionsBarProps) {
  const [trayOpen, setTrayOpen] = useState(!compact);
  const [busyEmoji, setBusyEmoji] = useState<ReactionId | null>(null);

  const summary = post.reactions ?? {
    counts: { hug: 0, sparkle: 0, relate: 0, clap: 0, smile: 0 },
    total: 0,
    myReaction: null,
  };

  const visibleOptions = trayOpen
    ? REACTION_OPTIONS
    : REACTION_OPTIONS.filter((opt) => summary.counts[opt.id] > 0 || summary.myReaction === opt.id);

  const handleClick = async (emoji: ReactionId) => {
    if (busyEmoji) return;
    setBusyEmoji(emoji);
    try {
      await onReact(post, emoji);
    } finally {
      setBusyEmoji(null);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {visibleOptions.map((opt) => {
        const count = summary.counts[opt.id] || 0;
        const selected = summary.myReaction === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            disabled={Boolean(busyEmoji)}
            onClick={() => void handleClick(opt.id)}
            title={opt.label}
            className={`px-2.5 py-1 min-h-[34px] rounded-xl border text-xs inline-flex items-center gap-1.5 transition-colors ${
              selected
                ? 'border-[#4C7E6D] dark:border-[#62B89A] bg-[#EAF2EE] dark:bg-[#1D2C27] text-[#18221E] dark:text-[#EEF3F0] font-medium'
                : 'site-hairline text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]'
            }`}
          >
            <span aria-hidden="true">{opt.emoji}</span>
            {!compact && <span className="hidden sm:inline text-[11px]">{opt.label}</span>}
            {count > 0 && <span className="font-mono-nums text-[11px]">{count}</span>}
          </button>
        );
      })}

      {compact && (
        <button
          type="button"
          onClick={() => setTrayOpen((v) => !v)}
          title={trayOpen ? 'Thu gọn biểu cảm' : 'Thả biểu cảm đồng cảm'}
          className="px-2.5 py-1 min-h-[34px] rounded-xl border site-hairline text-xs text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] inline-flex items-center gap-1 transition-colors"
        >
          <SmilePlus className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
          {visibleOptions.length === 0 && <span className="text-[11px]">Cảm xúc</span>}
        </button>
      )}
    </div>
  );
}

// ==================== 3. ANONYMOUS & NAMED PROFILE Q&A SECTION ====================

interface ProfileQaSectionProps {
  targetUserId: string;
  targetDisplayName: string;
  isOwnProfile: boolean;
  hasCustomBg?: boolean;
}

export function ProfileQaSection({
  targetUserId,
  targetDisplayName,
  isOwnProfile,
  hasCustomBg = false,
}: ProfileQaSectionProps) {
  const { user, openAuthModal, showToast, confirmAction } = useApp();

  const [questions, setQuestions] = useState<ProfileQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [ownerTab, setOwnerTab] = useState<'pending' | 'answered'>('pending');

  // Visitor Ask Form
  const [questionText, setQuestionText] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [sending, setSending] = useState(false);

  // Owner Answer State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [answerDraft, setAnswerDraft] = useState('');
  const [answerPublic, setAnswerPublic] = useState(true);
  const [savingAnswerId, setSavingAnswerId] = useState<string | null>(null);

  const loadQuestions = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchProfileQuestions(targetUserId, user?.id ?? null);
      setQuestions(list);
    } catch {
      setQuestions([]);
    } finally {
      setLoading(false);
    }
  }, [targetUserId, user?.id]);

  useEffect(() => {
    void loadQuestions();
    setEditingId(null);
    setAnswerDraft('');
  }, [loadQuestions]);

  const pendingQuestions = useMemo(
    () => questions.filter((q) => !q.answerText.trim()),
    [questions]
  );
  const answeredQuestions = useMemo(
    () => questions.filter((q) => q.answerText.trim().length > 0),
    [questions]
  );

  const handleSendQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      openAuthModal('Đăng nhập để gửi câu hỏi tới trang cá nhân này.');
      return;
    }
    if (questionText.trim().length < 3) {
      showToast('Câu hỏi cần tối thiểu 3 ký tự.', 'error');
      return;
    }
    setSending(true);
    try {
      await sendProfileQuestion({
        recipientId: targetUserId,
        sender: user,
        questionText,
        isAnonymous,
      });
      setQuestionText('');
      showToast(
        isAnonymous
          ? 'Đã gửi câu hỏi ẩn danh tới hộp thư của tác giả.'
          : 'Đã gửi câu hỏi tới tác giả.',
        'success'
      );
    } catch (err) {
      showToast(getFriendlyFirebaseErrorMessage(err, 'Không thể gửi câu hỏi.'), 'error');
    } finally {
      setSending(false);
    }
  };

  const handleSaveAnswer = async (questionId: string) => {
    if (!answerDraft.trim()) {
      showToast('Vui lòng nhập câu trả lời.', 'error');
      return;
    }
    setSavingAnswerId(questionId);
    try {
      const updated = await answerProfileQuestion(questionId, {
        answerText: answerDraft,
        isPublic: answerPublic,
      });
      setQuestions((prev) => prev.map((q) => (q.id === questionId ? updated : q)));
      setEditingId(null);
      setAnswerDraft('');
      showToast(
        updated.isPublic ? 'Đã trả lời và hiển thị công khai trên hồ sơ.' : 'Đã lưu câu trả lời riêng tư.',
        'success'
      );
    } catch (err) {
      showToast(getFriendlyFirebaseErrorMessage(err, 'Không thể lưu câu trả lời.'), 'error');
    } finally {
      setSavingAnswerId(null);
    }
  };

  const handleToggleVisibility = async (q: ProfileQuestion) => {
    if (!q.answerText.trim()) return;
    setSavingAnswerId(q.id);
    try {
      const updated = await answerProfileQuestion(q.id, {
        answerText: q.answerText,
        isPublic: !q.isPublic,
      });
      setQuestions((prev) => prev.map((item) => (item.id === q.id ? updated : item)));
      showToast(
        updated.isPublic ? 'Đã mở hiển thị câu hỏi này công khai.' : 'Đã ẩn khỏi trang công khai.',
        'info'
      );
    } catch (err) {
      showToast(getFriendlyFirebaseErrorMessage(err, 'Không thể cập nhật trạng thái.'), 'error');
    } finally {
      setSavingAnswerId(null);
    }
  };

  const handleDeleteQuestion = (q: ProfileQuestion) => {
    confirmAction({
      title: 'Xóa câu hỏi này?',
      description: 'Câu hỏi và câu trả lời (nếu có) sẽ bị xóa khỏi hộp Q&A.',
      confirmLabel: 'Xóa',
      dangerous: true,
      onConfirm: async () => {
        await deleteProfileQuestion(q.id);
        setQuestions((prev) => prev.filter((item) => item.id !== q.id));
        showToast('Đã xóa câu hỏi.', 'info');
      },
    });
  };

  return (
    <section
      className={
        hasCustomBg
          ? 'site-paper-sheet rounded-2xl border p-4 sm:p-7 lg:p-8 space-y-5'
          : 'pt-6 border-t site-hairline space-y-5'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-serif-display text-xl sm:text-2xl font-semibold text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-2">
            <HelpCircle className="w-5 h-5 text-[#4C7E6D] dark:text-[#62B89A]" />
            <span>{isOwnProfile ? 'Hộp câu hỏi ẩn danh (Q&A)' : `Hỏi đáp cùng ${targetDisplayName}`}</span>
          </h2>
          <p className="mt-1 text-xs text-[#52605A] dark:text-[#9EB0A8]">
            {isOwnProfile
              ? 'Chỉ những câu bạn chọn trả lời công khai mới hiển thị cho người khác đọc.'
              : 'Gửi câu hỏi ẩn danh hoặc hiện tên để trò chuyện nhẹ nhàng cùng tác giả.'}
          </p>
        </div>

        {isOwnProfile && (
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#EBF0ED] dark:bg-[#111615] border site-hairline">
            <button
              type="button"
              onClick={() => setOwnerTab('pending')}
              className={`px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                ownerTab === 'pending'
                  ? 'bg-white dark:bg-[#222B28] text-[#18221E] dark:text-[#EEF3F0] shadow-xs'
                  : 'text-[#52605A] dark:text-[#9EB0A8]'
              }`}
            >
              Chờ trả lời (<span className="font-mono-nums">{pendingQuestions.length}</span>)
            </button>
            <button
              type="button"
              onClick={() => setOwnerTab('answered')}
              className={`px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                ownerTab === 'answered'
                  ? 'bg-white dark:bg-[#222B28] text-[#18221E] dark:text-[#EEF3F0] shadow-xs'
                  : 'text-[#52605A] dark:text-[#9EB0A8]'
              }`}
            >
              Đã trả lời (<span className="font-mono-nums">{answeredQuestions.length}</span>)
            </button>
          </div>
        )}
      </div>

      {/* Visitor Send Question Form */}
      {!isOwnProfile && (
        <form
          onSubmit={handleSendQuestion}
          className="rounded-2xl bg-[#F6F8F7] dark:bg-[#141A18] border site-hairline p-4 space-y-3"
        >
          <textarea
            rows={2}
            maxLength={400}
            value={questionText}
            onChange={(e) => setQuestionText(e.target.value)}
            placeholder={`Gửi câu hỏi ẩn danh hoặc lời nhắn cho ${targetDisplayName}...`}
            className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#19201E] border site-hairline text-sm text-[#18221E] dark:text-[#EEF3F0] placeholder:text-[#86948E] focus:outline-none focus:border-[#4C7E6D]"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-[#52605A] dark:text-[#9EB0A8] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isAnonymous}
                onChange={(e) => setIsAnonymous(e.target.checked)}
                className="w-4 h-4 rounded accent-[#4C7E6D]"
              />
              <Lock className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
              <span>Gửi ẩn danh hoàn toàn</span>
            </label>

            <button
              type="submit"
              disabled={sending}
              className="px-4 py-2 min-h-[40px] rounded-xl site-btn-primary text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sending ? 'Đang gửi...' : 'Gửi câu hỏi'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Question List */}
      {loading ? (
        <div className="h-24 rounded-2xl bg-[#EBF0ED] dark:bg-[#222B28] animate-pulse" />
      ) : isOwnProfile ? (
        ownerTab === 'pending' ? (
          pendingQuestions.length === 0 ? (
            <p className="text-xs text-[#6E7D76] dark:text-[#9EB0A8] py-4">
              Hiện chưa có câu hỏi mới nào đang chờ bạn trả lời.
            </p>
          ) : (
            <div className="space-y-3">
              {pendingQuestions.map((q) => {
                const isEditing = editingId === q.id;
                return (
                  <div
                    key={q.id}
                    className="rounded-2xl bg-[#F6F8F7] dark:bg-[#141A18] border site-hairline p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <p className="text-[11px] text-[#6E7D76] dark:text-[#9EB0A8]">
                          Từ: <strong className="text-[#18221E] dark:text-[#EEF3F0]">{q.senderName}</strong> ·{' '}
                          <span className="font-mono-nums">
                            {new Date(q.createdAt).toLocaleDateString('vi-VN')}
                          </span>
                        </p>
                        <p className="text-sm font-medium text-[#18221E] dark:text-[#EEF3F0] whitespace-pre-wrap">
                          “{q.questionText}”
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteQuestion(q)}
                        className="p-2 rounded-lg text-[#6E7D76] hover:text-[#B55654] hover:bg-[#FDF5F4] dark:hover:bg-[#332020] shrink-0"
                        aria-label="Xóa câu hỏi"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {isEditing ? (
                      <div className="space-y-2.5 pt-2 border-t site-hairline">
                        <textarea
                          rows={2}
                          maxLength={1000}
                          value={answerDraft}
                          onChange={(e) => setAnswerDraft(e.target.value)}
                          placeholder="Viết câu trả lời của bạn..."
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#19201E] border site-hairline text-sm text-[#18221E] dark:text-[#EEF3F0]"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-2 text-xs text-[#52605A] dark:text-[#9EB0A8] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={answerPublic}
                              onChange={(e) => setAnswerPublic(e.target.checked)}
                              className="w-4 h-4 rounded accent-[#4C7E6D]"
                            />
                            <span>Hiển thị công khai trên trang cá nhân</span>
                          </label>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(null);
                                setAnswerDraft('');
                              }}
                              className="px-3 py-1.5 rounded-lg text-xs text-[#52605A] dark:text-[#9EB0A8]"
                            >
                              Hủy
                            </button>
                            <button
                              type="button"
                              disabled={savingAnswerId === q.id}
                              onClick={() => void handleSaveAnswer(q.id)}
                              className="px-4 py-1.5 min-h-[36px] rounded-xl site-btn-primary text-xs font-medium disabled:opacity-50"
                            >
                              {savingAnswerId === q.id ? 'Đang lưu...' : 'Gửi trả lời'}
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(q.id);
                          setAnswerDraft('');
                          setAnswerPublic(true);
                        }}
                        className="px-3.5 py-1.5 min-h-[36px] rounded-xl border site-hairline bg-white dark:bg-[#19201E] text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:bg-[#EAF2EE] dark:hover:bg-[#1D2C27] transition-colors"
                      >
                        Trả lời câu hỏi này
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )
        ) : answeredQuestions.length === 0 ? (
          <p className="text-xs text-[#6E7D76] dark:text-[#9EB0A8] py-4">
            Bạn chưa trả lời câu hỏi nào.
          </p>
        ) : (
          <div className="space-y-3">
            {answeredQuestions.map((q) => (
              <div
                key={q.id}
                className="rounded-2xl bg-[#F6F8F7] dark:bg-[#141A18] border site-hairline p-4 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="text-xs text-[#6E7D76] dark:text-[#9EB0A8]">
                    {q.senderName} ·{' '}
                    <span className="font-mono-nums">
                      {new Date(q.answeredAt || q.createdAt).toLocaleDateString('vi-VN')}
                    </span>{' '}
                    · {q.isPublic ? 'Đang công khai' : 'Chỉ mình bạn thấy'}
                  </p>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={savingAnswerId === q.id}
                      onClick={() => void handleToggleVisibility(q)}
                      className="px-2.5 py-1 rounded-lg border site-hairline text-[11px] font-medium text-[#52605A] dark:text-[#9EB0A8] hover:bg-white dark:hover:bg-[#19201E] inline-flex items-center gap-1"
                    >
                      {q.isPublic ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                      <span>{q.isPublic ? 'Ẩn đi' : 'Công khai'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteQuestion(q)}
                      className="p-1.5 rounded-lg text-[#6E7D76] hover:text-[#B55654]"
                      aria-label="Xóa"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <p className="text-sm font-medium text-[#18221E] dark:text-[#EEF3F0]">
                  Hỏi: “{q.questionText}”
                </p>
                <p className="text-sm text-[#2E3B35] dark:text-[#D2DCD7] whitespace-pre-wrap pt-2 border-t site-hairline">
                  {q.answerText}
                </p>
              </div>
            ))}
          </div>
        )
      ) : answeredQuestions.length === 0 ? (
        <p className="text-xs text-[#6E7D76] dark:text-[#9EB0A8] py-2">
          Chưa có câu hỏi Q&amp;A công khai nào trên trang cá nhân này.
        </p>
      ) : (
        <div className="space-y-3">
          {answeredQuestions.map((q) => (
            <div
              key={q.id}
              className="rounded-2xl bg-[#F6F8F7] dark:bg-[#141A18] border site-hairline p-4 space-y-2"
            >
              <p className="text-[11px] text-[#6E7D76] dark:text-[#9EB0A8]">
                {q.senderName} hỏi ·{' '}
                <span className="font-mono-nums">
                  {new Date(q.answeredAt || q.createdAt).toLocaleDateString('vi-VN')}
                </span>
              </p>
              <p className="text-sm font-medium text-[#18221E] dark:text-[#EEF3F0]">
                “{q.questionText}”
              </p>
              <p className="text-sm text-[#2E3B35] dark:text-[#D2DCD7] whitespace-pre-wrap pt-1">
                {q.answerText}
              </p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// ==================== 4. CLOSE FRIENDS MANAGER MODAL ====================

interface CloseFriendsManagerModalProps {
  open: boolean;
  onClose: () => void;
  onSaved?: (friendIds: string[]) => void;
}

export function CloseFriendsManagerModal({
  open,
  onClose,
  onSaved,
}: CloseFriendsManagerModalProps) {
  const { user, showToast } = useApp();
  const [members, setMembers] = useState<PublicMemberSummary[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useBodyScrollLock(open);

  useEffect(() => {
    if (!open || !user) return;
    let active = true;
    setLoading(true);
    Promise.all([
      fetchPublicProfilesDirectory(user.id, 100),
      fetchMyCloseFriendIds(user.id),
    ])
      .then(([dir, ids]) => {
        if (!active) return;
        setMembers(dir);
        setSelectedIds(ids);
      })
      .catch((err) => {
        if (active) {
          showToast(
            getFriendlyFirebaseErrorMessage(err, 'Không thể tải danh sách bạn thân.'),
            'error'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, showToast, user]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        m.displayName.toLowerCase().includes(q) || m.bio.toLowerCase().includes(q)
    );
  }, [members, search]);

  const toggleMember = (memberId: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(memberId)) return prev.filter((id) => id !== memberId);
      if (prev.length >= 50) {
        showToast('Danh sách bạn thân hỗ trợ tối đa 50 thành viên.', 'info');
        return prev;
      }
      return [...prev, memberId];
    });
  };

  const handleSave = async () => {
    if (!user) return;
    setSaving(true);
    try {
      const saved = await saveMyCloseFriendIds(user.id, selectedIds);
      onSaved?.(saved);
      showToast(`Đã lưu danh sách ${saved.length} bạn thân.`, 'success');
      onClose();
    } catch (err) {
      showToast(getFriendlyFirebaseErrorMessage(err, 'Không thể lưu danh sách bạn thân.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs p-0 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.985 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[85dvh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#19201E] border site-hairline shadow-xl shadow-black/15 overflow-hidden"
          >
            <div className="px-5 py-4 border-b site-hairline flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-serif-display text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A]" />
                  <span>Danh sách Bạn thân</span>
                </h3>
                <p className="text-[11px] font-mono-nums text-[#6E7D76] dark:text-[#9EB0A8]">
                  Đã chọn {selectedIds.length} / 50 thành viên
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-9 h-9 flex items-center justify-center rounded-xl text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 pt-3 pb-2">
              <div className="relative">
                <Search className="w-4 h-4 text-[#6E7D76] dark:text-[#9EB0A8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm tên thành viên..."
                  className="w-full pl-9 pr-3 py-2 min-h-[40px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-xs text-[#18221E] dark:text-[#EEF3F0]"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-2 space-y-1.5">
              {loading ? (
                <p className="py-8 text-center text-xs text-[#6E7D76] dark:text-[#9EB0A8]">
                  Đang tải danh sách thành viên...
                </p>
              ) : filteredMembers.length === 0 ? (
                <p className="py-8 text-center text-xs text-[#6E7D76] dark:text-[#9EB0A8]">
                  Không tìm thấy thành viên phù hợp.
                </p>
              ) : (
                filteredMembers.map((member) => {
                  const selected = selectedIds.includes(member.id);
                  return (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => toggleMember(member.id)}
                      className={`w-full p-2.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                        selected
                          ? 'border-[#4C7E6D] bg-[#EAF2EE]/75 dark:bg-[#1D2C27]'
                          : 'site-hairline hover:bg-[#F6F8F7] dark:hover:bg-[#141A18]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar
                          avatarId={member.avatarId}
                          name={member.displayName}
                          sizeClass="w-9 h-9"
                          thumb
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#18221E] dark:text-[#EEF3F0] truncate">
                            {member.displayName}
                          </p>
                          {member.bio && (
                            <p className="text-[11px] text-[#6E7D76] dark:text-[#9EB0A8] truncate">
                              {member.bio}
                            </p>
                          )}
                        </div>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center border shrink-0 ${
                          selected
                            ? 'bg-[#4C7E6D] dark:bg-[#62B89A] border-transparent text-white dark:text-[#0F1513]'
                            : 'site-hairline'
                        }`}
                      >
                        {selected && <Check className="w-3 h-3" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div className="px-5 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] border-t site-hairline flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 min-h-[40px] rounded-xl text-xs font-medium text-[#52605A] dark:text-[#9EB0A8]"
              >
                Đóng
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="px-5 py-2 min-h-[40px] rounded-xl site-btn-primary text-xs font-medium disabled:opacity-50"
              >
                {saving ? 'Đang lưu...' : 'Lưu danh sách'}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
