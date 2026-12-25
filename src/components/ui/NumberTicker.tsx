import { useEffect, useState } from 'react';
import { animate, useMotionValue, useReducedMotion } from 'motion/react';

export function NumberTicker({
  value,
  locale = 'vi-VN',
  className = '',
}: {
  value: number;
  locale?: string;
  className?: string;
}) {
  const prefersReducedMotion = useReducedMotion();
  const safeValue = Number.isFinite(value) ? value : 0;
  const motionVal = useMotionValue(prefersReducedMotion ? safeValue : 0);
  const [displayVal, setDisplayVal] = useState(() =>
    prefersReducedMotion ? Math.round(safeValue) : 0
  );

  useEffect(() => {
    if (prefersReducedMotion) {
      motionVal.set(safeValue);
      setDisplayVal(Math.round(safeValue));
      return;
    }

    const controls = animate(motionVal, safeValue, {
      duration: 0.55,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (latest) => {
        setDisplayVal(Math.round(latest));
      },
    });

    return () => {
      controls.stop();
    };
  }, [motionVal, prefersReducedMotion, safeValue]);

  return (
    <span className={`font-mono-nums tabular-nums ${className}`}>
      {displayVal.toLocaleString(locale)}
    </span>
  );
}
