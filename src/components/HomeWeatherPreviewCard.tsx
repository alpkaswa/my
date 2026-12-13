import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, CloudSun, MapPin, RefreshCw } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import {
  fetchAiWeatherForecast,
  getCachedWeatherForecast,
  getSavedWeatherPreference,
} from '../lib/weatherApi';
import type { WeatherForecastResponse } from '../shared/weather';
import { WeatherConditionIcon } from './WeatherConditionIcon';

export function HomeWeatherPreviewCard() {
  const { navigate } = useApp();
  const [forecast, setForecast] = useState<WeatherForecastResponse | null>(() =>
    getCachedWeatherForecast(getSavedWeatherPreference())
  );
  const [loading, setLoading] = useState(() => !getCachedWeatherForecast(getSavedWeatherPreference()));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadWeather = useCallback(async (opts?: { forceRefresh?: boolean }) => {
    const pref = getSavedWeatherPreference();
    if (!opts?.forceRefresh) {
      const cached = getCachedWeatherForecast(pref);
      if (cached) {
        setForecast(cached);
        setLoading(false);
        setErrorMsg(null);
        return;
      }
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchAiWeatherForecast(pref, { forceRefresh: opts?.forceRefresh });
      setForecast(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể tải thời tiết.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWeather();
  }, [loadWeather]);

  const weather = forecast?.weather ?? null;
  const aiHeadline = forecast?.aiInsight?.headline || null;
  const aiError = forecast?.aiError ?? null;

  return (
    <div className="rounded-2xl site-paper-sheet site-card-hover border p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="w-11 h-11 rounded-xl bg-[#EEF4F0] dark:bg-[#1E2A26] border site-hairline flex items-center justify-center shrink-0">
            {weather ? (
              <WeatherConditionIcon kind={weather.current.iconKind} className="w-6 h-6" />
            ) : (
              <CloudSun className="w-5 h-5 text-[#4C7E6D] dark:text-[#62B89A]" />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-[11px] text-[#6E7D76] dark:text-[#9EB0A8] inline-flex items-center gap-1 max-w-full">
              <MapPin className="w-3 h-3 shrink-0 text-[#4C7E6D] dark:text-[#62B89A]" />
              <span className="truncate">
                {weather ? weather.location.name : 'AI Dự báo thời tiết'}
              </span>
            </p>

            {loading && !weather ? (
              <p className="text-xs text-[#52605A] dark:text-[#9EB0A8] mt-0.5">
                Đang cập nhật thời tiết...
              </p>
            ) : errorMsg && !weather ? (
              <p className="text-xs text-[#B55654] dark:text-[#E58E87] truncate mt-0.5">
                {errorMsg}
              </p>
            ) : weather ? (
              <div className="flex items-baseline gap-2">
                <span className="font-mono-nums text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  {weather.current.temperature}°C
                </span>
                <span className="text-xs text-[#52605A] dark:text-[#9EB0A8] truncate">
                  {weather.current.conditionLabel}
                </span>
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void loadWeather({ forceRefresh: true })}
            disabled={loading}
            aria-label="Làm mới thời tiết"
            title="Làm mới thời tiết"
            className="w-8 h-8 rounded-lg border site-hairline flex items-center justify-center text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] transition-colors disabled:opacity-45"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => navigate('weather')}
            className="px-3 py-1.5 min-h-[34px] rounded-xl bg-[#EBF0ED] dark:bg-[#222B28] hover:bg-[#DDE6E1] dark:hover:bg-[#2B3632] text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-1 transition-colors whitespace-nowrap"
          >
            <span>Dự báo AI</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>
      </div>

      {(aiHeadline || aiError) && (
        <p className="text-xs text-[#52605A] dark:text-[#9EB0A8] leading-relaxed pt-2 border-t site-hairline line-clamp-2">
          {aiHeadline || aiError}
        </p>
      )}
    </div>
  );
}
