// Nico Vale, the player: walking, sprinting, jumping, stealing and driving cars, weapons and health.
import * as THREE from 'three';
import { PLAYER, WEAPONS, WEAPON_ORDER, emptyAmmo } from './config.js';
import { Human } from './human.js';
import { loadLocalAppearance } from './appearance.js';
import { vehicles } from './vehicle.js';
import { isDown, wasPressed, axis, getMouse } from './input.js';
import { play, cycleRadio } from './audio.js';

const eye = new THREE.Vector3();
const dir = new THREE.Vector3();
const muzzle = new THREE.Vector3();
const bodyPos = new THREE.Vector3();
const vel = new THREE.Vector3();
const arcPts = new Float32Array(41 * 3);
/** Reload sound per weapon (audio.js), timed to the animation. */
const RELOAD_SOUND = { pistol: 'reload_pistol', uzi: 'reload_uzi', ak47: 'reload_ak47', shotgun: 'reload_shotgun', sniper: 'reload_sniper', bazooka: 'reload_bazooka', grenade: 'reload_grenade' };

export class Player {
  constructor(game, x, z) {
    this.game = game;
    this.body = new Human(game.scene, 'player', x, z);
    this.body.health = PLAYER.maxHealth;
    this.body.isPlayer = true;
    { const look = (game.online && game.online.profile && game.online.profile.look) || loadLocalAppearance(); if (look) this.body.setAppearance(look); }
    this.vehicle = null;
    this.armor = 0;
    this.ammo = emptyAmmo();
    this.owned = new Set(['fists']);
    this.weapon = 'fists';
    this.mag = 0;
    this.reload = 0;
    this.reloadDur = 1;
    this.bloom = 0; // extra spread from sustained fire, recovers when the trigger rests
    this.sinceShot = 9;
    this.cooldown = -1;
    this.hurtFlash = 0;
    this.enterTarget = null;
  }

  get x() { return this.vehicle ? this.vehicle.x : this.body.x; }
  get z() { return this.vehicle ? this.vehicle.z : this.body.z; }
  get health() { return this.body.health; }
  set health(v) { this.body.health = v; }
  get alive() { return this.body.alive; }

  giveWeapon(id, ammo) {
    this.owned.add(id);
    this.ammo[id] = (this.ammo[id] === Infinity ? 0 : this.ammo[id]) + ammo;
    if (this.weapon === 'fists') this.selectWeapon(id);
  }

  selectWeapon(id) {
    if (!this.owned.has(id)) return;
    this.weapon = id;
    const w = WEAPONS[id];
    this.mag = w.mag ? Math.min(w.mag, this.ammo[id]) : 0;
    this.reload = 0;
    this.bloom = 0;
    this.body.setReload(null);
    this.body.setArmed(!w.melee, id, this.game.online ? this.game.online.skinFor(id) : null);
    play('click');
  }

  cycleWeapon(step) {
    const list = WEAPON_ORDER.filter((id) => this.owned.has(id));
    const index = list.indexOf(this.weapon);
    this.selectWeapon(list[(index + step + list.length) % list.length]);
  }

  /** GM (the game's owner, confirmed by the online server): can't be hurt. */
  get gm() { return !!(this.game.online && this.game.online.gm); }

  takeDamage(amount) {
    if (!this.body.alive || this.game.mode !== 'play') return;
    if (this.gm) { this.body.health = PLAYER.maxHealth; return; }
    if (this.armor > 0) {
      const soak = Math.min(this.armor, amount * 0.65);
      this.armor -= soak;
      amount -= soak;
    }
    this.body.health -= amount;
    this.hurtFlash = 0.5;
    play('hurt');
    if (this.body.health <= 0) {
      this.body.health = 0;
      if (this.vehicle) this.exitVehicle(true);
      this.body.alive = false;
      this.game.onDeath();
    }
  }

  /** The nearest car the player could get into. */
  nearbyVehicle() {
    let best = null;
    let bestD = 4.2;
    for (const v of vehicles) {
      if (v.wrecked) continue;
      const d = Math.hypot(v.x - this.body.x, v.z - this.body.z) - v.model.wid / 2;
      if (d < bestD) { bestD = d; best = v; }
    }
    return best;
  }

  enterVehicle(v) {
    const g = this.game;
    if (v.driver === 'ai' || v.driver === 'cop') {
      // pull the driver out: a civilian runs, an officer fights
      const door = v.doorPoint();
      if (v.driver === 'cop') {
        const cop = g.police.spawnCopAt(door.x, door.z);
        cop.calm = false;
        v.crew = 0;
        g.police.crime('hurtcop', v.x, v.z);
      } else {
        g.peds.spawnAt(door.x, door.z, true);
        g.police.crime('carjack', v.x, v.z);
      }
      g.stats.carsStolen += 1;
      g.hud.feed(`Jacked a ${v.model.name}`);
    } else if (!v.playerOwned) {
      g.stats.carsStolen += 1;
    }
    v.driver = 'player';
    v.ai = null;
    v.parked = false;
    v.siren = false;
    v.keep = true;
    v.playerOwned = true;
    this.vehicle = v;
    this.body.inVehicle = true;
    this.body.group.visible = false;
    this.body.vehicle = v;
    play('door');
    g.hud.showVehicle(v);
  }

  exitVehicle(force = false) {
    const v = this.vehicle;
    if (!v) return;
    if (!force && Math.abs(v.speed) > 14) return;
    const door = v.doorPoint();
    const res = this.game.moveHuman(this.body, 0, 0, door.x, door.z);
    this.body.x = res.x;
    this.body.z = res.z;
    this.body.heading = v.heading;
    this.body.inVehicle = false;
    this.body.vehicle = null;
    this.body.group.visible = true;
    v.driver = null;
    v.keep = true;
    this.vehicle = null;
    play('door');
    this.game.hud.showVehicle(null);
  }

  update(dt, cam) {
    const g = this.game;
    const mouse = getMouse();
    this.hurtFlash = Math.max(0, this.hurtFlash - dt);
    this.cooldown -= dt;
    if (!this.body.alive) { this.body.animate(dt); this.body.sync(); return; }
    if (mouse.wheel) this.cycleWeapon(mouse.wheel);
    ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9'].forEach((code, i) => { if (wasPressed(code)) this.selectWeapon(WEAPON_ORDER[i]); });
    if (wasPressed('KeyF')) {
      if (this.vehicle) this.exitVehicle();
      else {
        const v = this.nearbyVehicle();
        if (v) this.enterVehicle(v);
      }
    }
    if (this.vehicle) this.updateDriving(dt, cam);
    else this.updateOnFoot(dt, cam);
    this.updateWeapon(dt, cam, mouse);
  }

  updateDriving(dt, cam) {
    const v = this.vehicle;
    const throttle = isDown('KeyW') || isDown('ArrowUp') ? 1 : 0;
    const brake = isDown('KeyS') || isDown('ArrowDown') ? 1 : 0;
    const steer = axis('KeyA', 'KeyD') + axis('ArrowLeft', 'ArrowRight');
    const handbrake = isDown('Space');
    const impact = v.drive(dt, { throttle, brake, steer: Math.max(-1, Math.min(1, steer)), handbrake });
    v.braking = brake > 0 && v.speed > 1;
    v.setLights(this.game.sky.night, v.braking);
    v.throttle = throttle;
    if (impact > 5) {
      play('crash');
      this.game.effects.sparks(v.x + v.forwardX * 2, 0.6, v.z + v.forwardZ * 2, 10);
      this.game.effects.shake = Math.max(this.game.effects.shake, Math.min(0.8, impact / 25));
      if (impact > 16) this.takeDamage((impact - 16) * 0.8);
    }
    if ((handbrake || v.drift > 4) && Math.abs(v.speed) > 8) this.game.effects.tireSmoke(v.x - v.forwardX * 2, v.z - v.forwardZ * 2);
    if (wasPressed('KeyH')) { play('horn'); this.game.peds.panic(v.x, v.z, 10); }
    if (wasPressed('KeyR')) this.game.hud.toast(cycleRadio());
    this.game.stats.distance += Math.abs(v.speed) * dt;
    this.body.x = v.x;
    this.body.z = v.z;
    this.body.heading = v.heading;
  }

  updateOnFoot(dt, cam) {
    const b = this.body;
    const f = axis('KeyS', 'KeyW');
    const s = axis('KeyA', 'KeyD');
    const run = isDown('ShiftLeft') || isDown('ShiftRight');
    const aiming = getMouse().right || this.cooldown > -0.4;
    const yaw = cam.yaw;
    let mx = Math.sin(yaw) * f - Math.cos(yaw) * s;
    let mz = Math.cos(yaw) * f + Math.sin(yaw) * s;
    const len = Math.hypot(mx, mz);
    const speed = len > 0 ? (run && !aiming ? PLAYER.run : PLAYER.walk) : 0;
    if (len > 0) { mx /= len; mz /= len; }
    b.speed += (speed - b.speed) * Math.min(1, dt * 10);
    const melee = !!WEAPONS[this.weapon].melee;
    if (aiming && !melee) b.heading = yaw;
    else if (len > 0) {
      const want = Math.atan2(mx, mz);
      b.heading += Math.atan2(Math.sin(want - b.heading), Math.cos(want - b.heading)) * Math.min(1, dt * 12);
    }
    b.aiming = aiming && !melee;
    b.scope = b.aiming && !!WEAPONS[this.weapon].scope && getMouse().right && this.reload <= 0;
    // the weapon follows where the camera looks (last frame's view)
    cam.camera.getWorldDirection(dir);
    b.aimPitch = Math.max(-0.7, Math.min(0.8, Math.asin(Math.max(-1, Math.min(1, dir.y)))));
    // gravity and jumping
    if (wasPressed('Space') && b.y <= 0.001) b.vy = 5.2;
    b.vy -= 14 * dt;
    b.y = Math.max(0, b.y + b.vy * dt);
    if (b.y === 0) b.vy = 0;
    this.game.moveHuman(b, mx * b.speed * dt, mz * b.speed * dt);
    b.animate(dt);
    b.sync();
  }

  /** Start a reload (sound + animation) if there are rounds left to load. */
  startReload() {
    const w = WEAPONS[this.weapon];
    if (!w.mag || this.reload > 0 || this.gm || this.ammo[this.weapon] <= this.mag || this.mag >= w.mag) return false;
    this.reloadDur = w.reload ?? 1.2;
    this.reload = this.reloadDur;
    play(RELOAD_SOUND[this.weapon] || 'click');
    return true;
  }

  /** Current spread cone in radians (base + bloom; aiming tightens, moving or jumping widens). */
  spread() {
    const w = WEAPONS[this.weapon];
    const b = this.body;
    if (w.scope) return b.scope ? w.spread : w.hipSpread ?? 0.05;
    let s = (w.spread ?? 0.01) + this.bloom;
    if (b.aiming) s *= 0.75;
    if (!this.vehicle && b.speed > 1) s *= 1 + Math.min(1, b.speed / PLAYER.run) * 0.8;
    if (b.y > 0.05) s *= 1.8;
    if (this.vehicle) s *= 1.5;
    return Math.min(w.spreadMax ?? s, s) + (b.y > 0.05 ? 0.02 : 0);
  }

  updateWeapon(dt, cam, mouse) {
    const w = WEAPONS[this.weapon];
    const b = this.body;
    const g = this.game;
    this.sinceShot += dt;
    if (this.sinceShot > 0.12) this.bloom = Math.max(0, this.bloom - dt * ((w.spreadMax ?? 0.05) * 2.2));
    // grenade arc preview while aiming the throw
    if (this.weapon === 'grenade' && b.aiming && !this.vehicle && this.reload <= 0 && this.ammo.grenade > 0) {
      cam.camera.getWorldDirection(dir);
      b.armR.getWorldPosition(muzzle);
      muzzle.y += 0.5;
      const n = g.combat.predictArc(muzzle, g.combat.throwVelocity(dir, vel), arcPts, 40);
      g.effects.showArc(arcPts, n);
    } else g.effects.showArc(arcPts, 0);
    if (this.reload > 0) {
      this.reload -= dt;
      b.setReload(Math.min(1, 1 - this.reload / this.reloadDur));
      if (this.reload <= 0) {
        this.reload = 0;
        this.mag = Math.min(w.mag, this.ammo[this.weapon]);
        b.setReload(null);
      }
      return;
    }
    if (!this.vehicle && wasPressed('KeyR') && w.mag && this.mag < w.mag && this.ammo[this.weapon] > this.mag) { this.startReload(); return; }
    const wants = mouse.clicked || mouse.left;
    if (!wants || this.cooldown > 0) return;
    if (this.vehicle && (w.melee || w.blast || w.scope || this.weapon === 'shotgun')) return;
    this.cooldown = w.rate;
    if (w.melee) {
      this.game.combat.melee(b, true, this.weapon);
      return;
    }
    if (this.mag <= 0) {
      if (this.ammo[this.weapon] > 0) this.startReload(); else play('empty');
      return;
    }
    if (!this.gm) { this.mag -= 1; this.ammo[this.weapon] -= 1; } // GM: unlimited ammo, no reloads
    this.sinceShot = 0;
    cam.camera.getWorldPosition(eye);
    cam.camera.getWorldDirection(dir);
    // start the ray at the player so nothing between the camera and Nico is hit
    const skip = eye.distanceTo(bodyPos.set(b.x, 1.5, b.z));
    eye.addScaledVector(dir, skip * 0.9);
    const hx = this.vehicle ? this.vehicle.x : b.x;
    const hz = this.vehicle ? this.vehicle.z : b.z;
    muzzle.set(hx + Math.sin(b.heading) * 0.7 + Math.cos(b.heading) * -0.37, this.vehicle ? 1.6 : 1.5, hz + Math.cos(b.heading) * 0.7 - Math.sin(b.heading) * -0.37);
    if (!this.vehicle && b.wModel) b.muzzleWorld(muzzle);
    const recoil = (w.recoil ?? 0.02) * (b.aiming ? 0.75 : 1);
    if (w.throw) {
      // Granat: thrown in an arc from the hand, bounces, goes off when the fuse runs out
      b.armR.getWorldPosition(muzzle);
      muzzle.y += 0.5;
      g.combat.throwGrenade(b, muzzle, g.combat.throwVelocity(dir, vel), true);
      g.police.crime('gunfire', b.x, b.z);
      if (this.ammo.grenade <= 0 && !this.gm) { this.owned.delete('grenade'); this.selectWeapon('fists'); } else if (!this.gm) { this.mag = 0; this.startReload(); } else { b.setReload(0); b.setReload(null); }
      return;
    }
    if (w.blast) {
      // Basoka: a real rocket with a smoke trail, splash damage where it hits
      g.combat.fireRocket(b, muzzle, dir, true);
      cam.addRecoil(recoil);
      g.effects.shake = Math.max(g.effects.shake, 0.25);
      if (this.gm) { b.setReload(0); b.setReload(null); } else if (this.mag <= 0 && this.ammo.bazooka > 0) this.startReload();
      return;
    }
    const hit = g.combat.shoot(b, this.weapon, eye, dir, muzzle, true, 1, this.spread());
    if (hit) g.hud.hitMarker(g.combat.lastHead);
    this.bloom = Math.min((w.spreadMax ?? 0.05) - (w.spread ?? 0), this.bloom + (w.bloom ?? 0));
    cam.addRecoil(recoil);
    if (this.mag <= 0 && this.ammo[this.weapon] > 0) this.startReload();
  }
}
