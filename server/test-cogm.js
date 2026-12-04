// Co-GM (moderator) tests: server-only grant from CO_GM_EMAILS, moderation-only powers, audit log.
import { WebSocket } from 'ws';
import { createSocial } from './social.js';
import { COSTUMES } from '../game/src/costumes.js';
import { WEAPON_SKINS, PREMIUM_ITEMS, HOUSES } from '../game/src/catalog.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function testCoGM(ok, { call, waitUp, startServer, googleToken, CLIENT_ID }) {
  console.log('--- Co-GM1..6 (moderator dari CO_GM_EMAILS)');
  const port = 18977;
  const s = startServer(port, {
    GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_JWKS_URL: 'http://127.0.0.1:18901/certs', GM_EMAILS: 'owner@example.com',
    CO_GM_EMAILS: ' Mod.Satu+cogm1@gmail.com, mod.satu+cogm2@gmail.com ,tiga@example.com',
  });
  const base = `http://127.0.0.1:${port}`;
  const login = (claims) => call(base, 'POST', '/api/login/google', { credential: googleToken(claims) });
  const open = (tok) => new Promise((res) => {
    const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`);
    ws.msgs = [];
    ws.on('message', (d) => ws.msgs.push(JSON.parse(d)));
    ws.on('close', (c) => { ws.code = c; });
    ws.on('open', () => { ws.send(JSON.stringify({ t: 'hello', token: tok })); res(ws); });
  });
  const res = async (ws, msg) => { const n = ws.msgs.length; ws.send(JSON.stringify({ t: 'gm', ...msg })); for (let i = 0; i < 30; i += 1) { await sleep(50); const m = ws.msgs.slice(n).find((x) => x.t === 'gmres' && x.op === msg.op); if (m) return m; } return null; };
  try {
    await waitUp(base);
    const owner = await login({ sub: 'o1', email: 'owner@example.com', given_name: 'Bos' });
    const c1 = await login({ sub: 'c1', email: 'mod.satu+cogm1@gmail.com', given_name: 'Mod1' });
    const c2 = await login({ sub: 'c2', email: 'mod.satu+cogm2@gmail.com', given_name: 'Mod2' });
    const plain = await login({ sub: 'c9', email: 'mod.satu@gmail.com', given_name: 'Biasa' });
    const fake = await login({ sub: 'c8', email: 'tiga@example.com', email_verified: false, given_name: 'Palsu' });
    const andi = await login({ sub: 'p1', email: 'andi@example.com', given_name: 'Andi' });
    ok(c1.j.profile.title === 'cogm1' && c1.j.profile.coGm === 1 && c1.j.profile.gm === false, 'first email in CO_GM_EMAILS = Co-GM1 (case-insensitive), not GM');
    ok(c2.j.profile.title === 'cogm2' && c2.j.profile.coGm === 2, 'plus-address name+cogm2 is its own account = Co-GM2');
    ok(!plain.j.profile.coGm && plain.j.profile.title !== 'cogm1', 'the address without +cogm1 is a normal player');
    ok(!fake.j.profile.coGm, 'unverified email never becomes Co-GM');
    ok(owner.j.profile.gm === true && owner.j.profile.title === 'gm' && !owner.j.profile.coGm, 'GM stays GM (never Co-GM)');
    // Bos 01:17-01:18 WIB 5 Dec: GM wallet shows full like Co-GM; GM's main account is named NEWONE
    {
      const gp = owner.j.profile;
      ok(gp.name === 'NEWONE', 'GM account display name forced to NEWONE (GM_NAME default)');
      ok(gp.unlimited === true && gp.shopFree === true && gp.cash === 999999 && gp.berlian === 999999 && gp.spent === 0, 'GM: Koin + Berlian shown full (unlimited), free shopping');
      let g = await call(base, 'POST', '/api/buy', { itemId: 'nasi_goreng', currency: 'koin', cash: 0 }, owner.j.token);
      ok(g.status === 200 && g.j.price === 0 && g.j.profile.cash === 999999, 'GM buys food free, wallet stays full');
      g = await call(base, 'POST', '/api/sync', { cash: 5 }, owner.j.token);
      ok(g.status === 200 && g.j.profile.cash === 999999, 'GM sync: phone spending never lowers the shown wallet');
      g = await call(base, 'POST', '/api/garage/buy', { id: 'engine_1', cash: 0 }, owner.j.token);
      ok(g.status === 200 || g.status === 409, 'GM garage mod free (or already owned)');
      g = await call(base, 'POST', '/api/name', { name: 'Bos Ganteng' }, owner.j.token);
      ok(g.status === 200 && g.j.profile.name === 'NEWONE', 'GM rename attempt still shows NEWONE');
      for (const bad of ['newone', 'N.E.W-ONE', 'GM', 'Co-GM 3', 'cogm1', 'Super Admin', 'moderator_x']) {
        g = await call(base, 'POST', '/api/name', { name: bad }, andi.j.token);
        ok(g.status === 400 && /khusus staf/.test(g.j.error || ''), `normal player can't take staff name "${bad}"`);
      }
      g = await call(base, 'POST', '/api/name', { name: 'Andi Jaya' }, andi.j.token);
      ok(g.status === 200 && g.j.profile.name === 'Andi Jaya', 'normal name still allowed');
      const newG = await login({ sub: 'p77', email: 'p77@example.com', given_name: 'Admin' });
      ok(newG.j.profile.name !== 'Admin' && /^Pemain\d{4}$/.test(newG.j.profile.name), 'new Google account named Admin gets a Pemain#### name');
      g = await call(base, 'POST', '/api/name', { name: 'CoGM1 Rudi' }, c1.j.token);
      ok(g.status === 200 && g.j.profile.name === 'CoGM1 Rudi', 'Co-GM keeps/chooses own name');
    }
    // normal player powers only: no free items, no GM ownership
    // 20:20 WIB change: Co-GM owns every weapon, skin and costume; shopping is free; nothing can be passed on
    const pr = c1.j.profile;
    const weaponItems = PREMIUM_ITEMS.filter((i) => i.permanent && (i.weapons || []).length).map((i) => i.id);
    ok(weaponItems.every((id) => pr.permanent.includes(id)), 'Co-GM owns every weapon');
    ok(pr.skins.length === WEAPON_SKINS.length && pr.costumes.length === COSTUMES.length, 'Co-GM owns every weapon skin + costume (computed, so future items too)');
    ok(pr.shopFree === true && pr.unlimited === true && pr.berlian === 999999 && pr.cash === 999999 && pr.spent === 0, 'Co-GM: Koin + Berlian shown full (unlimited), free shopping, no spend that counts');
    ok(!andi.j.profile.unlimited && andi.j.profile.berlian === 0, 'normal players never get the full wallet');
    let b = await call(base, 'POST', '/api/skin/wear', { weapon: WEAPON_SKINS[0].weapon, id: WEAPON_SKINS[WEAPON_SKINS.length - 1].weapon === WEAPON_SKINS[0].weapon ? WEAPON_SKINS[WEAPON_SKINS.length - 1].id : WEAPON_SKINS[0].id }, c1.j.token);
    ok(b.status === 200, 'Co-GM can wear any skin');
    b = await call(base, 'POST', '/api/costume/wear', { id: COSTUMES[COSTUMES.length - 1].id }, c1.j.token);
    ok(b.status === 200, 'Co-GM can wear any costume');
    const cash0 = pr.cash;
    const house = HOUSES[HOUSES.length - 1];
    b = await call(base, 'POST', '/api/buy', { itemId: house.id, currency: 'koin', cash: 0 }, c1.j.token);
    ok(b.status === 200 && b.j.price === 0 && b.j.profile.houses.includes(house.id) && b.j.profile.cash === cash0, 'Co-GM buys the most expensive house free, balance untouched');
    const koper = PREMIUM_ITEMS.find((i) => i.cash && !i.permanent);
    if (koper) {
      b = await call(base, 'POST', '/api/buy', { itemId: koper.id }, c1.j.token);
      ok(b.status === 200 && b.j.profile.cash === 999999 && b.j.profile.berlian === 999999, 'Koper Koin for a Co-GM: wallet stays full (Berlian not deducted)');
    }
    for (const sk of [WEAPON_SKINS[WEAPON_SKINS.length - 1]]) {
      b = await call(base, 'POST', '/api/skin/buy', { id: sk.id, currency: 'berlian' }, c1.j.token);
      ok(b.status === 409, 'Co-GM already owns the top skin (no Berlian needed)');
    }
    b = await call(base, 'POST', '/api/sync', { cash: 5 }, c1.j.token);
    ok(b.status === 200 && b.j.profile.cash === 999999, 'Co-GM sync: spending on the phone never lowers the shown wallet');
    b = await call(base, 'POST', '/api/garage/buy', { id: 'engine_1', cash: 0 }, c1.j.token);
    ok(b.status === 200 && b.j.profile.cash === 999999, 'Co-GM buys a Koin garage mod free');
    b = await call(base, 'POST', '/api/garage/buy', { id: 'neon_pink', cash: 0 }, c1.j.token);
    ok(b.status === 200 && b.j.profile.berlian === 999999, 'Co-GM buys a Berlian garage mod free');
    b = await call(base, 'POST', '/api/gang/create', { name: 'Geng Mod', tag: 'MOD', cash: 0 }, c1.j.token);
    ok(b.status === 200, 'Co-GM creates a geng free (no Koin needed)');
    b = await call(base, 'POST', '/api/topup', { packageId: 'b1200' }, c1.j.token);
    ok(b.j.profile ? b.j.profile.title === 'cogm1' : true, 'top up never changes the Co-GM title');
    for (const route of ['/api/gift', '/api/transfer', '/api/trade', '/api/gang/donate']) {
      b = await call(base, 'POST', route, { to: andi.j.profile.id, amount: 1000 }, c1.j.token);
      ok(b.status === 404, `no transfer route ${route} (404)`);
    }
    const wO = await open(owner.j.token);
    const w1 = await open(c1.j.token);
    const w2 = await open(c2.j.token);
    const wA = await open(andi.j.token);
    await sleep(400);
    let r = await res(w1, { op: 'gift', to: 'room', kind: 'berlian', amount: 999 });
    ok(r && /khusus GM/.test(r.error), 'Co-GM cannot gift Berlian/Koin/items');
    r = await res(w1, { op: 'maintenance', on: true });
    ok(r && r.error, 'Co-GM cannot toggle maintenance');
    r = await res(w1, { op: 'areaRemove', gang: 'x' });
    ok(r && /khusus GM/.test(r.error), 'Co-GM cannot edit geng areas');
    r = await res(w1, { op: 'staffLog' });
    ok(r && r.error, 'Co-GM cannot read the staff log');
    r = await res(w1, { op: 'reports' });
    ok(r && Array.isArray(r.reports) && Array.isArray(r.cheats), 'Co-GM sees reports + cheat log');
    r = await res(w1, { op: 'mute', id: owner.j.profile.id, minutes: 10 });
    ok(r && r.error === 'tidak bisa menindak GM / Co-GM', 'Co-GM cannot mute the GM');
    r = await res(w1, { op: 'kick', id: c2.j.profile.id });
    ok(r && r.error === 'tidak bisa menindak GM / Co-GM', 'Co-GM cannot kick another Co-GM');
    r = await res(w1, { op: 'ban', id: c2.j.profile.id });
    ok(r && r.error, 'Co-GM cannot ban another Co-GM');
    r = await res(w1, { op: 'mute', id: andi.j.profile.id, minutes: 15 });
    ok(r && r.ok, 'Co-GM mutes a regular player');
    await sleep(150);
    ok(wA.msgs.some((m) => m.t === 'sys' && /dibisukan Co-GM1 selama 15 menit/.test(m.text)), 'player is told Co-GM1 muted them');
    r = await res(w1, { op: 'announce', text: 'Event Berburu jam 20:00' });
    await sleep(150);
    ok(r && r.ok && wA.msgs.some((m) => m.t === 'announce' && /Co-GM1/.test(m.from)), 'Co-GM announce reaches the room, marked Co-GM1');
    r = await res(w1, { op: 'unmute', id: andi.j.profile.id });
    ok(r && r.ok, 'Co-GM unmutes');
    r = await res(w1, { op: 'kick', id: andi.j.profile.id });
    await sleep(250);
    ok(r && r.ok && wA.code === 4008, 'Co-GM kicks a regular player');
    r = await res(w1, { op: 'ban', id: andi.j.profile.id, reason: 'curang' });
    ok(r && r.ok, 'Co-GM bans a regular player');
    r = await res(w1, { op: 'unban', id: andi.j.profile.id });
    ok(r && r.ok, 'Co-GM unbans');
    r = await res(wO, { op: 'staffLog' });
    const ops = (r && r.staffLog || []).map((x) => `${x.role}:${x.op}`);
    ok(ops.includes('Co-GM1:mute') && ops.includes('Co-GM1:ban') && ops.includes('Co-GM1:announce') && r.staffLog.every((x) => x.by && x.at), `GM sees every Co-GM action with who/when (${ops.length} entries)`);
    r = await res(wO, { op: 'mute', id: c2.j.profile.id, minutes: 5 });
    ok(r && r.ok, 'GM can still act on a Co-GM');
    // leaderboards exclude Co-GMs
    const boards = await call(base, 'GET', '/api/boards', null, c1.j.token);
    const names = JSON.stringify(boards.j || {});
    ok(!/Mod1|Mod2/.test(names), 'Co-GMs are not on the leaderboards');
    for (const w of [wO, w1, w2]) w.close();
  } finally { s.child.kill(); await sleep(300); }
  // removing an email from the env removes the title on next start
  const s2 = startServer(port, { GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_JWKS_URL: 'http://127.0.0.1:18901/certs', CO_GM_EMAILS: 'tiga@example.com,b@x.id,c@x.id,d@x.id,e@x.id,enam@example.com,tujuh@example.com' });
  try {
    await waitUp(base);
    const again = await login({ sub: 'c1', email: 'mod.satu+cogm1@gmail.com', given_name: 'Mod1' });
    const t3 = await login({ sub: 'c3', email: 'tiga@example.com', given_name: 'Tiga' });
    ok(!again.j.profile.coGm && again.j.profile.title !== 'cogm1', 'email removed from CO_GM_EMAILS -> no title / powers');
    ok(t3.j.profile.coGm === 1 && t3.j.profile.title === 'cogm1', 'number follows the position in the list');
    const six = await login({ sub: 'c6', email: 'enam@example.com', given_name: 'Enam' });
    const seven = await login({ sub: 'c7', email: 'tujuh@example.com', given_name: 'Tujuh' });
    ok(six.j.profile.coGm === 6 && six.j.profile.title === 'cogm6', '6th address in CO_GM_EMAILS = Co-GM6 (max 6)');
    ok(!seven.j.profile.coGm && seven.j.profile.title !== 'cogm7', '7th address is ignored (cap 6)');
  } finally { s2.child.kill(); await sleep(300); }

  // ---- unit: every way Koin could move from / to a Co-GM (social.js)
  const db = { players: {} };
  const clients = new Map();
  const so = createSocial({ db, persist() {}, isGM: (p) => p.id === 'gm', isCoGM: (p) => (p.id === 'co' ? 1 : 0), notifyPlayer() {}, broadcast() {}, publicProfile: (p) => ({ id: p.id, cash: p.cash }), clients, rooms: new Map(), nowFn: () => Date.now() });
  const mk = (id, cash) => (db.players[id] = { id, name: id, cash, berlian: 0, playSec: 99999, permanent: [] });
  const co = mk('co', 50000); const killer = mk('killer', 0); const victim = mk('victim', 10000);
  let r = so.killReward(killer, co);
  ok(r.cash === 0 && /Co-GM tidak bisa dirampok/.test(r.why), 'PvP: killing a Co-GM drops no Koin (cannot be robbed)');
  r = so.killReward(co, victim);
  ok(r.cash === 0 && /Co-GM/.test(r.why), 'PvP: a Co-GM kill takes no Koin from the victim');
  ok(so.pay(co, 5000, 'om') === 0 && co.cash === 50000, 'missions / jobs / heists / geng area pay a Co-GM no Koin');
  ok(so.pay(victim, 100, 'job') === 100, 'normal players still get paid');
  const before = co.cash;
  ok(so.reportCash(co, 99_000_000) === before && co.cash === before, 'Co-GM: a reported Koin value never changes the stored balance (up)');
  ok(so.reportCash(co, 0) === before && co.cash === before, 'Co-GM: ... nor down');
  const b0 = co.berlian;
  ok(so.buyMod(co, 'neon_biru', NaN).ok && co.berlian === b0 && co.cash === before, 'Co-GM garage mod: nothing deducted from the stored balance');
  ok(so.buyMod(victim, 'neon_biru', NaN).status === 402, 'normal player still needs Berlian for the mod');
  const ranked = so.boards ? JSON.stringify(so.boards(co)) : '';
  ok(!/"co"/.test(ranked) || !ranked, 'Co-GM not ranked (unit)');
}
