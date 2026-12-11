/**
 * Signaling client. Connects to a room on drop-signal, declares a role,
 * swaps connection notes with the other peer, then steps out.
 * The secret is never a parameter here: it cannot leak into a frame.
 *
 * S4 rides the same socket: binary frames carry sealed relay data and
 * relay-credit frames carry flow control. One socket, one role.
 */

import type { ErrorFrame, NoteFrame, NoteType, PresenceEvent, Role, ServerFrame } from './types';
import { NOTE_TYPES } from './types';

export interface SignalingHandlers {
  onNote: (note: NoteFrame) => void;
  onPresence?: (event: PresenceEvent) => void;
  onError?: (error: ErrorFrame) => void;
  onClose?: () => void;
  /** Sealed relay frame from the other peer, unchanged. */
  onBinary?: (data: ArrayBuffer) => void;
  /** Flow-control grant from the consuming peer, via the room. */
  onRelayCredit?: (consumed: number) => void;
}

export interface SignalingClient {
  readonly role: Role;
  sendNote: (type: NoteType, data?: unknown) => void;
  /** Send one sealed relay frame. The room forwards it unchanged. */
  sendBinary: (data: ArrayBuffer) => void;
  /** Grant relay window: cumulative bytes consumed so far. */
  sendRelayCredit: (consumed: number) => void;
  close: () => void;
}

/** `wss://signal.example` + code -> `wss://signal.example/room/ABC234` */
export function roomUrl(base: string, code: string): string {
  return `${base.replace(/\/$/, '')}/room/${code.toUpperCase()}`;
}

export function connectSignaling(
  url: string,
  role: Role,
  handlers: SignalingHandlers,
): Promise<SignalingClient> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    socket.binaryType = 'arraybuffer';
    let settled = false;

    const client: SignalingClient = {
      role,
      sendNote(type, data) {
        if (!(NOTE_TYPES as readonly string[]).includes(type)) {
          throw new Error(`note type not allowed: ${type}`);
        }
        const frame: NoteFrame = data === undefined ? { type } : { type, data };
        socket.send(JSON.stringify(frame));
      },
      sendBinary(data) {
        socket.send(data);
      },
      sendRelayCredit(consumed) {
        socket.send(JSON.stringify({ type: 'relay-credit', consumed }));
      },
      close() {
        socket.close(1000, 'done');
      },
    };

    socket.addEventListener('open', () => {
      socket.send(JSON.stringify({ type: 'hello', role }));
    });

    socket.addEventListener('message', (event) => {
      if (event.data instanceof ArrayBuffer) {
        handlers.onBinary?.(event.data);
        return;
      }
      let frame: ServerFrame;
      try {
        frame = JSON.parse(String(event.data)) as ServerFrame;
      } catch {
        return;
      }
      if (frame.type === 'presence') {
        handlers.onPresence?.(frame.event);
        // The first presence frame is the room's answer to our hello:
        // the role stands, and we know whether the peer is already here.
        if (!settled && (frame.event === 'peer-present' || frame.event === 'peer-absent')) {
          settled = true;
          resolve(client);
        }
      } else if (frame.type === 'relay-credit') {
        handlers.onRelayCredit?.(frame.consumed);
      } else if (frame.type === 'error') {
        handlers.onError?.(frame);
        if (!settled) {
          settled = true;
          reject(new Error(`signaling refused: ${frame.code}`));
        }
      } else {
        handlers.onNote(frame);
      }
    });

    socket.addEventListener('close', () => {
      handlers.onClose?.();
      if (!settled) {
        settled = true;
        reject(new Error('signaling socket closed before hello was answered'));
      }
    });

    socket.addEventListener('error', () => {
      if (!settled) {
        settled = true;
        reject(new Error('signaling socket error'));
      }
    });
  });
}
