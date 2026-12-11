/**
 * Chunked receive (S2). Reads the manifest, assembles each file from
 * its chunks in index order, verifies the byte count at done, and
 * hands back Blobs.
 *
 * Limits, stated plainly: parts stand in memory until the file
 * completes (streaming to disk is S5) and a dropped connection
 * restarts the session (resume is S5). With the secure option (S3),
 * proof comes before the manifest, frames arrive sealed, and each
 * file's SHA-256 checks out at done before complete is sent.
 */

import {
  MAX_MANIFEST_BYTES,
  checkManifest,
  decodeChunk,
  sanitizeName,
  type ControlFrame,
  type ManifestFile,
  type TransferChannel,
} from './protocol';
import { createStatsEmitter, type StatsEmitter, type TransferStats } from './stats';
import { Sha256 } from '../crypto/sha256';
import { FrameKind, SecureSession, type SecureOptions } from '../crypto/session';

export interface ReceivedFile {
  entry: ManifestFile;
  blob: Blob;
}

export interface ReceiveProgress {
  fileId: number;
  fileName: string;
  fileReceived: number;
  fileSize: number;
  totalReceived: number;
  totalSize: number;
}

export interface ReceiveOptions {
  onProgress?: (progress: ReceiveProgress) => void;
  /** Stats about four times a second plus on completion. */
  onStats?: (stats: TransferStats) => void;
  /** Fires as each file completes, before the session done frame. */
  onFile?: (file: ReceivedFile) => void;
  /**
   * Secure session (S3): mutual proof before the manifest is
   * accepted, every frame AES-GCM sealed, per-file SHA-256 checked
   * at done. Without it, S2 clear frames stand.
   */
  secure?: SecureOptions;
}

interface FileState {
  entry: ManifestFile;
  parts: Uint8Array[];
  received: number;
  nextIndex: number;
  complete: boolean;
  hasher: Sha256 | null;
}

/**
 * Receive one session from an open channel. Resolves with every file
 * once the done frame lands and byte counts check out. Rejects on a
 * bad manifest, an unknown file id, an out-of-order chunk, bytes past
 * the manifest size, a short file at done, or a closed channel.
 */
export function receiveFiles(
  channel: TransferChannel,
  options: ReceiveOptions = {},
): Promise<ReceivedFile[]> {
  return new Promise((resolve, reject) => {
    let files: Map<number, FileState> | null = null;
    let stats: StatsEmitter | null = null;
    let totalSize = 0;
    let totalReceived = 0;
    let settled = false;
    let session: SecureSession | null = null;
    let queue: Promise<void> = Promise.resolve();

    const cleanup = () => {
      channel.removeEventListener('message', onMessage as never);
      channel.removeEventListener('close', onClose as never);
    };
    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      stats?.stop();
      cleanup();
      if (session) {
        const active = session;
        void active
          .sealJson(FrameKind.Error, { type: 'error', message })
          .then((frame) => channel.send(frame))
          .catch(() => undefined);
      } else {
        try {
          channel.send(JSON.stringify({ type: 'error', message }));
        } catch {
          // Channel may already be gone; the rejection still stands.
        }
      }
      reject(new Error(message));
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
      });
    };

    const completeFile = (state: FileState) => {
      state.complete = true;
      const blob = new Blob(state.parts as BlobPart[], { type: state.entry.mime });
      state.parts = [];
      options.onFile?.({ entry: state.entry, blob });
      return blob;
    };
    const blobs = new Map<number, Blob>();

    const handleControl = (frame: ControlFrame, byteLength: number) => {
        if (frame.type === 'manifest') {
          if (byteLength > MAX_MANIFEST_BYTES) {
            fail('manifest frame too large');
            return;
          }
          if (files) {
            fail('second manifest in one session');
            return;
          }
          const check = checkManifest(frame);
          if (!check.ok) {
            fail(`bad manifest: ${check.message}`);
            return;
          }
          files = new Map(
            check.manifest.files.map((entry) => [
              entry.id,
              {
                entry: { ...entry, name: sanitizeName(entry.name) },
                parts: [],
                received: 0,
                nextIndex: 0,
                complete: false,
                hasher: session ? new Sha256() : null,
              },
            ]),
          );
          totalSize = check.manifest.files.reduce((sum, f) => sum + f.size, 0);
          if (options.onStats) {
            stats = createStatsEmitter(totalSize, options.onStats);
          }
          // Zero-byte files complete from the manifest alone.
          for (const state of files.values()) {
            if (state.entry.chunks === 0) {
              blobs.set(state.entry.id, completeFile(state));
              reportProgress(state);
            }
          }
          return;
        }
        if (frame.type === 'done') {
          if (!files) {
            fail('done before manifest');
            return;
          }
          for (const state of files.values()) {
            if (state.received !== state.entry.size) {
              fail(
                `short file ${state.entry.name}: got ${state.received} of ${state.entry.size} bytes`,
              );
              return;
            }
          }
          if (session) {
            const hashes = (frame as { hashes?: unknown }).hashes;
            if (!Array.isArray(hashes)) {
              fail('done frame carries no file hashes');
              return;
            }
            for (const state of files.values()) {
              const claimed = hashes.find(
                (h) => (h as { id?: unknown }).id === state.entry.id,
              ) as { sha256?: unknown } | undefined;
              if (!claimed || claimed.sha256 !== state.hasher?.digestHex()) {
                fail(`SHA-256 mismatch on ${state.entry.name}`);
                return;
              }
            }
          }
          settled = true;
          stats?.finish(totalSize);
          if (session) {
            const active = session;
            void active
              .sealJson(FrameKind.Complete, { type: 'complete' })
              .then((sealed) => channel.send(sealed))
              .catch(() => undefined);
          } else {
            try {
              channel.send(JSON.stringify({ type: 'complete' }));
            } catch {
              // Sender may already be gone; the files still stand.
            }
          }
          cleanup();
          resolve(
            [...files.values()]
              .sort((a, b) => a.entry.id - b.entry.id)
              .map((state) => ({ entry: state.entry, blob: blobs.get(state.entry.id)! })),
          );
          return;
        }
        if (frame.type === 'error') {
          fail(`peer error: ${frame.message}`);
          return;
        }
        fail(`unknown control frame: ${String((frame as { type?: unknown }).type)}`);
    };

    const handleChunk = (chunk: { fileId: number; index: number; payload: Uint8Array }) => {
        if (!files) {
          fail('chunk before manifest');
          return;
        }
        const state = files.get(chunk.fileId);
        if (!state) {
          fail(`chunk for unknown file id ${chunk.fileId}`);
          return;
        }
        if (chunk.index !== state.nextIndex) {
          fail(
            `out-of-order chunk on ${state.entry.name}: wanted index ${state.nextIndex}, got ${chunk.index}`,
          );
          return;
        }
        if (state.received + chunk.payload.byteLength > state.entry.size) {
          fail(`bytes past manifest size on ${state.entry.name}`);
          return;
        }
        state.hasher?.update(chunk.payload);
        // Copy: the payload view shares the frame buffer.
        state.parts.push(new Uint8Array(chunk.payload));
        state.received += chunk.payload.byteLength;
        state.nextIndex += 1;
        totalReceived += chunk.payload.byteLength;
        stats?.update(totalReceived);
        reportProgress(state);
        if (state.received === state.entry.size && !state.complete) {
          blobs.set(state.entry.id, completeFile(state));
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
            fail('control frame is not JSON');
            return;
          }
          if (frame.type === 'error') fail(`peer error: ${frame.message}`);
          else fail(`clear control frame in secure session: ${String(frame.type)}`);
          return;
        }
        let frame: ControlFrame;
        try {
          frame = JSON.parse(data) as ControlFrame;
        } catch {
          fail('control frame is not JSON');
          return;
        }
        handleControl(frame, new TextEncoder().encode(data).length);
        return;
      }
      if (data instanceof ArrayBuffer) {
        if (session) {
          let opened;
          try {
            opened = await session.open(data);
          } catch (error) {
            fail(error instanceof Error ? error.message : 'sealed frame rejected');
            return;
          }
          if (opened.kind === FrameKind.Chunk) {
            handleChunk({
              fileId: opened.fileId!,
              index: opened.index!,
              payload: opened.plaintext,
            });
          } else if (opened.kind === FrameKind.Manifest || opened.kind === FrameKind.Done) {
            let frame: ControlFrame;
            try {
              frame = session.parseJson(opened) as ControlFrame;
            } catch {
              fail('sealed control frame is not JSON');
              return;
            }
            handleControl(frame, opened.plaintext.byteLength);
          } else if (opened.kind === FrameKind.Error) {
            const body = session.parseJson(opened) as { message?: unknown };
            fail(`peer error: ${String(body.message)}`);
          } else {
            fail(`unexpected sealed frame kind: ${opened.kind}`);
          }
          return;
        }
        const chunk = decodeChunk(data);
        if (!chunk) {
          fail('chunk frame shorter than its header');
          return;
        }
        handleChunk(chunk);
        return;
      }
      fail('unexpected frame type on data channel');
    };

    const onMessage = (event: MessageEvent) => {
      // Serialize: decryption is async, frame order must hold.
      queue = queue.then(() => dispatch(event.data));
    };

    if (options.secure) {
      // The handshake owns the channel until proof verifies. Frames
      // it buffered replay after, in order, never before proof.
      void SecureSession.handshake(channel, 'receiver', options.secure)
        .then(({ session: established, buffered }) => {
          session = established;
          if (settled) return;
          channel.addEventListener('message', onMessage as never);
          channel.addEventListener('close', onClose as never);
          for (const data of buffered) onMessage({ data } as MessageEvent);
        })
        .catch((error: Error) => {
          if (settled) return;
          settled = true;
          stats?.stop();
          reject(error);
        });
    } else {
      channel.addEventListener('message', onMessage as never);
      channel.addEventListener('close', onClose as never);
    }
  });
}
