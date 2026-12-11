import { describe, expect, it } from 'vitest';
import { ChunkRanges } from '../src/p2p/transfer/ranges';
import { memorySinkFactory } from '../src/p2p/transfer/sink';
import { memoryResumeStore } from '../src/p2p/transfer/resume-store';
import type { ManifestFile } from '../src/p2p/transfer/protocol';

describe('chunk ranges', () => {
  it('merges, counts, and reports missing', () => {
    const ranges = new ChunkRanges();
    expect(ranges.add(2)).toBe(true);
    expect(ranges.add(2)).toBe(false);
    ranges.add(0);
    ranges.add(1);
    ranges.add(5);
    expect(ranges.count).toBe(4);
    expect(ranges.toJSON()).toEqual([
      [0, 3],
      [5, 6],
    ]);
    expect(ranges.missing(8)).toEqual([
      [3, 5],
      [6, 8],
    ]);
    expect(ranges.complete(8)).toBe(false);
    ranges.addRange(3, 8);
    expect(ranges.complete(8)).toBe(true);
    expect(ranges.count).toBe(8);
  });

  it('counts held bytes with a short last chunk', () => {
    const ranges = new ChunkRanges([[0, 2]]);
    // 100-byte chunks, 250-byte file: chunks 0 and 1 hold 200.
    expect(ranges.bytesHeld(250, 100)).toBe(200);
    ranges.add(2);
    expect(ranges.bytesHeld(250, 100)).toBe(250);
    expect(ranges.coveredEnd(250, 100)).toBe(250);
  });

  it('parses wire ranges and refuses junk', () => {
    expect(ChunkRanges.parse([[0, 3], [5, 6]], 8)?.count).toBe(4);
    expect(ChunkRanges.parse('nope', 8)).toBeNull();
    expect(ChunkRanges.parse([[0, 99]], 8)).toBeNull();
    expect(ChunkRanges.parse([[-1, 2]], 8)).toBeNull();
    expect(ChunkRanges.parse([[3, 3]], 8)).toBeNull();
    expect(ChunkRanges.parse([[0]], 8)).toBeNull();
  });
});

const entry: ManifestFile = {
  id: 0,
  name: 'film.mkv',
  size: 10,
  mime: 'video/x-matroska',
  chunks: 1,
};

describe('memory sink', () => {
  it('writes at offsets out of order and reads back', async () => {
    const factory = memorySinkFactory();
    const { sink, ref } = await factory.open(entry, { existing: false });
    await sink.write(5, new Uint8Array([5, 6, 7, 8, 9]));
    await sink.write(0, new Uint8Array([0, 1, 2, 3, 4]));
    expect(await sink.size()).toBe(10);
    expect([...(await sink.read(0, 10))]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    await sink.suspend();

    // Same factory, existing: the partial stands for resume.
    const reopened = await factory.open(entry, { existing: true, ref });
    expect(await reopened.sink.size()).toBe(10);
    const blob = await reopened.sink.finish();
    expect(blob?.size).toBe(10);

    // Discard clears the partial.
    await reopened.sink.discard();
    expect(await reopened.sink.size()).toBe(0);
  });

  it('a fresh factory holds nothing: reload loses memory partials', async () => {
    const fresh = memorySinkFactory();
    const { sink } = await fresh.open(entry, { existing: true, ref: 'film.mkv:10' });
    expect(await sink.size()).toBe(0);
  });
});

describe('resume store', () => {
  it('round-trips a record and clears it', async () => {
    const store = memoryResumeStore();
    expect(await store.load('ABC123')).toBeNull();
    await store.save({
      code: 'ABC123',
      updatedAt: 1,
      files: [
        {
          name: 'film.mkv',
          size: 10,
          mime: 'video/x-matroska',
          ranges: [[0, 1]],
          sinkKind: 'opfs',
          ref: 'ABC123-film.mkv',
        },
      ],
    });
    const loaded = await store.load('ABC123');
    expect(loaded?.files[0].ranges).toEqual([[0, 1]]);
    await store.clear('ABC123');
    expect(await store.load('ABC123')).toBeNull();
  });
});
