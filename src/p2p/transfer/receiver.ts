/**
 * Chunked receive (S2). Reads the manifest, assembles each file from
 * its chunks in index order, verifies the byte count at done, and
 * hands back Blobs.
 *
 * S2 limits, stated plainly: parts stand in memory until the file
 * completes (streaming to disk is S5), a dropped connection restarts
 * the session (resume is S5), and names arrive in clear over the
 * encrypted channel (app-layer crypto is S3).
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
}

interface FileState {
  entry: ManifestFile;
  parts: Uint8Array[];
  received: number;
  nextIndex: number;
  complete: boolean;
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

    const cleanup = () => {
      channel.removeEventListener('message', onMessage as never);
      channel.removeEventListener('close', onClose as never);
    };
    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      stats?.stop();
      cleanup();
      try {
        channel.send(JSON.stringify({ type: 'error', message }));
      } catch {
        // Channel may already be gone; the rejection still stands.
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

    const onMessage = (event: MessageEvent) => {
      if (settled) return;
      const data: unknown = event.data;

      if (typeof data === 'string') {
        let frame: ControlFrame;
        try {
          frame = JSON.parse(data) as ControlFrame;
        } catch {
          fail('control frame is not JSON');
          return;
        }
        if (frame.type === 'manifest') {
          if (new TextEncoder().encode(data).length > MAX_MANIFEST_BYTES) {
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
          settled = true;
          stats?.finish(totalSize);
          try {
            channel.send(JSON.stringify({ type: 'complete' }));
          } catch {
            // Sender may already be gone; the files still stand.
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
        return;
      }

      if (data instanceof ArrayBuffer) {
        if (!files) {
          fail('chunk before manifest');
          return;
        }
        const chunk = decodeChunk(data);
        if (!chunk) {
          fail('chunk frame shorter than its header');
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
        return;
      }

      fail('unexpected frame type on data channel');
    };

    channel.addEventListener('message', onMessage as never);
    channel.addEventListener('close', onClose as never);
  });
}
