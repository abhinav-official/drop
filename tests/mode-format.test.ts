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
  it('sizes scale to GB', () => {
    expect(formatSize(512)).toBe('512 B');
    expect(formatSize(1536)).toBe('1.5 KB');
    expect(formatSize(32 * MIB)).toBe('32.0 MB');
    expect(formatSize(700 * MIB)).toBe('700.0 MB');
    expect(formatSize(2.5 * 1024 * MIB)).toBe('2.5 GB');
  });

  it('speed reads per second, dash at zero', () => {
    expect(formatSpeed(6.2 * MIB)).toBe('6.2 MB/s');
    expect(formatSpeed(0)).toBe('—');
    expect(formatSpeed(Number.NaN)).toBe('—');
  });

  it('ETA and duration read in plain units', () => {
    expect(formatEta(null)).toBe('—');
    expect(formatEta(45)).toBe('45s');
    expect(formatEta(200)).toBe('3m 20s');
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(65_000)).toBe('1m 5s');
    expect(formatDuration(3_900_000)).toBe('1h 5m');
    expect(formatDuration(3_600_000)).toBe('1h');
  });

  it('percent clamps and keeps one decimal', () => {
    expect(formatPercent(46.04)).toBe('46.0%');
    expect(formatPercent(100)).toBe('100.0%');
    expect(formatPercent(140)).toBe('100.0%');
    expect(formatPercent(-2)).toBe('0.0%');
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
