import { describe, expect, it } from 'vitest';
import { connectTransport } from '../src/p2p/relay/path';
import {
  MAX_RELAY_FRAME_BYTES,
  RELAY_WINDOW_BYTES,
  RelayAccountant,
  checkRelayCredit,
  unwrapRelayFrame,
  wrapRelayFrame,
} from '../src/p2p/relay/protocol';
import { RelayTransport, type RelayLink } from '../src/p2p/relay/transport';
import type { NoteChannel, Peer, PeerOptions } from '../src/p2p/peer/peer';
import type { NoteFrame, NoteType, Role } from '../src/p2p/signaling/types';
import { checkClientFrame } from '../src/p2p/signaling/types';
import { receiveFiles } from '../src/p2p/transfer/receiver';
import { sendFiles, type SendableFile } from '../src/p2p/transfer/sender';

const CODE = 'ABC234';
const SECRET = new Uint8Array(16).fill(7);

describe('relay frame wrap', () => {
  it('round-trips text and binary frames', () => {
    const text = unwrapRelayFrame(wrapRelayFrame('{"type":"hello"}'));
    expect(text).toEqual({ ok: true, data: '{"type":"hello"}' });
    const payload = new Uint8Array([1, 2, 3, 250]).buffer;
    const binary = unwrapRelayFrame(wrapRelayFrame(payload));
    expect(binary.ok).toBe(true);
    if (binary.ok) expect(new Uint8Array(binary.data as ArrayBuffer)).toEqual(
      new Uint8Array([1, 2, 3, 250]),
    );
  });

  it('refuses empty frames and unknown tags', () => {
    expect(unwrapRelayFrame(new ArrayBuffer(0)).ok).toBe(false);
    expect(unwrapRelayFrame(new Uint8Array([9, 1]).buffer).ok).toBe(false);
  });
});

describe('relay credit validation', () => {
  it('accepts a sound grant, refuses bad counts', () => {
    expect(checkRelayCredit({ type: 'relay-credit', consumed: 0 }).ok).toBe(true);
    expect(checkRelayCredit({ type: 'relay-credit', consumed: -1 }).ok).toBe(false);
    expect(checkRelayCredit({ type: 'relay-credit', consumed: 1.5 }).ok).toBe(false);
    expect(checkRelayCredit({ type: 'relay-credit' }).ok).toBe(false);
    expect(checkRelayCredit(null).ok).toBe(false);
  });

  it('stands in the shared client frame check', () => {
    const good = checkClientFrame('{"type":"relay-credit","consumed":12}');
    expect(good.ok).toBe(true);
    const bad = checkClientFrame('{"type":"relay-credit","consumed":-1}');
    expect(bad.ok).toBe(false);
    const note = checkClientFrame('{"type":"relay"}');
    expect(note.ok).toBe(true);
  });
});

describe('relay accountant', () => {
  it('enforces the frame cap', () => {
    const acc = new RelayAccountant();
    expect(acc.accept('sender', MAX_RELAY_FRAME_BYTES)).toBeNull();
    expect(acc.accept('sender', MAX_RELAY_FRAME_BYTES + 1)).toBe('frame-too-large');
  });

  it('enforces the credit window plus slack, credit frees it', () => {
    const acc = new RelayAccountant(undefined, 1000, 100, 1_000_000, 10_000);
    expect(acc.accept('sender', 1100)).toBeNull();
    expect(acc.accept('sender', 1)).toBe('relay-window');
    // Receiver consumes 600: window frees by that much.
    expect(acc.grant('receiver', 600)).toBe(true);
    expect(acc.inFlight('sender')).toBe(500);
    expect(acc.accept('sender', 600)).toBeNull();
  });

  it('grants stand monotonic and never past relayed bytes', () => {
    const acc = new RelayAccountant();
    expect(acc.grant('receiver', 0)).toBe(true);
    expect(acc.grant('receiver', 10)).toBe(false); // nothing relayed yet
    acc.accept('sender', 100);
    expect(acc.grant('receiver', 100)).toBe(true);
    expect(acc.grant('receiver', 50)).toBe(false); // backwards
    expect(acc.grant('receiver', 101)).toBe(false); // past relayed
  });

  it('enforces the room byte cap across both directions', () => {
    const acc = new RelayAccountant(undefined, 1_000_000, 0, 1500, 10_000);
    expect(acc.accept('sender', 1000)).toBeNull();
    expect(acc.accept('receiver', 500)).toBeNull();
    expect(acc.accept('sender', 1)).toBe('relay-cap');
    expect(acc.totalRelayed()).toBe(1500);
  });

  it('state survives a snapshot round-trip', () => {
    const acc = new RelayAccountant();
    acc.accept('sender', 5000);
    acc.grant('receiver', 2000);
    const restored = new RelayAccountant(acc.snapshot());
    expect(restored.inFlight('sender')).toBe(3000);
    expect(restored.totalRelayed()).toBe(5000);
  });

  it('default window matches the D-005 high-water mark', () => {
    expect(RELAY_WINDOW_BYTES).toBe(4 * 1024 * 1024);
  });
});

/**
 * Two relay links wired through a fake room that runs the real
 * accountant, the same rules the Worker enforces.
 */
function fakeRoomLinks(): { sender: RelayLink; receiver: RelayLink; accountant: RelayAccountant } {
  const accountant = new RelayAccountant();
  const handlers: Record<Role, {
    binary: Set<(d: ArrayBuffer) => void>;
    credit: Set<(n: number) => void>;
    close: Set<() => void>;
  }> = {
    sender: { binary: new Set(), credit: new Set(), close: new Set() },
    receiver: { binary: new Set(), credit: new Set(), close: new Set() },
  };
  const other = (role: Role): Role => (role === 'sender' ? 'receiver' : 'sender');
  // Queue until a handler subscribes, like signalingRelayLink does:
  // an opening credit can land before the peer transport stands up.
  const queuedBinary: Record<Role, ArrayBuffer[]> = { sender: [], receiver: [] };
  const queuedCredit: Record<Role, number[]> = { sender: [], receiver: [] };
  const make = (role: Role): RelayLink => ({
    sendBinary(data) {
      const refusal = accountant.accept(role, data.byteLength);
      if (refusal) throw new Error(`room refused: ${refusal}`);
      queueMicrotask(() => {
        const target = handlers[other(role)].binary;
        if (target.size === 0) queuedBinary[other(role)].push(data);
        else for (const h of target) h(data);
      });
    },
    sendRelayCredit(consumed) {
      if (!accountant.grant(role, consumed)) {
        throw new Error('room refused credit grant');
      }
      queueMicrotask(() => {
        const target = handlers[other(role)].credit;
        if (target.size === 0) queuedCredit[other(role)].push(consumed);
        else for (const h of target) h(consumed);
      });
    },
    onBinary(handler) {
      handlers[role].binary.add(handler);
      for (const data of queuedBinary[role].splice(0)) handler(data);
      return () => handlers[role].binary.delete(handler);
    },
    onRelayCredit(handler) {
      handlers[role].credit.add(handler);
      for (const consumed of queuedCredit[role].splice(0)) handler(consumed);
      return () => handlers[role].credit.delete(handler);
    },
    onClose(handler) {
      handlers[role].close.add(handler);
      return () => handlers[role].close.delete(handler);
    },
  });
  return { sender: make('sender'), receiver: make('receiver'), accountant };
}

function memoryFile(name: string, size: number, fill = 0x61): SendableFile {
  const bytes = new Uint8Array(size).fill(fill);
  return {
    name,
    size,
    mime: 'application/octet-stream',
    slice: async (start, end) => bytes.slice(start, end),
  };
}

describe('relay transport loopback', () => {
  it('runs a secure transfer unchanged over the relay', async () => {
    const links = fakeRoomLinks();
    const sender = new RelayTransport('sender', links.sender);
    const receiver = new RelayTransport('receiver', links.receiver);
    await Promise.all([sender.ready, receiver.ready]);

    const files = [memoryFile('relay-proof.bin', 3 * 1024 * 1024 + 123)];
    const [received] = await Promise.all([
      receiveFiles(receiver, { secure: { secret: SECRET, code: CODE } }),
      sendFiles(sender, files, { secure: { secret: SECRET, code: CODE } }),
    ]);
    expect(received).toHaveLength(1);
    expect(received[0].entry.name).toBe('relay-proof.bin');
    expect(received[0].blob!.size).toBe(files[0].size);
    // Counters stand on both directions: chunks one way, proof and
    // complete the other. Nothing relayed in clear text frames here:
    // every frame counted went through the accountant.
    expect(links.accountant.totalRelayed()).toBeGreaterThan(files[0].size);
    sender.close();
    receiver.close();
  });

  it('bufferedAmount tracks unacked bytes and drains on credit', async () => {
    const links = fakeRoomLinks();
    const sender = new RelayTransport('sender', links.sender);
    const receiver = new RelayTransport('receiver', links.receiver);
    await Promise.all([sender.ready, receiver.ready]);
    sender.bufferedAmountLowThreshold = 0;
    const drained = new Promise<void>((resolve) => {
      sender.addEventListener('bufferedamountlow', (() => resolve()) as never);
    });
    sender.send(new ArrayBuffer(200 * 1024));
    expect(sender.bufferedAmount).toBe(200 * 1024 + 1);
    await drained;
    expect(sender.bufferedAmount).toBe(0);
    sender.close();
    receiver.close();
  });
});

/** Two note channels wired back to back, like the room relays them. */
function fakeNotes(): { sender: NoteChannel; receiver: NoteChannel } {
  const subs: Record<Role, Set<(note: NoteFrame) => void>> = {
    sender: new Set(),
    receiver: new Set(),
  };
  const make = (role: Role): NoteChannel => ({
    sendNote(type: NoteType, data?: unknown) {
      const other: Role = role === 'sender' ? 'receiver' : 'sender';
      const note: NoteFrame = data === undefined ? { type } : { type, data };
      queueMicrotask(() => {
        for (const h of subs[other]) h(note);
      });
    },
    onNote(handler) {
      subs[role].add(handler);
      return () => subs[role].delete(handler);
    },
  });
  return { sender: make('sender'), receiver: make('receiver') };
}

function fakePeer(channel: Promise<never>): (options: PeerOptions) => Peer {
  return (options) =>
    ({
      role: options.role,
      state: 'connecting',
      channel,
      close: () => undefined,
    }) as Peer;
}

describe('path selection', () => {
  it('stays direct where the peer connects', async () => {
    const notes = fakeNotes();
    const links = fakeRoomLinks();
    const fakeChannel = { readyState: 'open' };
    const paths: string[] = [];
    const connected = await connectTransport({
      role: 'sender',
      notes: notes.sender,
      link: links.sender,
      createPeerFn: fakePeer(Promise.resolve(fakeChannel as never)),
      onPath: (path) => paths.push(path),
    });
    expect(connected.path).toBe('direct');
    expect(paths).toEqual(['direct']);
    connected.close();
  });

  it('falls back to relay where the peer fails, both sides agree', async () => {
    const notes = fakeNotes();
    const links = fakeRoomLinks();
    const senderPaths: string[] = [];
    const receiverPaths: string[] = [];
    const [senderSide, receiverSide] = await Promise.all([
      connectTransport({
        role: 'sender',
        notes: notes.sender,
        link: links.sender,
        createPeerFn: fakePeer(Promise.reject(new Error('ice failed'))),
        onPath: (path) => senderPaths.push(path),
      }),
      connectTransport({
        role: 'receiver',
        notes: notes.receiver,
        link: links.receiver,
        // Receiver peer never connects; the relay note switches it.
        createPeerFn: fakePeer(new Promise<never>(() => undefined)),
        directTimeoutMs: 60_000,
        onPath: (path) => receiverPaths.push(path),
      }),
    ]);
    expect(senderSide.path).toBe('relay');
    expect(receiverSide.path).toBe('relay');
    expect(senderPaths).toEqual(['relay']);
    expect(receiverPaths).toEqual(['relay']);

    const files = [memoryFile('fallback.bin', 1024 * 1024)];
    const [received] = await Promise.all([
      receiveFiles(receiverSide.channel, { secure: { secret: SECRET, code: CODE } }),
      sendFiles(senderSide.channel, files, { secure: { secret: SECRET, code: CODE } }),
    ]);
    expect(received[0].blob!.size).toBe(files[0].size);
    senderSide.close();
    receiverSide.close();
  });

  it('falls back on the direct deadline', async () => {
    const notes = fakeNotes();
    const links = fakeRoomLinks();
    const [senderSide, receiverSide] = await Promise.all([
      connectTransport({
        role: 'sender',
        notes: notes.sender,
        link: links.sender,
        createPeerFn: fakePeer(new Promise<never>(() => undefined)),
        directTimeoutMs: 30,
      }),
      connectTransport({
        role: 'receiver',
        notes: notes.receiver,
        link: links.receiver,
        createPeerFn: fakePeer(new Promise<never>(() => undefined)),
        directTimeoutMs: 30,
      }),
    ]);
    expect(senderSide.path).toBe('relay');
    expect(receiverSide.path).toBe('relay');
    senderSide.close();
    receiverSide.close();
  });

  it('forceRelay skips direct and switches the peer by note', async () => {
    const notes = fakeNotes();
    const links = fakeRoomLinks();
    let peerCreated = false;
    const [senderSide, receiverSide] = await Promise.all([
      connectTransport({
        role: 'sender',
        notes: notes.sender,
        link: links.sender,
        forceRelay: true,
        createPeerFn: (options) => {
          peerCreated = true;
          return fakePeer(new Promise<never>(() => undefined))(options);
        },
      }),
      connectTransport({
        role: 'receiver',
        notes: notes.receiver,
        link: links.receiver,
        createPeerFn: fakePeer(new Promise<never>(() => undefined)),
        directTimeoutMs: 60_000,
      }),
    ]);
    expect(peerCreated).toBe(false);
    expect(senderSide.path).toBe('relay');
    expect(receiverSide.path).toBe('relay');
    senderSide.close();
    receiverSide.close();
  });
});
