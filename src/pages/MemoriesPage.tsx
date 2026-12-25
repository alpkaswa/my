import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import emptyMemoriesBotanical from '../assets/images/empty_memories_botanical_1796570446116.webp';
import { AnimatePresence, motion } from 'motion/react';
import {
  Search,
  Heart,
  Lock,
  Unlock,
  KeyRound,
  ShieldCheck,
  Globe2,
  FileEdit,
  Edit3,
  Trash2,
  X,
  Calendar,
  AlertCircle,
  Download,
  FileText,
  List,
  ChevronLeft,
  ChevronRight,
  Printer,
  PenLine,
  MessageCircle,
} from 'lucide-react';
import { reauthenticateWithPopup } from 'firebase/auth';
import { useApp } from '../contexts/AppContext';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { formatVietnameseDateFull, getTodayIsoDate } from '../lib/api';
import { buildDiaryMarkdown, downloadTextFile } from '../lib/diaryExport';
import { auth, googleProvider } from '../lib/firebase';
import {
  hasMemoriesPin,
  isMemoriesUnlocked,
  isValidMemoriesPinFormat,
  lockMemoriesSession,
  removeMemoriesPin,
  setMemoriesPin,
  verifyMemoriesPin,
} from '../lib/privacyPin';
import { exportQuoteCardPng } from '../lib/quoteCardExport';
import {
  deleteDiaryEntry,
  exportMyAccountData,
  extractOnThisDayEntries,
  fetchMyDiaryEntries,
  fetchMyDiaryEntry,
  fetchOnThisDayEntries,
  toggleDiaryFavorite,
} from '../lib/firebaseService';
import { MOOD_LIST, MOOD_MAP, type DiaryEntry } from '../shared/moods';
import { isLikelyTestNoiseEntry } from '../shared/contentFilter';
import { ProtectedImage, StaticEditorialImage } from '../components/AuthMedia';
import { getReadingWidthClass } from '../components/PageBackgroundLayer';
import { RefreshButton } from '../components/RefreshButton';

export function MemoriesPage() {
  const { user, branding, navigate, openCommunityPost, readingPrefs, communityVersion, bumpCommunityVersion, showToast, confirmAction } = useApp();

  const [entries, setEntries] = useState<DiaryEntry[]>([]);
  const [onThisDayEntries, setOnThisDayEntries] = useState<DiaryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [moodFilter, setMoodFilter] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [visibilityFilter, setVisibilityFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [favoriteOnly, setFavoriteOnly] = useState(false);

  const [readingEntry, setReadingEntry] = useState<DiaryEntry | null>(null);
  const [deletedReadingNotice, setDeletedReadingNotice] = useState<string | null>(null);
  const [exportingCard, setExportingCard] = useState(false);
  const [exportingArchive, setExportingArchive] = useState<'md' | 'json' | null>(null);
  const [revealedPrivateIds, setRevealedPrivateIds] = useState<Record<string, boolean>>({});
  const [showShortNotes, setShowShortNotes] = useState(false);
  const [knownTags, setKnownTags] = useState<string[]>([]);
  const [viewMode, setViewMode] = useState<'timeline' | 'calendar'>('timeline');
  const [visibleLimit, setVisibleLimit] = useState(20);
  const [calendarMonth, setCalendarMonth] = useState<string>(() => getTodayIsoDate().slice(0, 7));
  const [selectedCalendarDate, setSelectedCalendarDate] = useState<string>(() => getTodayIsoDate());

  const [hasPin, setHasPin] = useState(() => hasMemoriesPin(user?.id));
  const [unlocked, setUnlocked] = useState(() => isMemoriesUnlocked(user?.id));
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [verifyingPin, setVerifyingPin] = useState(false);
  const [resettingPin, setResettingPin] = useState(false);

  const [showPinModal, setShowPinModal] = useState(false);
  const [pinMode, setPinMode] = useState<'set' | 'change' | 'remove'>('set');
  const [currentPinInput, setCurrentPinInput] = useState('');
  const [newPinInput, setNewPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [pinModalError, setPinModalError] = useState<string | null>(null);
  const [savingPinModal, setSavingPinModal] = useState(false);

  const reqSeqRef = useRef(0);
  const readingEntryIdRef = useRef<string | null>(null);
  const lastCommunityVersionRef = useRef(communityVersion);

  useEffect(() => {
    setKnownTags([]);
    const pinConfigured = hasMemoriesPin(user?.id);
    setHasPin(pinConfigured);
    setUnlocked(isMemoriesUnlocked(user?.id));
    setPinInput('');
    setPinError(null);
    setShowPinModal(false);
  }, [user?.id]);

  useEffect(() => {
    readingEntryIdRef.current = readingEntry?.id ?? null;
  }, [readingEntry?.id]);

  useBodyScrollLock(Boolean(readingEntry) || showPinModal);

  useEffect(() => {
    if (!readingEntry) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setReadingEntry(null);
        setDeletedReadingNotice(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [readingEntry]);

  const fetchMemories = useCallback(
    async (silent = false, options?: { throwOnError?: boolean }) => {
      if (!user) {
        setLoading(false);
        return;
      }
      const reqSeq = ++reqSeqRef.current;
      if (!silent) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const noFiltersActive =
          !query.trim() &&
          !moodFilter &&
          !tagFilter &&
          !visibilityFilter &&
          !favoriteOnly &&
          !fromDate &&
          !toDate;

        const [allFiltered, explicitOtd] = await Promise.all([
          fetchMyDiaryEntries(user.id, {
            q: query,
            mood: moodFilter,
            tag: tagFilter,
            visibility: visibilityFilter,
            favorite: favoriteOnly,
          }),
          noFiltersActive ? Promise.resolve(null) : fetchOnThisDayEntries(user.id),
        ]);

        const otdEntries = explicitOtd ?? extractOnThisDayEntries(allFiltered);

        const finalList = allFiltered.filter((e) => {
          if (fromDate && e.entryDate < fromDate) return false;
          if (toDate && e.entryDate > toDate) return false;
          return true;
        });

        if (reqSeq !== reqSeqRef.current) return;
        const discoveredTags = allFiltered.flatMap((e) => e.tags);
        setKnownTags((prev) =>
          noFiltersActive
            ? Array.from(new Set(discoveredTags)).sort((a, b) => a.localeCompare(b, 'vi'))
            : Array.from(new Set([...prev, ...discoveredTags])).sort((a, b) => a.localeCompare(b, 'vi'))
        );
        setEntries(finalList);
        setOnThisDayEntries(otdEntries);
        setLoadError(null);

        const openId = readingEntryIdRef.current;
        if (openId) {
          const found = finalList.find((e) => e.id === openId);
          if (found) {
            setDeletedReadingNotice(null);
            setReadingEntry(found);
          } else {
            fetchMyDiaryEntry(openId)
              .then((fresh) => {
                if (readingEntryIdRef.current === openId) {
                  setDeletedReadingNotice(null);
                  setReadingEntry(fresh);
                }
              })
              .catch(() => {
                if (readingEntryIdRef.current === openId) {
                  setDeletedReadingNotice('Trang nhật ký này không còn tồn tại hoặc đã bị gỡ bỏ.');
                }
              });
          }
        }
      } catch (err) {
        if (reqSeq !== reqSeqRef.current) return;
        const msg = err instanceof Error ? err.message : 'Không thể tải kỷ niệm.';
        if (!silent) setLoadError(msg);
        if (options?.throwOnError) throw err;
        if (!silent) {
          showToast(msg, 'error');
        }
      } finally {
        if (reqSeq === reqSeqRef.current) setLoading(false);
      }
    },
    [favoriteOnly, fromDate, moodFilter, query, showToast, tagFilter, toDate, user, visibilityFilter]
  );

  useEffect(() => {
    lastCommunityVersionRef.current = communityVersion;
    const timer = setTimeout(() => {
      void fetchMemories(false);
    }, 200);
    return () => clearTimeout(timer);
  }, [fetchMemories]);

  useEffect(() => {
    if (lastCommunityVersionRef.current === communityVersion) return;
    lastCommunityVersionRef.current = communityVersion;
    void fetchMemories(true);
  }, [communityVersion, fetchMemories]);

  const handleToggleFavorite = async (entry: DiaryEntry) => {
    try {
      const updated = await toggleDiaryFavorite(entry.id, !entry.isFavorite);
      setEntries((prev) => prev.map((e) => (e.id === entry.id ? updated : e)));
      setOnThisDayEntries((prev) => prev.map((e) => (e.id === entry.id ? updated : e)));
      if (readingEntry?.id === entry.id) setReadingEntry(updated);
      bumpCommunityVersion();
      showToast(
        updated.isFavorite ? 'Đã đánh dấu kỷ niệm yêu thích.' : 'Đã bỏ đánh dấu yêu thích.',
        'info'
      );
    } catch {
      showToast('Không thể cập nhật trạng thái yêu thích.', 'error');
    }
  };

  const handleDeleteEntry = (entry: DiaryEntry) => {
    if (!user) return;
    confirmAction({
      title: 'Xóa kỷ niệm này?',
      description: `Bài viết "${entry.title || 'Trang nhật ký không tiêu đề'}" sẽ bị xóa vĩnh viễn và không thể khôi phục.`,
      confirmLabel: 'Xóa bài viết',
      dangerous: true,
      onConfirm: async () => {
        await deleteDiaryEntry(entry.id, user.id);
        setEntries((prev) => prev.filter((e) => e.id !== entry.id));
        setOnThisDayEntries((prev) => prev.filter((e) => e.id !== entry.id));
        if (readingEntry?.id === entry.id) setReadingEntry(null);
        bumpCommunityVersion();
        showToast('Đã xóa bài nhật ký.', 'info');
      },
    });
  };

  const hasActiveSearch = Boolean(query.trim());
  const visibleEntries =
    hasActiveSearch || showShortNotes
      ? entries
      : entries.filter((e) => !isLikelyTestNoiseEntry(e));
  const hiddenShortCount = entries.length - visibleEntries.length;
  const paginatedTimelineEntries = visibleEntries.slice(0, visibleLimit);
  const remainingTimelineCount = Math.max(0, visibleEntries.length - paginatedTimelineEntries.length);

  useEffect(() => {
    setVisibleLimit(20);
  }, [favoriteOnly, fromDate, moodFilter, query, tagFilter, toDate, visibilityFilter]);

  const allTags = Array.from(
    new Set([
      ...(knownTags.length > 0 ? knownTags : visibleEntries.flatMap((e) => e.tags)),
      ...(tagFilter ? [tagFilter] : []),
    ])
  );

  const entriesByDate = useMemo(() => {
    const map = new Map<string, DiaryEntry[]>();
    for (const entry of visibleEntries) {
      const list = map.get(entry.entryDate) || [];
      list.push(entry);
      map.set(entry.entryDate, list);
    }
    return map;
  }, [visibleEntries]);

  const calendarCells = useMemo(() => {
    const [yStr, mStr] = calendarMonth.split('-');
    const year = Number(yStr) || new Date().getFullYear();
    const monthIndex = (Number(mStr) || 1) - 1;
    const firstDay = new Date(year, monthIndex, 1);
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    // Monday-first grid: Mon=0 ... Sun=6
    const startOffset = (firstDay.getDay() + 6) % 7;
    const cells: { date: string | null; day: number | null }[] = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ date: null, day: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dateIso = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ date: dateIso, day: d });
    }
    return {
      year,
      monthNumber: monthIndex + 1,
      cells,
    };
  }, [calendarMonth]);

  const shiftCalendarMonth = (delta: number) => {
    const [yStr, mStr] = calendarMonth.split('-');
    const year = Number(yStr) || new Date().getFullYear();
    const monthIndex = (Number(mStr) || 1) - 1;
    const next = new Date(year, monthIndex + delta, 1);
    const nextYm = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
    setCalendarMonth(nextYm);
    if (!selectedCalendarDate.startsWith(nextYm)) {
      setSelectedCalendarDate(`${nextYm}-01`);
    }
  };

  const todayIso = getTodayIsoDate();
  const selectedDayEntries = entriesByDate.get(selectedCalendarDate) || [];
  const isVaultLocked = Boolean(user && hasPin && !unlocked);

  useEffect(() => {
    if (!showPinModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowPinModal(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showPinModal]);

  const handleUnlockMemories = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const clean = pinInput.trim();
    if (!isValidMemoriesPinFormat(clean)) {
      setPinError('Mã PIN gồm 4 đến 6 chữ số.');
      return;
    }
    setVerifyingPin(true);
    setPinError(null);
    try {
      const ok = await verifyMemoriesPin(user.id, clean);
      if (ok) {
        setUnlocked(true);
        setPinInput('');
        showToast('Đã mở khóa không gian Kỷ niệm.', 'success');
      } else {
        setPinError('Mã PIN chưa chính xác. Vui lòng thử lại.');
      }
    } finally {
      setVerifyingPin(false);
    }
  };

  const handleForgotPinGoogleReset = async () => {
    if (!user) return;
    const fbUser = auth.currentUser;
    if (!fbUser) {
      showToast('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.', 'error');
      return;
    }
    setResettingPin(true);
    setPinError(null);
    try {
      await reauthenticateWithPopup(fbUser, googleProvider);
      removeMemoriesPin(user.id);
      setHasPin(false);
      setUnlocked(true);
      setPinInput('');
      showToast('Đã xác thực Google và gỡ khóa mã PIN cho Kỷ niệm.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!msg.includes('popup-closed-by-user')) {
        showToast('Không thể xác thực lại Google lúc này.', 'error');
      }
    } finally {
      setResettingPin(false);
    }
  };

  const handleLockNow = () => {
    if (!user || !hasPin) return;
    lockMemoriesSession(user.id);
    setUnlocked(false);
    setReadingEntry(null);
    setPinInput('');
    setPinError(null);
    showToast('Đã khóa tạm Kỷ niệm.', 'info');
  };

  const openPinConfigModal = () => {
    setPinMode(hasPin ? 'change' : 'set');
    setCurrentPinInput('');
    setNewPinInput('');
    setConfirmPinInput('');
    setPinModalError(null);
    setShowPinModal(true);
  };

  const handleSubmitPinModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setPinModalError(null);
    setSavingPinModal(true);
    try {
      if (pinMode === 'change' || pinMode === 'remove') {
        const ok = await verifyMemoriesPin(user.id, currentPinInput.trim());
        if (!ok) {
          setPinModalError('Mã PIN hiện tại chưa đúng.');
          return;
        }
      }
      if (pinMode === 'remove') {
        removeMemoriesPin(user.id);
        setHasPin(false);
        setUnlocked(true);
        setShowPinModal(false);
        showToast('Đã gỡ bỏ khóa mã PIN cho Kỷ niệm.', 'info');
        return;
      }
      if (!isValidMemoriesPinFormat(newPinInput)) {
        setPinModalError('Mã PIN mới phải gồm 4 đến 6 chữ số.');
        return;
      }
      if (newPinInput.trim() !== confirmPinInput.trim()) {
        setPinModalError('Mã PIN xác nhận không khớp.');
        return;
      }
      await setMemoriesPin(user.id, newPinInput.trim());
      setHasPin(true);
      setUnlocked(true);
      setShowPinModal(false);
      showToast(
        pinMode === 'set'
          ? 'Đã bật khóa mã PIN cho trang Kỷ niệm.'
          : 'Đã cập nhật mã PIN mới.',
        'success'
      );
    } catch (err) {
      setPinModalError(err instanceof Error ? err.message : 'Không thể lưu mã PIN.');
    } finally {
      setSavingPinModal(false);
    }
  };

  const handleArchiveExport = async (format: 'md' | 'json') => {
    if (!user) return;
    setExportingArchive(format);
    try {
      if (format === 'md') {
        const allEntries = await fetchMyDiaryEntries(user.id);
        const markdown = buildDiaryMarkdown(user.displayName, allEntries);
        downloadTextFile(
          `goc-rieng-ky-niem-${getTodayIsoDate()}.md`,
          markdown,
          'text/markdown;charset=utf-8'
        );
        showToast(`Đã xuất ${allEntries.length} bài viết ra tệp Markdown (.MD).`, 'success');
      } else {
        const data = await exportMyAccountData(user);
        downloadTextFile(
          `goc-rieng-sao-luu-${getTodayIsoDate()}.json`,
          JSON.stringify(data, null, 2),
          'application/json;charset=utf-8'
        );
        showToast('Đã tải xuống bản sao lưu dữ liệu (.JSON).', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể xuất dữ liệu nhật ký.', 'error');
    } finally {
      setExportingArchive(null);
    }
  };

  return (
    <div className="space-y-8">
      <div className="memories-screen-chrome space-y-8">
      {/* Header & On This Day */}
      <div className="pb-6 border-b site-hairline flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-3xl sm:text-4xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
            Kỷ niệm
          </h1>
          <p className="mt-2 text-sm sm:text-base text-[#52605A] dark:text-[#9EB0A8]">
            Tất cả bài viết riêng tư, bản nháp và bài đã chia sẻ của bạn.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {!isVaultLocked && (
            <div
              role="tablist"
              aria-label="Chế độ xem kỷ niệm"
              className="inline-flex items-center p-1 rounded-xl bg-[#EBF0ED] dark:bg-[#19201E] border site-hairline"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'timeline'}
                onClick={() => setViewMode('timeline')}
                className={`relative px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  viewMode === 'timeline'
                    ? 'text-[#18221E] dark:text-[#EEF3F0]'
                    : 'text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0]'
                }`}
              >
                {viewMode === 'timeline' && (
                  <motion.span
                    layoutId="memories-view-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                    className="absolute inset-0 rounded-lg bg-white dark:bg-[#24302C] shadow-xs"
                  />
                )}
                <List className="w-3.5 h-3.5 relative z-10" />
                <span className="relative z-10">Dòng thời gian</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'calendar'}
                onClick={() => setViewMode('calendar')}
                className={`relative px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  viewMode === 'calendar'
                    ? 'text-[#18221E] dark:text-[#EEF3F0]'
                    : 'text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0]'
                }`}
              >
                {viewMode === 'calendar' && (
                  <motion.span
                    layoutId="memories-view-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                    className="absolute inset-0 rounded-lg bg-white dark:bg-[#24302C] shadow-xs"
                  />
                )}
                <Calendar className="w-3.5 h-3.5 relative z-10" />
                <span className="relative z-10">Lịch tháng</span>
              </button>
            </div>
          )}

          {user && !isVaultLocked && (
            <>
              {hasPin && (
                <button
                  type="button"
                  onClick={handleLockNow}
                  className="px-3 py-2 min-h-[40px] rounded-xl border site-hairline hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  title="Khóa tạm Kỷ niệm ngay lập tức"
                >
                  <Lock className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                  <span>Khóa ngay</span>
                </button>
              )}

              <button
                type="button"
                onClick={openPinConfigModal}
                className="px-3 py-2 min-h-[40px] rounded-xl border site-hairline hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <KeyRound className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                <span>{hasPin ? 'Mã PIN' : 'Đặt mã PIN'}</span>
              </button>

              <button
                type="button"
                disabled={exportingArchive !== null}
                onClick={() => void handleArchiveExport('md')}
                className="px-3 py-2 min-h-[40px] rounded-xl border site-hairline hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <FileText className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                <span>{exportingArchive === 'md' ? 'Đang xuất...' : 'Xuất .MD'}</span>
              </button>

              <button
                type="button"
                disabled={exportingArchive !== null}
                onClick={() => void handleArchiveExport('json')}
                className="px-3 py-2 min-h-[40px] rounded-xl border site-hairline hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                <span>{exportingArchive === 'json' ? 'Đang xuất...' : 'Sao lưu .JSON'}</span>
              </button>
            </>
          )}

          {!isVaultLocked && (
            <RefreshButton
              onRefresh={() => fetchMemories(false, { throwOnError: true })}
              ariaLabel="Làm mới danh sách kỷ niệm"
            />
          )}
          <button
            type="button"
            onClick={() => navigate('diary')}
            className="px-5 py-2.5 min-h-[44px] rounded-xl site-btn-primary text-xs font-medium whitespace-nowrap"
          >
            Viết thêm kỷ niệm mới
          </button>
        </div>
      </div>

      {isVaultLocked ? (
        <section className="site-paper-sheet rounded-2xl border p-6 sm:p-10 max-w-lg mx-auto text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-[#EAF2EE] dark:bg-[#1D2C27] text-[#4C7E6D] dark:text-[#62B89A] flex items-center justify-center mx-auto">
            <ShieldCheck className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-serif-display text-2xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
              Kỷ niệm đang được khóa bằng mã PIN
            </h2>
            <p className="text-sm text-[#52605A] dark:text-[#9EB0A8]">
              Nhập mã PIN 4–6 chữ số của bạn trên thiết bị này để mở xem các trang nhật ký.
            </p>
          </div>

          <form onSubmit={handleUnlockMemories} className="space-y-3 max-w-xs mx-auto">
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              value={pinInput}
              onChange={(e) => {
                const digitsOnly = e.target.value.replace(/\D/g, '').slice(0, 6);
                setPinInput(digitsOnly);
                if (pinError) setPinError(null);
              }}
              placeholder="••••"
              aria-label="Nhập mã PIN mở khóa Kỷ niệm"
              className="w-full px-4 py-3 min-h-[48px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-center text-lg tracking-[0.4em] font-mono-nums text-[#18221E] dark:text-[#EEF3F0] focus:outline-none focus:border-[#4C7E6D]"
            />
            {pinError && (
              <p className="text-xs text-[#B55654] dark:text-[#E58E87]">{pinError}</p>
            )}
            <button
              type="submit"
              disabled={verifyingPin || pinInput.length < 4}
              className="w-full px-5 py-2.5 min-h-[44px] rounded-xl site-btn-primary text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Unlock className="w-4 h-4" />
              <span>{verifyingPin ? 'Đang kiểm tra...' : 'Mở khóa Kỷ niệm'}</span>
            </button>
          </form>

          <div className="pt-2 border-t site-hairline">
            <button
              type="button"
              disabled={resettingPin}
              onClick={() => void handleForgotPinGoogleReset()}
              className="text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] hover:text-[#4C7E6D] dark:hover:text-[#62B89A] hover:underline disabled:opacity-50"
            >
              {resettingPin ? 'Đang xác thực Google...' : 'Quên mã PIN? Xác thực Google để gỡ khóa'}
            </button>
          </div>
        </section>
      ) : (
        <>

      {/* On This Day Spotlight */}
      {onThisDayEntries.length > 0 && (
        <section className="rounded-2xl bg-[#EAF2EE]/80 dark:bg-[#1D2C27] border border-[#C5DDD3] dark:border-[#2E4A3F] p-6 sm:p-7">
          <div className="flex items-center gap-2 text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A]">
            <Calendar className="w-4 h-4" />
            <span>Ngày này của những năm trước</span>
          </div>
          <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-4">
            {onThisDayEntries.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setDeletedReadingNotice(null);
                  setReadingEntry(item);
                }}
                className="text-left p-4 rounded-xl site-paper-sheet site-card-hover border hover:border-[#4C7E6D]/50"
              >
                <p className="text-xs font-mono-nums text-[#52605A] dark:text-[#9EB0A8]">
                  {formatVietnameseDateFull(item.entryDate)}
                </p>
                <h3 className="mt-1 font-serif-display text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  {item.title || 'Trang nhật ký không tiêu đề'}
                </h3>
                <p className="mt-1 text-xs text-[#52605A] dark:text-[#9EB0A8] line-clamp-2">
                  {item.content}
                </p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Search & Filters Bar */}
      <section className="site-paper-sheet rounded-2xl border p-4 sm:p-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="sm:col-span-2 lg:col-span-4 relative">
            <Search className="w-4 h-4 text-[#6E7D76] dark:text-[#9EB0A8] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm theo tiêu đề hoặc nội dung..."
              className="w-full pl-10 pr-4 py-2.5 min-h-[42px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm text-[#18221E] dark:text-[#EEF3F0] placeholder:text-[#7E8D86] focus:outline-none focus:border-[#4C7E6D]"
            />
          </div>

          <div className="lg:col-span-2">
            <select
              value={visibilityFilter}
              onChange={(e) => setVisibilityFilter(e.target.value)}
              aria-label="Lọc theo quyền hiển thị"
              className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-xs text-[#18221E] dark:text-[#EEF3F0]"
            >
              <option value="">Tất cả chế độ</option>
              <option value="private">Riêng tư</option>
              <option value="friends">Bạn thân</option>
              <option value="public">Công khai</option>
              <option value="draft">Bản nháp</option>
            </select>
          </div>

          <div className="lg:col-span-2">
            <select
              value={moodFilter}
              onChange={(e) => setMoodFilter(e.target.value)}
              aria-label="Lọc theo cảm xúc"
              className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-xs text-[#18221E] dark:text-[#EEF3F0]"
            >
              <option value="">Tất cả cảm xúc</option>
              {MOOD_LIST.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.emoji} {m.label}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              aria-label="Từ ngày"
              className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-xs font-mono-nums text-[#18221E] dark:text-[#EEF3F0]"
            />
          </div>

          <div className="lg:col-span-2">
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              aria-label="Đến ngày"
              className="w-full px-3 py-2.5 min-h-[42px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-xs font-mono-nums text-[#18221E] dark:text-[#EEF3F0]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setFavoriteOnly((v) => !v)}
              className={`px-3.5 py-1.5 min-h-[36px] rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                favoriteOnly
                  ? 'bg-[#B55654] text-white border-[#B55654]'
                  : 'site-hairline text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${favoriteOnly ? 'fill-current' : ''}`} />
              <span>Yêu thích</span>
            </button>

            {allTags.length > 0 && (
              <select
                value={tagFilter}
                onChange={(e) => setTagFilter(e.target.value)}
                aria-label="Lọc theo thẻ"
                className="px-3 py-1.5 min-h-[36px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-xs text-[#18221E] dark:text-[#EEF3F0]"
              >
                <option value="">Tất cả thẻ</option>
                {allTags.map((t) => (
                  <option key={t} value={t}>
                    #{t}
                  </option>
                ))}
              </select>
            )}
          </div>

          {(query || moodFilter || tagFilter || visibilityFilter || fromDate || toDate || favoriteOnly) && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setMoodFilter('');
                setTagFilter('');
                setVisibilityFilter('');
                setFromDate('');
                setToDate('');
                setFavoriteOnly(false);
              }}
              className="text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:underline"
            >
              Xóa bộ lọc
            </button>
          )}
        </div>
      </section>

      {/* Electronic Journal Timeline OR Monthly Calendar */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={`${viewMode}-${loading ? 'loading' : loadError && entries.length === 0 ? 'error' : viewMode === 'calendar' ? 'calendar' : visibleEntries.length === 0 ? 'empty' : 'list'}-${viewMode === 'calendar' ? 'all' : `${visibilityFilter}-${moodFilter}-${favoriteOnly ? 'fav' : 'all'}-${tagFilter}`}`}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        >
      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-36 rounded-2xl site-paper-sheet border animate-pulse"
            />
          ))}
        </div>
      ) : loadError && entries.length === 0 ? (
        <div className="site-paper-sheet rounded-2xl border p-8 sm:p-10 text-center space-y-3">
          <AlertCircle className="w-7 h-7 text-[#B55654] dark:text-[#E58E87] mx-auto" />
          <p className="text-sm text-[#B55654] dark:text-[#E58E87]">{loadError}</p>
          <button
            type="button"
            onClick={() => void fetchMemories(false)}
            className="px-4 py-2 min-h-[40px] rounded-xl site-btn-primary text-xs font-medium"
          >
            Thử tải lại
          </button>
        </div>
      ) : viewMode === 'calendar' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Monthly Grid */}
          <div className="lg:col-span-7 site-paper-sheet rounded-2xl border p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                Tháng {calendarCells.monthNumber}, {calendarCells.year}
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => shiftCalendarMonth(-1)}
                  className="p-2 min-w-[36px] min-h-[36px] rounded-xl border site-hairline text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] flex items-center justify-center transition-colors"
                  aria-label="Tháng trước"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCalendarMonth(todayIso.slice(0, 7));
                    setSelectedCalendarDate(todayIso);
                  }}
                  className="px-3 py-1.5 min-h-[36px] rounded-xl border site-hairline text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors"
                >
                  Hôm nay
                </button>
                <button
                  type="button"
                  onClick={() => shiftCalendarMonth(1)}
                  className="p-2 min-w-[36px] min-h-[36px] rounded-xl border site-hairline text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] flex items-center justify-center transition-colors"
                  aria-label="Tháng sau"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-medium text-[#6E7D76] dark:text-[#9EB0A8] pb-1">
              {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((dow) => (
                <div key={dow} className="py-1">
                  {dow}
                </div>
              ))}
            </div>

            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={calendarMonth}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3, transition: { duration: 0.1 } }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="grid grid-cols-7 gap-1.5"
              >
                {calendarCells.cells.map((cell, i) => {
                  if (!cell.date || !cell.day) {
                    return <div key={`empty-${i}`} className="h-14 sm:h-16" />;
                  }
                  const dayEntries = entriesByDate.get(cell.date) || [];
                  const isSelected = selectedCalendarDate === cell.date;
                  const isToday = cell.date === todayIso;
                  const dots = dayEntries
                    .slice(0, 3)
                    .map((e) => (e.moods[0] && MOOD_MAP[e.moods[0]] ? MOOD_MAP[e.moods[0]].dotColor : '#4C7E6D'));

                  return (
                    <button
                      key={cell.date}
                      type="button"
                      onClick={() => setSelectedCalendarDate(cell.date!)}
                      className={`h-14 sm:h-16 rounded-xl border p-1.5 flex flex-col items-center justify-between transition-[border-color,background-color,box-shadow] duration-150 ${
                        isSelected
                          ? 'border-[#4C7E6D] dark:border-[#62B89A] bg-[#EAF2EE]/80 dark:bg-[#1D2C27] ring-1 ring-[#4C7E6D]/30'
                          : dayEntries.length > 0
                            ? 'site-hairline bg-[#F6F8F7]/80 dark:bg-[#161D1B] hover:border-[#4C7E6D]/60'
                            : 'border-transparent hover:bg-[#EBF0ED]/60 dark:hover:bg-[#222B28]/60'
                      }`}
                    >
                      <span
                        className={`text-xs font-mono-nums leading-none px-1.5 py-0.5 rounded-full ${
                          isToday
                            ? 'bg-[#4C7E6D] text-white font-semibold'
                            : 'text-[#18221E] dark:text-[#EEF3F0]'
                        }`}
                      >
                        {cell.day}
                      </span>

                      <div className="flex items-center justify-center gap-1 min-h-[10px]">
                        {dots.map((color, dotIdx) => (
                          <span
                            key={dotIdx}
                            className="w-1.5 h-1.5 rounded-full"
                            style={{ backgroundColor: color }}
                          />
                        ))}
                      </div>
                    </button>
                  );
                })}
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Selected Day Panel */}
          <div className="lg:col-span-5 site-paper-sheet rounded-2xl border p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3 pb-3 border-b site-hairline">
              <div>
                <p className="text-[11px] font-medium text-[#4C7E6D] dark:text-[#62B89A]">
                  Nhật ký trong ngày
                </p>
                <h3 className="font-serif-display text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  {formatVietnameseDateFull(selectedCalendarDate)}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => navigate('diary', { prefillDate: selectedCalendarDate })}
                className="px-3 py-2 min-h-[36px] rounded-xl site-btn-primary text-xs font-medium inline-flex items-center gap-1.5 shrink-0"
              >
                <PenLine className="w-3.5 h-3.5" />
                <span>Viết ngày này</span>
              </button>
            </div>

            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={selectedCalendarDate}
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3, transition: { duration: 0.1 } }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              >
                {selectedDayEntries.length === 0 ? (
                  <div className="py-8 text-center space-y-2">
                    <p className="text-sm text-[#52605A] dark:text-[#9EB0A8]">
                      Chưa có trang viết nào trong ngày này.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {selectedDayEntries.map((entry) => {
                      const isVeiled = entry.visibility === 'private' && !revealedPrivateIds[entry.id];
                      const moodText = entry.moods
                        .map((m) => (MOOD_MAP[m] ? `${MOOD_MAP[m].emoji} ${MOOD_MAP[m].label}` : m))
                        .join(' · ');
                      return (
                        <div
                          key={entry.id}
                          className="p-4 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="font-serif-display text-base font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                              {entry.title || 'Trang nhật ký không tiêu đề'}
                            </h4>
                            <button
                              type="button"
                              onClick={() => {
                                setDeletedReadingNotice(null);
                                setReadingEntry(entry);
                              }}
                              className="text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:underline shrink-0"
                            >
                              Đọc
                            </button>
                          </div>
                          {moodText && (
                            <p className="text-[11px] text-[#52605A] dark:text-[#9EB0A8]">
                              {moodText}
                            </p>
                          )}
                          <p className="text-xs text-[#52605A] dark:text-[#9EB0A8] line-clamp-2">
                            {isVeiled ? 'Bài viết riêng tư đang được ẩn — nhấn Đọc để mở.' : entry.content}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      ) : visibleEntries.length === 0 ? (
        <div className="site-paper-sheet rounded-2xl border p-8 sm:p-12 text-center">
          <div className="max-w-xs mx-auto aspect-4/3 rounded-2xl overflow-hidden border site-hairline mb-6">
            <StaticEditorialImage
              src={emptyMemoriesBotanical}
              alt="Kỷ niệm đang chờ được lưu giữ"
              className="w-full h-full object-cover"
            />
          </div>
          <h2 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
            Chưa có kỷ niệm nào phù hợp
          </h2>
          <p className="mt-2 text-sm text-[#52605A] dark:text-[#9EB0A8] max-w-md mx-auto">
            Các bài nhật ký bạn viết sẽ hiển thị theo dòng thời gian tại đây.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate('diary')}
              className="px-5 py-2.5 min-h-[42px] rounded-xl site-btn-primary text-xs font-medium transition-colors"
            >
              Viết nhật ký
            </button>
            {hiddenShortCount > 0 && (
              <button
                type="button"
                onClick={() => setShowShortNotes(true)}
                className="px-4 py-2.5 min-h-[42px] rounded-xl border site-hairline text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
              >
                Hiện {hiddenShortCount} ghi chú rất ngắn
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="relative pl-5 sm:pl-8 space-y-5 sm:space-y-6 before:content-[''] before:absolute before:left-2 sm:before:left-3 before:top-4 before:bottom-4 before:w-px before:bg-[#DCE4DF] dark:before:bg-[#2B3632]">
            {paginatedTimelineEntries.map((entry, idx) => {
            const firstMood = entry.moods[0] ? MOOD_MAP[entry.moods[0]] : null;
            const moodText = entry.moods
              .map((m) => (MOOD_MAP[m] ? `${MOOD_MAP[m].emoji} ${MOOD_MAP[m].label}` : m))
              .join(' · ');
            const isPrivateVeiled = entry.visibility === 'private' && !revealedPrivateIds[entry.id];
            const VisIcon =
              entry.visibility === 'public'
                ? Globe2
                : entry.visibility === 'friends'
                  ? Globe2
                  : entry.visibility === 'draft'
                    ? FileEdit
                    : Lock;
            const visText =
              entry.visibility === 'public'
                ? 'Công khai'
                : entry.visibility === 'friends'
                  ? 'Bạn thân'
                  : entry.visibility === 'draft'
                    ? 'Bản nháp'
                    : 'Riêng tư';

            return (
              <motion.article
                key={entry.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.22,
                  delay: Math.min(idx, 5) * 0.025,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="relative site-paper-sheet site-card-hover rounded-2xl border p-4 sm:p-7 hover:border-[#B5C6BD] dark:hover:border-[#3A4A43]"
              >
                <span
                  aria-hidden="true"
                  style={{ backgroundColor: firstMood ? firstMood.dotColor : '#4C7E6D' }}
                  className="absolute -left-[17px] sm:-left-[23px] top-6 sm:top-7 w-2.5 h-2.5 rounded-full ring-4 ring-[var(--bg-canvas)]"
                />

                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#52605A] dark:text-[#9EB0A8]">
                      <span className="inline-flex items-center gap-1 font-mono-nums">
                        <Calendar className="w-3.5 h-3.5 text-[#6E7D76] dark:text-[#9EB0A8]" />
                        {formatVietnameseDateFull(entry.entryDate)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        <VisIcon className="w-3 h-3" />
                        {visText}
                      </span>
                      {moodText && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{moodText}</span>
                        </>
                      )}
                      {entry.tags.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#4C7E6D] dark:text-[#62B89A]">
                            {entry.tags.map((t) => `#${t}`).join(' ')}
                          </span>
                        </>
                      )}
                    </div>

                    <h2 className="mt-2 font-serif-display text-xl sm:text-2xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                      {entry.title || 'Trang nhật ký không tiêu đề'}
                    </h2>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleFavorite(entry)}
                      className={`p-2 min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-colors ${
                        entry.isFavorite
                          ? 'text-[#B55654] dark:text-[#E58E87] bg-[#FDF5F4] dark:bg-[#332020]'
                          : 'text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]'
                      }`}
                      aria-label={entry.isFavorite ? 'Bỏ yêu thích' : 'Đánh dấu yêu thích'}
                    >
                      <Heart className={`w-4 h-4 ${entry.isFavorite ? 'fill-current' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('diary', { editEntryId: entry.id })}
                      className="p-2 min-w-[40px] min-h-[40px] rounded-xl text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] flex items-center justify-center transition-colors"
                      aria-label="Chỉnh sửa nhật ký"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteEntry(entry)}
                      className="p-2 min-w-[40px] min-h-[40px] rounded-xl text-[#B55654] dark:text-[#E58E87] hover:bg-[#FDF5F4] dark:hover:bg-[#332020] flex items-center justify-center transition-colors"
                      aria-label="Xóa nhật ký"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <AnimatePresence mode="wait" initial={false}>
                  {isPrivateVeiled ? (
                    <motion.div
                      key="veiled"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0, transition: { duration: 0.1 } }}
                      transition={{ duration: 0.18 }}
                      className="mt-4 p-4 rounded-2xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline flex flex-wrap items-center justify-between gap-3"
                    >
                      <span className="text-xs text-[#52605A] dark:text-[#9EB0A8] inline-flex items-center gap-2">
                        <Lock className="w-3.5 h-3.5" />
                        Bài viết riêng tư đang được ẩn nội dung
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedPrivateIds((prev) => ({ ...prev, [entry.id]: true }))
                        }
                        className="text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:underline"
                      >
                        Hiện nội dung
                      </button>
                    </motion.div>
                  ) : (
                    <motion.div
                      key="revealed"
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, transition: { duration: 0.1 } }}
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                    >
                      <p className="mt-3 reading-prose text-[#3E4C46] dark:text-[#CFDAD4] line-clamp-4 whitespace-pre-wrap">
                        {entry.content}
                      </p>

                      {entry.images.length > 0 && (
                        <div className="mt-4 flex gap-2.5 overflow-x-auto pb-1">
                          {entry.images.map((img) => (
                            <div
                              key={img.id}
                              className="w-24 h-20 rounded-xl overflow-hidden border site-hairline shrink-0"
                            >
                              <ProtectedImage
                                mediaId={img.id}
                                alt={img.originalName}
                                className="w-full h-full object-cover"
                              />
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="mt-4 flex items-center justify-between text-xs text-[#52605A] dark:text-[#9EB0A8]">
                        <span className="font-mono-nums">{entry.wordCount} từ</span>
                        <button
                          type="button"
                          onClick={() => {
                            setDeletedReadingNotice(null);
                            setReadingEntry(entry);
                          }}
                          className="font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:underline"
                        >
                          Đọc toàn bộ
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.article>
            );
          })}
          </div>
          {remainingTimelineCount > 0 && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + 20)}
                className="px-5 py-2.5 min-h-[42px] rounded-xl border site-hairline bg-white/80 dark:bg-[#19201E] text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors"
              >
                Xem thêm kỷ niệm ({remainingTimelineCount} bài nữa)
              </button>
            </div>
          )}
          {hiddenShortCount > 0 && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => setShowShortNotes(true)}
                className="text-xs text-[#6E7D76] dark:text-[#9EB0A8] hover:underline"
              >
                Hiện thêm {hiddenShortCount} ghi chú thử nghiệm rất ngắn
              </button>
            </div>
          )}
        </div>
      )}
        </motion.div>
      </AnimatePresence>
        </>
      )}
      </div>

      {/* Electronic Book Reading Modal */}
      <AnimatePresence>
        {readingEntry && !isVaultLocked && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="memories-print-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
            onClick={() => {
              setReadingEntry(null);
              setDeletedReadingNotice(null);
            }}
          >
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.985 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              className={`memories-print-sheet w-full ${getReadingWidthClass(readingPrefs.maxWidth)} max-h-[92dvh] sm:max-h-[88dvh] overflow-y-auto overscroll-contain rounded-t-2xl sm:rounded-2xl bg-[#FFFFFF] dark:bg-[#19201E] border site-hairline p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-8 lg:p-10 shadow-xl shadow-black/15`}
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
                      setReadingEntry(null);
                      setDeletedReadingNotice(null);
                      fetchMemories(false);
                    }}
                    className="px-5 py-2.5 min-h-[42px] rounded-xl site-btn-primary text-xs font-medium"
                  >
                    Đóng &amp; cập nhật danh sách
                  </button>
                </div>
              ) : (
                <>
              <div className="flex items-start justify-between gap-4 pb-5 border-b site-hairline">
                <div>
                  <p className="text-xs font-mono-nums text-[#52605A] dark:text-[#9EB0A8]">
                    {formatVietnameseDateFull(readingEntry.entryDate)}
                    {' · '}
                    {readingEntry.visibility === 'public'
                      ? 'Công khai'
                      : readingEntry.visibility === 'friends'
                        ? 'Bạn thân'
                        : readingEntry.visibility === 'draft'
                          ? 'Bản nháp'
                          : 'Riêng tư'}
                  </p>
                  <h2 className="mt-1.5 font-serif-display text-2xl sm:text-3xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                    {readingEntry.title || 'Trang nhật ký không tiêu đề'}
                  </h2>
                  {readingEntry.moods.length > 0 && (
                    <p className="mt-2 text-sm text-[#52605A] dark:text-[#9EB0A8]">
                      {readingEntry.moods
                        .map((m) => (MOOD_MAP[m] ? `${MOOD_MAP[m].emoji} ${MOOD_MAP[m].label}` : m))
                        .join(' · ')}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setReadingEntry(null);
                    setDeletedReadingNotice(null);
                  }}
                  className="memories-print-actions p-2 rounded-xl text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
                  aria-label="Đóng trang đọc"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="py-6 reading-prose text-[#18221E] dark:text-[#EEF3F0] whitespace-pre-wrap">
                {readingEntry.content}
              </div>

              {readingEntry.images.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-6">
                  {readingEntry.images.map((img) => (
                    <div
                      key={img.id}
                      className="rounded-2xl overflow-hidden border site-hairline"
                    >
                      <ProtectedImage
                        mediaId={img.id}
                        alt={img.originalName}
                        className="w-full h-56 object-cover"
                      />
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-5 border-t site-hairline flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-[#6E7D76] dark:text-[#9EB0A8]">
                  {readingEntry.tags.map((t) => `#${t}`).join(' ')}
                </span>
                <div className="memories-print-actions flex flex-wrap items-center gap-2">
                  {readingEntry.visibility === 'public' && !readingEntry.hiddenByAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        const id = readingEntry.id;
                        setReadingEntry(null);
                        setDeletedReadingNotice(null);
                        openCommunityPost(id);
                      }}
                      className="px-3.5 py-2 min-h-[40px] rounded-xl border site-hairline text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                      <span>
                        Xem bình luận
                        {typeof readingEntry.commentsCount === 'number' && readingEntry.commentsCount > 0
                          ? ` (${readingEntry.commentsCount})`
                          : ''}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-3.5 py-2 min-h-[40px] rounded-xl border site-hairline text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors"
                  >
                    <Printer className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                    <span>In / Lưu PDF</span>
                  </button>
                  <button
                    type="button"
                    disabled={exportingCard}
                    onClick={async () => {
                      setExportingCard(true);
                      try {
                        await exportQuoteCardPng({
                          title: readingEntry.title,
                          content: readingEntry.content,
                          authorName: user?.displayName || 'Góc Riêng',
                          entryDate: readingEntry.entryDate,
                          moods: readingEntry.moods,
                          siteName: branding.siteName,
                        });
                        showToast('Đã tải xuống thẻ ảnh kỷ niệm PNG.', 'success');
                      } catch (err) {
                        showToast(
                          err instanceof Error ? err.message : 'Không thể xuất thẻ kỷ niệm.',
                          'error'
                        );
                      } finally {
                        setExportingCard(false);
                      }
                    }}
                    className="px-3.5 py-2 min-h-[40px] rounded-xl border site-hairline text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                    <span>{exportingCard ? 'Đang tạo ảnh...' : 'Tải thẻ ảnh'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleFavorite(readingEntry)}
                    className="px-3.5 py-2 min-h-[40px] rounded-xl border site-hairline text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors"
                  >
                    <Heart
                      className={`w-3.5 h-3.5 ${
                        readingEntry.isFavorite ? 'fill-[#C9685D] text-[#C9685D] dark:fill-[#E58E87] dark:text-[#E58E87]' : ''
                      }`}
                    />
                    <span>{readingEntry.isFavorite ? 'Đã thích' : 'Yêu thích'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const id = readingEntry.id;
                      setReadingEntry(null);
                      navigate('diary', { editEntryId: id });
                    }}
                    className="px-4 py-2 min-h-[40px] rounded-xl site-btn-primary text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Chỉnh sửa</span>
                  </button>
                </div>
              </div>
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* PIN Configuration Modal */}
      <AnimatePresence>
        {showPinModal && user && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
            onClick={() => setShowPinModal(false)}
          >
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.985 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              className="w-full max-w-md rounded-t-2xl sm:rounded-2xl bg-[#FFFFFF] dark:bg-[#19201E] border site-hairline p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-7 shadow-xl shadow-black/15 space-y-5"
            >
              <div className="flex items-start justify-between gap-3 pb-4 border-b site-hairline">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#EAF2EE] dark:bg-[#1D2C27] text-[#4C7E6D] dark:text-[#62B89A] flex items-center justify-center shrink-0">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                      {hasPin ? 'Quản lý mã PIN Kỷ niệm' : 'Đặt mã PIN bảo vệ Kỷ niệm'}
                    </h2>
                    <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">
                      Khóa cục bộ trên trình duyệt này bằng mã 4–6 chữ số.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPinModal(false)}
                  className="p-2 rounded-xl text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
                  aria-label="Đóng cửa sổ mã PIN"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {hasPin && (
                <div
                  role="tablist"
                  aria-label="Tùy chọn mã PIN"
                  className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={pinMode === 'change'}
                    onClick={() => {
                      setPinMode('change');
                      setPinModalError(null);
                    }}
                    className={`relative px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                      pinMode === 'change'
                        ? 'text-[#18221E] dark:text-[#EEF3F0]'
                        : 'text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0]'
                    }`}
                  >
                    {pinMode === 'change' && (
                      <motion.span
                        layoutId="memories-pin-mode-pill"
                        transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                        className="absolute inset-0 rounded-lg bg-white dark:bg-[#24302C] shadow-xs"
                      />
                    )}
                    <span className="relative z-10">Đổi mã PIN</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={pinMode === 'remove'}
                    onClick={() => {
                      setPinMode('remove');
                      setPinModalError(null);
                    }}
                    className={`relative px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                      pinMode === 'remove'
                        ? 'text-[#B55654] dark:text-[#E58E87]'
                        : 'text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0]'
                    }`}
                  >
                    {pinMode === 'remove' && (
                      <motion.span
                        layoutId="memories-pin-mode-pill"
                        transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                        className="absolute inset-0 rounded-lg bg-white dark:bg-[#24302C] shadow-xs"
                      />
                    )}
                    <span className="relative z-10">Gỡ mã PIN</span>
                  </button>
                </div>
              )}

              <form onSubmit={handleSubmitPinModal} className="space-y-3.5">
                {(pinMode === 'change' || pinMode === 'remove') && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[#52605A] dark:text-[#9EB0A8]">
                      Mã PIN hiện tại
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={6}
                      value={currentPinInput}
                      onChange={(e) => setCurrentPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="Nhập mã PIN hiện tại..."
                      className="w-full px-3.5 py-2.5 min-h-[42px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm font-mono-nums tracking-widest text-[#18221E] dark:text-[#EEF3F0] focus:outline-none focus:border-[#4C7E6D]"
                    />
                  </div>
                )}

                {pinMode !== 'remove' && (
                  <>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium text-[#52605A] dark:text-[#9EB0A8]">
                        {pinMode === 'change' ? 'Mã PIN mới (4–6 chữ số)' : 'Mã PIN (4–6 chữ số)'}
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={6}
                        value={newPinInput}
                        onChange={(e) => setNewPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="Ví dụ: 2409"
                        className="w-full px-3.5 py-2.5 min-h-[42px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm font-mono-nums tracking-widest text-[#18221E] dark:text-[#EEF3F0] focus:outline-none focus:border-[#4C7E6D]"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium text-[#52605A] dark:text-[#9EB0A8]">
                        Xác nhận lại mã PIN
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={6}
                        value={confirmPinInput}
                        onChange={(e) => setConfirmPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="Nhập lại mã PIN..."
                        className="w-full px-3.5 py-2.5 min-h-[42px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm font-mono-nums tracking-widest text-[#18221E] dark:text-[#EEF3F0] focus:outline-none focus:border-[#4C7E6D]"
                      />
                    </div>
                  </>
                )}

                {pinModalError && (
                  <p className="text-xs text-[#B55654] dark:text-[#E58E87]">{pinModalError}</p>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowPinModal(false)}
                    className="px-4 py-2 min-h-[40px] rounded-xl border site-hairline text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={savingPinModal}
                    className={`px-4 py-2 min-h-[40px] rounded-xl text-xs font-medium text-white disabled:opacity-50 transition-colors ${
                      pinMode === 'remove'
                        ? 'bg-[#B55654] hover:bg-[#A54B49]'
                        : 'site-btn-primary'
                    }`}
                  >
                    {savingPinModal
                      ? 'Đang lưu...'
                      : pinMode === 'remove'
                        ? 'Gỡ mã PIN'
                        : pinMode === 'change'
                          ? 'Cập nhật PIN'
                          : 'Bật khóa PIN'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
