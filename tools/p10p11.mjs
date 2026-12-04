// v1.4.2 screenshots: p10 "masuk kota" banners (LEGEND / MYTHIC / Co-GM / GM) and p11 Pilih Server.
//   PLAYWRIGHT=/path/to/playwright-core/index.js SHOTS_OUT=dir node tools/p10p11.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const pw = await import(process.env.PLAYWRIGHT || 'playwright-core');
const chromium = pw.chromium ?? pw.default.chromium;
const chrome = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1148/chrome-linux/headless_shell`;
const outDir = process.env.SHOTS_OUT || '/tmp/nh-p10';
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) failures += 1; };

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-p10-'));
const server = spawn(process.execPath, [path.join(root, 'server/index.js')], { env: { ...process.env, PORT: '18960', DATA_DIR: dataDir, NODE_ENV: 'development' }, stdio: 'ignore' });
const stop = () => { try { server.kill(); } catch { /* */ } };
process.on('exit', stop);
await sleep(900);
const browser = await chromium.launch({ executablePath: chrome, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  for (const [tag, w, h] of [['hp', 412, 860], ['desktop', 1280, 720]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log('pageerror', e.message));
    await page.goto('http://127.0.0.1:18960/?server=http://127.0.0.1:18960', { waitUntil: 'load' });
    await page.waitForFunction(() => window.neonHarbor && window.neonHarbor.menu, null, { timeout: 20000 });
    await sleep(1200);
    await page.evaluate(() => { const g = window.neonHarbor; g.render = () => {}; });
    await page.evaluate(() => { for (const id of ['bulletin', 'charpick', 'guide']) { const e = document.getElementById(id); if (e) e.remove(); } });
    // p10: each tier alone, then all four together for comparison
    const tiers = [['plain', 'Ratih', 'Ratih Memasuki Kota'], ['legend', 'Rani', 'LEGEND Rani Memasuki Kota'], ['mythic', 'Dimas', 'MYTHIC Dimas Memasuki Kota'], ['cogm', 'Rudi', 'Co-GM1 Rudi Memasuki Kota'], ['gm', 'NEWONE', 'GM NEWONE Memasuki Kota']];
    for (const [tier, n, text] of tiers) {
      await page.evaluate(async ([ent, n, text]) => { document.getElementById('entrance-layer')?.remove(); const m = await import('./src/entrance.js'); m.showEntranceBanner({ ent, n, text, hold: true }); }, [tier, n, text]);
      await sleep(900);
      const file = path.join(outDir, `p10-masuk-${tier}-${tag}.png`);
      await page.screenshot({ path: file });
      ok(await page.evaluate((t) => !!document.querySelector(`.entrance-${t}`), tier), `${tag}: ${tier} banner drawn`);
    }
    await page.evaluate(async (list) => { document.getElementById('entrance-layer')?.remove(); const m = await import('./src/entrance.js'); for (const [ent, n, text] of list) m.showEntranceBanner({ ent, n, text, hold: true }); }, tiers);
    await sleep(900);
    await page.screenshot({ path: path.join(outDir, `p10-masuk-perbandingan-${tag}.png`) });
    const kick = await page.evaluate(() => [document.querySelector('.entrance-cogm small')?.textContent, document.querySelector('.entrance-gm small')?.textContent, document.querySelector('.entrance-gm .ent-text')?.textContent]);
    ok(kick[0] === 'WAKIL GM 1' && kick[1] === 'GAME MASTER' && /GM NEWONE Memasuki Kota$/.test(kick[2] || '') && !/pembuat/.test(kick[2] || ''), `${tag}: kickers WAKIL GM 1 / GAME MASTER, GM text "GM NEWONE Memasuki Kota"`);
    ok(await page.evaluate(() => { const e = document.querySelector('.entrance-plain'); return !!e && e.textContent === 'Ratih Memasuki Kota' && !e.querySelector('b,small,svg'); }), `${tag}: plain toast shows only "Ratih Memasuki Kota"`);
    await page.evaluate(async () => { const m = await import('./src/entrance.js'); for (const n of ['A1', 'A2', 'A3', 'A4', 'A5']) m.showEntranceBanner({ ent: 'plain', n, text: `${n} Memasuki Kota`, hold: true }); });
    ok(await page.evaluate(() => document.querySelectorAll('.entrance-plain').length <= 3), `${tag}: max 3 plain toasts visible at once`);
    await page.evaluate(() => document.querySelectorAll('.entrance-plain').forEach((e, i, a) => { if (i < a.length - 1) e.remove(); }));
    await page.evaluate(() => { const e = document.querySelector('.entrance-plain'); if (e) e.textContent = 'Ratih Memasuki Kota'; });
    ok(await page.evaluate(async () => { const m = await import('./src/entrance.js'); const i = await import('./src/i18n.js'); const was = i.getLang(); if (was !== 'en') i.toggleLang(); const en = m.entranceText('GM NEWONE Memasuki Kota'); if (was !== 'en') i.toggleLang(); return en === 'GM NEWONE Joined In Game' && m.entranceText('Ratih Memasuki Kota') === 'Ratih Memasuki Kota'; }), `${tag}: ID "Memasuki Kota", EN "Joined In Game"`);
    const fits = await page.evaluate(() => [...document.querySelectorAll('.entrance')].every((e) => e.getBoundingClientRect().right <= window.innerWidth + 1));
    ok(fits, `${tag}: banners fit the screen width`);
    await page.evaluate(() => document.getElementById('entrance-layer')?.remove());
    // p11: Pilih Server with mixed fake counts (4, 15, 23, 25 ...)
    const counts = [4, 15, 23, 25, 0, 9, 11, 19, 20, 2];
    await page.evaluate(async (counts) => {
      const rooms = { region: 'Asia (Singapura)', max: 25, channels: counts.map((n, i) => ({ id: `1-${i + 1}`, name: `Server 1-${i + 1}`, players: n, status: n >= 25 ? 'penuh' : n >= 11 ? 'ramai' : 'sepi' })) };
      await window.neonHarbor.menu.showServerPicker({ rooms, ping: 46 });
    }, counts);
    await sleep(500);
    await page.screenshot({ path: path.join(outDir, `p11-pilih-server-${tag}.png`) });
    const info = await page.evaluate(() => [...document.querySelectorAll('.server-row')].map((b) => ({ t: b.textContent, d: b.disabled, bar: (b.querySelector('.sv-bar i') || {}).className || '' })));
    ok(info.length === 11 && /Otomatis/.test(info[0].t), `${tag}: Otomatis + 10 servers listed`);
    ok(info[4].d && /Penuh/.test(info[4].t) && info[4].bar === 'bar-red', `${tag}: Server 1-4 (25/25) Penuh, red bar, disabled`);
    ok(info[1].bar === 'bar-green' && info[2].bar === 'bar-yellow' && info[3].bar === 'bar-red' && info[9].bar === 'bar-red' && info[8].bar === 'bar-yellow', `${tag}: bar colours 0-10 hijau / 11-19 kuning / 20-25 merah`);
    ok(info.every((x) => /46 ms/.test(x.t)), `${tag}: ping shown next to each row`);
    await ctx.close();
  }
} finally { await browser.close(); stop(); }
console.log(failures ? `${failures} FAILED` : 'ALL PASS');
process.exit(failures ? 1 : 0);
