/**
 * Path selection (S4). Direct first, sealed relay where direct
 * fails. Either side may propose the relay with a `relay` note; the
 * first proposal switches both sides, so the race between a timeout
 * on one side and a failure on the other has one outcome.
 *
 * The result channel satisfies TransferChannel on either path, and
 * the path itself stands in the result and the onPath callback, so
 * state and stats output name what carried the transfer.
 */

import { createPeer, type Peer, type PeerOptions, type PeerState } from '../peer/peer';
import type { NoteChannel } from '../peer/peer';
import type { Role } from '../signaling/types';
import type { TransferChannel } from '../transfer/protocol';
import { RelayTransport, type RelayLink } from './transport';

export type TransportPath = 'direct' | 'relay';

export interface ConnectTransportOptions {
  role: Role;
  notes: NoteChannel;
  link: RelayLink;
  /** Skip the direct attempt. Tests and a future user toggle. */
  forceRelay?: boolean;
  /** Give up on direct after this long. Default 10 s. */
  directTimeoutMs?: number;
  /** Give up on relay credit after this long. Default 15 s. */
  relayTimeoutMs?: number;
  iceServers?: RTCIceServer[];
  iceTransportPolicy?: RTCIceTransportPolicy;
  onPath?: (path: TransportPath) => void;
  onPeerState?: (state: PeerState) => void;
  /** Defaults to the real peer. Tests inject a fake. */
  createPeerFn?: (options: PeerOptions) => Peer;
}

export interface ConnectedTransport {
  channel: TransferChannel;
  path: TransportPath;
  close: () => void;
}

export async function connectTransport(
  options: ConnectTransportOptions,
): Promise<ConnectedTransport> {
  const { role, notes, link } = options;

  async function openRelay(propose: boolean): Promise<ConnectedTransport> {
    if (propose) {
      try {
        notes.sendNote('relay');
      } catch {
        // Signaling may already be gone; the credit wait will judge.
      }
    }
    const transport = new RelayTransport(role, link);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        transport.ready,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error('relay credit timed out: peer not on relay')),
            options.relayTimeoutMs ?? 15_000,
          );
        }),
      ]);
    } catch (error) {
      transport.close();
      throw error;
    } finally {
      clearTimeout(timer);
    }
    options.onPath?.('relay');
    return {
      channel: transport,
      path: 'relay',
      close: () => transport.close(),
    };
  }

  if (options.forceRelay) {
    return openRelay(true);
  }

  const create = options.createPeerFn ?? createPeer;
  const peer = create({
    role,
    notes,
    iceServers: options.iceServers,
    iceTransportPolicy: options.iceTransportPolicy,
    // The path timer below owns the direct deadline; the peer's own
    // timeout stands longer so it never fires first and muddies why.
    connectTimeoutMs: (options.directTimeoutMs ?? 10_000) + 30_000,
    onState: options.onPeerState,
  });

  let relayProposed!: () => void;
  const relayNote = new Promise<'relay-note'>((resolve) => {
    relayProposed = () => resolve('relay-note');
  });
  const unsubscribe = notes.onNote((note) => {
    if (note.type === 'relay') relayProposed();
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const directDeadline = new Promise<'deadline'>((resolve) => {
    timer = setTimeout(() => resolve('deadline'), options.directTimeoutMs ?? 10_000);
  });

  try {
    const outcome = await Promise.race([
      peer.channel.then(
        (channel) => ({ kind: 'direct' as const, channel }),
        () => ({ kind: 'failed' as const }),
      ),
      directDeadline.then((kind) => ({ kind })),
      relayNote.then((kind) => ({ kind })),
    ]);
    if (outcome.kind === 'direct') {
      options.onPath?.('direct');
      return {
        channel: outcome.channel as unknown as TransferChannel,
        path: 'direct',
        close: () => peer.close(),
      };
    }
    // Deadline, peer failure, or the other side proposed relay.
    // Propose in return unless the proposal already came from them.
    peer.close();
    return await openRelay(outcome.kind !== 'relay-note');
  } finally {
    clearTimeout(timer);
    unsubscribe();
  }
}
