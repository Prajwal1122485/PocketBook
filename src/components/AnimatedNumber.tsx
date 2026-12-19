import { useEffect, useRef, useState } from 'react';
import { formatMoney } from '../lib/format';

export function AnimatedMoney({
  valueCents,
  currency = 'INR',
  compact = false,
  className = '',
}: {
  valueCents: number;
  currency?: string;
  compact?: boolean;
  className?: string;
}) {
  const [displayCents, setDisplayCents] = useState(valueCents);
  const prevRef = useRef(0);

  useEffect(() => {
    const start = prevRef.current;
    const end = valueCents;
    if (start === end) {
      setDisplayCents(end);
      return;
    }

    const duration = 680;
    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - t, 3);
      const next = Math.round(start + (end - start) * eased);
      setDisplayCents(next);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        prevRef.current = end;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [valueCents]);

  return <span className={className}>{formatMoney(displayCents, currency, { compact })}</span>;
}
