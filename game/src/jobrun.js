// Kerjaan & Rampok Bank on the phone (phase 2). The world part (markers, cars, timers) runs here;
// online, the server starts the job, checks time + position and pays the Koin (server/social.js).
// Offline, the same payout table (jobs.js) pays locally.
import { JOBS, HEIST, SPOTS, TRIP_POINTS, jobPay, SAFE_ZONES, GANG_WAR } from './jobs.js';
import { VEHICLES } from './config.js';
import { Vehicle } from './vehicle.js';
import { makeMarker } from './places.js';
import { wasPressed } from './input.js';
import { play } from './audio.js';

const START = [
  ['pelayan', SPOTS.resto, '#ff9f1c'],
  ['valet', SPOTS.hotel, '#c77dff'],
  ['taksi', SPOTS.taxi, '#ffd60a'],
  ['ojek', SPOTS.ojek, '#2ec4b6'],
  ['ambulans', SPOTS.hospital, '#ff4d6d'],
  ['heist', SPOTS.bank, '#ff2d55'],
];
const nameOf = (id) => (id === 'heist' ? HEIST.name : JOBS[id].name);
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const pickTrip = (from, minD, maxD) => {
  const pool = TRIP_POINTS.filter((q) => { const d = dist(q, from); return d >= minD && d <= maxD; });
  return pool[Math.floor(Math.random() * pool.length)] || TRIP_POINTS[0];
};

export class JobRunner {
  constructor(game) {
    this.game = game;
    this.active = null;
    this.starts = START.map(([id, at, color]) => ({ id, at, color, marker: makeMarker(game.scene, at.x, at.z, color, 1.8) }));
    this.zoneRings = [];
  }

  /** Minimap blips: job starts (small), the current target (big), gang war zones. */
  blips() {
    const out = [];
    for (const s of this.starts) out.push([s.at.x, s.at.z, s.color, 4, 'square', '', false]);
    if (!this.active && this.waypoint) out.push([this.waypoint.at.x, this.waypoint.at.z, this.waypoint.color, 8, 'dot', '', true]);
    const t = this.target();
    if (t) out.push([t.x, t.z, '#ffd23f', 8, 'dot', '', true]);
    const war = this.game.online.war;
    if (war && war.active) for (const z of war.zones) out.push([z.x, z.z, z.owner ? '#ff3b3b' : '#ffffff', 9, 'dot', z.owner || '', true]);
    return out;
  }

  /** From the Kerja tab: mark the start spot (the minimap points there) and say where it is. */
  goTo(id) {
    const s = this.starts.find((x) => x.id === id);
    if (!s) return;
    this.waypoint = s;
    this.game.hud.feed(`Pergi ke ${s.at.name} (tanda di peta), lalu tekan E`);
  }

  target() { return this.active && this.active.target ? this.active.target : null; }

  setTarget(pt, color = '#ffd23f', r = 2.2) {
    const a = this.active;
    if (a.marker) this.game.scene.remove(a.marker.group);
    a.target = pt;
    a.marker = pt ? makeMarker(this.game.scene, pt.x, pt.z, color, r) : null;
  }

  async start(id) {
    const g = this.game;
    if (this.active) { g.hud.feed('Selesaikan kerjaan yang sekarang dulu'); return; }
    if (g.missions.active) { g.missions.abort(''); g.hud.feed('Misi cerita dijeda. Ambil lagi nanti di tanda kuning.'); }
    if (g.police.level > 0 && id !== 'heist') { g.hud.feed('Hilangkan bintang polisi dulu'); return; }
    const on = g.online;
    let job = null;
    if (on.connected) {
      try { job = (await on.request('POST', '/api/job/start', { id })).job; } catch (e) { g.hud.big(nameOf(id), e.message); play('fail'); return; }
    } else {
      // offline: same table, paid locally
      if (id === 'heist' && this.heistAt && Date.now() - this.heistAt < HEIST.cooldownMin * 60_000) { g.hud.big(HEIST.name, 'Bank masih dijaga, coba lagi nanti'); return; }
      const j = JOBS[id]; const s = id === 'heist' ? SPOTS.bank : SPOTS[j.at];
      let trip = null;
      if (id === 'taksi' || id === 'ojek') { const a = pickTrip(s, 30, 200); trip = { pickup: a, drop: pickTrip(a, 120, 420) }; }
      if (id === 'ambulans') trip = { pickup: pickTrip(s, 150, 450), drop: SPOTS.hospital };
      if (trip) trip.dist = Math.round(dist(trip.pickup, trip.drop));
      job = { id, token: 'offline', trip };
    }
    const def = id === 'heist' ? HEIST : JOBS[id];
    this.waypoint = null;
    this.active = { id, def, job, t: 0, steps: 0, damage: 0, phase: 'go', marker: null, target: null };
    play('pass');
    g.hud.big(def.name.toUpperCase(), def.desc);
    this[`begin_${id}`]();
  }

  /** Misi Online: the server already started this job with the mission's timer / stops / vault time. */
  startOnline(job, m) {
    const g = this.game;
    const id = m.kind === 'heist' ? 'heist' : m.job;
    const base = id === 'heist' ? HEIST : JOBS[id];
    const def = id === 'heist' ? { ...base, ...(job.heist || {}), name: `Misi ${m.level}` } : { ...base, ...(job.def || {}), name: `Misi ${m.level}` };
    this.waypoint = null;
    this.active = { id, def, job, t: 0, steps: 0, damage: 0, phase: 'go', marker: null, target: null, om: m.level };
    this[`begin_${id}`]();
    void g;
  }

  spawnFor(model, at, heading = 0) {
    const g = this.game;
    const color = (VEHICLES[model].colors || ['#fff'])[0];
    const v = new Vehicle(g.scene, model, color, at.x, at.z, heading);
    v.keep = true; v.mission = true; v.job = true;
    return v;
  }

  // ---- each job's first step
  begin_pelayan() {
    const a = this.active;
    const k = SPOTS.resto;
    a.kitchen = { x: k.x, z: k.z };
    a.tables = [[-7, 3], [7, 3], [-7, -4], [7, -4]].map(([dx, dz]) => ({ x: k.x + dx, z: k.z + dz }));
    a.carrying = false;
    this.setTarget(a.kitchen, '#ff9f1c');
    this.say('Ambil pesanan di dapur');
  }
  begin_valet() {
    const a = this.active;
    const h = SPOTS.hotel;
    a.spots = [{ x: h.x - 6, z: h.z + 26 }, { x: h.x - 6, z: h.z + 34 }, { x: h.x - 6, z: h.z + 42 }];
    this.nextGuest();
  }
  nextGuest() {
    const a = this.active;
    const h = SPOTS.hotel;
    const models = ['marlin', 'vela', 'tidewater', 'sabre'];
    if (a.car && !a.car.driver) a.car.remove();
    a.car = this.spawnFor(models[a.steps % models.length], { x: h.x - 6, z: h.z - 4 }, 0);
    a.carStart = a.car.health;
    a.phase = 'getin';
    this.setTarget({ x: a.car.x, z: a.car.z }, '#c77dff', 2.6);
    this.say(`Tamu ${a.steps + 1}/${a.def.steps}: masuk ke ${a.car.model.name} (F)`);
  }
  beginDrive(model) {
    const g = this.game;
    const a = this.active;
    const p = g.player;
    if (p.vehicle) p.exitVehicle(true);
    const s = SPOTS[a.def.at];
    a.car = this.spawnFor(model, { x: s.x - 5, z: s.z }, 0);
    p.enterVehicle(a.car);
    g.hud.showVehicle(a.car);
    if (model === 'ambulans') a.car.siren = true;
    a.phase = 'pickup';
    this.setTarget(a.job.trip.pickup, '#ffd23f', 3);
    this.say(model === 'ambulans' ? 'Jemput pasien yang terluka' : 'Jemput penumpang');
  }
  begin_taksi() { this.beginDrive('taksi'); }
  begin_ojek() { this.beginDrive('motor'); }
  begin_ambulans() { this.beginDrive('ambulans'); }
  begin_heist() {
    const a = this.active;
    a.crack = 0;
    a.phase = 'vault';
    this.setTarget({ x: SPOTS.bank.x, z: SPOTS.bank.z }, '#ff2d55', 3);
    this.say(`Masuk ke brankas Bank Pelabuhan dan tahan ${a.def.crackSec} detik`);
  }

  say(text) { const a = this.active; this.game.hud.setObjective(a.def.name, text); }

  // ---- per frame
  update(dt) {
    const g = this.game;
    const p = g.player;
    for (const s of this.starts) { s.marker.gem.rotation.y = g.time * 2; s.marker.ring.material.opacity = 0.3 + Math.sin(g.time * 4) * 0.1; }
    if (this.active && this.active.marker) { this.active.marker.gem.rotation.y = g.time * 3; }
    this.updateZones();
    if (g.mode !== 'play') return;
    if (!this.active) {
      if (p.vehicle) return;
      const near = this.starts.find((s) => dist(s.at, p) < 2.6);
      if (near) {
        const left = near.id === 'heist' && g.online.profile && g.online.profile.heistReadyIn > 0 ? ` (dijaga ${Math.ceil(g.online.profile.heistReadyIn / 60000)} menit)` : '';
        g.hud.setPrompt(`<kbd>E</kbd> ${near.id === 'heist' ? 'Rampok' : 'Kerja'}: ${nameOf(near.id)}${left}`);
        if (wasPressed('KeyE')) this.start(near.id);
      }
      return;
    }
    const a = this.active;
    a.t += dt;
    if (!p.body.alive) { this.fail('Kerjaan gagal'); return; }
    const limit = a.def.limitSec;
    if (limit) {
      g.hud.setTimer(Math.max(0, limit - a.t));
      if (a.t > limit) { this.fail('Waktu habis'); return; }
    }
    this[`tick_${a.id}`](dt);
  }

  tick_pelayan() {
    const a = this.active; const p = this.game.player;
    if (dist(p, a.target) > 1.8) return;
    play('pickup');
    if (!a.carrying) { a.carrying = true; this.setTarget(a.tables[a.steps % a.tables.length], '#ff9f1c', 1.6); this.say(`Antar pesanan ke meja ${a.steps + 1}`); return; }
    a.carrying = false; a.steps += 1;
    if (a.steps >= a.def.steps) { this.finish(); return; }
    this.setTarget(a.kitchen, '#ff9f1c'); this.say(`Pesanan ${a.steps}/${a.def.steps} beres. Ambil pesanan berikutnya di dapur`);
  }
  tick_valet() {
    const a = this.active; const p = this.game.player;
    if (a.phase === 'getin') {
      if (p.vehicle === a.car) { a.phase = 'park'; this.setTarget(a.spots[a.steps % a.spots.length], '#c77dff', 3); this.say('Parkir di kotak yang ditandai, pelan-pelan'); }
      else if (a.target) a.target = { x: a.car.x, z: a.car.z };
      return;
    }
    if (p.vehicle !== a.car) return;
    if (dist(a.car, a.target) < 3 && Math.abs(a.car.speed) < 1) {
      a.damage += Math.max(0, a.carStart - a.car.health);
      p.exitVehicle(true);
      a.car.parked = true; a.car = null;
      a.steps += 1; play('pickup');
      this.game.hud.feed(a.damage > 0 ? `Mobil lecet: bayaran dipotong` : 'Parkir rapi!');
      if (a.steps >= a.def.steps) { this.finish(); return; }
      this.nextGuest();
    }
  }
  tickTrip(pickupText, dropText) {
    const a = this.active; const p = this.game.player;
    if (p.vehicle !== a.car) { this.game.hud.setPrompt('Masuk lagi ke kendaraan kerjaan (F)'); return; }
    if (dist(a.car, a.target) > 4 || Math.abs(a.car.speed) > 3) return;
    if (a.phase === 'pickup') { a.phase = 'drop'; play('pickup'); this.setTarget(a.job.trip.drop, '#7cff6b', 3); this.say(dropText); return; }
    this.finish();
  }
  tick_taksi() { this.tickTrip('', 'Antar penumpang ke tujuan'); }
  tick_ojek() { this.tickTrip('', 'Antar penumpang ke tujuan'); }
  tick_ambulans() { this.tickTrip('', 'Bawa pasien ke Saint Mira Medical, cepat!'); }
  tick_heist(dt) {
    const g = this.game; const a = this.active; const p = g.player;
    if (a.phase === 'vault') {
      if (!p.vehicle && dist(p, SPOTS.bank) < 3.2) {
        a.crack += dt;
        g.hud.setPrompt(`Membobol brankas... ${Math.min(100, Math.round((a.crack / a.def.crackSec) * 100))}%`);
        if (a.crack >= a.def.crackSec) {
          a.phase = 'escape';
          g.police.setLevel(Math.max(g.police.level, a.def.heat));
          play('heat');
          this.setTarget(null);
          g.hud.big('BRANKAS JEBOL!', `Kabur sejauh ${a.def.escapeMeters} m. Polisi bintang ${a.def.heat}!`);
        }
      }
      return;
    }
    const d = dist(p, SPOTS.bank);
    this.say(`Kabur dari bank: ${Math.round(d)}/${a.def.escapeMeters} m`);
    if (d >= a.def.escapeMeters) this.finish();
  }

  async finish() {
    const g = this.game; const a = this.active; const on = g.online;
    const steps = a.steps; const damage = Math.round(a.damage);
    this.clear();
    play('cash');
    if (on.connected && a.job.token !== 'offline') {
      try {
        const r = await on.request('POST', '/api/job/finish', { token: a.job.token, steps, damage, cash: Math.floor(g.money) });
        if (r.done && g.omRun) { g.omRun.done(r); return; }
        const got = r.grant ? r.grant.cash : 0;
        if (got) g.addMoney(got);
        g.hud.big(`${a.def.name.toUpperCase()} SELESAI`, `+${got.toLocaleString('id-ID')} Koin`);
        on.syncCash();
      } catch (e) { g.hud.big(a.om ? 'MISI DITOLAK' : 'KERJAAN DITOLAK', e.message); play('fail'); if (a.om && g.omRun) g.omRun.jobFailed(); }
      return;
    }
    let got;
    if (a.id === 'heist') { this.heistAt = Date.now(); got = HEIST.payout[0] + Math.floor(Math.random() * (HEIST.payout[1] - HEIST.payout[0]) / 100) * 100; } else got = jobPay(a.id, { dist: a.job.trip ? a.job.trip.dist : 0, steps, sec: a.t, damage });
    g.addMoney(got);
    g.hud.big(`${a.def.name.toUpperCase()} SELESAI`, `+${got.toLocaleString('id-ID')} Koin`);
  }

  fail(why) {
    const g = this.game; const a = this.active;
    this.clear();
    if (a.om && g.omRun) { g.omRun.jobFailed(); g.hud.big('MISI GAGAL', `${why}. Coba lagi kapan saja, tanpa denda.`); play('fail'); return; }
    if (g.online.connected && a.job.token !== 'offline') g.online.request('POST', '/api/job/cancel', {}).catch(() => {});
    g.hud.big('KERJAAN GAGAL', why);
    play('fail');
  }

  clear() {
    const g = this.game; const a = this.active;
    if (!a) return;
    if (a.marker) g.scene.remove(a.marker.group);
    if (a.car && g.player.vehicle !== a.car) a.car.remove();
    else if (a.car) a.car.siren = false;
    this.active = null;
    g.hud.setObjective('', ''); g.hud.setTimer(null);
  }

  /** Gang war zones: red/white rings at the parks while a war is on. */
  updateZones() {
    const war = this.game.online.war;
    const want = war && war.active ? war.zones : [];
    if (this.zoneKey !== want.map((z) => `${z.id}:${z.owner || ''}`).join()) {
      this.zoneKey = want.map((z) => `${z.id}:${z.owner || ''}`).join();
      for (const r of this.zoneRings) this.game.scene.remove(r.group);
      this.zoneRings = want.map((z) => makeMarker(this.game.scene, z.x, z.z, z.owner ? '#ff3b3b' : '#ffffff', z.r));
    }
    for (const r of this.zoneRings) r.ring.material.opacity = 0.25 + Math.sin(this.game.time * 3) * 0.1;
  }
}

export { SAFE_ZONES, GANG_WAR };
