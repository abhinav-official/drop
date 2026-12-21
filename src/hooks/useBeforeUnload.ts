import { useEffect } from 'react';

/**
 * Tab-close guard. Direct mode stores nothing: the file lives in
 * the tab, so closing the tab mid-transfer stops the transfer.
 * The guard arms only in live states (waiting or transferring),
 * never on an idle page. Modern browsers show their own dialog;
 * custom text does not show, so none is promised.
 */

export interface BusyInput {
  /** Code send state kind: idle, sending, done, error. */
  sendKind: string;
  /** Direct send state kind: idle, active, done, error. */
  directSendKind: string;
  /** Direct receive state kind: none, ready, preview, active, done, error. */
  directReceiveKind: string;
  /** Code receive download in flight. */
  receiveDownloading: boolean;
}

/** True while closing the tab would kill live work. */
export function isTransferBusy(input: BusyInput): boolean {
  return (
    input.sendKind === 'sending' ||
    input.directSendKind === 'active' ||
    input.directReceiveKind === 'active' ||
    input.receiveDownloading
  );
}

export type TabLockMode = 'waiting' | 'transfer';

export interface TabLockInput extends BusyInput {
  /** Direct phase while active: waiting, connecting, transferring. */
  directSendPhase?: string | null;
  directReceivePhase?: string | null;
  directSendPercent?: number | null;
  directReceivePercent?: number | null;
  uploadPercent?: number | null;
  downloadPercent?: number | null;
}

export interface TabLockState {
  mode: TabLockMode;
  percent: number | null;
}

/**
 * Chip state for the visible tab-lock warning. Waiting copy
 * before bytes move, locked copy during transfer. Null when
 * nothing live stands, so the chip never shows on an idle page.
 */
export function deriveTabLock(input: TabLockInput): TabLockState | null {
  if (input.directSendKind === 'active') {
    const moving = input.directSendPhase === 'transferring';
    return {
      mode: moving ? 'transfer' : 'waiting',
      percent: moving ? (input.directSendPercent ?? null) : null,
    };
  }
  if (input.directReceiveKind === 'active') {
    const moving = input.directReceivePhase === 'transferring';
    return {
      mode: moving ? 'transfer' : 'waiting',
      percent: moving ? (input.directReceivePercent ?? null) : null,
    };
  }
  if (input.sendKind === 'sending') {
    return { mode: 'transfer', percent: input.uploadPercent ?? null };
  }
  if (input.receiveDownloading) {
    return { mode: 'transfer', percent: input.downloadPercent ?? null };
  }
  return null;
}

/** Arm the browser close warning while busy; remove it after. */
export function useBeforeUnload(busy: boolean): void {
  useEffect(() => {
    if (!busy) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Legacy Chrome needs returnValue set to show the dialog.
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [busy]);
}
