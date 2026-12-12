import { describe, expect, it } from 'vitest';
import {
  applyFileProgress,
  completeFileProgress,
  initFileProgress,
  restartFileProgress,
  totalSize,
} from '../src/lib/file-progress';
import { decideModeForFiles } from '../src/lib/mode';

const MIB = 1024 * 1024;

describe('per-file progress reducer', () => {
  it('starts every file waiting, resumed bytes moving or done', () => {
    const files = initFileProgress([
      { id: 0, name: 'a.jpg', size: 100 },
      { id: 1, name: 'b.jpg', size: 200, doneBytes: 50 },
      { id: 2, name: 'c.jpg', size: 300, doneBytes: 300 },
      { id: 3, name: 'empty.txt', size: 0 },
    ]);
    expect(files.map((f) => f.state)).toEqual([
      'waiting',
      'moving',
      'done',
      'done',
    ]);
  });

  it('moves one file without touching the rest', () => {
    const files = initFileProgress([
      { id: 0, name: 'a.jpg', size: 100 },
      { id: 1, name: 'b.jpg', size: 200 },
    ]);
    const next = applyFileProgress(files, { id: 1, doneBytes: 80 });
    expect(next[0]).toBe(files[0]);
    expect(next[1]).toMatchObject({ doneBytes: 80, state: 'moving' });
    const done = applyFileProgress(next, { id: 1, doneBytes: 200 });
    expect(done[1].state).toBe('done');
  });

  it('never moves backwards and clamps past size', () => {
    const files = initFileProgress([{ id: 0, name: 'a.jpg', size: 100 }]);
    const mid = applyFileProgress(files, { id: 0, doneBytes: 60 });
    expect(applyFileProgress(mid, { id: 0, doneBytes: 10 })).toBe(mid);
    const over = applyFileProgress(mid, { id: 0, doneBytes: 999 });
    expect(over[0]).toMatchObject({ doneBytes: 100, state: 'done' });
  });

  it('complete flag settles a row; unknown ids invent nothing', () => {
    const files = initFileProgress([{ id: 0, name: 'a.jpg', size: 100 }]);
    expect(applyFileProgress(files, { id: 9, doneBytes: 5 })).toBe(files);
    const done = applyFileProgress(files, {
      id: 0,
      doneBytes: 0,
      complete: true,
    });
    expect(done[0]).toMatchObject({ doneBytes: 100, state: 'done' });
  });

  it('session end completes all; restart resets named files only', () => {
    const files = initFileProgress([
      { id: 0, name: 'a.jpg', size: 100, doneBytes: 100 },
      { id: 1, name: 'b.jpg', size: 200, doneBytes: 40 },
    ]);
    const all = completeFileProgress(files);
    expect(all.every((f) => f.state === 'done')).toBe(true);
    expect(completeFileProgress(all)).toBe(all);
    const restarted = restartFileProgress(all, ['b.jpg']);
    expect(restarted[0].state).toBe('done');
    expect(restarted[1]).toMatchObject({ doneBytes: 0, state: 'waiting' });
    expect(restartFileProgress(all, ['nope.jpg'])).toBe(all);
  });

  it('total size sums the set', () => {
    expect(totalSize([{ size: 5 }, { size: 7 }, { size: 0 }])).toBe(12);
  });
});

describe('mode decision on the set (multi-file)', () => {
  it('many small files go Direct: Code carries one file', () => {
    const d = decideModeForFiles([
      { size: 2 * MIB },
      { size: 3 * MIB },
      { size: 1 * MIB },
    ]);
    expect(d.mode).toBe('direct');
    expect(d.canCode).toBe(false);
    expect(d.fileCount).toBe(3);
    expect(d.totalBytes).toBe(6 * MIB);
    expect(d.codeDisabledReason).toMatch(/Code takes one file only/);
    expect(d.codeDisabledReason).toMatch(/all 3 files/);
  });

  it('a Code pick with many files falls back to Direct, never drops', () => {
    const d = decideModeForFiles([{ size: MIB }, { size: MIB }], 'code');
    expect(d.mode).toBe('direct');
  });

  it('total size reads the line: three files past 25 MiB suggest Direct', () => {
    const d = decideModeForFiles([
      { size: 20 * MIB },
      { size: 12 * MIB },
      { size: 8 * MIB },
    ]);
    expect(d.totalBytes).toBe(40 * MIB);
    expect(d.defaultMode).toBe('direct');
  });

  it('one small file still defaults to Code', () => {
    const d = decideModeForFiles([{ size: 5 * MIB }]);
    expect(d.mode).toBe('code');
    expect(d.canCode).toBe(true);
    expect(d.codeDisabledReason).toBeNull();
  });
});
