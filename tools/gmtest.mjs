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
const jwks = http.createServer((q, r) => r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ keys: [jwk] }))).listen(18931);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function cred(sub, name, email = `${name.toLowerCase()}@example.com`) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' });
  const b = b64({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub, given_name: name, email, email_verified: true, iat: now, exp: now + 3600 });
  return `${h}.${b}.${crypto.sign('RSA-SHA256', Buffer.from(`${h}.${b}`), key.privateKey).toString('base64url')}`;
}

// not production: Mode Demo stays on so the bots can earn spender titles for the screenshot
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-gm-'));
const server = spawn(process.execPath, [path.join(root, 'server/index.js')], {
  env: { ...process.env, PORT: '18930', DATA_DIR: dataDir, NODE_ENV: 'development', GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_JWKS_URL: 'http://127.0.0.1:18931/', GM_EMAILS: GM_EMAIL.toUpperCase() },
  stdio: 'inherit',
});
const base = 'http://127.0.0.1:18930/';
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
  await page.waitForFunction(() => window.neonHarbor.online.connected, null, { timeout: 60000 });
  return { ctx, page };
}

const GM = await client('Bos', cred('900', 'Bos', GM_EMAIL));
const B = await client('Budi', cred('901', 'Budi'));
const gmState = await GM.page.evaluate(() => {
  const g = window.neonHarbor; const p = g.player; const on = g.online;
  return { gm: on.gm, title: on.title, owned: [...p.owned].sort(), ammo: Object.fromEntries(Object.entries(p.ammo).map(([k, v]) => [k, Number.isFinite(v) ? v : 'inf'])), houses: [...g.houses].length };
});
ok(gmState.gm === true && gmState.title === 'gm', `GM client: server says gm, title GM (${gmState.title})`);
ok(['fists', 'knife', 'pistol', 'uzi', 'ak47', 'shotgun', 'sniper', 'grenade', 'bazooka'].every((w) => gmState.owned.includes(w)) && ['pistol', 'uzi', 'shotgun', 'bazooka'].every((w) => gmState.ammo[w] === 'inf'), `GM has every weapon with unlimited ammo (${JSON.stringify(gmState.ammo)})`);
ok(gmState.houses === 4, 'GM owns every house');
const god = await GM.page.evaluate(() => {
  const g = window.neonHarbor; const p = g.player;
  p.takeDamage(500); p.takeDamage(500);
  const mag0 = p.mag; p.selectWeapon('uzi');
  const before = p.ammo.uzi;
  return { health: p.health, alive: p.body.alive, mode: g.mode, mag0, ammoAfter: Number.isFinite(p.ammo.uzi) ? p.ammo.uzi : 'inf', before: Number.isFinite(before) ? before : 'inf' };
});
ok(god.health === 100 && god.alive && god.mode === 'play', `GM god mode: 1000 damage, still 100 health and alive (${JSON.stringify(god)})`);
await GM.page.evaluate(() => { window.neonHarbor.onBusted(); });
ok(await GM.page.evaluate(() => window.neonHarbor.mode === 'play'), 'GM can\'t be arrested (stays in play)');
await GM.page.evaluate(() => window.neonHarbor.hud.update && 0);
const budiState = await B.page.evaluate(() => {
  const g = window.neonHarbor; const p = g.player;
  p.takeDamage(30);
  return { gm: g.online.gm, health: p.health, smg: p.owned.has('uzi') };
});
ok(budiState.gm === false && budiState.health === 70 && !budiState.smg, `normal player: no GM, takes damage, no free weapons (${JSON.stringify(budiState)})`);

// spender bots (Google accounts via the API) with Pro, Legend and Mythic
const { default: WebSocket } = await import(path.join(root, 'node_modules/ws/wrapper.mjs'));
const api = async (method, url, body, tok) => (await fetch(base + url.slice(1), { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();
await B.page.evaluate(() => { const g = window.neonHarbor; g.placePlayer(g.player.x, g.player.z, 0); });
await sleep(500);
const bp = await B.page.evaluate(() => { const g = window.neonHarbor; return { x: g.player.x, z: g.player.z, cam: g.camera.position.toArray() }; });
const fx = bp.x + (bp.x - bp.cam[0]); const fz = bp.z + (bp.z - bp.cam[2]);
const len = Math.hypot(fx - bp.x, fz - bp.z) || 1;
const dx = (fx - bp.x) / len; const dz = (fz - bp.z) / len;
const bots = [];
for (const [name, n, side] of [['Kirana', 3, -2.4], ['Prabu', 8, 3.8], ['Sultan', 10, 6.0]]) {
  const l = await api('POST', '/api/login/google', { credential: cred(`b-${name}`, name) });
  for (let i = 0; i < n; i += 1) { const o = await api('POST', '/api/topup', { packageId: 'b1200' }, l.token); await api('POST', '/api/topup/demo-confirm', { orderId: o.orderId }, l.token); }
  const ws = new WebSocket(`${base.replace('http', 'ws')}ws`);
  await new Promise((r) => ws.on('open', r));
  ws.send(JSON.stringify({ t: 'hello', token: l.token }));
  bots.push({ ws, side });
}
const tick = setInterval(() => { for (const b of bots) b.ws.send(JSON.stringify({ t: 's', x: bp.x + dx * 3.6 - dz * b.side, z: bp.z + dz * 3.6 + dx * b.side, y: 0, h: Math.atan2(-dx, -dz), sp: 0, w: 'fists' })); }, 100);
// GM stands in the middle, in front of Budi
await GM.page.evaluate(({ x, z }) => { const g = window.neonHarbor; g.placePlayer(x, z, 0); }, { x: bp.x + dx * 3.6 - dz * 1.5, z: bp.z + dz * 3.6 + dx * 1.5 });
await B.page.waitForFunction(() => [...window.neonHarbor.online.remotes.values()].filter((r) => r.title).length >= 4, null, { timeout: 30000 });
const titles = await B.page.evaluate(() => [...window.neonHarbor.online.remotes.values()].map((r) => `${r.name}:${r.title}`).sort());
ok(['Bos:gm', 'Kirana:pro', 'Prabu:legend', 'Sultan:mythic'].every((x) => titles.includes(x)), `Budi sees GM next to the spender titles (${titles.join(', ')})`);
const tag = await B.page.evaluate(() => {
  const r = [...window.neonHarbor.online.remotes.values()].find((x) => x.name === 'Bos');
  const d = r.tag.userData.canvas.getContext('2d').getImageData(0, 8, 256, 36).data;
  let darkRed = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] > 110 && d[i] < 170 && d[i + 1] < 30 && d[i + 2] < 30 && d[i + 3] > 200) darkRed += 1;
  return { title: r.title, darkRed };
});
ok(tag.title === 'gm' && tag.darkRed > 200, `Budi sees the dark-red GM tag over Bos (${JSON.stringify(tag)})`);
await GM.page.keyboard.press('KeyT');
await GM.page.fill('#chat-input', 'halo, aku pembuat game ini');
await GM.page.press('#chat-input', 'Enter');
await sleep(600);
const line = await B.page.evaluate(() => {
  const el = [...document.querySelectorAll('#chat-log div')].find((d) => d.textContent.includes('pembuat game ini'));
  return el ? { badge: el.querySelector('.gelar') && el.querySelector('.gelar').textContent, gmName: !!el.querySelector('b.gm-name') } : null;
});
ok(line && line.badge === 'GM' && line.gmName, `GM chat line: GM badge + dark-red name (${JSON.stringify(line)})`);
const joinMsg = await B.page.locator('#chat-log').innerText();
ok(/Prabu Memasuki Kota/.test(joinMsg), 'room messages still work');
await sleep(1200);
await B.page.evaluate(() => { const o = window.neonHarbor.online; o.updateSelfTag = () => { if (o.selfTag) o.selfTag.visible = false; }; for (let i = 0; i < 4; i += 1) o.update(0.1); });
await B.page.addStyleTag({ content: '#hud-big,#hud-subtitle,#hud-district,#hud-prompt,#hud-objective{display:none!important}' });
await shot(B.page, `${outDir}/11-gm.png`);
// GM title line on the title screen
await GM.page.evaluate(() => window.neonHarbor.quitToTitle());
await sleep(300);
ok((await GM.page.locator('#title-account .gelar').innerText()) === 'GM', 'title screen: "Akun: Bos [GM]"');
clearInterval(tick);
for (const b of bots) b.ws.close();

await browser.close();
server.kill();
jwks.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASS');
process.exit(failures ? 1 : 0);
