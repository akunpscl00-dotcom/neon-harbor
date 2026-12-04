// Tests for "Daftar dengan Email": OTP codes, scrypt passwords, email login, Google-email linking, OFF state.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createEmailAuth, hashPassword, verifyPassword, OTP } from './emailauth.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function testEmail(ok, { call, waitUp, googleToken, CLIENT_ID }) {
  console.log('--- Daftar dengan Email (OTP)');
  // ---- passwords
  const h = await hashPassword('rahasia123');
  ok(h.startsWith('scrypt$') && !h.includes('rahasia123'), 'password stored as scrypt hash, never plain');
  ok(await verifyPassword('rahasia123', h) && !(await verifyPassword('rahasia124', h)) && !(await verifyPassword('rahasia123', 'garbage')), 'password verify: right ok, wrong / broken hash refused');
  ok((await hashPassword('rahasia123')) !== h, 'each hash has its own salt');

  // ---- mock Brevo
  const mails = [];
  const brevo = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => { b += c; });
    req.on('end', () => {
      if (req.headers['api-key'] !== 'test-brevo-key') { res.writeHead(401).end('{}'); return; }
      const j = JSON.parse(b);
      mails.push({ ...j, headers: req.headers });
      res.writeHead(201, { 'content-type': 'application/json' }).end('{"messageId":"m1"}');
    });
  }).listen(18921);
  const codeOf = (m) => (m.textContent.match(/\b(\d{6})\b/) || [])[1];
  const BREVO = { BREVO_API_KEY: 'test-brevo-key', MAIL_FROM: 'no-reply@neonharbor.test', BREVO_API_URL: 'http://127.0.0.1:18921/v3/smtp/email' };

  try {
    // ---- unit: expiry, wrong tries, cooldown, rate limit (fake clock)
    let clock = 1_000_000;
    const quiet = { log() {}, warn() {} };
    const A = createEmailAuth({ env: { ...BREVO, NODE_ENV: 'production' }, now: () => clock, log: quiet });
    ok(A.mode === 'brevo', 'with BREVO_API_KEY + MAIL_FROM: email mode brevo');
    let r = await A.issue('a@x.id', 'register', { name: 'A' }, '1.1.1.1');
    const m1 = mails.at(-1);
    ok(r.ok && r.cooldown === 60 && r.expiresIn === 600 && /^\d{6}$/.test(codeOf(m1)), 'issue: 6-digit code mailed, 60 s cooldown, 10 min expiry');
    ok(m1.sender.email === 'no-reply@neonharbor.test' && m1.sender.name === 'Neon Harbor' && m1.to[0].email === 'a@x.id' && /Kode OTP/.test(m1.subject) && /berlaku 10 menit/.test(m1.textContent), 'Brevo call: sender, recipient, Indonesian template');
    r = await A.issue('a@x.id', 'register', { name: 'A' }, '1.1.1.1');
    ok(r.status === 429 && r.retryIn > 0 && r.retryIn <= 60, 'resend inside 60 s refused with seconds left');
    clock += 61_000;
    r = await A.resend('a@x.id', '1.1.1.1');
    const c2 = codeOf(mails.at(-1));
    ok(r.ok && c2, 'resend after 60 s sends a new code');
    ok(A.check('a@x.id', codeOf(m1)).status === 400, 'old code stops working after resend');
    clock += OTP.ttlMs + 1000;
    r = A.check('a@x.id', c2);
    ok(r.status === 410 && r.expired, 'code expires after 10 minutes');
    // wrong tries
    clock += 61_000;
    await A.resend('a@x.id', '1.1.1.1');
    const c3 = codeOf(mails.at(-1));
    const wrong = c3 === '000000' ? '111111' : '000000';
    let last;
    for (let i = 0; i < 4; i += 1) last = A.check('a@x.id', wrong);
    ok(last.status === 400 && last.left === 1, '4 wrong codes: 1 try left');
    last = A.check('a@x.id', wrong);
    ok(last.status === 429 && last.dead, '5th wrong code blocks the code');
    ok(!A.check('a@x.id', c3).ok, 'even the right code fails after 5 wrong tries (new code required)');
    clock += 61_000;
    await A.resend('a@x.id', '1.1.1.1');
    ok(A.check('a@x.id', codeOf(mails.at(-1))).ok, 'a new code after the block works');
    // rate limit: 5 sends/hour per email+IP
    let n = 0;
    for (let i = 0; i < 7; i += 1) { clock += 61_000; if ((await A.issue('b@x.id', 'register', {}, '2.2.2.2')).ok) n += 1; }
    ok(n === 5, `max 5 codes per hour per email+IP (sent ${n})`);
    clock += 3600_000;
    ok((await A.issue('b@x.id', 'register', {}, '2.2.2.2')).ok, 'limit resets after an hour');
    // modes
    ok(createEmailAuth({ env: {}, log: quiet }).mode === 'off', 'no BREVO_API_KEY: email OFF');
    ok(createEmailAuth({ env: { BREVO_API_KEY: 'k' }, log: quiet }).mode === 'off', 'key without MAIL_FROM: OFF');
    ok(createEmailAuth({ env: { EMAIL_DEV_LOG: '1', NODE_ENV: 'production' }, log: quiet }).mode === 'off', 'EMAIL_DEV_LOG ignored in production');
    const logged = [];
    const D = createEmailAuth({ env: { EMAIL_DEV_LOG: '1' }, log: { log: (s) => logged.push(s), warn() {} } });
    await D.issue('dev@x.id', 'register', {}, '3.3.3.3');
    ok(D.mode === 'dev' && /\d{6}/.test(logged[0] || ''), 'local dev without key: code printed to console');

    // ---- server without key: OFF, Google still on
    const run = async (port, env, fn, capture) => {
      const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-mail-'));
      const child = spawn(process.execPath, [path.join(HERE, 'index.js')], { env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_JWKS_URL: 'http://127.0.0.1:18901/certs', NODE_ENV: 'production', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { out += d; });
      const base = `http://127.0.0.1:${port}`;
      try { await waitUp(base); await fn(base); } finally { child.kill(); await sleep(300); if (capture) capture(out); }
    };
    await run(18922, {}, async (base) => {
      const hz = await (await fetch(`${base}/healthz`)).json();
      ok(hz.email === 'off' && hz.login === 'google', 'healthz: email "off" without key, Google login still on');
      const x = await call(base, 'POST', '/api/email/register', { email: 'a@x.id', name: 'A', password: 'rahasia123' });
      ok(x.status === 503 && x.j.email === 'off' && /belum aktif/.test(x.j.error), 'register refused: "Daftar dengan Email belum aktif"');
      const g = await call(base, 'POST', '/api/login/google', { credential: googleToken({ sub: '7000001', email: 'g@x.id' }) });
      ok(g.status === 200 && g.j.token, 'Google login works while email is off');
    });

    // ---- server with Brevo (mock): full flow
    let codes = [];
    await run(18923, { ...BREVO, GM_EMAILS: 'bos.mail@example.com' }, async (base) => {
      const hz = await (await fetch(`${base}/healthz`)).json();
      ok(hz.email === 'on', 'healthz: email "on" with Brevo key');
      let x = await call(base, 'POST', '/api/email/register', { email: 'Siti@Example.com ', name: 'Siti', password: 'pendek' });
      ok(x.status === 400 && /minimal 8/.test(x.j.error), 'password under 8 chars refused');
      x = await call(base, 'POST', '/api/email/register', { email: 'bukan-email', name: 'Siti', password: 'rahasia123' });
      ok(x.status === 400, 'invalid email refused');
      x = await call(base, 'POST', '/api/email/register', { email: 'Siti@Example.com ', name: 'Siti', password: 'rahasia123' });
      const code = codeOf(mails.at(-1));
      codes.push(code);
      ok(x.status === 200 && mails.at(-1).to[0].email === 'siti@example.com' && x.j.to && !x.j.to.includes('siti@'), 'register: code mailed to the lower-cased address, masked in reply');
      ok(!JSON.stringify(x.j).includes(code), 'the code is never in the API reply');
      x = await call(base, 'POST', '/api/email/resend', { email: 'siti@example.com' });
      ok(x.status === 429, 'resend cooldown on the server');
      x = await call(base, 'POST', '/api/email/verify', { email: 'siti@example.com', code: code === '123456' ? '654321' : '123456' });
      ok(x.status === 400 && x.j.left === 4, 'wrong OTP: 4 tries left');
      x = await call(base, 'POST', '/api/email/verify', { email: 'siti@example.com', code });
      ok(x.status === 200 && x.j.token && x.j.created && x.j.profile.account && x.j.profile.via === 'email' && x.j.profile.name === 'Siti' && !x.j.profile.gm, 'right OTP: account created + logged in (via email)');
      const sitiId = x.j.profile.id;
      const me = await call(base, 'GET', '/api/me', null, x.j.token);
      ok(me.status === 200 && me.j.profile.id === sitiId, 'email account can use the online API');
      ok(!JSON.stringify(me.j).includes('pwHash') && !JSON.stringify(me.j).includes('scrypt'), 'profile never leaks the password hash');
      x = await call(base, 'POST', '/api/email/register', { email: 'siti@example.com', name: 'Siti2', password: 'rahasia123' });
      ok(x.status === 409 && x.j.exists, 'same email again: "sudah terdaftar, pilih Masuk"');
      x = await call(base, 'POST', '/api/login/email', { email: 'SITI@example.com', password: 'rahasia123' });
      ok(x.status === 200 && x.j.profile.id === sitiId, 'email + password login');
      x = await call(base, 'POST', '/api/login/email', { email: 'siti@example.com', password: 'rahasia999' });
      ok(x.status === 401 && /salah/.test(x.j.error), 'wrong password refused');
      x = await call(base, 'POST', '/api/login/email', { email: 'nobody@example.com', password: 'rahasia123' });
      ok(x.status === 401 && /Email atau password salah/.test(x.j.error), 'unknown email gets the same answer');
      // reset password
      x = await call(base, 'POST', '/api/email/reset', { email: 'nobody@example.com' });
      const before = mails.length;
      ok(x.status === 200 && mails.length === before, 'reset for an unknown address: same reply, no mail');
      const nb = mails.length;
      x = await call(base, 'POST', '/api/email/reset', { email: 'siti@example.com' });
      ok(x.status === 200 && mails.length === nb + 1 && /atur ulang password/.test(mails.at(-1).textContent), 'reset for a real account: reset code mailed');
      codes.push(codeOf(mails.at(-1)));
      x = await call(base, 'POST', '/api/email/reset', { email: 'siti@example.com' });
      ok(x.status === 429, 'reset also respects the 60 s cooldown');
      // Google account first, then email sign-up with the same address -> linked, not duplicated
      const g = await call(base, 'POST', '/api/login/google', { credential: googleToken({ sub: '7000002', email: 'budi@example.com', given_name: 'Budi' }) });
      x = await call(base, 'POST', '/api/email/register', { email: 'budi@example.com', name: 'BudiEmail', password: 'budipass1' });
      x = await call(base, 'POST', '/api/email/verify', { email: 'budi@example.com', code: codeOf(mails.at(-1)) });
      ok(x.status === 200 && x.j.linked && x.j.profile.id === g.j.profile.id && x.j.profile.name === 'Budi', 'email sign-up on a Google address links to the same account');
      x = await call(base, 'POST', '/api/login/email', { email: 'budi@example.com', password: 'budipass1' });
      ok(x.status === 200 && x.j.profile.id === g.j.profile.id && x.j.profile.google, 'that account can now log in with email + password too');
      // email account first, then Google with the same address -> same player
      x = await call(base, 'POST', '/api/login/google', { credential: googleToken({ sub: '7000003', email: 'siti@example.com', given_name: 'SitiG' }) });
      ok(x.status === 200 && x.j.profile.id === sitiId && x.j.linked, 'Google login on an email-account address joins the same player');
      // GM via GM_EMAILS only after OTP
      x = await call(base, 'POST', '/api/email/register', { email: 'bos.mail@example.com', name: 'Bos', password: 'gmpassword' });
      x = await call(base, 'POST', '/api/login/email', { email: 'bos.mail@example.com', password: 'gmpassword' });
      ok(x.status === 401, 'GM email not usable before the OTP is verified');
      x = await call(base, 'POST', '/api/email/verify', { email: 'bos.mail@example.com', code: codeOf(mails.at(-1)) });
      ok(x.status === 200 && x.j.profile.gm === true && x.j.profile.title === 'gm', 'GM_EMAILS works for a verified email account');
    }, (out) => { ok(codes.every((c) => c && !out.includes(c)), 'production server never logs OTP codes'); });

    // reset flow (fresh server so no cooldown is pending)
    await run(18924, BREVO, async (base) => {
      await call(base, 'POST', '/api/email/register', { email: 'rina@example.com', name: 'Rina', password: 'lamapass1' });
      let x = await call(base, 'POST', '/api/email/verify', { email: 'rina@example.com', code: codeOf(mails.at(-1)) });
      const oldTok = x.j.token;
      await sleep(10);
      x = await call(base, 'POST', '/api/email/reset', { email: 'rina@example.com' });
      ok(x.status === 200, 'reset after sign-up: code sent (record was consumed)');
      const rc = codeOf(mails.at(-1));
      x = await call(base, 'POST', '/api/email/verify', { email: 'rina@example.com', code: rc, password: 'pendek' });
      ok(x.status === 400 && /Password baru/.test(x.j.error), 'reset needs a new password of 8+ chars');
      x = await call(base, 'POST', '/api/email/verify', { email: 'rina@example.com', code: rc, password: 'barupass1' });
      ok(x.status === 200 && x.j.reset && x.j.token, 'reset with OTP: new password set, logged in');
      ok((await call(base, 'GET', '/api/me', null, oldTok)).status === 401, 'password reset logs out other sessions');
      ok((await call(base, 'POST', '/api/login/email', { email: 'rina@example.com', password: 'lamapass1' })).status === 401, 'old password no longer works');
      ok((await call(base, 'POST', '/api/login/email', { email: 'rina@example.com', password: 'barupass1' })).status === 200, 'new password works');
    });
  } finally { brevo.close(); }
}
