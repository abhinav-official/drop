import { describe, expect, it } from 'vitest';
import {
  CHUNK_BYTES,
  buildManifest,
  checkManifest,
  chunkCount,
  decodeChunk,
  encodeChunk,
} from '../src/p2p/transfer/protocol';

describe('chunkCount', () => {
  it('counts zero-byte, small, exact-multiple, and ragged sizes', () => {
    expect(chunkCount(0)).toBe(0);
    expect(chunkCount(1)).toBe(1);
    expect(chunkCount(CHUNK_BYTES)).toBe(1);
    expect(chunkCount(CHUNK_BYTES + 1)).toBe(2);
    expect(chunkCount(5 * 1024 * 1024)).toBe(80);
  });

  it('refuses bad sizes', () => {
    expect(() => chunkCount(-1)).toThrow();
    expect(() => chunkCount(1.5)).toThrow();
  });
});

describe('chunk framing', () => {
  it('round-trips file id, index, and payload', () => {
    const payload = new Uint8Array([1, 2, 3, 250, 0, 99]);
    const decoded = decodeChunk(encodeChunk(7, 42, payload));
    expect(decoded?.fileId).toBe(7);
    expect(decoded?.index).toBe(42);
    expect([...(decoded?.payload ?? [])]).toEqual([...payload]);
  });

  it('refuses a frame shorter than the header', () => {
    expect(decodeChunk(new ArrayBuffer(4))).toBeNull();
    expect(decodeChunk(new ArrayBuffer(0))).toBeNull();
  });
});

describe('manifest', () => {
  it('builds entries with ids and chunk counts', () => {
    const manifest = buildManifest([
      { name: 'a.bin', size: CHUNK_BYTES * 2 + 5, mime: 'application/octet-stream' },
      { name: 'empty.txt', size: 0, mime: 'text/plain' },
    ]);
    expect(manifest.files).toEqual([
      { id: 0, name: 'a.bin', size: CHUNK_BYTES * 2 + 5, mime: 'application/octet-stream', chunks: 3 },
      { id: 1, name: 'empty.txt', size: 0, mime: 'text/plain', chunks: 0 },
    ]);
    expect(checkManifest(manifest).ok).toBe(true);
  });

  it('refuses a chunk count that does not match the size', () => {
    const check = checkManifest({
      type: 'manifest',
      files: [{ id: 0, name: 'a.bin', size: 10, mime: 'x', chunks: 5 }],
    });
    expect(check.ok).toBe(false);
  });

  it('refuses duplicate ids, bad sizes, and missing files', () => {
    expect(
      checkManifest({
        type: 'manifest',
        files: [
          { id: 0, name: 'a', size: 0, mime: 'x', chunks: 0 },
          { id: 0, name: 'b', size: 0, mime: 'x', chunks: 0 },
        ],
      }).ok,
    ).toBe(false);
    expect(
      checkManifest({
        type: 'manifest',
        files: [{ id: 0, name: 'a', size: -3, mime: 'x', chunks: 0 }],
      }).ok,
    ).toBe(false);
    expect(checkManifest({ type: 'manifest' }).ok).toBe(false);
    expect(checkManifest(null).ok).toBe(false);
  });
});

import { sanitizeName } from '../src/p2p/transfer/protocol';

describe('sanitizeName', () => {
  it('keeps only the last path segment', () => {
    expect(sanitizeName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeName('C:\\Users\\x\\movie.mkv')).toBe('movie.mkv');
  });

  it('strips control characters and replaces Windows-illegal ones', () => {
    expect(sanitizeName('a\u0007b:c*d?.txt')).toBe('ab_c_d_.txt');
  });

  it('prefixes Windows reserved names and never returns empty', () => {
    expect(sanitizeName('CON')).toBe('_CON');
    expect(sanitizeName('nul.txt')).toBe('_nul.txt');
    expect(sanitizeName('...')).toBe('file');
    expect(sanitizeName('')).toBe('file');
  });
});
