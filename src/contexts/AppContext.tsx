import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { arrayMove } from '@dnd-kit/sortable';
import { Toaster, toast } from 'sonner';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { CheckCircle2, AlertCircle, Info, WifiOff } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/Dialog';
import { auth, getFriendlyFirebaseErrorMessage, googleProvider } from '../lib/firebase';
import { fetchChunkedAudioBlobUrl } from '../lib/firebaseMedia';
import {
  checkHasAnyAdmin,
  deleteNotificationDoc,
  fetchPublicAmbientTracksOnce,
  fetchPublicMusicOnce,
  fetchSiteSettingsOnce,
  fetchUserNotificationsOnce,
  getConversationId,
  markAllNotificationsReadDocs,
  markNotificationReadDoc,
  PRESENCE_HEARTBEAT_MS,
  setUserPresence,
  subscribeAdminDiarySignal,
  subscribeMyDiarySignal,
  subscribePublicAmbientTracks,
  subscribePublicFeedSignal,
  subscribePublicMusicTracks,
  subscribeSiteSettings,
  subscribeUserConversations,
  subscribeUserNotifications,
  syncAuthenticatedUser,
  updateMyProfile,
} from '../lib/firebaseService';
import {
  DEFAULT_APPEARANCE,
  DEFAULT_BRANDING,
  DEFAULT_NOTIFICATION_PREFS,
  DEFAULT_READING_PREFS,
  FONT_OPTIONS,
  THEME_PRESETS,
  type AppNotification,
  type DirectConversation,
  type FontOptionId,
  type MoodId,
  type NotificationPreferences,
  type ReadingPreferences,
  type SiteAmbientTrack,
  type SiteAppearanceConfig,
  type SiteBrandingConfig,
  type SiteMusicTrack,
  type SitePlaylist,
  type UserProfile,
} from '../shared/moods';

export type PageId =
  | 'home'
  | 'community'
  | 'diary'
  | 'voice'
  | 'dashboard'
  | 'memories'
  | 'profile'
  | 'account'
  | 'admin'
  | 'forgot-password'
  | 'sanctuary3d'
  | 'weather';

export type RepeatMode = 'off' | 'all' | 'one';

interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel?: string;
  dangerous?: boolean;
  onConfirm: () => Promise<void> | void;
}

export interface DiaryPrefillPayload {
  title?: string;
  content?: string;
  moods?: MoodId[];
  tags?: string[];
}

export interface ChatRecipientTarget {
  id: string;
  displayName: string;
  avatarId: string | null;
}

interface AppContextValue {
  user: UserProfile | null;
  authLoading: boolean;
  hasAdmin: boolean;
  currentPage: PageId;
  navigate: (
    page: PageId,
    opts?: {
      editEntryId?: string | null;
      prefillDate?: string | null;
      profileUserId?: string | null;
      prefillPrompt?: DiaryPrefillPayload | null;
    }
  ) => void;
  editEntryId: string | null;
  setEditEntryId: (id: string | null) => void;
  prefillDate: string | null;
  setPrefillDate: (date: string | null) => void;
  diaryPrefill: DiaryPrefillPayload | null;
  setDiaryPrefill: (payload: DiaryPrefillPayload | null) => void;
  profileUserId: string | null;
  authModalOpen: boolean;
  authModalReason: string | null;
  authModalInitialMode: 'login' | 'register';
  openAuthModal: (reason?: string, mode?: 'login' | 'register') => void;
  closeAuthModal: () => void;
  avatarModalOpen: boolean;
  openAvatarModal: () => void;
  closeAvatarModal: () => void;
  ideaModalOpen: boolean;
  openIdeaModal: () => void;
  closeIdeaModal: () => void;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  updateUserState: (user: UserProfile) => void;
  refreshMe: () => Promise<void>;
  toggleTheme: () => Promise<void>;
  readingPrefs: ReadingPreferences;
  updateReadingPrefs: (prefs: ReadingPreferences) => Promise<void>;
  readingPanelOpen: boolean;
  setReadingPanelOpen: (open: boolean) => void;
  guestTheme: 'light' | 'dark';
  toggleGuestOrUserTheme: () => Promise<void>;
  appearance: SiteAppearanceConfig;
  branding: SiteBrandingConfig;
  refreshSiteConfig: (opts?: { throwOnError?: boolean }) => Promise<void>;
  sitePlaylists: SitePlaylist[];
  siteTracks: SiteMusicTrack[];
  hasCustomTrackOrder: boolean;
  reorderSiteTracks: (activeId: string, overId: string) => void;
  resetSiteTrackOrder: () => void;
  refreshSiteMusic: (opts?: { throwOnError?: boolean }) => Promise<void>;
  currentTrack: SiteMusicTrack | null;
  isPlaying: boolean;
  volume: number;
  repeatMode: RepeatMode;
  isShuffle: boolean;
  playTrack: (trackId: string) => void;
  togglePlay: () => void;
  nextTrack: () => void;
  prevTrack: () => void;
  seekTo: (time: number) => void;
  setVolume: (vol: number) => void;
  cycleRepeatMode: () => void;
  toggleShuffle: () => void;
  ambientTracks: SiteAmbientTrack[];
  currentAmbientTrack: SiteAmbientTrack | null;
  ambientIsPlaying: boolean;
  ambientHasPaused: boolean;
  ambientLoading: boolean;
  ambientVolume: number;
  playAmbientTrack: (trackId: string) => void;
  toggleAmbientPlay: () => void;
  stopAmbientAndReset: () => void;
  setAmbientVolume: (vol: number) => void;
  refreshAmbientMusic: (opts?: { throwOnError?: boolean }) => Promise<void>;
  notifications: AppNotification[];
  unreadNotificationCount: number;
  notificationsLoading: boolean;
  refreshNotifications: (opts?: { silent?: boolean; throwOnError?: boolean }) => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  deleteNotification: (id: string) => Promise<void>;
  updateNotificationPrefs: (prefs: NotificationPreferences) => Promise<void>;
  pendingPostTarget: { postId: string; commentId?: string | null } | null;
  openCommunityPost: (postId: string, commentId?: string | null) => void;
  clearPendingPostTarget: () => void;
  conversations: DirectConversation[];
  unreadMessageCount: number;
  messagesOpen: boolean;
  activeChatTarget: ChatRecipientTarget | null;
  openMessages: (target?: ChatRecipientTarget | null) => void;
  selectChatTarget: (target: ChatRecipientTarget | null) => void;
  closeMessages: () => void;
  communityVersion: number;
  bumpCommunityVersion: () => void;
  musicVersion: number;
  siteVersion: number;
  profileVersion: number;
  isOnline: boolean;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  confirmAction: (opts: ConfirmOptions) => void;
}

const LOCAL_READING_KEY = 'gocrieng_reading_prefs';
const LOCAL_THEME_KEY = 'gocrieng_guest_theme';
const LOCAL_AMBIENT_TRACK_KEY = 'gocrieng_ambient_track_id';
const LOCAL_AMBIENT_VOLUME_KEY = 'gocrieng_ambient_volume';
const LOCAL_AMBIENT_TIME_KEY = 'gocrieng_ambient_time';
const LOCAL_MUSIC_ORDER_KEY = 'gocrieng_music_queue_order_v1';

export interface AudioProgressValue {
  currentTime: number;
  duration: number;
  ambientCurrentTime: number;
  ambientDuration: number;
}

const AppContext = createContext<AppContextValue | null>(null);
const AudioProgressContext = createContext<AudioProgressValue>({
  currentTime: 0,
  duration: 0,
  ambientCurrentTime: 0,
  ambientDuration: 0,
});

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

export function useAudioProgress(): AudioProgressValue {
  return useContext(AudioProgressContext);
}

function getStoredGuestReadingPrefs(): ReadingPreferences {
  try {
    const raw = localStorage.getItem(LOCAL_READING_KEY);
    if (!raw) return { ...DEFAULT_READING_PREFS };
    const parsed = JSON.parse(raw) as Partial<ReadingPreferences>;
    return {
      ...DEFAULT_READING_PREFS,
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_READING_PREFS };
  }
}

function playGentleNotificationChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = 'sine';
    osc2.type = 'sine';
    osc1.frequency.setValueAtTime(523.25, now);
    osc2.frequency.setValueAtTime(659.25, now + 0.08);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.06, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc1.stop(now + 0.18);
    osc2.start(now + 0.08);
    osc2.stop(now + 0.38);
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 500);
  } catch {
    // Ignore unsupported AudioContext
  }
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [hasAdmin, setHasAdmin] = useState(true);

  const [currentPage, setCurrentPage] = useState<PageId>('home');
  const [editEntryId, setEditEntryId] = useState<string | null>(null);
  const [prefillDate, setPrefillDate] = useState<string | null>(null);
  const [diaryPrefill, setDiaryPrefill] = useState<DiaryPrefillPayload | null>(null);
  const [profileUserId, setProfileUserId] = useState<string | null>(null);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalReason, setAuthModalReason] = useState<string | null>(null);
  const [authModalInitialMode, setAuthModalInitialMode] = useState<'login' | 'register'>('login');
  const [avatarModalOpen, setAvatarModalOpen] = useState(false);
  const [ideaModalOpen, setIdeaModalOpen] = useState(false);
  const [readingPanelOpen, setReadingPanelOpen] = useState(false);

  const [guestThemeOverride, setGuestThemeOverride] = useState<'light' | 'dark' | null>(() => {
    try {
      const stored = localStorage.getItem(LOCAL_THEME_KEY);
      return stored === 'light' || stored === 'dark' ? stored : null;
    } catch {
      return null;
    }
  });
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    setSystemPrefersDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const [readingPrefs, setReadingPrefs] = useState<ReadingPreferences>(() =>
    getStoredGuestReadingPrefs()
  );

  const [appearance, setAppearance] = useState<SiteAppearanceConfig>(DEFAULT_APPEARANCE);
  const [branding, setBranding] = useState<SiteBrandingConfig>(DEFAULT_BRANDING);

  const [confirmState, setConfirmState] = useState<ConfirmOptions | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const unreadNotificationCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );
  const [notificationsLoading, setNotificationsLoading] = useState(false);

  const [conversations, setConversations] = useState<DirectConversation[]>([]);
  const [messagesOpen, setMessagesOpen] = useState(false);
  const [activeChatTarget, setActiveChatTarget] = useState<ChatRecipientTarget | null>(null);
  const unreadMessageCount = useMemo(() => {
    if (!user?.id) return 0;
    return conversations.reduce(
      (sum, c) => sum + (c.participantA === user.id ? c.unreadA : c.unreadB),
      0
    );
  }, [conversations, user?.id]);

  const [pendingPostTarget, setPendingPostTarget] = useState<{
    postId: string;
    commentId?: string | null;
  } | null>(null);
  const pendingNavRef = useRef<{
    page: PageId;
    opts?: {
      editEntryId?: string | null;
      prefillDate?: string | null;
      profileUserId?: string | null;
      prefillPrompt?: DiaryPrefillPayload | null;
    };
  } | null>(null);
  const pendingChatRef = useRef<{ target: ChatRecipientTarget | null } | null>(null);
  const messagesOpenRef = useRef(false);
  const activeChatTargetRef = useRef<ChatRecipientTarget | null>(null);
  useEffect(() => {
    messagesOpenRef.current = messagesOpen;
  }, [messagesOpen]);
  useEffect(() => {
    activeChatTargetRef.current = activeChatTarget;
  }, [activeChatTarget]);

  const soundEnabledRef = useRef(DEFAULT_NOTIFICATION_PREFS.soundEnabled);
  const notifPrefsRef = useRef<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFS);
  useEffect(() => {
    soundEnabledRef.current = user?.notificationPrefs?.soundEnabled ?? true;
    notifPrefsRef.current = user?.notificationPrefs ?? DEFAULT_NOTIFICATION_PREFS;
  }, [user?.notificationPrefs]);

  const [sitePlaylists, setSitePlaylists] = useState<SitePlaylist[]>([]);
  const [siteTracks, setSiteTracks] = useState<SiteMusicTrack[]>([]);
  const [siteTrackOrder, setSiteTrackOrder] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_MUSIC_ORDER_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const [currentTrackId, setCurrentTrackId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.75);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('all');
  const [isShuffle, setIsShuffle] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const loadedTrackIdRef = useRef<string | null>(null);
  const sitePlaySeqRef = useRef(0);

  // Independent Background Music (Nhạc nền) State & Refs
  const [ambientTracks, setAmbientTracks] = useState<SiteAmbientTrack[]>([]);
  const [currentAmbientTrackId, setCurrentAmbientTrackId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LOCAL_AMBIENT_TRACK_KEY) || null;
    } catch {
      return null;
    }
  });
  const [ambientIsPlaying, setAmbientIsPlaying] = useState(false);
  const [ambientLoading, setAmbientLoading] = useState(false);
  const [ambientCurrentTime, setAmbientCurrentTime] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(LOCAL_AMBIENT_TIME_KEY));
      return Number.isFinite(saved) && saved > 0 ? saved : 0;
    } catch {
      return 0;
    }
  });
  const [ambientHasPaused, setAmbientHasPaused] = useState<boolean>(() => ambientCurrentTime > 0.5);
  const [ambientDuration, setAmbientDuration] = useState(0);
  const [ambientVolume, setAmbientVolumeState] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(LOCAL_AMBIENT_VOLUME_KEY));
      return Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 0.45;
    } catch {
      return 0.45;
    }
  });

  const ambientAudioRef = useRef<HTMLAudioElement | null>(null);
  const loadedAmbientIdRef = useRef<string | null>(null);
  const ambientPlaySeqRef = useRef(0);
  const pendingAmbientSeekRef = useRef<number | null>(ambientCurrentTime > 0.5 ? ambientCurrentTime : null);
  const lastSavedAmbientTimeRef = useRef<number>(ambientCurrentTime);

  const [communityVersion, setCommunityVersion] = useState(0);
  const [musicVersion, setMusicVersion] = useState(0);
  const [siteVersion, setSiteVersion] = useState(0);
  const [profileVersion, setProfileVersion] = useState(0);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const showToast = useCallback(
    (message: string, type: 'success' | 'error' | 'info' = 'success') => {
      if (type === 'error') {
        toast.error(message, { duration: 4200 });
      } else if (type === 'info') {
        toast.info(message, { duration: 3500 });
      } else {
        toast.success(message, { duration: 3500 });
      }
    },
    []
  );

  const presetIsDark = Boolean(THEME_PRESETS[appearance.preset]?.isDark);
  const activeTheme: 'light' | 'dark' = user
    ? user.theme
    : guestThemeOverride ?? (presetIsDark || systemPrefersDark ? 'dark' : 'light');

  useEffect(() => {
    const root = document.documentElement;
    const isDark = activeTheme === 'dark';
    root.classList.toggle('dark', isDark);
    root.style.colorScheme = activeTheme;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#111615' : '#4C7E6D');
    }
    try {
      if (user || guestThemeOverride) {
        localStorage.setItem(LOCAL_THEME_KEY, activeTheme);
      }
    } catch {
      // ignore storage quota errors
    }
  }, [activeTheme, guestThemeOverride, user]);

  useEffect(() => {
    const root = document.documentElement;
    const fontList = Array.isArray(FONT_OPTIONS) ? FONT_OPTIONS : [];
    const defaultFontCss =
      fontList.find((f) => f.id === appearance?.defaultFont)?.css ||
      fontList[0]?.css ||
      "'Manrope', 'Plus Jakarta Sans', system-ui, sans-serif";
    root.style.setProperty('--site-font-body', defaultFontCss);
    root.style.setProperty(
      '--site-font-display',
      appearance?.defaultFont === 'lora'
        ? "'Lora', 'Source Serif 4', Georgia, serif"
        : "'Source Serif 4', 'Lora', Georgia, serif"
    );

    if (activeTheme === 'light' && !presetIsDark) {
      root.style.setProperty('--bg-canvas', appearance.bgColor || '#F6F8F7');
      root.style.setProperty('--bg-surface', appearance.cardColor || '#FFFFFF');
      root.style.setProperty(
        '--bg-muted',
        'color-mix(in srgb, var(--bg-canvas) 91%, var(--accent-sage-deep) 9%)'
      );
      root.style.setProperty('--text-primary', appearance.textColor || '#18221E');
      root.style.setProperty('--btn-bg', appearance.buttonColor || '#4C7E6D');
      root.style.setProperty('--accent-sage-deep', appearance.primaryColor || '#4C7E6D');
      root.style.setProperty('--border-hairline', appearance.borderColor || '#DCE4DF');
    } else if (activeTheme === 'dark' && presetIsDark) {
      root.style.setProperty('--bg-canvas', appearance.bgColor || '#111615');
      root.style.setProperty('--bg-surface', appearance.cardColor || '#19201E');
      root.style.setProperty(
        '--bg-muted',
        'color-mix(in srgb, var(--bg-canvas) 88%, var(--accent-sage-deep) 12%)'
      );
      root.style.setProperty('--text-primary', appearance.textColor || '#EEF3F0');
      root.style.setProperty('--btn-bg', appearance.buttonColor || '#427362');
      root.style.setProperty('--accent-sage-deep', appearance.primaryColor || '#62B89A');
      root.style.setProperty('--border-hairline', appearance.borderColor || '#2B3632');
    } else {
      root.style.removeProperty('--bg-canvas');
      root.style.removeProperty('--bg-surface');
      root.style.removeProperty('--bg-muted');
      root.style.removeProperty('--text-primary');
      root.style.removeProperty('--btn-bg');
      root.style.removeProperty('--accent-sage-deep');
      root.style.removeProperty('--border-hairline');
    }
  }, [activeTheme, appearance, presetIsDark]);

  useEffect(() => {
    const root = document.documentElement;
    const fontList = Array.isArray(FONT_OPTIONS) ? FONT_OPTIONS : [];
    const fontCss =
      fontList.find((f) => f.id === readingPrefs?.fontFamily)?.css ||
      fontList[0]?.css ||
      "'Manrope', 'Plus Jakarta Sans', system-ui, sans-serif";
    root.style.setProperty('--reading-font', fontCss);
    root.style.setProperty('--reading-size', `${readingPrefs.fontSize}px`);
    root.style.setProperty('--reading-line-height', String(readingPrefs.lineHeight));
    root.style.setProperty(
      '--reading-letter-spacing',
      readingPrefs.readableMode ? '0.015em' : '0em'
    );
  }, [readingPrefs]);

  const applyMusicList = useCallback(
    (playlists: SitePlaylist[] | undefined, tracks: SiteMusicTrack[] | undefined) => {
      const safePlaylists = Array.isArray(playlists) ? playlists : [];
      const safeTracks = Array.isArray(tracks) ? tracks : [];
      setSitePlaylists(safePlaylists);
      setSiteTracks(safeTracks);
      if (loadedTrackIdRef.current && !safeTracks.some((t) => t.id === loadedTrackIdRef.current)) {
        sitePlaySeqRef.current += 1;
        if (audioRef.current) {
          audioRef.current.pause();
          audioRef.current.removeAttribute('src');
          audioRef.current.load();
        }
        loadedTrackIdRef.current = null;
        setIsPlaying(false);
        setCurrentTime(0);
        setDuration(0);
      }
      setCurrentTrackId((prev) => {
        if (prev && safeTracks.some((t) => t.id === prev)) return prev;
        const def = safeTracks.find((t) => t.isDefault) || safeTracks[0];
        return def?.id ?? null;
      });
    },
    []
  );

  const refreshSiteConfig = useCallback(async (opts?: { throwOnError?: boolean }) => {
    try {
      const res = await fetchSiteSettingsOnce();
      setAppearance(res.appearance);
      setBranding(res.branding);
      setHasAdmin(res.hasAdmin);
    } catch (err) {
      if (opts?.throwOnError) throw err;
    }
  }, []);

  const applyAmbientList = useCallback((tracks: SiteAmbientTrack[] | undefined) => {
    const safeTracks = Array.isArray(tracks) ? tracks : [];
    setAmbientTracks(safeTracks);

    let persistedTrackId: string | null = null;
    try {
      persistedTrackId = localStorage.getItem(LOCAL_AMBIENT_TRACK_KEY);
    } catch {
      // ignore
    }

    const loadedMissing =
      Boolean(loadedAmbientIdRef.current) &&
      !safeTracks.some((t) => t.id === loadedAmbientIdRef.current);
    const persistedMissing =
      !loadedAmbientIdRef.current &&
      Boolean(persistedTrackId) &&
      !safeTracks.some((t) => t.id === persistedTrackId);

    if (loadedMissing || persistedMissing) {
      ambientPlaySeqRef.current += 1;
      if (loadedMissing && ambientAudioRef.current) {
        ambientAudioRef.current.pause();
        ambientAudioRef.current.removeAttribute('src');
        ambientAudioRef.current.load();
      }
      loadedAmbientIdRef.current = null;
      pendingAmbientSeekRef.current = null;
      lastSavedAmbientTimeRef.current = 0;
      setAmbientIsPlaying(false);
      setAmbientHasPaused(false);
      setAmbientLoading(false);
      setAmbientCurrentTime(0);
      setAmbientDuration(0);
      try {
        localStorage.removeItem(LOCAL_AMBIENT_TIME_KEY);
        if (persistedMissing) {
          localStorage.removeItem(LOCAL_AMBIENT_TRACK_KEY);
        }
      } catch {
        // ignore
      }
    }
    setCurrentAmbientTrackId((prev) => {
      if (prev && safeTracks.some((t) => t.id === prev)) return prev;
      const def = safeTracks.find((t) => t.isDefault) || safeTracks[0];
      return def?.id ?? null;
    });
  }, []);

  const refreshSiteMusic = useCallback(
    async (opts?: { throwOnError?: boolean }) => {
      try {
        const res = await fetchPublicMusicOnce();
        applyMusicList(res.playlists, res.tracks);
      } catch (err) {
        if (opts?.throwOnError) throw err;
      }
    },
    [applyMusicList]
  );

  const refreshAmbientMusic = useCallback(
    async (opts?: { throwOnError?: boolean }) => {
      try {
        const tracks = await fetchPublicAmbientTracksOnce();
        applyAmbientList(tracks);
      } catch (err) {
        if (opts?.throwOnError) throw err;
      }
    },
    [applyAmbientList]
  );

  const refreshMe = useCallback(async () => {
    const current = auth.currentUser;
    if (!current) {
      setUser(null);
      return;
    }
    try {
      const synced = await syncAuthenticatedUser(current);
      setUser(synced);
      setReadingPrefs(synced.readingPrefs);
      if (synced.role === 'admin') setHasAdmin(true);
    } catch (err) {
      showToast(
        getFriendlyFirebaseErrorMessage(err, 'Không thể làm mới thông tin tài khoản.'),
        'error'
      );
      setUser(null);
    }
  }, [showToast]);

  const refreshNotifications = useCallback(
    async (opts?: { silent?: boolean; throwOnError?: boolean }) => {
      if (!user) {
        setNotifications([]);
        return;
      }
      if (!opts?.silent) setNotificationsLoading(true);
      try {
        const res = await fetchUserNotificationsOnce(user.id, 120);
        setNotifications(res.notifications);
      } catch (err) {
        if (opts?.throwOnError) throw err;
      } finally {
        if (!opts?.silent) setNotificationsLoading(false);
      }
    },
    [user]
  );

  // Firebase Auth listener (with safety timeout so initial screen never stays blocked)
  useEffect(() => {
    let active = true;
    const safetyTimer = window.setTimeout(() => {
      if (active) setAuthLoading(false);
    }, 5000);

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      window.clearTimeout(safetyTimer);
      if (!active) return;
      if (!fbUser) {
        setUser(null);
        setNotifications([]);
        setConversations([]);
        setMessagesOpen(false);
        setActiveChatTarget(null);
        setReadingPrefs(getStoredGuestReadingPrefs());
        setAuthLoading(false);
        return;
      }

      try {
        const profile = await syncAuthenticatedUser(fbUser);
        if (!active) return;
        setUser(profile);
        setReadingPrefs(profile.readingPrefs);
        if (profile.role === 'admin') setHasAdmin(true);
      } catch (err) {
        if (!active) return;
        setUser(null);
        showToast(
          getFriendlyFirebaseErrorMessage(err, 'Không thể xác thực tài khoản Google.'),
          'error'
        );
      } finally {
        if (active) setAuthLoading(false);
      }
    });

    checkHasAnyAdmin().then((v) => {
      if (active) setHasAdmin(v);
    });

    return () => {
      active = false;
      window.clearTimeout(safetyTimer);
      unsub();
    };
  }, [showToast]);

  // Real-time Firestore listeners for shared site appearance/branding, shared music library, and community feed
  useEffect(() => {
    const unsubSite = subscribeSiteSettings(
      (nextAppearance) => {
        setAppearance(nextAppearance);
        setSiteVersion((v) => v + 1);
      },
      (nextBranding) => {
        setBranding(nextBranding);
        setSiteVersion((v) => v + 1);
      },
      () => {
        // Ignore transient Firestore listener error on siteSettings
      }
    );

    const unsubMusic = subscribePublicMusicTracks(
      (playlists, tracks) => {
        applyMusicList(playlists, tracks);
        setMusicVersion((v) => v + 1);
      },
      () => {
        // Ignore transient Firestore listener error on music tracks
      }
    );

    const unsubAmbient = subscribePublicAmbientTracks(
      (tracks) => {
        applyAmbientList(tracks);
        setMusicVersion((v) => v + 1);
      },
      () => {
        // Ignore transient Firestore listener error on ambient tracks
      }
    );

    const handleOnline = () => {
      setIsOnline(true);
      void refreshSiteConfig();
      void refreshSiteMusic();
      void refreshAmbientMusic();
      setCommunityVersion((v) => v + 1);
      setProfileVersion((v) => v + 1);
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      unsubSite();
      unsubMusic();
      unsubAmbient();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [applyAmbientList, applyMusicList, refreshAmbientMusic, refreshSiteConfig, refreshSiteMusic]);

  // Resilient real-time listener for public community feed (active only on feed/profile pages)
  useEffect(() => {
    const needsPublicSignal =
      currentPage === 'home' || currentPage === 'community' || currentPage === 'profile';
    if (!needsPublicSignal) return;

    let active = true;
    let unsub: (() => void) | null = null;
    let retryTimer: number | null = null;
    let retryDelay = 4000;

    const attach = () => {
      if (!active) return;
      unsub?.();
      unsub = subscribePublicFeedSignal(
        () => {
          retryDelay = 4000;
          setCommunityVersion((v) => v + 1);
          setProfileVersion((v) => v + 1);
        },
        () => {
          if (!active) return;
          if (retryTimer !== null) window.clearTimeout(retryTimer);
          const delay = retryDelay;
          retryDelay = Math.min(15000, Math.round(retryDelay * 1.6));
          retryTimer = window.setTimeout(() => {
            if (!active) return;
            attach();
            setCommunityVersion((v) => v + 1);
            setProfileVersion((v) => v + 1);
          }, delay);
        }
      );
    };

    attach();

    return () => {
      active = false;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      unsub?.();
    };
  }, [currentPage, user?.id]);

  const bumpCommunityVersion = useCallback(() => {
    setCommunityVersion((v) => v + 1);
    setProfileVersion((v) => v + 1);
  }, []);

  // Real-time Firestore listener for the signed-in user's own diary entries on personal pages
  useEffect(() => {
    const needsPersonalSignal =
      currentPage === 'home' ||
      currentPage === 'memories' ||
      currentPage === 'diary' ||
      currentPage === 'profile' ||
      currentPage === 'sanctuary3d';
    if (authLoading || !user?.id || !needsPersonalSignal) return;

    const unsub = subscribeMyDiarySignal(
      user.id,
      () => {
        setCommunityVersion((v) => v + 1);
      },
      () => {
        // Ignore transient listener error on user diary entries
      }
    );

    return () => {
      unsub();
    };
  }, [authLoading, currentPage, user?.id]);

  // Attach heavy admin collection listeners only while viewing the Admin page
  useEffect(() => {
    if (authLoading || !user?.id || user.role !== 'admin' || currentPage !== 'admin') return;

    const unsub = subscribeAdminDiarySignal(
      () => {
        setCommunityVersion((v) => v + 1);
        setProfileVersion((v) => v + 1);
      },
      () => {
        // Ignore transient listener error on admin signal
      }
    );

    return () => {
      unsub();
    };
  }, [authLoading, currentPage, user?.id, user?.role]);

  // Real-time Firestore listener for authenticated user notifications (only after auth resolved)
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const notifInitRef = useRef(false);
  useEffect(() => {
    if (authLoading || !user?.id) {
      seenNotifIdsRef.current.clear();
      notifInitRef.current = false;
      return;
    }

    setNotificationsLoading(true);
    const unsub = subscribeUserNotifications(
      user.id,
      (items, unreadCount) => {
        setNotifications(items);
        setNotificationsLoading(false);

        if (!notifInitRef.current) {
          notifInitRef.current = true;
          seenNotifIdsRef.current = new Set(items.map((i) => i.id));
          if (unreadCount > 0 && notifPrefsRef.current.inAppEnabled) {
            const newestUnread = items.find((i) => !i.isRead);
            if (unreadCount === 1 && newestUnread) {
              const singleText =
                newestUnread.type === 'comment_like'
                  ? 'đã thích bình luận của bạn'
                  : newestUnread.type === 'post_bookmark'
                    ? 'đã lưu bài viết của bạn'
                    : newestUnread.type === 'comment'
                      ? 'đã bình luận bài viết của bạn'
                      : newestUnread.type === 'reply'
                        ? 'đã trả lời bình luận của bạn'
                        : newestUnread.type === 'follow'
                          ? 'đã bắt đầu theo dõi bạn'
                          : 'đã thích bài viết của bạn';
              showToast(`${newestUnread.actor.displayName} ${singleText}`, 'info');
            } else {
              showToast(`Bạn có ${unreadCount} thông báo tương tác mới.`, 'info');
            }
          }
          return;
        }

        const prefs = notifPrefsRef.current;
        const freshUnread = items.filter((i) => {
          if (i.isRead || seenNotifIdsRef.current.has(i.id)) return false;
          if (!prefs.inAppEnabled) return false;
          if (i.type === 'post_like') return prefs.postLikes;
          if (i.type === 'comment_like') return prefs.commentLikes;
          if (i.type === 'post_bookmark') return prefs.postBookmarks;
          if (i.type === 'comment' || i.type === 'reply') return prefs.comments ?? true;
          return true;
        });
        items.forEach((i) => seenNotifIdsRef.current.add(i.id));

        if (freshUnread.length > 0) {
          const newest = freshUnread[0];
          if (soundEnabledRef.current) {
            playGentleNotificationChime();
          }
          const actionText =
            newest.type === 'post_reaction'
              ? 'đã thả biểu cảm vào bài viết của bạn'
              : newest.type === 'comment_like'
                ? 'đã thích bình luận của bạn'
                : newest.type === 'post_bookmark'
                  ? 'đã lưu bài viết của bạn'
                  : newest.type === 'comment'
                    ? 'đã bình luận bài viết của bạn'
                    : newest.type === 'reply'
                      ? 'đã trả lời bình luận của bạn'
                      : newest.type === 'follow'
                        ? 'đã bắt đầu theo dõi bạn'
                        : newest.type === 'system'
                          ? 'đã phản hồi ý tưởng của bạn'
                          : 'đã thích bài viết của bạn';
          showToast(`${newest.actor.displayName} ${actionText}`, 'info');
        }
      },
      (err) => {
        console.warn('Không thể lắng nghe thông báo:', err);
        setNotificationsLoading(false);
      }
    );

    return () => {
      unsub();
    };
  }, [authLoading, showToast, user?.id]);

  // Real-time Firestore listener for direct message conversations
  const seenConvTimestampsRef = useRef<Map<string, string>>(new Map());
  const convInitRef = useRef(false);
  useEffect(() => {
    if (authLoading || !user?.id) {
      seenConvTimestampsRef.current.clear();
      convInitRef.current = false;
      setConversations([]);
      return;
    }

    const unsub = subscribeUserConversations(
      user.id,
      (list) => {
        setConversations(list);
        if (!convInitRef.current) {
          convInitRef.current = true;
          const nextMap = new Map<string, string>();
          list.forEach((c) => nextMap.set(c.id, `${c.lastMessageAt}|${c.lastMessageSenderId || ''}`));
          seenConvTimestampsRef.current = nextMap;
          return;
        }

        const prevMap = seenConvTimestampsRef.current;
        let newestIncoming: DirectConversation | null = null;
        for (const c of list) {
          const sig = `${c.lastMessageAt}|${c.lastMessageSenderId || ''}`;
          const prevSig = prevMap.get(c.id);
          const myUnread = c.participantA === user.id ? c.unreadA : c.unreadB;
          if (
            sig !== prevSig &&
            c.lastMessageSenderId &&
            c.lastMessageSenderId !== user.id &&
            myUnread > 0
          ) {
            const activeConvId =
              messagesOpenRef.current && activeChatTargetRef.current?.id
                ? getConversationId(user.id, activeChatTargetRef.current.id)
                : null;
            if (activeConvId !== c.id && !newestIncoming) {
              newestIncoming = c;
            }
          }
        }
        const nextMap = new Map<string, string>();
        list.forEach((c) => nextMap.set(c.id, `${c.lastMessageAt}|${c.lastMessageSenderId || ''}`));
        seenConvTimestampsRef.current = nextMap;

        if (newestIncoming && notifPrefsRef.current.inAppEnabled) {
          const senderName =
            newestIncoming.participantA === user.id
              ? newestIncoming.participantBName
              : newestIncoming.participantAName;
          if (soundEnabledRef.current) {
            playGentleNotificationChime();
          }
          showToast(`Tin nhắn mới từ ${senderName}: ${newestIncoming.lastMessageText}`, 'info');
        }
      },
      () => {
        // Handled cleanly inside service
      }
    );

    return () => {
      unsub();
    };
  }, [authLoading, showToast, user?.id]);

  // Real-time online/offline presence heartbeat for the authenticated user
  useEffect(() => {
    if (authLoading || !user?.id) return;
    const uid = user.id;

    const syncPresenceNow = () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const visible = typeof document === 'undefined' || document.visibilityState === 'visible';
      void setUserPresence(uid, visible);
    };

    syncPresenceNow();

    const heartbeatTimer = window.setInterval(() => {
      if (
        (typeof document === 'undefined' || document.visibilityState === 'visible') &&
        (typeof navigator === 'undefined' || navigator.onLine)
      ) {
        void setUserPresence(uid, true, { force: true });
      }
    }, PRESENCE_HEARTBEAT_MS);

    const handleVisibility = () => syncPresenceNow();
    const handleOnlineEvt = () => syncPresenceNow();
    const handlePageHide = () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      void setUserPresence(uid, false, { force: true });
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnlineEvt);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.clearInterval(heartbeatTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnlineEvt);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [authLoading, user?.id]);

  const navigate = useCallback(
    (
      page: PageId,
      opts?: {
        editEntryId?: string | null;
        prefillDate?: string | null;
        profileUserId?: string | null;
        prefillPrompt?: DiaryPrefillPayload | null;
      }
    ) => {
      const privatePages: PageId[] = ['diary', 'voice', 'dashboard', 'memories', 'account', 'admin'];
      if (!user && privatePages.includes(page)) {
        pendingNavRef.current = { page, opts };
        setAuthModalReason('Đăng nhập bằng Google để viết nhật ký và lưu giữ kỷ niệm riêng tư.');
        setAuthModalOpen(true);
        return;
      }
      if (page === 'admin' && user?.role !== 'admin') {
        showToast('Chỉ Quản trị viên mới có quyền truy cập khu vực này.', 'error');
        return;
      }

      if (opts && 'editEntryId' in opts) {
        setEditEntryId(opts.editEntryId ?? null);
      } else if (page !== 'diary') {
        setEditEntryId(null);
      }
      if (opts && 'prefillDate' in opts) {
        setPrefillDate(opts.prefillDate ?? null);
      }
      if (opts && 'prefillPrompt' in opts) {
        setDiaryPrefill(opts.prefillPrompt ?? null);
      } else if (page !== 'diary') {
        setDiaryPrefill(null);
      }
      if (opts && 'profileUserId' in opts) {
        setProfileUserId(opts.profileUserId ?? null);
      }
      setCurrentPage((prev) => {
        if (prev === page || page === 'sanctuary3d') {
          window.scrollTo({ top: 0, behavior: 'auto' });
        }
        return page;
      });
    },
    [showToast, user]
  );

  const openAuthModal = useCallback((reason?: string, mode: 'login' | 'register' = 'login') => {
    pendingNavRef.current = null;
    pendingChatRef.current = null;
    setAuthModalReason(reason || null);
    setAuthModalInitialMode(mode);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    pendingNavRef.current = null;
    pendingChatRef.current = null;
    setAuthModalOpen(false);
    setAuthModalReason(null);
  }, []);

  const openMessages = useCallback(
    (target?: ChatRecipientTarget | null) => {
      if (!user) {
        pendingNavRef.current = null;
        pendingChatRef.current = { target: target ?? null };
        setAuthModalReason('Đăng nhập bằng Google để nhắn tin trò chuyện với mọi người.');
        setAuthModalOpen(true);
        return;
      }
      setReadingPanelOpen(false);
      if (target) {
        if (target.id === user.id) {
          setActiveChatTarget(null);
          setMessagesOpen(true);
          return;
        }
        setActiveChatTarget(target);
      } else {
        setActiveChatTarget(null);
      }
      setMessagesOpen(true);
    },
    [user]
  );

  const selectChatTarget = useCallback((target: ChatRecipientTarget | null) => {
    setActiveChatTarget(target);
  }, []);

  const closeMessages = useCallback(() => {
    setMessagesOpen(false);
    setActiveChatTarget(null);
  }, []);

  const openAvatarModal = useCallback(() => {
    if (!user) return;
    setAvatarModalOpen(true);
  }, [user]);

  const closeAvatarModal = useCallback(() => {
    setAvatarModalOpen(false);
  }, []);

  const openIdeaModal = useCallback(() => {
    setReadingPanelOpen(false);
    setIdeaModalOpen(true);
  }, []);

  const closeIdeaModal = useCallback(() => {
    setIdeaModalOpen(false);
  }, []);

  const loginWithGoogle = useCallback(async () => {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const profile = await syncAuthenticatedUser(cred.user);
      setUser(profile);
      setReadingPrefs(profile.readingPrefs);
      if (profile.role === 'admin') setHasAdmin(true);
      setAuthModalOpen(false);
      setAuthModalReason(null);
      setCommunityVersion((v) => v + 1);
      setProfileVersion((v) => v + 1);

      const pending = pendingNavRef.current;
      pendingNavRef.current = null;
      if (pending) {
        const { page, opts } = pending;
        if (page === 'admin' && profile.role !== 'admin') {
          showToast('Chỉ Quản trị viên mới có quyền truy cập khu vực này.', 'error');
        } else {
          if (opts && 'editEntryId' in opts) {
            setEditEntryId(opts.editEntryId ?? null);
          } else if (page !== 'diary') {
            setEditEntryId(null);
          }
          if (opts && 'prefillDate' in opts) {
            setPrefillDate(opts.prefillDate ?? null);
          }
          if (opts && 'prefillPrompt' in opts) {
            setDiaryPrefill(opts.prefillPrompt ?? null);
          } else if (page !== 'diary') {
            setDiaryPrefill(null);
          }
          if (opts && 'profileUserId' in opts) {
            setProfileUserId(opts.profileUserId ?? null);
          }
          setCurrentPage(page);
          window.scrollTo({ top: 0, behavior: 'auto' });
        }
      }

      const pendingChat = pendingChatRef.current;
      pendingChatRef.current = null;
      if (pendingChat) {
        if (pendingChat.target && pendingChat.target.id !== profile.id) {
          setActiveChatTarget(pendingChat.target);
        } else {
          setActiveChatTarget(null);
        }
        setMessagesOpen(true);
      }

      showToast(`Chào mừng ${profile.displayName} đã trở về.`, 'success');
    } catch (err) {
      throw new Error(getFriendlyFirebaseErrorMessage(err, 'Không thể đăng nhập bằng Google.'));
    }
  }, [showToast]);

  const logout = useCallback(async () => {
    const currentUid = auth.currentUser?.uid || user?.id;
    if (currentUid) {
      await setUserPresence(currentUid, false).catch(() => {});
    }
    try {
      await signOut(auth);
    } catch {
      // ignore
    }
    pendingNavRef.current = null;
    pendingChatRef.current = null;
    setUser(null);
    setNotifications([]);
    setConversations([]);
    setMessagesOpen(false);
    setActiveChatTarget(null);
    setEditEntryId(null);
    setReadingPrefs(getStoredGuestReadingPrefs());
    setCurrentPage((prev) =>
      ['diary', 'voice', 'dashboard', 'memories', 'account', 'admin'].includes(prev) ? 'home' : prev
    );
    setCommunityVersion((v) => v + 1);
    setProfileVersion((v) => v + 1);
    showToast('Bạn đã đăng xuất an toàn.', 'info');
  }, [showToast, user?.id]);

  const markNotificationRead = useCallback(
    async (id: string) => {
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
      try {
        await markNotificationReadDoc(id);
      } catch {
        void refreshNotifications({ silent: true });
      }
    },
    [refreshNotifications]
  );

  const markAllNotificationsRead = useCallback(async () => {
    if (!user) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    try {
      await markAllNotificationsReadDocs(user.id);
    } catch {
      void refreshNotifications({ silent: true });
    }
  }, [refreshNotifications, user]);

  const deleteNotification = useCallback(
    async (id: string) => {
      setNotifications((prev) => prev.filter((n) => n.id !== id));
      try {
        await deleteNotificationDoc(id);
      } catch {
        void refreshNotifications({ silent: true });
      }
    },
    [refreshNotifications]
  );

  const updateNotificationPrefs = useCallback(
    async (next: NotificationPreferences) => {
      if (!user) return;
      setUser({ ...user, notificationPrefs: next });
      try {
        const updated = await updateMyProfile(user.id, { notificationPrefs: next });
        setUser(updated);
      } catch {
        showToast('Không thể lưu cài đặt thông báo.', 'error');
      }
    },
    [showToast, user]
  );

  const openCommunityPost = useCallback(
    (postId: string, commentId?: string | null) => {
      setPendingPostTarget({ postId, commentId: commentId ?? null });
      navigate('community');
    },
    [navigate]
  );

  const clearPendingPostTarget = useCallback(() => {
    setPendingPostTarget(null);
  }, []);

  const updateUserState = useCallback((next: UserProfile) => {
    setUser(next);
    setReadingPrefs(next.readingPrefs);
    setProfileVersion((v) => v + 1);
    setCommunityVersion((v) => v + 1);
  }, []);

  const toggleTheme = useCallback(async () => {
    if (!user) {
      const next = activeTheme === 'dark' ? 'light' : 'dark';
      setGuestThemeOverride(next);
      try {
        localStorage.setItem(LOCAL_THEME_KEY, next);
      } catch {
        // ignore
      }
      return;
    }
    const nextTheme = user.theme === 'dark' ? 'light' : 'dark';
    setUser({ ...user, theme: nextTheme });
    setGuestThemeOverride(nextTheme);
    try {
      localStorage.setItem(LOCAL_THEME_KEY, nextTheme);
    } catch {
      // ignore
    }
    try {
      const updated = await updateMyProfile(user.id, { theme: nextTheme });
      setUser(updated);
    } catch {
      showToast('Không thể lưu chế độ giao diện.', 'error');
    }
  }, [activeTheme, showToast, user]);

  const updateReadingPrefs = useCallback(
    async (next: ReadingPreferences) => {
      setReadingPrefs(next);
      try {
        localStorage.setItem(LOCAL_READING_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      if (user) {
        try {
          const updated = await updateMyProfile(user.id, { readingPrefs: next });
          setUser(updated);
        } catch {
          showToast('Không thể đồng bộ cài đặt chữ lên tài khoản.', 'error');
        }
      }
    },
    [showToast, user]
  );

  const orderedSiteTracks = useMemo(() => {
    const safeTracks = Array.isArray(siteTracks) ? siteTracks : [];
    if (siteTrackOrder.length === 0) return safeTracks;
    const rank = new Map<string, number>();
    siteTrackOrder.forEach((id, idx) => rank.set(id, idx));
    return [...safeTracks].sort((a, b) => {
      const ra = rank.get(a.id);
      const rb = rank.get(b.id);
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return 0;
    });
  }, [siteTracks, siteTrackOrder]);

  const hasCustomTrackOrder = useMemo(
    () => siteTrackOrder.length > 0 && orderedSiteTracks.some((t, idx) => siteTracks[idx]?.id !== t.id),
    [orderedSiteTracks, siteTrackOrder.length, siteTracks]
  );

  const reorderSiteTracks = useCallback(
    (activeId: string, overId: string) => {
      if (!activeId || !overId || activeId === overId) return;
      const ids = orderedSiteTracks.map((t) => t.id);
      const oldIndex = ids.indexOf(activeId);
      const newIndex = ids.indexOf(overId);
      if (oldIndex === -1 || newIndex === -1) return;
      const nextIds = arrayMove(ids, oldIndex, newIndex);
      setSiteTrackOrder(nextIds);
      try {
        localStorage.setItem(LOCAL_MUSIC_ORDER_KEY, JSON.stringify(nextIds));
      } catch {
        // ignore storage quota errors
      }
    },
    [orderedSiteTracks]
  );

  const resetSiteTrackOrder = useCallback(() => {
    setSiteTrackOrder([]);
    try {
      localStorage.removeItem(LOCAL_MUSIC_ORDER_KEY);
    } catch {
      // ignore
    }
  }, []);

  const loadAndPlaySiteTrack = useCallback(
    async (trackId: string, shouldPlay: boolean) => {
      const audio = audioRef.current;
      if (!audio) return;
      const safeTracks = orderedSiteTracks;
      const track = safeTracks.find((t) => t.id === trackId);
      if (!track) return;

      const reqSeq = ++sitePlaySeqRef.current;
      try {
        if (loadedTrackIdRef.current !== trackId) {
          const resolvedUrl =
            track.audioUrl ||
            (await fetchChunkedAudioBlobUrl({
              collectionName: 'siteMusicTracks',
              docId: trackId,
              mimeType: track.mimeType,
            }));
          if (sitePlaySeqRef.current !== reqSeq) return;
          if (!resolvedUrl) {
            throw new Error('Không tìm thấy tệp âm thanh cho bài hát này.');
          }
          audio.src = resolvedUrl;
          audio.volume = volume;
          loadedTrackIdRef.current = trackId;
        }
        if (sitePlaySeqRef.current !== reqSeq) return;
        if (shouldPlay) {
          await audio.play();
          if (sitePlaySeqRef.current !== reqSeq) {
            audio.pause();
            return;
          }
          setIsPlaying(true);
        }
      } catch {
        if (sitePlaySeqRef.current === reqSeq) {
          setIsPlaying(false);
          showToast('Không thể phát bản nhạc này.', 'error');
        }
      }
    },
    [orderedSiteTracks, showToast, volume]
  );

  const playTrack = useCallback(
    (trackId: string) => {
      setCurrentTrackId(trackId);
      void loadAndPlaySiteTrack(trackId, true);
    },
    [loadAndPlaySiteTrack]
  );

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    const safeTracks = orderedSiteTracks;
    if (!audio || safeTracks.length === 0) return;
    if (!currentTrackId) {
      playTrack(safeTracks[0].id);
      return;
    }
    if (isPlaying) {
      sitePlaySeqRef.current += 1;
      audio.pause();
      setIsPlaying(false);
    } else {
      void loadAndPlaySiteTrack(currentTrackId, true);
    }
  }, [currentTrackId, isPlaying, loadAndPlaySiteTrack, orderedSiteTracks, playTrack]);

  const nextTrack = useCallback(() => {
    const safeTracks = orderedSiteTracks;
    if (safeTracks.length === 0) return;
    if (isShuffle && safeTracks.length > 1) {
      const candidates = safeTracks.filter((t) => t.id !== currentTrackId);
      const chosen = candidates[Math.floor(Math.random() * candidates.length)];
      if (chosen) playTrack(chosen.id);
      return;
    }
    const idx = safeTracks.findIndex((t) => t.id === currentTrackId);
    const nextIdx = idx === -1 ? 0 : (idx + 1) % safeTracks.length;
    playTrack(safeTracks[nextIdx].id);
  }, [currentTrackId, isShuffle, orderedSiteTracks, playTrack]);

  const prevTrack = useCallback(() => {
    const safeTracks = orderedSiteTracks;
    if (safeTracks.length === 0) return;
    if (audioRef.current && audioRef.current.currentTime > 3) {
      audioRef.current.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    const idx = safeTracks.findIndex((t) => t.id === currentTrackId);
    const prevIdx = idx <= 0 ? safeTracks.length - 1 : idx - 1;
    playTrack(safeTracks[prevIdx].id);
  }, [currentTrackId, orderedSiteTracks, playTrack]);

  const seekTo = useCallback((time: number) => {
    if (!audioRef.current) return;
    audioRef.current.currentTime = time;
    setCurrentTime(time);
  }, []);

  const setVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(1, vol));
    setVolumeState(clamped);
    if (audioRef.current) audioRef.current.volume = clamped;
  }, []);

  const handleTrackEnded = useCallback(() => {
    if (repeatMode === 'one' && audioRef.current) {
      audioRef.current.currentTime = 0;
      audioRef.current.play().catch(() => setIsPlaying(false));
      return;
    }
    if (repeatMode === 'all' || isShuffle) {
      nextTrack();
      return;
    }
    const safeTracks = orderedSiteTracks;
    const idx = safeTracks.findIndex((t) => t.id === currentTrackId);
    if (idx !== -1 && idx < safeTracks.length - 1) {
      playTrack(safeTracks[idx + 1].id);
    } else {
      setIsPlaying(false);
      setCurrentTime(0);
    }
  }, [currentTrackId, isShuffle, nextTrack, orderedSiteTracks, playTrack, repeatMode]);

  const saveAmbientTime = useCallback((timeSec: number) => {
    lastSavedAmbientTimeRef.current = timeSec;
    try {
      if (timeSec > 0.5) {
        localStorage.setItem(LOCAL_AMBIENT_TIME_KEY, String(Math.floor(timeSec)));
      } else {
        localStorage.removeItem(LOCAL_AMBIENT_TIME_KEY);
      }
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const loadAndPlayAmbientTrack = useCallback(
    async (trackId: string, opts?: { resetTime?: boolean }) => {
      const audio = ambientAudioRef.current;
      if (!audio) return;
      const safeTracks = Array.isArray(ambientTracks) ? ambientTracks : [];
      const track = safeTracks.find((t) => t.id === trackId);
      if (!track) return;

      const reqSeq = ++ambientPlaySeqRef.current;
      setAmbientLoading(true);
      try {
        const isSwitchingTrack = loadedAmbientIdRef.current !== trackId;
        if (isSwitchingTrack) {
          const resolvedUrl = await fetchChunkedAudioBlobUrl({
            collectionName: 'siteAmbientTracks',
            docId: trackId,
            mimeType: track.mimeType,
          });
          if (ambientPlaySeqRef.current !== reqSeq) return;
          if (!resolvedUrl) {
            throw new Error('Không tìm thấy tệp âm thanh cho nhạc nền này.');
          }
          if (opts?.resetTime) {
            pendingAmbientSeekRef.current = null;
            setAmbientCurrentTime(0);
            setAmbientHasPaused(false);
            saveAmbientTime(0);
          } else {
            try {
              const savedTrackId = localStorage.getItem(LOCAL_AMBIENT_TRACK_KEY);
              const savedTime = Number(localStorage.getItem(LOCAL_AMBIENT_TIME_KEY));
              if (savedTrackId === trackId && Number.isFinite(savedTime) && savedTime > 0.5) {
                pendingAmbientSeekRef.current = savedTime;
              } else {
                pendingAmbientSeekRef.current = null;
              }
            } catch {
              pendingAmbientSeekRef.current = null;
            }
          }
          audio.src = resolvedUrl;
          audio.volume = ambientVolume;
          loadedAmbientIdRef.current = trackId;
          try {
            localStorage.setItem(LOCAL_AMBIENT_TRACK_KEY, trackId);
          } catch {
            // ignore
          }
        } else if (opts?.resetTime) {
          audio.currentTime = 0;
          setAmbientCurrentTime(0);
          setAmbientHasPaused(false);
          saveAmbientTime(0);
        }

        if (ambientPlaySeqRef.current !== reqSeq) return;

        if (
          pendingAmbientSeekRef.current !== null &&
          Number.isFinite(audio.duration) &&
          audio.duration > 0 &&
          pendingAmbientSeekRef.current < audio.duration - 0.5
        ) {
          audio.currentTime = pendingAmbientSeekRef.current;
          setAmbientCurrentTime(pendingAmbientSeekRef.current);
          pendingAmbientSeekRef.current = null;
        }

        await audio.play();
        if (ambientPlaySeqRef.current !== reqSeq) {
          audio.pause();
          return;
        }
        setAmbientIsPlaying(true);
        setAmbientHasPaused(false);
      } catch {
        if (ambientPlaySeqRef.current === reqSeq) {
          setAmbientIsPlaying(false);
          showToast('Không thể phát nhạc nền này.', 'error');
        }
      } finally {
        if (ambientPlaySeqRef.current === reqSeq) {
          setAmbientLoading(false);
        }
      }
    },
    [ambientTracks, ambientVolume, saveAmbientTime, showToast]
  );

  const playAmbientTrack = useCallback(
    (trackId: string) => {
      const isDifferent = trackId !== currentAmbientTrackId;
      setCurrentAmbientTrackId(trackId);
      if (isDifferent) {
        pendingAmbientSeekRef.current = null;
        setAmbientCurrentTime(0);
        setAmbientHasPaused(false);
        saveAmbientTime(0);
      }
      void loadAndPlayAmbientTrack(trackId, { resetTime: isDifferent });
    },
    [currentAmbientTrackId, loadAndPlayAmbientTrack, saveAmbientTime]
  );

  const toggleAmbientPlay = useCallback(() => {
    const audio = ambientAudioRef.current;
    const safeTracks = Array.isArray(ambientTracks) ? ambientTracks : [];
    if (!audio || safeTracks.length === 0) return;
    if (!currentAmbientTrackId) {
      const first = safeTracks.find((t) => t.isDefault) || safeTracks[0];
      if (first) playAmbientTrack(first.id);
      return;
    }
    if (ambientIsPlaying) {
      ambientPlaySeqRef.current += 1;
      audio.pause();
      setAmbientIsPlaying(false);
      setAmbientHasPaused(audio.currentTime > 0.5);
      setAmbientLoading(false);
      saveAmbientTime(audio.currentTime);
    } else {
      void loadAndPlayAmbientTrack(currentAmbientTrackId, { resetTime: false });
    }
  }, [
    ambientIsPlaying,
    ambientTracks,
    currentAmbientTrackId,
    loadAndPlayAmbientTrack,
    playAmbientTrack,
    saveAmbientTime,
  ]);

  const stopAmbientAndReset = useCallback(() => {
    ambientPlaySeqRef.current += 1;
    const audio = ambientAudioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    pendingAmbientSeekRef.current = null;
    setAmbientIsPlaying(false);
    setAmbientHasPaused(false);
    setAmbientLoading(false);
    setAmbientCurrentTime(0);
    saveAmbientTime(0);
  }, [saveAmbientTime]);

  const setAmbientVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(1, vol));
    setAmbientVolumeState(clamped);
    if (ambientAudioRef.current) ambientAudioRef.current.volume = clamped;
    try {
      localStorage.setItem(LOCAL_AMBIENT_VOLUME_KEY, String(clamped));
    } catch {
      // ignore
    }
  }, []);

  const cycleRepeatMode = useCallback(() => {
    setRepeatMode((m) => (m === 'all' ? 'one' : m === 'one' ? 'off' : 'all'));
  }, []);

  const toggleShuffle = useCallback(() => {
    setIsShuffle((v) => !v);
  }, []);

  const currentTrack = useMemo(
    () => orderedSiteTracks.find((t) => t.id === currentTrackId) ?? null,
    [currentTrackId, orderedSiteTracks]
  );

  const currentAmbientTrack = useMemo(
    () =>
      (Array.isArray(ambientTracks) ? ambientTracks : []).find(
        (t) => t.id === currentAmbientTrackId
      ) ?? null,
    [ambientTracks, currentAmbientTrackId]
  );

  const appContextValue = useMemo<AppContextValue>(
    () => ({
      user,
      authLoading,
      hasAdmin,
      currentPage,
      navigate,
      editEntryId,
      setEditEntryId,
      prefillDate,
      setPrefillDate,
      diaryPrefill,
      setDiaryPrefill,
      profileUserId,
      authModalOpen,
      authModalReason,
      authModalInitialMode,
      openAuthModal,
      closeAuthModal,
      avatarModalOpen,
      openAvatarModal,
      closeAvatarModal,
      ideaModalOpen,
      openIdeaModal,
      closeIdeaModal,
      loginWithGoogle,
      logout,
      updateUserState,
      refreshMe,
      toggleTheme,
      readingPrefs,
      updateReadingPrefs,
      readingPanelOpen,
      setReadingPanelOpen,
      guestTheme: activeTheme,
      toggleGuestOrUserTheme: toggleTheme,
      appearance,
      branding,
      refreshSiteConfig,
      sitePlaylists,
      siteTracks: orderedSiteTracks,
      hasCustomTrackOrder,
      reorderSiteTracks,
      resetSiteTrackOrder,
      refreshSiteMusic,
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
      notifications,
      unreadNotificationCount,
      notificationsLoading,
      refreshNotifications,
      markNotificationRead,
      markAllNotificationsRead,
      deleteNotification,
      updateNotificationPrefs,
      pendingPostTarget,
      openCommunityPost,
      clearPendingPostTarget,
      conversations,
      unreadMessageCount,
      messagesOpen,
      activeChatTarget,
      openMessages,
      selectChatTarget,
      closeMessages,
      communityVersion,
      bumpCommunityVersion,
      musicVersion,
      siteVersion,
      profileVersion,
      isOnline,
      showToast,
      confirmAction: setConfirmState,
    }),
    [
      activeChatTarget,
      activeTheme,
      ambientHasPaused,
      ambientIsPlaying,
      ambientLoading,
      ambientTracks,
      ambientVolume,
      appearance,
      authLoading,
      authModalInitialMode,
      authModalOpen,
      authModalReason,
      avatarModalOpen,
      branding,
      bumpCommunityVersion,
      clearPendingPostTarget,
      closeAuthModal,
      closeAvatarModal,
      closeIdeaModal,
      closeMessages,
      communityVersion,
      conversations,
      currentAmbientTrack,
      currentPage,
      currentTrack,
      cycleRepeatMode,
      deleteNotification,
      diaryPrefill,
      editEntryId,
      hasAdmin,
      ideaModalOpen,
      isOnline,
      isPlaying,
      isShuffle,
      loginWithGoogle,
      logout,
      markAllNotificationsRead,
      markNotificationRead,
      messagesOpen,
      musicVersion,
      navigate,
      nextTrack,
      notifications,
      notificationsLoading,
      openAuthModal,
      openAvatarModal,
      openCommunityPost,
      openIdeaModal,
      openMessages,
      pendingPostTarget,
      playAmbientTrack,
      playTrack,
      prefillDate,
      prevTrack,
      profileUserId,
      profileVersion,
      readingPanelOpen,
      readingPrefs,
      refreshAmbientMusic,
      refreshMe,
      refreshNotifications,
      refreshSiteConfig,
      refreshSiteMusic,
      repeatMode,
      seekTo,
      selectChatTarget,
      setAmbientVolume,
      setVolume,
      showToast,
      sitePlaylists,
      orderedSiteTracks,
      hasCustomTrackOrder,
      reorderSiteTracks,
      resetSiteTrackOrder,
      siteVersion,
      stopAmbientAndReset,
      toggleAmbientPlay,
      togglePlay,
      toggleShuffle,
      toggleTheme,
      unreadMessageCount,
      unreadNotificationCount,
      updateNotificationPrefs,
      updateReadingPrefs,
      updateUserState,
      user,
      volume,
    ]
  );

  const audioProgressValue = useMemo<AudioProgressValue>(
    () => ({
      currentTime,
      duration,
      ambientCurrentTime,
      ambientDuration,
    }),
    [ambientCurrentTime, ambientDuration, currentTime, duration]
  );

  return (
    <AppContext.Provider value={appContextValue}>
      <AudioProgressContext.Provider value={audioProgressValue}>
      {!isOnline && (
        <div
          role="status"
          className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-[#18221E] dark:bg-[#19201E] border border-transparent dark:border-[#2B3632] text-[#F6F8F7] text-xs font-medium shadow-lg flex items-center gap-2 max-w-[calc(100vw-2rem)] text-center"
        >
          <WifiOff className="w-3.5 h-3.5 text-[#E58E87] shrink-0" />
          <span>Mất kết nối mạng — dữ liệu sẽ tự đồng bộ khi có mạng trở lại.</span>
        </div>
      )}
      {children}

      <audio
        ref={audioRef}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onEnded={handleTrackEnded}
      />

      <audio
        ref={ambientAudioRef}
        loop
        onTimeUpdate={(e) => {
          const t = e.currentTarget.currentTime;
          setAmbientCurrentTime(t);
          if (Math.abs(t - lastSavedAmbientTimeRef.current) >= 3) {
            saveAmbientTime(t);
          }
        }}
        onLoadedMetadata={(e) => {
          const dur = e.currentTarget.duration || 0;
          setAmbientDuration(dur);
          if (
            pendingAmbientSeekRef.current !== null &&
            dur > 0 &&
            pendingAmbientSeekRef.current < dur - 0.5
          ) {
            e.currentTarget.currentTime = pendingAmbientSeekRef.current;
            setAmbientCurrentTime(pendingAmbientSeekRef.current);
            pendingAmbientSeekRef.current = null;
          }
        }}
      />

      <Toaster
        theme={activeTheme}
        position="top-right"
        visibleToasts={3}
        gap={8}
        offset={{ top: 72, right: 16 }}
        mobileOffset={{ top: 58, right: 12, left: 12 }}
        closeButton
        icons={{
          success: <CheckCircle2 className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A]" />,
          error: <AlertCircle className="w-4 h-4 text-[#B55654] dark:text-[#E58E87]" />,
          info: <Info className="w-4 h-4 text-[#4879BF] dark:text-[#78A7EB]" />,
        }}
        toastOptions={{
          classNames: {
            toast:
              '!font-sans !rounded-xl !bg-white dark:!bg-[#19201E] !border !border-[#DCE4DF] dark:!border-[#2B3632] !text-[#18221E] dark:!text-[#EEF3F0] !shadow-md !shadow-black/5 dark:!shadow-black/30 !px-4 !py-3 !text-sm',
            title: '!font-medium !leading-snug',
            description: '!text-xs !text-[#52605A] dark:!text-[#9EB0A8]',
            closeButton:
              '!bg-white dark:!bg-[#19201E] !border-[#DCE4DF] dark:!border-[#2B3632] !text-[#52605A] dark:!text-[#9EB0A8] hover:!text-[#18221E] dark:hover:!text-[#EEF3F0]',
          },
        }}
      />

      <Dialog
        open={Boolean(confirmState)}
        onOpenChange={(open) => {
          if (!open && !confirmBusy) {
            setConfirmState(null);
          }
        }}
      >
        {confirmState && (
          <DialogContent preventDismiss={confirmBusy}>
            <DialogTitle>{confirmState.title}</DialogTitle>
            <DialogDescription>{confirmState.description}</DialogDescription>
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmState(null)}
                className="px-4 py-2.5 min-h-[44px] rounded-xl text-sm font-medium text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors active:scale-[0.97] whitespace-nowrap"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={async () => {
                  setConfirmBusy(true);
                  try {
                    await confirmState.onConfirm();
                    setConfirmState(null);
                  } catch (err) {
                    showToast(
                      getFriendlyFirebaseErrorMessage(err, 'Không thể hoàn tất thao tác.'),
                      'error'
                    );
                  } finally {
                    setConfirmBusy(false);
                  }
                }}
                className={`px-5 py-2.5 min-h-[44px] rounded-xl text-sm font-medium text-white transition-colors whitespace-nowrap active:scale-[0.97] ${
                  confirmState.dangerous
                    ? 'bg-[#B55654] hover:bg-[#A54B49]'
                    : 'site-btn-primary'
                } disabled:opacity-60`}
              >
                {confirmBusy ? 'Đang xử lý...' : confirmState.confirmLabel || 'Xác nhận'}
              </button>
            </div>
          </DialogContent>
        )}
      </Dialog>
      </AudioProgressContext.Provider>
    </AppContext.Provider>
  );
}
