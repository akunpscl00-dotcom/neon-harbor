// Google login play-test (development only): starts the server as a live server with GOOGLE_CLIENT_ID
// and a local test key list, swaps Google's sign-in script for a stand-in that hands back a token
// signed with the test key, and checks the whole flow in a headless browser:
// title label -> login panel -> "Masuk dengan Google" -> online in a room -> logout.
//   PLAYWRIGHT=/path/to/playwright-core node tools/logintest.mjs
// REAL_GSI=1 loads Google's real script instead (button only, for a screenshot; needs internet).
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
const shots = process.env.SHOTS || '/tmp/nh-online';
fs.mkdirSync(shots, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) failures += 1; };

const CLIENT_ID = '1234-test.apps.googleusercontent.com';
const key = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...key.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const jwks = http.createServer((q, r) => r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ keys: [jwk] }))).listen(18921);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function cred(sub, name) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' });
  const b = b64({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub, given_name: name, email: `${name.toLowerCase()}@example.com`, iat: now, exp: now + 3600 });
  return `${h}.${b}.${crypto.sign('RSA-SHA256', Buffer.from(`${h}.${b}`), key.privateKey).toString('base64url')}`;
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-login-'));
const server = spawn(process.execPath, [path.join(root, 'server/index.js')], {
  env: { ...process.env, PORT: '18920', DATA_DIR: dataDir, NODE_ENV: 'production', GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_JWKS_URL: 'http://127.0.0.1:18921/' },
  stdio: 'inherit',
});
const base = 'http://127.0.0.1:18920/';
await sleep(800);

// stand-in for https://accounts.google.com/gsi/client
const FAKE_GSI = `window.google = { accounts: { id: {
  initialize(cfg) { window.__gsiCfg = cfg; },
  renderButton(el) {
    const b = document.createElement('button');
    b.id = 'fake-google-btn';
    b.textContent = 'Login dengan Google';
    b.style.cssText = 'background:#131314;color:#e3e3e3;border:1px solid #8e918f;border-radius:20px;padding:10px 22px;font:500 15px Roboto,Arial,sans-serif;letter-spacing:0;text-align:center';
    b.onclick = () => window.__gsiCfg.callback({ credential: window.__testCred });
    el.appendChild(b);
  },
  disableAutoSelect() {},
} } };`;

const browser = await chromium.launch({ executablePath: chrome, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
const quiet = (page) => page.evaluate(() => { const g = window.neonHarbor; if (!g._render) { g._render = g.render; g.render = () => {}; } });
async function shot(page, file) { await page.evaluate(() => window.neonHarbor._render()); await page.screenshot({ path: file }); }

async function client(name, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 800, height: 450 }, ...opts });
  if (!process.env.REAL_GSI) await ctx.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_GSI }));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { console.log(`[${name}] pageerror`, e.message); failures += 1; });
  page.setDefaultTimeout(90000);
  await page.goto(base, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.neonHarbor && window.neonHarbor.online, null, { timeout: 150000 });
  await quiet(page);
  await page.evaluate(() => window.neonHarbor.online.ready);
  return { ctx, page };
}

const A = await client('Andi');
const P = A.page;
await sleep(300);
const label = await P.locator('#title-menu button').nth(2).innerText();
ok(/masuk Google/i.test(label), `title shows "${label}"`);
await P.locator('#title-menu button', { hasText: 'Main Online' }).click();
await P.waitForSelector('#login:not(.hidden) #login-google button, #login:not(.hidden) #login-google iframe', { timeout: 30000 });
ok(await P.locator('#login .login-label').innerText() === 'Masuk dengan Google', 'login panel: "Masuk dengan Google"');
await sleep(500);
await shot(P, `${shots}/8-login.png`);
if (process.env.REAL_GSI) { await browser.close(); server.kill(); jwks.close(); process.exit(0); }
// shop is locked before login
ok(await P.evaluate(() => !window.neonHarbor.online.loggedIn && !window.neonHarbor.online.connected), 'not logged in yet: offline');
await P.evaluate((c) => { window.__testCred = c; }, cred('111', 'Andi'));
await P.locator('#fake-google-btn').click();
await P.waitForFunction(() => window.neonHarbor.online.connected, null, { timeout: 60000 });
const prof = await P.evaluate(() => window.neonHarbor.online.profile);
ok(prof.name === 'Andi' && prof.google && !('email' in prof), `logged in with Google and online (${prof.name})`);
ok(await P.evaluate(() => document.getElementById('login').classList.contains('hidden')), 'login panel closed after login');
// top up tab: server has no Midtrans key -> off message, but logged in
await P.keyboard.press('KeyB');
await P.locator('#shop-body .shop-tabs button', { hasText: 'Top Up' }).click();
ok((await P.locator('#shop-body').innerText()).includes('Top Up belum aktif'), 'Top Up tab reachable after login (off on this test server: no Midtrans key)');
await P.keyboard.press('Escape');
// back to title: "Keluar akun" button -> logout
await P.evaluate(() => window.neonHarbor.quitToTitle());
await sleep(300);
const out = P.locator('#title-menu button', { hasText: 'Keluar akun' });
ok(await out.count() === 1, 'title shows "Keluar akun (Andi)"');
await out.click();
await P.waitForFunction(() => !window.neonHarbor.online.loggedIn, null, { timeout: 20000 });
ok(await P.evaluate(() => !window.neonHarbor.online.connected && !localStorage.getItem('neon-harbor.online.token')), 'logout: offline, token cleared');
// a second phone with the same Google account lands on the same profile
const B = await client('Andi-2');
await B.page.locator('#title-menu button', { hasText: 'Main Online' }).click();
await B.page.waitForSelector('#fake-google-btn');
await B.page.evaluate((c) => { window.__testCred = c; }, cred('111', 'Andi'));
await B.page.locator('#fake-google-btn').click();
await B.page.waitForFunction(() => window.neonHarbor.online.connected, null, { timeout: 60000 });
ok(await B.page.evaluate((id) => window.neonHarbor.online.profile.id === id, prof.id), 'same Google account on another device = same profile');
// offline still works without any login
const C = await client('Offline');
await C.page.locator('#title-menu button', { hasText: 'New Game' }).click();
await C.page.waitForFunction(() => window.neonHarbor.mode === 'play', null, { timeout: 60000 });
ok(true, 'New Game (offline) starts without logging in');

await browser.close();
server.kill();
jwks.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASS');
process.exit(failures ? 1 : 0);
