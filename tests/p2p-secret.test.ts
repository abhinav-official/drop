import { describe, it, expect } from 'vitest';
import {
  SECRET_BYTES,
  buildShareLink,
  fromTypedCode,
  generateSecret,
  parseShareLink,
  secretFromText,
  secretToText,
} from '../src/p2p/signaling/secret';

describe('p2p secret', () => {
  it('generates 16 random bytes', () => {
    const a = generateSecret();
    const b = generateSecret();
    expect(a).toHaveLength(SECRET_BYTES);
    expect(secretToText(a)).not.toBe(secretToText(b));
  });

  it('secret text round-trips', () => {
    for (let i = 0; i < 50; i++) {
      const secret = generateSecret();
      const back = secretFromText(secretToText(secret));
      expect(back).not.toBeNull();
      expect([...back!]).toEqual([...secret]);
    }
  });

  it('secret text is fragment-safe', () => {
    expect(secretToText(generateSecret())).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('refuses bad secret text', () => {
    expect(secretFromText('')).toBeNull();
    expect(secretFromText('not a secret!')).toBeNull();
    expect(secretFromText(secretToText(new Uint8Array(8)))).toBeNull();
  });
});

describe('share link', () => {
  it('builds code in path, secret in fragment', () => {
    const secret = generateSecret();
    const link = buildShareLink('https://drop.zcurv.com', 'ABC234', secret);
    expect(link).toBe(`https://drop.zcurv.com/r/ABC234#${secretToText(secret)}`);
  });

  it('link round-trips code and secret', () => {
    const secret = generateSecret();
    const parsed = parseShareLink(buildShareLink('https://drop.zcurv.com/', 'XYZ789', secret));
    expect(parsed?.code).toBe('XYZ789');
    expect([...parsed!.secret!]).toEqual([...secret]);
  });

  it('link without fragment yields no secret', () => {
    const parsed = parseShareLink('https://drop.zcurv.com/r/ABC234');
    expect(parsed).toEqual({ code: 'ABC234', secret: null });
  });

  it('refuses bad links', () => {
    expect(parseShareLink('not a url')).toBeNull();
    expect(parseShareLink('https://drop.zcurv.com/r/ABC')).toBeNull();
    expect(parseShareLink('https://drop.zcurv.com/r/ABC234#bad!secret')).toBeNull();
    expect(parseShareLink('https://drop.zcurv.com/other/ABC234')).toBeNull();
  });

  it('typed code alone yields no secret', () => {
    expect(fromTypedCode(' abc234 ')).toEqual({ code: 'ABC234', secret: null });
    expect(fromTypedCode('ABC')).toBeNull();
    expect(fromTypedCode('ABC01O')).toBeNull();
  });
});
