import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Motion v12 logs a dev-only console.warn when OS Reduced Motion is enabled even when
// <MotionConfig reducedMotion="user"> is already configured in App.tsx.
const originalConsoleWarn = console.warn.bind(console);
console.warn = (...args: unknown[]) => {
  const first = typeof args[0] === 'string' ? args[0] : '';
  if (
    first.includes('reduced-motion-disabled') ||
    first.includes('You have Reduced Motion enabled on your device')
  ) {
    return;
  }
  originalConsoleWarn(...args);
};

const CHUNK_RELOAD_KEY = 'gocrieng_chunk_reload_at';

function recoverFromStaleBundle(): void {
  try {
    const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0');
    if (Date.now() - last < 15_000) return;
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }

  const cleanAndReload = async () => {
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update().catch(() => {})));
      }
    } catch {
      // ignore cleanup failures
    }
    window.location.reload();
  };
  void cleanAndReload();
}

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  recoverFromStaleBundle();
});

try {
  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (registration) {
        void registration.update().catch(() => {});
      }
    },
    onRegisterError() {
      // Service worker registration is optional in restricted environments
    },
  });
} catch {
  // Service worker registration is best-effort in restricted iframes
}

createRoot(document.getElementById('root')!).render(<App />);
