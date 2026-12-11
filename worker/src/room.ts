/**
 * One Room object per room code (D-002).
 *
 * Holds at most two sockets: one sender, one receiver. Forwards
 * connection notes to the other peer only, unchanged. Signaling
 * only (D-007): no file bytes ever pass through this room, and
 * binary frames stand refused. Stores nothing: no file names, no
 * secret, no content, no history. State dies when both sockets
 * close.
 *
 * WebSocket Hibernation API: an idle room drops out of memory and
 * costs nothing. The role rides in the socket attachment, so it
 * survives hibernation; the tag marks the socket as a room member.
 */

import {
  checkClientFrame,
  errorFrame,
  otherRole,
  presenceFrame,
} from './protocol';
import type { Role } from './protocol';

interface Attachment {
  role: Role | null;
}

export class Room {
  constructor(private state: DurableObjectState) {}

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('expected websocket upgrade', { status: 426 });
    }
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.state.acceptWebSocket(server, ['room']);
    server.serializeAttachment({ role: null } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  private roleOf(ws: WebSocket): Role | null {
    const attachment = ws.deserializeAttachment() as Attachment | null;
    return attachment?.role ?? null;
  }

  private socketWithRole(role: Role, except?: WebSocket): WebSocket | null {
    for (const ws of this.state.getWebSockets('room')) {
      if (ws !== except && this.roleOf(ws) === role) return ws;
    }
    return null;
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const role = this.roleOf(ws);

    if (typeof message !== 'string') {
      ws.send(errorFrame('bad-frame', 'binary frames are not accepted; notes only'));
      return;
    }
    const check = checkClientFrame(message);
    if (!check.ok) {
      ws.send(errorFrame(check.code, check.message));
      return;
    }
    const frame = check.frame;

    if (role === null) {
      if (frame.type !== 'hello') {
        ws.send(errorFrame('expected-hello', 'first frame declares role sender or receiver'));
        ws.close(4002, 'expected hello');
        return;
      }
      if (this.socketWithRole(frame.role, ws)) {
        ws.send(errorFrame('role-taken', `room already has a ${frame.role}`));
        ws.close(4001, 'role taken');
        return;
      }
      ws.serializeAttachment({ role: frame.role } satisfies Attachment);
      const peer = this.socketWithRole(otherRole(frame.role), ws);
      ws.send(presenceFrame(peer ? 'peer-present' : 'peer-absent'));
      peer?.send(presenceFrame('peer-joined'));
      return;
    }

    if (frame.type === 'hello') {
      ws.send(errorFrame('bad-frame', 'role already declared'));
      return;
    }

    const peer = this.socketWithRole(otherRole(role), ws);
    if (!peer) {
      ws.send(errorFrame('peer-absent', 'the other peer is not in the room'));
      return;
    }
    // Forward the raw frame, unchanged. The server does not read the note.
    peer.send(message);
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    this.notifyPeerLeft(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.notifyPeerLeft(ws);
  }

  private notifyPeerLeft(ws: WebSocket): void {
    const role = this.roleOf(ws);
    if (!role) return;
    this.socketWithRole(otherRole(role), ws)?.send(presenceFrame('peer-left'));
  }
}
