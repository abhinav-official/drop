/**
 * Per-file progress for the interface: one row per file in the set,
 * state waiting, moving, or done. Pure reducer functions; the
 * transfer layer feeds them, the panels render them. A photographer
 * sending a whole shoot sees every file land, not one bare percent.
 */

export type FileProgressState = 'waiting' | 'moving' | 'done';

export interface FileProgress {
  id: number;
  name: string;
  size: number;
  /** Bytes done for this file, resumed bytes included. */
  doneBytes: number;
  state: FileProgressState;
}

export interface FileProgressSeed {
  id: number;
  name: string;
  size: number;
  doneBytes?: number;
}

function stateFor(size: number, doneBytes: number): FileProgressState {
  if (doneBytes >= size) return 'done';
  if (doneBytes > 0) return 'moving';
  return 'waiting';
}

/** Build the list from picked files (sender) or the manifest (receiver). */
export function initFileProgress(seeds: FileProgressSeed[]): FileProgress[] {
  return seeds.map((seed) => {
    const doneBytes = Math.min(seed.size, Math.max(0, seed.doneBytes ?? 0));
    return {
      id: seed.id,
      name: seed.name,
      size: seed.size,
      doneBytes,
      state: stateFor(seed.size, doneBytes),
    };
  });
}

export interface FileProgressUpdate {
  id: number;
  /** Bytes done for this file now. Never moves backwards. */
  doneBytes: number;
  /** Force the done state (receiver file-complete, session end). */
  complete?: boolean;
}

/**
 * Apply one progress update. Returns the same array where nothing
 * changed, so callers can skip a render. Unknown ids stand ignored:
 * a stale frame never invents a row.
 */
export function applyFileProgress(
  files: FileProgress[],
  update: FileProgressUpdate,
): FileProgress[] {
  const index = files.findIndex((file) => file.id === update.id);
  if (index < 0) return files;
  const file = files[index];
  const doneBytes = update.complete
    ? file.size
    : Math.min(file.size, Math.max(file.doneBytes, update.doneBytes));
  const state = stateFor(file.size, doneBytes);
  if (doneBytes === file.doneBytes && state === file.state) return files;
  const next = files.slice();
  next[index] = { ...file, doneBytes, state };
  return next;
}

/** Mark every file done (session finished clean). */
export function completeFileProgress(files: FileProgress[]): FileProgress[] {
  if (files.every((file) => file.state === 'done')) return files;
  return files.map((file) => ({
    ...file,
    doneBytes: file.size,
    state: 'done' as const,
  }));
}

/**
 * A hash-failed partial restarted clean: named files go back to
 * waiting with zero bytes, the rest stand untouched.
 */
export function restartFileProgress(
  files: FileProgress[],
  names: string[],
): FileProgress[] {
  const wanted = new Set(names);
  if (!files.some((file) => wanted.has(file.name))) return files;
  return files.map((file) =>
    wanted.has(file.name)
      ? { ...file, doneBytes: 0, state: 'waiting' as const }
      : file,
  );
}

export function totalSize(files: Array<{ size: number }>): number {
  return files.reduce((sum, file) => sum + file.size, 0);
}
