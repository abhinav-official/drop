/**
 * Browser entry for the S2 e2e proof. Bundled by esbuild into .build/,
 * loaded by two headless Chrome pages: one sender, one receiver.
 * Uses the real src/p2p code paths: signaling client, peer, transfer.
 *
 * Files generate from a seed inside the sender page, so a large file
 * never crosses the test harness. The Node script runs the same PRNG
 * to compute the expected SHA-256.
 */

import { createPeer, signalingNotes } from '../src/p2p/peer/peer';
import { secretFromText } from '../src/p2p/signaling/secret';
import { connectSignaling, roomUrl } from '../src/p2p/signaling/client';
import { receiveFiles } from '../src/p2p/transfer/receiver';
import { blobSource, sendFiles } from '../src/p2p/transfer/sender';
import { formatStats } from '../src/p2p/transfer/stats';

interface SeededFile {
  name: string;
  size: number;
  seed: number;
}

/** mulberry32 byte stream. The Node script mirrors this exactly. */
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

async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

interface IceConfig {
  iceServers?: RTCIceServer[];
  iceTransportPolicy?: RTCIceTransportPolicy;
}

async function runSender(
  signalBase: string,
  code: string,
  files: SeededFile[],
  ice: IceConfig = {},
  secretText = '',
) {
  const secret = secretFromText(secretText);
  if (!secret) throw new Error('bad secret text');
  const link = signalingNotes();
  const states: string[] = [];
  const peer = createPeer({
    role: 'sender',
    notes: link.notes,
    iceServers: ice.iceServers,
    iceTransportPolicy: ice.iceTransportPolicy,
    onState: (state) => states.push(state),
  });
  const client = await connectSignaling(roomUrl(signalBase, code), 'sender', link.handlers);
  link.attach(client);
  const channel = await peer.channel;
  const started = performance.now();
  await sendFiles(
    channel,
    files.map((file) =>
      blobSource(new Blob([seededBytes(file.size, file.seed) as BlobPart]), file.name),
    ),
    {
      onStats: (stats) => console.log(`[stats] ${formatStats(stats)}`),
      secure: { secret, code },
    },
  );
  const elapsedMs = performance.now() - started;
  peer.close();
  client.close();
  return { states, elapsedMs };
}

async function runReceiver(
  signalBase: string,
  code: string,
  ice: IceConfig = {},
  secretText = '',
) {
  const secret = secretFromText(secretText);
  if (!secret) throw new Error('bad secret text');
  const link = signalingNotes();
  const states: string[] = [];
  const peer = createPeer({
    role: 'receiver',
    notes: link.notes,
    iceServers: ice.iceServers,
    iceTransportPolicy: ice.iceTransportPolicy,
    onState: (state) => states.push(state),
  });
  const client = await connectSignaling(roomUrl(signalBase, code), 'receiver', link.handlers);
  link.attach(client);
  const channel = await peer.channel;
  const started = performance.now();
  const received = await receiveFiles(channel, {
    onStats: (stats) => console.log(`[stats] ${formatStats(stats)}`),
    secure: { secret, code },
  });
  const elapsedMs = performance.now() - started;
  const files = [];
  for (const file of received) {
    files.push({
      name: file.entry.name,
      size: file.blob.size,
      sha256: await sha256Hex(file.blob),
    });
  }
  peer.close();
  client.close();
  return { states, elapsedMs, files };
}

declare global {
  interface Window {
    __drop: { runSender: typeof runSender; runReceiver: typeof runReceiver };
  }
}

window.__drop = { runSender, runReceiver };
