/**
 * Streaming receiver sink (S5). Chunks write to disk as they land,
 * at their file offset, so receiver memory stands near the chunk
 * size, not the file size. Routes in order:
 *
 * 1. File System Access: the user picks the save place
 *    (showSaveFilePicker), chunks write through a writable stream.
 *    Chrome and Edge.
 * 2. OPFS: a private origin file through a writable stream.
 *    Chrome, Edge, and newer Safari and Firefox where
 *    createWritable stands. Feature-detected, never assumed.
 * 3. Memory parts assembled to a Blob at the end. Last resort; the
 *    S2 limit stands there, stated plainly.
 *
 * FSA and OPFS writables write to a swap file. abort() throws the
 * partial away, so suspend() closes to commit the partial for
 * resume, and reopening passes keepExistingData.
 */

import { sanitizeName, type ManifestFile } from './protocol';

export type SinkKind = 'file-system-access' | 'opfs' | 'memory' | 'custom';

export interface FileSink {
  readonly kind: SinkKind;
  /** Write payload at a file offset. Chunks may land out of order. */
  write: (offset: number, payload: Uint8Array) => Promise<void>;
  /** Read bytes back, for the completion hash. */
  read: (start: number, end: number) => Promise<Uint8Array>;
  /** Bytes standing in the sink, highest written end. */
  size: () => Promise<number>;
  /** Commit the partial and keep it. Resume reopens the same sink. */
  suspend: () => Promise<void>;
  /** Commit and hand back the file where one stands. */
  finish: () => Promise<Blob | null>;
  /** Remove the partial. Hash-fail restart and cleanup call this. */
  discard: () => Promise<void>;
}

export interface OpenedSink {
  sink: FileSink;
  /** Persisted reference: OPFS file name, or a caller key. */
  ref?: string;
  /** File System Access handle; structured-cloneable into IndexedDB. */
  handle?: unknown;
}

export interface SinkFactory {
  readonly kind: SinkKind;
  open: (
    entry: ManifestFile,
    options: { existing: boolean; ref?: string; handle?: unknown },
  ) => Promise<OpenedSink>;
}

/* ---------------- Memory (last resort) ---------------- */

class MemorySink implements FileSink {
  readonly kind = 'memory' as const;
  private parts = new Map<number, Uint8Array>();
  private end = 0;

  constructor(private mime: string) {}

  async write(offset: number, payload: Uint8Array): Promise<void> {
    this.parts.set(offset, new Uint8Array(payload));
    this.end = Math.max(this.end, offset + payload.byteLength);
  }

  async read(start: number, end: number): Promise<Uint8Array> {
    const out = new Uint8Array(Math.max(0, end - start));
    for (const [offset, part] of this.parts) {
      const from = Math.max(start, offset);
      const to = Math.min(end, offset + part.byteLength);
      if (to > from) out.set(part.subarray(from - offset, to - offset), from - start);
    }
    return out;
  }

  async size(): Promise<number> {
    return this.end;
  }

  async suspend(): Promise<void> {
    // Parts stand in the factory map; nothing to commit.
  }

  async finish(): Promise<Blob> {
    const ordered = [...this.parts.entries()].sort((a, b) => a[0] - b[0]);
    return new Blob(
      ordered.map(([, part]) => part as BlobPart),
      { type: this.mime },
    );
  }

  async discard(): Promise<void> {
    this.parts.clear();
    this.end = 0;
  }
}

/**
 * Memory sink factory. Parts stand in this factory instance, so a
 * resume in the same page finds them; a page reload loses them and
 * the receiver resets those ranges. Memory grows with file size.
 */
export function memorySinkFactory(): SinkFactory {
  const sinks = new Map<string, MemorySink>();
  return {
    kind: 'memory',
    async open(entry, options) {
      const ref = options.ref ?? `${entry.id}:${entry.name}:${entry.size}`;
      let sink = sinks.get(ref);
      if (!sink || !options.existing) {
        sink = new MemorySink(entry.mime);
        sinks.set(ref, sink);
      }
      return { sink, ref };
    },
  };
}

/* ---------------- OPFS ---------------- */

interface WritableLike {
  write: (data: { type: 'write'; position: number; data: Uint8Array }) => Promise<void>;
  close: () => Promise<void>;
  abort: () => Promise<void>;
}

interface FileHandleLike {
  createWritable: (options?: { keepExistingData?: boolean }) => Promise<WritableLike>;
  getFile: () => Promise<File>;
}

interface DirectoryHandleLike {
  getDirectoryHandle: (
    name: string,
    options?: { create?: boolean },
  ) => Promise<DirectoryHandleLike>;
  getFileHandle: (
    name: string,
    options?: { create?: boolean },
  ) => Promise<FileHandleLike>;
  removeEntry: (name: string) => Promise<void>;
}

async function opfsDirectory(): Promise<DirectoryHandleLike | null> {
  const storage = (globalThis.navigator as Navigator | undefined)?.storage as
    | { getDirectory?: () => Promise<DirectoryHandleLike> }
    | undefined;
  if (!storage?.getDirectory) return null;
  try {
    const root = await storage.getDirectory();
    return await root.getDirectoryHandle('drop-p2p', { create: true });
  } catch {
    return null;
  }
}

/** True where OPFS with a writable stream stands. */
export async function opfsAvailable(): Promise<boolean> {
  const dir = await opfsDirectory();
  if (!dir) return false;
  try {
    const probe = await dir.getFileHandle('.probe', { create: true });
    if (typeof probe.createWritable !== 'function') return false;
    const writable = await probe.createWritable();
    await writable.close();
    await dir.removeEntry('.probe');
    return true;
  } catch {
    return false;
  }
}

class StreamSink implements FileSink {
  private writable: WritableLike | null = null;

  constructor(
    readonly kind: SinkKind,
    private handle: FileHandleLike,
    private remove: () => Promise<void>,
  ) {}

  private async ensureWritable(keepExistingData: boolean): Promise<WritableLike> {
    if (!this.writable) {
      this.writable = await this.handle.createWritable({ keepExistingData });
    }
    return this.writable;
  }

  /** Open the writable up front so keepExistingData stands decided. */
  async prime(existing: boolean): Promise<void> {
    await this.ensureWritable(existing);
  }

  async write(offset: number, payload: Uint8Array): Promise<void> {
    const writable = await this.ensureWritable(true);
    await writable.write({ type: 'write', position: offset, data: payload });
  }

  async read(start: number, end: number): Promise<Uint8Array> {
    // A live writable holds a swap file; commit before reading back.
    await this.suspend();
    const file = await this.handle.getFile();
    return new Uint8Array(await file.slice(start, end).arrayBuffer());
  }

  async size(): Promise<number> {
    const file = await this.handle.getFile();
    return file.size;
  }

  async suspend(): Promise<void> {
    if (this.writable) {
      const writable = this.writable;
      this.writable = null;
      await writable.close();
    }
  }

  async finish(): Promise<Blob> {
    await this.suspend();
    return this.handle.getFile();
  }

  async discard(): Promise<void> {
    if (this.writable) {
      const writable = this.writable;
      this.writable = null;
      await writable.abort().catch(() => undefined);
    }
    await this.remove().catch(() => undefined);
  }
}

/**
 * OPFS sink factory. Files stand under drop-p2p/ in the origin
 * private file system, named by room code and file name, and
 * survive reload. Throws where OPFS stands unavailable; callers
 * feature-detect with opfsAvailable or use chooseSinkFactory.
 */
export function opfsSinkFactory(code: string): SinkFactory {
  return {
    kind: 'opfs',
    async open(entry, options) {
      const dir = await opfsDirectory();
      if (!dir) throw new Error('OPFS unavailable in this browser');
      const ref = options.ref ?? `${code}-${entry.id}-${sanitizeName(entry.name)}`;
      const handle = await dir.getFileHandle(ref, { create: true });
      const sink = new StreamSink('opfs', handle, () => dir.removeEntry(ref));
      await sink.prime(options.existing);
      return { sink, ref };
    },
  };
}

/* ---------------- File System Access ---------------- */

/** True where showSaveFilePicker stands (Chrome, Edge). */
export function fileSystemAccessAvailable(): boolean {
  return typeof (globalThis as { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function';
}

/**
 * Ask the user where one file saves. Must run from a user gesture,
 * before the transfer starts. Returns the handle to hand to
 * fileSystemAccessSinkFactory, and to persist for resume.
 */
export async function pickSaveFile(entry: ManifestFile): Promise<unknown> {
  const picker = (
    globalThis as {
      showSaveFilePicker?: (options: { suggestedName: string }) => Promise<FileHandleLike>;
    }
  ).showSaveFilePicker;
  if (!picker) throw new Error('File System Access unavailable in this browser');
  return picker({ suggestedName: sanitizeName(entry.name) });
}

/**
 * File System Access sink factory. Handles come from pickSaveFile
 * (fresh) or the resume record (persisted in IndexedDB). A handle
 * whose permission lapsed throws on open; the caller falls back.
 */
export function fileSystemAccessSinkFactory(
  handles: Map<string, unknown> = new Map(),
): SinkFactory {
  return {
    kind: 'file-system-access',
    async open(entry, options) {
      const key = `${entry.name}:${entry.size}`;
      const handle = (options.handle ?? handles.get(key)) as FileHandleLike | undefined;
      if (!handle || typeof handle.createWritable !== 'function') {
        throw new Error(`no save handle for ${entry.name}; pick a save place first`);
      }
      const sink = new StreamSink('file-system-access', handle, async () => {
        // The file stands where the user picked it. Discard truncates
        // it clean rather than deleting a user file.
        const writable = await handle.createWritable({ keepExistingData: false });
        await writable.close();
      });
      await sink.prime(options.existing);
      return { sink, ref: key, handle };
    },
  };
}

/**
 * Pick the best sink route this browser holds: File System Access
 * where handles stand ready, else OPFS, else memory with its limit.
 */
export async function chooseSinkFactory(options: {
  code: string;
  handles?: Map<string, unknown>;
}): Promise<SinkFactory> {
  if (options.handles && options.handles.size > 0 && fileSystemAccessAvailable()) {
    return fileSystemAccessSinkFactory(options.handles);
  }
  if (await opfsAvailable()) return opfsSinkFactory(options.code);
  return memorySinkFactory();
}
