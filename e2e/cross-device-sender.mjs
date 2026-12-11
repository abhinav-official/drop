/** Scratch sender for leg 6 cross-device proof (secure origin). */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const ORIGIN = process.env.APP_ORIGIN || 'http://127.0.0.1:8791';
const FILE = process.env.SEND_FILE || '/Volumes/Hive-HD/Media/Stream/Shows/Final Table/Final.Table.S01E05.720p.WEB-DL.English.Hindi.Korean.MSubs.MoviesMod.fi.mkv';
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function findChrome() {
  if (CHROME && existsSync(CHROME)) return CHROME;
  const cache = join(homedir(), '.cache', 'puppeteer', 'chrome');
  if (existsSync(cache)) {
    for (const version of readdirSync(cache).sort().reverse()) {
      const mac = join(cache, version, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing');
      if (existsSync(mac)) return mac;
    }
  }
  for (const name of ['google-chrome', 'chromium', 'chromium-browser']) {
    try { return execFileSync('which', [name], { encoding: 'utf8' }).trim(); } catch {}
  }
  return null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function pageText(page) { return page.evaluate(() => document.body.innerText); }
async function waitForText(page, needle, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const text = await pageText(page).catch(() => '');
    if (text.includes(needle)) return text;
    await sleep(300);
  }
  const last = (await pageText(page).catch(() => '')).slice(0, 400);
  throw new Error(`timed out waiting for "${needle}" on ${label} (last: ${last})`);
}

const chromePath = findChrome();
if (!chromePath) { console.error('FAIL no chrome'); process.exit(1); }
console.log(`chrome: ${chromePath}`);
console.log(`file: ${FILE}`);

const browser = await puppeteer.launch({
  executablePath: chromePath,
  headless: false,
  args: ['--no-sandbox','--disable-dev-shm-usage','--disable-features=WebRtcHideLocalIpsWithMdns','--window-size=1280,900'],
});
const context = await browser.createBrowserContext();
const page = await context.newPage();
await page.setViewport({ width: 1280, height: 900 });
page.on('pageerror', (err) => console.log(`[sender pageerror] ${err.message}`));
page.on('console', (msg) => { const t = msg.text(); if (/error|fail|warn/i.test(t)) console.log(`[console] ${t}`); });

await page.goto(`${ORIGIN}/`, { waitUntil: 'networkidle0', timeout: 60000 });
await waitForText(page, 'Send a file', 30000, 'sender');
const input = await page.$('input[type="file"]');
if (!input) throw new Error('no file input');
await input.uploadFile(FILE);
await sleep(1000);
const picked = await pageText(page);
console.log('picked=' + picked.includes('Final.Table.S01E05'));

const directSelected = await page.evaluate(() => {
  const el = document.querySelector('[data-mode="direct"]');
  return el?.getAttribute('aria-checked') === 'true';
});
console.log('directSelected=' + directSelected);
if (!directSelected) {
  await page.evaluate(() => { const el = document.querySelector('[data-mode="direct"]'); if (el) el.click(); });
  await sleep(500);
}
await page.evaluate(() => {
  const buttons = [...document.querySelectorAll('button')];
  const target = buttons.find((b) => b.textContent.trim() === 'Get my link');
  if (!target) throw new Error('Get my link button not found');
  target.click();
});
await waitForText(page, 'Waiting for the receiver', 30000, 'sender');
const link = await page.evaluate(() => document.querySelector('[data-testid="direct-link"]')?.textContent?.trim() ?? '');
const code = await page.evaluate(() => document.querySelector('[data-testid="direct-code"]')?.textContent?.trim() ?? '');
console.log('LINK=' + link);
console.log('CODE=' + code);

const start = Date.now();
let lastPrint = 0;
let done = false;
while (Date.now() - start < 30 * 60 * 1000) {
  const text = await pageText(page).catch(() => '');
  const now = Date.now();
  if (now - lastPrint > 5000) {
    const pct = (text.match(/(\d+(?:\.\d+)?)%/) || [,''])[1];
    const speedNow = (text.match(/Speed now\s*([^\n]+)/i) || [,''])[1].trim();
    const avg = (text.match(/Average speed\s*([^\n]+)/i) || [,''])[1].trim();
    const eta = (text.match(/Time left\s*([^\n]+)/i) || [,''])[1].trim();
    const elapsed = (text.match(/Elapsed\s*([^\n]+)/i) || [,''])[1].trim();
    console.log(`[stats t=${Math.round((now-start)/1000)}s] pct=${pct} speed_now=${speedNow} avg=${avg} eta=${eta} elapsed=${elapsed}`);
    lastPrint = now;
  }
  if (/\bSent\b/.test(text) && /100(?:\.0)?%/.test(text)) {
    console.log('SENDER_DONE');
    console.log('FINAL_TEXT_START');
    console.log((await pageText(page).catch(()=> '')).slice(0, 2500));
    console.log('FINAL_TEXT_END');
    done = true; break;
  }
  // detect failure/cancel
  if (/Something went wrong|cancelled|disconnected/i.test(text) && !/Waiting/.test(text)) {
    console.log('SENDER_ERROR_STATE');
    console.log((await pageText(page).catch(()=> '')).slice(0, 1500));
    // don't break immediately; give it a moment? no, report
  }
  await sleep(1000);
}
if (!done) console.log('SENDER_TIMEOUT');
console.log('holding browser open 30s...');
await sleep(30000);
await browser.close();
process.exit(done ? 0 : 1);
