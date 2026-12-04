// v1.4.0 preview: Misi Online list + mission in progress + geng areas (small + largest) in the world and on the map  [based on p2shots.mjs]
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
const outDir = process.env.SHOTS_OUT || '/tmp/nh-p4';
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) failures += 1; };
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;

const CLIENT_ID = '1234-test.apps.googleusercontent.com';
const GM_EMAIL = 'pembuat.game@example.com';
const key = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...key.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const jwks = http.createServer((q, r) => r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ keys: [jwk] }))).listen(18971);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function cred(sub, name, email = `${name.toLowerCase()}@example.com`) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' });
  const b = b64({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub, given_name: name, email, email_verified: true, iat: now, exp: now + 3600 });
  return `${h}.${b}.${crypto.sign('RSA-SHA256', Buffer.from(`${h}.${b}`), key.privateKey).toString('base64url')}`;
}
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-ev-'));
let server = spawn(process.execPath, [path.join(root, 'server/index.js')], {
  env: { ...process.env, PORT: '18970', DATA_DIR: dataDir, NODE_ENV: 'development', DEV_CLOCK: '1', GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_JWKS_URL: 'http://127.0.0.1:18971/', GM_EMAILS: GM_EMAIL },
  stdio: 'inherit',
});
const base = 'http://127.0.0.1:18970/';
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


const step = (page, sec) => page.evaluate((s) => { const g = window.neonHarbor; for (let i = 0; i < Math.round(s * 30); i += 1) g.step(1 / 30); }, sec);
const hideBig = (page) => page.evaluate(() => document.getElementById('hud-big').classList.remove('show'));
const { default: WebSocket } = await import(path.join(root, 'node_modules/ws/wrapper.mjs'));
async function bot(name, sub) {
  const l = await api('POST', '/api/login/google', { credential: cred(sub, name) });
  const ws = new WebSocket(`${base.replace('http', 'ws')}ws`);
  ws.msgs = [];
  ws.on('message', (d) => ws.msgs.push(JSON.parse(d)));
  await new Promise((r) => ws.on('open', r));
  ws.send(JSON.stringify({ t: 'hello', token: l.token }));
  await sleep(300);
  return { ws, token: l.token, id: l.profile.id, name };
}


// ---------- 1) create the accounts, then seed their Misi Online levels + gengs in db.json (server stopped)
const accts = {};
for (const [sub, name] of [['901', 'Budi'], ['b-nia', 'Nia'], ['b-eka', 'Eka']]) { const l = await api('POST', '/api/login/google', { credential: cred(sub, name) }); accts[name] = l.profile.id; }
await new Promise((r) => { server.once('exit', r); server.kill('SIGTERM'); });
const dbFile = path.join(dataDir, 'db.json');
const db = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
const seed = (name, om, gid, gname, tag) => {
  const p = db.players[accts[name]]; p.om = om; p.cash = 60000; p.gang = gid; p.playSec = 7200;
  db.gangs = db.gangs || {}; db.gangs[gid] = { id: gid, name: gname, tag, leader: p.id, members: [p.id], createdAt: new Date().toISOString() };
};
seed('Budi', 19, 'naga0001', 'Naga Pelabuhan', 'NAGA');
seed('Nia', 20, 'elng0001', 'Elang Malam', 'ELNG');
seed('Eka', 50, 'raja0001', 'Raja Jalanan', 'RAJA');
fs.writeFileSync(dbFile, JSON.stringify(db));
server = spawn(process.execPath, [path.join(root, 'server/index.js')], {
  env: { ...process.env, PORT: '18970', DATA_DIR: dataDir, NODE_ENV: 'development', DEV_CLOCK: '1', GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_JWKS_URL: 'http://127.0.0.1:18971/', GM_EMAILS: GM_EMAIL },
  stdio: 'inherit',
});
const waitUp = async () => { for (let i = 0; i < 100; i += 1) { try { await fetch(`${base}healthz`); return; } catch { await sleep(300); } } };
await waitUp();

// ---------- 2) Budi online: mission list
const B = await open('Budi');
await login(B.page, cred('901', 'Budi'));
await B.page.evaluate(() => { const g = window.neonHarbor; if (g.missions.active) g.missions.abort(''); });
await B.page.waitForFunction(() => window.neonHarbor.online.omState && (window.neonHarbor.online.areas || []).length >= 2, null, { timeout: 30000 });
const st = await B.page.evaluate(() => ({ om: window.neonHarbor.online.omState, areas: window.neonHarbor.online.areas }));
ok(st.om.level === 19 && st.om.gang && st.om.gang.tag === 'NAGA' && !st.om.gang.area, `Budi: Misi Online level 19/50, geng NAGA without area yet`);
const small = st.areas.find((a) => a.tag === 'ELNG'); const big = st.areas.find((a) => a.tag === 'RAJA');
ok(small && big && small.r < big.r, `areas: ELNG (level 20) r ${small && small.r} ${small && small.tier}, RAJA (level 50) r ${big && big.r} ${big && big.tier}`);
await B.page.evaluate(() => { const g = window.neonHarbor; g.menu.openShop('kerja'); });
await sleep(800);
await B.page.evaluate(() => window.neonHarbor.menu.refreshOpenPanels());
await sleep(300);
const listText = await B.page.evaluate(() => document.querySelector('#shop').innerText);
ok(/Misi Online: Level 19\/50/i.test(listText) && /Misi 20/.test(listText), 'Kerja & Misi tab shows "Misi Online: Level 19/50" and the next mission');
await shot(B.page, 'p4-1-mission-list');
await B.page.evaluate(() => { const b = document.getElementById('shop-body'); b.dataset.keepScroll = '1'; const w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.textContent.includes('Misi 20:')) { n.parentElement.scrollIntoView({ block: 'start' }); break; } });
await sleep(200);
await shot(B.page, 'p4-1b-mission-list-next');
await B.page.evaluate(() => { delete document.getElementById('shop-body').dataset.keepScroll; });

// ---------- 3) mission 20 in progress
await B.page.evaluate(() => window.neonHarbor.menu.closeShop());
await B.page.evaluate(() => window.neonHarbor.omRun.start(20));
await B.page.waitForFunction(() => window.neonHarbor.omRun.active && window.neonHarbor.jobs.active, null, { timeout: 20000 });
await B.page.evaluate(() => { const g = window.neonHarbor; const t = g.jobs.active.target; g.placePlayer(t.x - 10, t.z + 6, 2.2); g.rig.snapBehind(2.2); });
await step(B.page, 3);
const obj = await B.page.textContent('#hud-mission-text');
ok(/brankas/i.test(obj), `mission in progress: ${obj}`);
await shot(B.page, 'p4-2-mission-in-progress');
await B.page.evaluate(() => window.neonHarbor.jobs.fail('Dibatalkan'));
await sleep(500);
await hideBig(B.page);

// ---------- 4) geng areas in the world at two sizes + minimap
async function areaShot(a, name, back) {
  const where = await B.page.evaluate(({ a, back }) => { const g = window.neonHarbor; const s = a.z > 0 ? -1 : 1; const h = s > 0 ? Math.PI : 0; g.placePlayer(a.x, a.z + s * (a.r + back), h); g.player.body.heading = h; g.rig.snapBehind(h); g.player.body.sync(); return { x: g.player.x, z: g.player.z, ax: a.x, az: a.z }; }, { a, back });
  console.log('area shot at', JSON.stringify(where));
  await step(B.page, 1.5);
  await hideBig(B.page);
  await B.page.evaluate(() => { document.getElementById('hud-feed').innerHTML = ''; });
  await shot(B.page, name);
  const box = await B.page.locator('#hud-minimap').boundingBox();
  await B.page.screenshot({ path: `${outDir}/${name}-minimap.png`, clip: { x: box.x - 6, y: box.y - 6, width: box.width + 12, height: box.height + 12 } });
}
await B.page.addStyleTag({ content: '#hud-subtitle{display:none!important}' });
await areaShot(small, 'p4-3-geng-area-small', 4);
await areaShot(big, 'p4-4-geng-area-largest', 6);

// ---------- 5) full map: both areas
await B.page.evaluate(() => { const g = window.neonHarbor; g.menu.openPause(); g.menu.tab = 'map'; g.menu.renderPause(); });
await sleep(500);
await shot(B.page, 'p4-5-geng-areas-map');
await B.page.evaluate(() => window.neonHarbor.menu.closePause());

// ---------- 6) Budi reaches level 20 -> his geng unlocks its own area (server-side)
const tokB = await B.page.evaluate(() => window.neonHarbor.online.token);
await new Promise((r) => { server.once('exit', r); server.kill('SIGTERM'); });
const db2 = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
db2.players[accts.Budi].om = 20; fs.writeFileSync(dbFile, JSON.stringify(db2));
server = spawn(process.execPath, [path.join(root, 'server/index.js')], {
  env: { ...process.env, PORT: '18970', DATA_DIR: dataDir, NODE_ENV: 'development', DEV_CLOCK: '1', GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_JWKS_URL: 'http://127.0.0.1:18971/', GM_EMAILS: GM_EMAIL },
  stdio: 'inherit',
});
await waitUp();
const om2 = await api('GET', '/api/om', null, tokB);
const all = om2.areas || [];
let overlap = false;
for (let i = 0; i < all.length; i += 1) for (let j = i + 1; j < all.length; j += 1) if (Math.hypot(all[i].x - all[j].x, all[i].z - all[j].z) < all[i].r + all[j].r) overlap = true;
ok(om2.om && om2.om.gang && om2.om.gang.area && om2.om.gang.area.r === small.r, `Budi level 20 -> NAGA gets a small area (${om2.om && om2.om.gang && om2.om.gang.area ? om2.om.gang.area.tier : 'none'})`);
ok(all.length === 3 && !overlap, '3 geng areas, none overlapping');

await browser.close();
jwks.close();
console.log(failures ? `\n${failures} FAILED` : '\nall p4 checks passed');
process.exit(failures ? 1 : 0);
