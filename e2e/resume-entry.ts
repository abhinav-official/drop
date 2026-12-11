/**
 * Browser entry for the S5 kill-and-resume proof. Bundled by
 * esbuild, loaded by two headless Chrome pages (sender context,
 * receiver context) against the local drop-signal Worker.
 *
 * Real src/p2p code paths: signaling, direct peer (browser to
 * browser only, D-007), crypto, resume. On Muse's VM the ICE path
 * runs through the local TURN-TCP stand-in because direct UDP
 * stands blocked there; the data channel and transfer code are
 * the production ones. The receiver writes to OPFS and persists
 * its resume record in IndexedDB, so session 2 on a fresh page
 * proves state survived a reload. Session 1 kills the receiver
 * connection mid-transfer; session 2 reconnects with the same
 * code and secret and must move only missing chunks.
 */

import { createPeer, signalingNotes, transferChannel } from '../src/p2p/peer/peer';
import { secretFromText } from '../src/p2p/signaling/secret';
import { connectSignaling, roomUrl } from '../src/p2p/signaling/client';
import type { Role } from '../src/p2p/signaling/types';
import { receiveFiles } from '../src/p2p/transfer/receiver';
import { blobSource, sendFiles } from '../src/p2p/transfer/sender';
import { formatStats } from '../src/p2p/transfer/stats';
import { opfsSinkFactory } from '../src/p2p/transfer/sink';
import { chooseResumeStore } from '../src/p2p/transfer/resume-store';

export const FILE_NAME = 'resume-film.mkv';

/** mulberry32 byte stream. The e2e script mirrors this exactly. */
function seededBytes(size: number, seed: number): Uint8Array {
  const out = new Uint8Array(size);
  let state = seed >>> 0;
  for (let i = 0; i < size; i += 4) {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const word = (t ^ (t >>> 14)) >>> 0;
    out[i] = word & 0xff;
    if (i + 1 < size) out[i + 1] = (word >> 8) & 0xff;
    if (i + 2 < size) out[i + 2] = (word >> 16) & 0xff;
    if (i + 3 < size) out[i + 3] = (word >> 24) & 0xff;
  }
  return out;
}

interface IceConfig {
  iceServers?: RTCIceServer[];
  iceTransportPolicy?: RTCIceTransportPolicy;
}

async function connectSide(
  signalBase: string,
  code: string,
  role: Role,
  ice: IceConfig,
) {
  const notes = signalingNotes();
  const peer = createPeer({
    role,
    notes: notes.notes,
    iceServers: ice.iceServers,
    iceTransportPolicy: ice.iceTransportPolicy,
  });
  const client = await connectSignaling(roomUrl(signalBase, code), role, {
    ...notes.handlers,
    onError: (error) => console.log(`[${role}] signaling error: ${error.code}`),
  });
  notes.attach(client);
  const channel = transferChannel(await peer.channel);
  return { peer, client, channel };
}

export interface SessionResult {
  ok: boolean;
  error?: string;
  sentBytes: number;
  haveBytes: number;
  resumed: boolean;
  ackedBytes: number;
  receivedBytes: number;
}

function freshResult(): SessionResult {
  return {
    ok: false,
    sentBytes: 0,
    haveBytes: 0,
    resumed: false,
    ackedBytes: 0,
    receivedBytes: 0,
  };
}

async function runResumeSender(
  signalBase: string,
  code: string,
  secretText: string,
  size: number,
  seed: number,
  label: string,
  ice: IceConfig = {},
): Promise<SessionResult> {
  const secret = secretFromText(secretText);
  if (!secret) throw new Error('bad secret text');
  const result = freshResult();
  let side: Awaited<ReturnType<typeof connectSide>> | null = null;
  try {
    side = await connectSide(signalBase, code, 'sender', ice);
    console.log(`[sender ${label}] direct channel open`);
    await sendFiles(
      side.channel,
      [blobSource(new Blob([seededBytes(size, seed) as BlobPart]), FILE_NAME)],
      {
        secure: { secret, code },
        resume: true,
        onResume: (info) => {
          result.haveBytes = info.haveBytes;
          result.resumed = info.resumed;
          console.log(
            `[sender ${label}] ${info.resumed ? 'RESUMED' : 'fresh'}: ` +
              `receiver holds ${(info.haveBytes / 1024 / 1024).toFixed(1)} of ` +
              `${(info.totalBytes / 1024 / 1024).toFixed(1)} MiB`,
          );
        },
        onAck: (acked) => {
          result.ackedBytes = acked;
        },
        onProgress: (p) => {
          result.sentBytes = p.totalSent;
        },
        onStats: (stats) =>
          console.log(`[sender ${label} stats] ${formatStats(stats)}`),
      },
    );
    result.ok = true;
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
    console.log(`[sender ${label}] session ended: ${result.error}`);
  } finally {
    side?.peer.close();
    side?.client.close();
  }
  return result;
}

async function runResumeReceiver(
  signalBase: string,
  code: string,
  secretText: string,
  killAtBytes: number,
  label: string,
  ice: IceConfig = {},
): Promise<SessionResult> {
  const secret = secretFromText(secretText);
  if (!secret) throw new Error('bad secret text');
  const result = freshResult();
  let side: Awaited<ReturnType<typeof connectSide>> | null = null;
  let killed = false;
  try {
    side = await connectSide(signalBase, code, 'receiver', ice);
    console.log(`[receiver ${label}] direct channel open`);
    const received = await receiveFiles(side.channel, {
      secure: { secret, code },
      resume: true,
      resumeStore: chooseResumeStore(),
      sinkFactory: opfsSinkFactory(code),
      onResume: (info) => {
        result.haveBytes = info.haveBytes;
        result.resumed = info.resumed;
        console.log(
          `[receiver ${label}] ${info.resumed ? 'RESUMED' : 'fresh'}: ` +
            `holding ${(info.haveBytes / 1024 / 1024).toFixed(1)} of ` +
            `${(info.totalBytes / 1024 / 1024).toFixed(1)} MiB on disk`,
        );
      },
      onProgress: (p) => {
        result.receivedBytes = p.totalReceived;
        if (killAtBytes > 0 && !killed && p.totalReceived >= killAtBytes) {
          killed = true;
          console.log(
            `[receiver ${label}] killing connection at ` +
              `${(p.totalReceived / 1024 / 1024).toFixed(1)} MiB`,
          );
          side?.peer.close();
          side?.client.close();
        }
      },
      onStats: (stats) =>
        console.log(`[receiver ${label} stats] ${formatStats(stats)}`),
    });
    result.ok = true;
    result.receivedBytes = received[0].entry.size;
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
    console.log(`[receiver ${label}] session ended: ${result.error}`);
  } finally {
    side?.peer.close();
    side?.client.close();
  }
  return result;
}

/** SHA-256 of the received file as it stands in OPFS. */
async function hashReceived(code: string): Promise<{ size: number; sha256: string }> {
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle('drop-p2p');
  for await (const handle of dir.values()) {
    if (handle.kind === 'file' && handle.name.startsWith(`${code}-`)) {
      const file = await (handle as FileSystemFileHandle).getFile();
      const digest = await crypto.subtle.digest(
        'SHA-256',
        await file.arrayBuffer(),
      );
      return {
        size: file.size,
        sha256: [...new Uint8Array(digest)]
          .map((b) => b.toString(16).padStart(2, '0'))
          .join(''),
      };
    }
  }
  throw new Error('received file not found in OPFS');
}

declare global {
  interface Window {
    __dropResume: {
      runResumeSender: typeof runResumeSender;
      runResumeReceiver: typeof runResumeReceiver;
      hashReceived: typeof hashReceived;
    };
  }
}

window.__dropResume = { runResumeSender, runResumeReceiver, hashReceived };
