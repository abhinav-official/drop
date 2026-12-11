import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DirectError,
  assertDirectCryptoAvailable,
  directCryptoAvailable,
  plainDirectError,
  startDirectReceive,
  startDirectSend,
} from '../src/p2p/app-session';

/**
 * The Mac cross-device run stood at 0% with no error: the page
 * stood on a plain http LAN address, where crypto.subtle stands
 * missing and the sealed proof cannot run. The guard must fail
 * fast in plain words on both sides.
 */
describe('direct secure-context guard', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('stands available in a secure context with crypto.subtle', () => {
    expect(
      directCryptoAvailable({
        isSecureContext: true,
        crypto: { subtle: {} },
      }),
    ).toBe(true);
    expect(() =>
      assertDirectCryptoAvailable({
        isSecureContext: true,
        crypto: { subtle: {} },
      }),
    ).not.toThrow();
  });

  it('stands missing on an insecure address, subtle or not', () => {
    expect(
      directCryptoAvailable({
        isSecureContext: false,
        crypto: { subtle: undefined },
      }),
    ).toBe(false);
    expect(
      directCryptoAvailable({
        isSecureContext: false,
        crypto: { subtle: {} },
      }),
    ).toBe(false);
    expect(directCryptoAvailable({})).toBe(false);
    expect(
      directCryptoAvailable({ isSecureContext: true, crypto: null }),
    ).toBe(false);
  });

  it('throws the plain error where Direct cannot run', () => {
    let caught: unknown;
    try {
      assertDirectCryptoAvailable({ isSecureContext: false, crypto: {} });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(DirectError);
    const plain = plainDirectError(caught);
    expect(plain.kind).toBe('insecure-context');
    expect(plain.message).toMatch(/secure address/);
    expect(plain.message).toMatch(/https or localhost/);
    expect(plain.message).toMatch(/Code mode still works/);
  });

  it('send and receive fail fast on an insecure address, no waiting', async () => {
    vi.stubGlobal('isSecureContext', false);
    const send = startDirectSend([], {});
    await expect(send).rejects.toBeInstanceOf(DirectError);
    await expect(send).rejects.toMatchObject({ kind: 'insecure-context' });

    const receive = startDirectReceive('ABC234', new Uint8Array(16), {});
    await expect(receive).rejects.toBeInstanceOf(DirectError);
    await expect(receive).rejects.toMatchObject({
      kind: 'insecure-context',
    });
  });
});
