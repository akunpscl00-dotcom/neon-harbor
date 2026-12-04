// Low-poly weapon models (v1.4.1): one merged geometry per weapon and material kind, built once and
// shared by every person holding it, plus the skin look (patterns drawn on small canvas textures that are
// generated once and cached, animated glow for the top tiers). Nothing here allocates per shot.
//
// Weapon-local space: origin = the right hand's grip, +z = barrel forward, +y = up, metres.
// Each model lists parts [kind, shape, position, size, rotation?, group?]:
//   kind  body | metal | grip | wood | accent | glass | mag      (skins colour body, wood and mag)
//   shape b = box, c = cylinder along z, k = cone along z (point forward), s = low sphere
//   group null = the frame, or a moving part: 'mag' (magazine, shell, rocket, grenade), 'slide' (pistol
//         slide, shotgun pump, sniper bolt)
// and named points: muzzle, eject, left (support-hand grip), well (where the magazine goes), length.
import * as THREE from 'three';

export const weaponFx = { high: true }; // Pengaturan > Efek senjata: Tinggi / Rendah (saved per device)

const MODELS = {
  pistol: {
    hands: 'pistol',
    reload: 'mag',
    parts: [
      ['body', 'b', [0, 0.066, 0.05], [0.034, 0.038, 0.2], null, 'slide'],
      ['accent', 'b', [0.018, 0.068, 0.05], [0.003, 0.008, 0.17], null, 'slide'],
      ['accent', 'b', [-0.018, 0.068, 0.05], [0.003, 0.008, 0.17], null, 'slide'],
      ['metal', 'b', [0, 0.089, 0.14], [0.008, 0.01, 0.01], null, 'slide'],
      ['metal', 'b', [0, 0.089, -0.035], [0.022, 0.01, 0.01], null, 'slide'],
      ['metal', 'c', [0, 0.066, 0.152], [0.016, 0.016, 0.012]],
      ['metal', 'b', [0, 0.036, 0.045], [0.03, 0.024, 0.17]],
      ['grip', 'b', [0, -0.012, -0.012], [0.032, 0.1, 0.046], [0.28, 0, 0]],
      ['metal', 'b', [0, 0.012, 0.035], [0.008, 0.024, 0.045]],
      ['mag', 'b', [0, -0.066, -0.028], [0.028, 0.012, 0.044], [0.28, 0, 0], 'mag'],
    ],
    muzzle: [0, 0.066, 0.16], eject: [0.02, 0.08, 0.07], left: [-0.035, -0.015, 0.005], well: [0, -0.07, -0.03], length: 0.2,
  },
  uzi: {
    hands: 'pistol',
    reload: 'mag',
    parts: [
      ['body', 'b', [0, 0.05, 0.07], [0.046, 0.062, 0.26]],
      ['accent', 'b', [0.024, 0.05, 0.07], [0.003, 0.012, 0.22]],
      ['accent', 'b', [-0.024, 0.05, 0.07], [0.003, 0.012, 0.22]],
      ['metal', 'b', [0, 0.085, 0.07], [0.036, 0.01, 0.24]],
      ['metal', 'c', [0, 0.045, 0.225], [0.02, 0.02, 0.06]],
      ['metal', 'b', [0, 0.1, 0.0], [0.014, 0.014, 0.02]],
      ['grip', 'b', [0, -0.01, 0.0], [0.036, 0.1, 0.046], [0.08, 0, 0]],
      ['metal', 'b', [0.018, 0.035, -0.14], [0.008, 0.008, 0.17]],
      ['metal', 'b', [-0.018, 0.035, -0.14], [0.008, 0.008, 0.17]],
      ['metal', 'b', [0, 0.035, -0.225], [0.044, 0.04, 0.01]],
      ['mag', 'b', [0, -0.11, 0.004], [0.028, 0.13, 0.034], [0.08, 0, 0], 'mag'],
    ],
    muzzle: [0, 0.045, 0.26], eject: [0.026, 0.075, 0.08], left: [0, 0.0, 0.15], well: [0, -0.06, 0.0], length: 0.3,
  },
  ak47: {
    hands: 'rifle',
    reload: 'mag',
    parts: [
      ['body', 'b', [0, 0.035, 0.07], [0.05, 0.07, 0.32]],
      ['metal', 'b', [0, 0.075, 0.07], [0.044, 0.016, 0.3]],
      ['wood', 'b', [0, 0.035, 0.33], [0.056, 0.058, 0.2]],
      ['accent', 'b', [0.029, 0.04, 0.33], [0.003, 0.01, 0.18]],
      ['accent', 'b', [-0.029, 0.04, 0.33], [0.003, 0.01, 0.18]],
      ['accent', 'b', [0.026, 0.035, 0.07], [0.003, 0.012, 0.26]],
      ['metal', 'c', [0, 0.072, 0.34], [0.02, 0.02, 0.24]],
      ['metal', 'c', [0, 0.04, 0.47], [0.022, 0.022, 0.26]],
      ['metal', 'b', [0, 0.08, 0.53], [0.008, 0.04, 0.012]],
      ['metal', 'c', [0, 0.04, 0.6], [0.032, 0.032, 0.05]],
      ['metal', 'b', [0, 0.09, 0.16], [0.02, 0.018, 0.03]],
      ['grip', 'b', [0, -0.045, -0.005], [0.036, 0.1, 0.046], [0.3, 0, 0]],
      ['metal', 'b', [0, -0.01, 0.045], [0.008, 0.03, 0.05]],
      ['wood', 'b', [0, 0.0, -0.2], [0.046, 0.075, 0.26], [0.1, 0, 0]],
      ['metal', 'b', [0, -0.012, -0.335], [0.05, 0.095, 0.014], [0.1, 0, 0]],
      ['mag', 'b', [0, -0.06, 0.135], [0.03, 0.11, 0.058], [-0.22, 0, 0], 'mag'],
      ['mag', 'b', [0, -0.155, 0.17], [0.03, 0.1, 0.056], [-0.5, 0, 0], 'mag'],
    ],
    muzzle: [0, 0.04, 0.63], eject: [0.03, 0.06, 0.12], left: [0, 0.0, 0.33], well: [0, -0.02, 0.13], length: 0.95,
  },
  shotgun: {
    hands: 'rifle',
    reload: 'shell',
    parts: [
      ['body', 'b', [0, 0.035, 0.06], [0.05, 0.068, 0.22]],
      ['accent', 'b', [0.026, 0.04, 0.06], [0.003, 0.014, 0.18]],
      ['accent', 'b', [-0.026, 0.04, 0.06], [0.003, 0.014, 0.18]],
      ['metal', 'c', [0, 0.055, 0.43], [0.03, 0.03, 0.52]],
      ['metal', 'c', [0, 0.018, 0.4], [0.026, 0.026, 0.44]],
      ['metal', 'b', [0, 0.075, 0.68], [0.01, 0.012, 0.012]],
      ['wood', 'b', [0, 0.016, 0.33], [0.058, 0.05, 0.16], null, 'slide'],
      ['grip', 'b', [0, -0.04, -0.005], [0.036, 0.09, 0.046], [0.32, 0, 0]],
      ['wood', 'b', [0, -0.005, -0.21], [0.046, 0.085, 0.3], [0.13, 0, 0]],
      ['accent', 'b', [0.024, -0.005, -0.21], [0.003, 0.014, 0.24], [0.13, 0, 0]],
      ['metal', 'b', [0, -0.025, -0.365], [0.05, 0.105, 0.016], [0.13, 0, 0]],
      ['mag', 'c', [0, -0.012, 0.09], [0.024, 0.024, 0.065], null, 'mag'],
    ],
    muzzle: [0, 0.055, 0.7], eject: [0.03, 0.05, 0.08], left: [0, -0.005, 0.33], well: [0, -0.012, 0.09], length: 1.0,
  },
  sniper: {
    hands: 'rifle',
    reload: 'mag',
    parts: [
      ['body', 'b', [0, 0.035, 0.06], [0.046, 0.06, 0.3]],
      ['metal', 'c', [0, 0.045, 0.52], [0.022, 0.022, 0.62]],
      ['metal', 'c', [0, 0.045, 0.85], [0.034, 0.034, 0.08]],
      ['metal', 'c', [0, 0.118, 0.06], [0.044, 0.044, 0.28]],
      ['metal', 'c', [0, 0.118, 0.2], [0.056, 0.056, 0.06]],
      ['metal', 'c', [0, 0.118, -0.085], [0.05, 0.05, 0.04]],
      ['glass', 'c', [0, 0.118, 0.232], [0.05, 0.05, 0.004]],
      ['glass', 'c', [0, 0.118, -0.106], [0.044, 0.044, 0.004]],
      ['metal', 'b', [0, 0.083, 0.0], [0.018, 0.026, 0.02]],
      ['metal', 'b', [0, 0.083, 0.13], [0.018, 0.026, 0.02]],
      ['body', 'b', [0, 0.012, 0.33], [0.05, 0.05, 0.34]],
      ['accent', 'b', [0.026, 0.015, 0.33], [0.003, 0.012, 0.3]],
      ['accent', 'b', [-0.026, 0.015, 0.33], [0.003, 0.012, 0.3]],
      ['grip', 'b', [0, -0.042, -0.01], [0.036, 0.09, 0.046], [0.32, 0, 0]],
      ['body', 'b', [0, -0.0, -0.22], [0.048, 0.08, 0.3], [0.06, 0, 0]],
      ['accent', 'b', [0.025, 0.005, -0.22], [0.003, 0.014, 0.25], [0.06, 0, 0]],
      ['metal', 'b', [0, -0.012, -0.375], [0.05, 0.1, 0.016], [0.06, 0, 0]],
      ['metal', 'c', [0.018, -0.02, 0.5], [0.008, 0.008, 0.18], [0.12, 0.05, 0]],
      ['metal', 'c', [-0.018, -0.02, 0.5], [0.008, 0.008, 0.18], [0.12, -0.05, 0]],
      ['metal', 'b', [0.042, 0.055, -0.03], [0.05, 0.01, 0.01], null, 'slide'],
      ['metal', 's', [0.068, 0.055, -0.03], [0.018, 0.018, 0.018], null, 'slide'],
      ['mag', 'b', [0, -0.02, 0.1], [0.034, 0.05, 0.07], null, 'mag'],
    ],
    muzzle: [0, 0.045, 0.9], eject: [0.03, 0.06, 0.03], left: [0, -0.01, 0.34], well: [0, -0.02, 0.1], length: 1.3,
  },
  bazooka: {
    hands: 'tube',
    reload: 'rocket',
    parts: [
      ['body', 'c', [0, 0.11, 0.1], [0.11, 0.11, 1.05]],
      ['accent', 'c', [0, 0.11, 0.42], [0.116, 0.116, 0.025]],
      ['accent', 'c', [0, 0.11, -0.2], [0.116, 0.116, 0.025]],
      ['metal', 'c', [0, 0.11, 0.63], [0.13, 0.13, 0.06]],
      ['metal', 'c', [0, 0.11, -0.45], [0.14, 0.14, 0.09]],
      ['metal', 'b', [-0.07, 0.17, 0.24], [0.03, 0.05, 0.08]],
      ['glass', 'b', [-0.07, 0.17, 0.281], [0.024, 0.03, 0.004]],
      ['grip', 'b', [0, 0.0, 0.0], [0.036, 0.1, 0.046], [0.3, 0, 0]],
      ['grip', 'b', [0, 0.01, 0.3], [0.036, 0.09, 0.046], [0.15, 0, 0]],
      ['metal', 'b', [0, 0.05, 0.12], [0.03, 0.04, 0.3]],
      ['mag', 'k', [0, 0.11, 0.74], [0.09, 0.09, 0.16], null, 'mag'],
      ['mag', 'c', [0, 0.11, 0.645], [0.08, 0.08, 0.04], null, 'mag'],
    ],
    muzzle: [0, 0.11, 0.66], back: [0, 0.11, -0.5], eject: null, left: [0, 0.01, 0.3], well: [0, 0.11, 0.7], length: 1.1,
  },
  knife: {
    hands: 'hand',
    reload: null,
    parts: [
      ['grip', 'c', [0, 0, -0.01], [0.03, 0.034, 0.11]],
      ['metal', 'b', [0, 0, 0.05], [0.016, 0.06, 0.012]],
      ['body', 'b', [0, 0.004, 0.14], [0.006, 0.034, 0.17]],
      ['body', 'k', [0, 0.008, 0.24], [0.006, 0.026, 0.04]],
      ['accent', 'b', [0, -0.013, 0.14], [0.007, 0.004, 0.16]],
      ['metal', 'c', [0, 0, -0.07], [0.034, 0.038, 0.012]],
    ],
    muzzle: [0, 0, 0.26], eject: null, left: null, well: null, length: 0.3,
  },
  grenade: {
    hands: 'hand',
    reload: 'grenade',
    parts: [
      ['mag', 'c', [0, 0.0, 0], [0.072, 0.072, 0.085], [Math.PI / 2, 0, 0], 'mag'],
      ['mag', 's', [0, 0.04, 0], [0.07, 0.04, 0.07], null, 'mag'],
      ['mag', 's', [0, -0.04, 0], [0.07, 0.04, 0.07], null, 'mag'],
      ['accent', 'c', [0, 0.0, 0], [0.076, 0.076, 0.012], [Math.PI / 2, 0, 0], 'mag'],
      ['metal', 'c', [0, 0.07, 0], [0.032, 0.032, 0.03], [Math.PI / 2, 0, 0], 'mag'],
      ['metal', 'b', [0.026, 0.03, 0], [0.008, 0.08, 0.016], [0, 0, -0.2], 'mag'],
      ['metal', 'b', [-0.03, 0.075, 0], [0.022, 0.022, 0.004], null, 'mag'],
    ],
    muzzle: [0, 0, 0], eject: null, left: null, well: [0, 0, 0], length: 0.1,
  },
  glove: {
    hands: 'glove',
    reload: null,
    parts: [
      ['body', 'b', [0, -0.6, 0], [0.205, 0.17, 0.215]],
      ['metal', 'b', [0, -0.69, 0.0], [0.21, 0.025, 0.2]],
      ['accent', 'b', [0, -0.53, 0.109], [0.21, 0.02, 0.004]],
      ['accent', 'b', [0, -0.53, -0.109], [0.21, 0.02, 0.004]],
    ],
    muzzle: [0, -0.7, 0], eject: null, left: null, well: null, length: 0.2,
  },
};
export const WEAPON_MODELS = MODELS;

// ---------------------------------------------------------------- shared geometry
function unitGeo(shape) {
  if (shape === 'b') return new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
  if (shape === 's') return new THREE.IcosahedronGeometry(0.5, 0).toNonIndexed();
  const g = new THREE.CylinderGeometry(shape === 'k' ? 0 : 0.5, 0.5, 1, 8, 1).toNonIndexed();
  g.rotateX(Math.PI / 2); // axis along +z (a cone points forward)
  return g;
}
const UNIT = { b: unitGeo('b'), c: unitGeo('c'), k: unitGeo('k'), s: unitGeo('s') };
const UV_SCALE = 7; // texture tiles per metre (box projection keeps the pattern the same size on every part)

const tm = new THREE.Matrix4();
const tq = new THREE.Quaternion();
const te = new THREE.Euler();
const tv = new THREE.Vector3();
const ts = new THREE.Vector3();
const tn = new THREE.Matrix3();

/** Merge parts into one non-indexed BufferGeometry with box-projected UVs. */
function merge(parts) {
  let count = 0;
  for (const p of parts) count += UNIT[p[1]].attributes.position.count;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  let o = 0;
  for (const [, shape, at, size, rot] of parts) {
    const src = UNIT[shape];
    te.set(rot ? rot[0] : 0, rot ? rot[1] : 0, rot ? rot[2] : 0);
    tq.setFromEuler(te);
    tm.compose(tv.set(at[0], at[1], at[2]), tq, ts.set(size[0], size[1], size[2]));
    tn.getNormalMatrix(tm);
    const sp = src.attributes.position;
    const sn = src.attributes.normal;
    for (let i = 0; i < sp.count; i += 1) {
      tv.set(sp.getX(i), sp.getY(i), sp.getZ(i)).applyMatrix4(tm);
      pos[o * 3] = tv.x; pos[o * 3 + 1] = tv.y; pos[o * 3 + 2] = tv.z;
      const px = tv.x; const py = tv.y; const pz = tv.z;
      tv.set(sn.getX(i), sn.getY(i), sn.getZ(i)).applyMatrix3(tn).normalize();
      nor[o * 3] = tv.x; nor[o * 3 + 1] = tv.y; nor[o * 3 + 2] = tv.z;
      const ax = Math.abs(tv.x); const ay = Math.abs(tv.y); const az = Math.abs(tv.z);
      let u; let v;
      if (ay >= ax && ay >= az) { u = px; v = pz; } else if (ax >= az) { u = pz; v = py; } else { u = px; v = py; }
      uv[o * 2] = u * UV_SCALE; uv[o * 2 + 1] = v * UV_SCALE;
      o += 1;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeBoundingSphere();
  return g;
}

/** weaponId -> [{ group, kind, geometry }] built once. */
const geoCache = new Map();
function geometriesFor(id) {
  if (geoCache.has(id)) return geoCache.get(id);
  const m = MODELS[id];
  const buckets = new Map();
  for (const p of m.parts) {
    const key = `${p[5] || ''}|${p[0]}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(p);
  }
  const list = [...buckets.entries()].map(([key, parts]) => { const [group, kind] = key.split('|'); return { group: group || null, kind, geometry: merge(parts) }; });
  geoCache.set(id, list);
  return list;
}

// ---------------------------------------------------------------- textures (generated once)
const texCache = new Map();
function canvasTex(key, draw, size = 128) {
  if (texCache.has(key)) return texCache.get(key);
  let tex = null;
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = size; c.height = size;
    const x = c.getContext('2d');
    draw(x, size);
    tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 2;
  }
  texCache.set(key, tex);
  return tex;
}
/** Small deterministic random so a pattern is the same on every phone. */
function prng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
/** Draw a shape on the tile and its wrapped copies so the texture repeats without seams. */
function wrapDraw(x, n, cx, cy, r, fn) {
  for (const dx of [-n, 0, n]) for (const dy of [-n, 0, n]) if (cx + dx > -r && cx + dx < n + r && cy + dy > -r && cy + dy < n + r) fn(cx + dx, cy + dy);
}

const PATTERNS = {
  neon(x, n, st) {
    x.fillStyle = st.color; x.fillRect(0, 0, n, n);
    x.strokeStyle = `${st.glow}55`; x.lineWidth = 2;
    for (let i = -n; i < n * 2; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + n, n); x.stroke(); }
    x.strokeStyle = `${st.glow}22`; x.lineWidth = 6;
    for (let i = -n; i < n * 2; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + n, n); x.stroke(); }
  },
  camo(x, n, st) {
    x.fillStyle = st.color; x.fillRect(0, 0, n, n);
    const r = prng(7);
    for (const col of ['#6b6b3a', st.camo, '#2a2116', '#7d7a4e']) {
      x.fillStyle = col;
      for (let i = 0; i < 9; i += 1) {
        const cx = r() * n; const cy = r() * n; const rad = 8 + r() * 16;
        wrapDraw(x, n, cx, cy, rad * 2, (px, py) => { x.beginPath(); for (let a = 0; a < 7; a += 1) { const ang = (a / 7) * Math.PI * 2; const rr = rad * (0.6 + r() * 0.6); x.lineTo(px + Math.cos(ang) * rr * 1.4, py + Math.sin(ang) * rr); } x.closePath(); x.fill(); });
      }
    }
  },
  carbon(x, n, st) {
    x.fillStyle = '#16171a'; x.fillRect(0, 0, n, n);
    const s = n / 8;
    for (let i = 0; i < 8; i += 1) {
      for (let j = 0; j < 8; j += 1) {
        const horiz = (i + j) % 2 === 0;
        const gr = horiz ? x.createLinearGradient(i * s, j * s, i * s, j * s + s) : x.createLinearGradient(i * s, j * s, i * s + s, j * s);
        gr.addColorStop(0, '#1d1f23'); gr.addColorStop(0.5, '#4a4e56'); gr.addColorStop(1, '#1d1f23');
        x.fillStyle = gr; x.fillRect(i * s + 1, j * s + 1, s - 2, s - 2);
      }
    }
    x.fillStyle = `${st.glow}66`; x.fillRect(0, n / 2 - 1, n, 2);
  },
  crystal(x, n, st) {
    x.fillStyle = st.color; x.fillRect(0, 0, n, n);
    const r = prng(11);
    for (let i = 0; i < 60; i += 1) {
      const cx = r() * n; const cy = r() * n; const s = 6 + r() * 18;
      const l = 70 + r() * 28;
      x.fillStyle = `hsla(${195 + r() * 20}, 90%, ${l}%, ${0.35 + r() * 0.4})`;
      wrapDraw(x, n, cx, cy, s * 2, (px, py) => { x.beginPath(); x.moveTo(px, py - s); x.lineTo(px + s * 0.8, py + s * 0.6); x.lineTo(px - s * 0.7, py + s * 0.4); x.closePath(); x.fill(); });
    }
    x.strokeStyle = '#ffffffaa'; x.lineWidth = 1;
    for (let i = 0; i < 14; i += 1) { const a = r() * n; const b = r() * n; x.beginPath(); x.moveTo(a, b); x.lineTo(a + (r() - 0.5) * 50, b + (r() - 0.5) * 50); x.stroke(); }
  },
  gold(x, n, st) {
    const gr = x.createLinearGradient(0, 0, 0, n);
    gr.addColorStop(0, '#f3cf5a'); gr.addColorStop(0.5, st.color); gr.addColorStop(1, '#f6d873');
    x.fillStyle = gr; x.fillRect(0, 0, n, n);
    const r = prng(5);
    for (let i = 0; i < 140; i += 1) { x.fillStyle = r() < 0.5 ? '#fff4c240' : '#8a5f0a30'; x.fillRect(0, r() * n, n, 1); }
    x.strokeStyle = '#8a5f0a55'; x.lineWidth = 2;
    for (let i = 0; i < 4; i += 1) { x.beginPath(); x.arc(n / 2, n / 2, 14 + i * 14, 0, Math.PI * 2); x.stroke(); }
  },
  galaxy(x, n) {
    x.fillStyle = '#0b0820'; x.fillRect(0, 0, n, n);
    const r = prng(23);
    for (const col of ['#3a1a7a', '#1d3a8a', '#7a2a8a', '#2a1060']) {
      for (let i = 0; i < 4; i += 1) {
        const cx = r() * n; const cy = r() * n; const rad = 20 + r() * 30;
        wrapDraw(x, n, cx, cy, rad, (px, py) => { const g = x.createRadialGradient(px, py, 0, px, py, rad); g.addColorStop(0, `${col}cc`); g.addColorStop(1, `${col}00`); x.fillStyle = g; x.fillRect(px - rad, py - rad, rad * 2, rad * 2); });
      }
    }
  },
  galaxyStars(x, n) {
    x.fillStyle = '#000'; x.fillRect(0, 0, n, n);
    const r = prng(31);
    for (let i = 0; i < 70; i += 1) { const s = r() < 0.15 ? 2 : 1; x.fillStyle = r() < 0.3 ? '#d6c2ff' : '#ffffff'; x.fillRect(Math.floor(r() * n), Math.floor(r() * n), s, s); }
    for (let i = 0; i < 4; i += 1) { const cx = r() * n; const cy = r() * n; x.fillStyle = '#ffffff'; x.fillRect(cx - 4, cy, 9, 1); x.fillRect(cx, cy - 4, 1, 9); }
  },
  dragon(x, n) {
    // overlapping scales, dark crimson with gold rims (an original pattern, drawn in code)
    x.fillStyle = '#2a0303'; x.fillRect(0, 0, n, n);
    const s = n / 4;
    for (let row = -1; row < 9; row += 1) {
      for (let col = -1; col < 5; col += 1) {
        const cx = col * s + (row % 2 ? s / 2 : 0) + s / 2;
        const cy = row * (s / 2);
        const g = x.createRadialGradient(cx, cy - s * 0.2, 2, cx, cy, s * 0.62);
        g.addColorStop(0, '#c0241a'); g.addColorStop(0.7, '#6a0808'); g.addColorStop(1, '#2a0303');
        x.fillStyle = g;
        x.beginPath(); x.arc(cx, cy, s * 0.55, 0, Math.PI); x.closePath(); x.fill();
        x.strokeStyle = '#e0a030'; x.lineWidth = 2;
        x.beginPath(); x.arc(cx, cy, s * 0.55, 0.15, Math.PI - 0.15); x.stroke();
      }
    }
  },
  dragonGlow(x, n) {
    // ember lines between the scales + hot spots: used as the emissive map, scrolled to "flow"
    x.fillStyle = '#000'; x.fillRect(0, 0, n, n);
    const s = n / 4;
    for (let row = -1; row < 9; row += 1) {
      for (let col = -1; col < 5; col += 1) {
        const cx = col * s + (row % 2 ? s / 2 : 0) + s / 2;
        const cy = row * (s / 2);
        x.strokeStyle = '#ffb347'; x.lineWidth = 2.5;
        x.beginPath(); x.arc(cx, cy, s * 0.55, 0.2, Math.PI - 0.2); x.stroke();
      }
    }
    const r = prng(3);
    for (let i = 0; i < 10; i += 1) { const cx = r() * n; const cy = r() * n; const g = x.createRadialGradient(cx, cy, 0, cx, cy, 10); g.addColorStop(0, '#ffd27a'); g.addColorStop(1, '#ffd27a00'); x.fillStyle = g; x.fillRect(cx - 10, cy - 10, 20, 20); }
  },
};
function patternTex(name, st) { return canvasTex(`${name}|${st ? st.color : ''}`, (x, n) => PATTERNS[name](x, n, st || {})); }

// ---------------------------------------------------------------- materials (cached per kind + skin)
const DEFAULT = {
  body: '#2b2d31', metal: '#1c1d20', grip: '#141414', wood: '#8a4b22', glass: '#5d8fc4', accent: null, mag: '#232427',
};
const WEAPON_DEFAULT = {
  knife: { body: '#c9ced6' }, grenade: { mag: '#3d4a2a' }, bazooka: { body: '#4a5a32', mag: '#5b5f63' }, glove: { body: '#b3261e' },
};
const matCache = new Map();
const animated = []; // { mat, kind: 'naga' | 'galaxy' | 'pulse', base }

function material(kind, weaponId, skin) {
  const key = `${kind}|${weaponId}|${skin ? skin.style : ''}`;
  if (matCache.has(key)) return matCache.get(key);
  const def = { ...DEFAULT, ...(WEAPON_DEFAULT[weaponId] || {}) };
  let m;
  const skinned = skin && (kind === 'body' || kind === 'wood' || kind === 'mag');
  if (kind === 'glass') m = new THREE.MeshPhongMaterial({ color: def.glass, shininess: 90, specular: '#ffffff', emissive: '#10243a' });
  else if (kind === 'accent') {
    if (skin && skin.glow) {
      m = new THREE.MeshBasicMaterial({ color: skin.glow });
      if (skin.fx >= 2) animated.push({ mat: m, kind: 'pulse', base: new THREE.Color(skin.glow), speed: skin.fx === 3 ? 5 : 2.2 });
    } else m = material('metal', weaponId, skin && skin.style === 'emas' ? skin : null);
  } else if (skinned) {
    const st = skin;
    const map = patternTex(st.pattern, st);
    if (st.pattern === 'gold' || st.pattern === 'crystal') {
      m = new THREE.MeshPhongMaterial({ color: '#ffffff', map, shininess: st.pattern === 'gold' ? 70 : 110, specular: st.pattern === 'gold' ? '#ffe9a0' : '#e8fbff', emissive: st.pattern === 'crystal' ? '#0c2a3a' : '#2a1a00' });
    } else if (st.pattern === 'galaxy') {
      const stars = canvasTex('galaxyStars', (x, n) => PATTERNS.galaxyStars(x, n));
      m = new THREE.MeshLambertMaterial({ color: '#ffffff', map, emissive: '#ffffff', emissiveMap: stars ? stars.clone() : null, emissiveIntensity: 0.8 });
      if (m.emissiveMap) { m.emissiveMap.needsUpdate = true; m.emissiveMap.wrapS = m.emissiveMap.wrapT = THREE.RepeatWrapping; }
      animated.push({ mat: m, kind: 'galaxy' });
    } else if (st.pattern === 'dragon') {
      const glowMap = canvasTex('dragonGlow', (x, n) => PATTERNS.dragonGlow(x, n));
      m = new THREE.MeshPhongMaterial({ color: '#ffffff', map: map ? map.clone() : null, shininess: 60, specular: '#ffb070', emissive: '#ff6a10', emissiveMap: glowMap ? glowMap.clone() : null, emissiveIntensity: 1 });
      for (const t of [m.map, m.emissiveMap]) if (t) { t.needsUpdate = true; t.wrapS = t.wrapT = THREE.RepeatWrapping; }
      animated.push({ mat: m, kind: 'naga' });
    } else {
      m = new THREE.MeshLambertMaterial({ color: '#ffffff', map });
    }
  } else if (kind === 'metal' && skin && skin.style === 'emas') {
    m = new THREE.MeshPhongMaterial({ color: '#b8861b', shininess: 80, specular: '#fff0b0' });
  } else if (kind === 'metal' && skin && skin.style === 'naga') {
    m = new THREE.MeshPhongMaterial({ color: '#2b1a12', shininess: 70, specular: '#ffb070', emissive: '#3a0d00' });
  } else if (kind === 'metal' || kind === 'body') {
    m = new THREE.MeshPhongMaterial({ color: def[kind], shininess: 45, specular: '#555a60' });
  } else {
    m = new THREE.MeshLambertMaterial({ color: def[kind] || '#222' });
  }
  matCache.set(key, m);
  return m;
}

let fxTime = 0;
/** Animate the top-tier skins once per frame (shared materials, so this costs the same for 1 or 50 guns). */
export function tickWeaponFx(dt) {
  fxTime += dt;
  const t = fxTime;
  for (const a of animated) {
    const m = a.mat;
    if (a.kind === 'naga') {
      // flowing scales + pulsing embers
      if (m.map) m.map.offset.y = (t * 0.12) % 1;
      if (m.emissiveMap) m.emissiveMap.offset.y = (t * 0.12) % 1;
      m.emissiveIntensity = 0.75 + Math.sin(t * 4.2) * 0.35 + Math.sin(t * 11.3) * 0.1;
    } else if (a.kind === 'galaxy') {
      if (m.emissiveMap) { m.emissiveMap.offset.x = (t * 0.03) % 1; m.emissiveMap.offset.y = (t * 0.05) % 1; }
      m.emissiveIntensity = 0.6 + Math.sin(t * 2.7) * 0.3;
    } else if (a.kind === 'pulse') {
      const k = 0.7 + Math.sin(t * a.speed) * 0.3;
      m.color.copy(a.base).multiplyScalar(0.55 + k * 0.6);
    }
  }
}

// ---------------------------------------------------------------- building a model
const sweepGeo = new THREE.TorusGeometry(1, 0.08, 4, 12);
/**
 * A model for weaponId with skin (catalog WEAPON_SKINS entry or null). Returns { group, mag, slide, sweep,
 * def } where mag / slide are the moving parts (Groups, positioned in weapon space) and sweep is the
 * reload glow ring for the top skins. Only Mesh objects are created; geometry and materials are shared.
 */
export function buildWeapon(weaponId, skin = null) {
  const id = MODELS[weaponId] ? weaponId : 'pistol';
  const def = MODELS[id];
  const group = new THREE.Group();
  const mag = new THREE.Group();
  const slide = new THREE.Group();
  group.add(mag, slide);
  for (const part of geometriesFor(id)) {
    const mesh = new THREE.Mesh(part.geometry, material(part.kind, id, skin));
    mesh.castShadow = id !== 'glove';
    (part.group === 'mag' ? mag : part.group === 'slide' ? slide : group).add(mesh);
  }
  let sweep = null;
  if (skin && skin.fx >= 2 && skin.glow) {
    sweep = new THREE.Mesh(sweepGeo, material('accent', id, skin));
    sweep.visible = false;
    group.add(sweep);
  }
  return { group, mag, slide, sweep, def, id };
}

/** Colours a skin gives its shots (muzzle flash, tracer, impact). null = the normal look. */
export function shotLook(skin) {
  if (!skin) return null;
  if (skin.fx >= 3) return { flash: [1, 0.55, 0.12], tracer: [1, 0.45, 0.08], spark: [1, 0.6, 0.15], end: [0.9, 0.1, 0.02], fire: true, fx: 3 };
  if (skin.fx >= 2) return { flash: [0.75, 0.55, 1], tracer: [0.7, 0.45, 1], spark: [0.85, 0.7, 1], end: [0.4, 0.2, 0.9], fire: false, fx: 2 };
  return null;
}

// ember aura: effects.js registers the emitter (keeps this file free of the effects pools)
let auraEmitter = null;
export function setAuraEmitter(fn) { auraEmitter = fn; }
export function emitAura(x, y, z, fx) { if (auraEmitter && weaponFx.high) auraEmitter(x, y, z, fx); }
