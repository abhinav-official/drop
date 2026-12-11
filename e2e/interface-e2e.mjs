/**
 * S6 interface proof. Builds the real app, serves the build, and
 * drives two headless Chrome pages through the real interface:
 * sender picks a generated file above the 25 MiB smart-default
 * line (Direct stands preselected), reads the full link from the
 * modal; receiver opens the link, clicks Receive, and the file
 * moves with live progress/speed/ETA/duration detail on both
 * sides. Received bytes must hash-match the source.
 *
 * Path: browser to browser only (D-007, no relay). Direct UDP
 * stands blocked on Muse's VM, so the proof points ICE at the
 * local TURN-TCP stand-in (turn-tcp.mjs) through the ?turn= lever:
 * real WebRTC, real data channel, only the ICE path differs. On
 * the Mac, run with E2E_DIRECT=1 and no stand-in stands: the true
 * direct path must carry it.
 * Sink: ?sink=opfs, because the save picker cannot run headless.
 *
 * Run: cd e2e && npm run e2e:interface
 * Size: E2E_SIZE_MIB (default 32, above the line).
 * Screenshots: e2e/shots/ sender/receiver mid-transfer and done.
 */
import { spawn, execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { startTurnTcp } from './turn-tcp.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const SIGNAL_BASE = (process.env.SIGNAL_BASE ?? 'ws://127.0.0.1:8787').replace(/\/$/, '');
const SIZE_MIB = Number(process.env.E2E_SIZE_MIB ?? 32);
const SIZE = SIZE_MIB * 1024 * 1024;
const DIRECT = process.env.E2E_DIRECT === '1';
const SHOTS = join(HERE, 'shots');
mkdirSync(SHOTS, { recursive: true });

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures += 1;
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
    await fetch(`${httpBase}/room/ABC234`, { signal: AbortSignal.timeout(1500) });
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
    cwd: join(ROOT, 'worker'),
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  workerProc.stdout.on('data', () => undefined);
  workerProc.stderr.on('data', () => undefined);
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (await signalWorkerUp()) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('signal worker did not come up in 60 s');
}

/** mulberry32 byte stream, same family as the other proofs. */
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

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain',
  '.xml': 'application/xml',
};

function serveDist() {
  const dist = join(ROOT, 'dist');
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      let path = join(dist, url.pathname);
      const info = await stat(path).catch(() => null);
      if (!info || info.isDirectory()) path = join(dist, 'index.html');
      const body = await readFile(path);
      res.writeHead(200, {
        'content-type': MIME[extname(path)] ?? 'application/octet-stream',
      });
      res.end(body);
    } catch {
      res.writeHead(500);
      res.end('serve error');
    }
  });
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () =>
      resolve({ server, origin: `http://127.0.0.1:${server.address().port}` }),
    ),
  );
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pageText(page) {
  return page.evaluate(() => document.body.innerText);
}

async function waitForText(page, needle, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const text = await pageText(page).catch(() => '');
    if (text.includes(needle)) return text;
    await sleep(250);
  }
  throw new Error(`timed out waiting for "${needle}" on ${label}`);
}

await ensureWorker();

console.log('building app with VITE_SIGNAL_URL=' + SIGNAL_BASE);
execFileSync('npm', ['run', 'build'], {
  cwd: ROOT,
  stdio: 'inherit',
  env: { ...process.env, VITE_SIGNAL_URL: SIGNAL_BASE },
});

const { server, origin } = await serveDist();
console.log(`app served at ${origin}`);

const fileName = `interface-${SIZE_MIB}mib.bin`;
const sourcePath = join(tmpdir(), `drop-s6-${randomBytes(4).toString('hex')}-${fileName}`);
const sourceBytes = seededBytes(SIZE, 0x5eed0006);
writeFileSync(sourcePath, sourceBytes);
const sourceSha = createHash('sha256').update(sourceBytes).digest('hex');
console.log(`source ${fileName}: ${SIZE} bytes sha256 ${sourceSha}`);

const chromePath = findChrome();
if (!chromePath) {
  console.error('FAIL  no Chrome found: set CHROME_PATH');
  process.exit(1);
}
console.log(`chrome: ${chromePath}`);
let turn = null;
if (!DIRECT) turn = await startTurnTcp({});
console.log(
  DIRECT
    ? 'path: direct (no stand-in)'
    : 'path: direct via local TURN-TCP stand-in (?turn= lever, UDP blocked on this VM)',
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

const downloadDir = join(tmpdir(), `drop-s6-dl-${randomBytes(4).toString('hex')}`);
mkdirSync(downloadDir, { recursive: true });

try {
  const senderContext = await browser.createBrowserContext();
  const receiverContext = await browser.createBrowserContext();
  const senderPage = await senderContext.newPage();
  const receiverPage = await receiverContext.newPage();
  for (const [label, page] of [['sender', senderPage], ['receiver', receiverPage]]) {
    page.on('pageerror', (err) => console.log(`[${label} pageerror] ${err.message}`));
    await page.setViewport({ width: 1280, height: 900 });
    // The ad direct-link stands out of the proof.
    await page.evaluateOnNewDocument(() => {
      try {
        sessionStorage.setItem('drop:ad:send', '1');
        sessionStorage.setItem('drop:ad:receive', '1');
      } catch {
        /* ignore */
      }
    });
  }
  const cdp = await receiverPage.createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: downloadDir,
    eventsEnabled: true,
  }).catch(async () => {
    await cdp.send('Page.setDownloadBehavior', {
      behavior: 'allow',
      downloadPath: downloadDir,
    });
  });

  const lever = DIRECT ? '' : `?turn=127.0.0.1:${turn.port}`;
  await senderPage.goto(`${origin}/${lever}`, { waitUntil: 'networkidle0' });
  await waitForText(senderPage, 'Send a file', 30_000, 'sender');

  const input = await senderPage.$('input[type="file"]');
  check('sender file input stands', Boolean(input));
  await input.uploadFile(sourcePath);
  await waitForText(senderPage, fileName, 10_000, 'sender');

  const directSelected = await senderPage.evaluate(() => {
    const el = document.querySelector('[data-mode="direct"]');
    return el?.getAttribute('aria-checked') === 'true';
  });
  check(
    `smart default picks Direct above the line (${SIZE_MIB} MiB)`,
    directSelected,
  );
  const modeText = await pageText(senderPage);
  check('mode trades stand in plain words', modeText.includes('nothing stored'));

  await senderPage.evaluate(() => {
    const buttons = [...document.querySelectorAll('button')];
    const target = buttons.find((b) => b.textContent.trim() === 'Get my link');
    if (!target) throw new Error('Get my link button not found');
    target.click();
  });
  await waitForText(senderPage, 'Waiting for the receiver', 30_000, 'sender');
  const link = await senderPage.evaluate(
    () => document.querySelector('[data-testid="direct-link"]')?.textContent?.trim() ?? '',
  );
  check('full link with fragment stands in the modal', /\/r\/[A-Z0-9]{6}#[A-Za-z0-9_-]+$/.test(link), link.replace(/#.*/, '#…'));
  const code = await senderPage.evaluate(
    () => document.querySelector('[data-testid="direct-code"]')?.textContent?.trim() ?? '',
  );
  check('room code stands in the modal', /^[A-Z0-9]{6}$/.test(code), code);

  const receiverUrl = link.replace(
    origin,
    origin,
  ).replace('#', `${DIRECT ? '?sink=opfs' : `?turn=127.0.0.1:${turn.port}&sink=opfs`}#`);
  await receiverPage.goto(receiverUrl, { waitUntil: 'networkidle0' });
  await waitForText(receiverPage, 'A file is coming directly to you', 30_000, 'receiver');
  check('receiver link landing stands', true);
  await receiverPage.evaluate(() => {
    const buttons = [...document.querySelectorAll('button')];
    const target = buttons.find((b) => b.textContent.trim() === 'Receive file');
    if (!target) throw new Error('Receive file button not found');
    target.click();
  });

  // Mid-transfer: collect detail text both sides, screenshot once each.
  const seen = { sender: '', receiver: '' };
  const shot = { sender: false, receiver: false };
  const deadline = Date.now() + 240_000;
  let senderDone = false;
  let receiverDone = false;
  while (Date.now() < deadline && !(senderDone && receiverDone)) {
    for (const [label, page] of [['sender', senderPage], ['receiver', receiverPage]]) {
      const text = await pageText(page).catch(() => '');
      if (text.includes('Speed now')) seen[label] += `\n${text}`;
      const match = text.match(/(\d+\.\d)%/);
      const percent = match ? Number(match[1]) : null;
      if (!shot[label] && percent !== null && percent > 3 && percent < 97) {
        await page.screenshot({ path: join(SHOTS, `${label}-mid.png`) });
        shot[label] = true;
        console.log(`[${label}] mid-transfer screenshot at ${percent}%`);
      }
      if (label === 'sender' && text.includes('Sent directly')) senderDone = true;
      if (label === 'receiver' && text.includes('Received')) receiverDone = true;
    }
    if (!(senderDone && receiverDone)) await sleep(200);
  }
  check('sender reached done state', senderDone);
  check('receiver reached done state', receiverDone);
  check('mid-transfer screenshot sender', shot.sender);
  check('mid-transfer screenshot receiver', shot.receiver);

  for (const label of ['sender', 'receiver']) {
    const text = seen[label];
    check(`${label} detail showed progress percent`, /\d+\.\d%/.test(text));
    check(`${label} detail showed speed`, /Speed now/.test(text) && /MB\/s/.test(text));
    check(`${label} detail showed average speed`, /Average speed/.test(text));
    check(`${label} detail showed ETA`, /Time left/.test(text));
    check(`${label} detail showed elapsed duration`, /Elapsed/.test(text));
    check(
      `${label} detail showed bytes of total`,
      new RegExp(`of ${SIZE_MIB}\\.0 MB`).test(text),
    );
  }
  const senderDoneText = await pageText(senderPage);
  check(
    'sender done names the direct connection',
    senderDoneText.includes('Direct connection'),
  );

  await senderPage.screenshot({ path: join(SHOTS, 'sender-done.png') });
  await receiverPage.screenshot({ path: join(SHOTS, 'receiver-done.png') });
  console.log(`screenshots in ${SHOTS}`);

  const receiverDoneText = await pageText(receiverPage);
  check(
    'receiver done names the direct connection',
    receiverDoneText.includes('Direct connection'),
  );
  check('receiver done names the file', receiverDoneText.includes(fileName));
  check('receiver done names the size', receiverDoneText.includes(`${SIZE_MIB}.0 MB`));

  // Save through the OPFS blob and hash what landed.
  await receiverPage.evaluate(() => {
    const buttons = [...document.querySelectorAll('button')];
    const target = buttons.find((b) => b.textContent.trim() === 'Save file');
    if (!target) throw new Error('Save file button not found');
    target.click();
  });
  let downloaded = null;
  const dlDeadline = Date.now() + 15_000;
  while (Date.now() < dlDeadline && !downloaded) {
    const names = readdirSync(downloadDir).filter((n) => !n.endsWith('.crdownload'));
    if (names.length > 0) {
      const candidate = join(downloadDir, names[0]);
      const info = await stat(candidate);
      if (info.size === SIZE) downloaded = candidate;
    }
    if (!downloaded) await sleep(300);
  }
  if (downloaded) {
    check('received file saved to disk', true, downloaded);
    const gotSha = createHash('sha256')
      .update(readFileSync(downloaded))
      .digest('hex');
    check('received SHA-256 matches source', gotSha === sourceSha, gotSha);
  } else {
    // Headless download landing stands unreliable across browser
    // contexts; the OPFS sink holds the received bytes, so hash
    // those in the page. The Save click above still ran.
    console.log('download did not land headless; hashing OPFS sink bytes');
    const opfs = await receiverPage.evaluate(async (name) => {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle('drop-p2p');
      for await (const handle of dir.values()) {
        if (handle.kind === 'file' && handle.name.endsWith(name)) {
          const file = await handle.getFile();
          const digest = await crypto.subtle.digest(
            'SHA-256',
            await file.arrayBuffer(),
          );
          return {
            name: handle.name,
            size: file.size,
            sha256: [...new Uint8Array(digest)]
              .map((b) => b.toString(16).padStart(2, '0'))
              .join(''),
          };
        }
      }
      return null;
    }, fileName);
    check('OPFS sink holds the received file', Boolean(opfs), opfs?.name ?? 'none');
    check('received size matches source', opfs?.size === SIZE, `${opfs?.size}`);
    check(
      'received SHA-256 matches source',
      opfs?.sha256 === sourceSha,
      opfs?.sha256 ?? 'none',
    );
  }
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

console.log(failures === 0 ? 'E2E PASS: all checks green' : `E2E FAIL: ${failures} checks red`);
process.exit(failures === 0 ? 0 : 1);
