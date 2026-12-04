// Low-poly people: the player, pedestrians, police officers and gang members share this body.
import * as THREE from 'three';
import { WEAPONS } from './config.js';
import { lookOf } from './appearance.js';

const geo = {
  torso: new THREE.BoxGeometry(0.56, 0.66, 0.3),
  head: new THREE.BoxGeometry(0.3, 0.32, 0.3),
  hair: new THREE.BoxGeometry(0.32, 0.1, 0.32),
  cap: new THREE.BoxGeometry(0.34, 0.1, 0.42),
  leg: new THREE.BoxGeometry(0.22, 0.9, 0.24),
  arm: new THREE.BoxGeometry(0.17, 0.66, 0.18),
  gun: new THREE.BoxGeometry(0.08, 0.12, 0.42),
};
geo.leg.translate(0, -0.45, 0);
geo.arm.translate(0, -0.3, 0);
geo.gun.translate(0, -0.6, 0.16);

// costume parts (see costumes.js)
const cgeo = {
  helmet: new THREE.BoxGeometry(0.36, 0.38, 0.36),
  visor: new THREE.BoxGeometry(0.32, 0.07, 0.04),
  mask: new THREE.BoxGeometry(0.32, 0.13, 0.04),
  beard: new THREE.BoxGeometry(0.3, 0.16, 0.08),
  jacket: new THREE.BoxGeometry(0.62, 0.62, 0.34),
  stripe: new THREE.BoxGeometry(0.035, 0.5, 0.035),
  belt: new THREE.BoxGeometry(0.6, 0.07, 0.34),
  cape: new THREE.BoxGeometry(0.56, 0.95, 0.04),
  horn: new THREE.ConeGeometry(0.045, 0.16, 5),
  crownBand: new THREE.BoxGeometry(0.34, 0.06, 0.34),
  crownTip: new THREE.ConeGeometry(0.035, 0.09, 4),
  scarf: new THREE.BoxGeometry(0.36, 0.08, 0.34),
  backpack: new THREE.BoxGeometry(0.4, 0.46, 0.16),
  halo: new THREE.TorusGeometry(0.2, 0.025, 6, 18),
};
cgeo.cape.translate(0, -0.47, 0);

// Pilih Karakter outfit parts (see appearance.js)
const ogeo = {
  sleeve: new THREE.BoxGeometry(0.19, 0.27, 0.2),
  shorts: new THREE.BoxGeometry(0.235, 0.42, 0.255),
  shoe: new THREE.BoxGeometry(0.23, 0.1, 0.3),
  hood: new THREE.BoxGeometry(0.4, 0.2, 0.16),
  pocket: new THREE.BoxGeometry(0.34, 0.14, 0.02),
  string: new THREE.BoxGeometry(0.02, 0.16, 0.02),
  collar: new THREE.BoxGeometry(0.36, 0.06, 0.32),
  buttons: new THREE.BoxGeometry(0.03, 0.6, 0.02),
  strap: new THREE.BoxGeometry(0.08, 0.06, 0.31),
  neckline: new THREE.BoxGeometry(0.28, 0.12, 0.02),
  hairBack: new THREE.BoxGeometry(0.31, 0.36, 0.07),
  hairSide: new THREE.BoxGeometry(0.04, 0.26, 0.24),
};
ogeo.sleeve.translate(0, -0.12, 0);
ogeo.shorts.translate(0, -0.2, 0);
function shade(hex, f) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return `#${c.getHexString()}`;
}
const glowMats = new Map();
function glow(color) {
  if (!glowMats.has(color)) glowMats.set(color, new THREE.MeshBasicMaterial({ color }));
  return glowMats.get(color);
}

const mats = new Map();
function mat(color) {
  if (!mats.has(color)) mats.set(color, new THREE.MeshLambertMaterial({ color }));
  return mats.get(color);
}

const SKIN = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];
const SHIRTS = ['#ff6f61', '#ffd166', '#06d6a0', '#118ab2', '#ffffff', '#f4a6c1', '#9b5de5', '#f15bb5', '#fee440', '#00bbf9'];
const PANTS = ['#2b2d42', '#3d5a80', '#e9d8a6', '#6c757d', '#9c6644', '#264653'];
const HAIR = ['#2b2118', '#5a3825', '#d4a373', '#111111', '#a44a3f'];

export const LOOKS = {
  player: { shirt: '#ff6f61', pants: '#f1faee', skin: '#c68642', hair: '#111111' },
  cop: { shirt: '#1d3557', pants: '#14213d', skin: null, hair: null, cap: '#14213d' },
  thug: { shirt: '#2ec4b6', pants: '#222222', skin: null, hair: null, cap: '#0b6e4f' },
};

export class Human {
  constructor(scene, kind, x, z, rng = Math.random) {
    this.scene = scene;
    this.kind = kind;
    this.x = x;
    this.z = z;
    this.y = 0;
    this.vy = 0;
    this.heading = 0;
    this.health = kind === 'cop' ? 70 : kind === 'thug' ? 60 : 40;
    this.alive = true;
    this.speed = 0;
    this.phase = rng() * 6;
    this.fall = 0;
    this.deadTime = 0;
    this.aiming = false;
    this.armed = false;
    const base = LOOKS[kind] ?? {};
    const r = (list) => list[Math.floor(rng() * list.length)];
    const look = {
      shirt: base.shirt ?? r(SHIRTS),
      pants: base.pants ?? r(PANTS),
      skin: base.skin ?? r(SKIN),
      hair: base.hair ?? r(HAIR),
      cap: base.cap,
    };
    const g = new THREE.Group();
    g.rotation.order = 'YXZ';
    this.torso = new THREE.Mesh(geo.torso, mat(look.shirt));
    this.torso.position.y = 1.28;
    this.head = new THREE.Mesh(geo.head, mat(look.skin));
    this.head.position.y = 1.8;
    const top = new THREE.Mesh(look.cap ? geo.cap : geo.hair, mat(look.cap ?? look.hair));
    top.position.set(0, 0.18, look.cap ? 0.05 : 0);
    this.head.add(top);
    this.top = top;
    this.baseLook = look;
    this.costumeId = null;
    this.costumeParts = [];
    this.legL = new THREE.Mesh(geo.leg, mat(look.pants));
    this.legR = new THREE.Mesh(geo.leg, mat(look.pants));
    this.legL.position.set(-0.14, 0.95, 0);
    this.legR.position.set(0.14, 0.95, 0);
    this.armL = new THREE.Mesh(geo.arm, mat(look.shirt));
    this.armR = new THREE.Mesh(geo.arm, mat(look.shirt));
    this.armL.position.set(-0.37, 1.58, 0);
    this.armR.position.set(0.37, 1.58, 0);
    this.gun = new THREE.Mesh(geo.gun, mat('#1b1b1b'));
    this.gun.visible = false;
    this.armR.add(this.gun);
    g.add(this.torso, this.head, this.legL, this.legR, this.armL, this.armR);
    for (const child of g.children) child.castShadow = true;
    this.group = g;
    scene.add(g);
    this.sync();
  }

  /**
   * Show the weapon in the hand. weaponId picks its shape (WEAPONS[id].gun = width/height/length), skin
   * (an entry of WEAPON_SKINS or null) its colours: everyone in the room sees the same skin.
   */
  setArmed(armed, weaponId = null, skin = null) {
    const w = WEAPONS[weaponId];
    // a knife is held even though it's melee
    const show = !!armed || !!(w && w.gun && w.melee);
    this.armed = !!armed;
    this.gun.visible = show;
    const [sx, sy, sz] = (w && w.gun) || [1, 1, 1];
    this.gun.scale.set(sx, sy, sz);
    const key = `${weaponId}|${skin ? skin.id : ''}`;
    if (key === this.gunKey) return;
    this.gunKey = key;
    for (const m of this.gunParts || []) this.gun.remove(m);
    this.gunParts = [];
    this.gun.material = mat(skin ? skin.color : weaponId === 'knife' ? '#c9ced6' : weaponId === 'grenade' ? '#3d4a2a' : '#1b1b1b');
    if (skin && (skin.glow || skin.camo)) {
      // a glowing (or camo) stripe along the gun
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.03, 0.36), skin.glow ? glow(skin.glow) : mat(skin.camo));
      stripe.position.set(0, -0.6 + 0.07, 0.16);
      this.gun.add(stripe);
      this.gunParts.push(stripe);
    }
  }

  /**
   * Wear a costume (an entry from costumes.js) or null for the normal clothes. Purely visual.
   */
  setCostume(costume) {
    const id = costume ? costume.id : null;
    if (id === this.costumeId) return;
    this.costumeId = id;
    this.costume = costume;
    this.applyLook();
  }

  /** The player's own look from Pilih Karakter (appearance.js object). A costume is still drawn over it. */
  setAppearance(appearance) {
    const L = lookOf(appearance);
    this.outfit = L;
    this.baseLook = { ...this.baseLook, shirt: L.shirt, pants: L.pants, skin: L.skin, hair: L.hair };
    this.head.material = mat(L.skin);
    this.applyLook();
  }

  applyLook() {
    const costume = this.costume || null;
    for (const m of this.costumeParts) m.parent && m.parent.remove(m);
    this.costumeParts = [];
    const base = this.baseLook;
    const look = costume ? { ...base, ...costume.look } : base;
    const O = this.outfit || null;
    this.torso.material = mat(look.shirt);
    this.armL.material = mat(look.jacket ?? look.shirt);
    this.armR.material = mat(look.jacket ?? look.shirt);
    this.legL.material = mat(look.pants);
    this.legR.material = mat(look.pants);
    this.head.material = mat(look.skin ?? base.skin);
    this.torso.scale.x = O && O.gender === 'p' ? 0.88 : 1;
    const capOn = !!look.cap && !look.helmet;
    this.top.geometry = capOn ? geo.cap : geo.hair;
    this.top.material = mat(capOn ? look.cap : look.hair ?? base.hair);
    this.top.position.set(0, 0.18, capOn ? 0.05 : 0);
    this.top.visible = !look.helmet;
    const add = (parent, g, m, x, y, z) => { const mesh = new THREE.Mesh(g, m); mesh.position.set(x, y, z); mesh.castShadow = true; parent.add(mesh); this.costumeParts.push(mesh); return mesh; };
    // long hair for a woman (hidden under a helmet)
    if (O && O.gender === 'p' && !look.helmet) {
      const hm = mat(look.hair ?? base.hair);
      add(this.head, ogeo.hairBack, hm, 0, -0.04, -0.17);
      add(this.head, ogeo.hairSide, hm, -0.165, 0.0, -0.02);
      add(this.head, ogeo.hairSide, hm, 0.165, 0.0, -0.02);
    }
    if (!costume) {
      if (O) this.dressOutfit(O);
      return;
    }
    const L = costume.look;
    if (L.helmet) add(this.head, cgeo.helmet, mat(L.helmet), 0, 0.02, 0);
    if (L.visor) add(this.head, cgeo.visor, glow(L.visor), 0, 0.04, L.helmet ? 0.18 : 0.16);
    if (L.mask) add(this.head, cgeo.mask, mat(L.mask), 0, -0.08, 0.16);
    if (L.beard) add(this.head, cgeo.beard, mat(L.beard), 0, -0.13, 0.15);
    if (L.horns) { add(this.head, cgeo.horn, glow(L.horns), -0.1, 0.25, 0).rotation.z = 0.35; add(this.head, cgeo.horn, glow(L.horns), 0.1, 0.25, 0).rotation.z = -0.35; }
    if (L.crown) {
      add(this.head, cgeo.crownBand, glow(L.crown), 0, L.helmet ? 0.24 : 0.22, 0);
      for (const [x, z] of [[-0.13, 0.13], [0.13, 0.13], [0, 0.15], [-0.13, -0.13], [0.13, -0.13]]) add(this.head, cgeo.crownTip, glow(L.crown), x, 0.29, z);
    }
    if (L.halo) { const h = add(this.head, cgeo.halo, glow(L.halo), 0, 0.33, 0); h.rotation.x = Math.PI / 2; }
    if (L.jacket) add(this.torso, cgeo.jacket, mat(L.jacket), 0, 0.01, 0).scale.set(1, 1, 1);
    if (L.jacket) add(this.torso, new THREE.BoxGeometry(0.16, 0.6, 0.02), mat(look.shirt), 0, 0, 0.175); // open front
    if (L.belt) add(this.torso, cgeo.belt, glow(L.belt), 0, -0.3, 0);
    if (L.scarf) add(this.torso, cgeo.scarf, glow(L.scarf), 0, 0.33, 0);
    if (L.cape) { const c = add(this.torso, cgeo.cape, mat(L.cape), 0, 0.3, -0.18); c.rotation.x = 0.12; }
    if (L.backpack) add(this.torso, cgeo.backpack, mat(L.backpack), 0, 0.02, -0.24);
    if (L.glow) {
      for (const arm of [this.armL, this.armR]) add(arm, cgeo.stripe, glow(L.glow), 0, -0.32, 0.095);
      for (const leg of [this.legL, this.legR]) add(leg, cgeo.stripe, glow(L.glow), 0, -0.5, 0.125);
      add(this.torso, new THREE.BoxGeometry(0.035, 0.55, 0.02), glow(L.glow), L.jacket ? 0.1 : 0, 0, L.jacket ? 0.19 : 0.16);
    }
  }

  /** Base clothes from Pilih Karakter: hoodie / kaos / kemeja / tanktop, sleeve and pants length. */
  dressOutfit(O) {
    const add = (parent, g, m, x, y, z) => { const mesh = new THREE.Mesh(g, m); mesh.position.set(x, y, z); mesh.castShadow = true; parent.add(mesh); this.costumeParts.push(mesh); return mesh; };
    const shirt = mat(O.shirt);
    const skin = mat(O.skin);
    const arms = [this.armL, this.armR];
    const legs = [this.legL, this.legR];
    // sleeves: long = whole arm in the top's colour; short = sleeve stub + bare forearm; tanktop = bare arms
    for (const a of arms) a.material = O.sleeve === 'panjang' ? shirt : skin;
    if (O.sleeve === 'pendek') for (const a of arms) add(a, ogeo.sleeve, shirt, 0, 0.01, 0);
    // pants: long = whole leg; short = shorts + bare shin
    for (const l of legs) l.material = O.pantsLen === 'panjang' ? mat(O.pants) : skin;
    if (O.pantsLen === 'pendek') for (const l of legs) add(l, ogeo.shorts, mat(O.pants), 0, 0.01, 0);
    for (const l of legs) add(l, ogeo.shoe, mat('#1c1c1c'), 0, -0.86, 0.03);
    const dark = mat(shade(O.shirt, 0.78));
    if (O.top === 'hoodie') {
      add(this.torso, ogeo.hood, dark, 0, 0.36, -0.12);
      add(this.torso, ogeo.pocket, dark, 0, -0.17, 0.16);
      add(this.torso, ogeo.string, mat('#f2f2f2'), -0.06, 0.22, 0.16);
      add(this.torso, ogeo.string, mat('#f2f2f2'), 0.06, 0.22, 0.16);
    } else if (O.top === 'kemeja') {
      add(this.torso, ogeo.collar, mat(shade(O.shirt, 1.25)), 0, 0.32, 0);
      add(this.torso, ogeo.buttons, dark, 0, -0.02, 0.155);
    } else if (O.top === 'tanktop') {
      add(this.torso, ogeo.neckline, skin, 0, 0.27, 0.152);
      add(this.torso, ogeo.strap, shirt, -0.17, 0.34, 0);
      add(this.torso, ogeo.strap, shirt, 0.17, 0.34, 0);
    } else if (O.top === 'kaos') {
      add(this.torso, ogeo.collar, dark, 0, 0.31, 0).scale.set(0.8, 0.6, 1);
    }
  }

  /** Walk cycle and pose for this frame. */
  animate(dt) {
    if (!this.alive) {
      this.fall = Math.min(1, this.fall + dt * 3);
      this.group.rotation.x = (-Math.PI / 2) * (1 - (1 - this.fall) * (1 - this.fall));
      this.group.position.y = this.y + 0.18 * this.fall;
      this.deadTime += dt;
      return;
    }
    const amount = Math.min(1, this.speed / 4);
    this.phase += dt * (4 + this.speed * 1.6);
    const swing = Math.sin(this.phase) * 0.75 * amount;
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    this.armL.rotation.x = -swing * 0.8;
    if (this.aiming) {
      this.armR.rotation.x = -Math.PI / 2;
      this.armL.rotation.x = -Math.PI / 2.4;
      this.armL.rotation.z = -0.5;
    } else {
      this.armR.rotation.x = swing * 0.8;
      this.armL.rotation.z = 0;
    }
    this.torso.position.y = 1.28 + Math.abs(Math.sin(this.phase)) * 0.04 * amount;
  }

  sync() {
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.y = this.heading;
  }

  /** Apply damage; returns true on the hit that kills. */
  damage(amount, fromX, fromZ) {
    if (!this.alive) return false;
    this.health -= amount;
    if (this.health <= 0) {
      this.alive = false;
      this.speed = 0;
      if (fromX !== undefined) this.heading = Math.atan2(fromX - this.x, fromZ - this.z);
      this.sync();
      return true;
    }
    return false;
  }

  /** Distance from a ray (origin o, unit direction d) to this body: returns the hit distance or -1. */
  rayHit(o, d) {
    if (!this.alive) return -1;
    const cx = this.x - o.x;
    const cy = this.y + 1.1 - o.y;
    const cz = this.z - o.z;
    const t = cx * d.x + cy * d.y + cz * d.z;
    if (t < 0) return -1;
    const px = cx - d.x * t;
    const py = (cy - d.y * t) / 1.9;
    const pz = cz - d.z * t;
    return px * px + py * py + pz * pz < 0.2 ? t : -1;
  }

  remove() {
    this.scene.remove(this.group);
  }
}
