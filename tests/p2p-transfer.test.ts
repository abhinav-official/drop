import { describe, expect, it } from 'vitest';
import type { TransferChannel } from '../src/p2p/transfer/protocol';
import { receiveFiles } from '../src/p2p/transfer/receiver';
import { blobSource, sendFiles, type SendableFile } from '../src/p2p/transfer/sender';

/**
 * A fake channel end. send() delivers to the paired end on a microtask,
 * in order, like a real ordered data channel. bufferedAmount grows on
 * send and drains on a timer when drainPerTick stands above zero.
 */
class FakeChannel implements TransferChannel {
  readyState = 'open';
  bufferedAmount = 0;
  bufferedAmountLowThreshold = 0;
  peer!: FakeChannel;
  sentFrames = 0;
  drainPerTick = Number.POSITIVE_INFINITY;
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
    if (this.readyState !== 'open') throw new Error('send on closed fake channel');
    this.sentFrames += 1;
    const bytes = typeof data === 'string' ? data.length : data.byteLength;
    this.bufferedAmount += bytes;
    if (this.drainPerTick === Number.POSITIVE_INFINITY) {
      this.bufferedAmount = 0;
    }
    const peer = this.peer;
    queueMicrotask(() => peer.emit('message', { data }));
  }

  /** Drain the buffer over time, firing bufferedamountlow at the threshold. */
  startDrain(): void {
    const timer = setInterval(() => {
      if (this.bufferedAmount === 0) return;
      this.bufferedAmount = Math.max(0, this.bufferedAmount - this.drainPerTick);
      if (this.bufferedAmount <= this.bufferedAmountLowThreshold) {
        this.emit('bufferedamountlow', {});
      }
    }, 5);
    (timer as unknown as { unref?: () => void }).unref?.();
  }

  close(): void {
    this.readyState = 'closed';
    this.emit('close', {});
    this.peer.emit('close', {});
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

describe('loopback transfer', () => {
  it('moves multiple files byte for byte, empty file included', async () => {
    const [senderSide, receiverSide] = channelPair();
    const big = pattern(200_000, 7);
    const small = pattern(123, 3);
    const files = [makeFile('big.bin', big), makeFile('empty.txt', new Uint8Array(0)), makeFile('small.bin', small)];

    const sendProgress: number[] = [];
    const receiveProgress: number[] = [];
    const receiving = receiveFiles(receiverSide, {
      onProgress: (p) => receiveProgress.push(p.totalReceived),
    });
    await sendFiles(senderSide, files, {
      onProgress: (p) => sendProgress.push(p.totalSent),
    });
    const received = await receiving;

    expect(received.map((f) => f.entry.name)).toEqual(['big.bin', 'empty.txt', 'small.bin']);
    expect(new Uint8Array(await received[0].blob!.arrayBuffer())).toEqual(big);
    expect(received[1].blob!.size).toBe(0);
    expect(new Uint8Array(await received[2].blob!.arrayBuffer())).toEqual(small);
    const total = big.length + small.length;
    expect(sendProgress.at(-1)).toBe(total);
    expect(receiveProgress.at(-1)).toBe(total);
    expect([...sendProgress].sort((x, y) => x - y)).toEqual(sendProgress);
  });

  it('consent gate: names first, decline stops clean, accept moves bytes', async () => {
    const [senderSide, receiverSide] = channelPair();
    const data = pattern(150_000, 5);
    const seen: string[] = [];
    const receiving = receiveFiles(receiverSide, {
      confirmManifest: async (files) => {
        seen.push(...files.map((f) => `${f.name}:${f.size}`));
        return false;
      },
    });
    const sending = sendFiles(senderSide, [makeFile('shoot.zip', data)]);
    await expect(receiving).rejects.toThrow(/declined/);
    await expect(sending).rejects.toThrow();
    expect(seen).toEqual([`shoot.zip:${data.length}`]);

    const [s2, r2] = channelPair();
    const receiving2 = receiveFiles(r2, {
      confirmManifest: async () => true,
    });
    await sendFiles(s2, [makeFile('shoot.zip', data)]);
    const received = await receiving2;
    expect(new Uint8Array(await received[0].blob!.arrayBuffer())).toEqual(data);
  });

  it('pauses on backpressure until the buffer drains', async () => {
    const [senderSide, receiverSide] = channelPair();
    senderSide.drainPerTick = 30_000; // drains slower than the sender fills
    const data = pattern(400_000, 11);
    const receiving = receiveFiles(receiverSide);
    senderSide.startDrain();

    let framesWhenPaused = -1;
    const sending = sendFiles(senderSide, [makeFile('big.bin', data)], {
      highWaterBytes: 100_000,
      lowWaterBytes: 20_000,
    });
    // Give the sender a moment: it must stall well before all 7 chunks
    // plus manifest and done (9 frames) stand queued.
    await new Promise((r) => setTimeout(r, 30));
    framesWhenPaused = senderSide.sentFrames;
    expect(framesWhenPaused).toBeLessThan(9);

    await sending;
    const received = await receiving;
    expect(new Uint8Array(await received[0].blob!.arrayBuffer())).toEqual(data);
  });

  it('rejects when the channel closes mid-send', async () => {
    const [senderSide] = channelPair();
    senderSide.drainPerTick = 1; // buffer never drains in time
    const sending = sendFiles(senderSide, [makeFile('big.bin', pattern(400_000, 5))], {
      highWaterBytes: 10_000,
      lowWaterBytes: 1_000,
    });
    await new Promise((r) => setTimeout(r, 30));
    senderSide.close();
    await expect(sending).rejects.toThrow(/closed/);
  });
});

describe('receiver aborts', () => {
  async function expectAbort(frames: Array<string | ArrayBuffer>, patternText: RegExp) {
    const [senderSide, receiverSide] = channelPair();
    const receiving = receiveFiles(receiverSide);
    for (const frame of frames) senderSide.send(frame);
    await expect(receiving).rejects.toThrow(patternText);
  }

  const manifest = JSON.stringify({
    type: 'manifest',
    files: [{ id: 0, name: 'a.bin', size: 10, mime: 'x', chunks: 1 }],
  });

  it('refuses a chunk before the manifest', async () => {
    const { encodeChunk } = await import('../src/p2p/transfer/protocol');
    await expectAbort([encodeChunk(0, 0, new Uint8Array(10))], /before manifest/);
  });

  it('refuses an unknown file id', async () => {
    const { encodeChunk } = await import('../src/p2p/transfer/protocol');
    await expectAbort([manifest, encodeChunk(9, 0, new Uint8Array(10))], /unknown file id/);
  });

  it('refuses an out-of-order chunk index', async () => {
    const { encodeChunk } = await import('../src/p2p/transfer/protocol');
    await expectAbort([manifest, encodeChunk(0, 1, new Uint8Array(10))], /out-of-order/);
  });

  it('refuses bytes past the manifest size', async () => {
    const { encodeChunk } = await import('../src/p2p/transfer/protocol');
    await expectAbort([manifest, encodeChunk(0, 0, new Uint8Array(11))], /past manifest size/);
  });

  it('refuses a short file at done', async () => {
    const { encodeChunk } = await import('../src/p2p/transfer/protocol');
    await expectAbort(
      [manifest, encodeChunk(0, 0, new Uint8Array(4)), JSON.stringify({ type: 'done' })],
      /short file/,
    );
  });

  it('refuses a bad manifest', async () => {
    await expectAbort(
      [JSON.stringify({ type: 'manifest', files: [{ id: 0, name: 'a', size: 10, mime: 'x', chunks: 9 }] })],
      /bad manifest/,
    );
  });
});
