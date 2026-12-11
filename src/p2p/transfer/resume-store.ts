/**
 * Resume record store (S5). One record per room code: which files
 * stand partly on disk, which chunk ranges stand held, and where
 * the partial lives. The secret never stands in the record; the
 * room code alone keys it, and proof still gates every session.
 *
 * Browser store is IndexedDB, so a reload or a closed tab keeps the
 * record. Tests inject the memory store.
 */

import type { SinkKind } from './sink';

export interface ResumeFileRecord {
  name: string;
  size: number;
  mime: string;
  /** Merged [start, end) chunk index ranges held on disk. */
  ranges: Array<[number, number]>;
  sinkKind: SinkKind;
  /** OPFS file name or memory key. */
  ref?: string;
  /** File System Access handle, where one stands. */
  handle?: unknown;
}

export interface ResumeRecord {
  code: string;
  files: ResumeFileRecord[];
  updatedAt: number;
}

export interface ResumeStore {
  load: (code: string) => Promise<ResumeRecord | null>;
  save: (record: ResumeRecord) => Promise<void>;
  clear: (code: string) => Promise<void>;
}

/** In-page store. Survives reconnect, not reload. Tests use this. */
export function memoryResumeStore(): ResumeStore {
  const records = new Map<string, ResumeRecord>();
  return {
    async load(code) {
      const record = records.get(code);
      return record ? structuredClone(record) : null;
    },
    async save(record) {
      records.set(record.code, structuredClone(record));
    },
    async clear(code) {
      records.delete(code);
    },
  };
}

const DB_NAME = 'drop-p2p';
const STORE_NAME = 'resume';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME, { keyPath: 'code' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
  });
}

function run<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, mode);
        const request = work(tx.objectStore(STORE_NAME));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
        tx.oncomplete = () => db.close();
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
      }),
  );
}

/**
 * IndexedDB store. Records survive reload and tab close, and File
 * System Access handles persist with them in Chrome. Throws where
 * IndexedDB stands unavailable; callers fall back to memory.
 */
export function indexedDbResumeStore(): ResumeStore {
  if (typeof indexedDB === 'undefined') {
    throw new Error('IndexedDB unavailable in this browser');
  }
  return {
    async load(code) {
      const record = await run<ResumeRecord | undefined>('readonly', (store) =>
        store.get(code),
      );
      return record ?? null;
    },
    async save(record) {
      await run('readwrite', (store) => store.put(record));
    },
    async clear(code) {
      await run('readwrite', (store) => store.delete(code));
    },
  };
}

/** IndexedDB where it stands, memory where it does not. */
export function chooseResumeStore(): ResumeStore {
  try {
    return indexedDbResumeStore();
  } catch {
    return memoryResumeStore();
  }
}
