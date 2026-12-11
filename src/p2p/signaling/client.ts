/**
 * Signaling client. Connects to a room on drop-signal, declares a role,
 * swaps connection notes with the other peer, then steps out.
 * The secret is never a parameter here: it cannot leak into a frame.
 *
 * Notes only. File bytes never ride this socket (D-007).
 */

import type { ErrorFrame, NoteFrame, NoteType, PresenceEvent, Role, ServerFrame } from './types';
import { NOTE_TYPES } from './types';

export interface SignalingHandlers {
  onNote: (note: NoteFrame) => void;
  onPresence?: (event: PresenceEvent) => void;
  onError?: (error: ErrorFrame) => void;
  onClose?: () => void;
}

export interface SignalingClient {
  readonly role: Role;
  sendNote: (type: NoteType, data?: unknown) => void;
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
      close() {
        socket.close(1000, 'done');
      },
    };

    socket.addEventListener('open', () => {
      socket.send(JSON.stringify({ type: 'hello', role }));
    });

    socket.addEventListener('message', (event) => {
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
