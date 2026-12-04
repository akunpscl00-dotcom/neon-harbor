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
 * BIAYA ADMIN per cara bayar (Bos 5 Des 2026 00:11: pemain yang bayar biaya admin, pemilik terima harga paket utuh).
 * DRAFT, dari daftar harga publik Midtrans (dikutip Nov 2026). Cek lagi di dashboard Midtrans setelah akun aktif, lalu ubah di sini.
 *   pct     = persen dari total yang dibayar; vatIncl = persen itu sudah termasuk PPN (QRIS, GoPay, ShopeePay)
 *   flat    = Rupiah per transaksi; PPN 11% ditambahkan ke biayanya (VA, Indomaret, Alfamart)
 *   snap    = kanal Midtrans Snap yang dibuka untuk cara bayar ini
 *   needsEnv= cara bayar ini cuma muncul kalau variabel server itu = '1'
 * Total = harga paket + biaya admin, dibulatkan ke atas per Rp100. Server yang menghitung; angka dari HP tidak dipercaya.
 * Biaya tarik dana ke rekening (Rp5.000 per penarikan) tidak termasuk; itu per penarikan, bukan per transaksi.
 */
export const PAYMENT_VAT_PCT = 11;
export const ADMIN_ROUND_TO = 100;
export const PAYMENT_METHODS = [
  { id: 'qris', name: 'Scan QRIS', mark: 'QR', snap: ['other_qris'], pct: 0.7, vatIncl: true, family: ['qris'] },
  { id: 'gopay', name: 'GoPay', mark: 'GP', snap: ['gopay'], pct: 2, vatIncl: true, family: ['gopay', 'qris'] },
  { id: 'shopeepay', name: 'ShopeePay', mark: 'SP', snap: ['shopeepay'], pct: 2, vatIncl: true, family: ['shopeepay', 'qris'] },
  { id: 'dana', name: 'DANA', mark: 'DA', snap: ['dana'], pct: 1.5, vatIncl: false, needsEnv: 'MIDTRANS_DANA', family: ['dana', 'qris'] },
  { id: 'va', name: 'Transfer Bank (VA)', mark: 'VA', snap: ['bca_va', 'bni_va', 'bri_va', 'permata_va', 'echannel'], flat: 4000, family: ['bank_transfer', 'echannel', 'permata'] },
  // Indomaret: beberapa sumber menyebut ada biaya mitra tambahan; naikkan flat-nya kalau di dashboard Midtrans lebih mahal
  { id: 'indomaret', name: 'Indomaret', mark: 'IM', snap: ['indomaret'], flat: 5000, family: ['cstore'] },
  { id: 'alfamart', name: 'Alfamart', mark: 'AF', snap: ['alfamart'], flat: 5000, family: ['cstore'] },
];
export const findPaymentMethod = (id) => PAYMENT_METHODS.find((m) => m.id === id) || null;

/** Price + admin fee for one pack paid one way. Returns { method, name, price, fee, total } or null. */
export function topupQuote(price, methodId) {
  const m = findPaymentMethod(methodId);
  const base = Math.round(Number(price));
  if (!m || !Number.isFinite(base) || base <= 0) return null;
  let total;
  if (m.flat) {
    total = base + Math.ceil((m.flat * (100 + PAYMENT_VAT_PCT)) / 100);
  } else {
    // percent fee is taken from the gross, so gross it up: total - fee(total) >= price
    const eff = (m.pct * (m.vatIncl ? 100 : 100 + PAYMENT_VAT_PCT)) / 10000;
    total = Math.ceil(base / (1 - eff));
  }
  total = Math.ceil(total / ADMIN_ROUND_TO) * ADMIN_ROUND_TO;
  return { method: m.id, name: m.name, price: base, fee: total - base, total };
}

/**
 * Houses the player can own (Koin only since 4 Des 2026). bx/bz/t pick a sidewalk spot.
 * cash = price in Koin (the in-game money, shown to players as "Koin"), rent = Koin per minute of play.
 */
export const HOUSES = [
  { id: 'kontrakan', name: 'Kontrakan Gang Pelabuhan', bx: 1, bz: 4, t: 0.18, cash: 5000, rent: 40 },
  { id: 'rumah', name: 'Rumah Bayview Hill', bx: 3, bz: 6, t: 0.62, cash: 20000, rent: 150 },
  { id: 'ruko', name: 'Ruko Pasar Senja', bx: 5, bz: 2, t: 0.4, cash: 45000, rent: 320 },
  { id: 'villa', name: 'Villa Sundial Heights', bx: 4, bz: 5, t: 0.85, cash: 80000, rent: 600 },
];

/**
 * TOKO (Bos, 4 Des 2026): ONE price table for everything sold, all prices DRAFT.
 * Each item has exactly one price: koin (in-game money) OR berlian (premium, from top up).
 *   Koin    : Pisau + Pistol (the only Koin weapons), peluru (all guns except Basoka rockets), makanan,
 *             rompi, mobil (+ rumah in HOUSES)
 *   Berlian : Uzi, AK47, Shotgun, Sniper, Basoka, Granat, Roket Basoka, Koper Koin (+ skin senjata,
 *             kostum in costumes.js)
 * cat: senjata | peluru | makanan | mobil | lain. permanent = owned forever (server keeps it, re-applied at
 * login). weapons = weapons it gives, ammo = {weapon: rounds}, heal = health, armor, cash = Koin given,
 * car = vehicle model (config.js VEHICLES) the player owns and can call from the garage.
 * gift:true = never sold (event / GM only).
 */
export const PREMIUM_ITEMS = [
  // ---- senjata (Koin)
  { id: 'w_knife', cat: 'senjata', name: 'Pisau', desc: 'Senjata jarak dekat, lebih kuat dari pukulan', koin: 800, permanent: true, weapons: ['knife'] },
  { id: 'w_pistol', cat: 'senjata', name: 'Pistol', desc: '12 peluru per magasin', koin: 1500, permanent: true, weapons: ['pistol'], ammo: { pistol: 30 } },
  // ---- senjata (Berlian)
  { id: 'w_uzi', cat: 'senjata', name: 'Uzi', desc: 'Tembakan cepat', berlian: 120, permanent: true, weapons: ['uzi'], ammo: { uzi: 60 } },
  { id: 'w_ak47', cat: 'senjata', name: 'AK47', desc: 'Senapan serbu, kuat dan jauh', berlian: 250, permanent: true, weapons: ['ak47'], ammo: { ak47: 60 } },
  { id: 'w_shotgun', cat: 'senjata', name: 'Shotgun', desc: 'Paling sakit di jarak dekat', berlian: 400, permanent: true, weapons: ['shotgun'], ammo: { shotgun: 16 } },
  { id: 'w_sniper', cat: 'senjata', name: 'Sniper', desc: 'Jarak jauh, pakai teropong (bidik)', berlian: 400, permanent: true, weapons: ['sniper'], ammo: { sniper: 10 } },
  { id: 'w_bazooka', cat: 'senjata', name: 'Basoka', desc: 'Peluncur roket, ledakan besar (+5 roket)', berlian: 600, permanent: true, weapons: ['bazooka'], ammo: { bazooka: 5 } },
  { id: 'grenade5', cat: 'senjata', name: 'Granat x5', desc: 'Lempar, meledak kena area', berlian: 40, weapons: ['grenade'], ammo: { grenade: 5 } },
  // ---- peluru (Koin; Basoka rockets are Berlian only)
  { id: 'ammo_pistol', cat: 'peluru', name: 'Peluru Pistol x30', koin: 100, ammo: { pistol: 30 }, needs: 'pistol' },
  { id: 'ammo_uzi', cat: 'peluru', name: 'Peluru Uzi x60', koin: 150, ammo: { uzi: 60 }, needs: 'uzi' },
  { id: 'ammo_ak47', cat: 'peluru', name: 'Peluru AK47 x60', koin: 200, ammo: { ak47: 60 }, needs: 'ak47' },
  { id: 'ammo_shotgun', cat: 'peluru', name: 'Peluru Shotgun x16', koin: 200, ammo: { shotgun: 16 }, needs: 'shotgun' },
  { id: 'ammo_sniper', cat: 'peluru', name: 'Peluru Sniper x10', koin: 250, ammo: { sniper: 10 }, needs: 'sniper' },
  { id: 'rocket5', cat: 'peluru', name: 'Roket Basoka x5', berlian: 50, ammo: { bazooka: 5 }, needs: 'bazooka' },
  // ---- makanan (Koin): restores health
  { id: 'es_teh', cat: 'makanan', name: 'Es Teh', desc: '+10 darah', koin: 50, heal: 10 },
  { id: 'pentol', cat: 'makanan', name: 'Pentol', desc: '+20 darah', koin: 100, heal: 20 },
  { id: 'bakso', cat: 'makanan', name: 'Bakso', desc: '+40 darah', koin: 250, heal: 40 },
  { id: 'nasi_goreng', cat: 'makanan', name: 'Nasi Goreng', desc: '+60 darah', koin: 350, heal: 60 },
  // ---- lain
  { id: 'armor', cat: 'lain', name: 'Rompi Anti Peluru', desc: 'Armor langsung penuh', koin: 450, armor: 100 },
  { id: 'cash5k', cat: 'lain', name: 'Koper Koin 5.000', desc: 'Tukar Berlian jadi Koin', berlian: 50, cash: 5000 },
  // ---- mobil (Koin): owned forever, call it from the garage (tab Rumah & Mobil)
  { id: 'car_tidewater', cat: 'mobil', name: 'Tidewater Van', desc: 'Van keluarga', koin: 5000, permanent: true, car: 'tidewater' },
  { id: 'car_marlin', cat: 'mobil', name: 'Marlin Sedan', desc: 'Sedan nyaman', koin: 6000, permanent: true, car: 'marlin' },
  { id: 'car_dune', cat: 'mobil', name: 'Dune Pickup', desc: 'Pikap kuat', koin: 7000, permanent: true, car: 'dune' },
  { id: 'car_vela', cat: 'mobil', name: 'Vela Coupe', desc: 'Coupe lincah', koin: 9000, permanent: true, car: 'vela' },
  { id: 'car_sabre', cat: 'mobil', name: 'Sabre GT', desc: 'Mobil sport tercepat', koin: 25000, permanent: true, car: 'sabre' },
];
/** Old item ids (before the 4 Des shop) -> new ones, for accounts saved earlier. */
export const OLD_ITEMS = { paket_senjata: ['w_pistol', 'w_uzi', 'w_shotgun'], senjata_uzi: ['w_uzi'], senjata_ak47: ['w_ak47'] };
export const itemCurrency = (item) => (item.koin != null ? 'koin' : 'berlian');
export const itemPrice = (item) => (item.koin != null ? item.koin : item.berlian);

/**
 * SKIN SENJATA (Berlian ONLY, never Koin: the server refuses any other currency). Every weapon has every
 * style, visible to other players. Purely cosmetic: no skin changes damage, fire rate or the server caps.
 * color = main body, glow = glowing accent (null = none), pattern = texture drawn on the model
 * (weaponmodels.js), fx = effect level: 0 plain, 1 shine, 2 Galaksi (star shimmer + purple tracers),
 * 3 Naga (flowing dragon scales, ember aura, fire muzzle/tracers/impacts, kill flame, reload sweep,
 * deeper gunshot). Prices DRAFT 50-300, Naga stays the top.
 */
export const SKIN_STYLES = [
  { key: 'neon', name: 'Neon', color: '#1a1030', glow: '#ff2fd0', berlian: 50, pattern: 'neon', fx: 0 },
  { key: 'kamo', name: 'Kamo', color: '#4b5a2a', glow: null, berlian: 80, camo: '#2d3818', pattern: 'camo', fx: 0 },
  { key: 'karbon', name: 'Karbon', color: '#2a2c30', glow: '#e63946', berlian: 120, pattern: 'carbon', fx: 0 },
  { key: 'es', name: 'Es Kristal', color: '#9fd8ff', glow: '#e0fbff', berlian: 150, pattern: 'crystal', fx: 1 },
  { key: 'emas', name: 'Emas', color: '#d9a520', glow: '#fff1a8', berlian: 200, pattern: 'gold', fx: 1 },
  { key: 'galaksi', name: 'Galaksi', color: '#1b1440', glow: '#b48cff', berlian: 250, pattern: 'galaxy', fx: 2 },
  { key: 'naga', name: 'Naga', color: '#7a0c0c', glow: '#ff7a1a', berlian: 300, pattern: 'dragon', fx: 3 },
];
export const SKIN_WEAPONS = ['fists', 'knife', 'pistol', 'uzi', 'ak47', 'shotgun', 'sniper', 'grenade', 'bazooka'];
export const WEAPON_SKINS = SKIN_WEAPONS.flatMap((w) => SKIN_STYLES.map((st) => ({ id: `${w}_${st.key}`, weapon: w, style: st.key, name: st.name, color: st.color, glow: st.glow, camo: st.camo || null, pattern: st.pattern, fx: st.fx, berlian: st.berlian })));
export const findSkin = (id) => WEAPON_SKINS.find((s) => s.id === id) || null;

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
// NEWBIE (below) is included so every UI can draw it; titleRank() still ignores it (it never counts as a "naik gelar")
// Co-GM1..Co-GM6: moderators picked by the owner (env CO_GM_EMAILS, server only). Below GM, above MYTHIC.
export const CO_GM_TITLES = [1, 2, 3, 4, 5, 6].map((n) => ({ id: `cogm${n}`, name: `Co-GM${n}`, color: '#19c9c0', edge: '#8ff8f0', label: 'teal', cogm: n }));
export const findTitle = (id) => (id === GM_TITLE.id ? GM_TITLE : id === 'newbie' ? NEWBIE_TITLE : CO_GM_TITLES.find((t) => t.id === id) || TITLES.find((t) => t.id === id) || null);
export const titleRank = (id) => TITLES.findIndex((t) => t.id === id); // -1 = none
/** Next title above this total, or null at the top. */
export const nextTitle = (spent) => TITLES.find((t) => spent < t.min) || null;

/**
 * NEWBIE: starter title from the first top up promo. Plain light-grey text, no glow/border/icon, and
 * ranked BELOW every spender title: any spender title (Elite and up) or GM is shown instead.
 */
export const NEWBIE_TITLE = { id: 'newbie', name: 'Newbie', min: 0, color: '#c9cdd4', label: 'abu-abu', plain: true };
/** Any title by id, including NEWBIE (findTitle covers spender titles + GM). */
export const anyTitle = findTitle;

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
    { id: 'pemula', min: 16000, title: 'newbie', items: ['w_uzi'], costume: null, bonusPct: FIRST_TOPUP_BONUS_PCT_SMALL, label: 'Rp16.000', gets: ['Gelar NEWBIE', 'UZI permanen', `+${FIRST_TOPUP_BONUS_PCT_SMALL}% Berlian`] },
    { id: 'starter', min: 50000, title: 'newbie', items: ['w_ak47'], costume: 'starter_neon', bonusPct: FIRST_TOPUP_BONUS_PCT_SMALL, label: 'Rp50.000', gets: ['Gelar NEWBIE', 'Kostum Starter Neon', 'AK47 permanen', `+${FIRST_TOPUP_BONUS_PCT_SMALL}% Berlian`] },
    // ELITE comes from the normal spender rule (total top up >= Rp100.000), so no stored title here
    { id: 'elite', min: 100000, title: null, items: ['w_ak47'], costume: 'starter_elite', bonusPct: FIRST_TOPUP_BONUS_PCT, label: 'Rp100.000', gets: ['Gelar ELITE', 'Kostum Starter Neon Elite', 'AK47 permanen', `+${FIRST_TOPUP_BONUS_PCT}% Berlian`] },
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

/**
 * GARASI & MODIF MOBIL (phase 2, DRAFT prices). Every mod is per car model and permanent.
 *   cat paint  = cat biasa (Koin) / cat spesial neon / krom (Berlian)
 *   cat rims   = velg (Koin)
 *   cat neon   = lampu neon kolong (Berlian)
 *   cat engine = mesin level 1-3 (Koin), +speed / +accel
 * ids are global (`paint_merah`), bought once and usable on every car you own.
 */
export const GARAGE_MODS = [
  { id: 'paint_merah', cat: 'paint', name: 'Cat Merah', color: '#d62828', koin: 500 },
  { id: 'paint_hitam', cat: 'paint', name: 'Cat Hitam Doff', color: '#1b1b1f', koin: 500 },
  { id: 'paint_putih', cat: 'paint', name: 'Cat Putih Mutiara', color: '#f4f1ea', koin: 500 },
  { id: 'paint_biru', cat: 'paint', name: 'Cat Biru Laut', color: '#1d4ed8', koin: 500 },
  { id: 'paint_kuning', cat: 'paint', name: 'Cat Kuning Taksi', color: '#f5c518', koin: 500 },
  { id: 'paint_neon_pink', cat: 'paint', name: 'Cat Neon Pink', color: '#ff2fd0', berlian: 30, special: true },
  { id: 'paint_neon_hijau', cat: 'paint', name: 'Cat Neon Hijau', color: '#39ff88', berlian: 30, special: true },
  { id: 'paint_krom', cat: 'paint', name: 'Cat Krom Emas', color: '#e6b422', berlian: 60, special: true },
  { id: 'rims_sport', cat: 'rims', name: 'Velg Sport', color: '#c0c4cc', koin: 800 },
  { id: 'rims_emas', cat: 'rims', name: 'Velg Emas', color: '#ffcc33', koin: 1500 },
  { id: 'rims_hitam', cat: 'rims', name: 'Velg Hitam', color: '#121212', koin: 800 },
  { id: 'neon_pink', cat: 'neon', name: 'Neon Kolong Pink', color: '#ff2fd0', berlian: 40 },
  { id: 'neon_biru', cat: 'neon', name: 'Neon Kolong Biru', color: '#38b6ff', berlian: 40 },
  { id: 'neon_hijau', cat: 'neon', name: 'Neon Kolong Hijau', color: '#39ff88', berlian: 40 },
  { id: 'engine_1', cat: 'engine', name: 'Mesin Level 1', level: 1, boost: 0.08, koin: 2000 },
  { id: 'engine_2', cat: 'engine', name: 'Mesin Level 2', level: 2, boost: 0.16, koin: 4500, needs: 'engine_1' },
  { id: 'engine_3', cat: 'engine', name: 'Mesin Level 3', level: 3, boost: 0.25, koin: 9000, needs: 'engine_2' },
];
export const findMod = (id) => GARAGE_MODS.find((m) => m.id === id) || null;
export const modCurrency = (m) => (m.berlian != null ? 'berlian' : 'koin');
