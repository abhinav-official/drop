import { useState, useRef, useCallback, useEffect } from 'react';
import { fetchStats } from '../lib/api';

export function useTransfersCounter() {
  const [displayCount, setDisplayCount] = useState<number | null>(null);
  const [statsVisible, setStatsVisible] = useState(true);
  const [pulse, setPulse] = useState(false);
  const displayRef = useRef<number | null>(null);
  const reducedMotion = useRef(typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const saveSeen = useCallback((n: number) => {
    try { localStorage.setItem('drop:seenCount', String(n)); } catch { /* ignore */ }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await fetchStats();
      const serverCount = data.count;
      let stored: number | null = null;
      try {
        const raw = localStorage.getItem('drop:seenCount');
        if (raw !== null) {
          const n = parseInt(raw, 10);
          if (!Number.isNaN(n)) stored = n;
        }
      } catch { /* ignore */ }
      const firstVisit = stored === null;
      const target = Math.max(serverCount, firstVisit ? 0 : (stored as number));
      const hadDisplay = displayRef.current !== null;
      let start: number;
      if (hadDisplay) start = displayRef.current as number;
      else if (firstVisit) start = serverCount - 12;
      else start = stored as number;

      if (reducedMotion.current || target <= start) {
        setDisplayCount(target);
        displayRef.current = target;
        saveSeen(target);
        setStatsVisible(true);
        return;
      }
      const from = start;
      const duration = 1200;
      const t0 = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - t0) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        const val = Math.round(from + (target - from) * eased);
        setDisplayCount(val);
        displayRef.current = val;
        if (t < 1) requestAnimationFrame(step);
        else {
          setDisplayCount(target);
          displayRef.current = target;
          saveSeen(target);
          if (hadDisplay) {
            setPulse(true);
            setTimeout(() => setPulse(false), 400);
          }
        }
      };
      requestAnimationFrame(step);
      setStatsVisible(true);
    } catch {
      if (displayRef.current === null) setStatsVisible(false);
    }
  }, [saveSeen]);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 45000);
    return () => clearInterval(id);
  }, [refresh]);

  return { displayCount, statsVisible, pulse, refresh };
}