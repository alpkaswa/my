import { Component, Suspense, lazy, memo, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import { MotionConfig, motion } from 'motion/react';
import { AppProvider, useApp, type PageId } from './contexts/AppContext';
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
import { WeatherPage } from './pages/WeatherPage';
import { FirebaseErrorBoundary } from './components/FirebaseErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { BrandLogo } from './components/BrandLogo';
import { IdeaFeedbackModal } from './components/IdeaFeedback';
import { LegalModal, type LegalModalMode } from './components/LegalModal';
import { TooltipProvider } from './components/ui/Tooltip';

const Sanctuary3DPage = lazy(() =>
  import('./pages/Sanctuary3DPage').then((m) => ({ default: m.Sanctuary3DPage }))
);

interface PageErrorBoundaryProps {
  pageKey: string;
  onGoHome: () => void;
  children: ReactNode;
}

interface PageErrorBoundaryState {
  hasError: boolean;
  requiresReload: boolean;
}

const MODULE_RELOAD_GUARD_KEY = 'gocrieng_module_reload_at';

function isModuleVersionMismatchError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /Invalid hook call|Cannot read properties of null \(reading 'use(?:State|Effect|Ref|Context|Memo|Callback|Reducer)'\)|Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk/i.test(
    message
  );
}

function tryAutoReloadOnceOnModuleMismatch(): boolean {
  try {
    const now = Date.now();
    const last = Number(sessionStorage.getItem(MODULE_RELOAD_GUARD_KEY) || '0');
    if (Number.isFinite(last) && now - last < 15000) {
      return false;
    }
    sessionStorage.setItem(MODULE_RELOAD_GUARD_KEY, String(now));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

class PageErrorBoundary extends Component<PageErrorBoundaryProps, PageErrorBoundaryState> {
  state: PageErrorBoundaryState = { hasError: false, requiresReload: false };

  static getDerivedStateFromError(error: Error): PageErrorBoundaryState {
    return {
      hasError: true,
      requiresReload: isModuleVersionMismatchError(error),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    if (isModuleVersionMismatchError(error) && tryAutoReloadOnceOnModuleMismatch()) {
      return;
    }
    console.error('PageErrorBoundary caught:', error, info);
  }

  componentDidUpdate(prevProps: PageErrorBoundaryProps): void {
    if (prevProps.pageKey !== this.props.pageKey && this.state.hasError) {
      this.setState({ hasError: false, requiresReload: false });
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
            {this.state.requiresReload
              ? 'Phiên làm việc vừa được cập nhật. Hãy tải lại trang để đồng bộ lại toàn bộ giao diện.'
              : 'Đã có sự cố tạm thời khi tải nội dung. Bạn có thể thử tải lại hoặc quay về trang chủ.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => {
                if (this.state.requiresReload) {
                  window.location.reload();
                } else {
                  this.setState({ hasError: false, requiresReload: false });
                }
              }}
              className="px-4 py-2.5 min-h-[42px] rounded-xl site-btn-primary text-xs font-medium"
            >
              {this.state.requiresReload ? 'Tải lại trang' : 'Thử lại'}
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
  logoMediaId,
  onOpenIdeaModal,
  onOpenLegal,
}: {
  siteName: string;
  slogan: string;
  logoMediaId?: string | null;
  onOpenIdeaModal: () => void;
  onOpenLegal: (mode: Exclude<LegalModalMode, null>) => void;
}) {
  return (
    <footer className="relative z-10 hidden md:block border-t site-hairline pt-6 pb-24 xl:pb-6 bg-[var(--bg-canvas)]/88 dark:bg-[#111615]/88 backdrop-blur-xs print:hidden">
      <div className="max-w-6xl mx-auto px-6 xl:pl-[316px] xl:pr-[376px] flex flex-wrap items-center justify-between gap-3 text-xs text-[#52605A] dark:text-[#9EB0A8]">
        <span className="inline-flex items-center gap-2 font-serif-display italic text-sm text-[#18221E] dark:text-[#EEF3F0]">
          <BrandLogo logoMediaId={logoMediaId} siteName={siteName} sizeClass="w-5 h-5" />
          <span>{siteName}</span>
          <span className="not-italic font-sans text-xs text-[#52605A] dark:text-[#9EB0A8]">
            – {slogan}
          </span>
        </span>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <button
            type="button"
            onClick={onOpenIdeaModal}
            className="text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] hover:underline whitespace-nowrap"
          >
            Đóng góp ý tưởng
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onOpenLegal('privacy')}
            className="text-xs hover:text-[#18221E] dark:hover:text-[#EEF3F0] hover:underline whitespace-nowrap"
          >
            Chính sách bảo mật
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onOpenLegal('terms')}
            className="text-xs hover:text-[#18221E] dark:hover:text-[#EEF3F0] hover:underline whitespace-nowrap"
          >
            Điều khoản sử dụng
          </button>
        </div>
      </div>
    </footer>
  );
});

function SanctuaryShell() {
  const { authLoading, currentPage, user, navigate, openAuthModal, openIdeaModal, branding, appearance } = useApp();
  const [legalModal, setLegalModal] = useState<LegalModalMode>(null);

  useEffect(() => {
    applyRouteSeoMeta(currentPage, branding.siteName);
  }, [currentPage, branding.siteName]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: window.scrollY > 900 ? 'auto' : 'smooth' });
  }, [currentPage]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#F6F8F7] dark:bg-[#111615] flex flex-col items-center justify-center p-6">
        <BrandLogo
          logoMediaId={branding.logoMediaId}
          siteName={branding.siteName}
          sizeClass="w-11 h-11 mb-3"
        />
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
                <BrandLogo
                  logoMediaId={branding.logoMediaId}
                  siteName={branding.siteName}
                  sizeClass="w-11 h-11 mb-3"
                />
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
        <IdeaFeedbackModal />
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
        return <AccountPage onOpenLegal={setLegalModal} />;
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
          <motion.div
            key={currentPage}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            {renderActivePage()}
          </motion.div>
        </PageErrorBoundary>
      </main>

      <SanctuaryFooter
        siteName={branding.siteName}
        slogan={branding.slogan}
        logoMediaId={branding.logoMediaId}
        onOpenIdeaModal={openIdeaModal}
        onOpenLegal={setLegalModal}
      />

      <AuthGateModal />
      <AvatarCropModal />
      <ReadingSettingsPanel />
      <DirectMessagesModal />
      <IdeaFeedbackModal />
      <LegalModal
        mode={legalModal}
        siteName={branding.siteName}
        onClose={() => setLegalModal(null)}
        onSwitchMode={setLegalModal}
      />
      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}>
      <TooltipProvider delayDuration={350} skipDelayDuration={120}>
        <FirebaseErrorBoundary>
          <AppProvider>
            <SanctuaryShell />
          </AppProvider>
        </FirebaseErrorBoundary>
      </TooltipProvider>
    </MotionConfig>
  );
}
