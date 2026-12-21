import { describe, it, expect } from 'vitest';
import {
  deriveTabLock,
  isTransferBusy,
  type BusyInput,
} from '../src/hooks/useBeforeUnload';

const idle: BusyInput = {
  sendKind: 'idle',
  directSendKind: 'idle',
  directReceiveKind: 'none',
  receiveDownloading: false,
};

describe('isTransferBusy', () => {
  it('stands down on an idle page', () => {
    expect(isTransferBusy(idle)).toBe(false);
  });

  it('arms during a code upload', () => {
    expect(isTransferBusy({ ...idle, sendKind: 'sending' })).toBe(true);
  });

  it('arms during a direct send, waiting or transferring', () => {
    expect(isTransferBusy({ ...idle, directSendKind: 'active' })).toBe(true);
  });

  it('arms during a direct receive', () => {
    expect(isTransferBusy({ ...idle, directReceiveKind: 'active' })).toBe(
      true,
    );
  });

  it('arms during a code download', () => {
    expect(isTransferBusy({ ...idle, receiveDownloading: true })).toBe(true);
  });

  it('stands down on done and error states', () => {
    expect(
      isTransferBusy({
        sendKind: 'done',
        directSendKind: 'done',
        directReceiveKind: 'done',
        receiveDownloading: false,
      }),
    ).toBe(false);
    expect(
      isTransferBusy({
        sendKind: 'error',
        directSendKind: 'error',
        directReceiveKind: 'error',
        receiveDownloading: false,
      }),
    ).toBe(false);
  });

  it('stands down before accept on direct receive', () => {
    expect(isTransferBusy({ ...idle, directReceiveKind: 'preview' })).toBe(
      false,
    );
    expect(isTransferBusy({ ...idle, directReceiveKind: 'ready' })).toBe(
      false,
    );
  });
});

describe('deriveTabLock', () => {
  it('shows nothing when idle', () => {
    expect(deriveTabLock(idle)).toBeNull();
  });

  it('shows waiting copy before direct bytes move', () => {
    expect(
      deriveTabLock({
        ...idle,
        directSendKind: 'active',
        directSendPhase: 'waiting',
        directSendPercent: 0,
      }),
    ).toEqual({ mode: 'waiting', percent: null });
    expect(
      deriveTabLock({
        ...idle,
        directReceiveKind: 'active',
        directReceivePhase: 'connecting',
      }),
    ).toEqual({ mode: 'waiting', percent: null });
  });

  it('shows locked copy with percent during direct transfer', () => {
    expect(
      deriveTabLock({
        ...idle,
        directSendKind: 'active',
        directSendPhase: 'transferring',
        directSendPercent: 42,
      }),
    ).toEqual({ mode: 'transfer', percent: 42 });
    expect(
      deriveTabLock({
        ...idle,
        directReceiveKind: 'active',
        directReceivePhase: 'transferring',
        directReceivePercent: 7,
      }),
    ).toEqual({ mode: 'transfer', percent: 7 });
  });

  it('shows locked copy for code upload and download', () => {
    expect(
      deriveTabLock({ ...idle, sendKind: 'sending', uploadPercent: 63 }),
    ).toEqual({ mode: 'transfer', percent: 63 });
    expect(
      deriveTabLock({ ...idle, receiveDownloading: true, downloadPercent: 18 }),
    ).toEqual({ mode: 'transfer', percent: 18 });
  });

  it('prefers the direct session over a code transfer', () => {
    expect(
      deriveTabLock({
        sendKind: 'sending',
        directSendKind: 'active',
        directReceiveKind: 'none',
        receiveDownloading: false,
        directSendPhase: 'waiting',
        uploadPercent: 90,
      }),
    ).toEqual({ mode: 'waiting', percent: null });
  });
});
