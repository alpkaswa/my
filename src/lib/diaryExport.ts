import { MOOD_MAP, type DiaryEntry } from '../shared/moods';

function formatVisibilityLabel(visibility: DiaryEntry['visibility']): string {
  if (visibility === 'public') return 'Công khai';
  if (visibility === 'friends') return 'Bạn thân';
  if (visibility === 'draft') return 'Bản nháp';
  return 'Riêng tư';
}

export function buildDiaryMarkdown(
  displayName: string,
  entries: DiaryEntry[],
  exportedAtIso: string = new Date().toISOString()
): string {
  const sorted = [...entries].sort((a, b) => {
    if (b.entryDate !== a.entryDate) return b.entryDate.localeCompare(a.entryDate);
    return b.createdAt.localeCompare(a.createdAt);
  });

  const lines: string[] = [
    `# Nhật ký Góc Riêng — ${displayName}`,
    '',
    `- **Xuất lúc:** ${new Date(exportedAtIso).toLocaleString('vi-VN')}`,
    `- **Tổng số bài viết:** ${sorted.length}`,
    '',
    '---',
    '',
  ];

  for (const entry of sorted) {
    const moodLabels = entry.moods
      .map((m) => (MOOD_MAP[m] ? `${MOOD_MAP[m].emoji} ${MOOD_MAP[m].label}` : m))
      .join(', ');

    lines.push(`## ${entry.title || '(Trang nhật ký không tiêu đề)'}`);
    lines.push('');
    lines.push(`- **Ngày viết:** ${entry.entryDate}`);
    lines.push(`- **Chế độ:** ${formatVisibilityLabel(entry.visibility)}`);
    if (moodLabels) {
      lines.push(`- **Cảm xúc:** ${moodLabels}`);
    }
    if (entry.tags.length > 0) {
      lines.push(`- **Thẻ:** ${entry.tags.map((t) => `#${t}`).join(' ')}`);
    }
    if (entry.isFavorite) {
      lines.push('- **Đánh dấu:** Yêu thích');
    }
    lines.push('');
    lines.push(entry.content || '');
    lines.push('');
    lines.push('---');
    lines.push('');
  }

  return lines.join('\n');
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
