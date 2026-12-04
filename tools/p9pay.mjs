// v1.4.2 admin fee screenshots (Bos 5 Des 00:11): Top Up -> pick a way to pay -> Harga paket + Biaya admin = Total.
//   PLAYWRIGHT=/path/to/playwright-core SHOTS_OUT=dir node tools/p9pay.mjs
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const pw = await import(process.env.PLAYWRIGHT || 'playwright-core');
const chromium = pw.chromium ?? pw.default.chromium;
const chrome = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1148/chrome-linux/headless_shell`;
const outDir = process.env.SHOTS_OUT || '/tmp/nh-online';
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) failures += 1; };

const CLIENT_ID = '1234-test.apps.googleusercontent.com';
const GM_EMAIL = 'pembuat.game@example.com';
const key = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...key.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const jwks = http.createServer((q, r) => r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ keys: [jwk] }))).listen(18951);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function cred(sub, name, email = `${name.toLowerCase()}@example.com`) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' });
  const b = b64({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub, given_name: name, email, email_verified: true, iat: now, exp: now + 3600 });
  return `${h}.${b}.${crypto.sign('RSA-SHA256', Buffer.from(`${h}.${b}`), key.privateKey).toString('base64url')}`;
}

// not production: Mode Demo stays on so the bots can earn spender titles for the screenshot
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-p9-'));
const server = spawn(process.execPath, [path.join(root, 'server/index.js')], {
  env: { ...process.env, PORT: '18950', DATA_DIR: dataDir, NODE_ENV: 'development', GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_JWKS_URL: 'http://127.0.0.1:18951/', GM_EMAILS: 'owner@example.com' },
  stdio: 'inherit',
});
const base = 'http://127.0.0.1:18950/';
process.on('exit', () => { try { server.kill(); } catch { /* */ } });
process.on('uncaughtException', (e) => { console.error(e); process.exit(1); });
process.on('unhandledRejection', (e) => { console.error(e); process.exit(1); });
await sleep(800);

const FAKE_GSI = `window.google = { accounts: { id: {
  initialize(cfg) { window.__gsiCfg = cfg; },
  renderButton(el) { const b = document.createElement('button'); b.id = 'fake-google-btn'; b.textContent = 'Login dengan Google'; b.onclick = () => window.__gsiCfg.callback({ credential: window.__testCred }); el.appendChild(b); },
  disableAutoSelect() {},
} } };`;

const browser = await chromium.launch({ executablePath: chrome, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
const quiet = (page) => page.evaluate(() => { const g = window.neonHarbor; if (!g._render) { g._render = g.render; g.render = () => {}; } });
async function shot(page, file) { await page.evaluate(() => window.neonHarbor._render()); await page.screenshot({ path: file }); }


async function client(name, credential, w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  await ctx.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_GSI }));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { console.log(`[${name}] pageerror`, e.message); failures += 1; });
  page.setDefaultTimeout(90000);
  await page.goto(base, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.neonHarbor && window.neonHarbor.online, null, { timeout: 150000 });
  await quiet(page);
  await page.evaluate(() => window.neonHarbor.online.ready);
  await page.locator('#title-menu button', { hasText: 'Main Online' }).click({ force: true });
  await page.waitForSelector('#fake-google-btn');
  await page.evaluate((c) => { window.__testCred = c; }, credential);
  await page.locator('#fake-google-btn').click({ force: true });
  await page.waitForFunction(() => window.neonHarbor.online.profile, null, { timeout: 60000 });
  return { ctx, page };
}

for (const [tag, w, h] of [['desktop', 1280, 720], ['hp', 412, 860]]) {
  const C = await client(`P-${tag}`, cred(`7${w}`, `Pemain${tag}`), w, h);
  // new account: Pilih Karakter / bulletin / guide overlays would cover the shop; hide them for the shot
  await C.page.waitForTimeout(1500);
  await C.page.evaluate(() => { for (const id of ['charpick', 'login']) { const e = document.getElementById(id); if (e) e.classList.add('hidden'); } document.querySelectorAll('.overlay, .guide-panel, .walkthrough').forEach((e) => { if (e.id !== 'shop') e.remove(); }); });
  await C.page.evaluate(() => window.neonHarbor.menu.openShop('topup'));
  await C.page.locator('#shop-body .row', { hasText: 'Paket Pemula' }).locator('button').first().click({ force: true });
  await C.page.waitForSelector('.pay-pick');
  const n = await C.page.locator('.pay-opt').count();
  ok(n >= 6, `${tag}: method picker lists ${n} ways to pay`);
  await shot(C.page, `${outDir}/p9-1-pilih-cara-bayar-${tag}.png`);
  await C.page.locator('.pay-opt', { hasText: 'Alfamart' }).click({ force: true });
  const sum = await C.page.locator('.pay-sum').innerText();
  ok(/16\.000/.test(sum) && /5\.600/.test(sum) && /21\.600/.test(sum), `${tag}: Alfamart breakdown 16.000 + 5.600 = 21.600`);
  await shot(C.page, `${outDir}/p9-2-alfamart-rincian-${tag}.png`);
  const btn = await C.page.locator('#shop-body button', { hasText: 'Bayar Rp' }).innerText();
  ok(/21\.600/.test(btn), `${tag}: pay button shows the total (${btn})`);
  await C.page.locator('#shop-body button', { hasText: 'Bayar Rp' }).click({ force: true });
  await C.page.waitForFunction(() => /MODE DEMO/.test(document.getElementById('shop-body').innerText));
  const demo = await C.page.locator('#shop-body').innerText();
  ok(/21\.600/.test(demo), `${tag}: server order total 21.600 shown`);
  await C.ctx.close();
}
await browser.close();
server.kill(); jwks.close();
console.log(failures ? `${failures} FAILED` : 'ALL PASS');
process.exit(failures ? 1 : 0);
