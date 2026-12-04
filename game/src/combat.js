// Weapons and hits: hitscan shots against people, cars and buildings, melee, grenades and rockets as real
// projectiles, and car explosions. v1.4.1: damage falloff with distance, headshots, shotgun pellets summed
// per target (one PvP hit message per shot), bullet holes, shell casings, skin effects (cosmetic only).
import * as THREE from 'three';
import { WEAPONS, falloffAt } from './config.js';
import { solidAt } from './city.js';
import { vehicles } from './vehicle.js';
import { play } from './audio.js';
import { buildWeapon, shotLook } from './weaponmodels.js';

const tmpDir = new THREE.Vector3();
const tmpM = new THREE.Vector3();
const tmpE = new THREE.Vector3();
const tmpED = new THREE.Vector3();
const hitSum = new Map(); // human -> { dmg, head } for one shot (all pellets)
const MUZZLE_SIZE = { pistol: 0.8, uzi: 0.7, ak47: 1.05, shotgun: 1.5, sniper: 1.4, bazooka: 2 };
const GRAVITY = 12.5;
const ZAXIS = new THREE.Vector3(0, 0, 1);

/** First building or ground hit along a ray, by marching: distance or Infinity. */
function worldHit(o, d, range) {
  for (let t = 0.5; t < range; t += 0.6) {
    if (solidAt(o.x + d.x * t, o.y + d.y * t, o.z + d.z * t)) return t;
  }
  return Infinity;
}

/** Refine a marched hit (between t - 0.6 and t) and find the surface normal of the box face that was hit. */
function refineHit(o, d, t, out) {
  let lo = Math.max(0, t - 0.6);
  let hi = t;
  for (let i = 0; i < 6; i += 1) {
    const m = (lo + hi) / 2;
    if (solidAt(o.x + d.x * m, o.y + d.y * m, o.z + d.z * m)) hi = m; else lo = m;
  }
  const px = o.x + d.x * lo; const py = o.y + d.y * lo; const pz = o.z + d.z * lo;
  const qx = o.x + d.x * hi; const qy = o.y + d.y * hi; const qz = o.z + d.z * hi;
  out.t = hi;
  out.nx = 0; out.ny = 0; out.nz = 0;
  if (qy <= 0.001) out.ny = 1;
  else if (solidAt(qx, py, pz)) out.nx = -Math.sign(d.x) || 1;
  else if (solidAt(px, py, qz)) out.nz = -Math.sign(d.z) || 1;
  else if (solidAt(px, qy, pz)) out.ny = -Math.sign(d.y) || 1;
  else { out.nx = -d.x; out.ny = -d.y; out.nz = -d.z; }
  return out;
}

export class Combat {
  constructor(game) {
    this.game = game;
    this.grenades = [];
    this.rockets = [];
    this.pool = { grenade: [], rocket: [] };
  }

  /** Every person who can be shot right now. */
  targets() {
    const g = this.game;
    return [...g.peds.list, ...g.police.cops, ...g.missions.enemies, g.player.body, ...(g.eventWorld ? g.eventWorld.targets() : []), ...(g.online ? g.online.pvpTargets() : [])];
  }

  /** A projectile model from a small pool (rebuilt only when the skin differs). */
  projectile(kind, skin) {
    const key = skin ? skin.id : '';
    const list = this.pool[kind];
    let slot = list.find((p) => !p.busy && p.key === key) || list.find((p) => !p.busy);
    if (!slot || slot.key !== key) {
      if (!slot && list.length >= 4) slot = list[0];
      if (!slot) { slot = { busy: false, key: null, group: null }; list.push(slot); }
      if (slot.group) this.game.scene.remove(slot.group);
      const m = buildWeapon(kind === 'rocket' ? 'bazooka' : 'grenade', skin);
      const g = new THREE.Group();
      if (kind === 'rocket') { m.mag.position.set(0, -0.11, -0.7); g.add(m.mag); } else g.add(m.mag);
      slot.group = g;
      slot.key = key;
      this.game.scene.add(g);
    }
    slot.busy = true;
    slot.group.visible = true;
    return slot;
  }

  /** Granat: thrown from the hand with this velocity; bounces off the ground and walls, goes off after the fuse. */
  throwGrenade(shooter, from, vel, byPlayer) {
    const w = WEAPONS.grenade;
    play(w.sound);
    if (shooter.fireAnim) shooter.fireAnim();
    const slot = this.projectile('grenade', shooter.skin);
    this.grenades.push({ slot, x: from.x, y: from.y, z: from.z, vx: vel.x, vy: vel.y, vz: vel.z, fuse: w.fuse, w, byPlayer, spin: 0, look: shotLook(shooter.skin) });
  }

  /** Velocity of a throw along the camera direction (a bit upward), shared by the throw and its preview. */
  throwVelocity(dir, out) {
    const w = WEAPONS.grenade;
    out.copy(dir);
    out.y += 0.35;
    out.normalize().multiplyScalar(w.speed);
    return out;
  }

  /** One grenade step (shared by the flight and the arc preview). */
  stepGrenade(b, dt) {
    b.vy -= GRAVITY * dt;
    let nx = b.x + b.vx * dt; const ny = b.y + b.vy * dt; let nz = b.z + b.vz * dt;
    let bounced = false;
    if (solidAt(nx, Math.max(0.08, ny), b.z)) { b.vx = -b.vx * 0.45; nx = b.x; bounced = true; }
    if (solidAt(nx, Math.max(0.08, ny), nz)) { b.vz = -b.vz * 0.45; nz = b.z; bounced = true; }
    b.x = nx; b.z = nz; b.y = ny;
    if (b.y < 0.07) {
      b.y = 0.07;
      if (Math.abs(b.vy) > 1.2) bounced = true;
      b.vy = Math.abs(b.vy) > 1.2 ? -b.vy * 0.38 : 0;
      b.vx *= 0.62; b.vz *= 0.62;
    }
    return bounced;
  }

  /** Points of the predicted grenade arc (until it first settles or 1.6 s) into pts; returns the count. */
  predictArc(from, vel, pts, max) {
    const b = { x: from.x, y: from.y, z: from.z, vx: vel.x, vy: vel.y, vz: vel.z };
    let n = 0;
    for (let i = 0; i < max; i += 1) {
      pts[n * 3] = b.x; pts[n * 3 + 1] = b.y; pts[n * 3 + 2] = b.z;
      n += 1;
      const bounced = this.stepGrenade(b, 0.045);
      if (bounced || (b.y <= 0.071 && i > 2)) { pts[n * 3] = b.x; pts[n * 3 + 1] = b.y; pts[n * 3 + 2] = b.z; n += 1; break; }
    }
    return n;
  }

  /** Basoka: a rocket flies from the muzzle along dir and goes off at the first thing it meets. */
  fireRocket(shooter, muzzle, dir, byPlayer) {
    const w = WEAPONS.bazooka;
    const look = shotLook(shooter.skin);
    play(w.sound, byPlayer ? 0 : Math.hypot(shooter.x - this.game.player.x, shooter.z - this.game.player.z), look ? look.fx : 0);
    if (shooter.fireAnim) shooter.fireAnim();
    const g = this.game;
    g.effects.muzzle(muzzle.x, muzzle.y, muzzle.z, dir, MUZZLE_SIZE.bazooka, look);
    // back blast out of the tube
    for (let i = 0; i < 6; i += 1) g.effects.carSmoke(muzzle.x - dir.x * (1.2 + i * 0.3), muzzle.y, muzzle.z - dir.z * (1.2 + i * 0.3), false);
    const slot = this.projectile('rocket', shooter.skin);
    slot.group.position.copy(muzzle);
    slot.group.quaternion.setFromUnitVectors(ZAXIS, dir);
    this.rockets.push({ slot, x: muzzle.x, y: muzzle.y, z: muzzle.z, d: dir.clone(), travelled: 0, w, shooter, byPlayer, look, trail: 0 });
    g.police.crime('gunfire', shooter.x, shooter.z);
  }

  /** Kept for older callers: Granat thrown along dir, Basoka rocket fired along dir. */
  launch(shooter, weaponId, eye, dir, muzzle) {
    if (weaponId === 'grenade') this.throwGrenade(shooter, muzzle, this.throwVelocity(dir, new THREE.Vector3()), true);
    else this.fireRocket(shooter, muzzle, dir, true);
    this.game.police.crime('gunfire', shooter.x, shooter.z);
  }

  blast(x, z, w, byPlayer, y = 0.5, look = null) {
    const g = this.game;
    g.effects.explosion(x, Math.max(0, y - 0.5), z);
    if (look && look.fire) g.effects.dragonBurst(x, 0, z);
    if (y < 1.2) g.effects.decal(x, 0.01, z, 0, 1, 0, 2.6 + Math.random());
    play('explosion', Math.hypot(x - g.player.x, z - g.player.z));
    g.peds.panic(x, z, 60);
    g.effects.shake = Math.max(g.effects.shake, 0.4);
    for (const h of this.targets()) {
      if (!h.alive || h.inVehicle) continue;
      const d = Math.hypot(h.x - x, h.z - z);
      if (d > w.blast) continue;
      const dmg = w.damage * (1 - (d / w.blast) * 0.7);
      if (h === g.player.body) { g.player.takeDamage(dmg * 0.4); continue; }
      this.hurt(h, h.isBoss ? Math.min(40, dmg) : dmg, g.player.body, byPlayer, look);
    }
    for (const v of vehicles) {
      const d = Math.hypot(v.x - x, v.z - z);
      if (d < w.blast) { v.damage(w.damage * 0.5 * (1 - d / w.blast)); if (byPlayer) v.lastHitByPlayer = true; }
    }
  }

  /** Grenades in flight (bounce, fuse) and rockets in flight (trail, impact). */
  updateProjectiles(dt) {
    const g = this.game;
    for (const b of [...this.grenades]) {
      b.fuse -= dt;
      if (this.stepGrenade(b, dt)) play('bounce', Math.hypot(b.x - g.player.x, b.z - g.player.z));
      b.spin += dt * Math.hypot(b.vx, b.vz) * 3;
      b.slot.group.position.set(b.x, b.y, b.z);
      b.slot.group.rotation.set(b.spin, b.spin * 0.6, 0);
      if (b.fuse <= 0) {
        this.grenades.splice(this.grenades.indexOf(b), 1);
        b.slot.busy = false; b.slot.group.visible = false;
        this.blast(b.x, b.z, b.w, b.byPlayer, b.y + 0.5, b.look);
      }
    }
    for (const r of [...this.rockets]) {
      const step = r.w.speed * dt;
      tmpM.set(r.x, r.y, r.z);
      const hit = this.trace(r.shooter, tmpM, r.d, step);
      const t = Math.min(step, hit.t);
      r.x += r.d.x * t; r.y += r.d.y * t; r.z += r.d.z * t;
      r.travelled += t;
      r.slot.group.position.set(r.x, r.y, r.z);
      // exhaust: a puff every ~0.5 m
      for (r.trail += t; r.trail > 0.5; r.trail -= 0.5) {
        g.effects.rocketTrail(r.x - r.d.x * (0.4 + r.trail), r.y - r.d.y * (0.4 + r.trail), r.z - r.d.z * (0.4 + r.trail));
        if (r.look) g.effects.aura(r.x - r.d.x * 0.5, r.y, r.z - r.d.z * 0.5, r.look.fx);
      }
      if (hit.t < step || r.travelled >= r.w.range) {
        this.rockets.splice(this.rockets.indexOf(r), 1);
        r.slot.busy = false; r.slot.group.visible = false;
        this.blast(r.x, r.z, r.w, r.byPlayer, r.y, r.look);
      }
    }
  }

  /**
   * Fire one shot (or a shotgun's pellets) from `muzzle` along `dir` (unit Vector3), aiming from `eye`.
   * `shooter` is the Human firing (it is never hit by its own shot). spread overrides the weapon's cone
   * (the player's grows with sustained fire). The player's shots fall off with distance and count
   * headshots; NPC shots keep their tuned damage (police stay easier). Returns { hit, head }.
   */
  shoot(shooter, weaponId, eye, dir, muzzle, isPlayer, dmgScale = 1, spread = null) {
    const w = WEAPONS[weaponId];
    const g = this.game;
    const pellets = w.pellets ?? 1;
    const dist = isPlayer ? 0 : Math.hypot(shooter.x - g.player.x, shooter.z - g.player.z);
    const look = shotLook(shooter.skin);
    play(w.sound, dist, look ? look.fx : 0);
    if (shooter.wModel && !shooter.inVehicle) muzzle = shooter.muzzleWorld(tmpM);
    g.effects.muzzle(muzzle.x, muzzle.y, muzzle.z, dir, MUZZLE_SIZE[weaponId] ?? 1, look);
    if (shooter.fireAnim) shooter.fireAnim();
    if (dist < 45 && shooter.ejectWorld && shooter.ejectWorld(tmpE, tmpED)) g.effects.shell(tmpE.x, tmpE.y, tmpE.z, tmpED.x, tmpED.y, tmpED.z, weaponId === 'shotgun');
    const cone = spread ?? w.spread ?? 0.01;
    let anyHit = false;
    let anyHead = false;
    hitSum.clear();
    for (let p = 0; p < pellets; p += 1) {
      tmpDir.copy(dir);
      tmpDir.x += (Math.random() - 0.5) * cone * 2;
      tmpDir.y += (Math.random() - 0.5) * cone * 2;
      tmpDir.z += (Math.random() - 0.5) * cone * 2;
      tmpDir.normalize();
      const result = this.trace(shooter, eye, tmpDir, w.range);
      const end = { x: eye.x + tmpDir.x * result.t, y: eye.y + tmpDir.y * result.t, z: eye.z + tmpDir.z * result.t };
      g.effects.tracer(muzzle.x, muzzle.y, muzzle.z, end.x, end.y, end.z, look, weaponId === 'sniper' ? 700 : 340, weaponId === 'sniper' ? 14 : pellets > 1 ? 2.5 : 5);
      if (result.human) {
        anyHit = true;
        g.effects.blood(end.x, end.y, end.z);
        if (look && look.fire) g.effects.sparks(end.x, end.y, end.z, 4, look);
        let dmg = w.damage * dmgScale;
        if (isPlayer) {
          dmg *= falloffAt(weaponId, result.t);
          if (result.head) { dmg *= w.head ?? 1; anyHead = true; }
        }
        const sum = hitSum.get(result.human);
        if (sum) { sum.dmg += dmg; sum.head = sum.head || result.head; } else hitSum.set(result.human, { dmg, head: !!result.head });
      } else if (result.vehicle) {
        anyHit = true;
        g.effects.sparks(end.x, end.y, end.z, 5, look);
        play('hit', dist);
        result.vehicle.damage(w.damage * 0.35 * dmgScale);
        if (isPlayer) result.vehicle.lastHitByPlayer = true;
        if (isPlayer && result.vehicle.model.police) g.police.crime('copcar', end.x, end.z);
      } else if (result.world) {
        g.effects.impact(end.x, end.y, end.z, result.nx, result.ny, result.nz, look, true);
        if (isPlayer && p === 0 && Math.random() < 0.25) play('ricochet', result.t * 0.5);
      }
    }
    for (const [h, sum] of hitSum) this.hurt(h, sum.dmg, shooter, isPlayer, look);
    hitSum.clear();
    if (anyHead && isPlayer) play('headshot');
    if (isPlayer) {
      g.peds.panic(shooter.x, shooter.z, 40);
      g.police.crime('gunfire', shooter.x, shooter.z);
    } else {
      g.peds.panic(shooter.x, shooter.z, 25);
    }
    this.lastHead = anyHead;
    return anyHit;
  }

  trace(shooter, o, d, range) {
    const wt = worldHit(o, d, range);
    let best = { t: wt };
    if (wt < Infinity) { refineHit(o, d, wt, best); best.world = true; }
    for (const h of this.targets()) {
      if (h === shooter || !h.alive || h.inVehicle) continue;
      const th = h.headHit ? h.headHit(o, d) : -1;
      const t = th > 0 ? th : h.rayHit(o, d);
      if (t > 0 && t < best.t) best = { t, human: h, head: th > 0 };
    }
    for (const v of vehicles) {
      if (shooter.vehicle === v) continue;
      const t = v.rayHit(o, d);
      if (t > 0 && t < best.t) {
        // shooting through a car's window can hit the driver
        if (v.driver === 'player' && shooter !== this.game.player.body && Math.random() < 0.5) best = { t, human: this.game.player.body };
        else best = { t, vehicle: v };
      }
    }
    if (best.t === Infinity) best.t = range;
    return best;
  }

  /** Damage a person and report crimes and kills. */
  hurt(human, amount, attacker, byPlayer, look = null) {
    const g = this.game;
    if (human === g.player.body) { g.player.takeDamage(amount); return; }
    // another player online: the server decides (safe zones, newbie protection, damage caps). Skins never
    // change the damage: the server caps by weapon only.
    if (human.remoteId) { if (byPlayer) { g.online.pvpHit(human.remoteId, g.player.weapon, amount); g.hud.hitMarker(); } return; }
    const killed = human.damage(amount, attacker?.x, attacker?.z);
    if (killed && look && look.fire) g.effects.dragonBurst(human.x, human.y, human.z);
    if (human.onHurt) human.onHurt(attacker);
    if (byPlayer) {
      if (human.kind === 'cop') g.police.crime(killed ? 'killcop' : 'hurtcop', human.x, human.z);
      else if (human.kind === 'ped') g.police.crime(killed ? 'kill' : 'assault', human.x, human.z);
      if (killed) {
        g.stats.kills += 1;
        if (human.kind === 'thug' && g.online) g.online.wsSend({ t: 'npc', kind: human.rival ? 'rival' : 'thug' }); // Koin kecil, paid by the server
        if (human.kind === 'ped' && Math.random() < 0.6) g.places.dropCash(human.x, human.z, 10 + Math.floor(Math.random() * 40));
      }
    }
  }

  /** A punch in front of the attacker. */
  melee(attacker, byPlayer, weaponId = 'fists') {
    const w = WEAPONS[weaponId] || WEAPONS.fists;
    if (attacker.attack) attacker.attack();
    const fx = Math.sin(attacker.heading);
    const fz = Math.cos(attacker.heading);
    let hit = false;
    for (const h of this.targets()) {
      if (h === attacker || !h.alive || h.inVehicle) continue;
      const dx = h.x - attacker.x;
      const dz = h.z - attacker.z;
      const d = Math.hypot(dx, dz);
      if (d > w.range || (dx * fx + dz * fz) / (d || 1) < 0.5) continue;
      this.hurt(h, w.damage, attacker, byPlayer, shotLook(attacker.skin));
      h.x += fx * 0.6;
      h.z += fz * 0.6;
      hit = true;
      break;
    }
    play(hit ? 'punch' : 'click');
    if (hit && byPlayer) this.game.peds.panic(attacker.x, attacker.z, 12);
    return hit;
  }

  /** Burning wrecks blow up after a few seconds and take their surroundings with them. */
  updateWrecks(dt) {
    const g = this.game;
    this.updateProjectiles(dt);
    for (const v of [...vehicles]) {
      if (v.health < 40 && !v.wrecked) {
        v.smokeTimer -= dt;
        if (v.smokeTimer <= 0) {
          v.smokeTimer = v.health < 15 ? 0.05 : 0.12;
          g.effects.carSmoke(v.x + v.forwardX * v.model.len * 0.4, 1.3, v.z + v.forwardZ * v.model.len * 0.4, v.health < 15);
        }
        if (v.health < 15) v.damage(dt * 2);
      }
      if (!v.wrecked || v.exploded) continue;
      v.burning -= dt;
      v.smokeTimer -= dt;
      if (v.smokeTimer <= 0) { v.smokeTimer = 0.05; g.effects.carSmoke(v.x, 1.4, v.z, true); }
      if (v.burning > 0 && v.health > -1) {
        // a car shot to pieces goes up almost at once
        if (v.burning > 1.2) v.burning = 1.2;
      }
      if (v.burning <= 0) this.explode(v);
    }
  }

  explode(v) {
    const g = this.game;
    v.exploded = true;
    g.effects.explosion(v.x, 0.5, v.z);
    play('explosion', Math.hypot(v.x - g.player.x, v.z - g.player.z));
    v.vx += (Math.random() - 0.5) * 4;
    v.vz += (Math.random() - 0.5) * 4;
    g.peds.panic(v.x, v.z, 60);
    for (const h of this.targets()) {
      if (!h.alive) continue;
      const d = Math.hypot(h.x - v.x, h.z - v.z);
      if (h === g.player.body && g.player.vehicle === v) { g.player.takeDamage(200); continue; }
      if (d < 9 && !h.inVehicle) this.hurt(h, (9 - d) * 18, null, v.lastHitByPlayer);
    }
    for (const o of vehicles) {
      if (o === v || o.wrecked) continue;
      const d = Math.hypot(o.x - v.x, o.z - v.z);
      if (d < 9) {
        o.damage((9 - d) * 9);
        if (v.lastHitByPlayer) o.lastHitByPlayer = true;
      }
    }
    if (g.player.vehicle && g.player.vehicle !== v) {
      const d = Math.hypot(g.player.x - v.x, g.player.z - v.z);
      if (d < 7) g.player.takeDamage((7 - d) * 4);
    }
    if (v.lastHitByPlayer) g.police.crime(v.model.police ? 'killcop' : 'explosion', v.x, v.z);
  }
}
