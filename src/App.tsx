import { memo, useCallback, useEffect } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { AppProvider, useApp } from './contexts/AppContext';
import { applyRouteSeoMeta } from './lib/seo';
import { AuthGateModal } from './components/AuthGate';
import { AvatarCropModal } from './components/AvatarCropModal';
import { ReadingSettingsPanel } from './components/ReadingSettingsPanel';
import { DirectMessagesModal } from './components/DirectMessagesModal';
import { TopNavAndMiniPlayer } from './components/TopNavAndMiniPlayer';
import { PageBackgroundLayer } from './components/PageBackgroundLayer';
import { HomePage } from './pages/HomePage';
import { CommunityPage } from './pages/CommunityPage';
import { DiaryEditorPage } from './pages/DiaryEditorPage';
import { VoiceDiaryPage } from './pages/VoiceDiaryPage';
import { DashboardPage } from './pages/DashboardPage';
import { MemoriesPage } from './pages/MemoriesPage';
import { ProfilePage } from './pages/ProfilePage';
import { AccountPage } from './pages/AccountPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { Sanctuary3DPage } from './pages/Sanctuary3DPage';
import { FirebaseErrorBoundary } from './components/FirebaseErrorBoundary';

const SanctuaryFooter = memo(function SanctuaryFooter({
  siteName,
  slogan,
}: {
  siteName: string;
  slogan: string;
}) {
  return (
    <footer className="relative z-10 hidden md:block border-t site-hairline pt-6 pb-24 xl:pb-6 bg-[var(--bg-canvas)]/88 dark:bg-[#111615]/88 backdrop-blur-xs">
      <div className="max-w-6xl mx-auto px-6 xl:pl-[316px] xl:pr-[376px] flex flex-wrap items-center justify-between gap-2 text-xs text-[#52605A] dark:text-[#9EB0A8]">
        <span className="font-serif-display italic text-sm text-[#18221E] dark:text-[#EEF3F0]">
          {siteName}
          <span className="not-italic font-sans text-xs text-[#52605A] dark:text-[#9EB0A8] ml-1.5">
            – {slogan}
          </span>
        </span>
        <span>Nhật ký cá nhân &amp; không gian lắng đọng.</span>
      </div>
    </footer>
  );
});

function SanctuaryShell() {
  const { authLoading, currentPage, branding, appearance } = useApp();

  useEffect(() => {
    applyRouteSeoMeta(currentPage, branding.siteName);
  }, [currentPage, branding.siteName]);

  const handlePageExitComplete = useCallback(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#F6F8F7] dark:bg-[#111615] flex flex-col items-center justify-center p-6">
        <p className="font-serif-display text-2xl text-[#18221E] dark:text-[#EEF3F0]">
          {branding.siteName}
        </p>
        <p className="mt-2 text-xs text-[#52605A] dark:text-[#9EB0A8]">
          Đang tải dữ liệu...
        </p>
      </div>
    );
  }

  if (currentPage === 'sanctuary3d') {
    return (
      <>
        <Sanctuary3DPage />
        <AuthGateModal />
        <AvatarCropModal />
        <ReadingSettingsPanel />
        <DirectMessagesModal />
      </>
    );
  }

  const bgScope =
    currentPage === 'home' ? 'home' : currentPage === 'community' ? 'community' : 'site';

  return (
    <div className="min-h-screen text-[#18221E] dark:text-[#EEF3F0] flex flex-col relative">
      <PageBackgroundLayer appearance={appearance} scope={bgScope} />
      <TopNavAndMiniPlayer />

      <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-3.5 sm:px-6 lg:px-8 pt-5 sm:pt-8 lg:pt-10 pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:pb-28">
        <AnimatePresence mode="wait" initial={false} onExitComplete={handlePageExitComplete}>
          <motion.div
            key={currentPage}
            initial={{ opacity: 0, y: 6 }}
            animate={{
              opacity: 1,
              y: 0,
              transition: { duration: 0.18, ease: [0.22, 1, 0.36, 1] },
            }}
            exit={{
              opacity: 0,
              transition: { duration: 0.09, ease: 'easeOut' },
            }}
          >
            {currentPage === 'home' && <HomePage />}
            {currentPage === 'community' && <CommunityPage />}
            {currentPage === 'diary' && <DiaryEditorPage />}
            {currentPage === 'voice' && <VoiceDiaryPage />}
            {currentPage === 'dashboard' && <DashboardPage />}
            {currentPage === 'memories' && <MemoriesPage />}
            {currentPage === 'profile' && <ProfilePage />}
            {currentPage === 'account' && <AccountPage />}
            {currentPage === 'admin' && <AdminDashboardPage />}
            {currentPage === 'forgot-password' && <ForgotPasswordPage />}
          </motion.div>
        </AnimatePresence>
      </main>

      <SanctuaryFooter siteName={branding.siteName} slogan={branding.slogan} />

      <AuthGateModal />
      <AvatarCropModal />
      <ReadingSettingsPanel />
      <DirectMessagesModal />
    </div>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <FirebaseErrorBoundary>
        <AppProvider>
          <SanctuaryShell />
        </AppProvider>
      </FirebaseErrorBoundary>
    </MotionConfig>
  );
}
