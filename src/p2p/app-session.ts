/**
 * Direct session for the interface (S6). One sender or receiver run:
 * signaling room, browser-to-browser connection only (D-007, no
 * relay), secure transfer with resume, live stats, plain-word
 * errors. The panels hold state; this module holds the wire.
 *
 * The transfer waits for the connection. A generous connect timeout
 * reports plainly at the end; the user can cancel at any time.
 *
 * The secret is made on the sender device and rides the link
 * fragment (D-001). It never enters a signaling frame.
 */

import { generateCode } from '../lib/code';
import { signalUrl } from '../lib/config';
import { createPeer, signalingNotes, transferChannel } from './peer/peer';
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
import {
  applyFileProgress,
  completeFileProgress,
  initFileProgress,
  restartFileProgress,
  type FileProgress,
} from '../lib/file-progress';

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
  | 'cannot-connect'
  | 'insecure-context'
  | 'hash'
  | 'generic';

export interface DirectCallbacks {
  onPhase?: (phase: DirectPhase) => void;
  /** Still connecting after a grace period: say so in plain words. */
  onWaiting?: () => void;
  onStats?: (stats: TransferStats) => void;
  onResume?: (info: ResumeInfo) => void;
  onRestart?: (fileNames: string[]) => void;
  /**
   * Per-file rows for the whole set, waiting, moving, done.
   * Throttled to about five a second plus state changes; chunk
   * progress never drives a render per chunk.
   */
  onFiles?: (files: FileProgress[]) => void;
  /**
   * Receiver consent gate: file names and sizes stand ready after
   * proof; true starts the transfer, false declines clean.
   */
  confirmManifest?: (
    files: Array<{ id: number; name: string; size: number }>,
  ) => Promise<boolean>;
}

export interface DirectOptions {
  /**
   * Support lever: inject ICE servers (VM e2e proof through a local
   * stand-in, debugging). Production stands STUN only (D-007).
   */
  iceServers?: RTCIceServer[];
  iceTransportPolicy?: RTCIceTransportPolicy;
  /** Connect timeout. Default stands generous: the user asked to wait. */
  connectTimeoutMs?: number;
  /** Support lever: force a receiver sink route. */
  sinkRoute?: 'opfs' | 'memory' | null;
  signalBase?: string;
}

/**
 * Support lever from the address bar: ?turn=host:port points ICE at
 * a local stand-in for the VM proof, where direct UDP stands
 * blocked. No parameter, no lever: production never sets it.
 */
export function iceLeverFromUrl(): Pick<
  DirectOptions,
  'iceServers' | 'iceTransportPolicy'
> {
  try {
    const params = new URLSearchParams(window.location.search);
    const turn = params.get('turn');
    if (!turn) return {};
    return {
      iceServers: [
        {
          urls: `turn:${turn}?transport=tcp`,
          username: params.get('turnUser') ?? 'drop',
          credential: params.get('turnPass') ?? 'drop-e2e',
        },
      ],
      iceTransportPolicy: 'relay',
    };
  } catch {
    return {};
  }
}

/** Plain words while the direct connection still stands unmade. */
export const WAITING_WORDS =
  'Still trying to connect directly. Check both sides are online ' +
  'and keep both tabs open. The same network helps.';

/** Holds the file list and flushes it to the interface throttled. */
class FileListFeed {
  private files: FileProgress[] = [];
  private lastFlush = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly emit: ((files: FileProgress[]) => void) | undefined) {}

  set(files: FileProgress[]): void {
    this.files = files;
    this.flush(true);
  }

  update(next: FileProgress[], force = false): void {
    if (next === this.files) return;
    const stateChanged = next.some(
      (file, i) => file.state !== this.files[i]?.state,
    );
    this.files = next;
    this.flush(force || stateChanged);
  }

  get current(): FileProgress[] {
    return this.files;
  }

  private flush(force: boolean): void {
    if (!this.emit) return;
    const now = Date.now();
    if (force || now - this.lastFlush >= 200) {
      this.lastFlush = now;
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      this.emit(this.files);
      return;
    }
    if (!this.timer) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.lastFlush = Date.now();
        this.emit?.(this.files);
      }, 200 - (now - this.lastFlush));
    }
  }
}

const CONNECT_TIMEOUT_MS = 120_000;
const WAITING_GRACE_MS = 15_000;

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

/** Plain words where the page address cannot run Direct mode. */
export const INSECURE_CONTEXT_WORDS =
  'Direct mode needs a secure address. Open this page over https ' +
  'or localhost. Code mode still works here.';

/** The parts of the page environment the Direct guard reads. */
export interface DirectCryptoEnv {
  isSecureContext?: boolean;
  crypto?: { subtle?: unknown } | null;
}

/**
 * The sealed proof runs on WebCrypto. Browsers give crypto.subtle
 * only in a secure context (https or localhost). On a plain http
 * LAN address it stands missing, and without this guard the proof
 * never runs and the interface waits at 0% with no error. Both
 * sides check at session start and fail fast in plain words.
 */
export function directCryptoAvailable(
  env: DirectCryptoEnv = globalThis,
): boolean {
  return env.isSecureContext === true && Boolean(env.crypto?.subtle);
}

/** Throw the plain insecure-context error where Direct cannot run. */
export function assertDirectCryptoAvailable(
  env: DirectCryptoEnv = globalThis,
): void {
  if (!directCryptoAvailable(env)) {
    throw new DirectError('insecure-context', INSECURE_CONTEXT_WORDS);
  }
}

/** Map wire errors to plain words for the interface. */
export function plainDirectError(error: unknown): DirectError {
  if (error instanceof DirectError) return error;
  const message = error instanceof Error ? error.message : String(error);
  if (/insecure|secure context|crypto\.subtle|subtle.*(undefined|missing|unavailable)/i.test(message)) {
    return new DirectError('insecure-context', INSECURE_CONTEXT_WORDS);
  }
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
  if (/peer failed|connect timeout|ice connection failed|connection state failed/i.test(message)) {
    return new DirectError(
      'cannot-connect',
      'The direct connection could not be made. Check both sides are ' +
        'online and keep both tabs open. The same network helps. For ' +
        'files up to 100 MB, Code mode works without a direct connection.',
    );
  }
  if (/channel closed|peer.*left|complete frame timed out/i.test(message)) {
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
      onPresence: (event) => {
        notes.handlers.onPresence(event);
        if (event === 'peer-present' || event === 'peer-joined') markHere();
        if (event === 'peer-left') left = true;
        onPresence(event);
      },
    },
  );
  notes.attach(client);
  return { client, notes, peerHere, peerLeft: () => left };
}

interface Connected {
  channel: ReturnType<typeof transferChannel>;
  close: () => void;
}

/**
 * Browser to browser, and wait for it (D-007). No fallback road:
 * the peer connects, the generous timeout reports plainly, or the
 * user cancels. After a grace period the interface says the wait
 * stands, in plain words.
 */
async function connectDirect(
  role: Role,
  side: Side,
  options: DirectOptions,
  callbacks: DirectCallbacks,
  registerClose: (close: () => void) => void,
): Promise<Connected> {
  const peer = createPeer({
    role,
    notes: side.notes.notes,
    iceServers: options.iceServers,
    iceTransportPolicy: options.iceTransportPolicy,
    connectTimeoutMs: options.connectTimeoutMs ?? CONNECT_TIMEOUT_MS,
  });
  registerClose(() => {
    peer.close();
    side.client.close();
  });
  const waiting = setTimeout(() => callbacks.onWaiting?.(), WAITING_GRACE_MS);
  try {
    const channel = await peer.channel;
    return { channel: transferChannel(channel), close: () => peer.close() };
  } finally {
    clearTimeout(waiting);
  }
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
  /** Resolves with final stats; rejects with DirectError. */
  done: Promise<{ stats: TransferStats | null }>;
}

/** Start a direct send. The room stands open before this returns. */
export async function startDirectSend(
  picked: File[],
  callbacks: DirectCallbacks,
  options: DirectOptions = {},
): Promise<DirectSendStart> {
  assertDirectCryptoAvailable();
  const code = generateCode(6, cryptoRandom);
  const secret = generateSecret();
  const link = buildShareLink(window.location.origin, code, secret);
  let cancelled = false;
  let closeAll = () => undefined as void;

  const feed = new FileListFeed(callbacks.onFiles);
  feed.set(
    initFileProgress(
      picked.map((file, id) => ({ id, name: file.name, size: file.size })),
    ),
  );
  const done = (async () => {
    callbacks.onPhase?.('waiting');
    const side = await connectSide('sender', code, options, () => undefined);
    closeAll = () => side.client.close();
    if (cancelled) throw new DirectError('generic', 'Cancelled.');
    await side.peerHere;
    if (cancelled) throw new DirectError('generic', 'Cancelled.');
    callbacks.onPhase?.('connecting');
    const connected = await connectDirect('sender', side, options, callbacks, (close) => {
      closeAll = close;
    });
    closeAll = () => {
      connected.close();
      side.client.close();
    };
    callbacks.onPhase?.('transferring');
    let finalStats: TransferStats | null = null;
    try {
      await sendFiles(connected.channel, picked.map((file) => blobSource(file)), {
        secure: { secret, code },
        resume: true,
        onStats: (stats) => {
          finalStats = stats;
          callbacks.onStats?.(stats);
        },
        onProgress: (progress) => {
          // fileSent counts this session; bytes the receiver
          // already held stand on top for the row.
          feed.update(
            applyFileProgress(feed.current, {
              id: progress.fileId,
              doneBytes: progress.fileSent + progress.fileHeldBytes,
            }),
          );
        },
        onResume: callbacks.onResume,
        onRestart: (names) => {
          feed.update(restartFileProgress(feed.current, names), true);
          callbacks.onRestart?.(names);
        },
      });
      feed.update(completeFileProgress(feed.current), true);
    } finally {
      connected.close();
      side.client.close();
    }
    callbacks.onPhase?.('done');
    return { stats: finalStats };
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
  // One save pick per file where the browser allows it; the first
  // pick rides the click's activation window. Where a pick stands
  // refused or activation lapses, that file falls to OPFS, then
  // memory. Mixed routes in one set stand fine: each file reports
  // its own sink kind.
  let fallback: SinkFactory | null = null;
  const fallbackFactory = async (): Promise<SinkFactory> => {
    if (!fallback) {
      fallback = (await opfsAvailable())
        ? opfsSinkFactory(code)
        : memorySinkFactory();
    }
    return fallback;
  };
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
      if (fileSystemAccessAvailable()) {
        try {
          const handle = await pickSaveFile(entry);
          return await fileSystemAccessSinkFactory(
            new Map([[`${entry.name}:${entry.size}`, handle]]),
          ).open(entry, openOptions);
        } catch {
          // Picker refused or activation lapsed: fall through.
        }
      }
      return (await fallbackFactory()).open(entry, openOptions);
    },
  };
}

export interface DirectReceiveResult {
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
  assertDirectCryptoAvailable();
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
    const connected = await connectDirect('receiver', side, options, callbacks, (close) => {
      closeAll = close;
    });
    closeAll = () => {
      connected.close();
      side.client.close();
    };
    callbacks.onPhase?.('transferring');
    let finalStats: TransferStats | null = null;
    const feed = new FileListFeed(callbacks.onFiles);
    try {
      const files = await receiveFiles(connected.channel, {
        secure: { secret, code },
        resume: true,
        sinkFactory: receiverSinkFactory(code, options.sinkRoute),
        onStats: (stats) => {
          finalStats = stats;
          callbacks.onStats?.(stats);
        },
        onManifest: (manifest) => {
          feed.set(
            initFileProgress(
              manifest.map((file) => ({
                id: file.id,
                name: file.name,
                size: file.size,
                doneBytes: file.heldBytes,
              })),
            ),
          );
        },
        onProgress: (progress) => {
          feed.update(
            applyFileProgress(feed.current, {
              id: progress.fileId,
              doneBytes: progress.fileReceived,
            }),
          );
        },
        onFile: (file) => {
          feed.update(
            applyFileProgress(feed.current, {
              id: file.entry.id,
              doneBytes: file.entry.size,
              complete: true,
            }),
            true,
          );
        },
        confirmManifest: callbacks.confirmManifest,
        onResume: callbacks.onResume,
        onRestart: (names) => {
          feed.update(restartFileProgress(feed.current, names), true);
          callbacks.onRestart?.(names);
        },
      });
      feed.update(completeFileProgress(feed.current), true);
      callbacks.onPhase?.('done');
      return {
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
