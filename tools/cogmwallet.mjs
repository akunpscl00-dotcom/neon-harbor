// Co-GM wallet test (23:39 WIB 4 Des): Koin & Berlian shown full for a Co-GM, spending never lowers it;
// normal player unaffected; logout gives back the phone's own Koin. Based on gmtest.mjs.
// GM play-test (development only): a Google-login server with GM_EMAILS set to a test address,
// Google's sign-in script swapped for a stand-in (like logintest.mjs). Checks that:
//  - the GM's own game gets god mode, every weapon and unlimited ammo, and a GM badge on the title screen
//  - another player sees the dark-red GM tag above the GM's head, and GM chat lines carry the badge
//  - a normal player gets none of that
// Saves a screenshot of the GM tag next to spender titles (SHOTS_OUT, default /tmp/nh-online/11-gm.png).
//   PLAYWRIGHT=/path/to/playwright-core node tools/gmtest.mjs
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
const jwks = http.createServer((q, r) => r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ keys: [jwk] }))).listen(18941);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function cred(sub, name, email = `${name.toLowerCase()}@example.com`) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' });
  const b = b64({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub, given_name: name, email, email_verified: true, iat: now, exp: now + 3600 });
  return `${h}.${b}.${crypto.sign('RSA-SHA256', Buffer.from(`${h}.${b}`), key.privateKey).toString('base64url')}`;
}

// not production: Mode Demo stays on so the bots can earn spender titles for the screenshot
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-cogm-'));
const server = spawn(process.execPath, [path.join(root, 'server/index.js')], {
  env: { ...process.env, PORT: '18940', DATA_DIR: dataDir, NODE_ENV: 'development', GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_JWKS_URL: 'http://127.0.0.1:18941/', GM_EMAILS: 'owner@example.com', CO_GM_EMAILS: GM_EMAIL },
  stdio: 'inherit',
});
const base = 'http://127.0.0.1:18940/';
await sleep(800);

const FAKE_GSI = `window.google = { accounts: { id: {
  initialize(cfg) { window.__gsiCfg = cfg; },
  renderButton(el) { const b = document.createElement('button'); b.id = 'fake-google-btn'; b.textContent = 'Login dengan Google'; b.onclick = () => window.__gsiCfg.callback({ credential: window.__testCred }); el.appendChild(b); },
  disableAutoSelect() {},
} } };`;

const browser = await chromium.launch({ executablePath: chrome, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
const quiet = (page) => page.evaluate(() => { const g = window.neonHarbor; if (!g._render) { g._render = g.render; g.render = () => {}; } });
async function shot(page, file) { await page.evaluate(() => window.neonHarbor._render()); await page.screenshot({ path: file }); }

async function client(name, credential) {
  const ctx = await browser.newContext({ viewport: { width: 800, height: 450 } });
  await ctx.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_GSI }));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { console.log(`[${name}] pageerror`, e.message); failures += 1; });
  page.setDefaultTimeout(90000);
  await page.goto(base, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.neonHarbor && window.neonHarbor.online, null, { timeout: 150000 });
  await quiet(page);
  await page.evaluate(() => window.neonHarbor.online.ready);
  await page.locator('#title-menu button', { hasText: 'Main Online' }).click();
  await page.waitForSelector('#fake-google-btn');
  await page.evaluate((c) => { window.__testCred = c; }, credential);
  await page.locator('#fake-google-btn').click();
  await page.waitForFunction(() => window.neonHarbor.online.profile, null, { timeout: 60000 });
  return { ctx, page };
}

const GM = await client('Bos', cred('900', 'Bos', GM_EMAIL));

const C = await client('Mod1', cred('950', 'Mod1', GM_EMAIL));
const N = await client('Budi', cred('951', 'Budi'));
await sleep(500);
const st = (page) => page.evaluate(() => { const g = window.neonHarbor; g.hud.update(0.016, 0, 0); g.hud.berlian(g.online); return { unl: g.online.unlimited, money: g.money, hud: document.getElementById('hud-money').textContent, gem: document.getElementById('ui-berlian-n').textContent, berlian: g.online.berlian, coGm: g.online.coGm }; });
let s = await st(C.page);
ok(s.unl && s.coGm === 1 && s.money === 999999 && s.berlian === 999999, `Co-GM client: wallet full (${JSON.stringify(s)})`);
ok(s.hud.includes('\u221e') && s.gem === '\u221e', `Co-GM HUD shows \u221e Koin / \u221e Berlian (${s.hud} / ${s.gem})`);
await C.page.evaluate(() => { const g = window.neonHarbor; g.addMoney(-5000); g.addMoney(-999999); });
s = await st(C.page);
ok(s.money === 999999, `Co-GM spending on the phone (food/ammo/fee) keeps the wallet full (${s.money})`);
await C.page.evaluate(() => window.neonHarbor.online.syncCash());
s = await st(C.page);
ok(s.money === 999999 && s.berlian === 999999, 'after sync still full');
const shopOk = await C.page.evaluate(() => { const g = window.neonHarbor; g.menu.openShop('berlian'); return document.getElementById('shop-wallet') ? document.getElementById('shop-wallet').textContent : document.body.innerText.slice(0, 4000); });
ok(/\u221e/.test(shopOk), `shop wallet shows \u221e for Co-GM`);
await shot(C.page, `${outDir}/p8-cogm-toko.png`);
const disabled = await C.page.evaluate(() => [...document.querySelectorAll('#shop-body button')].filter((b) => b.disabled && /\d/.test(b.textContent)).map((b) => b.textContent));
ok(disabled.length === 0, `no price button disabled for Co-GM in Toko Berlian (${disabled.join(' | ')})`);
const n = await st(N.page);
ok(!n.unl && n.money !== 999999 && n.berlian === 0 && !n.hud.includes('\u221e'), `normal player wallet unchanged (${JSON.stringify(n)})`);
const own = await C.page.evaluate(async () => { const g = window.neonHarbor; g.moneyHold = 1234; await g.online.logout(); return g.money; });
ok(own === 1234, `after Co-GM logout the phone's own Koin comes back (${own})`);
// p8: MYTHIC vs Co-GM vs GM, name tags (canvas) + HTML badges (chat / profile), drawn over the game page
{
  const page = N.page;
  await page.setViewportSize({ width: 900, height: 420 });
  const r = await page.evaluate(async () => {
    const net = await import('./src/net.js');
    const hud = await import('./src/hud.js');
    const wrap = document.createElement('div');
    wrap.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#140c24;padding:16px;font-family:sans-serif;color:#fff';
    wrap.innerHTML = '<div id="p8row" style="display:flex;gap:18px"></div><div id="p8chat" style="margin-top:18px;font-size:18px;line-height:2.2"></div>';
    document.body.appendChild(wrap);
    const chat = document.createElement('div'); chat.id = 'chat-log'; wrap.querySelector('#p8chat').appendChild(chat);
    for (const [name, id] of [['Sultan', 'mythic'], ['Mod1', 'cogm1'], ['Bos', 'gm']]) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 96; c.style.width = '270px'; c.style.background = '#2a2040';
      net.drawTag(c, name, id, 0.9); wrap.querySelector('#p8row').appendChild(c);
      const line = document.createElement('div'); const nm = document.createElement('b');
      nm.textContent = name + ': '; if (id === 'gm') nm.className = 'gm-name'; if (id === 'cogm1') nm.className = 'cogm-name';
      line.append(hud.titleBadge(id), ' ', nm, 'halo semua'); chat.appendChild(line);
    }
    return true;
  }).catch((e) => String(e));
  ok(r === true, `p8 tag comparison drawn (${r})`);
  await sleep(600);
  await page.screenshot({ path: `${outDir}/p8-gelar-mythic-cogm-gm.png` });
}
await browser.close();
server.kill();
jwks.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASS');
process.exit(failures ? 1 : 0);
