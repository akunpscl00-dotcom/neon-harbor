// Neon Harbor online EVENTS (server side, the source of truth). Every date/time is Asia/Jakarta (WIB).
// Edit EVENT_CONFIG to change dates, rewards or switch an event off. Prices/amounts are DRAFT.
//
//   a. Kumpul Login 7 hari   one claim per WIB day, streak resets if a day is skipped, day 7 = costume
//   b. Event GM              GM-only (server checks isGM): gifts to players in the room + announcements
//   c. Event Berburu         on schedule (and GM can start it): 3 chests + a boss; first finder / killer wins
//   d. Natal & Tahun Baru    decorations + snow 20 Des - 1 Jan, fireworks 31 Des night, 2 event costumes
//   e. Bonus Top Up          extra % Berlian in a date window. DISABLED by default (Midtrans still Sandbox)
import { findCostume, COSTUMES } from '../game/src/costumes.js';
import { findPremium } from '../game/src/catalog.js';
import { blockCenter, roadCenter, PARKS } from '../game/src/config.js';

/**
 * Every event has a start (WIB). From `announceDays` (default 5, "H-5") before the start it shows in the
 * Event panel / bulletin as "Segera hadir" with a countdown; it becomes active at the start.
 */
export const ANNOUNCE_DAYS = 5;
export const EVENT_CONFIG = {
  login: {
    name: 'Kumpul Login 7 Hari',
    start: '2026-12-04T00:00',
    enabled: true,
    // day 1..7. cash = Koin (in-game money), berlian = Berlian, ammoAll = bullets for every gun, armor = full vest
    rewards: [
      { cash: 500 },
      { berlian: 5 },
      { ammoAll: 60, cash: 500 },
      { cash: 1500 },
      { berlian: 10 },
      { cash: 3000, armor: true },
      { costume: 'login_setia', berlian: 20 },
    ],
  },
  hunt: {
    name: 'Berburu Harta & Bos',
    start: '2026-12-04T00:00',
    enabled: true,
    hoursWIB: [10, 13, 16, 19, 21], // starts at the top of these hours
    durationMin: 15,
    chests: 3,
    chestReward: { cash: 1500, berlian: 5 },
    boss: { name: 'Bos Pelabuhan', hp: 600, reward: { cash: 5000, berlian: 30, costume: 'pemburu_harta' } },
  },
  season: {
    name: 'Natal & Tahun Baru',
    start: '2026-12-20T00:00',
    decor: { from: '2026-12-20T00:00', to: '2027-01-01T23:59' },
    fireworks: { from: '2026-12-31T18:00', to: '2027-01-01T03:00' },
    claims: [
      { id: 'natal', name: 'Hadiah Natal', from: '2026-12-20T00:00', to: '2026-12-31T23:59', costume: 'santa_neon' },
      { id: 'tahunbaru', name: 'Hadiah Tahun Baru', from: '2026-12-31T00:00', to: '2027-01-01T23:59', costume: 'kembang_api' },
    ],
  },
  topupBonus: { name: 'Bonus Top Up', start: '2026-12-24T00:00', enabled: false, pct: 20, from: '2026-12-24T00:00', to: '2026-12-31T23:59' },
  gm: { maxBerlian: 1000, maxCash: 100000 },
};

const WIB = 7 * 3600_000;
export const wibDay = (ms) => new Date(ms + WIB).toISOString().slice(0, 10);
export const wibTime = (s) => Date.parse(`${s}:00+07:00`);
const within = (ms, w) => ms >= wibTime(w.from) && ms <= wibTime(w.to) + 59_999;
const DAY = 86400_000;
/** H-5 announcement: { soon, active, startsIn } for anything with a `start` (and optional announceDays). */
export function announce(ev, now) {
  const start = wibTime(ev.start || ev.from);
  const days = ev.announceDays ?? ANNOUNCE_DAYS;
  const active = now >= start;
  return { active, soon: !active && now >= start - days * DAY, startsIn: Math.max(0, start - now), announceFrom: start - days * DAY };
}
/** Events that are announced ("Segera hadir") but not started yet, for the Event panel and bulletin. */
export function upcoming(now, C = EVENT_CONFIG) {
  const list = [];
  for (const [id, ev] of Object.entries({ login: C.login, hunt: C.hunt, season: C.season, topupBonus: C.topupBonus })) {
    if (!ev || ev.enabled === false) continue;
    const a = announce(ev, now);
    if (a.soon) list.push({ id, name: ev.name, from: ev.start, startsIn: a.startsIn });
  }
  for (const c of C.season.claims) {
    const a = announce(c, now);
    if (a.soon) list.push({ id: c.id, name: c.name, from: c.from, startsIn: a.startsIn });
  }
  return list;
}
const prevDay = (day) => wibDay(Date.parse(`${day}T12:00:00+07:00`) - 86400_000);

/** Hunt spots: sidewalk corners all over the city + park centres for the boss. */
const CHEST_SPOTS = [];
for (let i = 1; i < 9; i += 1) for (let j = 1; j < 9; j += 1) CHEST_SPOTS.push({ x: roadCenter(i) + 9.5, z: roadCenter(j) + 9.5 });
const BOSS_SPOTS = PARKS.map(([bx, bz, name]) => ({ x: blockCenter(bx), z: blockCenter(bz), place: name }));

export function createEvents({ db, persist, isGM, notifyPlayer, broadcast, publicProfile, roomPlayers, nowFn = Date.now, onStat = () => {} }) {
  const C = EVENT_CONFIG;
  const huntByRoom = new Map(); // room -> hunt state
  let huntSeq = 0;

  // ------------------------------------------------------------ rewards
  /** Give a reward to an account. Returns the grant the game applies on the phone (cash/ammo/armor). */
  function grant(p, r, why) {
    const out = { why };
    if (r.berlian) { p.berlian += r.berlian; out.berlian = r.berlian; }
    if (r.cash) { p.cash = (p.cash || 0) + r.cash; out.cash = r.cash; }
    if (r.ammoAll) out.ammoAll = r.ammoAll;
    if (r.armor) out.armor = true;
    if (r.item) {
      const it = findPremium(r.item);
      if (it && it.permanent && !p.permanent.includes(it.id)) p.permanent.push(it.id);
      if (it) out.item = it.id;
    }
    if (r.costume && findCostume(r.costume)) {
      p.costumes = p.costumes || [];
      if (p.costumes.includes(r.costume)) { p.berlian += 20; out.berlian = (out.berlian || 0) + 20; out.dupCostume = r.costume; } else { p.costumes.push(r.costume); out.costume = r.costume; }
    }
    return out;
  }
  const describe = (g) => [g.cash && `${g.cash.toLocaleString('id-ID')} Koin`, g.berlian && `${g.berlian} Berlian`, g.ammoAll && `${g.ammoAll} peluru`, g.armor && 'rompi',
    g.costume && `kostum ${findCostume(g.costume).name}`, g.item && findPremium(g.item).name].filter(Boolean).join(' + ');
  const tell = (p, g, note) => notifyPlayer(p.id, { t: 'wallet', profile: publicProfile(p), note, grant: g });

  // ------------------------------------------------------------ a. login
  function loginState(p, now = nowFn()) {
    const L = p.loginEv || { streak: 0, last: null };
    const today = wibDay(now);
    const claimedToday = L.last === today;
    const continues = L.last === prevDay(today);
    const nextDay = claimedToday ? L.streak : continues && L.streak < 7 ? L.streak + 1 : 1;
    return { enabled: C.login.enabled, streak: claimedToday || continues ? L.streak : 0, claimedToday, nextDay, today, rewards: C.login.rewards };
  }
  function claimLogin(p) {
    if (!C.login.enabled) return { error: 'Event login belum aktif' };
    const s = loginState(p);
    if (s.claimedToday) return { error: 'Hadiah hari ini sudah diambil, balik lagi besok' };
    const day = s.nextDay;
    p.loginEv = { streak: day, last: s.today };
    const g = grant(p, C.login.rewards[day - 1], `login hari ${day}`);
    persist(true);
    return { day, grant: g, note: `Kumpul Login hari ${day}: ${describe(g)}` };
  }

  // ------------------------------------------------------------ d. season
  function seasonState(now = nowFn()) {
    return {
      decor: within(now, C.season.decor),
      fireworks: within(now, C.season.fireworks),
      claims: C.season.claims.map((c) => { const a = announce(c, now); return { id: c.id, name: c.name, from: c.from, to: c.to, costume: c.costume, active: within(now, c), soon: a.soon, startsIn: a.startsIn, visible: a.soon || within(now, c) }; }).filter((c) => c.visible),
    };
  }
  function claimSeason(p, id) {
    const c = C.season.claims.find((x) => x.id === id);
    if (!c) return { error: 'event tidak ada' };
    if (!within(nowFn(), c)) return { error: 'Event ini belum mulai atau sudah selesai' };
    p.seasonClaims = p.seasonClaims || [];
    if (p.seasonClaims.includes(id)) return { error: 'Hadiah ini sudah kamu ambil' };
    p.seasonClaims.push(id);
    const g = grant(p, { costume: c.costume }, c.id);
    persist(true);
    return { grant: g, note: `${c.name}: ${describe(g)}` };
  }

  // ------------------------------------------------------------ e. bonus top up
  function topupBonusPct(now = nowFn()) {
    const b = C.topupBonus;
    return b.enabled && within(now, b) ? b.pct : 0;
  }

  // ------------------------------------------------------------ c. hunt
  function slotOf(now) {
    if (!C.hunt.enabled) return null;
    const d = new Date(now + WIB);
    const h = d.getUTCHours();
    const mins = d.getUTCMinutes();
    if (C.hunt.hoursWIB.includes(h) && mins < C.hunt.durationMin) {
      const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h) - WIB;
      return { key: `${wibDay(now)}-${h}`, start, end: start + C.hunt.durationMin * 60_000 };
    }
    return null;
  }
  function nextSlot(now) {
    for (let k = 0; k < 48; k += 1) {
      const t = now + k * 3600_000;
      const d = new Date(t + WIB);
      if (C.hunt.hoursWIB.includes(d.getUTCHours())) {
        const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours()) - WIB;
        if (start > now) return start;
      }
    }
    return null;
  }
  const pick = (list, n) => { const a = [...list]; const out = []; while (out.length < n && a.length) out.push(a.splice(Math.floor(Math.random() * a.length), 1)[0]); return out; };
  function startHunt(room, key, end, by = null) {
    huntSeq += 1;
    const bossAt = pick(BOSS_SPOTS, 1)[0];
    const h = {
      id: `hunt-${huntSeq}`, key, endsAt: end,
      chests: pick(CHEST_SPOTS, C.hunt.chests).map((s, i) => ({ id: `c${i}`, x: +s.x.toFixed(1), z: +s.z.toFixed(1), takenBy: null })),
      boss: { name: C.hunt.boss.name, x: +bossAt.x.toFixed(1), z: +bossAt.z.toFixed(1), place: bossAt.place, hp: C.hunt.boss.hp, max: C.hunt.boss.hp, killedBy: null },
    };
    huntByRoom.set(room, h);
    broadcast(room, { t: 'hunt', hunt: h });
    broadcast(room, { t: 'sys', text: `EVENT BERBURU mulai${by ? ` (dibuka GM ${by})` : ''}! ${C.hunt.chests} peti harta tersebar + ${h.boss.name} di ${h.boss.place}. Lihat tanda emas di peta.` });
    return h;
  }
  function endHunt(room, why) {
    const h = huntByRoom.get(room);
    if (!h) return;
    huntByRoom.delete(room);
    broadcast(room, { t: 'hunt', hunt: null });
    broadcast(room, { t: 'sys', text: why });
  }
  /** Called every few seconds by the server: start/stop scheduled hunts in every room. */
  function tick(rooms) {
    const now = nowFn();
    const slot = slotOf(now);
    for (const room of rooms) {
      const h = huntByRoom.get(room);
      if (h && now > h.endsAt) endHunt(room, 'Event Berburu selesai. Sampai jumpa di jadwal berikutnya!');
      else if (!h && slot && !(huntDone.get(room) === slot.key)) { huntDone.set(room, slot.key); startHunt(room, slot.key, slot.end); }
    }
    for (const room of [...huntByRoom.keys()]) if (!rooms.includes(room)) huntByRoom.delete(room);
  }
  const huntDone = new Map();
  const near = (c, x, z, r) => c.state && Math.hypot(c.state.x - x, c.state.z - z) <= r;
  /** WebSocket {t:'hunt', op:'chest'|'hit'} from a player in a room. */
  function onHunt(c, msg) {
    const h = huntByRoom.get(c.room);
    if (!h) return;
    const p = c.player;
    if (msg.op === 'chest') {
      const ch = h.chests.find((x) => x.id === msg.id);
      if (!ch || ch.takenBy || !near(c, ch.x, ch.z, 5)) return;
      ch.takenBy = p.name;
      const g = grant(p, C.hunt.chestReward, 'peti');
      onStat(p, 'chest');
      persist();
      tell(p, g, `Peti harta! ${describe(g)}`);
      broadcast(c.room, { t: 'hunt', hunt: h });
      broadcast(c.room, { t: 'sys', text: `${p.name} menemukan peti harta! (${h.chests.filter((x) => !x.takenBy).length} tersisa)` });
    } else if (msg.op === 'hit') {
      const b = h.boss;
      if (!b || b.killedBy || !near(c, b.x, b.z, 120)) return;
      const now = Date.now();
      if (now - (c.lastHuntHit || 0) < 50) return; // ~20 hits a second at most
      c.lastHuntHit = now;
      const dmg = Math.max(0, Math.min(40, Number(msg.dmg) || 0));
      b.hp = Math.max(0, b.hp - dmg);
      if (b.hp === 0) {
        b.killedBy = p.name;
        const g = grant(p, C.hunt.boss.reward, 'bos');
        onStat(p, 'boss');
        persist(true);
        tell(p, g, `Kamu kalahkan ${b.name}! ${describe(g)}`);
        broadcast(c.room, { t: 'sys', text: `${p.name} mengalahkan ${b.name} dan dapat kostum Pemburu Harta!` });
      }
      c.huntDirty = true;
      h.dirty = true;
    }
    if (h.chests.every((x) => x.takenBy) && h.boss.killedBy) endHunt(c.room, 'Semua harta sudah ditemukan. Event Berburu selesai!');
  }
  /** Boss health is sent at most 4 times a second. */
  setInterval(() => { for (const [room, h] of huntByRoom) if (h.dirty) { h.dirty = false; broadcast(room, { t: 'hunt', hunt: h }); } }, 250).unref();

  // ------------------------------------------------------------ b. GM
  function onGM(c, msg, roomMembers) {
    const p = c.player;
    if (!isGM(p)) return { error: 'khusus GM' }; // never trust the phone
    db.gmLog = db.gmLog || [];
    const log = (entry) => { db.gmLog.push({ at: new Date().toISOString(), gm: p.id, ...entry }); if (db.gmLog.length > 500) db.gmLog.shift(); persist(); };
    if (msg.op === 'announce') {
      const text = String(msg.text || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 160);
      if (!text) return { error: 'pengumuman kosong' };
      broadcast(c.room, { t: 'announce', from: p.name, text });
      log({ op: 'announce', text });
      return { ok: true };
    }
    if (msg.op === 'hunt') {
      if (huntByRoom.get(c.room)) return { error: 'Event Berburu sedang jalan' };
      startHunt(c.room, `gm-${Date.now()}`, nowFn() + C.hunt.durationMin * 60_000, p.name);
      log({ op: 'hunt' });
      return { ok: true };
    }
    if (msg.op === 'gift') {
      const members = roomMembers(c.room).filter((x) => x.id !== p.id);
      const targets = msg.to === 'room' ? members : members.filter((x) => x.id === msg.to);
      if (!targets.length) return { error: 'pemain tidak ada di room ini' };
      let reward;
      if (msg.kind === 'berlian') reward = { berlian: Math.max(1, Math.min(C.gm.maxBerlian, Math.floor(Number(msg.amount) || 0))) };
      else if (msg.kind === 'cash') reward = { cash: Math.max(1, Math.min(C.gm.maxCash, Math.floor(Number(msg.amount) || 0))) };
      else if (msg.kind === 'costume' && findCostume(msg.id)) reward = { costume: msg.id };
      else if (msg.kind === 'item' && findPremium(msg.id) && findPremium(msg.id).permanent) reward = { item: msg.id };
      else return { error: 'hadiah tidak valid' };
      for (const t of targets) {
        const g = grant(t, reward, 'gm');
        tell(t, g, `Hadiah dari GM ${p.name}: ${describe(g)}`);
      }
      persist(true);
      const what = describe({ ...reward, berlian: reward.berlian, cash: reward.cash });
      broadcast(c.room, { t: 'sys', text: `GM ${p.name} membagikan ${what} ke ${msg.to === 'room' ? 'semua pemain di room' : targets[0].name}!` });
      log({ op: 'gift', to: targets.map((t) => t.id), reward });
      return { ok: true, count: targets.length };
    }
    return { error: 'perintah GM tidak dikenal' };
  }

  // ------------------------------------------------------------ panel
  function state(p, room) {
    const now = nowFn();
    const h = room ? huntByRoom.get(room) : null;
    return {
      now, today: wibDay(now),
      login: p ? loginState(p, now) : { enabled: C.login.enabled, rewards: C.login.rewards },
      season: { ...seasonState(now), claimed: p ? p.seasonClaims || [] : [] },
      hunt: { enabled: C.hunt.enabled, active: h || null, nextAt: nextSlot(now), hoursWIB: C.hunt.hoursWIB, durationMin: C.hunt.durationMin, chestReward: C.hunt.chestReward, boss: C.hunt.boss },
      topupBonus: { enabled: !!topupBonusPct(now), pct: C.topupBonus.pct, from: C.topupBonus.from, to: C.topupBonus.to },
      upcoming: upcoming(now, C),
      gm: p ? isGM(p) : false,
    };
  }

  return { grant, describe, claimLogin, claimSeason, topupBonusPct, tick, onHunt, onGM, state, huntOf: (room) => huntByRoom.get(room) || null, allCostumes: () => COSTUMES.map((x) => x.id) };
}
