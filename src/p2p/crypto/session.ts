/**
 * Secure session (S3, D-004 option b). Mutual HMAC proof before any
 * file name moves, then AES-GCM sealed frames with counter nonces.
 * The same frames ride the direct data channel now and the S4 sealed
 * relay later; a relay sees kind, counter, chunk header, ciphertext.
 */

import type { TransferChannel } from '../transfer/protocol';
import { deriveSessionKeys, type Role, type SessionKeys } from './keys';

export type { Role };

export interface SecureOptions {
  /** 16-byte fragment secret. Never sent in any frame. */
  secret: Uint8Array;
  /** Room code the keys bind to. */
  code: string;
  handshakeTimeoutMs?: number;
}

export const FrameKind = {
  Manifest: 1,
  Chunk: 2,
  Done: 3,
  Complete: 4,
  Error: 5,
  /** S5: receiver have-ranges, after proof, before the manifest. */
  Resume: 6,
  /** S5: receiver cumulative received bytes, the ack window. */
  Ack: 7,
  /** S5: receiver asks a clean resend of hash-failed resumed files. */
  Restart: 8,
} as const;
export type FrameKind = (typeof FrameKind)[keyof typeof FrameKind];

/** kind(1) + counter(8); chunk frames add file id(4) + index(4). */
const FRAME_HEADER_BYTES = 9;
const CHUNK_HEADER_BYTES = 8;
const NONCE_BYTES = 16;

const text = new TextEncoder();
const untext = new TextDecoder();

function toB64(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64(value: unknown): Uint8Array | null {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const bin = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function proofInput(
  role: Role,
  code: string,
  ownNonce: Uint8Array,
  peerNonce: Uint8Array,
): Uint8Array {
  const head = text.encode(`drop-p2p-v1 proof\0${role}\0${code}\0`);
  const out = new Uint8Array(head.byteLength + ownNonce.byteLength + peerNonce.byteLength);
  out.set(head, 0);
  out.set(ownNonce, head.byteLength);
  out.set(peerNonce, head.byteLength + ownNonce.byteLength);
  return out;
}

export interface OpenedFrame {
  kind: FrameKind;
  plaintext: Uint8Array;
  /** Chunk frames only. */
  fileId?: number;
  index?: number;
}

export class SecureSession {
  private sendCounter = 0;
  private receiveCounter = 0;

  private constructor(
    private keys: SessionKeys,
    readonly role: Role,
  ) {}

  /**
   * Mutual proof over an open channel. Resolves only after the peer
   * proof verifies; rejects on a wrong secret, a clear error frame, a
   * closed channel, or timeout. Non-handshake frames that arrive
   * early stand in `buffered`, in order, for the caller to replay.
   * Nothing with a file name may be sent before this resolves.
   */
  static handshake(
    channel: TransferChannel,
    role: Role,
    options: SecureOptions,
  ): Promise<{ session: SecureSession; buffered: Array<string | ArrayBuffer> }> {
    const peerRole: Role = role === 'sender' ? 'receiver' : 'sender';
    const ownNonce = new Uint8Array(NONCE_BYTES);
    globalThis.crypto.getRandomValues(ownNonce);
    const buffered: Array<string | ArrayBuffer> = [];

    return new Promise((resolve, reject) => {
      let keys: SessionKeys | null = null;
      let peerNonce: Uint8Array | null = null;
      let settled = false;
      // Attach and say hello before deriving keys: a peer hello that
      // lands during derivation must not fall on the floor. Frames
      // queue and process in order once keys stand ready.
      const pending: unknown[] = [];
      let processing: Promise<void> = Promise.resolve();

      const cleanup = () => {
        clearTimeout(timer);
        channel.removeEventListener('message', onMessage as never);
        channel.removeEventListener('close', onClose as never);
      };
      const fail = (message: string) => {
        if (settled) return;
        settled = true;
        cleanup();
        try {
          channel.send(JSON.stringify({ type: 'error', message }));
        } catch {
          // Channel may already be gone; the rejection still stands.
        }
        reject(new Error(message));
      };
      const onClose = () => fail('channel closed during proof handshake');
      const timer = setTimeout(
        () => fail('proof handshake timed out'),
        options.handshakeTimeoutMs ?? 15_000,
      );

      const handle = async (data: unknown): Promise<void> => {
        if (settled || !keys) return;
        if (typeof data !== 'string') {
          // Sealed frames can only be legitimate after proof. Buffer
          // them; the caller replays after verification, and the
          // counter check will judge them.
          if (data instanceof ArrayBuffer) buffered.push(data);
          return;
        }
        let frame: { type?: unknown; nonce?: unknown; mac?: unknown; message?: unknown };
        try {
          frame = JSON.parse(data) as typeof frame;
        } catch {
          fail('handshake frame is not JSON');
          return;
        }
        if (frame.type === 'hello') {
          const nonce = fromB64(frame.nonce);
          if (!nonce || nonce.byteLength !== NONCE_BYTES) {
            fail('bad hello nonce');
            return;
          }
          if (peerNonce) {
            fail('second hello in one session');
            return;
          }
          peerNonce = nonce;
          const mac = await globalThis.crypto.subtle.sign(
            'HMAC',
            keys.proofOwn,
            proofInput(role, options.code, ownNonce, nonce) as BufferSource,
          );
          if (settled) return;
          channel.send(JSON.stringify({ type: 'proof', mac: toB64(new Uint8Array(mac)) }));
          return;
        }
        if (frame.type === 'proof') {
          const mac = fromB64(frame.mac);
          if (!peerNonce || !mac) {
            fail('proof before hello');
            return;
          }
          const ok = await globalThis.crypto.subtle.verify(
            'HMAC',
            keys.proofPeer,
            mac as BufferSource,
            proofInput(peerRole, options.code, peerNonce, ownNonce) as BufferSource,
          );
          if (settled) return;
          if (!ok) {
            fail('proof failed: wrong secret');
            return;
          }
          settled = true;
          cleanup();
          resolve({ session: new SecureSession(keys, role), buffered });
          return;
        }
        if (frame.type === 'error') {
          fail(`peer error: ${String(frame.message)}`);
          return;
        }
        // A clear manifest or other control frame before proof is a
        // protocol violation in secure mode. Names must not move.
        fail(`unexpected clear frame before proof: ${String(frame.type)}`);
      };

      const drain = () => {
        processing = processing.then(async () => {
          while (pending.length > 0 && !settled) {
            await handle(pending.shift());
          }
        });
      };
      const onMessage = (event: MessageEvent) => {
        pending.push(event.data);
        if (keys) drain();
      };

      channel.addEventListener('message', onMessage as never);
      channel.addEventListener('close', onClose as never);
      channel.send(JSON.stringify({ type: 'hello', v: 1, role, nonce: toB64(ownNonce) }));

      deriveSessionKeys(options.secret, options.code, role)
        .then((derived) => {
          keys = derived;
          drain();
        })
        .catch(() => fail('key derivation failed'));
    });
  }

  /** Seal one frame. Counter and kind bind as AAD; chunk header too. */
  async seal(
    kind: FrameKind,
    plaintext: Uint8Array,
    chunk?: { fileId: number; index: number },
  ): Promise<ArrayBuffer> {
    const counter = this.sendCounter++;
    const headerBytes = FRAME_HEADER_BYTES + (kind === FrameKind.Chunk ? CHUNK_HEADER_BYTES : 0);
    const frame = new Uint8Array(headerBytes + plaintext.byteLength + 16);
    const view = new DataView(frame.buffer);
    frame[0] = kind;
    view.setBigUint64(1, BigInt(counter));
    if (kind === FrameKind.Chunk) {
      if (!chunk) throw new Error('chunk frame needs file id and index');
      view.setUint32(FRAME_HEADER_BYTES, chunk.fileId);
      view.setUint32(FRAME_HEADER_BYTES + 4, chunk.index);
    }
    const aad = frame.subarray(0, headerBytes);
    const nonce = new Uint8Array(12);
    new DataView(nonce.buffer).setBigUint64(4, BigInt(counter));
    const sealed = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce as BufferSource, additionalData: aad as BufferSource },
      this.keys.encOwn,
      plaintext as BufferSource,
    );
    frame.set(new Uint8Array(sealed), headerBytes);
    return frame.buffer;
  }

  /** Open one sealed frame. Any tamper, replay, or reorder throws. */
  async open(data: ArrayBuffer): Promise<OpenedFrame> {
    const frame = new Uint8Array(data);
    if (frame.byteLength < FRAME_HEADER_BYTES + 16) {
      throw new Error('sealed frame too short');
    }
    const kind = frame[0] as FrameKind;
    if (!Object.values(FrameKind).includes(kind)) {
      throw new Error(`unknown sealed frame kind: ${kind}`);
    }
    const view = new DataView(data);
    const counter = view.getBigUint64(1);
    if (counter !== BigInt(this.receiveCounter)) {
      throw new Error(
        `sealed frame counter out of order: wanted ${this.receiveCounter}, got ${counter}`,
      );
    }
    const headerBytes = FRAME_HEADER_BYTES + (kind === FrameKind.Chunk ? CHUNK_HEADER_BYTES : 0);
    if (frame.byteLength < headerBytes + 16) {
      throw new Error('sealed frame too short for its kind');
    }
    const nonce = new Uint8Array(12);
    new DataView(nonce.buffer).setBigUint64(4, counter);
    let plaintext: ArrayBuffer;
    try {
      plaintext = await globalThis.crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: nonce as BufferSource,
          additionalData: frame.subarray(0, headerBytes) as BufferSource,
        },
        this.keys.encPeer,
        frame.subarray(headerBytes) as BufferSource,
      );
    } catch {
      throw new Error('sealed frame failed authentication');
    }
    this.receiveCounter += 1;
    const opened: OpenedFrame = { kind, plaintext: new Uint8Array(plaintext) };
    if (kind === FrameKind.Chunk) {
      opened.fileId = view.getUint32(FRAME_HEADER_BYTES);
      opened.index = view.getUint32(FRAME_HEADER_BYTES + 4);
    }
    return opened;
  }

  async sealJson(kind: FrameKind, value: unknown): Promise<ArrayBuffer> {
    return this.seal(kind, text.encode(JSON.stringify(value)));
  }

  parseJson(frame: OpenedFrame): unknown {
    return JSON.parse(untext.decode(frame.plaintext)) as unknown;
  }
}
