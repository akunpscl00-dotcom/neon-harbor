// Online mode: guest account, wallet (cash + Berlian), shop purchases and top up through the server,
// and a WebSocket room where other players appear as people (or cars) with name tags, plus chat.
// When no server answers (e.g. the GitHub Pages copy), the game simply stays single-player.
import * as THREE from 'three';
import { Human } from './human.js';
import { VEHICLES } from './config.js';
import { findTitle, findSkin, findMod } from './catalog.js';
import { showEntrance, entranceText } from './entrance.js';
import { tr } from './i18n.js';
import { findCostume } from './costumes.js';
import { DemoAccount } from './demo.js';
import { decodeAppearance, saveLocalAppearance } from './appearance.js';

const TOKEN_KEY = 'neon-harbor.online.token';
const GUEST_KEY = 'neon-harbor.online.guest'; // old guest token kept so its progress can be linked once
const GSI_URL = 'https://accounts.google.com/gsi/client';
const SERVER_KEY = 'neon-harbor.online.server';
const SEND_MS = 100; // 10 updates a second
const DELAY_MS = 120; // remote players are drawn slightly in the past so motion stays smooth

function serverBase() {
  const q = new URLSearchParams(location.search).get('server');
  if (q) { try { localStorage.setItem(SERVER_KEY, q); } catch { /* */ } return q.replace(/\/$/, ''); }
  try { const s = localStorage.getItem(SERVER_KEY); if (s && /^https?:\/\//.test(s)) return s.replace(/\/$/, ''); } catch { /* */ }
  return location.origin;
}

/** Small crown drawn with lines (no emoji / image), centred on cx, base at y. */
function drawCrown(x, cx, y, w, color) {
  const h = w * 0.62;
  x.beginPath();
  x.moveTo(cx - w / 2, y);
  x.lineTo(cx - w / 2, y - h * 0.55);
  x.lineTo(cx - w / 4, y - h * 0.2);
  x.lineTo(cx, y - h);
  x.lineTo(cx + w / 4, y - h * 0.2);
  x.lineTo(cx + w / 2, y - h * 0.55);
  x.lineTo(cx + w / 2, y);
  x.closePath();
  x.fillStyle = color;
  x.fill();
  x.fillStyle = '#fff3b0';
  for (const [dx, dy] of [[-w / 2, -h * 0.55], [0, -h], [w / 2, -h * 0.55]]) { x.beginPath(); x.arc(cx + dx, y + dy, w * 0.07, 0, Math.PI * 2); x.fill(); }
}

/** A small five-point star (the GM mark). */
function drawStar(x, cx, cy, r, fill) {
  x.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  x.closePath();
  x.fillStyle = fill;
  x.fill();
}

/** A four-point sparkle (Co-GM tag). */
function drawSparkle(x, cx, cy, r, fill) {
  x.beginPath();
  for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; const rr = i % 2 ? r * 0.28 : r; x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
  x.closePath(); x.fillStyle = fill; x.fill();
}

/** A small shield with a star: gold/dark-red for GM, silver/cyan for Co-GM. */
function drawShield(x, cx, cy, r, body = '#ffcc33', star = '#8b0000') {
  x.beginPath();
  x.moveTo(cx - r * 0.8, cy - r * 0.85);
  x.lineTo(cx + r * 0.8, cy - r * 0.85);
  x.lineTo(cx + r * 0.8, cy - r * 0.1);
  x.quadraticCurveTo(cx + r * 0.75, cy + r * 0.7, cx, cy + r);
  x.quadraticCurveTo(cx - r * 0.75, cy + r * 0.7, cx - r * 0.8, cy - r * 0.1);
  x.closePath();
  x.fillStyle = body;
  x.fill();
  drawStar(x, cx, cy - r * 0.05, r * 0.5, star);
}

/** Draw a name tag (and the gelar above it, if any) onto a canvas. phase animates the Mythic shimmer. */
export function drawTag(c, text, titleId, phase = 0) {
  const t = findTitle(titleId);
  const x = c.getContext('2d');
  x.clearRect(0, 0, c.width, c.height);
  const nameY = t ? 82 : 43;
  x.textAlign = 'center';
  x.font = 'bold 30px sans-serif';
  const w = Math.min(250, x.measureText(text).width + 24);
  x.fillStyle = 'rgba(10,4,20,0.65)';
  x.fillRect(128 - w / 2, nameY - 33, w, 44);
  x.fillStyle = t && t.gm ? '#ff6b6b' : t && t.cogm ? '#bffcf7' : '#7ff7e8';
  x.fillText(text, 128, nameY);
  if (t && t.gm) {
    // GM: dark-red plate with a gold + bright-red double edge, a slow dark-red pulse, a gold light
    // sweep (Mythic's is red/white) and a gold shield mark on each side (Mythic has a crown)
    x.font = 'bold 26px sans-serif';
    const label = 'GM';
    const tw = x.measureText(label).width + 76;
    const left = 128 - tw / 2;
    const top = 7; const hgt = 38;
    const plate = () => { x.beginPath(); x.roundRect ? x.roundRect(left, top, tw, hgt, 9) : x.rect(left, top, tw, hgt); };
    x.save();
    x.shadowColor = '#ff2020';
    x.shadowBlur = 10 + 7 * Math.sin(phase * 1.6);
    x.fillStyle = t.color;
    plate(); x.fill();
    x.shadowBlur = 0;
    // gold sweep, clipped to the plate
    x.save();
    plate(); x.clip();
    const sweep = left + ((phase * 70) % (tw + 80)) - 40;
    const gr = x.createLinearGradient(sweep - 26, 0, sweep + 26, 0);
    gr.addColorStop(0, 'rgba(255,204,51,0)'); gr.addColorStop(0.5, 'rgba(255,214,90,0.55)'); gr.addColorStop(1, 'rgba(255,204,51,0)');
    x.fillStyle = gr;
    x.fillRect(left, top, tw, hgt);
    x.restore();
    x.lineWidth = 3; x.strokeStyle = '#ffcc33'; plate(); x.stroke();
    x.lineWidth = 1.2; x.strokeStyle = t.edge;
    x.beginPath(); x.roundRect ? x.roundRect(left + 3.5, top + 3.5, tw - 7, hgt - 7, 6) : x.rect(left + 3.5, top + 3.5, tw - 7, hgt - 7); x.stroke();
    drawShield(x, left + 18, top + hgt / 2, 11);
    drawShield(x, left + tw - 18, top + hgt / 2, 11);
    x.fillStyle = '#fff4f0';
    x.shadowColor = '#000'; x.shadowBlur = 3;
    x.fillText(label, 128, top + 29);
    x.restore();
  } else if (t && t.cogm) {
    // Co-GM (Bos 23:51 WIB): clearly above MYTHIC, a notch below GM. Teal->cyan gradient plate, silver-white
    // light sweep, a silver shield with a cyan star, soft cyan pulse and small twinkling sparkles.
    // (GM keeps the top: bigger dark-red plate, gold sweep, gold double edge, two gold shields.)
    x.font = 'bold 23px sans-serif';
    const label = t.name.toUpperCase();
    const tw = x.measureText(label).width + 52;
    const left = 128 - tw / 2;
    const top = 9; const hgt = 34;
    const plate = () => { x.beginPath(); x.roundRect ? x.roundRect(left, top, tw, hgt, 8) : x.rect(left, top, tw, hgt); };
    x.save();
    x.shadowColor = '#2ff7ea';
    x.shadowBlur = 8 + 5 * Math.sin(phase * 1.8);
    const bg = x.createLinearGradient(left, 0, left + tw, 0);
    bg.addColorStop(0, '#05403f'); bg.addColorStop(0.5, '#0b8f8a'); bg.addColorStop(1, '#05403f');
    x.fillStyle = bg; plate(); x.fill();
    x.shadowBlur = 0;
    x.save();
    plate(); x.clip();
    const sweep = left + ((phase * 75) % (tw + 80)) - 40;
    const gr = x.createLinearGradient(sweep - 24, 0, sweep + 24, 0);
    gr.addColorStop(0, 'rgba(240,255,255,0)'); gr.addColorStop(0.5, 'rgba(240,255,255,0.5)'); gr.addColorStop(1, 'rgba(240,255,255,0)');
    x.fillStyle = gr; x.fillRect(left, top, tw, hgt);
    x.restore();
    x.lineWidth = 2.5; x.strokeStyle = '#d8e6ea'; plate(); x.stroke();
    x.lineWidth = 1; x.strokeStyle = t.edge;
    x.beginPath(); x.roundRect ? x.roundRect(left + 3, top + 3, tw - 6, hgt - 6, 6) : x.rect(left + 3, top + 3, tw - 6, hgt - 6); x.stroke();
    drawShield(x, left + 17, top + hgt / 2, 10, '#d8e6ea', '#0fb8b0');
    // sparkles that twinkle at the plate's corners
    for (let i = 0; i < 4; i++) {
      const a = 0.5 + 0.5 * Math.sin(phase * 3 + i * 1.7);
      if (a < 0.25) continue;
      const sx = i % 2 ? left + tw - 4 : left + 4; const sy = i < 2 ? top + 2 : top + hgt - 2;
      x.globalAlpha = a; drawSparkle(x, sx + (i % 2 ? 3 : -3), sy, 4 + 2 * a, '#f2ffff');
    }
    x.globalAlpha = 1;
    x.font = 'bold 23px sans-serif'; x.fillStyle = '#f2ffff';
    x.shadowColor = '#000'; x.shadowBlur = 3;
    x.fillText(label, 128 + 12, top + 25);
    x.restore();
  } else if (t && t.plain) {
    // NEWBIE: just grey text, no plate border, no glow, no icon (plainer than ELITE on purpose)
    x.font = 'bold 22px sans-serif';
    x.fillStyle = t.color;
    x.fillText(t.name.toUpperCase(), 128, 35);
  } else if (t) {
    x.font = 'bold 24px sans-serif';
    const label = t.name.toUpperCase();
    const tw = x.measureText(label).width + (t.crown ? 44 : 20);
    const left = 128 - tw / 2;
    x.save();
    x.fillStyle = 'rgba(10,4,20,0.75)';
    x.strokeStyle = t.color;
    x.lineWidth = 2;
    x.beginPath();
    x.roundRect ? x.roundRect(left, 10, tw, 32, 8) : x.rect(left, 10, tw, 32);
    x.fill();
    x.stroke();
    if (t.crown) {
      // Mythic: glowing tag with a moving light sweep
      x.shadowColor = t.color;
      x.shadowBlur = 10 + 6 * Math.sin(phase * 3);
      const sweep = left + ((phase * 90) % (tw + 60)) - 30;
      const gr = x.createLinearGradient(sweep - 30, 0, sweep + 30, 0);
      gr.addColorStop(0, t.color); gr.addColorStop(0.5, '#ffe0e0'); gr.addColorStop(1, t.color);
      x.fillStyle = gr;
      drawCrown(x, left + 18, 36, 22, '#ffcc33');
      x.fillStyle = gr;
      x.fillText(label, 128 + 12, 35);
    } else if (t.aura) {
      // Legend: a soft purple glow that breathes slowly (no sweep, no crown: weaker than Mythic)
      x.shadowColor = t.color;
      x.shadowBlur = 5 + 2 * Math.sin(phase * 1.2);
      x.fillStyle = t.color;
      x.fillText(label, 128, 35);
    } else {
      x.fillStyle = t.color;
      x.fillText(label, 128, 35);
    }
    x.restore();
  }
}

function nameTag(text, titleId) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  drawTag(c, text, titleId);
  const tex = new THREE.CanvasTexture(c);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sprite.scale.set(2.6, 0.975, 1);
  sprite.renderOrder = 10;
  sprite.userData = { canvas: c, tex, text, title: titleId || null, phase: 0 };
  return sprite;
}

/** Redraw the Mythic shimmer every few frames. */
function animateTag(tag, dt) {
  const u = tag.userData;
  const t = findTitle(u.title);
  if (!t || !(t.crown || t.gm || t.aura || t.cogm)) return;
  u.phase += dt;
  u.acc = (u.acc || 0) + dt;
  if (u.acc < 0.08) return;
  u.acc = 0;
  drawTag(u.canvas, u.text, u.title, u.phase);
  u.tex.needsUpdate = true;
}

function retitle(tag, text, titleId) {
  const u = tag.userData;
  if (u.text === text && u.title === (titleId || null)) return;
  u.text = text;
  u.title = titleId || null;
  drawTag(u.canvas, text, u.title, u.phase);
  u.tex.needsUpdate = true;
}

const carGeo = new THREE.BoxGeometry(1, 1, 1);

/** Another player in the room. */
/** Pilih Server: the device's choice ('auto' or a channel id like '1-3'). */
export const SERVER_PICK_KEY = 'nh-server';
export function serverChoice() { try { return localStorage.getItem(SERVER_PICK_KEY) || 'auto'; } catch { return 'auto'; } }
export function setServerChoice(id) { try { localStorage.setItem(SERVER_PICK_KEY, id); } catch { /* private mode */ } }
/** Ping colour: hijau < 80 ms, kuning < 150 ms, merah otherwise. */
export const pingClass = (ms) => (ms == null ? '' : ms < 80 ? 'ping-good' : ms < 150 ? 'ping-mid' : 'ping-bad');

class Remote {
  constructor(scene, id, name, title) {
    this.scene = scene;
    this.id = id;
    this.name = name;
    this.title = title || null;
    this.body = new Human(scene, 'ped', 0, 0, () => ((id.charCodeAt(0) * 7 + id.charCodeAt(1) * 13) % 100) / 100);
    this.body.group.visible = false;
    this.tag = nameTag(name, this.title);
    scene.add(this.tag);
    this.car = new THREE.Mesh(carGeo, new THREE.MeshLambertMaterial({ color: '#ff6f61' }));
    this.car.visible = false;
    scene.add(this.car);
    this.buffer = [];
  }

  push(ts, s) {
    const shown = s.gt ? `[${s.gt}] ${s.n}` : s.n; // geng tag before the name
    if ((s.g || null) !== this.title || shown !== this.name) { this.title = s.g || null; this.name = shown; retitle(this.tag, this.name, this.title); }
    this.realName = s.n;
    if ((s.ap || null) !== (this.ap || null)) { this.ap = s.ap || null; const a = decodeAppearance(this.ap); if (a) this.body.setAppearance(a); }
    if ((s.k || null) !== (this.costume || null)) { this.costume = s.k || null; this.body.setCostume(findCostume(this.costume)); }
    this.skin = s.sk ? findSkin(s.sk) : null;
    this.gangTag = s.gt || null;
    this.buffer.push({ ts, ...s });
    if (this.buffer.length > 20) this.buffer.shift();
  }

  update(dt, renderTs) {
    const b = this.buffer;
    if (!b.length) return;
    let a = b[0];
    let c = b[b.length - 1];
    for (let i = 0; i < b.length - 1; i += 1) if (b[i].ts <= renderTs && b[i + 1].ts >= renderTs) { a = b[i]; c = b[i + 1]; break; }
    const f = c.ts === a.ts ? 1 : Math.max(0, Math.min(1, (renderTs - a.ts) / (c.ts - a.ts)));
    const x = a.x + (c.x - a.x) * f;
    const z = a.z + (c.z - a.z) * f;
    const y = a.y + (c.y - a.y) * f;
    const dh = Math.atan2(Math.sin(c.h - a.h), Math.cos(c.h - a.h));
    const h = a.h + dh * f;
    const inCar = !!c.v && VEHICLES[c.v];
    this.car.visible = !!inCar;
    this.body.group.visible = !inCar;
    if (!inCar && this.neon) this.neon.visible = false;
    if (inCar) {
      const m = VEHICLES[c.v];
      this.car.scale.set(m.wid ?? 2, m.hgt ?? 1.4, m.len ?? 4.4);
      this.car.position.set(x, (m.hgt ?? 1.4) / 2 + 0.2, z);
      this.car.rotation.y = h;
      const look = c.cl || null;
      this.car.material.color.set((look && look.p) || c.c || '#ff6f61');
      if (look && look.n) {
        if (!this.neon) { this.neon = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false })); this.neon.rotation.x = -Math.PI / 2; this.scene.add(this.neon); }
        this.neon.visible = true; this.neon.material.color.set(look.n);
        this.neon.scale.set((m.wid ?? 2) + 0.9, (m.len ?? 4.4) + 0.9, 1);
        this.neon.position.set(x, 0.06, z); this.neon.rotation.z = h;
      } else if (this.neon) this.neon.visible = false;
    } else {
      Object.assign(this.body, { x, y, z, heading: h, speed: c.sp, aiming: !!c.a });
      this.body.setArmed(c.w && c.w !== 'fists' && c.w !== 'knife', c.w, this.skin);
      this.body.animate(dt);
      this.body.sync();
    }
    this.px = x; this.pz = z; this.ph = h; this.seen = true; // minimap arrow
    this.tag.position.set(x, y + (inCar ? 3.35 : 2.75), z);
    animateTag(this.tag, dt);
  }

  remove() {
    this.body.remove();
    this.scene.remove(this.tag, this.car);
    if (this.neon) this.scene.remove(this.neon);
  }
}

export class Online {
  constructor(game) {
    this.game = game;
    this.base = serverBase();
    this.available = false;
    this.topupMode = 'off';
    this.loginMode = 'off';
    this.googleClientId = null;
    this.token = null;
    this.profile = null;
    this.ws = null;
    this.connected = false;
    this.remotes = new Map();
    this.lastSend = 0;
    this.clockOffset = 0;
    try { this.token = localStorage.getItem(TOKEN_KEY); } catch { /* private mode */ }
    this.demoAcct = new DemoAccount(game); // Akun Demo offline: local only, never synced
    this.ready = this.probe();
  }

  /** Logged in to a reachable server: the real account is used. Otherwise the shop uses the offline Akun Demo. */
  get live() { return !!(this.available && this.profile); }
  /** Who the Berlian shop talks to: the server account, or the local demo wallet (offline). */
  /** No online account on this run (offline / not logged in): the Akun Demo wallet is used. */
  get demoMode() { return !this.profile; }
  get shopAcct() { return this.demoMode ? this.demoAcct : this; }
  get berlian() { return this.profile ? this.profile.berlian : this.demoAcct.berlian; }

  async request(method, url, body) {
    const r = await fetch(this.base + url, {
      method,
      headers: { 'content-type': 'application/json', ...(this.token ? { authorization: `Bearer ${this.token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (j.profile) this.setProfile(j.profile);
    if (j.maintenance) this.maintenance = j.maintenance;
    if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { status: r.status, guest: !!j.guest, maintenance: j.maintenance || null });
    return j;
  }

  async probe() {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 8000);
      const r = await fetch(`${this.base}/api/health`, { signal: ctl.signal });
      clearTimeout(t);
      const j = await r.json();
      this.available = !!j.online;
      this.topupMode = j.topup;
      this.payments = Array.isArray(j.payments) ? j.payments : [];
      this.methods = Array.isArray(j.methods) ? j.methods.map((m) => m.id) : null;
      this.loginMode = j.login || 'guest';
      this.probed = true;
      this.googleClientId = j.googleClientId || null;
      this.emailMode = j.email === 'on' ? 'on' : 'off';
      this.maintenance = j.maintenance || { on: false, active: false };
    } catch {
      this.available = false;
      // server slow/asleep: try again a few times instead of staying on "server tidak ada"
      this.probeTries = (this.probeTries || 0) + 1;
      if (this.probeTries <= 6) setTimeout(() => { if (!this.available) this.ready = this.probe(); }, 4000);
    }
    if (this.available && this.token) {
      try { await this.request('GET', '/api/me'); } catch (e) {
        if (e.status === 401 && e.guest) { this.keepGuest(this.token); this.forget(); } else if (e.status === 401) this.forget();
      }
    }
    this.game.hud.berlian(this);
    // the title menu is drawn before the server answers; redraw it so the label isn't stuck on "server tidak ada"
    const title = document.getElementById('title');
    if (this.game.menu && title && !title.classList.contains('hidden')) this.game.menu.showTitle();
    return this.available;
  }

  forget() {
    this.token = null;
    this.profile = null;
    if (this.game && this.game.syncUnlimited) this.game.syncUnlimited(); // Co-GM logged out: back to the phone's own Koin
    try { localStorage.removeItem(TOKEN_KEY); } catch { /* */ }
  }

  keepGuest(t) { try { localStorage.setItem(GUEST_KEY, t); } catch { /* */ } }
  guestToken() { try { return localStorage.getItem(GUEST_KEY); } catch { return null; } }
  get loggedIn() { return !!(this.token && this.profile); }

  /** What an old guest account on this phone holds (shown as an offer to link it), or null. */
  async guestInfo() {
    const t = this.guestToken();
    if (!t) return null;
    try {
      const r = await fetch(`${this.base}/api/guest/info`, { headers: { authorization: `Bearer ${t}` } });
      if (!r.ok) { try { localStorage.removeItem(GUEST_KEY); } catch { /* */ } return null; }
      return (await r.json()).guest;
    } catch { return null; }
  }

  /** Load Google Identity Services only when the server asks for Google login (offline play needs no network). */
  loadGoogle() {
    if (window.google && window.google.accounts && window.google.accounts.id) return Promise.resolve(window.google);
    if (this.gsi) return this.gsi;
    this.gsi = new Promise((resolve, reject) => {
      const sc = document.createElement('script');
      sc.src = GSI_URL;
      sc.async = true;
      sc.onload = () => resolve(window.google);
      sc.onerror = () => { this.gsi = null; reject(new Error('Google tidak bisa dimuat, cek internet')); };
      document.head.appendChild(sc);
    });
    return this.gsi;
  }

  async loginGoogle(credential, linkGuest) {
    const guest = linkGuest ? this.guestToken() : null;
    const r = await fetch(`${this.base}/api/login/google`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(guest ? { authorization: `Bearer ${guest}` } : {}) },
      body: JSON.stringify({ credential, linkGuest: !!guest }),
    });
    const j = await r.json().catch(() => ({}));
    if (j.maintenance) this.maintenance = j.maintenance;
    if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { maintenance: j.maintenance || null });
    if (j.linked || guest) { try { localStorage.removeItem(GUEST_KEY); } catch { /* */ } }
    this.token = j.token;
    try { localStorage.setItem(TOKEN_KEY, j.token); } catch { /* */ }
    this.setProfile(j.profile);
    return j;
  }

  /** Use a login reply: keep the token on this phone and take the profile. */
  adopt(j) {
    this.token = j.token;
    try { localStorage.setItem(TOKEN_KEY, j.token); } catch { /* */ }
    this.setProfile(j.profile);
    return j;
  }

  // ---- Daftar dengan Email (OTP) ----
  async emailCall(url, body) {
    const r = await fetch(this.base + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (j.maintenance) this.maintenance = j.maintenance;
    if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { status: r.status, ...j, maintenance: j.maintenance || null });
    return j;
  }
  emailRegister(email, name, password) { return this.emailCall('/api/email/register', { email, name, password }); }
  emailResend(email) { return this.emailCall('/api/email/resend', { email }); }
  emailReset(email) { return this.emailCall('/api/email/reset', { email }); }
  async emailVerify(email, code, password) { return this.adopt(await this.emailCall('/api/email/verify', { email, code, ...(password ? { password } : {}) })); }
  async loginEmail(email, password) { return this.adopt(await this.emailCall('/api/login/email', { email, password })); }

  async logout() {
    this.disconnect();
    try { if (this.token) await this.request('POST', '/api/logout', {}); } catch { /* already gone */ }
    this.forget();
    try { if (window.google && window.google.accounts) window.google.accounts.id.disableAutoSelect(); } catch { /* */ }
    this.game.hud.berlian(this);
  }

  setProfile(p) {
    const wasGM = this.gm;
    const oldCostume = this.profile ? this.profile.costume : undefined;
    const oldLook = this.profile ? JSON.stringify(this.profile.look || null) : '';
    const oldSkins = this.profile ? JSON.stringify(this.profile.skinOn || {}) : '';
    this.profile = p;
    this.game.syncUnlimited();
    const pl = this.game.player;
    if (pl && p && p.look && JSON.stringify(p.look) !== oldLook) { pl.body.setAppearance(p.look); saveLocalAppearance(p.look); }
    if (pl && p && (p.costume || null) !== (oldCostume ?? null)) pl.body.setCostume(findCostume(p.costume));
    if (pl && p && JSON.stringify(p.skinOn || {}) !== oldSkins) { const w = pl.weapon; pl.body.setArmed(pl.body.armed, w, this.skinFor(w)); }
    // GM powers come only from the server's profile (gm:true), never from anything stored on the phone
    if (this.gm && !wasGM && this.game.player && this.game.mode !== 'title') this.game.applyOnlineProfile();
    this.game.hud.berlian(this);
    const title = document.getElementById('title');
    if (this.game.menu && title && !title.classList.contains('hidden')) this.game.menu.accountLine();
  }

  async login(name) {
    if (this.loginMode !== 'guest') throw new Error(this.loginMode === 'google' ? 'Masuk atau Daftar dulu' : 'Login belum diaktifkan');
    if (this.token && this.profile) {
      if (name && name !== this.profile.name) await this.request('POST', '/api/name', { name });
      return this.profile;
    }
    const j = await this.request('POST', '/api/guest', { name });
    this.token = j.token;
    try { localStorage.setItem(TOKEN_KEY, j.token); } catch { /* */ }
    return j.profile;
  }

  // ---- room ----
  connect() {
    if (!this.available || !this.token || this.ws) return;
    const url = this.base.replace(/^http/, 'ws') + '/ws';
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onopen = () => { ws.send(JSON.stringify({ t: 'hello', token: this.token, room: serverChoice(), ...(this.joinFriend ? { join: this.joinFriend } : {}) })); this.joinFriend = null; };
    clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => { if (this.ws === ws && ws.readyState === 1 && this.connected) ws.send(JSON.stringify({ t: 'ping', c: performance.now() })); }, 3000);
    ws.onmessage = (e) => this.onMessage(JSON.parse(e.data));
    ws.onclose = (ev) => {
      this.ws = null;
      this.pingMs = null; clearInterval(this.pingTimer);
      if ([4003, 4004, 4005, 4006, 4007, 4008, 4009].includes(ev.code)) this.wantOnline = false; // 4009: chosen server full // 4007 ban, 4008 kick: no auto reconnect
      if (ev.code === 4006) this.game.hud.big('SEDANG MAINTENANCE', 'Progresmu sudah disimpan. Main offline dulu ya, nanti online lagi.'); // not allowed: don't keep retrying
      const was = this.connected;
      this.connected = false;
      for (const r of this.remotes.values()) r.remove();
      this.remotes.clear();
      this.game.hud.online(this);
      if (was) this.game.hud.feed('Koneksi online putus, main sendiri dulu');
      if (this.wantOnline) setTimeout(() => this.connect(), 4000);
    };
  }

  disconnect() {
    this.wantOnline = false;
    if (this.ws) this.ws.close();
  }

  onMessage(m) {
    const g = this.game;
    if (m.t === 'welcome') {
      this.connected = true;
      this.myId = m.id;
      this.room = m.room;
      this.setProfile(m.profile);
      g.hud.online(this);
      g.hud.feed(tr(`Online on Server ${m.room}`, `Online di Server ${m.room}`));
      if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify({ t: 'ping', c: performance.now() }));
      this.areas = m.areas || [];
      this.loadOM().catch(() => {});
      if (m.near && g.mode === 'play') { g.placePlayer(m.near.x + 4, m.near.z + 4, 0); g.hud.feed('Kamu masuk ke room temanmu'); }
      this.loadSocial().catch(() => {});
    } else if (m.t === 'snap') {
      this.clockOffset = m.ts - Date.now();
      const seen = new Set();
      for (const s of m.p) {
        if (s.id === this.myId) continue;
        seen.add(s.id);
        let r = this.remotes.get(s.id);
        if (!r) { r = new Remote(g.scene, s.id, s.n, s.g); r.body.remoteId = s.id; this.remotes.set(s.id, r); }
        r.push(m.ts, s);
      }
      for (const [id, r] of this.remotes) if (!seen.has(id)) { r.remove(); this.remotes.delete(id); }
      g.hud.online(this);
    } else if (m.t === 'leave') {
      const r = this.remotes.get(m.id);
      if (r) { r.remove(); this.remotes.delete(m.id); }
    } else if (m.t === 'chat') {
      if (m.ch === 'geng') g.hud.chat(`[${m.tag}] ${m.from || ''}`, m.text, m.id === this.myId, 'geng', false);
      else g.hud.chat(m.from, m.text, m.id === this.myId, m.g, !!m.gm);
    } else if (m.t === 'sys') {
      g.hud.chat('', entranceText(m.text), false, m.g);
      if (m.ent) showEntrance(g, this, m);
    } else if (m.t === 'pong') {
      if (Number.isFinite(m.c)) { this.pingMs = Math.max(1, Math.round(performance.now() - m.c)); g.hud.ping(this.pingMs); }
    } else if (m.t === 'full') {
      g.hud.big(tr('SERVER FULL', 'SERVER PENUH'), m.error || '');
    } else if (m.t === 'wallet') {
      this.setProfile(m.profile);
      const up = m.titleUp && findTitle(m.titleUp);
      // rewards (events, GM gifts) carry a grant the game applies here: Koin, bullets, vest, weapons
      if (m.grant && g.mode !== 'title') g.applyGrant(m.grant);
      if (m.promo && g.mode !== 'title') g.applyOnlineProfile();
      if (up) { g.hud.titleUp(up, m.note); } else if (m.promo) { g.hud.big('PROMO TOP UP PERTAMA', m.note); } else if (m.grant) { g.hud.big('HADIAH', m.note); } else if (m.note) { g.hud.big('TOP UP BERHASIL', m.note); }
      g.menu.refreshOpenPanels();
    } else if (m.t === 'hunt') {
      this.hunt = m.hunt;
      if (g.eventWorld) g.eventWorld.setHunt(m.hunt);
      g.menu.refreshOpenPanels();
    } else if (m.t === 'announce') {
      g.hud.big('PENGUMUMAN GM', m.text);
      g.hud.chat(`GM ${m.from}`, m.text, false, 'gm', true);
    } else if (m.t === 'maint') {
      // maintenance: a warning countdown first, then the server saves everyone and disconnects
      this.maintenance = m.maintenance;
      if (m.kick) { g.saveGame(true); this.syncCash(); this.wantOnline = false; return; }
      const left = Math.max(0, Math.ceil((m.maintenance.startsAt - (m.now || Date.now())) / 1000));
      const key = left > 60 ? Math.ceil(left / 60) : left > 10 ? Math.ceil(left / 10) * 10 : left;
      if (key !== this.maintWarn) {
        this.maintWarn = key;
        const txt = left > 60 ? `${Math.ceil(left / 60)} menit` : `${left} detik`;
        g.hud.feed(`MAINTENANCE dalam ${txt}: ${m.maintenance.message || ''}`);
        if (left === 300 || left === 60 || left === 10 || this.maintFirst !== m.maintenance.startsAt) { this.maintFirst = m.maintenance.startsAt; g.hud.big('MAINTENANCE SEBENTAR LAGI', `Server update dalam ${txt}. Progresmu disimpan otomatis.`); }
      }
    } else if (m.t === 'hurt') {
      // another player hit us (the server already checked safe zones, caps, newbie protection)
      if (g.mode === 'play') { g.player.takeDamage(m.dmg); g.hud.feed(`Diserang ${m.from}`); }
    } else if (m.t === 'killed') {
      if (m.profile) this.setProfile(m.profile);
      if (m.lost) g.addMoney(-m.lost);
      g.hud.big('KAMU DIKALAHKAN', `oleh ${m.by}${m.lost ? `, ${m.lost.toLocaleString('id-ID')} Koin jatuh` : ''}`);
      if (g.player.body.alive) { g.player.body.health = 0; g.player.body.alive = false; g.onDeath(); }
    } else if (m.t === 'pvp') {
      const why = { safe: 'Zona aman: tidak bisa menyerang di sini', newbie: 'Pemain baru masih dilindungi', gm: 'GM tidak bisa diserang', maint: 'Maintenance: PvP mati', house: 'Dia di dalam rumah' }[m.blocked] || `Tidak bisa menyerang: ${m.blocked}`;
      if (Date.now() - (this.pvpNote || 0) > 3000) { this.pvpNote = Date.now(); g.hud.feed(why); }
    } else if (m.t === 'kicked') {
      this.wantOnline = false;
      g.hud.big(m.ban ? 'AKUN DIBLOKIR' : 'DIKELUARKAN GM', m.reason || '');
    } else if (m.t === 'reportres') {
      g.hud.feed(m.error ? `Lapor gagal: ${m.error}` : 'Laporan terkirim ke GM. Terima kasih!');
    } else if (m.t === 'social') {
      g.hud.feed(m.note);
      this.loadSocial().then(() => g.menu.refreshOpenPanels()).catch(() => {});
    } else if (m.t === 'om') {
      if (g.omRun) g.omRun.onServer(m.run);
    } else if (m.t === 'areas') {
      this.areas = m.areas || [];
      if (this.omState) this.loadOM().then(() => g.menu.refreshOpenPanels()).catch(() => {});
    } else if (m.t === 'gmres' && m.areasList) {
      this.gmAreas = m.areasList; g.menu.refreshOpenPanels();
    } else if (m.t === 'gmres' && m.staffLog) {
      this.staffLog = m.staffLog; g.menu.refreshOpenPanels();
    } else if (m.t === 'gmres' && m.reports) {
      this.modData = m; g.menu.refreshOpenPanels();
    } else if (m.t === 'gmres') {
      g.hud.feed(m.error ? `GM: ${m.error}` : `GM: perintah "${m.op}" berhasil${m.count ? ` (${m.count} pemain)` : ''}`);
    }
  }

  get title() { return this.profile ? this.profile.title || null : null; }
  get gm() { return !!(this.profile && this.profile.gm === true); }
  /** Co-GM number (1..6) from the server's profile, 0 for everyone else. Moderation only. */
  /** GM / Co-GM: the server doesn't charge them in the shop. */
  get shopFree() { return this.gm || !!(this.profile && this.profile.shopFree); }
  /** Co-GM: Koin and Berlian always full, for their own shopping only (the server never stores or moves it). */
  get unlimited() { return !!(this.profile && this.profile.unlimited); }
  get coGm() { return this.profile && !this.profile.gm ? Number(this.profile.coGm) || 0 : 0; }

  /** Our own name tag + gelar, shown above our head while we're in an online room. */
  updateSelfTag(dt) {
    const g = this.game;
    const show = this.connected && this.profile && g.mode !== 'title' && g.player;
    if (!show) { if (this.selfTag) this.selfTag.visible = false; return; }
    if (!this.selfTag) { this.selfTag = nameTag(this.profile.name, this.title); this.selfTag.scale.multiplyScalar(0.75); g.scene.add(this.selfTag); }
    retitle(this.selfTag, this.profile.name, this.title);
    const p = g.player;
    const v = p.vehicle;
    this.selfTag.visible = true;
    this.selfTag.position.set(p.x, (v ? 0 : p.body.y) + (v ? 3.35 : 2.75), p.z);
    animateTag(this.selfTag, dt);
  }

  /** The skin worn on this weapon (catalog WEAPON_SKINS entry) or null. */
  skinFor(weapon) {
    if (!this.profile) return this.demoAcct.skinFor(weapon);
    const id = this.profile.skinOn ? this.profile.skinOn[weapon] : null; return id ? findSkin(id) : null;
  }

  // ---- events (the server decides everything; the phone only asks)
  wsSend(msg) { if (this.ws && this.connected) this.ws.send(JSON.stringify(msg)); }
  huntChest(id) { this.wsSend({ t: 'hunt', op: 'chest', id }); }
  huntHit(dmg) { this.wsSend({ t: 'hunt', op: 'hit', dmg: Math.round(dmg) }); }
  gmCmd(op, extra = {}) { this.wsSend({ t: 'gm', op, ...extra }); }
  async events() { const j = await this.request('GET', '/api/events'); this.eventState = j.events; if (this.game.eventWorld) this.game.eventWorld.setSeason(j.events.season); return j.events; }
  async claimLogin() { const j = await this.request('POST', '/api/events/login', {}); this.afterClaim(j); return j; }
  async claimSeason(id) { const j = await this.request('POST', '/api/events/season', { id }); this.afterClaim(j); return j; }
  afterClaim(j) {
    if (j.events) this.eventState = j.events;
    if (j.grant && this.game.mode !== 'title') this.game.applyGrant(j.grant);
    if (j.note) this.game.hud.big('HADIAH EVENT', j.note);
  }
  async setMaintenance(on, minutes = 5, message = '') { const j = await this.request('POST', '/api/maintenance', { on, minutes, message, durationMin: 30 }); this.maintenance = j.maintenance; return j; }
  async buyCostume(id) { return this.request('POST', '/api/costume/buy', { id }); }
  async saveAppearance(look) { return this.request('POST', '/api/appearance', { look }); }
  async wearCostume(id) { return this.request('POST', '/api/costume/wear', { id }); }
  async buySkin(id) { return this.request('POST', '/api/skin/buy', { id, currency: 'berlian' }); }
  async wearSkin(weapon, id) { return this.request('POST', '/api/skin/wear', { weapon, id }); }

  sendChat(text) {
    if (!this.ws || !this.connected || !text.trim()) return;
    // "/g pesan" goes to the geng only
    const gm = /^\/g\s+(.+)/i.exec(text.trim());
    this.ws.send(JSON.stringify(gm ? { t: 'chat', ch: 'geng', text: gm[1] } : { t: 'chat', text }));
  }

  // ---- phase 2: PvP, social, garage, missions, boards, moderation
  /** Other players' bodies the player's weapons can hit (on foot, online only). */
  pvpTargets() { return this.connected ? [...this.remotes.values()].map((r) => r.body).filter((b) => b.group.visible) : []; }
  pvpHit(id, weapon, dmg) {
    const now = Date.now();
    this.lastHit = this.lastHit || {};
    if (now - (this.lastHit[id] || 0) < 60) return; // per target (a blast can hit several); the server caps fire rate too
    this.lastHit[id] = now;
    this.wsSend({ t: 'hit', id, w: weapon, dmg: Math.round(dmg) });
  }
  report(id, reason, note = '') { this.wsSend({ t: 'report', id, reason, note }); }
  get friendIds() { return new Set((this.socialState ? this.socialState.friends : []).map((f) => f.id)); }
  get war() { return this.socialState ? this.socialState.war : null; }
  async loadSocial() { const j = await this.request('GET', '/api/social'); this.socialState = j; return j; }
  async socialOp(path, body = {}) {
    const j = await this.request('POST', `/api/${path}`, { ...body, cash: Math.floor(this.game.money) });
    if (j.social) this.socialState = j.social;
    if (j.profile && Number.isFinite(j.profile.cash)) this.game.money = j.profile.cash;
    return j;
  }
  joinRoomOf(friendId) { this.joinFriend = friendId; this.wantOnline = true; if (this.ws) this.ws.close(); else this.connect(); }
  async loadOM() { const j = await this.request('GET', '/api/om'); this.omState = j.om; this.areas = j.areas || []; return j.om; }
  async daily() { const j = await this.request('GET', '/api/daily'); this.dailyState = j.daily; return j.daily; }
  async claimDaily(id) { const j = await this.request('POST', '/api/daily/claim', { id, cash: Math.floor(this.game.money) }); this.dailyState = j.daily; if (j.grant && j.grant.cash) this.game.addMoney(j.grant.cash); return j; }
  async boards() { const j = await this.request('GET', '/api/leaderboard'); this.boardState = j; return j; }
  async buyMod(id) { const j = await this.request('POST', '/api/garage/buy', { id, cash: Math.floor(this.game.money) }); if (j.profile && Number.isFinite(j.profile.cash)) this.game.money = j.profile.cash; return j; }
  async setMods(car, set) { return this.request('POST', '/api/garage/set', { car, set }); }
  /** Own car's look from the profile's garage mods: { p, r, n, e } or null. */
  carLookFor(model) {
    const m = this.profile && this.profile.carMods ? this.profile.carMods[model] : null;
    if (!m) return null;
    const col = (id) => (id && findMod(id) ? findMod(id).color : null);
    return { p: col(m.paint), r: col(m.rims), n: col(m.neon), e: m.engine && findMod(m.engine) ? findMod(m.engine).level : 0 };
  }
  modCmd(op, extra = {}) { this.wsSend({ t: 'gm', op, ...extra }); }

  update(dt) {
    const g = this.game;
    const now = Date.now();
    const renderTs = now + this.clockOffset - DELAY_MS;
    for (const r of this.remotes.values()) r.update(dt, renderTs);
    this.updateSelfTag(dt);
    // event state (season decor, login, hunt schedule) every 60 s while logged in
    if (this.available && this.token && this.profile && now - (this.lastEvents || 0) > 60_000) { this.lastEvents = now; this.events().catch(() => {}); }
    if (!this.connected || g.mode === 'title' || now - this.lastSend < SEND_MS) return;
    this.lastSend = now;
    const p = g.player;
    const v = p.vehicle;
    this.ws.send(JSON.stringify({
      t: 's', x: +p.x.toFixed(2), z: +p.z.toFixed(2), y: +(v ? 0 : p.body.y).toFixed(2),
      h: +(v ? v.heading : p.body.heading).toFixed(3), sp: +(v ? Math.abs(v.speed) : p.body.speed || 0).toFixed(2),
      v: v ? v.modelId : null, c: v ? v.color : null, w: p.weapon, a: p.body.aiming ? 1 : 0,
      in: !v && g.places && g.places.houses.some((hh) => g.houses.has(hh.id) && Math.hypot(hh.x - p.x, hh.z - p.z) < 3) ? 1 : 0, // at your own house = inside (safe zone) hp: Math.round(p.body.health),
    }));
  }

  // ---- wallet ----
  async syncCash() {
    if (!this.available || !this.token) return;
    try { await this.request('POST', '/api/sync', { cash: Math.floor(this.game.money) }); } catch { /* offline for a moment */ }
  }

  async buy(itemId, currency) {
    return this.request('POST', '/api/buy', { itemId, currency, cash: Math.floor(this.game.money) });
  }

  async topup(packageId, method) {
    return this.request('POST', '/api/topup', { packageId, method });
  }

  async demoConfirm(orderId) {
    return this.request('POST', '/api/topup/demo-confirm', { orderId });
  }

  async orderStatus(orderId) {
    return this.request('GET', `/api/topup/${orderId}`);
  }
}
