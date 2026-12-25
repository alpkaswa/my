import { Router, type Request, type Response } from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { MoodId } from '../../src/shared/moods';
import type {
  DailyWeatherPoint,
  HourlyWeatherPoint,
  WeatherAiInsight,
  WeatherIconKind,
  WeatherLocationOption,
  WeatherTelemetry,
} from '../../src/shared/weather';

const PRIMARY_WEATHER_MODEL = 'gemini-4-hydrogen';
const SECONDARY_WEATHER_MODEL = 'gemini-helium';
const FALLBACK_WEATHER_MODEL = 'gemini-3.5-flash-lite';
const WEATHER_MODEL_CHAIN = [
  PRIMARY_WEATHER_MODEL,
  SECONDARY_WEATHER_MODEL,
  FALLBACK_WEATHER_MODEL,
] as const;

const LOCATION_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const TELEMETRY_CACHE_TTL_MS = 10 * 60 * 1000;
const AI_INSIGHT_CACHE_TTL_MS = 60 * 60 * 1000;
const ASK_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;

const ALLOWED_SUGGESTED_MOODS: MoodId[] = [
  'peaceful',
  'joyful',
  'happy',
  'tired',
  'sad',
  'anxious',
  'grateful',
];

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

interface ModelCooldownState {
  untilMs: number;
  message: string;
}

const locationSearchCache = new Map<string, CacheEntry<WeatherLocationOption[]>>();
const reverseGeocodeCache = new Map<string, CacheEntry<string | null>>();
const telemetryCache = new Map<string, CacheEntry<WeatherTelemetry>>();
const telemetryInFlight = new Map<string, Promise<WeatherTelemetry>>();
const aiInsightCache = new Map<
  string,
  CacheEntry<{ aiInsight: WeatherAiInsight; model: string }>
>();
const aiInsightInFlight = new Map<
  string,
  Promise<{ aiInsight: WeatherAiInsight | null; aiError: string | null; model: string }>
>();
const askCache = new Map<string, CacheEntry<{ answer: string; model: string }>>();
const askInFlight = new Map<string, Promise<{ answer: string; model: string }>>();
const modelCooldowns = new Map<string, ModelCooldownState>();

function setBoundedCache<T>(map: Map<string, CacheEntry<T>>, key: string, value: T, ttlMs: number) {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, { expiresAt: Date.now() + ttlMs, value });
}

function getFreshCache<T>(map: Map<string, CacheEntry<T>>, key: string): T | null {
  const entry = map.get(key);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    map.delete(key);
    return null;
  }
  return entry.value;
}

function getApiKeyState(): { apiKey: string; fingerprint: string } | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  const fingerprint = `${apiKey.slice(0, 6)}:${apiKey.slice(-4)}:${apiKey.length}`;
  return { apiKey, fingerprint };
}

function getGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isQuotaError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('quota') ||
    msg.includes('resource_exhausted') ||
    msg.includes('rate limit')
  );
}

function extractRetryAfterSeconds(msg: string): number {
  const minSecMatch = msg.match(/retry in\s+(\d+)m([\d.]+)s/i);
  if (minSecMatch) {
    const mins = Number(minSecMatch[1] || 0);
    const secs = Number(minSecMatch[2] || 0);
    const total = Math.ceil(mins * 60 + secs);
    if (Number.isFinite(total) && total > 0) {
      return Math.min(Math.max(total, 60), 900);
    }
  }
  const secOnlyMatch =
    msg.match(/"retryDelay"\s*:\s*"(\d+)s"/i) || msg.match(/retry in\s+([\d.]+)s/i);
  if (secOnlyMatch) {
    const total = Math.ceil(Number(secOnlyMatch[1] || 0));
    if (Number.isFinite(total) && total > 0) {
      return Math.min(Math.max(total, 60), 900);
    }
  }
  return 180;
}

function formatWaitTimeVi(seconds: number): string {
  if (seconds >= 60) {
    return `khoảng ${Math.ceil(seconds / 60)} phút`;
  }
  return `khoảng ${Math.max(1, Math.ceil(seconds))} giây`;
}

function isUnavailableOrOverloadError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('deadline_exceeded') ||
    msg.includes('504') ||
    msg.includes('500') ||
    msg.includes('internal')
  );
}

function classifyGeminiError(err: unknown): {
  status: number;
  message: string;
  retryAfterSeconds?: number;
} {
  const msg = err instanceof Error ? err.message : String(err || '');
  const lower = msg.toLowerCase();

  if (
    lower.includes('api_key') ||
    lower.includes('api key') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated') ||
    lower.includes('401') ||
    lower.includes('403')
  ) {
    return {
      status: 403,
      message:
        'GEMINI_API_KEY không hợp lệ hoặc chưa đủ quyền. Vui lòng kiểm tra lại trong phần Settings > Secrets.',
    };
  }
  if (isQuotaError(err)) {
    const retryAfterSeconds = extractRetryAfterSeconds(msg);
    return {
      status: 429,
      retryAfterSeconds,
      message: `Hạn mức miễn phí của Gemini AI tạm thời đã hết lượt (${formatWaitTimeVi(retryAfterSeconds)} nữa có thể thử lại). Để tăng hạn mức ổn định, bạn có thể chọn API key có bật thanh toán (billing) trong Settings > Secrets.`,
    };
  }
  if (isUnavailableOrOverloadError(err)) {
    return {
      status: 503,
      retryAfterSeconds: 45,
      message:
        'Dịch vụ Gemini AI đang tạm thời quá tải trong giây lát. Dữ liệu thời tiết thực tế vẫn cập nhật bình thường — vui lòng thử lại sau ít phút.',
    };
  }
  return {
    status: 502,
    message: 'Không thể kết nối tới Gemini AI ngay lúc này. Vui lòng thử lại sau.',
  };
}

function getActiveModelCooldown(fingerprint: string, model: string): ModelCooldownState | null {
  const key = `${fingerprint}:${model}`;
  const entry = modelCooldowns.get(key);
  if (!entry) return null;
  if (Date.now() >= entry.untilMs) {
    modelCooldowns.delete(key);
    return null;
  }
  return entry;
}

function setModelCooldown(
  fingerprint: string,
  model: string,
  retryAfterSeconds: number,
  message: string,
  reason: 'quota' | 'overload' = 'quota'
): void {
  const key = `${fingerprint}:${model}`;
  const alreadyCooling = getActiveModelCooldown(fingerprint, model);
  modelCooldowns.set(key, {
    untilMs: Date.now() + retryAfterSeconds * 1000,
    message,
  });
  if (!alreadyCooling) {
    console.info(
      reason === 'overload'
        ? `Gemini model "${model}" temporarily overloaded (503); pausing calls for ${retryAfterSeconds}s and falling back.`
        : `Gemini model "${model}" reached rate/quota limit; pausing calls to this model for ${retryAfterSeconds}s.`
    );
  }
}

function describeWmoCode(
  code: number,
  isDay = true
): { label: string; iconKind: WeatherIconKind } {
  if (code === 0) {
    return {
      label: isDay ? 'Trời quang nắng nhẹ' : 'Đêm quang mây',
      iconKind: isDay ? 'clear-day' : 'clear-night',
    };
  }
  if (code === 1) {
    return { label: 'Ít mây, dịu nhẹ', iconKind: 'partly-cloudy' };
  }
  if (code === 2) {
    return { label: 'Có mây rải rác', iconKind: 'partly-cloudy' };
  }
  if (code === 3) {
    return { label: 'Nhiều mây âm u', iconKind: 'cloudy' };
  }
  if (code === 45 || code === 48) {
    return { label: 'Sương mù nhẹ', iconKind: 'fog' };
  }
  if (code === 51 || code === 53 || code === 55 || code === 56 || code === 57) {
    return { label: 'Mưa phùn lất phất', iconKind: 'drizzle' };
  }
  if (code === 61 || code === 63 || code === 66 || code === 80 || code === 81) {
    return { label: 'Có mưa vừa đến mưa rào', iconKind: 'rain' };
  }
  if (code === 65 || code === 67 || code === 82) {
    return { label: 'Mưa lớn, nhiều mây', iconKind: 'rain' };
  }
  if (code === 71 || code === 73 || code === 75 || code === 77 || code === 85 || code === 86) {
    return { label: 'Có tuyết hoặc mưa tuyết', iconKind: 'snow' };
  }
  if (code === 95 || code === 96 || code === 99) {
    return { label: 'Mưa dông và gió giật', iconKind: 'thunder' };
  }
  return { label: 'Thời tiết ổn định', iconKind: 'partly-cloudy' };
}

function formatDayLabel(isoDate: string, idx: number): { dayLabel: string; shortDate: string } {
  const parts = isoDate.split('-');
  const shortDate = parts.length === 3 ? `${parts[2]}/${parts[1]}` : isoDate;
  if (idx === 0) return { dayLabel: 'Hôm nay', shortDate };
  if (idx === 1) return { dayLabel: 'Ngày mai', shortDate };
  const dateObj = new Date(`${isoDate}T12:00:00Z`);
  const dayNames = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
  const dayLabel = Number.isNaN(dateObj.getTime()) ? isoDate : dayNames[dateObj.getUTCDay()];
  return { dayLabel, shortDate };
}

function formatHourLabel(isoTime: string): string {
  const idx = isoTime.indexOf('T');
  return idx >= 0 ? isoTime.slice(idx + 1, idx + 6) : isoTime;
}

interface OpenMeteoGeocodeResult {
  name?: string;
  admin1?: string;
  country?: string;
  latitude?: number;
  longitude?: number;
  timezone?: string;
}

function toLocationOption(item: OpenMeteoGeocodeResult): WeatherLocationOption | null {
  if (
    typeof item.name !== 'string' ||
    typeof item.latitude !== 'number' ||
    typeof item.longitude !== 'number'
  ) {
    return null;
  }
  const name = item.name.trim();
  const admin1 = typeof item.admin1 === 'string' ? item.admin1.trim() : '';
  const country = typeof item.country === 'string' ? item.country.trim() : '';
  const parts = [name];
  if (admin1 && admin1.toLowerCase() !== name.toLowerCase()) parts.push(admin1);
  if (country) parts.push(country);

  return {
    name,
    admin1,
    country,
    latitude: Number(item.latitude.toFixed(4)),
    longitude: Number(item.longitude.toFixed(4)),
    timezone: typeof item.timezone === 'string' && item.timezone ? item.timezone : 'auto',
    displayName: parts.join(', '),
  };
}

async function searchOpenMeteoLocations(query: string): Promise<WeatherLocationOption[]> {
  const clean = query.trim().slice(0, 80);
  if (!clean) return [];

  const cacheKey = clean.toLowerCase();
  const cached = getFreshCache(locationSearchCache, cacheKey);
  if (cached) return cached;

  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.searchParams.set('name', clean);
  url.searchParams.set('count', '6');
  url.searchParams.set('language', 'vi');
  url.searchParams.set('format', 'json');

  const resp = await fetch(url.toString(), {
    signal: AbortSignal.timeout(8000),
  });
  if (!resp.ok) {
    throw new Error(`Geocoding status ${resp.status}`);
  }
  const data = (await resp.json()) as { results?: OpenMeteoGeocodeResult[] };
  const results = Array.isArray(data.results)
    ? data.results
        .map(toLocationOption)
        .filter((item): item is WeatherLocationOption => item !== null)
    : [];

  setBoundedCache(locationSearchCache, cacheKey, results, LOCATION_CACHE_TTL_MS);
  return results;
}

async function reverseGeocodeLabel(lat: number, lon: number): Promise<string | null> {
  const cacheKey = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const cachedEntry = reverseGeocodeCache.get(cacheKey);
  if (cachedEntry && Date.now() < cachedEntry.expiresAt) {
    return cachedEntry.value;
  }

  try {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('lat', String(lat));
    url.searchParams.set('lon', String(lon));
    url.searchParams.set('accept-language', 'vi');
    url.searchParams.set('zoom', '10');

    const resp = await fetch(url.toString(), {
      headers: { 'User-Agent': 'GocRiengWeather/1.0 (aistudio-build)' },
      signal: AbortSignal.timeout(4500),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      address?: {
        city?: string;
        town?: string;
        village?: string;
        state?: string;
        country?: string;
      };
    };
    const addr = data.address;
    if (!addr) {
      setBoundedCache(reverseGeocodeCache, cacheKey, null, LOCATION_CACHE_TTL_MS);
      return null;
    }
    const locality = addr.city || addr.town || addr.village || addr.state;
    const country = addr.country;
    const parts = [locality, country].filter((x): x is string => Boolean(x && x.trim()));
    const label = parts.length > 0 ? parts.join(', ') : null;
    setBoundedCache(reverseGeocodeCache, cacheKey, label, LOCATION_CACHE_TTL_MS);
    return label;
  } catch {
    return null;
  }
}

interface OpenMeteoForecastPayload {
  timezone?: string;
  current?: {
    time?: string;
    temperature_2m?: number;
    relative_humidity_2m?: number;
    apparent_temperature?: number;
    is_day?: number;
    precipitation?: number;
    weather_code?: number;
    wind_speed_10m?: number;
    uv_index?: number;
  };
  hourly?: {
    time?: string[];
    temperature_2m?: number[];
    precipitation_probability?: number[];
    weather_code?: number[];
  };
  daily?: {
    time?: string[];
    weather_code?: number[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
    sunrise?: string[];
    sunset?: string[];
    uv_index_max?: number[];
    precipitation_probability_max?: number[];
    wind_speed_10m_max?: number[];
  };
}

async function fetchOpenMeteoTelemetry(
  location: WeatherLocationOption,
  forceRefresh = false
): Promise<WeatherTelemetry> {
  const coordsKey = `${location.latitude.toFixed(2)},${location.longitude.toFixed(2)}`;
  if (!forceRefresh) {
    const cached = getFreshCache(telemetryCache, coordsKey);
    if (cached) {
      return {
        ...cached,
        location: {
          ...location,
          timezone: cached.location.timezone || location.timezone,
        },
      };
    }
  }

  const existingInFlight = telemetryInFlight.get(coordsKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const task = (async () => {
    const url = new URL('https://api.open-meteo.com/v1/forecast');
    url.searchParams.set('latitude', String(location.latitude));
    url.searchParams.set('longitude', String(location.longitude));
    url.searchParams.set(
      'current',
      'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m,uv_index'
    );
    url.searchParams.set('hourly', 'temperature_2m,precipitation_probability,weather_code');
    url.searchParams.set(
      'daily',
      'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max,wind_speed_10m_max'
    );
    url.searchParams.set('timezone', 'auto');
    url.searchParams.set('forecast_days', '7');

    const resp = await fetch(url.toString(), {
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) {
      throw new Error(`Open-Meteo forecast HTTP ${resp.status}`);
    }
    const data = (await resp.json()) as OpenMeteoForecastPayload;
    if (!data.current || !data.hourly || !data.daily) {
      throw new Error('Dữ liệu thời tiết trả về không đầy đủ.');
    }

    const currentTime = data.current.time || new Date().toISOString();
    const isDay = data.current.is_day !== 0;
    const currentCode = Number(data.current.weather_code ?? 0);
    const currentDesc = describeWmoCode(currentCode, isDay);

    const hourlyTimes = Array.isArray(data.hourly.time) ? data.hourly.time : [];
    const hourlyTemps = Array.isArray(data.hourly.temperature_2m) ? data.hourly.temperature_2m : [];
    const hourlyRainProb = Array.isArray(data.hourly.precipitation_probability)
      ? data.hourly.precipitation_probability
      : [];
    const hourlyCodes = Array.isArray(data.hourly.weather_code) ? data.hourly.weather_code : [];

    const startIdxRaw = hourlyTimes.findIndex((t) => t >= currentTime.slice(0, 13));
    const startIdx = startIdxRaw >= 0 ? startIdxRaw : 0;

    const hourly24h: HourlyWeatherPoint[] = [];
    for (let i = startIdx; i < Math.min(hourlyTimes.length, startIdx + 24); i++) {
      const tStr = hourlyTimes[i];
      const hourNum = Number(tStr.slice(11, 13));
      const hIsDay = hourNum >= 6 && hourNum < 18;
      const hCode = Number(hourlyCodes[i] ?? currentCode);
      const hDesc = describeWmoCode(hCode, hIsDay);
      hourly24h.push({
        time: tStr,
        hourLabel: i === startIdx ? 'Hiện tại' : formatHourLabel(tStr),
        temperature: Math.round(Number(hourlyTemps[i] ?? data.current.temperature_2m ?? 0)),
        precipitationProbability: Math.round(Number(hourlyRainProb[i] ?? 0)),
        weatherCode: hCode,
        conditionLabel: hDesc.label,
        iconKind: hDesc.iconKind,
      });
    }

    const dailyTimes = Array.isArray(data.daily.time) ? data.daily.time : [];
    const dailyCodes = Array.isArray(data.daily.weather_code) ? data.daily.weather_code : [];
    const dailyMax = Array.isArray(data.daily.temperature_2m_max)
      ? data.daily.temperature_2m_max
      : [];
    const dailyMin = Array.isArray(data.daily.temperature_2m_min)
      ? data.daily.temperature_2m_min
      : [];
    const dailySunrise = Array.isArray(data.daily.sunrise) ? data.daily.sunrise : [];
    const dailySunset = Array.isArray(data.daily.sunset) ? data.daily.sunset : [];
    const dailyUv = Array.isArray(data.daily.uv_index_max) ? data.daily.uv_index_max : [];
    const dailyRainProb = Array.isArray(data.daily.precipitation_probability_max)
      ? data.daily.precipitation_probability_max
      : [];
    const dailyWind = Array.isArray(data.daily.wind_speed_10m_max)
      ? data.daily.wind_speed_10m_max
      : [];

    const daily7d: DailyWeatherPoint[] = dailyTimes.map((dateStr, idx) => {
      const dCode = Number(dailyCodes[idx] ?? 0);
      const dDesc = describeWmoCode(dCode, true);
      const { dayLabel, shortDate } = formatDayLabel(dateStr, idx);
      return {
        date: dateStr,
        dayLabel,
        shortDate,
        weatherCode: dCode,
        conditionLabel: dDesc.label,
        iconKind: dDesc.iconKind,
        tempMin: Math.round(Number(dailyMin[idx] ?? 0)),
        tempMax: Math.round(Number(dailyMax[idx] ?? 0)),
        precipitationProbabilityMax: Math.round(Number(dailyRainProb[idx] ?? 0)),
        windSpeedMax: Math.round(Number(dailyWind[idx] ?? 0)),
        uvIndexMax: Number(Number(dailyUv[idx] ?? 0).toFixed(1)),
        sunrise: formatHourLabel(dailySunrise[idx] || ''),
        sunset: formatHourLabel(dailySunset[idx] || ''),
      };
    });

    const currentHourRainProb = hourly24h[0]?.precipitationProbability ?? 0;

    const telemetry: WeatherTelemetry = {
      location: {
        ...location,
        timezone: data.timezone || location.timezone,
      },
      fetchedAt: new Date().toISOString(),
      current: {
        time: currentTime,
        temperature: Math.round(Number(data.current.temperature_2m ?? 0)),
        apparentTemperature: Math.round(Number(data.current.apparent_temperature ?? 0)),
        humidity: Math.round(Number(data.current.relative_humidity_2m ?? 0)),
        precipitation: Number(Number(data.current.precipitation ?? 0).toFixed(1)),
        precipitationProbability: currentHourRainProb,
        windSpeed: Math.round(Number(data.current.wind_speed_10m ?? 0)),
        uvIndex: Number(Number(data.current.uv_index ?? 0).toFixed(1)),
        isDay,
        weatherCode: currentCode,
        conditionLabel: currentDesc.label,
        iconKind: currentDesc.iconKind,
      },
      hourly24h,
      daily7d,
    };

    setBoundedCache(telemetryCache, coordsKey, telemetry, TELEMETRY_CACHE_TTL_MS);
    return telemetry;
  })();

  telemetryInFlight.set(coordsKey, task);
  try {
    return await task;
  } finally {
    telemetryInFlight.delete(coordsKey);
  }
}

async function generateWeatherAiInsightWithModel(
  ai: GoogleGenAI,
  model: string,
  telemetry: WeatherTelemetry
): Promise<WeatherAiInsight> {
  const compactWeatherContext = {
    diaDiem: telemetry.location.displayName,
    muiGio: telemetry.location.timezone,
    hienTai: {
      gio: telemetry.current.time,
      nhietDoC: telemetry.current.temperature,
      camGiacNhuC: telemetry.current.apparentTemperature,
      doAmPhanTram: telemetry.current.humidity,
      xacSuatMuaPhanTram: telemetry.current.precipitationProbability,
      luongMuaMm: telemetry.current.precipitation,
      tocDoGioKmh: telemetry.current.windSpeed,
      chiSoUV: telemetry.current.uvIndex,
      moTa: telemetry.current.conditionLabel,
    },
    gioTiepTheo: telemetry.hourly24h
      .filter((_, idx) => idx % 3 === 0)
      .map((h) => ({
        gio: h.hourLabel,
        nhietDoC: h.temperature,
        xacSuatMuaPhanTram: h.precipitationProbability,
        moTa: h.conditionLabel,
      })),
    bayNgayToi: telemetry.daily7d.map((d) => ({
      ngay: `${d.dayLabel} (${d.shortDate})`,
      thapNhatC: d.tempMin,
      caoNhatC: d.tempMax,
      xacSuatMuaPhanTram: d.precipitationProbabilityMax,
      uvToiDa: d.uvIndexMax,
      moTa: d.conditionLabel,
    })),
  };

  const thinkingLevel =
    model === FALLBACK_WEATHER_MODEL ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW;

  const response = await ai.models.generateContent({
    model,
    contents: [
      `Bạn là trợ lý dự báo thời tiết bằng tiếng Việt cho ứng dụng nhật ký an yên "Góc Riêng".`,
      `Dựa CHÍNH XÁC trên số liệu khí tượng thực tế dưới đây (không bịa thêm số liệu ngoài ngữ cảnh), hãy phân tích và trả về dự báo hữu ích, ngắn gọn, ấm áp và thực tế:`,
      JSON.stringify(compactWeatherContext),
    ].join('\n\n'),
    config: {
      thinkingConfig: { thinkingLevel },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          headline: {
            type: Type.STRING,
            description: 'Tóm tắt 1 câu súc tích về thời tiết hôm nay (tối đa 18 từ).',
          },
          forecast24h: {
            type: Type.STRING,
            description: 'Phân tích dự báo 24 giờ tới theo sáng/trưa/chiều/tối (2-3 câu rõ ràng).',
          },
          weekTrend: {
            type: Type.STRING,
            description:
              'Xu hướng 7 ngày tới: ngày nắng đẹp nhất, ngày dễ có mưa hoặc thay đổi nhiệt độ (2 câu).',
          },
          clothingTip: {
            type: Type.STRING,
            description:
              'Gợi ý trang phục, áo khoác, ô/áo mưa, chống nắng phù hợp thực tế (1-2 câu).',
          },
          activityTip: {
            type: Type.STRING,
            description:
              'Khung giờ thuận lợi nhất để ra ngoài, đi dạo hoặc sinh hoạt trong nhà (1-2 câu).',
          },
          wellbeingNote: {
            type: Type.STRING,
            description:
              'Lời nhắn chăm sóc tinh thần nhẹ nhàng gắn với thời tiết hôm nay (1-2 câu).',
          },
          journalTitle: {
            type: Type.STRING,
            description: 'Gợi ý tiêu đề ngắn gọn cho trang nhật ký hôm nay (tối đa 10 từ).',
          },
          journalPrompt: {
            type: Type.STRING,
            description:
              'Một câu gợi mở viết nhật ký nhẹ nhàng hợp với tiết trời hiện tại (1-2 câu).',
          },
          suggestedMoodId: {
            type: Type.STRING,
            enum: ALLOWED_SUGGESTED_MOODS,
            description: 'Một mã cảm xúc phù hợp nhất từ danh sách cho phép.',
          },
        },
        required: [
          'headline',
          'forecast24h',
          'weekTrend',
          'clothingTip',
          'activityTip',
          'wellbeingNote',
          'journalTitle',
          'journalPrompt',
          'suggestedMoodId',
        ],
      },
    },
  });

  const rawText = response.text?.trim();
  if (!rawText) {
    throw new Error('Gemini trả về phản hồi trống.');
  }

  const parsed = JSON.parse(rawText) as Partial<WeatherAiInsight>;
  const safeMood: MoodId =
    parsed.suggestedMoodId && ALLOWED_SUGGESTED_MOODS.includes(parsed.suggestedMoodId)
      ? parsed.suggestedMoodId
      : 'peaceful';

  return {
    headline: String(parsed.headline || telemetry.current.conditionLabel).trim(),
    forecast24h: String(parsed.forecast24h || '').trim(),
    weekTrend: String(parsed.weekTrend || '').trim(),
    clothingTip: String(parsed.clothingTip || '').trim(),
    activityTip: String(parsed.activityTip || '').trim(),
    wellbeingNote: String(parsed.wellbeingNote || '').trim(),
    journalTitle: String(parsed.journalTitle || 'Ghi chép dưới bầu trời hôm nay').trim(),
    journalPrompt: String(parsed.journalPrompt || '').trim(),
    suggestedMoodId: safeMood,
  };
}

function buildInsightCacheKey(telemetry: WeatherTelemetry): string {
  const latKey = telemetry.location.latitude.toFixed(2);
  const lonKey = telemetry.location.longitude.toFixed(2);
  const tempBucket = Math.round(telemetry.current.temperature / 2) * 2;
  const dayFlag = telemetry.current.isDay ? 'd' : 'n';
  return `${latKey},${lonKey}:${telemetry.current.weatherCode}:${tempBucket}:${dayFlag}`;
}

async function resolveWeatherAiInsight(
  telemetry: WeatherTelemetry,
  forceRefresh = false
): Promise<{ aiInsight: WeatherAiInsight | null; aiError: string | null; model: string }> {
  const keyState = getApiKeyState();
  if (!keyState) {
    return {
      aiInsight: null,
      aiError:
        'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Vui lòng thêm GEMINI_API_KEY trong phần Settings > Secrets để bật phân tích dự báo AI.',
      model: PRIMARY_WEATHER_MODEL,
    };
  }

  const cacheKey = buildInsightCacheKey(telemetry);
  const cached = getFreshCache(aiInsightCache, cacheKey);
  const availableModels = WEATHER_MODEL_CHAIN.filter(
    (model) => !getActiveModelCooldown(keyState.fingerprint, model)
  );

  // Use cached insight whenever fresh, or if user clicked refresh while all models are cooling down.
  if (cached && (!forceRefresh || availableModels.length === 0)) {
    return {
      aiInsight: cached.aiInsight,
      aiError: null,
      model: cached.model,
    };
  }

  if (availableModels.length === 0) {
    const soonest = WEATHER_MODEL_CHAIN.map((model) =>
      getActiveModelCooldown(keyState.fingerprint, model)
    )
      .filter((item): item is ModelCooldownState => item !== null)
      .sort((a, b) => a.untilMs - b.untilMs)[0];

    const remainingSecs = soonest
      ? Math.max(10, Math.ceil((soonest.untilMs - Date.now()) / 1000))
      : 60;

    return {
      aiInsight: null,
      aiError:
        soonest?.message ||
        `Dịch vụ Gemini AI đang tạm bận (${formatWaitTimeVi(remainingSecs)} nữa có thể thử lại). Dữ liệu thời tiết thực tế vẫn cập nhật bình thường.`,
      model: PRIMARY_WEATHER_MODEL,
    };
  }

  const inFlightKey = `${keyState.fingerprint}:${cacheKey}`;
  const existingTask = aiInsightInFlight.get(inFlightKey);
  if (existingTask) {
    return existingTask;
  }

  const task = (async () => {
    const ai = getGeminiClient(keyState.apiKey);
    let lastErrorMessage =
      'Không thể kết nối tới Gemini AI ngay lúc này. Vui lòng thử lại sau.';
    let lastModel: string = availableModels[0];

    for (const model of availableModels) {
      lastModel = model;
      try {
        const aiInsight = await generateWeatherAiInsightWithModel(ai, model, telemetry);
        setBoundedCache(
          aiInsightCache,
          cacheKey,
          { aiInsight, model },
          AI_INSIGHT_CACHE_TTL_MS
        );
        return {
          aiInsight,
          aiError: null,
          model,
        };
      } catch (err) {
        const classified = classifyGeminiError(err);
        lastErrorMessage = classified.message;

        if (classified.status === 429) {
          setModelCooldown(
            keyState.fingerprint,
            model,
            classified.retryAfterSeconds ?? 180,
            classified.message,
            'quota'
          );
          continue;
        }

        if (classified.status === 503) {
          setModelCooldown(
            keyState.fingerprint,
            model,
            classified.retryAfterSeconds ?? 45,
            classified.message,
            'overload'
          );
          continue;
        }

        if (classified.status === 403) {
          console.info('Gemini weather insight auth/permission error:', classified.status);
          return {
            aiInsight: null,
            aiError: classified.message,
            model,
          };
        }

        console.info(
          `Gemini weather insight error (${model}):`,
          err instanceof Error ? err.message : String(err)
        );
      }
    }

    return {
      aiInsight: null,
      aiError: lastErrorMessage,
      model: lastModel,
    };
  })();

  aiInsightInFlight.set(inFlightKey, task);
  try {
    return await task;
  } finally {
    aiInsightInFlight.delete(inFlightKey);
  }
}

export const weatherRouter = Router();

weatherRouter.get('/search', async (req: Request, res: Response) => {
  const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (rawQuery.length < 2) {
    res.json({ results: [] });
    return;
  }

  try {
    const results = await searchOpenMeteoLocations(rawQuery);
    res.json({ results });
  } catch (err) {
    console.info('Weather geocoding error:', err instanceof Error ? err.message : String(err));
    res.status(502).json({
      error: 'Không thể tìm kiếm địa điểm ngay lúc này. Vui lòng thử lại sau.',
    });
  }
});

weatherRouter.post('/forecast', async (req: Request, res: Response) => {
  const body = (req.body || {}) as {
    city?: unknown;
    lat?: unknown;
    lon?: unknown;
    label?: unknown;
    forceRefresh?: unknown;
  };

  const forceRefresh = body.forceRefresh === true;
  let targetLocation: WeatherLocationOption | null = null;

  try {
    const hasCoords =
      typeof body.lat === 'number' &&
      typeof body.lon === 'number' &&
      Number.isFinite(body.lat) &&
      Number.isFinite(body.lon);

    if (hasCoords) {
      const lat = body.lat as number;
      const lon = body.lon as number;
      if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
        res.status(400).json({ error: 'Tọa độ địa lý không hợp lệ.' });
        return;
      }
      const passedLabel =
        typeof body.label === 'string' ? body.label.trim().slice(0, 120) : '';
      const resolvedLabel =
        passedLabel || (await reverseGeocodeLabel(lat, lon)) || 'Vị trí hiện tại';
      targetLocation = {
        name: resolvedLabel.split(',')[0]?.trim() || 'Vị trí hiện tại',
        admin1: '',
        country: '',
        latitude: Number(lat.toFixed(4)),
        longitude: Number(lon.toFixed(4)),
        timezone: 'auto',
        displayName: resolvedLabel,
      };
    } else {
      const cityInput =
        typeof body.city === 'string' && body.city.trim()
          ? body.city.trim().slice(0, 80)
          : 'Hà Nội';
      const matches = await searchOpenMeteoLocations(cityInput);
      if (matches.length === 0) {
        res.status(404).json({
          error: `Không tìm thấy địa điểm "${cityInput}". Bạn hãy thử tên thành phố khác (ví dụ: Hà Nội, Đà Nẵng, TP. Hồ Chí Minh).`,
        });
        return;
      }
      targetLocation = matches[0];
    }

    const telemetry = await fetchOpenMeteoTelemetry(targetLocation, forceRefresh);
    const insightResult = await resolveWeatherAiInsight(telemetry, forceRefresh);

    res.json({
      weather: telemetry,
      aiInsight: insightResult.aiInsight,
      aiError: insightResult.aiError,
      model: insightResult.model,
    });
  } catch (err) {
    console.info('Weather forecast error:', err instanceof Error ? err.message : String(err));
    res.status(502).json({
      error: 'Không thể tải dữ liệu khí tượng lúc này. Vui lòng kiểm tra mạng và thử lại.',
    });
  }
});

weatherRouter.post('/ask', async (req: Request, res: Response) => {
  const body = (req.body || {}) as {
    question?: unknown;
    weather?: unknown;
  };

  const question = typeof body.question === 'string' ? body.question.trim() : '';
  if (!question) {
    res.status(400).json({ error: 'Vui lòng nhập câu hỏi về thời tiết.' });
    return;
  }
  if (question.length > 300) {
    res.status(400).json({ error: 'Câu hỏi tối đa 300 ký tự.' });
    return;
  }

  const keyState = getApiKeyState();
  if (!keyState) {
    res.status(503).json({
      error:
        'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Vui lòng thêm GEMINI_API_KEY trong phần Settings > Secrets.',
    });
    return;
  }

  const weatherInput = body.weather as Partial<WeatherTelemetry> | undefined;
  if (!weatherInput || !weatherInput.current || !weatherInput.location) {
    res.status(400).json({ error: 'Thiếu dữ liệu thời tiết hiện tại để phân tích.' });
    return;
  }

  const lat = Number(weatherInput.location.latitude ?? 0);
  const lon = Number(weatherInput.location.longitude ?? 0);
  const askKey = `${keyState.fingerprint}:${lat.toFixed(2)},${lon.toFixed(2)}:${question.toLowerCase()}`;

  const cachedAnswer = getFreshCache(askCache, askKey);
  if (cachedAnswer) {
    res.json(cachedAnswer);
    return;
  }

  const existingAsk = askInFlight.get(askKey);
  if (existingAsk) {
    try {
      const result = await existingAsk;
      res.json(result);
      return;
    } catch (err) {
      const classified = classifyGeminiError(err);
      res.status(classified.status).json({ error: classified.message });
      return;
    }
  }

  const availableModels = WEATHER_MODEL_CHAIN.filter(
    (model) => !getActiveModelCooldown(keyState.fingerprint, model)
  );
  if (availableModels.length === 0) {
    const soonest = WEATHER_MODEL_CHAIN.map((model) =>
      getActiveModelCooldown(keyState.fingerprint, model)
    )
      .filter((item): item is ModelCooldownState => item !== null)
      .sort((a, b) => a.untilMs - b.untilMs)[0];
    const remainingSecs = soonest
      ? Math.max(10, Math.ceil((soonest.untilMs - Date.now()) / 1000))
      : 60;

    const isOverload = soonest?.message.includes('quá tải');
    res.status(isOverload ? 503 : 429).json({
      error:
        soonest?.message ||
        `Dịch vụ Gemini AI đang tạm bận (${formatWaitTimeVi(remainingSecs)} nữa có thể thử lại).`,
    });
    return;
  }

  const compactContext = {
    location: weatherInput.location.displayName,
    current: weatherInput.current,
    nextHours: Array.isArray(weatherInput.hourly24h)
      ? weatherInput.hourly24h.slice(0, 12).map((h) => ({
          hour: h.hourLabel,
          temp: h.temperature,
          rainProb: h.precipitationProbability,
          condition: h.conditionLabel,
        }))
      : [],
    daily: Array.isArray(weatherInput.daily7d)
      ? weatherInput.daily7d.slice(0, 7).map((d) => ({
          day: `${d.dayLabel} (${d.shortDate})`,
          min: d.tempMin,
          max: d.tempMax,
          rainProb: d.precipitationProbabilityMax,
          uvMax: d.uvIndexMax,
          condition: d.conditionLabel,
        }))
      : [],
  };

  const askTask = (async () => {
    const ai = getGeminiClient(keyState.apiKey);
    let lastError: unknown = new Error('AI chưa tạo được câu trả lời.');

    for (const model of availableModels) {
      try {
        const thinkingLevel =
          model === FALLBACK_WEATHER_MODEL ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW;
        const response = await ai.models.generateContent({
          model,
          contents: [
            `Bạn là trợ lý dự báo thời tiết bằng tiếng Việt cho Góc Riêng.`,
            `Chỉ trả lời dựa trên số liệu thời tiết thực tế dưới đây. Giữ câu trả lời rõ ràng, thực tế, thân thiện, khoảng 2-5 câu (không dùng markdown phức tạp).`,
            `Dữ liệu thời tiết:\n${JSON.stringify(compactContext)}`,
            `Câu hỏi của người dùng: ${question}`,
          ].join('\n\n'),
          config: {
            thinkingConfig: { thinkingLevel },
          },
        });

        const answer = response.text?.trim();
        if (!answer) {
          throw new Error('AI chưa tạo được câu trả lời. Vui lòng thử lại.');
        }

        const payload = { answer, model };
        setBoundedCache(askCache, askKey, payload, ASK_CACHE_TTL_MS);
        return payload;
      } catch (err) {
        lastError = err;
        const classified = classifyGeminiError(err);
        if (classified.status === 429) {
          setModelCooldown(
            keyState.fingerprint,
            model,
            classified.retryAfterSeconds ?? 180,
            classified.message,
            'quota'
          );
          continue;
        }
        if (classified.status === 503) {
          setModelCooldown(
            keyState.fingerprint,
            model,
            classified.retryAfterSeconds ?? 45,
            classified.message,
            'overload'
          );
          continue;
        }
        throw err;
      }
    }

    throw lastError;
  })();

  askInFlight.set(askKey, askTask);
  try {
    const result = await askTask;
    res.json(result);
  } catch (err) {
    const classified = classifyGeminiError(err);
    if (classified.status !== 429) {
      console.info('Gemini weather ask error:', err instanceof Error ? err.message : String(err));
    }
    res.status(classified.status).json({ error: classified.message });
  } finally {
    askInFlight.delete(askKey);
  }
});
