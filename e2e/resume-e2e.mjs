/**
 * S5 kill-and-resume proof. Forced sealed relay, crypto on, at
 * least 128 MiB to a real file sink on disk. Session 1 kills the
 * receiver socket mid-transfer; session 2 reconnects with the same
 * room code and secret, resumes from the persisted record, and
 * must move only missing chunks. Final SHA-256 must match, and
 * resent bytes must stand under the file size.
 *
 * Run: cd e2e && npm run e2e:resume
 * Worker: spawns `cd worker && npm run dev` unless one stands at
 * SIGNAL_BASE (default ws://127.0.0.1:8787). RESUME_E2E_MIB sets
 * the file size (default 128).
 */
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const HERE = dirname(fileURLToPath(import.meta.url));
const SIGNAL_BASE = (process.env.SIGNAL_BASE ?? 'ws://127.0.0.1:8787').replace(/\/$/, '');
const SIZE = Number(process.env.RESUME_E2E_MIB ?? 128) * 1024 * 1024;
const SEED = 0x5eed;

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

/** Mirror of the entry's seeded file. */
function expectedSha256(size, seed) {
  const hash = createHash('sha256');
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

const workDir = await mkdtemp(join(tmpdir(), 'drop-resume-e2e-'));
const sinkPath = join(workDir, 'received.mkv');
const storePath = join(workDir, 'resume-record.json');

try {
  await ensureWorker();
  await build({
    entryPoints: [join(HERE, 'resume-entry.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'es2022',
    outfile: join(HERE, '.build', 'resume-entry.mjs'),
  });
  const entry = await import(join(HERE, '.build', 'resume-entry.mjs'));

  console.log(
    `room ${code} on ${SIGNAL_BASE}, file ${(SIZE / 1024 / 1024).toFixed(0)} MiB, forced relay, kill at 40%`,
  );
  const started = Date.now();

  const [sent1, received1] = await Promise.all([
    entry.runResumeSender(SIGNAL_BASE, code, secretText, SIZE, SEED, 's1'),
    entry.runResumeReceiver(
      SIGNAL_BASE, code, secretText, sinkPath, storePath,
      Math.floor(SIZE * 0.4), 's1',
    ),
  ]);
  check('session 1 interrupted, not complete', !sent1.ok && !received1.ok);
  check(
    'session 1 moved a real partial',
    received1.receivedBytes >= SIZE * 0.4 && received1.receivedBytes < SIZE,
    `${(received1.receivedBytes / 1024 / 1024).toFixed(1)} MiB held`,
  );

  // The room must empty before the same roles rejoin.
  await new Promise((r) => setTimeout(r, 1000));

  const [sent2, received2] = await Promise.all([
    entry.runResumeSender(SIGNAL_BASE, code, secretText, SIZE, SEED, 's2'),
    entry.runResumeReceiver(SIGNAL_BASE, code, secretText, sinkPath, storePath, 0, 's2'),
  ]);
  const wallSeconds = (Date.now() - started) / 1000;

  check('session 2 resumed marker, sender side', sent2.resumed && sent2.haveBytes > 0,
    `${(sent2.haveBytes / 1024 / 1024).toFixed(1)} MiB already held`);
  check('session 2 resumed marker, receiver side', received2.resumed);
  check('session 2 completes both sides', sent2.ok && received2.ok);
  check(
    'only missing chunks resent',
    sent2.sentBytes < SIZE &&
      Math.abs(sent2.sentBytes - (SIZE - sent2.haveBytes)) < 1024 * 1024,
    `resent ${(sent2.sentBytes / 1024 / 1024).toFixed(1)} of ${(SIZE / 1024 / 1024).toFixed(0)} MiB`,
  );
  const hashed = await entry.hashFile(sinkPath);
  check('received file size matches', hashed.size === SIZE, `${hashed.size} bytes`);
  check(
    'SHA-256 match end to end after resume',
    hashed.sha256 === expectedSha256(SIZE, SEED),
    hashed.sha256.slice(0, 16),
  );
  console.log(
    `total moved ${((sent1.sentBytes + sent2.sentBytes) / 1024 / 1024).toFixed(1)} MiB ` +
      `for a ${(SIZE / 1024 / 1024).toFixed(0)} MiB file; wall ${wallSeconds.toFixed(1)}s`,
  );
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
  await rm(workDir, { recursive: true, force: true });
}

console.log(failures === 0 ? 'E2E PASS: all checks green' : `E2E FAIL: ${failures} check(s) red`);
process.exit(failures === 0 ? 0 : 1);
