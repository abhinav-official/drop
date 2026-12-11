/**
 * Transfer wire protocol (S2). One manifest frame, then binary chunks,
 * then a done frame. Text frames are JSON control; binary frames carry
 * file bytes. The channel is ordered and reliable, so chunks arrive in
 * index order per file.
 *
 * Chunk and flow-control numbers follow the D-005 proposal in the S2
 * plan, flagged for lock: 64 KiB payloads, 4 MiB / 1 MiB watermarks.
 */

/** Payload bytes per chunk frame. D-005 proposal. */
export const CHUNK_BYTES = 64 * 1024;
/** Pause sending while the channel buffer stands over this. D-005 proposal. */
export const HIGH_WATER_BYTES = 4 * 1024 * 1024;
/** Resume sending once the buffer drains to this. D-005 proposal. */
export const LOW_WATER_BYTES = 1 * 1024 * 1024;
/** Binary chunk header: u32 file id, u32 chunk index. */
export const CHUNK_HEADER_BYTES = 8;
/** Manifest limits, after WarpDrop's validation rules (MIT, pattern taken). */
export const MAX_FILES = 10_000;
export const MAX_NAME_BYTES = 255;
export const MAX_MANIFEST_BYTES = 200_000;

export interface ManifestFile {
  id: number;
  name: string;
  size: number;
  mime: string;
  chunks: number;
}

export interface ManifestFrame {
  type: 'manifest';
  files: ManifestFile[];
}

export interface DoneFrame {
  type: 'done';
}

/**
 * Receiver to sender: done verified, every byte count checks out.
 * The sender waits for this before closing; closing on its own done
 * frame can tear the channel down with bytes still in flight
 * (WarpDrop's shutdown lesson, PROTOCOL.md section 5).
 */
export interface CompleteFrame {
  type: 'complete';
}

export interface ErrorFrame {
  type: 'error';
  message: string;
}

/**
 * Receiver to sender, sealed, after proof and before the manifest
 * (S5): chunk ranges already on disk, matched by name and size.
 * The sender validates ranges against its own chunk counts and
 * sends only missing indexes.
 */
export interface ResumeFrame {
  type: 'resume';
  files: Array<{ name: string; size: number; ranges: Array<[number, number]> }>;
}

/** Receiver to sender, sealed (S5): cumulative received bytes. */
export interface AckFrame {
  type: 'ack';
  files: Array<{ id: number; bytes: number }>;
}

/**
 * Receiver to sender, sealed (S5): these resumed files failed their
 * SHA-256 at done, partials stand discarded, resend them whole.
 */
export interface RestartFrame {
  type: 'restart';
  ids: number[];
}

export type ControlFrame =
  | ManifestFrame
  | DoneFrame
  | CompleteFrame
  | ErrorFrame
  | ResumeFrame
  | AckFrame
  | RestartFrame;

/** Ack cadence: receiver acks every this many bytes received. */
export const ACK_EVERY_BYTES = 4 * 1024 * 1024;
/** Sender pauses while unacked payload stands over this. */
export const ACK_WINDOW_BYTES = 32 * 1024 * 1024;

export function chunkCount(size: number, chunkBytes = CHUNK_BYTES): number {
  if (!Number.isSafeInteger(size) || size < 0) {
    throw new Error(`bad file size: ${size}`);
  }
  return size === 0 ? 0 : Math.ceil(size / chunkBytes);
}

export interface SourceFile {
  name: string;
  size: number;
  mime: string;
}

export function buildManifest(files: SourceFile[]): ManifestFrame {
  return {
    type: 'manifest',
    files: files.map((file, id) => ({
      id,
      name: file.name,
      size: file.size,
      mime: file.mime,
      chunks: chunkCount(file.size),
    })),
  };
}

export type ManifestCheck =
  | { ok: true; manifest: ManifestFrame }
  | { ok: false; message: string };

/** Validate a manifest from the wire. Pure: no channel, no state. */
export function checkManifest(value: unknown): ManifestCheck {
  if (typeof value !== 'object' || value === null) {
    return { ok: false, message: 'manifest is not an object' };
  }
  const files = (value as { files?: unknown }).files;
  if (!Array.isArray(files)) {
    return { ok: false, message: 'manifest files missing' };
  }
  if (files.length > MAX_FILES) {
    return { ok: false, message: `manifest holds over ${MAX_FILES} files; zip them` };
  }
  const seen = new Set<number>();
  for (const entry of files as Array<Record<string, unknown>>) {
    if (typeof entry !== 'object' || entry === null) {
      return { ok: false, message: 'manifest entry is not an object' };
    }
    const { id, name, size, mime, chunks } = entry;
    if (!Number.isSafeInteger(id) || (id as number) < 0) {
      return { ok: false, message: 'manifest entry id is bad' };
    }
    if (seen.has(id as number)) {
      return { ok: false, message: `manifest id ${id} repeats` };
    }
    seen.add(id as number);
    if (typeof name !== 'string' || name.length === 0) {
      return { ok: false, message: 'manifest entry name is bad' };
    }
    if (new TextEncoder().encode(name).length > MAX_NAME_BYTES) {
      return { ok: false, message: 'manifest entry name stands over 255 bytes' };
    }
    if (!Number.isSafeInteger(size) || (size as number) < 0) {
      return { ok: false, message: `manifest entry ${name} size is bad` };
    }
    if (typeof mime !== 'string') {
      return { ok: false, message: `manifest entry ${name} mime is bad` };
    }
    if (chunks !== chunkCount(size as number)) {
      return { ok: false, message: `manifest entry ${name} chunk count does not match size` };
    }
  }
  return { ok: true, manifest: value as ManifestFrame };
}

const WINDOWS_RESERVED = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..*)?$/i;

/**
 * Make a received file name safe to show and save. Pattern after
 * WarpDrop's sanitizeName rule (MIT): last path segment only, control
 * characters and `..` stripped, Windows-illegal characters replaced,
 * reserved names prefixed, never empty. Written fresh here.
 */
export function sanitizeName(name: string): string {
  const last = name.split(/[\\/]/).at(-1) ?? '';
  const cleaned = last
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\.\./g, '')
    .replace(/[<>:"|?*]/g, '_')
    .trim();
  if (cleaned.length === 0 || cleaned === '.') return 'file';
  return WINDOWS_RESERVED.test(cleaned) ? `_${cleaned}` : cleaned;
}

export function encodeChunk(fileId: number, index: number, payload: Uint8Array): ArrayBuffer {
  const frame = new ArrayBuffer(CHUNK_HEADER_BYTES + payload.byteLength);
  const view = new DataView(frame);
  view.setUint32(0, fileId);
  view.setUint32(4, index);
  new Uint8Array(frame, CHUNK_HEADER_BYTES).set(payload);
  return frame;
}

export interface DecodedChunk {
  fileId: number;
  index: number;
  payload: Uint8Array;
}

export function decodeChunk(data: ArrayBuffer): DecodedChunk | null {
  if (data.byteLength < CHUNK_HEADER_BYTES) return null;
  const view = new DataView(data);
  return {
    fileId: view.getUint32(0),
    index: view.getUint32(4),
    payload: new Uint8Array(data, CHUNK_HEADER_BYTES),
  };
}

/**
 * The slice of a data channel the transfer layer needs. A real
 * RTCDataChannel satisfies it; tests drive a fake with the same shape.
 */
export interface TransferChannel {
  readonly readyState: string;
  readonly bufferedAmount: number;
  bufferedAmountLowThreshold: number;
  send(data: string): void;
  send(data: ArrayBuffer): void;
  addEventListener: (type: string, handler: (event: never) => void) => void;
  removeEventListener: (type: string, handler: (event: never) => void) => void;
}
