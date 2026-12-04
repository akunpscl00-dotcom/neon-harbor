// Bahasa preview (development only): story / NPC dialogue in Indonesian + the language toggle.
//   PLAYWRIGHT=/path/to/playwright-core SHOTS_OUT=dir node tools/p3shots.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const pw = await import(process.env.PLAYWRIGHT || 'playwright-core');
const chromium = pw.chromium ?? pw.default.chromium;
const chrome = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1148/chrome-linux/headless_shell`;
const outDir = process.env.SHOTS_OUT || '/tmp/nh-p3';
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) failures += 1; };

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-p3-'));
const server = spawn(process.execPath, [path.join(root, 'server/index.js')], { env: { ...process.env, PORT: '18960', DATA_DIR: dataDir, NODE_ENV: 'development' }, stdio: 'ignore' });
process.on('exit', () => { try { server.kill(); } catch { /* */ } });
await sleep(900);
const base = 'http://127.0.0.1:18960/';

const browser = await chromium.launch({ executablePath: chrome, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
const ctx = await browser.newContext({ viewport: { width: 1000, height: 640 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => { console.log('pageerror', e.message); failures += 1; });
page.setDefaultTimeout(90000);
await page.goto(base, { waitUntil: 'commit' });
await page.waitForFunction(() => window.neonHarbor && window.neonHarbor.menu, null, { timeout: 150000 });
await sleep(1500);
const shot = async (name) => { await page.screenshot({ path: `${outDir}/${name}.png` }); console.log(`shot ${name}`); };

const titles = await page.$$eval('#title-menu button', (b) => b.map((x) => x.textContent));
ok(titles.includes('Permainan Baru') && titles.some((x) => x.startsWith('Bahasa: Indonesia')), `title menu Indonesian by default: ${titles.join(' | ')}`);
await shot('p3-lang-1-title-default-indonesia');

await page.locator('#title-menu button', { hasText: 'Permainan Baru' }).click();
await page.waitForFunction(() => window.neonHarbor.mode === 'play', null, { timeout: 60000 });
// New Game starts mission 1: wait for Nico's first line
await page.waitForFunction(() => document.getElementById('hud-subtitle').textContent.includes('Tiga tahun'), null, { timeout: 30000 });
ok(true, `Nico speaks Indonesian: ${await page.textContent('#hud-subtitle')}`);
await shot('p3-dialog-1-nico-indonesia');
await page.evaluate(() => { window.neonHarbor.missions.talkTime = 0; });
await page.waitForFunction(() => document.getElementById('hud-subtitle').textContent.includes('Tante Ines'), null, { timeout: 60000 });
await shot('p3-dialog-2-nico-tante-ines');
await page.waitForFunction(() => { window.neonHarbor.missions.talkTime = 0; return document.getElementById('hud-mission-text').textContent.includes('tekan F'); }, null, { timeout: 60000, polling: 500 });
ok(true, `objective Indonesian: ${await page.textContent('#hud-mission-text')}`);
await shot('p3-dialog-3-objective');

// Settings tab with the language toggle
await page.evaluate(() => { const g = window.neonHarbor; g.menu.openPause(); g.menu.tab = 'settings'; g.menu.renderPause(); });
await sleep(300);
ok(await page.locator('#lang-toggle').textContent() === 'Indonesia', 'settings shows Bahasa: Indonesia');
await shot('p3-lang-2-settings-toggle');
await page.evaluate(() => document.getElementById('lang-toggle').click());
await sleep(300);
const tabs = await page.$$eval('#pause-tabs button', (b) => b.map((x) => x.textContent));
ok(tabs.includes('Settings') && await page.locator('#lang-toggle').textContent() === 'English', `switch to English works: ${tabs.join(' | ')}`);
await shot('p3-lang-3-settings-english');
const saved = await page.evaluate(() => localStorage.getItem('nh_lang'));
ok(saved === 'en', 'choice saved on this device');
await page.evaluate(() => document.getElementById('lang-toggle').click());
await page.evaluate(() => window.neonHarbor.menu.closePause());

await browser.close();
console.log(failures ? `\n${failures} FAILED` : '\nall p3 checks passed');
process.exit(failures ? 1 : 0);
