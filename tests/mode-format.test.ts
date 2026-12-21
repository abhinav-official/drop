import { describe, expect, it } from 'vitest';
import {
  CODE_MAX_BYTES,
  DIRECT_DEFAULT_MIN_BYTES,
  decideMode,
} from '../src/lib/mode';
import {
  formatDuration,
  formatEta,
  formatPercent,
  formatSize,
  formatSpeed,
} from '../src/lib/format';
import { plainDirectError } from '../src/p2p/app-session';

const MIB = 1024 * 1024;

describe('decideMode (D-006 smart default)', () => {
  it('defaults small files to Code', () => {
    const d = decideMode(5 * MIB);
    expect(d.mode).toBe('code');
    expect(d.defaultMode).toBe('code');
    expect(d.canCode).toBe(true);
    expect(d.overridden).toBe(false);
  });

  it('stands at the line: 25 MiB Code, above it Direct', () => {
    expect(decideMode(DIRECT_DEFAULT_MIN_BYTES).mode).toBe('code');
    expect(decideMode(DIRECT_DEFAULT_MIN_BYTES + 1).mode).toBe('direct');
  });

  it('defaults above 25 MiB to Direct', () => {
    const d = decideMode(32 * MIB);
    expect(d.mode).toBe('direct');
    expect(d.canCode).toBe(true);
    expect(d.codeDisabledReason).toBeNull();
  });

  it('user pick overrides the default both ways', () => {
    expect(decideMode(5 * MIB, 'direct').mode).toBe('direct');
    expect(decideMode(5 * MIB, 'direct').overridden).toBe(true);
    expect(decideMode(50 * MIB, 'code').mode).toBe('code');
    expect(decideMode(50 * MIB, 'code').overridden).toBe(true);
  });

  it('Code stands disabled above 100 MiB, with reason', () => {
    const d = decideMode(CODE_MAX_BYTES + 1);
    expect(d.mode).toBe('direct');
    expect(d.canCode).toBe(false);
    expect(d.codeDisabledReason).toMatch(/100 MB/);
  });

  it('a Code pick above the cap falls back to Direct, never Code', () => {
    const d = decideMode(700 * MIB, 'code');
    expect(d.mode).toBe('direct');
    expect(d.overridden).toBe(false);
  });

  it('exactly 100 MiB still fits Code', () => {
    expect(decideMode(CODE_MAX_BYTES).canCode).toBe(true);
    expect(decideMode(CODE_MAX_BYTES, 'code').mode).toBe('code');
  });
});

describe('stats formatting', () => {
  it('sizes: one decimal under 100 MB, whole MB/GB above', () => {
    expect(formatSize(512)).toBe('512 B');
    expect(formatSize(1536)).toBe('1.5 KB');
    expect(formatSize(32 * MIB)).toBe('32.0 MB');
    expect(formatSize(82.9 * MIB)).toBe('82.9 MB');
    expect(formatSize(99.9 * MIB)).toBe('99.9 MB');
    // Rounding at the line leaves no stray decimal.
    expect(formatSize(99.96 * MIB)).toBe('100 MB');
    expect(formatSize(100 * MIB)).toBe('100 MB');
    expect(formatSize(684.7 * MIB)).toBe('685 MB');
    expect(formatSize(700 * MIB)).toBe('700 MB');
    expect(formatSize(2.5 * 1024 * MIB)).toBe('2.5 GB');
    expect(formatSize(2.87 * 1024 * MIB)).toBe('2.9 GB');
    expect(formatSize(12.4 * 1024 * MIB)).toBe('12.4 GB');
  });

  it('speed: one decimal under 10 MB/s, whole above, dash at zero', () => {
    expect(formatSpeed(2.6 * MIB)).toBe('2.6 MB/s');
    expect(formatSpeed(6.2 * MIB)).toBe('6.2 MB/s');
    expect(formatSpeed(9.9 * MIB)).toBe('9.9 MB/s');
    expect(formatSpeed(9.96 * MIB)).toBe('10 MB/s');
    expect(formatSpeed(10 * MIB)).toBe('10 MB/s');
    expect(formatSpeed(24.4 * MIB)).toBe('24 MB/s');
    expect(formatSpeed(512 * 1024)).toBe('512 KB/s');
    expect(formatSpeed(0)).toBe('—');
    expect(formatSpeed(Number.NaN)).toBe('—');
  });

  it('ETA and duration read in clean units, no fractional seconds', () => {
    expect(formatEta(null)).toBe('—');
    expect(formatEta(45)).toBe('45s');
    expect(formatEta(45.4)).toBe('45s');
    expect(formatEta(233)).toBe('3m 53s');
    expect(formatEta(200)).toBe('3m 20s');
    expect(formatEta(3900)).toBe('1h 5m');
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(20_000)).toBe('20s');
    expect(formatDuration(65_000)).toBe('1m 5s');
    expect(formatDuration(3_900_000)).toBe('1h 5m');
    expect(formatDuration(3_600_000)).toBe('1h');
  });

  it('percent: one decimal under 10, whole above, clamped', () => {
    expect(formatPercent(0)).toBe('0.0%');
    expect(formatPercent(9.6)).toBe('9.6%');
    expect(formatPercent(9.96)).toBe('10%');
    expect(formatPercent(10)).toBe('10%');
    expect(formatPercent(12.1)).toBe('12%');
    expect(formatPercent(46.04)).toBe('46%');
    expect(formatPercent(100)).toBe('100%');
    expect(formatPercent(140)).toBe('100%');
    expect(formatPercent(-2)).toBe('0.0%');
  });
});

describe('suggestedReason (25 MB rule in plain words)', () => {
  it('names the rule for each case', () => {
    expect(decideMode(5 * MIB).suggestedReason).toMatch(/receiver come later/);
    expect(decideMode(32 * MIB).suggestedReason).toMatch(/no size limit/);
    expect(decideMode(200 * MIB).suggestedReason).toMatch(/no size limit/);
    expect(decideMode(5 * MIB, null, 3).suggestedReason).toMatch(/all files/);
    expect(decideMode(5 * MIB, null, 3).codeDisabledReason).toMatch(/one file/);
  });
});

describe('plainDirectError', () => {
  it('wrong secret reads as a bad link', () => {
    const e = plainDirectError(new Error('proof failed: wrong secret'));
    expect(e.kind).toBe('wrong-link');
    expect(e.message).toMatch(/full link/);
  });

  it('channel close reads as peer left with resume', () => {
    const e = plainDirectError(new Error('channel closed while sending'));
    expect(e.kind).toBe('peer-left');
    expect(e.message).toMatch(/resume/);
  });

  it('signaling refusal reads as a busy room', () => {
    const e = plainDirectError(new Error('signaling refused: role-taken'));
    expect(e.kind).toBe('room-busy');
  });
});
