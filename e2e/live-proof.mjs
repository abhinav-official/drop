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
  throw new Error(`timeout waiting for: ${needle}`);
}
async function clickText(page, label) {
  await page.evaluate((t) => {
    const target = [...document.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === t,
    );
    if (!target) throw new Error(`button not found: ${t}`);
    target.click();
  }, label);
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
  args: ['--no-sandbox'],
});
try {
  const senderCtx = await browser.createBrowserContext();
  const receiverCtx = await browser.createBrowserContext();
  const sender = await senderCtx.newPage();
  const receiver = await receiverCtx.newPage();
  for (const page of [sender, receiver]) {
    page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
    // The ad direct-link stands out of the proof.
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      if (req.url().includes('uplcm.com')) req.abort();
      else req.continue();
    });
  }
  await sender.goto(ORIGIN, { waitUntil: 'networkidle0' });
  await waitText(sender, 'Send a file', 30_000);
  const input = await sender.$('input[type="file"]');
  await input.uploadFile(path);
  await sleep(1000);

  if (MODE === 'direct') {
    await clickText(sender, 'Get my link');
    await waitText(sender, 'Waiting for the receiver', 30_000);
    const link = await sender.evaluate(
      () => document.querySelector('[data-testid="direct-link"]')?.textContent?.trim() ?? '',
    );
    console.log('link room', link.replace(/#.*/, '#…'));
    if (!/\/r\/[A-Z0-9]{6}#/.test(link)) throw new Error('bad direct link');
    await receiver.goto(link.replace('#', '?sink=opfs#'), { waitUntil: 'networkidle0' });
    await waitText(receiver, 'A direct transfer is coming to you', 30_000);
    const started = Date.now();
    await clickText(receiver, 'Receive');
    await waitText(receiver, 'Received', 240_000);
    await waitText(sender, 'Sent directly', 60_000);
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
    await clickText(sender, 'Get my code');
    await waitText(sender, 'Copy code', 60_000);
    const code = await sender.evaluate(
      () => document.querySelector('.direct-code')?.textContent?.trim() ?? '',
    );
    console.log('code', code);
    if (!/^[A-Z0-9]{6}$/.test(code)) throw new Error('bad code');
    await receiver.goto(ORIGIN, { waitUntil: 'networkidle0' });
    await waitText(receiver, 'Send a file', 30_000);
    const boxes = await receiver.$$('.code-box');
    if (boxes.length !== 6) throw new Error(`code boxes ${boxes.length}`);
    for (let i = 0; i < 6; i += 1) await boxes[i].type(code[i]);
    await sleep(500);
    await clickText(receiver, 'Get my file');
    await waitText(receiver, name, 60_000);
    const client = await receiver.createCDPSession();
    const downloadDir = mkdtempSync(join(tmpdir(), 'drop-dl-'));
    await client.send('Browser.setDownloadBehavior', {
      behavior: 'allow',
      downloadPath: downloadDir,
      eventsEnabled: true,
    });
    await clickText(receiver, 'Download');
    const { readdirSync, readFileSync, statSync } = await import('node:fs');
    let got = null;
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline && !got) {
      await sleep(1000);
      for (const entry of readdirSync(downloadDir)) {
        if (entry.endsWith('.crdownload')) continue;
        const full = join(downloadDir, entry);
        if (statSync(full).size === size) {
          got = {
            size,
            hash: createHash('sha256').update(readFileSync(full)).digest('hex'),
          };
        }
      }
    }
    console.log('downloaded', JSON.stringify(got));
    if (!got || got.hash !== hash) throw new Error('CODE HASH MISMATCH');
    console.log('CODE_PROOF_PASS');
  }
} finally {
  await browser.close();
}
