/**
 * Chunked send (S2), resume and ack window (S5). Manifest first,
 * then each file's chunks in order, then done. Backpressure stands
 * on bufferedAmount: pause over the high-water mark, resume at the
 * low-water mark. The sender never queues a whole file into the
 * channel buffer, and reads slices one chunk at a time, so sender
 * memory stands flat at any file size.
 *
 * With `resume: true` on a secure session, the receiver's sealed
 * have-ranges arrive after proof and before the manifest; only
 * missing chunks move. Receiver ack frames bound unacked payload
 * to the ack window, so a slow receiver disk slows the sender.
 */

import {
  ACK_WINDOW_BYTES,
  CHUNK_BYTES,
  HIGH_WATER_BYTES,
  LOW_WATER_BYTES,
  MAX_MANIFEST_BYTES,
  buildManifest,
  encodeChunk,
  type AckFrame,
  type RestartFrame,
  type ResumeFrame,
  type TransferChannel,
} from './protocol';
import { ChunkRanges } from './ranges';
import { createStatsEmitter, type TransferStats } from './stats';
import { Sha256 } from '../crypto/sha256';
import { FrameKind, SecureSession, type SecureOptions } from '../crypto/session';

/** A file the sender can read in slices. A Blob adapts through blobSource. */
export interface SendableFile {
  name: string;
  size: number;
  mime: string;
  slice: (start: number, end: number) => Promise<Uint8Array>;
}

export function blobSource(blob: Blob, name?: string): SendableFile {
  return {
    name: name ?? (blob instanceof File ? blob.name : 'file'),
    size: blob.size,
    mime: blob.type || 'application/octet-stream',
    slice: async (start, end) =>
      new Uint8Array(await blob.slice(start, end).arrayBuffer()),
  };
}

export interface SendProgress {
  fileId: number;
  fileName: string;
  /** Bytes handed to the channel for this file, this session. */
  fileSent: number;
  /** Bytes of this file the receiver already held at resume. */
  fileHeldBytes: number;
  fileSize: number;
  /** Bytes handed to the channel across the session. */
  totalSent: number;
  totalSize: number;
  /** Bytes the receiver already held when the session resumed. */
  resumedBytes: number;
}

export interface ResumeInfo {
  /** Bytes already on the receiver disk across all files. */
  haveBytes: number;
  totalBytes: number;
  /** True when any byte stood held; the resumed marker. */
  resumed: boolean;
}

export interface SendOptions {
  onProgress?: (progress: SendProgress) => void;
  /** Stats about four times a second plus on completion. */
  onStats?: (stats: TransferStats) => void;
  /** Wait for receiver complete frame. Default 180 s, large-file hash time. */
  completeTimeoutMs?: number;
  highWaterBytes?: number;
  lowWaterBytes?: number;
  /**
   * Secure session (S3): mutual proof before the manifest, every
   * frame AES-GCM sealed, per-file SHA-256 in the done frame.
   * Without it, S2 clear frames stand.
   */
  secure?: SecureOptions;
  /**
   * Resume (S5, secure sessions only): wait for the receiver's
   * have-ranges after proof, send only missing chunks, honor the
   * ack window, resend hash-failed resumed files once. The
   * receiver must stand with resume on too.
   */
  resume?: boolean;
  /** Fires once have-ranges stand matched, resumed or not. */
  onResume?: (info: ResumeInfo) => void;
  /** The receiver discarded a hash-failed partial; resending clean. */
  onRestart?: (fileNames: string[]) => void;
  /** Cumulative bytes the receiver acks holding, this session. */
  onAck?: (ackedBytes: number) => void;
  /** Pause while unacked payload stands over this. Default 32 MiB. */
  ackWindowBytes?: number;
  /** Wait for the resume frame after proof. Default 15 s. */
  resumeTimeoutMs?: number;
}

type Inbound =
  | { kind: 'resume'; frame: ResumeFrame }
  | { kind: 'ack'; frame: AckFrame }
  | { kind: 'restart'; frame: RestartFrame }
  | { kind: 'complete' }
  | { kind: 'error'; message: string };

/**
 * One inbound listener for the whole send: resume, ack, restart,
 * complete, and error frames dispatch to waiters. Frames buffered
 * by the proof handshake replay first, in order.
 */
class InboundHub {
  private waiters = new Set<(frame: Inbound) => boolean>();
  private queue: Promise<void> = Promise.resolve();
  failure: Error | null = null;

  constructor(
    private channel: TransferChannel,
    private session: SecureSession | null,
    buffered: Array<string | ArrayBuffer>,
  ) {
    channel.addEventListener('message', this.onMessage as never);
    channel.addEventListener('close', this.onClose as never);
    for (const data of buffered) this.enqueue(data);
  }

  private onMessage = (event: MessageEvent): void => {
    this.enqueue(event.data);
  };

  private onClose = (): void => {
    this.deliver({ kind: 'error', message: 'channel closed' });
  };

  private enqueue(data: unknown): void {
    this.queue = this.queue.then(() => this.dispatch(data));
  }

  private deliver(frame: Inbound): void {
    if (frame.kind === 'error' && !this.failure) {
      this.failure = new Error(frame.message);
    }
    for (const waiter of [...this.waiters]) {
      if (waiter(frame)) this.waiters.delete(waiter);
    }
  }

  private async dispatch(data: unknown): Promise<void> {
    if (data instanceof ArrayBuffer) {
      if (!this.session) return;
      let opened;
      try {
        opened = await this.session.open(data);
      } catch (error) {
        this.deliver({
          kind: 'error',
          message: error instanceof Error ? error.message : 'sealed frame rejected',
        });
        return;
      }
      if (opened.kind === FrameKind.Complete) {
        this.deliver({ kind: 'complete' });
      } else if (opened.kind === FrameKind.Resume) {
        this.deliver({ kind: 'resume', frame: this.session.parseJson(opened) as ResumeFrame });
      } else if (opened.kind === FrameKind.Ack) {
        this.deliver({ kind: 'ack', frame: this.session.parseJson(opened) as AckFrame });
      } else if (opened.kind === FrameKind.Restart) {
        this.deliver({
          kind: 'restart',
          frame: this.session.parseJson(opened) as RestartFrame,
        });
      } else if (opened.kind === FrameKind.Error) {
        const body = this.session.parseJson(opened) as { message?: unknown };
        this.deliver({ kind: 'error', message: `receiver error: ${String(body.message)}` });
      }
      return;
    }
    if (typeof data !== 'string') return;
    let frame: { type?: unknown; message?: unknown };
    try {
      frame = JSON.parse(data) as typeof frame;
    } catch {
      return;
    }
    if (frame.type === 'complete') this.deliver({ kind: 'complete' });
    else if (frame.type === 'error') {
      this.deliver({ kind: 'error', message: `receiver error: ${String(frame.message)}` });
    }
  }

  /** Resolve with the first frame the predicate accepts. */
  waitFor(
    predicate: (frame: Inbound) => boolean,
    timeoutMs: number,
    timeoutMessage: string,
  ): Promise<Inbound> {
    if (this.failure) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters.delete(waiter);
        reject(new Error(timeoutMessage));
      }, timeoutMs);
      const waiter = (frame: Inbound): boolean => {
        if (frame.kind === 'error') {
          clearTimeout(timer);
          reject(new Error(frame.message));
          return true;
        }
        if (!predicate(frame)) return false;
        clearTimeout(timer);
        resolve(frame);
        return true;
      };
      this.waiters.add(waiter);
    });
  }

  /** Subscribe to every frame. Returns the unsubscribe. */
  subscribe(handler: (frame: Inbound) => void): () => void {
    const waiter = (frame: Inbound): boolean => {
      handler(frame);
      return false;
    };
    this.waiters.add(waiter);
    return () => this.waiters.delete(waiter);
  }

  dispose(): void {
    this.channel.removeEventListener('message', this.onMessage as never);
    this.channel.removeEventListener('close', this.onClose as never);
    this.waiters.clear();
  }
}

function waitForDrain(
  channel: TransferChannel,
  lowWaterBytes: number,
): Promise<void> {
  if (channel.bufferedAmount <= lowWaterBytes) return Promise.resolve();
  channel.bufferedAmountLowThreshold = lowWaterBytes;
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearInterval(poll);
      channel.removeEventListener('bufferedamountlow', onLow as never);
      channel.removeEventListener('close', onClose as never);
    };
    const onLow = () => {
      cleanup();
      resolve();
    };
    const onClose = () => {
      cleanup();
      reject(new Error('channel closed while sending'));
    };
    // Poll as fallback: some browsers fire bufferedamountlow late, and
    // the fake channel in tests may not fire it at all.
    const poll = setInterval(() => {
      if (channel.readyState !== 'open') onClose();
      else if (channel.bufferedAmount <= lowWaterBytes) onLow();
    }, 10);
    channel.addEventListener('bufferedamountlow', onLow as never);
    channel.addEventListener('close', onClose as never);
  });
}

/**
 * Send every file over an open channel. Resolves once the receiver
 * confirms completion, so closing the peer after cannot tear down
 * bytes still in flight. Rejects if the channel closes mid-send, a
 * slice read comes back short, the receiver reports an error, or the
 * complete frame never lands.
 */
export async function sendFiles(
  channel: TransferChannel,
  files: SendableFile[],
  options: SendOptions = {},
): Promise<void> {
  if (channel.readyState !== 'open') {
    throw new Error(`channel not open: ${channel.readyState}`);
  }
  if (options.resume && !options.secure) {
    throw new Error('resume needs a secure session');
  }
  const chunkBytes = CHUNK_BYTES;
  const highWater = options.highWaterBytes ?? HIGH_WATER_BYTES;
  const lowWater = options.lowWaterBytes ?? LOW_WATER_BYTES;
  const ackWindow = options.ackWindowBytes ?? ACK_WINDOW_BYTES;
  const manifest = buildManifest(files);
  const manifestText = JSON.stringify(manifest);
  if (new TextEncoder().encode(manifestText).length > MAX_MANIFEST_BYTES) {
    throw new Error('manifest frame too large; zip the files');
  }
  const totalSize = files.reduce((sum, file) => sum + file.size, 0);
  let totalSent = 0;
  let resumedBytes = 0;
  const stats = options.onStats
    ? createStatsEmitter(totalSize, options.onStats)
    : null;
  // Bytes the receiver holds or stands on the wire: resumed bytes
  // plus handed-to-channel minus still queued. The honest count.
  const reportStats = () =>
    stats?.update(
      Math.min(
        totalSize,
        resumedBytes + Math.max(0, totalSent - channel.bufferedAmount),
      ),
    );

  let session: SecureSession | null = null;
  let buffered: Array<string | ArrayBuffer> = [];
  if (options.secure) {
    // Proof before names: no manifest leaves until the receiver
    // proves it holds the secret.
    ({ session, buffered } = await SecureSession.handshake(
      channel,
      'sender',
      options.secure,
    ));
  }
  const hub = new InboundHub(channel, session, buffered);

  // Ack accounting: cumulative receiver-held bytes per file, minus
  // what stood held at resume, gives acked payload this session.
  const ackedByFile = new Map<number, number>();
  const haveByFile = new Map<number, ChunkRanges>();
  let ackWaiters: Array<() => void> = [];
  const ackedThisSession = () => {
    let sum = 0;
    for (const [id, bytes] of ackedByFile) {
      const entry = manifest.files[id];
      const have = haveByFile.get(id)?.bytesHeld(entry.size, chunkBytes) ?? 0;
      sum += Math.max(0, bytes - have);
    }
    return sum;
  };
  hub.subscribe((frame) => {
    if (frame.kind !== 'ack') return;
    let changed = false;
    for (const ack of frame.frame.files ?? []) {
      if (!Number.isSafeInteger(ack.id) || !Number.isSafeInteger(ack.bytes)) continue;
      const prior = ackedByFile.get(ack.id) ?? 0;
      if (ack.bytes > prior) {
        ackedByFile.set(ack.id, ack.bytes);
        changed = true;
      }
    }
    if (changed) {
      options.onAck?.(ackedThisSession());
      const waiters = ackWaiters;
      ackWaiters = [];
      for (const wake of waiters) wake();
    }
  });

  const waitForAckWindow = async (): Promise<void> => {
    if (!options.resume) return;
    while (totalSent - ackedThisSession() > ackWindow) {
      if (hub.failure) throw hub.failure;
      if (channel.readyState !== 'open') {
        throw new Error('channel closed while sending');
      }
      await Promise.race([
        new Promise<void>((resolve) => ackWaiters.push(resolve)),
        new Promise<void>((resolve) => setTimeout(resolve, 250)),
      ]);
    }
  };

  try {
    if (options.resume && session) {
      const inbound = await hub.waitFor(
        (frame) => frame.kind === 'resume',
        options.resumeTimeoutMs ?? 15_000,
        'receiver resume frame timed out',
      );
      const resumeFrame = (inbound as { frame: ResumeFrame }).frame;
      for (const entry of manifest.files) {
        const claimed = (resumeFrame.files ?? []).find(
          (file) => file.name === entry.name && file.size === entry.size,
        );
        if (!claimed) continue;
        const ranges = ChunkRanges.parse(claimed.ranges, entry.chunks);
        if (!ranges) continue; // Junk ranges: send the file whole.
        haveByFile.set(entry.id, ranges);
        resumedBytes += ranges.bytesHeld(entry.size, chunkBytes);
        ackedByFile.set(entry.id, ranges.bytesHeld(entry.size, chunkBytes));
      }
      options.onResume?.({
        haveBytes: resumedBytes,
        totalBytes: totalSize,
        resumed: resumedBytes > 0,
      });
      reportStats();
    }

    if (session) {
      channel.send(await session.sealJson(FrameKind.Manifest, manifest));
    } else {
      channel.send(manifestText);
    }

    const hashes = new Map<number, string>();
    const restarted = new Set<number>();

    const sendFile = async (
      entry: (typeof manifest.files)[number],
      onlyMissing: boolean,
    ): Promise<void> => {
      const file = files[entry.id];
      const hasher = session ? new Sha256() : null;
      const have = onlyMissing ? haveByFile.get(entry.id) : undefined;
      let fileSent = 0;
      for (let index = 0; index < entry.chunks; index++) {
        if (hub.failure) throw hub.failure;
        const start = index * chunkBytes;
        const end = Math.min(start + chunkBytes, file.size);
        // Hash every slice, held or not: the done hash covers the
        // whole file. Only missing chunks move on the wire.
        const payload = await file.slice(start, end);
        if (payload.byteLength !== end - start) {
          throw new Error(
            `short read on ${file.name}: wanted ${end - start} bytes, got ${payload.byteLength}`,
          );
        }
        hasher?.update(payload);
        if (have?.has(index)) continue;
        if (channel.bufferedAmount > highWater) {
          await waitForDrain(channel, lowWater);
        }
        await waitForAckWindow();
        if (channel.readyState !== 'open') {
          throw new Error('channel closed while sending');
        }
        if (session) {
          channel.send(
            await session.seal(FrameKind.Chunk, payload, { fileId: entry.id, index }),
          );
        } else {
          channel.send(encodeChunk(entry.id, index, payload));
        }
        fileSent += payload.byteLength;
        totalSent += payload.byteLength;
        reportStats();
        options.onProgress?.({
          fileId: entry.id,
          fileName: entry.name,
          fileSent,
          fileHeldBytes: have?.bytesHeld(entry.size, chunkBytes) ?? 0,
          fileSize: entry.size,
          totalSent,
          totalSize,
          resumedBytes,
        });
      }
      if (hasher) hashes.set(entry.id, hasher.digestHex());
      // Final word per file, held-whole and zero-byte included, so
      // a per-file list settles every row.
      options.onProgress?.({
        fileId: entry.id,
        fileName: entry.name,
        fileSent,
        fileHeldBytes: have?.bytesHeld(entry.size, chunkBytes) ?? 0,
        fileSize: entry.size,
        totalSent,
        totalSize,
        resumedBytes,
      });
    };

    const sendDone = async (): Promise<void> => {
      if (session) {
        channel.send(
          await session.sealJson(FrameKind.Done, {
            type: 'done',
            hashes: [...hashes.entries()].map(([id, sha256]) => ({ id, sha256 })),
          }),
        );
      } else {
        channel.send(JSON.stringify({ type: 'done' }));
      }
    };

    for (const entry of manifest.files) {
      await sendFile(entry, true);
    }
    await sendDone();

    // Complete, or a restart ask for hash-failed resumed files.
    for (;;) {
      const inbound = await hub.waitFor(
        (frame) => frame.kind === 'complete' || frame.kind === 'restart',
        options.completeTimeoutMs ?? 180_000,
        'receiver complete frame timed out',
      );
      if (inbound.kind === 'complete') break;
      const ids = (inbound as { frame: RestartFrame }).frame.ids ?? [];
      const fresh = ids.filter((id) => manifest.files[id] && !restarted.has(id));
      if (fresh.length === 0) {
        throw new Error('receiver asked a repeat restart; giving up');
      }
      options.onRestart?.(fresh.map((id) => manifest.files[id].name));
      for (const id of fresh) {
        restarted.add(id);
        // The partial stands discarded receiver-side; ack and have
        // accounting for this file resets before the resend.
        const entry = manifest.files[id];
        resumedBytes -= haveByFile.get(id)?.bytesHeld(entry.size, chunkBytes) ?? 0;
        haveByFile.delete(id);
        ackedByFile.set(id, 0);
        await sendFile(entry, false);
      }
      await sendDone();
    }
    stats?.finish(totalSize);
  } catch (error) {
    stats?.stop();
    throw error;
  } finally {
    hub.dispose();
  }
}
