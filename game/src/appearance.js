// Pilih Karakter: the player's own look (gender, skin, hair, outfit, sleeves, pants, colours).
// Shared by the game and the server (the server validates every field against these lists).

export const GENDERS = ['l', 'p']; // laki-laki, perempuan
export const SKIN_TONES = ['#ffe0c4', '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#5c3a1e'];
export const HAIR_COLORS = ['#111111', '#3b2414', '#7a4a24', '#c9a25e'];
export const TOP_COLORS = ['#ff6f61', '#1d3557', '#2a9d8f', '#f4f1ea', '#222222', '#9b5de5'];
export const PANTS_COLORS = ['#1f2a44', '#3d5a80', '#d8c9a3', '#2b2b2b', '#6c757d', '#5a3d2b'];

/** Outfits per gender. sleeves: which sleeve lengths can be picked (first = default). */
export const OUTFITS = {
  l: [
    { id: 'hoodie', name: ['Hoodie', 'Hoodie'], sleeves: ['panjang'] },
    { id: 'kaos', name: ['T-shirt', 'Kaos'], sleeves: ['pendek', 'panjang'] },
    { id: 'kemeja', name: ['Shirt', 'Kemeja'], sleeves: ['panjang', 'pendek'] },
  ],
  p: [
    { id: 'tanktop', name: ['Tank top', 'Tanktop'], sleeves: ['none'] },
    { id: 'hoodie', name: ['Hoodie', 'Hoodie'], sleeves: ['panjang'] },
    { id: 'kemeja', name: ['Shirt', 'Kemeja'], sleeves: ['panjang', 'pendek'] },
  ],
};
export const PANTS = ['panjang', 'pendek'];

export const DEFAULT_APPEARANCE = { g: 'l', skin: 3, hair: 0, top: 'kaos', sleeve: 'pendek', pants: 'panjang', topColor: 0, pantsColor: 0 };

const idx = (v, n) => Number.isInteger(v) && v >= 0 && v < n;

/** Returns a clean appearance object, or null if anything is not an allowed value. */
export function normalizeAppearance(a) {
  if (!a || typeof a !== 'object') return null;
  if (!GENDERS.includes(a.g)) return null;
  if (!idx(a.skin, SKIN_TONES.length) || !idx(a.hair, HAIR_COLORS.length)) return null;
  if (!idx(a.topColor, TOP_COLORS.length) || !idx(a.pantsColor, PANTS_COLORS.length)) return null;
  const outfit = OUTFITS[a.g].find((o) => o.id === a.top);
  if (!outfit) return null;
  const sleeve = outfit.sleeves.length === 1 ? outfit.sleeves[0] : a.sleeve;
  if (!outfit.sleeves.includes(sleeve)) return null;
  if (!PANTS.includes(a.pants)) return null;
  return { g: a.g, skin: a.skin, hair: a.hair, top: a.top, sleeve, pants: a.pants, topColor: a.topColor, pantsColor: a.pantsColor };
}

/** Short string for the network snapshot, e.g. "l.3.0.kaos.pendek.panjang.0.0". */
export function encodeAppearance(a) {
  const n = normalizeAppearance(a);
  return n ? [n.g, n.skin, n.hair, n.top, n.sleeve, n.pants, n.topColor, n.pantsColor].join('.') : null;
}
export function decodeAppearance(s) {
  if (typeof s !== 'string' || s.length > 60) return null;
  const [g, skin, hair, top, sleeve, pants, topColor, pantsColor] = s.split('.');
  return normalizeAppearance({ g, skin: +skin, hair: +hair, top, sleeve, pants, topColor: +topColor, pantsColor: +pantsColor });
}

export function randomAppearance(rng = Math.random) {
  const r = (n) => Math.floor(rng() * n);
  const g = GENDERS[r(2)];
  const outfit = OUTFITS[g][r(3)];
  return normalizeAppearance({ g, skin: r(SKIN_TONES.length), hair: r(HAIR_COLORS.length), top: outfit.id, sleeve: outfit.sleeves[r(outfit.sleeves.length)], pants: PANTS[r(2)], topColor: r(TOP_COLORS.length), pantsColor: r(PANTS_COLORS.length) });
}

/** Switch gender keeping as much as possible (outfit falls back to the first of that gender). */
export function fitOutfit(a) {
  const outfit = OUTFITS[a.g].find((o) => o.id === a.top) || OUTFITS[a.g][0];
  const sleeve = outfit.sleeves.includes(a.sleeve) ? a.sleeve : outfit.sleeves[0];
  return { ...a, top: outfit.id, sleeve };
}

/** Colours + flags the 3D body uses. */
export function lookOf(a) {
  const n = normalizeAppearance(a) || DEFAULT_APPEARANCE;
  return {
    gender: n.g, top: n.top, sleeve: n.sleeve, pantsLen: n.pants,
    skin: SKIN_TONES[n.skin], hair: HAIR_COLORS[n.hair], shirt: TOP_COLORS[n.topColor], pants: PANTS_COLORS[n.pantsColor],
  };
}

const LOCAL_KEY = 'nh-appearance';
export function loadLocalAppearance() {
  try { return normalizeAppearance(JSON.parse(localStorage.getItem(LOCAL_KEY))); } catch { return null; }
}
export function saveLocalAppearance(a) {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(normalizeAppearance(a))); } catch { /* private mode */ }
}
