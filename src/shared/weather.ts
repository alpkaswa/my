import type { MoodId } from './moods';

export type WeatherIconKind =
  | 'clear-day'
  | 'clear-night'
  | 'partly-cloudy'
  | 'cloudy'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'thunder'
  | 'snow';

export interface WeatherLocationOption {
  name: string;
  admin1: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone: string;
  displayName: string;
}

export interface CurrentWeatherMetrics {
  time: string;
  temperature: number;
  apparentTemperature: number;
  humidity: number;
  precipitation: number;
  precipitationProbability: number;
  windSpeed: number;
  uvIndex: number;
  isDay: boolean;
  weatherCode: number;
  conditionLabel: string;
  iconKind: WeatherIconKind;
}

export interface HourlyWeatherPoint {
  time: string;
  hourLabel: string;
  temperature: number;
  precipitationProbability: number;
  weatherCode: number;
  conditionLabel: string;
  iconKind: WeatherIconKind;
}

export interface DailyWeatherPoint {
  date: string;
  dayLabel: string;
  shortDate: string;
  weatherCode: number;
  conditionLabel: string;
  iconKind: WeatherIconKind;
  tempMin: number;
  tempMax: number;
  precipitationProbabilityMax: number;
  windSpeedMax: number;
  uvIndexMax: number;
  sunrise: string;
  sunset: string;
}

export interface WeatherTelemetry {
  location: WeatherLocationOption;
  fetchedAt: string;
  current: CurrentWeatherMetrics;
  hourly24h: HourlyWeatherPoint[];
  daily7d: DailyWeatherPoint[];
}

export interface WeatherAiInsight {
  headline: string;
  forecast24h: string;
  weekTrend: string;
  clothingTip: string;
  activityTip: string;
  wellbeingNote: string;
  journalTitle: string;
  journalPrompt: string;
  suggestedMoodId: MoodId;
}

export interface WeatherForecastResponse {
  weather: WeatherTelemetry;
  aiInsight: WeatherAiInsight | null;
  aiError: string | null;
  model: string;
}

export interface WeatherAskResponse {
  answer: string;
  model: string;
}
