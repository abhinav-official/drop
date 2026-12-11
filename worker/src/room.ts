/**
 * One Room object per room code (D-002).
 *
 * Holds at most two sockets: one sender, one receiver. Relays
 * connection notes to the other peer only, unchanged. Since S4 it
 * also relays binary sealed frames where the direct path fails:
 * forwarded unchanged, credit-window enforced, byte counters capped.
 * Stores nothing: no file names, no secret, no content, no history.
 * The only relay state is counters. State dies when both sockets
 * close.
 *
 * WebSocket Hibernation API: an idle room drops out of memory and
 * costs nothing. The role and the relay counters ride in the socket
 * attachment, so they survive hibernation; the tag marks the socket
 * as a room member.
 */

import {
  RelayAccountant,
  checkClientFrame,
  errorFrame,
  otherRole,
  presenceFrame,
} from './protocol';
import type { RelayAccountantState, Role } from './protocol';

interface Attachment {
  role: Role | null;
  relay?: RelayAccountantState;
}

export class Room {
  private accountant: RelayAccountant | null = null;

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

  private attachmentOf(ws: WebSocket): Attachment {
    return (ws.deserializeAttachment() as Attachment | null) ?? { role: null };
  }

  private roleOf(ws: WebSocket): Role | null {
    return this.attachmentOf(ws).role;
  }

  private socketWithRole(role: Role, except?: WebSocket): WebSocket | null {
    for (const ws of this.state.getWebSockets('room')) {
      if (ws !== except && this.roleOf(ws) === role) return ws;
    }
    return null;
  }

  /**
   * The room accountant, restored from a socket attachment after
   * hibernation so counters and the cap survive an idle room.
   */
  private relay(): RelayAccountant {
    if (!this.accountant) {
      let restored: RelayAccountantState | undefined;
      for (const ws of this.state.getWebSockets('room')) {
        restored = this.attachmentOf(ws).relay ?? restored;
      }
      this.accountant = new RelayAccountant(restored);
    }
    return this.accountant;
  }

  private persistedRelayed = 0;
  private lastPersistAt = 0;

  /**
   * Persist counters into every room socket's attachment, throttled:
   * at most four times a second or every 4 MiB relayed. Hibernation
   * only takes an idle room, so a lagging snapshot can understate
   * counters by under a second of traffic; the cap stands near-exact
   * and the hot path stays off the attachment store.
   */
  private persistRelay(force = false): void {
    const total = this.relay().totalRelayed();
    const now = Date.now();
    if (
      !force &&
      total - this.persistedRelayed < 4 * 1024 * 1024 &&
      now - this.lastPersistAt < 250
    ) {
      return;
    }
    this.persistedRelayed = total;
    this.lastPersistAt = now;
    const snapshot = this.relay().snapshot();
    for (const ws of this.state.getWebSockets('room')) {
      ws.serializeAttachment({ ...this.attachmentOf(ws), relay: snapshot });
    }
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const role = this.roleOf(ws);

    if (typeof message !== 'string') {
      this.relayBinary(ws, role, message);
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
      ws.serializeAttachment({ ...this.attachmentOf(ws), role: frame.role });
      const peer = this.socketWithRole(otherRole(frame.role), ws);
      ws.send(presenceFrame(peer ? 'peer-present' : 'peer-absent'));
      peer?.send(presenceFrame('peer-joined'));
      return;
    }

    if (frame.type === 'hello') {
      ws.send(errorFrame('bad-frame', 'role already declared'));
      return;
    }

    if (frame.type === 'relay-credit') {
      // Apply to room accounting first; a grant that breaks the
      // monotonic or relayed bounds is refused, never forwarded.
      if (!this.relay().grant(role, frame.consumed)) {
        ws.send(errorFrame('bad-frame', 'relay-credit grant out of bounds'));
        return;
      }
      this.persistRelay();
      // Forward so the sender's own accounting matches the room's.
      // No peer yet is fine: the opening grant stands applied.
      this.socketWithRole(otherRole(role), ws)?.send(message);
      return;
    }

    const peer = this.socketWithRole(otherRole(role), ws);
    if (!peer) {
      ws.send(errorFrame('peer-absent', 'the other peer is not in the room'));
      return;
    }
    // Relay the raw frame, unchanged. The server does not read the note.
    peer.send(message);
  }

  /**
   * One binary sealed frame. Forwarded unchanged to the other peer
   * only, inside the credit window and the room cap. The room reads
   * size and counters, never content.
   */
  private relayBinary(ws: WebSocket, role: Role | null, message: ArrayBuffer): void {
    if (role === null) {
      ws.send(errorFrame('expected-hello', 'first frame declares role sender or receiver'));
      ws.close(4002, 'expected hello');
      return;
    }
    const peer = this.socketWithRole(otherRole(role), ws);
    if (!peer) {
      ws.send(errorFrame('peer-absent', 'the other peer is not in the room'));
      return;
    }
    const refusal = this.relay().accept(role, message.byteLength);
    if (refusal === 'frame-too-large') {
      ws.send(errorFrame(refusal, 'relay frame over the size cap'));
      return;
    }
    if (refusal === 'relay-window') {
      ws.send(errorFrame(refusal, 'relay credit window exceeded'));
      ws.close(4003, 'relay window exceeded');
      return;
    }
    if (refusal === 'relay-cap') {
      ws.send(errorFrame(refusal, 'room relay byte cap reached'));
      ws.close(4004, 'relay cap reached');
      return;
    }
    this.persistRelay();
    peer.send(message);
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    if (this.accountant) this.persistRelay(true);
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
