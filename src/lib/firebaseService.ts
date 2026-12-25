import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type DocumentReference,
  type Query,
  type QuerySnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { signOut, type User as FirebaseUser } from 'firebase/auth';
import {
  auth,
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {
  deleteChunkedAudioDocument,
  generateFirestoreId,
  syncDiaryImagesVisibility,
  uploadImageAssetToFirestore,
  writeChunkedAudioDocument,
} from './firebaseMedia';
import {
  DEFAULT_APPEARANCE,
  DEFAULT_BRANDING,
  DEFAULT_NOTIFICATION_PREFS,
  DEFAULT_READING_PREFS,
  MOOD_LIST,
  MOOD_MAP,
  type AppNotification,
  type CommunityPost,
  type DiaryDraft,
  type DiaryEntry,
  type DirectConversation,
  type DirectMessage,
  type FontOptionId,
  type MediaAttachment,
  type Moment24h,
  type MoodId,
  type NotificationPreferences,
  type NotificationType,
  type PostComment,
  type PostReactionsSummary,
  type PostVisibility,
  type ProfileQuestion,
  type ProfileShowcase,
  type PublicAuthorSummary,
  type PublicMemberSummary,
  type PublicProfileData,
  type ReactionId,
  type ReadingPreferences,
  type SiteAmbientTrack,
  type SiteAppearanceConfig,
  type SiteBrandingConfig,
  type SiteIdea,
  type SiteIdeaCategory,
  type SiteIdeaStatus,
  type SiteMusicTrack,
  type SitePlaylist,
  type UserPresence,
  type UserProfile,
  type UserRole,
  type UserStatus,
  type VoiceRecording,
  isNoteWithin24h,
} from '../shared/moods';
import {
  isLikelyTestNoiseComment,
  isLikelyTestNoiseEntry,
  sanitizeSiteBranding,
} from '../shared/contentFilter';

// ==================== SHARED SERIALIZATION & VALIDATION HELPERS ====================

function toIsoString(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: unknown }).toDate === 'function') {
    try {
      return (val as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return new Date().toISOString();
    }
  }
  if (typeof val === 'string') return val;
  if (val instanceof Date) return val.toISOString();
  return new Date().toISOString();
}

function isMissingIndexError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code || '').toLowerCase() : '';
  const msg = 'message' in err ? String((err as { message?: unknown }).message || '').toLowerCase() : '';
  return code === 'failed-precondition' || msg.includes('requires an index') || msg.includes('failed-precondition');
}

async function runIndexedQueryWithFallback<T = DocumentData>(
  indexedQuery: Query<T>,
  fallbackQuery: Query<T>
): Promise<QuerySnapshot<T>> {
  try {
    return await getDocs(indexedQuery);
  } catch (err) {
    if (isMissingIndexError(err)) {
      return await getDocs(fallbackQuery);
    }
    throw err;
  }
}

function subscribeIndexedSignalWithFallback<T = DocumentData>(
  indexedQuery: Query<T>,
  fallbackQuery: Query<T>,
  onChange: () => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  let active = true;
  let initialized = false;
  let currentUnsub: Unsubscribe | null = null;

  const attach = (targetQuery: Query<T>, allowFallback: boolean) => {
    currentUnsub?.();
    currentUnsub = onSnapshot(
      targetQuery,
      () => {
        if (!active) return;
        if (!initialized) {
          initialized = true;
          return;
        }
        onChange();
      },
      (err) => {
        if (!active) return;
        if (allowFallback && isMissingIndexError(err)) {
          initialized = false;
          attach(fallbackQuery, false);
          return;
        }
        onError?.(err);
      }
    );
  };

  attach(indexedQuery, true);

  return () => {
    active = false;
    currentUnsub?.();
  };
}

type BatchOp =
  | { type: 'set'; ref: DocumentReference<DocumentData>; data: Record<string, unknown> }
  | { type: 'update'; ref: DocumentReference<DocumentData>; data: Record<string, unknown> }
  | { type: 'delete'; ref: DocumentReference<DocumentData> };

async function commitBatchOperations(ops: BatchOp[]): Promise<void> {
  if (ops.length === 0) return;
  const MAX_BATCH_OPS = 450;
  for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
    const chunk = ops.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    for (const op of chunk) {
      if (op.type === 'set') {
        batch.set(op.ref, op.data);
      } else if (op.type === 'update') {
        batch.update(op.ref, op.data);
      } else {
        batch.delete(op.ref);
      }
    }
    await batch.commit();
  }
}

export function countWords(text: string): number {
  const trimmed = (text || '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function getLocalTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

function sanitizeDisplayName(raw: string | null | undefined, email?: string | null): string {
  const trimmed = (raw || '').trim().slice(0, 60);
  if (trimmed.length >= 1) return trimmed;
  const prefix = (email || '').split('@')[0]?.trim().slice(0, 60);
  return prefix && prefix.length >= 1 ? prefix : 'Thành viên';
}

function sanitizeMoods(moods: MoodId[] | string[] | undefined): MoodId[] {
  if (!Array.isArray(moods)) return [];
  const out: MoodId[] = [];
  for (const m of moods) {
    if (typeof m === 'string' && m in MOOD_MAP && !out.includes(m as MoodId)) {
      out.push(m as MoodId);
      if (out.length >= 4) break;
    }
  }
  return out;
}

function sanitizeTags(tags: string[] | undefined): string[] {
  if (!Array.isArray(tags)) return [];
  const out: string[] = [];
  for (const t of tags) {
    if (typeof t !== 'string') continue;
    const clean = t.trim().slice(0, 40);
    if (clean && !out.includes(clean)) {
      out.push(clean);
      if (out.length >= 8) break;
    }
  }
  return out;
}

function sanitizeImages(images: MediaAttachment[] | undefined): MediaAttachment[] {
  if (!Array.isArray(images)) return [];
  return images
    .filter((img) => img && typeof img.id === 'string' && img.id.trim().length > 0)
    .slice(0, 6)
    .map((img) => ({
      id: img.id.trim(),
      originalName: (img.originalName || 'image').trim().slice(0, 180) || 'image',
      mimeType: (img.mimeType || 'image/webp').trim().slice(0, 64) || 'image/webp',
    }));
}

function normalizeFontChoice(
  rawFont: unknown,
  fontVersion: unknown,
  fallback: FontOptionId
): FontOptionId {
  const hasV2 = typeof fontVersion === 'number' && fontVersion >= 2;
  if (rawFont === 'playfair') return 'source-serif';
  if (rawFont === 'be-vietnam') return hasV2 ? 'be-vietnam' : 'manrope';
  if (
    rawFont === 'manrope' ||
    rawFont === 'source-serif' ||
    rawFont === 'jakarta' ||
    rawFont === 'lora'
  ) {
    return rawFont;
  }
  return fallback;
}

function sanitizeReadingPrefs(raw: unknown): ReadingPreferences {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Partial<ReadingPreferences>;
  return {
    fontFamily: normalizeFontChoice(
      obj.fontFamily,
      obj.fontVersion,
      DEFAULT_READING_PREFS.fontFamily
    ),
    fontSize:
      typeof obj.fontSize === 'number' && obj.fontSize >= 14 && obj.fontSize <= 22
        ? obj.fontSize
        : DEFAULT_READING_PREFS.fontSize,
    lineHeight:
      typeof obj.lineHeight === 'number' && obj.lineHeight >= 1.4 && obj.lineHeight <= 2.2
        ? obj.lineHeight
        : DEFAULT_READING_PREFS.lineHeight,
    maxWidth: obj.maxWidth || DEFAULT_READING_PREFS.maxWidth,
    readableMode: Boolean(obj.readableMode),
    fontVersion: 2,
  };
}

function sanitizeNotificationPrefs(raw: unknown): NotificationPreferences {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Partial<NotificationPreferences>;
  return {
    inAppEnabled: obj.inAppEnabled ?? DEFAULT_NOTIFICATION_PREFS.inAppEnabled,
    postLikes: obj.postLikes ?? DEFAULT_NOTIFICATION_PREFS.postLikes,
    commentLikes: obj.commentLikes ?? DEFAULT_NOTIFICATION_PREFS.commentLikes,
    postBookmarks: obj.postBookmarks ?? DEFAULT_NOTIFICATION_PREFS.postBookmarks,
    comments: obj.comments ?? DEFAULT_NOTIFICATION_PREFS.comments,
    soundEnabled: obj.soundEnabled ?? DEFAULT_NOTIFICATION_PREFS.soundEnabled,
  };
}

function mapUserDocToProfile(data: Record<string, unknown>): UserProfile {
  return {
    id: String(data.uid || ''),
    email: String(data.email || ''),
    displayName: String(data.displayName || 'Thành viên'),
    avatarId: typeof data.avatarId === 'string' ? data.avatarId : null,
    bio: typeof data.bio === 'string' ? data.bio : '',
    role: data.role === 'admin' ? 'admin' : 'member',
    status: data.status === 'locked' ? 'locked' : 'active',
    theme: data.theme === 'dark' ? 'dark' : 'light',
    readingPrefs: sanitizeReadingPrefs(data.readingPrefs),
    notificationPrefs: sanitizeNotificationPrefs(data.notificationPrefs),
    createdAt: toIsoString(data.createdAt),
  };
}

function sanitizePostVisibility(raw: unknown): PostVisibility {
  if (raw === 'public' || raw === 'friends' || raw === 'private' || raw === 'draft') {
    return raw;
  }
  return 'private';
}

function mapDiaryDoc(id: string, data: Record<string, unknown>): DiaryEntry {
  const visibility = sanitizePostVisibility(data.visibility);
  const allowedViewerIds = Array.isArray(data.allowedViewerIds)
    ? data.allowedViewerIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    : undefined;
  return {
    id,
    userId: String(data.userId || ''),
    title: typeof data.title === 'string' ? data.title : '',
    content: typeof data.content === 'string' ? data.content : '',
    entryDate: typeof data.entryDate === 'string' ? data.entryDate : getLocalTodayIso(),
    moods: sanitizeMoods(data.moods as MoodId[]),
    tags: sanitizeTags(data.tags as string[]),
    images: sanitizeImages(data.images as MediaAttachment[]),
    voiceRecordingId: typeof data.voiceRecordingId === 'string' ? data.voiceRecordingId : null,
    visibility,
    isPrivate: visibility !== 'public',
    ...(allowedViewerIds && allowedViewerIds.length > 0 ? { allowedViewerIds } : {}),
    isFavorite: Boolean(data.isFavorite),
    isFeatured: Boolean(data.isFeatured),
    hiddenByAdmin: Boolean(data.hiddenByAdmin),
    likesCount: typeof data.likesCount === 'number' ? data.likesCount : 0,
    commentsCount: typeof data.commentsCount === 'number' ? data.commentsCount : 0,
    wordCount: typeof data.wordCount === 'number' ? data.wordCount : countWords(String(data.content || '')),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

function mapVoiceDoc(id: string, data: Record<string, unknown>): VoiceRecording {
  return {
    id,
    userId: String(data.userId || ''),
    title: typeof data.title === 'string' ? data.title : 'Ghi âm giọng nói',
    transcript: typeof data.transcript === 'string' ? data.transcript : '',
    mimeType: typeof data.mimeType === 'string' ? data.mimeType : 'audio/webm',
    chunkCount: typeof data.chunkCount === 'number' ? data.chunkCount : undefined,
    durationSeconds: typeof data.durationSeconds === 'number' ? data.durationSeconds : 0,
    moods: sanitizeMoods(data.moods as MoodId[]),
    recordedDate: typeof data.recordedDate === 'string' ? data.recordedDate : getLocalTodayIso(),
    diaryEntryId: typeof data.diaryEntryId === 'string' ? data.diaryEntryId : null,
    createdAt: toIsoString(data.createdAt),
  };
}

function mapPlaylistDoc(id: string, data: Record<string, unknown>): SitePlaylist {
  return {
    id,
    name: typeof data.title === 'string' ? data.title : 'Danh sách phát',
    description: typeof data.description === 'string' ? data.description : '',
    sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 0,
    createdAt: toIsoString(data.createdAt),
  };
}

function mapTrackDoc(id: string, data: Record<string, unknown>): SiteMusicTrack {
  return {
    id,
    title: typeof data.title === 'string' ? data.title : 'Bản nhạc',
    artist: typeof data.artist === 'string' ? data.artist : '',
    playlistId: typeof data.playlistId === 'string' ? data.playlistId : null,
    coverMediaId: typeof data.coverMediaId === 'string' ? data.coverMediaId : null,
    mimeType: typeof data.mimeType === 'string' ? data.mimeType : 'audio/mpeg',
    sizeBytes: typeof data.sizeBytes === 'number' ? data.sizeBytes : 0,
    chunkCount: typeof data.chunkCount === 'number' ? data.chunkCount : undefined,
    durationSeconds: typeof data.durationSeconds === 'number' ? data.durationSeconds : 0,
    audioUrl: typeof data.audioUrl === 'string' ? data.audioUrl : null,
    sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 0,
    isEnabled: Boolean(data.isEnabled ?? true),
    isDefault: Boolean(data.isDefault ?? false),
    createdAt: toIsoString(data.createdAt),
  };
}

function mapAmbientTrackDoc(id: string, data: Record<string, unknown>): SiteAmbientTrack {
  return {
    id,
    title: typeof data.title === 'string' ? data.title : 'Nhạc nền',
    mimeType: typeof data.mimeType === 'string' ? data.mimeType : 'audio/mpeg',
    sizeBytes: typeof data.sizeBytes === 'number' ? data.sizeBytes : 0,
    chunkCount: typeof data.chunkCount === 'number' ? data.chunkCount : undefined,
    durationSeconds: typeof data.durationSeconds === 'number' ? data.durationSeconds : 0,
    sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 0,
    isEnabled: Boolean(data.isEnabled ?? true),
    isDefault: Boolean(data.isDefault ?? false),
    createdAt: toIsoString(data.createdAt),
  };
}

async function createAuditLog(
  admin: UserProfile,
  action: string,
  targetType: string,
  targetId: string | null,
  detail: string
): Promise<void> {
  try {
    const id = generateFirestoreId();
    await setDoc(doc(db, 'adminLogs', id), {
      id,
      adminId: admin.id,
      adminName: admin.displayName.slice(0, 60) || 'Quản trị viên',
      action: action.slice(0, 80),
      targetType: targetType.slice(0, 40),
      targetId: targetId || null,
      detail: detail.slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Audit logging should never block primary action
  }
}

async function sendNotificationBestEffort(params: {
  recipientId: string;
  actor: UserProfile;
  type: NotificationType;
  postId: string | null;
  commentId: string | null;
  title: string;
  message: string;
}): Promise<void> {
  if (!params.recipientId || params.recipientId === params.actor.id) return;
  try {
    const id = generateFirestoreId();
    const safeActorAvatarId =
      typeof params.actor.avatarId === 'string' && params.actor.avatarId.trim()
        ? params.actor.avatarId.trim()
        : null;
    await setDoc(doc(db, 'notifications', id), {
      id,
      recipientId: params.recipientId,
      actorId: params.actor.id,
      actorName: (params.actor.displayName || '').trim().slice(0, 60) || 'Thành viên',
      actorAvatarId: safeActorAvatarId,
      type: params.type,
      postId: params.postId || null,
      commentId: params.commentId || null,
      title: (params.title || '').trim().slice(0, 160) || 'Góc Riêng',
      message: (params.message || '').trim().slice(0, 500),
      isRead: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Không thể ghi thông báo tương tác:', err);
  }
}

// ==================== AUTHENTICATION & USER SYNC ====================

const inFlightUserSync = new Map<string, Promise<UserProfile>>();

export async function syncAuthenticatedUser(fbUser: FirebaseUser): Promise<UserProfile> {
  const uid = fbUser.uid;
  const existingPromise = inFlightUserSync.get(uid);
  if (existingPromise) {
    return existingPromise;
  }

  const promise = syncAuthenticatedUserInternal(fbUser).finally(() => {
    inFlightUserSync.delete(uid);
  });
  inFlightUserSync.set(uid, promise);
  return promise;
}

async function syncAuthenticatedUserInternal(fbUser: FirebaseUser): Promise<UserProfile> {
  const uid = fbUser.uid;
  const email = (fbUser.email || '').trim().toLowerCase();
  const isBootstrap = fbUser.emailVerified && email === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();

  if (!fbUser.emailVerified) {
    await signOut(auth).catch(() => {});
    throw new Error('Tài khoản Google chưa xác minh email nên chưa thể truy cập.');
  }

  const userRef = doc(db, 'users', uid);
  const publicRef = doc(db, 'publicProfiles', uid);
  const adminRef = doc(db, 'admins', uid);

  // Fetch all three profile documents in parallel (1 round-trip instead of 3 sequential trips).
  const [userRes, adminRes, publicRes] = await Promise.allSettled([
    getDoc(userRef),
    getDoc(adminRef),
    getDoc(publicRef),
  ]);

  if (userRes.status === 'rejected') {
    handleFirestoreError(userRes.reason, OperationType.GET, `users/${uid}`);
  }
  const userSnap = userRes.value;
  let hasAdminDoc = adminRes.status === 'fulfilled' && adminRes.value.exists();
  const publicSnap = publicRes.status === 'fulfilled' ? publicRes.value : null;

  if (isBootstrap && !hasAdminDoc) {
    try {
      await setDoc(adminRef, {
        uid,
        grantedBy: uid,
        createdAt: serverTimestamp(),
      });
      hasAdminDoc = true;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `admins/${uid}`);
    }
  }

  if (!userSnap.exists()) {
    const role: UserRole = isBootstrap || hasAdminDoc ? 'admin' : 'member';
    const displayName = sanitizeDisplayName(fbUser.displayName, email);
    const newUserDoc = {
      uid,
      email: email.slice(0, 180) || `${uid}@google.local`,
      displayName,
      avatarId: null,
      bio: '',
      role,
      status: 'active' as UserStatus,
      theme: 'light' as const,
      readingPrefs: { ...DEFAULT_READING_PREFS },
      notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const newPublicDoc = {
      uid,
      displayName,
      avatarId: null,
      bio: '',
      role,
      status: 'active' as UserStatus,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      const batch = writeBatch(db);
      batch.set(userRef, newUserDoc);
      if (!publicSnap || !publicSnap.exists()) {
        batch.set(publicRef, newPublicDoc);
      }
      await batch.commit();
    } catch (err) {
      // If another tab or concurrent sign-in call created the user doc in the meantime, recover gracefully.
      try {
        const retrySnap = await getDoc(userRef);
        if (retrySnap.exists()) {
          return mapUserDocToProfile(retrySnap.data() as Record<string, unknown>);
        }
      } catch {
        // Fall through to structured error
      }
      handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
    }

    // Return the newly committed profile immediately without an extra getDoc round-trip.
    return mapUserDocToProfile({
      ...newUserDoc,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  }

  const data = userSnap.data() as Record<string, unknown>;
  if (!isBootstrap && data.status === 'locked') {
    await signOut(auth).catch(() => {});
    throw new Error('Tài khoản của bạn hiện đang bị khóa. Vui lòng liên hệ Quản trị viên.');
  }

  // Self-heal bootstrap admin or missing publicProfile in the background so login resolves immediately.
  const desiredRole: UserRole = isBootstrap
    ? 'admin'
    : hasAdminDoc
      ? 'admin'
      : data.role === 'admin'
        ? 'admin'
        : 'member';
  const desiredStatus: UserStatus = isBootstrap
    ? 'active'
    : data.status === 'locked'
      ? 'locked'
      : 'active';

  const needsBootstrapHeal = isBootstrap && (data.role !== 'admin' || data.status !== 'active');

  if (needsBootstrapHeal) {
    void updateDoc(userRef, {
      role: 'admin',
      status: 'active',
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }

  if (!publicSnap || !publicSnap.exists()) {
    void setDoc(publicRef, {
      uid,
      displayName: sanitizeDisplayName(String(data.displayName || fbUser.displayName), email),
      avatarId: typeof data.avatarId === 'string' ? data.avatarId : null,
      bio: typeof data.bio === 'string' ? data.bio : '',
      role: desiredRole,
      status: desiredStatus,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  } else if (needsBootstrapHeal) {
    void updateDoc(publicRef, {
      role: 'admin',
      status: 'active',
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }

  return mapUserDocToProfile({
    ...data,
    role: desiredRole,
    status: desiredStatus,
  });
}

export async function checkHasAnyAdmin(): Promise<boolean> {
  try {
    const snap = await getDocs(
      query(collection(db, 'publicProfiles'), where('role', '==', 'admin'), limit(1))
    );
    return !snap.empty;
  } catch {
    return true;
  }
}

export async function updateMyProfile(
  uid: string,
  patch: {
    displayName?: string;
    bio?: string;
    theme?: 'light' | 'dark';
    readingPrefs?: ReadingPreferences;
    notificationPrefs?: NotificationPreferences;
  }
): Promise<UserProfile> {
  const userRef = doc(db, 'users', uid);
  const publicRef = doc(db, 'publicProfiles', uid);
  const userUpdate: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  const publicUpdate: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  let shouldUpdatePublic = false;

  if (typeof patch.displayName === 'string') {
    const clean = patch.displayName.trim().slice(0, 60);
    if (!clean) throw new Error('Tên hiển thị không được để trống.');
    userUpdate.displayName = clean;
    publicUpdate.displayName = clean;
    shouldUpdatePublic = true;
  }
  if (typeof patch.bio === 'string') {
    const cleanBio = patch.bio.trim().slice(0, 300);
    userUpdate.bio = cleanBio;
    publicUpdate.bio = cleanBio;
    shouldUpdatePublic = true;
  }
  if (patch.theme === 'light' || patch.theme === 'dark') {
    userUpdate.theme = patch.theme;
  }
  if (patch.readingPrefs) {
    userUpdate.readingPrefs = sanitizeReadingPrefs(patch.readingPrefs);
  }
  if (patch.notificationPrefs) {
    userUpdate.notificationPrefs = sanitizeNotificationPrefs(patch.notificationPrefs);
  }

  try {
    const batch = writeBatch(db);
    batch.update(userRef, userUpdate);
    if (shouldUpdatePublic) {
      batch.update(publicRef, publicUpdate);
    }
    await batch.commit();
    const fresh = await getDoc(userRef);
    return mapUserDocToProfile(fresh.data() as Record<string, unknown>);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function updateMyAvatar(uid: string, mediaId: string | null): Promise<UserProfile> {
  const userRef = doc(db, 'users', uid);
  const publicRef = doc(db, 'publicProfiles', uid);
  try {
    const batch = writeBatch(db);
    batch.update(userRef, {
      avatarId: mediaId,
      updatedAt: serverTimestamp(),
    });
    batch.update(publicRef, {
      avatarId: mediaId,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    const fresh = await getDoc(userRef);
    return mapUserDocToProfile(fresh.data() as Record<string, unknown>);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function exportMyAccountData(user: UserProfile): Promise<{
  exportedAt: string;
  user: {
    id: string;
    displayName: string;
    email: string;
    bio: string;
    createdAt: string;
  };
  diaryEntries: DiaryEntry[];
  voiceRecordings: VoiceRecording[];
}> {
  const [diaryEntries, voiceRecordings] = await Promise.all([
    fetchMyDiaryEntries(user.id),
    fetchMyVoiceRecordings(user.id),
  ]);
  return {
    exportedAt: new Date().toISOString(),
    user: {
      id: user.id,
      displayName: user.displayName,
      email: user.email,
      bio: user.bio,
      createdAt: user.createdAt,
    },
    diaryEntries,
    voiceRecordings,
  };
}

export async function restoreMyDiaryEntries(
  user: UserProfile,
  items: Partial<DiaryEntry>[]
): Promise<{ importedCount: number; skippedCount: number }> {
  const existing = await fetchMyDiaryEntries(user.id);
  const existingKeys = new Set(existing.map((e) => `${e.entryDate}::${e.title}::${e.content.slice(0, 60)}`));
  const closeFriendIds = items.some((raw) => sanitizePostVisibility(raw.visibility) === 'friends')
    ? await fetchMyCloseFriendIds(user.id).catch(() => [])
    : [];

  let importedCount = 0;
  let skippedCount = 0;
  const ops: BatchOp[] = [];
  const authorName = user.displayName.slice(0, 60) || 'Thành viên';
  const authorAvatarId = user.avatarId || null;

  for (const raw of items.slice(0, 300)) {
    const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 200) : '';
    const content = typeof raw.content === 'string' ? raw.content.slice(0, 50000) : '';
    if (!title && !content.trim()) {
      skippedCount += 1;
      continue;
    }
    const entryDate =
      typeof raw.entryDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.entryDate)
        ? raw.entryDate
        : getLocalTodayIso();
    const key = `${entryDate}::${title}::${content.slice(0, 60)}`;
    if (existingKeys.has(key)) {
      skippedCount += 1;
      continue;
    }
    existingKeys.add(key);

    const visibility = sanitizePostVisibility(raw.visibility);
    const isPrivate = visibility !== 'public';
    const allowedViewerIds =
      visibility === 'friends'
        ? Array.from(new Set([user.id, ...closeFriendIds])).slice(0, 51)
        : null;
    const newId = generateFirestoreId();

    ops.push({
      type: 'set',
      ref: doc(db, 'diaryEntries', newId),
      data: {
        id: newId,
        userId: user.id,
        authorName,
        authorAvatarId,
        title,
        content,
        entryDate,
        moods: sanitizeMoods(raw.moods),
        tags: sanitizeTags(raw.tags),
        images: [],
        voiceRecordingId: null,
        visibility,
        isPrivate,
        allowedViewerIds,
        isFavorite: Boolean(raw.isFavorite),
        isFeatured: false,
        hiddenByAdmin: false,
        wordCount: countWords(content),
        likesCount: 0,
        commentsCount: 0,
        lastCommentId: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
    importedCount += 1;
  }

  await commitBatchOperations(ops);
  return { importedCount, skippedCount };
}

export async function deleteMyAccountAndData(user: UserProfile): Promise<void> {
  const uid = user.id;
  // 1. Delete all user's diary entries (including subcollections)
  const entriesSnap = await getDocs(
    query(collection(db, 'diaryEntries'), where('userId', '==', uid), limit(500))
  );
  for (const entryDoc of entriesSnap.docs) {
    await deleteDiaryEntry(entryDoc.id, uid);
  }

  // 2. Delete all user's voice recordings & chunks
  const voicesSnap = await getDocs(
    query(collection(db, 'voiceRecordings'), where('userId', '==', uid), limit(200))
  );
  for (const voiceDoc of voicesSnap.docs) {
    const vData = voiceDoc.data() as Record<string, unknown>;
    await deleteChunkedAudioDocument('voiceRecordings', voiceDoc.id, {
      knownChunkCount: typeof vData.chunkCount === 'number' ? vData.chunkCount : undefined,
    });
  }

  // 3. Batch delete user's media, bookmarks, notifications, moments, pending ideas, showcase & profile docs
  const [mediaSnap, bmSnap, notifSnap, momentsSnap, ideasSnap] = await Promise.all([
    getDocs(query(collection(db, 'media'), where('ownerId', '==', uid), limit(400))),
    getDocs(query(collection(db, 'users', uid, 'bookmarks'), limit(400))),
    getDocs(query(collection(db, 'notifications'), where('recipientId', '==', uid), limit(400))),
    getDocs(query(collection(db, 'moments'), where('authorId', '==', uid), limit(100))),
    getDocs(query(collection(db, 'siteIdeas'), where('authorId', '==', uid), limit(100))),
  ]);

  const deleteOps: BatchOp[] = [
    ...mediaSnap.docs.map((d) => ({ type: 'delete' as const, ref: d.ref })),
    ...bmSnap.docs.map((d) => ({ type: 'delete' as const, ref: d.ref })),
    ...notifSnap.docs.map((d) => ({ type: 'delete' as const, ref: d.ref })),
    ...momentsSnap.docs.map((d) => ({ type: 'delete' as const, ref: d.ref })),
    ...ideasSnap.docs
      .filter((d) => (d.data() as Record<string, unknown>).status === 'new')
      .map((d) => ({ type: 'delete' as const, ref: d.ref })),
    { type: 'delete', ref: doc(db, 'diaryDrafts', uid) },
    { type: 'delete', ref: doc(db, 'users', uid, 'privateSettings', 'closeFriends') },
    { type: 'delete', ref: doc(db, 'profileShowcase', uid) },
    { type: 'delete', ref: doc(db, 'userPresence', uid) },
    { type: 'delete', ref: doc(db, 'publicProfiles', uid) },
  ];

  await commitBatchOperations(deleteOps).catch(async () => {
    await Promise.all(deleteOps.map((op) => deleteDoc(op.ref).catch(() => {})));
  });
  await deleteDoc(doc(db, 'users', uid));
}

// ==================== SITE CONFIG & REAL-TIME SUBSCRIPTIONS ====================

function parseAppearance(data: Record<string, unknown> | undefined): SiteAppearanceConfig {
  const raw = (data?.data && typeof data.data === 'object' ? data.data : {}) as Partial<SiteAppearanceConfig>;
  const normalizedFont = normalizeFontChoice(
    raw.defaultFont,
    raw.fontVersion,
    DEFAULT_APPEARANCE.defaultFont
  );
  const merged: SiteAppearanceConfig = {
    ...DEFAULT_APPEARANCE,
    ...raw,
    defaultFont: normalizedFont,
    fontVersion: 2,
  };
  // Automatically refresh legacy untouched defaults so existing sites inherit the softened calm palette
  const isLegacyWarmDefault =
    merged.preset === 'cream-minimal' &&
    merged.bgColor?.toUpperCase() === '#FAF8F3' &&
    merged.primaryColor?.toUpperCase() === '#5B6E52';
  const isLegacyVibrantDefault =
    merged.preset === 'cream-minimal' &&
    merged.bgColor?.toUpperCase() === '#F6F8F7' &&
    merged.primaryColor?.toUpperCase() === '#1B7A5E' &&
    merged.buttonColor?.toUpperCase() === '#1B7A5E';
  if (isLegacyWarmDefault || isLegacyVibrantDefault) {
    return {
      ...merged,
      primaryColor: DEFAULT_APPEARANCE.primaryColor,
      bgColor: DEFAULT_APPEARANCE.bgColor,
      textColor: DEFAULT_APPEARANCE.textColor,
      buttonColor: DEFAULT_APPEARANCE.buttonColor,
      cardColor: DEFAULT_APPEARANCE.cardColor,
      borderColor: DEFAULT_APPEARANCE.borderColor,
    };
  }
  return merged;
}

function parseBranding(data: Record<string, unknown> | undefined): SiteBrandingConfig {
  const raw = (data?.data && typeof data.data === 'object' ? data.data : {}) as Partial<SiteBrandingConfig>;
  return sanitizeSiteBranding(raw);
}

export function subscribeSiteSettings(
  onAppearance: (a: SiteAppearanceConfig) => void,
  onBranding: (b: SiteBrandingConfig) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const unsubApp = onSnapshot(
    doc(db, 'siteSettings', 'appearance'),
    (snap) => {
      onAppearance(parseAppearance(snap.exists() ? (snap.data() as Record<string, unknown>) : undefined));
    },
    (err) => onError?.(err)
  );
  const unsubBrand = onSnapshot(
    doc(db, 'siteSettings', 'branding'),
    (snap) => {
      onBranding(parseBranding(snap.exists() ? (snap.data() as Record<string, unknown>) : undefined));
    },
    (err) => onError?.(err)
  );
  return () => {
    unsubApp();
    unsubBrand();
  };
}

export async function fetchSiteSettingsOnce(): Promise<{
  appearance: SiteAppearanceConfig;
  branding: SiteBrandingConfig;
  hasAdmin: boolean;
}> {
  const [appSnap, brandSnap, hasAdmin] = await Promise.all([
    getDoc(doc(db, 'siteSettings', 'appearance')),
    getDoc(doc(db, 'siteSettings', 'branding')),
    checkHasAnyAdmin(),
  ]);
  return {
    appearance: parseAppearance(appSnap.exists() ? (appSnap.data() as Record<string, unknown>) : undefined),
    branding: parseBranding(brandSnap.exists() ? (brandSnap.data() as Record<string, unknown>) : undefined),
    hasAdmin,
  };
}

export function subscribePublicMusicTracks(
  onData: (playlists: SitePlaylist[], tracks: SiteMusicTrack[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  let latestPlaylists: SitePlaylist[] = [];
  let latestTracks: SiteMusicTrack[] = [];

  const emit = () => {
    onData(
      [...latestPlaylists].sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt)),
      [...latestTracks].sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt))
    );
  };

  const unsubPlaylists = onSnapshot(
    query(collection(db, 'sitePlaylists'), limit(100)),
    (snap) => {
      latestPlaylists = snap.docs.map((d) => mapPlaylistDoc(d.id, d.data() as Record<string, unknown>));
      emit();
    },
    (err) => onError?.(err)
  );

  const unsubTracks = onSnapshot(
    query(collection(db, 'siteMusicTracks'), where('isEnabled', '==', true), limit(200)),
    (snap) => {
      latestTracks = snap.docs.map((d) => mapTrackDoc(d.id, d.data() as Record<string, unknown>));
      emit();
    },
    (err) => onError?.(err)
  );

  return () => {
    unsubPlaylists();
    unsubTracks();
  };
}

export async function fetchPublicMusicOnce(): Promise<{
  playlists: SitePlaylist[];
  tracks: SiteMusicTrack[];
}> {
  const [plSnap, trSnap] = await Promise.all([
    getDocs(query(collection(db, 'sitePlaylists'), limit(100))),
    getDocs(query(collection(db, 'siteMusicTracks'), where('isEnabled', '==', true), limit(200))),
  ]);
  const playlists = plSnap.docs
    .map((d) => mapPlaylistDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
  const tracks = trSnap.docs
    .map((d) => mapTrackDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
  return { playlists, tracks };
}

export function subscribePublicAmbientTracks(
  onData: (tracks: SiteAmbientTrack[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(collection(db, 'siteAmbientTracks'), where('isEnabled', '==', true), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const tracks = snap.docs
        .map((d) => mapAmbientTrackDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
      onData(tracks);
    },
    (err) => onError?.(err)
  );
}

export async function fetchPublicAmbientTracksOnce(): Promise<SiteAmbientTrack[]> {
  const snap = await getDocs(
    query(collection(db, 'siteAmbientTracks'), where('isEnabled', '==', true), limit(100))
  );
  return snap.docs
    .map((d) => mapAmbientTrackDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
}

export function subscribePublicFeedSignal(
  onChange: () => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const indexedQ = query(
    collection(db, 'diaryEntries'),
    where('visibility', '==', 'public'),
    where('hiddenByAdmin', '==', false),
    orderBy('updatedAt', 'desc'),
    limit(15)
  );
  const fallbackQ = query(
    collection(db, 'diaryEntries'),
    where('visibility', '==', 'public'),
    where('hiddenByAdmin', '==', false),
    limit(40)
  );
  return subscribeIndexedSignalWithFallback(indexedQ, fallbackQ, onChange, onError);
}

export function subscribeMyDiarySignal(
  uid: string,
  onChange: () => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const indexedQ = query(
    collection(db, 'diaryEntries'),
    where('userId', '==', uid),
    orderBy('updatedAt', 'desc'),
    limit(15)
  );
  const fallbackQ = query(
    collection(db, 'diaryEntries'),
    where('userId', '==', uid),
    limit(40)
  );
  return subscribeIndexedSignalWithFallback(indexedQ, fallbackQ, onChange, onError);
}

export function subscribeAdminDiarySignal(
  onChange: () => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const unsubPublic = subscribeIndexedSignalWithFallback(
    query(
      collection(db, 'diaryEntries'),
      where('visibility', '==', 'public'),
      orderBy('updatedAt', 'desc'),
      limit(20)
    ),
    query(collection(db, 'diaryEntries'), where('visibility', '==', 'public'), limit(50)),
    onChange,
    onError
  );

  const unsubReports = subscribeIndexedSignalWithFallback(
    query(collection(db, 'reports'), where('status', '==', 'open'), orderBy('createdAt', 'desc'), limit(25)),
    query(collection(db, 'reports'), where('status', '==', 'open'), limit(50)),
    onChange,
    onError
  );

  const unsubIdeas = subscribeIndexedSignalWithFallback(
    query(collection(db, 'siteIdeas'), orderBy('createdAt', 'desc'), limit(25)),
    query(collection(db, 'siteIdeas'), limit(50)),
    onChange,
    onError
  );

  return () => {
    unsubPublic();
    unsubReports();
    unsubIdeas();
  };
}

// ==================== NOTIFICATIONS ====================

function mapNotificationDoc(id: string, data: Record<string, unknown>): AppNotification {
  const rawType = String(data.type || 'post_like');
  const type: NotificationType =
    rawType === 'post_reaction' ||
    rawType === 'comment_like' ||
    rawType === 'post_bookmark' ||
    rawType === 'comment' ||
    rawType === 'reply' ||
    rawType === 'follow' ||
    rawType === 'system'
      ? rawType
      : 'post_like';
  return {
    id,
    recipientId: String(data.recipientId || ''),
    actorId: String(data.actorId || ''),
    type,
    entryId: typeof data.postId === 'string' ? data.postId : null,
    commentId: typeof data.commentId === 'string' ? data.commentId : null,
    postTitle: typeof data.title === 'string' ? data.title : '',
    commentExcerpt: typeof data.message === 'string' ? data.message : '',
    isRead: Boolean(data.isRead),
    createdAt: toIsoString(data.createdAt),
    actor: {
      id: String(data.actorId || ''),
      displayName: typeof data.actorName === 'string' ? data.actorName : 'Thành viên',
      avatarId: typeof data.actorAvatarId === 'string' ? data.actorAvatarId : null,
    },
  };
}

export function subscribeUserNotifications(
  uid: string,
  onData: (items: AppNotification[], unreadCount: number) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(collection(db, 'notifications'), where('recipientId', '==', uid), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapNotificationDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const unreadCount = items.filter((n) => !n.isRead).length;
      onData(items, unreadCount);
    },
    (err) => onError?.(err)
  );
}

export async function fetchUserNotificationsOnce(
  uid: string,
  maxCount = 120
): Promise<{ notifications: AppNotification[]; unreadCount: number }> {
  const snap = await getDocs(
    query(collection(db, 'notifications'), where('recipientId', '==', uid), limit(maxCount))
  );
  const notifications = snap.docs
    .map((d) => mapNotificationDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    notifications,
    unreadCount: notifications.filter((n) => !n.isRead).length,
  };
}

export async function markNotificationReadDoc(notificationId: string): Promise<void> {
  await updateDoc(doc(db, 'notifications', notificationId), { isRead: true });
}

export async function markAllNotificationsReadDocs(uid: string): Promise<void> {
  const snap = await getDocs(
    query(collection(db, 'notifications'), where('recipientId', '==', uid), limit(200))
  );
  const unreadDocs = snap.docs.filter((d) => !d.data()?.isRead);
  if (unreadDocs.length === 0) return;
  const batch = writeBatch(db);
  unreadDocs.forEach((d) => batch.update(d.ref, { isRead: true }));
  await batch.commit();
}

export async function deleteNotificationDoc(notificationId: string): Promise<void> {
  await deleteDoc(doc(db, 'notifications', notificationId));
}

// ==================== COMMUNITY FEED, POSTS, COMMENTS & REACTIONS ====================

const PUBLIC_PROFILE_CACHE_TTL_MS = 60_000;
const publicProfileCache = new Map<string, { value: PublicAuthorSummary; cachedAt: number }>();

async function loadPublicProfilesMap(uids: string[]): Promise<Map<string, PublicAuthorSummary>> {
  const map = new Map<string, PublicAuthorSummary>();
  const now = Date.now();
  const missing: string[] = [];

  for (const uid of Array.from(new Set(uids.filter(Boolean)))) {
    const cached = publicProfileCache.get(uid);
    if (cached && now - cached.cachedAt < PUBLIC_PROFILE_CACHE_TTL_MS) {
      map.set(uid, cached.value);
    } else {
      missing.push(uid);
    }
  }

  await Promise.all(
    missing.map(async (uid) => {
      try {
        const snap = await getDoc(doc(db, 'publicProfiles', uid));
        if (snap.exists()) {
          const d = snap.data() as Record<string, unknown>;
          const summary: PublicAuthorSummary = {
            id: uid,
            displayName: typeof d.displayName === 'string' ? d.displayName : 'Thành viên',
            avatarId: typeof d.avatarId === 'string' ? d.avatarId : null,
            bio: typeof d.bio === 'string' ? d.bio : '',
            joinedAt: toIsoString(d.createdAt),
          };
          if (publicProfileCache.size > 300) {
            const oldestKey = publicProfileCache.keys().next().value;
            if (oldestKey) publicProfileCache.delete(oldestKey);
          }
          publicProfileCache.set(uid, { value: summary, cachedAt: now });
          map.set(uid, summary);
        }
      } catch {
        // Fallback to post snapshot
      }
    })
  );
  return map;
}

function createEmptyReactionsSummary(): PostReactionsSummary {
  return {
    counts: { hug: 0, sparkle: 0, relate: 0, clap: 0, smile: 0 },
    total: 0,
    myReaction: null,
  };
}

function isReactionId(val: unknown): val is ReactionId {
  return val === 'hug' || val === 'sparkle' || val === 'relate' || val === 'clap' || val === 'smile';
}

async function hydrateCommunityPosts(
  rawDocs: { id: string; data: Record<string, unknown> }[],
  viewerId?: string | null
): Promise<CommunityPost[]> {
  if (rawDocs.length === 0) return [];
  const authorIds = rawDocs.map((item) => String(item.data.userId || ''));
  const profilesMap = await loadPublicProfilesMap(authorIds);

  let bookmarkedIds = new Set<string>();
  if (viewerId) {
    try {
      const bmSnap = await getDocs(query(collection(db, 'users', viewerId, 'bookmarks'), limit(200)));
      bookmarkedIds = new Set(bmSnap.docs.map((d) => d.id));
    } catch {
      bookmarkedIds = new Set();
    }
  }

  const [likedFlags, reactionsSummaries] = await Promise.all([
    Promise.all(
      rawDocs.map(async (item) => {
        if (!viewerId) return false;
        const likesCount = typeof item.data.likesCount === 'number' ? item.data.likesCount : 0;
        if (likesCount <= 0) return false;
        try {
          const likeSnap = await getDoc(doc(db, 'diaryEntries', item.id, 'likes', viewerId));
          return likeSnap.exists();
        } catch {
          return false;
        }
      })
    ),
    Promise.all(
      rawDocs.map(async (item) => {
        const summary = createEmptyReactionsSummary();
        try {
          const snap = await getDocs(
            query(collection(db, 'diaryEntries', item.id, 'reactions'), limit(120))
          );
          snap.docs.forEach((rDoc) => {
            const rData = rDoc.data() as Record<string, unknown>;
            if (isReactionId(rData.emoji)) {
              summary.counts[rData.emoji] += 1;
              summary.total += 1;
              if (viewerId && rDoc.id === viewerId) {
                summary.myReaction = rData.emoji;
              }
            }
          });
        } catch {
          // Graceful fallback if reactions cannot be read
        }
        return summary;
      })
    ),
  ]);

  return rawDocs.map((item, idx) => {
    const base = mapDiaryDoc(item.id, item.data);
    const liveAuthor = profilesMap.get(base.userId);
    const author: PublicAuthorSummary = liveAuthor || {
      id: base.userId,
      displayName: typeof item.data.authorName === 'string' ? item.data.authorName : 'Thành viên',
      avatarId: typeof item.data.authorAvatarId === 'string' ? item.data.authorAvatarId : null,
      bio: '',
      joinedAt: base.createdAt,
    };
    return {
      ...base,
      author,
      likedByMe: likedFlags[idx],
      bookmarkedByMe: bookmarkedIds.has(base.id),
      likesCount: base.likesCount ?? 0,
      commentsCount: base.commentsCount ?? 0,
      reactions: reactionsSummaries[idx],
    };
  });
}

export async function fetchCommunityFeed(params: {
  viewerId?: string | null;
  tab: 'latest' | 'featured' | 'most_liked' | 'saved' | 'friends';
  q?: string;
  mood?: string;
  tag?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}): Promise<{ posts: CommunityPost[]; total: number; page: number; totalPages: number }> {
  const page = Math.max(1, params.page || 1);
  const pageSize = Math.max(1, Math.min(30, params.limit || 8));
  const searchLower = (params.q || '').trim().toLowerCase();
  const tagLower = (params.tag || '').trim().toLowerCase();
  const hasFilters = Boolean(searchLower || params.mood || tagLower || params.from || params.to);

  let mappedEntries: { id: string; data: Record<string, unknown>; entry: DiaryEntry }[] = [];
  let serverTotalCount: number | null = null;

  if (params.tab === 'friends') {
    if (!params.viewerId) {
      return { posts: [], total: 0, page: 1, totalPages: 1 };
    }
    const fetchCap = hasFilters ? 200 : Math.min(200, Math.max(40, page * pageSize * 3));
    const snap = await runIndexedQueryWithFallback(
      query(
        collection(db, 'diaryEntries'),
        where('allowedViewerIds', 'array-contains', params.viewerId),
        where('visibility', '==', 'friends'),
        where('hiddenByAdmin', '==', false),
        orderBy('entryDate', 'desc'),
        orderBy('createdAt', 'desc'),
        limit(fetchCap)
      ),
      query(
        collection(db, 'diaryEntries'),
        where('allowedViewerIds', 'array-contains', params.viewerId),
        limit(fetchCap)
      )
    );
    mappedEntries = snap.docs
      .filter((d) => {
        const data = d.data() as Record<string, unknown>;
        return data.visibility === 'friends' && data.hiddenByAdmin !== true;
      })
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        return { id: d.id, data, entry: mapDiaryDoc(d.id, data) };
      });
  } else if (params.tab === 'saved') {
    if (!params.viewerId) {
      return { posts: [], total: 0, page: 1, totalPages: 1 };
    }
    const bmSnap = await getDocs(query(collection(db, 'users', params.viewerId, 'bookmarks'), limit(120)));
    const entryDocs = await Promise.all(
      bmSnap.docs.map(async (bm) => {
        try {
          const snap = await getDoc(doc(db, 'diaryEntries', bm.id));
          if (!snap.exists()) {
            deleteDoc(bm.ref).catch(() => {});
            return null;
          }
          const data = snap.data() as Record<string, unknown>;
          const isAllowedFriend =
            data.visibility === 'friends' &&
            Array.isArray(data.allowedViewerIds) &&
            data.allowedViewerIds.includes(params.viewerId);
          if ((data.visibility !== 'public' && !isAllowedFriend) || data.hiddenByAdmin === true) return null;
          return { id: snap.id, data, entry: mapDiaryDoc(snap.id, data) };
        } catch {
          return null;
        }
      })
    );
    mappedEntries = entryDocs.filter(
      (x): x is { id: string; data: Record<string, unknown>; entry: DiaryEntry } => x !== null
    );
  } else {
    const canUseBoundedOrder = !hasFilters && (params.tab === 'latest' || params.tab === 'most_liked');
    const boundedFetchCount = Math.min(250, Math.max(page * pageSize + 16, 24));
    const baseCollection = collection(db, 'diaryEntries');

    if (canUseBoundedOrder) {
      const indexedQuery =
        params.tab === 'most_liked'
          ? query(
              baseCollection,
              where('visibility', '==', 'public'),
              where('hiddenByAdmin', '==', false),
              orderBy('likesCount', 'desc'),
              orderBy('createdAt', 'desc'),
              limit(boundedFetchCount)
            )
          : query(
              baseCollection,
              where('visibility', '==', 'public'),
              where('hiddenByAdmin', '==', false),
              orderBy('entryDate', 'desc'),
              orderBy('createdAt', 'desc'),
              limit(boundedFetchCount)
            );
      const fallbackQuery = query(
        baseCollection,
        where('visibility', '==', 'public'),
        where('hiddenByAdmin', '==', false),
        limit(250)
      );

      const [snap, countSnap] = await Promise.all([
        runIndexedQueryWithFallback(indexedQuery, fallbackQuery),
        getCountFromServer(
          query(
            baseCollection,
            where('visibility', '==', 'public'),
            where('hiddenByAdmin', '==', false)
          )
        ).catch(() => null),
      ]);
      if (countSnap) {
        serverTotalCount = countSnap.data().count;
      }
      mappedEntries = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return { id: d.id, data, entry: mapDiaryDoc(d.id, data) };
      });
    } else {
      const snap = await runIndexedQueryWithFallback(
        query(
          baseCollection,
          where('visibility', '==', 'public'),
          where('hiddenByAdmin', '==', false),
          orderBy('entryDate', 'desc'),
          orderBy('createdAt', 'desc'),
          limit(300)
        ),
        query(
          baseCollection,
          where('visibility', '==', 'public'),
          where('hiddenByAdmin', '==', false),
          limit(300)
        )
      );
      mappedEntries = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return { id: d.id, data, entry: mapDiaryDoc(d.id, data) };
      });
    }
  }

  // Filter & sort BEFORE hydrating reactions/likes/author profiles so we only hydrate visible pageSize items
  let filtered = mappedEntries;
  let removedNoiseCount = 0;
  if (!searchLower && params.tab !== 'saved') {
    const beforeLen = filtered.length;
    filtered = filtered.filter((item) => !isLikelyTestNoiseEntry(item.entry));
    removedNoiseCount = beforeLen - filtered.length;
  }
  if (searchLower) {
    filtered = filtered.filter((item) => {
      const authorName =
        typeof item.data.authorName === 'string' ? item.data.authorName.toLowerCase() : '';
      return (
        item.entry.title.toLowerCase().includes(searchLower) ||
        item.entry.content.toLowerCase().includes(searchLower) ||
        authorName.includes(searchLower) ||
        item.entry.tags.some((t) => t.toLowerCase().includes(searchLower))
      );
    });
  }
  if (params.mood) {
    filtered = filtered.filter((item) => item.entry.moods.includes(params.mood as MoodId));
  }
  if (tagLower) {
    filtered = filtered.filter((item) =>
      item.entry.tags.some((t) => t.toLowerCase().includes(tagLower))
    );
  }
  if (params.from) {
    filtered = filtered.filter((item) => item.entry.entryDate >= params.from!);
  }
  if (params.to) {
    filtered = filtered.filter((item) => item.entry.entryDate <= params.to!);
  }

  if (params.tab === 'featured') {
    filtered.sort((a, b) => {
      const featDiff = (b.entry.isFeatured ? 1 : 0) - (a.entry.isFeatured ? 1 : 0);
      if (featDiff !== 0) return featDiff;
      const scoreA = (a.entry.likesCount ?? 0) * 2 + (a.entry.commentsCount ?? 0) * 3;
      const scoreB = (b.entry.likesCount ?? 0) * 2 + (b.entry.commentsCount ?? 0) * 3;
      if (scoreB !== scoreA) return scoreB - scoreA;
      return b.entry.createdAt.localeCompare(a.entry.createdAt);
    });
  } else if (params.tab === 'most_liked') {
    filtered.sort((a, b) => {
      const likesB = b.entry.likesCount ?? 0;
      const likesA = a.entry.likesCount ?? 0;
      if (likesB !== likesA) return likesB - likesA;
      return b.entry.createdAt.localeCompare(a.entry.createdAt);
    });
  } else {
    filtered.sort((a, b) => {
      if (b.entry.entryDate !== a.entry.entryDate) {
        return b.entry.entryDate.localeCompare(a.entry.entryDate);
      }
      return b.entry.createdAt.localeCompare(a.entry.createdAt);
    });
  }

  const total =
    serverTotalCount !== null && !hasFilters
      ? Math.max(filtered.length, serverTotalCount - removedNoiseCount)
      : filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  const pageSlice = filtered.slice(start, start + pageSize);

  const posts = await hydrateCommunityPosts(
    pageSlice.map((item) => ({ id: item.id, data: item.data })),
    params.viewerId
  );

  return {
    posts,
    total,
    page: safePage,
    totalPages,
  };
}

export async function fetchCommunityPostDetail(
  entryId: string,
  viewerId?: string | null,
  isViewerAdmin = false
): Promise<{ post: CommunityPost; comments: PostComment[] }> {
  const entrySnap = await getDoc(doc(db, 'diaryEntries', entryId));
  if (!entrySnap.exists()) {
    throw new Error('Bài viết này không còn tồn tại hoặc đã bị gỡ bỏ.');
  }
  const data = entrySnap.data() as Record<string, unknown>;
  const isOwner = Boolean(viewerId && data.userId === viewerId);
  const isAllowedFriend = Boolean(
    viewerId &&
      data.visibility === 'friends' &&
      Array.isArray(data.allowedViewerIds) &&
      data.allowedViewerIds.includes(viewerId)
  );
  if (data.visibility !== 'public' && !isOwner && !isAllowedFriend) {
    throw new Error('Bài viết này không còn công khai.');
  }
  if (data.hiddenByAdmin === true && !isOwner && !isViewerAdmin) {
    throw new Error('Bài viết này hiện đã được ẩn khỏi cộng đồng.');
  }

  const [post] = await hydrateCommunityPosts([{ id: entrySnap.id, data }], viewerId);

  let commentSnapDocs;
  try {
    const commentsQuery =
      data.visibility !== 'public'
        ? query(collection(db, 'diaryEntries', entryId, 'comments'), limit(200))
        : isViewerAdmin
          ? query(
              collection(db, 'diaryEntries', entryId, 'comments'),
              where('isPostPublic', '==', true),
              limit(200)
            )
          : query(
              collection(db, 'diaryEntries', entryId, 'comments'),
              where('isPostPublic', '==', true),
              where('isHidden', '==', false),
              limit(200)
            );
    const commentsSnap = await getDocs(commentsQuery);
    commentSnapDocs = commentsSnap.docs;
  } catch (err) {
    if (isViewerAdmin && data.visibility === 'public') {
      const publicSnap = await getDocs(
        query(
          collection(db, 'diaryEntries', entryId, 'comments'),
          where('isPostPublic', '==', true),
          where('isHidden', '==', false),
          limit(200)
        )
      );
      commentSnapDocs = publicSnap.docs;
    } else if (isOwner) {
      const ownerSnap = await getDocs(
        query(collection(db, 'diaryEntries', entryId, 'comments'), limit(200))
      );
      commentSnapDocs = ownerSnap.docs;
    } else {
      throw err;
    }
  }

  const commentDocs = commentSnapDocs
    .map((d) => ({
      id: d.id,
      data: d.data() as Record<string, unknown>,
    }))
    .filter((c) => isViewerAdmin || c.data.isHidden !== true);

  const commentProfiles = await loadPublicProfilesMap(
    commentDocs.map((c) => String(c.data.userId || ''))
  );
  const likedCommentFlags = await Promise.all(
    commentDocs.map(async (c) => {
      if (!viewerId) return false;
      try {
        const snap = await getDoc(
          doc(db, 'diaryEntries', entryId, 'comments', c.id, 'likes', viewerId)
        );
        return snap.exists();
      } catch {
        return false;
      }
    })
  );

  const comments: PostComment[] = commentDocs
    .map((c, idx) => {
      const uid = String(c.data.userId || '');
      const liveProfile = commentProfiles.get(uid);
      const createdAtIso = toIsoString(c.data.createdAt);
      const updatedAtIso = c.data.updatedAt ? toIsoString(c.data.updatedAt) : createdAtIso;
      return {
        id: c.id,
        entryId,
        userId: uid,
        parentCommentId:
          typeof c.data.parentCommentId === 'string' && c.data.parentCommentId.trim()
            ? c.data.parentCommentId.trim()
            : null,
        content: String(c.data.content || ''),
        createdAt: createdAtIso,
        updatedAt: updatedAtIso,
        likesCount: typeof c.data.likesCount === 'number' ? c.data.likesCount : 0,
        likedByMe: likedCommentFlags[idx],
        author: {
          id: uid,
          displayName:
            liveProfile?.displayName ||
            (typeof c.data.authorName === 'string' ? c.data.authorName : 'Thành viên'),
          avatarId:
            liveProfile?.avatarId ??
            (typeof c.data.authorAvatarId === 'string' ? c.data.authorAvatarId : null),
        },
      };
    })
    .filter((c) => isViewerAdmin || !isLikelyTestNoiseComment(c.content))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  return { post, comments };
}

export async function togglePostLike(
  entryId: string,
  actor: UserProfile
): Promise<{ liked: boolean; likesCount: number }> {
  const entryRef = doc(db, 'diaryEntries', entryId);
  const likeRef = doc(db, 'diaryEntries', entryId, 'likes', actor.id);

  let postOwnerId = '';
  let postTitle = '';

  const result = await runTransaction(db, async (tx) => {
    const [entrySnap, likeSnap] = await Promise.all([tx.get(entryRef), tx.get(likeRef)]);
    if (!entrySnap.exists()) {
      throw new Error('Bài viết không còn tồn tại.');
    }
    const entryData = entrySnap.data() as Record<string, unknown>;
    postOwnerId = String(entryData.userId || '');
    postTitle = typeof entryData.title === 'string' ? entryData.title : '';
    const currentLikes = typeof entryData.likesCount === 'number' ? entryData.likesCount : 0;

    if (likeSnap.exists()) {
      const nextLikes = Math.max(0, currentLikes - 1);
      tx.delete(likeRef);
      tx.update(entryRef, { likesCount: nextLikes });
      return { liked: false, likesCount: nextLikes };
    } else {
      const nextLikes = currentLikes + 1;
      tx.set(likeRef, {
        userId: actor.id,
        entryId,
        createdAt: serverTimestamp(),
      });
      tx.update(entryRef, { likesCount: nextLikes });
      return { liked: true, likesCount: nextLikes };
    }
  });

  if (result.liked && postOwnerId && postOwnerId !== actor.id) {
    await sendNotificationBestEffort({
      recipientId: postOwnerId,
      actor,
      type: 'post_like',
      postId: entryId,
      commentId: null,
      title: postTitle || 'Bài viết cộng đồng',
      message: '',
    });
  }

  return result;
}

export async function togglePostBookmark(
  entryId: string,
  actor: UserProfile
): Promise<{ bookmarked: boolean }> {
  const bmRef = doc(db, 'users', actor.id, 'bookmarks', entryId);
  const existing = await getDoc(bmRef);
  if (existing.exists()) {
    await deleteDoc(bmRef);
    return { bookmarked: false };
  }

  const entrySnap = await getDoc(doc(db, 'diaryEntries', entryId));
  if (!entrySnap.exists()) {
    throw new Error('Bài viết không còn tồn tại.');
  }
  const entryData = entrySnap.data() as Record<string, unknown>;
  await setDoc(bmRef, {
    userId: actor.id,
    entryId,
    createdAt: serverTimestamp(),
  });

  const ownerId = String(entryData.userId || '');
  if (ownerId && ownerId !== actor.id) {
    await sendNotificationBestEffort({
      recipientId: ownerId,
      actor,
      type: 'post_bookmark',
      postId: entryId,
      commentId: null,
      title: typeof entryData.title === 'string' ? entryData.title : 'Bài viết cộng đồng',
      message: '',
    });
  }

  return { bookmarked: true };
}

export async function addPostComment(
  entryId: string,
  content: string,
  actor: UserProfile,
  parentComment?: { id: string; userId: string } | null
): Promise<{ comment: PostComment; commentsCount: number }> {
  const cleanContent = content.trim().slice(0, 2000);
  if (!cleanContent) {
    throw new Error('Nội dung bình luận không được để trống.');
  }

  const commentId = generateFirestoreId();
  const entryRef = doc(db, 'diaryEntries', entryId);
  const commentRef = doc(db, 'diaryEntries', entryId, 'comments', commentId);
  const safeParentId =
    parentComment?.id && /^[a-zA-Z0-9_\-]+$/.test(parentComment.id) ? parentComment.id : null;

  let postOwnerId = '';
  let postTitle = '';

  const commentsCount = await runTransaction(db, async (tx) => {
    const entrySnap = await tx.get(entryRef);
    if (!entrySnap.exists()) {
      throw new Error('Bài viết không còn tồn tại.');
    }
    const entryData = entrySnap.data() as Record<string, unknown>;
    const isPublicPost = entryData.visibility === 'public';
    const isFriendsPost = entryData.visibility === 'friends';
    if ((!isPublicPost && !isFriendsPost) || entryData.hiddenByAdmin === true) {
      throw new Error('Bài viết hiện không mở bình luận.');
    }
    postOwnerId = String(entryData.userId || '');
    postTitle = typeof entryData.title === 'string' ? entryData.title : '';
    const nextCount = (typeof entryData.commentsCount === 'number' ? entryData.commentsCount : 0) + 1;

    tx.set(commentRef, {
      id: commentId,
      entryId,
      userId: actor.id,
      authorName: actor.displayName.slice(0, 60) || 'Thành viên',
      authorAvatarId: actor.avatarId || null,
      authorRole: actor.role,
      content: cleanContent,
      parentCommentId: safeParentId,
      likesCount: 0,
      isHidden: false,
      isPostPublic: isPublicPost,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    tx.update(entryRef, {
      commentsCount: nextCount,
      lastCommentId: commentId,
    });
    return nextCount;
  });

  const parentOwnerId = parentComment?.userId || '';
  if (safeParentId && parentOwnerId && parentOwnerId !== actor.id) {
    await sendNotificationBestEffort({
      recipientId: parentOwnerId,
      actor,
      type: 'reply',
      postId: entryId,
      commentId,
      title: postTitle || 'Bài viết cộng đồng',
      message: cleanContent.slice(0, 200),
    });
  }

  if (postOwnerId && postOwnerId !== actor.id && postOwnerId !== parentOwnerId) {
    await sendNotificationBestEffort({
      recipientId: postOwnerId,
      actor,
      type: 'comment',
      postId: entryId,
      commentId,
      title: postTitle || 'Bài viết cộng đồng',
      message: cleanContent.slice(0, 200),
    });
  }

  const nowIso = new Date().toISOString();
  return {
    comment: {
      id: commentId,
      entryId,
      userId: actor.id,
      parentCommentId: safeParentId,
      content: cleanContent,
      createdAt: nowIso,
      updatedAt: nowIso,
      likesCount: 0,
      likedByMe: false,
      author: {
        id: actor.id,
        displayName: actor.displayName,
        avatarId: actor.avatarId,
      },
    },
    commentsCount,
  };
}

export async function updatePostComment(
  entryId: string,
  commentId: string,
  content: string,
  actor: UserProfile
): Promise<{ content: string; updatedAt: string }> {
  const cleanContent = content.trim().slice(0, 2000);
  if (!cleanContent) {
    throw new Error('Nội dung bình luận không được để trống.');
  }
  await updateDoc(doc(db, 'diaryEntries', entryId, 'comments', commentId), {
    content: cleanContent,
    authorName: actor.displayName.slice(0, 60) || 'Thành viên',
    authorAvatarId: actor.avatarId || null,
    updatedAt: serverTimestamp(),
  });
  return {
    content: cleanContent,
    updatedAt: new Date().toISOString(),
  };
}

export async function deletePostComment(
  entryId: string,
  commentId: string
): Promise<{ commentsCount: number }> {
  const entryRef = doc(db, 'diaryEntries', entryId);
  const commentRef = doc(db, 'diaryEntries', entryId, 'comments', commentId);
  const likesSnap = await getDocs(
    query(collection(db, 'diaryEntries', entryId, 'comments', commentId, 'likes'), limit(450))
  );

  const nextCount = await runTransaction(db, async (tx) => {
    const [entrySnap, commentSnap] = await Promise.all([tx.get(entryRef), tx.get(commentRef)]);
    if (!entrySnap.exists()) {
      throw new Error('Bài viết không còn tồn tại.');
    }
    if (!commentSnap.exists()) {
      const current = entrySnap.data() as Record<string, unknown>;
      return typeof current.commentsCount === 'number' ? current.commentsCount : 0;
    }
    const entryData = entrySnap.data() as Record<string, unknown>;
    const updatedCount = Math.max(
      0,
      (typeof entryData.commentsCount === 'number' ? entryData.commentsCount : 1) - 1
    );

    likesSnap.docs.forEach((l) => tx.delete(l.ref));
    tx.delete(commentRef);
    tx.update(entryRef, {
      commentsCount: updatedCount,
      lastCommentId: commentId,
    });
    return updatedCount;
  });

  return { commentsCount: nextCount };
}

export async function toggleCommentLike(
  entryId: string,
  commentId: string,
  actor: UserProfile
): Promise<{ liked: boolean; likesCount: number }> {
  const commentRef = doc(db, 'diaryEntries', entryId, 'comments', commentId);
  const likeRef = doc(db, 'diaryEntries', entryId, 'comments', commentId, 'likes', actor.id);

  let commentOwnerId = '';
  let commentExcerpt = '';

  const res = await runTransaction(db, async (tx) => {
    const [commentSnap, likeSnap] = await Promise.all([tx.get(commentRef), tx.get(likeRef)]);
    if (!commentSnap.exists()) {
      throw new Error('Bình luận không còn tồn tại.');
    }
    const data = commentSnap.data() as Record<string, unknown>;
    commentOwnerId = String(data.userId || '');
    commentExcerpt = typeof data.content === 'string' ? data.content : '';
    const current = typeof data.likesCount === 'number' ? data.likesCount : 0;

    if (likeSnap.exists()) {
      const next = Math.max(0, current - 1);
      tx.delete(likeRef);
      tx.update(commentRef, { likesCount: next });
      return { liked: false, likesCount: next };
    } else {
      const next = current + 1;
      tx.set(likeRef, {
        userId: actor.id,
        commentId,
        createdAt: serverTimestamp(),
      });
      tx.update(commentRef, { likesCount: next });
      return { liked: true, likesCount: next };
    }
  });

  if (res.liked && commentOwnerId && commentOwnerId !== actor.id) {
    await sendNotificationBestEffort({
      recipientId: commentOwnerId,
      actor,
      type: 'comment_like',
      postId: entryId,
      commentId,
      title: 'Bình luận của bạn',
      message: commentExcerpt.slice(0, 200),
    });
  }

  return res;
}

export async function submitContentReport(params: {
  reporterId: string;
  targetType: 'post' | 'comment';
  targetId: string;
  reason: string;
}): Promise<void> {
  const cleanReason = params.reason.trim().slice(0, 400);
  if (cleanReason.length < 3) {
    throw new Error('Vui lòng nhập lý do báo cáo tối thiểu 3 ký tự.');
  }
  const id = generateFirestoreId();
  await setDoc(doc(db, 'reports', id), {
    id,
    reporterId: params.reporterId,
    targetType: params.targetType,
    targetId: params.targetId,
    reason: cleanReason,
    status: 'open',
    resolvedBy: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

// ==================== PUBLIC PROFILES & FOLLOW ====================

export async function fetchPublicProfile(
  targetUserId: string,
  viewerId?: string | null,
  maxPosts = 60
): Promise<PublicProfileData> {
  const profileSnap = await getDoc(doc(db, 'publicProfiles', targetUserId));
  if (!profileSnap.exists()) {
    throw new Error('Không tìm thấy trang cá nhân này.');
  }
  const pData = profileSnap.data() as Record<string, unknown>;
  const safeLimit = Math.max(1, Math.min(120, maxPosts));

  const [postsSnap, friendsPostsSnap, followersCountSnap, followingCountSnap, followEdgeSnap] = await Promise.all([
    runIndexedQueryWithFallback(
      query(
        collection(db, 'diaryEntries'),
        where('userId', '==', targetUserId),
        where('visibility', '==', 'public'),
        where('hiddenByAdmin', '==', false),
        orderBy('entryDate', 'desc'),
        orderBy('createdAt', 'desc'),
        limit(safeLimit)
      ),
      query(
        collection(db, 'diaryEntries'),
        where('userId', '==', targetUserId),
        where('visibility', '==', 'public'),
        where('hiddenByAdmin', '==', false),
        limit(safeLimit)
      )
    ),
    viewerId && viewerId !== targetUserId
      ? runIndexedQueryWithFallback(
          query(
            collection(db, 'diaryEntries'),
            where('userId', '==', targetUserId),
            where('visibility', '==', 'friends'),
            where('hiddenByAdmin', '==', false),
            where('allowedViewerIds', 'array-contains', viewerId),
            orderBy('entryDate', 'desc'),
            limit(30)
          ),
          query(
            collection(db, 'diaryEntries'),
            where('userId', '==', targetUserId),
            where('visibility', '==', 'friends'),
            where('allowedViewerIds', 'array-contains', viewerId),
            limit(30)
          )
        ).catch(() => null)
      : Promise.resolve(null),
    getCountFromServer(collection(db, 'publicProfiles', targetUserId, 'followers')),
    getCountFromServer(collection(db, 'publicProfiles', targetUserId, 'following')),
    viewerId && viewerId !== targetUserId
      ? getDoc(doc(db, 'publicProfiles', targetUserId, 'followers', viewerId))
      : Promise.resolve(null),
  ]);

  const rawMap = new Map<string, Record<string, unknown>>();
  postsSnap.docs.forEach((d) => {
    rawMap.set(d.id, d.data() as Record<string, unknown>);
  });
  friendsPostsSnap?.docs.forEach((d) => {
    const data = d.data() as Record<string, unknown>;
    if (data.hiddenByAdmin !== true) {
      rawMap.set(d.id, data);
    }
  });

  const sortedRawDocs = Array.from(rawMap.entries())
    .map(([id, data]) => ({ id, data, entry: mapDiaryDoc(id, data) }))
    .filter((item) => !isLikelyTestNoiseEntry(item.entry))
    .sort((a, b) => {
      if (b.entry.entryDate !== a.entry.entryDate) {
        return b.entry.entryDate.localeCompare(a.entry.entryDate);
      }
      return b.entry.createdAt.localeCompare(a.entry.createdAt);
    })
    .slice(0, safeLimit);

  const posts = await hydrateCommunityPosts(
    sortedRawDocs.map((item) => ({ id: item.id, data: item.data })),
    viewerId
  );

  return {
    id: targetUserId,
    displayName: typeof pData.displayName === 'string' ? pData.displayName : 'Thành viên',
    avatarId: typeof pData.avatarId === 'string' ? pData.avatarId : null,
    bio: typeof pData.bio === 'string' ? pData.bio : '',
    joinedAt: toIsoString(pData.createdAt),
    publicPostCount: posts.length,
    followersCount: followersCountSnap.data().count,
    followingCount: followingCountSnap.data().count,
    isFollowing: Boolean(followEdgeSnap && followEdgeSnap.exists()),
    posts,
  };
}

export async function toggleFollowUser(
  targetUserId: string,
  actor: UserProfile
): Promise<{ isFollowing: boolean; followersCount: number }> {
  if (targetUserId === actor.id) {
    throw new Error('Bạn không thể tự theo dõi chính mình.');
  }
  const followerRef = doc(db, 'publicProfiles', targetUserId, 'followers', actor.id);
  const followingRef = doc(db, 'publicProfiles', actor.id, 'following', targetUserId);
  const existing = await getDoc(followerRef);

  const batch = writeBatch(db);
  let nextFollowing = false;
  if (existing.exists()) {
    batch.delete(followerRef);
    batch.delete(followingRef);
    nextFollowing = false;
  } else {
    batch.set(followerRef, {
      followerId: actor.id,
      targetUserId,
      createdAt: serverTimestamp(),
    });
    batch.set(followingRef, {
      followerId: actor.id,
      targetUserId,
      createdAt: serverTimestamp(),
    });
    nextFollowing = true;
  }
  await batch.commit();

  const countSnap = await getCountFromServer(
    collection(db, 'publicProfiles', targetUserId, 'followers')
  );
  if (nextFollowing) {
    await sendNotificationBestEffort({
      recipientId: targetUserId,
      actor,
      type: 'follow',
      postId: null,
      commentId: null,
      title: 'Người theo dõi mới',
      message: 'đã bắt đầu theo dõi trang cá nhân của bạn.',
    });
  }

  return {
    isFollowing: nextFollowing,
    followersCount: countSnap.data().count,
  };
}

export async function fetchPublicProfilesDirectory(
  excludeUserId?: string | null,
  maxCount = 40
): Promise<PublicMemberSummary[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'publicProfiles'),
        where('status', '==', 'active'),
        limit(maxCount)
      )
    );
    return snap.docs
      .filter((d) => !excludeUserId || d.id !== excludeUserId)
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          displayName: typeof data.displayName === 'string' ? data.displayName : 'Thành viên',
          avatarId: typeof data.avatarId === 'string' ? data.avatarId : null,
          bio: typeof data.bio === 'string' ? data.bio : '',
          role: data.role === 'admin' ? 'admin' : 'member',
          joinedAt: toIsoString(data.createdAt),
        } satisfies PublicMemberSummary;
      })
      .sort((a, b) => b.joinedAt.localeCompare(a.joinedAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'publicProfiles');
  }
}

export async function fetchProfileConnections(
  targetUserId: string,
  kind: 'followers' | 'following'
): Promise<PublicMemberSummary[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'publicProfiles', targetUserId, kind), limit(100))
    );
    const peerIds = Array.from(
      new Set(
        snap.docs
          .map((d) => {
            const data = d.data() as Record<string, unknown>;
            if (kind === 'followers') {
              return typeof data.followerId === 'string' ? data.followerId : d.id;
            }
            return typeof data.targetUserId === 'string' ? data.targetUserId : d.id;
          })
          .filter((id) => Boolean(id))
      )
    );
    if (peerIds.length === 0) return [];

    const profileSnaps = await Promise.all(
      peerIds.map((uid) => getDoc(doc(db, 'publicProfiles', uid)).catch(() => null))
    );

    return profileSnaps
      .filter((s): s is NonNullable<typeof s> => Boolean(s && s.exists()))
      .map((s) => {
        const data = s.data() as Record<string, unknown>;
        return {
          id: s.id,
          displayName: typeof data.displayName === 'string' ? data.displayName : 'Thành viên',
          avatarId: typeof data.avatarId === 'string' ? data.avatarId : null,
          bio: typeof data.bio === 'string' ? data.bio : '',
          role: data.role === 'admin' ? 'admin' : 'member',
          joinedAt: toIsoString(data.createdAt),
        } satisfies PublicMemberSummary;
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'vi'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `publicProfiles/${targetUserId}/${kind}`);
  }
}

// ==================== REAL-TIME DIRECT MESSAGING ====================

export function getConversationId(uid1: string, uid2: string): string {
  return uid1 < uid2 ? `${uid1}__${uid2}` : `${uid2}__${uid1}`;
}

function mapConversationDoc(id: string, data: Record<string, unknown>): DirectConversation {
  const pA = typeof data.participantA === 'string' ? data.participantA : '';
  const pB = typeof data.participantB === 'string' ? data.participantB : '';
  return {
    id,
    participantIds: [pA, pB],
    participantA: pA,
    participantB: pB,
    participantAName:
      typeof data.participantAName === 'string' ? data.participantAName : 'Thành viên',
    participantAAvatarId:
      typeof data.participantAAvatarId === 'string' ? data.participantAAvatarId : null,
    participantBName:
      typeof data.participantBName === 'string' ? data.participantBName : 'Thành viên',
    participantBAvatarId:
      typeof data.participantBAvatarId === 'string' ? data.participantBAvatarId : null,
    lastMessageText: typeof data.lastMessageText === 'string' ? data.lastMessageText : '',
    lastMessageSenderId:
      typeof data.lastMessageSenderId === 'string' ? data.lastMessageSenderId : null,
    lastMessageAt: toIsoString(data.lastMessageAt),
    unreadA: typeof data.unreadA === 'number' ? data.unreadA : 0,
    unreadB: typeof data.unreadB === 'number' ? data.unreadB : 0,
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

function mapDirectMessageDoc(id: string, data: Record<string, unknown>): DirectMessage {
  return {
    id,
    conversationId: typeof data.conversationId === 'string' ? data.conversationId : '',
    senderId: typeof data.senderId === 'string' ? data.senderId : '',
    recipientId: typeof data.recipientId === 'string' ? data.recipientId : '',
    text: typeof data.text === 'string' ? data.text : '',
    replyToId: typeof data.replyToId === 'string' ? data.replyToId : null,
    replyToPreview: typeof data.replyToPreview === 'string' ? data.replyToPreview : null,
    isRecalled: Boolean(data.isRecalled),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

export function subscribeUserConversations(
  uid: string,
  onData: (conversations: DirectConversation[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'conversations'),
    where('participantIds', 'array-contains', uid),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapConversationDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'conversations');
      } catch (wrapped) {
        onError?.(wrapped);
      }
    }
  );
}

export function subscribeConversationDoc(
  conversationId: string,
  onData: (conversation: DirectConversation | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'conversations', conversationId),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(mapConversationDoc(snap.id, snap.data() as Record<string, unknown>));
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, `conversations/${conversationId}`);
      } catch (wrapped) {
        onError?.(wrapped);
      }
    }
  );
}

export function subscribeConversationMessages(
  conversationId: string,
  onData: (messages: DirectMessage[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(collection(db, 'conversations', conversationId, 'messages'), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapDirectMessageDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => {
          const cmp = a.createdAt.localeCompare(b.createdAt);
          return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
        });
      onData(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, `conversations/${conversationId}/messages`);
      } catch (wrapped) {
        onError?.(wrapped);
      }
    }
  );
}

export async function sendDirectMessage(params: {
  sender: UserProfile;
  recipient: { id: string; displayName: string; avatarId: string | null };
  text: string;
  replyTo?: { id: string; text: string } | null;
}): Promise<string> {
  const { sender, recipient, text, replyTo } = params;
  if (!sender?.id) {
    throw new Error('Bạn cần đăng nhập để gửi tin nhắn.');
  }
  if (!recipient?.id || sender.id === recipient.id) {
    throw new Error('Bạn không thể tự nhắn tin cho chính mình.');
  }
  const cleanText = text.trim().slice(0, 2000);
  if (!cleanText) {
    throw new Error('Vui lòng nhập nội dung tin nhắn.');
  }

  const senderIsA = sender.id < recipient.id;
  const participantA = senderIsA ? sender.id : recipient.id;
  const participantB = senderIsA ? recipient.id : sender.id;
  const convId = `${participantA}__${participantB}`;
  const msgId = generateFirestoreId();

  const participantAName = sanitizeDisplayName(
    senderIsA ? sender.displayName : recipient.displayName
  );
  const participantAAvatarId = senderIsA ? sender.avatarId : recipient.avatarId;
  const participantBName = sanitizeDisplayName(
    senderIsA ? recipient.displayName : sender.displayName
  );
  const participantBAvatarId = senderIsA ? recipient.avatarId : sender.avatarId;

  const preview = cleanText.replace(/\s+/g, ' ').trim().slice(0, 300) || cleanText.slice(0, 300);
  const replyToPreview = replyTo?.text
    ? replyTo.text.replace(/\s+/g, ' ').trim().slice(0, 160)
    : null;

  const convRef = doc(db, 'conversations', convId);
  const msgRef = doc(db, 'conversations', convId, 'messages', msgId);

  try {
    await runTransaction(db, async (tx) => {
      const convSnap = await tx.get(convRef);
      if (!convSnap.exists()) {
        tx.set(convRef, {
          id: convId,
          participantIds: [participantA, participantB],
          participantA,
          participantB,
          participantAName,
          participantAAvatarId: participantAAvatarId ?? null,
          participantBName,
          participantBAvatarId: participantBAvatarId ?? null,
          lastMessageText: preview,
          lastMessageSenderId: sender.id,
          lastMessageAt: serverTimestamp(),
          unreadA: senderIsA ? 0 : 1,
          unreadB: senderIsA ? 1 : 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const existing = convSnap.data() as Record<string, unknown>;
        const prevUnreadA = typeof existing.unreadA === 'number' ? existing.unreadA : 0;
        const prevUnreadB = typeof existing.unreadB === 'number' ? existing.unreadB : 0;
        tx.update(convRef, {
          participantAName,
          participantAAvatarId: participantAAvatarId ?? null,
          participantBName,
          participantBAvatarId: participantBAvatarId ?? null,
          lastMessageText: preview,
          lastMessageSenderId: sender.id,
          lastMessageAt: serverTimestamp(),
          unreadA: senderIsA ? 0 : prevUnreadA + 1,
          unreadB: senderIsA ? prevUnreadB + 1 : 0,
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(msgRef, {
        id: msgId,
        conversationId: convId,
        senderId: sender.id,
        recipientId: recipient.id,
        text: cleanText,
        replyToId: replyTo?.id ?? null,
        replyToPreview,
        isRecalled: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    return convId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `conversations/${convId}/messages/${msgId}`);
  }
}

export async function markConversationRead(
  conversationId: string,
  myUid: string
): Promise<void> {
  const convRef = doc(db, 'conversations', conversationId);
  try {
    const snap = await getDoc(convRef);
    if (!snap.exists()) return;
    const data = snap.data() as Record<string, unknown>;
    if (data.participantA === myUid && Number(data.unreadA || 0) > 0) {
      await updateDoc(convRef, { unreadA: 0, updatedAt: serverTimestamp() });
    } else if (data.participantB === myUid && Number(data.unreadB || 0) > 0) {
      await updateDoc(convRef, { unreadB: 0, updatedAt: serverTimestamp() });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${conversationId}`);
  }
}

export async function recallDirectMessage(params: {
  conversationId: string;
  messageId: string;
  myUid: string;
  isLatestMessage: boolean;
}): Promise<void> {
  const { conversationId, messageId, myUid, isLatestMessage } = params;
  const convRef = doc(db, 'conversations', conversationId);
  const msgRef = doc(db, 'conversations', conversationId, 'messages', messageId);
  try {
    await runTransaction(db, async (tx) => {
      const [convSnap, msgSnap] = await Promise.all([tx.get(convRef), tx.get(msgRef)]);
      if (!msgSnap.exists()) {
        throw new Error('Không tìm thấy tin nhắn cần thu hồi.');
      }
      const msgData = msgSnap.data() as Record<string, unknown>;
      if (msgData.senderId !== myUid) {
        throw new Error('Bạn chỉ có thể thu hồi tin nhắn do chính mình gửi.');
      }
      if (msgData.isRecalled === true) return;

      tx.update(msgRef, {
        text: 'Tin nhắn đã được thu hồi',
        isRecalled: true,
        updatedAt: serverTimestamp(),
      });

      if (
        isLatestMessage &&
        convSnap.exists() &&
        convSnap.data()?.lastMessageSenderId === myUid
      ) {
        tx.update(convRef, {
          lastMessageText: 'Tin nhắn đã được thu hồi',
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `conversations/${conversationId}/messages/${messageId}`
    );
  }
}

// ==================== REAL-TIME USER PRESENCE ====================

export const PRESENCE_HEARTBEAT_MS = 75_000;
export const PRESENCE_ONLINE_WINDOW_MS = 160_000;

let lastPresenceWrite: { uid: string; isOnline: boolean; atMs: number } | null = null;

export function isUserPresenceOnline(
  presence: UserPresence | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!presence || !presence.isOnline) return false;
  const ts = Date.parse(presence.lastSeenAt);
  if (!Number.isFinite(ts)) return false;
  return nowMs - ts <= PRESENCE_ONLINE_WINDOW_MS;
}

export async function setUserPresence(
  uid: string,
  isOnline: boolean,
  options?: { force?: boolean }
): Promise<void> {
  if (!uid || !auth.currentUser || auth.currentUser.uid !== uid) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const now = Date.now();
  if (
    !options?.force &&
    lastPresenceWrite &&
    lastPresenceWrite.uid === uid &&
    lastPresenceWrite.isOnline === isOnline &&
    now - lastPresenceWrite.atMs < 20_000
  ) {
    return;
  }
  lastPresenceWrite = { uid, isOnline, atMs: now };
  try {
    await setDoc(doc(db, 'userPresence', uid), {
      uid,
      isOnline,
      lastSeenAt: serverTimestamp(),
    });
  } catch {
    // Presence updates run in background/unload and may race with offline/signOut state
  }
}

export function subscribeUserPresence(
  targetUserId: string,
  onData: (presence: UserPresence | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (!targetUserId) {
    onData(null);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'userPresence', targetUserId),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data() as Record<string, unknown>;
      onData({
        uid: typeof data.uid === 'string' ? data.uid : targetUserId,
        isOnline: Boolean(data.isOnline),
        lastSeenAt: toIsoString(data.lastSeenAt),
      });
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, `userPresence/${targetUserId}`);
      } catch (wrapped) {
        onError?.(wrapped);
      }
    }
  );
}

// ==================== PERSONAL DIARY & DRAFTS ====================

export async function fetchMyDiaryEntries(
  uid: string,
  filters?: {
    q?: string;
    mood?: string;
    tag?: string;
    favorite?: boolean;
    visibility?: string;
    maxCount?: number;
  }
): Promise<DiaryEntry[]> {
  const hasFilters = Boolean(
    filters?.favorite ||
      filters?.visibility ||
      filters?.mood ||
      filters?.tag?.trim() ||
      filters?.q?.trim()
  );
  const safeCap = Math.max(1, Math.min(500, filters?.maxCount ?? (hasFilters ? 500 : 250)));

  const snap = await runIndexedQueryWithFallback(
    query(
      collection(db, 'diaryEntries'),
      where('userId', '==', uid),
      orderBy('entryDate', 'desc'),
      orderBy('createdAt', 'desc'),
      limit(safeCap)
    ),
    query(collection(db, 'diaryEntries'), where('userId', '==', uid), limit(safeCap))
  );

  let entries = snap.docs
    .map((d) => mapDiaryDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => {
      if (b.entryDate !== a.entryDate) return b.entryDate.localeCompare(a.entryDate);
      return b.createdAt.localeCompare(a.createdAt);
    });

  if (filters?.favorite) {
    entries = entries.filter((e) => e.isFavorite);
  }
  if (filters?.visibility) {
    entries = entries.filter((e) => e.visibility === filters.visibility);
  }
  if (filters?.mood) {
    entries = entries.filter((e) => e.moods.includes(filters.mood as MoodId));
  }
  if (filters?.tag && filters.tag.trim()) {
    const t = filters.tag.trim().toLowerCase();
    entries = entries.filter((e) => e.tags.some((item) => item.toLowerCase().includes(t)));
  }
  if (filters?.q && filters.q.trim()) {
    const qLower = filters.q.trim().toLowerCase();
    entries = entries.filter(
      (e) =>
        e.title.toLowerCase().includes(qLower) ||
        e.content.toLowerCase().includes(qLower) ||
        e.tags.some((item) => item.toLowerCase().includes(qLower))
    );
  }
  return entries;
}

export async function fetchMyDiaryEntry(entryId: string): Promise<DiaryEntry> {
  const snap = await getDoc(doc(db, 'diaryEntries', entryId));
  if (!snap.exists()) {
    throw new Error('Không tìm thấy bài viết nhật ký.');
  }
  return mapDiaryDoc(snap.id, snap.data() as Record<string, unknown>);
}

export function extractOnThisDayEntries(entries: DiaryEntry[]): DiaryEntry[] {
  const today = getLocalTodayIso();
  const monthDay = today.slice(5); // MM-DD
  return entries.filter((e) => e.entryDate !== today && e.entryDate.slice(5) === monthDay);
}

export async function fetchOnThisDayEntries(uid: string): Promise<DiaryEntry[]> {
  const entries = await fetchMyDiaryEntries(uid);
  return extractOnThisDayEntries(entries);
}

export async function saveDiaryEntry(
  user: UserProfile,
  input: {
    id?: string | null;
    title: string;
    content: string;
    entryDate: string;
    moods: MoodId[];
    tags: string[];
    images: MediaAttachment[];
    voiceRecordingId?: string | null;
    visibility: PostVisibility;
    allowedViewerIds?: string[];
    isFavorite?: boolean;
  }
): Promise<DiaryEntry> {
  const title = (input.title || '').trim().slice(0, 200);
  const content = (input.content || '').slice(0, 50000);
  if (!title && !content.trim()) {
    throw new Error('Vui lòng viết tiêu đề hoặc nội dung trước khi lưu.');
  }
  const entryDate = /^\d{4}-\d{2}-\d{2}$/.test(input.entryDate || '')
    ? input.entryDate
    : getLocalTodayIso();
  const moods = sanitizeMoods(input.moods);
  const tags = sanitizeTags(input.tags);
  const images = sanitizeImages(input.images);
  const visibility = sanitizePostVisibility(input.visibility);
  const isPrivate = visibility !== 'public';
  const wordCount = countWords(content);

  let allowedViewerIds: string[] | null = null;
  if (visibility === 'friends') {
    const rawFriends = Array.isArray(input.allowedViewerIds)
      ? input.allowedViewerIds
      : await fetchMyCloseFriendIds(user.id);
    allowedViewerIds = Array.from(
      new Set([user.id, ...rawFriends.filter((id) => typeof id === 'string' && id.trim().length > 0)])
    ).slice(0, 51);
  }

  const imageVisibility = visibility === 'public' ? 'public' : 'private';

  if (input.id) {
    const ref = doc(db, 'diaryEntries', input.id);
    await updateDoc(ref, {
      title,
      content,
      entryDate,
      moods,
      tags,
      images,
      visibility,
      isPrivate,
      allowedViewerIds,
      isFavorite: Boolean(input.isFavorite),
      wordCount,
      authorName: user.displayName.slice(0, 60) || 'Thành viên',
      authorAvatarId: user.avatarId || null,
      updatedAt: serverTimestamp(),
    });
    await syncDiaryImagesVisibility(
      images.map((i) => i.id),
      imageVisibility,
      allowedViewerIds
    );
    const fresh = await getDoc(ref);
    return mapDiaryDoc(fresh.id, fresh.data() as Record<string, unknown>);
  }

  const newId = generateFirestoreId();
  const ref = doc(db, 'diaryEntries', newId);
  await setDoc(ref, {
    id: newId,
    userId: user.id,
    authorName: user.displayName.slice(0, 60) || 'Thành viên',
    authorAvatarId: user.avatarId || null,
    title,
    content,
    entryDate,
    moods,
    tags,
    images,
    voiceRecordingId: input.voiceRecordingId || null,
    visibility,
    isPrivate,
    allowedViewerIds,
    isFavorite: Boolean(input.isFavorite),
    isFeatured: false,
    hiddenByAdmin: false,
    wordCount,
    likesCount: 0,
    commentsCount: 0,
    lastCommentId: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await syncDiaryImagesVisibility(
    images.map((i) => i.id),
    imageVisibility,
    allowedViewerIds
  );
  const fresh = await getDoc(ref);
  return mapDiaryDoc(fresh.id, fresh.data() as Record<string, unknown>);
}

export async function toggleDiaryFavorite(entryId: string, nextValue: boolean): Promise<DiaryEntry> {
  const ref = doc(db, 'diaryEntries', entryId);
  await updateDoc(ref, {
    isFavorite: nextValue,
    updatedAt: serverTimestamp(),
  });
  const fresh = await getDoc(ref);
  return mapDiaryDoc(fresh.id, fresh.data() as Record<string, unknown>);
}

export async function deleteDiaryEntry(entryId: string, actorId?: string): Promise<void> {
  const entryRef = doc(db, 'diaryEntries', entryId);
  const entrySnap = await getDoc(entryRef);
  if (!entrySnap.exists()) return;
  const entryData = entrySnap.data() as Record<string, unknown>;
  const images = sanitizeImages(entryData.images as MediaAttachment[]);
  const isShared = entryData.visibility === 'public' || entryData.visibility === 'friends';

  const ops: BatchOp[] = [];

  if (isShared) {
    const commentsQuery =
      entryData.visibility === 'public'
        ? query(collection(db, 'diaryEntries', entryId, 'comments'), where('isPostPublic', '==', true), limit(250))
        : query(collection(db, 'diaryEntries', entryId, 'comments'), limit(250));
    const [likesRes, reactionsRes, commentsRes] = await Promise.allSettled([
      getDocs(query(collection(db, 'diaryEntries', entryId, 'likes'), limit(250))),
      getDocs(query(collection(db, 'diaryEntries', entryId, 'reactions'), limit(250))),
      getDocs(commentsQuery),
    ]);

    const likesDocs = likesRes.status === 'fulfilled' ? likesRes.value.docs : [];
    const reactionsDocs = reactionsRes.status === 'fulfilled' ? reactionsRes.value.docs : [];
    const commentsDocs = commentsRes.status === 'fulfilled' ? commentsRes.value.docs : [];

    const commentLikesSnaps = await Promise.allSettled(
      commentsDocs.map((c) => getDocs(query(collection(c.ref, 'likes'), limit(200))))
    );

    commentLikesSnaps.forEach((res) => {
      if (res.status === 'fulfilled') {
        res.value.docs.forEach((l) => ops.push({ type: 'delete', ref: l.ref }));
      }
    });
    commentsDocs.forEach((c) => ops.push({ type: 'delete', ref: c.ref }));
    likesDocs.forEach((l) => ops.push({ type: 'delete', ref: l.ref }));
    reactionsDocs.forEach((r) => ops.push({ type: 'delete', ref: r.ref }));
  }

  ops.push({ type: 'delete', ref: entryRef });
  await commitBatchOperations(ops);

  const cleanupOps: BatchOp[] = [];
  if (actorId) {
    cleanupOps.push({ type: 'delete', ref: doc(db, 'users', actorId, 'bookmarks', entryId) });
  }
  images.forEach((img) => {
    cleanupOps.push({ type: 'delete', ref: doc(db, 'media', img.id) });
  });
  await commitBatchOperations(cleanupOps).catch(async () => {
    await Promise.all(cleanupOps.map((op) => deleteDoc(op.ref).catch(() => {})));
  });
}

export async function fetchCurrentDraft(uid: string): Promise<DiaryDraft | null> {
  const snap = await getDoc(doc(db, 'diaryDrafts', uid));
  if (!snap.exists()) return null;
  const d = snap.data() as Record<string, unknown>;
  const visibility = sanitizePostVisibility(d.visibility);
  return {
    editingEntryId: typeof d.editingEntryId === 'string' ? d.editingEntryId : null,
    title: typeof d.title === 'string' ? d.title : '',
    content: typeof d.content === 'string' ? d.content : '',
    entryDate: typeof d.entryDate === 'string' ? d.entryDate : getLocalTodayIso(),
    moods: sanitizeMoods(d.moods as MoodId[]),
    tags: sanitizeTags(d.tags as string[]),
    images: sanitizeImages(d.images as MediaAttachment[]),
    visibility,
    isPrivate: visibility !== 'public',
    updatedAt: toIsoString(d.updatedAt),
  };
}

export async function saveCurrentDraft(
  uid: string,
  draft: Omit<DiaryDraft, 'updatedAt'>
): Promise<DiaryDraft> {
  const entryDate = /^\d{4}-\d{2}-\d{2}$/.test(draft.entryDate || '')
    ? draft.entryDate
    : getLocalTodayIso();
  const visibility = sanitizePostVisibility(draft.visibility);
  const payload = {
    userId: uid,
    editingEntryId: draft.editingEntryId || null,
    title: (draft.title || '').slice(0, 200),
    content: (draft.content || '').slice(0, 50000),
    entryDate,
    moods: sanitizeMoods(draft.moods),
    tags: sanitizeTags(draft.tags),
    images: sanitizeImages(draft.images),
    visibility,
    isPrivate: visibility !== 'public',
    updatedAt: serverTimestamp(),
  };
  await setDoc(doc(db, 'diaryDrafts', uid), payload);
  return {
    ...draft,
    entryDate,
    moods: payload.moods,
    tags: payload.tags,
    images: payload.images,
    visibility,
    isPrivate: payload.isPrivate,
    updatedAt: new Date().toISOString(),
  };
}

export async function deleteCurrentDraft(uid: string): Promise<void> {
  await deleteDoc(doc(db, 'diaryDrafts', uid)).catch(() => {});
}

// ==================== VOICE DIARY RECORDINGS ====================

export async function fetchMyVoiceRecordings(uid: string): Promise<VoiceRecording[]> {
  const snap = await getDocs(
    query(collection(db, 'voiceRecordings'), where('userId', '==', uid), limit(250))
  );
  return snap.docs
    .map((d) => mapVoiceDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => {
      if (b.recordedDate !== a.recordedDate) return b.recordedDate.localeCompare(a.recordedDate);
      return b.createdAt.localeCompare(a.createdAt);
    });
}

export async function createVoiceRecording(
  user: UserProfile,
  params: {
    audioBlob: Blob;
    title: string;
    transcript: string;
    durationSeconds: number;
    moods: MoodId[];
    recordedDate: string;
    saveAsDiary?: boolean;
    diaryTitle?: string;
    visibility?: PostVisibility;
  }
): Promise<{ voice: VoiceRecording; diaryEntry: DiaryEntry | null }> {
  const voiceId = generateFirestoreId();
  const title = (params.title || '').trim().slice(0, 180) || 'Nhật ký giọng nói';
  const transcript = (params.transcript || '').trim().slice(0, 30000);
  const recordedDate = /^\d{4}-\d{2}-\d{2}$/.test(params.recordedDate || '')
    ? params.recordedDate
    : getLocalTodayIso();
  const moods = sanitizeMoods(params.moods);
  const durationSeconds = Math.max(0, Math.min(7200, Math.round(params.durationSeconds || 0)));
  const mimeType = (params.audioBlob.type || 'audio/webm').split(';')[0].trim().slice(0, 64) || 'audio/webm';

  await writeChunkedAudioDocument({
    collectionName: 'voiceRecordings',
    docId: voiceId,
    blob: params.audioBlob,
    parentPayload: {
      id: voiceId,
      userId: user.id,
      title,
      transcript,
      mimeType,
      durationSeconds,
      moods,
      recordedDate,
      diaryEntryId: null,
      createdAt: serverTimestamp(),
    },
  });

  let diaryEntry: DiaryEntry | null = null;
  if (params.saveAsDiary) {
    const contentText = transcript || `Bản ghi giọng nói (${title})`;
    diaryEntry = await saveDiaryEntry(user, {
      title: (params.diaryTitle || title).trim().slice(0, 200) || title,
      content: contentText,
      entryDate: recordedDate,
      moods,
      tags: ['Giọng nói'],
      images: [],
      voiceRecordingId: voiceId,
      visibility: params.visibility || 'private',
    });
    await updateDoc(doc(db, 'voiceRecordings', voiceId), {
      diaryEntryId: diaryEntry.id,
    });
  }

  const fresh = await getDoc(doc(db, 'voiceRecordings', voiceId));
  return {
    voice: mapVoiceDoc(fresh.id, fresh.data() as Record<string, unknown>),
    diaryEntry,
  };
}

export async function updateVoiceRecording(
  voiceId: string,
  patch: { title?: string; transcript?: string; diaryEntryId?: string | null }
): Promise<VoiceRecording> {
  const updatePayload: Record<string, unknown> = {};
  if (typeof patch.title === 'string') {
    const clean = patch.title.trim().slice(0, 180);
    if (!clean) throw new Error('Tiêu đề ghi âm không được để trống.');
    updatePayload.title = clean;
  }
  if (typeof patch.transcript === 'string') {
    updatePayload.transcript = patch.transcript.slice(0, 30000);
  }
  if ('diaryEntryId' in patch) {
    updatePayload.diaryEntryId = patch.diaryEntryId ?? null;
  }
  await updateDoc(doc(db, 'voiceRecordings', voiceId), updatePayload);
  const fresh = await getDoc(doc(db, 'voiceRecordings', voiceId));
  return mapVoiceDoc(fresh.id, fresh.data() as Record<string, unknown>);
}

export async function deleteVoiceRecording(voice: VoiceRecording): Promise<void> {
  await deleteChunkedAudioDocument('voiceRecordings', voice.id, {
    knownChunkCount: voice.chunkCount,
  });
}

// ==================== DASHBOARD ANALYTICS ====================

export interface DashboardOverviewData {
  range: 'day' | 'week' | 'month' | 'year';
  month: string;
  summary: {
    totalEntries: number;
    totalAllEntries: number;
    moodLoggedDays: number;
    voiceCount: number;
    streakDays: number;
    totalWords: number;
  };
  moodDistribution: {
    id: MoodId;
    label: string;
    emoji: string;
    dotColor: string;
    count: number;
  }[];
  trend7Days: {
    date: string;
    label: string;
    avgValence: number | null;
    primaryMood: MoodId | null;
    entryCount: number;
  }[];
  trend30Days: {
    date: string;
    label: string;
    avgValence: number | null;
    primaryMood: MoodId | null;
    entryCount: number;
  }[];
  calendarDays: Record<
    string,
    {
      date: string;
      moods: MoodId[];
      entries: DiaryEntry[];
      voices: VoiceRecording[];
    }
  >;
  unloggedDaysInMonth: string[];
  habits: {
    timeBuckets: { id: string; label: string; count: number }[];
    monthlyCounts: { month: string; label: string; count: number }[];
  };
}

export async function computeDashboardOverview(
  uid: string,
  range: 'day' | 'week' | 'month' | 'year',
  monthParamInput?: string
): Promise<DashboardOverviewData> {
  const todayStr = getLocalTodayIso();
  const monthParam =
    monthParamInput && /^\d{4}-\d{2}$/.test(monthParamInput)
      ? monthParamInput
      : todayStr.slice(0, 7);

  const [allEntries, allVoices] = await Promise.all([
    fetchMyDiaryEntries(uid),
    fetchMyVoiceRecordings(uid),
  ]);

  const todayDate = new Date(`${todayStr}T00:00:00`);
  const isInRange = (dateStr: string): boolean => {
    if (range === 'day') return dateStr === todayStr;
    const d = new Date(`${dateStr}T00:00:00`);
    const diffDays = Math.floor((todayDate.getTime() - d.getTime()) / (1000 * 60 * 60 * 24));
    if (range === 'week') return diffDays >= 0 && diffDays < 7;
    if (range === 'month') return diffDays >= 0 && diffDays < 30;
    if (range === 'year') return dateStr.slice(0, 4) === todayStr.slice(0, 4);
    return true;
  };

  const filteredEntries = allEntries.filter((e) => isInRange(e.entryDate));
  const filteredVoices = allVoices.filter((v) => isInRange(v.recordedDate));

  const loggedDatesAll = new Set<string>();
  for (const e of allEntries) {
    if (e.moods.length > 0 || e.content.trim().length > 0) loggedDatesAll.add(e.entryDate);
  }
  for (const v of allVoices) {
    if (v.moods.length > 0) loggedDatesAll.add(v.recordedDate);
  }

  const filteredMoodDays = new Set<string>();
  for (const e of filteredEntries) {
    if (e.moods.length > 0) filteredMoodDays.add(e.entryDate);
  }
  for (const v of filteredVoices) {
    if (v.moods.length > 0) filteredMoodDays.add(v.recordedDate);
  }

  const fmt = (dt: Date) =>
    `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  let streak = 0;
  const cursor = new Date(todayDate);
  if (!loggedDatesAll.has(fmt(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (loggedDatesAll.has(fmt(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  const totalWords = filteredEntries.reduce((sum, e) => sum + e.wordCount, 0);

  const moodCounts: Record<string, number> = {};
  for (const m of MOOD_LIST) moodCounts[m.id] = 0;
  for (const e of filteredEntries) {
    for (const m of e.moods) moodCounts[m] = (moodCounts[m] || 0) + 1;
  }
  for (const v of filteredVoices) {
    for (const m of v.moods) moodCounts[m] = (moodCounts[m] || 0) + 1;
  }

  const buildSeries = (days: number) => {
    const series: {
      date: string;
      label: string;
      avgValence: number | null;
      primaryMood: MoodId | null;
      entryCount: number;
    }[] = [];
    for (let i = days - 1; i >= 0; i -= 1) {
      const dt = new Date(todayDate);
      dt.setDate(dt.getDate() - i);
      const dateStr = fmt(dt);
      const dayEntries = allEntries.filter((e) => e.entryDate === dateStr);
      const dayVoices = allVoices.filter((v) => v.recordedDate === dateStr);
      const moodsForDay: MoodId[] = [];
      for (const e of dayEntries) moodsForDay.push(...e.moods);
      for (const v of dayVoices) moodsForDay.push(...v.moods);

      let avgValence: number | null = null;
      let primaryMood: MoodId | null = null;
      if (moodsForDay.length > 0) {
        const sum = moodsForDay.reduce((s, m) => s + (MOOD_MAP[m]?.valence ?? 3), 0);
        avgValence = Number((sum / moodsForDay.length).toFixed(2));
        primaryMood = moodsForDay[0];
      }
      series.push({
        date: dateStr,
        label: `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`,
        avgValence,
        primaryMood,
        entryCount: dayEntries.length,
      });
    }
    return series;
  };

  const [selYearStr, selMonthStr] = monthParam.split('-');
  const selYear = Number(selYearStr);
  const selMonth = Number(selMonthStr);
  const daysInMonth = new Date(selYear, selMonth, 0).getDate();
  const calendarDays: DashboardOverviewData['calendarDays'] = {};
  const unloggedDaysInMonth: string[] = [];

  for (let d = 1; d <= daysInMonth; d += 1) {
    const dateStr = `${monthParam}-${String(d).padStart(2, '0')}`;
    const dayEntries = allEntries.filter((e) => e.entryDate === dateStr);
    const dayVoices = allVoices.filter((v) => v.recordedDate === dateStr);
    const moodsForDay: MoodId[] = [];
    for (const e of dayEntries) moodsForDay.push(...e.moods);
    for (const v of dayVoices) moodsForDay.push(...v.moods);

    if (dayEntries.length > 0 || dayVoices.length > 0) {
      calendarDays[dateStr] = {
        date: dateStr,
        moods: Array.from(new Set(moodsForDay)),
        entries: dayEntries,
        voices: dayVoices,
      };
    } else if (dateStr <= todayStr) {
      unloggedDaysInMonth.push(dateStr);
    }
  }

  const timeBuckets = [
    { id: 'morning', label: 'Sáng (05:00 – 11:59)', count: 0 },
    { id: 'afternoon', label: 'Chiều (12:00 – 17:59)', count: 0 },
    { id: 'evening', label: 'Tối (18:00 – 21:59)', count: 0 },
    { id: 'night', label: 'Đêm muộn (22:00 – 04:59)', count: 0 },
  ];
  for (const e of filteredEntries) {
    const hour = new Date(e.createdAt).getHours();
    if (hour >= 5 && hour < 12) timeBuckets[0].count += 1;
    else if (hour >= 12 && hour < 18) timeBuckets[1].count += 1;
    else if (hour >= 18 && hour < 22) timeBuckets[2].count += 1;
    else timeBuckets[3].count += 1;
  }

  const monthlyCounts: { month: string; label: string; count: number }[] = [];
  for (let m = 1; m <= 12; m += 1) {
    const ym = `${selYear}-${String(m).padStart(2, '0')}`;
    const count = allEntries.filter((e) => e.entryDate.startsWith(ym)).length;
    monthlyCounts.push({ month: ym, label: `T${m}`, count });
  }

  return {
    range,
    month: monthParam,
    summary: {
      totalEntries: filteredEntries.length,
      totalAllEntries: allEntries.length,
      moodLoggedDays: filteredMoodDays.size,
      voiceCount: filteredVoices.length,
      streakDays: streak,
      totalWords,
    },
    moodDistribution: MOOD_LIST.map((m) => ({
      id: m.id,
      label: m.label,
      emoji: m.emoji,
      dotColor: m.dotColor,
      count: moodCounts[m.id] || 0,
    })),
    trend7Days: buildSeries(7),
    trend30Days: buildSeries(30),
    calendarDays,
    unloggedDaysInMonth,
    habits: { timeBuckets, monthlyCounts },
  };
}

// ==================== ADMIN DASHBOARD SERVICE ====================

export interface AdminOverviewStats {
  totalUsers: number;
  newUsers7d: number;
  totalPosts: number;
  publicPosts: number;
  privatePosts: number;
  draftPosts: number;
  totalComments: number;
  totalLikes: number;
  pendingReports: number;
  newIdeasCount: number;
  totalMusicTracks: number;
  storageBytes: number;
}

export interface AdminUserRow {
  id: string;
  email: string;
  displayName: string;
  avatarId: string | null;
  bio: string;
  role: 'member' | 'admin';
  status: 'active' | 'locked';
  createdAt: string;
  postCount: number;
  publicPostCount: number;
}

export interface AdminPostRow {
  id: string;
  userId: string;
  title: string;
  content: string;
  entryDate: string;
  createdAt: string;
  updatedAt: string;
  visibility: PostVisibility;
  isFeatured?: boolean;
  hiddenByAdmin?: boolean;
  likesCount?: number;
  commentsCount?: number;
  authorName: string;
  authorEmail: string;
}

export interface AdminCommentRow {
  id: string;
  entry_id: string;
  content: string;
  created_at: string;
  author_name: string;
  post_title: string;
}

export interface AdminReportRow {
  id: string;
  target_type: 'post' | 'comment';
  target_id: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  created_at: string;
  reporter_name: string;
}

export interface AdminPlaylistRow {
  id: string;
  name: string;
  description: string;
  sort_order: number;
}

export interface AdminLogRow {
  id: string;
  admin_name: string | null;
  action: string;
  detail: string;
  created_at: string;
}

export async function fetchAdminOverview(adminUid: string): Promise<{
  stats: AdminOverviewStats;
  recentLogs: AdminLogRow[];
}> {
  const sevenDaysAgoTs = Timestamp.fromMillis(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [
    totalUsersCountRes,
    newUsers7dCountRes,
    publicPostsCountRes,
    publicPostsStatsRes,
    ownPostsRes,
    reportsCountRes,
    ideasCountRes,
    tracksRes,
    ambientRes,
    logsRes,
  ] = await Promise.allSettled([
    getCountFromServer(collection(db, 'users')),
    getCountFromServer(query(collection(db, 'users'), where('createdAt', '>=', sevenDaysAgoTs))),
    getCountFromServer(query(collection(db, 'diaryEntries'), where('visibility', '==', 'public'))),
    getDocs(query(collection(db, 'diaryEntries'), where('visibility', '==', 'public'), limit(250))),
    getDocs(query(collection(db, 'diaryEntries'), where('userId', '==', adminUid), limit(200))),
    getCountFromServer(query(collection(db, 'reports'), where('status', '==', 'open'))),
    getCountFromServer(query(collection(db, 'siteIdeas'), where('status', '==', 'new'))),
    getDocs(query(collection(db, 'siteMusicTracks'), limit(200))),
    getDocs(query(collection(db, 'siteAmbientTracks'), limit(100))),
    runIndexedQueryWithFallback(
      query(collection(db, 'adminLogs'), orderBy('createdAt', 'desc'), limit(15)),
      query(collection(db, 'adminLogs'), limit(60))
    ),
  ]);

  if (publicPostsCountRes.status === 'rejected' && totalUsersCountRes.status === 'rejected') {
    handleFirestoreError(publicPostsCountRes.reason, OperationType.LIST, 'diaryEntries');
  }

  const publicPostsDocs = publicPostsStatsRes.status === 'fulfilled' ? publicPostsStatsRes.value.docs : [];
  const ownPostsDocs = ownPostsRes.status === 'fulfilled' ? ownPostsRes.value.docs : [];
  const tracksDocs = tracksRes.status === 'fulfilled' ? tracksRes.value.docs : [];
  const ambientDocs = ambientRes.status === 'fulfilled' ? ambientRes.value.docs : [];
  const logsDocs = logsRes.status === 'fulfilled' ? logsRes.value.docs : [];

  const totalUsers = totalUsersCountRes.status === 'fulfilled' ? totalUsersCountRes.value.data().count : 0;
  const newUsers7d = newUsers7dCountRes.status === 'fulfilled' ? newUsers7dCountRes.value.data().count : 0;
  const publicPostsCount =
    publicPostsCountRes.status === 'fulfilled'
      ? publicPostsCountRes.value.data().count
      : publicPostsDocs.length;
  const pendingReports = reportsCountRes.status === 'fulfilled' ? reportsCountRes.value.data().count : 0;
  const newIdeasCount = ideasCountRes.status === 'fulfilled' ? ideasCountRes.value.data().count : 0;

  let totalLikes = 0;
  let totalComments = 0;
  publicPostsDocs.forEach((d) => {
    const data = d.data() as Record<string, unknown>;
    if (typeof data.likesCount === 'number') totalLikes += data.likesCount;
    if (typeof data.commentsCount === 'number') totalComments += data.commentsCount;
  });

  let ownPrivate = 0;
  let ownDraft = 0;
  ownPostsDocs.forEach((d) => {
    const v = (d.data() as Record<string, unknown>).visibility;
    if (v === 'private') ownPrivate += 1;
    else if (v === 'draft') ownDraft += 1;
  });

  let storageBytes = 0;
  tracksDocs.forEach((d) => {
    const b = (d.data() as Record<string, unknown>).sizeBytes;
    if (typeof b === 'number') storageBytes += b;
  });
  ambientDocs.forEach((d) => {
    const b = (d.data() as Record<string, unknown>).sizeBytes;
    if (typeof b === 'number') storageBytes += b;
  });

  const recentLogs: AdminLogRow[] = logsDocs
    .map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        admin_name: typeof data.adminName === 'string' ? data.adminName : null,
        action: String(data.action || ''),
        detail: String(data.detail || ''),
        created_at: toIsoString(data.createdAt),
      };
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 15);

  return {
    stats: {
      totalUsers,
      newUsers7d,
      totalPosts: publicPostsCount + ownPrivate + ownDraft,
      publicPosts: publicPostsCount,
      privatePosts: ownPrivate,
      draftPosts: ownDraft,
      totalComments,
      totalLikes,
      pendingReports,
      newIdeasCount,
      totalMusicTracks: tracksDocs.length + ambientDocs.length,
      storageBytes,
    },
    recentLogs,
  };
}

export async function fetchAdminUsers(search?: string, maxUsers = 250): Promise<AdminUserRow[]> {
  const [usersSnap, publicPostsSnap] = await Promise.all([
    runIndexedQueryWithFallback(
      query(collection(db, 'users'), orderBy('createdAt', 'desc'), limit(maxUsers)),
      query(collection(db, 'users'), limit(maxUsers))
    ),
    getDocs(query(collection(db, 'diaryEntries'), where('visibility', '==', 'public'), limit(300))),
  ]);

  const publicCounts = new Map<string, number>();
  publicPostsSnap.docs.forEach((d) => {
    const uid = String((d.data() as Record<string, unknown>).userId || '');
    publicCounts.set(uid, (publicCounts.get(uid) || 0) + 1);
  });

  let rows: AdminUserRow[] = usersSnap.docs.map((d) => {
    const u = mapUserDocToProfile(d.data() as Record<string, unknown>);
    const pubCount = publicCounts.get(u.id) || 0;
    return {
      id: u.id,
      email: u.email,
      displayName: u.displayName,
      avatarId: u.avatarId,
      bio: u.bio,
      role: u.role,
      status: u.status,
      createdAt: u.createdAt,
      postCount: pubCount,
      publicPostCount: pubCount,
    };
  });

  const qLower = (search || '').trim().toLowerCase();
  if (qLower) {
    rows = rows.filter(
      (u) =>
        u.displayName.toLowerCase().includes(qLower) ||
        u.email.toLowerCase().includes(qLower)
    );
  }
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function adminSetUserStatus(
  admin: UserProfile,
  targetUserId: string,
  status: 'active' | 'locked'
): Promise<void> {
  const publicRef = doc(db, 'publicProfiles', targetUserId);
  const publicSnap = await getDoc(publicRef).catch(() => null);
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', targetUserId), { status, updatedAt: serverTimestamp() });
  if (publicSnap?.exists()) {
    batch.update(publicRef, { status, updatedAt: serverTimestamp() });
  }
  await batch.commit();
  await createAuditLog(
    admin,
    status === 'locked' ? 'lock_user' : 'unlock_user',
    'user',
    targetUserId,
    `${status === 'locked' ? 'Khóa' : 'Mở khóa'} tài khoản ${targetUserId}`
  );
}

export async function adminSetUserRole(
  admin: UserProfile,
  targetUserId: string,
  role: 'member' | 'admin'
): Promise<void> {
  if (role === 'admin') {
    await setDoc(doc(db, 'admins', targetUserId), {
      uid: targetUserId,
      grantedBy: admin.id,
      createdAt: serverTimestamp(),
    });
  } else {
    await deleteDoc(doc(db, 'admins', targetUserId));
  }
  const publicRef = doc(db, 'publicProfiles', targetUserId);
  const publicSnap = await getDoc(publicRef).catch(() => null);
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', targetUserId), { role, updatedAt: serverTimestamp() });
  if (publicSnap?.exists()) {
    batch.update(publicRef, { role, updatedAt: serverTimestamp() });
  }
  await batch.commit();
  await createAuditLog(
    admin,
    role === 'admin' ? 'grant_admin' : 'revoke_admin',
    'user',
    targetUserId,
    `Cập nhật quyền thành ${role}`
  );
}

export async function adminDeleteUserAccountData(
  admin: UserProfile,
  targetUser: AdminUserRow
): Promise<void> {
  // Delete public posts by that user (private posts remain inaccessible per strict privacy rules)
  const pubSnap = await getDocs(
    query(
      collection(db, 'diaryEntries'),
      where('userId', '==', targetUser.id),
      where('visibility', '==', 'public'),
      limit(200)
    )
  );
  for (const postDoc of pubSnap.docs) {
    await deleteDiaryEntry(postDoc.id);
  }
  await commitBatchOperations([
    { type: 'delete', ref: doc(db, 'admins', targetUser.id) },
    { type: 'delete', ref: doc(db, 'publicProfiles', targetUser.id) },
    { type: 'delete', ref: doc(db, 'profileShowcase', targetUser.id) },
    { type: 'delete', ref: doc(db, 'userPresence', targetUser.id) },
  ]).catch(() => {});
  await deleteDoc(doc(db, 'users', targetUser.id));
  await createAuditLog(
    admin,
    'delete_user',
    'user',
    targetUser.id,
    `Xóa hồ sơ tài khoản ${targetUser.email}`
  );
}

export async function fetchAdminModerationData(
  adminUid: string,
  params?: { search?: string; visibility?: string }
): Promise<{
  posts: AdminPostRow[];
  comments: AdminCommentRow[];
  reports: AdminReportRow[];
}> {
  const [usersRes, publicPostsRes, ownPostsRes, reportsRes, cgCommentsRes] = await Promise.allSettled([
    getDocs(query(collection(db, 'users'), limit(250))),
    runIndexedQueryWithFallback(
      query(
        collection(db, 'diaryEntries'),
        where('visibility', '==', 'public'),
        orderBy('updatedAt', 'desc'),
        limit(200)
      ),
      query(collection(db, 'diaryEntries'), where('visibility', '==', 'public'), limit(200))
    ),
    getDocs(query(collection(db, 'diaryEntries'), where('userId', '==', adminUid), limit(150))),
    runIndexedQueryWithFallback(
      query(collection(db, 'reports'), orderBy('createdAt', 'desc'), limit(100)),
      query(collection(db, 'reports'), limit(100))
    ),
    getDocs(
      query(
        collectionGroup(db, 'comments'),
        where('isPostPublic', '==', true),
        orderBy('createdAt', 'desc'),
        limit(60)
      )
    ),
  ]);

  if (publicPostsRes.status === 'rejected' && ownPostsRes.status === 'rejected') {
    handleFirestoreError(publicPostsRes.reason, OperationType.LIST, 'diaryEntries');
  }

  const usersDocs = usersRes.status === 'fulfilled' ? usersRes.value.docs : [];
  const publicPostsDocs = publicPostsRes.status === 'fulfilled' ? publicPostsRes.value.docs : [];
  const ownPostsDocs = ownPostsRes.status === 'fulfilled' ? ownPostsRes.value.docs : [];
  const reportsDocs = reportsRes.status === 'fulfilled' ? reportsRes.value.docs : [];

  const usersMap = new Map<string, { displayName: string; email: string }>();
  usersDocs.forEach((d) => {
    const data = d.data() as Record<string, unknown>;
    usersMap.set(d.id, {
      displayName: typeof data.displayName === 'string' ? data.displayName : 'Thành viên',
      email: typeof data.email === 'string' ? data.email : '',
    });
  });

  const postMap = new Map<string, AdminPostRow>();
  const ingestPost = (id: string, raw: Record<string, unknown>) => {
    const mapped = mapDiaryDoc(id, raw);
    const author = usersMap.get(mapped.userId);
    postMap.set(id, {
      id: mapped.id,
      userId: mapped.userId,
      title: mapped.title,
      content: mapped.content,
      entryDate: mapped.entryDate,
      createdAt: mapped.createdAt,
      updatedAt: mapped.updatedAt,
      visibility: mapped.visibility,
      isFeatured: mapped.isFeatured,
      hiddenByAdmin: mapped.hiddenByAdmin,
      likesCount: mapped.likesCount,
      commentsCount: mapped.commentsCount,
      authorName:
        author?.displayName ||
        (typeof raw.authorName === 'string' ? raw.authorName : 'Thành viên'),
      authorEmail: author?.email || '',
    });
  };
  publicPostsDocs.forEach((d) => ingestPost(d.id, d.data() as Record<string, unknown>));
  ownPostsDocs.forEach((d) => ingestPost(d.id, d.data() as Record<string, unknown>));

  const allPosts = Array.from(postMap.values()).sort((a, b) => {
    if (b.entryDate !== a.entryDate) return b.entryDate.localeCompare(a.entryDate);
    return b.createdAt.localeCompare(a.createdAt);
  });

  let posts = allPosts;
  if (params?.visibility) {
    posts = posts.filter((p) => p.visibility === params.visibility);
  }
  const qLower = (params?.search || '').trim().toLowerCase();
  if (qLower) {
    posts = posts.filter(
      (p) =>
        p.title.toLowerCase().includes(qLower) ||
        p.content.toLowerCase().includes(qLower) ||
        p.authorName.toLowerCase().includes(qLower) ||
        p.authorEmail.toLowerCase().includes(qLower)
    );
  }

  const comments: AdminCommentRow[] = [];
  if (cgCommentsRes.status === 'fulfilled') {
    cgCommentsRes.value.docs.forEach((d) => {
      const data = d.data() as Record<string, unknown>;
      const entryId = String(data.entryId || '');
      const parentPost = postMap.get(entryId);
      const author = usersMap.get(String(data.userId || ''));
      comments.push({
        id: d.id,
        entry_id: entryId,
        content: String(data.content || ''),
        created_at: toIsoString(data.createdAt),
        author_name:
          author?.displayName ||
          (typeof data.authorName === 'string' ? data.authorName : 'Thành viên'),
        post_title: parentPost?.title || 'Bài viết cộng đồng',
      });
    });
  } else {
    // Fallback to subcollection reads if collectionGroup composite index is not deployed yet
    const publicPosts = allPosts.filter((p) => p.visibility === 'public');
    const postsWithComments = publicPosts.filter((p) => (p.commentsCount ?? 0) > 0).slice(0, 25);
    if (postsWithComments.length > 0) {
      const commentSnaps = await Promise.allSettled(
        postsWithComments.map((p) =>
          getDocs(
            query(
              collection(db, 'diaryEntries', p.id, 'comments'),
              where('isPostPublic', '==', true),
              limit(30)
            )
          )
        )
      );
      commentSnaps.forEach((res) => {
        if (res.status !== 'fulfilled') return;
        res.value.docs.forEach((d) => {
          const data = d.data() as Record<string, unknown>;
          const entryId = String(data.entryId || '');
          const parentPost = postMap.get(entryId);
          const author = usersMap.get(String(data.userId || ''));
          comments.push({
            id: d.id,
            entry_id: entryId,
            content: String(data.content || ''),
            created_at: toIsoString(data.createdAt),
            author_name:
              author?.displayName ||
              (typeof data.authorName === 'string' ? data.authorName : 'Thành viên'),
            post_title: parentPost?.title || 'Bài viết cộng đồng',
          });
        });
      });
    }
  }
  comments.sort((a, b) => b.created_at.localeCompare(a.created_at));

  const reports: AdminReportRow[] = reportsDocs
    .map((d): AdminReportRow => {
      const data = d.data() as Record<string, unknown>;
      const reporter = usersMap.get(String(data.reporterId || ''));
      const rawStatus = String(data.status || 'open');
      return {
        id: d.id,
        target_type: data.targetType === 'comment' ? 'comment' : 'post',
        target_id: String(data.targetId || ''),
        reason: String(data.reason || ''),
        status:
          rawStatus === 'resolved' || rawStatus === 'dismissed' ? rawStatus : 'open',
        created_at: toIsoString(data.createdAt),
        reporter_name: reporter?.displayName || 'Thành viên',
      };
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  return { posts, comments, reports };
}

export async function adminToggleHidePost(admin: UserProfile, post: AdminPostRow): Promise<void> {
  const nextHidden = !post.hiddenByAdmin;
  await updateDoc(doc(db, 'diaryEntries', post.id), {
    hiddenByAdmin: nextHidden,
    updatedAt: serverTimestamp(),
  });
  await createAuditLog(
    admin,
    nextHidden ? 'hide_post' : 'unhide_post',
    'post',
    post.id,
    `${nextHidden ? 'Ẩn' : 'Hiện'} bài viết "${post.title || '(Không tiêu đề)'}"`
  );
}

export async function adminToggleFeaturePost(admin: UserProfile, post: AdminPostRow): Promise<void> {
  const nextFeatured = !post.isFeatured;
  await updateDoc(doc(db, 'diaryEntries', post.id), {
    isFeatured: nextFeatured,
    updatedAt: serverTimestamp(),
  });
  await createAuditLog(
    admin,
    nextFeatured ? 'feature_post' : 'unfeature_post',
    'post',
    post.id,
    `${nextFeatured ? 'Ghim nổi bật' : 'Bỏ nổi bật'} bài viết "${post.title || '(Không tiêu đề)'}"`
  );
}

export async function adminDeletePublicPost(admin: UserProfile, post: AdminPostRow): Promise<void> {
  await deleteDiaryEntry(post.id, admin.id);
  await createAuditLog(
    admin,
    'delete_post',
    'post',
    post.id,
    `Xóa bài viết "${post.title || '(Không tiêu đề)'}"`
  );
}

export async function adminDeletePublicComment(
  admin: UserProfile,
  comment: AdminCommentRow
): Promise<void> {
  await deletePostComment(comment.entry_id, comment.id);
  await createAuditLog(
    admin,
    'delete_comment',
    'comment',
    comment.id,
    `Xóa bình luận "${comment.content.slice(0, 80)}"`
  );
}

export async function adminResolveReport(
  admin: UserProfile,
  reportId: string,
  status: 'resolved' | 'dismissed'
): Promise<void> {
  await updateDoc(doc(db, 'reports', reportId), {
    status,
    resolvedBy: admin.id,
    updatedAt: serverTimestamp(),
  });
  await createAuditLog(
    admin,
    'resolve_report',
    'report',
    reportId,
    `Cập nhật báo cáo thành ${status}`
  );
}

export async function adminLoadMusicLibrary(): Promise<{
  playlists: AdminPlaylistRow[];
  tracks: SiteMusicTrack[];
}> {
  const [plSnap, trSnap] = await Promise.all([
    getDocs(query(collection(db, 'sitePlaylists'), limit(100))),
    getDocs(query(collection(db, 'siteMusicTracks'), limit(200))),
  ]);
  const playlists: AdminPlaylistRow[] = plSnap.docs
    .map((d) => {
      const p = mapPlaylistDoc(d.id, d.data() as Record<string, unknown>);
      return {
        id: p.id,
        name: p.name,
        description: p.description,
        sort_order: p.sortOrder,
      };
    })
    .sort((a, b) => a.sort_order - b.sort_order);

  const tracks = trSnap.docs
    .map((d) => mapTrackDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));

  return { playlists, tracks };
}

export async function adminCreatePlaylist(
  admin: UserProfile,
  name: string,
  description: string
): Promise<void> {
  const cleanName = name.trim().slice(0, 100);
  if (!cleanName) throw new Error('Vui lòng nhập tên playlist.');
  const id = generateFirestoreId();
  const countSnap = await getCountFromServer(collection(db, 'sitePlaylists'));
  await setDoc(doc(db, 'sitePlaylists', id), {
    id,
    title: cleanName,
    description: description.trim().slice(0, 240),
    sortOrder: countSnap.data().count,
    createdBy: admin.id,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await createAuditLog(admin, 'create_playlist', 'playlist', id, `Tạo playlist "${cleanName}"`);
}

export async function adminDeletePlaylist(
  admin: UserProfile,
  playlist: AdminPlaylistRow
): Promise<void> {
  const tracksSnap = await getDocs(
    query(collection(db, 'siteMusicTracks'), where('playlistId', '==', playlist.id), limit(200))
  );
  const ops: BatchOp[] = [
    ...tracksSnap.docs.map((d) => ({
      type: 'update' as const,
      ref: d.ref,
      data: { playlistId: null, updatedAt: serverTimestamp() },
    })),
    { type: 'delete', ref: doc(db, 'sitePlaylists', playlist.id) },
  ];
  await commitBatchOperations(ops);
  await createAuditLog(
    admin,
    'delete_playlist',
    'playlist',
    playlist.id,
    `Xóa playlist "${playlist.name}"`
  );
}

export async function adminUploadMusicTrack(
  admin: UserProfile,
  params: {
    audioFile: File;
    coverFile?: File | null;
    preUploadedCoverMediaId?: string | null;
    sortOrder?: number;
    title: string;
    artist: string;
    playlistId: string | null;
    durationSeconds: number;
    isDefault: boolean;
    onProgress?: (percent: number) => void;
  }
): Promise<void> {
  const trackId = generateFirestoreId();
  const title = (params.title || params.audioFile.name).trim().slice(0, 120) || 'Bản nhạc mới';
  const artist = (params.artist || '').trim().slice(0, 100);
  const mimeType =
    (params.audioFile.type || 'audio/mpeg').split(';')[0].trim().slice(0, 64) || 'audio/mpeg';

  let coverMediaId: string | null = params.preUploadedCoverMediaId ?? null;
  if (!coverMediaId && params.coverFile) {
    const uploadedCover = await uploadImageAssetToFirestore({
      file: params.coverFile,
      originalName: params.coverFile.name,
      ownerId: admin.id,
      kind: 'music_cover',
      visibility: 'public',
      maxDimension: 600,
    });
    coverMediaId = uploadedCover.id;
  }

  let resolvedSortOrder =
    typeof params.sortOrder === 'number' && params.sortOrder >= 0 ? Math.round(params.sortOrder) : -1;

  if (params.isDefault || resolvedSortOrder < 0) {
    if (params.isDefault) {
      const defaultsSnap = await getDocs(
        query(collection(db, 'siteMusicTracks'), where('isDefault', '==', true), limit(50))
      );
      await commitBatchOperations(
        defaultsSnap.docs.map((d) => ({
          type: 'update',
          ref: d.ref,
          data: { isDefault: false, updatedAt: serverTimestamp() },
        }))
      );
    }
    if (resolvedSortOrder < 0) {
      const countSnap = await getCountFromServer(collection(db, 'siteMusicTracks'));
      resolvedSortOrder = countSnap.data().count;
    }
  }

  await writeChunkedAudioDocument({
    collectionName: 'siteMusicTracks',
    docId: trackId,
    blob: params.audioFile,
    onProgress: params.onProgress,
    parentPayload: {
      id: trackId,
      title,
      artist,
      playlistId: params.playlistId || null,
      coverMediaId,
      mimeType,
      durationSeconds: Math.max(0, Math.min(7200, Math.round(params.durationSeconds || 0))),
      audioUrl: null,
      isEnabled: true,
      isDefault: Boolean(params.isDefault),
      sortOrder: resolvedSortOrder,
      uploadedBy: admin.id,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
  });

  void createAuditLog(admin, 'upload_music', 'music', trackId, `Tải lên bài hát "${title}"`);
}

export async function adminUpdateMusicTrack(
  admin: UserProfile,
  trackId: string,
  patch: Partial<
    Pick<
      SiteMusicTrack,
      'title' | 'artist' | 'playlistId' | 'coverMediaId' | 'isEnabled' | 'isDefault' | 'sortOrder'
    >
  >
): Promise<void> {
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (typeof patch.title === 'string') payload.title = patch.title.trim().slice(0, 120) || 'Bản nhạc';
  if (typeof patch.artist === 'string') payload.artist = patch.artist.trim().slice(0, 100);
  if ('playlistId' in patch) payload.playlistId = patch.playlistId ?? null;
  if ('coverMediaId' in patch) payload.coverMediaId = patch.coverMediaId ?? null;
  if (typeof patch.isEnabled === 'boolean') payload.isEnabled = patch.isEnabled;
  if (typeof patch.isDefault === 'boolean') payload.isDefault = patch.isDefault;
  if (typeof patch.sortOrder === 'number') payload.sortOrder = Math.max(0, Math.round(patch.sortOrder));

  const ops: BatchOp[] = [];
  if (patch.isDefault === true) {
    const existing = await getDocs(
      query(collection(db, 'siteMusicTracks'), where('isDefault', '==', true), limit(50))
    );
    existing.docs
      .filter((d) => d.id !== trackId)
      .forEach((d) =>
        ops.push({
          type: 'update',
          ref: d.ref,
          data: { isDefault: false, updatedAt: serverTimestamp() },
        })
      );
  }
  ops.push({ type: 'update', ref: doc(db, 'siteMusicTracks', trackId), data: payload });
  await commitBatchOperations(ops);
  void createAuditLog(admin, 'update_music', 'music', trackId, 'Cập nhật thông tin bài hát');
}

export async function adminReorderMusicTracks(
  admin: UserProfile,
  tracks: SiteMusicTrack[],
  indexA: number,
  indexB: number
): Promise<void> {
  const arr = [...tracks];
  const [moved] = arr.splice(indexA, 1);
  arr.splice(indexB, 0, moved);
  const batch = writeBatch(db);
  arr.forEach((t, idx) => {
    batch.update(doc(db, 'siteMusicTracks', t.id), {
      sortOrder: idx,
      updatedAt: serverTimestamp(),
    });
  });
  await batch.commit();
  void createAuditLog(admin, 'reorder_music', 'music', null, 'Cập nhật thứ tự danh sách phát');
}

export async function adminDeleteMusicTrack(
  admin: UserProfile,
  track: SiteMusicTrack
): Promise<void> {
  const coverRefCountPromise = track.coverMediaId
    ? getDocs(
        query(collection(db, 'siteMusicTracks'), where('coverMediaId', '==', track.coverMediaId), limit(2))
      )
        .then((snap) => snap.docs.some((d) => d.id !== track.id))
        .catch(() => false)
    : Promise.resolve(false);

  const [, coverStillInUse] = await Promise.all([
    deleteChunkedAudioDocument('siteMusicTracks', track.id, {
      knownChunkCount: track.chunkCount,
    }),
    coverRefCountPromise,
  ]);

  if (track.coverMediaId && !coverStillInUse) {
    await deleteDoc(doc(db, 'media', track.coverMediaId)).catch(() => {});
  }
  void createAuditLog(admin, 'delete_music', 'music', track.id, `Xóa bài hát "${track.title}"`);
}

export async function adminLoadAmbientTracks(): Promise<SiteAmbientTrack[]> {
  const snap = await getDocs(query(collection(db, 'siteAmbientTracks'), limit(100)));
  return snap.docs
    .map((d) => mapAmbientTrackDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
}

export async function adminUploadAmbientTrack(
  admin: UserProfile,
  params: {
    audioFile: File;
    sortOrder?: number;
    title: string;
    durationSeconds: number;
    isDefault?: boolean;
    onProgress?: (percent: number) => void;
  }
): Promise<void> {
  const trackId = generateFirestoreId();
  const title = (params.title || params.audioFile.name).trim().slice(0, 120) || 'Nhạc nền mới';
  const mimeType =
    (params.audioFile.type || 'audio/mpeg').split(';')[0].trim().slice(0, 64) || 'audio/mpeg';

  let resolvedSortOrder =
    typeof params.sortOrder === 'number' && params.sortOrder >= 0 ? Math.round(params.sortOrder) : -1;

  if (params.isDefault || resolvedSortOrder < 0) {
    if (params.isDefault) {
      const defaultsSnap = await getDocs(
        query(collection(db, 'siteAmbientTracks'), where('isDefault', '==', true), limit(50))
      );
      await commitBatchOperations(
        defaultsSnap.docs.map((d) => ({
          type: 'update',
          ref: d.ref,
          data: { isDefault: false, updatedAt: serverTimestamp() },
        }))
      );
    }
    if (resolvedSortOrder < 0) {
      const countSnap = await getCountFromServer(collection(db, 'siteAmbientTracks'));
      resolvedSortOrder = countSnap.data().count;
    }
  }

  await writeChunkedAudioDocument({
    collectionName: 'siteAmbientTracks',
    docId: trackId,
    blob: params.audioFile,
    onProgress: params.onProgress,
    parentPayload: {
      id: trackId,
      title,
      mimeType,
      durationSeconds: Math.max(0, Math.min(7200, Math.round(params.durationSeconds || 0))),
      isEnabled: true,
      isDefault: Boolean(params.isDefault),
      sortOrder: resolvedSortOrder,
      uploadedBy: admin.id,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
  });

  void createAuditLog(admin, 'upload_ambient_music', 'ambient_music', trackId, `Tải lên nhạc nền "${title}"`);
}

export async function adminUpdateAmbientTrack(
  admin: UserProfile,
  trackId: string,
  patch: Partial<Pick<SiteAmbientTrack, 'title' | 'isEnabled' | 'isDefault' | 'sortOrder'>>
): Promise<void> {
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (typeof patch.title === 'string') payload.title = patch.title.trim().slice(0, 120) || 'Nhạc nền';
  if (typeof patch.isEnabled === 'boolean') payload.isEnabled = patch.isEnabled;
  if (typeof patch.isDefault === 'boolean') payload.isDefault = patch.isDefault;
  if (typeof patch.sortOrder === 'number') payload.sortOrder = Math.max(0, Math.round(patch.sortOrder));

  const ops: BatchOp[] = [];
  if (patch.isDefault === true) {
    const existing = await getDocs(
      query(collection(db, 'siteAmbientTracks'), where('isDefault', '==', true), limit(50))
    );
    existing.docs
      .filter((d) => d.id !== trackId)
      .forEach((d) =>
        ops.push({
          type: 'update',
          ref: d.ref,
          data: { isDefault: false, updatedAt: serverTimestamp() },
        })
      );
  }
  ops.push({ type: 'update', ref: doc(db, 'siteAmbientTracks', trackId), data: payload });
  await commitBatchOperations(ops);
  void createAuditLog(admin, 'update_ambient_music', 'ambient_music', trackId, 'Cập nhật thông tin nhạc nền');
}

export async function adminReorderAmbientTracks(
  admin: UserProfile,
  tracks: SiteAmbientTrack[],
  indexA: number,
  indexB: number
): Promise<void> {
  const arr = [...tracks];
  const [moved] = arr.splice(indexA, 1);
  arr.splice(indexB, 0, moved);
  const batch = writeBatch(db);
  arr.forEach((t, idx) => {
    batch.update(doc(db, 'siteAmbientTracks', t.id), {
      sortOrder: idx,
      updatedAt: serverTimestamp(),
    });
  });
  await batch.commit();
  void createAuditLog(admin, 'reorder_ambient_music', 'ambient_music', null, 'Cập nhật thứ tự nhạc nền');
}

export async function adminDeleteAmbientTrack(
  admin: UserProfile,
  track: SiteAmbientTrack
): Promise<void> {
  await deleteChunkedAudioDocument('siteAmbientTracks', track.id, {
    knownChunkCount: track.chunkCount,
  });
  void createAuditLog(admin, 'delete_ambient_music', 'ambient_music', track.id, `Xóa nhạc nền "${track.title}"`);
}

export async function adminSaveSiteSettings(
  admin: UserProfile,
  kind: 'appearance' | 'branding',
  data: SiteAppearanceConfig | SiteBrandingConfig
): Promise<void> {
  await setDoc(doc(db, 'siteSettings', kind), {
    kind,
    data,
    updatedBy: admin.id,
    updatedAt: serverTimestamp(),
  });
  await createAuditLog(
    admin,
    kind === 'appearance' ? 'update_appearance' : 'update_branding',
    'siteSettings',
    kind,
    kind === 'appearance' ? 'Cập nhật giao diện chung website' : 'Cập nhật thương hiệu website'
  );
}

export async function adminResetAppearance(admin: UserProfile): Promise<void> {
  await adminSaveSiteSettings(admin, 'appearance', { ...DEFAULT_APPEARANCE });
}

export async function adminFetchSystemLogs(): Promise<AdminLogRow[]> {
  const logsSnap = await runIndexedQueryWithFallback(
    query(collection(db, 'adminLogs'), orderBy('createdAt', 'desc'), limit(100)),
    query(collection(db, 'adminLogs'), limit(100))
  );
  return logsSnap.docs
    .map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        admin_name: typeof data.adminName === 'string' ? data.adminName : null,
        action: String(data.action || ''),
        detail: String(data.detail || ''),
        created_at: toIsoString(data.createdAt),
      };
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function adminExportSystemBackup(): Promise<Record<string, unknown>> {
  const [settings, music, ambientTracks, users, publicPostsSnap] = await Promise.all([
    fetchSiteSettingsOnce(),
    adminLoadMusicLibrary(),
    adminLoadAmbientTracks(),
    fetchAdminUsers(),
    getDocs(query(collection(db, 'diaryEntries'), where('visibility', '==', 'public'), limit(300))),
  ]);

  return {
    exportedAt: new Date().toISOString(),
    appearance: settings.appearance,
    branding: settings.branding,
    playlists: music.playlists,
    tracks: music.tracks,
    ambientTracks,
    users: users.map((u) => ({
      id: u.id,
      displayName: u.displayName,
      role: u.role,
      status: u.status,
      createdAt: u.createdAt,
    })),
    publicPosts: publicPostsSnap.docs.map((d) => mapDiaryDoc(d.id, d.data() as Record<string, unknown>)),
  };
}

export async function adminRestoreSiteSettings(
  admin: UserProfile,
  payload: {
    appearance?: Partial<SiteAppearanceConfig>;
    branding?: Partial<SiteBrandingConfig>;
  }
): Promise<void> {
  if (payload.appearance) {
    await adminSaveSiteSettings(admin, 'appearance', {
      ...DEFAULT_APPEARANCE,
      ...payload.appearance,
    });
  }
  if (payload.branding) {
    await adminSaveSiteSettings(admin, 'branding', {
      ...DEFAULT_BRANDING,
      ...payload.branding,
    });
  }
}

// ==================== MEMBER IDEAS & FEEDBACK ====================

function mapSiteIdeaDoc(id: string, data: Record<string, unknown>): SiteIdea {
  const rawCategory = String(data.category || 'feature');
  const category: SiteIdeaCategory =
    rawCategory === 'ui' || rawCategory === 'bug' || rawCategory === 'other'
      ? rawCategory
      : 'feature';
  const rawStatus = String(data.status || 'new');
  const status: SiteIdeaStatus =
    rawStatus === 'reviewing' || rawStatus === 'accepted' || rawStatus === 'done'
      ? rawStatus
      : 'new';

  return {
    id,
    authorId: String(data.authorId || ''),
    authorName: sanitizeDisplayName(typeof data.authorName === 'string' ? data.authorName : 'Thành viên'),
    authorAvatarId: typeof data.authorAvatarId === 'string' ? data.authorAvatarId : null,
    isAnonymous: Boolean(data.isAnonymous),
    category,
    title: typeof data.title === 'string' ? data.title : '',
    content: typeof data.content === 'string' ? data.content : '',
    status,
    adminNote: typeof data.adminNote === 'string' ? data.adminNote : '',
    reviewedBy: typeof data.reviewedBy === 'string' ? data.reviewedBy : null,
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

export async function submitSiteIdea(
  user: UserProfile,
  input: {
    category: SiteIdeaCategory;
    title: string;
    content: string;
    isAnonymous?: boolean;
  }
): Promise<SiteIdea> {
  const title = (input.title || '').trim().slice(0, 140);
  const content = (input.content || '').trim().slice(0, 3000);
  if (title.length < 3) {
    throw new Error('Tiêu đề ý tưởng cần tối thiểu 3 ký tự.');
  }
  if (content.length < 5) {
    throw new Error('Nội dung ý tưởng cần tối thiểu 5 ký tự.');
  }

  const id = generateFirestoreId();
  const ref = doc(db, 'siteIdeas', id);
  const category: SiteIdeaCategory =
    input.category === 'ui' || input.category === 'bug' || input.category === 'other'
      ? input.category
      : 'feature';
  const authorName = sanitizeDisplayName(user.displayName, user.email);
  const authorAvatarId =
    typeof user.avatarId === 'string' && user.avatarId.trim() ? user.avatarId.trim() : null;

  try {
    await setDoc(ref, {
      id,
      authorId: user.id,
      authorName,
      authorAvatarId,
      isAnonymous: Boolean(input.isAnonymous),
      category,
      title,
      content,
      status: 'new',
      adminNote: '',
      reviewedBy: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const fresh = await getDoc(ref);
    if (!fresh.exists()) {
      return {
        id,
        authorId: user.id,
        authorName,
        authorAvatarId,
        isAnonymous: Boolean(input.isAnonymous),
        category,
        title,
        content,
        status: 'new',
        adminNote: '',
        reviewedBy: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    }
    return mapSiteIdeaDoc(fresh.id, fresh.data() as Record<string, unknown>);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `siteIdeas/${id}`);
  }
}

export async function fetchMySiteIdeas(uid: string): Promise<SiteIdea[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'siteIdeas'), where('authorId', '==', uid), limit(60))
    );
    return snap.docs
      .map((d) => mapSiteIdeaDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'siteIdeas');
  }
}

export async function deleteMyPendingSiteIdea(ideaId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'siteIdeas', ideaId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `siteIdeas/${ideaId}`);
  }
}

export async function fetchAdminSiteIdeas(): Promise<SiteIdea[]> {
  try {
    const snap = await getDocs(query(collection(db, 'siteIdeas'), limit(300)));
    return snap.docs
      .map((d) => mapSiteIdeaDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'siteIdeas');
  }
}

export async function adminUpdateSiteIdea(
  admin: UserProfile,
  idea: SiteIdea,
  patch: {
    status: SiteIdeaStatus;
    adminNote: string;
  }
): Promise<SiteIdea> {
  const status: SiteIdeaStatus =
    patch.status === 'reviewing' || patch.status === 'accepted' || patch.status === 'done'
      ? patch.status
      : 'new';
  const adminNote = (patch.adminNote || '').trim().slice(0, 1000);
  const ref = doc(db, 'siteIdeas', idea.id);

  try {
    await updateDoc(ref, {
      status,
      adminNote,
      reviewedBy: admin.id,
      updatedAt: serverTimestamp(),
    });
    const fresh = await getDoc(ref);
    const updated = fresh.exists()
      ? mapSiteIdeaDoc(fresh.id, fresh.data() as Record<string, unknown>)
      : {
          ...idea,
          status,
          adminNote,
          reviewedBy: admin.id,
          updatedAt: new Date().toISOString(),
        };

    await createAuditLog(
      admin,
      'review_idea',
      'siteIdea',
      idea.id,
      `Cập nhật ý tưởng "${idea.title.slice(0, 80)}" sang ${status}`
    );

    if (idea.authorId && idea.authorId !== admin.id) {
      const statusLabel =
        status === 'reviewing'
          ? 'đang xem xét'
          : status === 'accepted'
            ? 'đã tiếp nhận'
            : status === 'done'
              ? 'đã thực hiện'
              : 'đã cập nhật';
      await sendNotificationBestEffort({
        recipientId: idea.authorId,
        actor: admin,
        type: 'system',
        postId: null,
        commentId: null,
        title: `Phản hồi ý tưởng: ${idea.title}`.slice(0, 160),
        message: adminNote
          ? `Quản trị viên ${statusLabel}: "${adminNote}"`.slice(0, 500)
          : `Quản trị viên ${statusLabel} góp ý của bạn.`.slice(0, 500),
      });
    }

    return updated;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `siteIdeas/${idea.id}`);
  }
}

export async function adminDeleteSiteIdea(admin: UserProfile, idea: SiteIdea): Promise<void> {
  try {
    await deleteDoc(doc(db, 'siteIdeas', idea.id));
    await createAuditLog(
      admin,
      'delete_idea',
      'siteIdea',
      idea.id,
      `Xóa ý tưởng "${idea.title.slice(0, 80)}"`
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `siteIdeas/${idea.id}`);
  }
}

// ==================== YOUTH SOCIAL FEATURES (NOTES 24H, PINNED SONG, MOMENTS, CLOSE FRIENDS, REACTIONS, Q&A) ====================

function mapShowcaseDoc(uid: string, data: Record<string, unknown>): ProfileShowcase {
  return {
    uid,
    noteText: typeof data.noteText === 'string' ? data.noteText : '',
    noteMood: typeof data.noteMood === 'string' && data.noteMood in MOOD_MAP ? (data.noteMood as MoodId) : null,
    noteUpdatedAt: data.noteUpdatedAt ? toIsoString(data.noteUpdatedAt) : null,
    pinnedTrackId: typeof data.pinnedTrackId === 'string' ? data.pinnedTrackId : null,
    pinnedTrackTitle: typeof data.pinnedTrackTitle === 'string' ? data.pinnedTrackTitle : '',
    updatedAt: toIsoString(data.updatedAt),
  };
}

export async function fetchProfileShowcase(uid: string): Promise<ProfileShowcase | null> {
  if (!uid) return null;
  try {
    const snap = await getDoc(doc(db, 'profileShowcase', uid));
    if (!snap.exists()) return null;
    return mapShowcaseDoc(uid, snap.data() as Record<string, unknown>);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `profileShowcase/${uid}`);
  }
}

export async function fetchActiveNotesFeed(maxCount = 40): Promise<
  {
    showcase: ProfileShowcase;
    author: PublicMemberSummary;
  }[]
> {
  try {
    const cutoffTs = Timestamp.fromMillis(Date.now() - 24 * 60 * 60 * 1000);
    const snap = await runIndexedQueryWithFallback(
      query(
        collection(db, 'profileShowcase'),
        where('noteUpdatedAt', '>=', cutoffTs),
        orderBy('noteUpdatedAt', 'desc'),
        limit(maxCount)
      ),
      query(collection(db, 'profileShowcase'), limit(Math.min(100, Math.max(maxCount * 2, 40))))
    );
    const activeShowcases = snap.docs
      .map((d) => mapShowcaseDoc(d.id, d.data() as Record<string, unknown>))
      .filter((s) => s.noteText.trim().length > 0 && isNoteWithin24h(s.noteUpdatedAt))
      .sort((a, b) => (b.noteUpdatedAt || '').localeCompare(a.noteUpdatedAt || ''))
      .slice(0, maxCount);

    if (activeShowcases.length === 0) return [];
    const profilesMap = await loadPublicProfilesMap(activeShowcases.map((s) => s.uid));

    return activeShowcases.map((s) => {
      const prof = profilesMap.get(s.uid);
      return {
        showcase: s,
        author: {
          id: s.uid,
          displayName: prof?.displayName || 'Thành viên',
          avatarId: prof?.avatarId ?? null,
          bio: prof?.bio || '',
          role: 'member',
          joinedAt: prof?.joinedAt || s.updatedAt,
        },
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'profileShowcase');
  }
}

export async function saveMyNote24h(
  user: UserProfile,
  noteText: string,
  noteMood: MoodId | null
): Promise<ProfileShowcase> {
  const cleanText = (noteText || '').trim().slice(0, 60);
  const safeMood = noteMood && noteMood in MOOD_MAP ? noteMood : null;
  const ref = doc(db, 'profileShowcase', user.id);

  try {
    const existingSnap = await getDoc(ref);
    const existingData = existingSnap.exists() ? (existingSnap.data() as Record<string, unknown>) : null;
    const payload = {
      uid: user.id,
      noteText: cleanText,
      noteMood: cleanText ? safeMood : null,
      noteUpdatedAt: cleanText ? serverTimestamp() : null,
      pinnedTrackId: existingData && typeof existingData.pinnedTrackId === 'string' ? existingData.pinnedTrackId : null,
      pinnedTrackTitle: existingData && typeof existingData.pinnedTrackTitle === 'string' ? existingData.pinnedTrackTitle : '',
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    const fresh = await getDoc(ref);
    return fresh.exists()
      ? mapShowcaseDoc(user.id, fresh.data() as Record<string, unknown>)
      : {
          uid: user.id,
          noteText: cleanText,
          noteMood: cleanText ? safeMood : null,
          noteUpdatedAt: cleanText ? new Date().toISOString() : null,
          pinnedTrackId: payload.pinnedTrackId,
          pinnedTrackTitle: payload.pinnedTrackTitle,
          updatedAt: new Date().toISOString(),
        };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `profileShowcase/${user.id}`);
  }
}

export async function saveMyPinnedTrack(
  user: UserProfile,
  track: { id: string; title: string } | null
): Promise<ProfileShowcase> {
  const ref = doc(db, 'profileShowcase', user.id);
  try {
    const existingSnap = await getDoc(ref);
    const existingData = existingSnap.exists() ? (existingSnap.data() as Record<string, unknown>) : null;
    const payload = {
      uid: user.id,
      noteText: existingData && typeof existingData.noteText === 'string' ? existingData.noteText : '',
      noteMood: existingData && typeof existingData.noteMood === 'string' ? existingData.noteMood : null,
      noteUpdatedAt: existingData?.noteUpdatedAt ?? null,
      pinnedTrackId: track ? track.id : null,
      pinnedTrackTitle: track ? track.title.trim().slice(0, 120) : '',
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    const fresh = await getDoc(ref);
    return fresh.exists()
      ? mapShowcaseDoc(user.id, fresh.data() as Record<string, unknown>)
      : {
          uid: user.id,
          noteText: payload.noteText,
          noteMood: (payload.noteMood as MoodId | null) ?? null,
          noteUpdatedAt: existingData?.noteUpdatedAt ? toIsoString(existingData.noteUpdatedAt) : null,
          pinnedTrackId: payload.pinnedTrackId,
          pinnedTrackTitle: payload.pinnedTrackTitle,
          updatedAt: new Date().toISOString(),
        };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `profileShowcase/${user.id}`);
  }
}

export async function fetchMyCloseFriendIds(uid: string): Promise<string[]> {
  if (!uid) return [];
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'privateSettings', 'closeFriends'));
    if (!snap.exists()) return [];
    const raw = (snap.data() as Record<string, unknown>).friendIds;
    if (!Array.isArray(raw)) return [];
    return Array.from(
      new Set(raw.filter((id): id is string => typeof id === 'string' && id.trim().length > 0 && id !== uid))
    ).slice(0, 50);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}/privateSettings/closeFriends`);
  }
}

export async function saveMyCloseFriendIds(uid: string, friendIds: string[]): Promise<string[]> {
  const cleanIds = Array.from(
    new Set(friendIds.filter((id) => typeof id === 'string' && id.trim().length > 0 && id !== uid))
  ).slice(0, 50);
  const ref = doc(db, 'users', uid, 'privateSettings', 'closeFriends');
  try {
    await setDoc(ref, {
      uid,
      friendIds: cleanIds,
      updatedAt: serverTimestamp(),
    });
    return cleanIds;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/privateSettings/closeFriends`);
  }
}

export async function setPostReaction(
  entryId: string,
  actor: UserProfile,
  emoji: ReactionId
): Promise<{ myReaction: ReactionId | null }> {
  const ref = doc(db, 'diaryEntries', entryId, 'reactions', actor.id);
  try {
    const existing = await getDoc(ref);
    let nextReaction: ReactionId | null = emoji;
    let shouldNotify = false;

    if (existing.exists()) {
      const currentEmoji = (existing.data() as Record<string, unknown>).emoji;
      if (currentEmoji === emoji) {
        await deleteDoc(ref);
        nextReaction = null;
      } else {
        await updateDoc(ref, {
          emoji,
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      await setDoc(ref, {
        userId: actor.id,
        entryId,
        emoji,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      shouldNotify = true;
    }

    if (shouldNotify) {
      const entrySnap = await getDoc(doc(db, 'diaryEntries', entryId)).catch(() => null);
      if (entrySnap?.exists()) {
        const entryData = entrySnap.data() as Record<string, unknown>;
        const ownerId = String(entryData.userId || '');
        if (ownerId && ownerId !== actor.id) {
          await sendNotificationBestEffort({
            recipientId: ownerId,
            actor,
            type: 'post_reaction',
            postId: entryId,
            commentId: null,
            title: typeof entryData.title === 'string' && entryData.title ? entryData.title : 'Bài viết cộng đồng',
            message: emoji,
          });
        }
      }
    }

    return { myReaction: nextReaction };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `diaryEntries/${entryId}/reactions/${actor.id}`);
  }
}

function mapMomentDoc(id: string, data: Record<string, unknown>): Moment24h {
  return {
    id,
    authorId: String(data.authorId || ''),
    authorName: sanitizeDisplayName(typeof data.authorName === 'string' ? data.authorName : 'Thành viên'),
    authorAvatarId: typeof data.authorAvatarId === 'string' ? data.authorAvatarId : null,
    mediaId: String(data.mediaId || ''),
    caption: typeof data.caption === 'string' ? data.caption : '',
    mood: typeof data.mood === 'string' && data.mood in MOOD_MAP ? (data.mood as MoodId) : null,
    createdAt: toIsoString(data.createdAt),
    expiresAt: toIsoString(data.expiresAt),
  };
}

export async function fetchActiveMoments24h(maxCount = 40): Promise<Moment24h[]> {
  try {
    const nowTs = Timestamp.now();
    const snap = await runIndexedQueryWithFallback(
      query(
        collection(db, 'moments'),
        where('expiresAt', '>', nowTs),
        orderBy('expiresAt', 'desc'),
        limit(maxCount)
      ),
      query(collection(db, 'moments'), limit(maxCount))
    );
    const nowMs = Date.now();
    return snap.docs
      .map((d) => mapMomentDoc(d.id, d.data() as Record<string, unknown>))
      .filter((m) => {
        if (!m.mediaId) return false;
        const exp = Date.parse(m.expiresAt);
        return Number.isFinite(exp) && exp > nowMs;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'moments');
  }
}

export async function createMoment24h(
  user: UserProfile,
  params: {
    file: Blob;
    caption: string;
    mood: MoodId | null;
  }
): Promise<Moment24h> {
  const cleanCaption = (params.caption || '').trim().slice(0, 180);
  const safeMood = params.mood && params.mood in MOOD_MAP ? params.mood : null;

  const media = await uploadImageAssetToFirestore({
    file: params.file,
    originalName: 'moment.webp',
    ownerId: user.id,
    kind: 'diary',
    visibility: 'public',
    maxDimension: 1080,
  });

  const momentId = generateFirestoreId();
  const expiresAtDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const expiresAtTs = Timestamp.fromDate(expiresAtDate);
  const authorName = sanitizeDisplayName(user.displayName, user.email);
  const authorAvatarId =
    typeof user.avatarId === 'string' && user.avatarId.trim() ? user.avatarId.trim() : null;

  try {
    await setDoc(doc(db, 'moments', momentId), {
      id: momentId,
      authorId: user.id,
      authorName,
      authorAvatarId,
      mediaId: media.id,
      caption: cleanCaption,
      mood: safeMood,
      createdAt: serverTimestamp(),
      expiresAt: expiresAtTs,
    });
    const fresh = await getDoc(doc(db, 'moments', momentId));
    return fresh.exists()
      ? mapMomentDoc(fresh.id, fresh.data() as Record<string, unknown>)
      : {
          id: momentId,
          authorId: user.id,
          authorName,
          authorAvatarId,
          mediaId: media.id,
          caption: cleanCaption,
          mood: safeMood,
          createdAt: new Date().toISOString(),
          expiresAt: expiresAtDate.toISOString(),
        };
  } catch (err) {
    await deleteDoc(doc(db, 'media', media.id)).catch(() => {});
    handleFirestoreError(err, OperationType.CREATE, `moments/${momentId}`);
  }
}

export async function deleteMoment24h(moment: Moment24h): Promise<void> {
  try {
    await deleteDoc(doc(db, 'moments', moment.id));
    if (moment.mediaId) {
      await deleteDoc(doc(db, 'media', moment.mediaId)).catch(() => {});
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `moments/${moment.id}`);
  }
}

function mapProfileQuestionDoc(id: string, data: Record<string, unknown>): ProfileQuestion {
  const isAnonymous = Boolean(data.isAnonymous);
  return {
    id,
    recipientId: String(data.recipientId || ''),
    senderId: String(data.senderId || ''),
    senderName: isAnonymous
      ? 'Ẩn danh'
      : sanitizeDisplayName(typeof data.senderName === 'string' ? data.senderName : 'Thành viên'),
    senderAvatarId: isAnonymous ? null : typeof data.senderAvatarId === 'string' ? data.senderAvatarId : null,
    isAnonymous,
    questionText: typeof data.questionText === 'string' ? data.questionText : '',
    answerText: typeof data.answerText === 'string' ? data.answerText : '',
    isPublic: Boolean(data.isPublic),
    createdAt: toIsoString(data.createdAt),
    answeredAt: data.answeredAt ? toIsoString(data.answeredAt) : null,
  };
}

export async function fetchProfileQuestions(
  targetUserId: string,
  viewerId?: string | null
): Promise<ProfileQuestion[]> {
  try {
    if (viewerId && viewerId === targetUserId) {
      const snap = await runIndexedQueryWithFallback(
        query(
          collection(db, 'profileQuestions'),
          where('recipientId', '==', targetUserId),
          orderBy('createdAt', 'desc'),
          limit(60)
        ),
        query(
          collection(db, 'profileQuestions'),
          where('recipientId', '==', targetUserId),
          limit(60)
        )
      );
      return snap.docs
        .map((d) => mapProfileQuestionDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }

    const snap = await runIndexedQueryWithFallback(
      query(
        collection(db, 'profileQuestions'),
        where('recipientId', '==', targetUserId),
        where('isPublic', '==', true),
        orderBy('answeredAt', 'desc'),
        limit(40)
      ),
      query(
        collection(db, 'profileQuestions'),
        where('recipientId', '==', targetUserId),
        where('isPublic', '==', true),
        limit(40)
      )
    );
    return snap.docs
      .map((d) => mapProfileQuestionDoc(d.id, d.data() as Record<string, unknown>))
      .filter((q) => q.answerText.trim().length > 0)
      .sort((a, b) => (b.answeredAt || b.createdAt).localeCompare(a.answeredAt || a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'profileQuestions');
  }
}

export async function sendProfileQuestion(params: {
  recipientId: string;
  sender: UserProfile;
  questionText: string;
  isAnonymous: boolean;
}): Promise<ProfileQuestion> {
  if (!params.recipientId || params.recipientId === params.sender.id) {
    throw new Error('Bạn không thể tự gửi câu hỏi cho chính mình.');
  }
  const cleanText = (params.questionText || '').trim().slice(0, 400);
  if (cleanText.length < 3) {
    throw new Error('Câu hỏi cần tối thiểu 3 ký tự.');
  }

  const questionId = generateFirestoreId();
  const senderName = params.isAnonymous
    ? 'Ẩn danh'
    : sanitizeDisplayName(params.sender.displayName, params.sender.email);
  const senderAvatarId = params.isAnonymous
    ? null
    : typeof params.sender.avatarId === 'string' && params.sender.avatarId.trim()
      ? params.sender.avatarId.trim()
      : null;

  try {
    await setDoc(doc(db, 'profileQuestions', questionId), {
      id: questionId,
      recipientId: params.recipientId,
      senderId: params.sender.id,
      senderName,
      senderAvatarId,
      isAnonymous: Boolean(params.isAnonymous),
      questionText: cleanText,
      answerText: '',
      isPublic: false,
      createdAt: serverTimestamp(),
      answeredAt: null,
    });
    const fresh = await getDoc(doc(db, 'profileQuestions', questionId));
    return fresh.exists()
      ? mapProfileQuestionDoc(fresh.id, fresh.data() as Record<string, unknown>)
      : {
          id: questionId,
          recipientId: params.recipientId,
          senderId: params.sender.id,
          senderName,
          senderAvatarId,
          isAnonymous: Boolean(params.isAnonymous),
          questionText: cleanText,
          answerText: '',
          isPublic: false,
          createdAt: new Date().toISOString(),
          answeredAt: null,
        };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `profileQuestions/${questionId}`);
  }
}

export async function answerProfileQuestion(
  questionId: string,
  params: { answerText: string; isPublic: boolean }
): Promise<ProfileQuestion> {
  const cleanAnswer = (params.answerText || '').trim().slice(0, 1000);
  if (!cleanAnswer) {
    throw new Error('Vui lòng nhập câu trả lời trước khi lưu.');
  }
  const ref = doc(db, 'profileQuestions', questionId);
  try {
    await updateDoc(ref, {
      answerText: cleanAnswer,
      isPublic: Boolean(params.isPublic),
      answeredAt: serverTimestamp(),
    });
    const fresh = await getDoc(ref);
    if (!fresh.exists()) {
      throw new Error('Không tìm thấy câu hỏi.');
    }
    return mapProfileQuestionDoc(fresh.id, fresh.data() as Record<string, unknown>);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `profileQuestions/${questionId}`);
  }
}

export async function deleteProfileQuestion(questionId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'profileQuestions', questionId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `profileQuestions/${questionId}`);
  }
}
