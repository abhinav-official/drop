import { describe, expect, it } from 'vitest';
import { createPeer, signalingNotes, type PeerState } from '../src/p2p/peer/peer';
import type { NoteFrame, NoteType } from '../src/p2p/signaling/types';

/** Minimal fake RTCPeerConnection: records calls, emits on demand. */
class FakeDataChannel {
  readyState = 'connecting';
  binaryType = 'blob';
  private handlers = new Map<string, Set<(event: never) => void>>();
  addEventListener(type: string, handler: (event: never) => void): void {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type)!.add(handler);
  }
  removeEventListener(type: string, handler: (event: never) => void): void {
    this.handlers.get(type)?.delete(handler);
  }
  emit(type: string, event: unknown = {}): void {
    for (const handler of this.handlers.get(type) ?? []) {
      (handler as (e: unknown) => void)(event);
    }
  }
  open(): void {
    this.readyState = 'open';
    this.emit('open');
  }
}

class FakePeerConnection {
  connectionState = 'new';
  iceConnectionState = 'new';
  localDescription: { type: string; sdp: string; toJSON: () => object } | null = null;
  remoteDescription: unknown = null;
  addedIce: unknown[] = [];
  channel = new FakeDataChannel();
  closed = false;
  private handlers = new Map<string, Set<(event: never) => void>>();

  addEventListener(type: string, handler: (event: never) => void): void {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type)!.add(handler);
  }
  emit(type: string, event: unknown = {}): void {
    for (const handler of this.handlers.get(type) ?? []) {
      (handler as (e: unknown) => void)(event);
    }
  }
  createDataChannel(): FakeDataChannel {
    return this.channel;
  }
  async createOffer(): Promise<{ type: string; sdp: string }> {
    return { type: 'offer', sdp: 'offer-sdp' };
  }
  async createAnswer(): Promise<{ type: string; sdp: string }> {
    return { type: 'answer', sdp: 'answer-sdp' };
  }
  async setLocalDescription(desc: { type: string; sdp: string }): Promise<void> {
    this.localDescription = { ...desc, toJSON: () => desc };
  }
  async setRemoteDescription(desc: unknown): Promise<void> {
    this.remoteDescription = desc;
  }
  async addIceCandidate(candidate: unknown): Promise<void> {
    this.addedIce.push(candidate);
  }
  close(): void {
    this.closed = true;
  }
}

function noteRecorder() {
  const sent: Array<{ type: NoteType; data?: unknown }> = [];
  let handler: ((note: NoteFrame) => void) | null = null;
  return {
    sent,
    notes: {
      sendNote(type: NoteType, data?: unknown) {
        sent.push({ type, data });
      },
      onNote(h: (note: NoteFrame) => void) {
        handler = h;
        return () => {
          handler = null;
        };
      },
    },
    deliver(note: NoteFrame) {
      handler?.(note);
    },
  };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('createPeer sender', () => {
  it('offers, applies the answer, flushes queued ice, connects on channel open', async () => {
    const fake = new FakePeerConnection();
    const link = noteRecorder();
    const states: PeerState[] = [];
    const peer = createPeer({
      role: 'sender',
      notes: link.notes,
      rtcFactory: () => fake as unknown as RTCPeerConnection,
      onState: (s) => states.push(s),
    });
    await tick();
    expect(link.sent[0]).toEqual({ type: 'offer', data: { type: 'offer', sdp: 'offer-sdp' } });

    // ICE before the answer queues; after the answer it applies.
    link.deliver({ type: 'ice', data: { candidate: 'early' } });
    await tick();
    expect(fake.addedIce).toEqual([]);
    link.deliver({ type: 'answer', data: { type: 'answer', sdp: 'answer-sdp' } });
    await tick();
    expect(fake.remoteDescription).toEqual({ type: 'answer', sdp: 'answer-sdp' });
    expect(fake.addedIce).toEqual([{ candidate: 'early' }]);
    link.deliver({ type: 'ice', data: { candidate: 'late' } });
    await tick();
    expect(fake.addedIce).toEqual([{ candidate: 'early' }, { candidate: 'late' }]);

    fake.channel.open();
    const channel = await peer.channel;
    expect(channel).toBe(fake.channel);
    expect(peer.state).toBe('connected');
    expect(states).toEqual(['connected']);
    peer.close();
    expect(peer.state).toBe('closed');
    expect(fake.closed).toBe(true);
    expect(link.sent.at(-1)?.type).toBe('bye');
  });

  it('reports failed on connect timeout', async () => {
    const fake = new FakePeerConnection();
    const link = noteRecorder();
    const peer = createPeer({
      role: 'sender',
      notes: link.notes,
      rtcFactory: () => fake as unknown as RTCPeerConnection,
      connectTimeoutMs: 20,
    });
    await expect(peer.channel).rejects.toThrow(/timeout/);
    expect(peer.state).toBe('failed');
  });
});

describe('createPeer receiver', () => {
  it('answers an offer and connects on the incoming channel', async () => {
    const fake = new FakePeerConnection();
    const link = noteRecorder();
    const peer = createPeer({
      role: 'receiver',
      notes: link.notes,
      rtcFactory: () => fake as unknown as RTCPeerConnection,
    });
    link.deliver({ type: 'offer', data: { type: 'offer', sdp: 'offer-sdp' } });
    await tick();
    expect(fake.remoteDescription).toEqual({ type: 'offer', sdp: 'offer-sdp' });
    expect(link.sent[0]).toEqual({ type: 'answer', data: { type: 'answer', sdp: 'answer-sdp' } });

    fake.emit('datachannel', { channel: fake.channel });
    fake.channel.open();
    await expect(peer.channel).resolves.toBe(fake.channel);
    expect(peer.state).toBe('connected');
    peer.close();
  });

  it('reports failed when ice fails', async () => {
    const fake = new FakePeerConnection();
    const link = noteRecorder();
    const peer = createPeer({
      role: 'receiver',
      notes: link.notes,
      rtcFactory: () => fake as unknown as RTCPeerConnection,
    });
    fake.iceConnectionState = 'failed';
    fake.emit('iceconnectionstatechange');
    await expect(peer.channel).rejects.toThrow(/ice/);
    expect(peer.state).toBe('failed');
  });
});

describe('signalingNotes', () => {
  it('queues outgoing notes until the client attaches, fans incoming in', () => {
    const link = signalingNotes();
    const received: NoteFrame[] = [];
    link.notes.onNote((note) => received.push(note));
    link.notes.sendNote('offer', { sdp: 'x' });

    const sent: Array<{ type: NoteType; data?: unknown }> = [];
    link.attach({
      sendNote: (type, data) => sent.push({ type, data }),
    });
    // Still queued: the peer is not in the room yet, and the room
    // drops notes sent to an absent peer.
    expect(sent).toEqual([]);
    link.handlers.onPresence('peer-joined');
    expect(sent).toEqual([{ type: 'offer', data: { sdp: 'x' } }]);

    link.handlers.onNote({ type: 'answer', data: { sdp: 'y' } });
    expect(received).toEqual([{ type: 'answer', data: { sdp: 'y' } }]);
  });
});
