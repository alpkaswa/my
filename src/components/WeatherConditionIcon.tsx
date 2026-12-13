import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Moon,
  Sun,
} from 'lucide-react';
import type { WeatherIconKind } from '../shared/weather';

export function WeatherConditionIcon({
  kind,
  className = 'w-6 h-6',
}: {
  kind: WeatherIconKind;
  className?: string;
}) {
  switch (kind) {
    case 'clear-day':
      return <Sun className={`${className} text-[#CF8A23] dark:text-[#F0B85B]`} />;
    case 'clear-night':
      return <Moon className={`${className} text-[#56779B] dark:text-[#93B4DC]`} />;
    case 'partly-cloudy':
      return <CloudSun className={`${className} text-[#4C7E6D] dark:text-[#78C2A8]`} />;
    case 'cloudy':
      return <Cloud className={`${className} text-[#6E7D76] dark:text-[#9EB0A8]`} />;
    case 'fog':
      return <CloudFog className={`${className} text-[#6D7A88] dark:text-[#A8B6C4]`} />;
    case 'drizzle':
      return <CloudDrizzle className={`${className} text-[#4879BF] dark:text-[#78A7EB]`} />;
    case 'rain':
      return <CloudRain className={`${className} text-[#3D6FB5] dark:text-[#76A8EE]`} />;
    case 'thunder':
      return <CloudLightning className={`${className} text-[#925DB2] dark:text-[#C594E5]`} />;
    case 'snow':
      return <CloudSnow className={`${className} text-[#5A8FC2] dark:text-[#9BC7F0]`} />;
    default:
      return <CloudSun className={`${className} text-[#4C7E6D] dark:text-[#78C2A8]`} />;
  }
}
