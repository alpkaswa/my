import { CloudRain, Volume2, VolumeX, Waves } from 'lucide-react';
import type { NatureSoundMode } from '../lib/natureSound';

interface NatureSoundBarProps {
  mode: NatureSoundMode;
  volume: number;
  onToggleMode: (target: Exclude<NatureSoundMode, 'off'>) => void;
  onVolumeChange: (volume: number) => void;
}

export function NatureSoundBar({
  mode,
  volume,
  onToggleMode,
  onVolumeChange,
}: NatureSoundBarProps) {
  const rainActive = mode === 'rain';
  const oceanActive = mode === 'ocean';
  const isActive = mode !== 'off';

  return (
    <div className="pt-2 border-t border-[#DCE4DF]/80 dark:border-[#2B3632]/80 flex items-center justify-between gap-2">
      <div className="flex items-center gap-1.5 min-w-0">
        <button
          type="button"
          onClick={() => onToggleMode('rain')}
          aria-pressed={rainActive}
          className={`px-2.5 py-1.5 min-h-[30px] rounded-lg text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
            rainActive
              ? 'bg-[#4C7E6D] dark:bg-[#62B89A] text-white dark:text-[#111615]'
              : 'bg-[#F0F4F1] dark:bg-[#222B28] text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0]'
          }`}
          title={rainActive ? 'Tắt tiếng mưa rơi' : 'Phát tiếng mưa rơi nhẹ'}
        >
          <CloudRain className="w-3.5 h-3.5 shrink-0" />
          <span>Mưa rơi</span>
        </button>

        <button
          type="button"
          onClick={() => onToggleMode('ocean')}
          aria-pressed={oceanActive}
          className={`px-2.5 py-1.5 min-h-[30px] rounded-lg text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
            oceanActive
              ? 'bg-[#4C7E6D] dark:bg-[#62B89A] text-white dark:text-[#111615]'
              : 'bg-[#F0F4F1] dark:bg-[#222B28] text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0]'
          }`}
          title={oceanActive ? 'Tắt tiếng sóng biển' : 'Phát tiếng sóng biển nhẹ'}
        >
          <Waves className="w-3.5 h-3.5 shrink-0" />
          <span>Sóng biển</span>
        </button>
      </div>

      {isActive ? (
        <div className="flex items-center gap-1 w-20 sm:w-24 shrink-0">
          <button
            type="button"
            onClick={() => onVolumeChange(volume === 0 ? 0.45 : 0)}
            className="p-1 text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0] shrink-0"
            aria-label={volume === 0 ? 'Bật lại âm lượng âm thanh thiên nhiên' : 'Tắt tiếng âm thanh thiên nhiên'}
          >
            {volume === 0 ? (
              <VolumeX className="w-3.5 h-3.5" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            onChange={(e) => onVolumeChange(Number(e.target.value))}
            className="w-full h-1 accent-[var(--accent-sage-deep)] cursor-pointer"
            aria-label="Âm lượng tiếng mưa và sóng biển"
          />
        </div>
      ) : (
        <span className="text-[10px] text-[#6E7D76] dark:text-[#84968E] whitespace-nowrap">
          Âm nền dịu nhẹ
        </span>
      )}
    </div>
  );
}
