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
import { testSocial } from './test-social.js';
import { testOM } from './test-om.js';
import { testEmail } from './test-email.js';
import { testAppearance } from './test-appearance.js';
import { testCoGM } from './test-cogm.js';
import { testRoomsAndEntrance } from './test-rooms.js';
import { TOPUP_PACKAGES, PAYMENT_METHODS, PAYMENT_VAT_PCT, topupQuote } from '../game/src/catalog.js';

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
  const child = spawn(process.execPath, [path.join(HERE, 'index.js')], { env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, TOPUP_ALLOW_NO_METHOD: '1', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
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
  const s = startServer(18902, { MIDTRANS_SERVER_KEY: FAKE_KEY, MIDTRANS_SNAP_URL: 'http://127.0.0.1:18901/snap', MIDTRANS_API_URL: 'http://127.0.0.1:18901', NODE_ENV: 'production', ALLOW_GUEST: '1', KOIN_START_ALLOW: '100000' });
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
    // v1.4.2: Indomaret / Alfamart + expiry; pending never grants, expired is closed and stays closed
    ok(['indomaret', 'alfamart', 'shopeepay'].every((x) => ep.includes(x)) && !ep.includes('dana'), `Snap asks for Indomaret + Alfamart; DANA channel off unless MIDTRANS_DANA=1 (${ep.join(',')})`);
    ok(lastSnapBody.expiry && lastSnapBody.expiry.unit === 'hour' && lastSnapBody.expiry.duration === 24, 'Snap expiry = 24 hours (store codes / VA)');
    const hz = await waitUp(base);
    ok(Array.isArray(hz.payments) && hz.payments.includes('indomaret'), 'healthz lists the payment methods for the top-up screen');
    const tk2 = (await call(base, 'POST', '/api/guest', { name: 'Kasir' })).j.token;
    const sig = (id, code, gross) => sha512(`${id}${code}${gross}${FAKE_KEY}`);
    const t2 = await call(base, 'POST', '/api/topup', { packageId: 'b100' }, tk2);
    const id2 = t2.j.orderId;
    const b0 = (await call(base, 'GET', '/api/me', null, tk2)).j.profile.berlian;
    mockState[id2].status = 'pending';
    r = await call(base, 'POST', '/api/midtrans/notification', { order_id: id2, status_code: '201', gross_amount: '10000.00', transaction_status: 'pending', payment_type: 'cstore', signature_key: sig(id2, '201', '10000.00') });
    let s2 = await call(base, 'GET', `/api/topup/${id2}`, null, tk2);
    ok(r.status === 200 && s2.j.status === 'pending' && s2.j.profile.berlian === b0, 'cstore pending (code made, not paid at the cashier yet): no Berlian');
    mockState[id2].status = 'expire';
    r = await call(base, 'POST', '/api/midtrans/notification', { order_id: id2, status_code: '202', gross_amount: '10000.00', transaction_status: 'expire', signature_key: sig(id2, '202', '10000.00') });
    s2 = await call(base, 'GET', `/api/topup/${id2}`, null, tk2);
    ok(r.status === 200 && s2.j.status === 'expire' && s2.j.profile.berlian === b0, 'expired code: order closed, no Berlian');
    mockState[id2].status = 'pending';
    await call(base, 'POST', '/api/midtrans/notification', { order_id: id2, status_code: '201', gross_amount: '10000.00', transaction_status: 'pending', signature_key: sig(id2, '201', '10000.00') });
    s2 = await call(base, 'GET', `/api/topup/${id2}`, null, tk2);
    ok(s2.j.status === 'expire', 'a late pending notification never re-opens a closed order');
    const t3 = await call(base, 'POST', '/api/topup', { packageId: 'b100' }, tk2);
    const id3 = t3.j.orderId;
    mockState[id3].status = 'pending';
    await call(base, 'POST', '/api/midtrans/notification', { order_id: id3, status_code: '201', gross_amount: '10000.00', transaction_status: 'pending', payment_type: 'cstore', signature_key: sig(id3, '201', '10000.00') });
    mockState[id3].status = 'settlement';
    r = await call(base, 'POST', '/api/midtrans/notification', { order_id: id3, status_code: '200', gross_amount: '10000.00', transaction_status: 'settlement', signature_key: sig(id3, '200', '10000.00') });
    s2 = await call(base, 'GET', `/api/topup/${id3}`, null, tk2);
    ok(s2.j.status === 'paid' && s2.j.profile.berlian > b0, `paid at the cashier: pending -> settlement credits Berlian (${b0} -> ${s2.j.profile.berlian})`);
    // shop
    let b = await call(base, 'POST', '/api/buy', { itemId: 'w_uzi', currency: 'berlian' }, tok);
    ok(b.status === 200 && b.j.profile.berlian === 458 && b.j.profile.permanent.includes('w_uzi'), 'buy Uzi for 120 Berlian (578 -> 458)');
    b = await call(base, 'POST', '/api/buy', { itemId: 'w_uzi', currency: 'berlian' }, tok);
    ok(b.status === 409, 'cannot buy a permanent item twice');
    b = await call(base, 'POST', '/api/buy', { itemId: 'rumah', currency: 'berlian' }, tok);
    ok(b.status === 400 && /Koin/.test(b.j.error), 'houses are Koin only (Berlian refused)');
    b = await call(base, 'POST', '/api/buy', { itemId: 'w_pistol', currency: 'berlian', cash: 9999 }, tok);
    ok(b.status === 400, 'Pistol is Koin only (Berlian refused)');
    b = await call(base, 'POST', '/api/buy', { itemId: 'w_shotgun', currency: 'koin', cash: 999999 }, tok);
    ok(b.status === 400, 'Shotgun is Berlian only (Koin refused)');
    b = await call(base, 'POST', '/api/buy', { itemId: 'w_shotgun' }, tok);
    ok(b.status === 200 && b.j.profile.berlian === 58, 'buy Shotgun for 400 Berlian, currency taken from the catalog');
    b = await call(base, 'POST', '/api/buy', { itemId: 'w_sniper' }, tok);
    ok(b.status === 402, 'not enough Berlian -> refused');
    b = await call(base, 'POST', '/api/buy', { itemId: 'rocket5' }, tok);
    ok(b.status === 409, 'Basoka rockets need the Basoka first');
    b = await call(base, 'POST', '/api/buy', { itemId: 'kontrakan', currency: 'koin', cash: 6000 }, tok);
    ok(b.status === 200 && b.j.profile.cash === 1000 && b.j.profile.houses.length === 1, 'buy Kontrakan with 5.000 Koin');
    b = await call(base, 'POST', '/api/buy', { itemId: 'w_pistol', cash: 1400 }, tok);
    ok(b.status === 402 && /Koin/.test(b.j.error), 'Pistol 1.500 Koin: 1.400 Koin is not enough');
    b = await call(base, 'POST', '/api/buy', { itemId: 'w_knife', cash: 1400 }, tok);
    ok(b.status === 200 && b.j.profile.cash === 600 && b.j.profile.permanent.includes('w_knife'), 'Pisau for 800 Koin');
    b = await call(base, 'POST', '/api/buy', { itemId: 'nasi_goreng', cash: 600 }, tok);
    ok(b.status === 200 && b.j.profile.cash === 250, 'food: Nasi Goreng 350 Koin');
    b = await call(base, 'POST', '/api/buy', { itemId: 'ammo_shotgun', cash: 250 }, tok);
    ok(b.status === 200 && b.j.profile.cash === 50, 'ammo: Peluru Shotgun 200 Koin');
    b = await call(base, 'POST', '/api/buy', { itemId: 'ammo_sniper', cash: 9999 }, tok);
    ok(b.status === 409, 'ammo for a gun you do not own is refused');
    b = await call(base, 'POST', '/api/buy', { itemId: 'car_marlin', cash: 6000 }, tok);
    ok(b.status === 200 && b.j.profile.permanent.includes('car_marlin') && b.j.profile.cash === 0, 'car: Marlin Sedan 6.000 Koin, owned');
    b = await call(base, 'POST', '/api/buy', { itemId: 'paket_senjata' }, tok);
    ok(b.status === 400, 'old Paket Senjata Lengkap is gone from the shop');
    // skins: Berlian ONLY (Koin refused on both routes, nothing charged)
    b = await call(base, 'POST', '/api/skin/buy', { id: 'pistol_neon', currency: 'koin', cash: 99999 }, tok);
    ok(b.status === 400 && /Berlian/.test(b.j.error), 'skin with currency Koin is refused');
    b = await call(base, 'POST', '/api/buy', { itemId: 'pistol_neon', currency: 'koin', cash: 99999 }, tok);
    ok(b.status === 400 && /Berlian/.test(b.j.error), 'skin through the normal shop route (Koin) is refused');
    b = await call(base, 'GET', '/api/me', null, tok);
    ok(b.j.profile.berlian === 58 && !b.j.profile.skins.includes('pistol_neon'), 'refused skin buys charged nothing');
    b = await call(base, 'POST', '/api/skin/buy', { id: 'pistol_neon', currency: 'berlian' }, tok);
    ok(b.status === 200 && b.j.profile.berlian === 8 && b.j.profile.skins.includes('pistol_neon') && b.j.profile.skinOn.pistol === 'pistol_neon', 'weapon skin Pistol Neon 50 Berlian, worn');
    b = await call(base, 'POST', '/api/skin/buy', { id: 'ak47_naga' }, tok);
    ok(b.status === 402, 'skin: not enough Berlian');
    b = await call(base, 'POST', '/api/skin/wear', { weapon: 'ak47', id: 'ak47_naga' }, tok);
    ok(b.status === 403, 'cannot wear a skin you do not own');
    ok((await call(base, 'GET', '/api/me')).status === 401, 'no token -> 401');
    // persistence across restart
    s.child.kill('SIGTERM');
    await sleep(400);
    const s3 = spawn(process.execPath, [path.join(HERE, 'index.js')], { env: { ...process.env, PORT: '18902', DATA_DIR: s.dataDir, MIDTRANS_SERVER_KEY: FAKE_KEY, NODE_ENV: 'production', ALLOW_GUEST: '1', KOIN_START_ALLOW: '100000' }, stdio: 'ignore' });
    await waitUp(base);
    me = await call(base, 'GET', '/api/me', null, tok);
    ok(me.status === 200 && me.j.profile.houses.length === 1 && me.j.profile.permanent.length === 5 && me.j.profile.permanent.includes('w_ak47') && me.j.profile.skins.includes('pistol_neon') && me.j.profile.costumes.includes('starter_neon') && me.j.profile.promo.tier === 'starter', 'account, houses, items, promo AK47 + costume survive a server restart');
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
    ok(bos.j.profile.houses.length === 4 && bos.j.profile.permanent.includes('w_bazooka'), 'GM profile owns every house and every weapon');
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
    ok(bosTop.j.profile.spent === 0 && bosTop.j.profile.title === 'gm' && bosTop.j.profile.berlian === 999999 && bosTop.j.profile.unlimited === true, 'GM top ups: wallet shown full, Rp0 counted for titles, title stays GM');
    const andiTop = await demoTopups(base, andi.j.token, 10);
    ok(andiTop.j.profile.title === 'mythic', 'a normal player with the same Rp1.000.000 gets Mythic (GM stays above)');
    // GM shop: houses/permanent already owned, one-off items free
    ok((await call(base, 'POST', '/api/buy', { itemId: 'villa', currency: 'koin' }, bos.j.token)).status === 409, 'GM already owns every house');
    const vest = await call(base, 'POST', '/api/buy', { itemId: 'armor' }, bos.j.token);
    ok(vest.status === 200 && vest.j.price === 0 && vest.j.profile.berlian === 999999, 'GM gets one-off items without spending Berlian');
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
    const meB = snap && snap.p.find((x) => x.n === 'NEWONE');
    ok(meB && meB.gm === true && meB.g === 'gm', 'room snapshot: GM shows gm:true, title gm');
    ok(meA && meA.gm === false && meA.g === 'mythic' && meA.id === andi.j.profile.id, 'a player sending gm/g/id in their state cannot fake GM or impersonate');
    const chat = wa.msgs.find((m) => m.t === 'chat' && m.text === 'halo semua');
    ok(chat && chat.gm === true && chat.g === 'gm', 'GM chat line carries gm:true + GM badge');
    ok(wa.msgs.some((m) => m.t === 'sys' && m.g === 'gm' && /GM NEWONE/.test(m.text)), 'GM joining is announced to the room with the GM badge');
    wa.close(); wb.close();
    // GM owns EVERY catalog item (computed from the catalogue, so new items are included automatically)
    const cat = await import('../game/src/catalog.js');
    const { COSTUMES } = await import('../game/src/costumes.js');
    const all = [...cat.HOUSES.map((h) => h.id), ...cat.PREMIUM_ITEMS.map((i) => i.id), ...COSTUMES.map((c) => c.id), ...cat.WEAPON_SKINS.map((x) => x.id)];
    const gp = (await call(base, 'GET', '/api/me', null, bos.j.token)).j.profile;
    const owned = new Set([...gp.owns, ...gp.houses, ...gp.permanent, ...gp.costumes, ...gp.skins]);
    const missing = all.filter((id) => !owned.has(id) || !gp.owns.includes(id));
    ok(missing.length === 0 && all.length > 60, `GM owns every catalog id (${all.length} ids, missing: ${missing.join(',') || 'none'})`);
    ok(['santa_neon', 'kembang_api', 'pemburu_harta', 'login_setia', 'starter_neon', 'starter_elite'].every((id) => gp.costumes.includes(id)) && ['car_sabre', 'w_bazooka', 'grenade5', 'rocket5', 'nasi_goreng'].every((id) => gp.permanent.includes(id)) && gp.skins.includes('bazooka_naga'), 'GM: event costumes, cars, Basoka, Granat, rockets, food, skins');
    ok((await call(base, 'POST', '/api/skin/wear', { weapon: 'sniper', id: 'sniper_emas' }, bos.j.token)).status === 200, 'GM can wear any skin without buying');
    // maintenance: GM toggle with a warning countdown, then non-GM logins blocked, GM still allowed
    ok((await call(base, 'POST', '/api/maintenance', { on: true }, andi.j.token)).status === 403, 'maintenance: only GM can start it');
    const wa2 = await open(base, andi.j.token);
    await sleep(300);
    let mt = await call(base, 'POST', '/api/maintenance', { on: true, minutes: 1, message: 'Update event', durationMin: 30 }, bos.j.token);
    await sleep(1300);
    ok(mt.status === 200 && mt.j.maintenance.on && !mt.j.maintenance.active && wa2.msgs.some((m) => m.t === 'maint' && !m.kick && m.maintenance.startsAt > Date.now()), 'maintenance with 1 min warning: online players get a countdown, not kicked yet');
    ok((await call(base, 'GET', '/api/me', null, andi.j.token)).status === 200, 'during the warning players can still play');
    mt = await call(base, 'POST', '/api/maintenance', { on: true, minutes: 0, message: 'Update event', durationMin: 30 }, bos.j.token);
    await sleep(1300);
    ok(wa2.code === 4006 && wa2.msgs.some((m) => m.kick), 'maintenance starts: non-GM online players are saved and disconnected (4006)');
    const h = await (await fetch(`${base}/api/health`)).json();
    ok(h.maintenance.active && h.maintenance.message === 'Update event' && h.maintenance.endsAt > Date.now(), 'health shows maintenance message + estimated end');
    const blocked = await login(base, { sub: '1000001', email: 'andi@example.com', given_name: 'Andi' });
    ok(blocked.status === 503 && blocked.j.maintenance.active, 'maintenance blocks a non-GM login');
    ok((await call(base, 'GET', '/api/me', null, andi.j.token)).status === 503, 'maintenance blocks non-GM API calls');
    const gmIn = await login(base, { sub: '9000009', email: 'bos.owner@example.COM', given_name: 'Bos' });
    ok(gmIn.status === 200 && gmIn.j.profile.gm, 'GM can still log in during maintenance');
    const wgm = await open(base, gmIn.j.token);
    await sleep(300);
    ok(wgm.msgs.some((m) => m.t === 'welcome'), 'GM can still go online during maintenance');
    wgm.close();
    mt = await call(base, 'POST', '/api/maintenance', { on: false }, bos.j.token);
    ok(mt.j.maintenance.on === false && (await login(base, { sub: '1000001', email: 'andi@example.com', given_name: 'Andi' })).status === 200, 'maintenance off: players can log in again');
  });

  // env MAINTENANCE=1 (forced on at deploy)
  await run(18913, { MAINTENANCE: '1', MAINTENANCE_MSG: 'Pasang update 1.2.0', MAINTENANCE_END: '2026-12-05T10:00', GM_EMAILS: 'bos.owner@example.com' }, async (base) => {
    const h = await (await fetch(`${base}/api/health`)).json();
    ok(h.maintenance.active && h.maintenance.message === 'Pasang update 1.2.0' && h.maintenance.endsAt === Date.parse('2026-12-05T10:00:00+07:00'), 'env MAINTENANCE=1: on, with message and end time (WIB)');
    ok((await login(base, { sub: '1000001', email: 'andi@example.com', given_name: 'Andi' })).status === 503, 'env maintenance blocks players');
    ok((await login(base, { sub: '9000009', email: 'bos.owner@example.com', given_name: 'Bos' })).status === 200, 'env maintenance: GM still gets in');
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


// ---- promo top up pertama, bonus top up biasa, events, shop rules (Mode Demo, local)
async function testEvents() {
  console.log('--- Promo top up pertama + bonus biasa + events (Mode Demo)');
  const cat = await import('../game/src/catalog.js');
  const { WEAPONS, WEAPON_ORDER, power } = await import('../game/src/config.js');
  const { announce, upcoming, EVENT_CONFIG, wibTime } = await import('./events.js');
  // catalogue rules
  ok(cat.regularBonusPct(10000) === 2 && cat.regularBonusPct(50000) === 2 && cat.regularBonusPct(50001) === 3 && cat.regularBonusPct(99999) === 3 && cat.regularBonusPct(100000) === 5 && cat.regularBonusPct(500000) === 5 && cat.regularBonusPct(500001) === 10 && cat.regularBonusPct(1000000) === 10, 'regular bonus tiers: <=50rb 2%, 50.001-99.999 3%, 100rb-500rb 5%, >500rb 10%');
  ok(!cat.promoTierFor(10000) && cat.promoTierFor(16000).id === 'pemula' && cat.promoTierFor(49999).id === 'pemula' && cat.promoTierFor(50000).id === 'starter' && cat.promoTierFor(75000).id === 'starter' && cat.promoTierFor(100000).id === 'elite' && cat.promoTierFor(1000000).id === 'elite', 'promo tiers by amount (Rp10.000 none)');
  ok(!cat.TITLES.some((t) => /novice/i.test(t.id + t.name)) && !JSON.stringify(cat.FIRST_TOPUP_PROMO).match(/novice/i), 'no NOVICE title anywhere');
  ok(cat.findTitle('newbie').plain === true && cat.titleRank('newbie') === -1, 'NEWBIE: plain grey tag, below ELITE');
  ok(cat.TOPUP_PACKAGES.map((p) => `${p.price}:${p.berlian}`).join() === '10000:100,16000:160,50000:550,75000:850,100000:1200,1000000:13000', 'packs 10rb/16rb/50rb/75rb/100rb/1jt');
  // shop rules: one table, one currency per item, Koin weapons = Pisau + Pistol only, rockets Berlian
  const koinWeapons = cat.PREMIUM_ITEMS.filter((i) => i.cat === 'senjata' && i.koin != null).map((i) => i.weapons[0]).sort().join();
  ok(koinWeapons === 'knife,pistol', `Koin weapons are only Pisau + Pistol (${koinWeapons})`);
  ok(cat.PREMIUM_ITEMS.every((i) => (i.koin != null) !== (i.berlian != null)), 'every shop item has exactly one price (Koin or Berlian)');
  ok(cat.findPremium('w_knife').koin === 800 && cat.findPremium('w_pistol').koin === 1500 && cat.findPremium('rocket5').berlian === 50 && cat.findPremium('grenade5').berlian === 40 && cat.findPremium('w_bazooka').berlian === 600, 'draft prices: Pisau 800 Koin, Pistol 1.500 Koin, Granat 40, Basoka 600, Roket 50 Berlian');
  ok(cat.PREMIUM_ITEMS.filter((i) => i.cat === 'peluru' && i.koin != null).every((i) => !i.ammo.bazooka), 'Koin ammo never includes Basoka rockets');
  ok(cat.HOUSES.every((h) => h.cash > 0 && h.berlian === undefined) && cat.PREMIUM_ITEMS.filter((i) => i.cat === 'mobil' || i.cat === 'makanan').every((i) => i.koin != null), 'houses, cars and food: Koin only');
  ok(!cat.findPremium('paket_senjata'), 'Paket Senjata Lengkap removed');
  ok(cat.WEAPON_SKINS.every((x) => x.berlian >= 50 && x.berlian <= 300) && cat.WEAPON_SKINS.length >= 21, `weapon skins 50-300 Berlian (${cat.WEAPON_SKINS.length})`);
  ok(WEAPON_ORDER.every((w) => cat.WEAPON_SKINS.filter((x) => x.weapon === w).length === cat.SKIN_STYLES.length) && cat.SKIN_STYLES.length >= 7, `every weapon (Pukulan .. Basoka, Granat too) has all ${cat.SKIN_STYLES.length} skin styles`);
  ok(cat.WEAPON_SKINS.every((x) => x.koin === undefined && x.berlian > 0), 'skins have a Berlian price only (no Koin price)');
  ok(cat.SKIN_STYLES.every((st) => st.berlian <= cat.SKIN_STYLES.find((x) => x.key === 'naga').berlian) && cat.SKIN_STYLES.find((x) => x.key === 'naga').fx === 3, 'Naga is the top skin (300, full effects)');
  const cfg = await import('../game/src/config.js');
  ok(WEAPON_ORDER.filter((w) => !WEAPONS[w].melee).every((w) => WEAPONS[w].mag >= 1 && WEAPONS[w].reload > 0) && cfg.maxHit('shotgun') === 24 * 8 * 1.25 && cfg.maxHit('sniper') === 600 && cfg.falloffAt('pistol', 10) === 1 && cfg.falloffAt('pistol', 200) === 0.6, 'mags, reloads, falloff and per-weapon hit caps');
  ok(!Object.values(WEAPONS).some((w) => Object.keys(w).some((k) => /skin/i.test(k))), 'no weapon stat depends on a skin (cosmetic only)');
  const order = ['fists', 'knife', 'pistol', 'uzi', 'ak47', 'shotgun', 'grenade', 'bazooka'];
  ok(WEAPON_ORDER.join() === 'fists,knife,pistol,uzi,ak47,shotgun,sniper,grenade,bazooka' && order.every((id, i) => i === 0 || power(id) > power(order[i - 1])) && power('sniper') > power('ak47') && power('sniper') < power('grenade') && WEAPONS.sniper.tier === WEAPONS.shotgun.tier && WEAPONS.sniper.scope, `weapons weak -> strong: ${order.map((id) => `${id}=${Math.round(power(id))}`).join(' ')} sniper=${Math.round(power('sniper'))}`);
  // H-5 announcements
  const natal = EVENT_CONFIG.season.claims.find((c) => c.id === 'natal');
  ok(!announce(natal, wibTime('2026-12-14T23:59')).soon && announce(natal, wibTime('2026-12-15T00:00')).soon && !announce(natal, wibTime('2026-12-15T00:00')).active && announce(natal, wibTime('2026-12-20T00:00')).active, 'Natal announced from 15 Dec WIB (H-5), active 20 Dec');
  ok(upcoming(wibTime('2026-12-16T12:00')).some((u) => u.id === 'natal' && u.startsIn === wibTime('2026-12-20T00:00') - wibTime('2026-12-16T12:00')) && !upcoming(wibTime('2026-12-10T12:00')).some((u) => u.id === 'natal'), 'upcoming list with countdown only inside H-5');

  const s = startServer(18912, { DEV_CLOCK: '1' });
  const base = 'http://127.0.0.1:18912';
  try {
    await waitUp(base);
    const topup = async (tok, pack) => {
      const o = await call(base, 'POST', '/api/topup', { packageId: pack }, tok);
      return call(base, 'POST', '/api/topup/demo-confirm', { orderId: o.j.orderId }, tok);
    };
    const guest = async (n) => (await call(base, 'POST', '/api/guest', { name: n })).j.token;
    // A: Rp10.000 first (no promo), then Rp16.000 gets the promo pemula
    const a = await guest('A');
    let r = await topup(a, 'b100');
    ok(r.j.profile.berlian === 102 && !r.j.profile.promo.claimed && r.j.profile.title === null, 'first top up Rp10.000: no promo (100 + 2% regular = 102)');
    r = await topup(a, 'b160');
    ok(r.j.profile.berlian === 270 && r.j.profile.promo.tier === 'pemula' && r.j.profile.title === 'newbie' && r.j.profile.permanent.includes('w_uzi'), 'promo Rp16.000: NEWBIE + UZI + 5% (160+8)');
    // B: Rp50.000 first -> starter, then later top ups get the regular bonus, not the promo again
    const b = await guest('B');
    r = await topup(b, 'b550');
    ok(r.j.profile.berlian === 578 && r.j.profile.promo.tier === 'starter' && r.j.profile.title === 'newbie' && r.j.profile.permanent.includes('w_ak47') && r.j.profile.costumes.includes('starter_neon') && r.j.profile.costume === 'starter_neon', 'promo Rp50.000: NEWBIE + Starter Neon + AK47 + 5% (550+28)');
    r = await topup(b, 'b550');
    ok(r.j.profile.berlian === 578 + 561 && r.j.profile.promo.tier === 'starter', 'second top up Rp50.000: regular +2% (550+11), promo not repeated');
    r = await topup(b, 'b850');
    ok(r.j.profile.berlian === 1139 + 876, 'Rp75.000 later: +3% (850+26)');
    r = await topup(b, 'b1200');
    ok(r.j.profile.berlian === 2015 + 1260 && r.j.profile.title === 'pro', `Rp100.000 later: +5% (1200+60); total Rp275.000 -> PRO overrides NEWBIE (${r.j.profile.berlian} ${r.j.profile.title} ${r.j.profile.spent})`);
    // duplicate confirmation of the same order credits once
    const o = await call(base, 'POST', '/api/topup', { packageId: 'b13000' }, b);
    await call(base, 'POST', '/api/topup/demo-confirm', { orderId: o.j.orderId }, b);
    r = await call(base, 'POST', '/api/topup/demo-confirm', { orderId: o.j.orderId }, b);
    const meB = (await call(base, 'GET', '/api/me', null, b)).j.profile;
    ok(meB.berlian === 3275 + 14300 && meB.title === 'mythic', 'Rp1.000.000 later: +10% (13000+1300), duplicate confirm credited once, MYTHIC');
    // C: Rp100.000 first -> elite
    const c = await guest('C');
    r = await topup(c, 'b1200');
    ok(r.j.profile.berlian === 1380 && r.j.profile.promo.tier === 'elite' && r.j.profile.title === 'elite' && r.j.profile.costumes.includes('starter_elite') && r.j.profile.permanent.includes('w_ak47'), 'promo Rp100.000: ELITE + Starter Neon Elite + AK47 + 15% (1200+180)');
    // D: Rp1.000.000 first -> elite promo, MYTHIC shown
    const d = await guest('D');
    r = await topup(d, 'b13000');
    ok(r.j.profile.berlian === 14950 && r.j.profile.promo.tier === 'elite' && r.j.profile.title === 'mythic', 'first top up Rp1.000.000: elite promo +15% (13000+1950), shows MYTHIC');
    // E: Rp75.000 first -> starter
    const e = await guest('E');
    r = await topup(e, 'b850');
    ok(r.j.profile.berlian === 893 && r.j.profile.promo.tier === 'starter', 'promo Rp75.000 counts as the Rp50.000 tier (850+43)');
    // costumes: buy + wear, event-only refused
    r = await call(base, 'POST', '/api/costume/buy', { id: 'neon_ronin' }, e);
    ok(r.status === 200 && r.j.profile.berlian === 643 && r.j.profile.costumes.includes('neon_ronin'), 'buy costume Neon Ronin 250 Berlian');
    r = await call(base, 'POST', '/api/costume/buy', { id: 'santa_neon' }, e);
    ok(r.status !== 200, 'event costume Santa Neon is not for sale');
    r = await call(base, 'POST', '/api/costume/wear', { id: 'santa_neon' }, e);
    ok(r.status === 403, 'cannot wear a costume you do not own');
    r = await call(base, 'POST', '/api/costume/wear', { id: 'neon_ronin' }, e);
    ok(r.status === 200 && r.j.profile.costume === 'neon_ronin', 'wear Neon Ronin');
    // Panduan Misi: dismiss state saved per account
    r = await call(base, 'GET', '/api/me', null, e);
    ok(r.j.profile.guide && r.j.profile.guide.auto === true && r.j.profile.guide.tour === false, 'new account: Panduan Misi opens on entering, walkthrough not done yet');
    r = await call(base, 'POST', '/api/guide', { auto: false, tour: true }, e);
    ok(r.status === 200 && r.j.guide.auto === false && r.j.guide.tour === true, 'guide: hide on entering + walkthrough done saved');
    r = await call(base, 'POST', '/api/guide', { auto: true }, e);
    const gMe = (await call(base, 'GET', '/api/me', null, e)).j.profile.guide;
    ok(gMe.auto === true && gMe.tour === true, 'guide: partial update keeps the other flag (per account, on the server)');
    // login 7 days: one claim per WIB day
    await call(base, 'POST', '/api/dev/clock', { at: '2026-12-05T08:00:00+07:00' });
    r = await call(base, 'POST', '/api/events/login', {}, a);
    ok(r.status === 200 && r.j.day === 1 && r.j.grant.cash === 500, 'login day 1: 500 Koin');
    r = await call(base, 'POST', '/api/events/login', {}, a);
    ok(r.status === 409, 'second claim the same day refused');
    await call(base, 'POST', '/api/dev/clock', { at: '2026-12-06T08:00:00+07:00' });
    r = await call(base, 'POST', '/api/events/login', {}, a);
    ok(r.status === 200 && r.j.day === 2 && r.j.grant.berlian === 5, 'next WIB day: day 2 (5 Berlian)');
    for (const day of ['07', '08', '09', '10', '11']) { await call(base, 'POST', '/api/dev/clock', { at: `2026-12-${day}T08:00:00+07:00` }); r = await call(base, 'POST', '/api/events/login', {}, a); }
    ok(r.j.day === 7 && r.j.profile.costumes.includes('login_setia'), 'day 7: Login Setia costume');
    await call(base, 'POST', '/api/dev/clock', { at: '2026-12-13T08:00:00+07:00' });
    r = await call(base, 'POST', '/api/events/login', {}, a);
    ok(r.j.day === 1, 'missed a day: streak starts again at day 1');
    // season + H-5 in the panel
    let ev = (await call(base, 'GET', '/api/events', null, a)).j.events;
    ok(!ev.season.claims.some((x) => x.id === 'natal') && !ev.season.decor, '13 Dec: Natal not announced yet, no decor');
    await call(base, 'POST', '/api/dev/clock', { at: '2026-12-16T10:00:00+07:00' });
    ev = (await call(base, 'GET', '/api/events', null, a)).j.events;
    ok(ev.season.claims.some((x) => x.id === 'natal' && x.soon && !x.active) && ev.upcoming.some((u) => u.id === 'season'), '16 Dec: Natal & Tahun Baru "Segera hadir" (H-5)');
    ok((await call(base, 'POST', '/api/events/season', { id: 'natal' }, a)).status === 409, 'Natal costume not claimable before 20 Dec');
    await call(base, 'POST', '/api/dev/clock', { at: '2026-12-24T20:00:00+07:00' });
    ev = (await call(base, 'GET', '/api/events', null, a)).j.events;
    r = await call(base, 'POST', '/api/events/season', { id: 'natal' }, a);
    ok(ev.season.decor && r.status === 200 && r.j.profile.costumes.includes('santa_neon'), '24 Dec: decor on, Santa Neon claimed');
    ok((await call(base, 'POST', '/api/events/season', { id: 'natal' }, a)).status === 409, 'Santa Neon only once');
    ok(!ev.topupBonus.enabled, 'Event Bonus Top Up disabled by default');
    // GM-only: a normal player can't use GM commands or maintenance
    ok((await call(base, 'POST', '/api/maintenance', { on: true }, a)).status === 403, 'maintenance toggle is GM only');
    const ws = await new Promise((res) => {
      const w = new WebSocket(`${base.replace('http', 'ws')}/ws`);
      w.msgs = [];
      w.on('message', (x) => w.msgs.push(JSON.parse(x)));
      w.on('open', () => { w.send(JSON.stringify({ t: 'hello', token: a })); res(w); });
    });
    await sleep(300);
    ws.send(JSON.stringify({ t: 'gm', op: 'gift', to: 'room', kind: 'berlian', amount: 999 }));
    ws.send(JSON.stringify({ t: 'gm', op: 'announce', text: 'palsu' }));
    await sleep(400);
    const res = ws.msgs.filter((m) => m.t === 'gmres');
    ok(res.length === 2 && res.every((m) => m.error === 'khusus GM') && !ws.msgs.some((m) => m.t === 'announce'), 'GM commands from a normal player are refused');
    ws.close();
    // shop items can't be bought with a forged currency/price
    r = await call(base, 'POST', '/api/buy', { itemId: 'senjata_uzi' }, e);
    ok(r.status === 400 || r.status === 403, 'old gift ids are not for sale');
  } finally { s.child.kill(); await sleep(300); }
}

// v1.4.2 (Bos 5 Des 00:11): player picks a way to pay and pays pack price + admin fee; owner nets the pack price
async function testAdminFee() {
  // fee math, every pack x every method
  let allNet = true; let allRound = true; let allSane = true;
  for (const pack of TOPUP_PACKAGES) for (const m of PAYMENT_METHODS) {
    const q = topupQuote(pack.price, m.id);
    const cost = m.flat ? (m.flat * (100 + PAYMENT_VAT_PCT)) / 100 : q.total * (m.pct * (m.vatIncl ? 100 : 100 + PAYMENT_VAT_PCT)) / 10000;
    if (!(q.total - cost >= pack.price - 1e-6)) allNet = false;
    if (q.total % 100 !== 0 || q.fee !== q.total - q.price || q.price !== pack.price) allRound = false;
    if (q.fee < 0 || q.fee > cost + 100) allSane = false;
  }
  ok(allNet, 'admin fee: for every pack and method the owner nets at least the pack price');
  ok(allRound, 'admin fee: totals rounded up to Rp100, fee = total - price');
  ok(allSane, 'admin fee: fee is never more than the cost + Rp100 rounding');
  ok(topupQuote(16000, 'alfamart').total === 21600 && topupQuote(16000, 'indomaret').total === 21600, 'Rp16.000 via Alfamart/Indomaret = Rp21.600 (5.000 + PPN 11%, rounded up)');
  ok(topupQuote(16000, 'qris').total === 16200 && topupQuote(10000, 'va').total === 14500 && topupQuote(100000, 'gopay').total === 102100, 'QRIS / VA / GoPay totals as in the fee table');
  ok(topupQuote(16000, 'nope') === null && topupQuote(0, 'qris') === null, 'unknown method / bad price: no quote');

  const port = 18911; const base = `http://127.0.0.1:${port}`;
  const s = startServer(port, { MIDTRANS_SERVER_KEY: FAKE_KEY, MIDTRANS_SNAP_URL: 'http://127.0.0.1:18901/snap', MIDTRANS_API_URL: 'http://127.0.0.1:18901', NODE_ENV: 'production', ALLOW_GUEST: '1', TOPUP_ALLOW_NO_METHOD: '0' });
  try {
    const h = await waitUp(base);
    ok(Array.isArray(h.methods) && h.methods.some((m) => m.id === 'alfamart') && !h.methods.some((m) => m.id === 'dana'), 'healthz lists the pickable methods (DANA hidden without MIDTRANS_DANA=1)');
    const tok = (await call(base, 'POST', '/api/guest', { name: 'Pembeli' })).j.token;
    let r = await call(base, 'POST', '/api/topup', { packageId: 'b160' }, tok);
    ok(r.status === 400, 'live server: top up without a picked method is refused');
    r = await call(base, 'POST', '/api/topup', { packageId: 'b160', method: 'dana' }, tok);
    ok(r.status === 400, 'DANA refused while MIDTRANS_DANA is off');
    r = await call(base, 'POST', '/api/topup', { packageId: 'b160', method: 'alfamart', total: 16000, fee: 0 }, tok);
    ok(r.status === 200 && r.j.price === 16000 && r.j.fee === 5600 && r.j.total === 21600 && r.j.method === 'alfamart', `Rp16.000 via Alfamart: server quote 16.000 + 5.600 = 21.600, client total ignored (${r.j.total})`);
    const sb = lastSnapBody;
    const sum = sb.item_details.reduce((a, i) => a + i.price * i.quantity, 0);
    ok(sb.transaction_details.gross_amount === 21600 && sum === 21600 && sb.item_details.length === 2 && /Biaya admin Alfamart/.test(sb.item_details[1].name), 'Snap gross = total, item lines (paket + Biaya admin) add up to it');
    ok(sb.enabled_payments.length === 1 && sb.enabled_payments[0] === 'alfamart', 'Snap opens only the picked method');
    const id = r.j.orderId;
    const note = (oid, gross, code = '200', st = 'settlement', extra = {}) => call(base, 'POST', '/api/midtrans/notification', { order_id: oid, status_code: code, gross_amount: `${gross}.00`, transaction_status: st, signature_key: sha512(`${oid}${code}${gross}.00${FAKE_KEY}`), ...extra });
    mockState[id].status = 'settlement';
    r = await note(id, 16000);
    ok(r.status === 400, 'notification for the pack price only (fee missing) is rejected');
    r = await note(id, 21600, '200', 'settlement', { payment_type: 'cstore' });
    let me = (await call(base, 'GET', '/api/me', null, tok)).j.profile;
    ok(r.status === 200 && me.berlian === 168 && me.spent === 16000, `paid 21.600: 160 + 8 promo (5% of the pack), spent counts the pack price 16.000 not the fee (${me.berlian}, ${me.spent})`);
    const st = (await call(base, 'GET', `/api/topup/${id}`, null, tok)).j;
    ok(st.status === 'paid' && st.price === 16000 && st.fee === 5600 && st.total === 21600 && st.method === 'alfamart', 'order keeps price, fee, total and method');
    r = await call(base, 'POST', '/api/topup', { packageId: 'b1200', method: 'qris' }, tok);
    ok(r.j.total === 100800 && lastSnapBody.enabled_payments.join() === 'other_qris', 'Rp100.000 via QRIS = 100.800, only QRIS opened');
    const id2 = r.j.orderId;
    mockState[id2].status = 'settlement';
    await note(id2, 100800, '200', 'settlement', { payment_type: 'gopay' });
    me = (await call(base, 'GET', '/api/me', null, tok)).j.profile;
    ok(me.berlian === 168 + 1200 + 60 && me.spent === 116000 && me.title === 'elite', `regular bonus +5% from the pack price, Rp116.000 -> Elite; paid via another QR wallet still credits (${me.berlian}, ${me.spent})`);
    r = await call(base, 'POST', '/api/topup', { packageId: 'b100', method: 'va' }, tok);
    ok(r.j.total === 14500 && ['bca_va', 'bni_va', 'bri_va', 'permata_va', 'echannel'].every((x) => lastSnapBody.enabled_payments.includes(x)) && lastSnapBody.enabled_payments.length === 5, 'Transfer Bank (VA): Rp10.000 -> 14.500, bank VA list only');
  } finally { s.child.kill(); await sleep(300); }
  const port2 = 18912; const base2 = `http://127.0.0.1:${port2}`;
  const s2 = startServer(port2, { MIDTRANS_SERVER_KEY: FAKE_KEY, MIDTRANS_SNAP_URL: 'http://127.0.0.1:18901/snap', MIDTRANS_API_URL: 'http://127.0.0.1:18901', NODE_ENV: 'production', ALLOW_GUEST: '1', TOPUP_ALLOW_NO_METHOD: '0', MIDTRANS_DANA: '1' });
  try {
    const h = await waitUp(base2);
    const tok = (await call(base2, 'POST', '/api/guest', { name: 'Dana' })).j.token;
    const r = await call(base2, 'POST', '/api/topup', { packageId: 'b550', method: 'dana' }, tok);
    ok(h.methods.some((m) => m.id === 'dana') && r.status === 200 && r.j.total === topupQuote(50000, 'dana').total && lastSnapBody.enabled_payments.join() === 'dana', `MIDTRANS_DANA=1: DANA pickable, 1.5% + PPN (${r.j.total})`);
  } finally { s2.child.kill(); await sleep(300); }
}

try {
  await testEmail(ok, { call, waitUp, googleToken, CLIENT_ID });
  await testAppearance(ok, { call, waitUp, startServer });
  await testCoGM(ok, { call, waitUp, startServer, googleToken, CLIENT_ID });
  await testRoomsAndEntrance(ok, { call, waitUp, startServer, googleToken, CLIENT_ID });
  await testSocial(ok);
  await testOM(ok);
  await testEvents();
  await testGM();
  await testTitles();
  await testGoogle();
  await testProductionNoKey();
  await testMidtrans();
  await testAdminFee();
  await testDemoAndRooms();
} catch (e) { console.error(e); failures += 1; }
mock.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASS');
process.exit(failures ? 1 : 0);
