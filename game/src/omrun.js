// Misi Online on the phone (v1.4.0). The server owns the chain: it unlocks missions in order, counts the
// kills and police escapes, checks the time and pays 2x the normal Koin. This file only draws the mission:
// markers, enemies, timer, objective text, and the geng areas (zone ring + neon sign + minimap circle).
import * as THREE from 'three';
import { ONLINE_MISSIONS, findOM, omSteps, GANG_AREA } from './onlinemissions.js';
import { Human } from './human.js';
import { makeMarker } from './places.js';
import { play } from './audio.js';
import { rand } from './random.js';

const koin = (n) => `${Number(n || 0).toLocaleString('id-ID')} Koin`;

/** Neon sign with the geng tag, on a pole with a flag. */
function areaSign(scene, a) {
  const group = new THREE.Group();
  const c = document.createElement('canvas');
  c.width = 256; c.height = 96;
  const x = c.getContext('2d');
  x.fillStyle = '#0b0b14e6'; x.fillRect(0, 0, 256, 96);
  x.strokeStyle = a.color; x.lineWidth = 6; x.strokeRect(4, 4, 248, 88);
  x.textAlign = 'center'; x.fillStyle = a.color; x.shadowColor = a.color; x.shadowBlur = 16;
  x.font = 'bold 46px sans-serif'; x.fillText(`[${a.tag}]`, 128, 52);
  x.shadowBlur = 0; x.font = 'bold 18px sans-serif'; x.fillStyle = '#fff';
  x.fillText(`${a.name}`.slice(0, 22), 128, 80);
  const tex = new THREE.CanvasTexture(c);
  const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
  sign.scale.set(12, 4.5, 1);
  sign.position.set(0, 13, 0);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 16, 6), new THREE.MeshLambertMaterial({ color: '#333' }));
  pole.position.y = 8;
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.8), new THREE.MeshBasicMaterial({ color: a.color, side: THREE.DoubleSide }));
  flag.position.set(1.6, 15.2, 0);
  // the border: a glowing see-through wall (2.5 m) in the geng colour, visible down the streets
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(a.r, a.r, 2.5, 72, 1, true), new THREE.MeshBasicMaterial({ color: a.color, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
  ring.position.y = 1.25;
  const fill = new THREE.Mesh(new THREE.CylinderGeometry(a.r, a.r, 0.12, 72, 1, true), new THREE.MeshBasicMaterial({ color: a.color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
  fill.position.y = 2.5;
  group.add(pole, flag, sign, ring, fill);
  group.position.set(a.x, 0, a.z);
  scene.add(group);
  return { group, flag, ring, sign };
}

export class OnlineMissionRunner {
  constructor(game) {
    this.game = game;
    this.active = null; // { m, run, t, marker, spawned }
    this.areaViews = new Map();
    this.areasKey = '';
  }

  get on() { return this.game.online; }

  /** Start mission `level` (asks the server first). */
  async start(level) {
    const g = this.game; const on = this.on;
    if (!on.connected || !on.loggedIn) { g.hud.big('MISI ONLINE', 'Main Online + login Google dulu'); return; }
    if (this.active) { g.hud.feed('Selesaikan misi online yang sekarang dulu'); return; }
    if (g.jobs.active) { g.hud.feed('Selesaikan kerjaanmu dulu'); return; }
    if (g.missions.active) g.missions.abort('');
    let r;
    try { r = await on.request('POST', '/api/om/start', { level }); } catch (e) { g.hud.big('MISI ONLINE', e.message); play('fail'); return; }
    on.omState = r.om;
    const m = r.mission;
    play('pass');
    g.hud.big(`MISI ${m.level}: ${m.name.toUpperCase()}`, m.brief);
    if (m.kind === 'job' || m.kind === 'heist') {
      // the normal job / heist runs, with the mission's timer and difficulty; it reports back to finish()
      g.jobs.startOnline(r.job, m);
      this.active = { m, run: r.run, t: 0, viaJob: true };
      return;
    }
    this.active = { m, run: r.run, t: 0, spawned: false, steps: omSteps(m), marker: null };
    this.prepareStep();
  }

  /** The step we are on: kills first, then the police escape. */
  stepNow() {
    const a = this.active;
    const killStep = a.steps.find((s) => s.kind === 'thugs' || s.kind === 'geng');
    if (killStep && !a.run.killDone) return killStep;
    return a.steps.find((s) => s.kind === 'escape') || null;
  }

  prepareStep() {
    const g = this.game; const a = this.active; const p = g.player;
    const st = this.stepNow();
    if (a.marker) { g.scene.remove(a.marker.group); a.marker = null; }
    if (!st) return;
    if ((st.kind === 'thugs' || st.kind === 'geng') && !a.spawned) {
      a.spawned = true;
      const at = st.kind === 'geng' ? st.zone : { x: p.x + 30 * Math.sin(p.body.heading), z: p.z + 30 * Math.cos(p.body.heading) };
      a.zone = { x: at.x, z: at.z, r: st.kind === 'geng' ? st.zone.r : 14 };
      a.enemies = [];
      for (let i = 0; i < st.n; i += 1) {
        const ang = (i / st.n) * Math.PI * 2;
        const h = new Human(g.scene, 'thug', at.x + Math.cos(ang) * 6, at.z + Math.sin(ang) * 6, rand);
        h.setArmed(true, a.m.level >= 25 ? 'uzi' : 'pistol');
        h.awake = false;
        if (st.kind === 'geng') { h.rival = true; h.setCostume && h.setCostume({ id: 'rival', look: { shirt: '#7a0f2e', jacket: '#1a1a1a', pants: '#111' } }); }
        h.onHurt = () => { for (const e of a.enemies) e.awake = true; };
        a.enemies.push(h);
        g.missions.enemies.push(h);
      }
      a.marker = makeMarker(g.scene, at.x, at.z, st.kind === 'geng' ? '#ff3b6b' : '#ff9f1c', a.zone.r);
    }
    this.say();
  }

  say() {
    const g = this.game; const a = this.active; const st = this.stepNow();
    if (!st) { g.hud.setObjective(`Misi ${a.m.level}`, 'Melapor ke server...'); return; }
    if (st.kind === 'thugs') g.hud.setObjective(`Misi ${a.m.level}: ${a.m.name}`, `Kalahkan preman ${a.run.kills}/${st.n}`);
    else if (st.kind === 'geng') g.hud.setObjective(`Misi ${a.m.level}: ${a.m.name}`, `Hajar geng saingan di ${st.zone.name}: ${a.run.kills}/${st.n}`);
    else if (st.kind === 'escape') {
      const reached = Math.max(a.run.peak || 0, a.peakHere || 0) >= st.stars;
      g.hud.setObjective(`Misi ${a.m.level}: ${a.m.name}`, reached || g.police.level >= st.stars ? 'Sekarang kabur! Hilangkan semua bintang polisi' : `Bikin polisi ngejar sampai bintang ${st.stars} (sekarang ${g.police.level})`);
    }
  }

  /** Server progress ('om' message): kills counted, escape seen. */
  onServer(run) {
    const a = this.active;
    if (!a || a.viaJob || !run || run.level !== a.m.level) return;
    const wasKill = a.run.killDone;
    a.run = run;
    if (!wasKill && run.killDone) { play('pickup'); this.game.hud.feed('Semua lawan beres!'); this.prepareStep(); }
    if (run.killDone || !a.steps.some((s) => s.kind === 'thugs' || s.kind === 'geng')) {
      const needEscape = a.steps.some((s) => s.kind === 'escape');
      if (!needEscape || run.escaped) { this.finish(); return; }
    }
    this.say();
  }

  update(dt) {
    const g = this.game;
    this.updateAreas();
    const a = this.active;
    if (!a || a.viaJob || g.mode !== 'play') return;
    a.t += dt;
    g.hud.setTimer(Math.max(0, a.m.limitSec - a.t));
    if (a.t > a.m.limitSec) { this.fail('Waktu habis'); return; }
    if (!g.player.body.alive) { this.fail('Kamu tumbang'); return; }
    a.peakHere = Math.max(a.peakHere || 0, g.police.level);
    if (a.marker) a.marker.gem.rotation.y = g.time * 3;
    if (Math.floor(a.t * 2) !== Math.floor((a.t - dt) * 2)) this.say();
  }

  async finish() {
    const g = this.game; const a = this.active; const on = this.on;
    if (!a || a.finishing) return;
    a.finishing = true;
    try {
      const r = await on.request('POST', '/api/om/finish', { token: a.run.token, cash: Math.floor(g.money) });
      this.clear();
      this.done(r);
    } catch (e) {
      a.finishing = false;
      g.hud.feed(`Misi: ${e.message}`);
    }
  }

  /** Mission paid (from here or from the job runner). */
  done(r) {
    const g = this.game; const on = this.on;
    const d = r.done || {};
    if (r.om) on.omState = r.om;
    if (r.grant && r.grant.cash) g.addMoney(r.grant.cash);
    play('cash');
    g.hud.big(`MISI ${d.level} SELESAI`, `+${koin(d.got)} (2x bayaran normal${d.reward > d.base * 2 + 5 ? ' + bonus level' : ''})${d.next ? ` · Misi ${d.next} terbuka` : ' · SEMUA MISI TAMAT!'}`);
    if (d.gangUnlock && on.omState && on.omState.gang && on.omState.gang.area) g.hud.feed(`Wilayah geng [${d.gangUnlock.tag}]: ukuran ${d.gangUnlock.tier}`);
    this.active = null;
    on.syncCash();
    g.menu.refreshOpenPanels();
  }

  fail(why) {
    const g = this.game;
    if (!this.active) return;
    this.clear();
    this.on.request('POST', '/api/om/cancel', {}).then((r) => { this.on.omState = r.om; }).catch(() => {});
    g.hud.big('MISI GAGAL', `${why}. Coba lagi kapan saja, tanpa denda.`);
    play('fail');
  }

  /** Job runner reports a failed mission job. */
  jobFailed() { if (this.active && this.active.viaJob) { this.active = null; this.on.request('POST', '/api/om/cancel', {}).catch(() => {}); } }

  clear() {
    const g = this.game; const a = this.active;
    if (!a) return;
    if (a.marker) g.scene.remove(a.marker.group);
    if (a.enemies) for (const e of a.enemies) if (e.alive) { e.remove(); g.missions.enemies.splice(g.missions.enemies.indexOf(e), 1); }
    if (!a.viaJob) { this.active = null; g.hud.setObjective('', ''); g.hud.setTimer(null); }
  }

  /** Minimap: the mission zone + geng areas (as rings of dots on the rim). */
  blips() {
    const out = [];
    const a = this.active;
    if (a && a.zone && !a.run.killDone) out.push([a.zone.x, a.zone.z, '#ff3b6b', 8, 'dot', '', true]);
    for (const ar of this.on.areas || []) {
      out.push([ar.x, ar.z, ar.color, 7, 'square', '', this.mine(ar)]);
    }
    return out;
  }
  /** Geng areas as circles on the minimap: [x, z, r, colour, label, mine]. */
  zones() { return (this.on.areas || []).map((ar) => [ar.x, ar.z, ar.r, ar.color, ar.tag, this.mine(ar)]); }
  mine(ar) { const p = this.on.profile; return !!(p && p.gang && p.gang.id === ar.gang); }
  myArea() { return (this.on.areas || []).find((ar) => this.mine(ar)) || null; }

  /** 3D geng areas: rebuilt when the server's list changes. */
  updateAreas() {
    const list = this.on.connected ? this.on.areas || [] : [];
    const key = list.map((a) => `${a.gang}:${a.x}:${a.z}:${a.r}`).join('|');
    if (key !== this.areasKey) {
      this.areasKey = key;
      for (const v of this.areaViews.values()) this.game.scene.remove(v.group);
      this.areaViews.clear();
      for (const a of list) this.areaViews.set(a.gang, areaSign(this.game.scene, a));
    }
    const t = this.game.time;
    for (const v of this.areaViews.values()) { v.flag.rotation.y = Math.sin(t * 2) * 0.4; v.ring.material.opacity = 0.3 + Math.sin(t * 3) * 0.08; }
    // the player inside his own area: say so once
    const mine = this.myArea(); const p = this.game.player;
    const inside = !!(mine && Math.hypot(mine.x - p.x, mine.z - p.z) <= mine.r);
    if (inside !== this.wasInside) { this.wasInside = inside; if (inside) this.game.hud.feed(`Wilayah geng [${mine.tag}]: zona aman + ${GANG_AREA.koinPerHour} Koin/jam`); }
  }

  /** Teleport into your own geng area (members only). */
  spawnAtArea() {
    const g = this.game; const a = this.myArea();
    if (!a) { g.hud.feed('Gengmu belum punya wilayah (butuh level geng 20)'); return false; }
    if (g.police.level > 0) { g.hud.feed('Hilangkan bintang polisi dulu'); return false; }
    this.on.wsSend({ t: 'tp' });
    g.placePlayer(a.x + 2, a.z + 2, 0);
    g.hud.feed(`Muncul di wilayah geng [${a.tag}]`);
    return true;
  }
}

export { ONLINE_MISSIONS, findOM };
