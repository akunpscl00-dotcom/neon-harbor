// Shared constants for Port Halcyon: city layout, districts, vehicles, weapons, places and tuning.

export const CITY = {
  blocks: 9,
  block: 64,
  road: 16,
  sidewalk: 3.5,
  beach: 46,
};
CITY.cell = CITY.block + CITY.road;
CITY.size = CITY.blocks * CITY.cell + CITY.road;
CITY.half = CITY.size / 2;

/** Centre line of road number i (0..blocks), on either axis. */
export function roadCenter(i) {
  return -CITY.half + CITY.road / 2 + i * CITY.cell;
}
/** Centre of block number i (0..blocks-1), on either axis. */
export function blockCenter(i) {
  return roadCenter(i) + CITY.cell / 2;
}
/** Intersection (i, j) as a world point. */
export function nodePos(i, j) {
  return { x: roadCenter(i), z: roadCenter(j) };
}

export const DISTRICTS = {
  port: { name: 'Old Port', map: '#6b6f86', heights: [6, 14], palette: ['#b9a58f', '#8f9aa6', '#c98c6b', '#a7b3a0', '#d3c1a2'] },
  heights: { name: 'Sundial Heights', map: '#7c6c9c', heights: [40, 110], palette: ['#7fb2d6', '#9cc9e3', '#d9e4ee', '#86a9c9', '#f3d9b8'] },
  coral: { name: 'Coral Flats', map: '#c98a7c', heights: [10, 34], palette: ['#ffb4a2', '#ffd6a5', '#bde0c6', '#fdf1d6', '#f7a6c1', '#a8dadc'] },
  palmera: { name: 'Palmera Gardens', map: '#7fa27a', heights: [5, 10], palette: ['#fff1d0', '#f7cfd8', '#cde7d8', '#f9e2ae', '#e8d5f2'] },
  bright: { name: 'Brightwater', map: '#8b8aa0', heights: [14, 40], palette: ['#f2c6a0', '#e6e1d3', '#b7d3c9', '#f4a988', '#c9c1e6', '#f6e3b4'] },
};

/** District key for block coordinates. */
export function districtOfBlock(bx, bz) {
  if (bx <= 1) return 'port';
  if (bz >= 7) return 'coral';
  if (bx >= 7) return 'palmera';
  if (bx >= 3 && bx <= 5 && bz >= 2 && bz <= 5) return 'heights';
  return 'bright';
}

/** Blocks kept open as parks or plazas instead of buildings. */
export const PARKS = [
  [4, 6, 'Lumen Park'],
  [6, 2, 'Saltgrass Commons'],
  [2, 4, 'Pier Plaza'],
];

export const VEHICLES = {
  vela: { name: 'Vela Coupe', len: 4.4, wid: 1.9, hgt: 1.25, cabin: 0.5, maxSpeed: 38, accel: 14, grip: 7.5, value: 900, colors: ['#ff6f61', '#ffd166', '#06d6a0', '#ffffff', '#118ab2'] },
  marlin: { name: 'Marlin Sedan', len: 4.8, wid: 2.0, hgt: 1.4, cabin: 0.55, maxSpeed: 33, accel: 11, grip: 7, value: 700, colors: ['#e9ecef', '#495057', '#9d4edd', '#2a9d8f', '#e76f51', '#264653'] },
  tidewater: { name: 'Tidewater Van', len: 5.4, wid: 2.2, hgt: 2.3, cabin: 0.75, maxSpeed: 26, accel: 8, grip: 6, value: 500, colors: ['#f1faee', '#a8dadc', '#ffb703', '#8ecae6'] },
  sabre: { name: 'Sabre GT', len: 4.6, wid: 2.0, hgt: 1.1, cabin: 0.42, maxSpeed: 52, accel: 22, grip: 8.5, value: 2600, colors: ['#ef233c', '#fca311', '#00f5d4', '#f72585'] },
  dune: { name: 'Dune Pickup', len: 5.2, wid: 2.1, hgt: 1.7, cabin: 0.45, maxSpeed: 31, accel: 11, grip: 6.5, value: 650, colors: ['#bc6c25', '#606c38', '#dda15e', '#fefae0'] },
  cruiser: { name: 'Halcyon PD Cruiser', len: 4.9, wid: 2.0, hgt: 1.45, cabin: 0.55, maxSpeed: 34, accel: 12, grip: 8, value: 0, colors: ['#f8f9fa'], police: true },
  // kendaraan kerjaan (phase 2): spawned for the job, never in traffic, can't be sold
  taksi: { name: 'Taksi Pelabuhan', len: 4.7, wid: 1.95, hgt: 1.4, cabin: 0.55, maxSpeed: 36, accel: 13, grip: 7.5, value: 0, colors: ['#ffd60a'], job: true },
  ambulans: { name: 'Ambulans Saint Mira', len: 5.4, wid: 2.2, hgt: 2.3, cabin: 0.75, maxSpeed: 37, accel: 13, grip: 7, value: 0, colors: ['#f8f9fa'], job: true, lights: true },
  motor: { name: 'Motor Ojek', len: 2.1, wid: 0.8, hgt: 1.0, cabin: 0, maxSpeed: 35, accel: 16, grip: 8, value: 0, colors: ['#2ec4b6'], job: true, bike: true },
  courier: { name: 'Ferro Courier', len: 5.0, wid: 2.1, hgt: 1.5, cabin: 0.55, maxSpeed: 40, accel: 15, grip: 7.5, value: 0, colors: ['#1b1b2f'] },
};
export const TRAFFIC_MODELS = ['vela', 'marlin', 'marlin', 'tidewater', 'dune', 'vela', 'sabre'];

/**
 * Weapons, weakest -> strongest (Bos, 4 Des 2026). `tier` follows that order; shotgun and sniper share
 * tier 6 with different roles (shotgun close, sniper far with a scope). power() in tests checks the order.
 *   1 Pukulan  2 Pisau  3 Pistol  4 Uzi  5 AK47  6 Shotgun / Sniper  7 Granat  8 Basoka
 * Realistic handling (v1.4.0, Bos 4 Des 19:27):
 *   damage   per bullet (pellet for the shotgun) at full strength; head = headshot multiplier
 *   rate     seconds between shots;  mag = rounds per magazine;  reload = seconds for a full reload
 *   range    max distance;  falloff = [full-damage distance, distance where it bottoms out, min multiplier]
 *   spread   base cone (radians), bloom = added per shot while firing, spreadMax = cap, recoil = camera kick
 *   blast    area radius (grenade where its fuse runs out, rocket where it hits); fuse/speed for projectiles
 * Skins are cosmetic only: nothing here depends on a skin (no pay-to-win).
 */
export const WEAPONS = {
  fists: { name: 'Pukulan', tier: 1, damage: 14, rate: 0.45, range: 2.2, melee: true },
  knife: { name: 'Pisau', tier: 2, damage: 30, rate: 0.42, range: 2.6, melee: true, sound: 'punch' },
  pistol: { name: 'Pistol', tier: 3, damage: 34, rate: 0.25, range: 90, falloff: [25, 70, 0.6], head: 2, spread: 0.01, bloom: 0.012, spreadMax: 0.05, recoil: 0.022, mag: 12, reload: 1.3, sound: 'pistol', hands: 2 },
  uzi: { name: 'Uzi', tier: 4, damage: 17, rate: 0.065, range: 60, falloff: [12, 45, 0.5], head: 1.5, spread: 0.028, bloom: 0.006, spreadMax: 0.09, recoil: 0.009, mag: 32, reload: 1.7, sound: 'uzi', auto: true, hands: 2 },
  ak47: { name: 'AK47', tier: 5, damage: 31, rate: 0.1, range: 120, falloff: [40, 110, 0.65], head: 2, spread: 0.012, bloom: 0.008, spreadMax: 0.07, recoil: 0.016, mag: 30, reload: 2.2, sound: 'rifle', auto: true, rifle: true },
  shotgun: { name: 'Shotgun', tier: 6, damage: 24, pellets: 8, rate: 0.6, range: 32, falloff: [6, 28, 0.25], head: 1.25, spread: 0.07, bloom: 0, spreadMax: 0.07, recoil: 0.06, mag: 6, reload: 2.6, sound: 'shotgun', rifle: true },
  sniper: { name: 'Sniper', tier: 6, damage: 300, rate: 0.95, range: 320, falloff: [200, 320, 0.85], head: 2, spread: 0.0015, hipSpread: 0.05, bloom: 0, spreadMax: 0.05, recoil: 0.075, mag: 5, reload: 2.8, sound: 'sniper', scope: true, rifle: true },
  grenade: { name: 'Granat', tier: 7, damage: 220, rate: 1.0, range: 22, blast: 7, mag: 1, reload: 0.6, throw: true, fuse: 2.2, speed: 15, sound: 'throw' },
  bazooka: { name: 'Basoka', tier: 8, damage: 420, rate: 1.6, range: 160, spread: 0.004, blast: 9, mag: 1, reload: 3.0, recoil: 0.09, speed: 48, sound: 'rocket', tube: true },
};
/** Highest damage one hit message may carry (server anti-cheat): every pellet, headshot included. Same for every skin. */
export const maxHit = (id) => { const w = WEAPONS[id]; return w ? w.damage * (w.pellets ?? 1) * (w.head ?? 1) : 0; };
/** Damage multiplier for distance d (metres). */
export const falloffAt = (id, d) => {
  const f = WEAPONS[id] && WEAPONS[id].falloff;
  if (!f || d <= f[0]) return 1;
  if (d >= f[1]) return f[2];
  return 1 - ((d - f[0]) / (f[1] - f[0])) * (1 - f[2]);
};
export const WEAPON_ORDER = ['fists', 'knife', 'pistol', 'uzi', 'ak47', 'shotgun', 'sniper', 'grenade', 'bazooka'];
/** Damage per second, plus area weapons count their blast: used to check the weak -> strong order. */
export const power = (id) => { const w = WEAPONS[id]; return ((w.damage * (w.pellets ?? 1)) / w.rate) * (w.blast ? 1 + w.blast : 1); };
/** Old weapon ids (before the 4 Des shop) mapped to the new list, for old saves. */
export const OLD_WEAPON = { smg: 'uzi' };
/** Fresh ammo table with every weapon at 0 (fists and knife unlimited). */
export const emptyAmmo = () => Object.fromEntries(WEAPON_ORDER.map((id) => [id, WEAPONS[id].melee ? Infinity : 0]));

/** Kept for old code paths; the shop itself now lives in catalog.js (SHOP). */
export const SHOP_ITEMS = [];

/** Heat (wanted level) tuning, index by level 0..5. */
// Easier chases (Bos, 4 Des 2026). Before: cops [0,2,3,4,6,8], shoot from 2 stars, cooldown [0,14,20,28,36,45]
export const HEAT = {
  cops: [0, 1, 2, 3, 4, 5],
  shoot: [false, false, false, true, true, true], // officers only open fire from 3 stars
  cooldown: [0, 8, 12, 16, 22, 28], // seconds out of sight before the heat is gone
  max: 5,
};

export const RADIO = [
  { name: 'Halcyon Wave 96.4', bpm: 104, root: 45, mode: 'minor' },
  { name: 'Low Tide FM 88.1', bpm: 84, root: 50, mode: 'major' },
  { name: 'Radio Off', bpm: 0 },
];

export const PLAYER = { walk: 4.2, run: 8.2, radius: 0.45, maxHealth: 100 };
export const CLOCK = { start: 17.25, minutesPerSecond: 1 };
export const WORLD_LIMIT = CITY.half + CITY.beach - 4;
