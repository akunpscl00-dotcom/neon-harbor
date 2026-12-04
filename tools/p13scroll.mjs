// v1.4.2 title-menu scroll check + p13 screenshots (phone landscape 860x400 and 740x360, touch).
//   PLAYWRIGHT=/path/to/playwright-core/index.js SHOTS_OUT=dir node tools/p13scroll.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const pw = await import(process.env.PLAYWRIGHT || 'playwright-core');
const chromium = pw.chromium ?? pw.default.chromium;
const chrome = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1148/chrome-linux/headless_shell`;
const outDir = process.env.SHOTS_OUT || '/tmp/nh-p13';
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) failures += 1; };

const PORT = 18973;
const base = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-p13-'));
const server = spawn(process.execPath, [path.join(root, 'server/index.js')], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, NODE_ENV: 'development' }, stdio: 'ignore' });
const stop = () => { try { server.kill(); } catch { /* */ } };
process.on('exit', stop);
await sleep(900);

const browser = await chromium.launch({ executablePath: chrome, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  for (const [w, h, shots] of [[860, 400, true], [740, 360, false], [1280, 720, false]]) {
    const touch = w < 1000;
    const tag = `${w}x${h}`;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { failures += 1; console.log('pageerror', e.message); });
    await page.goto(`${base}/?server=${base}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.neonHarbor && window.neonHarbor.menu, null, { timeout: 20000 });
    await sleep(1500);
    await page.evaluate(() => { window.neonHarbor.render = () => {}; for (const id of ['bulletin', 'charpick', 'guide']) { const e = document.getElementById(id); if (e) e.remove(); } window.neonHarbor.menu.fitTitleMenu(); });
    await sleep(200);
    const info = () => page.evaluate(() => {
      const m = document.getElementById('title-menu');
      const bs = [...m.querySelectorAll('button')];
      const last = bs[bs.length - 1].getBoundingClientRect();
      const mr = m.getBoundingClientRect();
      const visible = (r) => r.top >= mr.top - 1 && r.bottom <= mr.bottom + 1 && r.bottom <= innerHeight;
      return { sh: m.scrollHeight, ch: m.clientHeight, st: m.scrollTop, more: m.classList.contains('more-below'), lastVis: visible(last), lastText: bs[bs.length - 1].textContent, menuBottom: mr.bottom, menuTop: mr.top, vh: innerHeight, n: bs.length };
    });
    const a = await info();
    if (!touch) {
      ok(a.menuBottom <= a.vh, `${tag}: desktop menu fits (bottom ${Math.round(a.menuBottom)} <= ${a.vh}) scrollable=${a.sh > a.ch}`);
      await ctx.close();
      continue;
    }
    ok(a.sh > a.ch && a.menuBottom <= a.vh && a.menuTop >= 0, `${tag}: menu capped to screen (${a.ch}px of ${a.sh}px, top ${Math.round(a.menuTop)}, bottom ${Math.round(a.menuBottom)})`);
    ok(a.more && !a.lastVis, `${tag}: bottom hint shown, "${a.lastText}" hidden before scrolling`);
    if (shots) await page.screenshot({ path: path.join(outDir, 'p13-menu-scroll-atas-hp.png') });

    // touch swipe up on the menu (raw CDP touch events, finger moving up)
    const cdp = await ctx.newCDPSession(page);
    const box = await page.evaluate(() => { const r = document.getElementById('title-menu').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.9 }; });
    for (let pass = 0; pass < 3; pass += 1) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x, y: box.y }] });
      for (let i = 1; i <= 15; i += 1) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x, y: box.y - i * 9 }] }); await sleep(16); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(250);
    }
    await sleep(600);
    const b = await info();
    ok(b.st > 0 && b.lastVis, `${tag}: touch swipe scrolls menu (scrollTop ${Math.round(b.st)}), last item "${b.lastText}" visible`);
    ok(!b.more, `${tag}: bottom hint hidden at the end`);
    if (shots) await page.screenshot({ path: path.join(outDir, 'p13-menu-scroll-bawah-hp.png') });

    // mouse wheel back up
    await page.mouse.move(box.x, box.y);
    await page.mouse.wheel(0, -2000);
    await sleep(500);
    const c = await info();
    ok(c.st < 2, `${tag}: mouse wheel scrolls back to top (scrollTop ${Math.round(c.st)})`);

    // keyboard: ArrowUp from the first item wraps to the last -> scrolled into view
    await page.evaluate(() => { const m = window.neonHarbor.menu; m.titleIndex = 1; m.markTitle(); m.titleKey('ArrowUp'); m.titleKey('ArrowUp'); });
    await sleep(200);
    const d = await info();
    const selVis = await page.evaluate(() => { const m = document.getElementById('title-menu'); const s = m.querySelector('button.sel'); const r = s.getBoundingClientRect(); const mr = m.getBoundingClientRect(); return r.top >= mr.top - 1 && r.bottom <= mr.bottom + 1; });
    ok(selVis && d.st > 0, `${tag}: keyboard selection wraps to the last item and scrolls it into view`);
    await ctx.close();
  }
} finally {
  await browser.close();
  stop();
}
console.log(failures ? `FAILURES: ${failures}` : 'ALL PASS');
process.exit(failures ? 1 : 0);
