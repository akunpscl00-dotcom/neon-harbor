// v1.4.2 "Instal Game" check + p12 screenshots (phone = landscape 860x400; portrait shows the rotate hint).
//   PLAYWRIGHT=/path/to/playwright-core/index.js SHOTS_OUT=dir node tools/p12install.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const pw = await import(process.env.PLAYWRIGHT || 'playwright-core');
const chromium = pw.chromium ?? pw.default.chromium;
const chrome = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1148/chrome-linux/headless_shell`;
const outDir = process.env.SHOTS_OUT || '/tmp/nh-p12';
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) failures += 1; };

const PORT = 18972;
const base = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-p12-'));
const server = spawn(process.execPath, [path.join(root, 'server/index.js')], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, NODE_ENV: 'development' }, stdio: 'ignore' });
const stop = () => { try { server.kill(); } catch { /* */ } };
process.on('exit', stop);
await sleep(900);

// Server side: manifest + icons + sw served from root with the right types
const man = await fetch(`${base}/manifest.webmanifest`);
ok(man.ok && /application\/manifest\+json/.test(man.headers.get('content-type') || ''), `manifest served as ${man.headers.get('content-type')}`);
const mj = await man.json();
ok(mj.start_url && mj.scope && ['fullscreen', 'standalone', 'minimal-ui'].includes(mj.display), `manifest start_url=${mj.start_url} scope=${mj.scope} display=${mj.display}`);
for (const ic of mj.icons) {
  const r = await fetch(new URL(ic.src, `${base}/`));
  const buf = Buffer.from(await r.arrayBuffer());
  const w = buf.readUInt32BE(16); const h = buf.readUInt32BE(20);
  ok(r.ok && /image\/png/.test(r.headers.get('content-type') || '') && `${w}x${h}` === ic.sizes, `icon ${ic.src} (${ic.purpose}) is ${w}x${h} png`);
}
const sw = await fetch(`${base}/sw.js`);
const swText = await sw.text();
ok(sw.ok && /javascript/.test(sw.headers.get('content-type') || '') && /addEventListener\('fetch'/.test(swText), 'sw.js served as JS with a fetch handler');

const browser = await chromium.launch({ executablePath: chrome, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  for (const [tag, w, h] of [['hp', 860, 400], ['desktop', 1280, 720]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: tag === 'hp', isMobile: tag === 'hp' });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => { errs.push(e.message); console.log('pageerror', e.message); });
    await page.goto(`${base}/?server=${base}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.neonHarbor && window.neonHarbor.menu, null, { timeout: 20000 });
    await sleep(1500);
    await page.evaluate(() => { window.neonHarbor.render = () => {}; });
    await page.evaluate(() => { for (const id of ['bulletin', 'charpick', 'guide']) { const e = document.getElementById(id); if (e) e.remove(); } });

    if (tag === 'desktop') {
      // Chrome's own installability verdict for the page (manifest + icons + service worker)
      const cdp = await ctx.newCDPSession(page);
      await page.evaluate(() => navigator.serviceWorker && navigator.serviceWorker.ready);
      const am = await cdp.send('Page.getAppManifest');
      ok(!am.errors || am.errors.length === 0, `Chrome parsed manifest without errors (${(am.errors || []).map((e) => e.message).join('; ') || 'none'})`);
      const inst = await cdp.send('Page.getInstallabilityErrors');
      ok(inst.installabilityErrors.length === 0, `Chrome installability errors: ${inst.installabilityErrors.map((e) => e.errorId).join(', ') || 'none'}`);
    }

    const pill = await page.evaluate(() => { const b = document.getElementById('title-install'); if (!b) return null; const r = b.getBoundingClientRect(); return { t: b.textContent, l: r.left, r: r.right, top: r.top, b: r.bottom }; });
    ok(pill && /Instal Game/.test(pill.t) && pill.l >= 0 && pill.r <= w, `${tag}: "Instal Game" pill visible on title (${pill && Math.round(pill.l)}..${pill && Math.round(pill.r)})`);
    const lang = await page.evaluate(() => { const r = document.getElementById('title-lang').getBoundingClientRect(); return { l: r.left, top: r.top, b: r.bottom }; });
    ok(pill && (pill.r <= lang.l || pill.top >= lang.b), `${tag}: pill does not overlap the language pill`);
    ok(await page.evaluate(() => [...document.querySelectorAll('#title-menu button')].some((b) => b.textContent === 'Instal Game')), `${tag}: "Instal Game" in title menu`);
    await page.screenshot({ path: path.join(outDir, `p12-instal-menu-${tag}.png`) });

    // No browser prompt (iPhone / in-app / already dismissed) -> help popup
    await page.click('#title-install');
    await sleep(300);
    const help = await page.evaluate(() => { const e = document.getElementById('install-help'); return e && e.textContent; });
    ok(help && /Tambahkan ke layar utama/.test(help) && /Tambah ke Layar Utama/.test(help) && /Buka di Chrome/.test(help), `${tag}: help popup opens with Android, iPhone and in-app steps`);
    await page.screenshot({ path: path.join(outDir, tag === 'hp' ? 'p12-instal-hp.png' : `p12-instal-${tag}.png`) });
    await page.click('#install-help-close');

    // With a (fake) native prompt: tap -> prompt() called; accepted -> button hidden
    await page.evaluate(() => {
      const e = new Event('beforeinstallprompt', { cancelable: true });
      e.prompt = () => { window.__promptCalled = true; };
      e.userChoice = Promise.resolve({ outcome: 'accepted' });
      window.dispatchEvent(e);
    });
    await sleep(200);
    await page.click('#title-install');
    await sleep(400);
    ok(await page.evaluate(() => window.__promptCalled === true && !document.getElementById('install-help')), `${tag}: native install prompt used when Chrome offers one`);
    ok(await page.evaluate(() => !document.getElementById('title-install') && ![...document.querySelectorAll('#title-menu button')].some((b) => b.textContent === 'Instal Game')), `${tag}: button hidden after install accepted`);
    // appinstalled -> toast
    await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
    await sleep(200);
    ok(await page.evaluate(() => /sudah terpasang di layar utama/.test(document.querySelector('.install-toast')?.textContent || '')), `${tag}: "sudah terpasang" toast on appinstalled`);

    // English
    await page.evaluate(() => { window.__nhInstall.installed = false; });
    await page.click('#title-lang button[data-l="en"]');
    await sleep(300);
    ok(await page.evaluate(() => /Install Game/.test(document.getElementById('title-install')?.textContent || '')), `${tag}: English label "Install Game"`);
    await page.click('#title-lang button[data-l="id"]');
    ok(errs.length === 0, `${tag}: no page errors`);
    await ctx.close();
  }
  // Running as installed app (iPhone standalone flag) -> no button at all
  const ctx = await browser.newContext({ viewport: { width: 412, height: 860 } });
  await ctx.addInitScript(() => { Object.defineProperty(navigator, 'standalone', { get: () => true }); });
  const page = await ctx.newPage();
  await page.goto(`${base}/?server=${base}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.neonHarbor && window.neonHarbor.menu, null, { timeout: 20000 });
  await sleep(1200);
  ok(await page.evaluate(() => !document.getElementById('title-install') && ![...document.querySelectorAll('#title-menu button')].some((b) => /Instal/.test(b.textContent))), 'installed app: no Instal Game button');
  await ctx.close();
} finally { await browser.close(); stop(); }
console.log(failures ? `${failures} FAILED` : 'ALL PASS');
process.exit(failures ? 1 : 0);
