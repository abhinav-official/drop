/**
 * Live proof against a deployed origin (preview or production).
 * Direct: 30 MiB file, sender link, receiver OPFS sink, hash match.
 * Code: small file up, code typed on receiver, download bytes match.
 * Run on the Mac: CHROME_PATH=... node e2e/live-proof.mjs <origin> <direct|code>
 */
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const ORIGIN = (process.argv[2] ?? '').replace(/\/$/, '');
const MODE = process.argv[3] ?? 'direct';
if (!ORIGIN) throw new Error('origin argument stands required');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitText(page, needle, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const text = await page.evaluate(() => document.body.innerText);
    if (text.includes(needle)) return text;
    await sleep(500);
  }
  const dump = await page.evaluate(() => document.body.innerText.slice(0, 3000)).catch(() => '');
  console.log('TIMEOUT_DUMP', needle, JSON.stringify(dump));
  throw new Error(`timeout waiting for: ${needle}`);
}
async function clickText(page, label) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const hit = await page.evaluate((t) => {
      const target = [...document.querySelectorAll('button, [role=button], a')].find(
        (b) => b.textContent.trim().includes(t),
      );
      if (!target) return false;
      target.click();
      return true;
    }, label);
    if (hit) return;
    await sleep(500);
  }
  throw new Error(`button not found: ${label}`);
}
async function waitSelector(page, selector, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const hit = await page.evaluate((s) => Boolean(document.querySelector(s)), selector);
    if (hit) return;
    await sleep(500);
  }
  const dump = await page.evaluate(() => document.body.innerText.slice(0, 3000)).catch(() => '');
  console.log('TIMEOUT_DUMP', selector, JSON.stringify(dump));
  throw new Error(`timeout waiting for selector: ${selector}`);
}
async function clickSelector(page, selector) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const hit = await page.evaluate((s) => {
      const target = document.querySelector(s);
      if (!target) return false;
      target.click();
      return true;
    }, selector);
    if (hit) return;
    await sleep(500);
  }
  throw new Error(`selector not found: ${selector}`);
}
async function clickScopedText(page, scope, label) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const hit = await page.evaluate((sc, t) => {
      const root = document.querySelector(sc);
      if (!root) return false;
      const target = [...root.querySelectorAll('button, [role=button], a')].find(
        (b) => b.textContent.trim() === t,
      );
      if (!target) return false;
      target.click();
      return true;
    }, scope, label);
    if (hit) return;
    await sleep(500);
  }
  throw new Error(`scoped button not found: ${scope} ${label}`);
}

const size = MODE === 'direct' ? 30 * 1024 * 1024 : 123_457;
const bytes = randomBytes(size);
const hash = createHash('sha256').update(bytes).digest('hex');
const dir = mkdtempSync(join(tmpdir(), 'drop-live-'));
const name = `live-proof-${MODE}.bin`;
const path = join(dir, name);
writeFileSync(path, bytes);
console.log(`origin=${ORIGIN} mode=${MODE} bytes=${size} sha256=${hash}`);

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH,
  headless: true,
  // Headless same-machine proof: mDNS host candidates stand blocked
  // by the macOS local-network prompt of the launching app, so the
  // harness exposes host IPs directly. Production UI stands untouched.
  args: ['--no-sandbox', '--disable-features=WebRtcHideLocalIpsWithMdns'],
});
try {
  const senderCtx = await browser.createBrowserContext();
  const receiverCtx = await browser.createBrowserContext();
  const sender = await senderCtx.newPage();
  const receiver = await receiverCtx.newPage();
  for (const page of [sender, receiver]) {
    await page.setViewport({ width: 1280, height: 900 });
    page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
    page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text()); });
    // The ad direct-link stands out of the proof.
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      if (req.url().includes('uplcm.com')) req.abort();
      else req.continue();
    });
  }
  await sender.goto(ORIGIN, { waitUntil: 'networkidle0' });
  await waitText(sender, 'Transfer any files.', 30_000);
  const input = await sender.$('input[type="file"]');
  await input.uploadFile(path);
  await sleep(1000);

  if (MODE === 'direct') {
    await clickSelector(sender, '[data-mode="direct"]');
    await sleep(500);
    await clickText(sender, 'Get shareable link');
    // The modal heading stands uppercase in innerText (CSS
    // text-transform), so wait on the link node itself.
    await waitSelector(sender, '[data-testid="direct-link"]', 30_000);
    const link = await sender.evaluate(
      () => document.querySelector('[data-testid="direct-link"]')?.textContent?.trim() ?? '',
    );
    console.log('link room', link.replace(/#.*/, '#…'));
    if (!/\/r\/[A-Z0-9]{6}#/.test(link)) throw new Error('bad direct link');
    await receiver.goto(link.replace('#', '?sink=opfs#'), { waitUntil: 'networkidle0' });
    // The receiver auto-connects on load; the file preview with its
    // Receive consent button stands next, no ready click stands.
    const started = Date.now();
    await waitText(receiver, '1 file is ready for you', 120_000);
    await clickScopedText(receiver, '[data-testid="direct-receive"]', 'Receive');
    await waitText(receiver, 'All files are here. Save them now.', 240_000);
    await sleep(5000);
    const got = await receiver.evaluate(async (fileName) => {
      const root = await navigator.storage.getDirectory();
      const folder = await root.getDirectoryHandle('drop-p2p');
      for await (const handle of folder.values()) {
        if (handle.kind === 'file' && handle.name.endsWith(fileName)) {
          const file = await handle.getFile();
          const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
          return {
            size: file.size,
            hash: [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join(''),
          };
        }
      }
      return null;
    }, name);
    console.log('received', JSON.stringify(got), 'wallMs', Date.now() - started);
    if (!got || got.size !== size || got.hash !== hash) throw new Error('HASH MISMATCH');
    console.log('DIRECT_PROOF_PASS');
  } else {
    await clickText(sender, 'Get code and link');
    await waitText(sender, 'Copy code', 60_000);
    const code = await sender.evaluate(
      () => document.querySelector('.direct-code')?.textContent?.trim() ?? '',
    );
    console.log('code', code);
    if (!/^[A-Z0-9]{6}$/.test(code)) throw new Error('bad code');
    await receiver.goto(ORIGIN, { waitUntil: 'networkidle0' });
    await waitText(receiver, 'Transfer any files.', 30_000);
    // Single-box UI: the Receive panel stands hidden until its tab
    // is picked; typing into the hidden input never lands.
    await clickScopedText(receiver, '.panel-switch', 'Receive');
    await sleep(500);
    const box = await receiver.$('.receive-single-input');
    if (!box) throw new Error('receive input not found');
    await box.type(code);
    await sleep(500);
    await clickText(receiver, 'Get my file');
    await waitText(receiver, name, 60_000);
    const got = await receiver.evaluate(async (c) => {
      const res = await fetch(`/api/drops/${c}/file`);
      if (!res.ok) return { status: res.status };
      const buf = await res.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buf);
      return {
        size: buf.byteLength,
        hash: [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join(''),
      };
    }, code);
    console.log('downloaded', JSON.stringify(got));
    if (!got || got.hash !== hash) throw new Error('CODE HASH MISMATCH');
    console.log('CODE_PROOF_PASS');
  }
} finally {
  await browser.close();
}
