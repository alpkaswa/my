import { useEffect, useState } from 'react';
import { fetchMediaImageUrl } from '../lib/firebaseMedia';
import type { SiteAppearanceConfig } from '../shared/moods';

interface PageBackgroundLayerProps {
  appearance: SiteAppearanceConfig;
  scope: 'home' | 'community' | 'site';
}

export function PageBackgroundLayer({ appearance, scope }: PageBackgroundLayerProps) {
  const [imgSrc, setImgSrc] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const useCommunitySpecific = scope === 'community' && !appearance.useSharedBg;
  const shouldRenderHomeBg =
    scope === 'home' || (appearance.useSharedBg && (scope === 'community' || scope === 'site'));

  const bgType = useCommunitySpecific
    ? appearance.communityBgType
    : shouldRenderHomeBg
      ? appearance.homeBgType
      : 'default';

  const bgValue = useCommunitySpecific
    ? appearance.communityBgValue
    : shouldRenderHomeBg
      ? appearance.homeBgValue
      : '';

  const bgMediaId = useCommunitySpecific
    ? appearance.communityBgMediaId
    : shouldRenderHomeBg
      ? appearance.homeBgMediaId
      : null;

  useEffect(() => {
    let active = true;
    setImgFailed(false);
    setImgSrc(null);
    if (bgType !== 'image' || !bgMediaId) return;

    fetchMediaImageUrl(bgMediaId)
      .then((url) => {
        if (!active) return;
        if (url) setImgSrc(url);
        else setImgFailed(true);
      })
      .catch(() => {
        if (active) setImgFailed(true);
      });

    return () => {
      active = false;
    };
  }, [bgMediaId, bgType]);

  if (bgType === 'default') return null;
  if (bgType === 'image' && (!bgMediaId || imgFailed || !imgSrc)) return null;

  const brightness = Math.max(50, Math.min(130, appearance.bgBrightness ?? 100));
  const overlayOpacity = Math.max(0, Math.min(0.85, appearance.overlayOpacity ?? 0.25));
  const blurPx = Math.max(0, Math.min(12, appearance.bgBlur ?? 0));

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden transition-opacity duration-200 ease-out"
    >
      {bgType === 'image' && imgSrc ? (
        <img
          src={imgSrc}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          style={{
            filter: `brightness(${brightness}%)${blurPx > 0 ? ` blur(${blurPx}px)` : ''}`,
            transform: blurPx > 0 ? 'scale(1.03)' : undefined,
          }}
          className="w-full h-full object-cover"
        />
      ) : bgType === 'gradient' && bgValue ? (
        <div
          style={{
            background: bgValue,
            filter: `brightness(${brightness}%)`,
          }}
          className="w-full h-full"
        />
      ) : bgType === 'solid' && bgValue ? (
        <div
          style={{
            backgroundColor: bgValue,
            filter: `brightness(${brightness}%)`,
          }}
          className="w-full h-full"
        />
      ) : null}

      <div
        style={{ backgroundColor: `rgba(246, 248, 247, ${overlayOpacity})` }}
        className="absolute inset-0 dark:hidden"
      />
      <div
        style={{ backgroundColor: `rgba(17, 22, 21, ${Math.min(0.85, overlayOpacity + 0.25)})` }}
        className="absolute inset-0 hidden dark:block"
      />
    </div>
  );
}

export function getReadingWidthClass(maxWidth: 'narrow' | 'medium' | 'wide'): string {
  if (maxWidth === 'narrow') return 'max-w-xl';
  if (maxWidth === 'wide') return 'max-w-5xl';
  return 'max-w-3xl';
}
