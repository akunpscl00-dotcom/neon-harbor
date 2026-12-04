// Online EVENTS in the 3D world (the server decides everything, this only draws and reports):
//  - Event Berburu: glowing treasure chests + "Bos Pelabuhan" on the map; walk into a chest to open it,
//    shoot / punch the boss (its health lives on the server, the first to finish it wins)
//  - Natal & Tahun Baru: string lights, a big neon tree in Lumen Park, snow, fireworks on New Year's Eve
import * as THREE from 'three';
import { Human } from './human.js';
import { findCostume } from './costumes.js';
import { CITY, PARKS, blockCenter, roadCenter } from './config.js';
import { play } from './audio.js';

const chestGeo = new THREE.BoxGeometry(1.1, 0.7, 0.8);
const lidGeo = new THREE.BoxGeometry(1.16, 0.22, 0.86);
const beamGeo = new THREE.CylinderGeometry(0.18, 0.18, 30, 8, 1, true);
const bulbGeo = new THREE.SphereGeometry(0.22, 6, 5);
const basic = (color, extra = {}) => new THREE.MeshBasicMaterial({ color, ...extra });
const BULB_COLORS = ['#ff3355', '#3fe07a', '#ffd23f', '#4aa8ff', '#ff6bd6'];

/** Small canvas sprite: the boss's name + health bar. */
function bossBar() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const tex = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(4, 1, 1);
  s.renderOrder = 11;
  s.userData = { c, tex, last: '' };
  return s;
}
function drawBar(s, name, hp, max) {
  const key = `${name}${hp}`;
  if (s.userData.last === key) return;
  s.userData.last = key;
  const x = s.userData.c.getContext('2d');
  x.clearRect(0, 0, 256, 64);
  x.textAlign = 'center';
  x.font = 'bold 22px sans-serif';
  x.fillStyle = '#ffcc33';
  x.shadowColor = '#000'; x.shadowBlur = 4;
  x.fillText(name.toUpperCase(), 128, 24);
  x.shadowBlur = 0;
  x.fillStyle = '#000a'; x.fillRect(18, 34, 220, 18);
  x.fillStyle = '#ff3b3b'; x.fillRect(20, 36, 216 * Math.max(0, hp / max), 14);
  x.strokeStyle = '#ffcc33'; x.lineWidth = 2; x.strokeRect(18, 34, 220, 18);
  s.userData.tex.needsUpdate = true;
}

export class EventWorld {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.hunt = null;
    this.chests = new Map(); // id -> group
    this.boss = null;
    this.bar = null;
    this.lastChestTry = new Map();
    this.decorOn = false;
    this.fireworksOn = false;
    this.decor = null;
    this.snow = null;
    this.rockets = [];
    this.nextRocket = 0;
    this.t = 0;
  }

  // ---------------------------------------------------------------- hunt
  setHunt(h) {
    this.hunt = h;
    const keep = new Set();
    for (const c of h ? h.chests : []) {
      keep.add(c.id);
      let g = this.chests.get(c.id);
      if (!g) {
        g = new THREE.Group();
        const box = new THREE.Mesh(chestGeo, new THREE.MeshLambertMaterial({ color: '#8a5a1e', emissive: '#3a2000' }));
        box.position.y = 0.35;
        const lid = new THREE.Mesh(lidGeo, basic('#ffcc33'));
        lid.position.y = 0.8;
        const band = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.74, 0.84), basic('#ffe27a'));
        band.position.y = 0.37;
        const beam = new THREE.Mesh(beamGeo, basic('#ffd23f', { transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }));
        beam.position.y = 15;
        g.add(box, lid, band, beam);
        g.position.set(c.x, 0, c.z);
        g.userData = { lid };
        this.scene.add(g);
        this.chests.set(c.id, g);
      }
      g.visible = !c.takenBy;
    }
    for (const [id, g] of this.chests) if (!keep.has(id)) { this.scene.remove(g); this.chests.delete(id); }
    const b = h && h.boss && !h.boss.killedBy ? h.boss : null;
    if (b && !this.boss) {
      const boss = new Human(this.scene, 'thug', b.x, b.z, () => 0.3);
      boss.setCostume({ id: 'boss', look: { shirt: '#2a0606', pants: '#120202', jacket: '#4a0c0c', glow: '#ff3b3b', visor: '#ff2b2b', horns: '#ffcc33', belt: '#ffcc33', cape: '#6b0000' } });
      boss.group.scale.setScalar(1.8);
      boss.isBoss = true;
      boss.setArmed(true, 'ak47');
      // its health lives on the server: a hit is only reported, never applied here
      boss.damage = (amount) => { this.game.online.huntHit(amount); this.game.effects.sparks(boss.x, 2.4, boss.z, 4); return false; };
      // bigger body than a normal person
      boss.rayHit = (o, d) => {
        if (!boss.alive) return -1;
        const cx = boss.x - o.x; const cy = 2.0 - o.y; const cz = boss.z - o.z;
        const t = cx * d.x + cy * d.y + cz * d.z;
        if (t < 0) return -1;
        const px = cx - d.x * t; const py = (cy - d.y * t) / 2.2; const pz = cz - d.z * t;
        return px * px + py * py + pz * pz < 0.75 ? t : -1;
      };
      this.boss = boss;
      this.bar = bossBar();
      this.scene.add(this.bar);
    }
    if (!b && this.boss) {
      this.game.effects.explosion(this.boss.x, 1, this.boss.z);
      this.boss.remove();
      this.scene.remove(this.bar);
      this.boss = null;
      this.bar = null;
    }
    if (b && this.boss) {
      this.boss.x = b.x; this.boss.z = b.z;
      drawBar(this.bar, b.name, b.hp, b.max);
    }
  }

  /** Extra people the player's guns can hit (the boss). */
  targets() { return this.boss ? [this.boss] : []; }

  /** Minimap blips: [x, z, colour, size, shape, label, clampToRim]. */
  blips() {
    const out = [];
    if (!this.hunt) return out;
    for (const c of this.hunt.chests) if (!c.takenBy) out.push([c.x, c.z, '#ffd23f', 6, 'square', '', true]);
    if (this.boss) out.push([this.boss.x, this.boss.z, '#ff3b3b', 9, 'dot', '', true]);
    return out;
  }

  // ---------------------------------------------------------------- season
  setSeason(s) {
    const decor = !!(s && s.decor);
    const fw = !!(s && s.fireworks);
    if (decor !== this.decorOn) { this.decorOn = decor; if (decor) this.buildDecor(); else this.clearDecor(); }
    this.fireworksOn = fw;
  }

  buildDecor() {
    const g = new THREE.Group();
    // string lights along a few avenues: bulbs on both sidewalks, alternating colours
    const bulbs = {};
    for (const c of BULB_COLORS) bulbs[c] = [];
    const lines = [2, 4, 6];
    for (const i of lines) {
      for (let k = 0; k < 220; k += 1) {
        const t = -CITY.half + 10 + k * ((CITY.size - 20) / 220);
        const col = BULB_COLORS[k % BULB_COLORS.length];
        const y = 5.2 + Math.sin(k * 0.9) * 0.5;
        for (const side of [-1, 1]) {
          bulbs[col].push([roadCenter(i) + side * (CITY.road / 2 + 0.8), y, t]);
          bulbs[col].push([t, y, roadCenter(i) + side * (CITY.road / 2 + 0.8)]);
        }
      }
    }
    const m4 = new THREE.Matrix4();
    for (const [col, list] of Object.entries(bulbs)) {
      const inst = new THREE.InstancedMesh(bulbGeo, basic(col), list.length);
      list.forEach(([x, y, z], i) => { m4.makeTranslation(x, y, z); inst.setMatrixAt(i, m4); });
      g.add(inst);
    }
    // a big neon tree in Lumen Park
    const [bx, bz] = PARKS[0];
    const tx = blockCenter(bx); const tz = blockCenter(bz);
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1, 3, 8), new THREE.MeshLambertMaterial({ color: '#5a3a1a' }));
    trunk.position.y = 1.5;
    tree.add(trunk);
    for (let i = 0; i < 4; i += 1) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(7 - i * 1.5, 6, 10), new THREE.MeshLambertMaterial({ color: '#0f6b3a', emissive: '#063018' }));
      cone.position.y = 5 + i * 3.6;
      tree.add(cone);
      for (let k = 0; k < 14; k += 1) {
        const a = (k / 14) * Math.PI * 2 + i;
        const r = (7 - i * 1.5) * 0.78;
        const bulb = new THREE.Mesh(bulbGeo, basic(BULB_COLORS[(k + i) % BULB_COLORS.length]));
        bulb.scale.setScalar(1.6);
        bulb.position.set(Math.cos(a) * r, 3.4 + i * 3.6, Math.sin(a) * r);
        tree.add(bulb);
      }
    }
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(1.4), basic('#ffd23f'));
    star.position.y = 20.5;
    star.userData.spin = true;
    tree.add(star);
    tree.position.set(tx, 0, tz);
    g.add(tree);
    this.star = star;
    this.tree = tree;
    this.scene.add(g);
    this.decor = g;
    // snow: a box of flakes that follows the camera
    const n = 1500;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i += 1) { pos[i * 3] = (Math.random() - 0.5) * 120; pos[i * 3 + 1] = Math.random() * 60; pos[i * 3 + 2] = (Math.random() - 0.5) * 120; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.snow = new THREE.Points(geo, new THREE.PointsMaterial({ color: '#ffffff', size: 0.35, transparent: true, opacity: 0.85, depthWrite: false }));
    this.snow.frustumCulled = false;
    this.scene.add(this.snow);
  }

  clearDecor() {
    if (this.decor) this.scene.remove(this.decor);
    if (this.snow) this.scene.remove(this.snow);
    this.decor = null; this.snow = null; this.star = null;
  }

  rocket() {
    const cam = this.game.camera.position;
    const x = cam.x + (Math.random() - 0.5) * 220;
    const z = cam.z + (Math.random() - 0.5) * 220;
    const col = new THREE.Color(BULB_COLORS[Math.floor(Math.random() * BULB_COLORS.length)]);
    const n = 70;
    const pos = new Float32Array(n * 3);
    const vel = [];
    for (let i = 0; i < n; i += 1) {
      const a = Math.random() * Math.PI * 2; const b = Math.acos(2 * Math.random() - 1); const s = 14 + Math.random() * 6;
      vel.push([Math.sin(b) * Math.cos(a) * s, Math.cos(b) * s, Math.sin(b) * Math.sin(a) * s]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: col, size: 1.4, transparent: true, depthWrite: false }));
    pts.position.set(x, 70 + Math.random() * 40, z);
    pts.frustumCulled = false;
    this.scene.add(pts);
    this.rockets.push({ pts, vel, life: 0 });
    play('shotgun', 120);
  }

  // ---------------------------------------------------------------- frame
  update(dt) {
    this.t += dt;
    const g = this.game;
    const p = g.player;
    for (const [id, c] of this.chests) {
      if (!c.visible) continue;
      c.rotation.y += dt * 0.8;
      c.userData.lid.position.y = 0.8 + Math.sin(this.t * 3) * 0.05;
      if (g.mode === 'play' && !p.vehicle && Math.hypot(p.x - c.position.x, p.z - c.position.z) < 2.6) {
        const last = this.lastChestTry.get(id) || 0;
        if (this.t - last > 1.5) { this.lastChestTry.set(id, this.t); g.online.huntChest(id); }
      }
    }
    if (this.boss) {
      const b = this.boss;
      b.heading = Math.atan2(p.x - b.x, p.z - b.z);
      b.aiming = Math.hypot(p.x - b.x, p.z - b.z) < 40;
      b.speed = 0;
      b.animate(dt);
      b.sync();
      this.bar.position.set(b.x, 5.6, b.z);
    }
    if (this.star) this.star.rotation.y += dt;
    if (this.snow) {
      const cam = g.camera.position;
      this.snow.position.set(cam.x, 0, cam.z);
      const a = this.snow.geometry.attributes.position;
      for (let i = 0; i < a.count; i += 1) {
        let y = a.getY(i) - dt * 4;
        if (y < 0) y += 60;
        a.setY(i, y);
        a.setX(i, a.getX(i) + Math.sin(this.t + i) * dt * 0.4);
      }
      a.needsUpdate = true;
    }
    if (this.fireworksOn && g.sky && g.sky.night !== false) {
      this.nextRocket -= dt;
      if (this.nextRocket <= 0) { this.nextRocket = 0.6 + Math.random() * 1.2; this.rocket(); }
    }
    for (const r of [...this.rockets]) {
      r.life += dt;
      const a = r.pts.geometry.attributes.position;
      for (let i = 0; i < a.count; i += 1) {
        const v = r.vel[i];
        v[1] -= 9 * dt;
        a.setXYZ(i, a.getX(i) + v[0] * dt, a.getY(i) + v[1] * dt, a.getZ(i) + v[2] * dt);
      }
      a.needsUpdate = true;
      r.pts.material.opacity = Math.max(0, 1 - r.life / 2.2);
      if (r.life > 2.2) { this.scene.remove(r.pts); r.pts.geometry.dispose(); this.rockets.splice(this.rockets.indexOf(r), 1); }
    }
  }
}

export { findCostume };
