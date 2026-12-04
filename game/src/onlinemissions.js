// Misi Online (Bos, 4 Des 2026 15:58 WIB, v1.4.0): a chain of 50 missions for Google-logged online players.
// Shared by the game and the server: the server uses these SAME numbers to validate and pay, so a phone
// can never pay itself more than what is written here. ALL amounts are DRAFT.
//
// Order (Bos, 4 Des 19:27 WIB): easiest first.
//   Level  1-15  Kerja (Mudah)               : pelayan, valet, ojek, taksi, ambulans, 3 rounds, timers tighter each round
//   Level 16-35  Pekerjaan Kotor (Sulit)     : hajar preman, kabur dari polisi, preman + kabur, Rampok Bank (20/25/30/35)
//   Level 36-50  Perang Geng (Paling Sulit)  : lawan geng saingan NPC di taman, later + kabur polisi bintang 3-5
//
//   Reward = 2x (the Koin the same activity pays without a mission + a small contract fee that grows with
//   the level, OM_LEVEL_FEE x level), plus a fixed bonus at milestone levels 10 / 20 / 30 / 40 / 50.
//   Fail = retry, no penalty.
//
//   Geng wilayah: a geng whose level (= highest Misi Online level among its current members) reaches 20
//   gets its own area on the map; it grows at 30 / 40 / 50. Purely by mission level, not by mission type.
import { JOBS, HEIST, SPOTS, SAFE_ZONES } from './jobs.js';
import { CITY, blockCenter, roadCenter, PARKS } from './config.js';

export const OM_COUNT = 50;
export const OM_MULT = 2; // reward = base x 2
export const OM_MILESTONE = { 10: 2000, 20: 5000, 30: 8000, 40: 12000, 50: 20000 }; // DRAFT fixed bonus
export const OM_ESCAPE_PER_STAR = 600; // DRAFT base for "kabur dari polisi" (normally unpaid): Koin x bintang
/** DRAFT mission contract base per enemy. Normal NPC kills pay only KILL_REWARDS (small, capped per hour). */
export const OM_BOUNTY = { thug: 200, rival: 450 };
export const OM_LEVEL_FEE = 40; // DRAFT contract fee: 40 Koin x level, so the same job pays more on a higher level

/** The three groups of the guide (Panduan Misi), easiest first. */
export const OM_TIERS = [
  { id: 'kerja', from: 1, to: 15, name: 'Kerja (Mudah)', en: 'Jobs (Easy)', desc: 'Kerjaan halal: pelayan resto, valet parkir, ojek, taksi, ambulans.', descEn: 'Honest work: waiter, valet, ojek, taxi, ambulance.' },
  { id: 'kotor', from: 16, to: 35, name: 'Pekerjaan Kotor (Sulit)', en: 'Dirty Work (Hard)', desc: 'Hajar preman, kabur dari polisi, rampok bank.', descEn: 'Beat thugs, escape the police, rob the bank.' },
  { id: 'geng', from: 36, to: 50, name: 'Perang Geng (Paling Sulit)', en: 'Gang War (Hardest)', desc: 'Rebut taman dari geng saingan NPC, lalu lolos dari polisi.', descEn: 'Take parks from rival NPC gangs, then lose the police.' },
];
export const omTier = (level) => OM_TIERS.find((t) => level >= t.from && level <= t.to) || OM_TIERS[OM_TIERS.length - 1];

const JOB_ORDER = ['pelayan', 'valet', 'ojek', 'taksi', 'ambulans']; // easiest first (on foot, then driving further)
const JOB_NAMES = {
  pelayan: ['Shift Pertama', 'Pesanan Rombongan', 'Malam Minggu Ramai'],
  valet: ['Tamu Penting', 'Parkir Kilat', 'Gala Dinner'],
  ojek: ['Jalan Pintas', 'Antar Kilat', 'Macet Total'],
  taksi: ['Penumpang Buru-buru', 'Turis Nyasar', 'Kejar Kapal'],
  ambulans: ['Darurat!', 'Tabrakan Beruntun', 'Detik Terakhir'],
};
const DIRTY_NAMES = {
  thugs: ['Bersihkan Jalanan', 'Preman Pasar', 'Tukang Palak', 'Penguasa Gang'],
  escape: ['Kejar-kejaran', 'Sirine Malam', 'Buronan Kota', 'Paling Dicari'],
  combo: ['Ribut Lalu Hilang', 'Pukul & Lari', 'Bikin Onar', 'Kabur Total'],
};
const GENG_NAMES = ['Rebut Taman', 'Serbu Markas', 'Usir Geng Saingan', 'Serbu & Kabur', 'Perang Besar'];

/**
 * kind:
 *   job    : one of the 5 jobs with a tighter timer (and more stops for pelayan/valet)
 *   heist  : rampok bank with a longer vault crack and a longer escape (levels 20/25/30/35)
 *   geng   : beat a rival NPC geng in a park (any time, not tied to the real Perang Geng window)
 *   thugs  : beat N preman
 *   escape : reach N stars and lose the police
 *   combo  : kills first, then the police escape
 */
function build(lvl) {
  const minutes = (s) => Math.round(s);
  if (lvl <= 15) {
    // Kerja (Mudah): 3 rounds of the 5 jobs, each round a bit tighter / more stops
    const r = Math.floor((lvl - 1) / 5);
    const job = JOB_ORDER[(lvl - 1) % 5];
    const j = JOBS[job];
    const limitSec = Math.max(j.minSec + 10, Math.round(j.limitSec * (1.15 - 0.15 * r)));
    const steps = j.steps > 1 ? j.steps + r : 1;
    return { kind: 'job', job, limitSec, steps, name: `${j.name}: ${JOB_NAMES[job][r]}`, brief: `${j.desc} Waktu ${limitSec} detik${steps > 1 ? `, ${steps} kali` : ''}.` };
  }
  if (lvl <= 35) {
    // Pekerjaan Kotor (Sulit): 4 rounds of [preman, kabur, preman, preman + kabur, rampok bank]
    const i = lvl - 16; const c = Math.floor(i / 5); const pos = i % 5;
    const stars = Math.min(5, 2 + c);
    if (pos === 4) {
      const crackSec = HEIST.crackSec + c * 8;
      const escapeMeters = HEIST.escapeMeters + c * 60;
      const heat = Math.min(5, HEIST.heat + Math.floor(c / 2));
      return { kind: 'heist', crackSec, escapeMeters, heat, name: `Bank Pelabuhan ${c + 1}`, brief: `Bobol brankas (${crackSec} detik), kabur ${escapeMeters} m. Polisi langsung bintang ${heat}!`, limitSec: minutes(crackSec + 240) };
    }
    if (pos === 1) return { kind: 'escape', stars, name: `${DIRTY_NAMES.escape[c]}: Bintang ${stars}`, brief: `Bikin polisi ngejar sampai bintang ${stars}, terus hilangkan semua bintangnya.`, limitSec: minutes(240 + stars * 20) };
    if (pos === 3) {
      const n = 4 + c * 2;
      return { kind: 'combo', steps: [{ kind: 'thugs', n }, { kind: 'escape', stars }], name: DIRTY_NAMES.combo[c], brief: `Kalahkan ${n} preman, lalu lolos dari kejaran polisi bintang ${stars}.`, limitSec: minutes(360 + stars * 20) };
    }
    const n = pos === 0 ? 4 + c * 2 : 5 + c * 2;
    return { kind: 'thugs', n, name: `${DIRTY_NAMES.thugs[c]}${pos === 2 ? ' II' : ''}`, brief: `Kalahkan ${n} preman yang bikin resah warga.`, limitSec: minutes(180 + n * 8) };
  }
  // Perang Geng (Paling Sulit): rival NPC gengs in the parks, bigger every level; 39/40, 44/45, 49/50 + police
  const i = lvl - 36; const c = Math.floor(i / 5); const pos = i % 5;
  const n = 6 + i;
  const zone = PARKS[lvl % PARKS.length];
  const gengZone = { name: zone[2], x: blockCenter(zone[0]), z: blockCenter(zone[1]), r: 22 };
  const name = `${GENG_NAMES[pos]}: ${gengZone.name}`;
  if (pos >= 3) {
    const stars = Math.min(5, 3 + c + (pos - 3));
    return { kind: 'combo', steps: [{ kind: 'geng', n, zone: gengZone }, { kind: 'escape', stars }], name: lvl === 50 ? `Raja Pelabuhan: ${gengZone.name}` : name, brief: `Hajar geng saingan di ${gengZone.name} (${n} orang), lalu kabur dari polisi bintang ${stars}.`, limitSec: minutes(420 + n * 6) };
  }
  return { kind: 'geng', n, zone: gengZone, name, brief: `Geng saingan nguasain ${gengZone.name}. Kalahkan ${n} anggotanya. Bisa dimainkan kapan saja.`, limitSec: minutes(240 + n * 8) };
}

export const ONLINE_MISSIONS = Array.from({ length: OM_COUNT }, (_, i) => ({ level: i + 1, id: `om${i + 1}`, ...build(i + 1) }));
export const findOM = (lvl) => ONLINE_MISSIONS[lvl - 1] || null;

/** Steps of a mission as a flat list (combo = several, others = one). */
export const omSteps = (m) => (m.kind === 'combo' ? m.steps : [m]);

/** Minimum seconds a mission can take (anti-cheat). */
export function omMinSec(m) {
  let s = 0;
  for (const st of omSteps(m)) {
    if (st.kind === 'job') s += JOBS[st.job].minSec;
    else if (st.kind === 'heist') s += st.crackSec + 10;
    else if (st.kind === 'thugs' || st.kind === 'geng') s += st.n * 1.5;
    else if (st.kind === 'escape') s += 8 + st.stars * 4;
  }
  return Math.round(s);
}

/** Base payout of the non-job steps (what the same activity pays without a mission). Job/heist base comes from the server's normal payout. */
export function omFixedBase(m) {
  let base = OM_LEVEL_FEE * m.level;
  for (const st of omSteps(m)) {
    if (st.kind === 'thugs') base += st.n * OM_BOUNTY.thug;
    else if (st.kind === 'geng') base += st.n * OM_BOUNTY.rival;
    else if (st.kind === 'escape') base += st.stars * OM_ESCAPE_PER_STAR;
  }
  return base;
}
/** Final reward for a base payout at a level. */
export const omReward = (level, base) => Math.round((base * OM_MULT) / 10) * 10 + (OM_MILESTONE[level] || 0);

/**
 * What the guide shows as the reward: [min, max] Koin. Exact for kill / escape / combo missions; for job and
 * heist missions the server's normal payout decides (trip distance, speed bonus, random bank haul).
 */
export function omRewardRange(m) {
  const fixed = omFixedBase(m);
  if (m.kind === 'heist') return [omReward(m.level, fixed + HEIST.payout[0]), omReward(m.level, fixed + HEIST.payout[1])];
  if (m.kind === 'job') {
    const j = JOBS[m.job];
    const stepsPay = j.base + j.perStep * j.steps; // the server pays at most the job's normal number of stops
    if (!j.perMeter) return [omReward(m.level, fixed + Math.min(j.max, stepsPay) * (j.damagePenalty ? 0.5 : 1)), omReward(m.level, fixed + Math.min(j.max, stepsPay))].map((x) => Math.round(x / 10) * 10);
    const lo = Math.min(j.max, j.base + j.perMeter * 120); const hi = Math.min(j.max, (j.base + j.perMeter * 420) * (1 + (j.fastBonus || 0)));
    return [omReward(m.level, fixed + Math.round(lo / 10) * 10), omReward(m.level, fixed + Math.round(hi / 10) * 10)];
  }
  const r = omReward(m.level, fixed);
  return [r, r];
}

/** Where a mission starts, for the guide's map arrow (null = anywhere in the city). */
export function omWhere(m) {
  if (!m) return null;
  if (m.kind === 'job') { const s = SPOTS[JOBS[m.job].at]; return { x: s.x, z: s.z, name: s.name }; }
  if (m.kind === 'heist') return { x: SPOTS.bank.x, z: SPOTS.bank.z, name: SPOTS.bank.name };
  const g = omSteps(m).find((st) => st.kind === 'geng');
  if (g) return { x: g.zone.x, z: g.zone.z, name: g.zone.name };
  return null;
}

// ---------------------------------------------------------------- geng wilayah
/** Area radius tiers by geng level (DRAFT). */
export const GANG_AREA = {
  unlock: 20,
  tiers: [{ min: 20, r: 18, name: 'Kecil' }, { min: 30, r: 26, name: 'Sedang' }, { min: 40, r: 34, name: 'Besar' }, { min: 50, r: 42, name: 'Terbesar' }],
  koinPerHour: 600, // DRAFT: members inside their own area earn this per hour (paid per minute)
  margin: 6,
};
export const gangTier = (level) => { let t = null; for (const x of GANG_AREA.tiers) if (level >= x.min) t = x; return t; };
/** Geng colour from its tag (stable, neon). */
export function gangColor(tag) {
  let h = 0;
  for (const ch of String(tag || '')) h = (h * 33 + ch.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360}, 95%, 60%)`;
}
/** Places a geng area must never cover: spawn, hospital, bank, job markers, war zones (parks), house doors. */
export const AREA_FORBIDDEN = [
  ...Object.values(SPOTS).map((s) => ({ x: s.x, z: s.z, r: 10 })),
  ...PARKS.map(([bx, bz]) => ({ x: blockCenter(bx), z: blockCenter(bz), r: 24 })),
  ...SAFE_ZONES.map((s) => ({ x: s.x, z: s.z, r: s.r })),
];
/** Candidate plots: road crossings (walkable, visible down 4 streets), not the outer ring road. */
export const AREA_PLOTS = [];
for (let i = 1; i < CITY.blocks; i += 1) for (let j = 1; j < CITY.blocks; j += 1) AREA_PLOTS.push({ x: roadCenter(i), z: roadCenter(j) });
/** Can an area of radius r sit at (x,z) next to the other areas? */
export function areaFits(x, z, r, others = []) {
  for (const f of AREA_FORBIDDEN) if (Math.hypot(f.x - x, f.z - z) < f.r + r + GANG_AREA.margin) return false;
  for (const o of others) if (Math.hypot(o.x - x, o.z - z) < o.r + r + GANG_AREA.margin) return false;
  return true;
}
/** First free plot for radius r (deterministic order, nearest to the city centre first). */
export function pickPlot(r, others = []) {
  const sorted = [...AREA_PLOTS].sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z) || a.x - b.x || a.z - b.z);
  return sorted.find((p) => areaFits(p.x, p.z, r, others)) || null;
}
export const inArea = (a, x, z) => !!a && Math.hypot(a.x - x, a.z - z) <= a.r;
