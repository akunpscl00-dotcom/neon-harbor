// "Masuk kota" entrance announcements (Bos 01:21 WIB 5 Dec 2026).
// Tiers, highest wins: GM > Co-GM > MYTHIC > LEGEND. Everyone else keeps the plain "X masuk kota" line.
// One fancy announcement per player per 10 minutes (reconnects inside that window get the plain line).

export const ENTRANCE_THROTTLE_MS = 10 * 60 * 1000;
export const ENTRANCE_TIERS = ['legend', 'mythic', 'cogm', 'gm']; // low -> high

/** Tier for a player: 'gm' | 'cogm' | 'mythic' | 'legend' | null. */
export function entranceTier({ gm = false, coGm = 0, title = null } = {}) {
  if (gm) return 'gm';
  if (coGm > 0) return 'cogm';
  if (title === 'mythic') return 'mythic';
  if (title === 'legend') return 'legend';
  return null;
}

/**
 * Build the room message for a join. `last` is a Map playerId -> time of the last fancy entrance.
 * Returns { msg, fancy } — the message always exists (plain or fancy).
 */
export function entranceMessage({ id, name, tier, title, coGm = 0 }, last, now = Date.now()) {
  const prev = last.get(id) || 0;
  const fancy = !!tier && now - prev >= ENTRANCE_THROTTLE_MS;
  if (fancy) last.set(id, now);
  const label = tier === 'gm' ? 'GM' : tier === 'cogm' ? `Co-GM${coGm || ''}` : tier === 'mythic' ? 'MYTHIC' : tier === 'legend' ? 'LEGEND' : '';
  const text = tier === 'gm' ? `GM ${name} (pembuat game) masuk kota` : label ? `${label} ${name} masuk kota` : `${name} masuk kota`;
  const msg = { t: 'sys', text, ...(title ? { g: title } : {}) };
  if (fancy) Object.assign(msg, { ent: tier, id, n: name });
  return { msg, fancy };
}
