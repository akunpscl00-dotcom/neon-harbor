// Events-branch preview (development only): Google-login server (fake keys) in Mode Demo with DEV_CLOCK,
// headless Chrome clients. Saves screenshots of the shop (Koin / Berlian / Kostum / Skin), Top Up banner,
// Event panel, costumes, NEWBIE vs ELITE tags, Christmas decor, bulletin and the maintenance screen.
//   PLAYWRIGHT=/path/to/playwright-core SHOTS_OUT=dir node tools/eventshots.mjs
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
const outDir = process.env.SHOTS_OUT || '/tmp/nh-events';
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) failures += 1; };
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;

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
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-ev-'));
const server = spawn(process.execPath, [path.join(root, 'server/index.js')], {
  env: { ...process.env, PORT: '18940', DATA_DIR: dataDir, NODE_ENV: 'development', DEV_CLOCK: '1', GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_JWKS_URL: 'http://127.0.0.1:18941/', GM_EMAILS: GM_EMAIL },
  stdio: 'inherit',
});
const base = 'http://127.0.0.1:18940/';
process.on('exit', () => { try { server.kill(); } catch { /* */ } });
process.on('uncaughtException', (e) => { console.error(e); process.exit(1); });
process.on('unhandledRejection', (e) => { console.error(e); process.exit(1); });
await sleep(900);
const api = async (method, url, body, tok) => (await fetch(base + url.slice(1), { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();
const topup = async (tok, pack) => { const o = await api('POST', '/api/topup', { packageId: pack }, tok); return api('POST', '/api/topup/demo-confirm', { orderId: o.orderId }, tok); };

const FAKE_GSI = `window.google = { accounts: { id: {
  initialize(cfg) { window.__gsiCfg = cfg; },
  renderButton(el) { const b = document.createElement('button'); b.id = 'fake-google-btn'; b.textContent = 'Login dengan Google'; b.onclick = () => window.__gsiCfg.callback({ credential: window.__testCred }); el.appendChild(b); },
  disableAutoSelect() {},
} } };`;
const browser = await chromium.launch({ executablePath: chrome, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
const quiet = (page) => page.evaluate(() => { const g = window.neonHarbor; if (!g._render) { g._render = g.render; g.render = () => {}; } });
async function shot(page, name) { await page.evaluate(() => { for (const el of document.querySelectorAll('.panel-body')) if (!el.dataset.keepScroll) el.scrollTop = 0; window.neonHarbor._render(); }); await page.screenshot({ path: `${outDir}/${name}.png` }); console.log(`shot ${name}`); }

async function open(name, viewport = { width: 1000, height: 640 }) {
  const ctx = await browser.newContext({ viewport });
  await ctx.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_GSI }));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { console.log(`[${name}] pageerror`, e.message); failures += 1; });
  page.on('console', (m) => { if (m.type() === 'error') console.log(`[${name}] console`, m.text()); });
  page.setDefaultTimeout(90000);
  await page.goto(base, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.neonHarbor && window.neonHarbor.online, null, { timeout: 150000 });
  await quiet(page);
  await page.evaluate(() => window.neonHarbor.online.ready);
  return { ctx, page };
}
async function login(page, credential, closeBulletin = true) {
  await page.locator('#title-menu button', { hasText: 'Main Online' }).click();
  await page.waitForSelector('#fake-google-btn');
  await page.evaluate((c) => { window.__testCred = c; }, credential);
  await page.locator('#fake-google-btn').click();
  await page.waitForFunction(() => window.neonHarbor.online.connected, null, { timeout: 60000 });
  if (closeBulletin && await page.locator('#bulletin').count()) await page.evaluate(() => document.getElementById('bulletin-close').click());
}
const hideHud = (page) => page.addStyleTag({ content: '#hud-big,#hud-subtitle,#hud-district,#hud-prompt,#hud-objective,#hud-feed{display:none!important}' });
const want = (n) => !ONLY || ONLY.has(n);

// ---------- Budi: bulletin, Top Up banner, then promo + shop
const B = await open('Budi');
await login(B.page, cred('901', 'Budi'), false);
ok(await B.page.locator('#bulletin').count() === 1, 'bulletin pops up once after login for a new version');
if (want('bulletin')) await shot(B.page, '14-bulletin');
await B.page.evaluate(() => document.getElementById('bulletin-close').click());
await B.page.evaluate(() => window.neonHarbor.menu.openShop('topup'));
await sleep(300);
ok(await B.page.locator('.promo-banner').count() === 1, 'Top Up: promo banner before the first top up');
if (want('topup')) await shot(B.page, '04-topup-promo-banner');
const tokB = await B.page.evaluate(() => window.neonHarbor.online.token);
await topup(tokB, 'b1200');
await topup(tokB, 'b1200');
await topup(tokB, 'b1200');
await sleep(500);
await B.page.evaluate(() => window.neonHarbor.menu.openShop('topup'));
await sleep(200);
ok(await B.page.locator('.promo-banner').count() === 0, 'banner gone after the first top up');
const prof = await B.page.evaluate(() => window.neonHarbor.online.profile);
ok(prof.title === 'pro' && prof.costumes.includes('starter_elite') && prof.permanent.includes('w_ak47'), `Budi: elite promo then PRO (${prof.title}, ${prof.berlian} Berlian)`);
// shop tabs
await B.page.evaluate(() => { window.neonHarbor.money = 32000; window.neonHarbor.menu.openShop('koin'); });
await sleep(200);
if (want('shop')) await shot(B.page, '07-shop-koin');
await B.page.evaluate(() => { const m = window.neonHarbor.menu; m.berlianSub = 'senjata'; m.openShop('berlian'); });
await sleep(200);
if (want('shop')) await shot(B.page, '08-shop-berlian-senjata');
// buy things through the real UI buttons
await B.page.locator('.row', { hasText: 'Basoka' }).first().locator('button').click();
await sleep(500);
await B.page.evaluate(() => { const m = window.neonHarbor.menu; m.berlianSub = 'kostum'; m.renderShop(); });
await B.page.locator('.row', { hasText: 'Raja Jalanan' }).locator('button').click();
await sleep(500);
await B.page.evaluate(() => { const m = window.neonHarbor.menu; m.berlianSub = 'kostum'; m.renderShop(); });
await sleep(200);
if (want('shop')) await shot(B.page, '01-kostum-shop');
await B.page.evaluate(() => { const m = window.neonHarbor.menu; m.berlianSub = 'skin'; m.renderShop(); });
await B.page.locator('.row', { hasText: 'AK47 Naga' }).locator('button').click();
await sleep(500);
await B.page.evaluate(() => { const m = window.neonHarbor.menu; m.berlianSub = 'skin'; m.renderShop(); });
await sleep(200);
if (want('shop')) await shot(B.page, '09-shop-skin-senjata');
await B.page.evaluate(() => window.neonHarbor.menu.openShop('makanan'));
await sleep(200);
if (want('shop')) await shot(B.page, '10-shop-makanan');
await B.page.locator('.row', { hasText: 'Sabre GT' }).first().evaluate(() => 0).catch(() => {});
await B.page.evaluate(() => window.neonHarbor.menu.openShop('rumah'));
await B.page.locator('.row', { hasText: 'Sabre GT' }).locator('button').click();
await sleep(500);
await B.page.evaluate(() => window.neonHarbor.menu.openShop('rumah'));
await sleep(200);
if (want('shop')) await shot(B.page, '11-shop-rumah-mobil');
const st = await B.page.evaluate(() => { const g = window.neonHarbor; return { owned: [...g.player.owned], cars: [...g.cars], costume: g.online.profile.costume, skin: g.online.profile.skinOn.ak47, koin: g.money }; });
ok(st.owned.includes('bazooka') && st.cars.includes('sabre') && st.skin === 'ak47_naga' && st.koin === 7000, `bought Basoka, Sabre GT (25.000 Koin), AK47 Naga skin (${JSON.stringify(st)})`);
await B.page.evaluate(() => window.neonHarbor.menu.closeShop());

// ---------- Event panel (Budi)
await B.page.evaluate(() => window.neonHarbor.menu.openShop('event'));
await sleep(800);
await B.page.locator('.row', { hasText: 'Ambil hadiah hari' }).locator('button').click();
await sleep(600);
await B.page.evaluate(() => window.neonHarbor.menu.openShop('event'));
await sleep(600);
if (want('event')) await shot(B.page, '03-event-panel');
await B.page.evaluate(() => window.neonHarbor.menu.closeShop());

// ---------- bots around Budi: NEWBIE vs ELITE tags + a costume close-up
await B.page.evaluate(() => { const g = window.neonHarbor; g.placePlayer(g.player.x, g.player.z, 0); });
await sleep(400);
const bp = await B.page.evaluate(() => { const g = window.neonHarbor; return { x: g.player.x, z: g.player.z, cam: g.camera.position.toArray() }; });
const fx = bp.x + (bp.x - bp.cam[0]); const fz = bp.z + (bp.z - bp.cam[2]);
const len = Math.hypot(fx - bp.x, fz - bp.z) || 1;
const dx = (fx - bp.x) / len; const dz = (fz - bp.z) / len;
const { default: WebSocket } = await import(path.join(root, 'node_modules/ws/wrapper.mjs'));
const bots = [];
for (const [name, packs, costume, side, weapon] of [['Nia', ['b160', 'b550'], 'neon_ronin', -2.6, 'uzi'], ['Eka', ['b1200'], 'astronot', 0, 'ak47'], ['Raka', ['b100', 'b100'], 'bajak_laut', 2.6, 'fists']]) {
  const l = await api('POST', '/api/login/google', { credential: cred(`b-${name}`, name) });
  for (const p of packs) await topup(l.token, p);
  await api('POST', '/api/costume/buy', { id: costume }, l.token);
  await api('POST', '/api/costume/wear', { id: costume }, l.token);
  const ws = new WebSocket(`${base.replace('http', 'ws')}ws`);
  await new Promise((r) => ws.on('open', r));
  ws.send(JSON.stringify({ t: 'hello', token: l.token }));
  bots.push({ ws, side, weapon, name });
}
const tick = setInterval(() => { for (const b of bots) b.ws.send(JSON.stringify({ t: 's', x: bp.x + dx * 4.2 - dz * b.side, z: bp.z + dz * 4.2 + dx * b.side, y: 0, h: Math.atan2(-dx, -dz), sp: 0, w: b.weapon })); }, 100);
await B.page.waitForFunction(() => [...window.neonHarbor.online.remotes.values()].length >= 3, null, { timeout: 30000 });
await sleep(1500);
const tags = await B.page.evaluate(() => [...window.neonHarbor.online.remotes.values()].map((r) => `${r.name}:${r.title}:${r.costume}`).sort());
console.log('tags', tags.join(' '));
await hideHud(B.page);
await B.page.evaluate(() => { const o = window.neonHarbor.online; for (let i = 0; i < 4; i += 1) o.update(0.1); });
if (want('tags')) await shot(B.page, '06-newbie-vs-elite-tags');
// player in a cool costume: Budi wears Raja Jalanan, aiming the AK47 Naga, camera close
await B.page.evaluate(() => {
  const g = window.neonHarbor; const p = g.player;
  p.selectWeapon('ak47');
  g.rig.yaw += Math.PI; // look back at Budi
});
await B.page.evaluate(() => { const g = window.neonHarbor; const p = g.player; const c = g.camera; c.position.set(p.x + Math.sin(p.body.heading) * 3.2 + 1, 2.0, p.z + Math.cos(p.body.heading) * 3.2); c.lookAt(p.x, 1.3, p.z); g.rig.update = () => {}; });
if (want('costume')) await shot(B.page, '02-player-costume-raja-jalanan');
await B.page.evaluate(() => { const g = window.neonHarbor; const p = g.player; const c = g.camera; p.body.aiming = true; p.body.animate(0.1); p.body.sync(); c.position.set(p.x + Math.sin(p.body.heading + 1.0) * 2.6, 1.9, p.z + Math.cos(p.body.heading + 1.0) * 2.6); c.lookAt(p.x + Math.sin(p.body.heading) * 0.6, 1.3, p.z + Math.cos(p.body.heading) * 0.6); });
if (want('skin')) await shot(B.page, '12-weapon-skin-ak47-naga');
clearInterval(tick);

// ---------- Christmas: move the server clock to 24 Dec 21:00 WIB, fireworks on 31 Dec
await api('POST', '/api/dev/clock', { at: '2026-12-24T21:00:00+07:00' });
await B.page.evaluate(async () => { const g = window.neonHarbor; await g.online.events(); g.clock = 21; delete g.rig.update; g.player.body.group.visible = true; for (let i = 0; i < 30; i += 1) g.eventWorld.update(0.1); });
const decor = await B.page.evaluate(() => ({ on: window.neonHarbor.eventWorld.decorOn, snow: !!window.neonHarbor.eventWorld.snow }));
ok(decor.on && decor.snow, 'forced date 24 Dec: Christmas decor + snow on');
await B.page.evaluate(() => { const g = window.neonHarbor; const t = g.eventWorld.tree; g.placePlayer(t.position.x + 26, t.position.z + 26, 0); });
await sleep(300);
await B.page.evaluate(() => { const g = window.neonHarbor; const t = g.eventWorld.tree; for (let i = 0; i < 20; i += 1) g.eventWorld.update(0.1); g.rig.update = () => {}; g.camera.position.set(t.position.x + 30, 7, t.position.z + 30); g.camera.lookAt(t.position.x, 9, t.position.z); });
if (want('natal')) await shot(B.page, '05-natal-decor');
await api('POST', '/api/dev/clock', { at: '2026-12-31T23:30:00+07:00' });
await B.page.evaluate(async () => { const g = window.neonHarbor; await g.online.events(); for (let i = 0; i < 40; i += 1) g.eventWorld.update(0.1); });
if (want('natal')) await shot(B.page, '05b-tahun-baru-kembang-api');
await api('POST', '/api/dev/clock', { at: '2026-12-16T10:00:00+07:00' });
await B.page.evaluate(() => window.neonHarbor.menu.openShop('event'));
await sleep(800);
if (want('event')) await shot(B.page, '03b-event-segera-hadir-h5');
await B.page.evaluate(() => window.neonHarbor.menu.closeShop());

// ---------- GM: Event panel with GM tools, then maintenance
const GM = await open('Bos');
await login(GM.page, cred('900', 'Bos', GM_EMAIL));
const gmState = await GM.page.evaluate(() => { const g = window.neonHarbor; return { gm: g.online.gm, owned: [...g.player.owned].sort(), cars: [...g.cars].length, costumes: g.online.profile.costumes.length, skins: g.online.profile.skins.length, inf: Object.values(g.player.ammo).every((v) => v === Infinity) }; });
ok(gmState.gm && gmState.owned.length === 9 && gmState.inf && gmState.cars === 5, `GM: all 9 weapons, unlimited ammo, all 5 cars (${JSON.stringify(gmState)})`);
await GM.page.evaluate(() => window.neonHarbor.menu.openShop('event'));
await sleep(800);
if (want('event')) await shot(GM.page, '13-event-panel-gm');
await GM.page.locator('#gm-mt-min').fill('1');
await GM.page.locator('#gm-mt-msg').fill('Pasang update event Natal');
await GM.page.locator('#gm-mt-on').click();
await sleep(2500);
const warn = await B.page.evaluate(() => window.neonHarbor.online.maintenance);
ok(warn.on && !warn.active, 'Budi got the maintenance warning countdown');
await hideHud(B.page);
await B.page.addStyleTag({ content: '#hud-feed{display:block!important}' });
if (want('maint')) await shot(B.page, '15b-maintenance-warning');
await GM.page.locator('#gm-mt-min').fill('0');
await GM.page.locator('#gm-mt-on').click();
await sleep(2500);
ok(await B.page.evaluate(() => !window.neonHarbor.online.connected), 'Budi saved + disconnected at maintenance start');
const C = await open('Citra');
await C.page.locator('#title-menu button', { hasText: 'Main Online' }).click();
await C.page.waitForSelector('#fake-google-btn');
await C.page.evaluate((c) => { window.__testCred = c; }, cred('903', 'Citra'));
await C.page.locator('#fake-google-btn').click();
await C.page.waitForSelector('#maint-screen', { timeout: 20000 });
ok(true, 'new login during maintenance sees the "Sedang Maintenance" screen');
if (want('maint')) await shot(C.page, '15-maintenance-screen');
await C.page.locator('#maint-offline').click();
await sleep(300);
if (want('maint')) await shot(C.page, '15c-title-maintenance-strip');
await GM.page.locator('#gm-mt-off').click();
await sleep(800);

for (const b of bots) b.ws.close();
await browser.close();
server.kill();
jwks.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASS');
process.exit(failures ? 1 : 0);
