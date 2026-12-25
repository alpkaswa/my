import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, ChevronRight, Maximize2, PenLine, X } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { StaticEditorialImage } from './AuthMedia';
import chillRainyWindow from '../assets/images/chill_rainy_window_1796899813295.webp';
import chillMorningDesk from '../assets/images/chill_morning_desk_1796899813139.webp';
import chillEveningLamp from '../assets/images/chill_evening_lamp_1796899815636.webp';
import chillGardenTea from '../assets/images/chill_garden_tea_1796899815257.webp';
import chillSunsetBalcony from '../assets/images/chill_sunset_balcony_1796899817118.webp';
import chillMistyForest from '../assets/images/chill_misty_forest_1796899818436.webp';

type ChillCategory = 'all' | 'morning' | 'rain_tea' | 'twilight';

export interface ChillPhotoItem {
  id: string;
  src: string;
  title: string;
  moodLabel: string;
  setting: string;
  aspectClass: string;
  category: Exclude<ChillCategory, 'all'>;
  journalPrompt: string;
}

const CHILL_PHOTOS: ChillPhotoItem[] = [
  {
    id: 'rainy-window',
    src: chillRainyWindow,
    title: 'Khung cửa sổ ngày mưa',
    moodLabel: 'Tĩnh lặng',
    setting: 'Trà ấm · Sổ tay linen',
    aspectClass: 'aspect-3/4',
    category: 'rain_tea',
    journalPrompt: 'Ngoài trời có hạt mưa nào làm lòng mình dịu lại hôm nay không?',
  },
  {
    id: 'morning-desk',
    src: chillMorningDesk,
    title: 'Nắng sớm bên bàn gỗ',
    moodLabel: 'Trong trẻo',
    setting: 'Ánh sáng tự nhiên · Lá khuynh diệp',
    aspectClass: 'aspect-4/3',
    category: 'morning',
    journalPrompt: 'Một điều giản dị giúp buổi sáng nay bắt đầu thật nhẹ nhàng.',
  },
  {
    id: 'evening-lamp',
    src: chillEveningLamp,
    title: 'Ánh đèn giấy cuối ngày',
    moodLabel: 'Ấm áp',
    setting: 'Đèn giấy · Đĩa than · Góc đọc sách',
    aspectClass: 'aspect-3/4',
    category: 'twilight',
    journalPrompt: 'Trước khi khép lại ngày dài, mình muốn cảm ơn điều gì ở bản thân?',
  },
  {
    id: 'garden-tea',
    src: chillGardenTea,
    title: 'Hiên vườn sau cơn mưa',
    moodLabel: 'An yên',
    setting: 'Hiên gỗ · Ấm gốm · Rừng trúc',
    aspectClass: 'aspect-4/3',
    category: 'rain_tea',
    journalPrompt: 'Hít một hơi thật sâu mùi đất ẩm và lá xanh sau mưa.',
  },
  {
    id: 'sunset-balcony',
    src: chillSunsetBalcony,
    title: 'Ban công chiều hoàng hôn',
    moodLabel: 'Thư thái',
    setting: 'Nắng mật · Cây xanh · Gió nhẹ',
    aspectClass: 'aspect-3/4',
    category: 'twilight',
    journalPrompt: 'Chiều muộn nhìn bầu trời chuyển sắc, có kỷ niệm nào bỗng ùa về?',
  },
  {
    id: 'misty-forest',
    src: chillMistyForest,
    title: 'Lối mòn rừng thông sớm',
    moodLabel: 'Khoan thai',
    setting: 'Sương mai · Tia nắng · Rêu xanh',
    aspectClass: 'aspect-16/9',
    category: 'morning',
    journalPrompt: 'Nếu được đi dạo một mình trong khu rừng yên tĩnh này, mình sẽ nghĩ về điều gì?',
  },
];

const CATEGORY_TABS: { id: ChillCategory; label: string }[] = [
  { id: 'all', label: 'Tất cả' },
  { id: 'morning', label: 'Buổi sáng' },
  { id: 'rain_tea', label: 'Trà & Mưa' },
  { id: 'twilight', label: 'Hoàng hôn & Tối' },
];

export const ChillGallerySection = memo(function ChillGallerySection({
  hasCustomBg,
}: {
  hasCustomBg: boolean;
}) {
  const { navigate } = useApp();
  const [category, setCategory] = useState<ChillCategory>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const visiblePhotos = useMemo(
    () => (category === 'all' ? CHILL_PHOTOS : CHILL_PHOTOS.filter((p) => p.category === category)),
    [category]
  );

  const selectedIndex = useMemo(
    () => (selectedId ? visiblePhotos.findIndex((p) => p.id === selectedId) : -1),
    [selectedId, visiblePhotos]
  );
  const selectedPhoto = selectedIndex >= 0 ? visiblePhotos[selectedIndex] : null;

  useBodyScrollLock(Boolean(selectedPhoto));

  const goStep = useCallback(
    (delta: number) => {
      if (visiblePhotos.length === 0 || selectedIndex < 0) return;
      const nextIdx = (selectedIndex + delta + visiblePhotos.length) % visiblePhotos.length;
      setSelectedId(visiblePhotos[nextIdx].id);
    },
    [selectedIndex, visiblePhotos]
  );

  useEffect(() => {
    if (!selectedPhoto) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedId(null);
      } else if (e.key === 'ArrowRight') {
        goStep(1);
      } else if (e.key === 'ArrowLeft') {
        goStep(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goStep, selectedPhoto]);

  return (
    <section
      aria-labelledby="chill-gallery-heading"
      className={
        hasCustomBg
          ? 'site-paper-sheet rounded-2xl border p-6 sm:p-8'
          : 'pt-8 border-t site-hairline'
      }
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <h2
            id="chill-gallery-heading"
            className="font-serif-display text-2xl font-semibold text-[#18221E] dark:text-[#EEF3F0]"
          >
            Góc ảnh thư giãn
          </h2>
          <p className="mt-1 text-sm text-[#52605A] dark:text-[#9EB0A8]">
            Những khung hình nhẹ nhàng gợi cảm hứng sống chậm và viết nhật ký mỗi ngày.
          </p>
        </div>

        <div
          className="flex items-center gap-1 p-1 rounded-xl bg-[#EBF0ED]/80 dark:bg-[#19201E] border site-hairline overflow-x-auto no-scrollbar self-start sm:self-auto max-w-full"
          role="tablist"
          aria-label="Lọc ảnh theo không khí"
        >
          {CATEGORY_TABS.map((tab) => {
            const active = category === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCategory(tab.id)}
                className={`relative px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'text-[#18221E] dark:text-[#EEF3F0]'
                    : 'text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="gallery-category-pill"
                    transition={{ type: 'spring', stiffness: 520, damping: 42, mass: 0.8 }}
                    className="absolute inset-0 rounded-lg bg-white dark:bg-[#222B28] shadow-xs"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Pinterest-style Masonry Columns */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={category}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="columns-1 min-[480px]:columns-2 lg:columns-3 gap-4 space-y-4"
        >
        {visiblePhotos.map((photo) => (
          <figure
            key={photo.id}
            className="break-inside-avoid rounded-2xl site-paper-sheet site-card-hover border overflow-hidden group"
          >
            <button
              type="button"
              onClick={() => setSelectedId(photo.id)}
              className="relative block w-full text-left focus-visible:outline-none"
              aria-label={`Phóng to ảnh ${photo.title}`}
            >
              <div className={`${photo.aspectClass} w-full overflow-hidden bg-[#EBF0ED] dark:bg-[#222B28]`}>
                <StaticEditorialImage
                  src={photo.src}
                  alt={`${photo.title} — ${photo.setting}`}
                  loading="eager"
                  className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.025]"
                  fallbackTitle={photo.title}
                />
              </div>

              <span
                aria-hidden="true"
                className="absolute top-3 right-3 w-8 h-8 rounded-lg bg-black/45 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200 backdrop-blur-xs"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </span>
            </button>

            <figcaption className="px-4 py-3 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-serif-display text-base font-semibold text-[#18221E] dark:text-[#EEF3F0] truncate">
                  {photo.title}
                </h3>
                <span className="text-[11px] font-medium text-[#4C7E6D] dark:text-[#62B89A] shrink-0">
                  {photo.moodLabel}
                </span>
              </div>
              <p className="text-xs text-[#6E7D76] dark:text-[#9EB0A8] truncate">
                {photo.setting}
              </p>
            </figcaption>
          </figure>
        ))}
        </motion.div>
      </AnimatePresence>

      {/* Fullscreen Lightbox Modal */}
      <AnimatePresence>
        {selectedPhoto && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setSelectedId(null)}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.98, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.98, y: 8 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-label={selectedPhoto.title}
              className="relative w-full max-w-4xl max-h-[92dvh] rounded-2xl bg-white dark:bg-[#19201E] border border-[#DCE4DF] dark:border-[#2B3632] shadow-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12"
            >
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="absolute top-3 right-3 z-20 w-10 h-10 rounded-xl bg-black/55 hover:bg-black/75 md:bg-[#EBF0ED] md:dark:bg-[#222B28] md:hover:bg-[#DDE6E1] md:dark:hover:bg-[#2B3632] text-white md:text-[#18221E] md:dark:text-[#EEF3F0] flex items-center justify-center transition-colors"
                aria-label="Đóng khung xem ảnh"
              >
                <X className="w-4 h-4" />
              </button>

              {/* Image Column */}
              <div className="md:col-span-7 bg-[#111615] flex items-center justify-center relative max-h-[54dvh] md:max-h-[84dvh] overflow-hidden">
                <StaticEditorialImage
                  src={selectedPhoto.src}
                  alt={selectedPhoto.title}
                  loading="eager"
                  className="w-full h-full max-h-[54dvh] md:max-h-[84dvh] object-contain"
                  fallbackTitle={selectedPhoto.title}
                />

                {visiblePhotos.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => goStep(-1)}
                      className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/50 hover:bg-black/70 text-white flex items-center justify-center transition-colors"
                      aria-label="Ảnh trước"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => goStep(1)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/50 hover:bg-black/70 text-white flex items-center justify-center transition-colors"
                      aria-label="Ảnh tiếp theo"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                  </>
                )}
              </div>

              {/* Editorial Info Column */}
              <div className="md:col-span-5 p-5 sm:p-7 flex flex-col justify-between gap-5 overflow-y-auto overscroll-contain">
                <div className="space-y-4 pr-8 md:pr-6">
                  <div className="flex items-center gap-2 text-xs text-[#6E7D76] dark:text-[#9EB0A8]">
                    <span className="font-medium text-[#4C7E6D] dark:text-[#62B89A]">
                      {selectedPhoto.moodLabel}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{selectedPhoto.setting}</span>
                  </div>

                  <h3 className="font-serif-display text-2xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                    {selectedPhoto.title}
                  </h3>

                  <div className="pt-3 border-t site-hairline space-y-1.5">
                    <p className="text-xs font-medium text-[#6E7D76] dark:text-[#9EB0A8]">
                      Gợi mở suy ngẫm
                    </p>
                    <p className="font-serif-display italic text-base leading-relaxed text-[#18221E] dark:text-[#EEF3F0]">
                      “{selectedPhoto.journalPrompt}”
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t site-hairline">
                  <span className="text-xs font-mono-nums text-[#6E7D76] dark:text-[#9EB0A8]">
                    {selectedIndex + 1} / {visiblePhotos.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const chosen = selectedPhoto;
                      setSelectedId(null);
                      navigate('diary', {
                        prefillPrompt: {
                          title: chosen.title,
                          content: `${chosen.journalPrompt}\n\n`,
                          moods: ['peaceful'],
                          tags: ['Cảm hứng'],
                        },
                      });
                    }}
                    className="px-4 py-2.5 min-h-[42px] rounded-xl site-btn-primary text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <PenLine className="w-3.5 h-3.5" />
                    <span>Viết nhật ký từ cảm hứng này</span>
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
});
