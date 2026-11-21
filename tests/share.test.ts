import { describe, it, expect } from 'vitest';
import { buildShareUrl, parseShareCode } from '../src/lib/share';

describe('share helpers', () => {
  it('builds share url', () => {
    expect(buildShareUrl('abc123')).toBe('https://drop.zcurv.com/s/ABC123');
  });

  it('parses c param', () => {
    expect(parseShareCode('?c=abc123')).toBe('ABC123');
  });

  it('returns null for missing', () => {
    expect(parseShareCode('')).toBeNull();
  });

  it('returns null for wrong length', () => {
    expect(parseShareCode('?c=ABC')).toBeNull();
  });
});