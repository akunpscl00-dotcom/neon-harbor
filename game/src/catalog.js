// Shop catalogue shared by the game and the online server (the server is the source of truth for
// anything bought with Berlian). Prices are DRAFT values, to be decided by the owner before launch.

/** Top up packages: real money (Rupiah) in, Berlian (premium currency) out. */
export const TOPUP_PACKAGES = [
  { id: 'b100', berlian: 100, price: 10000, label: '100 Berlian' },
  { id: 'b160', berlian: 160, price: 16000, label: '160 Berlian · Paket Pemula', note: 'Top up pertama: NEWBIE + UZI + 5% Berlian' },
  { id: 'b550', berlian: 550, price: 50000, label: '550 Berlian', note: 'Bonus 10%' },
  { id: 'b850', berlian: 850, price: 75000, label: '850 Berlian', note: 'Bonus 13%' },
  { id: 'b1200', berlian: 1200, price: 100000, label: '1.200 Berlian', note: 'Bonus 20%' },
  { id: 'b13000', berlian: 13000, price: 1000000, label: '13.000 Berlian', note: 'Bonus 30%' },
];

/**
 * Houses the player can own. bx/bz/t pick a sidewalk spot (block indices + position along the kerb).
 * cash = price in in-game dollars, berlian = price in Berlian, rent = $ earned per minute of play.
 */
export const HOUSES = [
  { id: 'kontrakan', name: 'Kontrakan Gang Pelabuhan', bx: 1, bz: 4, t: 0.18, cash: 5000, berlian: 120, rent: 40 },
  { id: 'rumah', name: 'Rumah Bayview Hill', bx: 3, bz: 6, t: 0.62, cash: 20000, berlian: 400, rent: 150 },
  { id: 'ruko', name: 'Ruko Pasar Senja', bx: 5, bz: 2, t: 0.4, cash: 45000, berlian: 750, rent: 320 },
  { id: 'villa', name: 'Villa Sundial Heights', bx: 4, bz: 5, t: 0.85, cash: 80000, berlian: 1200, rent: 600 },
];

/** Things bought with Berlian. permanent items are re-applied every time the player logs in. */
export const PREMIUM_ITEMS = [
  { id: 'paket_senjata', name: 'Paket Senjata Lengkap', desc: 'P9 + Rattler SMG + Breaker 12, permanen', berlian: 150, permanent: true, weapons: ['pistol', 'smg', 'shotgun'] },
  { id: 'armor', name: 'Rompi Anti Peluru', desc: 'Armor langsung penuh', berlian: 20, armor: 100 },
  { id: 'peluru', name: 'Kotak Peluru Besar', desc: '+120 peluru semua senjata', berlian: 30, ammoAll: 120 },
  { id: 'cash5k', name: 'Koper Uang $5.000', desc: 'Tukar Berlian jadi uang game', berlian: 50, cash: 5000 },
  // gifts: never for sale (top up pertama promo, events, GM). gift:true = hidden from the shop, refused by /api/buy
  { id: 'senjata_uzi', name: 'UZI (permanen)', desc: 'Hadiah top up pertama', berlian: 0, permanent: true, gift: true, weapons: ['uzi'] },
  { id: 'senjata_ak47', name: 'AK47 (permanen)', desc: 'Hadiah top up pertama', berlian: 0, permanent: true, gift: true, weapons: ['ak47'] },
];

export const findHouse = (id) => HOUSES.find((h) => h.id === id);
export const findPremium = (id) => PREMIUM_ITEMS.find((i) => i.id === id);
export const findPackage = (id) => TOPUP_PACKAGES.find((p) => p.id === id);
export const rupiah = (n) => `Rp${Math.round(n).toLocaleString('id-ID')}`;

/**
 * Gelar (spender titles): earned from the lifetime total of top ups that the server has verified
 * and credited (Rupiah). Lowest to highest. Edit names, thresholds or colours here; the server
 * decides who holds which title, the game only draws it.
 */
export const TITLES = [
  { id: 'elite', name: 'Elite', min: 100000, color: '#ffd23f', label: 'kuning' },
  { id: 'pro', name: 'Pro', min: 250000, color: '#3fe07a', label: 'hijau' },
  { id: 'master', name: 'Master', min: 500000, color: '#4aa8ff', label: 'biru' },
  { id: 'legend', name: 'Legend', min: 750000, color: '#b066ff', label: 'ungu', aura: true },
  { id: 'mythic', name: 'Mythic', min: 1000000, color: '#ff3b3b', label: 'merah', crown: true },
];
/** Title for a lifetime top-up total in Rupiah, or null below the first tier. */
export const titleFor = (spent) => {
  let t = null;
  for (const x of TITLES) if (spent >= x.min) t = x;
  return t;
};
/** GM: the game's creator. Not for sale, outranks Mythic; the server gives it only to the owner's account. */
export const GM_TITLE = { id: 'gm', name: 'GM', color: '#8b0000', edge: '#ff4d4d', label: 'merah gelap', gm: true };
export const findTitle = (id) => (id === GM_TITLE.id ? GM_TITLE : TITLES.find((t) => t.id === id) || null);
export const titleRank = (id) => TITLES.findIndex((t) => t.id === id); // -1 = none
/** Next title above this total, or null at the top. */
export const nextTitle = (spent) => TITLES.find((t) => spent < t.min) || null;

/**
 * NEWBIE: starter title from the first top up promo. Plain light-grey text, no glow/border/icon, and
 * ranked BELOW every spender title: any spender title (Elite and up) or GM is shown instead.
 */
export const NEWBIE_TITLE = { id: 'newbie', name: 'Newbie', color: '#c9cdd4', label: 'abu-abu', plain: true };
/** Any title by id, including NEWBIE (findTitle covers spender titles + GM). */
export const anyTitle = (id) => (id === NEWBIE_TITLE.id ? NEWBIE_TITLE : findTitle(id));

/**
 * PROMO TOP UP PERTAMA (Bos, 4 Des 2026). Only the player's FIRST paid top up of at least the lowest
 * tier counts; the tier is picked by that order's price (highest `min` it reaches); claimed once, ever.
 * A smaller first top up (Rp10.000) gets nothing and does not use the promo up.
 * Bonus Berlian = Math.round(order Berlian x pct / 100).
 */
export const FIRST_TOPUP_BONUS_PCT = 15; // Rp100.000 and up
export const FIRST_TOPUP_BONUS_PCT_SMALL = 5; // Rp16.000 and Rp50.000
export const FIRST_TOPUP_PROMO = {
  tiers: [
    { id: 'pemula', min: 16000, title: 'newbie', items: ['senjata_uzi'], costume: null, bonusPct: FIRST_TOPUP_BONUS_PCT_SMALL, label: 'Rp16.000', gets: ['Gelar NEWBIE', 'UZI permanen', `+${FIRST_TOPUP_BONUS_PCT_SMALL}% Berlian`] },
    { id: 'starter', min: 50000, title: 'newbie', items: ['senjata_ak47'], costume: 'starter_neon', bonusPct: FIRST_TOPUP_BONUS_PCT_SMALL, label: 'Rp50.000', gets: ['Gelar NEWBIE', 'Kostum Starter Neon', 'AK47 permanen', `+${FIRST_TOPUP_BONUS_PCT_SMALL}% Berlian`] },
    // ELITE comes from the normal spender rule (total top up >= Rp100.000), so no stored title here
    { id: 'elite', min: 100000, title: null, items: ['senjata_ak47'], costume: 'starter_elite', bonusPct: FIRST_TOPUP_BONUS_PCT, label: 'Rp100.000', gets: ['Gelar ELITE', 'Kostum Starter Neon Elite', 'AK47 permanen', `+${FIRST_TOPUP_BONUS_PCT}% Berlian`] },
  ],
};
/** Promo tier for a first top up of `price` Rupiah, or null. */
export const promoTierFor = (price) => {
  let t = null;
  for (const x of FIRST_TOPUP_PROMO.tiers) if (price >= x.min) t = x;
  return t;
};
export const promoBonus = (tier, berlian) => (tier ? Math.round((berlian * tier.bonusPct) / 100) : 0);

/**
 * BONUS TOP UP BIASA (Bos, 4 Des 2026, permanent): every paid top up that is NOT the first-top-up promo
 * order gets extra Berlian by the order's Rupiah amount. Rows are checked top to bottom; `max` inclusive.
 * The first-top-up promo bonus replaces this one on that order (never both).
 */
export const REGULAR_TOPUP_BONUS = [
  { max: 50000, pct: 2 },
  { max: 99999, pct: 3 },
  { max: 500000, pct: 5 },
  { max: Infinity, pct: 10 },
];
export const regularBonusPct = (price) => (REGULAR_TOPUP_BONUS.find((r) => price <= r.max) || { pct: 0 }).pct;
export const regularBonus = (price, berlian) => Math.round((berlian * regularBonusPct(price)) / 100);
