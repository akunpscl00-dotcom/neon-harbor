// Online mode: guest account, wallet (cash + Berlian), shop purchases and top up through the server,
// and a WebSocket room where other players appear as people (or cars) with name tags, plus chat.
// When no server answers (e.g. the GitHub Pages copy), the game simply stays single-player.
import * as THREE from 'three';
import { Human } from './human.js';
import { VEHICLES } from './config.js';

const TOKEN_KEY = 'neon-harbor.online.token';
const SERVER_KEY = 'neon-harbor.online.server';
const SEND_MS = 100; // 10 updates a second
const DELAY_MS = 120; // remote players are drawn slightly in the past so motion stays smooth

function serverBase() {
  const q = new URLSearchParams(location.search).get('server');
  if (q) { try { localStorage.setItem(SERVER_KEY, q); } catch { /* */ } return q.replace(/\/$/, ''); }
  try { const s = localStorage.getItem(SERVER_KEY); if (s) return s; } catch { /* */ }
  return location.origin;
}

function nameTag(text) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const x = c.getContext('2d');
  x.font = 'bold 30px sans-serif';
  x.textAlign = 'center';
  x.fillStyle = 'rgba(10,4,20,0.65)';
  const w = Math.min(250, x.measureText(text).width + 24);
  x.fillRect(128 - w / 2, 10, w, 44);
  x.fillStyle = '#7ff7e8';
  x.fillText(text, 128, 43);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
  sprite.scale.set(2.6, 0.65, 1);
  sprite.renderOrder = 10;
  return sprite;
}

const carGeo = new THREE.BoxGeometry(1, 1, 1);

/** Another player in the room. */
class Remote {
  constructor(scene, id, name) {
    this.scene = scene;
    this.id = id;
    this.name = name;
    this.body = new Human(scene, 'ped', 0, 0, () => ((id.charCodeAt(0) * 7 + id.charCodeAt(1) * 13) % 100) / 100);
    this.body.group.visible = false;
    this.tag = nameTag(name);
    scene.add(this.tag);
    this.car = new THREE.Mesh(carGeo, new THREE.MeshLambertMaterial({ color: '#ff6f61' }));
    this.car.visible = false;
    scene.add(this.car);
    this.buffer = [];
  }

  push(ts, s) {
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
    if (inCar) {
      const m = VEHICLES[c.v];
      this.car.scale.set(m.wid ?? 2, m.hgt ?? 1.4, m.len ?? 4.4);
      this.car.position.set(x, (m.hgt ?? 1.4) / 2 + 0.2, z);
      this.car.rotation.y = h;
      if (c.c) this.car.material.color.set(c.c);
    } else {
      Object.assign(this.body, { x, y, z, heading: h, speed: c.sp, aiming: !!c.a });
      this.body.setArmed(c.w && c.w !== 'fists');
      this.body.animate(dt);
      this.body.sync();
    }
    this.tag.position.set(x, y + (inCar ? 3.2 : 2.6), z);
  }

  remove() {
    this.body.remove();
    this.scene.remove(this.tag, this.car);
  }
}

export class Online {
  constructor(game) {
    this.game = game;
    this.base = serverBase();
    this.available = false;
    this.topupMode = 'off';
    this.token = null;
    this.profile = null;
    this.ws = null;
    this.connected = false;
    this.remotes = new Map();
    this.lastSend = 0;
    this.clockOffset = 0;
    try { this.token = localStorage.getItem(TOKEN_KEY); } catch { /* private mode */ }
    this.ready = this.probe();
  }

  get berlian() { return this.profile ? this.profile.berlian : 0; }

  async request(method, url, body) {
    const r = await fetch(this.base + url, {
      method,
      headers: { 'content-type': 'application/json', ...(this.token ? { authorization: `Bearer ${this.token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (j.profile) this.setProfile(j.profile);
    if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { status: r.status });
    return j;
  }

  async probe() {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 3000);
      const r = await fetch(`${this.base}/api/health`, { signal: ctl.signal });
      clearTimeout(t);
      const j = await r.json();
      this.available = !!j.online;
      this.topupMode = j.topup;
    } catch {
      this.available = false;
    }
    if (this.available && this.token) {
      try { await this.request('GET', '/api/me'); } catch (e) { if (e.status === 401) this.forget(); }
    }
    this.game.hud.berlian(this);
    return this.available;
  }

  forget() {
    this.token = null;
    this.profile = null;
    try { localStorage.removeItem(TOKEN_KEY); } catch { /* */ }
  }

  setProfile(p) {
    this.profile = p;
    this.game.hud.berlian(this);
  }

  async login(name) {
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
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', token: this.token }));
    ws.onmessage = (e) => this.onMessage(JSON.parse(e.data));
    ws.onclose = () => {
      this.ws = null;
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
      g.hud.feed(`Online di room ${m.room}`);
    } else if (m.t === 'snap') {
      this.clockOffset = m.ts - Date.now();
      const seen = new Set();
      for (const s of m.p) {
        if (s.id === this.myId) continue;
        seen.add(s.id);
        let r = this.remotes.get(s.id);
        if (!r) { r = new Remote(g.scene, s.id, s.n); this.remotes.set(s.id, r); }
        r.push(m.ts, s);
      }
      for (const [id, r] of this.remotes) if (!seen.has(id)) { r.remove(); this.remotes.delete(id); }
      g.hud.online(this);
    } else if (m.t === 'leave') {
      const r = this.remotes.get(m.id);
      if (r) { r.remove(); this.remotes.delete(m.id); }
    } else if (m.t === 'chat') {
      g.hud.chat(m.from, m.text, m.id === this.myId);
    } else if (m.t === 'sys') {
      g.hud.chat('', m.text);
    } else if (m.t === 'wallet') {
      this.setProfile(m.profile);
      if (m.note) { g.hud.big('TOP UP BERHASIL', m.note); }
      g.menu.refreshOpenPanels();
    }
  }

  sendChat(text) {
    if (this.ws && this.connected && text.trim()) this.ws.send(JSON.stringify({ t: 'chat', text }));
  }

  update(dt) {
    const g = this.game;
    const now = Date.now();
    const renderTs = now + this.clockOffset - DELAY_MS;
    for (const r of this.remotes.values()) r.update(dt, renderTs);
    if (!this.connected || g.mode === 'title' || now - this.lastSend < SEND_MS) return;
    this.lastSend = now;
    const p = g.player;
    const v = p.vehicle;
    this.ws.send(JSON.stringify({
      t: 's', x: +p.x.toFixed(2), z: +p.z.toFixed(2), y: +(v ? 0 : p.body.y).toFixed(2),
      h: +(v ? v.heading : p.body.heading).toFixed(3), sp: +(v ? Math.abs(v.speed) : p.body.speed || 0).toFixed(2),
      v: v ? v.modelId : null, c: v ? v.color : null, w: p.weapon, a: p.body.aiming ? 1 : 0,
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

  async topup(packageId) {
    return this.request('POST', '/api/topup', { packageId });
  }

  async demoConfirm(orderId) {
    return this.request('POST', '/api/topup/demo-confirm', { orderId });
  }

  async orderStatus(orderId) {
    return this.request('GET', `/api/topup/${orderId}`);
  }
}
