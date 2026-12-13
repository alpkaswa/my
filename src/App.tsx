import { Component, Suspense, lazy, memo, useEffect, type ErrorInfo, type ReactNode } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { AppProvider, useApp, type PageId } from './contexts/AppContext';
import { applyRouteSeoMeta } from './lib/seo';
import { AuthGateModal } from './components/AuthGate';
import { AvatarCropModal } from './components/AvatarCropModal';
import { ReadingSettingsPanel } from './components/ReadingSettingsPanel';
import { DirectMessagesModal } from './components/DirectMessagesModal';
import { TopNavAndMiniPlayer } from './components/TopNavAndMiniPlayer';
import { PageBackgroundLayer } from './components/PageBackgroundLayer';
import { HomePage } from './pages/HomePage';
import { FirebaseErrorBoundary } from './components/FirebaseErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';

const CommunityPage = lazy(() =>
  import('./pages/CommunityPage').then((m) => ({ default: m.CommunityPage }))
);
const DiaryEditorPage = lazy(() =>
  import('./pages/DiaryEditorPage').then((m) => ({ default: m.DiaryEditorPage }))
);
const VoiceDiaryPage = lazy(() =>
  import('./pages/VoiceDiaryPage').then((m) => ({ default: m.VoiceDiaryPage }))
);
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const MemoriesPage = lazy(() =>
  import('./pages/MemoriesPage').then((m) => ({ default: m.MemoriesPage }))
);
const ProfilePage = lazy(() =>
  import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const AccountPage = lazy(() =>
  import('./pages/AccountPage').then((m) => ({ default: m.AccountPage }))
);
const AdminDashboardPage = lazy(() =>
  import('./pages/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage }))
);
const ForgotPasswordPage = lazy(() =>
  import('./pages/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage }))
);
const Sanctuary3DPage = lazy(() =>
  import('./pages/Sanctuary3DPage').then((m) => ({ default: m.Sanctuary3DPage }))
);
const WeatherPage = lazy(() =>
  import('./pages/WeatherPage').then((m) => ({ default: m.WeatherPage }))
);

function PageRouteFallback() {
  return (
    <div className="max-w-4xl mx-auto py-8 space-y-4">
      <div className="h-9 w-56 rounded-xl bg-[#EBF0ED]/80 dark:bg-[#222B28] animate-pulse" />
      <div className="h-48 rounded-2xl site-paper-sheet border animate-pulse" />
      <div className="h-32 rounded-2xl site-paper-sheet border animate-pulse" />
    </div>
  );
}

interface PageErrorBoundaryProps {
  pageKey: string;
  onGoHome: () => void;
  children: ReactNode;
}

interface PageErrorBoundaryState {
  hasError: boolean;
}

class PageErrorBoundary extends Component<PageErrorBoundaryProps, PageErrorBoundaryState> {
  state: PageErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): PageErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('PageErrorBoundary caught:', error, info);
  }

  componentDidUpdate(prevProps: PageErrorBoundaryProps): void {
    if (prevProps.pageKey !== this.props.pageKey && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="max-w-lg mx-auto rounded-2xl site-paper-sheet border p-8 text-center space-y-4">
          <h2 className="font-serif-display text-2xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
            Không thể hiển thị mục này
          </h2>
          <p className="text-sm text-[#52605A] dark:text-[#9EB0A8] leading-relaxed">
            Đã có sự cố tạm thời khi tải nội dung. Bạn có thể thử tải lại hoặc quay về trang chủ.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false })}
              className="px-4 py-2.5 min-h-[42px] rounded-xl site-btn-primary text-xs font-medium"
            >
              Thử lại
            </button>
            <button
              type="button"
              onClick={this.props.onGoHome}
              className="px-4 py-2.5 min-h-[42px] rounded-xl border site-hairline text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
            >
              Về trang chủ
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const PRIVATE_PAGES: PageId[] = ['diary', 'voice', 'dashboard', 'memories', 'account', 'admin'];

const SanctuaryFooter = memo(function SanctuaryFooter({
  siteName,
  slogan,
}: {
  siteName: string;
  slogan: string;
}) {
  return (
    <footer className="relative z-10 hidden md:block border-t site-hairline pt-6 pb-24 xl:pb-6 bg-[var(--bg-canvas)]/88 dark:bg-[#111615]/88 backdrop-blur-xs print:hidden">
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
  const { authLoading, currentPage, user, navigate, openAuthModal, branding, appearance } = useApp();

  useEffect(() => {
    applyRouteSeoMeta(currentPage, branding.siteName);
  }, [currentPage, branding.siteName]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: window.scrollY > 900 ? 'auto' : 'smooth' });
  }, [currentPage]);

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
        <PageErrorBoundary pageKey={currentPage} onGoHome={() => navigate('home')}>
          <Suspense
            fallback={
              <div className="min-h-screen bg-[#111615] text-[#EEF3F0] flex flex-col items-center justify-center p-6">
                <p className="font-serif-display text-2xl">{branding.siteName}</p>
                <p className="mt-2 text-xs text-[#9EB0A8]">Đang chuẩn bị Khu Vườn An Yên 3D...</p>
              </div>
            }
          >
            <Sanctuary3DPage />
          </Suspense>
        </PageErrorBoundary>
        <AuthGateModal />
        <AvatarCropModal />
        <ReadingSettingsPanel />
        <DirectMessagesModal />
        <OfflineIndicator />
      </>
    );
  }

  const bgScope =
    currentPage === 'home' ? 'home' : currentPage === 'community' ? 'community' : 'site';

  const renderActivePage = () => {
    if (PRIVATE_PAGES.includes(currentPage) && !user) {
      return (
        <div className="max-w-lg mx-auto rounded-2xl site-paper-sheet border p-8 text-center space-y-4">
          <h2 className="font-serif-display text-2xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
            Đăng nhập để tiếp tục
          </h2>
          <p className="text-sm text-[#52605A] dark:text-[#9EB0A8] leading-relaxed">
            Mục này dành riêng cho tài khoản của bạn. Hãy đăng nhập bằng Google để mở lại dữ liệu cá nhân.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => openAuthModal()}
              className="px-5 py-2.5 min-h-[42px] rounded-xl site-btn-primary text-xs font-medium"
            >
              Đăng nhập ngay
            </button>
            <button
              type="button"
              onClick={() => navigate('home')}
              className="px-4 py-2.5 min-h-[42px] rounded-xl border site-hairline text-xs font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28]"
            >
              Về trang chủ
            </button>
          </div>
        </div>
      );
    }

    switch (currentPage) {
      case 'home':
        return <HomePage />;
      case 'community':
        return <CommunityPage />;
      case 'diary':
        return <DiaryEditorPage />;
      case 'voice':
        return <VoiceDiaryPage />;
      case 'dashboard':
        return <DashboardPage />;
      case 'memories':
        return <MemoriesPage />;
      case 'profile':
        return <ProfilePage />;
      case 'account':
        return <AccountPage />;
      case 'admin':
        return user?.role === 'admin' ? <AdminDashboardPage /> : <HomePage />;
      case 'forgot-password':
        return <ForgotPasswordPage />;
      case 'weather':
        return <WeatherPage />;
      default:
        return <HomePage />;
    }
  };

  return (
    <div className="min-h-screen text-[#18221E] dark:text-[#EEF3F0] flex flex-col relative">
      <PageBackgroundLayer appearance={appearance} scope={bgScope} />
      <TopNavAndMiniPlayer />

      <main className="relative z-10 flex-1 w-full max-w-6xl mx-auto px-3.5 sm:px-6 lg:px-8 pt-5 sm:pt-8 lg:pt-10 pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:pb-28">
        <PageErrorBoundary pageKey={currentPage} onGoHome={() => navigate('home')}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={currentPage}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{
                opacity: 0,
                y: -4,
                transition: { duration: 0.11, ease: [0.4, 0, 1, 1] },
              }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            >
              <Suspense fallback={<PageRouteFallback />}>{renderActivePage()}</Suspense>
            </motion.div>
          </AnimatePresence>
        </PageErrorBoundary>
      </main>

      <SanctuaryFooter siteName={branding.siteName} slogan={branding.slogan} />

      <AuthGateModal />
      <AvatarCropModal />
      <ReadingSettingsPanel />
      <DirectMessagesModal />
      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="never" transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}>
      <FirebaseErrorBoundary>
        <AppProvider>
          <SanctuaryShell />
        </AppProvider>
      </FirebaseErrorBoundary>
    </MotionConfig>
  );
}
