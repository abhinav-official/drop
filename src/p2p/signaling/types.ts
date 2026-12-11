/**
 * Signaling frame shapes, shared by the browser client and the
 * drop-signal Worker. One source, so the two sides cannot drift.
 *
 * The server sees room codes and connection notes only. File names,
 * the secret, and file bytes never enter a frame.
 */

export type Role = 'sender' | 'receiver';

export const NOTE_TYPES = ['offer', 'answer', 'ice', 'bye'] as const;
export type NoteType = (typeof NOTE_TYPES)[number];

/** Hard cap on one frame. Connection notes sit far below this line. */
export const MAX_FRAME_BYTES = 64 * 1024;

export interface HelloFrame {
  type: 'hello';
  role: Role;
}

export interface NoteFrame {
  type: NoteType;
  /** Opaque to the server: SDP text for offer/answer, candidate for ice. */
  data?: unknown;
}

export type PresenceEvent = 'peer-present' | 'peer-absent' | 'peer-joined' | 'peer-left';

export interface PresenceFrame {
  type: 'presence';
  event: PresenceEvent;
}

export type ErrorCode =
  | 'role-taken'
  | 'expected-hello'
  | 'bad-frame'
  | 'frame-too-large'
  | 'type-not-allowed'
  | 'peer-absent';

export interface ErrorFrame {
  type: 'error';
  code: ErrorCode;
  message: string;
}

export type ClientFrame = HelloFrame | NoteFrame;
export type ServerFrame = NoteFrame | PresenceFrame | ErrorFrame;

export function isRole(value: unknown): value is Role {
  return value === 'sender' || value === 'receiver';
}

export function otherRole(role: Role): Role {
  return role === 'sender' ? 'receiver' : 'sender';
}

export type FrameCheck =
  | { ok: true; frame: ClientFrame }
  | { ok: false; code: ErrorCode; message: string };

const encoder = new TextEncoder();

export function frameByteLength(text: string): number {
  return encoder.encode(text).length;
}

/**
 * Validate one raw text frame from a client. Pure: no socket, no state.
 * The Worker runs this on every frame; the tests run it directly.
 */
export function checkClientFrame(text: string): FrameCheck {
  if (frameByteLength(text) > MAX_FRAME_BYTES) {
    return { ok: false, code: 'frame-too-large', message: `frame over ${MAX_FRAME_BYTES} bytes` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, code: 'bad-frame', message: 'frame is not JSON' };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, code: 'bad-frame', message: 'frame is not an object' };
  }
  const type = (parsed as { type?: unknown }).type;
  if (type === 'hello') {
    const role = (parsed as { role?: unknown }).role;
    if (!isRole(role)) {
      return { ok: false, code: 'bad-frame', message: 'hello needs role sender or receiver' };
    }
    return { ok: true, frame: { type: 'hello', role } };
  }
  if (typeof type === 'string' && (NOTE_TYPES as readonly string[]).includes(type)) {
    return { ok: true, frame: parsed as NoteFrame };
  }
  return { ok: false, code: 'type-not-allowed', message: `note type not allowed: ${String(type)}` };
}
