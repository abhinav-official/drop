/**
 * Relay transport (S4). Presents the same surface the transfer layer
 * uses on the direct data channel, so sendFiles and receiveFiles run
 * unchanged where direct fails. Frames stand sealed by S3 before
 * they reach this transport; the room forwards ciphertext.
 *
 * Backpressure is a credit window: the consuming side grants by
 * cumulative consumed count, batched, and unacked bytes report as
 * bufferedAmount. The S2 watermarks (pause over 4 MiB, resume at
 * 1 MiB) therefore work on the relay exactly as on the data channel.
 * The room enforces the same window, so this accounting is honesty,
 * not the only guard.
 */

import type { Role } from '../signaling/types';
import type { TransferChannel } from '../transfer/protocol';
import { unwrapRelayFrame, wrapRelayFrame } from './protocol';

/** Grant credit after this many consumed bytes. Small against the
 * 1 MiB low-water mark, so a draining sender never waits on a batch. */
export const CREDIT_BATCH_BYTES = 256 * 1024;

/** The slice of the signaling socket the relay needs. */
export interface RelayLink {
  sendBinary: (data: ArrayBuffer) => void;
  sendRelayCredit: (consumed: number) => void;
  onBinary: (handler: (data: ArrayBuffer) => void) => () => void;
  onRelayCredit: (handler: (consumed: number) => void) => () => void;
  onClose: (handler: () => void) => () => void;
}

/**
 * Adapter between the signaling client and the relay transport, the
 * same shape as signalingNotes for the peer. Handlers attach at
 * connect time; the transport may stand up later, so binary frames,
 * credit grants, and close queue here until it subscribes.
 *
 *   const relay = signalingRelayLink();
 *   const client = await connectSignaling(url, role, {
 *     ...link.handlers, ...relay.handlers,
 *     // Presence must reach both adapters:
 *     onPresence: (event) => {
 *       link.handlers.onPresence(event);
 *       relay.handlers.onPresence(event);
 *     },
 *   });
 *   relay.attach(client);
 *
 * Peer-left closes the relay channel (S5): without it, a sender
 * whose receiver vanished waits on credit forever and resume
 * never gets its disconnect.
 */
export function signalingRelayLink(): {
  link: RelayLink;
  handlers: {
    onBinary: (data: ArrayBuffer) => void;
    onRelayCredit: (consumed: number) => void;
    onPresence: (event: string) => void;
    onClose: () => void;
  };
  attach: (client: {
    sendBinary: (data: ArrayBuffer) => void;
    sendRelayCredit: (consumed: number) => void;
  }) => void;
} {
  let client: {
    sendBinary: (data: ArrayBuffer) => void;
    sendRelayCredit: (consumed: number) => void;
  } | null = null;
  const queuedSends: Array<() => void> = [];
  const binaryHandlers = new Set<(data: ArrayBuffer) => void>();
  const creditHandlers = new Set<(consumed: number) => void>();
  const closeHandlers = new Set<() => void>();
  const queuedBinary: ArrayBuffer[] = [];
  const queuedCredit: number[] = [];
  let closed = false;

  return {
    link: {
      sendBinary(data) {
        if (client) client.sendBinary(data);
        else queuedSends.push(() => client?.sendBinary(data));
      },
      sendRelayCredit(consumed) {
        if (client) client.sendRelayCredit(consumed);
        else queuedSends.push(() => client?.sendRelayCredit(consumed));
      },
      onBinary(handler) {
        binaryHandlers.add(handler);
        for (const data of queuedBinary.splice(0)) handler(data);
        return () => binaryHandlers.delete(handler);
      },
      onRelayCredit(handler) {
        creditHandlers.add(handler);
        for (const consumed of queuedCredit.splice(0)) handler(consumed);
        return () => creditHandlers.delete(handler);
      },
      onClose(handler) {
        if (closed) handler();
        else closeHandlers.add(handler);
        return () => closeHandlers.delete(handler);
      },
    },
    handlers: {
      onBinary(data) {
        if (binaryHandlers.size === 0) queuedBinary.push(data);
        else for (const handler of binaryHandlers) handler(data);
      },
      onRelayCredit(consumed) {
        if (creditHandlers.size === 0) queuedCredit.push(consumed);
        else for (const handler of creditHandlers) handler(consumed);
      },
      onPresence(event) {
        if (event !== 'peer-left' || closed) return;
        closed = true;
        for (const handler of closeHandlers) handler();
      },
      onClose() {
        closed = true;
        for (const handler of closeHandlers) handler();
      },
    },
    attach(connected) {
      client = connected;
      for (const send of queuedSends.splice(0)) send();
    },
  };
}

export class RelayTransport implements TransferChannel {
  readyState: string = 'open';
  bufferedAmountLowThreshold = 0;
  /** Resolves on the first credit grant: the peer stands on the relay. */
  readonly ready: Promise<void>;

  private sentBytes = 0;
  private consumedByPeer = 0;
  private receivedBytes = 0;
  private grantedBytes = 0;
  private handlers = new Map<string, Set<(event: never) => void>>();
  private unsubscribes: Array<() => void> = [];
  private resolveReady!: () => void;
  private rejectReady!: (error: Error) => void;
  private readySettled = false;

  constructor(
    readonly role: Role,
    private link: RelayLink,
  ) {
    this.ready = new Promise<void>((resolve, reject) => {
      this.resolveReady = resolve;
      this.rejectReady = reject;
    });
    this.ready.catch(() => undefined);

    this.unsubscribes.push(
      link.onBinary((data) => this.onInbound(data)),
      link.onRelayCredit((consumed) => this.onCredit(consumed)),
      link.onClose(() => this.onLinkClose()),
    );
    // Opening grant: window stands open, and the peer learns this
    // side stands on the relay. Consumed counts wrapped frame bytes,
    // the same count the room and the sender keep.
    this.grant(0);
  }

  /** Bytes sent but not yet credited as consumed by the peer. */
  get bufferedAmount(): number {
    return Math.max(0, this.sentBytes - this.consumedByPeer);
  }

  send(data: string | ArrayBuffer): void {
    if (this.readyState !== 'open') {
      throw new Error(`relay transport not open: ${this.readyState}`);
    }
    const frame = wrapRelayFrame(data);
    this.sentBytes += frame.byteLength;
    this.link.sendBinary(frame);
  }

  addEventListener(type: string, handler: (event: never) => void): void {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type)!.add(handler);
  }

  removeEventListener(type: string, handler: (event: never) => void): void {
    this.handlers.get(type)?.delete(handler);
  }

  close(): void {
    if (this.readyState === 'closed') return;
    this.readyState = 'closed';
    clearTimeout(this.grantTimer);
    for (const unsubscribe of this.unsubscribes.splice(0)) unsubscribe();
    if (!this.readySettled) {
      this.readySettled = true;
      this.rejectReady(new Error('relay transport closed before peer credit'));
    }
    this.emit('close', {});
  }

  private emit(type: string, event: unknown): void {
    for (const handler of this.handlers.get(type) ?? []) {
      (handler as (e: unknown) => void)(event);
    }
  }

  private grantTimer: ReturnType<typeof setTimeout> | undefined;

  private grant(consumed: number): void {
    this.grantedBytes = consumed;
    clearTimeout(this.grantTimer);
    this.grantTimer = undefined;
    try {
      this.link.sendRelayCredit(consumed);
    } catch {
      // Socket may already be gone; close handling stands elsewhere.
    }
  }

  /**
   * A partial batch at the end of a burst still grants, shortly
   * after: sender accounting then stands exact, never stuck a
   * batch behind the truth.
   */
  private scheduleGrant(): void {
    if (this.grantTimer) return;
    this.grantTimer = setTimeout(() => {
      this.grantTimer = undefined;
      if (this.readyState === 'open' && this.receivedBytes > this.grantedBytes) {
        this.grant(this.receivedBytes);
      }
    }, 50);
  }

  private onInbound(data: ArrayBuffer): void {
    if (this.readyState !== 'open') return;
    this.receivedBytes += data.byteLength;
    const unwrapped = unwrapRelayFrame(data);
    if (!unwrapped.ok) {
      this.emit('error', { message: unwrapped.message });
      this.close();
      return;
    }
    this.emit('message', { data: unwrapped.data });
    if (this.receivedBytes - this.grantedBytes >= CREDIT_BATCH_BYTES) {
      this.grant(this.receivedBytes);
    } else if (this.receivedBytes > this.grantedBytes) {
      this.scheduleGrant();
    }
  }

  private onCredit(consumed: number): void {
    if (!this.readySettled) {
      this.readySettled = true;
      this.resolveReady();
    }
    if (consumed <= this.consumedByPeer) return;
    const wasAbove = this.bufferedAmount > this.bufferedAmountLowThreshold;
    this.consumedByPeer = consumed;
    if (wasAbove && this.bufferedAmount <= this.bufferedAmountLowThreshold) {
      this.emit('bufferedamountlow', {});
    }
  }

  private onLinkClose(): void {
    this.close();
  }
}
