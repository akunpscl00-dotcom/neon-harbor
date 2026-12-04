// 1.4.0 Pilih Karakter preview (development only): picker male/female + combos, and two
// differently dressed online players seeing each other.
//   PLAYWRIGHT=/path/to/playwright-core SHOTS_OUT=dir node tools/p6shots.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const pw = await import(process.env.PLAYWRIGHT || 'playwright-core');
const chromium = pw.chromium ?? pw.default.chromium;
const chrome = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1148/chrome-linux/headless_shell`;
const outDir = process.env.SHOTS_OUT || '/tmp/nh-p6';
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) failures += 1; };

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-p6-'));
const server = spawn(process.execPath, [path.join(root, 'server/index.js')], { env: { ...process.env, PORT: '18976', DATA_DIR: dataDir, NODE_ENV: 'development', ALLOW_GUEST: '1' }, stdio: 'ignore' });
process.on('exit', () => { try { server.kill(); } catch { /* */ } });
await sleep(900);
const base = 'http://127.0.0.1:18976/';

const browser = await chromium.launch({ executablePath: chrome, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
const open = async (viewport) => {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { console.log('pageerror', e.message); failures += 1; });
  page.setDefaultTimeout(90000);
  await page.goto(base, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.neonHarbor && window.neonHarbor.menu && window.neonHarbor.online && window.neonHarbor.online.probed, null, { timeout: 600000 });
  await sleep(1200);
  return page;
};
const clean = (page) => page.evaluate(() => { const b = document.getElementById('bulletin'); if (b) b.remove(); document.querySelectorAll('.overlay').forEach((o) => o.remove()); });
const pick = async (page, label, text) => {
  const row = page.locator('#charpick .cp-row', { has: page.locator('.cp-label', { hasText: label }) });
  if (typeof text === 'number') await row.locator('button').nth(text).click();
  else await row.locator('button', { hasText: new RegExp(`^${text}$`) }).click();
  await sleep(150);
};

// ---- phone: the picker
const phone = await open({ width: 412, height: 915 });
const titles = await phone.$$eval('#title-menu button', (b) => b.map((x) => x.textContent));
ok(titles.includes('Ubah Karakter'), `title menu has Ubah Karakter: ${titles.join(' | ')}`);
await phone.evaluate(() => window.neonHarbor.menu.pickCharacter(null, { first: true }));
await phone.waitForSelector('#cp-canvas');
await pick(phone, 'Jenis kelamin', 'Laki-laki');
await pick(phone, 'Baju', 'Hoodie');
await pick(phone, 'Warna baju', 1);
await pick(phone, 'Celana', 'Panjang');
await sleep(900);
ok(await phone.locator('#charpick .panel-head').textContent() === 'Pilih Karakter', 'Pilih Karakter opens (first time, no Batal)');
ok(await phone.locator('#cp-cancel').count() === 0, 'first-time picker must be saved (no Batal)');
await phone.screenshot({ path: `${outDir}/p6-1-pilih-karakter-laki-hoodie.png` });
await pick(phone, 'Jenis kelamin', 'Perempuan');
const tops = await phone.$$eval('#charpick .cp-row', (rows) => [...rows.find((r) => r.querySelector('.cp-label').textContent === 'Baju').querySelectorAll('button')].map((b) => b.textContent));
ok(tops.join(',') === 'Tanktop,Hoodie,Kemeja', `female outfits: ${tops.join(', ')}`);
await pick(phone, 'Baju', 'Tanktop');
await pick(phone, 'Warna kulit', 4);
await pick(phone, 'Warna rambut', 2);
await pick(phone, 'Warna baju', 5);
await pick(phone, 'Celana', 'Pendek');
ok(await phone.locator('#charpick .cp-label', { hasText: 'Lengan' }).count() === 0, 'tanktop has no sleeve choice');
await sleep(900);
await phone.screenshot({ path: `${outDir}/p6-2-pilih-karakter-perempuan-tanktop.png` });
await pick(phone, 'Baju', 'Kemeja');
await pick(phone, 'Lengan', 'Pendek');
await pick(phone, 'Warna baju', 3);
await pick(phone, 'Celana', 'Panjang');
await pick(phone, 'Warna kulit', 1);
await sleep(900);
await phone.screenshot({ path: `${outDir}/p6-3-perempuan-kemeja-pendek.png` });
await pick(phone, 'Jenis kelamin', 'Laki-laki');
await pick(phone, 'Baju', 'Kaos');
await pick(phone, 'Lengan', 'Pendek');
await pick(phone, 'Celana', 'Pendek');
await pick(phone, 'Warna kulit', 5);
await pick(phone, 'Warna baju', 2);
await sleep(900);
await phone.screenshot({ path: `${outDir}/p6-4-laki-kaos-celana-pendek.png` });
await phone.locator('#cp-save').click();
await sleep(500);
ok(await phone.evaluate(() => JSON.parse(localStorage.getItem('nh-appearance')).top === 'kaos'), 'Simpan stores the look on the device (offline)');

// ---- desktop (same page, bigger window): Ubah Karakter + two differently dressed players in the city
await phone.setViewportSize({ width: 1000, height: 640 });
await sleep(800);
await phone.evaluate(() => window.neonHarbor.menu.pickCharacter(null));
await phone.waitForSelector('#cp-cancel');
await sleep(1500);
await phone.screenshot({ path: `${outDir}/p6-5-ubah-karakter-desktop.png` });
await phone.locator('#cp-cancel').click();
await phone.setViewportSize({ width: 720, height: 450 });
await phone.locator('#title-menu button', { hasText: 'Permainan Baru' }).click();
await phone.waitForFunction(() => window.neonHarbor.mode === 'play', null, { timeout: 300000 });
await sleep(1500);
await clean(phone);
const info = await phone.evaluate(() => {
  const g = window.neonHarbor;
  const me = g.player.body;
  const Human = me.constructor;
  const other = new Human(g.scene, 'player', me.x + 1.4, me.z - 0.6);
  other.setAppearance({ g: 'p', skin: 1, hair: 3, top: 'kemeja', sleeve: 'pendek', pants: 'panjang', topColor: 2, pantsColor: 0 });
  other.heading = me.heading + 0.5;
  other.sync();
  window.__other = other;
  return { mine: g.player.body.outfit && g.player.body.outfit.top, other: other.outfit.top };
});
ok(info.mine === 'kaos' && info.other === 'kemeja', `in the city: me ${info.mine}, other ${info.other}`);
await sleep(1500);
await phone.screenshot({ path: `${outDir}/p6-6-dua-pemain-beda-baju.png`, timeout: 400000 });

await browser.close();
console.log(failures ? `\n${failures} FAILED` : '\nall p6 checks passed');
process.exit(failures ? 1 : 0);
