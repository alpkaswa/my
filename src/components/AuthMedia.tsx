import { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { fetchMediaImageUrl } from '../lib/firebaseMedia';

interface ProtectedImageProps {
  mediaId: string;
  alt: string;
  className?: string;
  thumb?: boolean;
}

export function ProtectedImage({ mediaId, alt, className = '', thumb = false }: ProtectedImageProps) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    let active = true;
    setFailed(false);
    setLoaded(false);
    setSrc(null);

    fetchMediaImageUrl(mediaId, { thumb })
      .then((url) => {
        if (!active) return;
        if (url) {
          setSrc(url);
        } else {
          setFailed(true);
        }
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
    };
  }, [mediaId, thumb]);

  useEffect(() => {
    const img = imgRef.current;
    if (!src || !img) return;
    if (img.complete) {
      if (img.naturalWidth > 0) {
        setLoaded(true);
      } else {
        setFailed(true);
      }
    }
  }, [src]);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#EBF0ED] dark:bg-[#222B28] text-[#52605A] dark:text-[#9EB0A8] p-4 ${className}`}
      >
        <ImageIcon className="w-6 h-6 mb-1.5 opacity-60" />
        <span className="text-xs text-center truncate max-w-full">{alt}</span>
      </div>
    );
  }

  if (!src) {
    return (
      <div
        className={`animate-pulse bg-[#EBF0ED] dark:bg-[#222B28] ${className}`}
        aria-label={alt}
      />
    );
  }

  return (
    <img
      ref={imgRef}
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      decoding="async"
      onLoad={() => setLoaded(true)}
      onError={() => setFailed(true)}
      className={`${className} transition-opacity duration-200 ${loaded ? 'opacity-100' : 'opacity-0'}`}
    />
  );
}

export function PublicMediaImage({ mediaId, alt, className = '', thumb = false }: ProtectedImageProps) {
  return <ProtectedImage mediaId={mediaId} alt={alt} className={className} thumb={thumb} />;
}

interface UserAvatarProps {
  avatarId: string | null | undefined;
  name: string;
  sizeClass?: string;
  thumb?: boolean;
  useProtected?: boolean;
  className?: string;
}

export function UserAvatar({
  avatarId,
  name,
  sizeClass = 'w-10 h-10',
  thumb = true,
  className = '',
}: UserAvatarProps) {
  return (
    <span
      className={`inline-block rounded-full overflow-hidden bg-[#EBF0ED] dark:bg-[#222B28] border border-[#DCE4DF] dark:border-[#2B3632] shrink-0 ${sizeClass} ${className}`}
    >
      {avatarId ? (
        <ProtectedImage
          mediaId={avatarId}
          alt={name}
          thumb={thumb}
          className="w-full h-full object-cover"
        />
      ) : (
        <StaticEditorialImage
          src="/src/assets/images/default_avatar_calm_1796570446601.jpg"
          alt={name}
          className="w-full h-full object-cover"
        />
      )}
    </span>
  );
}

interface StaticEditorialImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
  loading?: 'lazy' | 'eager';
}

export function StaticEditorialImage({
  src,
  alt,
  className = '',
  fallbackTitle = 'Góc Riêng',
  loading,
}: StaticEditorialImageProps) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setFailed(false);
    const img = imgRef.current;
    if (img && img.complete) {
      if (img.naturalWidth > 0) {
        setLoaded(true);
      } else {
        setLoaded(false);
        setFailed(true);
      }
    } else {
      setLoaded(false);
    }
  }, [src]);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#EBF0ED] to-[#DCE4DF] dark:from-[#1E2623] dark:to-[#161D1B] text-[#52605A] dark:text-[#9EB0A8] p-6 ${className}`}
      >
        <span className="font-serif-display italic text-lg">{fallbackTitle}</span>
      </div>
    );
  }

  return (
    <img
      ref={imgRef}
      src={src}
      alt={alt}
      loading={loading}
      referrerPolicy="no-referrer"
      decoding="async"
      onLoad={() => setLoaded(true)}
      onError={() => setFailed(true)}
      className={`${className} transition-opacity duration-200 ${loaded ? 'opacity-100' : 'opacity-0'}`}
    />
  );
}
