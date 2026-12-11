/**
 * Worker side of the signaling protocol. Frame shapes and validation
 * live in the app tree, shared with the client, so the two sides
 * cannot drift. This file adds the server's own frame builders.
 */

import type { ErrorCode, ErrorFrame, PresenceEvent, PresenceFrame } from '../../src/p2p/signaling/types';

export {
  checkClientFrame,
  isRole,
  otherRole,
  MAX_FRAME_BYTES,
  NOTE_TYPES,
} from '../../src/p2p/signaling/types';
export type { ClientFrame, Role } from '../../src/p2p/signaling/types';

export function errorFrame(code: ErrorCode, message: string): string {
  const frame: ErrorFrame = { type: 'error', code, message };
  return JSON.stringify(frame);
}

export function presenceFrame(event: PresenceEvent): string {
  const frame: PresenceFrame = { type: 'presence', event };
  return JSON.stringify(frame);
}
