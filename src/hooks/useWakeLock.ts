import { useEffect } from 'react';

/**
 * Screen Wake Lock during a live transfer, where the browser
 * allows it. Keeps the screen on so a phone does not sleep
 * mid-transfer. It does not save a closed tab, and copy never
 * claims more. Released on every end state; reacquired when
 * the tab returns to visible while still active.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    if (!('wakeLock' in navigator)) return;

    let sentinel: WakeLockSentinel | null = null;
    let released = false;

    const acquire = async () => {
      if (released || document.visibilityState !== 'visible') return;
      try {
        sentinel = await navigator.wakeLock.request('screen');
      } catch {
        /* Battery saver or policy said no. Transfer stands. */
      }
    };

    const onVisible = () => {
      if (document.visibilityState === 'visible' && !sentinel) {
        void acquire();
      }
    };

    void acquire();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      released = true;
      document.removeEventListener('visibilitychange', onVisible);
      void sentinel?.release().catch(() => undefined);
      sentinel = null;
    };
  }, [active]);
}
