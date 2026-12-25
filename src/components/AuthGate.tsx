import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Loader2, ShieldCheck, X } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { StaticEditorialImage } from './AuthMedia';
import { BrandLogo } from './BrandLogo';
import heroCalmRoom from '../assets/images/hero_calm_room_1796570445553.webp';

export function AuthGateModal() {
  const {
    authModalOpen,
    authModalReason,
    closeAuthModal,
    navigate,
    loginWithGoogle,
    branding,
    showToast,
  } = useApp();

  const [submitting, setSubmitting] = useState(false);
  const [slowWait, setSlowWait] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (authModalOpen) {
      setErrorMsg(null);
      setSlowWait(false);
    } else {
      setSubmitting(false);
      setSlowWait(false);
    }
  }, [authModalOpen]);

  useEffect(() => {
    if (!submitting) {
      setSlowWait(false);
      return;
    }
    const timer = window.setTimeout(() => setSlowWait(true), 4000);
    return () => window.clearTimeout(timer);
  }, [submitting]);

  useBodyScrollLock(authModalOpen);

  useEffect(() => {
    if (!authModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSubmitting(false);
        closeAuthModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [authModalOpen, closeAuthModal]);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setSlowWait(false);
    setSubmitting(true);
    try {
      await loginWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể đăng nhập bằng Google.';
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
      setSlowWait(false);
    }
  };

  return (
    <AnimatePresence>
      {authModalOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-black/45 backdrop-blur-xs p-4 py-6 overflow-y-auto overscroll-contain"
          onClick={() => !submitting && closeAuthModal()}
        >
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.985 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Đăng nhập"
            className="w-full max-w-4xl my-auto max-h-[92dvh] overflow-y-auto md:overflow-hidden bg-white dark:bg-[#19201E] rounded-2xl border border-[#DCE4DF] dark:border-[#2B3632] grid grid-cols-1 md:grid-cols-12 items-stretch shadow-xl shadow-black/15"
          >
            <div className="hidden md:flex md:col-span-5 relative min-h-[440px] flex-col justify-end">
              <StaticEditorialImage
                src={heroCalmRoom}
                alt="Góc viết nhật ký yên bình"
                className="absolute inset-0 w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#111A16]/88 via-[#111A16]/32 to-transparent" />
              <div className="relative z-10 p-7 text-[#F6F8F7]">
                <div className="inline-flex items-center gap-2 text-xs font-medium text-[#D6E2DC] mb-2.5">
                  <BrandLogo
                    logoMediaId={branding.logoMediaId}
                    siteName={branding.siteName}
                    sizeClass="w-6 h-6"
                  />
                  <span>{branding.siteName}</span>
                </div>
                <h2 className="font-serif-display text-2xl font-semibold leading-snug text-balance">
                  {branding.slogan}
                </h2>
                <p className="mt-2.5 text-xs leading-relaxed text-[#E2ECE7]">
                  Viết nhật ký riêng tư hoặc chia sẻ tâm sự cùng mọi người.
                </p>
              </div>
            </div>

            <div className="md:col-span-7 p-6 sm:p-8 flex flex-col justify-between space-y-6">
              <div>
                <div className="flex items-center justify-between gap-4 pb-4 mb-5 border-b border-[#DCE4DF] dark:border-[#2B3632]">
                  <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#4C7E6D] dark:text-[#62B89A]">
                    <BrandLogo
                      logoMediaId={branding.logoMediaId}
                      siteName={branding.siteName}
                      sizeClass="w-5 h-5 md:hidden"
                    />
                    <span>Đăng nhập tài khoản</span>
                  </span>
                  <button
                    type="button"
                    onClick={closeAuthModal}
                    className="w-10 h-10 -mr-1.5 rounded-xl text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] hover:text-[#18221E] dark:hover:text-[#EEF3F0] flex items-center justify-center transition-colors shrink-0"
                    aria-label="Đóng hộp thoại đăng nhập"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {authModalReason && (
                  <p className="mb-4 px-3.5 py-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] text-xs leading-relaxed text-[#52605A] dark:text-[#9EB0A8]">
                    {authModalReason}
                  </p>
                )}

                <h3 className="font-serif-display text-2xl font-semibold text-[#18221E] dark:text-[#EEF3F0] text-balance">
                  Đăng nhập vào {branding.siteName}
                </h3>
                <p className="mt-2 text-sm text-[#52605A] dark:text-[#9EB0A8] leading-relaxed">
                  Dùng tài khoản Google để đăng nhập và lưu đồng bộ nhật ký, ảnh và cài đặt trên các thiết bị của bạn.
                </p>

                {errorMsg && (
                  <div
                    role="alert"
                    className="mt-4 px-4 py-3 rounded-xl bg-[#FDF5F4] dark:bg-[#332020] border border-[#ECCAC7] dark:border-[#543130] text-sm text-[#B55654] dark:text-[#E58E87]"
                  >
                    {errorMsg}
                  </div>
                )}

                <div className="mt-6 space-y-3">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleGoogleSignIn}
                    className="w-full py-3.5 px-6 min-h-[48px] rounded-xl site-btn-primary text-sm font-medium flex items-center justify-center gap-3 transition-opacity active:scale-[0.99] disabled:opacity-75"
                  >
                    {submitting ? (
                      <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
                    ) : (
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="currentColor"
                          d="M21.35 11.1h-9.17v2.92h5.35c-.46 2.38-2.51 3.88-5.35 3.88a5.88 5.88 0 0 1 0-11.76c1.5 0 2.86.56 3.91 1.48l2.14-2.14A8.95 8.95 0 0 0 12.18 3a9 9 0 1 0 0 18c5.2 0 8.65-3.66 8.65-8.8 0-.42-.04-.74-.13-1.1Z"
                        />
                      </svg>
                    )}
                    <span>{submitting ? 'Đang kết nối Google...' : 'Tiếp tục với Google'}</span>
                    {!submitting && <ArrowRight className="w-4 h-4" />}
                  </button>

                  {slowWait && (
                    <p className="px-3.5 py-2.5 rounded-xl bg-[#EEF4F0] dark:bg-[#1E2A26] border border-[#4C7E6D]/25 text-xs leading-relaxed text-[#2C4A3E] dark:text-[#C5DDD2]">
                      Nếu chưa thấy cửa sổ đăng nhập Google, hãy kiểm tra xem trình duyệt có chặn popup hoặc cửa sổ đang nằm phía sau tab này không.
                    </p>
                  )}

                  <div className="p-3.5 rounded-xl bg-[#F6F8F7] dark:bg-[#111615] border border-[#DCE4DF] dark:border-[#2B3632] flex items-start gap-2.5 text-xs text-[#52605A] dark:text-[#9EB0A8]">
                    <ShieldCheck className="w-4 h-4 text-[#4C7E6D] dark:text-[#62B89A] shrink-0 mt-0.5" />
                    <span className="leading-relaxed">
                      Các bài viết riêng tư và bản ghi âm chỉ hiển thị với riêng tài khoản của bạn.
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs text-[#52605A] dark:text-[#9EB0A8]">
                <span>Gặp sự cố khi đăng nhập?</span>
                <button
                  type="button"
                  onClick={() => {
                    closeAuthModal();
                    navigate('forgot-password');
                  }}
                  className="font-medium text-left sm:text-right text-[#4C7E6D] dark:text-[#62B89A] hover:underline"
                >
                  Hướng dẫn khôi phục tài khoản Google
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
