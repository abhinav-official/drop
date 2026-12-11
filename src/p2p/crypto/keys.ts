/**
 * Session keys (S3, D-004 option b). HKDF-SHA256 over the 16-byte
 * fragment secret, salt bound to the room code, one info label per
 * purpose and direction. No key serves two jobs, and the two
 * directions never share an encryption key, so counter nonces cannot
 * collide across directions and a reflected frame cannot decrypt.
 */

export type Role = 'sender' | 'receiver';

export interface SessionKeys {
  /** HMAC key this side proves itself with. */
  proofOwn: CryptoKey;
  /** HMAC key the peer proves itself with. */
  proofPeer: CryptoKey;
  /** AES-GCM key for frames this side sends. */
  encOwn: CryptoKey;
  /** AES-GCM key for frames the peer sends. */
  encPeer: CryptoKey;
}

const enc = new TextEncoder();

async function derive(
  base: CryptoKey,
  salt: Uint8Array,
  info: string,
  algorithm: AesKeyGenParams | HmacKeyGenParams,
  usages: KeyUsage[],
): Promise<CryptoKey> {
  return globalThis.crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: enc.encode(info) },
    base,
    algorithm,
    false,
    usages,
  );
}

/**
 * Derive the four session keys for one side. Both sides run this with
 * the same secret and code and opposite roles; own/peer line up.
 */
export async function deriveSessionKeys(
  secret: Uint8Array,
  code: string,
  role: Role,
): Promise<SessionKeys> {
  if (secret.byteLength !== 16) {
    throw new Error(`secret must stand at 16 bytes, got ${secret.byteLength}`);
  }
  const peer: Role = role === 'sender' ? 'receiver' : 'sender';
  const base = await globalThis.crypto.subtle.importKey(
    'raw',
    secret as BufferSource,
    'HKDF',
    false,
    ['deriveKey'],
  );
  const salt = enc.encode(`drop-p2p-v1:${code}`);
  const aes: AesKeyGenParams = { name: 'AES-GCM', length: 256 };
  const hmac: HmacKeyGenParams = { name: 'HMAC', hash: 'SHA-256', length: 256 };
  const [proofOwn, proofPeer, encOwn, encPeer] = await Promise.all([
    derive(base, salt, `drop-p2p-v1 proof ${role}`, hmac, ['sign']),
    derive(base, salt, `drop-p2p-v1 proof ${peer}`, hmac, ['verify']),
    derive(base, salt, `drop-p2p-v1 enc ${role}`, aes, ['encrypt']),
    derive(base, salt, `drop-p2p-v1 enc ${peer}`, aes, ['decrypt']),
  ]);
  return { proofOwn, proofPeer, encOwn, encPeer };
}
