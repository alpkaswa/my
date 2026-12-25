import { memo, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { autoUpdate, flip, offset, shift, size, useFloating } from '@floating-ui/react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Home,
  Globe2,
  PenLine,
  Mic,
  BarChart3,
  BookOpen,
  Music,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Repeat,
  Repeat1,
  Shuffle,
  Volume2,
  VolumeX,
  ListMusic,
  ShieldCheck,
  User as UserIcon,
  Settings,
  LogOut,
  LogIn,
  ChevronDown,
  ChevronUp,
  Camera,
  Box,
  X,
  AudioLines,
  RotateCcw,
  MessageSquare,
  CloudSun,
  Sun,
  Moon,
  Lightbulb,
  GripVertical,
  CloudRain,
  Waves,
} from 'lucide-react';
import { useApp, useAudioProgress, type PageId } from '../contexts/AppContext';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { formatDuration } from '../lib/api';
import { natureSoundEngine, type NatureSoundMode } from '../lib/natureSound';
import type { SiteMusicTrack } from '../shared/moods';
import { PublicMediaImage, UserAvatar } from './AuthMedia';
import { BrandLogo } from './BrandLogo';
import { NatureSoundBar } from './NatureSoundBar';
import { NotificationBell } from './NotificationBell';
import { PWAInstallButton } from './PWAInstallButton';
import { RefreshButton } from './RefreshButton';
import { AppTooltip } from './ui/Tooltip';

const MusicProgressBar = memo(function MusicProgressBar({
  hasTrack,
  trackDurationFallback,
  onSeek,
}: {
  hasTrack: boolean;
  trackDurationFallback: number;
  onSeek: (time: number) => void;
}) {
  const { currentTime, duration } = useAudioProgress();
  const activeDuration = duration || trackDurationFallback || 0;

  return (
    <div className="flex items-center gap-2 w-full">
      <span className="text-[10px] font-mono-nums text-[#52605A] dark:text-[#9EB0A8] w-8 text-right">
        {formatDuration(currentTime)}
      </span>
      <input
        type="range"
        min={0}
        max={Math.max(1, activeDuration)}
        step={0.5}
        value={currentTime}
        disabled={!hasTrack}
        onChange={(e) => onSeek(Number(e.target.value))}
        className="flex-1 h-1 accent-[var(--accent-sage-deep)] cursor-pointer disabled:opacity-40"
        aria-label="Thanh tiến trình phát nhạc"
      />
      <span className="text-[10px] font-mono-nums text-[#52605A] dark:text-[#9EB0A8] w-8">
        {formatDuration(activeDuration)}
      </span>
    </div>
  );
});

const AmbientLiveStatus = memo(function AmbientLiveStatus({
  trackCount,
  trackDurationFallback,
  ambientLoading,
  ambientIsPlaying,
  ambientHasPaused,
}: {
  trackCount: number;
  trackDurationFallback: number;
  ambientLoading: boolean;
  ambientIsPlaying: boolean;
  ambientHasPaused: boolean;
}) {
  const { ambientCurrentTime, ambientDuration } = useAudioProgress();
  const ambientTotalDur = ambientDuration || trackDurationFallback || 0;

  if (trackCount === 0) return <>Chưa có nhạc nền</>;
  if (ambientLoading) return <>Đang tải âm thanh...</>;
  if (ambientIsPlaying) {
    return (
      <>
        Đang phát nền · {formatDuration(ambientCurrentTime)}
        {ambientTotalDur > 0 ? ` / ${formatDuration(ambientTotalDur)}` : ''}
      </>
    );
  }
  if (ambientHasPaused) {
    return <>Tạm dừng · {formatDuration(ambientCurrentTime)}</>;
  }
  return <>Nhạc nền sẵn sàng</>;
});

function SortableTrackItem({
  track,
  active,
  isPlaying,
  onSelect,
}: {
  track: SiteMusicTrack;
  active: boolean;
  isPlaying: boolean;
  onSelect: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: track.id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={`group flex items-center gap-1 rounded-xl ${
        isDragging
          ? 'relative z-20 bg-white dark:bg-[#222B28] shadow-md shadow-black/15 ring-1 ring-[#4C7E6D]/35'
          : ''
      }`}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Kéo để sắp xếp bài ${track.title}`}
        className="p-1.5 pl-1 text-[#8B9A93] dark:text-[#73857E] hover:text-[#18221E] dark:hover:text-[#EEF3F0] cursor-grab active:cursor-grabbing touch-none shrink-0 rounded-lg focus-visible:outline-2 focus-visible:outline-[#4C7E6D]"
      >
        <GripVertical className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={onSelect}
        className={`flex-1 min-w-0 py-2 pr-2 pl-1 rounded-xl flex items-center gap-2.5 text-left transition-colors ${
          active
            ? 'bg-[#EBF0ED] dark:bg-[#222B28]'
            : 'hover:bg-[#F6F8F7] dark:hover:bg-[#222B28]/60'
        }`}
      >
        <span className="w-8 h-8 rounded-lg overflow-hidden bg-[#EBF0ED] dark:bg-[#222B28] shrink-0 flex items-center justify-center">
          {track.coverMediaId ? (
            <PublicMediaImage
              mediaId={track.coverMediaId}
              alt={track.title}
              className="w-full h-full object-cover"
            />
          ) : (
            <Music className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] truncate">
            {track.title}
          </p>
          <p className="text-[11px] text-[#52605A] dark:text-[#9EB0A8] truncate">
            {track.artist}
          </p>
        </div>
        <span
          className={`text-[11px] font-mono-nums shrink-0 ${
            active && isPlaying
              ? 'text-[#4C7E6D] dark:text-[#62B89A] font-medium'
              : 'text-[#52605A] dark:text-[#9EB0A8]'
          }`}
        >
          {active && isPlaying ? 'Đang phát' : formatDuration(track.durationSeconds)}
        </span>
      </button>
    </li>
  );
}

export function TopNavAndMiniPlayer() {
  const {
    user,
    branding,
    currentPage,
    navigate,
    openAuthModal,
    openAvatarModal,
    openIdeaModal,
    logout,
    guestTheme,
    toggleTheme,
    readingPanelOpen,
    setReadingPanelOpen,
    messagesOpen,
    unreadMessageCount,
    openMessages,
    siteTracks,
    sitePlaylists,
    hasCustomTrackOrder,
    reorderSiteTracks,
    resetSiteTrackOrder,
    currentTrack,
    isPlaying,
    volume,
    repeatMode,
    isShuffle,
    playTrack,
    togglePlay,
    nextTrack,
    prevTrack,
    seekTo,
    setVolume,
    cycleRepeatMode,
    toggleShuffle,
    refreshSiteMusic,
    ambientTracks,
    currentAmbientTrack,
    ambientIsPlaying,
    ambientHasPaused,
    ambientLoading,
    ambientVolume,
    playAmbientTrack,
    toggleAmbientPlay,
    stopAmbientAndReset,
    setAmbientVolume,
    refreshAmbientMusic,
  } = useApp();

  const dndSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleTrackDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      reorderSiteTracks(String(active.id), String(over.id));
    }
  };

  const isDark = guestTheme === 'dark';

  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [desktopNotifOpen, setDesktopNotifOpen] = useState(false);
  const [playlistOpen, setPlaylistOpen] = useState(false);
  const [mobilePlayerOpen, setMobilePlayerOpen] = useState(false);
  const [ambientPanelOpen, setAmbientPanelOpen] = useState(false);
  const [mobileAmbientOpen, setMobileAmbientOpen] = useState(false);
  const [notifCloseKey, setNotifCloseKey] = useState(0);
  const [playerCollapsed, setPlayerCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('gocrieng_player_collapsed_v2') !== '0';
    } catch {
      return true;
    }
  });
  const [ambientCollapsed, setAmbientCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('gocrieng_ambient_collapsed_v2') !== '0';
    } catch {
      return true;
    }
  });
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>('all');
  const [natureMode, setNatureMode] = useState<NatureSoundMode>('off');
  const [natureVolume, setNatureVolume] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('gocrieng_nature_sound_vol'));
      return Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 0.45;
    } catch {
      return 0.45;
    }
  });
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true
  );

  const toggleNatureMode = (target: Exclude<NatureSoundMode, 'off'>) => {
    if (natureMode === target) {
      natureSoundEngine.stop();
      setNatureMode('off');
      return;
    }
    natureSoundEngine.start(target, natureVolume);
    setNatureMode(target);
  };

  const handleNatureVolumeChange = (vol: number) => {
    const clamped = Math.max(0, Math.min(1, vol));
    setNatureVolume(clamped);
    natureSoundEngine.setVolume(clamped);
    try {
      localStorage.setItem('gocrieng_nature_sound_vol', String(clamped));
    } catch {
      // ignore storage quota errors
    }
  };

  useEffect(() => {
    return () => {
      natureSoundEngine.stop();
    };
  }, []);

  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const playlistRef = useRef<HTMLDivElement | null>(null);
  const ambientDockRef = useRef<HTMLDivElement | null>(null);

  const {
    refs: accountFloatingRefs,
    floatingStyles: accountFloatingStyles,
  } = useFloating({
    open: accountMenuOpen,
    onOpenChange: setAccountMenuOpen,
    placement: 'bottom-end',
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(8),
      flip({ padding: 12 }),
      shift({ padding: 12 }),
      size({
        padding: 12,
        apply({ availableHeight, elements }) {
          elements.floating.style.setProperty('--floating-max-h', `${Math.max(220, availableHeight)}px`);
        },
      }),
    ],
  });

  useEffect(() => {
    try {
      localStorage.setItem('gocrieng_player_collapsed_v2', playerCollapsed ? '1' : '0');
    } catch {
      // ignore storage quota errors
    }
  }, [playerCollapsed]);

  useEffect(() => {
    try {
      localStorage.setItem('gocrieng_ambient_collapsed_v2', ambientCollapsed ? '1' : '0');
    } catch {
      // ignore storage quota errors
    }
  }, [ambientCollapsed]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    setAccountMenuOpen(false);
    setPlaylistOpen(false);
    setAmbientPanelOpen(false);
    setMobilePlayerOpen(false);
    setMobileAmbientOpen(false);
    setNotifCloseKey((k) => k + 1);
  }, [currentPage]);

  useEffect(() => {
    if (!readingPanelOpen) return;
    setAccountMenuOpen(false);
    setPlaylistOpen(false);
    setAmbientPanelOpen(false);
    setMobilePlayerOpen(false);
    setMobileAmbientOpen(false);
  }, [readingPanelOpen]);

  useEffect(() => {
    if (!messagesOpen) return;
    setAccountMenuOpen(false);
    setPlaylistOpen(false);
    setAmbientPanelOpen(false);
    setMobilePlayerOpen(false);
    setMobileAmbientOpen(false);
    setNotifCloseKey((k) => k + 1);
  }, [messagesOpen]);

  useEffect(() => {
    if (
      !accountMenuOpen &&
      !playlistOpen &&
      !mobilePlayerOpen &&
      !ambientPanelOpen &&
      !mobileAmbientOpen
    )
      return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (accountMenuOpen && accountMenuRef.current && !accountMenuRef.current.contains(target)) {
        setAccountMenuOpen(false);
      }
      if (playlistOpen && playlistRef.current && !playlistRef.current.contains(target)) {
        setPlaylistOpen(false);
      }
      if (ambientPanelOpen && ambientDockRef.current && !ambientDockRef.current.contains(target)) {
        setAmbientPanelOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (playlistOpen) setPlaylistOpen(false);
        else if (ambientPanelOpen) setAmbientPanelOpen(false);
        else if (accountMenuOpen) setAccountMenuOpen(false);
        else if (mobilePlayerOpen) setMobilePlayerOpen(false);
        else if (mobileAmbientOpen) setMobileAmbientOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [accountMenuOpen, ambientPanelOpen, mobileAmbientOpen, mobilePlayerOpen, playlistOpen]);

  useBodyScrollLock(!isDesktop && (mobilePlayerOpen || mobileAmbientOpen));

  // Strict 3-zone Top Bar Contract: <= 5 single-line nav links
  const navItems: { id: PageId; label: string; shortLabel: string; icon: typeof Home }[] = user
    ? [
        { id: 'home', label: 'Trang chủ', shortLabel: 'Trang chủ', icon: Home },
        { id: 'community', label: 'Cộng đồng', shortLabel: 'Cộng đồng', icon: Globe2 },
        { id: 'diary', label: 'Viết bài', shortLabel: 'Viết', icon: PenLine },
        { id: 'dashboard', label: 'Cảm xúc', shortLabel: 'Cảm xúc', icon: BarChart3 },
        { id: 'memories', label: 'Kỷ niệm', shortLabel: 'Kỷ niệm', icon: BookOpen },
      ]
    : [
        { id: 'home', label: 'Trang chủ', shortLabel: 'Trang chủ', icon: Home },
        { id: 'community', label: 'Cộng đồng', shortLabel: 'Cộng đồng', icon: Globe2 },
      ];

  const filteredTracks =
    selectedPlaylistId === 'all'
      ? siteTracks
      : siteTracks.filter((t) => t.playlistId === selectedPlaylistId);

  const hideDesktopMusicDock = isDesktop && (accountMenuOpen || desktopNotifOpen);

  return (
    <>
      {/* Desktop & Tablet Top Navigation (Strict 3-zone contract) */}
      <header className="hidden md:block sticky top-0 z-30 bg-[var(--bg-canvas)]/92 dark:bg-[#111615]/92 backdrop-blur-md border-b site-hairline">
        <div className="max-w-6xl mx-auto px-4 lg:px-6 h-16 flex items-center justify-between gap-4 lg:gap-8">
          {/* Zone 1: Brand Logo + Title */}
          <button
            type="button"
            onClick={() => navigate('home')}
            className="flex items-center gap-2.5 font-serif-display text-lg lg:text-xl font-semibold tracking-tight text-[#18221E] dark:text-[#EEF3F0] whitespace-nowrap shrink-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-sage-deep)] rounded-md px-1"
          >
            <BrandLogo
              logoMediaId={branding.logoMediaId}
              siteName={branding.siteName}
              sizeClass="w-7 h-7"
            />
            <span>{branding.siteName}</span>
          </button>

          {/* Zone 2: Clean single-line navigation links */}
          <nav className="flex items-center gap-4 lg:gap-7" aria-label="Điều hướng chính">
            {navItems.map((item) => {
              const active = currentPage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  className={`relative py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-sage-deep)] rounded-md px-1 ${
                    active
                      ? 'text-[#18221E] dark:text-[#EEF3F0]'
                      : 'text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0]'
                  }`}
                >
                  {item.label}
                  {active && (
                    <motion.span
                      layoutId="desktop-nav-underline"
                      transition={{ type: 'spring', stiffness: 520, damping: 42, mass: 0.8 }}
                      className="absolute left-1 right-1 -bottom-[1px] h-[2px] rounded-full bg-[var(--accent-sage-deep)]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action cluster (Theme + Weather + Messages + Notification Bell + Account Menu or Sign In) */}
          <div ref={accountMenuRef} className="relative flex items-center gap-2 shrink-0">
            <AppTooltip label={isDark ? 'Chuyển sang chế độ sáng' : 'Chuyển sang chế độ tối'}>
              <button
                type="button"
                onClick={() => void toggleTheme()}
                aria-label={isDark ? 'Chuyển sang chế độ sáng' : 'Chuyển sang chế độ tối'}
                className="w-10 h-10 flex items-center justify-center rounded-xl bg-white/95 dark:bg-[#19201E] border border-[#DCE4DF] dark:border-[#2B3632] text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0] hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28] transition-colors shrink-0"
              >
                {isDark ? (
                  <Sun className="w-[18px] h-[18px] text-[#E6B86A]" />
                ) : (
                  <Moon className="w-[18px] h-[18px]" />
                )}
              </button>
            </AppTooltip>
            <AppTooltip label="AI Dự báo thời tiết">
              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  setNotifCloseKey((k) => k + 1);
                  navigate('weather');
                }}
                aria-label="AI Dự báo thời tiết"
                className={`w-10 h-10 flex items-center justify-center rounded-xl border transition-colors shrink-0 ${
                  currentPage === 'weather'
                    ? 'bg-[#EEF4F0] dark:bg-[#1E2A26] border-[#4C7E6D]/50 dark:border-[#62B89A]/50 text-[#4C7E6D] dark:text-[#62B89A]'
                    : 'bg-white/95 dark:bg-[#19201E] border-[#DCE4DF] dark:border-[#2B3632] text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28]'
                }`}
              >
                <CloudSun className="w-[18px] h-[18px]" />
              </button>
            </AppTooltip>
            <AppTooltip label="Cài đặt chữ & đọc">
              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  setNotifCloseKey((k) => k + 1);
                  setReadingPanelOpen(true);
                }}
                aria-label="Cài đặt chữ & đọc"
                className="w-10 h-10 flex items-center justify-center rounded-xl bg-white/95 dark:bg-[#19201E] border border-[#DCE4DF] dark:border-[#2B3632] text-sm font-serif-display font-semibold text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0] hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28] transition-colors shrink-0"
              >
                Aa
              </button>
            </AppTooltip>
            {user && (
              <AppTooltip label="Tin nhắn trực tiếp">
                <button
                  type="button"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    setNotifCloseKey((k) => k + 1);
                    openMessages();
                  }}
                  aria-label={`Tin nhắn${unreadMessageCount > 0 ? ` (${unreadMessageCount} chưa đọc)` : ''}`}
                  className="relative w-10 h-10 flex items-center justify-center rounded-xl bg-white/95 dark:bg-[#19201E] border border-[#DCE4DF] dark:border-[#2B3632] text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28] transition-colors shrink-0"
                >
                  <MessageSquare className="w-[18px] h-[18px] text-[#52605A] dark:text-[#9EB0A8]" />
                  {unreadMessageCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#4C7E6D] dark:bg-[#62B89A] text-white dark:text-[#111615] text-[10px] font-mono-nums font-semibold flex items-center justify-center shadow-xs">
                      {unreadMessageCount > 99 ? '99+' : unreadMessageCount}
                    </span>
                  )}
                </button>
              </AppTooltip>
            )}
            {user && (
              <NotificationBell
                externalCloseKey={notifCloseKey}
                onOpenChange={(isOpen) => {
                  setDesktopNotifOpen(isOpen);
                  if (isOpen) {
                    setAccountMenuOpen(false);
                    setPlaylistOpen(false);
                    setAmbientPanelOpen(false);
                  }
                }}
              />
            )}
            {user ? (
              <>
                <button
                  ref={accountFloatingRefs.setReference}
                  type="button"
                  aria-expanded={accountMenuOpen}
                  aria-haspopup="menu"
                  onClick={() => {
                    setAccountMenuOpen((prev) => {
                      const next = !prev;
                      if (next) {
                        setNotifCloseKey((k) => k + 1);
                        setPlaylistOpen(false);
                        setAmbientPanelOpen(false);
                      }
                      return next;
                    });
                  }}
                  className="flex items-center gap-2 lg:gap-2.5 pl-1.5 pr-2.5 lg:pr-3 py-1.5 min-h-[40px] rounded-xl bg-white/95 dark:bg-[#19201E] border border-[#DCE4DF] dark:border-[#2B3632] text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28] transition-colors active:scale-[0.97] whitespace-nowrap shrink-0"
                >
                  <UserAvatar
                    avatarId={user.avatarId}
                    name={user.displayName}
                    sizeClass="w-7 h-7"
                    thumb
                    useProtected
                  />
                  <span className="text-xs font-medium max-w-[92px] lg:max-w-[130px] truncate">
                    {user.displayName}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-[#52605A] dark:text-[#9EB0A8]" />
                </button>

                <AnimatePresence>
                  {accountMenuOpen && (
                    <div
                      ref={accountFloatingRefs.setFloating}
                      style={accountFloatingStyles}
                      className="z-40"
                    >
                      <motion.div
                        role="menu"
                        initial={{ opacity: 0, y: 4, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 3, scale: 0.96 }}
                        transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
                        className="origin-top-right w-60 max-h-[var(--floating-max-h,calc(100dvh-5.25rem))] overflow-y-auto overscroll-contain rounded-2xl bg-white dark:bg-[#19201E] border border-[#DCE4DF] dark:border-[#2B3632] shadow-lg shadow-black/8 dark:shadow-black/35 py-1.5"
                      >
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          navigate('profile', { profileUserId: user.id });
                        }}
                        className="w-full px-4 py-2 text-left text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#F6F8F7] dark:hover:bg-[#222B28] flex items-center gap-2.5 transition-colors"
                      >
                        <UserIcon className="w-4 h-4 text-[#6E7D76] dark:text-[#9EB0A8]" />
                        <span>Trang cá nhân của tôi</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          openMessages();
                        }}
                        className="w-full px-4 py-2 text-left text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#F6F8F7] dark:hover:bg-[#222B28] flex items-center justify-between gap-2.5 transition-colors"
                      >
                        <span className="flex items-center gap-2.5">
                          <MessageSquare className="w-4 h-4 text-[#6E7D76] dark:text-[#9EB0A8]" />
                          <span>Tin nhắn trực tiếp</span>
                        </span>
                        {unreadMessageCount > 0 && (
                          <span className="font-mono-nums text-[11px] font-semibold text-[#4C7E6D] dark:text-[#62B89A]">
                            {unreadMessageCount}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          openAvatarModal();
                        }}
                        className="w-full px-4 py-2 text-left text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#F6F8F7] dark:hover:bg-[#222B28] flex items-center gap-2.5 transition-colors"
                      >
                        <Camera className="w-4 h-4 text-[#6E7D76] dark:text-[#9EB0A8]" />
                        <span>Đổi ảnh đại diện</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          navigate('voice');
                        }}
                        className="w-full px-4 py-2 text-left text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#F6F8F7] dark:hover:bg-[#222B28] flex items-center gap-2.5 transition-colors"
                      >
                        <Mic className="w-4 h-4 text-[#6E7D76] dark:text-[#9EB0A8]" />
                        <span>Nhật ký giọng nói</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          navigate('sanctuary3d');
                        }}
                        className="w-full px-4 py-2 text-left text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#F6F8F7] dark:hover:bg-[#222B28] flex items-center gap-2.5 transition-colors"
                      >
                        <Box className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A]" />
                        <span>Khu Vườn An Yên 3D</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          navigate('weather');
                        }}
                        className="w-full px-4 py-2 text-left text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#F6F8F7] dark:hover:bg-[#222B28] flex items-center gap-2.5 transition-colors"
                      >
                        <CloudSun className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A]" />
                        <span>AI Dự báo thời tiết</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          void toggleTheme();
                        }}
                        className="w-full px-4 py-2 text-left text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#F6F8F7] dark:hover:bg-[#222B28] flex items-center justify-between gap-2.5 transition-colors"
                      >
                        <span className="flex items-center gap-2.5">
                          {isDark ? (
                            <Sun className="w-4 h-4 text-[#E6B86A]" />
                          ) : (
                            <Moon className="w-4 h-4 text-[#6E7D76] dark:text-[#9EB0A8]" />
                          )}
                          <span>{isDark ? 'Chuyển chế độ sáng' : 'Chuyển chế độ tối'}</span>
                        </span>
                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-[#EBF0ED] dark:bg-[#222B28] text-[#52605A] dark:text-[#9EB0A8]">
                          {isDark ? 'Tối' : 'Sáng'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          setReadingPanelOpen(true);
                        }}
                        className="w-full px-4 py-2 text-left text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#F6F8F7] dark:hover:bg-[#222B28] flex items-center gap-2.5 transition-colors"
                      >
                        <span className="w-4 text-center font-serif-display font-semibold text-[#6E7D76] dark:text-[#9EB0A8]">
                          Aa
                        </span>
                        <span>Cài đặt chữ & đọc</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          openIdeaModal();
                        }}
                        className="w-full px-4 py-2 text-left text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#F6F8F7] dark:hover:bg-[#222B28] flex items-center gap-2.5 transition-colors"
                      >
                        <Lightbulb className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A]" />
                        <span>Đóng góp ý tưởng</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          navigate('account');
                        }}
                        className="w-full px-4 py-2 text-left text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#F6F8F7] dark:hover:bg-[#222B28] flex items-center gap-2.5 transition-colors"
                      >
                        <Settings className="w-4 h-4 text-[#6E7D76] dark:text-[#9EB0A8]" />
                        <span>Tài khoản &amp; sao lưu</span>
                      </button>
                      <PWAInstallButton
                        variant="menu-item"
                        onAction={() => setAccountMenuOpen(false)}
                      />
                      {user.role === 'admin' && (
                        <button
                          type="button"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            navigate('admin');
                          }}
                          className="w-full px-4 py-2 text-left text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:bg-[#F6F8F7] dark:hover:bg-[#222B28] flex items-center gap-2.5 border-t border-[#DCE4DF] dark:border-[#2B3632] mt-1 pt-2 transition-colors"
                        >
                          <ShieldCheck className="w-4 h-4" />
                          <span>Quản trị website (Admin)</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          logout();
                        }}
                        className="w-full px-4 py-2 text-left text-xs font-medium text-[#B55654] dark:text-[#E58E87] hover:bg-[#FDF5F4] dark:hover:bg-[#332020] flex items-center gap-2.5 border-t border-[#DCE4DF] dark:border-[#2B3632] mt-1 pt-2 transition-colors"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>Đăng xuất</span>
                      </button>
                      </motion.div>
                    </div>
                  )}
                </AnimatePresence>
              </>
            ) : (
              <button
                type="button"
                onClick={() => openAuthModal()}
                className="px-4 py-2 min-h-[40px] rounded-xl site-btn-primary text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Đăng nhập</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Compact Top Bar (52px) */}
      <header className="md:hidden sticky top-0 z-30 min-h-[52px] px-2.5 min-[400px]:px-3.5 bg-[var(--bg-canvas)]/92 dark:bg-[#111615]/92 backdrop-blur-md border-b border-[#DCE4DF] dark:border-[#2B3632] flex items-center justify-between gap-1.5 min-[400px]:gap-2">
        <button
          type="button"
          onClick={() => navigate('home')}
          className="min-w-0 flex-1 font-serif-display text-[15px] min-[400px]:text-[17px] font-semibold text-[#18221E] dark:text-[#EEF3F0] flex items-center gap-1.5 min-[400px]:gap-2 text-left"
        >
          <BrandLogo
            logoMediaId={branding.logoMediaId}
            siteName={branding.siteName}
            sizeClass="w-6 h-6"
          />
          <span className="truncate">{branding.siteName}</span>
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => void toggleTheme()}
            className="min-w-[36px] min-h-[44px] flex items-center justify-center rounded-xl text-[#52605A] dark:text-[#9EB0A8] active:scale-95 transition-transform"
            aria-label={isDark ? 'Chuyển sang chế độ sáng' : 'Chuyển sang chế độ tối'}
            title={isDark ? 'Chế độ sáng' : 'Chế độ tối'}
          >
            {isDark ? (
              <Sun className="w-[17px] h-[17px] text-[#E6B86A]" />
            ) : (
              <Moon className="w-[17px] h-[17px]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setReadingPanelOpen(true)}
            className="min-w-[36px] min-h-[44px] flex items-center justify-center rounded-xl text-sm font-serif-display font-semibold text-[#52605A] dark:text-[#9EB0A8] active:scale-95 transition-transform"
            aria-label="Cài đặt chữ"
          >
            Aa
          </button>
          <button
            type="button"
            onClick={() => {
              setMobilePlayerOpen(false);
              setPlaylistOpen(false);
              setNotifCloseKey((k) => k + 1);
              setMobileAmbientOpen((v) => !v);
            }}
            className={`relative min-w-[30px] min-[400px]:min-w-[34px] min-h-[44px] flex items-center justify-center rounded-xl ${
              ambientIsPlaying
                ? 'text-[#4C7E6D] dark:text-[#62B89A]'
                : 'text-[#52605A] dark:text-[#9EB0A8]'
            }`}
            aria-label="Nhạc nền riêng"
            title="Nhạc nền"
          >
            <AudioLines className="w-[17px] h-[17px]" />
            {ambientIsPlaying && (
              <span className="absolute top-2.5 right-1 w-1.5 h-1.5 rounded-full bg-[#4C7E6D] dark:bg-[#62B89A]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileAmbientOpen(false);
              setAmbientPanelOpen(false);
              setNotifCloseKey((k) => k + 1);
              setMobilePlayerOpen((v) => !v);
            }}
            className={`relative min-w-[30px] min-[400px]:min-w-[34px] min-h-[44px] flex items-center justify-center rounded-xl ${
              isPlaying || natureMode !== 'off'
                ? 'text-[#4C7E6D] dark:text-[#62B89A]'
                : 'text-[#52605A] dark:text-[#9EB0A8]'
            }`}
            aria-label="Trình phát nhạc"
          >
            <Music className="w-[17px] h-[17px]" />
            {(isPlaying || natureMode !== 'off') && (
              <span className="absolute top-2.5 right-1 w-1.5 h-1.5 rounded-full bg-[#4C7E6D] dark:bg-[#62B89A]" />
            )}
          </button>
          {user && (
            <button
              type="button"
              onClick={() => {
                setMobilePlayerOpen(false);
                setMobileAmbientOpen(false);
                setPlaylistOpen(false);
                setAmbientPanelOpen(false);
                setNotifCloseKey((k) => k + 1);
                openMessages();
              }}
              className="relative min-w-[30px] min-[400px]:min-w-[34px] min-h-[44px] flex items-center justify-center rounded-xl text-[#52605A] dark:text-[#9EB0A8] active:scale-95 transition-transform"
              aria-label={`Tin nhắn${unreadMessageCount > 0 ? ` (${unreadMessageCount} chưa đọc)` : ''}`}
              title="Tin nhắn"
            >
              <MessageSquare className="w-[17px] h-[17px]" />
              {unreadMessageCount > 0 && (
                <span className="absolute top-1.5 right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-[#4C7E6D] dark:bg-[#62B89A] text-white dark:text-[#111615] text-[9px] font-mono-nums font-semibold flex items-center justify-center">
                  {unreadMessageCount > 9 ? '9+' : unreadMessageCount}
                </span>
              )}
            </button>
          )}
          {user && (
            <NotificationBell
              compact
              externalCloseKey={notifCloseKey}
              onOpenChange={(isOpen) => {
                if (isOpen) {
                  setMobilePlayerOpen(false);
                  setMobileAmbientOpen(false);
                  setPlaylistOpen(false);
                  setAmbientPanelOpen(false);
                  setAccountMenuOpen(false);
                }
              }}
            />
          )}
          {user ? (
            <button
              type="button"
              onClick={() => navigate(user.role === 'admin' && currentPage === 'account' ? 'admin' : 'account')}
              className="min-w-[34px] min-[400px]:min-w-[40px] min-h-[44px] flex items-center justify-center rounded-xl text-[#52605A] dark:text-[#9EB0A8]"
              aria-label="Tài khoản"
            >
              <UserAvatar
                avatarId={user.avatarId}
                name={user.displayName}
                sizeClass="w-7 h-7"
                thumb
                useProtected
              />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openAuthModal()}
              className="px-2.5 py-1.5 min-h-[36px] rounded-xl site-btn-primary text-xs font-medium whitespace-nowrap"
            >
              Đăng nhập
            </button>
          )}
        </div>
      </header>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Điều hướng di động"
        className={`md:hidden fixed bottom-0 left-0 right-0 z-30 min-h-[54px] pb-[env(safe-area-inset-bottom)] bg-[var(--bg-canvas)]/95 dark:bg-[#111615]/95 backdrop-blur-md border-t border-[#DCE4DF] dark:border-[#2B3632] grid ${
          user ? 'grid-cols-5' : 'grid-cols-2'
        } items-stretch`}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = currentPage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate(item.id)}
              className={`relative flex flex-col items-center justify-center py-1.5 min-h-[50px] transition-colors active:scale-95 ${
                active
                  ? 'text-[#4C7E6D] dark:text-[#62B89A] font-semibold'
                  : 'text-[#52605A] dark:text-[#9EB0A8]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="mobile-tab-indicator"
                  transition={{ type: 'spring', stiffness: 520, damping: 42, mass: 0.8 }}
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[2.5px] rounded-b-full bg-[var(--accent-sage-deep)]"
                />
              )}
              <Icon className="w-[18px] h-[18px]" />
              <span className="text-[10px] mt-0.5 leading-none whitespace-nowrap">
                {item.shortLabel}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Shared Website Music Player (Compact Floating Dock on Bottom-Right for Desktop; Expandable on Mobile) */}
      <AnimatePresence>
        {!isDesktop && mobilePlayerOpen && (
          <motion.div
            key="mobile-player-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={() => {
              setPlaylistOpen(false);
              setMobilePlayerOpen(false);
            }}
            className="md:hidden fixed inset-0 bottom-[54px] z-20 bg-black/25 backdrop-blur-[1px]"
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {(isDesktop || mobilePlayerOpen) && (
          <motion.div
            key="music-dock"
            initial={isDesktop ? false : { opacity: 0, y: 12, scale: 0.985 }}
            animate={hideDesktopMusicDock ? { opacity: 0, y: 10, scale: 0.985 } : { opacity: 1, y: 0, scale: 1 }}
            exit={isDesktop ? undefined : { opacity: 0, y: 10, scale: 0.985 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            ref={playlistRef}
            aria-hidden={hideDesktopMusicDock || undefined}
            className={`fixed bottom-[calc(4.15rem+env(safe-area-inset-bottom))] left-3 right-3 z-30 md:z-20 flex flex-col md:items-end md:bottom-5 md:right-5 md:left-auto ${
              hideDesktopMusicDock ? 'md:pointer-events-none' : ''
            }`}
          >
            {/* Playlist Popover */}
            <AnimatePresence>
              {playlistOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 10, scale: 0.985 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.985 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="w-full md:w-[336px] mb-2.5 flex justify-end"
                >
                  <div className="w-full max-h-[min(20rem,calc(100dvh-13rem))] overflow-y-auto overscroll-contain rounded-2xl bg-white/98 dark:bg-[#19201E]/98 backdrop-blur-md border border-[#DCE4DF] dark:border-[#2B3632] shadow-lg shadow-black/10 dark:shadow-black/35 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="font-serif-display text-base font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                          Thư viện nhạc chung
                        </p>
                        {filteredTracks.length > 1 && (
                          <p className="text-[11px] text-[#6E7D76] dark:text-[#9EB0A8]">
                            Kéo biểu tượng cạnh bài để xếp thứ tự phát
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {hasCustomTrackOrder && (
                          <AppTooltip label="Khôi phục thứ tự mặc định" side="top">
                            <button
                              type="button"
                              onClick={resetSiteTrackOrder}
                              className="p-1.5 rounded-lg text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors"
                              aria-label="Khôi phục thứ tự mặc định"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          </AppTooltip>
                        )}
                        <RefreshButton
                          compact
                          onRefresh={() => refreshSiteMusic({ throwOnError: true })}
                          ariaLabel="Làm mới thư viện nhạc chung"
                        />
                        <button
                          type="button"
                          onClick={() => setPlaylistOpen(false)}
                          className="text-xs text-[#52605A] dark:text-[#9EB0A8] hover:underline"
                        >
                          Thu gọn
                        </button>
                      </div>
                    </div>

                    {sitePlaylists.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedPlaylistId('all')}
                          className={`px-2.5 py-1 rounded-lg text-xs transition-colors ${
                            selectedPlaylistId === 'all'
                              ? 'site-btn-primary'
                              : 'bg-[#EBF0ED] dark:bg-[#222B28] text-[#52605A] dark:text-[#9EB0A8]'
                          }`}
                        >
                          Tất cả
                        </button>
                        {sitePlaylists.map((pl) => (
                          <button
                            key={pl.id}
                            type="button"
                            onClick={() => setSelectedPlaylistId(pl.id)}
                            className={`px-2.5 py-1 rounded-lg text-xs transition-colors ${
                              selectedPlaylistId === pl.id
                                ? 'site-btn-primary'
                                : 'bg-[#EBF0ED] dark:bg-[#222B28] text-[#52605A] dark:text-[#9EB0A8]'
                            }`}
                          >
                            {pl.name}
                          </button>
                        ))}
                      </div>
                    )}

                    {filteredTracks.length === 0 ? (
                      <p className="py-6 text-center text-xs text-[#52605A] dark:text-[#9EB0A8]">
                        Quản trị viên chưa thêm bài hát công khai nào.
                      </p>
                    ) : (
                      <DndContext
                        sensors={dndSensors}
                        collisionDetection={closestCenter}
                        onDragEnd={handleTrackDragEnd}
                      >
                        <SortableContext
                          items={filteredTracks.map((t) => t.id)}
                          strategy={verticalListSortingStrategy}
                        >
                          <ul className="divide-y divide-[#DCE4DF] dark:divide-[#2B3632]">
                            {filteredTracks.map((tr) => {
                              const active = currentTrack?.id === tr.id;
                              return (
                                <SortableTrackItem
                                  key={tr.id}
                                  track={tr}
                                  active={active}
                                  isPlaying={isPlaying}
                                  onSelect={() => (active ? togglePlay() : playTrack(tr.id))}
                                />
                              );
                            })}
                          </ul>
                        </SortableContext>
                      </DndContext>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Compact Floating Dock */}
            <AnimatePresence mode="wait" initial={false}>
              {playerCollapsed && isDesktop ? (
                <motion.div
                  key="music-dock-collapsed"
                  initial={{ opacity: 0, y: 6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.98 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  className="hidden md:flex items-center gap-2 px-2.5 py-2 rounded-2xl bg-white/95 dark:bg-[#19201E]/95 backdrop-blur-md border border-[#DCE4DF] dark:border-[#2B3632] shadow-lg shadow-black/10 dark:shadow-black/35"
                >
                  <button
                    type="button"
                    disabled={siteTracks.length === 0}
                    onClick={togglePlay}
                    className="w-8 h-8 rounded-xl site-btn-primary flex items-center justify-center transition-transform active:scale-95 disabled:opacity-40 shrink-0"
                    aria-label={isPlaying ? 'Tạm dừng' : 'Phát nhạc'}
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlayerCollapsed(false)}
                    className="min-w-0 max-w-[148px] text-left px-1"
                    title="Mở rộng trình phát nhạc"
                  >
                    <p className="text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] truncate flex items-center gap-1.5">
                      {natureMode === 'rain' ? (
                        <CloudRain className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A] shrink-0" />
                      ) : natureMode === 'ocean' ? (
                        <Waves className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A] shrink-0" />
                      ) : isPlaying ? (
                        <Volume2 className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A] shrink-0" />
                      ) : null}
                      <span className="truncate">
                        {currentTrack
                          ? currentTrack.title
                          : natureMode === 'rain'
                            ? 'Tiếng mưa rơi'
                            : natureMode === 'ocean'
                              ? 'Tiếng sóng biển'
                              : 'Thư viện nhạc'}
                      </span>
                    </p>
                  </button>
                  <AppTooltip label="Danh sách nhạc" side="top">
                    <button
                      type="button"
                      onClick={() => setPlaylistOpen((v) => !v)}
                      className={`p-1.5 rounded-lg transition-colors shrink-0 ${
                        playlistOpen
                          ? 'bg-[#EBF0ED] dark:bg-[#222B28] text-[#18221E] dark:text-[#EEF3F0]'
                          : 'text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28]'
                      }`}
                      aria-label="Danh sách nhạc"
                    >
                      <ListMusic className="w-4 h-4" />
                    </button>
                  </AppTooltip>
                  <AppTooltip label="Mở rộng trình phát nhạc" side="top">
                    <button
                      type="button"
                      onClick={() => setPlayerCollapsed(false)}
                      className="p-1.5 rounded-lg text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28] shrink-0 transition-colors"
                      aria-label="Mở rộng trình phát nhạc"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                  </AppTooltip>
                </motion.div>
              ) : (
                <motion.div
                  key="music-dock-expanded"
                  initial={isDesktop ? { opacity: 0, y: 6, scale: 0.985 } : false}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={isDesktop ? { opacity: 0, y: 4, scale: 0.985 } : undefined}
                  transition={{ duration: 0.17, ease: [0.22, 1, 0.36, 1] }}
                  className="w-full md:w-[336px] rounded-2xl bg-white/95 dark:bg-[#19201E]/95 backdrop-blur-md border border-[#DCE4DF] dark:border-[#2B3632] shadow-lg shadow-black/10 dark:shadow-black/35 p-3 space-y-2.5"
                >
                  {/* Top Row: Cover + Track Info + Playlist + Collapse */}
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-xl overflow-hidden bg-[#EBF0ED] dark:bg-[#222B28] shrink-0 flex items-center justify-center">
                        {currentTrack?.coverMediaId ? (
                          <PublicMediaImage
                            mediaId={currentTrack.coverMediaId}
                            alt={currentTrack.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Music className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] truncate">
                          {currentTrack ? currentTrack.title : 'Thư viện nhạc'}
                        </p>
                        <p className="text-[11px] text-[#52605A] dark:text-[#9EB0A8] truncate">
                          {currentTrack
                            ? currentTrack.artist
                            : siteTracks.length > 0
                              ? 'Nhấn Phát để nghe'
                              : 'Chưa có bài hát nào'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setPlaylistOpen((v) => !v)}
                        className={`px-2 py-1.5 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
                          playlistOpen
                            ? 'bg-[#EBF0ED] dark:bg-[#222B28] text-[#18221E] dark:text-[#EEF3F0]'
                            : 'text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28]'
                        }`}
                        title="Danh sách nhạc"
                      >
                        <ListMusic className="w-3.5 h-3.5" />
                        <span>Danh sách</span>
                      </button>
                      <AppTooltip label="Thu gọn trình phát nhạc" side="top">
                        <button
                          type="button"
                          onClick={() => {
                            setPlaylistOpen(false);
                            setPlayerCollapsed(true);
                          }}
                          className="hidden md:flex p-1.5 rounded-lg text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28] transition-colors"
                          aria-label="Thu gọn trình phát nhạc"
                        >
                          <ChevronDown className="w-3.5 h-3.5" />
                        </button>
                      </AppTooltip>
                      <button
                        type="button"
                        onClick={() => {
                          setPlaylistOpen(false);
                          setMobilePlayerOpen(false);
                        }}
                        className="md:hidden flex p-1.5 rounded-lg text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28] transition-colors"
                        aria-label="Đóng trình phát nhạc"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Middle Row: Progress Bar (Isolated Subscriber) */}
                  <MusicProgressBar
                    hasTrack={Boolean(currentTrack)}
                    trackDurationFallback={currentTrack?.durationSeconds || 0}
                    onSeek={seekTo}
                  />

                {/* Bottom Row: Playback Controls + Volume + Reading Settings */}
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <div className="flex items-center gap-0.5 sm:gap-1">
                    <AppTooltip label="Phát ngẫu nhiên" side="top">
                      <button
                        type="button"
                        onClick={toggleShuffle}
                        className={`p-2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg transition-colors ${
                          isShuffle
                            ? 'text-[#4C7E6D] dark:text-[#62B89A]'
                            : 'text-[#52605A] dark:text-[#9EB0A8]'
                        }`}
                        aria-label="Phát ngẫu nhiên"
                      >
                        <Shuffle className="w-3.5 h-3.5" />
                      </button>
                    </AppTooltip>
                    <button
                      type="button"
                      disabled={siteTracks.length === 0}
                      onClick={prevTrack}
                      className="p-2 min-w-[36px] min-h-[36px] flex items-center justify-center text-[#18221E] dark:text-[#EEF3F0] disabled:opacity-40"
                      aria-label="Bài trước"
                    >
                      <SkipBack className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={siteTracks.length === 0}
                      onClick={togglePlay}
                      className="w-9 h-9 rounded-full site-btn-primary flex items-center justify-center transition-transform active:scale-95 disabled:opacity-40 shrink-0"
                      aria-label={isPlaying ? 'Tạm dừng' : 'Phát nhạc'}
                    >
                      {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                    </button>
                    <button
                      type="button"
                      disabled={siteTracks.length === 0}
                      onClick={nextTrack}
                      className="p-2 min-w-[36px] min-h-[36px] flex items-center justify-center text-[#18221E] dark:text-[#EEF3F0] disabled:opacity-40"
                      aria-label="Bài tiếp theo"
                    >
                      <SkipForward className="w-4 h-4" />
                    </button>
                    <AppTooltip
                      label={
                        repeatMode === 'one'
                          ? 'Lặp lại một bài'
                          : repeatMode === 'all'
                            ? 'Lặp toàn bộ danh sách'
                            : 'Không lặp'
                      }
                      side="top"
                    >
                      <button
                        type="button"
                        onClick={cycleRepeatMode}
                        className={`p-2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg transition-colors ${
                          repeatMode !== 'off'
                            ? 'text-[#4C7E6D] dark:text-[#62B89A]'
                            : 'text-[#52605A] dark:text-[#9EB0A8]'
                        }`}
                        aria-label="Chế độ lặp"
                      >
                        {repeatMode === 'one' ? (
                          <Repeat1 className="w-3.5 h-3.5" />
                        ) : (
                          <Repeat className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </AppTooltip>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <div className="flex items-center gap-1 sm:w-20">
                      <button
                        type="button"
                        onClick={() => setVolume(volume === 0 ? 0.75 : 0)}
                        className="p-1.5 min-w-[32px] min-h-[32px] flex items-center justify-center text-[#52605A] dark:text-[#9EB0A8]"
                        aria-label="Âm lượng"
                      >
                        {volume === 0 ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={volume}
                        onChange={(e) => setVolume(Number(e.target.value))}
                        className="hidden min-[360px]:block w-14 sm:w-full h-1 accent-[var(--accent-sage-deep)] cursor-pointer"
                        aria-label="Điều chỉnh âm lượng"
                      />
                    </div>

                    <AppTooltip label="Cài đặt chữ & đọc" side="top">
                      <button
                        type="button"
                        onClick={() => setReadingPanelOpen(true)}
                        className="hidden md:inline-flex px-2 py-1 rounded-lg border border-[#DCE4DF] dark:border-[#2B3632] text-[11px] font-serif-display font-semibold text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28]"
                        aria-label="Cài đặt chữ & đọc"
                      >
                        Aa
                      </button>
                    </AppTooltip>
                  </div>
                </div>

                {/* Gentle Nature Sound Options: Rain & Ocean Waves */}
                <NatureSoundBar
                  mode={natureMode}
                  volume={natureVolume}
                  onToggleMode={toggleNatureMode}
                  onVolumeChange={handleNatureVolumeChange}
                />
              </motion.div>
            )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Independent Background Music Control (Nhạc nền riêng — Bottom-Left on Desktop/Tablet, Popover on Mobile) */}
      <AnimatePresence>
        {!isDesktop && mobileAmbientOpen && (
          <motion.div
            key="mobile-ambient-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={() => {
              setAmbientPanelOpen(false);
              setMobileAmbientOpen(false);
            }}
            className="md:hidden fixed inset-0 bottom-[54px] z-20 bg-black/25 backdrop-blur-[1px]"
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {(isDesktop || mobileAmbientOpen) && (
          <motion.div
            key="ambient-dock"
            initial={isDesktop ? false : { opacity: 0, y: 12, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={isDesktop ? undefined : { opacity: 0, y: 10, scale: 0.985 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            ref={ambientDockRef}
            className="fixed bottom-[calc(4.15rem+env(safe-area-inset-bottom))] left-3 right-3 z-30 md:z-20 flex flex-col md:items-start md:bottom-5 md:left-5 md:right-auto"
          >
            {/* Ambient Track Selection Popover */}
            <AnimatePresence>
              {ambientPanelOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 10, scale: 0.985 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.985 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="w-full md:w-[292px] mb-2.5 flex justify-start"
                >
                  <div className="w-full max-h-[min(18rem,calc(100dvh-13rem))] overflow-y-auto overscroll-contain rounded-2xl bg-white/98 dark:bg-[#19201E]/98 backdrop-blur-md border border-[#DCE4DF] dark:border-[#2B3632] shadow-lg shadow-black/10 dark:shadow-black/35 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-serif-display text-base font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                        Danh sách nhạc nền
                      </p>
                      <div className="flex items-center gap-2 shrink-0">
                        <RefreshButton
                          compact
                          onRefresh={() => refreshAmbientMusic({ throwOnError: true })}
                          ariaLabel="Làm mới danh sách nhạc nền"
                        />
                        <button
                          type="button"
                          onClick={() => setAmbientPanelOpen(false)}
                          className="text-xs text-[#52605A] dark:text-[#9EB0A8] hover:underline"
                        >
                          Đóng
                        </button>
                      </div>
                    </div>

                    {ambientTracks.length === 0 ? (
                      <p className="py-5 text-center text-xs text-[#52605A] dark:text-[#9EB0A8]">
                        Quản trị viên chưa tải lên bản nhạc nền riêng nào.
                      </p>
                    ) : (
                      <ul className="divide-y divide-[#DCE4DF] dark:divide-[#2B3632]">
                        {ambientTracks.map((tr) => {
                          const active = currentAmbientTrack?.id === tr.id;
                          return (
                            <li key={tr.id}>
                              <button
                                type="button"
                                onClick={() => (active ? toggleAmbientPlay() : playAmbientTrack(tr.id))}
                                className={`w-full py-2.5 px-2.5 rounded-xl flex items-center gap-2.5 text-left transition-colors ${
                                  active
                                    ? 'bg-[#EBF0ED] dark:bg-[#222B28]'
                                    : 'hover:bg-[#F6F8F7] dark:hover:bg-[#222B28]/60'
                                }`}
                              >
                                <span className="w-7 h-7 rounded-lg bg-[#EBF0ED] dark:bg-[#222B28] shrink-0 flex items-center justify-center">
                                  {active && ambientIsPlaying ? (
                                    <Pause className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                                  ) : (
                                    <Play className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A] ml-0.5" />
                                  )}
                                </span>
                                <span className="min-w-0 flex-1 text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] truncate">
                                  {tr.title}
                                </span>
                                <span
                                  className={`text-[11px] font-mono-nums shrink-0 ${
                                    active && ambientIsPlaying
                                      ? 'text-[#4C7E6D] dark:text-[#62B89A] font-medium'
                                      : 'text-[#52605A] dark:text-[#9EB0A8]'
                                  }`}
                                >
                                  {active && ambientIsPlaying
                                    ? 'Đang phát'
                                    : formatDuration(tr.durationSeconds)}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Desktop Collapsed Strip vs Full Compact Card */}
            <AnimatePresence mode="wait" initial={false}>
              {ambientCollapsed && isDesktop ? (
                <motion.div
                  key="ambient-dock-collapsed"
                  initial={{ opacity: 0, y: 6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.98 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  className="flex items-center gap-2 px-2.5 py-2 rounded-2xl bg-white/95 dark:bg-[#19201E]/95 backdrop-blur-md border border-[#DCE4DF] dark:border-[#2B3632] shadow-lg shadow-black/10 dark:shadow-black/35"
                >
                  <button
                    type="button"
                    disabled={ambientTracks.length === 0 || ambientLoading}
                    onClick={toggleAmbientPlay}
                    className="px-2.5 h-8 rounded-xl site-btn-primary flex items-center gap-1.5 text-xs font-medium transition-transform active:scale-95 disabled:opacity-40 whitespace-nowrap shrink-0"
                    aria-label={
                      ambientIsPlaying
                        ? 'Dừng nhạc nền'
                        : ambientHasPaused
                          ? 'Tiếp tục nhạc nền'
                          : 'Bật nhạc nền'
                    }
                  >
                    {ambientIsPlaying ? (
                      <Pause className="w-3.5 h-3.5" />
                    ) : (
                      <Play className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {ambientIsPlaying ? 'Dừng' : ambientHasPaused ? 'Tiếp tục' : 'Nhạc nền'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAmbientCollapsed(false)}
                    className="min-w-0 max-w-[124px] text-left px-1"
                    title="Mở rộng khung nhạc nền"
                  >
                    <p className="text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] truncate">
                      {currentAmbientTrack ? currentAmbientTrack.title : 'Chưa có nhạc nền'}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAmbientCollapsed(false)}
                    className="p-1.5 rounded-lg text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28] shrink-0 transition-colors"
                    aria-label="Mở rộng nhạc nền"
                    title="Mở rộng"
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                  </button>
                </motion.div>
              ) : (
                <motion.div
                  key="ambient-dock-expanded"
                  initial={isDesktop ? { opacity: 0, y: 6, scale: 0.985 } : false}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={isDesktop ? { opacity: 0, y: 4, scale: 0.985 } : undefined}
                  transition={{ duration: 0.17, ease: [0.22, 1, 0.36, 1] }}
                  className="w-full md:w-[288px] rounded-2xl bg-white/95 dark:bg-[#19201E]/95 backdrop-blur-md border border-[#DCE4DF] dark:border-[#2B3632] shadow-lg shadow-black/10 dark:shadow-black/35 p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="w-8 h-8 rounded-xl bg-[#EBF0ED] dark:bg-[#222B28] shrink-0 flex items-center justify-center text-[#4C7E6D] dark:text-[#62B89A]">
                        <AudioLines className="w-4 h-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] truncate">
                          {currentAmbientTrack ? currentAmbientTrack.title : 'Nhạc nền riêng'}
                        </p>
                        <p className="text-[11px] text-[#52605A] dark:text-[#9EB0A8] truncate tabular-nums">
                          <AmbientLiveStatus
                            trackCount={ambientTracks.length}
                            trackDurationFallback={currentAmbientTrack?.durationSeconds || 0}
                            ambientLoading={ambientLoading}
                            ambientIsPlaying={ambientIsPlaying}
                            ambientHasPaused={ambientHasPaused}
                          />
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setAmbientPanelOpen((v) => !v)}
                        className={`px-2 py-1.5 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                          ambientPanelOpen
                            ? 'bg-[#EBF0ED] dark:bg-[#222B28] text-[#18221E] dark:text-[#EEF3F0]'
                            : 'text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28]'
                        }`}
                        title="Chọn bản nhạc nền"
                      >
                        <ListMusic className="w-3.5 h-3.5" />
                        <span>Chọn</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAmbientPanelOpen(false);
                          setAmbientCollapsed(true);
                        }}
                        className="hidden md:flex p-1.5 rounded-lg text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28] transition-colors"
                        aria-label="Thu gọn khung nhạc nền"
                        title="Thu gọn"
                      >
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAmbientPanelOpen(false);
                          setMobileAmbientOpen(false);
                        }}
                        className="md:hidden flex p-1.5 rounded-lg text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28] transition-colors"
                        aria-label="Đóng khung nhạc nền"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={ambientTracks.length === 0 || ambientLoading}
                        onClick={toggleAmbientPlay}
                        className="px-3 py-1.5 min-h-[34px] rounded-xl site-btn-primary text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap shrink-0"
                      >
                        {ambientIsPlaying ? (
                          <>
                            <Pause className="w-3.5 h-3.5" />
                            <span>Dừng</span>
                          </>
                        ) : ambientHasPaused ? (
                          <>
                            <Play className="w-3.5 h-3.5" />
                            <span>Tiếp tục</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-3.5 h-3.5" />
                            <span>Bật nhạc nền</span>
                          </>
                        )}
                      </button>

                      {(ambientIsPlaying || ambientHasPaused) && (
                        <button
                          type="button"
                          onClick={stopAmbientAndReset}
                          className="p-1.5 min-w-[34px] min-h-[34px] rounded-xl border border-[#DCE4DF] dark:border-[#2B3632] text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28] flex items-center justify-center transition-colors shrink-0"
                          title="Đặt lại về đầu bài"
                          aria-label="Đặt lại nhạc nền về đầu"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1 w-24 shrink-0">
                      <button
                        type="button"
                        onClick={() => setAmbientVolume(ambientVolume === 0 ? 0.45 : 0)}
                        className="p-1.5 min-w-[30px] min-h-[30px] flex items-center justify-center text-[#52605A] dark:text-[#9EB0A8]"
                        aria-label="Âm lượng nhạc nền"
                      >
                        {ambientVolume === 0 ? (
                          <VolumeX className="w-3.5 h-3.5" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={ambientVolume}
                        onChange={(e) => setAmbientVolume(Number(e.target.value))}
                        className="w-full h-1 accent-[var(--accent-sage-deep)] cursor-pointer"
                        aria-label="Điều chỉnh âm lượng nhạc nền"
                      />
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
