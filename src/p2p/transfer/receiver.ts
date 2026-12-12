/**
 * Chunked receive (S2), streaming sink and resume (S5). Reads the
 * manifest, writes each chunk to the sink at its file offset as it
 * lands, verifies byte counts and SHA-256 at done, and hands back
 * Files or Blobs. Receiver memory stands near the chunk size where
 * a disk sink stands; the memory sink keeps the S2 limit, stated
 * plainly in sink.ts.
 *
 * With `resume: true` on a secure session, held chunk ranges and
 * the resume record persist across disconnect and reload (where
 * the sink persists). Reconnect sends have-ranges sealed after
 * proof; only missing chunks move. Ack frames bound the sender.
 * A resumed file that fails its hash discards the partial and
 * asks a clean restart in the same session, once.
 */

import {
  ACK_EVERY_BYTES,
  CHUNK_BYTES,
  MAX_MANIFEST_BYTES,
  checkManifest,
  decodeChunk,
  sanitizeName,
  type ControlFrame,
  type ManifestFile,
  type TransferChannel,
} from './protocol';
import { ChunkRanges } from './ranges';
import {
  memorySinkFactory,
  type FileSink,
  type SinkFactory,
  type SinkKind,
} from './sink';
import {
  chooseResumeStore,
  type ResumeRecord,
  type ResumeStore,
} from './resume-store';
import { createStatsEmitter, type StatsEmitter, type TransferStats } from './stats';
import { Sha256 } from '../crypto/sha256';
import { FrameKind, SecureSession, type SecureOptions } from '../crypto/session';
import type { ResumeInfo } from './sender';

export interface ReceivedFile {
  entry: ManifestFile;
  /** File or Blob where the sink hands one back; null on custom sinks. */
  blob: Blob | null;
  sinkKind: SinkKind;
  /** Bytes that stood on disk before this session. */
  resumedBytes: number;
}

export interface ReceiveProgress {
  fileId: number;
  fileName: string;
  fileReceived: number;
  fileSize: number;
  totalReceived: number;
  totalSize: number;
  /** Bytes held before this session, across all files. */
  resumedBytes: number;
}

export interface ReceiveOptions {
  onProgress?: (progress: ReceiveProgress) => void;
  /** Stats about four times a second plus on completion. */
  onStats?: (stats: TransferStats) => void;
  /** Fires as each file completes, before the session done frame. */
  onFile?: (file: ReceivedFile) => void;
  /**
   * Fires once the manifest stands accepted, with every file in the
   * set and the bytes already held per file. The interface lists
   * the whole set from this moment, waiting rows included.
   */
  onManifest?: (
    files: Array<{ id: number; name: string; size: number; heldBytes: number }>,
  ) => void;
  /**
   * Consent gate: fires after proof and manifest check, before any
   * sink opens or chunk lands. Names reach the user only here,
   * never before proof. False declines the whole set clean.
   * Chunks queue in order behind the gate; sender backpressure
   * holds the rest.
   */
  confirmManifest?: (
    files: Array<{ id: number; name: string; size: number }>,
  ) => Promise<boolean>;
  /**
   * Secure session (S3): mutual proof before the manifest is
   * accepted, every frame AES-GCM sealed, per-file SHA-256 checked
   * at done. Without it, S2 clear frames stand.
   */
  secure?: SecureOptions;
  /**
   * Streaming sink factory (S5). Default memory: parts assemble to
   * a Blob, memory grows with file size. Pass chooseSinkFactory
   * for File System Access or OPFS disk streaming.
   */
  sinkFactory?: SinkFactory;
  /**
   * Resume (S5, secure sessions only): persist ranges and partials,
   * send have-ranges after proof, ack progress, restart hash-failed
   * resumed files. The sender must stand with resume on too.
   */
  resume?: boolean;
  /** Resume record store. Default IndexedDB where it stands. */
  resumeStore?: ResumeStore;
  /** Fires once the manifest stands matched against held ranges. */
  onResume?: (info: ResumeInfo) => void;
  /** A resumed partial failed its hash and restarted clean (S5). */
  onRestart?: (fileNames: string[]) => void;
  /** Ack every this many bytes received. Default 4 MiB. */
  ackEveryBytes?: number;
}

interface FileState {
  entry: ManifestFile;
  sink: FileSink | null;
  ref?: string;
  handle?: unknown;
  ranges: ChunkRanges;
  /** Payload bytes held, resumed plus this session. */
  received: number;
  resumedBytes: number;
  nextIndex: number;
  complete: boolean;
  restarted: boolean;
  hasher: Sha256 | null;
  /** Incremental hash stands valid only for in-order fresh chunks. */
  hashInOrder: boolean;
  blob: Blob | null;
}

const HASH_READ_BYTES = 1024 * 1024;

/**
 * Receive one session from an open channel. Resolves with every file
 * once the done frame lands and byte counts and hashes check out.
 * Rejects on a bad manifest, an unknown file id, bytes past the
 * manifest size, a short file at done, or a closed channel. On a
 * mid-transfer close with resume on, partials and the record stand
 * persisted for the next session.
 */
export function receiveFiles(
  channel: TransferChannel,
  options: ReceiveOptions = {},
): Promise<ReceivedFile[]> {
  if (options.resume && !options.secure) {
    return Promise.reject(new Error('resume needs a secure session'));
  }
  const sinkFactory = options.sinkFactory ?? memorySinkFactory();
  const store = options.resume ? (options.resumeStore ?? chooseResumeStore()) : null;
  const ackEvery = options.ackEveryBytes ?? ACK_EVERY_BYTES;

  return new Promise((resolve, reject) => {
    let files: Map<number, FileState> | null = null;
    let stats: StatsEmitter | null = null;
    let totalSize = 0;
    let totalReceived = 0;
    let resumedBytes = 0;
    let settled = false;
    let session: SecureSession | null = null;
    let queue: Promise<void> = Promise.resolve();
    let record: ResumeRecord | null = null;
    let bytesSinceAck = 0;
    let ackTimer: ReturnType<typeof setInterval> | null = null;

    const cleanup = () => {
      channel.removeEventListener('message', onMessage as never);
      channel.removeEventListener('close', onClose as never);
      if (ackTimer) clearInterval(ackTimer);
    };

    const persist = async (): Promise<void> => {
      if (!store || !options.secure || !files) return;
      record = {
        code: options.secure.code,
        updatedAt: Date.now(),
        files: [...files.values()].map((state) => ({
          name: state.entry.name,
          size: state.entry.size,
          mime: state.entry.mime,
          ranges: state.ranges.toJSON(),
          sinkKind: state.sink?.kind ?? sinkFactory.kind,
          ref: state.ref,
          handle: state.handle,
        })),
      };
      await store.save(record).catch(() => undefined);
    };

    const suspendAll = async (): Promise<void> => {
      if (!files) return;
      for (const state of files.values()) {
        await state.sink?.suspend().catch(() => undefined);
      }
    };

    // Outbound seals serialize: counter order must match wire order,
    // and the complete frame must land before resolve lets the
    // caller close the socket under it.
    let sealChain: Promise<void> = Promise.resolve();
    const sendSealed = (kind: FrameKind, value: unknown): Promise<void> => {
      if (!session) return Promise.resolve();
      const active = session;
      sealChain = sealChain.then(async () => {
        try {
          channel.send(await active.sealJson(kind, value));
        } catch {
          // Channel may already be gone; state stands persisted.
        }
      });
      return sealChain;
    };

    const sendAck = (): void => {
      if (!options.resume || !session || !files) return;
      bytesSinceAck = 0;
      sendSealed(FrameKind.Ack, {
        type: 'ack',
        files: [...files.values()].map((state) => ({
          id: state.entry.id,
          bytes: state.received,
        })),
      });
    };

    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      stats?.stop();
      cleanup();
      const errorSent = session
        ? sendSealed(FrameKind.Error, { type: 'error', message })
        : Promise.resolve();
      if (!session) {
        try {
          channel.send(JSON.stringify({ type: 'error', message }));
        } catch {
          // Channel may already be gone; the rejection still stands.
        }
      }
      // Keep partials and the record: a failed session with resume
      // on is exactly what the next session picks up. The rejection
      // lands after the state stands durable, so a caller that
      // reconnects on rejection resumes from the true ranges.
      void (async () => {
        await errorSent;
        await suspendAll();
        await persist();
        reject(new Error(message));
      })();
    };
    const onClose = () => fail('channel closed before done');

    const reportProgress = (state: FileState) => {
      options.onProgress?.({
        fileId: state.entry.id,
        fileName: state.entry.name,
        fileReceived: state.received,
        fileSize: state.entry.size,
        totalReceived,
        totalSize,
        resumedBytes,
      });
    };

    const completeFile = async (state: FileState): Promise<void> => {
      if (state.complete) return;
      state.complete = true;
      state.blob = (await state.sink?.finish()) ?? null;
      options.onFile?.({
        entry: state.entry,
        blob: state.blob,
        sinkKind: state.sink?.kind ?? sinkFactory.kind,
        resumedBytes: state.resumedBytes,
      });
    };

    /** SHA-256 over the sink bytes, read back in slices. */
    const hashFromSink = async (state: FileState): Promise<string> => {
      const hasher = new Sha256();
      for (let at = 0; at < state.entry.size; at += HASH_READ_BYTES) {
        const slice = await state.sink!.read(
          at,
          Math.min(at + HASH_READ_BYTES, state.entry.size),
        );
        hasher.update(slice);
      }
      return hasher.digestHex();
    };

    const handleManifest = async (
      frame: ControlFrame,
      byteLength: number,
    ): Promise<void> => {
      if (byteLength > MAX_MANIFEST_BYTES) return fail('manifest frame too large');
      if (files) return fail('second manifest in one session');
      const check = checkManifest(frame);
      if (!check.ok) return fail(`bad manifest: ${check.message}`);
      if (options.confirmManifest) {
        const accepted = await options.confirmManifest(
          check.manifest.files.map((file) => ({
            id: file.id,
            name: sanitizeName(file.name),
            size: file.size,
          })),
        );
        if (!accepted) return fail('Receiver declined the files.');
        if (settled) return;
      }

      files = new Map();
      totalSize = check.manifest.files.reduce((sum, f) => sum + f.size, 0);
      for (const rawEntry of check.manifest.files) {
        const entry = { ...rawEntry, name: sanitizeName(rawEntry.name) };
        const prior = record?.files.find(
          (file) => file.name === entry.name && file.size === entry.size,
        );
        let ranges = new ChunkRanges();
        if (options.resume && prior) {
          ranges = ChunkRanges.parse(prior.ranges, entry.chunks) ?? new ChunkRanges();
        }
        const opened = await sinkFactory.open(entry, {
          existing: ranges.count > 0,
          ref: prior?.ref,
          handle: prior?.handle,
        });
        // A sink that lost its partial (memory after reload) reads
        // short against the ranges. Reset rather than trust them.
        if (ranges.count > 0) {
          const sinkSize = await opened.sink.size().catch(() => 0);
          if (sinkSize < ranges.coveredEnd(entry.size, CHUNK_BYTES)) {
            ranges = new ChunkRanges();
            await opened.sink.discard().catch(() => undefined);
            const fresh = await sinkFactory.open(entry, { existing: false });
            opened.sink = fresh.sink;
            opened.ref = fresh.ref;
            opened.handle = fresh.handle;
          }
        }
        const held = ranges.bytesHeld(entry.size, CHUNK_BYTES);
        const state: FileState = {
          entry,
          sink: opened.sink,
          ref: opened.ref,
          handle: opened.handle,
          ranges,
          received: held,
          resumedBytes: held,
          nextIndex: 0,
          complete: false,
          restarted: false,
          hasher: session ? new Sha256() : null,
          hashInOrder: held === 0,
          blob: null,
        };
        files.set(entry.id, state);
        resumedBytes += held;
        totalReceived += held;
      }
      if (options.onStats) {
        stats = createStatsEmitter(totalSize, options.onStats);
        stats.update(totalReceived);
      }
      if (options.resume) {
        options.onResume?.({
          haveBytes: resumedBytes,
          totalBytes: totalSize,
          resumed: resumedBytes > 0,
        });
        await persist();
        sendAck();
        ackTimer = setInterval(() => {
          if (bytesSinceAck > 0) {
            sendAck();
            void persist();
          }
        }, 1000);
        (ackTimer as unknown as { unref?: () => void }).unref?.();
      }
      options.onManifest?.(
        [...files.values()].map((state) => ({
          id: state.entry.id,
          name: state.entry.name,
          size: state.entry.size,
          heldBytes: state.received,
        })),
      );
      for (const state of files.values()) {
        if (state.entry.chunks === 0) {
          await completeFile(state);
          reportProgress(state);
        } else if (state.ranges.complete(state.entry.chunks)) {
          reportProgress(state);
        }
      }
    };

    const handleDone = async (frame: ControlFrame): Promise<void> => {
      if (!files) return fail('done before manifest');
      for (const state of files.values()) {
        if (state.received !== state.entry.size) {
          return fail(
            `short file ${state.entry.name}: got ${state.received} of ${state.entry.size} bytes`,
          );
        }
      }
      if (session) {
        const hashes = (frame as { hashes?: unknown }).hashes;
        if (!Array.isArray(hashes)) return fail('done frame carries no file hashes');
        const restartIds: number[] = [];
        for (const state of files.values()) {
          const claimed = hashes.find(
            (h) => (h as { id?: unknown }).id === state.entry.id,
          ) as { sha256?: unknown } | undefined;
          if (!claimed || typeof claimed.sha256 !== 'string') {
            return fail(`SHA-256 mismatch on ${state.entry.name}`);
          }
          // Resumed or out-of-order files verify from disk readback;
          // fresh in-order files already hashed as chunks landed.
          const actual =
            state.hashInOrder && state.hasher
              ? state.hasher.digestHex()
              : await hashFromSink(state);
          if (claimed.sha256 !== actual) {
            if (options.resume && state.resumedBytes > 0 && !state.restarted) {
              restartIds.push(state.entry.id);
            } else {
              return fail(`SHA-256 mismatch on ${state.entry.name}`);
            }
          }
        }
        if (restartIds.length > 0) {
          // Discard the bad partials and ask a clean resend in this
          // session. Ranges, record, and stats reset for those files.
          for (const id of restartIds) {
            const state = files.get(id)!;
            await state.sink?.discard().catch(() => undefined);
            const opened = await sinkFactory.open(state.entry, { existing: false });
            state.sink = opened.sink;
            state.ref = opened.ref;
            state.handle = opened.handle;
            totalReceived -= state.received;
            resumedBytes -= state.resumedBytes;
            state.ranges.clear();
            state.received = 0;
            state.resumedBytes = 0;
            state.nextIndex = 0;
            state.complete = false;
            state.restarted = true;
            state.hasher = new Sha256();
            state.hashInOrder = true;
            state.blob = null;
          }
          await persist();
          options.onRestart?.(
            restartIds.map((id) => files!.get(id)!.entry.name),
          );
          sendAck();
          sendSealed(FrameKind.Restart, { type: 'restart', ids: restartIds });
          return;
        }
      }
      for (const state of files.values()) {
        await completeFile(state);
      }
      settled = true;
      stats?.finish(totalSize);
      cleanup();
      if (store && options.secure) {
        await store.clear(options.secure.code).catch(() => undefined);
      }
      if (session) {
        await sendSealed(FrameKind.Complete, { type: 'complete' });
      } else {
        try {
          channel.send(JSON.stringify({ type: 'complete' }));
        } catch {
          // Sender may already be gone; the files still stand.
        }
      }
      resolve(
        [...files.values()]
          .sort((a, b) => a.entry.id - b.entry.id)
          .map((state) => ({
            entry: state.entry,
            blob: state.blob,
            sinkKind: state.sink?.kind ?? sinkFactory.kind,
            resumedBytes: state.resumedBytes,
          })),
      );
    };

    const handleControl = async (
      frame: ControlFrame,
      byteLength: number,
    ): Promise<void> => {
      if (frame.type === 'manifest') return handleManifest(frame, byteLength);
      if (frame.type === 'done') return handleDone(frame);
      if (frame.type === 'error') return fail(`peer error: ${frame.message}`);
      return fail(`unknown control frame: ${String((frame as { type?: unknown }).type)}`);
    };

    const handleChunk = async (chunk: {
      fileId: number;
      index: number;
      payload: Uint8Array;
    }): Promise<void> => {
      if (!files) return fail('chunk before manifest');
      const state = files.get(chunk.fileId);
      if (!state) return fail(`chunk for unknown file id ${chunk.fileId}`);
      if (!options.resume && chunk.index !== state.nextIndex) {
        return fail(
          `out-of-order chunk on ${state.entry.name}: wanted index ${state.nextIndex}, got ${chunk.index}`,
        );
      }
      if (chunk.index < 0 || chunk.index >= state.entry.chunks) {
        return fail(`chunk index out of range on ${state.entry.name}: ${chunk.index}`);
      }
      if (state.ranges.has(chunk.index)) return; // Duplicate: held already.
      const offset = chunk.index * CHUNK_BYTES;
      const expected = Math.min(CHUNK_BYTES, state.entry.size - offset);
      if (options.resume && chunk.payload.byteLength !== expected) {
        return fail(
          `chunk size wrong on ${state.entry.name} index ${chunk.index}: ` +
            `wanted ${expected} bytes, got ${chunk.payload.byteLength}`,
        );
      }
      if (!options.resume && state.received + chunk.payload.byteLength > state.entry.size) {
        return fail(`bytes past manifest size on ${state.entry.name}`);
      }
      await state.sink!.write(offset, chunk.payload);
      state.ranges.add(chunk.index);
      if (state.hashInOrder && chunk.index === state.nextIndex) {
        state.hasher?.update(chunk.payload);
      } else {
        state.hashInOrder = false;
      }
      state.nextIndex = Math.max(state.nextIndex, chunk.index + 1);
      state.received += chunk.payload.byteLength;
      totalReceived += chunk.payload.byteLength;
      bytesSinceAck += chunk.payload.byteLength;
      stats?.update(totalReceived);
      reportProgress(state);
      if (options.resume && bytesSinceAck >= ackEvery) {
        sendAck();
        void persist();
      }
    };

    const dispatch = async (data: unknown): Promise<void> => {
      if (settled) return;
      if (typeof data === 'string') {
        if (session) {
          // Post-proof, control frames stand sealed. A clear frame
          // here is a violation, except a clear error abort.
          let frame: ControlFrame;
          try {
            frame = JSON.parse(data) as ControlFrame;
          } catch {
            return fail('control frame is not JSON');
          }
          if (frame.type === 'error') return fail(`peer error: ${frame.message}`);
          return fail(`clear control frame in secure session: ${String(frame.type)}`);
        }
        let frame: ControlFrame;
        try {
          frame = JSON.parse(data) as ControlFrame;
        } catch {
          return fail('control frame is not JSON');
        }
        return handleControl(frame, new TextEncoder().encode(data).length);
      }
      if (data instanceof ArrayBuffer) {
        if (session) {
          let opened;
          try {
            opened = await session.open(data);
          } catch (error) {
            return fail(error instanceof Error ? error.message : 'sealed frame rejected');
          }
          if (opened.kind === FrameKind.Chunk) {
            return handleChunk({
              fileId: opened.fileId!,
              index: opened.index!,
              payload: opened.plaintext,
            });
          }
          if (opened.kind === FrameKind.Manifest || opened.kind === FrameKind.Done) {
            let frame: ControlFrame;
            try {
              frame = session.parseJson(opened) as ControlFrame;
            } catch {
              return fail('sealed control frame is not JSON');
            }
            return handleControl(frame, opened.plaintext.byteLength);
          }
          if (opened.kind === FrameKind.Error) {
            const body = session.parseJson(opened) as { message?: unknown };
            return fail(`peer error: ${String(body.message)}`);
          }
          return fail(`unexpected sealed frame kind: ${opened.kind}`);
        }
        const chunk = decodeChunk(data);
        if (!chunk) return fail('chunk frame shorter than its header');
        return handleChunk(chunk);
      }
      return fail('unexpected frame type on data channel');
    };

    const onMessage = (event: MessageEvent) => {
      // Serialize: decryption and sink writes are async, order holds.
      queue = queue.then(() => dispatch(event.data));
    };

    if (options.secure) {
      // The handshake owns the channel until proof verifies. Frames
      // it buffered replay after, in order, never before proof.
      void (async () => {
        try {
          // Handshake attaches at once; the store load runs beside
          // it. A sender hello landing during the load must not fall
          // on the floor. The manifest cannot precede the resume
          // frame, so the record stands ready before it matters.
          const loading = store
            ? store.load(options.secure!.code).catch(() => null)
            : Promise.resolve(null);
          const { session: established, buffered } = await SecureSession.handshake(
            channel,
            'receiver',
            options.secure!,
          );
          record = await loading;
          session = established;
          if (settled) return;
          channel.addEventListener('message', onMessage as never);
          channel.addEventListener('close', onClose as never);
          if (options.resume) {
            // Have-ranges go out sealed, after proof, before the
            // manifest. Empty files list on a fresh room.
            sendSealed(FrameKind.Resume, {
              type: 'resume',
              files: (record?.files ?? []).map((file) => ({
                name: file.name,
                size: file.size,
                ranges: file.ranges,
              })),
            });
          }
          for (const data of buffered) onMessage({ data } as MessageEvent);
        } catch (error) {
          if (settled) return;
          settled = true;
          (stats as StatsEmitter | null)?.stop();
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      })();
    } else {
      channel.addEventListener('message', onMessage as never);
      channel.addEventListener('close', onClose as never);
    }
  });
}
