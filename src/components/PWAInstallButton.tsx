import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Download, Share, Smartphone, X, CheckCircle2 } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'menu-item' | 'card' | 'pill';
  onAction?: () => void;
}

export function PWAInstallButton({
  variant = 'menu-item',
  onAction,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled) {
    if (variant === 'card') {
      return (
        <div className="inline-flex items-center gap-2 text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A]">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>Đã cài đặt và đang chạy ở chế độ ứng dụng độc lập</span>
        </div>
      );
    }
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      onAction?.();
      return;
    }
    setShowGuideModal(true);
  };

  // In compact menu-item / pill mode, show directly when installable or on iOS;
  // in Account card mode, always show either 1-click install or helpful guide.
  if (variant !== 'card' && !isInstallable && !isIOS) {
    return null;
  }

  const triggerNode =
    variant === 'menu-item' ? (
      <button
        type="button"
        onClick={() => void handleClick()}
        className="w-full px-4 py-2.5 text-left text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:bg-[#F6F8F7] dark:hover:bg-[#222B28] flex items-center gap-2.5 transition-colors"
      >
        <Smartphone className="w-4 h-4 shrink-0" />
        <span>{isIOS && !isInstallable ? 'Thêm vào Màn hình chính' : 'Cài đặt ứng dụng (PWA)'}</span>
      </button>
    ) : variant === 'pill' ? (
      <button
        type="button"
        onClick={() => void handleClick()}
        className="px-3.5 py-2 min-h-[40px] rounded-xl border site-hairline hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
      >
        <Download className="w-3.5 h-3.5 text-[#4C7E6D] dark:text-[#62B89A]" />
        <span>Cài đặt ứng dụng</span>
      </button>
    ) : (
      <button
        type="button"
        onClick={() => void handleClick()}
        className="px-4 py-2.5 min-h-[42px] rounded-xl site-btn-primary text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap"
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>
          {isInstallable
            ? 'Cài đặt Góc Riêng về thiết bị'
            : isIOS
              ? 'Hướng dẫn thêm vào Màn hình chính'
              : 'Cách cài đặt ứng dụng trên trình duyệt'}
        </span>
      </button>
    );

  return (
    <>
      {triggerNode}

      <AnimatePresence>
        {showGuideModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setShowGuideModal(false)}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs p-0 sm:p-4"
          >
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.985 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              className="w-full max-w-sm rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#19201E] border site-hairline p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-xl space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#EAF2EE] dark:bg-[#1D2C27] text-[#4C7E6D] dark:text-[#62B89A] flex items-center justify-center shrink-0">
                    <Smartphone className="w-4 h-4" />
                  </div>
                  <h3 className="font-serif-display text-lg font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                    {isIOS ? 'Cài đặt trên iPhone / iPad' : 'Cài đặt Góc Riêng'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuideModal(false)}
                  className="p-1.5 rounded-lg text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
                  aria-label="Đóng hướng dẫn"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {isIOS ? (
                <ol className="space-y-2.5 text-sm text-[#3E4C46] dark:text-[#CFDAD4] leading-relaxed">
                  <li className="flex items-start gap-2">
                    <span className="font-mono-nums font-semibold text-[#4C7E6D] dark:text-[#62B89A]">1.</span>
                    <span>
                      Nhấn biểu tượng <strong className="inline-flex items-center gap-1"><Share className="w-3.5 h-3.5 inline" /> Chia sẻ</strong> ở thanh công cụ Safari.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-mono-nums font-semibold text-[#4C7E6D] dark:text-[#62B89A]">2.</span>
                    <span>
                      Cuộn xuống và chọn <strong>Thêm vào Màn hình chính</strong> (Add to Home Screen).
                    </span>
                  </li>
                </ol>
              ) : (
                <p className="text-sm text-[#3E4C46] dark:text-[#CFDAD4] leading-relaxed">
                  Trên Chrome, Edge hoặc trình duyệt di động, bạn có thể nhấn biểu tượng <strong>Cài đặt ứng dụng</strong> trên thanh địa chỉ hoặc mở menu trình duyệt và chọn <strong>Cài đặt Góc Riêng</strong>.
                </p>
              )}

              <button
                type="button"
                onClick={() => {
                  setShowGuideModal(false);
                  onAction?.();
                }}
                className="w-full py-2.5 min-h-[42px] rounded-xl site-btn-primary text-xs font-medium"
              >
                Đã hiểu
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
