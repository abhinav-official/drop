/**
 * Peer connection wrapper (S2). Sender offers, receiver answers, ICE
 * notes flow through the S1 signaling client, and one ordered, reliable
 * data channel carries the transfer.
 *
 * STUN only: public Google STUN. Browser to browser only, no relay
 * (D-007). Where the direct path fails, state reports `failed`
 * honestly and the interface says so in plain words.
 *
 * The RTC factory is injectable so tests drive the note flow without a
 * browser. The default builds a real RTCPeerConnection.
 */

import type { NoteFrame, NoteType, PresenceEvent, Role } from '../signaling/types';
import type { TransferChannel } from '../transfer/protocol';

/**
 * Adapt a real data channel to the transfer layer's surface. The
 * shapes match at runtime; the DOM event types do not line up, so
 * the wrap stands explicit here instead of a cast at call sites.
 */
export function transferChannel(channel: RTCDataChannel): TransferChannel {
  return {
    get readyState() {
      return channel.readyState;
    },
    get bufferedAmount() {
      return channel.bufferedAmount;
    },
    get bufferedAmountLowThreshold() {
      return channel.bufferedAmountLowThreshold;
    },
    set bufferedAmountLowThreshold(value: number) {
      channel.bufferedAmountLowThreshold = value;
    },
    send(data: string | ArrayBuffer) {
      if (typeof data === 'string') channel.send(data);
      else channel.send(data);
    },
    addEventListener(type, handler) {
      channel.addEventListener(type, handler as EventListener);
    },
    removeEventListener(type, handler) {
      channel.removeEventListener(type, handler as EventListener);
    },
  };
}

export type PeerState = 'connecting' | 'connected' | 'failed' | 'closed';

/** The slice of signaling the peer needs. Wire the S1 client through a note bus. */
export interface NoteChannel {
  sendNote: (type: NoteType, data?: unknown) => void;
  /** Subscribe to incoming notes. Returns an unsubscribe function. */
  onNote: (handler: (note: NoteFrame) => void) => () => void;
}

/**
 * Adapter between the S1 signaling client and the peer. The client's
 * onNote handler stands fixed at connect time, and the sender peer wants
 * to offer at once, so the bus fans notes in and queues notes out until
 * the client attaches:
 *
 *   const link = signalingNotes();
 *   const peer = createPeer({ role, notes: link.notes });
 *   const client = await connectSignaling(url, role, link.handlers);
 *   link.attach(client);
 */
export function signalingNotes(): {
  notes: NoteChannel;
  handlers: {
    onNote: (note: NoteFrame) => void;
    onPresence: (event: PresenceEvent) => void;
  };
  attach: (client: { sendNote: (type: NoteType, data?: unknown) => void }) => void;
} {
  const subscribers = new Set<(note: NoteFrame) => void>();
  const queued: Array<{ type: NoteType; data?: unknown }> = [];
  let client: { sendNote: (type: NoteType, data?: unknown) => void } | null = null;
  // The room drops notes sent to an absent peer, so outbound notes
  // stand queued until presence says the peer is in the room. An
  // offer sent into an empty room would never be answered.
  let peerHere = false;
  const flush = () => {
    if (!client || !peerHere) return;
    for (const note of queued.splice(0)) {
      client.sendNote(note.type, note.data);
    }
  };
  return {
    notes: {
      sendNote(type, data) {
        if (client && peerHere) client.sendNote(type, data);
        else queued.push({ type, data });
      },
      onNote(handler) {
        subscribers.add(handler);
        return () => subscribers.delete(handler);
      },
    },
    handlers: {
      onNote(note) {
        for (const handler of subscribers) handler(note);
      },
      onPresence(event) {
        peerHere = event === 'peer-present' || event === 'peer-joined';
        if (peerHere) flush();
      },
    },
    attach(connected) {
      client = connected;
      flush();
    },
  };
}

export interface PeerOptions {
  role: Role;
  notes: NoteChannel;
  /** Defaults to a real RTCPeerConnection. Tests inject a fake. */
  rtcFactory?: (config: RTCConfiguration) => RTCPeerConnection;
  /** Defaults to public Google STUN only. No TURN in production (D-007). */
  iceServers?: RTCIceServer[];
  /** Defaults to all candidates. The VM e2e proof forces a local stand-in. */
  iceTransportPolicy?: RTCIceTransportPolicy;
  /** Report `failed` if the channel is not open in time. Default 30 s. */
  connectTimeoutMs?: number;
  onState?: (state: PeerState) => void;
}

export interface Peer {
  readonly role: Role;
  readonly state: PeerState;
  /** Resolves with the open data channel; rejects if the peer fails first. */
  readonly channel: Promise<RTCDataChannel>;
  close: () => void;
}

export const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
];

const CHANNEL_LABEL = 'drop';

export function createPeer(options: PeerOptions): Peer {
  const { role, notes } = options;
  const factory =
    options.rtcFactory ?? ((config: RTCConfiguration) => new RTCPeerConnection(config));
  const pc = factory({
    iceServers: options.iceServers ?? DEFAULT_ICE_SERVERS,
    iceTransportPolicy: options.iceTransportPolicy ?? 'all',
  });

  let state: PeerState = 'connecting';
  let settled = false;
  let resolveChannel!: (channel: RTCDataChannel) => void;
  let rejectChannel!: (error: Error) => void;
  const channelPromise = new Promise<RTCDataChannel>((resolve, reject) => {
    resolveChannel = resolve;
    rejectChannel = reject;
  });
  // Avoid an unhandled rejection when nobody awaits the channel.
  channelPromise.catch(() => undefined);

  function setState(next: PeerState): void {
    if (state === 'closed' || state === next) return;
    state = next;
    options.onState?.(next);
  }

  function fail(reason: string): void {
    if (settled || state === 'closed') return;
    settled = true;
    setState('failed');
    rejectChannel(new Error(`peer failed: ${reason}`));
  }

  const timeout = setTimeout(
    () => fail('connect timeout'),
    options.connectTimeoutMs ?? 30_000,
  );

  function channelReady(channel: RTCDataChannel): void {
    channel.binaryType = 'arraybuffer';
    const onOpen = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      setState('connected');
      resolveChannel(channel);
    };
    if (channel.readyState === 'open') onOpen();
    else channel.addEventListener('open', onOpen);
    channel.addEventListener('close', () => {
      if (state === 'connected') setState('closed');
      else fail('channel closed before open');
    });
    channel.addEventListener('error', () => {
      if (state !== 'connected') fail('channel error');
    });
  }

  pc.addEventListener('icecandidate', (event) => {
    if (event.candidate) {
      notes.sendNote('ice', event.candidate.toJSON());
    }
  });

  pc.addEventListener('connectionstatechange', () => {
    if (pc.connectionState === 'failed') fail('connection state failed');
    if (pc.connectionState === 'closed' && state === 'connected') setState('closed');
  });

  pc.addEventListener('iceconnectionstatechange', () => {
    if (pc.iceConnectionState === 'failed') fail('ice connection failed');
  });

  // ICE candidates can arrive before the remote description stands.
  // Queue them; flush once it is set.
  const queuedIce: RTCIceCandidateInit[] = [];
  let remoteSet = false;
  async function applyIce(candidate: RTCIceCandidateInit): Promise<void> {
    try {
      await pc.addIceCandidate(candidate);
    } catch {
      // A stale candidate after close or restart is noise, not failure.
    }
  }
  async function setRemote(description: RTCSessionDescriptionInit): Promise<void> {
    await pc.setRemoteDescription(description);
    remoteSet = true;
    for (const candidate of queuedIce.splice(0)) {
      await applyIce(candidate);
    }
  }

  const unsubscribe = notes.onNote((note) => {
    void (async () => {
      try {
        if (note.type === 'offer' && role === 'receiver') {
          await setRemote(note.data as RTCSessionDescriptionInit);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          notes.sendNote('answer', pc.localDescription?.toJSON() ?? answer);
        } else if (note.type === 'answer' && role === 'sender') {
          await setRemote(note.data as RTCSessionDescriptionInit);
        } else if (note.type === 'ice') {
          const candidate = note.data as RTCIceCandidateInit;
          if (remoteSet) await applyIce(candidate);
          else queuedIce.push(candidate);
        } else if (note.type === 'bye') {
          if (state === 'connected') setState('closed');
          else fail('peer said bye before connect');
        }
      } catch (error) {
        fail(error instanceof Error ? error.message : 'note handling failed');
      }
    })();
  });

  if (role === 'sender') {
    const channel = pc.createDataChannel(CHANNEL_LABEL, { ordered: true });
    channelReady(channel);
    void (async () => {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        notes.sendNote('offer', pc.localDescription?.toJSON() ?? offer);
      } catch (error) {
        fail(error instanceof Error ? error.message : 'offer failed');
      }
    })();
  } else {
    pc.addEventListener('datachannel', (event) => channelReady(event.channel));
  }

  return {
    role,
    get state() {
      return state;
    },
    channel: channelPromise,
    close() {
      if (state === 'closed') return;
      clearTimeout(timeout);
      unsubscribe();
      try {
        notes.sendNote('bye');
      } catch {
        // Signaling may already be gone; closing locally still stands.
      }
      setState('closed');
      pc.close();
    },
  };
}
