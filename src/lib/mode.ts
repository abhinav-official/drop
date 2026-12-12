/**
 * Hybrid switch (S6, D-006 proposal in the S6 plan): the user picks
 * the road, a smart default picks first.
 *
 * - Code: upload to R2, 6-letter code, receiver comes within
 *   24 hours. Holds up to 100 MiB.
 * - Direct: browser to browser over P2P, nothing stored, both
 *   sides online at once, full link carries the secret. No size
 *   cap from us.
 *
 * Smart default: above 25 MiB Direct, at or below Code. Above the
 * Code cap the choice collapses: Direct stands alone, with reason.
 */

export type SendMode = 'code' | 'direct';

/** R2 road cap, matches the upload function. */
export const CODE_MAX_BYTES = 100 * 1024 * 1024;

/** Smart-default line: above this, Direct stands preselected. */
export const DIRECT_DEFAULT_MIN_BYTES = 25 * 1024 * 1024;

export interface ModeDecision {
  /** The road the send will take. */
  mode: SendMode;
  /** What the smart default alone would pick. */
  defaultMode: SendMode;
  /** True where the Code road can hold the set. */
  canCode: boolean;
  /** Plain reason Code stands disabled, where it does. */
  codeDisabledReason: string | null;
  /** Plain reason the default stands suggested. */
  suggestedReason: string;
  /** True where the user's pick overrode the default. */
  overridden: boolean;
  /** Files in the picked set. */
  fileCount: number;
  /** Total bytes across the set; the size line reads this. */
  totalBytes: number;
}

/**
 * Decide on the whole set: total size against the line, and file
 * count against the Code road. Code carries one file; Direct
 * carries the set. Many files never drop silently: Code stands
 * disabled with the reason in plain words.
 */
export function decideMode(
  size: number,
  choice?: SendMode | null,
  fileCount = 1,
): ModeDecision {
  const canCode = size <= CODE_MAX_BYTES && fileCount <= 1;
  const defaultMode: SendMode =
    !canCode || size > DIRECT_DEFAULT_MIN_BYTES ? 'direct' : 'code';
  const wanted = choice ?? defaultMode;
  const mode: SendMode = wanted === 'code' && !canCode ? 'direct' : wanted;
  return {
    mode,
    defaultMode,
    canCode,
    codeDisabledReason: canCode
      ? null
      : fileCount > 1
        ? `Code takes one file only. Direct takes all ${fileCount} files.`
        : 'Code holds up to 100 MB. This file goes Direct, with no size limit.',
    suggestedReason:
      fileCount > 1
        ? `Direct takes all ${fileCount} files in one go.`
        : size > CODE_MAX_BYTES
          ? 'Above 100 MB, Direct has no size limit.'
          : size > DIRECT_DEFAULT_MIN_BYTES
            ? 'Above 25 MB, Direct has no size limit and stores nothing.'
            : 'At or under 25 MB, Code lets the receiver come later.',
    overridden: choice != null && mode !== defaultMode,
    fileCount,
    totalBytes: size,
  };
}

/** Decide from the picked files themselves: total size, real count. */
export function decideModeForFiles(
  files: Array<{ size: number }>,
  choice?: SendMode | null,
): ModeDecision {
  const total = files.reduce((sum, file) => sum + file.size, 0);
  return decideMode(total, choice, files.length);
}
