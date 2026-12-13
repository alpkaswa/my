import type {
  WeatherAskResponse,
  WeatherForecastResponse,
  WeatherLocationOption,
  WeatherTelemetry,
} from '../shared/weather';

const STORAGE_LOCATION_KEY = 'gocrieng_weather_location';
const STORAGE_FORECAST_CACHE_KEY = 'gocrieng_weather_cache_v1';
const AI_SUCCESS_CACHE_TTL_MS = 30 * 60 * 1000;
const AI_ERROR_CACHE_TTL_MS = 2 * 60 * 1000;
const MAX_LOCAL_CACHE_ENTRIES = 12;

export interface SavedWeatherPreference {
  city?: string;
  lat?: number;
  lon?: number;
  label?: string;
}

interface CachedForecastEntry {
  expiresAt: number;
  data: WeatherForecastResponse;
}

const memoryForecastCache = new Map<string, CachedForecastEntry>();
const inFlightForecasts = new Map<string, Promise<WeatherForecastResponse>>();

export const POPULAR_VN_CITIES: { label: string; query: string }[] = [
  { label: 'Hà Nội', query: 'Hà Nội' },
  { label: 'TP. Hồ Chí Minh', query: 'Ho Chi Minh City' },
  { label: 'Đà Nẵng', query: 'Đà Nẵng' },
  { label: 'Đà Lạt', query: 'Đà Lạt' },
  { label: 'Huế', query: 'Huế' },
  { label: 'Nha Trang', query: 'Nha Trang' },
];

function buildPreferenceCacheKey(pref: SavedWeatherPreference): string {
  if (
    typeof pref.lat === 'number' &&
    typeof pref.lon === 'number' &&
    Number.isFinite(pref.lat) &&
    Number.isFinite(pref.lon)
  ) {
    return `coords:${pref.lat.toFixed(2)},${pref.lon.toFixed(2)}`;
  }
  const city = (pref.city || pref.label || 'Hà Nội').trim().toLowerCase();
  return `city:${city}`;
}

function readLocalCacheMap(): Record<string, CachedForecastEntry> {
  try {
    const raw = localStorage.getItem(STORAGE_FORECAST_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CachedForecastEntry>;
    if (!parsed || typeof parsed !== 'object') return {};
    const now = Date.now();
    const fresh: Record<string, CachedForecastEntry> = {};
    for (const [key, entry] of Object.entries(parsed)) {
      if (
        entry &&
        typeof entry.expiresAt === 'number' &&
        entry.expiresAt > now &&
        entry.data &&
        entry.data.weather
      ) {
        fresh[key] = entry;
      }
    }
    return fresh;
  } catch {
    return {};
  }
}

function writeLocalCacheEntries(keys: string[], entry: CachedForecastEntry): void {
  for (const key of keys) {
    memoryForecastCache.set(key, entry);
  }
  try {
    const existing = readLocalCacheMap();
    for (const key of keys) {
      existing[key] = entry;
    }
    const entries = Object.entries(existing)
      .sort((a, b) => b[1].expiresAt - a[1].expiresAt)
      .slice(0, MAX_LOCAL_CACHE_ENTRIES);
    localStorage.setItem(STORAGE_FORECAST_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore storage quota errors
  }
}

export function getCachedWeatherForecast(
  params: SavedWeatherPreference
): WeatherForecastResponse | null {
  const key = buildPreferenceCacheKey(params);
  const now = Date.now();
  const mem = memoryForecastCache.get(key);
  if (mem && mem.expiresAt > now) {
    return mem.data;
  }
  if (mem) {
    memoryForecastCache.delete(key);
  }

  const localMap = readLocalCacheMap();
  const localEntry = localMap[key];
  if (localEntry && localEntry.expiresAt > now) {
    memoryForecastCache.set(key, localEntry);
    return localEntry.data;
  }
  return null;
}

export function getSavedWeatherPreference(): SavedWeatherPreference {
  try {
    const raw = localStorage.getItem(STORAGE_LOCATION_KEY);
    if (!raw) return { city: 'Hà Nội', label: 'Hà Nội' };
    const parsed = JSON.parse(raw) as SavedWeatherPreference;
    if (
      typeof parsed.lat === 'number' &&
      typeof parsed.lon === 'number' &&
      Number.isFinite(parsed.lat) &&
      Number.isFinite(parsed.lon)
    ) {
      return {
        lat: parsed.lat,
        lon: parsed.lon,
        label: typeof parsed.label === 'string' ? parsed.label : undefined,
      };
    }
    if (typeof parsed.city === 'string' && parsed.city.trim()) {
      return { city: parsed.city.trim(), label: parsed.label || parsed.city.trim() };
    }
  } catch {
    // ignore storage errors
  }
  return { city: 'Hà Nội', label: 'Hà Nội' };
}

export function saveWeatherPreference(pref: SavedWeatherPreference): void {
  try {
    localStorage.setItem(STORAGE_LOCATION_KEY, JSON.stringify(pref));
  } catch {
    // ignore storage errors
  }
}

async function parseErrorResponse(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    if (typeof data.error === 'string' && data.error.trim()) {
      return data.error;
    }
  } catch {
    // ignore non-json
  }
  return fallback;
}

export async function searchWeatherLocations(query: string): Promise<WeatherLocationOption[]> {
  const clean = query.trim();
  if (clean.length < 2) return [];
  const res = await fetch(`/api/weather/search?q=${encodeURIComponent(clean)}`);
  if (!res.ok) {
    throw new Error(await parseErrorResponse(res, 'Không thể tìm địa điểm lúc này.'));
  }
  const data = (await res.json()) as { results?: WeatherLocationOption[] };
  return Array.isArray(data.results) ? data.results : [];
}

export async function fetchAiWeatherForecast(
  params: SavedWeatherPreference,
  opts?: { forceRefresh?: boolean }
): Promise<WeatherForecastResponse> {
  const forceRefresh = opts?.forceRefresh === true;
  if (!forceRefresh) {
    const cached = getCachedWeatherForecast(params);
    if (cached) {
      return cached;
    }
  }

  const reqKey = buildPreferenceCacheKey(params);
  const flightKey = `${reqKey}:${forceRefresh ? '1' : '0'}`;
  const existingPromise = inFlightForecasts.get(flightKey);
  if (existingPromise) {
    return existingPromise;
  }

  const requestPromise = (async () => {
    const res = await fetch('/api/weather/forecast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...params,
        ...(forceRefresh ? { forceRefresh: true } : {}),
      }),
    });
    if (!res.ok) {
      throw new Error(await parseErrorResponse(res, 'Không thể tải dữ liệu dự báo thời tiết.'));
    }
    const payload = (await res.json()) as WeatherForecastResponse;
    const ttl = payload.aiInsight ? AI_SUCCESS_CACHE_TTL_MS : AI_ERROR_CACHE_TTL_MS;
    const coordsKey = buildPreferenceCacheKey({
      lat: payload.weather.location.latitude,
      lon: payload.weather.location.longitude,
    });
    const keysToWrite = Array.from(new Set([reqKey, coordsKey]));
    writeLocalCacheEntries(keysToWrite, {
      expiresAt: Date.now() + ttl,
      data: payload,
    });
    return payload;
  })();

  inFlightForecasts.set(flightKey, requestPromise);
  try {
    return await requestPromise;
  } finally {
    inFlightForecasts.delete(flightKey);
  }
}

export async function askWeatherAi(
  question: string,
  weather: WeatherTelemetry
): Promise<WeatherAskResponse> {
  const res = await fetch('/api/weather/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, weather }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorResponse(res, 'AI chưa thể trả lời câu hỏi lúc này.'));
  }
  return (await res.json()) as WeatherAskResponse;
}
