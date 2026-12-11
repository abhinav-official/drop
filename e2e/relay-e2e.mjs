/**
 * S4 sealed-relay proof. Forced relay, no WebRTC data channel:
 * sender and receiver run the real src/p2p code in Node against the
 * local drop-signal Worker, crypto on, at least 128 MiB, SHA-256
 * match, live stats, and a frame log proving the relay handled
 * ciphertext only. Raw-socket checks prove the room refuses
 * oversize frames and window floods.
 *
 * Run: cd e2e && npm run e2e:relay
 * Worker: spawns `cd worker && npm run dev` unless one stands at
 * SIGNAL_BASE (default ws://127.0.0.1:8787). E2E_SPAWN_WORKER=0
 * forbids spawning. RELAY_E2E_MIB sets the file size (default 128).
 */
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const HERE = dirname(fileURLToPath(import.meta.url));
const SIGNAL_BASE = (process.env.SIGNAL_BASE ?? 'ws://127.0.0.1:8787').replace(/\/$/, '');
const SIZE = Number(process.env.RELAY_E2E_MIB ?? 128) * 1024 * 1024;
const SEED = 0x5eed;
const MARKER = 'PLAINTEXT-MARKER-drop-relay-proof';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const makeCode = () =>
  [...randomBytes(6)].map((b) => ALPHABET[b % ALPHABET.length]).join('');
const code = makeCode();
const secretText = randomBytes(16).toString('base64url');

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures += 1;
}

/** Mirror of the entry's seeded file, marker planted per chunk. */
function expectedSha256(size, seed) {
  const hash = createHash('sha256');
  const marker = Buffer.from(MARKER);
  let state = seed >>> 0;
  const chunk = Buffer.alloc(64 * 1024);
  for (let at = 0; at < size; at += chunk.length) {
    const n = Math.min(chunk.length, size - at);
    for (let i = 0; i < n; i += 4) {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      const word = (t ^ (t >>> 14)) >>> 0;
      chunk[i] = word & 0xff;
      if (i + 1 < n) chunk[i + 1] = (word >> 8) & 0xff;
      if (i + 2 < n) chunk[i + 2] = (word >> 16) & 0xff;
      if (i + 3 < n) chunk[i + 3] = (word >> 24) & 0xff;
    }
    if (n >= marker.length) marker.copy(chunk, 0);
    hash.update(chunk.subarray(0, n));
  }
  return hash.digest('hex');
}

async function signalWorkerUp() {
  try {
    const httpBase = SIGNAL_BASE.replace(/^ws/, 'http');
    await fetch(`${httpBase}/room/${code}`, { signal: AbortSignal.timeout(1500) });
    return true;
  } catch {
    return false;
  }
}

let workerProc = null;
async function ensureWorker() {
  if (await signalWorkerUp()) {
    console.log(`signal worker already up at ${SIGNAL_BASE}`);
    return;
  }
  if (process.env.E2E_SPAWN_WORKER === '0') {
    throw new Error(`no signal worker at ${SIGNAL_BASE} and E2E_SPAWN_WORKER=0`);
  }
  console.log('starting signal worker: cd worker && npm run dev');
  workerProc = spawn('npm', ['run', 'dev'], {
    cwd: join(HERE, '..', 'worker'),
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  workerProc.stdout.on('data', () => undefined);
  workerProc.stderr.on('data', () => undefined);
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (await signalWorkerUp()) {
      console.log(`signal worker up at ${SIGNAL_BASE}`);
      return;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('signal worker did not come up in 60 s');
}

/** Raw room socket for refusal checks. Resolves on hello answer. */
function rawPeer(roomCode, role) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`${SIGNAL_BASE}/room/${roomCode}`);
    socket.binaryType = 'arraybuffer';
    const peer = {
      socket,
      texts: [],
      binaries: 0,
      closeCode: null,
      waiters: [],
      waitFor(predicate, timeoutMs = 10_000) {
        const found = peer.texts.find(predicate);
        if (found) return Promise.resolve(found);
        return new Promise((res, rej) => {
          const timer = setTimeout(() => rej(new Error('waitFor timed out')), timeoutMs);
          peer.waiters.push((frame) => {
            if (predicate(frame)) {
              clearTimeout(timer);
              res(frame);
              return true;
            }
            return false;
          });
        });
      },
    };
    socket.addEventListener('open', () =>
      socket.send(JSON.stringify({ type: 'hello', role })),
    );
    socket.addEventListener('message', (event) => {
      if (event.data instanceof ArrayBuffer) {
        peer.binaries += 1;
        return;
      }
      const frame = JSON.parse(String(event.data));
      peer.texts.push(frame);
      peer.waiters = peer.waiters.filter((w) => !w(frame));
      if (frame.type === 'presence') resolve(peer);
    });
    socket.addEventListener('close', (event) => {
      peer.closeCode = event.code;
    });
    socket.addEventListener('error', () => reject(new Error('raw socket error')));
  });
}

async function refusalChecks() {
  // Oversize binary: refused with an error, never relayed.
  const roomA = makeCode();
  const aSender = await rawPeer(roomA, 'sender');
  const aReceiver = await rawPeer(roomA, 'receiver');
  aSender.socket.send(new ArrayBuffer(300 * 1024));
  const oversize = await aSender.waitFor(
    (f) => f.type === 'error' && f.code === 'frame-too-large',
  );
  check('oversize relay frame refused', Boolean(oversize));
  await new Promise((r) => setTimeout(r, 300));
  check('oversize frame not relayed', aReceiver.binaries === 0);
  aSender.socket.close();
  aReceiver.socket.close();

  // Window flood: receiver never grants credit, sender blasts past
  // window plus slack. The room errors and closes the sender.
  const roomB = makeCode();
  const bSender = await rawPeer(roomB, 'sender');
  const bReceiver = await rawPeer(roomB, 'receiver');
  const frame = new ArrayBuffer(256 * 1024);
  for (let i = 0; i < 24; i++) {
    try {
      bSender.socket.send(frame);
    } catch {
      break;
    }
  }
  const flood = await bSender.waitFor(
    (f) => f.type === 'error' && f.code === 'relay-window',
  );
  check('window flood refused at the room', Boolean(flood));
  const deadline = Date.now() + 5_000;
  while (bSender.closeCode === null && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 100));
  }
  check('flooding sender closed by room', bSender.closeCode === 4003, `close ${bSender.closeCode}`);
  bReceiver.socket.close();
}

try {
  await ensureWorker();
  await build({
    entryPoints: [join(HERE, 'relay-entry.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'es2022',
    outfile: join(HERE, '.build', 'relay-entry.mjs'),
  });
  const entry = await import(join(HERE, '.build', 'relay-entry.mjs'));

  console.log(`room ${code} on ${SIGNAL_BASE}, file ${(SIZE / 1024 / 1024).toFixed(0)} MiB, forced relay`);
  const started = Date.now();
  const [sent, received] = await Promise.all([
    entry.runRelaySender(SIGNAL_BASE, code, secretText, SIZE, SEED),
    entry.runRelayReceiver(SIGNAL_BASE, code, secretText),
  ]);
  const wallSeconds = (Date.now() - started) / 1000;

  check('sender path is relay', sent.path === 'relay');
  check('receiver path is relay', received.path === 'relay');
  check('one file received', received.files.length === 1);
  check('file size matches', received.files[0]?.size === SIZE, `${received.files[0]?.size} bytes`);
  check(
    'SHA-256 match end to end',
    received.files[0]?.sha256 === expectedSha256(SIZE, SEED),
    received.files[0]?.sha256?.slice(0, 16),
  );
  check(
    'no plaintext marker in frames the relay handled',
    !sent.log.markerFound && !received.log.markerFound,
    `${sent.log.frames + received.log.frames} frames logged`,
  );
  check(
    'no file name in frames the relay handled',
    !sent.log.nameFound && !received.log.nameFound,
  );
  console.log(
    `relayed ${(sent.log.bytes / 1024 / 1024).toFixed(1)} MiB sender->room in ${sent.log.frames} frames; ` +
      `wall ${wallSeconds.toFixed(1)}s, ${(SIZE / 1024 / 1024 / wallSeconds).toFixed(1)} MiB/s`,
  );

  await refusalChecks();
} catch (error) {
  console.error('FAIL  e2e error:', error);
  failures += 1;
} finally {
  if (workerProc) {
    try {
      process.kill(-workerProc.pid, 'SIGTERM');
    } catch {
      workerProc.kill('SIGTERM');
    }
  }
}

console.log(failures === 0 ? 'E2E PASS: all checks green' : `E2E FAIL: ${failures} check(s) red`);
process.exit(failures === 0 ? 0 : 1);
