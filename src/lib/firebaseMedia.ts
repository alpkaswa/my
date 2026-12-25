import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type { MediaAttachment } from '../shared/moods';

export type MediaAssetKind = 'avatar' | 'diary' | 'site_bg' | 'site_logo' | 'music_cover';
export type MediaVisibility = 'public' | 'private';

const MAX_IMAGE_BASE64_CHARS = 700_000;
const MAX_THUMB_BASE64_CHARS = 135_000;
const AUDIO_CHUNK_BYTES = 600 * 1024; // ~800k base64 chars, safely under 850k rule & 1MB Firestore limit
const MAX_AUDIO_SIZE_BYTES = 24 * 1024 * 1024; // ~24MB (~41 chunks)

interface CachedMediaRecord {
  dataUrl: string;
  thumbUrl: string | null;
}

const mediaCache = new Map<string, CachedMediaRecord>();
const inflightMedia = new Map<string, Promise<CachedMediaRecord | null>>();
const audioBlobUrlCache = new Map<string, string>();
const inflightAudio = new Map<string, Promise<string | null>>();

export function generateFirestoreId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}`;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 8192;
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, i + step);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUint8(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.split(',')[1] || '' : base64;
  const binary = atob(clean);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Không thể đọc dữ liệu tệp.'));
    };
    reader.onerror = () => reject(new Error('Không thể đọc dữ liệu tệp.'));
    reader.readAsDataURL(blob);
  });
}

function estimateBase64Bytes(dataUrl: string): number {
  const b64 = dataUrl.includes(',') ? dataUrl.split(',')[1] || '' : dataUrl;
  return Math.max(1, Math.floor((b64.length * 3) / 4));
}

function loadImageElement(file: Blob): Promise<{ img: HTMLImageElement; objectUrl: string }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, objectUrl });
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Không thể giải mã tệp hình ảnh.'));
    };
    img.src = objectUrl;
  });
}

function canvasToDataUrl(
  img: HTMLImageElement,
  targetW: number,
  targetH: number,
  quality: number
): { dataUrl: string; mimeType: string } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(targetW));
  canvas.height = Math.max(1, Math.round(targetH));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Trình duyệt không hỗ trợ xử lý ảnh.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  const webp = canvas.toDataURL('image/webp', quality);
  if (webp.startsWith('data:image/webp')) {
    return { dataUrl: webp, mimeType: 'image/webp' };
  }
  return { dataUrl: canvas.toDataURL('image/jpeg', quality), mimeType: 'image/jpeg' };
}

export async function compressImageForFirestore(
  file: Blob,
  opts?: { maxDimension?: number; maxChars?: number }
): Promise<{
  dataUrl: string;
  thumbDataUrl: string | null;
  mimeType: string;
  sizeBytes: number;
}> {
  const maxDim = opts?.maxDimension ?? 1440;
  const maxChars = opts?.maxChars ?? MAX_IMAGE_BASE64_CHARS;
  const { img, objectUrl } = await loadImageElement(file);

  try {
    let scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    let quality = 0.86;
    let out = canvasToDataUrl(img, img.naturalWidth * scale, img.naturalHeight * scale, quality);

    let attempts = 0;
    while (out.dataUrl.length > maxChars && attempts < 6) {
      attempts += 1;
      if (quality > 0.52) {
        quality = Number((quality - 0.12).toFixed(2));
      } else {
        scale = scale * 0.8;
      }
      out = canvasToDataUrl(img, img.naturalWidth * scale, img.naturalHeight * scale, quality);
    }

    if (out.dataUrl.length > maxChars) {
      throw new Error('Ảnh quá nặng để tối ưu hóa, vui lòng chọn ảnh nhẹ hơn.');
    }

    const thumbScale = Math.min(1, 240 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const thumb = canvasToDataUrl(
      img,
      img.naturalWidth * thumbScale,
      img.naturalHeight * thumbScale,
      0.72
    );

    return {
      dataUrl: out.dataUrl,
      thumbDataUrl: thumb.dataUrl.length <= MAX_THUMB_BASE64_CHARS ? thumb.dataUrl : null,
      mimeType: out.mimeType,
      sizeBytes: estimateBase64Bytes(out.dataUrl),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function uploadImageAssetToFirestore(params: {
  file: Blob;
  originalName: string;
  ownerId: string;
  kind: MediaAssetKind;
  visibility: MediaVisibility;
  maxDimension?: number;
}): Promise<MediaAttachment> {
  const { file, originalName, ownerId, kind, visibility, maxDimension } = params;
  const compressed = await compressImageForFirestore(file, {
    maxDimension: maxDimension ?? (kind === 'site_bg' ? 1600 : kind === 'site_logo' ? 400 : 1280),
  });

  const mediaId = generateFirestoreId();
  const safeName = (originalName || 'image').trim().slice(0, 180) || 'image';

  try {
    await setDoc(doc(db, 'media', mediaId), {
      id: mediaId,
      ownerId,
      visibility,
      kind,
      mimeType: compressed.mimeType,
      originalName: safeName,
      sizeBytes: compressed.sizeBytes,
      dataBase64: compressed.dataUrl,
      thumbBase64: compressed.thumbDataUrl,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `media/${mediaId}`);
  }

  mediaCache.set(mediaId, {
    dataUrl: compressed.dataUrl,
    thumbUrl: compressed.thumbDataUrl,
  });

  return {
    id: mediaId,
    originalName: safeName,
    mimeType: compressed.mimeType,
  };
}

export async function uploadAvatarBlobsToFirestore(params: {
  mainBlob: Blob;
  thumbBlob: Blob;
  originalName: string;
  ownerId: string;
}): Promise<MediaAttachment> {
  const mainDataUrl = await blobToDataUrl(params.mainBlob);
  const thumbDataUrl = await blobToDataUrl(params.thumbBlob);

  const finalMain =
    mainDataUrl.length <= MAX_IMAGE_BASE64_CHARS
      ? { dataUrl: mainDataUrl, mimeType: params.mainBlob.type || 'image/webp' }
      : await compressImageForFirestore(params.mainBlob, { maxDimension: 400 });

  const mediaId = generateFirestoreId();
  const safeName = (params.originalName || 'avatar').trim().slice(0, 180) || 'avatar';
  const safeThumb = thumbDataUrl.length <= MAX_THUMB_BASE64_CHARS ? thumbDataUrl : null;

  try {
    await setDoc(doc(db, 'media', mediaId), {
      id: mediaId,
      ownerId: params.ownerId,
      visibility: 'public',
      kind: 'avatar',
      mimeType: finalMain.mimeType,
      originalName: safeName,
      sizeBytes: estimateBase64Bytes(finalMain.dataUrl),
      dataBase64: finalMain.dataUrl,
      thumbBase64: safeThumb,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `media/${mediaId}`);
  }

  mediaCache.set(mediaId, {
    dataUrl: finalMain.dataUrl,
    thumbUrl: safeThumb,
  });

  return {
    id: mediaId,
    originalName: safeName,
    mimeType: finalMain.mimeType,
  };
}

export async function syncDiaryImagesVisibility(
  mediaIds: string[],
  visibility: MediaVisibility,
  allowedViewerIds?: string[] | null
): Promise<void> {
  const uniqueIds = Array.from(new Set(mediaIds.filter((id) => typeof id === 'string' && id.trim().length > 0)));
  if (uniqueIds.length === 0) return;
  const cleanViewers =
    Array.isArray(allowedViewerIds) && allowedViewerIds.length > 0
      ? Array.from(new Set(allowedViewerIds.filter(Boolean))).slice(0, 51)
      : null;

  try {
    const batch = writeBatch(db);
    uniqueIds.forEach((id) => {
      batch.update(doc(db, 'media', id), {
        visibility,
        allowedViewerIds: cleanViewers,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch {
    // Fallback per-doc in case any legacy media ID no longer exists in /media
    await Promise.all(
      uniqueIds.map((id) =>
        updateDoc(doc(db, 'media', id), {
          visibility,
          allowedViewerIds: cleanViewers,
          updatedAt: serverTimestamp(),
        }).catch(() => {})
      )
    );
  }
}

export async function deleteMediaAssetFromFirestore(mediaId: string): Promise<void> {
  if (!mediaId) return;
  mediaCache.delete(mediaId);
  try {
    await deleteDoc(doc(db, 'media', mediaId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `media/${mediaId}`);
  }
}

export async function fetchMediaImageUrl(
  mediaId: string,
  opts?: { thumb?: boolean }
): Promise<string | null> {
  if (!mediaId) return null;
  const cached = mediaCache.get(mediaId);
  if (cached) {
    return opts?.thumb && cached.thumbUrl ? cached.thumbUrl : cached.dataUrl;
  }

  let promise = inflightMedia.get(mediaId);
  if (!promise) {
    promise = (async () => {
      try {
        const snap = await getDoc(doc(db, 'media', mediaId));
        if (!snap.exists()) return null;
        const data = snap.data() as { dataBase64?: string; thumbBase64?: string | null };
        if (!data?.dataBase64) return null;
        const record: CachedMediaRecord = {
          dataUrl: data.dataBase64,
          thumbUrl: data.thumbBase64 ?? null,
        };
        if (mediaCache.size > 160) {
          const oldestKey = mediaCache.keys().next().value;
          if (oldestKey) mediaCache.delete(oldestKey);
        }
        mediaCache.set(mediaId, record);
        return record;
      } catch (err) {
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        if (msg.includes('permission') || msg.includes('insufficient')) {
          return null;
        }
        handleFirestoreError(err, OperationType.GET, `media/${mediaId}`);
      } finally {
        inflightMedia.delete(mediaId);
      }
    })();
    inflightMedia.set(mediaId, promise);
  }

  const record = await promise;
  if (!record) return null;
  return opts?.thumb && record.thumbUrl ? record.thumbUrl : record.dataUrl;
}

export function clearMediaCache(mediaId?: string): void {
  if (mediaId) {
    mediaCache.delete(mediaId);
  } else {
    mediaCache.clear();
  }
}

export async function writeChunkedAudioDocument(params: {
  collectionName: 'siteMusicTracks' | 'siteAmbientTracks' | 'voiceRecordings';
  docId: string;
  parentPayload: Record<string, unknown>;
  blob: Blob;
  onProgress?: (percent: number) => void;
}): Promise<{ chunkCount: number; totalSizeBytes: number }> {
  const { collectionName, docId, parentPayload, blob, onProgress } = params;
  if (blob.size <= 0) {
    throw new Error('Tệp âm thanh trống.');
  }
  if (blob.size > MAX_AUDIO_SIZE_BYTES) {
    throw new Error('Tệp âm thanh vượt quá giới hạn 24MB.');
  }

  onProgress?.(4);
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const chunks: { index: number; dataBase64: string }[] = [];

  for (let offset = 0, idx = 0; offset < bytes.length; offset += AUDIO_CHUNK_BYTES, idx += 1) {
    const slice = bytes.subarray(offset, Math.min(bytes.length, offset + AUDIO_CHUNK_BYTES));
    chunks.push({ index: idx, dataBase64: uint8ToBase64(slice) });
  }
  onProgress?.(12);

  const parentRef = doc(db, collectionName, docId);
  const parentDoc = {
    ...parentPayload,
    chunkCount: chunks.length,
    ...(collectionName === 'siteMusicTracks' || collectionName === 'siteAmbientTracks'
      ? { sizeBytes: bytes.length }
      : { totalSizeBytes: bytes.length }),
  };

  // Write parent doc + first batch of chunks atomically, then commit remaining batches with bounded concurrency
  const CHUNKS_PER_BATCH = 4;
  const UPLOAD_CONCURRENCY = 2;
  let firstBatchCommitted = false;
  try {
    const firstSlice = chunks.slice(0, CHUNKS_PER_BATCH);
    const firstBatch = writeBatch(db);
    firstBatch.set(parentRef, parentDoc);
    for (const chunk of firstSlice) {
      firstBatch.set(doc(db, collectionName, docId, 'chunks', String(chunk.index)), chunk);
    }
    await firstBatch.commit();
    firstBatchCommitted = true;

    let completedChunks = firstSlice.length;
    onProgress?.(Math.min(98, 12 + Math.round((completedChunks / chunks.length) * 86)));

    if (chunks.length > CHUNKS_PER_BATCH) {
      const remainingSlices: { index: number; dataBase64: string }[][] = [];
      for (let i = CHUNKS_PER_BATCH; i < chunks.length; i += CHUNKS_PER_BATCH) {
        remainingSlices.push(chunks.slice(i, i + CHUNKS_PER_BATCH));
      }

      let cursor = 0;
      const workers = Array.from(
        { length: Math.min(UPLOAD_CONCURRENCY, remainingSlices.length) },
        async () => {
          while (cursor < remainingSlices.length) {
            const sliceIdx = cursor;
            cursor += 1;
            const slice = remainingSlices[sliceIdx];
            const batch = writeBatch(db);
            for (const chunk of slice) {
              batch.set(doc(db, collectionName, docId, 'chunks', String(chunk.index)), chunk);
            }
            await batch.commit();
            completedChunks += slice.length;
            onProgress?.(Math.min(99, 12 + Math.round((completedChunks / chunks.length) * 87)));
          }
        }
      );
      await Promise.all(workers);
    }

    onProgress?.(100);
  } catch (err) {
    if (firstBatchCommitted) {
      await deleteChunkedAudioDocument(collectionName, docId, {
        knownChunkCount: chunks.length,
      }).catch(() => {});
    }
    handleFirestoreError(err, OperationType.WRITE, `${collectionName}/${docId}`);
  }

  return { chunkCount: chunks.length, totalSizeBytes: bytes.length };
}

export async function fetchChunkedAudioBlobUrl(params: {
  collectionName: 'siteMusicTracks' | 'siteAmbientTracks' | 'voiceRecordings';
  docId: string;
  mimeType: string;
}): Promise<string | null> {
  const { collectionName, docId, mimeType } = params;
  const cacheKey = `${collectionName}:${docId}`;
  const existingUrl = audioBlobUrlCache.get(cacheKey);
  if (existingUrl) return existingUrl;

  let pending = inflightAudio.get(cacheKey);
  if (!pending) {
    pending = (async () => {
      try {
        const chunksQ = query(
          collection(db, collectionName, docId, 'chunks'),
          orderBy('index', 'asc'),
          limit(120)
        );
        const snap = await getDocs(chunksQ);
        if (snap.empty) return null;

        const parts = snap.docs
          .map((d) => d.data() as { index: number; dataBase64: string })
          .sort((a, b) => a.index - b.index)
          .map((c) => base64ToUint8(c.dataBase64));

        const blobParts = parts.map((p) => p.slice().buffer);
        const blob = new Blob(blobParts, { type: mimeType || 'audio/mpeg' });
        const url = URL.createObjectURL(blob);
        audioBlobUrlCache.set(cacheKey, url);
        return url;
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, `${collectionName}/${docId}/chunks`);
      } finally {
        inflightAudio.delete(cacheKey);
      }
    })();
    inflightAudio.set(cacheKey, pending);
  }

  return pending;
}

export async function deleteChunkedAudioDocument(
  collectionName: 'siteMusicTracks' | 'siteAmbientTracks' | 'voiceRecordings',
  docId: string,
  opts?: { knownChunkCount?: number }
): Promise<void> {
  const cacheKey = `${collectionName}:${docId}`;
  const cached = audioBlobUrlCache.get(cacheKey);
  if (cached) {
    URL.revokeObjectURL(cached);
    audioBlobUrlCache.delete(cacheKey);
  }
  inflightAudio.delete(cacheKey);

  try {
    const parentRef = doc(db, collectionName, docId);
    let chunkCount =
      typeof opts?.knownChunkCount === 'number' && opts.knownChunkCount > 0
        ? Math.round(opts.knownChunkCount)
        : 0;

    if (chunkCount <= 0) {
      const parentSnap = await getDoc(parentRef);
      if (!parentSnap.exists()) return;
      const data = parentSnap.data() as Record<string, unknown>;
      if (typeof data.chunkCount === 'number' && data.chunkCount > 0) {
        chunkCount = Math.round(data.chunkCount);
      }
    }

    if (chunkCount > 0 && chunkCount <= 450) {
      // Deterministic chunk IDs ("0".."chunkCount-1") allow atomic batch delete with 0 chunk downloads
      const batch = writeBatch(db);
      for (let i = 0; i < chunkCount; i += 1) {
        batch.delete(doc(db, collectionName, docId, 'chunks', String(i)));
      }
      batch.delete(parentRef);
      await batch.commit();
      return;
    }

    // Legacy fallback if chunkCount was missing
    const chunksSnap = await getDocs(
      query(collection(db, collectionName, docId, 'chunks'), limit(120))
    );
    const batch = writeBatch(db);
    chunksSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(parentRef);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${collectionName}/${docId}`);
  }
}
