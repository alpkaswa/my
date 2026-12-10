import { DEFAULT_BRANDING, type DiaryEntry, type SiteBrandingConfig } from './moods';

const TEMP_BRAND_PATTERN =
  /(khong\s*biet\s*dat\s*ten|không\s*biết\s*đặt\s*tên|chua\s*dat\s*ten|test\s*web|demo\s*site)/i;

const CASUAL_GREETING_PATTERN = /(alo+\s*alo+|aloloooo|<3|hehe+|hihi+|test\s*greeting)/i;

export function sanitizeSiteBranding(raw: Partial<SiteBrandingConfig> | undefined): SiteBrandingConfig {
  const siteNameRaw = typeof raw?.siteName === 'string' ? raw.siteName.trim() : '';
  const sloganRaw = typeof raw?.slogan === 'string' ? raw.slogan.trim() : '';
  const greetingRaw = typeof raw?.heroGreeting === 'string' ? raw.heroGreeting.trim() : '';
  const descRaw = typeof raw?.heroDescription === 'string' ? raw.heroDescription.trim() : '';

  const siteName =
    !siteNameRaw || TEMP_BRAND_PATTERN.test(siteNameRaw) || siteNameRaw.length < 2
      ? DEFAULT_BRANDING.siteName
      : siteNameRaw;

  const slogan =
    !sloganRaw || TEMP_BRAND_PATTERN.test(sloganRaw) || CASUAL_GREETING_PATTERN.test(sloganRaw)
      ? DEFAULT_BRANDING.slogan
      : sloganRaw;

  const heroGreeting =
    !greetingRaw ||
    TEMP_BRAND_PATTERN.test(greetingRaw) ||
    CASUAL_GREETING_PATTERN.test(greetingRaw) ||
    greetingRaw.length < 4
      ? DEFAULT_BRANDING.heroGreeting
      : greetingRaw;

  const heroDescription =
    !descRaw ||
    TEMP_BRAND_PATTERN.test(descRaw) ||
    CASUAL_GREETING_PATTERN.test(descRaw) ||
    descRaw.length < 10
      ? DEFAULT_BRANDING.heroDescription
      : descRaw;

  return {
    siteName,
    slogan,
    heroGreeting,
    heroDescription,
    logoMediaId: typeof raw?.logoMediaId === 'string' ? raw.logoMediaId : null,
  };
}

const KNOWN_NOISE_TOKENS = new Set([
  's',
  'ss',
  'sss',
  'a',
  'aa',
  'aaa',
  'd',
  'dd',
  'f',
  'g',
  'q',
  'w',
  'e',
  'r',
  't',
  'x',
  'z',
  '1',
  '12',
  '123',
  '1234',
  'ab',
  'abc',
  'abcd',
  'asd',
  'asdf',
  'qwe',
  'qwer',
  'zxc',
  'test',
  'testing',
  'demo',
  'alo',
  'alooo',
]);

function isSingleGarbageToken(raw: string): boolean {
  const clean = raw.trim().toLowerCase();
  if (!clean) return true;
  if (KNOWN_NOISE_TOKENS.has(clean)) return true;

  // Repeated single Latin character or digit (e.g. "ssss", "aaaa", "1111")
  if (/^([a-z0-9])\1{1,12}$/i.test(clean)) return true;

  // 1-2 ASCII letters without spaces or diacritics (e.g. "ss", "aa", "k")
  if (/^[a-z0-9]{1,2}$/i.test(clean)) return true;

  return false;
}

export function isLikelyTestNoiseEntry(
  entry: Pick<DiaryEntry, 'title' | 'content' | 'images' | 'voiceRecordingId'>
): boolean {
  if ((entry.images && entry.images.length > 0) || entry.voiceRecordingId) {
    return false;
  }

  const titleClean = (entry.title || '').trim();
  const contentClean = (entry.content || '').trim();
  const combined = `${titleClean} ${contentClean}`.trim();

  if (!combined) return true;
  if (TEMP_BRAND_PATTERN.test(combined) || CASUAL_GREETING_PATTERN.test(combined)) {
    return true;
  }

  const titleNoisy = !titleClean || isSingleGarbageToken(titleClean);
  const contentNoisy = !contentClean || isSingleGarbageToken(contentClean);

  // If both title and content are empty or trivial keyboard noise, filter from default views
  if (titleNoisy && contentNoisy) return true;

  // Also catch single-token duplicate like title="s" content="s"
  if (
    titleClean.toLowerCase() === contentClean.toLowerCase() &&
    isSingleGarbageToken(titleClean)
  ) {
    return true;
  }

  return false;
}

export function isLikelyTestNoiseComment(content: string): boolean {
  const clean = (content || '').trim();
  if (!clean) return true;
  if (CASUAL_GREETING_PATTERN.test(clean) || TEMP_BRAND_PATTERN.test(clean)) {
    return true;
  }
  return isSingleGarbageToken(clean);
}

export const DIARY_WRITING_PROMPTS: { title: string; starter: string }[] = [
  {
    title: 'Khoảnh khắc dễ chịu hôm nay',
    starter: 'Hôm nay có một khoảnh khắc nhỏ khiến mình thấy nhẹ lòng hơn là ',
  },
  {
    title: 'Điều đang bận lòng',
    starter: 'Điều khiến mình suy nghĩ nhiều nhất lúc này là ',
  },
  {
    title: 'Lời nhắn cuối ngày',
    starter: 'Nếu tự nhủ với bản thân một điều dịu dàng tối nay, mình muốn nói rằng ',
  },
  {
    title: 'Một điều biết ơn',
    starter: 'Hôm nay mình thấy biết ơn vì ',
  },
];
