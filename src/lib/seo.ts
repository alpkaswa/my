import type { PageId } from '../contexts/AppContext';

export const DEFAULT_SEO_DESCRIPTION =
  'Viết nhật ký riêng tư, ghi âm giọng nói, theo dõi cảm xúc, nghe nhạc thư giãn và dạo Khu Vườn An Yên 3D tại Góc Riêng – My Private Space.';

interface PageSeoMeta {
  title: (siteName: string) => string;
  description: string;
  robots: string;
}

const PAGE_SEO_META: Record<PageId, PageSeoMeta> = {
  home: {
    title: (siteName) => `${siteName} – My Private Space | Nhật ký & Chữa lành`,
    description: DEFAULT_SEO_DESCRIPTION,
    robots: 'index, follow, max-image-preview:large',
  },
  community: {
    title: (siteName) => `Cộng đồng chia sẻ – ${siteName}`,
    description:
      'Đọc những trang nhật ký chân thực, tản văn nhẹ nhàng và tìm thấy sự đồng cảm trong không gian cộng đồng Góc Riêng.',
    robots: 'index, follow, max-image-preview:large',
  },
  sanctuary3d: {
    title: (siteName) => `Khu Vườn An Yên 3D – ${siteName}`,
    description:
      'Thư giãn trong không gian 3D Khu Vườn An Yên bên hồ sen, bàn trà và ánh đèn dịu nhẹ đồng điệu cùng cảm xúc của bạn.',
    robots: 'index, follow, max-image-preview:large',
  },
  diary: {
    title: (siteName) => `Viết nhật ký – ${siteName}`,
    description: 'Ghi lại suy nghĩ, cảm xúc và khoảnh khắc trong ngày tại Góc Riêng.',
    robots: 'noindex, nofollow',
  },
  voice: {
    title: (siteName) => `Nhật ký giọng nói – ${siteName}`,
    description: 'Ghi âm tâm sự bằng giọng nói và lưu giữ kỷ niệm âm thanh riêng tư.',
    robots: 'noindex, nofollow',
  },
  dashboard: {
    title: (siteName) => `Thống kê cảm xúc – ${siteName}`,
    description: 'Theo dõi nhịp điệu tâm trạng theo ngày, tuần, tháng và năm.',
    robots: 'noindex, nofollow',
  },
  memories: {
    title: (siteName) => `Kỷ niệm cá nhân – ${siteName}`,
    description: 'Xem lại nhật ký đã lưu và những kỷ niệm ngày này năm xưa.',
    robots: 'noindex, nofollow',
  },
  profile: {
    title: (siteName) => `Trang cá nhân – ${siteName}`,
    description: 'Hồ sơ và những bài viết chia sẻ công khai tại Góc Riêng.',
    robots: 'index, follow',
  },
  account: {
    title: (siteName) => `Tài khoản & Sao lưu – ${siteName}`,
    description: 'Quản lý hồ sơ cá nhân, giao diện và sao lưu nhật ký riêng tư.',
    robots: 'noindex, nofollow',
  },
  admin: {
    title: (siteName) => `Quản trị website – ${siteName}`,
    description: 'Bảng điều khiển quản trị viên Góc Riêng.',
    robots: 'noindex, nofollow',
  },
  'forgot-password': {
    title: (siteName) => `Khôi phục truy cập – ${siteName}`,
    description: 'Hướng dẫn khôi phục quyền truy cập tài khoản Góc Riêng.',
    robots: 'noindex, nofollow',
  },
  weather: {
    title: (siteName) => `AI Dự báo thời tiết – ${siteName}`,
    description:
      'Xem thời tiết thời gian thực, dự báo 24 giờ và 7 ngày cùng lời khuyên và gợi ý viết nhật ký từ AI.',
    robots: 'index, follow',
  },
};

function upsertMetaTag(attr: 'name' | 'property', key: string, content: string): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

export function applyRouteSeoMeta(page: PageId, siteNameRaw?: string): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const siteName = siteNameRaw?.trim() || 'Góc Riêng';
  const cfg = PAGE_SEO_META[page] || PAGE_SEO_META.home;
  const title = cfg.title(siteName);
  const canonicalUrl = `${window.location.origin}${window.location.pathname || '/'}`;
  const ogImageUrl = `${window.location.origin}/og-cover.jpg`;

  document.title = title;
  upsertMetaTag('name', 'description', cfg.description);
  upsertMetaTag('name', 'robots', cfg.robots);
  upsertMetaTag('property', 'og:site_name', `${siteName} – My Private Space`);
  upsertMetaTag('property', 'og:title', title);
  upsertMetaTag('property', 'og:description', cfg.description);
  upsertMetaTag('property', 'og:url', canonicalUrl);
  upsertMetaTag('property', 'og:image', ogImageUrl);
  upsertMetaTag('property', 'og:image:secure_url', ogImageUrl);
  upsertMetaTag('name', 'twitter:title', title);
  upsertMetaTag('name', 'twitter:description', cfg.description);
  upsertMetaTag('name', 'twitter:image', ogImageUrl);

  const upsertLink = (selector: string, attrs: Record<string, string>) => {
    let link = document.head.querySelector<HTMLLinkElement>(selector);
    if (!link) {
      link = document.createElement('link');
      document.head.appendChild(link);
    }
    for (const [k, v] of Object.entries(attrs)) {
      link.setAttribute(k, v);
    }
  };

  upsertLink('link[rel="canonical"]', { rel: 'canonical', href: canonicalUrl });
  upsertLink('link[rel="alternate"][hreflang="vi"]', {
    rel: 'alternate',
    hreflang: 'vi',
    href: canonicalUrl,
  });
  upsertLink('link[rel="alternate"][hreflang="x-default"]', {
    rel: 'alternate',
    hreflang: 'x-default',
    href: canonicalUrl,
  });
}
