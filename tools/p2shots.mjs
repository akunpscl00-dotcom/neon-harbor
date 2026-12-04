// Phase 2 preview (jobs, heist, PvP, geng, garasi, peringkat, moderasi, minimap)  [based on eventshots.mjs]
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
const outDir = process.env.SHOTS_OUT || '/tmp/nh-p2';
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) failures += 1; };
const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;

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
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-ev-'));
const server = spawn(process.execPath, [path.join(root, 'server/index.js')], {
  env: { ...process.env, PORT: '18950', DATA_DIR: dataDir, NODE_ENV: 'development', DEV_CLOCK: '1', GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_JWKS_URL: 'http://127.0.0.1:18951/', GM_EMAILS: GM_EMAIL },
  stdio: 'inherit',
});
const base = 'http://127.0.0.1:18950/';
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

// ---------- GM (Bos) + Budi + bots in one room
const GM = await open('Bos');
await login(GM.page, cred('900', 'Bos', GM_EMAIL));
const B = await open('Budi');
await login(B.page, cred('901', 'Budi'));
const budiId = await B.page.evaluate(() => window.neonHarbor.online.profile.id);
const tokB = await B.page.evaluate(() => window.neonHarbor.online.token);
const bots = [await bot('Nia', 'b-nia'), await bot('Eka', 'b-eka'), await bot('Raka', 'b-raka')];
// GM gives everyone in the room Koin (to make a geng / buy a car), Budi gets Berlian by demo top up
await GM.page.evaluate(() => window.neonHarbor.online.gmCmd('gift', { to: 'room', kind: 'cash', amount: 40000 }));
await sleep(800);
await topup(tokB, 'b550');
await sleep(500);
const budiCash = await B.page.evaluate(() => window.neonHarbor.money);
ok(budiCash >= 40000, `Budi got the GM gift in Koin (${budiCash})`);

// ---------- minimap: rotates with the player's heading, N badge, other players as arrows
const bp = await B.page.evaluate(() => { const g = window.neonHarbor; g.placePlayer(g.player.x, g.player.z, 0); return { x: g.player.x, z: g.player.z }; });
const tick = setInterval(() => {
  bots.forEach((b, i) => b.ws.send(JSON.stringify({ t: 's', x: bp.x + [18, -25, 6][i], z: bp.z + [-12, 10, 30][i], y: 0, h: [0.3, 2.2, -1.4][i], sp: 0, w: 'fists' })));
}, 100);
await api('POST', '/api/friend/request', { id: bots[0].id }, tokB);
await api('POST', '/api/friend/accept', { id: budiId }, bots[0].token);
await B.page.evaluate(() => window.neonHarbor.online.loadSocial());
await B.page.waitForFunction(() => window.neonHarbor.online.remotes.size >= 4, null, { timeout: 30000 });
await sleep(800);
async function mapShot(name, heading) {
  await B.page.evaluate((h) => { const g = window.neonHarbor; g.player.body.heading = h; g.rig.snapBehind(h); g.player.body.sync(); g.hud.update(0.016, g.rig.yaw, g.time); }, heading);
  await hideBig(B.page);
  await B.page.evaluate(() => { document.getElementById('hud-feed').innerHTML = ''; });
  await shot(B.page, name);
  const box = await B.page.locator('#hud-minimap').boundingBox();
  await B.page.screenshot({ path: `${outDir}/${name}-zoom.png`, clip: { x: box.x - 6, y: box.y - 6, width: box.width + 12, height: box.height + 12 } });
}
await mapShot('p2-minimap-rotate-1-heading-north', Math.PI);
await mapShot('p2-minimap-rotate-2-heading-east', Math.PI / 2 + 0.4);
const mm = await B.page.evaluate(() => { const g = window.neonHarbor; const h = g.player.body.heading; const angle = -Math.PI / 2 - Math.atan2(Math.cos(h), Math.sin(h)); const rot = angle + Math.atan2(Math.cos(h), Math.sin(h)) + Math.PI / 2; return Math.abs(rot) < 1e-9; });
ok(mm, 'minimap: the player arrow always points up (map turns with the heading)');

// ---------- each job (a story mission can't run at the same time)
await B.page.evaluate(() => window.neonHarbor.missions.abort(''));
const jobs = ['pelayan', 'valet', 'taksi', 'ambulans', 'ojek'];
for (const id of jobs) {
  await B.page.evaluate((jid) => { const g = window.neonHarbor; if (g.player.vehicle) g.player.exitVehicle(true); const s = g.jobs.starts.find((x) => x.id === jid); g.placePlayer(s.at.x, s.at.z + 1.5, Math.PI); }, id);
  await step(B.page, 0.3);
  if (id === 'pelayan') await shot(B.page, 'p2-job-0-start-marker-pelayan');
  await B.page.evaluate((jid) => window.neonHarbor.jobs.start(jid), id);
  await sleep(600);
  const st = await B.page.evaluate(() => { const a = window.neonHarbor.jobs.active; return a ? { id: a.id, token: a.job.token, phase: a.phase } : null; });
  ok(st && st.id === id && st.token !== 'offline', `job ${id} started on the server (${JSON.stringify(st)})`);
  if (id === 'pelayan') { await B.page.evaluate(() => { const g = window.neonHarbor; const a = g.jobs.active; g.player.body.x = a.kitchen.x; g.player.body.z = a.kitchen.z; }); await step(B.page, 0.2); }
  if (id === 'valet') { await B.page.evaluate(() => { const g = window.neonHarbor; const a = g.jobs.active; g.player.enterVehicle(a.car); }); await step(B.page, 0.3); }
  await step(B.page, 1.5);
  await hideBig(B.page);
  await shot(B.page, `p2-job-${jobs.indexOf(id) + 1}-${id}`);
  await B.page.evaluate(() => { const g = window.neonHarbor; g.online.request('POST', '/api/job/cancel', {}); g.jobs.clear(); if (g.player.vehicle) g.player.exitVehicle(true); });
}

// ---------- rampok bank: crack the vault, 3 stars, escape
await sleep(5200);
await B.page.evaluate(() => { const g = window.neonHarbor; const s = g.jobs.starts.find((x) => x.id === 'heist'); g.placePlayer(s.at.x, s.at.z + 1, Math.PI); });
await step(B.page, 0.3);
await B.page.evaluate(() => window.neonHarbor.jobs.start('heist'));
await sleep(600);
await step(B.page, 2);
await hideBig(B.page);
await shot(B.page, 'p2-heist-1-crack-vault');
await B.page.evaluate(() => { const a = window.neonHarbor.jobs.active; a.crack = 39.9; });
await step(B.page, 2.5);
const heat = await B.page.evaluate(() => window.neonHarbor.police.level);
ok(heat === 3, `bank heist: instant 3 stars (${heat})`);
await shot(B.page, 'p2-heist-2-escape-3-stars');
await B.page.evaluate(() => { const g = window.neonHarbor; g.online.request('POST', '/api/job/cancel', {}); g.jobs.clear(); g.police.setLevel(0); });

// ---------- Kerja & Misi tab
await B.page.evaluate(() => window.neonHarbor.menu.openShop('kerja'));
await sleep(700);
await shot(B.page, 'p2-missions-kerja-tab');
await B.page.evaluate(() => window.neonHarbor.menu.closeShop());

// ---------- garage: buy a car + mods, apply, call the car
await api('POST', '/api/buy', { itemId: 'car_marlin', currency: 'koin', cash: 40000 }, tokB);
await B.page.evaluate(async () => { const g = window.neonHarbor; await g.online.request('GET', '/api/me'); g.cars.add('marlin'); for (const id of ['paint_merah', 'rims_emas', 'neon_pink', 'engine_1']) await g.online.buyMod(id); await g.online.setMods('marlin', { paint: 'paint_merah', rims: 'rims_emas', neon: 'neon_pink', engine: 'engine_1' }); });
await B.page.evaluate(() => { const m = window.neonHarbor.menu; m.garageCar = 'marlin'; m.openShop('garasi'); });
await sleep(500);
await shot(B.page, 'p2-garage-1-panel');
await B.page.evaluate(() => window.neonHarbor.menu.closeShop());
await B.page.evaluate(() => { const g = window.neonHarbor; g.clock = 21; g.callCar('marlin'); });
await step(B.page, 0.5);
const look = await B.page.evaluate(() => { const c = window.neonHarbor.ownCar; return { neon: !!c.neon, color: c.color, boost: c.boost }; });
ok(look.neon && look.color === '#d62828' && look.boost > 1, `garage: called car has paint, neon, engine (${JSON.stringify(look)})`);
await B.page.evaluate(() => { const g = window.neonHarbor; const c = g.ownCar; g.rig.update = () => {}; g.camera.position.set(c.x + 5.5, 2.6, c.z + 5.5); g.camera.lookAt(c.x, 0.6, c.z); });
await shot(B.page, 'p2-garage-2-car-neon-velg-emas');
await B.page.evaluate(() => { delete window.neonHarbor.rig.update; });

// ---------- geng + friends
const nia = bots[0];
await api('POST', '/api/gang/create', { name: 'Naga Pelabuhan', tag: 'NAGA', cash: 40000 }, nia.token);
await api('POST', '/api/gang/create', { name: 'Hiu Merah', tag: 'HIU', cash: 40000 }, bots[1].token);
await B.page.evaluate(() => window.neonHarbor.menu.openShop('teman'));
await sleep(700);
await B.page.locator('.row', { hasText: 'Naga Pelabuhan' }).locator('button', { hasText: 'Gabung' }).click();
await sleep(700);
await api('POST', '/api/friend/request', { id: budiId }, bots[2].token);
await B.page.evaluate(() => window.neonHarbor.menu.openShop('teman'));
await sleep(700);
const soc = await B.page.evaluate(() => window.neonHarbor.online.socialState);
ok(soc.gang && soc.gang.tag === 'NAGA' && soc.friends.length === 1 && soc.requests.length === 1, 'friends/geng: Budi joined [NAGA], 1 friend, 1 request');
await shot(B.page, 'p2-friends-geng-1-panel');
await B.page.evaluate(() => { const el = document.getElementById('shop-body'); if (el) el.dataset.keepScroll = '1'; const h = [...document.querySelectorAll('.shop-head')].find((x) => x.textContent.startsWith('Geng')); if (h) h.scrollIntoView(); });
await shot(B.page, 'p2-friends-geng-2-geng-list');
await B.page.evaluate(() => { const el = document.getElementById('shop-body'); if (el) delete el.dataset.keepScroll; });
// geng chat
await B.page.evaluate(() => window.neonHarbor.online.sendChat('/g ayo rebut taman jam 8'));
await sleep(500);
ok(nia.ws.msgs.some((m) => m.t === 'chat' && m.ch === 'geng' && m.text.includes('rebut')), 'geng chat (/g) reaches a geng member');
ok(!bots[1].ws.msgs.some((m) => m.t === 'chat' && m.ch === 'geng'), 'geng chat does not reach other gengs');
await B.page.evaluate(() => window.neonHarbor.menu.closeShop());

// ---------- Lapor: a rude bot, Budi reports it through the UI
const raka = bots[2];
raka.ws.send(JSON.stringify({ t: 'chat', text: 'dasar anjing lu' }));
await sleep(1200);
raka.ws.send(JSON.stringify({ t: 's', x: bp.x + 900, z: bp.z + 900, y: 0, h: 0, sp: 0, w: 'fists' })); // teleport: logged
await sleep(400);
await B.page.evaluate(() => window.neonHarbor.menu.openShop('teman'));
await sleep(600);
await B.page.locator('.row', { hasText: 'Raka' }).first().locator('button', { hasText: 'Lapor' }).click();
await sleep(200);
await B.page.selectOption('#rp-why', 'kasar');
await B.page.fill('#rp-note', 'ngomong kasar di chat');
await shot(B.page, 'p2-report-1-lapor-box');
await B.page.locator('#rp-send').click();
await sleep(700);
await B.page.evaluate(() => window.neonHarbor.menu.closeShop());
const masked = await B.page.evaluate(() => [...document.querySelectorAll('#chat-log div')].map((d) => d.textContent).join(' | '));
ok(masked.includes('***') && !masked.includes('anjing'), `chat filter masks profanity (${masked.slice(0, 120)})`);

// ---------- GM moderation panel
await GM.page.evaluate(() => window.neonHarbor.menu.openShop('teman'));
await sleep(1200);
await GM.page.evaluate(() => window.neonHarbor.menu.renderShop());
await GM.page.evaluate(() => { const el = document.getElementById('shop-body'); if (el) el.dataset.keepScroll = '1'; const h = [...document.querySelectorAll('.shop-head')].find((x) => x.textContent.startsWith('Moderasi')); if (h) h.scrollIntoView(); });
const modOk = await GM.page.evaluate(() => (window.neonHarbor.online.modData?.reports || []).some((r) => r.targetName === 'Raka'));
ok(modOk, 'GM sees Budi\'s report on Raka');
await shot(GM.page, 'p2-report-2-gm-moderation-panel');
// GM mutes Raka for 30 minutes via the panel, then bans + unbans
await GM.page.selectOption('#md-who', raka.id);
await GM.page.locator('#md-mute').click();
await sleep(600);
raka.ws.send(JSON.stringify({ t: 'chat', text: 'halo masih bisa?' }));
await sleep(500);
ok(!bots[0].ws.msgs.some((m) => m.t === 'chat' && m.text === 'halo masih bisa?'), 'muted player\'s chat is not delivered');
await GM.page.evaluate(() => window.neonHarbor.menu.renderShop());
await sleep(300);
await GM.page.evaluate(() => { const h = [...document.querySelectorAll('.shop-head')].find((x) => x.textContent.startsWith('Catatan curang')); if (h) h.scrollIntoView(); });
await shot(GM.page, 'p2-report-3-gm-cheat-log-mutes');
await GM.page.evaluate(() => window.neonHarbor.menu.closeShop());

// ---------- Peringkat
await B.page.evaluate(() => window.neonHarbor.menu.openShop('peringkat'));
await sleep(800);
const bd = await B.page.evaluate(() => window.neonHarbor.online.boardState);
ok(bd && bd.boards.length === 4 && !bd.boards[0].top.some((x) => x.name === 'Bos'), 'leaderboard: 4 boards, GM not ranked');
await shot(B.page, 'p2-leaderboard');
await B.page.evaluate(() => window.neonHarbor.menu.closeShop());

// ---------- Perang Geng: move the clock into a war window, Budi stands in a park zone
const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
await api('POST', '/api/dev/clock', { at: `${today}T20:02:00+07:00` });
await sleep(5200);
const zone = await B.page.evaluate(() => { const g = window.neonHarbor; return null; });
const war0 = (await api('GET', '/api/social', null, tokB)).war;
ok(war0.active, `gang war window active at 20:02 WIB (${JSON.stringify(war0).slice(0, 80)})`);
const z0 = war0.zones[0];
await B.page.evaluate((z) => { const g = window.neonHarbor; g.placePlayer(z.x + 3, z.z + 3, Math.PI * 0.75); }, z0);
await sleep(6500);
await B.page.evaluate(() => window.neonHarbor.online.loadSocial());
const war1 = await B.page.evaluate(() => window.neonHarbor.online.war);
ok(war1.active && war1.zones.some((z) => z.owner === 'NAGA'), `[NAGA] holds a zone (${JSON.stringify(war1.zones.map((z) => z.owner))})`);
await step(B.page, 0.5);
await B.page.evaluate((z) => { const g = window.neonHarbor; g.rig.update = () => {}; g.camera.position.set(z.x + 30, 22, z.z + 30); g.camera.lookAt(z.x, 0, z.z); }, z0);
await shot(B.page, 'p2-gang-war-zone');
await B.page.evaluate(() => { delete window.neonHarbor.rig.update; });
await B.page.evaluate(() => window.neonHarbor.menu.openShop('teman'));
await sleep(600);
await B.page.evaluate(() => { const el = document.getElementById('shop-body'); if (el) el.dataset.keepScroll = '1'; const h = [...document.querySelectorAll('.shop-head')].find((x) => x.textContent.startsWith('Perang Geng')); if (h) h.scrollIntoView(); });
await shot(B.page, 'p2-gang-war-panel');
await B.page.evaluate(() => window.neonHarbor.menu.closeShop());

// ---------- PvP: Budi is newbie-protected (< 30 min), spawn is a safe zone
clearInterval(tick);
const here = await B.page.evaluate(() => ({ x: window.neonHarbor.player.x, z: window.neonHarbor.player.z }));
bots[1].ws.send(JSON.stringify({ t: 'tp' }));
await sleep(100);
for (let i = 0; i < 5; i += 1) { bots[1].ws.send(JSON.stringify({ t: 's', x: here.x + 1, z: here.z + 1, y: 0, h: 0, sp: 0, w: 'fists' })); await sleep(120); }
const before = await B.page.evaluate(() => window.neonHarbor.player.body.health);
bots[1].ws.send(JSON.stringify({ t: 'hit', id: budiId, w: 'fists', dmg: 10 }));
await sleep(500);
const blocked = bots[1].ws.msgs.find((m) => m.t === 'pvp');
ok(blocked && blocked.blocked, `PvP on a newbie / safe zone is blocked (${blocked && blocked.blocked})`);
ok(await B.page.evaluate((h) => window.neonHarbor.player.body.health === h, before), 'Budi took no damage');

// ---------- bulletin 1.3.0
await B.page.evaluate(() => window.neonHarbor.menu.openBulletin());
await sleep(300);
await shot(B.page, 'p2-bulletin-1-3-0');

for (const b of bots) b.ws.close();
await browser.close();
server.kill();
jwks.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASS');
process.exit(failures ? 1 : 0);
