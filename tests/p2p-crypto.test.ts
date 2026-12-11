import { describe, expect, it } from 'vitest';
import { deriveSessionKeys } from '../src/p2p/crypto/keys';
import { FrameKind, SecureSession } from '../src/p2p/crypto/session';
import { Sha256, sha256Hex } from '../src/p2p/crypto/sha256';
import type { TransferChannel } from '../src/p2p/transfer/protocol';

class FakeChannel implements TransferChannel {
  readyState = 'open';
  bufferedAmount = 0;
  bufferedAmountLowThreshold = 0;
  peer!: FakeChannel;
  private handlers = new Map<string, Set<(event: never) => void>>();

  addEventListener(type: string, handler: (event: never) => void): void {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type)!.add(handler);
  }
  removeEventListener(type: string, handler: (event: never) => void): void {
    this.handlers.get(type)?.delete(handler);
  }
  emit(type: string, event: unknown): void {
    for (const handler of this.handlers.get(type) ?? []) {
      (handler as (e: unknown) => void)(event);
    }
  }
  send(data: string | ArrayBuffer): void {
    const peer = this.peer;
    queueMicrotask(() => peer.emit('message', { data }));
  }
}

function channelPair(): [FakeChannel, FakeChannel] {
  const a = new FakeChannel();
  const b = new FakeChannel();
  a.peer = b;
  b.peer = a;
  return [a, b];
}

const SECRET = new Uint8Array(16).map((_, i) => i + 1);
const WRONG = new Uint8Array(16).map((_, i) => 200 - i);
const CODE = 'ABC234';

async function sessionPair(secretB: Uint8Array = SECRET) {
  const [a, b] = channelPair();
  const [sender, receiver] = await Promise.all([
    SecureSession.handshake(a, 'sender', { secret: SECRET, code: CODE }),
    SecureSession.handshake(b, 'receiver', { secret: secretB, code: CODE }),
  ]);
  return { a, b, sender: sender.session, receiver: receiver.session };
}

describe('sha256 incremental', () => {
  it('matches published vectors', () => {
    expect(sha256Hex(new Uint8Array(0))).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    expect(sha256Hex(new TextEncoder().encode('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    const million = new Sha256();
    const chunk = new Uint8Array(1000).fill(0x61);
    for (let i = 0; i < 1000; i++) million.update(chunk);
    expect(million.digestHex()).toBe(
      'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0',
    );
  });

  it('matches subtle.digest when fed in odd slices', async () => {
    const data = new Uint8Array(100_003);
    crypto.getRandomValues(data.subarray(0, 65_536));
    crypto.getRandomValues(data.subarray(65_536));
    const hasher = new Sha256();
    let offset = 0;
    for (const step of [1, 63, 64, 65, 1000, 65_536, 7, 4096]) {
      hasher.update(data.subarray(offset, offset + step));
      offset += step;
    }
    hasher.update(data.subarray(offset));
    const expected = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    expect(hasher.digestHex()).toBe(expected);
  });
});

describe('key derivation separation', () => {
  it('sender enc key opens only under receiver peer key', async () => {
    const sender = await deriveSessionKeys(SECRET, CODE, 'sender');
    const receiver = await deriveSessionKeys(SECRET, CODE, 'receiver');
    const iv = new Uint8Array(12);
    const sealed = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      sender.encOwn,
      new TextEncoder().encode('hello'),
    );
    const opened = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      receiver.encPeer,
      sealed,
    );
    expect(new TextDecoder().decode(opened)).toBe('hello');
    // Reflected at the sender, or opened with the wrong direction key: no.
    await expect(
      crypto.subtle.decrypt({ name: 'AES-GCM', iv }, sender.encPeer, sealed),
    ).rejects.toThrow();
    await expect(
      crypto.subtle.decrypt({ name: 'AES-GCM', iv }, receiver.encOwn, sealed),
    ).rejects.toThrow();
  });

  it('a different room code derives different keys', async () => {
    const here = await deriveSessionKeys(SECRET, CODE, 'sender');
    const elsewhere = await deriveSessionKeys(SECRET, 'XYZ789', 'receiver');
    const iv = new Uint8Array(12);
    const sealed = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      here.encOwn,
      new TextEncoder().encode('hello'),
    );
    await expect(
      crypto.subtle.decrypt({ name: 'AES-GCM', iv }, elsewhere.encPeer, sealed),
    ).rejects.toThrow();
  });

  it('proof keys sign and verify across sides only', async () => {
    const sender = await deriveSessionKeys(SECRET, CODE, 'sender');
    const receiver = await deriveSessionKeys(SECRET, CODE, 'receiver');
    const wrong = await deriveSessionKeys(WRONG, CODE, 'receiver');
    const message = new TextEncoder().encode('proof input');
    const mac = await crypto.subtle.sign('HMAC', sender.proofOwn, message);
    await expect(
      crypto.subtle.verify('HMAC', receiver.proofPeer, mac, message),
    ).resolves.toBe(true);
    await expect(
      crypto.subtle.verify('HMAC', wrong.proofPeer, mac, message),
    ).resolves.toBe(false);
    // Receiver proof key stands sign-only; it cannot verify at all.
    await expect(
      crypto.subtle.verify('HMAC', receiver.proofOwn, mac, message),
    ).rejects.toThrow();
  });
});

describe('proof handshake', () => {
  it('accepts the right secret on both sides', async () => {
    const { sender, receiver } = await sessionPair();
    expect(sender.role).toBe('sender');
    expect(receiver.role).toBe('receiver');
  });

  it('rejects a wrong secret on both sides', async () => {
    const [a, b] = channelPair();
    const senderPromise = SecureSession.handshake(a, 'sender', {
      secret: SECRET,
      code: CODE,
    });
    const receiverPromise = SecureSession.handshake(b, 'receiver', {
      secret: WRONG,
      code: CODE,
    });
    void senderPromise.catch(() => undefined);
    void receiverPromise.catch(() => undefined);
    await expect(senderPromise).rejects.toThrow(/proof failed|peer error/);
    await expect(receiverPromise).rejects.toThrow(/proof failed|peer error/);
  });
});

describe('sealed frames', () => {
  it('round-trips manifest and chunk shapes', async () => {
    const { sender, receiver } = await sessionPair();
    const manifest = await sender.sealJson(FrameKind.Manifest, {
      type: 'manifest',
      files: [{ id: 0, name: 'a.bin', size: 3, mime: 'x', chunks: 1 }],
    });
    const openedManifest = await receiver.open(manifest);
    expect(openedManifest.kind).toBe(FrameKind.Manifest);
    expect((receiver.parseJson(openedManifest) as { type: string }).type).toBe('manifest');

    const payload = new Uint8Array([9, 8, 7, 6]);
    const chunk = await sender.seal(FrameKind.Chunk, payload, { fileId: 0, index: 0 });
    const openedChunk = await receiver.open(chunk);
    expect(openedChunk.fileId).toBe(0);
    expect(openedChunk.index).toBe(0);
    expect([...openedChunk.plaintext]).toEqual([9, 8, 7, 6]);
  });

  it('detects tampering in ciphertext, header, and counter', async () => {
    for (const flipAt of [0, 1, 9, 20, -1]) {
      const { sender, receiver } = await sessionPair();
      const frame = new Uint8Array(
        await sender.seal(FrameKind.Chunk, new Uint8Array(64).fill(3), {
          fileId: 1,
          index: 2,
        }),
      );
      const at = flipAt < 0 ? frame.byteLength - 1 : flipAt;
      frame[at] ^= 0xff;
      await expect(receiver.open(frame.buffer)).rejects.toThrow();
    }
  });

  it('rejects a replayed frame', async () => {
    const { sender, receiver } = await sessionPair();
    const frame = await sender.sealJson(FrameKind.Done, { type: 'done', hashes: [] });
    await receiver.open(frame);
    await expect(receiver.open(frame)).rejects.toThrow(/counter/);
  });

  it('never repeats a counter across 1000 frames', async () => {
    const { sender } = await sessionPair();
    const counters = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      const frame = new Uint8Array(
        await sender.seal(FrameKind.Chunk, new Uint8Array([i & 0xff]), {
          fileId: 0,
          index: i,
        }),
      );
      const counter = new DataView(frame.buffer).getBigUint64(1).toString();
      expect(counters.has(counter)).toBe(false);
      counters.add(counter);
    }
    expect(counters.size).toBe(1000);
  });
});
