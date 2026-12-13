import { AnimatePresence, motion } from 'motion/react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  return (
    <AnimatePresence>
      {!isOnline && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 8 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          role="status"
          aria-live="polite"
          className="fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))] md:bottom-5 left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-xl bg-[#9F6325] text-white text-xs font-medium shadow-lg shadow-black/15 flex items-center gap-2 whitespace-nowrap print:hidden"
        >
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>Đang ngoại tuyến — đang dùng dữ liệu đã lưu đệm</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
