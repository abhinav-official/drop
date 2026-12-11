/**
 * Sealed relay protocol (S4, D-003 option a). Shared by the browser
 * client and the drop-signal Worker, one source so the sides cannot
 * drift. The relay forwards binary frames unchanged to the other
 * peer; every frame it carries stands sealed by the S3 crypto layer,
 * so the room sees a room code, frame sizes, and ciphertext.
 *
 * Wire rules:
 * - Text frames: signaling notes and relay control (relay-credit).
 * - Binary frames: relay data. First byte is a client tag: 0 for a
 *   text frame of the transfer protocol, 1 for a binary frame. The
 *   room never parses past size and counters.
 * - Credit window bounds bytes in flight per direction. The receiver
 *   grants by cumulative consumed count; the room enforces.
 */

import type { RelayCreditFrame, Role } from '../signaling/types';

export type { RelayCreditFrame };

/** Tag byte: the payload is a UTF-8 text frame (proof, clear error). */
export const RELAY_TAG_TEXT = 0;
/** Tag byte: the payload is a binary frame (sealed manifest/chunk/...). */
export const RELAY_TAG_BINARY = 1;

/**
 * Hard cap on one relayed binary frame. A sealed 64 KiB chunk stands
 * at 65,569 bytes plus tag; a sealed manifest can reach the
 * 200,000-byte manifest cap plus seal overhead, so the cap clears
 * both with room to spare and nothing more.
 */
export const MAX_RELAY_FRAME_BYTES = 256 * 1024;

/** Bytes allowed in flight per direction before credit must land. */
export const RELAY_WINDOW_BYTES = 4 * 1024 * 1024;
/**
 * Enforcement slack past the window. The sender transport pauses at
 * the D-005 high-water mark, so honest senders never reach this; it
 * exists so a broken or hostile sender dies at the room, not at the
 * receiver's memory.
 */
export const RELAY_WINDOW_SLACK_BYTES = 1 * 1024 * 1024;

/**
 * Relayed bytes allowed per room, both directions together. A 700 MB
 * film fits eleven times over. Past the cap the room refuses and
 * closes, so an abuse loop burns one room, not the account quota.
 */
export const MAX_RELAY_BYTES_PER_ROOM = 8 * 1024 * 1024 * 1024;

export type CreditCheck =
  | { ok: true; frame: RelayCreditFrame }
  | { ok: false; message: string };

/** Validate one relay-credit frame. Pure: no socket, no state. */
export function checkRelayCredit(value: unknown): CreditCheck {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, message: 'relay-credit frame is not an object' };
  }
  const consumed = (value as { consumed?: unknown }).consumed;
  if (!Number.isSafeInteger(consumed) || (consumed as number) < 0) {
    return { ok: false, message: 'relay-credit consumed is bad' };
  }
  return { ok: true, frame: { type: 'relay-credit', consumed: consumed as number } };
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Wrap one transfer frame for the relay. Tag byte plus payload. */
export function wrapRelayFrame(data: string | ArrayBuffer): ArrayBuffer {
  if (typeof data === 'string') {
    const payload = encoder.encode(data);
    const frame = new Uint8Array(1 + payload.byteLength);
    frame[0] = RELAY_TAG_TEXT;
    frame.set(payload, 1);
    return frame.buffer;
  }
  const frame = new Uint8Array(1 + data.byteLength);
  frame[0] = RELAY_TAG_BINARY;
  frame.set(new Uint8Array(data), 1);
  return frame.buffer;
}

export type UnwrappedFrame =
  | { ok: true; data: string | ArrayBuffer }
  | { ok: false; message: string };

/** Unwrap one relayed frame back to the transfer frame it carries. */
export function unwrapRelayFrame(data: ArrayBuffer): UnwrappedFrame {
  if (data.byteLength < 1) return { ok: false, message: 'relay frame is empty' };
  const frame = new Uint8Array(data);
  if (frame[0] === RELAY_TAG_TEXT) {
    return { ok: true, data: decoder.decode(frame.subarray(1)) };
  }
  if (frame[0] === RELAY_TAG_BINARY) {
    return { ok: true, data: data.slice(1) };
  }
  return { ok: false, message: `unknown relay frame tag: ${frame[0]}` };
}

/** Why the room refused a binary frame. Null means relay it. */
export type RelayRefusal = 'frame-too-large' | 'relay-window' | 'relay-cap';

export interface RelayDirectionState {
  /** Bytes forwarded from this role, whole room life. */
  relayed: number;
  /** Cumulative consumed count granted by the receiving role. */
  consumed: number;
}

export interface RelayAccountantState {
  sender: RelayDirectionState;
  receiver: RelayDirectionState;
}

/**
 * Per-room relay accounting: window, counters, cap. Pure state
 * machine; the Room object holds one per room and persists its state
 * in socket attachments so hibernation cannot reset the cap.
 */
export class RelayAccountant {
  private state: RelayAccountantState;

  constructor(
    state?: RelayAccountantState,
    private readonly windowBytes = RELAY_WINDOW_BYTES,
    private readonly slackBytes = RELAY_WINDOW_SLACK_BYTES,
    private readonly roomCapBytes = MAX_RELAY_BYTES_PER_ROOM,
    private readonly maxFrameBytes = MAX_RELAY_FRAME_BYTES,
  ) {
    this.state = state ?? {
      sender: { relayed: 0, consumed: 0 },
      receiver: { relayed: 0, consumed: 0 },
    };
  }

  /** Snapshot for persistence in a socket attachment. */
  snapshot(): RelayAccountantState {
    return {
      sender: { ...this.state.sender },
      receiver: { ...this.state.receiver },
    };
  }

  /** Bytes forwarded from a role but not yet credited as consumed. */
  inFlight(role: Role): number {
    const dir = this.state[role];
    return Math.max(0, dir.relayed - dir.consumed);
  }

  /** Total relayed bytes, both directions. */
  totalRelayed(): number {
    return this.state.sender.relayed + this.state.receiver.relayed;
  }

  /**
   * Judge one binary frame from a role. On success the frame counts
   * as relayed; the caller forwards it. On refusal nothing counts.
   */
  accept(role: Role, byteLength: number): RelayRefusal | null {
    if (byteLength > this.maxFrameBytes) return 'frame-too-large';
    if (this.totalRelayed() + byteLength > this.roomCapBytes) return 'relay-cap';
    if (this.inFlight(role) + byteLength > this.windowBytes + this.slackBytes) {
      return 'relay-window';
    }
    this.state[role].relayed += byteLength;
    return null;
  }

  /**
   * Apply a credit grant. `from` is the consuming role; the grant
   * frees window for the other role's direction. Grants stand
   * monotonic and never past what was relayed. Returns false on a
   * grant that breaks either rule; state stands unchanged.
   */
  grant(from: Role, consumed: number): boolean {
    const dir = this.state[from === 'sender' ? 'receiver' : 'sender'];
    if (!Number.isSafeInteger(consumed) || consumed < 0) return false;
    if (consumed < dir.consumed || consumed > dir.relayed) return false;
    dir.consumed = consumed;
    return true;
  }
}
