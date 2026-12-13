import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  CloudSun,
  Compass,
  Droplets,
  MapPin,
  MessageCircle,
  Navigation,
  PenLine,
  RefreshCw,
  Search,
  Send,
  Shirt,
  Sun,
  Sunrise,
  Sunset,
  Thermometer,
  Umbrella,
  Wind,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import {
  askWeatherAi,
  fetchAiWeatherForecast,
  getCachedWeatherForecast,
  getSavedWeatherPreference,
  POPULAR_VN_CITIES,
  saveWeatherPreference,
  searchWeatherLocations,
  type SavedWeatherPreference,
} from '../lib/weatherApi';
import { MOOD_MAP } from '../shared/moods';
import type { WeatherForecastResponse, WeatherLocationOption } from '../shared/weather';
import { WeatherConditionIcon } from '../components/WeatherConditionIcon';

interface WeatherQaItem {
  id: string;
  question: string;
  answer: string;
}

const QUICK_WEATHER_QUESTIONS = [
  'Hôm nay khung giờ nào ra ngoài dễ chịu nhất?',
  'Có cần mang theo ô hoặc áo khoác không?',
  'Cuối tuần tới thời tiết có mưa nhiều không?',
];

export function WeatherPage() {
  const { navigate, showToast } = useApp();

  const [activePref, setActivePref] = useState<SavedWeatherPreference>(() =>
    getSavedWeatherPreference()
  );
  const [data, setData] = useState<WeatherForecastResponse | null>(() =>
    getCachedWeatherForecast(getSavedWeatherPreference())
  );
  const [loading, setLoading] = useState(() => !getCachedWeatherForecast(getSavedWeatherPreference()));
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<WeatherLocationOption[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);

  const [questionInput, setQuestionInput] = useState('');
  const [askingAi, setAskingAi] = useState(false);
  const [qaError, setQaError] = useState<string | null>(null);
  const [qaList, setQaList] = useState<WeatherQaItem[]>([]);

  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const reqSeqRef = useRef(0);

  const loadForecast = useCallback(
    async (pref: SavedWeatherPreference, opts?: { isRefresh?: boolean }) => {
      const forceRefresh = opts?.isRefresh === true;
      if (!forceRefresh) {
        const cached = getCachedWeatherForecast(pref);
        if (cached) {
          setData(cached);
          setLoading(false);
          setRefreshing(false);
          setErrorMsg(null);
          return;
        }
      }

      const seq = ++reqSeqRef.current;
      setErrorMsg(null);
      if (forceRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const res = await fetchAiWeatherForecast(pref, { forceRefresh });
        if (seq !== reqSeqRef.current) return;
        setData(res);
        setQaError(null);
        saveWeatherPreference({
          lat: res.weather.location.latitude,
          lon: res.weather.location.longitude,
          label: res.weather.location.displayName,
        });
      } catch (err) {
        if (seq !== reqSeqRef.current) return;
        const msg = err instanceof Error ? err.message : 'Không thể tải dữ liệu thời tiết.';
        setErrorMsg(msg);
      } finally {
        if (seq === reqSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    void loadForecast(activePref);
  }, [activePref, loadForecast]);

  // Close location search dropdown on outside click
  useEffect(() => {
    if (!searchOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [searchOpen]);

  // Debounced city search
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      setSearching(false);
      return;
    }

    let active = true;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const results = await searchWeatherLocations(trimmed);
        if (!active) return;
        setSearchResults(results);
        setSearchOpen(true);
      } catch {
        if (!active) return;
        setSearchResults([]);
      } finally {
        if (active) setSearching(false);
      }
    }, 280);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  const handleSelectLocation = (loc: WeatherLocationOption) => {
    setSearchOpen(false);
    setSearchQuery('');
    setQaList([]);
    setActivePref({
      lat: loc.latitude,
      lon: loc.longitude,
      label: loc.displayName,
    });
  };

  const handleSelectPresetCity = (query: string, label: string) => {
    setSearchOpen(false);
    setSearchQuery('');
    setQaList([]);
    setActivePref({ city: query, label });
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (!trimmed) return;
    if (searchResults.length > 0) {
      handleSelectLocation(searchResults[0]);
      return;
    }
    setSearchOpen(false);
    setQaList([]);
    setActivePref({ city: trimmed, label: trimmed });
    setSearchQuery('');
  };

  const handleUseMyLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      showToast('Trình duyệt hiện không hỗ trợ định vị GPS.', 'error');
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingGps(false);
        setQaList([]);
        setActivePref({
          lat: Number(pos.coords.latitude.toFixed(4)),
          lon: Number(pos.coords.longitude.toFixed(4)),
        });
      },
      () => {
        setLocatingGps(false);
        showToast('Không thể truy cập vị trí. Bạn có thể tìm tên thành phố thủ công.', 'error');
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  const handleAskAi = async (rawQuestion?: string) => {
    if (!data?.weather) return;
    const clean = (rawQuestion ?? questionInput).trim();
    if (!clean || askingAi) return;

    setAskingAi(true);
    setQaError(null);
    try {
      const res = await askWeatherAi(clean, data.weather);
      setQaList((prev) => [
        { id: `${Date.now()}`, question: clean, answer: res.answer },
        ...prev.slice(0, 4),
      ]);
      if (!rawQuestion) setQuestionInput('');
    } catch (err) {
      setQaError(err instanceof Error ? err.message : 'AI chưa thể trả lời lúc này.');
    } finally {
      setAskingAi(false);
    }
  };

  const handleWriteWeatherDiary = () => {
    if (!data?.weather) return;
    const insight = data.aiInsight;
    const w = data.weather;
    const title =
      insight?.journalTitle || `Bầu trời ${w.location.name} hôm nay (${w.current.temperature}°C)`;
    const promptBody = insight
      ? `${insight.journalPrompt}\n\n(Thời tiết tại ${w.location.displayName}: ${w.current.temperature}°C, ${w.current.conditionLabel.toLowerCase()})`
      : `Hôm nay tại ${w.location.displayName} trời ${w.current.conditionLabel.toLowerCase()}, nhiệt độ khoảng ${w.current.temperature}°C. Mình cảm thấy...`;

    navigate('diary', {
      prefillPrompt: {
        title,
        content: promptBody,
        moods: [insight?.suggestedMoodId || 'peaceful'],
        tags: ['Thời tiết', 'Nhật ký mỗi ngày'],
      },
    });
  };

  const weekTempBounds = useMemo(() => {
    if (!data?.weather.daily7d.length) return { min: 15, max: 35 };
    let min = Infinity;
    let max = -Infinity;
    for (const d of data.weather.daily7d) {
      if (d.tempMin < min) min = d.tempMin;
      if (d.tempMax > max) max = d.tempMax;
    }
    if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) {
      return { min: 15, max: 35 };
    }
    return { min, max };
  }, [data?.weather.daily7d]);

  const weather = data?.weather ?? null;
  const aiInsight = data?.aiInsight ?? null;
  const aiError = data?.aiError ?? null;
  const currentLocationName = weather?.location.name || activePref.label || 'Hà Nội';
  const suggestedMood = aiInsight ? MOOD_MAP[aiInsight.suggestedMoodId] : null;

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Header & Location Toolbar */}
      <section className="rounded-2xl site-paper-sheet border p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => navigate('home')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:underline mb-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Quay lại trang chủ</span>
            </button>
            <div className="flex items-center gap-2.5">
              <CloudSun className="w-6 h-6 text-[#4C7E6D] dark:text-[#62B89A] shrink-0" />
              <h1 className="font-serif-display text-2xl sm:text-3xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                AI Dự báo thời tiết
              </h1>
            </div>
            <p className="text-sm text-[#52605A] dark:text-[#9EB0A8]">
              Theo dõi khí tượng thời gian thực và nhận phân tích 24 giờ, 7 ngày cùng gợi ý chăm sóc ngày mới từ AI.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleUseMyLocation}
              disabled={locatingGps || loading}
              className="px-3.5 py-2 min-h-[40px] rounded-xl bg-[#EBF0ED] dark:bg-[#222B28] hover:bg-[#DDE6E1] dark:hover:bg-[#2B3632] text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <Navigation className={`w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A] ${locatingGps ? 'animate-pulse' : ''}`} />
              <span>{locatingGps ? 'Đang định vị...' : 'Vị trí của tôi'}</span>
            </button>
            <button
              type="button"
              onClick={() => void loadForecast(activePref, { isRefresh: true })}
              disabled={loading || refreshing}
              aria-label="Làm mới dự báo thời tiết"
              className="px-3.5 py-2 min-h-[40px] rounded-xl border site-hairline hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28] text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Làm mới</span>
            </button>
          </div>
        </div>

        {/* Search Input + Quick City Picks */}
        <div className="space-y-3">
          <div ref={searchBoxRef} className="relative max-w-xl">
            <form onSubmit={handleSearchSubmit} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#6E7D76] dark:text-[#9EB0A8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onFocus={() => {
                    if (searchResults.length > 0) setSearchOpen(true);
                  }}
                  placeholder="Tìm thành phố hoặc tỉnh (ví dụ: Hà Nội, Đà Lạt, Tokyo...)"
                  className="w-full pl-10 pr-4 py-2.5 min-h-[44px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-sm text-[#18221E] dark:text-[#EEF3F0] placeholder:text-[#6E7D76] dark:placeholder:text-[#7F9189]"
                />
              </div>
              <button
                type="submit"
                disabled={!searchQuery.trim()}
                className="px-4 py-2.5 min-h-[44px] rounded-xl site-btn-primary text-xs font-medium whitespace-nowrap disabled:opacity-45"
              >
                Xem thời tiết
              </button>
            </form>

            {searchOpen && (searchResults.length > 0 || searching) && (
              <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 rounded-2xl bg-white dark:bg-[#19201E] border border-[#DCE4DF] dark:border-[#2B3632] shadow-lg shadow-black/10 dark:shadow-black/35 overflow-hidden">
                {searching && searchResults.length === 0 ? (
                  <p className="px-4 py-3 text-xs text-[#52605A] dark:text-[#9EB0A8]">
                    Đang tìm địa điểm...
                  </p>
                ) : (
                  <ul className="divide-y divide-[#DCE4DF] dark:divide-[#2B3632]">
                    {searchResults.map((loc, idx) => (
                      <li key={`${loc.latitude}-${loc.longitude}-${idx}`}>
                        <button
                          type="button"
                          onClick={() => handleSelectLocation(loc)}
                          className="w-full px-4 py-2.5 text-left text-sm hover:bg-[#F6F8F7] dark:hover:bg-[#222B28] flex items-center justify-between gap-2 transition-colors"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <MapPin className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A] shrink-0" />
                            <span className="text-[#18221E] dark:text-[#EEF3F0] truncate">
                              {loc.displayName}
                            </span>
                          </span>
                          <span className="text-[11px] font-mono-nums text-[#6E7D76] dark:text-[#9EB0A8] shrink-0">
                            {loc.latitude.toFixed(2)}, {loc.longitude.toFixed(2)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[#6E7D76] dark:text-[#9EB0A8] mr-1">Gợi ý nhanh:</span>
            {POPULAR_VN_CITIES.map((city) => {
              const isSelected = currentLocationName.toLowerCase() === city.label.toLowerCase();
              return (
                <button
                  key={city.label}
                  type="button"
                  onClick={() => handleSelectPresetCity(city.query, city.label)}
                  className={`px-3 py-1.5 min-h-[34px] rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                    isSelected
                      ? 'site-btn-primary'
                      : 'bg-[#EBF0ED] dark:bg-[#222B28] hover:bg-[#DDE6E1] dark:hover:bg-[#2B3632] text-[#18221E] dark:text-[#EEF3F0]'
                  }`}
                >
                  {city.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Main Content States */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={loading && !weather ? 'loading' : errorMsg && !weather ? 'error' : weather ? weather.location.displayName : 'empty'}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-6"
        >
      {loading && !weather ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-6">
            <div className="h-56 rounded-2xl bg-[#EBF0ED]/80 dark:bg-[#222B28] animate-pulse" />
            <div className="h-40 rounded-2xl bg-[#EBF0ED]/80 dark:bg-[#222B28] animate-pulse" />
          </div>
          <div className="lg:col-span-5 space-y-6">
            <div className="h-80 rounded-2xl bg-[#EBF0ED]/80 dark:bg-[#222B28] animate-pulse" />
          </div>
        </div>
      ) : errorMsg && !weather ? (
        <section className="rounded-2xl site-paper-sheet border p-8 text-center space-y-4">
          <AlertCircle className="w-8 h-8 text-[#B55654] dark:text-[#E58E87] mx-auto" />
          <p className="text-sm text-[#18221E] dark:text-[#EEF3F0] max-w-md mx-auto">{errorMsg}</p>
          <button
            type="button"
            onClick={() => void loadForecast(activePref, { isRefresh: true })}
            className="px-5 py-2.5 min-h-[42px] rounded-xl site-btn-primary text-xs font-medium"
          >
            Thử tải lại
          </button>
        </section>
      ) : weather ? (
        <>
          {errorMsg && (
            <div className="rounded-xl border border-[#E58E87]/40 bg-[#FDF5F4] dark:bg-[#332020] px-4 py-3 text-xs text-[#B55654] dark:text-[#E58E87] flex items-center justify-between gap-3">
              <span>{errorMsg}</span>
              <button
                type="button"
                onClick={() => void loadForecast(activePref, { isRefresh: true })}
                className="font-medium underline shrink-0"
              >
                Thử lại
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Real-Time Telemetry + 24h + 7d */}
            <div className="lg:col-span-7 space-y-6">
              {/* Current Conditions Hero Card */}
              <section className="rounded-2xl site-paper-sheet site-card-hover border p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A]">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span>{weather.location.displayName}</span>
                    </p>
                    <div className="flex items-baseline gap-4 pt-1">
                      <span className="font-mono-nums text-5xl sm:text-6xl font-semibold tracking-tight text-[#18221E] dark:text-[#EEF3F0]">
                        {weather.current.temperature}°C
                      </span>
                      <div className="space-y-0.5">
                        <p className="text-base font-medium text-[#18221E] dark:text-[#EEF3F0]">
                          {weather.current.conditionLabel}
                        </p>
                        <p className="text-xs text-[#52605A] dark:text-[#9EB0A8] font-mono-nums">
                          Cảm giác như {weather.current.apparentTemperature}°C
                          {weather.daily7d[0] && (
                            <>
                              {' '}
                              · Hôm nay {weather.daily7d[0].tempMin}° / {weather.daily7d[0].tempMax}°
                            </>
                          )}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="w-14 h-14 rounded-2xl bg-[#EBF0ED]/80 dark:bg-[#222B28] border site-hairline flex items-center justify-center shrink-0">
                    <WeatherConditionIcon kind={weather.current.iconKind} className="w-8 h-8" />
                  </div>
                </div>

                {/* Key Metrics Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t site-hairline">
                  <div className="rounded-xl bg-[#F6F8F7] dark:bg-[#141A18] border site-hairline p-3">
                    <p className="text-[11px] text-[#6E7D76] dark:text-[#9EB0A8] inline-flex items-center gap-1">
                      <Droplets className="w-3.5 h-3.5 text-[#4879BF] dark:text-[#78A7EB]" />
                      <span>Độ ẩm</span>
                    </p>
                    <p className="mt-1 font-mono-nums text-base font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                      {weather.current.humidity}%
                    </p>
                  </div>

                  <div className="rounded-xl bg-[#F6F8F7] dark:bg-[#141A18] border site-hairline p-3">
                    <p className="text-[11px] text-[#6E7D76] dark:text-[#9EB0A8] inline-flex items-center gap-1">
                      <Umbrella className="w-3.5 h-3.5 text-[#3D6FB5] dark:text-[#76A8EE]" />
                      <span>Khả năng mưa</span>
                    </p>
                    <p className="mt-1 font-mono-nums text-base font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                      {weather.current.precipitationProbability}%
                    </p>
                  </div>

                  <div className="rounded-xl bg-[#F6F8F7] dark:bg-[#141A18] border site-hairline p-3">
                    <p className="text-[11px] text-[#6E7D76] dark:text-[#9EB0A8] inline-flex items-center gap-1">
                      <Wind className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                      <span>Tốc độ gió</span>
                    </p>
                    <p className="mt-1 font-mono-nums text-base font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                      {weather.current.windSpeed} km/h
                    </p>
                  </div>

                  <div className="rounded-xl bg-[#F6F8F7] dark:bg-[#141A18] border site-hairline p-3">
                    <p className="text-[11px] text-[#6E7D76] dark:text-[#9EB0A8] inline-flex items-center gap-1">
                      <Sun className="w-3.5 h-3.5 text-[#CF8A23] dark:text-[#F0B85B]" />
                      <span>Chỉ số UV</span>
                    </p>
                    <p className="mt-1 font-mono-nums text-base font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                      {weather.current.uvIndex}
                    </p>
                  </div>
                </div>

                {weather.daily7d[0] && (
                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#52605A] dark:text-[#9EB0A8] pt-1">
                    <span className="inline-flex items-center gap-1.5 font-mono-nums">
                      <Sunrise className="w-3.5 h-3.5 text-[#CF8A23] dark:text-[#F0B85B]" />
                      Bình minh {weather.daily7d[0].sunrise}
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-mono-nums">
                      <Sunset className="w-3.5 h-3.5 text-[#C9685D] dark:text-[#E58E87]" />
                      Hoàng hôn {weather.daily7d[0].sunset}
                    </span>
                  </div>
                )}
              </section>

              {/* 24-Hour Hourly Forecast */}
              <section className="rounded-2xl site-paper-sheet border p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                    Diễn biến 24 giờ tới
                  </h2>
                  <span className="text-xs text-[#6E7D76] dark:text-[#9EB0A8]">
                    Múi giờ {weather.location.timezone}
                  </span>
                </div>

                <div className="flex gap-2.5 overflow-x-auto pb-2 no-scrollbar">
                  {weather.hourly24h.map((item, idx) => (
                    <div
                      key={`${item.time}-${idx}`}
                      className={`min-w-[78px] shrink-0 rounded-xl border p-3 flex flex-col items-center gap-2 ${
                        idx === 0
                          ? 'bg-[#EEF4F0] dark:bg-[#1E2A26] border-[#4C7E6D]/35 dark:border-[#62B89A]/35'
                          : 'bg-[#F6F8F7] dark:bg-[#141A18] site-hairline'
                      }`}
                    >
                      <span className="text-[11px] font-mono-nums text-[#52605A] dark:text-[#9EB0A8]">
                        {item.hourLabel}
                      </span>
                      <WeatherConditionIcon kind={item.iconKind} className="w-5 h-5" />
                      <span className="font-mono-nums text-sm font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                        {item.temperature}°
                      </span>
                      <span className="text-[10px] font-mono-nums text-[#4879BF] dark:text-[#78A7EB]">
                        {item.precipitationProbability}% mưa
                      </span>
                    </div>
                  ))}
                </div>
              </section>

              {/* 7-Day Forecast */}
              <section className="rounded-2xl site-paper-sheet border p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                    Dự báo 7 ngày tới
                  </h2>
                  <span className="text-xs text-[#6E7D76] dark:text-[#9EB0A8] inline-flex items-center gap-1">
                    <Thermometer className="w-3.5 h-3.5" />
                    <span>Thấp / Cao (°C)</span>
                  </span>
                </div>

                <div className="divide-y site-hairline">
                  {weather.daily7d.map((day) => {
                    const span = Math.max(1, weekTempBounds.max - weekTempBounds.min);
                    const leftPct = ((day.tempMin - weekTempBounds.min) / span) * 100;
                    const widthPct = Math.max(
                      10,
                      ((day.tempMax - day.tempMin) / span) * 100
                    );

                    return (
                      <div
                        key={day.date}
                        className="py-3 first:pt-1 last:pb-1 grid grid-cols-12 items-center gap-2 text-sm"
                      >
                        <div className="col-span-4 sm:col-span-3 min-w-0">
                          <p className="font-medium text-[#18221E] dark:text-[#EEF3F0] truncate">
                            {day.dayLabel}
                          </p>
                          <p className="text-[11px] font-mono-nums text-[#6E7D76] dark:text-[#9EB0A8]">
                            {day.shortDate}
                          </p>
                        </div>

                        <div className="col-span-3 sm:col-span-4 flex items-center gap-2 min-w-0">
                          <WeatherConditionIcon kind={day.iconKind} className="w-5 h-5 shrink-0" />
                          <span className="hidden sm:inline text-xs text-[#52605A] dark:text-[#9EB0A8] truncate">
                            {day.conditionLabel}
                          </span>
                          <span className="text-[11px] font-mono-nums text-[#4879BF] dark:text-[#78A7EB] shrink-0">
                            {day.precipitationProbabilityMax}%
                          </span>
                        </div>

                        <div className="col-span-5 flex items-center gap-2.5">
                          <span className="font-mono-nums text-xs text-[#6E7D76] dark:text-[#9EB0A8] w-8 text-right shrink-0">
                            {day.tempMin}°
                          </span>
                          <div className="flex-1 h-1.5 rounded-full bg-[#EBF0ED] dark:bg-[#222B28] relative overflow-hidden">
                            <div
                              className="absolute top-0 bottom-0 rounded-full bg-[#4C7E6D] dark:bg-[#62B89A]"
                              style={{
                                left: `${Math.max(0, Math.min(90, leftPct))}%`,
                                width: `${Math.min(100 - Math.max(0, leftPct), widthPct)}%`,
                              }}
                            />
                          </div>
                          <span className="font-mono-nums text-xs font-semibold text-[#18221E] dark:text-[#EEF3F0] w-8 shrink-0">
                            {day.tempMax}°
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>

            {/* Right Column: AI Weather Analysis & Interactive Weather Q&A */}
            <div className="lg:col-span-5 space-y-6">
              {/* Structured AI Insight Panel */}
              <section className="rounded-2xl site-paper-sheet border p-5 sm:p-6 space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A]">
                      Phân tích từ AI
                    </p>
                    <h2 className="mt-1 font-serif-display text-xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                      {aiInsight ? aiInsight.headline : `Tổng quan tại ${weather.location.name}`}
                    </h2>
                  </div>
                </div>

                {aiError && !aiInsight ? (
                  <div className="rounded-xl border border-[#E58E87]/45 bg-[#FDF5F4] dark:bg-[#2E1E1E] p-4 space-y-3">
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="w-4 h-4 text-[#B55654] dark:text-[#E58E87] mt-0.5 shrink-0" />
                      <p className="text-xs leading-relaxed text-[#7A3533] dark:text-[#F0B4AE]">
                        {aiError}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={loading || refreshing}
                      onClick={() => void loadForecast(activePref, { isRefresh: true })}
                      className="px-3.5 py-2 min-h-[36px] rounded-xl bg-white dark:bg-[#19201E] border border-[#DCE4DF] dark:border-[#2B3632] text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#F6F8F7] dark:hover:bg-[#222B28] transition-colors disabled:opacity-50"
                    >
                      {refreshing ? 'Đang thử kết nối...' : 'Thử kết nối lại AI'}
                    </button>
                  </div>
                ) : aiInsight ? (
                  <div className="space-y-4">
                    <div className="rounded-xl bg-[#F6F8F7] dark:bg-[#141A18] border site-hairline p-3.5 space-y-1.5">
                      <p className="text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] inline-flex items-center gap-1.5">
                        <CloudSun className="w-3.5 h-3.5" />
                        <span>Dự báo 24 giờ tới</span>
                      </p>
                      <p className="text-sm leading-relaxed text-[#18221E] dark:text-[#EEF3F0]">
                        {aiInsight.forecast24h}
                      </p>
                    </div>

                    <div className="rounded-xl bg-[#F6F8F7] dark:bg-[#141A18] border site-hairline p-3.5 space-y-1.5">
                      <p className="text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] inline-flex items-center gap-1.5">
                        <Compass className="w-3.5 h-3.5" />
                        <span>Xu hướng 7 ngày</span>
                      </p>
                      <p className="text-sm leading-relaxed text-[#18221E] dark:text-[#EEF3F0]">
                        {aiInsight.weekTrend}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
                      <div className="rounded-xl bg-[#F6F8F7] dark:bg-[#141A18] border site-hairline p-3.5 space-y-1">
                        <p className="text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] inline-flex items-center gap-1.5">
                          <Shirt className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                          <span>Trang phục gợi ý</span>
                        </p>
                        <p className="text-xs leading-relaxed text-[#18221E] dark:text-[#EEF3F0]">
                          {aiInsight.clothingTip}
                        </p>
                      </div>

                      <div className="rounded-xl bg-[#F6F8F7] dark:bg-[#141A18] border site-hairline p-3.5 space-y-1">
                        <p className="text-xs font-medium text-[#52605A] dark:text-[#9EB0A8] inline-flex items-center gap-1.5">
                          <Navigation className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
                          <span>Nhịp sinh hoạt phù hợp</span>
                        </p>
                        <p className="text-xs leading-relaxed text-[#18221E] dark:text-[#EEF3F0]">
                          {aiInsight.activityTip}
                        </p>
                      </div>
                    </div>

                    {/* Calm Journaling Bridge */}
                    <div className="pt-4 border-t site-hairline space-y-3">
                      <p className="text-xs text-[#52605A] dark:text-[#9EB0A8] leading-relaxed">
                        {aiInsight.wellbeingNote}
                      </p>
                      {suggestedMood && (
                        <p className="text-xs text-[#6E7D76] dark:text-[#9EB0A8]">
                          Tâm trạng gợi ý: {suggestedMood.emoji} {suggestedMood.label}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={handleWriteWeatherDiary}
                        className="w-full justify-center px-4 py-2.5 min-h-[42px] rounded-xl site-btn-primary text-xs font-medium inline-flex items-center gap-2 transition-all active:scale-[0.99]"
                      >
                        <PenLine className="w-3.5 h-3.5" />
                        <span>Viết nhật ký theo thời tiết hôm nay</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">
                    Đang tổng hợp phân tích thời tiết...
                  </p>
                )}
              </section>

              {/* Interactive AI Weather Q&A */}
              <section className="rounded-2xl site-paper-sheet border p-5 sm:p-6 space-y-4">
                <div className="space-y-1">
                  <h2 className="font-serif-display text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-2">
                    <MessageCircle className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A]" />
                    <span>Hỏi AI về thời tiết {weather.location.name}</span>
                  </h2>
                  <p className="text-xs text-[#52605A] dark:text-[#9EB0A8]">
                    Đặt câu hỏi về giờ đi dạo, chuẩn bị đồ hoặc lịch trình cuối tuần.
                  </p>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {QUICK_WEATHER_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={askingAi}
                      onClick={() => void handleAskAi(q)}
                      className="px-2.5 py-1.5 rounded-xl bg-[#EBF0ED] dark:bg-[#222B28] hover:bg-[#DDE6E1] dark:hover:bg-[#2B3632] text-[11px] text-left text-[#18221E] dark:text-[#EEF3F0] transition-colors disabled:opacity-50"
                    >
                      {q}
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleAskAi();
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={questionInput}
                    maxLength={300}
                    onChange={(e) => setQuestionInput(e.target.value)}
                    placeholder="Ví dụ: Tối nay 8 giờ đi dạo có mưa không?"
                    className="flex-1 min-w-0 px-3.5 py-2 min-h-[42px] rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline text-xs text-[#18221E] dark:text-[#EEF3F0] placeholder:text-[#6E7D76] dark:placeholder:text-[#7F9189]"
                  />
                  <button
                    type="submit"
                    disabled={!questionInput.trim() || askingAi}
                    aria-label="Gửi câu hỏi cho AI"
                    className="px-3.5 py-2 min-h-[42px] rounded-xl site-btn-primary text-xs font-medium inline-flex items-center gap-1.5 shrink-0 disabled:opacity-45"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{askingAi ? 'Đang hỏi...' : 'Hỏi'}</span>
                  </button>
                </form>

                {qaError && (
                  <p className="text-xs text-[#B55654] dark:text-[#E58E87] leading-relaxed">
                    {qaError}
                  </p>
                )}

                {qaList.length > 0 && (
                  <div className="space-y-3 pt-2 border-t site-hairline">
                    {qaList.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-xl bg-[#F6F8F7] dark:bg-[#141A18] border site-hairline p-3.5 space-y-1.5"
                      >
                        <p className="text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A]">
                          {item.question}
                        </p>
                        <p className="text-xs leading-relaxed text-[#18221E] dark:text-[#EEF3F0] whitespace-pre-line">
                          {item.answer}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        </>
      ) : null}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
