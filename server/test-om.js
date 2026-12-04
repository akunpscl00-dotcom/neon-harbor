// v1.4.0 unit tests: Misi Online (50 missions) + wilayah geng, on server/social.js with an in-memory db. Called from server/test.js.
import { createSocial } from './social.js';
import { SPOTS, JOBS, HEIST, KILL_REWARDS, jobPay, SAFE_ZONES } from '../game/src/jobs.js';
import { ONLINE_MISSIONS, OM_COUNT, OM_MILESTONE, OM_TIERS, OM_LEVEL_FEE, OM_BOUNTY, findOM, omTier, omFixedBase, omMinSec, omReward, omRewardRange, omWhere, GANG_AREA, AREA_FORBIDDEN, areaFits } from '../game/src/onlinemissions.js';

export async function testOM(ok) {
  console.log('--- v1.4.0: Misi Online + wilayah geng (unit)');
  let now = Date.parse('2026-12-08T05:00:00Z');
  const sent = [];
  const db = { players: {} };
  const clients = new Map();
  const rooms = new Map([['r1', new Set()]]);
  const GM_ID = 'gm1';
  const s = createSocial({
    db, persist() {}, isGM: (p) => p.id === GM_ID, notifyPlayer: (to, msg) => sent.push({ to, msg }), broadcast: () => {},
    publicProfile: (p) => ({ id: p.id, cash: p.cash }), clients, rooms, nowFn: () => now,
    omAllowed: (p) => p.id === GM_ID || !!p.googleSub,
  });
  s.setOwnsWeapon(() => true);
  const mk = (id, extra = {}) => (db.players[id] = { id, name: id.toUpperCase(), cash: 0, berlian: 0, playSec: 3600, permanent: [], googleSub: `g-${id}`, ...extra });
  const fakeWs = () => ({ readyState: 1, out: [], send(x) { this.out.push(JSON.parse(x)); }, close() {} });
  const online = (p, x, z) => { const ws = fakeWs(); const c = { player: p, room: 'r1', state: { x, z }, hp: 100 }; clients.set(ws, c); rooms.get('r1').add(ws); return c; };
  let pos = {}; const posOf = (p) => pos[p.id] || null;

  // ---- table
  ok(ONLINE_MISSIONS.length === OM_COUNT && OM_COUNT === 50, 'Misi Online: 50 missions');
  const kinds = new Set(ONLINE_MISSIONS.map((m) => m.kind));
  ok(['job', 'heist', 'geng', 'thugs', 'escape', 'combo'].every((k) => kinds.has(k)), 'mission types: job, heist, geng, thugs, escape, combo');
  ok(ONLINE_MISSIONS.every((m) => m.name && m.brief && m.limitSec > 0), 'every mission has a name, Indonesian brief and timer');
  ok(ONLINE_MISSIONS.filter((m) => m.kind === 'heist').every((m) => m.level >= 20 && m.level <= 35), 'rampok bank missions are pekerjaan kotor (levels 20-35)');
  // ---- order: easiest first (Bos 4 Des 19:27): jobs -> pekerjaan kotor -> perang geng
  const lv = (a, b) => ONLINE_MISSIONS.filter((m) => m.level >= a && m.level <= b);
  const hasGeng = (m) => m.kind === 'geng' || (m.kind === 'combo' && m.steps.some((x) => x.kind === 'geng'));
  ok(lv(1, 15).every((m) => m.kind === 'job'), 'levels 1-15 are honest jobs only (Kerja, Mudah)');
  ok(['pelayan', 'valet', 'ojek', 'taksi', 'ambulans'].every((j, i) => findOM(i + 1).job === j), 'first five missions: pelayan, valet, ojek, taksi, ambulans');
  ok(lv(16, 35).every((m) => ['thugs', 'escape', 'heist', 'combo'].includes(m.kind) && !hasGeng(m)), 'levels 16-35 are pekerjaan kotor (preman, kabur polisi, rampok bank), no geng war');
  ok(lv(36, 50).every(hasGeng), 'levels 36-50 are all perang geng vs NPC rival gengs (the hardest)');
  ok(ONLINE_MISSIONS.filter((m) => m.kind !== 'job').every((m) => m.level > 15) && !lv(1, 35).some(hasGeng), 'no dirty work before 16, no geng war before 36');
  ok(OM_TIERS.length === 3 && omTier(1).id === 'kerja' && omTier(15).id === 'kerja' && omTier(16).id === 'kotor' && omTier(35).id === 'kotor' && omTier(36).id === 'geng' && omTier(50).id === 'geng', 'guide groups: Kerja (Mudah) 1-15, Pekerjaan Kotor (Sulit) 16-35, Perang Geng (Paling Sulit) 36-50');
  const avg = (a, b) => lv(a, b).reduce((t, m) => t + omRewardRange(m)[0], 0) / (b - a + 1);
  ok(avg(1, 15) < avg(16, 35) && avg(16, 35) < avg(36, 50), `rewards scale with difficulty (avg ${Math.round(avg(1, 15))} < ${Math.round(avg(16, 35))} < ${Math.round(avg(36, 50))} Koin)`);
  const kills = (m) => (m.kind === 'combo' ? m.steps[0].n : m.n || 0);
  const gengN = lv(36, 50).map(kills);
  ok(gengN.every((n, i) => i === 0 || n > gengN[i - 1]), 'perang geng: more rivals every level');
  ok(lv(16, 35).filter((m) => m.kind === 'thugs').every((m, i, a) => i === 0 || m.n >= a[i - 1].n), 'preman missions: more thugs as the level rises');
  ok(ONLINE_MISSIONS.every((m) => m.limitSec > omMinSec(m) + 20), 'every timer leaves room above the anti-cheat minimum');
  ok(omWhere(findOM(1)).name === SPOTS.resto.name && omWhere(findOM(20)).name === SPOTS.bank.name && omWhere(findOM(16)) === null && omWhere(findOM(36)).name === findOM(36).zone.name, 'guide map target: job spot, bank, anywhere (preman), park (geng)');
  ok(omRewardRange(findOM(16))[0] === omReward(16, 16 * OM_LEVEL_FEE + 4 * OM_BOUNTY.thug), 'guide reward for a fixed mission = what the server pays');
  const tax = ONLINE_MISSIONS.filter((m) => m.kind === 'job' && m.job === 'taksi');
  ok(tax.length >= 2 && tax[tax.length - 1].limitSec < tax[0].limitSec, 'job missions get tighter timers as the level rises');
  const pel = ONLINE_MISSIONS.filter((m) => m.kind === 'job' && m.job === 'pelayan');
  ok(pel[pel.length - 1].steps > pel[0].steps, 'pelayan missions get more orders as the level rises');
  const hs = ONLINE_MISSIONS.filter((m) => m.kind === 'heist');
  ok(hs[hs.length - 1].crackSec > hs[0].crackSec && hs[hs.length - 1].escapeMeters > hs[0].escapeMeters, 'heist missions: longer vault + longer escape later');

  // ---- sequential unlock + login
  const guest = mk('guest', { googleSub: null });
  ok(s.omStart(guest, 1).status === 403, 'guests (no Google login) cannot play Misi Online');
  const a = mk('andi');
  const A = online(a, 0, 0);
  ok(s.omStart(a, 2).status === 409, 'mission 2 is locked until mission 1 is done (sequential)');

  // ---- mission 1 (job: pelayan): reward = 2x the normal job payout
  const m1 = findOM(1);
  ok(m1.kind === 'job' && m1.job === 'pelayan', 'mission 1 is a job mission (pelayan)');
  let r = s.omStart(a, 1);
  ok(r.ok && r.job && r.job.om === 1 && r.job.def.limitSec === m1.limitSec, 'start mission 1: server starts the job with the mission timer');
  ok(s.finishJob(a, { token: r.job.token, steps: m1.steps }, posOf).status === 400, 'anti-cheat: finishing instantly is refused');
  r = s.omStart(a, 1); // fail = retry, no penalty
  ok(r.ok && a.cash === 0, 'fail = retry, no penalty');
  now += (JOBS.pelayan.minSec + 5) * 1000;
  ok(s.finishJob(a, { token: r.job.token, steps: m1.steps - 1 }, posOf).status === 400, 'job mission needs every stop done');
  r = s.omStart(a, 1); now += (JOBS.pelayan.minSec + 5) * 1000;
  const base1 = jobPay('pelayan', { steps: m1.steps, sec: JOBS.pelayan.minSec + 5 });
  let f = s.finishJob(a, { token: r.job.token, steps: m1.steps }, posOf);
  const want1 = omReward(1, base1 + OM_LEVEL_FEE);
  ok(f.ok && f.done.reward === want1 && a.cash === want1, `reward = 2x (normal job payout ${base1} + level fee ${OM_LEVEL_FEE}) = ${want1} Koin`);
  ok(want1 >= omRewardRange(m1)[0] - 10 && want1 <= omRewardRange(m1)[1] + 10, 'guide reward range covers the real payout');
  ok(a.om === 1 && s.omState(a).level === 1, 'progress saved per account (level 1/50)');
  ok(s.omStart(a, 1).status === 409, 'a finished mission cannot be farmed again');

  // ---- thugs mission (16, first pekerjaan kotor): kills counted by the server
  const m3 = findOM(16); a.om = m3.level - 1;
  ok(m3.kind === 'thugs', 'mission 16 (first pekerjaan kotor) is a kill-preman mission');
  r = s.omStart(a, m3.level);
  const cash0 = a.cash;
  ok(s.omFinish(a, { token: r.run.token }).status >= 400, 'cannot finish before the kills');
  for (let i = 0; i < m3.n; i += 1) { now += 1000; s.onNpcKill(A, { kind: 'thug' }); }
  ok(a.omRun.kills === m3.n && a.cash === cash0, 'kills counted by the server (no double pay during the mission)');
  now += omMinSec(m3) * 1000;
  f = s.omFinish(a, { token: r.run.token });
  ok(f.ok && f.done.reward === omReward(m3.level, omFixedBase(m3)) && f.done.reward === Math.round(((m3.n * OM_BOUNTY.thug + m3.level * OM_LEVEL_FEE) * 2) / 10) * 10, `thugs mission pays 2x the contract base (${m3.n} x ${OM_BOUNTY.thug} + fee) = ${f.done.reward}`);

  // ---- escape mission (17)
  const m4 = findOM(17);
  ok(m4.kind === 'escape', 'mission 17 is kabur dari polisi');
  r = s.omStart(a, 17);
  now += 20_000; s.onEscape(A, { stars: m4.stars - 1 < 0 ? 0 : m4.stars - 1 });
  if (m4.stars > 1) ok(s.omFinish(a, { token: r.run.token }).status === 409, 'escape with too few stars does not count');
  now += 130_000; s.onEscape(A, { stars: m4.stars });
  f = s.omFinish(a, { token: r.run.token });
  ok(f.ok && a.om === 17, 'escape mission: reach N stars then lose the police');

  // ---- heist mission (20) + milestone bonus
  a.om = 19; const m10 = findOM(20);
  ok(m10.kind === 'heist', 'mission 20 is Rampok Bank');
  r = s.omStart(a, 20);
  ok(r.ok && r.job.heist.crackSec === m10.crackSec, 'heist mission: server uses the mission vault time');
  now += (m10.crackSec + 20) * 1000;
  pos.andi = { x: SPOTS.bank.x + m10.escapeMeters, z: SPOTS.bank.z };
  const before = a.cash;
  f = s.finishJob(a, { token: r.job.token }, posOf);
  const got = a.cash - before;
  ok(f.ok && got >= omRewardRange(m10)[0] && got <= omRewardRange(m10)[1] && got >= HEIST.payout[0] * 2 + OM_MILESTONE[20], `heist mission pays 2x (bank payout + fee) + level-20 bonus ${OM_MILESTONE[20]}: ${got}`);
  ok(!a.heistAt, 'mission heist does not lock the normal bank cooldown');

  // ---- geng mission: only rival kills inside the zone count
  const gm5 = ONLINE_MISSIONS.find((m) => m.kind === 'geng');
  a.om = gm5.level - 1;
  r = s.omStart(a, gm5.level);
  A.state = { x: 9999, z: 9999 }; now += 1000; s.onNpcKill(A, { kind: 'rival' });
  ok(a.omRun.kills === 0, 'geng mission: kills far from the rival zone do not count');
  A.state = { x: gm5.zone.x, z: gm5.zone.z }; now += 1000; s.onNpcKill(A, { kind: 'thug' });
  ok(a.omRun.kills === 0, 'geng mission: only rival-geng members count');
  for (let i = 0; i < gm5.n; i += 1) { now += 1000; s.onNpcKill(A, { kind: 'rival' }); }
  now += omMinSec(gm5) * 1000;
  ok(s.omFinish(a, { token: r.run.token }).ok, 'geng mission vs NPC rival geng works any time (no war window needed)');

  // ---- combo: kills must come before the escape
  const cm = ONLINE_MISSIONS.find((m) => m.kind === 'combo');
  a.om = cm.level - 1;
  r = s.omStart(a, cm.level);
  now += 1000; s.onEscape(A, { stars: 5 });
  ok(!a.omRun.escapedAt, 'combo: escaping before the kills does not count');
  const ks = cm.steps[0];
  if (ks.kind === 'geng') A.state = { x: ks.zone.x, z: ks.zone.z };
  for (let i = 0; i < ks.n; i += 1) { now += 1000; s.onNpcKill(A, { kind: ks.kind === 'geng' ? 'rival' : 'thug' }); }
  now += 1000; s.onEscape(A, { stars: 5 });
  now += omMinSec(cm) * 1000;
  f = s.omFinish(a, { token: r.run.token });
  ok(f.ok && f.done.reward === Math.round((omFixedBase(cm) * 2) / 10) * 10 + (OM_MILESTONE[cm.level] || 0), 'combo mission pays 2x the base of every step');

  // ---- timeout
  a.om = 15; r = s.omStart(a, 16); now += (findOM(16).limitSec + 60) * 1000;
  ok(s.omFinish(a, { token: r.run.token }).status === 409 && a.om === 15, 'time over = retry, level unchanged');

  // ---- GM: plays but earns nothing, never ranked
  const gm = mk(GM_ID, { name: 'Bos', googleSub: 'g-gm' }); online(gm, 0, 0);
  r = s.omStart(gm, 50);
  ok(r.ok, 'GM can open any mission');
  gm.om = 50;
  ok(!s.boards(a).boards.find((b) => b.id === 'om').top.some((x) => x.id === GM_ID), 'GM is excluded from the Misi Online ranking');
  ok(s.boards(a).boards.find((b) => b.id === 'om').top.some((x) => x.id === 'andi'), 'players are ranked by Misi Online level');

  // ---- wilayah geng: unlock at 20, grow at 30 / 40 / 50
  const b = mk('budi', { cash: 100000 }); const B = online(b, 0, 0);
  const gc = s.gangCreate(b, { name: 'Naga Pelabuhan', tag: 'NAGA' }, 100000);
  ok(gc.ok && !db.gangAreas[gc.gang], 'new geng: no area yet');
  const setLvl = (p, n) => { p.om = n; s.updateArea(db.gangs[p.gang]); };
  setLvl(b, 19);
  ok(!db.gangAreas[gc.gang], 'geng level 19: still no area');
  setLvl(b, 20);
  const a20 = db.gangAreas[gc.gang];
  ok(a20 && a20.r === GANG_AREA.tiers[0].r, `geng level 20: area unlocked (small, r ${GANG_AREA.tiers[0].r})`);
  const rs = [];
  for (const lvl of [30, 40, 50]) { setLvl(b, lvl); rs.push(db.gangAreas[gc.gang].r); }
  ok(rs[0] === GANG_AREA.tiers[1].r && rs[1] === GANG_AREA.tiers[2].r && rs[2] === GANG_AREA.tiers[3].r && rs[0] < rs[1] && rs[1] < rs[2], `area grows at 30 / 40 / 50 (r ${rs.join(' / ')})`);
  // a GM in a geng does not raise its level
  const c = mk('cici', { cash: 100000 }); online(c, 0, 0);
  s.gangCreate(c, { name: 'Elang Malam', tag: 'ELNG' }, 100000);
  db.players.cici.cash = 0;
  s.gangJoin(gm, Object.values(db.gangs).find((g) => g.tag === 'ELNG').id);
  ok(!db.gangAreas[c.gang], 'GM (level 50) in a geng does not unlock an area for it');
  // geng level = highest member level
  setLvl(c, 25);
  ok(s.gangLevel(db.gangs[c.gang]) === 25 && db.gangAreas[c.gang], 'geng level = highest Misi Online level among members');
  // many gangs: no overlap with each other or forbidden places
  for (let i = 0; i < 12; i += 1) {
    const p = mk(`p${i}`, { cash: 100000 }); online(p, 0, 0);
    s.gangCreate(p, { name: `Geng Nomor ${i}`, tag: `G${i}` }, 100000);
    setLvl(p, [20, 30, 40, 50][i % 4]);
  }
  const areas = Object.values(db.gangAreas);
  let overlap = false;
  for (let i = 0; i < areas.length; i += 1) for (let j = i + 1; j < areas.length; j += 1) if (Math.hypot(areas[i].x - areas[j].x, areas[i].z - areas[j].z) < areas[i].r + areas[j].r) overlap = true;
  ok(areas.length >= 10 && !overlap, `${areas.length} geng areas: none overlap each other`);
  const clash = areas.some((x) => AREA_FORBIDDEN.some((f2) => Math.hypot(f2.x - x.x, f2.z - x.z) < f2.r + x.r));
  ok(!clash, 'no area covers the spawn, hospital, bank, job markers, parks or house doors');
  ok(!areas.some((x) => [SPOTS.spawn, SPOTS.hospital, SPOTS.bank, SPOTS.resto, SPOTS.hotel, SPOTS.taxi, SPOTS.ojek].some((q) => Math.hypot(q.x - x.x, q.z - x.z) < x.r)), 'spawn / hospital / bank / job markers stay outside every area');
  ok(areaFits(0, 0, 1, []) === areaFits(0, 0, 1, []) && SAFE_ZONES.length > 0, 'placement check is deterministic');

  // ---- safe zone for members inside their own area
  const area = db.gangAreas[b.gang];
  const enemy = mk('enemy'); const E = online(enemy, area.x + 3, area.z);
  B.state = { x: area.x, z: area.z };
  ok(s.noDamageReason(E, B, false) === 'wilayah geng', 'PvP: a member inside his own geng area cannot be hurt');
  E.state = { x: area.x, z: area.z }; B.state = { x: area.x + 2, z: area.z };
  ok(s.noDamageReason(B, E, false) !== 'wilayah geng', 'a non-member inside someone else\'s area is NOT protected');
  B.state = { x: area.x + area.r + 20, z: area.z };
  const outR = s.noDamageReason(E, B, false);
  ok(outR !== 'wilayah geng', 'outside the area the member is not protected by it');

  // ---- passive Koin inside the area
  B.state = { x: area.x, z: area.z };
  const k0 = b.cash;
  for (let i = 0; i < 13; i += 1) s.areaTick(5);
  ok(b.cash - k0 === GANG_AREA.koinPerHour / 60, `members inside their area earn ${GANG_AREA.koinPerHour / 60} Koin per minute (${GANG_AREA.koinPerHour}/jam)`);

  // ---- area follows the members: leaving drops it, GM can remove / restore
  const G = [...clients.values()].find((x) => x.player.id === GM_ID);
  ok(s.moderate(G, { op: 'areas' }).areasList.length >= 10, 'GM panel lists geng areas');
  ok(s.moderate(A, { op: 'areaRemove', gang: b.gang }).error === 'khusus GM', 'only the GM can remove an area');
  ok(s.moderate(G, { op: 'areaRemove', gang: b.gang }).ok && !db.gangAreas[b.gang], 'GM removes an area');
  setLvl(b, 50);
  ok(!db.gangAreas[b.gang], 'a removed area stays removed when the geng levels up');
  ok(s.moderate(G, { op: 'areaRestore', gang: b.gang }).ok && db.gangAreas[b.gang], 'GM restores it');
  const lone = mk('lone', { cash: 100000 }); online(lone, 0, 0);
  s.gangCreate(lone, { name: 'Sendirian Aja', tag: 'SOLO' }, 100000); setLvl(lone, 30);
  ok(db.gangAreas[lone.gang], 'solo geng with level 30 has an area');
  const gid = lone.gang; s.gangLeave(lone);
  ok(!db.gangAreas[gid], 'geng disbanded -> area removed');
}
