// "Masuk kota" entrance effects (Bos 01:21 WIB 5 Dec 2026). The server decides the tier (gm > cogm > mythic > legend)
// and throttles it (1x per player per 10 min); this file only draws it. Pengaturan "Efek: Rendah" = fewer particles.
import { weaponFx } from './weaponmodels.js';
import { entranceSound } from './audio.js';
import { tr, getLang } from './i18n.js';

const LIFE = { plain: 2500, legend: 3000, mythic: 4000, cogm: 5000, gm: 6000 };
const SVG_CROWN = '<svg viewBox="0 0 24 16" width="26" height="18" aria-hidden="true"><path d="M2 14 L4 4 L9 9 L12 2 L15 9 L20 4 L22 14 Z" fill="currentColor"/></svg>';
const SVG_SHIELD = '<svg viewBox="0 0 24 28" width="24" height="28" aria-hidden="true"><path d="M12 1 L22 5 V13 C22 20 17 25 12 27 C7 25 2 20 2 13 V5 Z" fill="#d9f6ff" stroke="#8ff8f0" stroke-width="1.5"/><path d="M12 7 L13.8 11.5 L18.5 11.7 L14.8 14.6 L16.1 19.2 L12 16.5 L7.9 19.2 L9.2 14.6 L5.5 11.7 L10.2 11.5 Z" fill="#19c9c0"/></svg>';
const SVG_GM = '<svg viewBox="0 0 24 28" width="30" height="34" aria-hidden="true"><path d="M12 1 L22 5 V13 C22 20 17 25 12 27 C7 25 2 20 2 13 V5 Z" fill="#8b0000" stroke="#ffd257" stroke-width="2"/><text x="12" y="17" text-anchor="middle" font-size="9" font-weight="900" fill="#ffd257" font-family="system-ui">GM</text></svg>';

function layer() {
  let el = document.getElementById('entrance-layer');
  if (!el) { el = document.createElement('div'); el.id = 'entrance-layer'; document.body.appendChild(el); }
  return el;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Server sends Indonesian "... Memasuki Kota"; English mode shows "... Joined In Game" (Bos 01:57 WIB 5 Dec). */
export function entranceText(text) {
  const s = String(text ?? '');
  return getLang() === 'en' ? s.replace(/ Memasuki Kota$/, ' Joined In Game') : s;
}
const SUFFIX = () => (getLang() === 'en' ? 'Joined In Game' : 'Memasuki Kota');

/** "WAKIL GM n" kicker for Co-GM n (number from the server's `k`, else from the "Co-GMn" text). */
function coGmKicker(m) {
  const n = Number(m.k) || Number((/Co-GM(\d)/.exec(m.text || '') || [])[1]) || 0;
  return `<small>${tr(n ? `VICE GM ${n}` : 'VICE GM', n ? `WAKIL GM ${n}` : 'WAKIL GM')}</small>`;
}

/** Draw the banner for one entrance message { ent, text, n, id }. Returns the element (for screenshots/tests). */
export function showEntranceBanner(m) {
  const tier = m.ent;
  const root = layer();
  const el = document.createElement('div');
  el.className = `entrance entrance-${tier}`;
  const name = esc(m.n);
  if (tier === 'plain') el.textContent = `${m.n} ${SUFFIX()}`;
  else if (tier === 'legend') el.innerHTML = `<b>LEGEND</b> ${name} ${SUFFIX()}`;
  else if (tier === 'mythic') el.innerHTML = `<span class="ent-icon">${SVG_CROWN}</span><span class="ent-text"><b>MYTHIC</b> ${name} ${SUFFIX()}</span><i class="ent-sparkle"></i>`;
  else if (tier === 'cogm') el.innerHTML = `<span class="ent-icon">${SVG_SHIELD}</span><span class="ent-text">${coGmKicker(m)}${esc(entranceText(m.text))}</span><i class="ent-sweep"></i>`;
  else if (tier === 'gm') el.innerHTML = `<span class="ent-icon">${SVG_GM}</span><span class="ent-text"><small>GAME MASTER</small>${esc(entranceText(m.text))}</span><i class="ent-sweep"></i>`;
  root.appendChild(el);
  if (tier === 'plain') {
    // many joins at once: max 3 plain toasts visible, oldest goes first
    const plains = [...root.querySelectorAll('.entrance-plain')];
    while (plains.length > 3) plains.shift().remove();
  }
  if (tier === 'gm') { const glow = document.createElement('div'); glow.className = 'entrance-edge'; root.appendChild(glow); if (!m.hold) setTimeout(() => glow.remove(), LIFE.gm); }
  if (m.hold) return el; // screenshot tool only: keep it on screen
  setTimeout(() => el.classList.add('out'), LIFE[tier] - 500);
  setTimeout(() => el.remove(), LIFE[tier]);
  return el;
}

/** Particles in the world at (x, y, z): Co-GM cyan burst, GM gold+red pillar + shockwave ring. */
export function entranceParticles(effects, tier, x, y, z) {
  if (!effects || (tier !== 'cogm' && tier !== 'gm')) return;
  const high = weaponFx.high;
  const glow = effects.glow;
  if (tier === 'cogm') {
    const n = high ? 40 : 12;
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * Math.PI * 2; const s = 2 + Math.random() * 2;
      glow.emit({ x, y: y + 1, z, vx: Math.cos(a) * s, vy: 1 + Math.random() * 2, vz: Math.sin(a) * s, drag: 2, life: 0.9 + Math.random() * 0.5, size: 0.35, grow: -0.3, color: [0.55, 1, 1], endColor: [0.1, 0.75, 0.75], alpha: 1 });
    }
    return;
  }
  effects.boom.position.set(x, y + 2, z);
  effects.boom.color.set('#ffc94a');
  effects.boom.intensity = Math.max(effects.boom.intensity, 160);
  const n = high ? 70 : 18;
  for (let i = 0; i < n; i += 1) {
    const a = Math.random() * Math.PI * 2; const r = Math.random() * 0.6; const gold = i % 3 !== 0;
    glow.emit({ x: x + Math.cos(a) * r, y: y + 0.1, z: z + Math.sin(a) * r, vx: 0, vy: 5 + Math.random() * 5, vz: 0, drag: 0.8, life: 1 + Math.random() * 0.6, size: 0.5, grow: -0.3, color: gold ? [1, 0.85, 0.3] : [1, 0.2, 0.1], endColor: gold ? [0.9, 0.4, 0.05] : [0.5, 0.02, 0.02], alpha: 1 });
  }
  const ring = high ? 36 : 12;
  for (let i = 0; i < ring; i += 1) {
    const a = (i / ring) * Math.PI * 2;
    glow.emit({ x, y: y + 0.15, z, vx: Math.cos(a) * 9, vy: 0.2, vz: Math.sin(a) * 9, drag: 2.5, life: 0.7, size: 0.45, grow: -0.4, color: [1, 0.8, 0.3], endColor: [0.7, 0.05, 0.02], alpha: 1 });
  }
}

/** Full entrance: chat line (by the caller), banner/toast, sound, and particles at the newcomer when visible. */
export function showEntrance(g, net, m) {
  if (!m || !m.ent) return;
  showEntranceBanner(m);
  // sound: LEGEND/MYTHIC simple, Co-GM/GM bigger; plain is silent
  if (m.ent !== 'plain') { try { entranceSound(m.ent); } catch { /* no audio */ } }
  if (m.ent !== 'cogm' && m.ent !== 'gm') return;
  // the newcomer's body may not be drawn yet: try for ~3 s
  let tries = 0;
  const tick = () => {
    tries += 1;
    let pos = null;
    if (m.id === net.myId && g.player) pos = g.player.body.group.position;
    else { const r = net.remotes.get(m.id); if (r && r.body.group.visible) pos = r.body.group.position; }
    if (pos) { entranceParticles(g.effects, m.ent, pos.x, pos.y, pos.z); return; }
    if (tries < 12) setTimeout(tick, 250);
  };
  setTimeout(tick, 300);
}
