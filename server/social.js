// Neon Harbor phase 2 (server side, the source of truth):
//   moderation  chat filter (*** mask), anti-spam, Lapor, GM mute / kick / ban / unban, bans persisted
//   anti-cheat  Koin changes bounded by the server, speed / teleport check, PvP damage + fire-rate caps, log
//   kerjaan     job / heist start + finish checked against time and position; Koin paid by the server
//   misi harian 3 per WIB day; peringkat mingguan (Senin-Minggu WIB); perang geng; PvP with safe zones
//   garasi      car mods (paint, velg, neon, mesin) per car, visible to others
//   teman, geng friend requests, online status, geng (max 20), geng chat, join a friend's room
import crypto from 'node:crypto';
import { WEAPONS, maxHit } from '../game/src/config.js';
import { findPremium, GARAGE_MODS, findMod, modCurrency } from '../game/src/catalog.js';
import { JOBS, HEIST, KILL_REWARDS, PVP, SPOTS, TRIP_POINTS, jobPay, inSafeZone, dailyFor, LEADERBOARDS, LEADERBOARD_REWARDS, GANG_WAR, GANG } from '../game/src/jobs.js';
import { OM_COUNT, ONLINE_MISSIONS, findOM, omSteps, omMinSec, omFixedBase, omReward, GANG_AREA, gangTier, gangColor, areaFits, pickPlot, inArea } from '../game/src/onlinemissions.js';

const WIB = 7 * 3600_000;
export const wibDay = (ms) => new Date(ms + WIB).toISOString().slice(0, 10);
/** Monday (WIB date) of the week that contains ms. */
export function weekKey(ms) {
  const d = new Date(ms + WIB);
  const dow = (d.getUTCDay() + 6) % 7; // 0 = Monday
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow)).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- chat filter
// Indonesian + English swear words / insults. Matched on letters only, so "a n j i n g", "4nj1ng" and
// "ANJING!!" are caught too. Edit the list freely.
const BAD = ['anjing', 'anjg', 'anjir', 'ajg', 'babi', 'bangsat', 'bngst', 'bajingan', 'kontol', 'kntl', 'memek', 'mmk', 'ngentot', 'ngewe', 'entot', 'jancok', 'jancuk', 'cok', 'asu', 'goblok', 'goblog', 'tolol', 'bego', 'idiot', 'kampret', 'tai', 'taik', 'pantek', 'pepek', 'lonte', 'perek', 'pelacur', 'bencong', 'jembut', 'titit', 'brengsek', 'keparat', 'setan', 'monyet', 'fuck', 'fck', 'fuk', 'shit', 'bitch', 'bastard', 'asshole', 'dick', 'pussy', 'cunt', 'nigger', 'nigga', 'faggot', 'retard', 'whore', 'slut', 'motherfucker', 'wtf', 'stfu'];
const LEET = { 4: 'a', '@': 'a', 3: 'e', 1: 'i', '!': 'i', 0: 'o', 5: 's', $: 's', 7: 't', 9: 'g' };
const norm = (w) => w.toLowerCase().replace(/[4@31!05$79]/g, (c) => LEET[c]).replace(/[^a-z]/g, '').replace(/(.)\1+/g, '$1');
const BAD_N = [...new Set(BAD.map(norm))];
const SHORT = new Set(BAD_N.filter((b) => b.length <= 3)); // short ones only as a whole word
export function filterChat(text) {
  let hit = 0;
  // whole words first
  let out = text.replace(/[\p{L}\p{N}@$!]+/gu, (w) => {
    const n = norm(w);
    if (!n) return w;
    if (SHORT.has(n) || BAD_N.some((b) => b.length > 3 && n.includes(b))) { hit += 1; return '*'.repeat(Math.max(3, Math.min(8, w.length))); }
    return w;
  });
  // spaced-out letters ("a n j i n g")
  out = out.replace(/(?:\b\p{L}\b[ ._-]?){4,}/gu, (seq) => {
    const n = norm(seq);
    if (BAD_N.some((b) => b.length > 3 && n.includes(b))) { hit += 1; return '***'; }
    return seq;
  });
  return { text: out, hit };
}

const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);

export function createSocial({ db, persist, isGM, isCoGM = () => 0, notifyPlayer, broadcast, publicProfile, clients, rooms, nowFn = Date.now, addCash, omAllowed = () => true }) {
  db.gangAreas = db.gangAreas || {};
  db.bans = db.bans || {};
  db.mutes = db.mutes || {};
  db.reports = db.reports || [];
  db.cheatLog = db.cheatLog || [];
  db.gangs = db.gangs || {};
  db.board = db.board || { week: weekKey(nowFn()), last: null };
  db.gangWar = db.gangWar || { week: weekKey(nowFn()), wins: {}, last: null };

  const P = (id) => db.players[id];
  const online = (id) => { for (const [ws, c] of clients) if (c.player.id === id && ws.readyState === 1) return { ws, c }; return null; };
  const sendTo = (id, msg) => notifyPlayer(id, msg);
  const tellProfile = (p, note, grant) => sendTo(p.id, { t: 'wallet', profile: publicProfile(p), note, grant });

  // ------------------------------------------------------------ anti-cheat log
  function flag(p, kind, detail) {
    if (!p || isGM(p)) return;
    db.cheatLog.push({ at: new Date().toISOString(), id: p.id, name: p.name, kind, detail });
    if (db.cheatLog.length > 500) db.cheatLog.shift();
    p.flags = (p.flags || 0) + 1;
    persist();
  }

  // ------------------------------------------------------------ Koin: bounded client reports
  // Koin from driving around / pickups is earned on the phone, so /api/sync may raise it, but only by an
  // allowance that grows with online time (and server payouts). Anything above is cut and logged.
  const FREE_RATE = 400 / 60; // Koin per online second the phone may earn by itself (pickups, offline-style)
  const FREE_CAP = Number(process.env.KOIN_FREE_CAP || 20000);
  const START_ALLOW = Number(process.env.KOIN_START_ALLOW || 2000);
  function allowance(p, now = nowFn()) {
    const a = p.koinAllow || { v: START_ALLOW, at: now };
    const v = Math.min(Math.max(FREE_CAP, START_ALLOW), a.v + ((now - a.at) / 1000) * FREE_RATE);
    return { v, at: now };
  }
  /** Apply a cash value reported by the phone. Returns the accepted value. */
  function reportCash(p, cash, now = nowFn()) {
    if (isCoGM(p) || isGM(p)) return p.cash; // GM + Co-GM: the phone shows full Koin; the stored balance never moves from reports
    if (!Number.isFinite(cash) || cash < 0) return p.cash;
    cash = Math.floor(Math.min(cash, 100_000_000));
    if (isGM(p) || cash <= p.cash) { p.cash = cash; return p.cash; }
    const a = allowance(p, now);
    const up = cash - p.cash;
    if (up > a.v) { flag(p, 'koin', `+${up} Koin dilaporkan, diizinkan ${Math.floor(a.v)}`); p.cash += Math.floor(a.v); a.v = 0; } else { p.cash = cash; a.v -= up; }
    p.koinAllow = a;
    return p.cash;
  }
  /** Koin paid by the server (jobs, kills, rewards): never counts against the allowance. */
  function pay(p, n, why) {
    n = Math.floor(n);
    if (n <= 0 || isCoGM(p)) return 0; // Co-GM: shopping is free, so jobs / missions / heists / areas pay no Koin
    p.cash = (p.cash || 0) + n;
    stat(p, 'earn', n);
    return n;
  }

  // ------------------------------------------------------------ stats, daily missions, weekly boards
  function stat(p, key, n = 1) {
    const now = nowFn();
    const day = wibDay(now);
    if (!p.daily || p.daily.day !== day) p.daily = { day, c: {}, claimed: [] };
    p.daily.c[key] = (p.daily.c[key] || 0) + n;
    const wk = weekKey(now);
    if (!p.week || p.week.key !== wk) p.week = { key: wk, misi: 0, bos: 0 };
    if (key === 'job' || key === 'daily' || key === 'heist') p.week.misi += n;
    if (key === 'boss' || key === 'chest') p.week.bos += n;
  }
  function dailyState(p) {
    const day = wibDay(nowFn());
    const d = p.daily && p.daily.day === day ? p.daily : { day, c: {}, claimed: [] };
    return { day, missions: dailyFor(day).map((m) => ({ ...m, have: Math.min(m.n, d.c[m.stat] || 0), done: (d.c[m.stat] || 0) >= m.n, claimed: d.claimed.includes(m.id) })) };
  }
  function claimDaily(p, id) {
    const st = dailyState(p);
    const m = st.missions.find((x) => x.id === id);
    if (!m) return { status: 404, error: 'misi tidak ada hari ini' };
    if (m.claimed) return { status: 409, error: 'hadiah sudah diambil' };
    if (!m.done) return { status: 409, error: `belum selesai (${m.have}/${m.n})` };
    if (!p.daily || p.daily.day !== st.day) p.daily = { day: st.day, c: {}, claimed: [] };
    p.daily.claimed.push(id);
    const got = pay(p, m.cash, 'daily');
    stat(p, 'daily');
    persist(true);
    return { ok: true, grant: { cash: got } };
  }

  const ranked = (p) => !isGM(p) && !isCoGM(p) && !db.bans[p.id] && p.name;
  function boardOf(id, wk) {
    const list = Object.values(db.players).filter(ranked).map((p) => {
      const w = p.week && p.week.key === wk ? p.week : { misi: 0, bos: 0 };
      const v = id === 'kaya' ? p.cash || 0 : id === 'misi' ? w.misi : w.bos;
      return { id: p.id, name: p.name, v };
    }).filter((x) => x.v > 0);
    list.sort((a, b) => b.v - a.v || a.name.localeCompare(b.name));
    return list.slice(0, 10);
  }
  function gangBoard() {
    const wins = db.gangWar.week === weekKey(nowFn()) ? db.gangWar.wins : {};
    return Object.entries(wins).map(([gid, v]) => ({ id: gid, name: db.gangs[gid] ? `[${db.gangs[gid].tag}] ${db.gangs[gid].name}` : 'geng bubar', v })).sort((a, b) => b.v - a.v).slice(0, 10);
  }
  function boards(p) {
    const wk = weekKey(nowFn());
    const out = LEADERBOARDS.map((b) => ({ ...b, top: boardOf(b.id, wk), me: p ? (boardOf(b.id, wk).findIndex((x) => x.id === p.id) + 1) || null : null }));
    out.push({ id: 'geng', name: 'Perang Geng', unit: 'menang', desc: 'Kemenangan perang geng minggu ini', top: gangBoard() });
    const omTop = omBoard();
    out.push({ id: 'om', name: 'Misi Online', unit: 'level', desc: 'Level Misi Online tertinggi (GM tidak dihitung)', top: omTop, me: p ? (omTop.findIndex((x) => x.id === p.id) + 1) || null : null });
    const ends = Date.parse(`${wk}T00:00:00+07:00`) + 7 * 86400_000;
    return { week: wk, endsIn: ends - nowFn(), boards: out, rewards: LEADERBOARD_REWARDS, last: db.board.last };
  }
  /** Monday 00:00 WIB: top 3 of each board get their prize, then a new week starts. */
  function weeklyReset() {
    const wk = weekKey(nowFn());
    if (db.board.week === wk) return false;
    const old = db.board.week;
    const winners = {};
    for (const b of LEADERBOARDS) {
      const top = boardOf(b.id, old).slice(0, 3);
      winners[b.id] = top.map((x) => ({ name: x.name, v: x.v }));
      top.forEach((x, i) => {
        const p = P(x.id);
        const r = LEADERBOARD_REWARDS[i];
        if (!p || !r) return;
        pay(p, r.cash, 'board');
        if (r.costume) { p.costumes = p.costumes || []; if (!p.costumes.includes(r.costume)) p.costumes.push(r.costume); }
        tellProfile(p, `Juara ${i + 1} ${b.name} minggu lalu: +${r.cash.toLocaleString('id-ID')} Koin${r.costume ? ' + kostum Juara Mingguan' : ''}`, { cash: r.cash });
      });
    }
    db.board = { week: wk, last: { week: old, winners } };
    persist(true);
    return true;
  }

  // ------------------------------------------------------------ moderation
  const muted = (p) => (db.mutes[p.id] || 0) > nowFn();
  const banned = (p) => !!db.bans[p.id];
  function chat(c, raw) {
    const p = c.player;
    const now = nowFn();
    if (banned(p)) return null;
    if (muted(p)) { sendTo(p.id, { t: 'sys', text: `Kamu dibisukan sampai ${new Date(db.mutes[p.id] + WIB).toISOString().slice(11, 16)} WIB` }); return null; }
    let text = clean(raw, 120);
    if (!text) return null;
    // anti-spam: 1 message / second, 6 per 15 s, the same text 3x in a row
    c.chatTimes = (c.chatTimes || []).filter((t) => now - t < 15000);
    if (c.lastChat && now - c.lastChat < 1000) return null;
    c.lastChat = now;
    c.chatTimes.push(now);
    const same = c.lastText === text.toLowerCase();
    c.sameCount = same ? (c.sameCount || 1) + 1 : 1;
    c.lastText = text.toLowerCase();
    if (c.chatTimes.length > 6 || c.sameCount >= 3) {
      db.mutes[p.id] = now + 2 * 60_000;
      c.chatTimes = [];
      persist();
      sendTo(p.id, { t: 'sys', text: 'Jangan spam ya. Kamu dibisukan 2 menit.' });
      return null;
    }
    const f = filterChat(text);
    if (f.hit) { c.badWords = (c.badWords || 0) + f.hit; if (c.badWords >= 5) { db.mutes[p.id] = now + 5 * 60_000; c.badWords = 0; persist(); sendTo(p.id, { t: 'sys', text: 'Terlalu banyak kata kasar. Kamu dibisukan 5 menit.' }); } }
    (c.recent = c.recent || []).push(f.text);
    if (c.recent.length > 5) c.recent.shift();
    return f.text;
  }
  function report(c, msg) {
    const p = c.player;
    const now = nowFn();
    c.reportTimes = (c.reportTimes || []).filter((t) => now - t < 600_000);
    if (c.reportTimes.length >= 5) return { error: 'terlalu banyak laporan, coba lagi nanti' };
    const t = P(String(msg.id || ''));
    if (!t || t.id === p.id) return { error: 'pemain tidak ada' };
    const tOn = online(t.id);
    c.reportTimes.push(now);
    db.reports.push({ id: crypto.randomUUID().slice(0, 8), at: new Date(now).toISOString(), from: p.id, fromName: p.name, target: t.id, targetName: t.name, reason: clean(msg.reason, 30) || 'lainnya', note: clean(msg.note, 120), chat: tOn ? (tOn.c.recent || []).slice(-5) : [], status: 'baru' });
    if (db.reports.length > 300) db.reports.shift();
    persist();
    for (const [ws, cc] of clients) if ((isGM(cc.player) || isCoGM(cc.player)) && ws.readyState === 1) ws.send(JSON.stringify({ t: 'sys', text: `Laporan baru: ${p.name} melaporkan ${t.name} (${clean(msg.reason, 30)})`, g: 'gm' }));
    return { ok: true };
  }
  /** GM moderation ops (server-checked). */
  // Co-GM (moderator) may only do these; never on the GM or another Co-GM
  const CO_GM_OPS = new Set(['reports', 'resolve', 'mute', 'unmute', 'kick', 'ban', 'unban', 'announce']);
  function moderate(c, msg) {
    const gm = c.player;
    const co = isCoGM(gm);
    if (!isGM(gm) && !co) return { error: 'khusus GM' };
    if (co && !CO_GM_OPS.has(msg.op)) return { error: 'khusus GM (Co-GM cuma bisa moderasi)' };
    const t = msg.id ? P(String(msg.id)) : null;
    const staff = (x) => isGM(x) || (co && isCoGM(x)); // Co-GM can't touch GM or other Co-GMs; GM can act on Co-GMs
    const who = co ? `Co-GM${co}` : 'GM';
    const log = (op, extra = {}) => { db.gmLog = db.gmLog || []; db.gmLog.push({ at: new Date(nowFn()).toISOString(), gm: gm.id, by: gm.name, role: who, op, target: t && t.id, targetName: t && t.name, ...extra }); if (db.gmLog.length > 500) db.gmLog.shift(); };
    if (msg.op === 'announce') {
      if (!co) return null; // the GM's announce lives in events.js
      const text = String(msg.text || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 160);
      if (!text) return { error: 'pengumuman kosong' };
      broadcast(c.room, { t: 'announce', from: `${gm.name} (${who})`, text });
      log('announce', { text }); persist();
      return { ok: true };
    }
    if (msg.op === 'staffLog') {
      if (co) return { error: 'khusus GM' };
      return { ok: true, staffLog: (db.gmLog || []).filter((x) => x.role && x.role !== 'GM').slice(-100).reverse() };
    }
    switch (msg.op) {
      case 'reports': return { ok: true, reports: db.reports.slice(-50).reverse(), cheats: db.cheatLog.slice(-30).reverse(), bans: Object.entries(db.bans).map(([id, b]) => ({ id, name: P(id) ? P(id).name : id, ...b })), mutes: Object.entries(db.mutes).filter(([, u]) => u > nowFn()).map(([id, until]) => ({ id, name: P(id) ? P(id).name : id, until })) };
      case 'resolve': { const r = db.reports.find((x) => x.id === msg.report); if (!r) return { error: 'laporan tidak ada' }; r.status = 'selesai'; persist(); return { ok: true }; }
      case 'mute': {
        if (!t || staff(t)) return { error: t && staff(t) ? 'tidak bisa menindak GM / Co-GM' : 'pemain tidak valid' };
        const min = Math.max(1, Math.min(7 * 24 * 60, Math.floor(Number(msg.minutes) || 10)));
        db.mutes[t.id] = nowFn() + min * 60_000; log('mute', { min }); persist(true);
        sendTo(t.id, { t: 'sys', text: `Kamu dibisukan ${who} selama ${min} menit.` });
        return { ok: true };
      }
      case 'unmute': if (!t) return { error: 'pemain tidak valid' }; delete db.mutes[t.id]; log('unmute'); persist(true); return { ok: true };
      case 'kick': {
        if (!t || staff(t)) return { error: t && staff(t) ? 'tidak bisa menindak GM / Co-GM' : 'pemain tidak valid' };
        const o = online(t.id); if (!o) return { error: 'pemain tidak online' };
        o.ws.send(JSON.stringify({ t: 'kicked', reason: clean(msg.reason, 80) || `dikeluarkan ${who}` })); o.ws.close(4008, 'kick'); log('kick'); persist();
        return { ok: true };
      }
      case 'ban': {
        if (!t || staff(t)) return { error: t && staff(t) ? 'tidak bisa menindak GM / Co-GM' : 'pemain tidak valid' };
        db.bans[t.id] = { at: new Date().toISOString(), by: gm.id, reason: clean(msg.reason, 80) || 'melanggar aturan' };
        for (const [ws, cc] of clients) if (cc.player.id === t.id) { ws.send(JSON.stringify({ t: 'kicked', ban: true, reason: db.bans[t.id].reason })); ws.close(4007, 'banned'); }
        log('ban'); persist(true);
        return { ok: true };
      }
      case 'unban': if (!t) return { error: 'pemain tidak valid' }; delete db.bans[t.id]; log('unban'); persist(true); return { ok: true };
      case 'areas': case 'areaRemove': case 'areaRestore': { const r = gmAreas(msg.op, String(msg.gang || '')); if (r && r.ok && msg.op !== 'areas') log(msg.op, { gang: msg.gang }); return r; }
      default: return null; // not a moderation op
    }
  }

  // ------------------------------------------------------------ movement sanity (WS 's')
  const MAX_SPEED = 75; // m/s: fastest car (Sabre 52) + engine level 3 + margin
  function checkMove(c, x, z, now = nowFn()) {
    const s = c.state;
    if (!s || !c.lastMoveAt) { c.lastMoveAt = now; return true; }
    const dt = Math.max(0.05, (now - c.lastMoveAt) / 1000);
    const d = Math.hypot(x - s.x, z - s.z);
    if (c.allowJumpUntil && now < c.allowJumpUntil) { c.lastMoveAt = now; return true; } // respawn / call to a friend
    if (d > MAX_SPEED * dt + 6) {
      c.badMoves = (c.badMoves || 0) + 1;
      if (c.badMoves === 3 || c.badMoves % 20 === 0) flag(c.player, 'teleport', `${Math.round(d)} m dalam ${dt.toFixed(2)} s`);
      if (c.badMoves > 2) return false; // the position is not accepted
    } else c.badMoves = Math.max(0, (c.badMoves || 0) - 1);
    c.lastMoveAt = now;
    return true;
  }

  // ------------------------------------------------------------ PvP
  const playMin = (p) => (p.playSec || 0) / 60;
  const isNewbie = (p) => !isGM(p) && playMin(p) < PVP.newbieMin;
  const sameGang = (a, b) => a.gang && a.gang === b.gang;
  const friends = (a, b) => (a.friends || []).includes(b.id) && (b.friends || []).includes(a.id);
  /** Why a hit from a on b deals no damage (null = it does). */
  function noDamageReason(ca, cb, maint) {
    if (!PVP.enabled) return 'PvP mati';
    if (isGM(cb.player)) return 'GM kebal';
    if (maint) return 'maintenance';
    if (!ca.state || !cb.state) return 'posisi belum ada';
    if (inSafeZone(ca.state.x, ca.state.z) || inSafeZone(cb.state.x, cb.state.z)) return 'zona aman';
    if (inOwnArea(cb.player, cb.state.x, cb.state.z)) return 'wilayah geng';
    if (isNewbie(ca.player) || isNewbie(cb.player)) return 'pemain baru (perlindungan 30 menit)';
    if (cb.inHouse) return 'di dalam rumah';
    return null;
  }
  /** Reward rules for a PvP kill: what the killer gets. */
  function killReward(killer, victim, now = nowFn()) {
    if (isGM(killer)) return { cash: 0, why: 'GM tidak dapat hadiah' };
    if (isGM(victim)) return { cash: 0, why: 'GM tidak bisa dirampok' };
    if (isCoGM(killer)) return { cash: 0, why: 'Co-GM tidak dapat hadiah' };
    if (isCoGM(victim)) return { cash: 0, why: 'Co-GM tidak bisa dirampok' };
    if (friends(killer, victim)) return { cash: 0, why: 'teman sendiri' };
    if (sameGang(killer, victim)) return { cash: 0, why: 'anggota geng sendiri' };
    killer.pvpLast = killer.pvpLast || {};
    const last = killer.pvpLast[victim.id] || 0;
    if (now - last < PVP.sameVictimMin * 60_000) return { cash: 0, why: `pemain yang sama dalam ${PVP.sameVictimMin} menit` };
    killer.pvpLast[victim.id] = now;
    for (const [id, t] of Object.entries(killer.pvpLast)) if (now - t > PVP.sameVictimMin * 60_000) delete killer.pvpLast[id];
    const cash = Math.floor(((victim.cash || 0) * PVP.dropPct) / 100);
    return { cash, why: null };
  }
  function onHit(c, msg, maint) {
    const now = nowFn();
    const w = WEAPONS[msg.w];
    const targetWs = [...clients].find(([, x]) => x.player.id === msg.id && x.room === c.room);
    if (!w || !targetWs) return;
    const [tws, tc] = targetWs;
    // the attacker must own the weapon
    if (msg.w !== 'fists' && !ownsWeaponFn(c.player, msg.w)) { flag(c.player, 'senjata', `menembak pakai ${msg.w} tanpa punya`); return; }
    // fire-rate cap (per weapon, a bit of slack for network jitter)
    c.lastHit = c.lastHit || {};
    // (area weapons hit every player in the blast, so their gap is counted per target)
    const minGap = (w.rate || 0.3) * 1000 * 0.7;
    const gapKey = w.blast ? `${msg.w}:${msg.id}` : msg.w;
    if (now - (c.lastHit[gapKey] || 0) < minGap) { c.fast = (c.fast || 0) + 1; if (c.fast === 5) flag(c.player, 'tembak cepat', `${msg.w} terlalu cepat`); return; }
    c.lastHit[gapKey] = now;
    // damage cap and range check: every pellet + headshot multiplier of the weapon (config.js maxHit).
    // Skins are cosmetic: the cap never depends on the skin.
    const maxDmg = maxHit(msg.w);
    let dmg = Math.max(0, Math.min(Number(msg.dmg) || 0, maxDmg));
    if (Number(msg.dmg) > maxDmg * 1.05) flag(c.player, 'damage', `${msg.dmg} > ${maxDmg} (${msg.w})`);
    if (c.state && tc.state) {
      const d = Math.hypot(c.state.x - tc.state.x, c.state.z - tc.state.z);
      if (d > (w.range || 3) + (w.blast || 0) + 8) { flag(c.player, 'jarak', `${Math.round(d)} m dengan ${msg.w}`); return; }
    }
    const why = noDamageReason(c, tc, maint);
    if (why) { sendTo(c.player.id, { t: 'pvp', blocked: why, id: tc.player.id }); return; }
    dmg = Math.round(dmg * 0.5); // players are tougher than NPCs (half damage, like the police change)
    tc.hp = Math.max(0, (tc.hp ?? 100) - dmg);
    tc.lastAttacker = c.player.id;
    if (tws.readyState === 1) tws.send(JSON.stringify({ t: 'hurt', dmg, hp: tc.hp, from: c.player.name }));
    if (tc.hp > 0) return;
    // a kill
    tc.hp = 100;
    const killer = c.player; const victim = tc.player;
    const r = killReward(killer, victim, now);
    if (r.cash > 0) { victim.cash -= r.cash; pay(killer, r.cash, 'pvp'); stat(killer, 'pvpkill'); }
    persist();
    sendTo(killer.id, { t: 'wallet', profile: publicProfile(killer), note: r.cash > 0 ? `Kamu mengalahkan ${victim.name}: +${r.cash.toLocaleString('id-ID')} Koin (10% Koin bawaannya)` : `Kamu mengalahkan ${victim.name} (tanpa hadiah: ${r.why})`, grant: r.cash > 0 ? { cash: r.cash } : null });
    if (tws.readyState === 1) tws.send(JSON.stringify({ t: 'killed', by: killer.name, lost: r.cash, profile: publicProfile(victim) }));
    broadcast(c.room, { t: 'sys', text: `${killer.name} mengalahkan ${victim.name}` });
  }
  let ownsWeaponFn = () => false;

  // ------------------------------------------------------------ NPC kill rewards (WS 'npc')
  function onNpcKill(c, msg) {
    const p = c.player;
    const kind = msg.kind === 'rival' ? 'rival' : msg.kind === 'thug' ? 'thug' : null;
    if (!kind || isGM(p)) return null;
    const now = nowFn();
    c.npcTimes = (c.npcTimes || []).filter((t) => now - t < 3600_000);
    if (c.npcTimes.length >= KILL_REWARDS.maxPerHour) return null;
    if (c.lastNpc && now - c.lastNpc < 700) { flag(p, 'npc', 'kill NPC terlalu cepat'); return null; }
    c.lastNpc = now;
    if (omKill(c, kind, now)) { stat(p, 'npckill'); return null; } // counted for Misi Online (paid x2 when the mission is done)
    c.npcTimes.push(now);
    const got = pay(p, KILL_REWARDS[kind], 'npc');
    stat(p, 'npckill');
    persist();
    return got;
  }
  function onEscape(c, msg = {}) {
    const now = nowFn();
    omEscape(c, Math.max(0, Math.min(5, Math.floor(Number(msg.stars) || 0))), now);
    if (c.lastEscape && now - c.lastEscape < 120_000) return false;
    c.lastEscape = now;
    stat(c.player, 'escape');
    persist();
    return true;
  }

  // ------------------------------------------------------------ jobs + heist
  const near = (a, b, r) => a && b && Math.hypot(a.x - b.x, a.z - b.z) <= r;
  const pickTrip = (from, minD = 120, maxD = 420) => {
    const pool = TRIP_POINTS.filter((q) => { const d = Math.hypot(q.x - from.x, q.z - from.z); return d >= minD && d <= maxD; });
    return pool[Math.floor(Math.random() * pool.length)] || TRIP_POINTS[0];
  };
  function startJob(p, id, pos, om = null) {
    const now = nowFn();
    if (id === 'heist') {
      const left = (p.heistAt || 0) + HEIST.cooldownMin * 60_000 - now;
      if (!om && left > 0 && !isGM(p)) return { status: 429, error: `Bank masih dijaga. Coba lagi ${Math.ceil(left / 60000)} menit lagi` };
      p.job = { id, token: crypto.randomUUID(), at: now, om: om ? om.level : null };
      const heist = om ? { ...HEIST, crackSec: om.crackSec, escapeMeters: om.escapeMeters, heat: om.heat, limitSec: om.limitSec } : HEIST;
      return { ok: true, job: { ...p.job, heist, bank: SPOTS.bank } };
    }
    const j = JOBS[id];
    if (!j) return { status: 404, error: 'kerjaan tidak ada' };
    const start = SPOTS[j.at];
    let trip = null;
    if (id === 'taksi' || id === 'ojek') { const a = pickTrip(start, 30, 200); trip = { pickup: a, drop: pickTrip(a) }; }
    if (id === 'ambulans') { const a = pickTrip(start, 150, 450); trip = { pickup: a, drop: SPOTS.hospital }; }
    if (trip) trip.dist = Math.round(Math.hypot(trip.pickup.x - trip.drop.x, trip.pickup.z - trip.drop.z));
    p.job = { id, token: crypto.randomUUID(), at: now, trip, om: om ? om.level : null };
    return { ok: true, job: { ...p.job, def: om ? { ...j, limitSec: om.limitSec, steps: om.steps } : j } };
  }
  function finishJob(p, body, posOf) {
    const now = nowFn();
    const job = p.job;
    if (!job || job.token !== body.token) return { status: 409, error: 'tidak ada kerjaan yang jalan' };
    const sec = (now - job.at) / 1000;
    const pos = posOf(p);
    p.job = null;
    const om = job.om ? findOM(job.om) : null;
    if (om && (!p.omRun || p.omRun.level !== job.om)) return { status: 409, error: 'misi online sudah tidak jalan' };
    if (job.id === 'heist' && om) {
      if (sec < om.crackSec + 10) { flag(p, 'misi', `rampok bank misi ${om.level} selesai ${sec.toFixed(0)} s`); return { status: 400, error: 'terlalu cepat' }; }
      if (sec > om.limitSec + 30) return { status: 409, error: 'waktu misi habis, coba lagi' };
      if (pos && !(Math.hypot(pos.x - SPOTS.bank.x, pos.z - SPOTS.bank.z) >= om.escapeMeters * 0.9)) return { status: 400, error: 'kamu belum kabur jauh dari bank' };
      const [lo, hi] = HEIST.payout;
      const base = lo + Math.floor(Math.random() * (hi - lo + 1) / 100) * 100;
      stat(p, 'heist');
      return { ok: true, ...completeOM(p, base), sec };
    }
    if (job.id === 'heist') {
      if (sec < HEIST.minSec) { flag(p, 'kerjaan', `rampok bank selesai ${sec.toFixed(0)} s`); return { status: 400, error: 'terlalu cepat' }; }
      if (pos && !(Math.hypot(pos.x - SPOTS.bank.x, pos.z - SPOTS.bank.z) >= HEIST.escapeMeters * 0.9)) return { status: 400, error: 'kamu belum kabur jauh dari bank' };
      p.heistAt = now;
      const [lo, hi] = HEIST.payout;
      const got = isGM(p) ? 0 : pay(p, lo + Math.floor(Math.random() * (hi - lo + 1) / 100) * 100, 'heist');
      stat(p, 'heist');
      persist(true);
      return { ok: true, grant: { cash: got }, sec };
    }
    const j = om ? { ...JOBS[job.id], limitSec: om.limitSec, steps: om.steps } : JOBS[job.id];
    if (sec < j.minSec) { flag(p, 'kerjaan', `${job.id} selesai ${sec.toFixed(0)} s (min ${j.minSec})`); return { status: 400, error: 'terlalu cepat, tidak masuk akal' }; }
    if (sec > j.limitSec + 30) return { status: 409, error: 'waktu habis' };
    if (job.trip && pos && !near(pos, job.trip.drop, 30)) { flag(p, 'kerjaan', `${job.id} selesai jauh dari tujuan`); return { status: 400, error: 'kamu belum sampai tujuan' }; }
    const steps = Math.max(0, Math.min(j.steps, Math.floor(Number(body.steps) || 0)));
    const damage = Math.max(0, Math.min(100, Number(body.damage) || 0));
    if (om && j.steps > 1 && steps < j.steps) return { status: 400, error: `misi butuh ${j.steps} kali, baru ${steps}` };
    // the same activity's normal payout (same formula as without a mission)
    const amount = jobPay(job.id, { dist: job.trip ? job.trip.dist : 0, steps: om ? Math.min(steps, JOBS[job.id].steps) : steps, sec, damage });
    if (om) { stat(p, 'job'); stat(p, `job:${job.id}`); return { ok: true, amount, ...completeOM(p, amount), sec }; }
    const got = isGM(p) ? 0 : pay(p, amount, 'job');
    stat(p, 'job');
    stat(p, `job:${job.id}`);
    persist(true);
    return { ok: true, grant: { cash: got }, amount, sec };
  }


  // ------------------------------------------------------------ Misi Online (v1.4.0) + wilayah geng
  const omLevel = (p) => Math.max(0, Math.min(OM_COUNT, p.om || 0));
  /** What the phone needs for the mission list. */
  function omState(p) {
    const run = p.omRun && findOM(p.omRun.level) ? p.omRun : null;
    const gang = gangOf(p);
    return {
      level: omLevel(p), count: OM_COUNT, allowed: omAllowed(p),
      run: run ? omRunPublic(run) : null,
      gang: gang ? { id: gang.id, tag: gang.tag, level: gangLevel(gang), area: db.gangAreas[gang.id] ? areaPublic(gang.id) : null, unlock: GANG_AREA.unlock } : null,
    };
  }
  function omRunPublic(run) {
    return { level: run.level, token: run.token, at: run.at, kills: run.kills, killDone: !!run.killDoneAt, escaped: !!run.escapedAt, peak: run.peak || 0 };
  }
  function omStart(p, level) {
    const now = nowFn();
    if (!omAllowed(p)) return { status: 403, error: 'Misi Online khusus pemain yang login Google' };
    level = Math.floor(Number(level));
    const m = findOM(level);
    if (!m) return { status: 404, error: 'misi tidak ada' };
    if (!isGM(p) && level !== omLevel(p) + 1) return { status: 409, error: level <= omLevel(p) ? 'misi ini sudah selesai' : `selesaikan misi ${omLevel(p) + 1} dulu` };
    if (p.job && !p.job.om && now - p.job.at < 10 * 60_000) return { status: 409, error: 'selesaikan atau batalkan kerjaanmu dulu' };
    p.omRun = { level, token: crypto.randomUUID(), at: now, kills: 0, killDoneAt: null, escapedAt: null, peak: 0 };
    let job = null;
    if (m.kind === 'job' || m.kind === 'heist') {
      const r = startJob(p, m.kind === 'heist' ? 'heist' : m.job, null, m);
      if (r.error) { p.omRun = null; return r; }
      job = r.job;
    }
    persist();
    return { ok: true, mission: m, run: omRunPublic(p.omRun), job };
  }
  function omCancel(p) {
    if (p.job && p.job.om) p.job = null;
    p.omRun = null;
    persist();
    return { ok: true };
  }
  /** The kill / escape step the run is on (combo: kills first, then escape). */
  function omStepNow(run) {
    const m = findOM(run.level);
    const steps = omSteps(m);
    const killStep = steps.find((s) => s.kind === 'thugs' || s.kind === 'geng');
    if (killStep && !run.killDoneAt) return killStep;
    return steps.find((s) => s.kind === 'escape') || null;
  }
  const omLive = (p, now) => {
    const run = p.omRun;
    if (!run) return null;
    const m = findOM(run.level);
    if (!m || now - run.at > (m.limitSec + 30) * 1000) return null;
    return run;
  };
  function omKill(c, kind, now) {
    const p = c.player; const run = omLive(p, now);
    if (!run) return false;
    const st = omStepNow(run);
    if (!st || (st.kind !== 'thugs' && st.kind !== 'geng')) return false;
    if (st.kind === 'geng') {
      if (kind !== 'rival') return false;
      if (c.state && Math.hypot(c.state.x - st.zone.x, c.state.z - st.zone.z) > st.zone.r + 25) return false;
    }
    run.kills += 1;
    if (run.kills >= st.n) run.killDoneAt = now;
    sendTo(p.id, { t: 'om', run: omRunPublic(run) });
    persist();
    return true;
  }
  function omEscape(c, stars, now) {
    const p = c.player; const run = omLive(p, now);
    if (!run) return;
    const st = omStepNow(run);
    if (!st || st.kind !== 'escape') return;
    run.peak = Math.max(run.peak || 0, stars);
    if (stars >= st.stars && !run.escapedAt) run.escapedAt = now;
    sendTo(p.id, { t: 'om', run: omRunPublic(run) });
    persist();
  }
  /** Finish a kill / escape / combo mission (job + heist missions finish through /api/job/finish). */
  function omFinish(p, body) {
    const now = nowFn();
    const run = p.omRun;
    if (!run || run.token !== body.token) return { status: 409, error: 'tidak ada misi online yang jalan' };
    const m = findOM(run.level);
    if (m.kind === 'job' || m.kind === 'heist') return { status: 400, error: 'misi ini selesai lewat kerjaannya' };
    const sec = (now - run.at) / 1000;
    if (sec > m.limitSec + 30) { p.omRun = null; persist(); return { status: 409, error: 'waktu misi habis, coba lagi (tanpa denda)' }; }
    if (sec < omMinSec(m)) { flag(p, 'misi', `misi ${m.level} selesai ${sec.toFixed(0)} s (min ${omMinSec(m)})`); return { status: 400, error: 'terlalu cepat, tidak masuk akal' }; }
    for (const st of omSteps(m)) {
      if ((st.kind === 'thugs' || st.kind === 'geng') && !run.killDoneAt) return { status: 409, error: `kalahkan ${st.n} dulu (${run.kills}/${st.n})` };
      if (st.kind === 'escape' && !run.escapedAt) return { status: 409, error: `capai bintang ${st.stars} lalu kabur dari polisi` };
    }
    if (run.killDoneAt && run.escapedAt && run.escapedAt < run.killDoneAt) return { status: 409, error: 'urutan misi salah' };
    return { ok: true, ...completeOM(p, 0), sec };
  }
  /** Pay 2x the base (+ milestone bonus), unlock the next mission, update the geng area. */
  function completeOM(p, base) {
    const level = p.omRun.level;
    const m = findOM(level);
    const total = base + omFixedBase(m);
    const reward = omReward(level, total);
    const got = isGM(p) ? 0 : pay(p, reward, 'om');
    if (level > omLevel(p)) p.om = level;
    p.omRun = null;
    p.job = null;
    stat(p, 'om');
    const g = gangOf(p);
    if (g) updateArea(g);
    persist(true);
    return { grant: { cash: got }, done: { level, base: total, reward, got, next: level < OM_COUNT ? level + 1 : null, gangUnlock: g && db.gangAreas[g.id] ? areaPublic(g.id) : null } };
  }
  /** Ranking by Misi Online level (GM never ranked). */
  function omBoard() {
    return Object.values(db.players).filter(ranked).map((p) => ({ id: p.id, name: p.name, v: omLevel(p) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v || a.name.localeCompare(b.name)).slice(0, 10);
  }

  // ---- geng areas
  /** Geng level = highest Misi Online level among its current members (GM does not count). */
  function gangLevel(g) {
    let lvl = 0;
    for (const id of g.members) { const p = P(id); if (p && !isGM(p)) lvl = Math.max(lvl, omLevel(p)); }
    return lvl;
  }
  function areaPublic(gid) {
    const a = db.gangAreas[gid]; const g = db.gangs[gid];
    if (!a || !g) return null;
    return { gang: gid, tag: g.tag, name: g.name, color: gangColor(g.tag), x: a.x, z: a.z, r: a.r, tier: a.tier, level: a.level };
  }
  const areasPublic = () => Object.keys(db.gangAreas).map(areaPublic).filter(Boolean);
  function inOwnArea(p, x, z) {
    if (!p || !p.gang) return false;
    return inArea(db.gangAreas[p.gang], x, z);
  }
  function tellAreas() { const msg = { t: 'areas', areas: areasPublic() }; for (const r of rooms.keys()) broadcast(r, msg); }
  /** Unlock / grow / shrink / move a geng's area to match its level. Returns the area or null. */
  function updateArea(g) {
    if (!g) return null;
    const cur = db.gangAreas[g.id];
    const level = gangLevel(g);
    const tier = g.areaOff ? null : gangTier(level);
    if (!tier) { if (cur) { delete db.gangAreas[g.id]; tellAreas(); } return null; }
    const others = Object.entries(db.gangAreas).filter(([id]) => id !== g.id).map(([, a]) => a);
    if (cur && cur.r === tier.r) { cur.level = level; return cur; }
    let spot = cur && areaFits(cur.x, cur.z, tier.r, others) ? { x: cur.x, z: cur.z } : pickPlot(tier.r, others);
    if (!spot) { if (cur) cur.level = level; return cur || null; } // no free plot big enough: keep what it has
    const grew = !cur || tier.r > cur.r;
    db.gangAreas[g.id] = { x: spot.x, z: spot.z, r: tier.r, tier: tier.name, level, at: new Date().toISOString() };
    if (grew) gangSay(g, `Wilayah geng [${g.tag}] ${cur ? 'meluas' : 'terbuka'}: ukuran ${tier.name} (level geng ${level}). Lihat di peta!`);
    tellAreas();
    persist(true);
    return db.gangAreas[g.id];
  }
  /** Passive Koin for members standing inside their own area (paid per minute). */
  function areaTick(dt) {
    const perMin = GANG_AREA.koinPerHour / 60;
    for (const [, c] of clients) {
      const p = c.player;
      if (!c.state || isGM(p) || !inOwnArea(p, c.state.x, c.state.z)) { c.areaSec = 0; continue; }
      c.areaSec = (c.areaSec || 0) + dt;
      if (c.areaSec >= 60) {
        c.areaSec -= 60;
        const got = pay(p, perMin, 'area');
        if (got) sendTo(p.id, { t: 'wallet', profile: publicProfile(p), grant: { cash: got }, quiet: true });
      }
    }
  }
  function gmAreas(op, gid) {
    const g = db.gangs[gid];
    if (op === 'areas') return { ok: true, areasList: Object.values(db.gangs).map((x) => ({ gang: x.id, tag: x.tag, name: x.name, level: gangLevel(x), off: !!x.areaOff, area: areaPublic(x.id) })) };
    if (!g) return { error: 'geng tidak ada' };
    if (op === 'areaRemove') { g.areaOff = true; delete db.gangAreas[g.id]; tellAreas(); gangSay(g, 'Wilayah gengmu dicabut GM.'); persist(true); return { ok: true }; }
    if (op === 'areaRestore') { g.areaOff = false; updateArea(g); persist(true); return { ok: true }; }
    return null;
  }

  // ------------------------------------------------------------ garage
  function ownsMod(p, id) { return isGM(p) || (p.mods || []).includes(id); }
  function ownsCar(p, model) { return isGM(p) || (p.permanent || []).some((i) => { const it = findPremium(i); return it && it.car === model; }); }
  function buyMod(p, id, cash) {
    const m = findMod(id);
    if (!m) return { status: 404, error: 'modif tidak ada' };
    if (ownsMod(p, id)) return { status: 409, error: 'sudah punya' };
    if (m.needs && !ownsMod(p, m.needs)) return { status: 409, error: `butuh ${findMod(m.needs).name} dulu` };
    if (isCoGM(p) || isGM(p)) {
      // GM / Co-GM: garage mods are free for their own car (nothing deducted, nothing counted)
    } else if (modCurrency(m) === 'berlian') {
      if (p.berlian < m.berlian) return { status: 402, error: 'Berlian kurang' };
      p.berlian -= m.berlian;
    } else {
      if (Number.isFinite(cash)) reportCash(p, cash);
      if (p.cash < m.koin) return { status: 402, error: 'Koin kurang' };
      p.cash -= m.koin;
    }
    (p.mods = p.mods || []).push(id);
    persist(true);
    return { ok: true, currency: modCurrency(m), price: m.koin ?? m.berlian };
  }
  function setMods(p, model, set) {
    if (!ownsCar(p, model)) return { status: 403, error: 'mobil belum kamu punya' };
    const cur = (p.carMods = p.carMods || {})[model] || {};
    const next = { ...cur };
    for (const cat of ['paint', 'rims', 'neon', 'engine']) {
      if (!(cat in set)) continue;
      const id = set[cat];
      if (id === null || id === '') { delete next[cat]; continue; }
      const m = findMod(id);
      if (!m || m.cat !== cat) return { status: 400, error: 'modif tidak cocok' };
      if (!ownsMod(p, id)) return { status: 403, error: `${m.name} belum dibeli` };
      next[cat] = id;
    }
    p.carMods[model] = next;
    persist();
    return { ok: true };
  }
  /** Compact look of a car for the room snapshot. */
  function carLook(p, model) {
    const m = (p.carMods || {})[model];
    if (!m) return null;
    const col = (id) => (id && findMod(id) ? findMod(id).color : null);
    return { p: col(m.paint), r: col(m.rims), n: col(m.neon), e: m.engine ? findMod(m.engine).level : 0 };
  }

  // ------------------------------------------------------------ friends
  function findPlayer(q) {
    q = String(q || '').trim();
    if (!q) return null;
    if (db.players[q]) return db.players[q];
    const low = q.toLowerCase();
    return Object.values(db.players).find((x) => x.name && x.name.toLowerCase() === low && (x.googleSub || !x.googleSub)) || null;
  }
  function friendRequest(p, q) {
    const t = findPlayer(q);
    if (!t || t.id === p.id) return { status: 404, error: 'pemain tidak ditemukan' };
    p.friends = p.friends || []; t.friendReq = t.friendReq || [];
    if (p.friends.includes(t.id)) return { status: 409, error: 'sudah berteman' };
    if ((p.friendReq || []).includes(t.id)) return acceptFriend(p, t.id);
    if (t.friendReq.includes(p.id)) return { status: 409, error: 'permintaan sudah dikirim' };
    if (t.friendReq.length >= 50) return { status: 429, error: 'permintaan pemain itu penuh' };
    t.friendReq.push(p.id);
    persist();
    sendTo(t.id, { t: 'social', note: `${p.name} ingin berteman` });
    return { ok: true, sent: t.name };
  }
  function acceptFriend(p, id) {
    p.friendReq = (p.friendReq || []).filter((x) => x !== id);
    const t = P(id);
    if (!t) return { status: 404, error: 'pemain tidak ada' };
    p.friends = [...new Set([...(p.friends || []), t.id])].slice(0, 100);
    t.friends = [...new Set([...(t.friends || []), p.id])].slice(0, 100);
    t.friendReq = (t.friendReq || []).filter((x) => x !== p.id);
    persist(true);
    sendTo(t.id, { t: 'social', note: `${p.name} menerima pertemananmu` });
    return { ok: true };
  }
  function removeFriend(p, id) {
    p.friends = (p.friends || []).filter((x) => x !== id);
    p.friendReq = (p.friendReq || []).filter((x) => x !== id);
    const t = P(id);
    if (t) t.friends = (t.friends || []).filter((x) => x !== p.id);
    persist();
    return { ok: true };
  }

  // ------------------------------------------------------------ geng
  const gangOf = (p) => (p.gang && db.gangs[p.gang]) || null;
  function gangCreate(p, body, cash) {
    if (gangOf(p)) return { status: 409, error: 'kamu sudah punya geng' };
    const name = clean(body.name, GANG.nameMax); const tag = clean(body.tag, GANG.tagMax).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (name.length < 3 || tag.length < 2) return { status: 400, error: 'nama min 3 huruf, tag 2-4 huruf/angka' };
    if (filterChat(`${name} ${tag}`).hit) return { status: 400, error: 'nama/tag mengandung kata kasar' };
    if (Object.values(db.gangs).some((g) => g.name.toLowerCase() === name.toLowerCase() || g.tag === tag)) return { status: 409, error: 'nama atau tag sudah dipakai' };
    if (!isGM(p) && !isCoGM(p)) {
      if (Number.isFinite(cash)) reportCash(p, cash);
      if (p.cash < GANG.createCost) return { status: 402, error: `Bikin geng butuh ${GANG.createCost.toLocaleString('id-ID')} Koin` };
      p.cash -= GANG.createCost;
    }
    const id = crypto.randomUUID().slice(0, 8);
    db.gangs[id] = { id, name, tag, leader: p.id, members: [p.id], createdAt: new Date().toISOString() };
    p.gang = id;
    updateArea(db.gangs[id]);
    persist(true);
    return { ok: true, gang: id, price: isGM(p) ? 0 : GANG.createCost };
  }
  function gangJoin(p, id) {
    if (gangOf(p)) return { status: 409, error: 'keluar dari gengmu dulu' };
    const g = db.gangs[id];
    if (!g) return { status: 404, error: 'geng tidak ada' };
    if (g.members.length >= GANG.maxMembers) return { status: 409, error: `geng penuh (maks ${GANG.maxMembers})` };
    g.members.push(p.id); p.gang = id;
    updateArea(g);
    persist(true);
    gangSay(g, `${p.name} bergabung ke geng`);
    return { ok: true };
  }
  function gangLeave(p) {
    const g = gangOf(p);
    if (!g) return { status: 409, error: 'kamu tidak punya geng' };
    g.members = g.members.filter((x) => x !== p.id); p.gang = null;
    if (!g.members.length) { delete db.gangs[g.id]; if (db.gangAreas[g.id]) { delete db.gangAreas[g.id]; tellAreas(); } } else { if (g.leader === p.id) g.leader = g.members[0]; updateArea(g); }
    persist(true);
    return { ok: true };
  }
  function gangKick(p, id) {
    const g = gangOf(p);
    if (!g || g.leader !== p.id) return { status: 403, error: 'khusus ketua geng' };
    if (id === p.id || !g.members.includes(id)) return { status: 400, error: 'bukan anggota' };
    g.members = g.members.filter((x) => x !== id);
    if (P(id)) P(id).gang = null;
    updateArea(g);
    persist(true);
    return { ok: true };
  }
  function gangSay(g, text, from = null, title = null) {
    const msg = JSON.stringify({ t: 'chat', ch: 'geng', tag: g.tag, from: from ? from.name : null, id: from ? from.id : null, g: title, text });
    for (const [ws, c] of clients) if (g.members.includes(c.player.id) && ws.readyState === 1) ws.send(msg);
  }
  function gangChat(c, text) {
    const g = gangOf(c.player);
    if (!g) return false;
    gangSay(g, text, c.player);
    return true;
  }
  /** The friend's room if there is space (WS hello `join`). */
  function roomOfFriend(p, friendId, size) {
    if (!(p.friends || []).includes(friendId) && !(gangOf(p) && gangOf(p).members.includes(friendId))) return null;
    const o = online(friendId);
    if (!o) return null;
    const set = rooms.get(o.c.room);
    return set && set.size < size ? { room: o.c.room, at: o.c.state ? { x: o.c.state.x, z: o.c.state.z } : null } : null;
  }
  function social(p) {
    const fr = (id) => { const t = P(id); if (!t) return null; const o = online(id); return { id, name: t.name, online: !!o, room: o ? o.c.room : null, gang: gangOf(t) ? gangOf(t).tag : null }; };
    const g = gangOf(p);
    return {
      friends: (p.friends || []).map(fr).filter(Boolean),
      requests: (p.friendReq || []).map(fr).filter(Boolean),
      gang: g ? { ...g, members: g.members.map((id) => ({ ...fr(id), leader: id === g.leader })).filter((x) => x.name) } : null,
      gangs: Object.values(db.gangs).map((x) => ({ id: x.id, name: x.name, tag: x.tag, members: x.members.length, leader: P(x.leader) ? P(x.leader).name : '-' })).sort((a, b) => b.members - a.members).slice(0, 30),
      gangCost: GANG.createCost,
      war: warState(),
    };
  }

  // ------------------------------------------------------------ perang geng
  let war = null; // { key, endsAt, points: {gangId: seconds}, zones: {zoneId: gangId} }
  function warWindow(now = nowFn()) {
    const d = new Date(now + WIB);
    const dow = d.getUTCDay();
    for (const w of GANG_WAR.windows) {
      if (w.days && !w.days.includes(dow)) continue;
      const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), w.hour, w.min) - WIB;
      if (now >= start && now < start + w.durMin * 60_000) return { key: `${wibDay(now)}-${w.hour}`, startsAt: start, endsAt: start + w.durMin * 60_000 };
    }
    return null;
  }
  function nextWar(now = nowFn()) {
    for (let k = 0; k < 8 * 24 * 60; k += 10) { const w = warWindow(now + k * 60_000); if (w) return w; }
    return null;
  }
  function warState() {
    const now = nowFn();
    if (war) return { active: true, endsIn: war.endsAt - now, zones: GANG_WAR.zones.map((z) => ({ ...z, owner: war.zones[z.id] ? db.gangs[war.zones[z.id]]?.tag || null : null })), points: Object.entries(war.points).map(([g, v]) => ({ tag: db.gangs[g]?.tag || '?', v: Math.round(v) })).sort((a, b) => b.v - a.v) };
    const n = nextWar(now);
    return { active: false, next: n ? n.startsAt : null, startsIn: n ? n.startsAt - now : null, zones: GANG_WAR.zones };
  }
  function warTick(dtSec, now = nowFn()) {
    const w = warWindow(now);
    if (w && (!war || war.key !== w.key)) { war = { key: w.key, endsAt: w.endsAt, points: {}, zones: {} }; for (const r of rooms.keys()) broadcast(r, { t: 'sys', text: 'PERANG GENG dimulai! Rebut zona di taman kota bersama gengmu.' }); }
    if (!war) return;
    if (!w || w.key !== war.key) { endWar(); return; }
    for (const z of GANG_WAR.zones) {
      const count = {};
      for (const [, c] of clients) {
        const g = c.player.gang;
        if (!g || !db.gangs[g] || !c.state || isGM(c.player)) continue;
        if (Math.hypot(c.state.x - z.x, c.state.z - z.z) <= z.r) count[g] = (count[g] || 0) + 1;
      }
      const top = Object.entries(count).sort((a, b) => b[1] - a[1]);
      if (top.length && top[0][1] >= GANG_WAR.minMembersInZone && (top.length === 1 || top[0][1] > top[1][1])) war.zones[z.id] = top[0][0];
      const owner = war.zones[z.id];
      if (owner) war.points[owner] = (war.points[owner] || 0) + dtSec;
    }
  }
  function endWar() {
    const top = Object.entries(war.points).sort((a, b) => b[1] - a[1])[0];
    const wk = weekKey(nowFn());
    if (db.gangWar.week !== wk) db.gangWar = { week: wk, wins: {}, last: db.gangWar.last };
    if (top && db.gangs[top[0]]) {
      const g = db.gangs[top[0]];
      db.gangWar.wins[g.id] = (db.gangWar.wins[g.id] || 0) + 1;
      db.gangWar.last = { at: new Date().toISOString(), gang: g.name, tag: g.tag };
      for (const id of g.members) {
        const p = P(id);
        if (!p || isGM(p)) continue;
        pay(p, GANG_WAR.reward.cash, 'war');
        tellProfile(p, `Gengmu [${g.tag}] menang Perang Geng! +${GANG_WAR.reward.cash.toLocaleString('id-ID')} Koin`, { cash: GANG_WAR.reward.cash });
      }
      for (const r of rooms.keys()) broadcast(r, { t: 'sys', text: `Perang Geng selesai: [${g.tag}] ${g.name} menang!` });
    }
    war = null;
    persist(true);
  }

  // ------------------------------------------------------------ periodic
  let lastTick = nowFn();
  function tick() {
    const now = nowFn();
    const dt = Math.min(30, (now - lastTick) / 1000);
    lastTick = now;
    for (const [, c] of clients) c.player.playSec = (c.player.playSec || 0) + dt; // newbie protection clock
    weeklyReset();
    warTick(dt, now);
    areaTick(dt);
  }

  // geng areas follow the config (radius tiers) and the members' levels, also after a restart
  for (const g of Object.values(db.gangs)) updateArea(g);

  return {
    filterChat, chat, report, moderate, banned, muted, flag, reportCash, pay, stat, checkMove,
    onHit, onNpcKill, onEscape, killReward, noDamageReason, isNewbie,
    startJob, finishJob, dailyState, claimDaily, boards, weeklyReset,
    omState, omStart, omCancel, omFinish, omKill, omEscape, gangLevel, updateArea, areasPublic, inOwnArea, areaTick, gmAreas,
    buyMod, setMods, carLook, ownsMod,
    friendRequest, acceptFriend, removeFriend, gangCreate, gangJoin, gangLeave, gangKick, gangChat, roomOfFriend, social,
    warState, warTick, tick, allMods: () => GARAGE_MODS.map((m) => m.id),
    setOwnsWeapon: (fn) => { ownsWeaponFn = fn; },
  };
}
