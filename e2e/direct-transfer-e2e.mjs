/**
 * End-to-end proof for S2 direct transfer with S3 crypto on. Two
 * real headless Chrome
 * peers pair through a local drop-signal Worker, open a real WebRTC
 * data channel, and move a large generated file (E2E_SIZE_MIB,
 * default 256) plus a small second file. Receiver SHA-256 must match
 * the source. Live stats lines print during the transfer.
 *
 * One-time setup:  npm install        (in e2e/, scratch deps only)
 * Run:             npm run e2e        (in e2e/)
 * The script starts the Worker itself (worker/ npm run dev) when
 * nothing answers on the signal base. To use a Worker you started:
 *   SIGNAL_BASE=ws://127.0.0.1:8787 E2E_SPAWN_WORKER=0 npm run e2e
 * Chrome: CHROME_PATH env, else a puppeteer-cache Chrome, else a
 * system Chrome/Chromium on PATH.
 * E2E_TURN_TCP=1 forces a relay candidate through the local TURN-TCP
 * stand-in (turn-tcp.mjs). Needed on Muse's VM, where UDP is blocked;
 * on the Mac leave it off and the direct path runs.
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
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const code = Array.from(randomBytes(6), (b) => ALPHABET[b % ALPHABET.length]).join('');
const wrongCode = Array.from(randomBytes(6), (b) => ALPHABET[b % ALPHABET.length]).join('');
// Fragment secret (D-001): 16 random bytes, base64url text. It rides
// into the pages as a parameter here; in the product it stands in
// the link fragment and no server sees it.
const secretText = randomBytes(16).toString('base64url');
const wrongSecretText = randomBytes(16).toString('base64url');

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures++;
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
    return true; // any HTTP answer means the Worker stands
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

// Bundle the real src/p2p code for the browser pages.
await build({
  entryPoints: [join(HERE, 'entry.ts')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  outfile: join(HERE, '.build', 'entry.js'),
});
const bundle = await readFile(join(HERE, '.build', 'entry.js'), 'utf8');

const server = createServer((req, res) => {
  if (req.url === '/entry.js') {
    res.writeHead(200, { 'content-type': 'text/javascript' });
    res.end(bundle);
  } else {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<!doctype html><title>drop e2e</title><script src="/entry.js"></script>');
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
console.log(`room ${code} on ${SIGNAL_BASE}`);

const SIZE_MIB = Number(process.env.E2E_SIZE_MIB ?? 256);
const files = [
  { name: `big-${SIZE_MIB}mib.bin`, size: SIZE_MIB * 1024 * 1024, seed: 0x5eed0001 },
  { name: 'small.bin', size: 12_345, seed: 0x5eed0002 },
];

/** mulberry32 byte stream, mirrored in entry.ts. */
function seededBytes(size, seed) {
  const out = Buffer.alloc(size);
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

for (const file of files) {
  file.sha256 = createHash('sha256').update(seededBytes(file.size, file.seed)).digest('hex');
  console.log(`source ${file.name}: ${file.size} bytes sha256 ${file.sha256}`);
}

await ensureWorker();

let turn = null;
let ice = {};
if (process.env.E2E_TURN_TCP === '1') {
  turn = await startTurnTcp({});
  ice = { iceServers: [turn.iceServer], iceTransportPolicy: 'relay' };
  console.log('ICE path: relay via local TURN-TCP stand-in (UDP blocked on this VM)');
} else {
  console.log('ICE path: direct (STUN only)');
}

const browser = await puppeteer.launch({
  executablePath: chromePath,
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    // Headless/VM Chrome cannot resolve mDNS host candidates; show real IPs.
    '--disable-features=WebRtcHideLocalIpsWithMdns',
  ],
});

try {
  const senderPage = await browser.newPage();
  const receiverPage = await browser.newPage();
  for (const [label, page] of [['sender', senderPage], ['receiver', receiverPage]]) {
    page.on('console', (msg) => console.log(`[${label} console] ${msg.text()}`));
    page.on('pageerror', (err) => console.log(`[${label} pageerror] ${err.message}`));
    await page.goto(pageUrl);
    await page.waitForFunction(() => Boolean(window.__drop));
  }

  // Wrong-secret scenario first: proof must refuse before any file
  // name moves. Both sides reject; the receiver gets no files.
  console.log(`wrong-secret room ${wrongCode}`);
  const wrongReceiver = receiverPage.evaluate(
    (base, room, iceConfig, secret) => window.__drop.runReceiver(base, room, iceConfig, secret),
    SIGNAL_BASE,
    wrongCode,
    ice,
    wrongSecretText,
  );
  const wrongSender = senderPage.evaluate(
    (base, room, payload, iceConfig, secret) =>
      window.__drop.runSender(base, room, payload, iceConfig, secret),
    SIGNAL_BASE,
    wrongCode,
    [{ name: 'never-sent.bin', size: 1000, seed: 0x5eed0003 }],
    ice,
    secretText,
  );
  const [wrongSenderResult, wrongReceiverResult] = await Promise.allSettled([
    wrongSender,
    wrongReceiver,
  ]);
  check(
    'wrong-secret receiver refused before names move',
    wrongReceiverResult.status === 'rejected' &&
      /proof failed|peer error/.test(String(wrongReceiverResult.reason)),
    wrongReceiverResult.status === 'rejected'
      ? String(wrongReceiverResult.reason).slice(0, 120)
      : 'receiver resolved',
  );
  check(
    'sender to wrong-secret receiver also refused',
    wrongSenderResult.status === 'rejected' &&
      /proof failed|peer error/.test(String(wrongSenderResult.reason)),
    wrongSenderResult.status === 'rejected'
      ? String(wrongSenderResult.reason).slice(0, 120)
      : 'sender resolved',
  );

  const started = Date.now();
  const receiverPromise = receiverPage.evaluate(
    (base, room, iceConfig, secret) => window.__drop.runReceiver(base, room, iceConfig, secret),
    SIGNAL_BASE,
    code,
    ice,
    secretText,
  );
  const senderPromise = senderPage.evaluate(
    (base, room, payload, iceConfig, secret) =>
      window.__drop.runSender(base, room, payload, iceConfig, secret),
    SIGNAL_BASE,
    code,
    files.map((f) => ({ name: f.name, size: f.size, seed: f.seed })),
    ice,
    secretText,
  );
  const [sender, receiver] = await Promise.all([senderPromise, receiverPromise]);
  const wallMs = Date.now() - started;

  console.log(`sender states: ${sender.states.join(' -> ')}`);
  console.log(`receiver states: ${receiver.states.join(' -> ')}`);
  check('both peers connected', sender.states.includes('connected') && receiver.states.includes('connected'));
  const total = files.reduce((sum, f) => sum + f.size, 0);
  check('two files received', receiver.files.length === 2);
  for (const source of files) {
    const got = receiver.files.find((f) => f.name === source.name);
    check(
      `${source.name} size and SHA-256 match`,
      got?.size === source.size && got?.sha256 === source.sha256,
      got ? `${got.size} bytes sha256 ${got.sha256}` : 'missing',
    );
  }
  console.log(
    `timing: wall ${wallMs} ms, sender send ${Math.round(sender.elapsedMs)} ms, ` +
      `receiver receive ${Math.round(receiver.elapsedMs)} ms, ` +
      `${(total / 1024 / 1024 / (wallMs / 1000)).toFixed(1)} MiB/s wall`,
  );
} finally {
  await browser.close();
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

console.log(failures === 0 ? '\nE2E PASS: all checks green' : `\nE2E FAIL: ${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
