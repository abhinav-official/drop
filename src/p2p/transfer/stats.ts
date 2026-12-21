/**
 * Transfer stats (S2). First-class output of the transfer layer, both
 * sides: bytes done, total, percent, current speed (smoothed), average
 * speed, ETA, and elapsed duration. Emitted about four times a second
 * plus once on completion, so the interface can show upload and
 * download detail live.
 *
 * The clock and scheduler are injectable; tests drive a fake clock.
 */

export interface TransferStats {
  bytesDone: number;
  totalBytes: number;
  /** 0 to 100. A zero-byte session reads 100 once done, 0 before. */
  percent: number;
  /** Smoothed bytes per second (exponential moving average). */
  currentSpeedBps: number;
  /** Bytes per second across the whole elapsed time. */
  averageSpeedBps: number;
  /** Seconds left at current speed. Null until speed stands above zero. */
  etaSeconds: number | null;
  elapsedMs: number;
  done: boolean;
}

export interface StatsOptions {
  /** Emit cadence. Default 250 ms, about four events a second. */
  intervalMs?: number;
  /** Clock in milliseconds. Default performance.now. */
  now?: () => number;
  /** Scheduler. Default global setInterval/clearInterval. */
  schedule?: (fn: () => void, ms: number) => unknown;
  unschedule?: (handle: unknown) => void;
  /** EMA weight for each new speed sample. Default 0.25. */
  smoothing?: number;
}

export interface StatsEmitter {
  /** Report the latest byte count. Cheap: call it per chunk. */
  update: (bytesDone: number) => void;
  /** Final emit with done=true, then stop. */
  finish: (bytesDone?: number) => TransferStats;
  /** Stop emitting without a final event (error path). */
  stop: () => void;
  snapshot: () => TransferStats;
}

export function createStatsEmitter(
  totalBytes: number,
  onStats: (stats: TransferStats) => void,
  options: StatsOptions = {},
): StatsEmitter {
  const now = options.now ?? (() => performance.now());
  const intervalMs = options.intervalMs ?? 250;
  const alpha = options.smoothing ?? 0.25;
  const schedule =
    options.schedule ?? ((fn: () => void, ms: number) => setInterval(fn, ms));
  const unschedule =
    options.unschedule ??
    ((handle: unknown) => clearInterval(handle as ReturnType<typeof setInterval>));

  let startedAt = now();
  let clockStarted = false;
  let bytesDone = 0;
  let lastSampleAt = startedAt;
  let lastSampleBytes = 0;
  let currentSpeedBps = 0;
  let done = false;
  let stopped = false;

  function snapshot(): TransferStats {
    const elapsedMs = Math.max(0, now() - startedAt);
    const averageSpeedBps = elapsedMs > 0 ? bytesDone / (elapsedMs / 1000) : 0;
    const remaining = Math.max(0, totalBytes - bytesDone);
    return {
      bytesDone,
      totalBytes,
      percent:
        totalBytes === 0 ? (done ? 100 : 0) : Math.min(100, (bytesDone / totalBytes) * 100),
      currentSpeedBps,
      averageSpeedBps,
      etaSeconds: done ? 0 : currentSpeedBps >= 1024 && remaining / currentSpeedBps <= 86400 ? remaining / currentSpeedBps : null,
      elapsedMs,
      done,
    };
  }

  function sample(): void {
    const at = now();
    const dtSeconds = (at - lastSampleAt) / 1000;
    if (dtSeconds > 0) {
      const instant = Math.max(0, bytesDone - lastSampleBytes) / dtSeconds;
      currentSpeedBps =
        currentSpeedBps === 0 ? instant : alpha * instant + (1 - alpha) * currentSpeedBps;
      lastSampleAt = at;
      lastSampleBytes = bytesDone;
    }
  }

  const handle = schedule(() => {
    if (stopped) return;
    sample();
    onStats(snapshot());
  }, intervalMs);

  return {
    update(next) {
      if (!clockStarted && next > 0) { clockStarted = true; startedAt = now(); lastSampleAt = startedAt; }
      bytesDone = Math.max(bytesDone, Math.min(next, totalBytes || next));
    },
    finish(finalBytes) {
      if (finalBytes !== undefined) bytesDone = finalBytes;
      else if (totalBytes > 0) bytesDone = Math.max(bytesDone, totalBytes);
      sample();
      done = true;
      stopped = true;
      unschedule(handle);
      const stats = snapshot();
      onStats(stats);
      return stats;
    },
    stop() {
      stopped = true;
      unschedule(handle);
    },
    snapshot,
  };
}

/** Human line for logs and the e2e proof: percent, speeds, ETA, elapsed. */
export function formatStats(stats: TransferStats): string {
  const mib = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);
  const eta =
    stats.etaSeconds === null ? '--' : `${stats.etaSeconds.toFixed(1)}s`;
  return (
    `${stats.percent.toFixed(1)}%  ${mib(stats.bytesDone)}/${mib(stats.totalBytes)} MiB  ` +
    `${mib(stats.currentSpeedBps)} MiB/s now, ${mib(stats.averageSpeedBps)} MiB/s avg  ` +
    `ETA ${eta}  elapsed ${(stats.elapsedMs / 1000).toFixed(1)}s`
  );
}
