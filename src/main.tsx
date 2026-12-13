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

try {
  registerSW({ immediate: true });
} catch {
  // Service worker registration is best-effort in restricted iframes
}

createRoot(document.getElementById('root')!).render(<App />);
