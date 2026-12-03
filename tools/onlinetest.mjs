// Online play-test (development only): starts the server in Mode Demo, opens two headless browsers,
// goes online in both, checks they see each other, chat, top up (demo), buys with Berlian and cash,
// reloads to check the purchases persist, and opens a phone-sized touch client.
//   PLAYWRIGHT=/path/to/playwright-core node tools/onlinetest.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const pw = await import(process.env.PLAYWRIGHT || 'playwright-core');
const chromium = pw.chromium ?? pw.default.chromium;
const chrome = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1148/chrome-linux/headless_shell`;
const shots = '/tmp/nh-online';
fs.mkdirSync(shots, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-online-'));
const server = spawn(process.execPath, [path.join(root, 'server/index.js')], { env: { ...process.env, PORT: '18910', DATA_DIR: dataDir }, stdio: 'inherit' });
const base = 'http://127.0.0.1:18910/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) failures += 1; };
await sleep(800);

const browser = await chromium.launch({ executablePath: chrome, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });

// software WebGL on a small VM is slow: draw frames only when a screenshot is taken
const quiet = (page) => page.evaluate(() => { const g = window.neonHarbor; if (!g._render) { g._render = g.render; g.render = () => {}; } });
async function shot(page, file) {
  await page.evaluate(() => { const g = window.neonHarbor; g._render(); });
  await page.screenshot({ path: file });
}

async function client(name, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 800, height: 450 }, ...opts });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { console.log(`[${name}] pageerror`, e.message); failures += 1; });
  page.on('dialog', (d) => d.accept(name));
  page.setDefaultTimeout(90000);
  const t0 = Date.now();
  await page.goto(base, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.neonHarbor && window.neonHarbor.online, null, { timeout: 150000 });
  console.log(`[${name}] game booted in ${Date.now() - t0} ms`);
  await quiet(page);
  await page.evaluate(() => window.neonHarbor.online.ready);
  return { ctx, page };
}

async function goOnline(page) {
  await page.locator('#title-menu button', { hasText: 'Main Online' }).click();
  await page.waitForFunction(() => window.neonHarbor.online.connected, null, { timeout: 60000 });
}

const A = await client('Andi');
const B = await client('Budi');
await goOnline(A.page);
await goOnline(B.page);
ok(true, 'both clients online');
// stand them a few metres apart in Bayview
await A.page.evaluate(() => { const g = window.neonHarbor; g.placePlayer(g.player.x, g.player.z, 0); });
const posA = await A.page.evaluate(() => ({ x: window.neonHarbor.player.x, z: window.neonHarbor.player.z }));
await B.page.evaluate(({ x, z }) => { const g = window.neonHarbor; g.placePlayer(x + 4, z + 6, Math.PI); }, posA);
await B.page.waitForFunction(({ x, z }) => { const r = [...window.neonHarbor.online.remotes.values()][0]; return r && Math.hypot(r.body.x - x, r.body.z - z) < 1; }, posA, { timeout: 30000 }).catch(() => {});
const seen = await B.page.evaluate(() => {
  const g = window.neonHarbor;
  const r = [...g.online.remotes.values()][0];
  return r ? { n: r.name, x: r.body.x, z: r.body.z, vis: r.body.group.visible } : null;
});
ok(seen && seen.n === 'Andi' && Math.hypot(seen.x - posA.x, seen.z - posA.z) < 1 && seen.vis, `Budi sees Andi where he stands (${JSON.stringify(seen)})`);
// Andi walks: Budi's copy follows
await A.page.evaluate(() => { const g = window.neonHarbor; g.player.body.x += 3; });
await sleep(1200);
const nowA = await A.page.evaluate(() => window.neonHarbor.player.x);
const moved = await B.page.evaluate(() => [...window.neonHarbor.online.remotes.values()][0].body.x);
ok(Math.abs(nowA - posA.x) > 1 && Math.abs(moved - nowA) < 0.6, `remote copy follows Andi's move (${posA.x} -> ${nowA}, Budi sees ${moved})`);
await shot(B.page, `${shots}/1-budi-sees-andi.png`);
// chat
await A.page.keyboard.press('KeyT');
await A.page.fill('#chat-input', 'halo Budi');
await A.page.press('#chat-input', 'Enter');
await sleep(500);
const chat = await B.page.locator('#chat-log').innerText();
ok(chat.includes('Andi: halo Budi'), 'chat reaches Budi');
ok(await A.page.evaluate(() => window.neonHarbor.mode === 'play'), 'Andi back in play after chatting');
await shot(B.page, `${shots}/2-chat.png`);

// top up (demo) through the UI
const P = A.page;
await P.keyboard.press('KeyB');
await P.locator('#shop-body .shop-tabs button', { hasText: 'Top Up' }).click();
await P.locator('#shop-body button', { hasText: 'Rp10.000' }).click();
await P.locator('#shop-body button', { hasText: 'Bayar' }).click();
await P.waitForFunction(() => window.neonHarbor.online.berlian === 100);
ok(true, 'demo top up: +100 Berlian');
await shot(P, `${shots}/3-topup-done.png`);
// premium item: armor for 20 Berlian
await P.locator('#shop-body .shop-tabs button', { hasText: 'Premium' }).click();
await shot(P, `${shots}/4-premium.png`);
await P.evaluate(() => { window.neonHarbor.player.armor = 0; });
await P.locator('#shop-body .row', { hasText: 'Rompi Anti Peluru' }).locator('button').click();
await P.waitForFunction(() => window.neonHarbor.online.berlian === 80);
ok(await P.evaluate(() => window.neonHarbor.player.armor === 100), 'Rompi bought with 20 Berlian, armor full');
// house with cash
await P.evaluate(() => { window.neonHarbor.money = 6000; });
await P.locator('#shop-body .shop-tabs button', { hasText: 'Rumah' }).click();
await P.locator('#shop-body .row', { hasText: 'Kontrakan Gang Pelabuhan' }).locator('button', { hasText: '$5,000' }).click();
await P.waitForFunction(() => window.neonHarbor.houses.has('kontrakan'));
ok(await P.evaluate(() => window.neonHarbor.money === 1000), 'Kontrakan bought for $5,000');
await shot(P, `${shots}/5-house.png`);
await P.keyboard.press('Escape');
// walk to the house marker and press E
const house = await P.evaluate(() => { const g = window.neonHarbor; const h = g.places.houses.find((x) => x.id === 'kontrakan'); g.placePlayer(h.x, h.z, 0); return h.name; });
await sleep(300);
const prompt = await P.locator('#hud-prompt').innerText();
ok(prompt.includes(house), `prompt at the house door: "${prompt}"`);
// death -> wake up at the house
await P.evaluate(() => { const g = window.neonHarbor; g.placePlayer(g.places.houses[3].x, g.places.houses[3].z, 0); g.onDeath(); });
await sleep(1000);
console.log('  after death:', await P.evaluate(() => ({ mode: window.neonHarbor.mode, t: window.neonHarbor.deadTimer, time: window.neonHarbor.time })));
await P.waitForFunction(() => window.neonHarbor.mode === 'play', null, { timeout: 60000 });
const wake = await P.evaluate(() => { const g = window.neonHarbor; const h = g.places.houses.find((x) => x.id === 'kontrakan'); return Math.hypot(g.player.x - h.x, g.player.z - h.z); });
ok(wake < 2, 'after flatlining Andi wakes up at his own house');

// reload: Berlian + house come back from the server
await P.reload({ waitUntil: 'commit' });
await P.waitForFunction(() => window.neonHarbor && window.neonHarbor.online, null, { timeout: 150000 });
await quiet(P);
await P.evaluate(() => window.neonHarbor.online.ready);
await goOnline(P);
const after = await P.evaluate(() => ({ b: window.neonHarbor.online.berlian, h: [...window.neonHarbor.houses], name: window.neonHarbor.online.profile.name }));
ok(after.b === 80 && after.h.includes('kontrakan') && after.name === 'Andi', `after reload: ${JSON.stringify(after)}`);

// phone (touch) client: controls + online buttons
const phone = await client('Citra', { viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
await phone.page.locator('#title-menu button', { hasText: 'Main Online' }).tap();
await phone.page.waitForFunction(() => window.neonHarbor.online.connected, null, { timeout: 60000 });
await sleep(800);
const touchUi = await phone.page.evaluate(() => ({
  touch: document.documentElement.classList.contains('touch'),
  buttons: document.querySelectorAll('.tbtn:not(.hidden)').length,
  online: !document.getElementById('online-ui').classList.contains('hidden'),
  others: window.neonHarbor.online.remotes.size,
}));
ok(touchUi.touch && touchUi.buttons >= 5 && touchUi.online && touchUi.others === 2, `phone: touch controls + online bar, sees 2 others (${JSON.stringify(touchUi)})`);
await shot(phone.page, `${shots}/6-phone.png`);
await phone.page.locator('#ui-toko').tap();
await sleep(300);
ok(await phone.page.evaluate(() => window.neonHarbor.mode === 'shop'), 'phone: tapping Toko opens the shop');
await shot(phone.page, `${shots}/7-phone-shop.png`);
await phone.page.locator('#shop-body button', { hasText: 'Keluar' }).tap();
ok(await phone.page.evaluate(() => window.neonHarbor.mode === 'play'), 'phone: shop closes back to play');

await browser.close();
server.kill();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASS');
server.kill();
process.exit(failures ? 1 : 0);
