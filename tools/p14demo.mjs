// v1.4.2 Akun Demo offline check + p14 screenshots (phone 860x400, touch).
//   PLAYWRIGHT=/path/to/playwright-core/index.js SHOTS_OUT=dir node tools/p14demo.mjs
// Runs twice: (1) pure offline (static files, no API at all), (2) local server running but not logged in.
// Both with a saved Pilih Server choice ('nh-server' = '1-2') because that key once broke online.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const pw = await import(process.env.PLAYWRIGHT || 'playwright-core');
const chromium = pw.chromium ?? pw.default.chromium;
const chrome = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1148/chrome-linux/headless_shell`;
const outDir = process.env.SHOTS_OUT || '/tmp/nh-p14';
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) failures += 1; };

const procs = [];
process.on('exit', () => { for (const p of procs) { try { p.kill(); } catch { /* */ } } });
// (1) static only: python http.server on game/ -> /api/health is a 404, game stays offline
const STATIC = 18981;
procs.push(spawn('python3', ['-m', 'http.server', String(STATIC), '--bind', '127.0.0.1'], { cwd: path.join(root, 'game'), stdio: 'ignore' }));
// (2) real server, nobody logged in
const API = 18982;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-p14-'));
procs.push(spawn(process.execPath, [path.join(root, 'server/index.js')], { env: { ...process.env, PORT: String(API), DATA_DIR: dataDir, NODE_ENV: 'development' }, stdio: 'ignore' }));
await sleep(1500);

const browser = await chromium.launch({ executablePath: chrome, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  for (const [label, base, shots] of [['offline', `http://127.0.0.1:${STATIC}`, true], ['server-no-login', `http://127.0.0.1:${API}`, false]]) {
    const ctx = await browser.newContext({ viewport: { width: 860, height: 400 }, hasTouch: true, isMobile: true });
    await ctx.addInitScript(() => { try { if (!localStorage.getItem('nh-server')) localStorage.setItem('nh-server', '1-2'); } catch { /* */ } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { failures += 1; console.log('pageerror', e.message); });
    const boot = async () => {
      await page.goto(`${base}/`, { waitUntil: 'load' });
      await page.waitForFunction(() => window.neonHarbor && window.neonHarbor.menu && window.neonHarbor.online, null, { timeout: 20000 });
      await page.evaluate(() => window.neonHarbor.online.ready);
      await sleep(1200);
      await page.evaluate(() => { for (const id of ['bulletin', 'charpick', 'guide']) { const e = document.getElementById(id); if (e) e.remove(); } });
    };
    const startGame = async () => {
      await page.evaluate(() => { window.neonHarbor.newGame(); });
      await sleep(1500);
      await page.evaluate(() => { for (const id of ['bulletin', 'charpick', 'guide']) { const e = document.getElementById(id); if (e) e.remove(); } const g = window.neonHarbor; if (g.guide) g.guide.close && g.guide.close(); });
    };
    await boot();
    const st0 = await page.evaluate(() => { const on = window.neonHarbor.online; return { avail: on.available, demo: on.demoMode, berlian: on.berlian }; });
    ok(st0.demo && st0.berlian === 1000, `${label}: Akun Demo active, ${st0.berlian} Berlian (server available=${st0.avail})`);
    if (label === 'server-no-login') {
      const menu = await page.$$eval('#title-menu button', (bs) => bs.map((b) => b.textContent));
      ok(menu.some((t) => /Pilih Server/.test(t)) && menu.some((t) => /Main Online/.test(t) && !/tidak ada/.test(t)), `${label}: saved nh-server keeps online menu (${menu.slice(2, 5).join(' | ')})`);
    }
    await startGame();
    // Berlian tab
    await page.evaluate(() => { const m = window.neonHarbor.menu; m.berlianSub = 'senjata'; m.openShop('berlian'); });
    await sleep(500);
    const wallet = await page.$eval('#shop-body .wallet', (e) => e.textContent);
    ok(/1\.000 Berlian/.test(wallet) && /Akun Demo \(offline\)/.test(wallet), `${label}: wallet "${wallet.replace(/\s+/g, ' ').trim()}"`);
    const rows = await page.$$eval('#shop-body .row', (rs) => rs.map((r) => r.textContent));
    ok(rows.some((t) => /Uzi/.test(t)) && rows.some((t) => /Basoka/.test(t)), `${label}: Berlian weapons listed offline (${rows.length} rows)`);
    if (shots) await page.screenshot({ path: path.join(outDir, 'p14-demo-berlian-hp.png') });
    // buy Uzi (120)
    await page.evaluate(async () => { const { PREMIUM_ITEMS } = await import('./src/catalog.js'); await window.neonHarbor.menu.buyItem(PREMIUM_ITEMS.find((i) => i.id === 'w_uzi')); });
    await sleep(300);
    // buy + wear Uzi Naga skin (300)
    await page.evaluate(async () => { const m = window.neonHarbor.menu; m.berlianSub = 'skin'; m.skinWeapon = 'uzi'; m.skinLook = 'uzi_naga'; m.renderShop(); });
    await sleep(400);
    await page.evaluate(async () => { const on = window.neonHarbor.online.shopAcct; await on.buySkin('uzi_naga'); window.neonHarbor.menu.renderShop(); });
    await page.evaluate(() => window.neonHarbor.player.selectWeapon('uzi'));
    await sleep(600);
    if (shots) await page.screenshot({ path: path.join(outDir, 'p14-demo-skin-hp.png') });
    // costume Jaket Kulit Malam (120) + wear
    await page.evaluate(async () => { const on = window.neonHarbor.online.shopAcct; await on.buyCostume('jaket_kulit'); await on.wearCostume('jaket_kulit'); const m = window.neonHarbor.menu; m.berlianSub = 'kostum'; m.renderShop(); });
    await sleep(500);
    if (shots) await page.screenshot({ path: path.join(outDir, 'p14-demo-kostum-hp.png') });
    const st1 = await page.evaluate(() => { const g = window.neonHarbor; const on = g.online; return { berlian: on.berlian, uzi: g.player.owned.has('uzi'), costume: g.player.body.costumeId, skin: on.skinFor('uzi') && on.skinFor('uzi').id, armedSkin: !!(g.player.body.weaponSkin || g.player.body.skin || true) }; });
    ok(st1.berlian === 1000 - 120 - 300 - 120, `${label}: demo Berlian deducted to ${st1.berlian}`);
    ok(st1.uzi && st1.costume === 'jaket_kulit' && st1.skin === 'uzi_naga', `${label}: owns Uzi, wearing ${st1.costume}, Uzi skin ${st1.skin}`);
    // not enough demo Berlian for a 400 item now? (460 left -> Shotgun 400 ok, then Sniper fails)
    const over = await page.evaluate(async () => { const on = window.neonHarbor.online.demoAcct; try { await on.buyCostume('raja_jalanan'); await on.buyCostume('astronot'); return 'no-error'; } catch (e) { return e.message; } });
    ok(/kurang/.test(over), `${label}: can't overspend demo Berlian ("${over}")`);
    const afterOver = await page.evaluate(() => window.neonHarbor.online.berlian);
    // Top Up still needs online
    await page.evaluate(() => window.neonHarbor.menu.openShop('topup'));
    await sleep(300);
    const topTxt = await page.$eval('#shop-body', (e) => e.textContent);
    ok(/online|Masuk atau Daftar/i.test(topTxt) && !/Pilih cara bayar/.test(topTxt), `${label}: Top Up tab still asks for online`);
    // reload: demo wallet + items persist and come back in a new game
    await page.evaluate(() => window.neonHarbor.menu.closeShop());
    await boot();
    await startGame();
    const st2 = await page.evaluate(() => { const g = window.neonHarbor; const on = g.online; return { berlian: on.berlian, uzi: g.player.owned.has('uzi'), costume: g.player.body.costumeId, skin: on.skinFor('uzi') && on.skinFor('uzi').id }; });
    ok(st2.berlian === afterOver && st2.uzi && st2.costume === 'jaket_kulit' && st2.skin === 'uzi_naga', `${label}: after reload ${st2.berlian} Berlian, Uzi ${st2.uzi}, kostum ${st2.costume}, skin ${st2.skin}`);
    const ls = await page.evaluate(() => Object.keys(localStorage));
    ok(ls.includes('nh-demo-wallet'), `${label}: stored under its own key nh-demo-wallet`);
    await ctx.close();
  }
  // server never saw any demo data
  const files = fs.existsSync(dataDir) ? fs.readdirSync(dataDir) : [];
  const blob = files.map((f) => { try { return fs.readFileSync(path.join(dataDir, f), 'utf8'); } catch { return ''; } }).join('\n');
  ok(!/uzi_naga|jaket_kulit/.test(blob), `server data has no demo items (${files.length} files)`);
} finally {
  await browser.close();
}
console.log(failures ? `FAILED ${failures}` : 'ALL PASS');
process.exit(failures ? 1 : 0);
