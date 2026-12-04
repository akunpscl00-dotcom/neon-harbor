// v1.4.1 preview: realistic weapons (models in hands, firing, reload, scope, grenade arc, rocket) and weapon
// skins (Skin Senjata shop with 3D preview, skins held, Naga effects). Runs the server in Mode Demo with a fake
// Google login (GM account owns every skin), headless Chrome with SwiftShader.  [based on p4shots.mjs]
//   PLAYWRIGHT=/path/to/playwright-core [SHOTS_OUT=dir] [ONLY=name,..] node tools/p7weapons.mjs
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
const outDir = process.env.SHOTS_OUT || `${process.env.HOME}/workspace/goals/neon-harbor-online-upgrade/files/event-preview`;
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
  page.on('console', (m) => { if (m.type() === 'error' || /^cam /.test(m.text())) console.log(`[${name}] console`, m.text()); });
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
const want = (n) => !ONLY || [...ONLY].some((o) => n.includes(o));
const step = (page, sec, dt = 1 / 30) => page.evaluate(({ s, dt }) => { const g = window.neonHarbor; for (let i = 0; i < Math.round(s / dt); i += 1) g.step(dt); }, { s: sec, dt });

const G = await open('GM', { width: 1100, height: 660 });
const page = G.page;
await login(page, cred('gm-1', 'Pembuat', GM_EMAIL));
if (process.env.DEBUG) await page.evaluate(() => { window.__debug = true; });
await hideHud(page);
// stop the real-time loop: every frame below is stepped by hand, so camera tweaks stay put until the shot
await page.evaluate(() => { const g = window.neonHarbor; g.frame = () => {}; });
await page.addStyleTag({ content: '#hud-subtitle,#online-ui,#hud-minimap,#hud-wanted,#touch{display:none!important}' });
// a quiet daytime street, no traffic or people near, all weapons owned
await page.evaluate(async () => {
  const g = window.neonHarbor;
  window.__inp = await import('./src/input.js');
  window.__cat = await import('./src/catalog.js');
  window.__wm = await import('./src/weaponmodels.js');
  if (g.missions.active) g.missions.abort('');
  g.clock = 13.5;
  // own name tag off for close-ups (other players' tags are unchanged)
  g.online.updateSelfTag = function () { if (this.selfTag) this.selfTag.visible = false; };
  for (const id of ['knife', 'pistol', 'uzi', 'ak47', 'shotgun', 'sniper', 'grenade', 'bazooka']) { g.player.owned.add(id); g.player.ammo[id] = 300; }
  g.police.heat = 0;
  // open ground: the spot nearest the spawn with no building within 9 m, facing the longest clear view
  const { solidAt } = await import('./src/city.js');
  const clear = (x, z, r) => { for (let a = 0; a < 16; a += 1) for (let d = 1; d <= r; d += 2) if (solidAt(x + Math.sin(a / 16 * 6.283) * d, 1, z + Math.cos(a / 16 * 6.283) * d)) return false; return true; };
  let spot = null;
  for (let r = 0; r < 120 && !spot; r += 3) for (let a = 0; a < 24 && !spot; a += 1) { const x = g.player.x + Math.sin(a / 24 * 6.283) * r; const z = g.player.z + Math.cos(a / 24 * 6.283) * r; if (clear(x, z, 9)) spot = { x, z }; }
  spot = spot || { x: g.player.x, z: g.player.z };
  let best = 0; let bh = 0;
  for (let a = 0; a < 16; a += 1) { const h = a / 16 * 6.283; let d = 1; while (d < 60 && !solidAt(spot.x + Math.sin(h) * d, 1.4, spot.z + Math.cos(h) * d)) d += 1; if (d > best) { best = d; bh = h; } }
  // a wall ahead at ~12-25 m is nicer for impacts: prefer such a heading
  for (let a = 0; a < 16; a += 1) { const h = a / 16 * 6.283; let d = 1; while (d < 60 && !solidAt(spot.x + Math.sin(h) * d, 1.4, spot.z + Math.cos(h) * d)) d += 1; if (d >= 12 && d <= 25) { spot.wallH = h; spot.wallD = d; break; } }
  window.__spot = { x: spot.x, z: spot.z, h: bh, wallH: spot.wallH ?? bh };
});
const setup = (page, o) => page.evaluate((o) => {
  const g = window.neonHarbor;
  const p = g.player;
  // the player's own name tag would sit in the middle of these close-up shots
  p.body.group.traverse((x) => { if (x.isSprite) x.visible = false; });
  const m = window.__inp.getMouse();
  m.left = false; m.right = false; m.clicked = false;
  p.gm = o.gm ?? p.gm;
  p.selectWeapon(o.w);
  const skin = o.skin ? window.__cat.findSkin(o.skin) : null;
  p.body.setArmed(!['fists', 'knife'].includes(o.w) || !!skin || o.w === 'knife', o.w, skin);
  if (['fists', 'knife'].includes(o.w)) p.body.armed = false;
  const s = window.__spot;
  const h = o.wall ? s.wallH : s.h;
  g.placePlayer(s.x, s.z, h);
  p.body.heading = h;
  g.rig.snapBehind(h + (o.turn || 0));
  g.rig.pitch = o.pitch ?? g.rig.pitch;
  for (const x of g.peds.list) if (Math.hypot(x.x - s.x, x.z - s.z) < 30) { x.x += 60; x.z += 60; }
  g.police.heat = 0;
}, o);
const hold = (page, right, left = false) => page.evaluate(({ right, left }) => { const m = window.__inp.getMouse(); m.right = right; m.left = left; }, { right, left });
// side view helper: move the camera off to the right of the player after a step
const sideCam = (page, dist = 2.2, up = 0.1, fwd = 0.6) => page.evaluate(({ dist, up, fwd }) => {
  const g = window.neonHarbor; const b = g.player.body;
  // facing = from the body towards the weapon's muzzle (or the camera's look direction without a gun)
  const V = g.camera.position.constructor;
  const f = new V();
  if (b.wModel) { b.muzzleWorld(f); f.x -= b.x; f.z -= b.z; f.y = 0; } else g.camera.getWorldDirection(f).setY(0);
  f.normalize();
  const rx = -f.z; const rz = f.x; // a side of the body (sd flips it)
  const sd = window.__camSide ?? 1;
  g.camera.fov = 50; g.camera.updateProjectionMatrix();
  g.camera.position.set(b.x + rx * dist * sd + f.x * fwd * dist, 1.45 + up, b.z + rz * dist * sd + f.z * fwd * dist);
  g.camera.lookAt(b.x + f.x * 0.45, 1.35, b.z + f.z * 0.45);
  if (window.__debug) console.log('cam', g.camera.position.toArray().map((v) => v.toFixed(2)).join(), 'body', b.x.toFixed(2), b.z.toFixed(2), 'f', f.x.toFixed(2), f.z.toFixed(2));
}, { dist, up, fwd });
// hold the trigger for `sec`, then stop on the frame right after a shot (flash + tracer still on screen)
const burst = (page, sec) => page.evaluate((sec) => {
  const g = window.neonHarbor; const m = window.__inp.getMouse(); m.left = true; m.clicked = true;
  let t = 0; let n = 0;
  while (n < 400) { g.step(1 / 60); m.clicked = false; t += 1 / 60; n += 1; if (t >= sec && g.player.sinceShot < 0.001) break; }
  m.left = false;
  return n;
}, sec);
const unscope = (page) => page.evaluate(() => { const g = window.neonHarbor; window.__inp.getMouse().right = false; g.player.cooldown = 0; g.step(1 / 30); });
// ---------- 1) every weapon held (aiming pose), plus idle pose for the rifle
const order = ['fists', 'knife', 'pistol', 'uzi', 'ak47', 'shotgun', 'sniper', 'grenade', 'bazooka'];
for (const w of order) {
  const name = `p7-1-held-${w}`;
  if (!want(name)) continue;
  await setup(page, { w, skin: w === 'fists' ? 'fists_karbon' : null });
  await hold(page, w !== 'fists' && w !== 'knife');
  await step(page, 0.6);
  if (w === 'sniper') await unscope(page);
  await sideCam(page, w === 'pistol' || w === 'knife' || w === 'grenade' || w === 'fists' ? 1.7 : 2.3);
  await shot(page, name);
}
await hold(page, false);

// ---------- 2) firing: muzzle flash, tracer, shell, impact on a wall (third-person aim view)
for (const w of ['pistol', 'ak47', 'shotgun', 'uzi']) {
  const name = `p7-2-fire-${w}`;
  if (!want(name)) continue;
  await setup(page, { w, pitch: 0.05, wall: true });
  await hold(page, true);
  await step(page, 0.5);
  await burst(page, w === 'ak47' || w === 'uzi' ? 0.3 : 0);
  await shot(page, name);
  const info = await page.evaluate(() => ({ mag: window.neonHarbor.player.mag, spread: window.neonHarbor.player.spread() }));
  console.log(w, JSON.stringify(info));
}
// side view of a rifle shot (flash + shell in the air)
if (want('p7-2-fire-ak47-side')) {
  await setup(page, { w: 'ak47' });
  await hold(page, true);
  await step(page, 0.5);
  await burst(page, 0.12);
  await sideCam(page, 2.4, 0.2, 0.6);
  await shot(page, 'p7-2-fire-ak47-side');
}
// wall with bullet holes (fire a few at the nearest wall, then look)
if (want('p7-2-decals')) {
  await setup(page, { w: 'ak47', pitch: 0.12, wall: true });
  await hold(page, true);
  await step(page, 0.4);
  await page.evaluate(() => { window.__inp.getMouse().left = true; });
  await step(page, 1.2, 1 / 60);
  await page.evaluate(() => { window.__inp.getMouse().left = false; });
  await step(page, 0.3);
  await shot(page, 'p7-2-decals');
}

// ---------- 3) reloads (mid animation) + HUD reload bar (non-GM so it reloads)
for (const w of ['pistol', 'ak47', 'shotgun', 'sniper', 'bazooka']) {
  const name = `p7-3-reload-${w}`;
  if (!want(name)) continue;
  await setup(page, { w, gm: false });
  await hold(page, false);
  await page.evaluate(() => { const p = window.neonHarbor.player; p.mag = 0; p.startReload(); });
  await step(page, await page.evaluate(() => window.neonHarbor.player.reloadDur * 0.4));
  await sideCam(page, w === 'pistol' ? 1.7 : 2.3, 0.2, 0.5);
  await shot(page, name);
}
await page.evaluate(() => { window.neonHarbor.player.gm = true; });
if (want('p7-3-reload-hud')) {
  await setup(page, { w: 'ak47', gm: false });
  await page.evaluate(() => { const p = window.neonHarbor.player; p.mag = 0; p.startReload(); });
  await step(page, 1);
  await shot(page, 'p7-3-reload-hud');
  await page.evaluate(() => { window.neonHarbor.player.gm = true; });
}

// ---------- 4) sniper scope: aim with right mouse, first person through the scope, then a shot
if (want('p7-4-scope')) {
  await setup(page, { w: 'sniper', pitch: 0.02, wall: true });
  await hold(page, true);
  await step(page, 0.8);
  await shot(page, 'p7-4-scope');
  await burst(page, 0);
  await shot(page, 'p7-4-scope-fire');
  await hold(page, false);
  await step(page, 0.5);
}

// ---------- 5) grenade: arc preview while aiming, in flight, explosion
if (want('p7-5-grenade')) {
  await setup(page, { w: 'grenade', pitch: 0.25 });
  await hold(page, true);
  await step(page, 0.4);
  await shot(page, 'p7-5-grenade-arc');
  await page.evaluate(() => { window.__inp.getMouse().clicked = true; window.__inp.getMouse().left = true; });
  await step(page, 1 / 30);
  await page.evaluate(() => { window.__inp.getMouse().left = false; window.__inp.getMouse().right = false; });
  await step(page, 0.45);
  await shot(page, 'p7-5-grenade-flight');
  await step(page, 1.85, 1 / 60);
  await shot(page, 'p7-5-grenade-explosion');
}

// ---------- 6) rocket: smoke trail in flight, explosion on impact
if (want('p7-6-rocket')) {
  await setup(page, { w: 'bazooka', pitch: 0.06, wall: true });
  await hold(page, true);
  await step(page, 0.5);
  await page.evaluate(() => { window.__inp.getMouse().clicked = true; window.__inp.getMouse().left = true; });
  await step(page, 1 / 30);
  await page.evaluate(() => { window.__inp.getMouse().left = false; });
  await step(page, 0.3, 1 / 60);
  await shot(page, 'p7-6-rocket-trail');
  // let it hit something
  for (let i = 0; i < 30 && await page.evaluate(() => window.neonHarbor.combat.rockets.length > 0); i += 1) await step(page, 1 / 30, 1 / 60);
  await step(page, 0.12, 1 / 60);
  await shot(page, 'p7-6-rocket-explosion');
  await hold(page, false);
}

// ---------- 7) skins held (worn through the real shop API, so other players get the same `sk`)
const tok = await page.evaluate(() => window.neonHarbor.online.token);
for (const [w, sk] of [['ak47', 'ak47_kamo'], ['pistol', 'pistol_emas'], ['shotgun', 'shotgun_es'], ['sniper', 'sniper_galaksi'], ['uzi', 'uzi_karbon'], ['grenade', 'grenade_neon']]) {
  const name = `p7-7-skin-${sk}`;
  if (!want(name)) continue;
  const r = await api('POST', '/api/skin/wear', { weapon: w, id: sk }, tok);
  ok(r && r.profile && r.profile.skinOn[w] === sk, `GM wears ${sk}`);
  await setup(page, { w, skin: sk });
  await hold(page, true);
  await step(page, 0.6);
  if (w === 'sniper') await unscope(page);
  await sideCam(page, w === 'pistol' || w === 'grenade' ? 1.5 : 2.1);
  await shot(page, name);
}
await hold(page, false);

// ---------- 8) Naga: held (aura), firing (fire flash + tracers), kill effect (dragon flame burst)
if (want('p7-8-naga')) {
  await api('POST', '/api/skin/wear', { weapon: 'ak47', id: 'ak47_naga' }, tok);
  await setup(page, { w: 'ak47', skin: 'ak47_naga', wall: true });
  await hold(page, true);
  await step(page, 1);
  await sideCam(page, 2.1);
  await shot(page, 'p7-8-naga-held');
  await step(page, 0.3);
  await burst(page, 0.3);
  await shot(page, 'p7-8-naga-fire');
  await step(page, 0.3);
  await burst(page, 0.15);
  await sideCam(page, 2.4, 0.2, 0.6);
  await shot(page, 'p7-8-naga-fire-side');
  // kill: a pedestrian in front, one aimed shot from the Naga AK, then a finishing hit
  const k = await page.evaluate(() => {
    const g = window.neonHarbor; const b = g.player.body; const fx = Math.sin(b.heading); const fz = Math.cos(b.heading);
    const ped = g.peds.list.find((x) => x.alive) || g.peds.list[0];
    ped.alive = true; ped.health = 25; ped.x = b.x + fx * 7; ped.z = b.z + fz * 7; ped.y = 0;
    if (ped.ai) ped.ai.panic = 0;
    ped.sync && ped.sync();
    window.__ped = ped;
    return { ok: !!ped };
  });
  await setup(page, { w: 'ak47', skin: 'ak47_naga', pitch: 0.12 });
  await page.evaluate(() => { const g = window.neonHarbor; const b = g.player.body; const fx = Math.sin(b.heading); const fz = Math.cos(b.heading); const ped = window.__ped; ped.x = b.x + fx * 7; ped.z = b.z + fz * 7; ped.health = 25; ped.alive = true; });
  await hold(page, true);
  await step(page, 0.3);
  const killed = await page.evaluate(() => {
    const g = window.neonHarbor; const b = g.player.body; const ped = window.__ped;
    const fx = Math.sin(b.heading); const fz = Math.cos(b.heading);
    ped.alive = true; ped.health = 25; ped.inVehicle = null; ped.x = b.x + fx * 7; ped.z = b.z + fz * 7; ped.y = 0; ped.sync && ped.sync();
    const THREE = g.camera.position.constructor;
    const eye = new THREE(b.x, 1.6, b.z); const dir = new THREE(ped.x - b.x, 1.2 - 1.6, ped.z - b.z).normalize();
    const tr = g.combat.trace(b, eye, dir, 120);
    window.__traceInfo = { t: tr.t, human: tr.human === ped, other: !!tr.human && tr.human !== ped, world: !!tr.world, veh: !!tr.vehicle, inTargets: g.combat.targets().includes(ped) };
    g.combat.shoot(b, 'ak47', eye, dir, eye.clone(), true, 1, 0);
    return !ped.alive;
  });
  await step(page, 0.25, 1 / 60);
  await page.evaluate(() => { const g = window.neonHarbor; const b = g.player.body; const ped = window.__ped; const fx = Math.sin(b.heading); const fz = Math.cos(b.heading);
    g.camera.position.set(b.x - fz * 3 - fx * 1, 2.4, b.z + fx * 3 - fz * 1); g.camera.lookAt(ped.x, 1.0, ped.z); });
  ok(killed, `Naga kill: pedestrian down (${JSON.stringify(await page.evaluate(() => window.__traceInfo))})`);
  await shot(page, 'p7-8-naga-kill');
  await hold(page, false);
  // Naga on more weapons
  for (const [w, sk] of [['sniper', 'sniper_naga'], ['pistol', 'pistol_naga'], ['bazooka', 'bazooka_naga'], ['fists', 'fists_naga']]) {
    await setup(page, { w, skin: sk });
    await hold(page, w !== 'fists');
    await step(page, 0.6);
    if (w === 'sniper') await unscope(page);
    await sideCam(page, w === 'pistol' || w === 'fists' ? 1.6 : 2.4);
    await shot(page, `p7-8-naga-held-${w}`);
  }
  await hold(page, false);
}

// ---------- 9) the Skin Senjata shop with the 3D preview (Naga showcase + Galaksi + a lower tier)
if (want('p7-9-shop')) {
  for (const [w, look, name] of [['ak47', 'ak47_naga', 'p7-9-shop-naga'], ['sniper', 'sniper_galaksi', 'p7-9-shop-galaksi'], ['pistol', 'pistol_kamo', 'p7-9-shop-kamo'], ['grenade', 'grenade_naga', 'p7-9-shop-grenade-naga'], ['fists', 'fists_emas', 'p7-9-shop-fists']]) {
    await page.evaluate(({ w, look }) => { const m = window.neonHarbor.menu; m.berlianSub = 'skin'; m.skinWeapon = w; m.skinLook = look; m.openShop('berlian'); }, { w, look });
    await sleep(1700);
    await shot(page, name);
    if (w === 'ak47') {
      await page.evaluate(() => { const b = document.getElementById('shop-body'); b.dataset.keepScroll = '1'; const box = b.querySelector('.skin-preview-box'); if (box) b.scrollTop = box.offsetTop - 10; });
      await sleep(900);
      await shot(page, `${name}-list`);
      await page.evaluate(() => { delete document.getElementById('shop-body').dataset.keepScroll; });
    }
  }
  const txt = await page.evaluate(() => document.getElementById('shop').innerText);
  ok(/Skin AK47|Skin/.test(txt) && /Berlian/.test(txt), 'Skin Senjata tab rendered');
  await page.evaluate(() => window.neonHarbor.menu.closeShop());
  ok(await page.evaluate(() => !window.neonHarbor.menu.skinPreview && !document.querySelector('.skin-preview')), 'preview renderer disposed on close');
}

// ---------- 10) Pengaturan: Efek senjata
if (want('p7-10-settings')) {
  await page.evaluate(() => { const m = window.neonHarbor.menu; m.openPause(); m.tab = 'settings'; m.renderPause(); });
  await sleep(300);
  await shot(page, 'p7-10-settings-efek');
  await page.evaluate(() => document.getElementById('fx-toggle').click());
  ok(await page.evaluate(() => !window.__wm.weaponFx.high && JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => /setting/i.test(k)) || 'null'))?.fx === 'low'), 'Efek senjata Rendah saved on this device');
  await page.evaluate(() => document.getElementById('fx-toggle').click());
  await page.evaluate(() => window.neonHarbor.menu.closePause());
}

await browser.close();
jwks.close();
console.log(failures ? `\n${failures} FAILED` : '\nall p7 checks passed');
process.exit(failures ? 1 : 0);
