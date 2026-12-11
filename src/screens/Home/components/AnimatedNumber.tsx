import { useEffect, useRef, useState } from 'react';

/**
 * Live numbers ease between updates instead of jumping. One small
 * shared piece for every transfer row: percent, sizes, speeds,
 * durations. Stats tick about four times a second; a 400ms
 * ease-out carries each value to the next tick, so the number
 * reads as moving with the transfer, never teleporting.
 *
 * prefers-reduced-motion swaps plain. Tabular numbers and the
 * caller's fixed slots keep layout still while digits change.
 */

export const ANIMATE_MS = 400;

/** Ease-out cubic: fast start, soft landing on the true value. */
export function easeOutCubic(progress: number): number {
  const clamped = Math.min(1, Math.max(0, progress));
  return 1 - (1 - clamped) ** 3;
}

/** Value part-way from one tick to the next. Exact at both ends. */
export function animatedValueAt(from: number, to: number, progress: number): number {
  if (progress <= 0) return from;
  if (progress >= 1) return to;
  return from + (to - from) * easeOutCubic(progress);
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * The shown value, easing toward each new target. First paint
 * stands at the true value; only changes animate. A null target
 * (no speed yet, no ETA) shows at once and resets the run, so the
 * next real value starts from itself, not from a stale number.
 */
export function useAnimatedNumber(value: number | null): number | null {
  const [shown, setShown] = useState<number | null>(value);
  const shownRef = useRef<number | null>(value);
  const rafRef = useRef(0);

  useEffect(() => {
    cancelAnimationFrame(rafRef.current);
    if (value === null || !Number.isFinite(value)) {
      shownRef.current = null;
      setShown(null);
      return;
    }
    const from = shownRef.current;
    if (from === null || from === value || prefersReducedMotion()) {
      shownRef.current = value;
      setShown(value);
      return;
    }
    const started = performance.now();
    const step = (now: number) => {
      const progress = (now - started) / ANIMATE_MS;
      const next = animatedValueAt(from, value, progress);
      shownRef.current = next;
      setShown(next);
      if (progress < 1) {
        rafRef.current = requestAnimationFrame(step);
      }
    };
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [value]);

  return shown;
}

interface AnimatedNumberProps {
  /** True value. Null reads as the fallback, a dash by default. */
  value: number | null;
  format: (value: number) => string;
  fallback?: string;
}

/** One animated, formatted live number. */
export function AnimatedNumber({ value, format, fallback = '—' }: AnimatedNumberProps) {
  const shown = useAnimatedNumber(value);
  return (
    <span style={{ fontVariantNumeric: 'tabular-nums' }}>
      {shown === null ? fallback : format(shown)}
    </span>
  );
}
