// Pilih Server (10 channels "Server 1-1".."1-10") + "masuk kota" entrance tiers/throttle (v1.4.2).
import { WebSocket } from 'ws';
import { entranceTier, entranceMessage, ENTRANCE_THROTTLE_MS } from './entrance.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function testRoomsAndEntrance(ok, { call, waitUp, startServer, googleToken, CLIENT_ID }) {
  console.log('--- Masuk kota (efek per gelar)');
  ok(entranceTier({ gm: true, coGm: 2, title: 'mythic' }) === 'gm', 'entrance: GM beats Co-GM/MYTHIC');
  ok(entranceTier({ coGm: 1, title: 'mythic' }) === 'cogm', 'entrance: Co-GM beats MYTHIC');
  ok(entranceTier({ title: 'mythic' }) === 'mythic' && entranceTier({ title: 'legend' }) === 'legend', 'entrance: MYTHIC / LEGEND tiers');
  ok(['master', 'pro', 'elite', 'newbie', null].every((t) => entranceTier({ title: t }) === 'plain') && entranceTier({}) === 'plain', 'entrance: below LEGEND (none/NEWBIE/ELITE/PRO/MASTER) = plain name-only toast');
  const last = new Map();
  const t0 = 1_000_000;
  let r = entranceMessage({ id: 'a', name: 'NEWONE', tier: 'gm', title: 'gm' }, last, t0);
  ok(r.fancy && r.msg.ent === 'gm' && r.msg.text === 'GM NEWONE Memasuki Kota' && r.msg.g === 'gm', 'GM entrance: fancy, "GM NEWONE Memasuki Kota"');
  r = entranceMessage({ id: 'a', name: 'NEWONE', tier: 'gm', title: 'gm' }, last, t0 + 60_000);
  ok(!r.fancy && !r.msg.ent && /Memasuki Kota/.test(r.msg.text), 'reconnect within 10 min: plain line, no effect');
  r = entranceMessage({ id: 'a', name: 'NEWONE', tier: 'gm', title: 'gm' }, last, t0 + ENTRANCE_THROTTLE_MS + 1);
  ok(r.fancy && r.msg.ent === 'gm', 'after 10 min the effect plays again');
  r = entranceMessage({ id: 'b', name: 'Ratih', tier: 'plain', title: 'master' }, last, t0);
  ok(r.fancy && r.msg.ent === 'plain' && r.msg.text === 'Ratih Memasuki Kota' && !r.msg.g, 'below LEGEND: toast "Ratih Memasuki Kota", no title tag/colour');
  r = entranceMessage({ id: 'b', name: 'Ratih', tier: 'plain', title: 'master' }, last, t0 + 60_000);
  ok(!r.fancy && !r.msg.ent && r.msg.text === 'Ratih Memasuki Kota', 'plain toast also throttled 10 min (chat line only on reconnect)');
  r = entranceMessage({ id: 'c', name: 'Rudi', tier: 'cogm', title: 'cogm2', coGm: 2 }, last, t0);
  ok(r.fancy && r.msg.ent === 'cogm' && r.msg.text === 'Co-GM2 Rudi Memasuki Kota', 'Co-GM entrance text + tier');
  ok(r.msg.k === 2, 'Co-GM entrance carries its number (WAKIL GM 2 kicker)');

  console.log('--- Pilih Server (Server 1-1 .. 1-10)');
  const port = 18981;
  const s = startServer(port, { GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_JWKS_URL: 'http://127.0.0.1:18901/certs', GM_EMAILS: 'owner@example.com', ROOM_SIZE_TEST: '2', SERVER_REGION_LABEL: 'Asia (Singapura)' });
  const base = `http://127.0.0.1:${port}`;
  const login = (claims) => call(base, 'POST', '/api/login/google', { credential: googleToken(claims) });
  const open = (tok, room) => new Promise((res) => {
    const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`);
    ws.msgs = [];
    ws.on('message', (d) => ws.msgs.push(JSON.parse(d)));
    ws.on('close', (c) => { ws.code = c; });
    ws.on('open', () => { ws.send(JSON.stringify({ t: 'hello', token: tok, ...(room ? { room } : {}) })); res(ws); });
  });
  const welcome = async (ws) => { for (let i = 0; i < 40; i += 1) { const m = ws.msgs.find((x) => x.t === 'welcome'); if (m) return m; if (ws.code) return null; await sleep(50); } return null; };
  const socks = [];
  try {
    await waitUp(base);
    let rr = await call(base, 'GET', '/api/rooms');
    ok(rr.status === 200 && rr.j.region === 'Asia (Singapura)' && rr.j.channels.length === 10 && rr.j.channels[0].name === 'Server 1-1' && rr.j.channels[9].name === 'Server 1-10', '/api/rooms: no login needed, 10 fixed channels Server 1-1..1-10');
    ok(rr.j.channels.every((c) => c.players === 0 && c.status === 'sepi') && !JSON.stringify(rr.j).includes('@'), '/api/rooms: counts only, all empty = sepi, no names/emails');
    const ps = [];
    for (let i = 0; i < 5; i += 1) ps.push(await login({ sub: `r${i}`, email: `r${i}@example.com`, given_name: `Pemain${i}` }));
    const w0 = await open(ps[0].j.token, '1-3'); socks.push(w0);
    let m = await welcome(w0);
    ok(m && m.room === '1-3', 'joining a chosen server (1-3) puts you there');
    const pong = await (async () => { w0.send(JSON.stringify({ t: 'ping', c: 123.5 })); for (let i = 0; i < 20; i += 1) { const x = w0.msgs.find((y) => y.t === 'pong'); if (x) return x; await sleep(50); } return null; })();
    ok(pong && pong.c === 123.5, 'ping/pong echo for the ping indicator');
    const w1 = await open(ps[1].j.token, '1-3'); socks.push(w1);
    m = await welcome(w1);
    ok(m && m.room === '1-3', 'second player joins 1-3 (now full at test size 2)');
    rr = await call(base, 'GET', '/api/rooms');
    const c3 = rr.j.channels.find((c) => c.id === '1-3');
    ok(c3.players === 2 && c3.status === 'penuh', '/api/rooms shows 1-3 as 2/2 penuh');
    const w2 = await open(ps[2].j.token, '1-3'); socks.push(w2);
    m = await welcome(w2);
    await sleep(200);
    ok(!m && w2.code === 4009 && w2.msgs.some((x) => x.t === 'full' && /penuh/.test(x.error)), 'a full chosen server refuses a normal player (close 4009 + message)');
    const w3 = await open(ps[3].j.token, 'auto'); socks.push(w3);
    m = await welcome(w3);
    ok(m && m.room === '1-1', 'Otomatis fills Server 1-1 first');
    const w4 = await open(ps[4].j.token, 'zz'); socks.push(w4);
    m = await welcome(w4);
    ok(m && m.room === '1-1', 'unknown server id falls back to Otomatis');
    const gm = await login({ sub: 'gm1', email: 'owner@example.com', given_name: 'Bos' });
    const wg = await open(gm.j.token, '1-3'); socks.push(wg);
    m = await welcome(wg);
    ok(m && m.room === '1-3', 'GM can enter a full server');
    await sleep(300);
    const seen = w0.msgs.find((x) => x.t === 'sys' && x.ent === 'gm');
    ok(seen && /GM NEWONE Memasuki Kota/.test(seen.text) && seen.id === gm.j.profile.id, 'room sees the GM entrance with effect tier');
    ok(wg.msgs.some((x) => x.t === 'sys' && x.ent === 'gm'), 'the GM sees their own entrance too');
    wg.close(); await sleep(300);
    const wg2 = await open(gm.j.token, '1-3'); socks.push(wg2);
    await welcome(wg2); await sleep(300);
    const again = w0.msgs.filter((x) => x.t === 'sys' && /GM NEWONE/.test(x.text));
    ok(again.length >= 2 && !again[again.length - 1].ent, 'GM reconnect within 10 min: plain line only');
    ok(w0.msgs.some((x) => x.t === 'sys' && x.text === 'Pemain1 Memasuki Kota' && (!x.ent || x.ent === 'plain') && !x.g), 'player without title: plain name-only notice, no title/effects');
  } finally { for (const w of socks) { try { w.close(); } catch { /* */ } } s.child.kill(); await sleep(300); }
}
