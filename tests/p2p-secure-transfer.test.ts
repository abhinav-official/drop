import { describe, expect, it } from 'vitest';
import type { TransferChannel } from '../src/p2p/transfer/protocol';
import { receiveFiles } from '../src/p2p/transfer/receiver';
import { blobSource, sendFiles, type SendableFile } from '../src/p2p/transfer/sender';

/** Fake channel pair with a wire log and an optional tamper hook. */
class FakeChannel implements TransferChannel {
  readyState = 'open';
  bufferedAmount = 0;
  bufferedAmountLowThreshold = 0;
  peer!: FakeChannel;
  wire: Array<string | ArrayBuffer> = [];
  tamper: ((data: string | ArrayBuffer) => string | ArrayBuffer) | null = null;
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
    this.wire.push(data);
    const delivered = this.tamper ? this.tamper(data) : data;
    const peer = this.peer;
    queueMicrotask(() => peer.emit('message', { data: delivered }));
  }
}

function channelPair(): [FakeChannel, FakeChannel] {
  const a = new FakeChannel();
  const b = new FakeChannel();
  a.peer = b;
  b.peer = a;
  return [a, b];
}

function makeFile(name: string, bytes: Uint8Array): SendableFile {
  return blobSource(new Blob([bytes as BlobPart], { type: 'application/octet-stream' }), name);
}

function pattern(size: number, seed: number): Uint8Array {
  const out = new Uint8Array(size);
  for (let i = 0; i < size; i++) out[i] = (i * 31 + seed) % 251;
  return out;
}

const SECRET = new Uint8Array(16).map((_, i) => i + 1);
const WRONG = new Uint8Array(16).map((_, i) => 200 - i);
const CODE = 'ABC234';

describe('secure loopback transfer', () => {
  it('moves multiple files byte for byte, empty file included', async () => {
    const [senderSide, receiverSide] = channelPair();
    const big = pattern(200_000, 7);
    const small = pattern(123, 3);
    const files = [
      makeFile('big.bin', big),
      makeFile('empty.txt', new Uint8Array(0)),
      makeFile('small.bin', small),
    ];
    const [received] = await Promise.all([
      receiveFiles(receiverSide, { secure: { secret: SECRET, code: CODE } }),
      sendFiles(senderSide, files, { secure: { secret: SECRET, code: CODE } }),
    ]);
    expect(received.map((f) => f.entry.name)).toEqual(['big.bin', 'empty.txt', 'small.bin']);
    expect(new Uint8Array(await received[0].blob!.arrayBuffer())).toEqual(big);
    expect(received[1].blob!.size).toBe(0);
    expect(new Uint8Array(await received[2].blob!.arrayBuffer())).toEqual(small);
  });

  it('keeps file names off the wire in clear', async () => {
    const [senderSide, receiverSide] = channelPair();
    const files = [makeFile('secret-name-movie.mkv', pattern(70_000, 5))];
    await Promise.all([
      receiveFiles(receiverSide, { secure: { secret: SECRET, code: CODE } }),
      sendFiles(senderSide, files, { secure: { secret: SECRET, code: CODE } }),
    ]);
    for (const frame of [...senderSide.wire, ...receiverSide.wire]) {
      if (typeof frame === 'string') {
        expect(frame).not.toContain('secret-name-movie');
        expect(frame).not.toContain('manifest');
      } else {
        const text = new TextDecoder('latin1').decode(frame);
        expect(text).not.toContain('secret-name-movie');
      }
    }
    // First frames on each side stand as hello/proof, nothing else.
    const firstSender = JSON.parse(senderSide.wire[0] as string) as { type: string };
    expect(firstSender.type).toBe('hello');
  });

  it('refuses a wrong-secret receiver before any manifest moves', async () => {
    const [senderSide, receiverSide] = channelPair();
    const files = [makeFile('movie.mkv', pattern(1000, 9))];
    const senderPromise = sendFiles(senderSide, files, {
      secure: { secret: SECRET, code: CODE },
    });
    const receiverPromise = receiveFiles(receiverSide, {
      secure: { secret: WRONG, code: CODE },
    });
    void senderPromise.catch(() => undefined);
    void receiverPromise.catch(() => undefined);
    await expect(senderPromise).rejects.toThrow(/proof failed|peer error/);
    await expect(receiverPromise).rejects.toThrow(/proof failed|peer error/);
    // The sender sent hello, proof, and at most a clear error. No
    // sealed frame, no manifest, no name ever stood on the wire.
    for (const frame of senderSide.wire) {
      expect(typeof frame).toBe('string');
      expect(frame as string).not.toContain('movie.mkv');
      const type = (JSON.parse(frame as string) as { type: string }).type;
      expect(['hello', 'proof', 'error']).toContain(type);
    }
  });

  it('aborts the receiver on a tampered chunk in flight', async () => {
    const [senderSide, receiverSide] = channelPair();
    let chunksSeen = 0;
    senderSide.tamper = (data) => {
      if (data instanceof ArrayBuffer && new Uint8Array(data)[0] === 2) {
        chunksSeen += 1;
        if (chunksSeen === 2) {
          const copy = new Uint8Array(data.slice(0));
          copy[copy.byteLength - 1] ^= 0xff;
          return copy.buffer;
        }
      }
      return data;
    };
    const files = [makeFile('big.bin', pattern(200_000, 11))];
    const senderPromise = sendFiles(senderSide, files, {
      secure: { secret: SECRET, code: CODE },
      completeTimeoutMs: 5_000,
    });
    const receiverPromise = receiveFiles(receiverSide, {
      secure: { secret: SECRET, code: CODE },
    });
    void senderPromise.catch(() => undefined);
    void receiverPromise.catch(() => undefined);
    await expect(receiverPromise).rejects.toThrow(/authentication/);
    await expect(senderPromise).rejects.toThrow(/receiver error|authentication/);
  });
});
