/**
 * Direct session for the interface (S6). One sender or receiver run:
 * signaling room, direct-first path selection with sealed relay
 * fallback, secure transfer with resume, live stats, plain-word
 * errors. The panels hold state; this module holds the wire.
 *
 * The secret is made on the sender device and rides the link
 * fragment (D-001). It never enters a signaling frame.
 */

import { generateCode } from '../lib/code';
import { signalUrl } from '../lib/config';
import { connectTransport, type TransportPath } from './relay/path';
import { signalingRelayLink } from './relay/transport';
import { signalingNotes } from './peer/peer';
import { connectSignaling, roomUrl, type SignalingClient } from './signaling/client';
import { buildShareLink, generateSecret } from './signaling/secret';
import type { PresenceEvent, Role } from './signaling/types';
import { blobSource, sendFiles, type ResumeInfo } from './transfer/sender';
import { receiveFiles, type ReceivedFile } from './transfer/receiver';
import {
  fileSystemAccessAvailable,
  fileSystemAccessSinkFactory,
  memorySinkFactory,
  opfsAvailable,
  opfsSinkFactory,
  pickSaveFile,
  type SinkFactory,
  type SinkKind,
} from './transfer/sink';
import { chooseResumeStore } from './transfer/resume-store';
import type { TransferStats } from './transfer/stats';

export type { TransportPath };

export type DirectPhase =
  | 'waiting'
  | 'connecting'
  | 'transferring'
  | 'done'
  | 'error';

export type DirectErrorKind =
  | 'wrong-link'
  | 'peer-left'
  | 'room-busy'
  | 'unreachable'
  | 'hash'
  | 'generic';

export interface DirectCallbacks {
  onPhase?: (phase: DirectPhase) => void;
  onPath?: (path: TransportPath) => void;
  onStats?: (stats: TransferStats) => void;
  onResume?: (info: ResumeInfo) => void;
  onRestart?: (fileNames: string[]) => void;
  /** Receiver: file name and size once the manifest stands. */
  onFile?: (name: string, size: number) => void;
}

export interface DirectOptions {
  /** Support lever: skip the direct attempt (VM proof, debugging). */
  forceRelay?: boolean;
  /** Support lever: force a receiver sink route. */
  sinkRoute?: 'opfs' | 'memory' | null;
  signalBase?: string;
}

export interface DirectHandle {
  cancel: () => void;
}

export class DirectError extends Error {
  constructor(
    readonly kind: DirectErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'DirectError';
  }
}

/** Map wire errors to plain words for the interface. */
export function plainDirectError(error: unknown): DirectError {
  if (error instanceof DirectError) return error;
  const message = error instanceof Error ? error.message : String(error);
  if (/proof failed|wrong secret/i.test(message)) {
    return new DirectError(
      'wrong-link',
      'This link does not check out. Ask the sender for the full link again.',
    );
  }
  if (/role-taken|room.*busy/i.test(message)) {
    return new DirectError(
      'room-busy',
      'This room is busy or closed. Ask for a fresh link.',
    );
  }
  if (/signaling socket|socket error|socket closed before/i.test(message)) {
    return new DirectError(
      'unreachable',
      'Cannot reach the pairing service. Check the connection and try again.',
    );
  }
  if (/SHA-256 mismatch|hash/i.test(message)) {
    return new DirectError(
      'hash',
      'The file failed its check and did not finish. Open the same link to try again.',
    );
  }
  if (/channel closed|peer.*left|relay credit timed out|complete frame timed out/i.test(message)) {
    return new DirectError(
      'peer-left',
      'The other side left. Reopen the same link to resume where it stopped.',
    );
  }
  return new DirectError(
    'generic',
    'The direct transfer stopped. Reopen the same link to resume where it stopped.',
  );
}

interface Side {
  client: SignalingClient;
  notes: ReturnType<typeof signalingNotes>;
  relay: ReturnType<typeof signalingRelayLink>;
  /** Resolves when the peer stands in the room. */
  peerHere: Promise<void>;
  peerLeft: () => boolean;
}

async function connectSide(
  role: Role,
  code: string,
  options: DirectOptions,
  onPresence: (event: PresenceEvent) => void,
): Promise<Side> {
  const notes = signalingNotes();
  const relay = signalingRelayLink();
  let left = false;
  let markHere!: () => void;
  const peerHere = new Promise<void>((resolve) => {
    markHere = resolve;
  });
  const client = await connectSignaling(
    roomUrl(options.signalBase ?? signalUrl(), code),
    role,
    {
      ...notes.handlers,
      ...relay.handlers,
      onPresence: (event) => {
        notes.handlers.onPresence(event);
        relay.handlers.onPresence(event);
        if (event === 'peer-present' || event === 'peer-joined') markHere();
        if (event === 'peer-left') left = true;
        onPresence(event);
      },
      onClose: () => relay.handlers.onClose(),
    },
  );
  notes.attach(client);
  relay.attach(client);
  return { client, notes, relay, peerHere, peerLeft: () => left };
}

function cryptoRandom(): number {
  const word = new Uint32Array(1);
  globalThis.crypto.getRandomValues(word);
  return word[0] / 2 ** 32;
}

export interface DirectSendStart {
  code: string;
  link: string;
  handle: DirectHandle;
  /** Resolves with path and final stats; rejects with DirectError. */
  done: Promise<{ path: TransportPath; stats: TransferStats | null }>;
}

/** Start a direct send. The room stands open before this returns. */
export async function startDirectSend(
  file: File,
  callbacks: DirectCallbacks,
  options: DirectOptions = {},
): Promise<DirectSendStart> {
  const code = generateCode(6, cryptoRandom);
  const secret = generateSecret();
  const link = buildShareLink(window.location.origin, code, secret);
  let cancelled = false;
  let closeAll = () => undefined as void;

  const done = (async () => {
    callbacks.onPhase?.('waiting');
    const side = await connectSide('sender', code, options, () => undefined);
    closeAll = () => side.client.close();
    if (cancelled) throw new DirectError('generic', 'Cancelled.');
    await side.peerHere;
    if (cancelled) throw new DirectError('generic', 'Cancelled.');
    callbacks.onPhase?.('connecting');
    const connected = await connectTransport({
      role: 'sender',
      notes: side.notes.notes,
      link: side.relay.link,
      forceRelay: options.forceRelay,
      onPath: callbacks.onPath,
    });
    closeAll = () => {
      connected.close();
      side.client.close();
    };
    callbacks.onPhase?.('transferring');
    let finalStats: TransferStats | null = null;
    try {
      await sendFiles(connected.channel, [blobSource(file)], {
        secure: { secret, code },
        resume: true,
        onStats: (stats) => {
          finalStats = stats;
          callbacks.onStats?.(stats);
        },
        onResume: callbacks.onResume,
        onRestart: callbacks.onRestart,
      });
    } finally {
      connected.close();
      side.client.close();
    }
    callbacks.onPhase?.('done');
    return { path: connected.path, stats: finalStats };
  })().catch((error: unknown) => {
    if (cancelled) throw new DirectError('generic', 'Cancelled.');
    throw plainDirectError(error);
  });

  return {
    code,
    link,
    done,
    handle: {
      cancel() {
        cancelled = true;
        closeAll();
      },
    },
  };
}

/**
 * Receiver sink choice at manifest time: a persisted handle from
 * the resume record first, then the save picker inside the click's
 * activation window, then OPFS, then memory with its limit.
 */
function receiverSinkFactory(
  code: string,
  route: DirectOptions['sinkRoute'],
): SinkFactory {
  if (route === 'memory') return memorySinkFactory();
  if (route === 'opfs') return opfsSinkFactory(code);
  let picked: SinkFactory | null = null;
  return {
    kind: 'custom',
    async open(entry, openOptions) {
      if (openOptions.handle) {
        return fileSystemAccessSinkFactory().open(entry, openOptions);
      }
      if (openOptions.existing && openOptions.ref) {
        // A partial stands; its ref names the OPFS file. A memory
        // partial does not survive reload and the receiver resets
        // those ranges itself where the sink reads short.
        try {
          return await opfsSinkFactory(code).open(entry, openOptions);
        } catch {
          return memorySinkFactory().open(entry, openOptions);
        }
      }
      if (!picked) {
        if (fileSystemAccessAvailable()) {
          try {
            const handle = await pickSaveFile(entry);
            picked = fileSystemAccessSinkFactory(
              new Map([[`${entry.name}:${entry.size}`, handle]]),
            );
          } catch {
            // Picker refused or activation lapsed: fall through.
          }
        }
        if (!picked) {
          picked = (await opfsAvailable())
            ? opfsSinkFactory(code)
            : memorySinkFactory();
        }
      }
      return picked.open(entry, openOptions);
    },
  };
}

export interface DirectReceiveResult {
  path: TransportPath;
  stats: TransferStats | null;
  files: ReceivedFile[];
  sinkKind: SinkKind | null;
}

/** Partial bytes already on this device for a room, before connect. */
export async function peekResume(
  code: string,
): Promise<{ haveBytes: number; fileNames: string[] } | null> {
  try {
    const record = await chooseResumeStore().load(code);
    if (!record || record.files.length === 0) return null;
    let haveBytes = 0;
    for (const file of record.files) {
      for (const [start, end] of file.ranges) {
        haveBytes += Math.min(
          (end - start) * 64 * 1024,
          Math.max(0, file.size - start * 64 * 1024),
        );
      }
    }
    if (haveBytes <= 0) return null;
    return { haveBytes, fileNames: record.files.map((f) => f.name) };
  } catch {
    return null;
  }
}

export interface DirectReceiveStart {
  handle: DirectHandle;
  done: Promise<DirectReceiveResult>;
}

/** Start a direct receive from a parsed link target. */
export async function startDirectReceive(
  code: string,
  secret: Uint8Array,
  callbacks: DirectCallbacks,
  options: DirectOptions = {},
): Promise<DirectReceiveStart> {
  let cancelled = false;
  let closeAll = () => undefined as void;

  const done = (async (): Promise<DirectReceiveResult> => {
    callbacks.onPhase?.('waiting');
    const side = await connectSide('receiver', code, options, () => undefined);
    closeAll = () => side.client.close();
    if (cancelled) throw new DirectError('generic', 'Cancelled.');
    await side.peerHere;
    if (cancelled) throw new DirectError('generic', 'Cancelled.');
    callbacks.onPhase?.('connecting');
    const connected = await connectTransport({
      role: 'receiver',
      notes: side.notes.notes,
      link: side.relay.link,
      forceRelay: options.forceRelay,
      onPath: callbacks.onPath,
    });
    closeAll = () => {
      connected.close();
      side.client.close();
    };
    callbacks.onPhase?.('transferring');
    let finalStats: TransferStats | null = null;
    let announced = false;
    try {
      const files = await receiveFiles(connected.channel, {
        secure: { secret, code },
        resume: true,
        sinkFactory: receiverSinkFactory(code, options.sinkRoute),
        onStats: (stats) => {
          finalStats = stats;
          callbacks.onStats?.(stats);
        },
        onProgress: (progress) => {
          if (!announced) {
            announced = true;
            callbacks.onFile?.(progress.fileName, progress.totalSize);
          }
        },
        onResume: callbacks.onResume,
        onRestart: callbacks.onRestart,
      });
      callbacks.onPhase?.('done');
      return {
        path: connected.path,
        stats: finalStats,
        files,
        sinkKind: files[0]?.sinkKind ?? null,
      };
    } finally {
      connected.close();
      side.client.close();
    }
  })().catch((error: unknown) => {
    if (cancelled) throw new DirectError('generic', 'Cancelled.');
    throw plainDirectError(error);
  });

  return {
    done,
    handle: {
      cancel() {
        cancelled = true;
        closeAll();
      },
    },
  };
}
