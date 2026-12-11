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
  /** True where the Code road can hold the file. */
  canCode: boolean;
  /** Plain reason Code stands disabled, where it does. */
  codeDisabledReason: string | null;
  /** True where the user's pick overrode the default. */
  overridden: boolean;
}

export function decideMode(size: number, choice?: SendMode | null): ModeDecision {
  const canCode = size <= CODE_MAX_BYTES;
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
      : 'Code holds up to 100 MB. This file goes direct.',
    overridden: choice != null && mode !== defaultMode,
  };
}
