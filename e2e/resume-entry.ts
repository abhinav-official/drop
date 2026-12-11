/**
 * Node entry for the S5 kill-and-resume proof. Bundled by esbuild,
 * run by resume-e2e.mjs against the local drop-signal Worker.
 * Real src/p2p code paths: signaling, forced sealed relay, crypto,
 * resume. The receiver writes to a real file on disk through an
 * injected sink and persists its resume record to a JSON file, so
 * the second session proves state survived outside process memory
 * of the transfer layer. Session 1 kills the receiver socket
 * mid-transfer; session 2 reconnects with the same code and
 * secret and must move only missing chunks.
 */

import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, rm, stat, writeFile, type FileHandle } from 'node:fs/promises';
import { dirname } from 'node:path';
import { connectTransport } from '../src/p2p/relay/path';
import { signalingRelayLink } from '../src/p2p/relay/transport';
import { signalingNotes } from '../src/p2p/peer/peer';
import { secretFromText } from '../src/p2p/signaling/secret';
import { connectSignaling, roomUrl } from '../src/p2p/signaling/client';
import type { Role } from '../src/p2p/signaling/types';
import { receiveFiles } from '../src/p2p/transfer/receiver';
import { blobSource, sendFiles } from '../src/p2p/transfer/sender';
import { formatStats } from '../src/p2p/transfer/stats';
import type { FileSink, SinkFactory } from '../src/p2p/transfer/sink';
import type { ResumeRecord, ResumeStore } from '../src/p2p/transfer/resume-store';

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

/** File-backed resume store: record survives as JSON on disk. */
function fileResumeStore(path: string): ResumeStore {
  return {
    async load(code) {
      try {
        const record = JSON.parse(await readFile(path, 'utf8')) as ResumeRecord;
        return record.code === code ? record : null;
      } catch {
        return null;
      }
    },
    async save(record) {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, JSON.stringify(record));
    },
    async clear() {
      await rm(path, { force: true });
    },
  };
}

/** Real disk sink over node:fs, the shape OPFS/FSA present. */
function diskSinkFactory(path: string): SinkFactory {
  return {
    kind: 'custom',
    async open(_entry, options) {
      await mkdir(dirname(path), { recursive: true });
      let handle: FileHandle | null = await open(path, options.existing ? 'r+' : 'w+');
      const ensure = async (): Promise<FileHandle> => {
        if (!handle) handle = await open(path, 'r+');
        return handle;
      };
      const sink: FileSink = {
        kind: 'custom',
        async write(offset, payload) {
          await (await ensure()).write(payload, 0, payload.byteLength, offset);
        },
        async read(start, end) {
          const out = new Uint8Array(Math.max(0, end - start));
          if (out.byteLength > 0) await (await ensure()).read(out, 0, out.byteLength, start);
          return out;
        },
        async size() {
          return (await stat(path)).size;
        },
        async suspend() {
          if (handle) {
            await handle.sync();
            await handle.close();
            handle = null;
          }
        },
        async finish() {
          await this.suspend();
          return null;
        },
        async discard() {
          await this.suspend();
          await rm(path, { force: true });
        },
      };
      return { sink, ref: path };
    },
  };
}

async function connectSide(signalBase: string, code: string, role: Role) {
  const notes = signalingNotes();
  const relay = signalingRelayLink();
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
  relay.attach(client);
  return { notes, relay, client };
}

export interface SessionResult {
  ok: boolean;
  error?: string;
  sentBytes: number;
  haveBytes: number;
  resumed: boolean;
  ackedBytes: number;
}

export async function runResumeSender(
  signalBase: string,
  code: string,
  secretText: string,
  size: number,
  seed: number,
  label: string,
): Promise<SessionResult> {
  const secret = secretFromText(secretText);
  if (!secret) throw new Error('bad secret text');
  const side = await connectSide(signalBase, code, 'sender');
  const result: SessionResult = {
    ok: false,
    sentBytes: 0,
    haveBytes: 0,
    resumed: false,
    ackedBytes: 0,
  };
  try {
    const connected = await connectTransport({
      role: 'sender',
      notes: side.notes.notes,
      link: side.relay.link,
      forceRelay: true,
      createPeerFn: () => {
        throw new Error('direct peer must not stand up on the forced relay path');
      },
      onPath: (path) => console.log(`[sender ${label}] path: ${path}`),
    });
    await sendFiles(
      connected.channel,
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
          console.log(`[sender ${label} stats] ${formatStats(stats)} path=relay`),
      },
    );
    result.ok = true;
    connected.close();
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
    console.log(`[sender ${label}] session ended: ${result.error}`);
  } finally {
    side.client.close();
  }
  return result;
}

export async function runResumeReceiver(
  signalBase: string,
  code: string,
  secretText: string,
  sinkPath: string,
  storePath: string,
  killAtBytes: number,
  label: string,
): Promise<SessionResult & { receivedBytes: number }> {
  const secret = secretFromText(secretText);
  if (!secret) throw new Error('bad secret text');
  const side = await connectSide(signalBase, code, 'receiver');
  const result: SessionResult & { receivedBytes: number } = {
    ok: false,
    sentBytes: 0,
    haveBytes: 0,
    resumed: false,
    ackedBytes: 0,
    receivedBytes: 0,
  };
  let killed = false;
  try {
    const connected = await connectTransport({
      role: 'receiver',
      notes: side.notes.notes,
      link: side.relay.link,
      forceRelay: true,
      onPath: (path) => console.log(`[receiver ${label}] path: ${path}`),
    });
    const received = await receiveFiles(connected.channel, {
      secure: { secret, code },
      resume: true,
      resumeStore: fileResumeStore(storePath),
      sinkFactory: diskSinkFactory(sinkPath),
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
          side.client.close();
        }
      },
      onStats: (stats) =>
        console.log(`[receiver ${label} stats] ${formatStats(stats)} path=relay`),
    });
    result.ok = true;
    result.receivedBytes = received[0].entry.size;
    connected.close();
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
    console.log(`[receiver ${label}] session ended: ${result.error}`);
  } finally {
    side.client.close();
  }
  return result;
}

/** Streaming SHA-256 of the received file, for the script check. */
export async function hashFile(path: string): Promise<{ size: number; sha256: string }> {
  const { createHash } = await import('node:crypto');
  const hash = createHash('sha256');
  let size = 0;
  for await (const chunk of createReadStream(path)) {
    size += (chunk as Buffer).length;
    hash.update(chunk as Buffer);
  }
  return { size, sha256: hash.digest('hex') };
}
