import { describe, expect, it } from 'vitest';
import type { TransferChannel } from '../src/p2p/transfer/protocol';
import { receiveFiles } from '../src/p2p/transfer/receiver';
import { blobSource, sendFiles, type SendableFile } from '../src/p2p/transfer/sender';
import { memorySinkFactory } from '../src/p2p/transfer/sink';
import { memoryResumeStore } from '../src/p2p/transfer/resume-store';

const SECRET = new Uint8Array(16).fill(7);
const CODE = 'RSM123';

/** Fake channel pair, same shape as the S2 transfer tests. */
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
    if (this.readyState !== 'open') throw new Error('send on closed fake channel');
    const peer = this.peer;
    queueMicrotask(() => {
      if (peer.readyState === 'open') peer.emit('message', { data });
    });
  }

  close(): void {
    if (this.readyState !== 'open') return;
    this.readyState = 'closed';
    this.emit('close', {});
    this.peer.readyState = 'closed';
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

function pattern(size: number, seed: number): Uint8Array {
  const out = new Uint8Array(size);
  for (let i = 0; i < size; i++) out[i] = (i * 31 + seed) % 251;
  return out;
}

function makeFile(name: string, bytes: Uint8Array): SendableFile {
  return blobSource(new Blob([bytes as BlobPart], { type: 'application/octet-stream' }), name);
}

const secure = { secret: SECRET, code: CODE };

describe('resume negotiation', () => {
  it('disconnect mid-transfer, resume sends only missing chunks', async () => {
    const data = pattern(64 * 1024 * 20, 5); // 20 chunks
    const store = memoryResumeStore();
    const sinkFactory = memorySinkFactory();

    // Session 1: kill the channel once half the bytes stand held.
    const [s1, r1] = channelPair();
    let killed = false;
    const receiving1 = receiveFiles(r1, {
      secure,
      resume: true,
      resumeStore: store,
      sinkFactory,
      ackEveryBytes: 64 * 1024,
      onProgress: (p) => {
        if (!killed && p.totalReceived >= data.length / 2) {
          killed = true;
          r1.close();
        }
      },
    });
    const sending1 = sendFiles(s1, [makeFile('film.mkv', data)], {
      secure,
      resume: true,
    });
    const receiving1Settled = expect(receiving1).rejects.toThrow(/closed/);
    const sending1Settled = expect(sending1).rejects.toThrow();
    await receiving1Settled;
    await sending1Settled;

    const record = await store.load(CODE);
    expect(record).not.toBeNull();
    const heldChunks = record!.files[0].ranges.reduce((n, [a, b]) => n + (b - a), 0);
    expect(heldChunks).toBeGreaterThanOrEqual(10);
    expect(heldChunks).toBeLessThan(20);

    // Session 2: same code and secret. Only missing chunks move.
    const [s2, r2] = channelPair();
    let sentSecond = 0;
    let resumeInfo: { haveBytes: number; resumed: boolean } | null = null;
    const receiving2 = receiveFiles(r2, {
      secure,
      resume: true,
      resumeStore: store,
      sinkFactory,
      ackEveryBytes: 64 * 1024,
    });
    await sendFiles(s2, [makeFile('film.mkv', data)], {
      secure,
      resume: true,
      onProgress: (p) => {
        sentSecond = p.totalSent;
      },
      onResume: (info) => {
        resumeInfo = info;
      },
    });
    const received = await receiving2;
    expect(resumeInfo!.resumed).toBe(true);
    expect(resumeInfo!.haveBytes).toBe(heldChunks * 64 * 1024);
    expect(sentSecond).toBe(data.length - heldChunks * 64 * 1024);
    expect(sentSecond).toBeLessThan(data.length);
    expect(received[0].resumedBytes).toBe(heldChunks * 64 * 1024);
    expect(new Uint8Array(await received[0].blob!.arrayBuffer())).toEqual(data);
    // Record cleared on completion.
    expect(await store.load(CODE)).toBeNull();
  });

  it('acks flow and the ack window pauses the sender', async () => {
    const data = pattern(64 * 1024 * 12, 9);
    const [s, r] = channelPair();
    const acks: number[] = [];
    let maxUnacked = 0;
    let sent = 0;
    const receiving = receiveFiles(r, {
      secure,
      resume: true,
      resumeStore: memoryResumeStore(),
      sinkFactory: memorySinkFactory(),
      ackEveryBytes: 64 * 1024,
    });
    await sendFiles(s, [makeFile('film.mkv', data)], {
      secure,
      resume: true,
      ackWindowBytes: 64 * 1024 * 3,
      onProgress: (p) => {
        sent = p.totalSent;
        maxUnacked = Math.max(maxUnacked, sent - (acks.at(-1) ?? 0));
      },
      onAck: (acked) => acks.push(acked),
    });
    const received = await receiving;
    expect(new Uint8Array(await received[0].blob!.arrayBuffer())).toEqual(data);
    expect(acks.length).toBeGreaterThan(3);
    expect(acks.at(-1)).toBe(data.length);
    // Window 3 chunks plus one in flight when the check runs.
    expect(maxUnacked).toBeLessThanOrEqual(64 * 1024 * 4);
  });

  it('junk ranges in the record stand ignored, file sends whole', async () => {
    const data = pattern(64 * 1024 * 4, 3);
    const store = memoryResumeStore();
    await store.save({
      code: CODE,
      updatedAt: 1,
      files: [
        {
          name: 'film.mkv',
          size: data.length,
          mime: 'application/octet-stream',
          ranges: [[0, 999]],
          sinkKind: 'memory',
        },
      ],
    });
    const [s, r] = channelPair();
    let sent = 0;
    const receiving = receiveFiles(r, {
      secure,
      resume: true,
      resumeStore: store,
      sinkFactory: memorySinkFactory(),
    });
    await sendFiles(s, [makeFile('film.mkv', data)], {
      secure,
      resume: true,
      onProgress: (p) => {
        sent = p.totalSent;
      },
    });
    const received = await receiving;
    expect(sent).toBe(data.length);
    expect(new Uint8Array(await received[0].blob!.arrayBuffer())).toEqual(data);
  });

  it('hash-failed resumed file restarts clean in the same session', async () => {
    const data = pattern(64 * 1024 * 10, 13);
    const store = memoryResumeStore();
    const sinkFactory = memorySinkFactory();

    // Session 1: hold half, then corrupt one held byte in the sink
    // by writing over it through a second open of the same sink.
    const [s1, r1] = channelPair();
    let killed = false;
    const receiving1 = receiveFiles(r1, {
      secure,
      resume: true,
      resumeStore: store,
      sinkFactory,
      ackEveryBytes: 64 * 1024,
      onProgress: (p) => {
        if (!killed && p.totalReceived >= data.length / 2) {
          killed = true;
          r1.close();
        }
      },
    });
    const sending1 = sendFiles(s1, [makeFile('film.mkv', data)], {
      secure,
      resume: true,
    });
    const receiving1Settled = expect(receiving1).rejects.toThrow(/closed/);
    const sending1Settled = expect(sending1).rejects.toThrow();
    await receiving1Settled;
    await sending1Settled;

    const record = await store.load(CODE);
    const { sink } = await sinkFactory.open(
      { id: 0, name: 'film.mkv', size: data.length, mime: '', chunks: 10 },
      { existing: true, ref: record!.files[0].ref },
    );
    await sink.write(0, new Uint8Array([255, 255, 255]));
    await sink.suspend();

    // Session 2: resume completes the ranges, hash fails on the
    // corrupted partial, restart resends whole, hash then stands.
    const [s2, r2] = channelPair();
    let sentSecond = 0;
    const receiving2 = receiveFiles(r2, {
      secure,
      resume: true,
      resumeStore: store,
      sinkFactory,
      ackEveryBytes: 64 * 1024,
    });
    await sendFiles(s2, [makeFile('film.mkv', data)], {
      secure,
      resume: true,
      onProgress: (p) => {
        sentSecond = p.totalSent;
      },
    });
    const received = await receiving2;
    // Missing half plus the whole file again after restart.
    expect(sentSecond).toBeGreaterThan(data.length);
    expect(new Uint8Array(await received[0].blob!.arrayBuffer())).toEqual(data);
    expect(await store.load(CODE)).toBeNull();
  });

  it('relay channel closes when the peer leaves the room', async () => {
    const { signalingRelayLink, RelayTransport } = await import(
      '../src/p2p/relay/transport'
    );
    const relay = signalingRelayLink();
    relay.attach({ sendBinary: () => undefined, sendRelayCredit: () => undefined });
    const transport = new RelayTransport('sender', relay.link);
    let closed = false;
    transport.addEventListener('close', (() => {
      closed = true;
    }) as never);
    relay.handlers.onPresence('peer-joined');
    expect(closed).toBe(false);
    relay.handlers.onPresence('peer-left');
    expect(closed).toBe(true);
    expect(transport.readyState).toBe('closed');
  });

  it('resume without a secure session refuses', async () => {
    const [s, r] = channelPair();
    await expect(sendFiles(s, [], { resume: true })).rejects.toThrow(/secure/);
    await expect(receiveFiles(r, { resume: true })).rejects.toThrow(/secure/);
  });
});
