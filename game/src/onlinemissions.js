// Misi Online (Bos, 4 Des 2026 15:58 WIB, v1.4.0): a chain of 50 missions for Google-logged online players.
// Shared by the game and the server: the server uses these SAME numbers to validate and pay, so a phone
// can never pay itself more than what is written here. ALL amounts are DRAFT.
//
//   Reward = 2x the Koin the same activity pays without a mission (the server computes the base payout),
//   plus a small fixed bonus at milestone levels 10 / 20 / 30 / 40 / 50. Fail = retry, no penalty.
//
//   Geng wilayah: a geng whose level (= highest Misi Online level among its current members) reaches 20
//   gets its own area on the map; it grows at 30 / 40 / 50.
import { JOBS, HEIST, KILL_REWARDS, SPOTS, SAFE_ZONES } from './jobs.js';
import { CITY, blockCenter, PARKS } from './config.js';

export const OM_COUNT = 50;
export const OM_MULT = 2; // reward = base x 2
export const OM_MILESTONE = { 10: 2000, 20: 5000, 30: 8000, 40: 12000, 50: 20000 }; // DRAFT fixed bonus
export const OM_ESCAPE_PER_STAR = 300; // DRAFT base for "kabur dari polisi" (normally unpaid): 300 Koin x bintang

const JOB_IDS = ['pelayan', 'valet', 'taksi', 'ambulans', 'ojek'];
const JOB_NAMES = {
  pelayan: ['Shift Sibuk', 'Pesanan Rombongan', 'Malam Minggu Ramai', 'Pelanggan VIP', 'Pesta Pelabuhan'],
  valet: ['Tamu Penting', 'Parkir Kilat', 'Mobil Mewah', 'Gala Dinner', 'Pejabat Datang'],
  taksi: ['Penumpang Buru-buru', 'Ke Bandara!', 'Turis Nyasar', 'Kejar Kapal', 'Klien Rahasia'],
  ambulans: ['Darurat!', 'Nyawa Taruhannya', 'Tabrakan Beruntun', 'Pasien Kritis', 'Detik Terakhir'],
  ojek: ['Jalan Pintas', 'Antar Paket Kilat', 'Macet Total', 'Ojek Malam', 'Ngebut Aman'],
};

/** Difficulty 0..1 for a level. */
const diff = (lvl) => (lvl - 1) / (OM_COUNT - 1);

/**
 * kind:
 *   job    : one of the 5 jobs with a tighter timer (and more stops for pelayan/valet)
 *   heist  : rampok bank with a longer vault crack and a longer escape (from level 10)
 *   geng   : beat a rival NPC geng in a zone (any time, not tied to the real Perang Geng window)
 *   thugs  : beat N preman
 *   escape : reach N stars and lose the police
 *   combo  : several of the above in order (from level 35)
 */
function build(lvl) {
  const d = diff(lvl);
  const k = lvl % 5;
  const thugsN = 3 + Math.floor(lvl / 5);
  const stars = Math.min(5, 1 + Math.floor(lvl / 12));
  const zone = PARKS[lvl % PARKS.length];
  const gengZone = { name: zone[2], x: blockCenter(zone[0]), z: blockCenter(zone[1]), r: 22 };
  const minutes = (s) => Math.round(s);
  if (lvl >= 35 && lvl % 3 === 0) {
    const steps = lvl >= 45
      ? [{ kind: 'geng', n: thugsN, zone: gengZone }, { kind: 'escape', stars }]
      : [{ kind: 'thugs', n: thugsN }, { kind: 'escape', stars }];
    return { kind: 'combo', steps, name: lvl >= 45 ? 'Serbu & Kabur' : 'Ribut Lalu Hilang', brief: lvl >= 45 ? `Hajar geng saingan di ${gengZone.name} (${thugsN} orang), lalu kabur dari polisi bintang ${stars}.` : `Kalahkan ${thugsN} preman, lalu lolos dari kejaran polisi bintang ${stars}.`, limitSec: minutes(420 - d * 120) };
  }
  if (lvl >= 10 && lvl % 10 === 0) {
    const crackSec = Math.round(HEIST.crackSec + d * 30);
    const escapeMeters = Math.round(HEIST.escapeMeters + d * 240);
    const heat = Math.min(5, HEIST.heat + Math.floor(lvl / 20));
    return { kind: 'heist', crackSec, escapeMeters, heat, name: `Bank Pelabuhan ${lvl / 10}`, brief: `Bobol brankas (${crackSec} detik), kabur ${escapeMeters} m. Polisi langsung bintang ${heat}!`, limitSec: minutes(crackSec + 240) };
  }
  if (k === 0 || (lvl >= 5 && lvl % 7 === 0)) {
    return { kind: 'geng', n: thugsN, zone: gengZone, name: `Geng Saingan: ${gengZone.name}`, brief: `Geng saingan nguasain ${gengZone.name}. Kalahkan ${thugsN} anggotanya. Bisa dimainkan kapan saja.`, limitSec: minutes(300 - d * 90) };
  }
  if (lvl % 4 === 0) {
    return { kind: 'escape', stars, name: `Dikejar Bintang ${stars}`, brief: `Bikin polisi ngejar sampai bintang ${stars}, terus hilangkan semua bintangnya.`, limitSec: minutes(300 - d * 60) };
  }
  if (lvl % 6 === 3) {
    return { kind: 'thugs', n: thugsN, name: 'Bersihkan Jalanan', brief: `Kalahkan ${thugsN} preman yang bikin resah warga.`, limitSec: minutes(240 - d * 60) };
  }
  const job = JOB_IDS[(lvl - 1) % JOB_IDS.length];
  const j = JOBS[job];
  const limitSec = Math.max(j.minSec + 10, Math.round(j.limitSec * (1 - 0.45 * d)));
  const steps = j.steps > 1 ? j.steps + Math.floor(lvl / 12) : 1;
  const names = JOB_NAMES[job];
  const name = names[Math.floor((lvl - 1) / 5) % names.length];
  return { kind: 'job', job, limitSec, steps, name: `${j.name}: ${name}`, brief: `${j.desc} Waktu ${limitSec} detik${steps > 1 ? `, ${steps} kali` : ''}.` };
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
  let base = 0;
  for (const st of omSteps(m)) {
    if (st.kind === 'thugs') base += st.n * KILL_REWARDS.thug;
    else if (st.kind === 'geng') base += st.n * KILL_REWARDS.rival;
    else if (st.kind === 'escape') base += st.stars * OM_ESCAPE_PER_STAR;
  }
  return base;
}
/** Final reward for a base payout at a level. */
export const omReward = (level, base) => Math.round((base * OM_MULT) / 10) * 10 + (OM_MILESTONE[level] || 0);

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
/** Candidate plots: every non-park block centre. */
export const AREA_PLOTS = [];
for (let bx = 0; bx < CITY.blocks; bx += 1) for (let bz = 0; bz < CITY.blocks; bz += 1) {
  if (PARKS.some(([px, pz]) => px === bx && pz === bz)) continue;
  AREA_PLOTS.push({ x: blockCenter(bx), z: blockCenter(bz) });
}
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
