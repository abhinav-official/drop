/**
 * The P2P secret (D-001). Sixteen random bytes, made on the sender device.
 * It rides in the share link fragment, after the `#`, so no server sees it.
 * Keys come from it later, in D-004. Nothing here sends it anywhere.
 */

import { isValidCode } from '../../lib/code';

export const SECRET_BYTES = 16;

export function generateSecret(): Uint8Array {
  const secret = new Uint8Array(SECRET_BYTES);
  globalThis.crypto.getRandomValues(secret);
  return secret;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function secretToText(secret: Uint8Array): string {
  let out = '';
  for (let i = 0; i < secret.length; i += 3) {
    const a = secret[i];
    const b = i + 1 < secret.length ? secret[i + 1] : 0;
    const c = i + 2 < secret.length ? secret[i + 2] : 0;
    out += B64[a >> 2];
    out += B64[((a & 3) << 4) | (b >> 4)];
    if (i + 1 < secret.length) out += B64[((b & 15) << 2) | (c >> 6)];
    if (i + 2 < secret.length) out += B64[c & 63];
  }
  return out;
}

export function secretFromText(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  const bytes: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const ch of text) {
    const value = B64.indexOf(ch);
    if (value < 0) return null;
    acc = (acc << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acc >> bits) & 0xff);
    }
  }
  const secret = new Uint8Array(bytes);
  return secret.length === SECRET_BYTES ? secret : null;
}

/** `https://drop.zcurv.com/r/ABC234#<secret>` — fragment stays on device. */
export function buildShareLink(origin: string, code: string, secret: Uint8Array): string {
  return `${origin.replace(/\/$/, '')}/r/${code}#${secretToText(secret)}`;
}

export interface ShareTarget {
  code: string;
  /** Null when only a code was typed: P2P stays shut, R2 mode stands. */
  secret: Uint8Array | null;
}

export function parseShareLink(link: string): ShareTarget | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  const match = url.pathname.match(/^\/r\/([A-Za-z0-9]{6})$/);
  if (!match) return null;
  const code = match[1].toUpperCase();
  if (!isValidCode(code)) return null;
  const fragment = url.hash.replace(/^#/, '');
  if (!fragment) return { code, secret: null };
  const secret = secretFromText(fragment);
  return secret ? { code, secret } : null;
}

/** A code typed by hand carries no secret. That is the D-001 rule. */
export function fromTypedCode(input: string): ShareTarget | null {
  const code = input.trim().toUpperCase();
  return isValidCode(code) ? { code, secret: null } : null;
}
