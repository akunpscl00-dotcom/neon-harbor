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

// ---- mock Midtrans: Snap create + status API, with a switchable transaction state
const mockState = {};
const mock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const authOk = req.headers.authorization === `Basic ${Buffer.from(`${FAKE_KEY}:`).toString('base64')}`;
    if (!authOk) { res.writeHead(401).end('{}'); return; }
    if (req.method === 'POST' && req.url === '/snap') {
      const j = JSON.parse(body);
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
  const s = startServer(18902, { MIDTRANS_SERVER_KEY: FAKE_KEY, MIDTRANS_SNAP_URL: 'http://127.0.0.1:18901/snap', MIDTRANS_API_URL: 'http://127.0.0.1:18901', NODE_ENV: 'production' });
  try {
    const h = await waitUp(base);
    ok(h.topup === 'midtrans-sandbox', `health reports Sandbox (${h.topup})`);
    const g = await call(base, 'POST', '/api/guest', { name: 'Bos<script>' });
    ok(g.status === 200 && g.j.profile.name === 'Bosscript' && g.j.profile.berlian === 0, 'guest account made, name cleaned, 0 Berlian');
    const tok = g.j.token;
    const t = await call(base, 'POST', '/api/topup', { packageId: 'b550' }, tok);
    ok(t.status === 200 && t.j.mode === 'midtrans' && t.j.redirectUrl.includes('midtrans'), 'top up creates a Snap transaction');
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
    ok(r.status === 200 && me.j.profile.berlian === 550, 'paid + signed notification credits 550 Berlian');
    r = await call(base, 'POST', '/api/midtrans/notification', signed);
    await call(base, 'POST', '/api/midtrans/notification', signed);
    me = await call(base, 'GET', '/api/me', null, tok);
    ok(me.j.profile.berlian === 550, 'repeated notifications credit only once (idempotent)');
    const st = await call(base, 'GET', `/api/topup/${orderId}`, null, tok);
    ok(st.j.status === 'paid', 'order status = paid');
    // someone else's token cannot read the order
    const other = await call(base, 'POST', '/api/guest', { name: 'Lain' });
    ok((await call(base, 'GET', `/api/topup/${orderId}`, null, other.j.token)).status === 404, "other players can't see the order");
    // shop
    let b = await call(base, 'POST', '/api/buy', { itemId: 'paket_senjata', currency: 'berlian' }, tok);
    ok(b.status === 200 && b.j.profile.berlian === 400 && b.j.profile.permanent.includes('paket_senjata'), 'buy Paket Senjata for 150 Berlian');
    b = await call(base, 'POST', '/api/buy', { itemId: 'paket_senjata', currency: 'berlian' }, tok);
    ok(b.status === 409, 'cannot buy a permanent item twice');
    b = await call(base, 'POST', '/api/buy', { itemId: 'rumah', currency: 'berlian' }, tok);
    ok(b.status === 200 && b.j.profile.berlian === 0 && b.j.profile.houses.includes('rumah'), 'buy Rumah Bayview Hill for 400 Berlian');
    b = await call(base, 'POST', '/api/buy', { itemId: 'villa', currency: 'berlian' }, tok);
    ok(b.status === 402, 'not enough Berlian -> refused');
    b = await call(base, 'POST', '/api/buy', { itemId: 'kontrakan', currency: 'cash', cash: 6000 }, tok);
    ok(b.status === 200 && b.j.profile.cash === 1000 && b.j.profile.houses.length === 2, 'buy Kontrakan with $5,000 cash');
    ok((await call(base, 'GET', '/api/me')).status === 401, 'no token -> 401');
    // persistence across restart
    s.child.kill('SIGTERM');
    await sleep(400);
    const s3 = spawn(process.execPath, [path.join(HERE, 'index.js')], { env: { ...process.env, PORT: '18902', DATA_DIR: s.dataDir, MIDTRANS_SERVER_KEY: FAKE_KEY, NODE_ENV: 'production' }, stdio: 'ignore' });
    await waitUp(base);
    me = await call(base, 'GET', '/api/me', null, tok);
    ok(me.status === 200 && me.j.profile.houses.length === 2 && me.j.profile.permanent.length === 1, 'account, houses and items survive a server restart');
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
    ok(c.j.profile.berlian === 100 && (await call(base, 'GET', '/api/me', null, a.j.token)).j.profile.berlian === 100, 'demo pay credits 100 once');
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
    const g = await call(base, 'POST', '/api/guest', { name: 'X' });
    const t = await call(base, 'POST', '/api/topup', { packageId: 'b100' }, g.j.token);
    ok(t.status === 503, 'top up refused');
  } finally { s.child.kill(); }
}

try {
  await testProductionNoKey();
  await testMidtrans();
  await testDemoAndRooms();
} catch (e) { console.error(e); failures += 1; }
mock.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASS');
process.exit(failures ? 1 : 0);
