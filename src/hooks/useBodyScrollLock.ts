import { useEffect } from 'react';

let activeLockCount = 0;
let savedOverflow = '';
let savedPaddingRight = '';

/**
 * Reference-counted body scroll lock with desktop scrollbar-width compensation.
 * Safe when multiple modals/drawers stack simultaneously (e.g., confirm dialog over a reader modal).
 */
export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked || typeof document === 'undefined' || typeof window === 'undefined') {
      return;
    }

    if (activeLockCount === 0) {
      savedOverflow = document.body.style.overflow;
      savedPaddingRight = document.body.style.paddingRight;

      const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
      if (scrollbarWidth > 0) {
        const computedPadding = parseFloat(window.getComputedStyle(document.body).paddingRight) || 0;
        document.body.style.paddingRight = `${computedPadding + scrollbarWidth}px`;
        document.documentElement.style.setProperty('--scrollbar-comp', `${scrollbarWidth}px`);
      }
      document.body.style.overflow = 'hidden';
    }
    activeLockCount += 1;

    return () => {
      activeLockCount = Math.max(0, activeLockCount - 1);
      if (activeLockCount === 0) {
        document.body.style.overflow = savedOverflow;
        document.body.style.paddingRight = savedPaddingRight;
        document.documentElement.style.removeProperty('--scrollbar-comp');
      }
    };
  }, [locked]);
}
