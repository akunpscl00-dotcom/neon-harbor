// The map: one painted picture of Port Halcyon, shown as a rotating radar on the HUD and as the full map in the pause menu.
import { CITY, DISTRICTS, roadCenter, blockCenter } from './config.js';
import { getBlock } from './city.js';
import { PLACES } from './places.js';
import { STORY } from './missions.js';
import { vehicles } from './vehicle.js';
import { tr } from './i18n.js';

const MIN = -CITY.half - 70;
const SPAN = CITY.size + 140 + CITY.beach;
const RES = 1024;
const S = RES / SPAN;
let paper = null;

const toMap = (v) => (v - MIN) * S;

/** Paint the static city once. */
export function paintMap() {
  paper = document.createElement('canvas');
  paper.width = RES;
  paper.height = RES;
  const c = paper.getContext('2d');
  c.fillStyle = '#1f7f9a';
  c.fillRect(0, 0, RES, RES);
  c.fillStyle = '#f2d7a6';
  c.fillRect(toMap(-CITY.half - 20), toMap(CITY.half), (CITY.size + 40) * S, CITY.beach * S);
  c.fillStyle = '#3b3d48';
  c.fillRect(toMap(-CITY.half), toMap(-CITY.half), CITY.size * S, CITY.size * S);
  for (let bx = 0; bx < CITY.blocks; bx += 1) {
    for (let bz = 0; bz < CITY.blocks; bz += 1) {
      const b = getBlock(bx, bz);
      c.fillStyle = b.park ? '#5f9e55' : DISTRICTS[b.district].map;
      c.fillRect(toMap(blockCenter(bx) - CITY.block / 2), toMap(blockCenter(bz) - CITY.block / 2), CITY.block * S, CITY.block * S);
    }
  }
  c.strokeStyle = '#ffd16655';
  c.lineWidth = 1;
  for (let i = 0; i <= CITY.blocks; i += 1) {
    c.beginPath();
    c.moveTo(toMap(roadCenter(i)), toMap(-CITY.half));
    c.lineTo(toMap(roadCenter(i)), toMap(CITY.half));
    c.moveTo(toMap(-CITY.half), toMap(roadCenter(i)));
    c.lineTo(toMap(CITY.half), toMap(roadCenter(i)));
    c.stroke();
  }
  return paper;
}

/** A chevron pointing along screen angle `rot` (0 = up). Used for the player and other players. */
function arrow(c, x, y, rot, color, size) {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.fillStyle = color;
  c.strokeStyle = '#000';
  c.lineWidth = Math.max(1.5, size / 4);
  c.beginPath();
  c.moveTo(0, -size);
  c.lineTo(size * 0.78, size * 0.78);
  c.lineTo(0, size * 0.33);
  c.lineTo(-size * 0.78, size * 0.78);
  c.closePath();
  c.fill();
  c.stroke();
  c.restore();
}

/** Screen rotation (0 = up on an unrotated, north-up map) for a world heading. */
const headingRot = (h) => Math.atan2(Math.cos(h), Math.sin(h)) + Math.PI / 2;

function blip(c, x, y, color, size, shape = 'dot', label = '') {
  c.fillStyle = color;
  c.strokeStyle = '#000a';
  c.lineWidth = 1.5;
  c.beginPath();
  if (shape === 'square') c.rect(x - size, y - size, size * 2, size * 2);
  else c.arc(x, y, size, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  if (label) {
    c.fillStyle = '#111';
    c.font = `bold ${Math.round(size * 1.3)}px sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(label, x, y + 0.5);
  }
}

/** Everything that moves or matters, as [x, z, colour, size, shape, label, clampToEdge]. */
function collectBlips(game, time) {
  const list = [];
  for (const [id, p] of Object.entries(PLACES)) list.push([p.x, p.z, p.color, 6, 'square', p.icon, false, id]);
  const m = game.missions;
  if (!m.active && STORY[m.next]?.start) list.push([STORY[m.next].start.x, STORY[m.next].start.z, '#ffd166', 8, 'dot', STORY[m.next].giver[0], true]);
  for (const e of m.enemies) if (e.alive) list.push([e.x, e.z, '#ff3b3b', 4, 'dot', '', false]);
  const obj = m.objective();
  if (obj) list.push([obj.x, obj.z, '#ffd166', 7, 'dot', '', true]);
  const flash = Math.floor(time * 4) % 2 ? '#ff2d55' : '#2d7bff';
  for (const v of vehicles) if (v.model.police && !v.wrecked && v.siren) list.push([v.x, v.z, flash, 4.5, 'dot', '', false]);
  for (const c of game.police.cops) if (c.alive) list.push([c.x, c.z, flash, 3, 'dot', '', false]);
  if (game.player.vehicle === null) for (const v of vehicles) if (v.mission && !v.wrecked && v !== m.target) list.push([v.x, v.z, '#3fd6c6', 5, 'square', '', true]);
  if (game.eventWorld) list.push(...game.eventWorld.blips());
  if (game.jobs) list.push(...game.jobs.blips());
  if (game.omRun) list.push(...game.omRun.blips());
  if (game.ownCar && !game.ownCar.wrecked && game.player.vehicle !== game.ownCar) list.push([game.ownCar.x, game.ownCar.z, '#7cff6b', 5, 'square', '', true]);
  return list;
}

/** Other players online as small arrows: [x, z, colour, size, heading, clampToRim]. Friends green, geng blue. */
function collectPlayers(game) {
  const on = game.online;
  const out = [];
  if (!on || !on.remotes) return out;
  const friends = on.friendIds || new Set();
  const myGang = on.profile && on.profile.gang ? on.profile.gang.tag : null;
  for (const r of on.remotes.values()) {
    if (!r.seen) continue;
    const friend = friends.has(r.id);
    const mate = myGang && r.gangTag === myGang;
    out.push([r.px, r.pz, friend ? '#7cff6b' : mate ? '#38b6ff' : '#f2f2f2', friend || mate ? 6 : 5, r.ph, friend || mate]);
  }
  return out;
}

/**
 * Radar in the HUD corner, GTA style: it turns with the player's heading (the car's when driving),
 * so the player arrow always points up; the N badge on the rim shows where north went.
 */
export function drawMinimap(canvas, game, _cameraYaw, time) {
  if (!paper) paintMap();
  const c = canvas.getContext('2d');
  const w = canvas.width;
  const p = game.player;
  const zoom = p.vehicle ? 1.3 + Math.min(0.9, Math.abs(p.vehicle.speed) / 40) : 1.25;
  const pxPerUnit = (w / 220) * 1.4 / zoom;
  const heading = p.vehicle ? p.vehicle.heading : p.body.heading;
  const angle = -Math.PI / 2 - Math.atan2(Math.cos(heading), Math.sin(heading));
  c.save();
  c.fillStyle = '#1f7f9a';
  c.fillRect(0, 0, w, w);
  c.beginPath();
  c.arc(w / 2, w / 2, w / 2, 0, Math.PI * 2);
  c.clip();
  c.translate(w / 2, w / 2);
  c.rotate(angle);
  c.scale(pxPerUnit / S, pxPerUnit / S);
  c.translate(-toMap(p.x), -toMap(p.z));
  c.drawImage(paper, 0, 0);
  c.restore();
  // blips, rotated into radar space and clamped to the rim when they matter
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const radius = w / 2 - 10;
  // geng areas (v1.4.0): filled circles in the geng colour, tag in the middle
  if (game.omRun) {
    c.save();
    c.beginPath(); c.arc(w / 2, w / 2, w / 2, 0, Math.PI * 2); c.clip();
    for (const [x, z, r, color, tag, mine] of game.omRun.zones()) {
      const dx = (x - p.x) * pxPerUnit; const dz = (z - p.z) * pxPerUnit;
      const sx = dx * cos - dz * sin; const sy = dx * sin + dz * cos;
      const rr = r * pxPerUnit;
      if (Math.hypot(sx, sy) - rr > w) continue;
      c.globalAlpha = mine ? 0.35 : 0.22; c.fillStyle = color;
      c.beginPath(); c.arc(w / 2 + sx, w / 2 + sy, rr, 0, Math.PI * 2); c.fill();
      c.globalAlpha = 0.9; c.strokeStyle = color; c.lineWidth = mine ? 3 : 2; c.stroke();
      c.globalAlpha = 1; c.fillStyle = '#fff'; c.font = 'bold 11px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(tag, w / 2 + sx, w / 2 + sy);
    }
    c.restore();
  }
  for (const [x, z, color, size, shape, label, clamp] of collectBlips(game, time)) {
    const dx = (x - p.x) * pxPerUnit;
    const dz = (z - p.z) * pxPerUnit;
    let sx = dx * cos - dz * sin;
    let sy = dx * sin + dz * cos;
    const d = Math.hypot(sx, sy);
    if (d > radius) {
      if (!clamp) continue;
      sx = (sx / d) * radius;
      sy = (sy / d) * radius;
    }
    blip(c, w / 2 + sx, w / 2 + sy, color, size, shape, label);
  }
  // other players: small arrows turned with the map
  for (const [x, z, color, size, h, clamp] of collectPlayers(game)) {
    const dx = (x - p.x) * pxPerUnit;
    const dz = (z - p.z) * pxPerUnit;
    let sx = dx * cos - dz * sin;
    let sy = dx * sin + dz * cos;
    const d = Math.hypot(sx, sy);
    if (d > radius) {
      if (!clamp) continue;
      sx = (sx / d) * radius;
      sy = (sy / d) * radius;
    }
    arrow(c, w / 2 + sx, w / 2 + sy, angle + headingRot(h), color, size);
  }
  // Panduan Misi: gold arrow on the rim pointing at the next mission (or a pulsing ring when it is close)
  const gp = game.guide && game.guide.pointer();
  if (gp) {
    const dx = (gp.x - p.x) * pxPerUnit; const dz = (gp.z - p.z) * pxPerUnit;
    const sx = dx * cos - dz * sin; const sy = dx * sin + dz * cos;
    const d = Math.hypot(sx, sy);
    const pulse = 0.5 + 0.5 * Math.sin(time * 5);
    if (d > radius - 16) {
      const ex = w / 2 + (sx / d) * (radius - 8); const ey = w / 2 + (sy / d) * (radius - 8);
      c.save(); c.shadowColor = '#ffd23f'; c.shadowBlur = 8 + pulse * 8;
      arrow(c, ex, ey, Math.atan2(sx, -sy), '#ffd23f', 12 + pulse * 2);
      c.restore();
      const meters = Math.round(Math.hypot(gp.x - p.x, gp.z - p.z));
      const lx = w / 2 + (sx / d) * (radius - 34); const ly = w / 2 + (sy / d) * (radius - 34);
      c.font = 'bold 12px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.lineWidth = 3; c.strokeStyle = '#000c'; const txt = meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${meters} m`;
      c.strokeText(txt, lx, ly); c.fillStyle = '#ffd23f'; c.fillText(txt, lx, ly);
    } else {
      c.strokeStyle = '#ffd23f'; c.lineWidth = 3;
      c.beginPath(); c.arc(w / 2 + sx, w / 2 + sy, 7 + pulse * 5, 0, Math.PI * 2); c.stroke();
      blip(c, w / 2 + sx, w / 2 + sy, '#ffd23f', 5, 'dot', '');
    }
  }
  // the player: a big white chevron in the middle, always pointing up (the map turns instead)
  arrow(c, w / 2, w / 2, angle + headingRot(heading), '#ffffff', 11);
  // heat paints the rim in police colours
  if (game.police.level > 0) {
    c.strokeStyle = Math.floor(time * 3) % 2 ? '#ff2d55cc' : '#2d7bffcc';
    c.lineWidth = 8;
    c.beginPath();
    c.arc(w / 2, w / 2, w / 2 - 4, 0, Math.PI * 2);
    c.stroke();
  }
  // N badge: world north (-z) after the map's rotation, pinned to the rim
  const nx = w / 2 + (radius - 1) * Math.sin(angle);
  const ny = w / 2 - (radius - 1) * Math.cos(angle);
  c.fillStyle = '#111c';
  c.strokeStyle = '#fff';
  c.lineWidth = 1.5;
  c.beginPath();
  c.arc(nx, ny, 9, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  c.fillStyle = '#ff5a5a';
  c.font = 'bold 12px sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('N', nx, ny + 0.5);
}

/** The full map for the pause menu, with a legend. */
export function drawFullMap(canvas, game, time) {
  if (!paper) paintMap();
  const c = canvas.getContext('2d');
  const w = canvas.width;
  c.drawImage(paper, 0, 0, w, w);
  const k = w / RES;
  c.font = 'bold 15px sans-serif';
  c.textAlign = 'center';
  c.fillStyle = '#ffffffdd';
  const labels = [['Old Port', blockCenter(0) + 40, blockCenter(4)], ['Sundial Heights', blockCenter(4), blockCenter(3)], ['Coral Flats', blockCenter(4), blockCenter(7) + 10], ['Palmera Gardens', blockCenter(7) + 40, blockCenter(3)], ['Brightwater', blockCenter(4), blockCenter(0)], ['Halcyon Beach', 0, CITY.half + 24]];
  for (const [text, x, z] of labels) c.fillText(text, toMap(x) * k, toMap(z) * k);
  // geng areas (v1.4.0)
  if (game.omRun) for (const [x, z, r, color, tag, mine] of game.omRun.zones()) {
    const cx = toMap(x) * k; const cz = toMap(z) * k; const rr = r * S * k;
    c.save();
    c.globalAlpha = mine ? 0.4 : 0.28; c.fillStyle = color; c.beginPath(); c.arc(cx, cz, rr, 0, Math.PI * 2); c.fill();
    c.globalAlpha = 1; c.strokeStyle = color; c.lineWidth = mine ? 3 : 2; c.stroke();
    c.fillStyle = '#fff'; c.font = 'bold 13px sans-serif'; c.fillText(`[${tag}]`, cx, cz + 4);
    c.restore();
  }
  for (const [x, z, color, size, shape, label] of collectBlips(game, time)) blip(c, toMap(x) * k, toMap(z) * k, color, size + 1, shape, label);
  // big map stays north-up; players are arrows pointing where they face
  for (const [x, z, color, size, h] of collectPlayers(game)) arrow(c, toMap(x) * k, toMap(z) * k, headingRot(h), color, size + 1);
  const gp = game.guide && game.guide.pointer();
  if (gp) { c.strokeStyle = '#ffd23f'; c.lineWidth = 3; c.beginPath(); c.arc(toMap(gp.x) * k, toMap(gp.z) * k, 11, 0, Math.PI * 2); c.stroke(); c.fillStyle = '#ffd23f'; c.font = 'bold 13px sans-serif'; c.fillText(tr('NEXT', 'BERIKUTNYA'), toMap(gp.x) * k, toMap(gp.z) * k - 16); }
  const p = game.player;
  arrow(c, toMap(p.x) * k, toMap(p.z) * k, headingRot(p.vehicle ? p.vehicle.heading : p.body.heading), '#ffffff', 10);
}
