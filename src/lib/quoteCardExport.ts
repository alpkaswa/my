import { formatVietnameseDateFull } from './api';
import { MOOD_MAP, type MoodId } from '../shared/moods';

export interface QuoteCardPayload {
  title: string;
  content: string;
  authorName: string;
  entryDate: string;
  moods?: MoodId[];
  siteName?: string;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const paragraphs = text.replace(/\r/g, '').split(/\n+/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
        if (lines.length >= maxLines) break;
      }
    }
    if (lines.length >= maxLines) break;
    if (current) lines.push(current);
    if (lines.length >= maxLines) break;
  }

  if (lines.length > maxLines) {
    lines.length = maxLines;
  }
  if (lines.length === maxLines) {
    const fullWords = text.trim().split(/\s+/).length;
    const shownWords = lines.join(' ').split(/\s+/).length;
    if (fullWords > shownWords) {
      lines[maxLines - 1] = `${lines[maxLines - 1].replace(/[.,;:\s]+$/, '')}...`;
    }
  }
  return lines;
}

export async function exportQuoteCardPng(payload: QuoteCardPayload): Promise<void> {
  if (typeof document === 'undefined') return;
  if (document.fonts && document.fonts.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed with fallback fonts
    }
  }

  const width = 1080;
  const height = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Trình duyệt không hỗ trợ tạo ảnh trích dẫn.');
  }

  const isDark = document.documentElement.classList.contains('dark');
  const bgOuter = isDark ? '#111615' : '#F2F6F4';
  const bgCard = isDark ? '#19201E' : '#FFFFFF';
  const borderCol = isDark ? '#2B3632' : '#DCE4DF';
  const textPrimary = isDark ? '#EEF3F0' : '#18221E';
  const textSecondary = isDark ? '#9EB0A8' : '#52605A';
  const accentCol = isDark ? '#62B89A' : '#4C7E6D';

  // Outer canvas backdrop
  ctx.fillStyle = bgOuter;
  ctx.fillRect(0, 0, width, height);

  // Inner editorial card
  const pad = 64;
  const cardX = pad;
  const cardY = pad;
  const cardW = width - pad * 2;
  const cardH = height - pad * 2;
  const radius = 36;

  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, radius);
  ctx.fillStyle = bgCard;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = borderCol;
  ctx.stroke();

  const innerX = cardX + 72;
  const innerW = cardW - 144;
  let y = cardY + 88;

  // Top decorative accent bar
  ctx.fillStyle = accentCol;
  ctx.fillRect(innerX, y, 64, 4);
  y += 42;

  // Date & Mood metadata line
  const moodText = (payload.moods || [])
    .slice(0, 2)
    .map((m) => (MOOD_MAP[m] ? `${MOOD_MAP[m].emoji} ${MOOD_MAP[m].label}` : ''))
    .filter(Boolean)
    .join(' · ');
  const metaParts = [formatVietnameseDateFull(payload.entryDate), moodText].filter(Boolean);

  ctx.fillStyle = textSecondary;
  ctx.font = "500 24px 'Manrope', 'Plus Jakarta Sans', system-ui, sans-serif";
  ctx.fillText(metaParts.join('  ·  '), innerX, y);
  y += 66;

  // Title
  const cleanTitle = (payload.title || 'Trang nhật ký').trim();
  ctx.fillStyle = textPrimary;
  ctx.font = "600 48px 'Source Serif 4', 'Lora', Georgia, serif";
  const titleLines = wrapLines(ctx, cleanTitle, innerW, 3);
  for (const line of titleLines) {
    ctx.fillText(line, innerX, y);
    y += 62;
  }
  y += 24;

  // Content excerpt
  const cleanBody = (payload.content || '').trim();
  ctx.fillStyle = isDark ? '#D5DFDA' : '#2C3833';
  ctx.font = "400 31px 'Manrope', 'Plus Jakarta Sans', system-ui, sans-serif";
  const maxBodyLines = Math.max(4, Math.min(9, Math.floor((cardY + cardH - 220 - y) / 50)));
  const bodyLines = wrapLines(ctx, cleanBody, innerW, maxBodyLines);
  for (const line of bodyLines) {
    ctx.fillText(line, innerX, y);
    y += 50;
  }

  // Footer hairline divider
  const footerLineY = cardY + cardH - 136;
  ctx.strokeStyle = borderCol;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(innerX, footerLineY);
  ctx.lineTo(innerX + innerW, footerLineY);
  ctx.stroke();

  // Author & Site signature
  const footerTextY = footerLineY + 56;
  ctx.fillStyle = textPrimary;
  ctx.font = "600 26px 'Manrope', 'Plus Jakarta Sans', system-ui, sans-serif";
  ctx.fillText(payload.authorName || 'Góc Riêng', innerX, footerTextY);

  const brandLabel = payload.siteName || 'Góc Riêng · My Private Space';
  ctx.fillStyle = accentCol;
  ctx.font = "italic 600 26px 'Source Serif 4', 'Lora', Georgia, serif";
  const brandW = ctx.measureText(brandLabel).width;
  const brandX = innerX + innerW - brandW;
  ctx.fillText(brandLabel, brandX, footerTextY);

  // Miniature minimalist emblem left of brand label
  const markSize = 26;
  const markX = brandX - markSize - 12;
  const markY = footerTextY - 21;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(markX, markY, markSize, markSize, 7);
  ctx.fillStyle = accentCol;
  ctx.fill();
  // Inner miniature folded page
  ctx.beginPath();
  ctx.roundRect(markX + 6, markY + 5, 14, 16, 2.5);
  ctx.fillStyle = bgCard;
  ctx.fill();
  // Amber bookmark notch
  ctx.fillStyle = '#D9822B';
  ctx.fillRect(markX + 9, markY + 5, 3, 6);
  ctx.restore();

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (!blob) {
    throw new Error('Không thể xuất ảnh PNG.');
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const slug = cleanTitle
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  link.href = url;
  link.download = `goc-rieng-${slug || 'trich-dan'}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatQuoteCopyText(payload: QuoteCardPayload): string {
  const excerpt = (payload.content || '').trim().slice(0, 320);
  const suffix = (payload.content || '').trim().length > 320 ? '...' : '';
  return `“${payload.title ? `${payload.title} — ` : ''}${excerpt}${suffix}”\n— ${payload.authorName} (${payload.siteName || 'Góc Riêng'})`;
}
