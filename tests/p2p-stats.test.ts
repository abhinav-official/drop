import { describe, expect, it } from 'vitest';
import { createStatsEmitter, formatStats, type TransferStats } from '../src/p2p/transfer/stats';

/** Fake clock plus manual scheduler: tick() fires one emit interval. */
function fakeClock() {
  let nowMs = 0;
  let tickFn: (() => void) | null = null;
  return {
    now: () => nowMs,
    advance: (ms: number) => {
      nowMs += ms;
    },
    schedule: (fn: () => void) => {
      tickFn = fn;
      return 1;
    },
    unschedule: () => {
      tickFn = null;
    },
    tick: () => tickFn?.(),
    get scheduled() {
      return tickFn !== null;
    },
  };
}

describe('transfer stats', () => {
  it('computes percent, average speed, ETA, and elapsed', () => {
    const clock = fakeClock();
    const events: TransferStats[] = [];
    const stats = createStatsEmitter(1000, (s) => events.push(s), clock);

    clock.advance(1000);
    stats.update(250);
    clock.tick();
    const first = events.at(-1)!;
    expect(first.bytesDone).toBe(250);
    expect(first.percent).toBe(25);
    expect(first.elapsedMs).toBe(1000);
    expect(first.averageSpeedBps).toBe(250);
    expect(first.currentSpeedBps).toBe(250);
    expect(first.etaSeconds).toBe(3);
    expect(first.done).toBe(false);
  });

  it('smooths current speed instead of jumping to the instant rate', () => {
    const clock = fakeClock();
    const events: TransferStats[] = [];
    const stats = createStatsEmitter(10_000, (s) => events.push(s), {
      ...clock,
      smoothing: 0.25,
    });

    clock.advance(1000);
    stats.update(1000); // 1000 B/s
    clock.tick();
    expect(events.at(-1)!.currentSpeedBps).toBe(1000);

    clock.advance(1000);
    stats.update(1000); // stalled: instant 0
    clock.tick();
    // EMA: 0.25*0 + 0.75*1000
    expect(events.at(-1)!.currentSpeedBps).toBe(750);
    expect(events.at(-1)!.averageSpeedBps).toBe(500);

    clock.advance(1000);
    stats.update(3000); // instant 2000 B/s
    clock.tick();
    // EMA: 0.25*2000 + 0.75*750
    expect(events.at(-1)!.currentSpeedBps).toBe(1062.5);
  });

  it('ETA stands null before any speed, zero on finish, final event fires', () => {
    const clock = fakeClock();
    const events: TransferStats[] = [];
    const stats = createStatsEmitter(500, (s) => events.push(s), clock);

    clock.tick();
    expect(events.at(-1)!.etaSeconds).toBeNull();
    expect(events.at(-1)!.percent).toBe(0);

    clock.advance(2000);
    const final = stats.finish();
    expect(final.done).toBe(true);
    expect(final.bytesDone).toBe(500);
    expect(final.percent).toBe(100);
    expect(final.etaSeconds).toBe(0);
    expect(final.elapsedMs).toBe(2000);
    expect(final.averageSpeedBps).toBe(250);
    expect(events.at(-1)).toEqual(final);
    expect(clock.scheduled).toBe(false);
  });

  it('zero-byte session reads 0 percent, then 100 on finish', () => {
    const clock = fakeClock();
    const events: TransferStats[] = [];
    const stats = createStatsEmitter(0, (s) => events.push(s), clock);
    clock.tick();
    expect(events.at(-1)!.percent).toBe(0);
    expect(stats.finish().percent).toBe(100);
  });

  it('bytes never run backwards or past the total', () => {
    const clock = fakeClock();
    const stats = createStatsEmitter(100, () => undefined, clock);
    stats.update(80);
    stats.update(40);
    expect(stats.snapshot().bytesDone).toBe(80);
    stats.update(500);
    expect(stats.snapshot().bytesDone).toBe(100);
  });

  it('stop ends emission without a final event', () => {
    const clock = fakeClock();
    const events: TransferStats[] = [];
    const stats = createStatsEmitter(100, (s) => events.push(s), clock);
    stats.stop();
    clock.tick();
    expect(events).toEqual([]);
    expect(clock.scheduled).toBe(false);
  });

  it('formatStats prints percent, speeds, ETA, and elapsed', () => {
    const line = formatStats({
      bytesDone: 5 * 1024 * 1024,
      totalBytes: 10 * 1024 * 1024,
      percent: 50,
      currentSpeedBps: 2 * 1024 * 1024,
      averageSpeedBps: 1024 * 1024,
      etaSeconds: 2.5,
      elapsedMs: 5000,
      done: false,
    });
    expect(line).toContain('50.0%');
    expect(line).toContain('2.0 MiB/s now');
    expect(line).toContain('ETA 2.5s');
    expect(line).toContain('elapsed 5.0s');
  });
});
