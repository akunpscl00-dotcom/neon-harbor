// 1.4.0 account preview (development only): title menu language switch, Daftar Baru (Google / Email),
// email form, OTP screen, full email sign-up with the code, and a scan for English left in Indonesian mode.
//   PLAYWRIGHT=/path/to/playwright-core SHOTS_OUT=dir node tools/p5shots.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const pw = await import(process.env.PLAYWRIGHT || 'playwright-core');
const chromium = pw.chromium ?? pw.default.chromium;
const chrome = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1148/chrome-linux/headless_shell`;
const outDir = process.env.SHOTS_OUT || '/tmp/nh-p5';
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) failures += 1; };

// local server: Google mode (fake client id, the Google button is stubbed below) + email codes printed to the console
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-p5-'));
let serverOut = '';
const server = spawn(process.execPath, [path.join(root, 'server/index.js')], { env: { ...process.env, PORT: '18970', DATA_DIR: dataDir, NODE_ENV: 'development', GOOGLE_CLIENT_ID: 'preview.apps.googleusercontent.com', EMAIL_DEV_LOG: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
server.stdout.on('data', (d) => { serverOut += d; });
process.on('exit', () => { try { server.kill(); } catch { /* */ } });
await sleep(900);
const base = 'http://127.0.0.1:18970/';

// stand-in for Google's button (no Google account in a headless preview)
const GSI_STUB = `window.google = { accounts: { id: { initialize() {}, disableAutoSelect() {}, renderButton(el, o) {
  const b = document.createElement('div');
  b.style.cssText = 'display:flex;align-items:center;gap:10px;background:#202124;color:#fff;border-radius:999px;padding:9px 18px;font:500 15px Arial;width:224px;justify-content:center;border:1px solid #5f6368';
  b.innerHTML = '<span style="background:#fff;border-radius:50%;width:22px;height:22px;display:inline-flex;align-items:center;justify-content:center;color:#4285f4;font-weight:bold">G</span>' + (o.text === 'signup_with' ? (o.locale === 'en' ? 'Sign up with Google' : 'Daftar dengan Google') : (o.locale === 'en' ? 'Sign in with Google' : 'Login dengan Google'));
  el.appendChild(b); } } } };`;

const browser = await chromium.launch({ executablePath: chrome, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
const ctx = await browser.newContext({ viewport: { width: 1000, height: 640 } });
await ctx.route('https://accounts.google.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: GSI_STUB }));
const page = await ctx.newPage();
page.on('pageerror', (e) => { console.log('pageerror', e.message); failures += 1; });
page.setDefaultTimeout(90000);
await page.goto(base, { waitUntil: 'commit' });
await page.waitForFunction(() => window.neonHarbor && window.neonHarbor.menu && window.neonHarbor.online && window.neonHarbor.online.probed, null, { timeout: 150000 });
await sleep(1500);
const shot = async (name) => { await page.screenshot({ path: `${outDir}/${name}.png` }); console.log(`shot ${name}`); };
const menuTexts = () => page.$$eval('#title-menu button', (b) => b.map((x) => x.textContent));

// ---- title, Indonesian by default
let titles = await menuTexts();
ok(titles[0] === 'Lanjutkan' && titles[1] === 'Permainan Baru', `Continue = Lanjutkan, New Game = Permainan Baru: ${titles.join(' | ')}`);
ok(titles.includes('Daftar Baru (pemain baru)') && titles.includes('Masuk'), 'title menu has Daftar Baru + Masuk');
ok(await page.locator('#title-lang button.on').textContent() === 'Indonesia', 'language switch visible on the title screen, Indonesia selected');
await shot('p5-1-title-indonesia-language-toggle');

// ---- English
await page.locator('#title-lang button[data-l=en]').click();
await sleep(400);
titles = await menuTexts();
ok(titles[0] === 'Continue' && titles[1] === 'New Game' && titles.includes('Sign Up (new player)'), `English title menu: ${titles.join(' | ')}`);
ok(await page.evaluate(() => localStorage.getItem('nh_lang')) === 'en', 'choice saved on this device');
await shot('p5-2-title-english');
await page.locator('#title-lang button[data-l=id]').click();
await sleep(400);

// ---- Daftar Baru choice
await page.locator('#title-menu button', { hasText: 'Daftar Baru' }).click();
await page.waitForSelector('#acc-email');
await sleep(600);
ok(await page.locator('#login .panel-head').textContent() === 'Daftar Baru' && await page.locator('#acc-email').isEnabled(), 'Daftar Baru: Google + Email choices');
await shot('p5-3-daftar-baru-choice');

// ---- email form
await page.locator('#acc-email').click();
await page.waitForSelector('#acc-send');
await page.fill('#acc-mail', 'siti.pemain@example.com');
await page.fill('#acc-name', 'Siti');
await page.fill('#acc-pass', 'rahasia123');
await page.fill('#acc-pass2', 'rahasia123');
await shot('p5-4-email-form');
await page.locator('#acc-send').click();
await page.waitForSelector('.otp-boxes input');
await sleep(800);
ok(/Kirim ulang kode \(\d+ dtk\)/.test(await page.locator('#acc-resend').textContent()) && await page.locator('#acc-resend').isDisabled(), 'OTP screen: resend disabled with countdown');
// type 3 digits for the screenshot
const code = (serverOut.match(/OTP register untuk siti\.pemain@example\.com: (\d{6})/) || [])[1];
ok(!!code, 'code sent (dev console)');
await page.locator('.otp-boxes input').first().type(code.slice(0, 3));
await sleep(300);
await shot('p5-5-otp-screen');
// wrong code first
await page.evaluate(() => document.querySelectorAll('.otp-boxes input').forEach((b) => { b.value = ''; }));
const wrong = code === '000000' ? '111111' : '000000';
await page.locator('.otp-boxes input').first().type(wrong);
await page.waitForFunction(() => /Kode salah/.test(document.getElementById('login-msg').textContent), null, { timeout: 10000 });
ok(true, `wrong code: ${await page.textContent('#login-msg')}`);
await shot('p5-6-otp-wrong-code');
await page.locator('.otp-boxes input').first().type(code);
await page.waitForFunction(() => window.neonHarbor.online.loggedIn, null, { timeout: 15000 });
await sleep(800);
ok(await page.evaluate(() => window.neonHarbor.online.profile.via === 'email' && window.neonHarbor.online.profile.name === 'Siti'), 'right code: account made, logged in (via email)');
await page.evaluate(() => { const b = document.getElementById('bulletin'); if (b) b.remove(); document.querySelectorAll('.overlay').forEach((o) => { if (o.id !== 'maint-screen') o.remove(); }); });
await sleep(300);
titles = await menuTexts();
ok(titles.some((x) => x.startsWith('Keluar akun (Siti)')) && !titles.some((x) => x.startsWith('Daftar Baru')), `title after sign-up: ${titles.join(' | ')}`);
await shot('p5-7-title-logged-in-email');

// ---- Masuk screen + Lupa password
await page.evaluate(() => window.neonHarbor.menu.logout());
await sleep(500);
await page.locator('#title-menu button', { hasText: /^Masuk$/ }).click();
await page.waitForSelector('#acc-login');
await sleep(400);
await shot('p5-8-masuk-screen');
await page.fill('#acc-mail', 'siti.pemain@example.com');
await page.fill('#acc-pass', 'salahpass1');
await page.locator('#acc-login').click();
await page.waitForFunction(() => /salah/.test(document.getElementById('login-msg').textContent), null, { timeout: 10000 });
await page.fill('#acc-pass', 'rahasia123');
await page.locator('#acc-login').click();
await page.waitForFunction(() => window.neonHarbor.online.loggedIn, null, { timeout: 15000 });
ok(true, 'Masuk with email + password (wrong one refused first)');
await page.evaluate(() => window.neonHarbor.menu.logout());
await sleep(400);
await page.evaluate(() => window.neonHarbor.menu.showLogin(null, 'forgot'));
await page.waitForSelector('#acc-send');
await shot('p5-9-lupa-password');
await page.evaluate(() => document.getElementById('login').classList.add('hidden'));

// ---- English left in Indonesian mode? scan the visible menus
const EN = /\b(the|and|your|you|press|hold|resume|save|load|quit|settings|controls|credits|continue|new game|stats|story|buy|owned|equip|back|close|loading|cancel|missions?|cash|log in|sign up|account|language)\b/i;
const seen = [];
const grab = async (where) => {
  const txt = await page.evaluate(() => {
    const out = [];
    const vis = (el) => el.offsetParent !== null || getComputedStyle(el).position === 'fixed';
    document.querySelectorAll('#title button, #title .title-foot, #pause button, #pause td, #pause .row span, #pause p, #shop .panel-head, #shop button, #shop small, #login button, #login p, #login .login-label, #login .panel-head, #login input').forEach((el) => {
      if (!vis(el)) return;
      const s = (el.placeholder || el.textContent || '').trim();
      if (s) out.push(s);
    });
    return out;
  });
  for (const s of txt) if (EN.test(s)) seen.push(`${where}: ${s}`);
};
await grab('title');
for (const m of ['register', 'login', 'email', 'forgot']) { await page.evaluate((x) => window.neonHarbor.menu.showLogin(null, x), m); await sleep(500); await grab(`akun/${m}`); }
await page.evaluate(() => document.getElementById('login').classList.add('hidden'));
await page.locator('#title-menu button', { hasText: 'Permainan Baru' }).click();
await page.waitForFunction(() => window.neonHarbor.mode === 'play', null, { timeout: 60000 });
await sleep(800);
const tabs = await page.evaluate(() => { const g = window.neonHarbor; g.menu.openPause(); return [...document.querySelectorAll('#pause-tabs button')].map((b) => b.dataset.tab || b.textContent); });
for (let i = 0; i < tabs.length; i += 1) {
  await page.evaluate((k) => { const b = document.querySelectorAll('#pause-tabs button')[k]; if (b) b.click(); }, i);
  await sleep(250);
  await grab(`jeda/${tabs[i]}`);
}
// allowed: proper names and Indonesian words that look English (e.g. "Sun Tokens" is a place item name)
const allow = /Port Halcyon|Neon Harbor|Sun Token|Lockbox|Rustline|three\.js|make\.fun|Google|English|Password|Email|OTP|MIT/;
const leftovers = seen.filter((s) => { const body = s.slice(s.indexOf(': ') + 2).replace(new RegExp(allow, 'g'), ''); return EN.test(body); });
ok(leftovers.length === 0, `no English left in Indonesian mode${leftovers.length ? `:\n   ${leftovers.join('\n   ')}` : ''}`);

await browser.close();
console.log(failures ? `\n${failures} FAILED` : '\nall p5 checks passed');
process.exit(failures ? 1 : 0);
