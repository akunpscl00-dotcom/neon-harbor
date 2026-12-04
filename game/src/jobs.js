// Ways to earn Koin (Bos, 4 Des 2026, phase 2), shared by the game and the online server.
// ALL amounts are DRAFT: Bos can change any number here. The server uses this same table, so a phone
// can never pay itself more than what is written here.
//
//   Kerjaan legal : Pelayan Resto, Valet Parkir hotel, Sopir Taksi, Sopir Ambulans, Ojek
//   Kriminal      : Rampok Bank (langsung bintang 3, cooldown 30 menit per pemain)
//   Perang Geng   : rebut zona di jam tertentu, hadiah ke anggota geng pemenang
//   Kill          : NPC preman / geng saingan = Koin kecil; PvP online = 10% Koin bawaan korban
// (No Kurir Pentol: removed by Bos 14:26 WIB.)
import { CITY, blockCenter, roadCenter, PARKS } from './config.js';
import { HOUSES } from './catalog.js';

const sw = CITY.block / 2 - CITY.sidewalk / 2;
/** Same formula as city.js sidewalkPoint, without needing the city to be built (server side). */
export function sidewalkSpot(bx, bz, t) {
  const cx = blockCenter(bx); const cz = blockCenter(bz);
  const side = Math.floor(t * 4) % 4; const f = (t * 4) % 1; const a = -sw + f * sw * 2;
  if (side === 0) return { x: cx + a, z: cz - sw };
  if (side === 1) return { x: cx + sw, z: cz + a };
  if (side === 2) return { x: cx - a, z: cz + sw };
  return { x: cx - sw, z: cz - a };
}

export const SPOTS = {
  resto: { name: 'Seagrass Diner', x: blockCenter(5), z: blockCenter(8) - 30.2 },
  hotel: { name: 'Hotel Sundial', x: blockCenter(4) - 30.2, z: blockCenter(4) - 14 },
  hospital: { name: 'Saint Mira Medical', x: blockCenter(3), z: blockCenter(1) + 30.2 },
  taxi: { name: 'Pangkalan Taksi', x: roadCenter(4) + 5, z: blockCenter(6) },
  ojek: { name: 'Pangkalan Ojek', x: roadCenter(2) + 5, z: blockCenter(3) },
  bank: { name: 'Bank Pelabuhan', x: blockCenter(5) + 30.2, z: blockCenter(3) },
  spawn: { name: 'Bayview Apartments', x: blockCenter(2), z: blockCenter(7) - 30.2 },
};

/** Drop-off / pick-up points for taxi, ojek and ambulance trips: corners of every block's sidewalk. */
export const TRIP_POINTS = [];
for (let bx = 0; bx < CITY.blocks; bx += 1) {
  for (let bz = 0; bz < CITY.blocks; bz += 1) {
    if (PARKS.some(([px, pz]) => px === bx && pz === bz)) continue;
    TRIP_POINTS.push(sidewalkSpot(bx, bz, ((bx * 7 + bz * 3) % 8) / 8 + 0.06));
  }
}

/**
 * Kerjaan. Payout (Koin) = base + perMeter × trip distance (+ time bonus when done fast), capped by max.
 * minSec = the server refuses a finish faster than this (anti-cheat), limitSec = the timer in the game.
 * vehicle = what you drive (spawned for you). steps = how many orders/cars/patients in one shift.
 */
export const JOBS = {
  pelayan: { name: 'Pelayan Resto', at: 'resto', desc: 'Ambil pesanan di dapur, antar ke meja sebelum waktunya habis.', steps: 4, base: 300, perStep: 120, perMeter: 0, max: 1200, minSec: 20, limitSec: 90, foot: true },
  valet: { name: 'Valet Parkir Hotel', at: 'hotel', desc: 'Parkir mobil tamu di kotak yang ditandai. Jangan sampai lecet!', steps: 3, base: 250, perStep: 200, perMeter: 0, max: 1200, minSec: 18, limitSec: 120, damagePenalty: 0.5 },
  taksi: { name: 'Sopir Taksi', at: 'taxi', desc: 'Jemput penumpang, antar ke tujuan. Makin jauh makin mahal.', steps: 1, base: 200, perStep: 0, perMeter: 2.2, fastBonus: 0.25, max: 2500, minSec: 12, limitSec: 150, vehicle: 'taksi' },
  ambulans: { name: 'Sopir Ambulans', at: 'hospital', desc: 'Jemput pasien terluka, bawa ke rumah sakit sebelum waktu habis. Sirine nyala!', steps: 1, base: 400, perStep: 0, perMeter: 2.6, fastBonus: 0.3, max: 3000, minSec: 12, limitSec: 120, vehicle: 'ambulans' },
  ojek: { name: 'Ojek', at: 'ojek', desc: 'Antar penumpang pakai motor, lewat jalan pintas.', steps: 1, base: 150, perStep: 0, perMeter: 1.8, fastBonus: 0.2, max: 1800, minSec: 10, limitSec: 120, vehicle: 'motor' },
};
/** Rampok Bank: crack the vault (stand in the vault ring), then escape far enough. */
export const HEIST = { name: 'Rampok Bank', at: 'bank', desc: 'Bobol brankas, lalu kabur. Polisi langsung bintang 3!', crackSec: 40, escapeMeters: 260, payout: [6000, 9000], heat: 3, cooldownMin: 30, minSec: 50 };
/** Kill rewards (Koin). Ordinary people and police give nothing. */
export const KILL_REWARDS = { thug: 40, rival: 60, maxPerHour: 40 };
/** Online PvP (Bos 14:26): ON, with safe zones and anti-farming. */
export const PVP = {
  enabled: true,
  dropPct: 10, // the killer gets 10% of the Koin the victim carried (never Berlian / items)
  sameVictimMin: 10, // no reward for killing the same player again within 10 minutes
  newbieMin: 30, // accounts with less than 30 minutes playtime can't be hurt by players (and can't hurt players)
  safeRadius: 14,
};
/** Places where players can't hurt each other. Houses: every buyable house's door. */
export const SAFE_ZONES = [
  { name: 'Tempat muncul', ...SPOTS.spawn, r: PVP.safeRadius },
  { name: 'Rumah sakit', ...SPOTS.hospital, r: PVP.safeRadius + 4 },
  ...HOUSES.map((h) => ({ name: h.name, ...sidewalkSpot(h.bx, h.bz, h.t), r: 9 })),
];
export const inSafeZone = (x, z) => SAFE_ZONES.find((s) => Math.hypot(s.x - x, s.z - z) <= s.r) || null;

/** Payout for a finished job (also used by the server). dist in metres, sec = time taken. */
export function jobPay(id, { dist = 0, steps = 0, sec = 0, damage = 0 } = {}) {
  const j = JOBS[id];
  if (!j) return 0;
  let pay = j.base + j.perStep * steps + j.perMeter * dist;
  if (j.fastBonus && sec > 0 && sec < j.limitSec * 0.6) pay *= 1 + j.fastBonus;
  if (j.damagePenalty && damage > 0) pay *= Math.max(0.2, 1 - (damage / 100) * j.damagePenalty * 4);
  return Math.round(Math.min(j.max, pay) / 10) * 10;
}

/**
 * Misi harian: 3 per WIB day picked from this pool (same 3 for everyone that day). No pentol delivery.
 * stat = which counter counts (server side): job, job:<id>, heist, escape, npckill, pvpkill, boss, chest.
 */
export const DAILY_POOL = [
  { id: 'kerja3', text: 'Selesaikan 3 kerjaan', stat: 'job', n: 3, cash: 1500 },
  { id: 'ambulans2', text: 'Antar 2 pasien ambulans', stat: 'job:ambulans', n: 2, cash: 1800 },
  { id: 'taksi2', text: 'Selesaikan 2 order taksi', stat: 'job:taksi', n: 2, cash: 1500 },
  { id: 'ojek2', text: 'Antar 2 penumpang ojek', stat: 'job:ojek', n: 2, cash: 1200 },
  { id: 'valet2', text: 'Parkir 2 shift valet', stat: 'job:valet', n: 2, cash: 1300 },
  { id: 'pelayan1', text: 'Selesaikan 1 shift pelayan resto', stat: 'job:pelayan', n: 1, cash: 900 },
  { id: 'kabur1', text: 'Kabur dari polisi 1x', stat: 'escape', n: 1, cash: 1000 },
  { id: 'preman5', text: 'Kalahkan 5 preman', stat: 'npckill', n: 5, cash: 1200 },
  { id: 'bank1', text: 'Rampok bank 1x', stat: 'heist', n: 1, cash: 2500 },
];
export const DAILY_COUNT = 3;
/** The 3 missions of a WIB day (deterministic: everyone gets the same ones). */
export function dailyFor(day) {
  let h = 0;
  for (const ch of day) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const pool = DAILY_POOL.map((m, i) => ({ m, k: ((h ^ (i * 2654435761)) >>> 0) % 1000 }));
  pool.sort((a, b) => a.k - b.k);
  const out = [pool.find((x) => x.m.stat.startsWith('job')).m];
  for (const x of pool) if (out.length < DAILY_COUNT && !out.includes(x.m)) out.push(x.m);
  return out;
}

/** Peringkat mingguan (Senin-Minggu WIB). Never ranked by real-money spend; GM is never ranked. */
export const LEADERBOARDS = [
  { id: 'kaya', name: 'Terkaya', unit: 'Koin', desc: 'Koin terbanyak' },
  { id: 'misi', name: 'Misi Terbanyak', unit: 'misi', desc: 'Kerjaan + misi harian selesai minggu ini' },
  { id: 'bos', name: 'Pemburu Bos', unit: 'bos', desc: 'Bos Pelabuhan dikalahkan + peti harta ditemukan minggu ini' },
];
export const LEADERBOARD_REWARDS = [{ cash: 10000, costume: 'juara_mingguan' }, { cash: 6000 }, { cash: 3000 }];

/** Perang Geng: zones at the parks, windows in WIB. Winner = most zone-seconds held. */
export const GANG_WAR = {
  windows: [{ hour: 20, min: 0, durMin: 20 }, { hour: 15, min: 0, durMin: 20, days: [6, 0] }],
  zones: PARKS.map(([bx, bz, name]) => ({ id: name.toLowerCase().replace(/\s+/g, '-'), name, x: blockCenter(bx), z: blockCenter(bz), r: 22 })),
  reward: { cash: 2500 },
  minMembersInZone: 1,
};
export const GANG = { maxMembers: 20, createCost: 5000, nameMax: 20, tagMax: 4 };
