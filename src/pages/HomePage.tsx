import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  PenLine,
  Mic,
  BookOpen,
  Music,
  Play,
  Pause,
  Lock,
  ArrowRight,
  Globe2,
  Heart,
  MessageCircle,
  Box,
  Shuffle,
  CloudSun,
  Calendar,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { formatVietnameseDateFull } from '../lib/api';
import { getFriendlyFirebaseErrorMessage } from '../lib/firebase';
import { fetchCommunityFeed, fetchMyDiaryEntries } from '../lib/firebaseService';
import heroCalmRoom from '../assets/images/hero_calm_room_1796570445553.webp';
import musicCalmCorner from '../assets/images/music_calm_corner_1796570445624.webp';
import {
  DAILY_QUOTES,
  getQuoteForDate,
  MOOD_MAP,
  type CommunityPost,
  type DiaryEntry,
  type MoodId,
} from '../shared/moods';
import { isLikelyTestNoiseEntry } from '../shared/contentFilter';
import { PublicMediaImage, StaticEditorialImage, UserAvatar } from '../components/AuthMedia';
import { ChillGallerySection } from '../components/ChillGallerySection';
import { MindfulRitualsSection } from '../components/MindfulRitualsSection';
import { RefreshButton } from '../components/RefreshButton';
import { HomeWeatherPreviewCard } from '../components/HomeWeatherPreviewCard';
import { IdeaSubmissionSection } from '../components/IdeaFeedback';

function getCalmSalutation(hour: number): string {
  if (hour >= 5 && hour < 11) return 'Chào buổi sáng';
  if (hour >= 11 && hour < 14) return 'Chào buổi trưa';
  if (hour >= 14 && hour < 18) return 'Chào buổi chiều';
  return 'Chào buổi tối';
}

export function HomePage() {
  const {
    user,
    navigate,
    openAuthModal,
    branding,
    appearance,
    siteTracks,
    currentTrack,
    isPlaying,
    togglePlay,
    communityVersion,
    profileVersion,
    refreshSiteConfig,
    refreshSiteMusic,
    refreshAmbientMusic,
    refreshNotifications,
    openCommunityPost,
  } = useApp();

  const [now] = useState(() => new Date());
  const [quoteShift, setQuoteShift] = useState(0);
  const [recentEntries, setRecentEntries] = useState<DiaryEntry[]>([]);
  const [communityHighlights, setCommunityHighlights] = useState<CommunityPost[]>([]);
  const [loadingPersonal, setLoadingPersonal] = useState(false);
  const [loadingCommunity, setLoadingCommunity] = useState(true);
  const [communityError, setCommunityError] = useState<string | null>(null);

  const communitySeqRef = useRef(0);
  const personalSeqRef = useRef(0);

  const fetchCommunityHighlights = useCallback(
    async (silent = false, options?: { throwOnError?: boolean }) => {
      const reqSeq = ++communitySeqRef.current;
      setCommunityError(null);
      if (!silent) {
        setCommunityHighlights((prev) => {
          if (prev.length === 0) setLoadingCommunity(true);
          return prev;
        });
      }
      try {
        const res = await fetchCommunityFeed({
          viewerId: user?.id ?? null,
          tab: 'latest',
          limit: 3,
        });
        if (reqSeq !== communitySeqRef.current) return;
        setCommunityHighlights(res.posts);
      } catch (err) {
        if (reqSeq !== communitySeqRef.current) return;
        setCommunityError(
          getFriendlyFirebaseErrorMessage(err, 'Không thể tải bài viết cộng đồng.')
        );
        if (options?.throwOnError) throw err;
      } finally {
        if (reqSeq === communitySeqRef.current) setLoadingCommunity(false);
      }
    },
    [user?.id]
  );

  const fetchRecentEntries = useCallback(
    async (silent = false, options?: { throwOnError?: boolean }) => {
      if (!user) {
        setRecentEntries([]);
        setLoadingPersonal(false);
        return;
      }
      const reqSeq = ++personalSeqRef.current;
      if (!silent) {
        setRecentEntries((prev) => {
          if (prev.length === 0) setLoadingPersonal(true);
          return prev;
        });
      }
      try {
        const entries = await fetchMyDiaryEntries(user.id, { maxCount: 6 });
        if (reqSeq !== personalSeqRef.current) return;
        setRecentEntries(entries);
      } catch (err) {
        if (reqSeq !== personalSeqRef.current) return;
        if (options?.throwOnError) throw err;
      } finally {
        if (reqSeq === personalSeqRef.current) setLoadingPersonal(false);
      }
    },
    [user]
  );

  useEffect(() => {
    fetchCommunityHighlights(communityHighlights.length > 0);
  }, [user?.id, communityVersion, profileVersion, fetchCommunityHighlights]);

  useEffect(() => {
    fetchRecentEntries(recentEntries.length > 0);
  }, [user?.id, communityVersion, fetchRecentEntries]);

  const handleRefreshHome = useCallback(async () => {
    const tasks: Promise<unknown>[] = [
      fetchCommunityHighlights(false, { throwOnError: true }),
      refreshSiteConfig({ throwOnError: true }),
      refreshSiteMusic({ throwOnError: true }),
      refreshAmbientMusic({ throwOnError: true }),
    ];
    if (user) {
      tasks.push(fetchRecentEntries(false, { throwOnError: true }));
      tasks.push(refreshNotifications({ silent: true, throwOnError: true }));
    }
    await Promise.all(tasks);
  }, [
    fetchCommunityHighlights,
    fetchRecentEntries,
    refreshAmbientMusic,
    refreshNotifications,
    refreshSiteConfig,
    refreshSiteMusic,
    user,
  ]);

  const hasCustomBg = appearance.homeBgType !== 'default';
  const baseQuote = getQuoteForDate(now);
  const baseIndex = DAILY_QUOTES.findIndex((q) => q.text === baseQuote.text);
  const quote = DAILY_QUOTES[((baseIndex >= 0 ? baseIndex : 0) + quoteShift) % DAILY_QUOTES.length];
  const salutation = getCalmSalutation(now.getHours());
  const dateLabel = now.toLocaleDateString('vi-VN', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  const cleanRecentEntries = recentEntries.filter((entry) => !isLikelyTestNoiseEntry(entry));

  const recentMoods: { mood: MoodId; date: string }[] = [];
  const seenMoodDates = new Set<string>();
  for (const entry of cleanRecentEntries.slice(0, 7)) {
    for (const m of entry.moods) {
      const key = `${entry.entryDate}-${m}`;
      if (!seenMoodDates.has(key) && recentMoods.length < 6) {
        seenMoodDates.add(key);
        recentMoods.push({ mood: m, date: entry.entryDate });
      }
    }
  }

  const latestEntries = cleanRecentEntries.slice(0, 3);

  const throwbackInfo = useMemo(() => {
    if (cleanRecentEntries.length === 0) return null;
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const todayMmDd = todayIso.slice(5);
    const exact = cleanRecentEntries.find(
      (e) => e.entryDate.slice(5) === todayMmDd && e.entryDate !== todayIso
    );
    if (exact) {
      return { entry: exact, isExactAnniversary: true };
    }
    const sevenDaysAgo = new Date(now);
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const cutoffIso = `${sevenDaysAgo.getFullYear()}-${String(sevenDaysAgo.getMonth() + 1).padStart(2, '0')}-${String(sevenDaysAgo.getDate()).padStart(2, '0')}`;
    const olderFavorite = cleanRecentEntries.find(
      (e) => e.isFavorite && e.entryDate <= cutoffIso
    );
    if (olderFavorite) {
      return { entry: olderFavorite, isExactAnniversary: false };
    }
    const olderEntry = cleanRecentEntries.find((e) => e.entryDate <= cutoffIso);
    if (olderEntry) {
      return { entry: olderEntry, isExactAnniversary: false };
    }
    return null;
  }, [cleanRecentEntries, now]);

  const writingRhythm = useMemo(() => {
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const currentMonthPrefix = todayIso.slice(0, 7);
    const writtenDates = new Set(cleanRecentEntries.map((e) => e.entryDate).filter(Boolean));
    const wroteToday = writtenDates.has(todayIso);
    const thisMonthCount = cleanRecentEntries.filter((e) =>
      e.entryDate.startsWith(currentMonthPrefix)
    ).length;

    let streakDays = 0;
    const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (!wroteToday) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (true) {
      const iso = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
      if (!writtenDates.has(iso)) break;
      streakDays += 1;
      cursor.setDate(cursor.getDate() - 1);
    }

    return {
      totalCount: cleanRecentEntries.length,
      thisMonthCount,
      streakDays,
      wroteToday,
    };
  }, [cleanRecentEntries, now]);

  return (
    <div className="space-y-10 sm:space-y-12 relative">
      {/* Editorial Hero Split */}
      <section className="grid grid-cols-1 md:grid-cols-12 gap-6 md:gap-8 lg:gap-12 items-center">
        <div
          className={`md:col-span-7 flex flex-col justify-between ${
            hasCustomBg
              ? 'site-paper-sheet rounded-2xl border p-5 sm:p-7 lg:p-9'
              : 'py-1'
          }`}
        >
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="inline-flex items-center gap-2 text-xs tracking-wide text-[#6E7D76] dark:text-[#9EB0A8]">
                <span className="w-5 h-[2px] rounded-full bg-[#4C7E6D] dark:bg-[#62B89A]" aria-hidden="true" />
                <span>
                  {salutation}
                  {user ? `, ${user.displayName}` : ''}
                </span>
                <span aria-hidden="true">·</span>
                <span className="capitalize">{dateLabel}</span>
              </p>
              <RefreshButton
                compact
                onRefresh={handleRefreshHome}
                ariaLabel="Làm mới dữ liệu trang chủ"
              />
            </div>

            <h1 className="mt-3.5 font-serif-display text-3xl sm:text-4xl lg:text-[46px] font-semibold leading-[1.12] tracking-[-0.02em] text-[#18221E] dark:text-[#EEF3F0]">
              {branding.heroGreeting}
            </h1>

            <p className="mt-4 max-w-xl text-sm sm:text-[15px] text-[#52605A] dark:text-[#9EB0A8] leading-relaxed">
              {branding.heroDescription}
            </p>

            {/* Editorial Pull Quote Card */}
            <blockquote className="mt-6 rounded-2xl bg-[#F4F7F5]/95 dark:bg-[#161D1B]/95 border site-hairline px-5 py-4 max-w-xl shadow-2xs">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={quote.text}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -3, transition: { duration: 0.1 } }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                >
                  <p className="font-serif-display italic text-base sm:text-lg leading-relaxed text-[#18221E] dark:text-[#EEF3F0]">
                    “{quote.text}”
                  </p>
                  <footer className="mt-2.5 flex items-center justify-between gap-3 text-xs text-[#6E7D76] dark:text-[#9EB0A8]">
                    <span>{quote.author}</span>
                    <button
                      type="button"
                      onClick={() => setQuoteShift((s) => s + 1)}
                      className="inline-flex items-center gap-1 text-[#4C7E6D] dark:text-[#62B89A] hover:underline whitespace-nowrap"
                    >
                      <Shuffle className="w-3 h-3" />
                      <span>Đổi câu khác</span>
                    </button>
                  </footer>
                </motion.div>
              </AnimatePresence>
            </blockquote>
          </div>

          {/* 2-Tier Editorial Action Hierarchy */}
          <div className="mt-7 space-y-3">
            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => navigate('diary')}
                className="w-full sm:w-auto justify-center px-5 py-3 min-h-[44px] rounded-xl site-btn-primary text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap shadow-xs"
              >
                <PenLine className="w-4 h-4" />
                <span>Viết nhật ký</span>
              </button>

              <button
                type="button"
                onClick={() => navigate('voice')}
                className="flex-1 sm:flex-initial justify-center px-4 py-3 min-h-[44px] rounded-xl bg-[#EBF0ED] dark:bg-[#222B28] hover:bg-[#DDE6E1] dark:hover:bg-[#2B3632] text-[#18221E] dark:text-[#EEF3F0] text-sm font-medium inline-flex items-center gap-2 transition-[transform,background-color] duration-150 active:scale-[0.97] whitespace-nowrap"
              >
                <Mic className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A] shrink-0" />
                <span>Ghi âm giọng nói</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => navigate(user ? 'memories' : 'community')}
                className="px-3 py-1.5 min-h-[34px] rounded-xl border site-hairline bg-white/75 dark:bg-[#19201E]/75 hover:bg-[#EBF0ED]/80 dark:hover:bg-[#222B28] text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0] text-xs font-medium inline-flex items-center gap-1.5 transition-[transform,background-color,color] duration-150 active:scale-[0.97] whitespace-nowrap"
              >
                {user ? (
                  <>
                    <BookOpen className="w-3.5 h-3.5 shrink-0" />
                    <span>Xem kỷ niệm</span>
                  </>
                ) : (
                  <>
                    <Globe2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Đọc bài cộng đồng</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => navigate('sanctuary3d')}
                className="px-3 py-1.5 min-h-[34px] rounded-xl border site-hairline bg-[#EEF4F0]/80 dark:bg-[#1B2522] hover:bg-[#E2EDE7] dark:hover:bg-[#24322E] text-[#18221E] dark:text-[#EEF3F0] text-xs font-medium inline-flex items-center gap-1.5 transition-[transform,background-color] duration-150 active:scale-[0.97] whitespace-nowrap"
              >
                <Box className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A] shrink-0" />
                <span>Không gian 3D</span>
              </button>

              <button
                type="button"
                onClick={() => navigate('weather')}
                className="px-3 py-1.5 min-h-[34px] rounded-xl border site-hairline bg-white/75 dark:bg-[#19201E]/75 hover:bg-[#EBF0ED]/80 dark:hover:bg-[#222B28] text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0] text-xs font-medium inline-flex items-center gap-1.5 transition-[transform,background-color,color] duration-150 active:scale-[0.97] whitespace-nowrap"
              >
                <CloudSun className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A] shrink-0" />
                <span>Thời tiết AI</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right Editorial Image + Understated Audio Strip */}
        <div className="md:col-span-5 space-y-3.5">
          <figure
            className={
              hasCustomBg ? 'site-paper-sheet rounded-2xl border p-3.5' : ''
            }
          >
            <div className="aspect-4/3 w-full rounded-2xl overflow-hidden border site-hairline shadow-md shadow-black/6 dark:shadow-black/30">
              <StaticEditorialImage
                src={heroCalmRoom}
                alt="Góc bàn viết nhật ký buổi sáng"
                className="w-full h-full object-cover"
                fallbackTitle={branding.siteName}
              />
            </div>
            <figcaption className="mt-2.5 text-xs italic text-[#6E7D76] dark:text-[#9EB0A8]">
              “{branding.slogan}”
            </figcaption>
          </figure>

          {/* Compact Shared Audio Corner */}
          <div className="rounded-2xl site-paper-sheet site-card-hover border p-3.5 flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-xl overflow-hidden shrink-0 border site-hairline">
              {currentTrack?.coverMediaId ? (
                <PublicMediaImage
                  mediaId={currentTrack.coverMediaId}
                  alt={currentTrack.title}
                  className="w-full h-full object-cover"
                />
              ) : (
                <StaticEditorialImage
                  src={musicCalmCorner}
                  alt="Góc nghe nhạc thư giãn"
                  className="w-full h-full object-cover"
                />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] text-[#6E7D76] dark:text-[#9EB0A8]">Thư viện nhạc</p>
              <p className="text-sm font-medium text-[#18221E] dark:text-[#EEF3F0] truncate">
                {currentTrack
                  ? currentTrack.title
                  : siteTracks.length > 0
                    ? `${siteTracks.length} bài nhạc`
                    : 'Chưa có nhạc công khai'}
              </p>
              <p className="text-xs text-[#52605A] dark:text-[#9EB0A8] flex items-center gap-1 min-w-0">
                <Music className="w-3 h-3 shrink-0 text-[#4C7E6D] dark:text-[#62B89A]" />
                <span className="truncate">
                  {currentTrack ? currentTrack.artist : 'Trình phát nhạc ở góc dưới'}
                </span>
              </p>
            </div>
            <button
              type="button"
              disabled={siteTracks.length === 0}
              onClick={togglePlay}
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition-[transform,background-color] duration-150 active:scale-[0.96] disabled:opacity-40 ${
                isPlaying
                  ? 'site-btn-primary'
                  : 'bg-[#EBF0ED] dark:bg-[#222B28] hover:bg-[#DDE6E1] dark:hover:bg-[#2B3632] text-[#18221E] dark:text-[#EEF3F0]'
              }`}
              aria-label={isPlaying ? 'Tạm dừng nhạc' : 'Phát nhạc'}
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>
          </div>

          {/* Compact AI Weather Preview */}
          <HomeWeatherPreviewCard />
        </div>
      </section>

      {/* Community Literary Digest */}
      <section
        className={
          hasCustomBg
            ? 'site-paper-sheet rounded-2xl border p-6 sm:p-8'
            : 'pt-8 border-t site-hairline'
        }
      >
        <div className="flex flex-wrap items-end justify-between gap-3 mb-7">
          <div>
            <h2 className="font-serif-display text-2xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
              Bài viết mới từ cộng đồng
            </h2>
            <p className="mt-1 text-sm text-[#52605A] dark:text-[#9EB0A8]">
              Những bài viết mới được chia sẻ gần đây.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('community')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:underline whitespace-nowrap min-h-[36px]"
          >
            <span>Xem tất cả</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {loadingCommunity ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-36 rounded-2xl bg-[#EBF0ED]/80 dark:bg-[#222B28] animate-pulse"
              />
            ))}
          </div>
        ) : communityError && communityHighlights.length === 0 ? (
          <div className="py-8 text-center space-y-3">
            <p className="text-sm text-[#B55654] dark:text-[#E58E87]">
              {communityError}
            </p>
            <button
              type="button"
              onClick={() => void fetchCommunityHighlights(false)}
              className="px-4 py-2 min-h-[40px] rounded-xl site-btn-primary text-xs font-medium transition-colors"
            >
              Thử lại
            </button>
          </div>
        ) : communityHighlights.length === 0 ? (
          <div className="py-8 text-center">
            <p className="text-sm text-[#52605A] dark:text-[#9EB0A8]">
              Chưa có bài viết công khai nào.
            </p>
            <button
              type="button"
              onClick={() =>
                user
                  ? navigate('diary')
                  : openAuthModal('Đăng nhập để chia sẻ bài viết lên cộng đồng.')
              }
              className="mt-4 px-4 py-2.5 min-h-[42px] rounded-xl site-btn-primary text-xs font-medium transition-colors"
            >
              Viết bài đầu tiên
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
            {communityHighlights.map((post) => {
              const firstMood = post.moods[0] ? MOOD_MAP[post.moods[0]] : null;
              const moodText = post.moods
                .slice(0, 2)
                .map((m) => (MOOD_MAP[m] ? `${MOOD_MAP[m].emoji} ${MOOD_MAP[m].label}` : m))
                .join(' · ');

              return (
                <article
                  key={post.id}
                  tabIndex={0}
                  onClick={() => openCommunityPost(post.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openCommunityPost(post.id);
                    }
                  }}
                  className="group cursor-pointer site-paper-sheet site-card-hover rounded-2xl border p-5 sm:p-6 flex flex-col justify-between gap-4 hover:border-[#4C7E6D]/45 focus-visible:outline-2 focus-visible:outline-[var(--accent-sage-deep)]"
                >
                  <div>
                    <div className="flex items-center gap-2 text-xs text-[#52605A] dark:text-[#9EB0A8]">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate('profile', { profileUserId: post.author.id });
                        }}
                        className="flex items-center gap-2 min-w-0 text-left group/author hover:underline"
                      >
                        <UserAvatar
                          avatarId={post.author.avatarId}
                          name={post.author.displayName}
                          sizeClass="w-6 h-6"
                          thumb
                        />
                        <span className="font-medium text-[#18221E] dark:text-[#EEF3F0] truncate">
                          {post.author.displayName}
                        </span>
                      </button>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-nums shrink-0">
                        {post.entryDate.split('-').reverse().join('/')}
                      </span>
                    </div>
                    <h3 className="mt-3 font-serif-display text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0] group-hover:text-[#4C7E6D] dark:group-hover:text-[#62B89A] transition-colors line-clamp-2">
                      {post.title}
                    </h3>
                    <p className="mt-2 text-sm text-[#52605A] dark:text-[#9EB0A8] line-clamp-3 leading-relaxed">
                      {post.content}
                    </p>
                  </div>

                  <div className="flex items-center justify-between text-xs text-[#6E7D76] dark:text-[#9EB0A8] pt-3 border-t site-hairline">
                    <span className="inline-flex items-center gap-1.5 truncate">
                      {firstMood && (
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: firstMood.dotColor }}
                          aria-hidden="true"
                        />
                      )}
                      <span className="truncate">{moodText || 'Tâm sự'}</span>
                    </span>
                    <span className="inline-flex items-center gap-3 font-mono-nums shrink-0">
                      <span className="inline-flex items-center gap-1">
                        <Heart className="w-3.5 h-3.5 text-[#C9685D] dark:text-[#E58E87]" />
                        {post.likesCount}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MessageCircle className="w-3.5 h-3.5" />
                        {post.commentsCount}
                      </span>
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Personal Sanctuary Section (Logged-in) OR Gentle Guest Invitation */}
      {user ? (
        <section
          className={
            hasCustomBg
              ? 'site-paper-sheet rounded-2xl border p-5 sm:p-7 lg:p-8 grid grid-cols-1 md:grid-cols-12 gap-8'
              : 'pt-8 border-t site-hairline grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-10'
          }
        >
          {/* Quiet Personal Writing Rhythm Strip (Zero-pill unboxed metadata) */}
          {!loadingPersonal && (
            <div className="md:col-span-12 pb-5 border-b site-hairline flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#52605A] dark:text-[#9EB0A8]">
                <span className="font-medium text-[#18221E] dark:text-[#EEF3F0]">
                  Nhịp viết của bạn
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-nums">
                  {writingRhythm.streakDays > 0
                    ? `Chuỗi ${writingRhythm.streakDays} ngày liên tiếp`
                    : 'Chưa có chuỗi ngày liên tiếp'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-nums">
                  {writingRhythm.thisMonthCount} bài trong tháng này
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-nums">
                  {writingRhythm.totalCount} kỷ niệm đã lưu
                </span>
              </div>

              <div className="text-xs">
                {writingRhythm.wroteToday ? (
                  <span className="text-[#4C7E6D] dark:text-[#62B89A] font-medium">
                    Đã viết trang nhật ký hôm nay
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => navigate('diary')}
                    className="inline-flex items-center gap-1.5 font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:underline"
                  >
                    <PenLine className="w-3.5 h-3.5" />
                    <span>Ghi vài dòng cho hôm nay</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Recent Moods */}
          <div className="md:col-span-5 lg:col-span-4 md:border-r md:pr-6 lg:pr-8 site-hairline">
            <div className="flex items-center justify-between gap-2 mb-5">
              <h2 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                Tâm trạng gần đây
              </h2>
              <button
                type="button"
                onClick={() => navigate('dashboard')}
                className="text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:underline whitespace-nowrap"
              >
                Xem thống kê
              </button>
            </div>

            {loadingPersonal ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-11 rounded-xl bg-[#EBF0ED]/80 dark:bg-[#222B28] animate-pulse"
                  />
                ))}
              </div>
            ) : recentMoods.length === 0 ? (
              <div className="rounded-2xl border site-hairline bg-[#F6F8F7]/85 dark:bg-[#161D1B] p-5 space-y-3">
                <p className="text-sm font-medium text-[#18221E] dark:text-[#EEF3F0]">
                  Chưa có ghi nhận tâm trạng
                </p>
                <p className="text-xs text-[#52605A] dark:text-[#9EB0A8] leading-relaxed">
                  Ghi lại cảm xúc hôm nay để theo dõi nhịp điệu tinh thần theo từng ngày.
                </p>
                <button
                  type="button"
                  onClick={() => navigate('diary')}
                  className="px-4 py-2.5 min-h-[42px] rounded-xl bg-[#EBF0ED] dark:bg-[#222B28] text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#DDE6E1] dark:hover:bg-[#2B3632] inline-flex items-center gap-2 transition-colors"
                >
                  <PenLine className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                  <span>Ghi cảm xúc hôm nay</span>
                </button>
              </div>
            ) : (
              <ul className="divide-y site-hairline">
                {recentMoods.map((item, index) => {
                  const def = MOOD_MAP[item.mood];
                  if (!def) return null;
                  return (
                    <li
                      key={`${item.date}-${item.mood}-${index}`}
                      className="py-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: def.dotColor }}
                          aria-hidden="true"
                        />
                        <span className="text-lg shrink-0" aria-hidden="true">
                          {def.emoji}
                        </span>
                        <span className="text-sm font-medium text-[#18221E] dark:text-[#EEF3F0] truncate">
                          {def.label}
                        </span>
                      </div>
                      <span className="text-xs font-mono-nums text-[#6E7D76] dark:text-[#9EB0A8] shrink-0">
                        {item.date.split('-').reverse().join('/')}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Latest Diary Entries */}
          <div className="md:col-span-7 lg:col-span-8">
            <div className="flex items-center justify-between gap-2 mb-5">
              <h2 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                Nhật ký gần đây
              </h2>
              <button
                type="button"
                onClick={() => navigate('memories')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:underline whitespace-nowrap"
              >
                <span>Tất cả kỷ niệm</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {loadingPersonal ? (
              <div className="space-y-4">
                {[1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-24 rounded-2xl bg-[#EBF0ED]/80 dark:bg-[#222B28] animate-pulse"
                  />
                ))}
              </div>
            ) : latestEntries.length === 0 ? (
              <div className="rounded-2xl border site-hairline bg-[#F6F8F7]/85 dark:bg-[#161D1B] p-6 space-y-3">
                <p className="font-serif-display text-lg font-medium text-[#18221E] dark:text-[#EEF3F0]">
                  Chưa có trang nhật ký nào gần đây
                </p>
                <p className="text-sm text-[#52605A] dark:text-[#9EB0A8] leading-relaxed max-w-md">
                  Viết vài dòng ngắn về ngày hôm nay ở chế độ riêng tư hoặc chia sẻ khi bạn muốn.
                </p>
                <button
                  type="button"
                  onClick={() => navigate('diary')}
                  className="px-5 py-2.5 min-h-[44px] rounded-xl site-btn-primary text-sm font-medium inline-flex items-center gap-2 transition-colors"
                >
                  <PenLine className="w-4 h-4" />
                  <span>Viết nhật ký</span>
                </button>
              </div>
            ) : (
              <div className="divide-y site-hairline">
                {latestEntries.map((entry) => {
                  const moodText = entry.moods
                    .map((m) => (MOOD_MAP[m] ? `${MOOD_MAP[m].emoji} ${MOOD_MAP[m].label}` : m))
                    .join(' · ');
                  const visLabel =
                    entry.visibility === 'public'
                      ? 'Công khai'
                      : entry.visibility === 'friends'
                        ? 'Bạn thân'
                        : entry.visibility === 'draft'
                          ? 'Bản nháp'
                          : 'Riêng tư';

                  return (
                    <article
                      key={entry.id}
                      className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#52605A] dark:text-[#9EB0A8]">
                          <span>{formatVietnameseDateFull(entry.entryDate)}</span>
                          {moodText && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{moodText}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span
                            className={`inline-flex items-center gap-1 ${
                              entry.visibility === 'public'
                                ? 'text-[#4C7E6D] dark:text-[#62B89A] font-medium'
                                : ''
                            }`}
                          >
                            {entry.visibility === 'private' ? (
                              <Lock className="w-3 h-3" />
                            ) : entry.visibility === 'public' ? (
                              <Globe2 className="w-3 h-3" />
                            ) : null}
                            {visLabel}
                          </span>
                        </div>
                        <h3 className="mt-1.5 font-serif-display text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0] truncate">
                          {entry.title || 'Trang nhật ký không tiêu đề'}
                        </h3>
                        <p className="mt-1 text-sm text-[#52605A] dark:text-[#9EB0A8] line-clamp-2 leading-relaxed max-w-2xl">
                          {entry.content}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate('diary', { editEntryId: entry.id })}
                        className="self-start px-3.5 py-2 min-h-[40px] rounded-xl border site-hairline text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors whitespace-nowrap shrink-0"
                      >
                        Mở bài
                      </button>
                    </article>
                  );
                })}
              </div>
            )}

            {throwbackInfo && (
              <div className="mt-6 rounded-2xl border border-[#C5DDD3] dark:border-[#2E4A3F] bg-[#EAF2EE]/65 dark:bg-[#192621] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="min-w-0 space-y-1">
                  <p className="text-[11px] font-medium text-[#4C7E6D] dark:text-[#62B89A] inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {throwbackInfo.isExactAnniversary
                        ? 'Ngày này trước đây'
                        : 'Gợi nhớ từ ngăn kéo kỷ niệm'}
                      {' · '}
                      {formatVietnameseDateFull(throwbackInfo.entry.entryDate)}
                    </span>
                  </p>
                  <h3 className="font-serif-display text-base sm:text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0] truncate">
                    {throwbackInfo.entry.title || 'Trang nhật ký không tiêu đề'}
                  </h3>
                  <p className="text-xs text-[#52605A] dark:text-[#9EB0A8] line-clamp-2">
                    {throwbackInfo.entry.visibility === 'private'
                      ? 'Trang nhật ký riêng tư — mở lại để đọc và chiêm nghiệm.'
                      : throwbackInfo.entry.content}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('memories')}
                  className="self-start sm:self-center px-3.5 py-2 min-h-[38px] rounded-xl border border-[#B5C6BD] dark:border-[#355347] bg-white/80 dark:bg-[#141C1A] text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-white dark:hover:bg-[#1E2A26] inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors"
                >
                  <span>Đọc lại kỷ niệm</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                </button>
              </div>
            )}
          </div>
        </section>
      ) : (
        <section
          className={`${
            hasCustomBg
              ? 'site-paper-sheet rounded-2xl border p-7 sm:p-9'
              : 'py-8 border-y site-hairline'
          } flex flex-col md:flex-row items-start md:items-center justify-between gap-6`}
        >
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A]">
              Góc riêng tư
            </p>
            <h2 className="font-serif-display text-2xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
              Viết nhật ký riêng tư hoặc chia sẻ cùng mọi người
            </h2>
            <p className="text-sm text-[#52605A] dark:text-[#9EB0A8] leading-relaxed">
              Đăng nhập để viết nhật ký, ghi âm giọng nói, theo dõi tâm trạng theo tháng và đọc
              bài từ cộng đồng.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openAuthModal()}
            className="px-6 py-3 min-h-[44px] rounded-xl site-btn-primary text-sm font-medium whitespace-nowrap shrink-0"
          >
            Đăng nhập / Tạo tài khoản
          </button>
        </section>
      )}

      {/* Interactive Mindful Breathing & Gratitude Jar */}
      <MindfulRitualsSection hasCustomBg={hasCustomBg} recentEntries={cleanRecentEntries} />

      {/* Pinterest-Style Chill Gallery */}
      <ChillGallerySection hasCustomBg={hasCustomBg} />

      {/* Member Ideas & Suggestions */}
      <IdeaSubmissionSection hasCustomBg={hasCustomBg} />
    </div>
  );
}
