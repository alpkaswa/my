import { useEffect, useRef, useState } from 'react';
import { Check, RefreshCw } from 'lucide-react';
import { useApp } from '../contexts/AppContext';

interface RefreshButtonProps {
  onRefresh: () => Promise<void> | void;
  compact?: boolean;
  label?: string;
  className?: string;
  ariaLabel?: string;
}

export function RefreshButton({
  onRefresh,
  compact = false,
  label = 'Làm mới',
  className = '',
  ariaLabel,
}: RefreshButtonProps) {
  const { showToast } = useApp();
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const busyRef = useRef(false);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    };
  }, []);

  const handleClick = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
    setStatus('loading');

    try {
      await onRefresh();
      if (!mountedRef.current) return;
      setStatus('success');
      resetTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setStatus('idle');
      }, 2200);
    } catch (err) {
      if (!mountedRef.current) return;
      setStatus('error');
      showToast(
        err instanceof Error ? err.message : 'Không thể làm mới dữ liệu. Vui lòng thử lại.',
        'error'
      );
      resetTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setStatus('idle');
      }, 2600);
    } finally {
      busyRef.current = false;
    }
  };

  const displayText =
    status === 'loading'
      ? 'Đang cập nhật...'
      : status === 'success'
        ? 'Đã cập nhật'
        : status === 'error'
          ? 'Lỗi cập nhật'
          : label;

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={status === 'loading'}
      aria-label={ariaLabel || displayText}
      aria-busy={status === 'loading'}
      className={`inline-flex items-center justify-center gap-1.5 rounded-xl border transition-colors whitespace-nowrap shrink-0 disabled:opacity-65 disabled:cursor-not-allowed ${
        compact
          ? 'px-2.5 py-1.5 min-h-[34px] text-[11px] font-medium'
          : 'px-3.5 py-2 min-h-[40px] text-xs font-medium'
      } ${
        status === 'success'
          ? 'border-[#4C7E6D]/45 bg-[#EAF2EE] dark:bg-[#1D2C27] text-[#4C7E6D] dark:text-[#62B89A]'
          : status === 'error'
            ? 'border-[#B55654]/45 bg-[#FDF5F4] dark:bg-[#332020] text-[#B55654] dark:text-[#E58E87]'
            : 'site-hairline bg-white/95 dark:bg-[#19201E] text-[#2F3E38] dark:text-[#D9E3DE] hover:bg-[#EBF0ED]/70 dark:hover:bg-[#222B28]'
      } ${className}`}
    >
      {status === 'success' ? (
        <Check className={compact ? 'w-3.5 h-3.5 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
      ) : (
        <RefreshCw
          className={`${compact ? 'w-3.5 h-3.5' : 'w-3.5 h-3.5'} shrink-0 ${
            status === 'loading' ? 'animate-spin text-[#4C7E6D] dark:text-[#62B89A]' : ''
          }`}
        />
      )}
      <span>{displayText}</span>
    </button>
  );
}
