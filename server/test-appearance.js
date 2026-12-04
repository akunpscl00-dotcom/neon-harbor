// Pilih Karakter tests: shared validation + server endpoint, persistence and the room snapshot.
import { WebSocket } from 'ws';
import {
  normalizeAppearance, encodeAppearance, decodeAppearance, randomAppearance, fitOutfit, lookOf, OUTFITS, DEFAULT_APPEARANCE,
} from '../game/src/appearance.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function testAppearance(ok, { call, waitUp, startServer }) {
  console.log('--- Pilih Karakter (tampilan pemain)');
  // ---- validation (shared by game + server)
  const man = { g: 'l', skin: 2, hair: 1, top: 'kemeja', sleeve: 'pendek', pants: 'pendek', topColor: 3, pantsColor: 2 };
  ok(JSON.stringify(normalizeAppearance(man)) === JSON.stringify(man), 'valid male look passes unchanged');
  ok(normalizeAppearance({ ...man, top: 'tanktop', sleeve: 'none' }) === null, 'male cannot pick tanktop');
  ok(normalizeAppearance({ ...man, g: 'p', top: 'kaos' }) === null, 'female has no kaos (tanktop/hoodie/kemeja only)');
  ok(normalizeAppearance({ ...man, skin: 6 }) === null && normalizeAppearance({ ...man, skin: -1 }) === null && normalizeAppearance({ ...man, skin: 1.5 }) === null, 'skin index must be one of the presets');
  ok(normalizeAppearance({ ...man, topColor: '#ff0000' }) === null, 'free colours are refused (presets only)');
  ok(normalizeAppearance({ ...man, pants: 'rok' }) === null, 'pants only panjang/pendek');
  ok(normalizeAppearance({ ...man, g: 'x' }) === null && normalizeAppearance(null) === null && normalizeAppearance('a') === null, 'bad gender / junk refused');
  ok(normalizeAppearance({ ...man, top: 'hoodie', sleeve: 'pendek' }).sleeve === 'panjang', 'hoodie is always long-sleeved');
  ok(normalizeAppearance({ ...man, g: 'p', top: 'tanktop', sleeve: 'panjang' }).sleeve === 'none', 'tanktop has no sleeves');
  ok(normalizeAppearance({ ...man, extra: '<script>' }).extra === undefined, 'unknown fields dropped');
  const code = encodeAppearance(man);
  ok(JSON.stringify(decodeAppearance(code)) === JSON.stringify(man) && code.length < 40, `snapshot code round-trips (${code})`);
  ok(decodeAppearance('p.9.0.kaos.pendek.pendek.0.0') === null && decodeAppearance('x'.repeat(200)) === null, 'bad snapshot codes decode to null');
  let allOk = true;
  for (let i = 0; i < 300; i += 1) if (!normalizeAppearance(randomAppearance())) allOk = false;
  ok(allOk, 'Acak always gives a valid look');
  ok(fitOutfit({ ...man, g: 'p' }).top === 'kemeja' && fitOutfit({ ...man, g: 'p', top: 'kaos' }).top === OUTFITS.p[0].id, 'switching gender keeps or swaps the outfit');
  ok(lookOf(DEFAULT_APPEARANCE).skin && lookOf({ bad: 1 }).gender === 'l', 'lookOf falls back to the default look');

  // ---- server
  const port = 18975;
  const s = startServer(port, { NODE_ENV: 'development', ALLOW_GUEST: '1' });
  const base = `http://127.0.0.1:${port}`;
  try {
    await waitUp(base);
    const a = await call(base, 'POST', '/api/guest', { name: 'Andi' });
    const b = await call(base, 'POST', '/api/guest', { name: 'Sari' });
    ok(a.j.profile.look === null, 'new account has no look yet (picker opens after sign-up)');
    const woman = { g: 'p', skin: 4, hair: 2, top: 'tanktop', sleeve: 'none', pants: 'pendek', topColor: 5, pantsColor: 1 };
    let r = await call(base, 'POST', '/api/appearance', { look: woman }, b.j.token);
    ok(r.status === 200 && JSON.stringify(r.j.profile.look) === JSON.stringify(woman), 'Simpan: look saved on the player');
    r = await call(base, 'POST', '/api/appearance', { look: { ...man, top: 'tanktop' } }, a.j.token);
    ok(r.status === 400, 'server refuses an invalid look');
    r = await call(base, 'POST', '/api/appearance', { look: man });
    ok(r.status === 401 || r.status === 403, 'saving needs a login');
    r = await call(base, 'POST', '/api/appearance', { look: man }, a.j.token);
    ok(r.status === 200, 'second player saves too');
    r = await call(base, 'POST', '/api/appearance', { look: { ...man, top: 'hoodie' } }, a.j.token);
    ok(r.j.profile.look.top === 'hoodie', 'Ubah Karakter: can change again (free)');
    const me = await call(base, 'GET', '/api/me', null, b.j.token);
    ok(me.j.profile.look && me.j.profile.look.top === 'tanktop', 'look comes back on /api/me (persisted)');
    // costume still works on top of the look
    r = await call(base, 'POST', '/api/costume/wear', { id: null }, b.j.token);
    ok(r.status === 200 && r.j.profile.look.top === 'tanktop', 'unequipping a costume keeps the chosen outfit');
    // room snapshot carries the look code
    const open = (tok) => new Promise((res) => {
      const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`);
      ws.msgs = [];
      ws.on('message', (d) => ws.msgs.push(JSON.parse(d)));
      ws.on('open', () => { ws.send(JSON.stringify({ t: 'hello', token: tok })); res(ws); });
    });
    const wa = await open(a.j.token);
    const wb = await open(b.j.token);
    await sleep(400);
    wa.send(JSON.stringify({ t: 's', x: 10, z: 20, y: 0, h: 1, sp: 0, v: null, w: 'fists' }));
    wb.send(JSON.stringify({ t: 's', x: 12, z: 20, y: 0, h: 0, sp: 0, v: null, w: 'fists' }));
    await sleep(600);
    const snap = [...wa.msgs].reverse().find((m) => m.t === 'snap' && m.p.length >= 2);
    const sari = snap && snap.p.find((x) => x.n === 'Sari');
    ok(sari && JSON.stringify(decodeAppearance(sari.ap)) === JSON.stringify(woman), 'other players get the look in the snapshot (ap)');
    wa.close(); wb.close();
  } finally { s.child.kill(); await sleep(300); }
  // persistence across a restart
}
