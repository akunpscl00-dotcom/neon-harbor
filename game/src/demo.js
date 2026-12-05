// Akun Demo (offline, v1.4.2): when playing without an online account, the Berlian shop still works
// with a local demo balance of 1.000 Berlian, given once per device. Everything here lives only in this
// phone's localStorage under its own key. It is NEVER sent to the server, never mixed with the online
// account, and never counts as top up / spent / gelar.
import { PREMIUM_ITEMS, findSkin } from './catalog.js';
import { findCostume } from './costumes.js';

export const DEMO_KEY = 'nh-demo-wallet';
export const DEMO_START_BERLIAN = 1000;

function blank() {
  return { v: 1, berlian: DEMO_START_BERLIAN, permanent: [], skins: [], skinOn: {}, costumes: [], costume: null };
}

function load() {
  try {
    const raw = localStorage.getItem(DEMO_KEY);
    if (raw) {
      const d = JSON.parse(raw);
      if (d && d.v === 1 && Number.isFinite(d.berlian)) {
        return {
          ...blank(),
          ...d,
          berlian: Math.max(0, Math.floor(d.berlian)),
          permanent: (d.permanent || []).filter((id) => PREMIUM_ITEMS.some((i) => i.id === id && i.permanent)),
          skins: (d.skins || []).filter((id) => findSkin(id)),
          costumes: (d.costumes || []).filter((id) => { const c = findCostume(id); return c && c.berlian !== null; }),
        };
      }
    }
  } catch { /* broken / private mode: start fresh */ }
  const d = blank();
  try { localStorage.setItem(DEMO_KEY, JSON.stringify(d)); } catch { /* private mode */ }
  return d;
}

/** Same shape the shop uses for an online account (profile + buy/wear calls), but local only. */
export class DemoAccount {
  constructor(game) {
    this.game = game;
    this.data = load();
    this.demo = true;
  }

  get profile() { return this.data; }
  get berlian() { return this.data.berlian; }

  save() { try { localStorage.setItem(DEMO_KEY, JSON.stringify(this.data)); } catch { /* private mode */ } }

  spend(n) {
    if (!Number.isFinite(n) || n <= 0) return;
    if (this.data.berlian < n) throw new Error('Berlian demo kurang');
    this.data.berlian -= n;
  }

  /** Berlian shop item (weapon, granat, roket, Koper Koin). The caller applies the item to the player. */
  async buy(itemId) {
    const item = PREMIUM_ITEMS.find((i) => i.id === itemId);
    if (!item || !Number.isFinite(item.berlian)) throw new Error('Barang tidak ada');
    if (item.permanent && this.data.permanent.includes(item.id)) throw new Error('Sudah punya');
    this.spend(item.berlian);
    if (item.permanent) this.data.permanent.push(item.id);
    this.save();
    this.refresh();
    return { ok: true };
  }

  async buySkin(id) {
    const sk = findSkin(id);
    if (!sk) throw new Error('Skin tidak ada');
    if (this.data.skins.includes(id)) throw new Error('Sudah punya');
    this.spend(sk.berlian);
    this.data.skins.push(id);
    this.data.skinOn = { ...this.data.skinOn, [sk.weapon]: id }; // bought = worn, like online
    this.save();
    this.refresh();
    return { ok: true };
  }

  async wearSkin(weapon, id) {
    if (id && (!this.data.skins.includes(id) || !findSkin(id) || findSkin(id).weapon !== weapon)) throw new Error('Skin belum dibeli');
    const next = { ...this.data.skinOn };
    if (id) next[weapon] = id; else delete next[weapon];
    this.data.skinOn = next;
    this.save();
    this.refresh();
    return { ok: true };
  }

  async buyCostume(id) {
    const c = findCostume(id);
    if (!c || c.berlian === null) throw new Error('Kostum ini tidak dijual');
    if (this.data.costumes.includes(id)) throw new Error('Sudah punya');
    this.spend(c.berlian);
    this.data.costumes.push(id);
    this.save();
    this.refresh();
    return { ok: true };
  }

  async wearCostume(id) {
    if (id && !this.data.costumes.includes(id)) throw new Error('Kostum belum dibeli');
    this.data.costume = id || null;
    this.save();
    this.refresh();
    return { ok: true };
  }

  skinFor(weapon) { const id = this.data.skinOn[weapon]; return id ? findSkin(id) : null; }

  /** Show the demo look on the offline player right away, and update the HUD number. */
  refresh() {
    const g = this.game;
    const pl = g.player;
    if (pl && g.online && g.online.demoMode) {
      pl.body.setCostume(findCostume(this.data.costume));
      pl.body.setArmed(pl.body.armed, pl.weapon, this.skinFor(pl.weapon));
    }
    if (g.hud && g.online) g.hud.berlian(g.online);
  }
}
