/**
 * S5 kill-and-resume proof. Two real headless Chrome peers, crypto
 * on, at least 128 MiB to an OPFS disk sink. Session 1 kills the
 * receiver connection mid-transfer; session 2 stands on fresh
 * pages in the same browser contexts (OPFS and the IndexedDB
 * resume record survive, as after a reload), reconnects with the
 * same room code and secret, resumes from the persisted record,
 * and must move only missing chunks. Final SHA-256 must match,
 * and resent bytes must stand under the file size.
 *
 * Path: browser to browser only (D-007, no relay). Direct UDP
 * stands blocked on Muse's VM, so ICE runs through the local
 * TURN-TCP stand-in (turn-tcp.mjs): real WebRTC, real data
 * channel, only the ICE path differs. On the Mac, run with
 * E2E_DIRECT=1 and no stand-in stands.
 *
 * Run: cd e2e && npm run e2e:resume
 * Worker: spawns `cd worker && npm run dev` unless one stands at
 * SIGNAL_BASE (default ws://127.0.0.1:8787). RESUME_E2E_MIB sets
 * the file size (default 128).
 */
import { spawn, execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import puppeteer from 'puppeteer-core';
import { startTurnTcp } from './turn-tcp.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SIGNAL_BASE = (process.env.SIGNAL_BASE ?? 'ws://127.0.0.1:8787').replace(/\/$/, '');
const SIZE = Number(process.env.RESUME_E2E_MIB ?? 128) * 1024 * 1024;
const SEED = 0x5eed;
const DIRECT = process.env.E2E_DIRECT === '1';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const code = [...randomBytes(6)]
  .map((b) => ALPHABET[b % ALPHABET.length])
  .join('');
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

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const cache = join(homedir(), '.cache', 'puppeteer', 'chrome');
  if (existsSync(cache)) {
    for (const version of readdirSync(cache).sort().reverse()) {
      const candidate = join(cache, version, 'chrome-linux64', 'chrome');
      if (existsSync(candidate)) return candidate;
      const macCandidate = join(
        cache, version, 'chrome-mac-arm64', 'Google Chrome for Testing.app',
        'Contents', 'MacOS', 'Google Chrome for Testing',
      );
      if (existsSync(macCandidate)) return macCandidate;
    }
  }
  for (const name of ['google-chrome', 'chromium', 'chromium-browser']) {
    try {
      return execFileSync('which', [name], { encoding: 'utf8' }).trim();
    } catch {
      // keep looking
    }
  }
  return null;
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

await ensureWorker();
await build({
  entryPoints: [join(HERE, 'resume-entry.ts')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  outfile: join(HERE, '.build', 'resume-entry.js'),
});
const bundle = await readFile(join(HERE, '.build', 'resume-entry.js'), 'utf8');
const server = createServer((req, res) => {
  if (req.url === '/resume-entry.js') {
    res.writeHead(200, { 'content-type': 'text/javascript' });
    res.end(bundle);
  } else {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<!doctype html><title>drop resume e2e</title><script src="/resume-entry.js"></script>');
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const pageUrl = `http://127.0.0.1:${server.address().port}/`;

const chromePath = findChrome();
if (!chromePath) {
  console.error('FAIL  no Chrome found: set CHROME_PATH');
  process.exit(1);
}
console.log(`chrome: ${chromePath}`);

let turn = null;
let ice = {};
if (!DIRECT) {
  turn = await startTurnTcp({});
  ice = { iceServers: [turn.iceServer], iceTransportPolicy: 'relay' };
  console.log('ICE path: direct via local TURN-TCP stand-in (UDP blocked on this VM)');
} else {
  console.log('ICE path: direct (STUN only, no stand-in)');
}
console.log(
  `room ${code} on ${SIGNAL_BASE}, file ${(SIZE / 1024 / 1024).toFixed(0)} MiB, kill at 40%`,
);

const browser = await puppeteer.launch({
  executablePath: chromePath,
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-features=WebRtcHideLocalIpsWithMdns',
  ],
});

try {
  const senderContext = await browser.createBrowserContext();
  const receiverContext = await browser.createBrowserContext();

  async function freshPage(context, label) {
    const page = await context.newPage();
    page.on('console', (msg) => console.log(`[${label} console] ${msg.text()}`));
    page.on('pageerror', (err) => console.log(`[${label} pageerror] ${err.message}`));
    await page.goto(pageUrl);
    await page.waitForFunction(() => Boolean(window.__dropResume));
    return page;
  }

  const started = Date.now();

  // Session 1: kill the receiver connection at 40%.
  let senderPage = await freshPage(senderContext, 'sender s1');
  let receiverPage = await freshPage(receiverContext, 'receiver s1');
  const [sent1, received1] = await Promise.all([
    senderPage.evaluate(
      (base, room, secret, size, seed, iceConfig) =>
        window.__dropResume.runResumeSender(base, room, secret, size, seed, 's1', iceConfig),
      SIGNAL_BASE, code, secretText, SIZE, SEED, ice,
    ),
    receiverPage.evaluate(
      (base, room, secret, killAt, iceConfig) =>
        window.__dropResume.runResumeReceiver(base, room, secret, killAt, 's1', iceConfig),
      SIGNAL_BASE, code, secretText, Math.floor(SIZE * 0.4), ice,
    ),
  ]);
  check('session 1 interrupted, not complete', !sent1.ok && !received1.ok);
  check(
    'session 1 moved a real partial',
    received1.receivedBytes >= SIZE * 0.4 && received1.receivedBytes < SIZE,
    `${(received1.receivedBytes / 1024 / 1024).toFixed(1)} MiB held`,
  );
  await senderPage.close();
  await receiverPage.close();

  // The room must empty before the same roles rejoin.
  await new Promise((r) => setTimeout(r, 1000));

  // Session 2: fresh pages, same contexts. OPFS partial and the
  // IndexedDB record stand as after a reload.
  senderPage = await freshPage(senderContext, 'sender s2');
  receiverPage = await freshPage(receiverContext, 'receiver s2');
  const [sent2, received2] = await Promise.all([
    senderPage.evaluate(
      (base, room, secret, size, seed, iceConfig) =>
        window.__dropResume.runResumeSender(base, room, secret, size, seed, 's2', iceConfig),
      SIGNAL_BASE, code, secretText, SIZE, SEED, ice,
    ),
    receiverPage.evaluate(
      (base, room, secret, killAt, iceConfig) =>
        window.__dropResume.runResumeReceiver(base, room, secret, killAt, 's2', iceConfig),
      SIGNAL_BASE, code, secretText, 0, ice,
    ),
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
  const hashed = await receiverPage.evaluate(
    (room) => window.__dropResume.hashReceived(room),
    code,
  );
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
  await browser.close().catch(() => undefined);
  server.close();
  turn?.close();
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
