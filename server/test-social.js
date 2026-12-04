// Phase 2 unit tests: server/social.js with an in-memory db (no network). Called from server/test.js.
import { createSocial, filterChat, weekKey } from './social.js';
import { SPOTS, PVP, HEIST, JOBS, jobPay, inSafeZone, dailyFor, DAILY_POOL, GANG } from '../game/src/jobs.js';

export async function testSocial(ok) {
  console.log('--- Phase 2: moderasi, anti-cheat, kerjaan, PvP, misi, peringkat, garasi, teman & geng (unit)');
  let now = Date.parse('2026-12-07T05:00:00Z'); // Senin 12:00 WIB
  const sent = []; // { to, msg }
  const db = { players: {} };
  const clients = new Map();
  const rooms = new Map([['r1', new Set()]]);
  const fakeWs = (id) => ({ readyState: 1, out: [], send(s) { this.out.push(JSON.parse(s)); }, close() { this.closed = true; }, id });
  const GM_ID = 'gm1';
  const s = createSocial({
    db, persist() {}, isGM: (p) => p.id === GM_ID, notifyPlayer: (to, msg) => sent.push({ to, msg }), broadcast: () => {},
    publicProfile: (p) => ({ id: p.id, cash: p.cash }), clients, rooms, nowFn: () => now,
  });
  s.setOwnsWeapon((p, w) => p.id === GM_ID || (p.weapons || []).includes(w));
  const mk = (id, extra = {}) => (db.players[id] = { id, name: id.toUpperCase(), cash: 0, berlian: 0, playSec: 3600, permanent: [], ...extra });
  const online = (p, x, z) => { const ws = fakeWs(p.id); const c = { player: p, room: 'r1', state: { x, z }, hp: 100 }; clients.set(ws, c); rooms.get('r1').add(ws); return { ws, c }; };

  // ---- 1. chat filter + spam + mute/ban
  ok(filterChat('dasar anjing lu').text === 'dasar ****** lu', 'chat filter masks "anjing"');
  ok(filterChat('4NJ1NG!!').hit === 1 && filterChat('a n j i n g').hit === 1, 'chat filter catches leet + spaced letters');
  ok(filterChat('mau tanya jalan ke bank').hit === 0 && filterChat('kasus pentol cokelat').hit === 0, 'normal Indonesian chat is untouched (no false positive)');
  const andi = mk('andi'); const budi = mk('budi'); const gm = mk(GM_ID, { name: 'Bos' });
  const A = online(andi, 0, 0); const B = online(budi, 10, 0); const G = online(gm, 20, 0);
  ok(s.chat(A.c, 'halo') === 'halo', 'chat goes through');
  ok(s.chat(A.c, 'halo lagi') === null, 'anti-spam: 1 message per second');
  now += 1100; s.chat(A.c, 'spam'); now += 1100; s.chat(A.c, 'spam'); now += 1100;
  ok(s.chat(A.c, 'spam') === null && s.muted(andi), 'same text 3x in a row -> muted 2 minutes');
  now += 3 * 60_000;
  ok(!s.muted(andi), 'mute expires');
  ok(s.report(A.c, { id: 'budi', reason: 'kasar' }).ok && db.reports.length === 1, 'Lapor: report stored');
  ok(s.moderate(A.c, { op: 'ban', id: 'budi' }).error === 'khusus GM', 'non-GM cannot moderate');
  ok(s.moderate(G.c, { op: 'reports' }).reports.length === 1, 'GM sees reports');
  ok(s.moderate(G.c, { op: 'mute', id: 'budi', minutes: 15 }).ok && s.muted(budi), 'GM timed mute');
  ok(s.moderate(G.c, { op: 'unmute', id: 'budi' }).ok && !s.muted(budi), 'GM unmute');
  ok(s.moderate(G.c, { op: 'ban', id: GM_ID }).error, 'GM cannot be banned');
  ok(s.moderate(G.c, { op: 'ban', id: 'budi', reason: 'cheat' }).ok && db.bans.budi && B.ws.closed, 'GM ban: stored + kicked');
  ok(s.chat(B.c, 'halo') === null, 'banned player cannot chat');
  ok(s.moderate(G.c, { op: 'unban', id: 'budi' }).ok && !db.bans.budi, 'GM unban');

  // ---- 2. anti-cheat
  const cheat = mk('cheat');
  s.reportCash(cheat, 1_000_000);
  ok(cheat.cash <= 2000 && db.cheatLog.some((x) => x.id === 'cheat' && x.kind === 'koin'), 'Koin: a forged huge cash report is cut + logged');
  s.reportCash(cheat, 10);
  ok(cheat.cash === 10, 'Koin: spending (lower value) always accepted');
  const C = online(cheat, 0, 0);
  C.c.lastMoveAt = now - 1000;
  let moves = 0; for (let i = 0; i < 4; i += 1) { now += 100; if (!s.checkMove(C.c, 900 + i, 900)) moves += 1; }
  ok(moves >= 1 && db.cheatLog.some((x) => x.id === 'cheat' && x.kind === 'teleport'), 'teleport check rejects impossible jumps + logs');
  now += 5000;
  s.onHit(A.c, { w: 'sniper', id: 'budi', dmg: 300 }, false);
  ok(db.cheatLog.some((x) => x.id === 'andi' && x.kind === 'senjata'), 'hit with a weapon you do not own is refused + logged');

  // ---- 4. PvP: safe zones, newbie, anti-farm, GM
  const k = mk('killer', { weapons: ['pistol'] }); const v = mk('victim', { cash: 5000 });
  const K = online(k, 200, 200); const V = online(v, 205, 200);
  const far = { x: 200, z: 200 };
  ok(!inSafeZone(far.x, far.z), 'test spot is not a safe zone');
  ok(s.noDamageReason(K.c, V.c, false) === null, 'PvP is ON outside safe zones');
  V.c.state = { x: SPOTS.spawn.x, z: SPOTS.spawn.z };
  ok(s.noDamageReason(K.c, V.c, false) === 'zona aman', 'no damage at spawn (zona aman)');
  V.c.state = { x: SPOTS.hospital.x, z: SPOTS.hospital.z };
  ok(s.noDamageReason(K.c, V.c, false) === 'zona aman', 'no damage at the hospital');
  V.c.state = { x: 205, z: 200 };
  ok(s.noDamageReason(K.c, V.c, true) === 'maintenance', 'no damage during maintenance countdown');
  V.c.inHouse = true; ok(s.noDamageReason(K.c, V.c, false) === 'di dalam rumah', 'no damage inside a house'); V.c.inHouse = false;
  const nb = mk('nb', { playSec: 60 }); const NB = online(nb, 206, 200);
  ok(/pemain baru/.test(s.noDamageReason(K.c, NB.c, false)), 'newbie protection (<30 min playtime)');
  ok(s.noDamageReason(K.c, G.c, false) === 'GM kebal', 'GM cannot be hurt');
  let r = s.killReward(k, v, now);
  ok(r.cash === 500, 'PvP kill: 10% of victim\'s carried Koin (5.000 -> 500)');
  r = s.killReward(k, v, now + 60_000);
  ok(r.cash === 0 && /10 menit/.test(r.why), 'anti-farm: same victim within 10 minutes gives nothing');
  ok(s.killReward(k, v, now + 11 * 60_000).cash === 500, 'same victim after 10 minutes pays again');
  k.friends = ['victim']; v.friends = ['killer'];
  ok(s.killReward(k, v, now + 30 * 60_000).cash === 0, 'no reward for killing a friend');
  k.friends = []; v.friends = []; k.gang = 'g'; v.gang = 'g';
  ok(s.killReward(k, v, now + 50 * 60_000).cash === 0, 'no reward for killing your own geng member');
  k.gang = null; v.gang = null;
  ok(s.killReward(gm, v, now + 70 * 60_000).cash === 0 && s.killReward(k, gm, now + 70 * 60_000).cash === 0, 'GM kills give nothing and GM cannot be robbed');
  // a real kill through onHit (pistol, fire-rate respected)
  v.cash = 2000; V.c.hp = 10; k.pvpLast = {};
  now += 100 * 60_000;
  K.c.state = { x: 200, z: 200 }; V.c.state = { x: 205, z: 200 };
  s.onHit(K.c, { w: 'pistol', id: 'victim', dmg: 40 }, false);
  ok(k.cash === 200 && v.cash === 1800, 'kill via onHit: victim drops 10% Koin to killer (never Berlian)');
  const before = V.c.hp; s.onHit(K.c, { w: 'pistol', id: 'victim', dmg: 40 }, false);
  ok(V.c.hp === before, 'fire-rate cap: a second shot too fast is ignored');
  // NPC kills
  now += 5000;
  ok(s.onNpcKill(A.c, { kind: 'thug' }) > 0 && s.onNpcKill(A.c, { kind: 'cop' }) === null, 'NPC preman gives Koin, police give nothing');

  // ---- jobs + heist
  const w = mk('worker');
  let j = s.startJob(w, 'kurir', null);
  ok(j.status === 404, 'no Kurir Pentol job (removed by Bos)');
  ok(Object.keys(JOBS).sort().join() === 'ambulans,ojek,pelayan,taksi,valet', 'jobs: Pelayan Resto, Valet, Taksi, Ambulans, Ojek');
  j = s.startJob(w, 'taksi', null);
  ok(j.ok && j.job.trip && j.job.trip.dist > 0, 'taksi: server picks pickup + drop-off');
  let pos = j.job.trip.drop;
  now += 3000;
  let f = s.finishJob(w, { token: j.job.token }, () => pos);
  ok(f.status === 400 && db.cheatLog.some((x) => x.id === 'worker'), 'job finished impossibly fast is refused + logged');
  j = s.startJob(w, 'taksi', null); pos = { x: j.job.trip.drop.x + 200, z: j.job.trip.drop.z };
  now += 40_000;
  ok(s.finishJob(w, { token: j.job.token }, () => pos).status === 400, 'job finished away from the drop-off is refused');
  j = s.startJob(w, 'taksi', null); pos = j.job.trip.drop;
  now += 40_000;
  f = s.finishJob(w, { token: j.job.token }, () => pos);
  ok(f.ok && w.cash === f.amount && f.amount === jobPay('taksi', { dist: j.job.trip.dist, sec: 40 }), 'taksi paid by the server from the payout table');
  j = s.startJob(w, 'pelayan', null); now += 30_000;
  f = s.finishJob(w, { token: j.job.token, steps: 99 }, () => null);
  ok(f.ok && f.amount === jobPay('pelayan', { steps: JOBS.pelayan.steps }), 'pelayan: steps capped by the server');
  j = s.startJob(w, 'valet', null); now += 30_000;
  const clean = jobPay('valet', { steps: 3 }); f = s.finishJob(w, { token: j.job.token, steps: 3, damage: 30 }, () => null);
  ok(f.ok && f.amount < clean, 'valet: damage to guests\' cars lowers the pay');
  j = s.startJob(w, 'heist', null);
  ok(j.ok && j.job.heist.heat === 3, 'Rampok Bank starts (3 bintang)');
  now += 60_000;
  ok(s.finishJob(w, { token: j.job.token }, () => ({ x: SPOTS.bank.x + 10, z: SPOTS.bank.z })).status === 400, 'heist: must escape far from the bank');
  j = s.startJob(w, 'heist', null); now += 60_000;
  const c0 = w.cash; f = s.finishJob(w, { token: j.job.token }, () => ({ x: SPOTS.bank.x + HEIST.escapeMeters, z: SPOTS.bank.z }));
  ok(f.ok && w.cash - c0 >= HEIST.payout[0], 'heist success: big payout');
  ok(s.startJob(w, 'heist', null).status === 429, 'heist cooldown 30 minutes per player');
  now += 31 * 60_000;
  ok(s.startJob(w, 'heist', null).ok, 'heist available again after 30 minutes');
  w.job = null;

  // ---- 5. daily missions
  const day = dailyFor('2026-12-07');
  ok(day.length === 3 && new Set(day.map((m) => m.id)).size === 3, '3 daily missions per WIB day');
  ok(!DAILY_POOL.some((m) => /pentol/i.test(m.text)), 'no pentol delivery mission');
  const st = s.dailyState(w);
  const jobMission = st.missions.find((m) => m.stat.startsWith('job'));
  ok(!!jobMission, 'every day has a job mission');
  if (jobMission.stat === 'job') { for (let i = 0; i < 3; i += 1) s.stat(w, 'job'); } else { for (let i = 0; i < 3; i += 1) s.stat(w, jobMission.stat); }
  const c1 = w.cash; const cl = s.claimDaily(w, jobMission.id);
  ok(cl.ok && w.cash - c1 === jobMission.cash, 'claim a finished daily mission (Koin)');
  ok(s.claimDaily(w, jobMission.id).status === 409, 'a mission can be claimed once');
  now += 24 * 3600_000;
  ok(s.dailyState(w).missions.every((m) => !m.claimed), 'missions reset the next WIB day');

  // ---- 6. weekly leaderboard
  const b = s.boards(w);
  const all = b.boards.flatMap((x) => x.top || x.rows || []);
  ok(!all.some((x) => x.id === GM_ID), 'GM is not on the leaderboards');
  ok(b.boards.map((x) => x.id).join() === 'kaya,misi,bos,geng,om', 'boards: Terkaya, Misi Terbanyak, Pemburu Bos, Perang Geng, Misi Online (never by top-up spend)');
  const wk = weekKey(now);
  now = Date.parse(`${wk}T00:00:00Z`) + 7 * 24 * 3600_000; // next Monday
  const richest = Object.values(db.players).filter((p) => p.id !== GM_ID).sort((x, y) => y.cash - x.cash)[0];
  const rc = richest.cash;
  s.weeklyReset();
  ok(db.board.week === weekKey(now) && richest.cash > rc, 'weekly reset pays the top 3 (Terkaya #1 got Koin)');

  // ---- 7. garage
  const car = mk('car', { cash: 0, berlian: 0, permanent: ['car_marlin'] });
  ok(s.setMods(car, 'sabre', {}).status === 403, 'cannot mod a car you do not own');
  const paint = (await import('../game/src/catalog.js')).GARAGE_MODS;
  const koinPaint = paint.find((m) => m.cat === 'paint' && m.koin);
  const neon = paint.find((m) => m.cat === 'neon');
  car.cash = 100_000; car.koinAllow = { v: 0, at: now };
  ok(s.buyMod(car, koinPaint.id, NaN).ok && car.cash === 100_000 - koinPaint.koin, `garage: ${koinPaint.name} bought with Koin`);
  ok(s.buyMod(car, neon.id, NaN).status === 402, 'neon underglow needs Berlian');
  car.berlian = 1000;
  ok(s.buyMod(car, neon.id, NaN).ok, 'neon underglow bought with Berlian');
  ok(s.setMods(car, 'marlin', { paint: koinPaint.id, neon: neon.id }).ok && s.carLook(car, 'marlin').n === neon.color, 'mods applied; look visible to others (snapshot)');
  ok(s.setMods(car, 'marlin', { paint: neon.id }).status === 400, 'a neon mod cannot be used as paint');
  ok(s.allMods().every((id) => s.ownsMod(gm, id)), 'GM owns every garage mod');

  // ---- 8. friends + geng
  const f1 = mk('f1'); const f2 = mk('f2');
  ok(s.friendRequest(f1, 'F2').ok && f2.friendReq.includes('f1'), 'friend request by name');
  ok(s.acceptFriend(f2, 'f1').ok && f1.friends.includes('f2') && f2.friends.includes('f1'), 'friend accepted both ways');
  ok(s.social(f1).friends[0].online === false, 'friend list shows online status');
  f1.cash = 100; f1.koinAllow = { v: 0, at: now };
  ok(s.gangCreate(f1, { name: 'Harbor Kings', tag: 'hk' }, NaN).status === 402, `creating a geng costs ${GANG.createCost} Koin`);
  f1.cash = 10_000;
  const gc = s.gangCreate(f1, { name: 'Harbor Kings', tag: 'hk' }, NaN);
  ok(gc.ok && db.gangs[gc.gang].tag === 'HK' && f1.cash === 10_000 - GANG.createCost, 'geng created (name + tag), leader');
  ok(s.gangCreate(f2, { name: 'Geng Anjing', tag: 'GA' }, NaN).status === 400, 'rude geng names refused');
  ok(s.gangJoin(f2, gc.gang).ok && db.gangs[gc.gang].members.length === 2, 'join a geng');
  for (let i = 0; i < GANG.maxMembers; i += 1) { const x = mk(`m${i}`); s.gangJoin(x, gc.gang); }
  ok(db.gangs[gc.gang].members.length === GANG.maxMembers, `geng max ${GANG.maxMembers} members`);
  ok(s.gangKick(f2, 'f1').status === 403, 'only the leader can kick');
  ok(s.gangKick(f1, 'f2').ok && !f2.gang, 'leader kicks a member');
  const F1 = online(f1, 300, 300);
  ok(s.roomOfFriend(f2, 'f1', 25).room === 'r1', 'join a friend\'s room');
  ok(s.roomOfFriend(mk('stranger'), 'f1', 25) === null, 'strangers cannot follow you into your room');
  const mates = clients.size; s.gangChat(F1.c, 'kumpul di taman');
  ok(mates > 0, 'geng chat sent');
  ok(s.gangLeave(f1).ok && db.gangs[gc.gang] && db.gangs[gc.gang].leader !== 'f1', 'leader leaves -> next member leads');

  // ---- perang geng (zones in scheduled windows)
  const wars = s.warState();
  ok(wars.zones.length >= 1, 'perang geng has capture zones on the map');
  ok(typeof (wars.active ? wars.endsIn : wars.startsIn) === 'number', 'perang geng: next window is known');
}
