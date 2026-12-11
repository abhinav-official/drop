/**
 * Received chunk ranges (S5). The receiver tracks which chunk
 * indexes stand on disk as merged [start, end) index ranges. The
 * same shape rides the sealed resume frame and the persisted
 * record, so a 700 MB file (about 11,200 chunks) describes its
 * progress in a handful of pairs while the transfer stands ordered.
 */

export type ChunkRange = readonly [start: number, end: number];

/** Cap on ranges from the wire or the store; past it, state is junk. */
export const MAX_RANGES = 10_000;

export class ChunkRanges {
  private ranges: Array<[number, number]> = [];
  private held = 0;

  constructor(ranges: Iterable<ChunkRange> = []) {
    for (const [start, end] of ranges) this.addRange(start, end);
  }

  /** Total chunk indexes held. */
  get count(): number {
    return this.held;
  }

  has(index: number): boolean {
    return this.ranges.some(([start, end]) => index >= start && index < end);
  }

  /** Add one index. Returns false when it already stood held. */
  add(index: number): boolean {
    if (this.has(index)) return false;
    this.addRange(index, index + 1);
    return true;
  }

  addRange(start: number, end: number): void {
    if (end <= start) return;
    const next: Array<[number, number]> = [];
    let mergedStart = start;
    let mergedEnd = end;
    let added = end - start;
    for (const [s, e] of this.ranges) {
      if (e < mergedStart || s > mergedEnd) {
        next.push([s, e]);
      } else {
        // Overlap or touch: merge, and do not double-count the overlap.
        const overlap = Math.min(e, mergedEnd) - Math.max(s, mergedStart);
        if (overlap > 0) added -= overlap;
        mergedStart = Math.min(mergedStart, s);
        mergedEnd = Math.max(mergedEnd, e);
      }
    }
    next.push([mergedStart, mergedEnd]);
    next.sort((a, b) => a[0] - b[0]);
    this.ranges = next;
    this.held += added;
  }

  /** Ranges inside [0, totalChunks) not yet held, in order. */
  missing(totalChunks: number): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    let cursor = 0;
    for (const [start, end] of this.ranges) {
      if (start > cursor) out.push([cursor, Math.min(start, totalChunks)]);
      cursor = Math.max(cursor, end);
      if (cursor >= totalChunks) return out.filter(([s, e]) => e > s);
    }
    if (cursor < totalChunks) out.push([cursor, totalChunks]);
    return out.filter(([s, e]) => e > s);
  }

  /** True when every index in [0, totalChunks) stands held. */
  complete(totalChunks: number): boolean {
    return totalChunks === 0 || (this.ranges.length === 1 && this.ranges[0][0] === 0 && this.ranges[0][1] >= totalChunks);
  }

  /** Payload bytes held, given the file size and chunk size. */
  bytesHeld(size: number, chunkBytes: number): number {
    let bytes = 0;
    for (const [start, end] of this.ranges) {
      const from = start * chunkBytes;
      const to = Math.min(end * chunkBytes, size);
      if (to > from) bytes += to - from;
    }
    return bytes;
  }

  /** Highest byte offset covered, 0 when empty. Sparse-sink check. */
  coveredEnd(size: number, chunkBytes: number): number {
    if (this.ranges.length === 0) return 0;
    const end = this.ranges[this.ranges.length - 1][1];
    return Math.min(end * chunkBytes, size);
  }

  clear(): void {
    this.ranges = [];
    this.held = 0;
  }

  toJSON(): Array<[number, number]> {
    return this.ranges.map(([s, e]) => [s, e]);
  }

  /**
   * Parse ranges from the wire or the store. Returns null on junk:
   * not an array, bad pairs, negative, past the chunk count, or too
   * many ranges. Callers treat null as no resume state.
   */
  static parse(value: unknown, totalChunks: number): ChunkRanges | null {
    if (!Array.isArray(value) || value.length > MAX_RANGES) return null;
    const parsed = new ChunkRanges();
    for (const entry of value) {
      if (!Array.isArray(entry) || entry.length !== 2) return null;
      const [start, end] = entry as [unknown, unknown];
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return null;
      const s = start as number;
      const e = end as number;
      if (s < 0 || e <= s || e > totalChunks) return null;
      parsed.addRange(s, e);
    }
    return parsed;
  }
}
