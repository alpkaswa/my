import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Camera, RotateCcw, Trash2, Upload, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { deleteMediaAssetFromFirestore, uploadAvatarBlobsToFirestore } from '../lib/firebaseMedia';
import { updateMyAvatar } from '../lib/firebaseService';
import { UserAvatar } from './AuthMedia';

const VIEW_SIZE = 260;
const AVATAR_OUTPUT_SIZE = 400;
const THUMB_OUTPUT_SIZE = 128;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

interface ImageDimensions {
  width: number;
  height: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function renderCroppedBlob(
  img: HTMLImageElement,
  outSize: number,
  scaledW: number,
  scaledH: number,
  panX: number,
  panY: number,
  quality: number
): Promise<{ blob: Blob; ext: string; mime: string }> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    canvas.width = outSize;
    canvas.height = outSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      reject(new Error('Trình duyệt không hỗ trợ xử lý hình ảnh.'));
      return;
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const ratio = outSize / VIEW_SIZE;
    const drawX = ((VIEW_SIZE - scaledW) / 2 + panX) * ratio;
    const drawY = ((VIEW_SIZE - scaledH) / 2 + panY) * ratio;
    const drawW = scaledW * ratio;
    const drawH = scaledH * ratio;

    ctx.drawImage(img, drawX, drawY, drawW, drawH);

    canvas.toBlob(
      (webpBlob) => {
        if (webpBlob && webpBlob.type === 'image/webp') {
          resolve({ blob: webpBlob, ext: 'webp', mime: 'image/webp' });
          return;
        }
        canvas.toBlob(
          (jpgBlob) => {
            if (!jpgBlob) {
              reject(new Error('Không thể xuất ảnh đã cắt.'));
              return;
            }
            resolve({ blob: jpgBlob, ext: 'jpg', mime: 'image/jpeg' });
          },
          'image/jpeg',
          quality
        );
      },
      'image/webp',
      quality
    );
  });
}

export function AvatarCropModal() {
  const { user, avatarModalOpen, closeAvatarModal, updateUserState, showToast } = useApp();

  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [sourceName, setSourceName] = useState('avatar');
  const [naturalDims, setNaturalDims] = useState<ImageDimensions | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const loadedImgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef<{
    pointerX: number;
    pointerY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const clearSelectedSource = useCallback(() => {
    setSourceUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setNaturalDims(null);
    loadedImgRef.current = null;
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setErrorMsg(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, []);

  useEffect(() => {
    if (!avatarModalOpen) {
      clearSelectedSource();
    }
  }, [avatarModalOpen, clearSelectedSource]);

  useBodyScrollLock(avatarModalOpen && Boolean(user));

  useEffect(() => {
    if (!avatarModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving && !removing) {
        closeAvatarModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [avatarModalOpen, closeAvatarModal, removing, saving]);

  if (!user) return null;

  const baseScale = naturalDims
    ? Math.max(VIEW_SIZE / naturalDims.width, VIEW_SIZE / naturalDims.height)
    : 1;
  const scaledW = naturalDims ? naturalDims.width * baseScale * zoom : VIEW_SIZE;
  const scaledH = naturalDims ? naturalDims.height * baseScale * zoom : VIEW_SIZE;
  const maxPanX = Math.max(0, (scaledW - VIEW_SIZE) / 2);
  const maxPanY = Math.max(0, (scaledH - VIEW_SIZE) / 2);
  const clampedPanX = clamp(pan.x, -maxPanX, maxPanX);
  const clampedPanY = clamp(pan.y, -maxPanY, maxPanY);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);

    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      setErrorMsg('Vui lòng chọn ảnh định dạng JPG, PNG hoặc WEBP.');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setErrorMsg('Dung lượng ảnh tối đa là 5MB. Vui lòng chọn ảnh nhẹ hơn.');
      e.target.value = '';
      return;
    }

    const nextUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        URL.revokeObjectURL(nextUrl);
        setErrorMsg('Không thể đọc kích thước của hình ảnh này.');
        return;
      }
      loadedImgRef.current = img;
      setSourceUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
      setSourceName(file.name.replace(/\.[^/.]+$/, '') || 'avatar');
      setNaturalDims({ width: img.naturalWidth, height: img.naturalHeight });
      setZoom(1);
      setPan({ x: 0, y: 0 });
    };
    img.onerror = () => {
      URL.revokeObjectURL(nextUrl);
      setErrorMsg('Tệp ảnh bị hỏng hoặc trình duyệt không đọc được.');
    };
    img.src = nextUrl;
  };

  const applyZoom = (nextZoomRaw: number) => {
    const nextZoom = clamp(nextZoomRaw, 1, 3);
    setZoom(nextZoom);
    if (naturalDims) {
      const nextW = naturalDims.width * baseScale * nextZoom;
      const nextH = naturalDims.height * baseScale * nextZoom;
      const nextMaxX = Math.max(0, (nextW - VIEW_SIZE) / 2);
      const nextMaxY = Math.max(0, (nextH - VIEW_SIZE) / 2);
      setPan((prev) => ({
        x: clamp(prev.x, -nextMaxX, nextMaxX),
        y: clamp(prev.y, -nextMaxY, nextMaxY),
      }));
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!naturalDims) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragStartRef.current = {
      pointerX: e.clientX,
      pointerY: e.clientY,
      originX: clampedPanX,
      originY: clampedPanY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.pointerX;
    const dy = e.clientY - dragStartRef.current.pointerY;
    setPan({
      x: clamp(dragStartRef.current.originX + dx, -maxPanX, maxPanX),
      y: clamp(dragStartRef.current.originY + dy, -maxPanY, maxPanY),
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragging) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
    setDragging(false);
    dragStartRef.current = null;
  };

  const handleSaveCroppedAvatar = async () => {
    const img = loadedImgRef.current;
    if (!img || !naturalDims) return;
    setSaving(true);
    setErrorMsg(null);
    const prevAvatarId = user.avatarId;
    try {
      const [mainOut, thumbOut] = await Promise.all([
        renderCroppedBlob(img, AVATAR_OUTPUT_SIZE, scaledW, scaledH, clampedPanX, clampedPanY, 0.9),
        renderCroppedBlob(img, THUMB_OUTPUT_SIZE, scaledW, scaledH, clampedPanX, clampedPanY, 0.84),
      ]);

      const uploaded = await uploadAvatarBlobsToFirestore({
        mainBlob: mainOut.blob,
        thumbBlob: thumbOut.blob,
        originalName: `${sourceName}.${mainOut.ext}`,
        ownerId: user.id,
      });

      const updatedUser = await updateMyAvatar(user.id, uploaded.id);
      updateUserState(updatedUser);
      if (prevAvatarId && prevAvatarId !== uploaded.id) {
        void deleteMediaAssetFromFirestore(prevAvatarId).catch(() => {});
      }
      showToast('Đã cập nhật ảnh đại diện.', 'success');
      closeAvatarModal();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể lưu ảnh đại diện.';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setRemoving(true);
    setErrorMsg(null);
    const prevAvatarId = user.avatarId;
    try {
      const updatedUser = await updateMyAvatar(user.id, null);
      updateUserState(updatedUser);
      if (prevAvatarId) {
        void deleteMediaAssetFromFirestore(prevAvatarId).catch(() => {});
      }
      showToast('Đã xóa ảnh hiện tại và khôi phục ảnh mặc định.', 'success');
      closeAvatarModal();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể đặt lại ảnh đại diện.';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setRemoving(false);
    }
  };

  const renderMiniPreview = (sizePx: number) => {
    const scaleRatio = sizePx / VIEW_SIZE;
    return (
      <div
        className="relative rounded-full overflow-hidden border border-[#DCE4DF] dark:border-[#2B3632] bg-[#EBF0ED] dark:bg-[#222B28] shrink-0"
        style={{ width: sizePx, height: sizePx }}
      >
        {sourceUrl && (
          <img
            src={sourceUrl}
            alt="Xem trước ảnh đại diện"
            draggable={false}
            style={{
              position: 'absolute',
              maxWidth: 'none',
              width: scaledW * scaleRatio,
              height: scaledH * scaleRatio,
              left: ((VIEW_SIZE - scaledW) / 2 + clampedPanX) * scaleRatio,
              top: ((VIEW_SIZE - scaledH) / 2 + clampedPanY) * scaleRatio,
            }}
          />
        )}
      </div>
    );
  };

  return (
    <AnimatePresence>
      {avatarModalOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
          onClick={() => !saving && !removing && closeAvatarModal()}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.98, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 10 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="avatar-modal-title"
            className="w-full max-w-lg max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#19201E] border border-[#DCE4DF] dark:border-[#2B3632] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-7 shadow-2xl space-y-5"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2
                  id="avatar-modal-title"
                  className="font-serif-display text-2xl font-semibold text-[#18221E] dark:text-[#EEF3F0]"
                >
                  Ảnh đại diện cá nhân
                </h2>
                <p className="mt-1 text-xs text-[#52605A] dark:text-[#9EB0A8]">
                  Chọn ảnh JPG, PNG hoặc WEBP (tối đa 5MB) và căn chỉnh trong khung tròn.
                </p>
              </div>
              <button
                type="button"
                disabled={saving || removing}
                onClick={closeAvatarModal}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] disabled:opacity-50"
                aria-label="Đóng cửa sổ"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />

            {errorMsg && (
              <div className="px-4 py-3 rounded-xl bg-[#FDF5F4] dark:bg-[#332020] border border-[#ECCAC7] dark:border-[#543130] text-xs text-[#B55654] dark:text-[#E58E87]">
                {errorMsg}
              </div>
            )}

            {!sourceUrl ? (
              /* Step 1: Current avatar & actions */
              <div className="py-4 flex flex-col items-center text-center space-y-5">
                <UserAvatar
                  avatarId={user.avatarId}
                  name={user.displayName}
                  sizeClass="w-32 h-32"
                  thumb={false}
                  useProtected
                />

                <div className="space-y-1">
                  <p className="text-sm font-medium text-[#18221E] dark:text-[#EEF3F0]">
                    {user.displayName}
                  </p>
                  <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">
                    {user.avatarId
                      ? 'Ảnh đại diện hiện tại được hiển thị đồng bộ trên toàn bộ Góc Riêng.'
                      : 'Bạn đang sử dụng ảnh đại diện mặc định.'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3 w-full pt-1">
                  <button
                    type="button"
                    disabled={removing}
                    onClick={() => fileInputRef.current?.click()}
                    className="px-5 py-2.5 min-h-[44px] rounded-xl site-btn-primary text-sm font-medium inline-flex items-center gap-2 transition-all active:scale-[0.98]"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Chọn ảnh từ thiết bị</span>
                  </button>

                  {user.avatarId && (
                    <button
                      type="button"
                      disabled={removing}
                      onClick={handleRemoveAvatar}
                      className="px-4 py-2.5 min-h-[44px] rounded-xl border border-[#ECCAC7] dark:border-[#543130] text-xs font-medium text-[#B55654] dark:text-[#E58E87] hover:bg-[#FDF5F4] dark:hover:bg-[#332020] inline-flex items-center gap-1.5 disabled:opacity-60"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{removing ? 'Đang khôi phục...' : 'Xóa & dùng ảnh mặc định'}</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              /* Step 2: Interactive Circular Crop & Zoom */
              <div className="space-y-5">
                <div className="flex flex-col sm:flex-row items-center justify-center gap-6">
                  {/* Crop Viewport */}
                  <div
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                    onWheel={(e) => {
                      e.preventDefault();
                      applyZoom(zoom + (e.deltaY < 0 ? 0.12 : -0.12));
                    }}
                    className="relative overflow-hidden rounded-2xl bg-[#111615] select-none touch-none cursor-grab active:cursor-grabbing border border-[#DCE4DF] dark:border-[#2B3632] shrink-0"
                    style={{ width: VIEW_SIZE, height: VIEW_SIZE }}
                    aria-label="Khung cắt ảnh đại diện hình tròn. Kéo để di chuyển ảnh."
                  >
                    <img
                      src={sourceUrl}
                      alt="Vùng cắt ảnh đại diện"
                      draggable={false}
                      style={{
                        position: 'absolute',
                        maxWidth: 'none',
                        width: scaledW,
                        height: scaledH,
                        left: (VIEW_SIZE - scaledW) / 2 + clampedPanX,
                        top: (VIEW_SIZE - scaledH) / 2 + clampedPanY,
                      }}
                    />

                    {/* Circular Cutout Overlay */}
                    <svg
                      viewBox={`0 0 ${VIEW_SIZE} ${VIEW_SIZE}`}
                      className="pointer-events-none absolute inset-0 w-full h-full"
                      aria-hidden="true"
                    >
                      <defs>
                        <mask id="avatar-circle-mask">
                          <rect width={VIEW_SIZE} height={VIEW_SIZE} fill="white" />
                          <circle
                            cx={VIEW_SIZE / 2}
                            cy={VIEW_SIZE / 2}
                            r={VIEW_SIZE / 2 - 2}
                            fill="black"
                          />
                        </mask>
                      </defs>
                      <rect
                        width={VIEW_SIZE}
                        height={VIEW_SIZE}
                        fill="rgba(18, 17, 15, 0.58)"
                        mask="url(#avatar-circle-mask)"
                      />
                      <circle
                        cx={VIEW_SIZE / 2}
                        cy={VIEW_SIZE / 2}
                        r={VIEW_SIZE / 2 - 2}
                        fill="none"
                        stroke="rgba(255,255,255,0.88)"
                        strokeWidth="2"
                      />
                    </svg>
                  </div>

                  {/* Live Circular Previews */}
                  <div className="flex sm:flex-col items-center gap-4 text-center">
                    <div className="flex flex-col items-center gap-1.5">
                      {renderMiniPreview(72)}
                      <span className="text-[11px] text-[#52605A] dark:text-[#9EB0A8]">
                        Hồ sơ
                      </span>
                    </div>
                    <div className="flex flex-col items-center gap-1.5">
                      {renderMiniPreview(40)}
                      <span className="text-[11px] text-[#52605A] dark:text-[#9EB0A8]">
                        Bài viết & Menu
                      </span>
                    </div>
                  </div>
                </div>

                {/* Zoom & Reset Controls */}
                <div className="p-4 rounded-2xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] space-y-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => applyZoom(zoom - 0.15)}
                      disabled={zoom <= 1}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-[#DCE4DF] dark:border-[#2B3632] text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] disabled:opacity-40"
                      aria-label="Thu nhỏ"
                    >
                      <ZoomOut className="w-4 h-4" />
                    </button>
                    <input
                      type="range"
                      min={1}
                      max={3}
                      step={0.02}
                      value={zoom}
                      onChange={(e) => applyZoom(Number(e.target.value))}
                      className="flex-1 h-1.5 accent-[#4C7E6D] cursor-pointer"
                      aria-label="Phóng to hoặc thu nhỏ ảnh"
                    />
                    <button
                      type="button"
                      onClick={() => applyZoom(zoom + 0.15)}
                      disabled={zoom >= 3}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-[#DCE4DF] dark:border-[#2B3632] text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] disabled:opacity-40"
                      aria-label="Phóng to"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between text-xs text-[#52605A] dark:text-[#9EB0A8]">
                    <span>Kéo ảnh trong khung để căn chỉnh vị trí</span>
                    <button
                      type="button"
                      onClick={() => {
                        setZoom(1);
                        setPan({ x: 0, y: 0 });
                      }}
                      className="inline-flex items-center gap-1 text-[#4C7E6D] dark:text-[#62B89A] font-medium hover:underline"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Căn giữa</span>
                    </button>
                  </div>
                </div>

                {/* Footer Actions */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => fileInputRef.current?.click()}
                    className="px-4 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4DF] dark:border-[#2B3632] text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28] inline-flex items-center gap-1.5"
                  >
                    <Camera className="w-4 h-4 text-[#6E7D76] dark:text-[#9EB0A8]" />
                    <span>Chọn ảnh khác</span>
                  </button>

                  <div className="flex items-center gap-2 ml-auto">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={clearSelectedSource}
                      className="px-4 py-2.5 min-h-[44px] rounded-xl text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28]"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleSaveCroppedAvatar}
                      className="px-5 py-2.5 min-h-[44px] rounded-xl site-btn-primary text-xs font-medium inline-flex items-center gap-2 transition-all active:scale-[0.98] disabled:opacity-60"
                    >
                      <span>{saving ? 'Đang lưu...' : 'Lưu ảnh đại diện'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
