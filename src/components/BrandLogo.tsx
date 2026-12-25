import { memo, useId } from 'react';
import { PublicMediaImage } from './AuthMedia';

interface BrandLogoProps {
  logoMediaId?: string | null;
  siteName?: string;
  sizeClass?: string;
  className?: string;
}

export const BrandLogoMark = memo(function BrandLogoMark({
  sizeClass = 'w-7 h-7',
  className = '',
}: {
  sizeClass?: string;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const bgId = `gr-bg-${uid}`;
  const leafId = `gr-leaf-${uid}`;

  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`${sizeClass} shrink-0 select-none ${className}`}
    >
      <defs>
        <linearGradient id={bgId} x1="3" y1="2" x2="29" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#588D7B" />
          <stop offset="100%" stopColor="#3B6657" />
        </linearGradient>
        <linearGradient id={leafId} x1="12" y1="15" x2="20" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#5D9883" />
          <stop offset="100%" stopColor="#3E6B5C" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="30" height="30" rx="8.5" fill={`url(#${bgId})`} />
      <rect
        x="1.5"
        y="1.5"
        width="29"
        height="29"
        rx="8"
        stroke="#FFFFFF"
        strokeOpacity="0.18"
        strokeWidth="1"
      />
      {/* Minimalist folded-corner journal sheet */}
      <path
        d="M9.5 7.25H18.2L22.75 11.8V22.75C22.75 23.8546 21.8546 24.75 20.75 24.75H9.5C8.39543 24.75 7.5 23.8546 7.5 22.75V9.25C7.5 8.14543 8.39543 7.25 9.5 7.25Z"
        fill="#FAFBF9"
      />
      {/* Folded page corner */}
      <path
        d="M18.2 7.25V10.55C18.2 11.2404 18.7596 11.8 19.45 11.8H22.75L18.2 7.25Z"
        fill="#D6E2DC"
      />
      {/* Warm amber bookmark ribbon */}
      <path d="M10.75 7.25V13.4L12.35 12.15L13.95 13.4V7.25H10.75Z" fill="#D9822B" />
      {/* Quiet botanical leaf inside the page */}
      <path
        d="M12.2 21.2C12.2 17.5 14.9 15 18.8 15C18.8 18.7 16.1 21.2 12.2 21.2Z"
        fill={`url(#${leafId})`}
      />
      <path
        d="M12.2 21.2C13.9 19.5 15.8 17.8 18.4 15.4"
        stroke="#FAFBF9"
        strokeWidth="1.05"
        strokeLinecap="round"
        strokeOpacity="0.7"
      />
    </svg>
  );
});

export const BrandLogo = memo(function BrandLogo({
  logoMediaId,
  siteName = 'Góc Riêng',
  sizeClass = 'w-7 h-7',
  className = '',
}: BrandLogoProps) {
  if (logoMediaId) {
    return (
      <span
        className={`${sizeClass} rounded-lg overflow-hidden shrink-0 inline-flex items-center justify-center bg-[#EBF0ED] dark:bg-[#222B28] border border-[#DCE4DF]/70 dark:border-[#2B3632] ${className}`}
      >
        <PublicMediaImage
          mediaId={logoMediaId}
          alt={siteName}
          className="w-full h-full object-cover"
        />
      </span>
    );
  }

  return <BrandLogoMark sizeClass={sizeClass} className={className} />;
});
