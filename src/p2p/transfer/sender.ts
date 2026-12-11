/**
 * Chunked send (S2). Manifest first, then each file's chunks in order,
 * then done. Backpressure stands on bufferedAmount: pause over the
 * high-water mark, resume at the low-water mark. The sender never
 * queues a whole file into the channel buffer.
 */

import {
  CHUNK_BYTES,
  HIGH_WATER_BYTES,
  LOW_WATER_BYTES,
  MAX_MANIFEST_BYTES,
  buildManifest,
  encodeChunk,
  type TransferChannel,
} from './protocol';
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
  /** Bytes handed to the channel for this file. */
  fileSent: number;
  fileSize: number;
  /** Bytes handed to the channel across the session. */
  totalSent: number;
  totalSize: number;
}

export interface SendOptions {
  onProgress?: (progress: SendProgress) => void;
  /** Stats about four times a second plus on completion. */
  onStats?: (stats: TransferStats) => void;
  /** Wait for the receiver complete frame. Default 30 s. */
  completeTimeoutMs?: number;
  highWaterBytes?: number;
  lowWaterBytes?: number;
  /**
   * Secure session (S3): mutual proof before the manifest, every
   * frame AES-GCM sealed, per-file SHA-256 in the done frame.
   * Without it, S2 clear frames stand.
   */
  secure?: SecureOptions;
}

interface CompleteWait {
  promise: Promise<void>;
  /** Start the timeout clock. Call once the done frame stands sent,
   * so a long transfer never trips it mid-send. */
  arm: () => void;
}

function waitForComplete(
  channel: TransferChannel,
  timeoutMs: number,
  session: SecureSession | null = null,
): CompleteWait {
  let armTimer: () => void = () => undefined;
  const promise = new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      channel.removeEventListener('message', onMessage as never);
      channel.removeEventListener('close', onClose as never);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.data instanceof ArrayBuffer) {
        if (!session) return;
        void session
          .open(event.data)
          .then((frame) => {
            if (frame.kind === FrameKind.Complete) {
              cleanup();
              resolve();
            } else if (frame.kind === FrameKind.Error) {
              const body = session.parseJson(frame) as { message?: unknown };
              cleanup();
              reject(new Error(`receiver error: ${String(body.message)}`));
            }
          })
          .catch((error: Error) => {
            cleanup();
            reject(error);
          });
        return;
      }
      if (typeof event.data !== 'string') return;
      let frame: { type?: unknown; message?: unknown };
      try {
        frame = JSON.parse(event.data) as typeof frame;
      } catch {
        return;
      }
      if (frame.type === 'complete') {
        cleanup();
        resolve();
      } else if (frame.type === 'error') {
        cleanup();
        reject(new Error(`receiver error: ${String(frame.message)}`));
      }
    };
    const onClose = () => {
      cleanup();
      reject(new Error('channel closed before receiver completed'));
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    armTimer = () => {
      timer = setTimeout(() => {
        cleanup();
        reject(new Error('receiver complete frame timed out'));
      }, timeoutMs);
    };
    channel.addEventListener('message', onMessage as never);
    channel.addEventListener('close', onClose as never);
  });
  return { promise, arm: () => armTimer() };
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
  const chunkBytes = CHUNK_BYTES;
  const highWater = options.highWaterBytes ?? HIGH_WATER_BYTES;
  const lowWater = options.lowWaterBytes ?? LOW_WATER_BYTES;
  const manifest = buildManifest(files);
  const manifestText = JSON.stringify(manifest);
  if (new TextEncoder().encode(manifestText).length > MAX_MANIFEST_BYTES) {
    throw new Error('manifest frame too large; zip the files');
  }
  const totalSize = files.reduce((sum, file) => sum + file.size, 0);
  let totalSent = 0;
  const stats = options.onStats
    ? createStatsEmitter(totalSize, options.onStats)
    : null;
  // Bytes handed to the channel minus bytes still queued in it: the
  // honest "on the wire" count for speed.
  const reportStats = () =>
    stats?.update(Math.max(0, totalSent - channel.bufferedAmount));

  let session: SecureSession | null = null;
  if (options.secure) {
    // Proof before names: no manifest leaves until the receiver
    // proves it holds the secret.
    ({ session } = await SecureSession.handshake(channel, 'sender', options.secure));
  }
  // Listen for complete/error from the start: a receiver abort
  // mid-send must not fall on the floor while chunks still flow.
  const completeWait = waitForComplete(
    channel,
    options.completeTimeoutMs ?? 30_000,
    session,
  );
  let receiverFailure: Error | null = null;
  void completeWait.promise.catch((error: Error) => {
    receiverFailure = error;
  });
  if (session) {
    channel.send(await session.sealJson(FrameKind.Manifest, manifest));
  } else {
    channel.send(manifestText);
  }

  const hashes: Array<{ id: number; sha256: string }> = [];
  try {
  for (const entry of manifest.files) {
    const file = files[entry.id];
    const hasher = session ? new Sha256() : null;
    let fileSent = 0;
    for (let index = 0; index < entry.chunks; index++) {
      if (receiverFailure) throw receiverFailure;
      if (channel.bufferedAmount > highWater) {
        await waitForDrain(channel, lowWater);
      }
      if (channel.readyState !== 'open') {
        throw new Error('channel closed while sending');
      }
      const start = index * chunkBytes;
      const end = Math.min(start + chunkBytes, file.size);
      const payload = await file.slice(start, end);
      if (payload.byteLength !== end - start) {
        throw new Error(
          `short read on ${file.name}: wanted ${end - start} bytes, got ${payload.byteLength}`,
        );
      }
      hasher?.update(payload);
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
        fileSize: entry.size,
        totalSent,
        totalSize,
      });
    }
    if (hasher) hashes.push({ id: entry.id, sha256: hasher.digestHex() });
    if (entry.chunks === 0) {
      options.onProgress?.({
        fileId: entry.id,
        fileName: entry.name,
        fileSent: 0,
        fileSize: 0,
        totalSent,
        totalSize,
      });
    }
  }

  if (session) {
    channel.send(await session.sealJson(FrameKind.Done, { type: 'done', hashes }));
  } else {
    channel.send(JSON.stringify({ type: 'done' }));
  }
  completeWait.arm();
  await completeWait.promise;
  stats?.finish(totalSize);
  } catch (error) {
    stats?.stop();
    throw error;
  }
}
