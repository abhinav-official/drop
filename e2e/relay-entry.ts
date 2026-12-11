/**
 * Node entry for the S4 sealed-relay proof. Bundled by esbuild,
 * run by relay-e2e.mjs against the local drop-signal Worker.
 * Uses the real src/p2p code paths: signaling client, path
 * selection forced to relay (no WebRTC data channel at all),
 * crypto, transfer. Node 22+ supplies WebSocket and WebCrypto.
 *
 * The file generates from a seed with a plaintext marker planted at
 * every chunk start. Every frame handed to the Worker stands logged
 * on both sides; the proof asserts neither the marker nor the file
 * name appears in any of them. The relay saw ciphertext only.
 */

import { connectTransport } from '../src/p2p/relay/path';
import { signalingRelayLink } from '../src/p2p/relay/transport';
import { signalingNotes } from '../src/p2p/peer/peer';
import { secretFromText } from '../src/p2p/signaling/secret';
import { connectSignaling, roomUrl } from '../src/p2p/signaling/client';
import type { Role } from '../src/p2p/signaling/types';
import { receiveFiles } from '../src/p2p/transfer/receiver';
import { blobSource, sendFiles } from '../src/p2p/transfer/sender';
import { formatStats } from '../src/p2p/transfer/stats';

export const MARKER = 'PLAINTEXT-MARKER-drop-relay-proof';
export const FILE_NAME = 'relay-secret-film.mkv';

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
  // Plant the marker at every 64 KiB chunk start, so a plaintext
  // leak in any chunk would carry it.
  const marker = new TextEncoder().encode(MARKER);
  for (let at = 0; at + marker.byteLength <= size; at += 64 * 1024) {
    out.set(marker, at);
  }
  return out;
}

async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

interface FrameLog {
  frames: number;
  bytes: number;
  markerFound: boolean;
  nameFound: boolean;
}

function contains(haystack: Uint8Array, needle: Uint8Array): boolean {
  outer: for (let i = 0; i + needle.byteLength <= haystack.byteLength; i++) {
    for (let j = 0; j < needle.byteLength; j++) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return true;
  }
  return false;
}

/**
 * Connect one side: signaling client, note bus, relay link with a
 * frame log wrapped around every binary frame sent to the Worker.
 */
async function connectSide(signalBase: string, code: string, role: Role) {
  const notes = signalingNotes();
  const relay = signalingRelayLink();
  const log: FrameLog = { frames: 0, bytes: 0, markerFound: false, nameFound: false };
  const marker = new TextEncoder().encode(MARKER);
  const name = new TextEncoder().encode(FILE_NAME);
  const client = await connectSignaling(roomUrl(signalBase, code), role, {
    ...notes.handlers,
    ...relay.handlers,
    onPresence: (event) => {
      notes.handlers.onPresence(event);
      relay.handlers.onPresence(event);
    },
    onError: (error) => console.log(`[${role}] signaling error: ${error.code}`),
  });
  notes.attach(client);
  relay.attach({
    sendBinary(data) {
      const bytes = new Uint8Array(data);
      log.frames += 1;
      log.bytes += bytes.byteLength;
      if (!log.markerFound && contains(bytes, marker)) log.markerFound = true;
      if (!log.nameFound && contains(bytes, name)) log.nameFound = true;
      client.sendBinary(data);
    },
    sendRelayCredit: (consumed) => client.sendRelayCredit(consumed),
  });
  return { notes, relay, client, log };
}

export async function runRelaySender(
  signalBase: string,
  code: string,
  secretText: string,
  size: number,
  seed: number,
) {
  const secret = secretFromText(secretText);
  if (!secret) throw new Error('bad secret text');
  const side = await connectSide(signalBase, code, 'sender');
  const connected = await connectTransport({
    role: 'sender',
    notes: side.notes.notes,
    link: side.relay.link,
    forceRelay: true,
    createPeerFn: () => {
      throw new Error('direct peer must not stand up on the forced relay path');
    },
    onPath: (path) => console.log(`[sender] path: ${path}`),
  });
  const started = performance.now();
  await sendFiles(
    connected.channel,
    [blobSource(new Blob([seededBytes(size, seed) as BlobPart]), FILE_NAME)],
    {
      onStats: (stats) => console.log(`[sender stats] ${formatStats(stats)} path=relay`),
      secure: { secret, code },
    },
  );
  const elapsedMs = performance.now() - started;
  connected.close();
  side.client.close();
  return { path: connected.path, elapsedMs, log: side.log };
}

export async function runRelayReceiver(
  signalBase: string,
  code: string,
  secretText: string,
) {
  const secret = secretFromText(secretText);
  if (!secret) throw new Error('bad secret text');
  const side = await connectSide(signalBase, code, 'receiver');
  const connected = await connectTransport({
    role: 'receiver',
    notes: side.notes.notes,
    link: side.relay.link,
    forceRelay: true,
    onPath: (path) => console.log(`[receiver] path: ${path}`),
  });
  const started = performance.now();
  const received = await receiveFiles(connected.channel, {
    onStats: (stats) => console.log(`[receiver stats] ${formatStats(stats)} path=relay`),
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
  connected.close();
  side.client.close();
  return { path: connected.path, elapsedMs, files, log: side.log };
}
