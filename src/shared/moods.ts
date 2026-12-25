export type MoodId =
  | 'joyful'
  | 'happy'
  | 'peaceful'
  | 'sad'
  | 'hurt'
  | 'angry'
  | 'anxious'
  | 'tired'
  | 'grateful'
  | 'lonely'
  | 'uncertain';

export interface MoodDefinition {
  id: MoodId;
  emoji: string;
  label: string;
  valence: number;
  tintLight: string;
  tintDark: string;
  dotColor: string;
}

export const MOOD_LIST: MoodDefinition[] = [
  { id: 'joyful', emoji: '😊', label: 'Vui vẻ', valence: 4.5, tintLight: '#E4F5EC', tintDark: '#1C3327', dotColor: '#25965E' },
  { id: 'happy', emoji: '🥰', label: 'Hạnh phúc', valence: 5, tintLight: '#FCECEB', tintDark: '#38201F', dotColor: '#C9685D' },
  { id: 'peaceful', emoji: '😌', label: 'Bình yên', valence: 4.2, tintLight: '#E5F4F7', tintDark: '#1A2F34', dotColor: '#238EA3' },
  { id: 'sad', emoji: '😔', label: 'Buồn', valence: 2, tintLight: '#E8F0FA', tintDark: '#1D2736', dotColor: '#4879BF' },
  { id: 'hurt', emoji: '😢', label: 'Tổn thương', valence: 1.5, tintLight: '#F2EBF8', tintDark: '#2B2033', dotColor: '#925DB2' },
  { id: 'angry', emoji: '😡', label: 'Tức giận', valence: 1.8, tintLight: '#FCEAEA', tintDark: '#381E1E', dotColor: '#D64545' },
  { id: 'anxious', emoji: '😰', label: 'Lo lắng', valence: 2.2, tintLight: '#FBF2E1', tintDark: '#332919', dotColor: '#CF8A23' },
  { id: 'tired', emoji: '😴', label: 'Mệt mỏi', valence: 2.5, tintLight: '#EDF0F3', tintDark: '#24282E', dotColor: '#6D7A88' },
  { id: 'grateful', emoji: '❤️', label: 'Biết ơn', valence: 4.8, tintLight: '#FCEBF0', tintDark: '#361F27', dotColor: '#D15477' },
  { id: 'lonely', emoji: '🌧️', label: 'Cô đơn', valence: 1.9, tintLight: '#E9EFF5', tintDark: '#1F2730', dotColor: '#56779B' },
  { id: 'uncertain', emoji: '🤍', label: 'Không rõ cảm xúc', valence: 3, tintLight: '#EFF2F1', tintDark: '#262A29', dotColor: '#7E8884' },
];

export const MOOD_MAP: Record<MoodId, MoodDefinition> = MOOD_LIST.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<MoodId, MoodDefinition>
);

export const DAILY_QUOTES: { text: string; author: string }[] = [
  { text: 'Viết vài dòng trước khi đi ngủ giúp đầu óc nhẹ hơn hẳn sau một ngày nhiều việc.', author: 'Ghi chú nhỏ' },
  { text: 'Không phải ngày nào cũng cần làm điều lớn lao, đôi khi hoàn thành trọn vẹn một ngày bình thường đã là đủ.', author: 'Ghi chú nhỏ' },
  { text: 'Khi thấy rối, thử viết hết những gì đang nghĩ ra giấy xem mọi chuyện rõ ràng hơn không.', author: 'Ghi chú nhỏ' },
  { text: 'Có những chuyện khó nói thành lời, nhưng viết ra cho riêng mình đọc lại thấy dễ thở hơn.', author: 'Ghi chú nhỏ' },
  { text: 'Giữ lại một chút kỷ niệm nhỏ mỗi ngày, sau này đọc lại sẽ thấy mình đã đi qua nhiều thế nào.', author: 'Ghi chú nhỏ' },
  { text: 'Hôm nay mệt thì nghỉ sớm một chút, ngày mai mọi thứ lại bắt đầu tiếp.', author: 'Ghi chú nhỏ' },
  { text: 'Ghi lại cả những ngày vui lẫn những ngày chông chênh để nhớ mình đã từng cảm thấy gì.', author: 'Ghi chú nhỏ' },
  { text: 'Đọc lại nhật ký cũ đôi khi giống như nói chuyện với chính mình của vài tháng trước.', author: 'Ghi chú nhỏ' },
];

export function getQuoteForDate(date = new Date()): { text: string; author: string } {
  const start = new Date(date.getFullYear(), 0, 0);
  const diff = date.getTime() - start.getTime();
  const dayOfYear = Math.floor(diff / (1000 * 60 * 60 * 24));
  return DAILY_QUOTES[dayOfYear % DAILY_QUOTES.length];
}

export const SUGGESTED_TAGS = [
  'Suy tư',
  'Công việc',
  'Gia đình',
  'Tình cảm',
  'Sức khỏe',
  'Biết ơn',
  'Buổi sáng',
  'Đêm muộn',
  'Kỷ niệm',
];

export type UserRole = 'member' | 'admin';
export type UserStatus = 'active' | 'locked';
export type PostVisibility = 'public' | 'friends' | 'private' | 'draft';

export type FontOptionId =
  | 'manrope'
  | 'source-serif'
  | 'jakarta'
  | 'lora'
  | 'be-vietnam'
  | 'playfair';

export interface ReadingPreferences {
  fontFamily: FontOptionId;
  fontSize: number; // 14..22
  lineHeight: number; // 1.5 | 1.75 | 2.0
  maxWidth: 'narrow' | 'medium' | 'wide';
  readableMode: boolean;
  fontVersion?: number;
}

export const DEFAULT_READING_PREFS: ReadingPreferences = {
  fontFamily: 'manrope',
  fontSize: 16,
  lineHeight: 1.75,
  maxWidth: 'medium',
  readableMode: false,
  fontVersion: 2,
};

export const FONT_OPTIONS: { id: FontOptionId; label: string; css: string }[] = [
  {
    id: 'manrope',
    label: 'Manrope (Tự nhiên, mặc định)',
    css: "'Manrope', 'Plus Jakarta Sans', system-ui, sans-serif",
  },
  {
    id: 'source-serif',
    label: 'Source Serif 4 (Văn chương, êm mắt)',
    css: "'Source Serif 4', 'Lora', Georgia, serif",
  },
  {
    id: 'jakarta',
    label: 'Plus Jakarta Sans (Thanh thoát)',
    css: "'Plus Jakarta Sans', 'Manrope', system-ui, sans-serif",
  },
  {
    id: 'lora',
    label: 'Lora (Cổ điển nhẹ nhàng)',
    css: "'Lora', Georgia, serif",
  },
  {
    id: 'be-vietnam',
    label: 'Be Vietnam Pro (Gọn gàng)',
    css: "'Be Vietnam Pro', system-ui, sans-serif",
  },
];

export interface MediaAttachment {
  id: string;
  originalName: string;
  mimeType: string;
}

export interface DiaryEntry {
  id: string;
  userId: string;
  title: string;
  content: string;
  entryDate: string;
  moods: MoodId[];
  tags: string[];
  images: MediaAttachment[];
  voiceRecordingId: string | null;
  visibility: PostVisibility;
  isPrivate: boolean;
  allowedViewerIds?: string[];
  isFavorite: boolean;
  isFeatured?: boolean;
  hiddenByAdmin?: boolean;
  likesCount?: number;
  commentsCount?: number;
  wordCount: number;
  createdAt: string;
  updatedAt: string;
}

export type ReactionId = 'hug' | 'sparkle' | 'relate' | 'clap' | 'smile';

export const REACTION_OPTIONS: { id: ReactionId; emoji: string; label: string }[] = [
  { id: 'hug', emoji: '🫂', label: 'Gửi cái ôm' },
  { id: 'sparkle', emoji: '✨', label: 'Chữa lành' },
  { id: 'relate', emoji: '🫶', label: 'Đồng cảm' },
  { id: 'clap', emoji: '👏', label: 'Vỗ tay' },
  { id: 'smile', emoji: '😊', label: 'Mỉm cười' },
];

export interface PostReactionsSummary {
  counts: Record<ReactionId, number>;
  total: number;
  myReaction: ReactionId | null;
}

export interface PublicAuthorSummary {
  id: string;
  displayName: string;
  avatarId: string | null;
  bio: string;
  joinedAt: string;
}

export interface CommunityPost extends DiaryEntry {
  author: PublicAuthorSummary;
  likedByMe: boolean;
  bookmarkedByMe: boolean;
  likesCount: number;
  commentsCount: number;
  reactions?: PostReactionsSummary;
}

export interface ProfileShowcase {
  uid: string;
  noteText: string;
  noteMood: MoodId | null;
  noteUpdatedAt: string | null;
  pinnedTrackId: string | null;
  pinnedTrackTitle: string;
  updatedAt: string;
}

export interface Moment24h {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatarId: string | null;
  mediaId: string;
  caption: string;
  mood: MoodId | null;
  createdAt: string;
  expiresAt: string;
}

export interface ProfileQuestion {
  id: string;
  recipientId: string;
  senderId: string;
  senderName: string;
  senderAvatarId: string | null;
  isAnonymous: boolean;
  questionText: string;
  answerText: string;
  isPublic: boolean;
  createdAt: string;
  answeredAt: string | null;
}

export function isNoteWithin24h(noteUpdatedAt: string | null | undefined, nowMs = Date.now()): boolean {
  if (!noteUpdatedAt) return false;
  const ts = Date.parse(noteUpdatedAt);
  if (!Number.isFinite(ts)) return false;
  return nowMs - ts <= 24 * 60 * 60 * 1000 && nowMs - ts >= -60_000;
}

export function calculateWritingStreak(dates: string[], todayIso?: string): number {
  const uniqueDates = new Set(dates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)));
  if (uniqueDates.size === 0) return 0;
  const now = new Date();
  const fmt = (dt: Date) =>
    `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  const baseDate = todayIso && /^\d{4}-\d{2}-\d{2}$/.test(todayIso)
    ? new Date(`${todayIso}T00:00:00`)
    : new Date(`${fmt(now)}T00:00:00`);
  const cursor = new Date(baseDate);
  if (!uniqueDates.has(fmt(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  let streak = 0;
  while (uniqueDates.has(fmt(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export interface PostComment {
  id: string;
  entryId: string;
  userId: string;
  parentCommentId: string | null;
  content: string;
  createdAt: string;
  updatedAt: string;
  likesCount: number;
  likedByMe: boolean;
  author: {
    id: string;
    displayName: string;
    avatarId: string | null;
  };
}

export interface PublicProfileData {
  id: string;
  displayName: string;
  avatarId: string | null;
  bio: string;
  joinedAt: string;
  publicPostCount: number;
  followersCount: number;
  followingCount: number;
  isFollowing: boolean;
  posts: CommunityPost[];
}

export interface PublicMemberSummary {
  id: string;
  displayName: string;
  avatarId: string | null;
  bio: string;
  role: UserRole;
  joinedAt: string;
}

export interface DirectConversation {
  id: string;
  participantIds: [string, string];
  participantA: string;
  participantB: string;
  participantAName: string;
  participantAAvatarId: string | null;
  participantBName: string;
  participantBAvatarId: string | null;
  lastMessageText: string;
  lastMessageSenderId: string | null;
  lastMessageAt: string;
  unreadA: number;
  unreadB: number;
  createdAt: string;
  updatedAt: string;
}

export interface DirectMessage {
  id: string;
  conversationId: string;
  senderId: string;
  recipientId: string;
  text: string;
  replyToId: string | null;
  replyToPreview: string | null;
  isRecalled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UserPresence {
  uid: string;
  isOnline: boolean;
  lastSeenAt: string;
}

export interface DiaryDraft {
  editingEntryId: string | null;
  title: string;
  content: string;
  entryDate: string;
  moods: MoodId[];
  tags: string[];
  images: MediaAttachment[];
  visibility: PostVisibility;
  isPrivate: boolean;
  updatedAt: string;
}

export interface VoiceRecording {
  id: string;
  userId: string;
  title: string;
  transcript: string;
  mimeType: string;
  chunkCount?: number;
  durationSeconds: number;
  moods: MoodId[];
  recordedDate: string;
  diaryEntryId: string | null;
  createdAt: string;
}

export interface SitePlaylist {
  id: string;
  name: string;
  description: string;
  sortOrder: number;
  createdAt: string;
}

export interface SiteMusicTrack {
  id: string;
  title: string;
  artist: string;
  playlistId: string | null;
  coverMediaId: string | null;
  mimeType: string;
  sizeBytes: number;
  chunkCount?: number;
  durationSeconds: number;
  audioUrl?: string | null;
  sortOrder: number;
  isEnabled: boolean;
  isDefault: boolean;
  createdAt: string;
}

export interface SiteAmbientTrack {
  id: string;
  title: string;
  mimeType: string;
  sizeBytes: number;
  chunkCount?: number;
  durationSeconds: number;
  sortOrder: number;
  isEnabled: boolean;
  isDefault: boolean;
  createdAt: string;
}

export interface MusicTrack {
  id: string;
  userId: string;
  title: string;
  artist: string;
  mimeType: string;
  sizeBytes: number;
  durationSeconds: number;
  createdAt: string;
}

export type ThemePresetId = 'cream-minimal' | 'sage-green' | 'soft-pink' | 'midnight-blue' | 'warm-beige';

export interface SiteAppearanceConfig {
  preset: ThemePresetId;
  primaryColor: string;
  bgColor: string;
  textColor: string;
  buttonColor: string;
  cardColor: string;
  borderColor: string;
  defaultFont: FontOptionId;
  fontVersion?: number;
  useSharedBg: boolean;
  homeBgType: 'default' | 'solid' | 'gradient' | 'image';
  homeBgValue: string;
  homeBgMediaId: string | null;
  communityBgType: 'default' | 'solid' | 'gradient' | 'image';
  communityBgValue: string;
  communityBgMediaId: string | null;
  overlayOpacity: number; // 0..0.85
  bgBrightness: number; // 50..130
  bgBlur?: number; // 0..12
}

export interface SiteBrandingConfig {
  siteName: string;
  slogan: string;
  heroGreeting: string;
  heroDescription: string;
  logoMediaId: string | null;
}

export const THEME_PRESETS: Record<
  ThemePresetId,
  {
    label: string;
    primaryColor: string;
    bgColor: string;
    textColor: string;
    buttonColor: string;
    cardColor: string;
    borderColor: string;
    isDark?: boolean;
  }
> = {
  'cream-minimal': {
    label: 'Ngọc dịu (Mặc định)',
    primaryColor: '#4C7E6D',
    bgColor: '#F6F8F7',
    textColor: '#18221E',
    buttonColor: '#4C7E6D',
    cardColor: '#FFFFFF',
    borderColor: '#DCE4DF',
  },
  'sage-green': {
    label: 'Xanh lá dịu',
    primaryColor: '#4A7B64',
    bgColor: '#EFF6F1',
    textColor: '#17261D',
    buttonColor: '#4A7B64',
    cardColor: '#FFFFFF',
    borderColor: '#CFE1D5',
  },
  'soft-pink': {
    label: 'Hoa đào nhẹ',
    primaryColor: '#A55B6C',
    bgColor: '#FDF5F7',
    textColor: '#2E1D22',
    buttonColor: '#A55B6C',
    cardColor: '#FFFFFF',
    borderColor: '#EED8DE',
  },
  'midnight-blue': {
    label: 'Đêm xanh sâu',
    primaryColor: '#6E9ECF',
    bgColor: '#0F1622',
    textColor: '#EAF0F8',
    buttonColor: '#4B7299',
    cardColor: '#172130',
    borderColor: '#27364D',
    isDark: true,
  },
  'warm-beige': {
    label: 'Nắng mật ấm',
    primaryColor: '#996744',
    bgColor: '#FCF7F0',
    textColor: '#2C2118',
    buttonColor: '#996744',
    cardColor: '#FFFFFF',
    borderColor: '#EADCCB',
  },
};

export const DEFAULT_APPEARANCE: SiteAppearanceConfig = {
  preset: 'cream-minimal',
  primaryColor: '#4C7E6D',
  bgColor: '#F6F8F7',
  textColor: '#18221E',
  buttonColor: '#4C7E6D',
  cardColor: '#FFFFFF',
  borderColor: '#DCE4DF',
  defaultFont: 'manrope',
  fontVersion: 2,
  useSharedBg: true,
  homeBgType: 'default',
  homeBgValue: '',
  homeBgMediaId: null,
  communityBgType: 'default',
  communityBgValue: '',
  communityBgMediaId: null,
  overlayOpacity: 0.25,
  bgBrightness: 100,
  bgBlur: 0,
};

export const DEFAULT_BRANDING: SiteBrandingConfig = {
  siteName: 'Góc Riêng',
  slogan: 'Viết cho mình, sẻ chia cùng mọi người.',
  heroGreeting: 'Không gian nhỏ bình yên cho mỗi ngày',
  heroDescription: 'Nơi bạn ghi lại nhật ký riêng tư, lắng nghe cảm xúc và sẻ chia câu chuyện khi sẵn sàng.',
  logoMediaId: null,
};

export type NotificationType =
  | 'post_like'
  | 'post_reaction'
  | 'comment_like'
  | 'post_bookmark'
  | 'comment'
  | 'reply'
  | 'follow'
  | 'system';

export type SiteIdeaCategory = 'feature' | 'ui' | 'bug' | 'other';
export type SiteIdeaStatus = 'new' | 'reviewing' | 'accepted' | 'done';

export interface SiteIdea {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatarId: string | null;
  isAnonymous: boolean;
  category: SiteIdeaCategory;
  title: string;
  content: string;
  status: SiteIdeaStatus;
  adminNote: string;
  reviewedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export const SITE_IDEA_CATEGORIES: Record<
  SiteIdeaCategory,
  { label: string; placeholder: string }
> = {
  feature: {
    label: 'Tính năng mới',
    placeholder: 'Ví dụ: Thêm chế độ xuất nhật ký theo tháng, nhắc viết buổi tối...',
  },
  ui: {
    label: 'Giao diện & trải nghiệm',
    placeholder: 'Ví dụ: Bố cục đọc dễ chịu hơn, tùy chọn màu giấy...',
  },
  bug: {
    label: 'Báo lỗi nhẹ',
    placeholder: 'Mô tả chỗ bạn thấy chưa mượt hoặc gặp lỗi trên thiết bị nào...',
  },
  other: {
    label: 'Góp ý khác',
    placeholder: 'Chia sẻ cảm nhận hoặc bất kỳ gợi ý nào để Góc Riêng tốt hơn...',
  },
};

export const SITE_IDEA_STATUS_META: Record<
  SiteIdeaStatus,
  { label: string; description: string; toneClass: string }
> = {
  new: {
    label: 'Chờ Admin đọc',
    description: 'Ý tưởng đã gửi tới quản trị viên.',
    toneClass: 'text-[#6E7D76] dark:text-[#9EB0A8]',
  },
  reviewing: {
    label: 'Đang xem xét',
    description: 'Quản trị viên đã đọc và đang cân nhắc.',
    toneClass: 'text-[#4879BF] dark:text-[#78A7EB]',
  },
  accepted: {
    label: 'Đã tiếp nhận',
    description: 'Ý tưởng phù hợp và sẽ được ưu tiên thực hiện.',
    toneClass: 'text-[#4C7E6D] dark:text-[#62B89A]',
  },
  done: {
    label: 'Đã thực hiện',
    description: 'Ý tưởng đã được đưa vào website.',
    toneClass: 'text-[#3F6B5C] dark:text-[#7BD1B3]',
  },
};

export interface NotificationPreferences {
  inAppEnabled: boolean;
  postLikes: boolean;
  commentLikes: boolean;
  postBookmarks: boolean;
  comments?: boolean;
  soundEnabled: boolean;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPreferences = {
  inAppEnabled: true,
  postLikes: true,
  commentLikes: true,
  postBookmarks: true,
  comments: true,
  soundEnabled: true,
};

export interface AppNotification {
  id: string;
  recipientId: string;
  actorId: string;
  type: NotificationType;
  entryId: string | null;
  commentId: string | null;
  postTitle: string;
  commentExcerpt: string;
  isRead: boolean;
  createdAt: string;
  actor: {
    id: string;
    displayName: string;
    avatarId: string | null;
  };
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  avatarId: string | null;
  bio: string;
  role: UserRole;
  status: UserStatus;
  theme: 'light' | 'dark';
  readingPrefs: ReadingPreferences;
  notificationPrefs: NotificationPreferences;
  createdAt: string;
}
