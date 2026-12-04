// Server tests (no real Midtrans account needed): runs a mock Midtrans API, starts the game server
// twice (Midtrans mode with a fake key, then Mode Demo) and checks accounts, shop, top up and rooms.
//   npm test
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FAKE_KEY = 'SB-Mid-server-TESTKEY-not-real';
const sha512 = (s) => crypto.createHash('sha512').update(s).digest('hex');
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- test Google signing keys: the server is pointed at a local JWKS, tokens are signed here
const gKey = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const evilKey = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const CLIENT_ID = '1234-test.apps.googleusercontent.com';
const jwk = { ...gKey.publicKey.export({ format: 'jwk' }), kid: 'test-kid', alg: 'RS256', use: 'sig' };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function googleToken(claims = {}, { key = gKey.privateKey, kid = 'test-kid', alg = 'RS256' } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg, kid, typ: 'JWT' });
  const body = b64({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: '1000001', email: 'andi@example.com', email_verified: true, given_name: 'Andi', iat: now, exp: now + 3600, ...claims });
  const sig = alg === 'none' ? '' : crypto.sign('RSA-SHA256', Buffer.from(`${head}.${body}`), key).toString('base64url');
  return `${head}.${body}.${sig}`;
}

// ---- mock Midtrans: Snap create + status API, with a switchable transaction state
const mockState = {};
let lastSnapBody = null;
const mock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (req.url === '/certs') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'public, max-age=600' }).end(JSON.stringify({ keys: [jwk] })); return; }
    const authOk = req.headers.authorization === `Basic ${Buffer.from(`${FAKE_KEY}:`).toString('base64')}`;
    if (!authOk) { res.writeHead(401).end('{}'); return; }
    if (req.method === 'POST' && req.url === '/snap') {
      const j = JSON.parse(body);
      lastSnapBody = j;
      mockState[j.transaction_details.order_id] = { gross: j.transaction_details.gross_amount, status: 'pending' };
      res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({ token: 'tok-123', redirect_url: 'https://app.sandbox.midtrans.com/snap/v4/redirection/tok-123' }));
      return;
    }
    const m = /^\/v2\/([^/]+)\/status$/.exec(req.url);
    if (m) {
      const id = decodeURIComponent(m[1]);
      const st = mockState[id];
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(st ? { order_id: id, gross_amount: `${st.gross}.00`, transaction_status: st.status, status_code: st.status === 'settlement' ? '200' : '201', fraud_status: 'accept' } : { status_code: '404' }));
      return;
    }
    res.writeHead(404).end('{}');
  });
}).listen(18901);

function startServer(port, env) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-test-'));
  const child = spawn(process.execPath, [path.join(HERE, 'index.js')], { env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', () => {});
  child.stderr.on('data', () => {});
  return { child, dataDir };
}

async function waitUp(base) {
  for (let i = 0; i < 50; i += 1) { try { const r = await fetch(`${base}/healthz`); if (r.ok) return r.json(); } catch { /* */ } await sleep(100); }
  throw new Error('server did not start');
}

const call = async (base, method, url, body, token) => {
  const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, j: await r.json().catch(() => ({})) };
};

async function testMidtrans() {
  console.log('--- Midtrans mode (fake key, local mock API)');
  const base = 'http://127.0.0.1:18902';
  const s = startServer(18902, { MIDTRANS_SERVER_KEY: FAKE_KEY, MIDTRANS_SNAP_URL: 'http://127.0.0.1:18901/snap', MIDTRANS_API_URL: 'http://127.0.0.1:18901', NODE_ENV: 'production', ALLOW_GUEST: '1' });
  try {
    const h = await waitUp(base);
    ok(h.topup === 'midtrans-sandbox', `health reports Sandbox (${h.topup})`);
    const g = await call(base, 'POST', '/api/guest', { name: 'Bos<script>' });
    ok(g.status === 200 && g.j.profile.name === 'Bosscript' && g.j.profile.berlian === 0, 'guest account made, name cleaned, 0 Berlian');
    const tok = g.j.token;
    const t = await call(base, 'POST', '/api/topup', { packageId: 'b550' }, tok);
    ok(t.status === 200 && t.j.mode === 'midtrans' && t.j.redirectUrl.includes('midtrans'), 'top up creates a Snap transaction');
    const ep = (lastSnapBody && lastSnapBody.enabled_payments) || [];
    ok(['other_qris', 'gopay', 'bca_va', 'bni_va', 'bri_va', 'permata_va', 'echannel'].every((x) => ep.includes(x)), `Snap request asks for QRIS + GoPay + bank VAs (${ep.join(',')})`);
    const orderId = t.j.orderId;
    const demo = await call(base, 'POST', '/api/topup/demo-confirm', { orderId }, tok);
    ok(demo.status === 403, 'demo confirm refused when a real key is set');
    // forged notification (wrong key in signature)
    const forged = { order_id: orderId, status_code: '200', gross_amount: '50000.00', transaction_status: 'settlement', signature_key: sha512(`${orderId}20050000.00wrong-key`) };
    let r = await call(base, 'POST', '/api/midtrans/notification', forged);
    ok(r.status === 403, 'forged signature rejected');
    r = await call(base, 'POST', '/api/midtrans/notification', { ...forged, signature_key: undefined });
    ok(r.status === 403, 'unsigned notification rejected');
    // correctly signed "settlement" while Midtrans itself still says pending: status check blocks it
    const signed = { ...forged, signature_key: sha512(`${orderId}20050000.00${FAKE_KEY}`) };
    r = await call(base, 'POST', '/api/midtrans/notification', signed);
    let me = await call(base, 'GET', '/api/me', null, tok);
    ok(r.status === 200 && me.j.profile.berlian === 0, 'signed notification not trusted while Midtrans status is still pending');
    // wrong amount, signed
    const cheap = { ...forged, gross_amount: '10000.00', signature_key: sha512(`${orderId}20010000.00${FAKE_KEY}`) };
    r = await call(base, 'POST', '/api/midtrans/notification', cheap);
    ok(r.status === 400, 'signed notification with wrong amount rejected');
    // now really paid
    mockState[orderId].status = 'settlement';
    r = await call(base, 'POST', '/api/midtrans/notification', signed);
    me = await call(base, 'GET', '/api/me', null, tok);
    ok(r.status === 200 && me.j.profile.berlian === 578, 'paid + signed notification credits 550 Berlian (+28 promo top up pertama 5%)');
    r = await call(base, 'POST', '/api/midtrans/notification', signed);
    await call(base, 'POST', '/api/midtrans/notification', signed);
    me = await call(base, 'GET', '/api/me', null, tok);
    ok(me.j.profile.berlian === 578, 'repeated notifications credit only once (idempotent)');
    const st = await call(base, 'GET', `/api/topup/${orderId}`, null, tok);
    ok(st.j.status === 'paid', 'order status = paid');
    // someone else's token cannot read the order
    const other = await call(base, 'POST', '/api/guest', { name: 'Lain' });
    ok((await call(base, 'GET', `/api/topup/${orderId}`, null, other.j.token)).status === 404, "other players can't see the order");
    // shop
    let b = await call(base, 'POST', '/api/buy', { itemId: 'paket_senjata', currency: 'berlian' }, tok);
    ok(b.status === 200 && b.j.profile.berlian === 428 && b.j.profile.permanent.includes('paket_senjata'), 'buy Paket Senjata for 150 Berlian');
    b = await call(base, 'POST', '/api/buy', { itemId: 'paket_senjata', currency: 'berlian' }, tok);
    ok(b.status === 409, 'cannot buy a permanent item twice');
    b = await call(base, 'POST', '/api/buy', { itemId: 'rumah', currency: 'berlian' }, tok);
    ok(b.status === 200 && b.j.profile.berlian === 28 && b.j.profile.houses.includes('rumah'), 'buy Rumah Bayview Hill for 400 Berlian');
    b = await call(base, 'POST', '/api/buy', { itemId: 'villa', currency: 'berlian' }, tok);
    ok(b.status === 402, 'not enough Berlian -> refused');
    b = await call(base, 'POST', '/api/buy', { itemId: 'kontrakan', currency: 'cash', cash: 6000 }, tok);
    ok(b.status === 200 && b.j.profile.cash === 1000 && b.j.profile.houses.length === 2, 'buy Kontrakan with $5,000 cash');
    ok((await call(base, 'GET', '/api/me')).status === 401, 'no token -> 401');
    // persistence across restart
    s.child.kill('SIGTERM');
    await sleep(400);
    const s3 = spawn(process.execPath, [path.join(HERE, 'index.js')], { env: { ...process.env, PORT: '18902', DATA_DIR: s.dataDir, MIDTRANS_SERVER_KEY: FAKE_KEY, NODE_ENV: 'production', ALLOW_GUEST: '1' }, stdio: 'ignore' });
    await waitUp(base);
    me = await call(base, 'GET', '/api/me', null, tok);
    ok(me.status === 200 && me.j.profile.houses.length === 2 && me.j.profile.permanent.length === 2 && me.j.profile.permanent.includes('senjata_ak47') && me.j.profile.costumes.includes('starter_neon') && me.j.profile.promo.tier === 'starter', 'account, houses, items, promo AK47 + costume survive a server restart');
    s3.kill();
  } finally { s.child.kill(); }
}

async function testDemoAndRooms() {
  console.log('--- Mode Demo + rooms');
  const base = 'http://127.0.0.1:18903';
  const s = startServer(18903, {});
  try {
    const h = await waitUp(base);
    ok(h.topup === 'demo', 'no key + not production -> Mode Demo');
    const a = await call(base, 'POST', '/api/guest', { name: 'Andi' });
    const b = await call(base, 'POST', '/api/guest', { name: 'Budi' });
    const t = await call(base, 'POST', '/api/topup', { packageId: 'b100' }, a.j.token);
    ok(t.j.mode === 'demo', 'demo order created');
    let c = await call(base, 'POST', '/api/topup/demo-confirm', { orderId: t.j.orderId }, b.j.token);
    ok(c.status === 404, "can't confirm someone else's order");
    c = await call(base, 'POST', '/api/topup/demo-confirm', { orderId: t.j.orderId }, a.j.token);
    await call(base, 'POST', '/api/topup/demo-confirm', { orderId: t.j.orderId }, a.j.token);
    ok(c.j.profile.berlian === 102 && (await call(base, 'GET', '/api/me', null, a.j.token)).j.profile.berlian === 102, 'demo pay credits 100 (+2 bonus biasa 2%) once');
    const n = await call(base, 'POST', '/api/midtrans/notification', { order_id: t.j.orderId, status_code: '200', gross_amount: '10000.00', signature_key: 'x' });
    ok(n.status === 503, 'Midtrans notification endpoint closed when no key');
    // rooms
    const open = (tok) => new Promise((res) => {
      const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`);
      ws.msgs = [];
      ws.on('message', (d) => ws.msgs.push(JSON.parse(d)));
      ws.on('open', () => { ws.send(JSON.stringify({ t: 'hello', token: tok })); res(ws); });
    });
    const wa = await open(a.j.token);
    const wb = await open(b.j.token);
    await sleep(300);
    wa.send(JSON.stringify({ t: 's', x: 10, z: 20, y: 0, h: 1, sp: 4, v: null, w: 'pistol' }));
    wb.send(JSON.stringify({ t: 's', x: -5, z: 3, y: 0, h: 0, sp: 0, v: 'vela', c: '#ff0000' }));
    await sleep(400);
    const snapB = wb.msgs.filter((m) => m.t === 'snap').pop();
    const seenA = snapB && snapB.p.find((p) => p.n === 'Andi');
    ok(seenA && seenA.x === 10 && seenA.w === 'pistol', 'Budi sees Andi at his position');
    const snapA = wa.msgs.filter((m) => m.t === 'snap').pop();
    ok(snapA && snapA.p.find((p) => p.n === 'Budi' && p.v === 'vela'), 'Andi sees Budi in a car');
    wa.send(JSON.stringify({ t: 'chat', text: 'halo <b>bro</b>' }));
    await sleep(200);
    const chat = wb.msgs.find((m) => m.t === 'chat');
    ok(chat && chat.from === 'Andi' && chat.text === 'halo bbro/b', 'chat delivered and stripped of tags');
    const bad = new WebSocket(`${base.replace('http', 'ws')}/ws`);
    const code = await new Promise((res) => { bad.on('open', () => bad.send(JSON.stringify({ t: 'hello', token: 'nope' }))); bad.on('close', (cd) => res(cd)); });
    ok(code === 4003, 'bad token kicked from room');
    wa.close();
    await sleep(300);
    ok(wb.msgs.some((m) => m.t === 'leave'), 'leave broadcast when a player quits');
    wb.close();
    // static files + traversal
    const idx = await fetch(`${base}/`);
    ok(idx.ok && (await idx.text()).includes('NEON'), 'serves the game at /');
    const trav = await fetch(`${base}/..%2Fserver%2Findex.js`);
    ok(trav.status === 403 || trav.status === 404, 'no path traversal out of game/');
  } finally { s.child.kill(); }
}

async function testProductionNoKey() {
  console.log('--- production without a Midtrans key');
  const base = 'http://127.0.0.1:18904';
  const s = startServer(18904, { NODE_ENV: 'production' });
  try {
    const h = await waitUp(base);
    ok(h.topup === 'off', 'live server with no key: top up off (no free Berlian)');
    ok(h.online === false && h.login === 'off', 'live server without GOOGLE_CLIENT_ID: login off, online off');
    const g = await call(base, 'POST', '/api/guest', { name: 'X' });
    ok(g.status === 503 && g.j.error === 'Login belum diaktifkan', 'no guest accounts on a live server ("Login belum diaktifkan")');
    const t = await call(base, 'POST', '/api/topup', { packageId: 'b100' }, 'a'.repeat(48));
    ok(t.status === 503, 'top up refused');
    const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`);
    const code = await new Promise((res) => { ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', token: 'x' }))); ws.on('close', (cd) => res(cd)); });
    ok(code === 4004, 'rooms closed when login is off');
  } finally { s.child.kill(); }
}

async function testGoogle() {
  console.log('--- Google login (local test keys)');
  const base = 'http://127.0.0.1:18905';
  // 1) an old guest account from before Google login was switched on, with 100 Berlian (demo)
  let s = startServer(18905, {});
  const dataDir = s.dataDir;
  let guestTok;
  try {
    await waitUp(base);
    const g = await call(base, 'POST', '/api/guest', { name: 'Tamu' });
    guestTok = g.j.token;
    const t = await call(base, 'POST', '/api/topup', { packageId: 'b100' }, guestTok);
    await call(base, 'POST', '/api/topup/demo-confirm', { orderId: t.j.orderId }, guestTok);
  } finally { s.child.kill('SIGTERM'); }
  await sleep(400);
  // 2) same data, now live with GOOGLE_CLIENT_ID
  const env = { ...process.env, PORT: '18905', DATA_DIR: dataDir, NODE_ENV: 'production', GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_JWKS_URL: 'http://127.0.0.1:18901/certs' };
  const child = spawn(process.execPath, [path.join(HERE, 'index.js')], { env, stdio: 'ignore' });
  try {
    const h = await waitUp(base);
    ok(h.online && h.login === 'google' && h.googleClientId === CLIENT_ID, 'health: login = google, client id published for the button');
    ok((await call(base, 'POST', '/api/guest', { name: 'X' })).status === 403, 'no new guest accounts in Google mode');
    const meGuest = await call(base, 'GET', '/api/me', null, guestTok);
    ok(meGuest.status === 401 && meGuest.j.guest === true, 'old guest token cannot play online, flagged as guest');
    const info = await call(base, 'GET', '/api/guest/info', null, guestTok);
    ok(info.status === 200 && info.j.guest.berlian === 102, 'guest progress visible for linking (102 Berlian)');
    const login = (cred, extra = {}, tok) => call(base, 'POST', '/api/login/google', { credential: cred, ...extra }, tok);
    const now = Math.floor(Date.now() / 1000);
    ok((await login(googleToken({ aud: 'someone-else.apps.googleusercontent.com' }))).status === 401, 'token for another app (aud) rejected');
    ok((await login(googleToken({ iat: now - 7200, exp: now - 3600 }))).status === 401, 'expired token rejected');
    ok((await login(googleToken({ iss: 'https://evil.example' }))).status === 401, 'wrong issuer rejected');
    ok((await login(googleToken({}, { key: evilKey.privateKey }))).status === 401, 'token signed by a different key rejected');
    ok((await login(googleToken({}, { alg: 'none' }))).status === 401, 'alg=none rejected');
    ok((await login(googleToken({}, { kid: 'nope' }))).status === 401, 'unknown key id rejected');
    ok((await login('not.a.jwt')).status === 401, 'garbage rejected');
    const first = await login(googleToken(), { linkGuest: true }, guestTok);
    ok(first.status === 200 && first.j.linked === true && first.j.profile.berlian === 102 && first.j.profile.google, 'first Google login carries over the guest progress');
    ok((await call(base, 'GET', '/api/guest/info', null, guestTok)).status === 404, 'old guest token no longer works after linking');
    const tok = first.j.token;
    const me = await call(base, 'GET', '/api/me', null, tok);
    ok(me.status === 200 && me.j.profile.berlian === 102 && !('email' in me.j.profile), 'Google session works; email not sent to the client');
    const again = await login(googleToken());
    ok(again.status === 200 && again.j.profile.id === first.j.profile.id && again.j.linked === false, 'same Google account on another phone = same profile');
    const other = await login(googleToken({ sub: '2000002', given_name: 'Budi', email: 'budi@example.com' }), { linkGuest: true }, guestTok);
    ok(other.status === 200 && other.j.profile.berlian === 0 && other.j.profile.name === 'Budi' && !other.j.linked, 'a guest can be linked only once; new Google account starts at 0');
    // rooms with Google sessions only
    const open = (t) => new Promise((res) => {
      const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`);
      ws.msgs = [];
      ws.on('message', (d) => ws.msgs.push(JSON.parse(d)));
      ws.on('close', (c) => { ws.code = c; });
      ws.on('open', () => { ws.send(JSON.stringify({ t: 'hello', token: t })); res(ws); });
    });
    const w1 = await open(tok);
    const w2 = await open(guestTok);
    await sleep(400);
    ok(w1.msgs.some((m) => m.t === 'welcome'), 'Google player joins a room');
    ok(w2.code === 4003, 'guest token kicked from rooms');
    // logout
    const lo = await call(base, 'POST', '/api/logout', {}, again.j.token);
    ok(lo.status === 200 && (await call(base, 'GET', '/api/me', null, again.j.token)).status === 401, 'logout ends that session');
    ok((await call(base, 'GET', '/api/me', null, tok)).status === 200, 'other phone stays logged in');
    const t2 = await call(base, 'POST', '/api/topup', { packageId: 'b100' }, tok);
    ok(t2.status === 503, 'top up still off on a live server without a Midtrans key');
    w1.close();
  } finally { child.kill(); }
}

// ---- gelar (spender titles)
async function testTitles() {
  console.log('--- Gelar (titles from total top up)');
  const { titleFor, nextTitle, TITLES } = await import('../game/src/catalog.js');
  const tf = (n) => (titleFor(n) || { id: null }).id;
  const cases = [[0, null], [99999, null], [100000, 'elite'], [249999, 'elite'], [250000, 'pro'], [499999, 'pro'], [500000, 'master'], [749999, 'master'], [750000, 'legend'], [999999, 'legend'], [1000000, 'mythic'], [25000000, 'mythic']];
  ok(cases.every(([n, id]) => tf(n) === id), `tier boundaries (${cases.map(([n]) => `${n}=${tf(n)}`).join(' ')})`);
  ok(nextTitle(99999).id === 'elite' && nextTitle(600000).id === 'legend' && nextTitle(1000000) === null, 'next title: Elite from 0, Legend from 600rb, none after Mythic');
  ok(TITLES.map((t) => t.label).join(',') === 'kuning,hijau,biru,ungu,merah', 'colours low->high: kuning, hijau, biru, ungu, merah');

  // Midtrans mode: only verified, paid orders count; re-notifications don't double count
  const base = 'http://127.0.0.1:18906';
  const s = startServer(18906, { MIDTRANS_SERVER_KEY: FAKE_KEY, MIDTRANS_SNAP_URL: 'http://127.0.0.1:18901/snap', MIDTRANS_API_URL: 'http://127.0.0.1:18901', NODE_ENV: 'production', ALLOW_GUEST: '1' });
  const open = (b, tok) => new Promise((res) => {
    const ws = new WebSocket(`${b.replace('http', 'ws')}/ws`);
    ws.msgs = [];
    ws.on('message', (d) => ws.msgs.push(JSON.parse(d)));
    ws.on('open', () => { ws.send(JSON.stringify({ t: 'hello', token: tok })); res(ws); });
  });
  try {
    await waitUp(base);
    const a = await call(base, 'POST', '/api/guest', { name: 'Raka' });
    const viewer = await call(base, 'POST', '/api/guest', { name: 'Sari' });
    const tok = a.j.token;
    ok(a.j.profile.spent === 0 && a.j.profile.title === null, 'new account: Rp0, no gelar');
    const order = async (pack) => (await call(base, 'POST', '/api/topup', { packageId: pack }, tok)).j.orderId;
    const notify = (id, gross, key = FAKE_KEY) => call(base, 'POST', '/api/midtrans/notification', { order_id: id, status_code: '200', gross_amount: `${gross}.00`, transaction_status: 'settlement', signature_key: sha512(`${id}200${gross}.00${key}`) });
    const me = async () => (await call(base, 'GET', '/api/me', null, tok)).j.profile;
    const o1 = await order('b1200');
    await notify(o1, 100000, 'wrong-key');
    ok((await me()).title === null, 'forged notification grants no gelar');
    await notify(o1, 100000);
    ok((await me()).spent === 0, 'signed notice while Midtrans says pending: not counted');
    const wa = await open(base, tok);
    const wv = await open(base, viewer.j.token);
    await sleep(300);
    mockState[o1].status = 'settlement';
    await notify(o1, 100000);
    await notify(o1, 100000);
    await notify(o1, 100000);
    let p = await me();
    ok(p.spent === 100000 && p.title === 'elite', `paid Rp100.000 -> Elite, repeats not double counted (spent ${p.spent})`);
    await sleep(200);
    ok(wa.msgs.some((m) => m.t === 'wallet' && m.titleUp === 'elite'), 'player gets a "gelar baru" event');
    ok(wv.msgs.some((m) => m.t === 'sys' && m.g === 'elite' && m.text.includes('Raka naik gelar jadi Elite')), 'room hears "Raka naik gelar jadi Elite!"');
    const o2 = await order('b550');
    mockState[o2].status = 'settlement';
    await notify(o2, 50000);
    p = await me();
    ok(p.spent === 150000 && p.title === 'elite', 'cumulative across orders: Rp150.000 still Elite');
    const wrongAmt = await order('b1200');
    mockState[wrongAmt].status = 'settlement';
    await notify(wrongAmt, 10000);
    ok((await me()).spent === 150000, 'signed notice with wrong amount: not counted');
    await notify(wrongAmt, 100000);
    p = await me();
    ok(p.spent === 250000 && p.title === 'pro', 'Rp250.000 -> Pro');
    const nUps = wa.msgs.filter((m) => m.titleUp).length;
    const o4 = await order('b100');
    mockState[o4].status = 'settlement';
    await notify(o4, 10000);
    await sleep(200);
    ok(wa.msgs.filter((m) => m.titleUp).length === nUps, 'top up inside the same tier: no new gelar event');
    wa.send(JSON.stringify({ t: 's', x: 1, z: 2, y: 0, h: 0, sp: 0 }));
    wa.send(JSON.stringify({ t: 'chat', text: 'halo' }));
    await sleep(400);
    const snap = wv.msgs.filter((m) => m.t === 'snap').pop();
    ok(snap && snap.p.find((x) => x.n === 'Raka' && x.g === 'pro'), 'other players see the gelar in the room snapshot');
    ok(wv.msgs.some((m) => m.t === 'chat' && m.g === 'pro'), 'chat lines carry the gelar');
    // client can't set it
    await call(base, 'POST', '/api/sync', { cash: 10, spent: 9999999, title: 'mythic' }, tok);
    p = await me();
    ok(p.spent === 260000 && p.title === 'pro', 'client cannot fake spent/title');
    wa.close(); wv.close();
  } finally { s.child.kill(); }

  // Mode Demo (local testing only): 10 x Rp100.000 walks up all tiers
  const dbase = 'http://127.0.0.1:18907';
  const d = startServer(18907, {});
  try {
    await waitUp(dbase);
    const a = await call(dbase, 'POST', '/api/guest', { name: 'Dewi' });
    const seen = [];
    for (let i = 0; i < 10; i += 1) {
      const o = await call(dbase, 'POST', '/api/topup', { packageId: 'b1200' }, a.j.token);
      const c = await call(dbase, 'POST', '/api/topup/demo-confirm', { orderId: o.j.orderId }, a.j.token);
      await call(dbase, 'POST', '/api/topup/demo-confirm', { orderId: o.j.orderId }, a.j.token);
      seen.push(c.j.profile.title);
    }
    const exp = ['elite', 'elite', 'pro', 'pro', 'master', 'master', 'master', 'legend', 'legend', 'mythic'];
    ok(seen.join() === exp.join(), `demo: tiers climb with each Rp100.000 (${seen.join(',')})`);
    const me = (await call(dbase, 'GET', '/api/me', null, a.j.token)).j.profile;
    ok(me.spent === 1000000 && me.title === 'mythic', 'Rp1.000.000 -> Mythic');
  } finally { d.child.kill(); }

  // migration: an existing db without `spent` gets titles from its paid orders
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-mig-'));
  const tok = crypto.randomBytes(24).toString('hex');
  const hash = crypto.createHash('sha256').update(tok).digest('hex');
  const now = new Date().toISOString();
  fs.writeFileSync(path.join(dir, 'db.json'), JSON.stringify({
    players: { old1: { id: 'old1', name: 'Lama', tokenHash: hash, cash: 0, berlian: 0, houses: [], permanent: [], spent: 99999999 } },
    orders: {
      a: { orderId: 'a', playerId: 'old1', amount: 300000, berlian: 0, status: 'paid', via: 'midtrans', createdAt: now },
      b: { orderId: 'b', playerId: 'old1', amount: 250000, berlian: 0, status: 'paid', via: 'midtrans', createdAt: now },
      c: { orderId: 'c', playerId: 'old1', amount: 1000000, berlian: 0, status: 'pending', mode: 'midtrans', createdAt: now },
      d: { orderId: 'd', playerId: 'old1', amount: 1000000, berlian: 0, status: 'paid', via: 'demo', createdAt: now },
    },
  }));
  const mig = async (port, env) => {
    const child = spawn(process.execPath, [path.join(HERE, 'index.js')], { env: { ...process.env, PORT: String(port), DATA_DIR: dir, ...env }, stdio: 'ignore' });
    try { await waitUp(`http://127.0.0.1:${port}`); return (await call(`http://127.0.0.1:${port}`, 'GET', '/api/me', null, tok)).j.profile; } finally { child.kill(); await sleep(300); }
  };
  let m = await mig(18908, { NODE_ENV: 'production', ALLOW_GUEST: '1', MIDTRANS_SERVER_KEY: FAKE_KEY });
  ok(m && m.spent === 550000 && m.title === 'master', `migration: paid Midtrans orders only -> Rp550.000 Master (got ${m && m.spent})`);
  m = await mig(18908, { NODE_ENV: 'production', ALLOW_GUEST: '1' });
  ok(m && m.spent === 550000 && m.title === 'master', 'live server without key never counts demo orders');
  m = await mig(18908, {});
  ok(m && m.spent === 1550000 && m.title === 'mythic', 'local Mode Demo counts demo orders (testing only)');
}

// ---- GM (the owner's account)
async function testGM() {
  console.log('--- GM (owner account from GM_EMAILS / GM_SUBS)');
  const { GM_TITLE, findTitle } = await import('../game/src/catalog.js');
  ok(findTitle('gm') === GM_TITLE && GM_TITLE.color === '#8b0000', 'catalog: GM title is dark red (#8b0000)');
  ok(findTitle('legend').aura === true && !findTitle('legend').crown && findTitle('mythic').crown === true && !findTitle('mythic').aura, 'effects: Legend soft aura only, Mythic glow + sweep + crown');
  const run = async (port, extraEnv, fn) => {
    const s = startServer(port, { GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_JWKS_URL: 'http://127.0.0.1:18901/certs', ...extraEnv });
    const base = `http://127.0.0.1:${port}`;
    try { await waitUp(base); await fn(base); } finally { s.child.kill(); await sleep(300); }
  };
  const login = (base, claims) => call(base, 'POST', '/api/login/google', { credential: googleToken(claims) });
  const open = (base, t) => new Promise((res) => {
    const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`);
    ws.msgs = [];
    ws.on('message', (d) => ws.msgs.push(JSON.parse(d)));
    ws.on('close', (c) => { ws.code = c; });
    ws.on('open', () => { ws.send(JSON.stringify({ t: 'hello', token: t })); res(ws); });
  });
  const demoTopups = async (base, tok, n) => {
    let last;
    for (let i = 0; i < n; i += 1) {
      const o = await call(base, 'POST', '/api/topup', { packageId: 'b1200' }, tok);
      last = await call(base, 'POST', '/api/topup/demo-confirm', { orderId: o.j.orderId }, tok);
    }
    return last;
  };

  // 1) GM set by email (mixed case, with spaces) and by Google account id
  await run(18909, { GM_EMAILS: ' Bos.Owner@Example.com , other@example.org', GM_SUBS: '3000003' }, async (base) => {
    const bos = await login(base, { sub: '9000009', email: 'bos.owner@example.COM', given_name: 'Bos' });
    ok(bos.status === 200 && bos.j.profile.gm === true && bos.j.profile.title === 'gm', 'GM by email, compared case-insensitively');
    ok(bos.j.profile.houses.length === 4 && bos.j.profile.permanent.includes('paket_senjata'), 'GM profile owns every house and the full weapon pack');
    ok(!('email' in bos.j.profile), 'GM email still never sent to the client');
    const unverified = await login(base, { sub: '9000010', email: 'bos.owner@example.com', email_verified: false, given_name: 'Palsu' });
    ok(unverified.status === 200 && unverified.j.profile.gm === false, 'same email but not Google-verified: not GM');
    const bySub = await login(base, { sub: '3000003', email: 'someone@example.net', given_name: 'Sub' });
    ok(bySub.j.profile.gm === true, 'GM by Google account id (GM_SUBS)');
    const andi = await login(base, { sub: '1000001', email: 'andi@example.com', given_name: 'Andi' });
    ok(andi.j.profile.gm === false && andi.j.profile.title === null, 'normal player is not GM');
    // client can't fake it
    const fake = await call(base, 'POST', '/api/sync', { cash: 100, gm: true, title: 'gm', spent: 9999999 }, andi.j.token);
    ok(fake.j.profile.gm === false && fake.j.profile.title === null, 'client cannot claim GM through /api/sync');
    // GM spend doesn't count; GM outranks Mythic
    const bosTop = await demoTopups(base, bos.j.token, 10);
    ok(bosTop.j.profile.spent === 0 && bosTop.j.profile.title === 'gm' && bosTop.j.profile.berlian === 12000, 'GM top ups: Berlian credited, Rp0 counted for titles, title stays GM');
    const andiTop = await demoTopups(base, andi.j.token, 10);
    ok(andiTop.j.profile.title === 'mythic', 'a normal player with the same Rp1.000.000 gets Mythic (GM stays above)');
    // GM shop: houses/permanent already owned, one-off items free
    ok((await call(base, 'POST', '/api/buy', { itemId: 'villa', currency: 'berlian' }, bos.j.token)).status === 409, 'GM already owns every house');
    const vest = await call(base, 'POST', '/api/buy', { itemId: 'armor' }, bos.j.token);
    ok(vest.status === 200 && vest.j.profile.berlian === 12000, 'GM gets one-off items without spending Berlian');
    // rooms: others see the GM flag; a player can't send gm in their state
    const wa = await open(base, andi.j.token);
    await sleep(200);
    const wb = await open(base, bos.j.token);
    await sleep(300);
    wa.send(JSON.stringify({ t: 's', x: 1, z: 1, gm: true, g: 'gm', id: bos.j.profile.id, n: 'Bos' }));
    wb.send(JSON.stringify({ t: 's', x: 2, z: 2 }));
    await sleep(1200);
    wb.send(JSON.stringify({ t: 'chat', text: 'halo semua' }));
    await sleep(400);
    const snap = [...wa.msgs].reverse().find((m) => m.t === 'snap' && m.p.length === 2);
    const meA = snap && snap.p.find((x) => x.n === 'Andi');
    const meB = snap && snap.p.find((x) => x.n === 'Bos');
    ok(meB && meB.gm === true && meB.g === 'gm', 'room snapshot: GM shows gm:true, title gm');
    ok(meA && meA.gm === false && meA.g === 'mythic' && meA.id === andi.j.profile.id, 'a player sending gm/g/id in their state cannot fake GM or impersonate');
    const chat = wa.msgs.find((m) => m.t === 'chat' && m.text === 'halo semua');
    ok(chat && chat.gm === true && chat.g === 'gm', 'GM chat line carries gm:true + GM badge');
    ok(wa.msgs.some((m) => m.t === 'sys' && m.g === 'gm' && /GM Bos/.test(m.text)), 'GM joining is announced to the room with the GM badge');
    wa.close(); wb.close();
  });

  // 2) no GM env: nobody is GM
  await run(18910, {}, async (base) => {
    const bos = await login(base, { sub: '9000009', email: 'bos.owner@example.com', given_name: 'Bos' });
    ok(bos.status === 200 && bos.j.profile.gm === false && bos.j.profile.title === null, 'no GM_EMAILS / GM_SUBS: nobody is GM');
  });

  // 3) guest mode: guests are never GM, even with GM env set
  const g = startServer(18911, { NODE_ENV: 'production', ALLOW_GUEST: '1', GM_EMAILS: 'bos.owner@example.com', GM_SUBS: '3000003' });
  try {
    const base = 'http://127.0.0.1:18911';
    await waitUp(base);
    const guest = await call(base, 'POST', '/api/guest', { name: 'bos.owner@example.com' });
    ok(guest.status === 200 && guest.j.profile.gm === false, 'guest accounts are never GM');
  } finally { g.child.kill(); await sleep(300); }
}

try {
  await testGM();
  await testTitles();
  await testGoogle();
  await testProductionNoKey();
  await testMidtrans();
  await testDemoAndRooms();
} catch (e) { console.error(e); failures += 1; }
mock.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASS');
process.exit(failures ? 1 : 0);
