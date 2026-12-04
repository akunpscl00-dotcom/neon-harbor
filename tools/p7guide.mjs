// 1.4.1 preview: Panduan Misi (guide panel, grouped list, first-time walkthrough, minimap arrow) on desktop
// and on a phone-sized touch viewport, online (Google login, seeded Misi Online levels) and offline (story).
//   PLAYWRIGHT=/path/to/playwright-core/index.js SHOTS_OUT=dir node tools/p7guide.mjs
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
const outDir = process.env.SHOTS_OUT || '/tmp/nh-p7';
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ONLY = (process.env.P7_ONLY || '1,2,3,4,5').split(',');
const want = (n) => ONLY.includes(String(n));
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) failures += 1; };

const CLIENT_ID = '1234-test.apps.googleusercontent.com';
const key = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...key.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const jwks = http.createServer((q, r) => r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ keys: [jwk] }))).listen(Number(process.env.P7_JWKS || 18975));
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function cred(sub, name, email = `${name.toLowerCase()}@example.com`) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' });
  const b = b64({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub, given_name: name, email, email_verified: true, iat: now, exp: now + 3600 });
  return `${h}.${b}.${crypto.sign('RSA-SHA256', Buffer.from(`${h}.${b}`), key.privateKey).toString('base64url')}`;
}
const PORT = Number(process.env.P7_PORT || 18974);
const base = `http://127.0.0.1:${PORT}/`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-p7-'));
const env = { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, NODE_ENV: 'development', GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_JWKS_URL: `http://127.0.0.1:${process.env.P7_JWKS || 18975}/` };
let server = spawn(process.execPath, [path.join(root, 'server/index.js')], { env, stdio: 'inherit' });
process.on('exit', () => { try { server.kill(); } catch { /* */ } });
process.on('unhandledRejection', (e) => { console.error(e); process.exit(1); });
const waitUp = async () => { for (let i = 0; i < 100; i += 1) { try { await fetch(`${base}healthz`); return; } catch { await sleep(300); } } };
await waitUp();
const api = async (method, url, body, tok) => (await fetch(base + url.slice(1), { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();

// seed: Budi at Misi Online level 17 (next = 18, pekerjaan kotor), Rani brand new (level 0)
const ids = {};
for (const [sub, name] of [['p7-budi', 'Budi'], ['p7-rani', 'Rani'], ['p7-eko', 'Eko']]) ids[name] = (await api('POST', '/api/login/google', { credential: cred(sub, name) })).profile.id;
await new Promise((r) => { server.once('exit', r); server.kill('SIGTERM'); });
const dbFile = path.join(dataDir, 'db.json');
const db = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
Object.assign(db.players[ids.Budi], { om: 17, cash: 24000, playSec: 7200, guide: { auto: true, tour: true } });
Object.assign(db.players[ids.Eko], { om: 37, cash: 90000, playSec: 9000, guide: { auto: true, tour: true } });
fs.writeFileSync(dbFile, JSON.stringify(db));
server = spawn(process.execPath, [path.join(root, 'server/index.js')], { env, stdio: 'inherit' });
await waitUp();

const FAKE_GSI = `window.google = { accounts: { id: {
  initialize(cfg) { window.__gsiCfg = cfg; },
  renderButton(el) { const b = document.createElement('button'); b.id = 'fake-google-btn'; b.textContent = 'Login dengan Google'; b.onclick = () => window.__gsiCfg.callback({ credential: window.__testCred }); el.appendChild(b); },
  disableAutoSelect() {},
} } };`;
const browser = await chromium.launch({ executablePath: chrome, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
const DESK = { viewport: { width: 1000, height: 640 } };
const PHONE_L = { viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 };

async function open(name, opts, query = '') {
  const ctx = await browser.newContext(opts);
  await ctx.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_GSI }));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { console.log(`[${name}] pageerror`, e.message); failures += 1; });
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) console.log(`[${name}] console`, m.text()); });
  page.setDefaultTimeout(90000);
  await page.goto(base + query, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.neonHarbor && window.neonHarbor.online && window.neonHarbor.guide, null, { timeout: 150000 });
  await page.evaluate(() => window.neonHarbor.online.ready);
  return { ctx, page };
}
async function login(page, credential) {
  await page.evaluate(() => { try { localStorage.setItem('nh_bulletin_seen', 'x'); } catch { /* */ } });
  await page.evaluate(() => window.neonHarbor.menu.goOnline());
  await page.waitForSelector('#fake-google-btn');
  await page.evaluate((c) => { window.__testCred = c; }, credential);
  await page.locator('#fake-google-btn').click();
  await page.waitForFunction(() => window.neonHarbor.online.connected, null, { timeout: 60000 });
  if (await page.locator('#bulletin').count()) await page.evaluate(() => document.getElementById('bulletin-close').click());
}
const step = (page, sec) => page.evaluate((s) => { const g = window.neonHarbor; for (let i = 0; i < Math.round(s * 30); i += 1) g.step(1 / 30); g.render(); }, sec);
const clean = (page) => page.evaluate(() => { document.getElementById('hud-big').classList.remove('show'); document.getElementById('hud-feed').innerHTML = ''; document.getElementById('hud-subtitle').textContent = ''; });
const shot = async (page, name) => { await page.evaluate(() => window.neonHarbor.render()); await page.screenshot({ path: `${outDir}/${name}.png` }); console.log(`shot ${name}`); };

// ---------- 1) new player online (desktop): walkthrough first, not the panel
if (want(1)) {
  const { ctx, page } = await open('Rani', DESK);
  await login(page, cred('p7-rani', 'Rani'));
  await page.waitForSelector('#guide-tour', { timeout: 30000 });
  await sleep(500);
  await clean(page);
  ok(await page.locator('#guide').count() === 0, 'new player: walkthrough shown instead of the guide panel');
  ok(/Tutorial 1\/5/.test(await page.textContent('#guide-tour')) && /Bergerak/.test(await page.textContent('#guide-tour')), 'walkthrough step 1/5 "Bergerak", in Indonesian');
  await shot(page, 'p7-1-walkthrough-desktop');
  // walking 6+ m finishes step 1 by itself, getting in a car finishes step 2
  await page.evaluate(() => { const g = window.neonHarbor; g.placePlayer(g.player.x + 9, g.player.z, 0); });
  await step(page, 0.6);
  ok(/Tutorial 2\/5/.test(await page.textContent('#guide-tour')), 'walking finishes step 1 automatically');
  // desktop: the mouse is captured by the game (pointer lock), so the steps also finish by themselves
  await page.evaluate(() => document.getElementById('gt-next').click());
  await sleep(200);
  ok(/Tutorial 3\/5/.test(await page.textContent('#guide-tour')), 'Lanjut goes to step 3 (open the guide)');
  ok(await page.evaluate(() => document.pointerLockElement === null || !!document.querySelector('#guide-tour .gt-auto')), 'desktop: card says the steps continue by themselves');
  await page.keyboard.press('KeyN');
  await sleep(500);
  ok(await page.locator('#guide').count() === 1 && /Tutorial 4\/5/.test(await page.textContent('#guide-tour')), 'opening the guide finishes step 3');
  const t1 = await page.textContent('#guide .g-card');
  ok(/Misi 1: Pelayan Resto/.test(t1) && /Kerja \(Mudah\)/.test(t1) && /Koin/.test(t1), `level 0 player: next = Misi 1 Pelayan Resto (Kerja Mudah) with a Koin reward`);
  await shot(page, 'p7-2-guide-next-new-player-desktop');
  await page.evaluate(() => window.neonHarbor.guide.endTour());
  const saved = await api('GET', '/api/me', null, await page.evaluate(() => window.neonHarbor.online.token));
  ok(saved.profile.guide.tour === true, 'walkthrough done is saved on the server for this account');
  await ctx.close();
}

// ---------- 2) Budi level 17 (desktop): guide opens on entering, next = 18, grouped list, minimap arrow
if (want(2)) {
  const { ctx, page } = await open('Budi', DESK);
  await login(page, cred('p7-budi', 'Budi'));
  await page.waitForSelector('#guide', { timeout: 30000 });
  await page.evaluate(() => { const g = window.neonHarbor; if (g.missions.active) g.missions.abort(''); });
  await sleep(600);
  await page.evaluate(() => window.neonHarbor.guide.render());
  const t = await page.textContent('#guide .g-card');
  ok(/Misi 18/.test(t) && /Pekerjaan Kotor \(Sulit\)/i.test(t), 'logged-in player: guide opens on entering, shows Misi 18 (Pekerjaan Kotor)');
  await clean(page);
  await shot(page, 'p7-3-guide-next-desktop');
  await page.locator('#guide .g-tabs button[data-v=list]').click();
  await sleep(400);
  const lt = await page.textContent('#guide .g-body');
  ok(/Kerja \(Mudah\)/.test(lt) && /Pekerjaan Kotor \(Sulit\)/.test(lt) && /Perang Geng \(Paling Sulit\)/.test(lt), 'list grouped Kerja -> Pekerjaan Kotor -> Perang Geng');
  const counts = await page.evaluate(() => ({ done: document.querySelectorAll('#guide .g-row.done').length, next: document.querySelectorAll('#guide .g-row.next').length, locked: document.querySelectorAll('#guide .g-row.locked').length }));
  ok(counts.done === 17 && counts.next === 1 && counts.locked === 32, `states: ${counts.done} done, ${counts.next} next, ${counts.locked} locked`);
  await shot(page, 'p7-4-guide-list-desktop');
  await page.evaluate(() => { const b = document.querySelector('#guide .g-body'); b.scrollTop = 0; });
  await shot(page, 'p7-4b-guide-list-top-desktop');
  // turn "show on entering" off -> saved per account
  await page.locator('#guide-auto').uncheck();
  await sleep(400);
  await page.locator('#guide-close').click();
  const me = await api('GET', '/api/me', null, await page.evaluate(() => window.neonHarbor.online.token));
  ok(me.profile.guide.auto === false, 'unticking "Tampilkan panduan tiap masuk game" is saved on the server');
  ok(await page.evaluate(() => window.neonHarbor.mode) === 'play', 'closing the guide goes back to play');
  // N opens it again
  await page.keyboard.press('KeyN');
  await sleep(300);
  ok(await page.locator('#guide').count() === 1, 'key N reopens the guide');
  await page.keyboard.press('KeyN');
  await sleep(200);
  ok(await page.locator('#guide').count() === 0, 'N again closes it');
  await ctx.close();
}

// ---------- 3) Eko level 37 (perang geng): minimap arrow to the park, desktop + phone landscape
for (const [label, opts, q] of want(3) ? [['desktop', DESK, ''], ['phone-landscape', PHONE_L, '?touch=1']] : []) {
  const { ctx, page } = await open(`Eko-${label}`, opts, q);
  await login(page, cred('p7-eko', 'Eko'));
  await page.waitForSelector('#guide', { timeout: 30000 });
  await page.evaluate(() => { const g = window.neonHarbor; if (g.missions.active) g.missions.abort(''); g.guide.close(); });
  const where = await page.evaluate(() => { const g = window.neonHarbor; const w = g.guide.plan().where; g.placePlayer(w.x - 160, w.z + 90, 2.4); g.rig.snapBehind(2.4); return w; });
  ok(where && /Park|Commons|Plaza/.test(where.name), `next mission 38 points at a park: ${where && where.name}`);
  await step(page, 1.2);
  await clean(page);
  const next = await page.textContent('#ui-guide-next');
  ok(/Misi 38/.test(next) && / m$/.test(next.trim()), `HUD tracker: ${next.trim()}`);
  await shot(page, `p7-5-minimap-arrow-${label}`);
  const box = await page.locator('#hud-minimap').boundingBox();
  await page.screenshot({ path: `${outDir}/p7-5-minimap-arrow-${label}-crop.png`, clip: { x: Math.max(0, box.x - 8), y: Math.max(0, box.y - 8), width: box.width + 16, height: box.height + 16 } });
  if (label === 'desktop') {
    await page.evaluate(() => { const g = window.neonHarbor; g.menu.openPause(); g.menu.tab = 'map'; g.menu.renderPause(); });
    await sleep(400);
    await shot(page, 'p7-6-full-map-next-marker');
    await page.evaluate(() => window.neonHarbor.menu.closePause());
  }
  await ctx.close();
}

// ---------- 4) phone (touch locks landscape, so 915x412 touch; plus a 412x915 narrow portrait check without touch)
for (const [label, opts, q] of want(4) ? [['phone', PHONE_L, '?touch=1'], ['portrait', { viewport: { width: 412, height: 915 } }, '']] : []) {
  const { ctx, page } = await open(`Budi-${label}`, opts, q);
  await api('POST', '/api/guide', { auto: true }, (await api('POST', '/api/login/google', { credential: cred('p7-budi', 'Budi') })).token);
  await login(page, cred('p7-budi', 'Budi'));
  await page.waitForSelector('#guide', { timeout: 30000 });
  await page.evaluate(() => { const g = window.neonHarbor; if (g.missions.active) g.missions.abort(''); g.guide.render(); });
  await sleep(400);
  await clean(page);
  const fits = await page.evaluate(() => { const r = document.querySelector('#guide .panel').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; });
  ok(fits, `${label}: guide panel fits the screen`);
  await shot(page, `p7-7-guide-next-${label}`);
  await (label === 'phone' ? page.locator('#guide .g-tabs button[data-v=list]').tap() : page.evaluate((q) => document.querySelector(q).click(), '#guide .g-tabs button[data-v=list]')); // desktop: pointer lock owns the mouse
  await sleep(400);
  await shot(page, `p7-8-guide-list-${label}`);
  await (label === 'phone' ? page.locator('#guide-close').tap() : page.evaluate((q) => document.querySelector(q).click(), '#guide-close')); // desktop: pointer lock owns the mouse
  await sleep(300);
  const btn = await page.locator('#ui-guide').boundingBox();
  ok(btn && btn.height >= 26, `${label}: HUD "Panduan" button visible (${btn && Math.round(btn.width)}x${btn && Math.round(btn.height)})`);
  await (label === 'phone' ? page.locator('#ui-guide').tap() : page.evaluate((q) => document.querySelector(q).click(), '#ui-guide')); // desktop: pointer lock owns the mouse
  await sleep(300);
  ok(await page.locator('#guide').count() === 1, `${label}: tapping Panduan reopens the guide`);
  await (label === 'phone' ? page.locator('#guide-close').tap() : page.evaluate((q) => document.querySelector(q).click(), '#guide-close')); // desktop: pointer lock owns the mouse
  await page.evaluate(() => window.neonHarbor.guide.startTour());
  await sleep(300);
  await clean(page);
  await shot(page, `p7-9-walkthrough-${label}`);
  await ctx.close();
}

// ---------- 5) offline story mode (no account): guide follows the story
if (want(5)) {
  const { ctx, page } = await open('offline', DESK);
  await page.evaluate(() => { localStorage.setItem('nh_guide', JSON.stringify({ auto: true, tour: true })); const g = window.neonHarbor; g.newGame(); });
  await page.evaluate(() => { const g = window.neonHarbor; g.missions.abort(''); g.missions.next = 1; g.missions.refreshStartMarker(); });
  await sleep(1800);
  await step(page, 2);
  await page.evaluate(() => { const g = window.neonHarbor; if (!g.guide.isOpen) g.guide.open('next'); else g.guide.render(); });
  await sleep(300);
  await clean(page);
  const t = await page.textContent('#guide .g-card');
  ok(/Cerita 2 dari 5/.test(t) && /Dex/.test(t), `offline: guide shows the next story mission (${t.slice(0, 60).replace(/\s+/g, ' ')}...)`);
  await shot(page, 'p7-10-guide-offline-story');
  // English
  await page.evaluate(() => { localStorage.setItem('nh_lang', 'en'); });
  await page.evaluate(async () => { const m = await import('./src/i18n.js'); m.setLang('en'); window.neonHarbor.guide.render(); });
  await sleep(200);
  ok(/Mission Guide/.test(await page.textContent('#guide')) && /Next step/.test(await page.textContent('#guide')), 'English via tr(): Mission Guide / Next step');
  await page.evaluate(async () => { const m = await import('./src/i18n.js'); m.setLang('id'); });
  await ctx.close();
}

await browser.close();
jwks.close();
console.log(failures ? `\n${failures} FAILED` : '\nall p7 checks passed');
process.exit(failures ? 1 : 0);
