// Visual effects: smoke, fire, sparks, blood, muzzle flashes, bullet tracers and explosions.
// v1.4.1 weapons: pooled muzzle-flash meshes, travelling coloured tracers, ejected shell casings and bullet
// hole / scorch decals (InstancedMesh, capped ring buffers), grenade arc preview, rocket smoke, skin effects
// (Naga fire, Galaksi stars) and the Naga kill flame. Nothing is allocated per shot except pool entries.
import * as THREE from 'three';
import { tickWeaponFx, setAuraEmitter, weaponFx } from './weaponmodels.js';

function starTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.25, '#ffffffcc'); g.addColorStop(1, '#ffffff00');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  x.fillStyle = '#ffffff';
  for (let i = 0; i < 6; i += 1) { x.save(); x.translate(32, 32); x.rotate((i / 6) * Math.PI * 2); x.beginPath(); x.moveTo(-3, 0); x.lineTo(0, -31); x.lineTo(3, 0); x.fill(); x.restore(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function holeTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 30);
  g.addColorStop(0, '#000000ff'); g.addColorStop(0.22, '#0a0a0aee'); g.addColorStop(0.35, '#2a2622aa'); g.addColorStop(0.7, '#3a342e33'); g.addColorStop(1, '#00000000');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  x.strokeStyle = '#1a1816aa'; x.lineWidth = 1.2;
  for (let i = 0; i < 7; i += 1) { const a = (i / 7) * Math.PI * 2 + i; x.beginPath(); x.moveTo(32 + Math.cos(a) * 6, 32 + Math.sin(a) * 6); x.lineTo(32 + Math.cos(a) * (14 + (i % 3) * 5), 32 + Math.sin(a) * (14 + (i % 3) * 5)); x.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const tq = new THREE.Quaternion();
const tv = new THREE.Vector3();
const tn = new THREE.Vector3();
const tm = new THREE.Matrix4();
const ts = new THREE.Vector3();
const ZAXIS = new THREE.Vector3(0, 0, 1);
const te = new THREE.Euler();
const tq2 = new THREE.Quaternion();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const WHITE = [1, 0.9, 0.6];

const VERT = `attribute float size; attribute vec4 tint; varying vec4 vTint;
void main(){ vTint = tint; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * (420.0 / -mv.z); gl_Position = projectionMatrix * mv; }`;
const FRAG = `varying vec4 vTint; void main(){ vec2 p = gl_PointCoord - 0.5; float d = length(p); if (d > 0.5) discard; float a = smoothstep(0.5, 0.15, d); gl_FragColor = vec4(vTint.rgb, vTint.a * a); }`;

const TRACERS = 48;
const SHELLS = 40;
const DECALS = 96;
const ARC = 40;

class ParticlePool {
  constructor(scene, capacity, additive) {
    this.capacity = capacity;
    this.items = [];
    this.pos = new Float32Array(capacity * 3);
    this.size = new Float32Array(capacity);
    this.tint = new Float32Array(capacity * 4);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geometry.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    geometry.setAttribute('tint', new THREE.BufferAttribute(this.tint, 4));
    this.geometry = geometry;
    const material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  emit(p) {
    if (this.items.length >= this.capacity) this.items.shift();
    this.items.push({ ...p, age: 0 });
  }

  update(dt) {
    const alive = [];
    for (const p of this.items) {
      p.age += dt;
      if (p.age >= p.life) continue;
      p.vy -= (p.gravity ?? 0) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.drag) { p.vx *= 1 - p.drag * dt; p.vy *= 1 - p.drag * dt; p.vz *= 1 - p.drag * dt; }
      alive.push(p);
    }
    this.items = alive;
    for (let i = 0; i < this.capacity; i += 1) {
      const p = this.items[i];
      if (!p) { this.size[i] = 0; this.tint[i * 4 + 3] = 0; continue; }
      const t = p.age / p.life;
      this.pos[i * 3] = p.x;
      this.pos[i * 3 + 1] = p.y;
      this.pos[i * 3 + 2] = p.z;
      this.size[i] = p.size * (1 + (p.grow ?? 0) * t);
      const c = p.color;
      const e = p.endColor ?? c;
      this.tint[i * 4] = c[0] + (e[0] - c[0]) * t;
      this.tint[i * 4 + 1] = c[1] + (e[1] - c[1]) * t;
      this.tint[i * 4 + 2] = c[2] + (e[2] - c[2]) * t;
      this.tint[i * 4 + 3] = p.alpha * (1 - t);
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.size.needsUpdate = true;
    this.geometry.attributes.tint.needsUpdate = true;
  }
}

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.smoke = new ParticlePool(scene, 500, false);
    this.glow = new ParticlePool(scene, 600, true);
    this.tracerGeo = new THREE.BufferGeometry();
    this.tracerPos = new Float32Array(TRACERS * 6);
    this.tracerCol = new Float32Array(TRACERS * 6);
    this.tracerGeo.setAttribute('position', new THREE.BufferAttribute(this.tracerPos, 3));
    this.tracerGeo.setAttribute('color', new THREE.BufferAttribute(this.tracerCol, 3));
    this.tracers = [];
    this.tracerLines = new THREE.LineSegments(this.tracerGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.tracerLines.frustumCulled = false;
    scene.add(this.tracerLines);
    this.buildWeaponFx(scene);
    this.flash = new THREE.PointLight('#ffb35c', 0, 14, 1.6);
    scene.add(this.flash);
    this.boom = new THREE.PointLight('#ff7a2e', 0, 60, 1.4);
    scene.add(this.boom);
    this.shake = 0;
  }

  buildWeaponFx(scene) {
    const star = starTexture();
    // muzzle flashes: three crossed quads per flash, 6 in the pool (each with its own colour)
    const q = new THREE.PlaneGeometry(1, 1);
    const parts = [];
    for (const r of [0, Math.PI / 2]) { const g = q.clone(); g.rotateY(Math.PI / 2); g.rotateZ(r); g.translate(0, 0, 0.5); parts.push(g); }
    const front = q.clone(); front.scale(0.9, 0.9, 1); parts.push(front);
    const pos = []; const uv = [];
    for (const g of parts) { const n = g.toNonIndexed(); pos.push(...n.attributes.position.array); uv.push(...n.attributes.uv.array); }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    fg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.flashes = [];
    for (let i = 0; i < 6; i += 1) {
      const mesh = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ map: star, color: '#ffd27a', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.flashes.push({ mesh, life: 0 });
    }
    this.flashNext = 0;
    // shell casings
    this.shellMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0065, 0.0065, 0.034, 6).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#ffffff' }), SHELLS);
    this.shellMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shellMesh.frustumCulled = false;
    this.shells = [];
    for (let i = 0; i < SHELLS; i += 1) { this.shellMesh.setMatrixAt(i, ZERO); this.shellMesh.setColorAt(i, new THREE.Color('#d9a441')); this.shells.push({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, spin: 0, life: 0, s: 1 }); }
    this.shellNext = 0;
    scene.add(this.shellMesh);
    this.brass = new THREE.Color('#d9a441');
    this.redShell = new THREE.Color('#b3261e');
    // bullet holes and scorch marks
    this.decalMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: holeTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), DECALS);
    this.decalMesh.frustumCulled = false;
    for (let i = 0; i < DECALS; i += 1) this.decalMesh.setMatrixAt(i, ZERO);
    this.decalNext = 0;
    scene.add(this.decalMesh);
    // grenade arc preview: a dotted line + landing ring
    this.arcPos = new Float32Array(ARC * 3);
    const ag = new THREE.BufferGeometry();
    ag.setAttribute('position', new THREE.BufferAttribute(this.arcPos, 3));
    this.arcGeo = ag;
    this.arcLine = new THREE.Points(ag, new THREE.PointsMaterial({ color: '#fff3c4', size: 0.12, transparent: true, opacity: 0.9, depthWrite: false }));
    this.arcLine.frustumCulled = false;
    this.arcLine.visible = false;
    this.arcRing = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.7, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffd166', transparent: true, opacity: 0.8, depthWrite: false }));
    this.arcRing.visible = false;
    scene.add(this.arcLine, this.arcRing);
    setAuraEmitter((x, y, z, fx) => this.aura(x, y, z, fx));
  }

  /**
   * Muzzle flash at (x, y, z) pointing along dir (unit vector or null), size by weapon, look = skin colours
   * (weaponmodels.shotLook) or null.
   */
  muzzle(x, y, z, dir = null, size = 1, look = null) {
    const c = look ? look.flash : WHITE;
    this.flash.position.set(x, y, z);
    this.flash.color.setRGB(c[0], c[1] * 0.8 + 0.1, c[2] * 0.6 + 0.1);
    this.flash.intensity = 30 * Math.min(2, size);
    const f = this.flashes[this.flashNext];
    this.flashNext = (this.flashNext + 1) % this.flashes.length;
    f.mesh.position.set(x, y, z);
    if (dir) f.mesh.quaternion.setFromUnitVectors(ZAXIS, dir);
    f.mesh.rotateZ(Math.random() * Math.PI);
    const s = 0.36 * size * (0.85 + Math.random() * 0.3);
    f.mesh.scale.set(s, s, s * 1.6);
    f.mesh.material.color.setRGB(c[0], c[1], c[2]);
    f.mesh.visible = true;
    f.life = 0.06;
    const n = look && look.fire && weaponFx.high ? 8 : 3;
    for (let i = 0; i < n; i += 1) {
      const sp = look && look.fire ? 4 : 2;
      this.glow.emit({ x, y, z, vx: (dir ? dir.x * 4 : 0) + (Math.random() - 0.5) * sp, vy: (dir ? dir.y * 4 : 0) + Math.random() * 1.5, vz: (dir ? dir.z * 4 : 0) + (Math.random() - 0.5) * sp, life: look && look.fire ? 0.25 : 0.06, size: look && look.fire ? 0.22 : 0.5, grow: -0.5, color: c, endColor: look ? look.end : [1, 0.5, 0.1], alpha: 1 });
    }
  }

  /** A bullet streak that travels from a to b (coloured by the skin look). */
  tracer(ax, ay, az, bx, by, bz, look = null, speed = 340, len = 5) {
    const dist = Math.hypot(bx - ax, by - ay, bz - az);
    if (this.tracers.length >= TRACERS) this.tracers.shift();
    const c = look ? look.tracer : [1, 0.85, 0.55];
    this.tracers.push({ ax, ay, az, dx: (bx - ax) / (dist || 1), dy: (by - ay) / (dist || 1), dz: (bz - az) / (dist || 1), dist, head: Math.min(dist, 3), speed, len, c });
    if (look && weaponFx.high) {
      // fire (Naga) or stardust (Galaksi) left along the path
      const n = Math.min(8, Math.ceil(dist / 6));
      for (let i = 0; i < n; i += 1) {
        const t = Math.random() * Math.min(dist, 40);
        this.glow.emit({ x: ax + ((bx - ax) / (dist || 1)) * t, y: ay + ((by - ay) / (dist || 1)) * t, z: az + ((bz - az) / (dist || 1)) * t, vx: (Math.random() - 0.5) * 0.6, vy: look.fire ? 0.8 + Math.random() : (Math.random() - 0.5) * 0.4, vz: (Math.random() - 0.5) * 0.6, life: 0.35 + Math.random() * 0.25, size: look.fire ? 0.2 : 0.1, grow: -0.6, color: look.tracer, endColor: look.end, alpha: 0.9 });
      }
    }
  }

  sparks(x, y, z, count = 8, look = null) {
    const c = look ? look.spark : [1, 0.8, 0.35];
    const e = look ? look.end : [1, 0.3, 0.1];
    for (let i = 0; i < count; i += 1) {
      this.glow.emit({ x, y, z, vx: (Math.random() - 0.5) * 8, vy: Math.random() * 6, vz: (Math.random() - 0.5) * 8, gravity: 14, life: 0.35, size: 0.18, color: c, endColor: e, alpha: 1 });
    }
  }

  /** A bullet hitting a wall or the ground: sparks, dust, a hole; Naga adds a small fire puff. */
  impact(x, y, z, nx, ny, nz, look = null, hole = true) {
    this.sparks(x, y, z, look && look.fire ? 6 : 3, look);
    this.dust(x, y, z);
    if (look && look.fire && weaponFx.high) {
      for (let i = 0; i < 5; i += 1) this.glow.emit({ x: x + nx * 0.1, y: y + ny * 0.1, z: z + nz * 0.1, vx: nx * 1.5 + (Math.random() - 0.5), vy: ny * 1.5 + 1 + Math.random(), vz: nz * 1.5 + (Math.random() - 0.5), life: 0.4, size: 0.45, grow: -0.5, color: [1, 0.6, 0.15], endColor: [0.8, 0.1, 0.02], alpha: 0.9 });
    }
    if (hole) this.decal(x, y, z, nx, ny, nz, 0.13 + Math.random() * 0.05);
  }

  /** A dark mark flat on a surface (bullet hole, or a big scorch for explosions). Ring buffer of DECALS. */
  decal(x, y, z, nx, ny, nz, size) {
    tn.set(nx, ny, nz).normalize();
    tq.setFromUnitVectors(ZAXIS, tn);
    tm.makeRotationZ(Math.random() * Math.PI * 2);
    tq.multiply(tq2.setFromRotationMatrix(tm));
    tm.compose(tv.set(x + tn.x * 0.02, y + tn.y * 0.02, z + tn.z * 0.02), tq, ts.set(size, size, size));
    this.decalMesh.setMatrixAt(this.decalNext, tm);
    this.decalNext = (this.decalNext + 1) % DECALS;
    this.decalMesh.instanceMatrix.needsUpdate = true;
  }

  /** An empty casing flying out of the ejection port. */
  shell(x, y, z, dx, dy, dz, red = false) {
    const i = this.shellNext;
    this.shellNext = (this.shellNext + 1) % SHELLS;
    const sh = this.shells[i];
    const sp = 2 + Math.random() * 1.2;
    Object.assign(sh, { on: true, x, y, z, vx: dx * sp + (Math.random() - 0.5) * 0.5, vy: dy * sp + Math.random(), vz: dz * sp + (Math.random() - 0.5) * 0.5, rx: Math.random() * 6, ry: Math.random() * 6, spin: 15 + Math.random() * 15, life: 2.5, s: red ? 2.2 : 1 });
    this.shellMesh.setColorAt(i, red ? this.redShell : this.brass);
    this.shellMesh.instanceColor.needsUpdate = true;
  }

  /** Embers (Naga) or star motes (Galaksi) around a held skin. */
  aura(x, y, z, fx) {
    if (fx >= 3) this.glow.emit({ x, y, z, vx: (Math.random() - 0.5) * 0.4, vy: 0.5 + Math.random() * 0.7, vz: (Math.random() - 0.5) * 0.4, life: 0.5 + Math.random() * 0.4, size: 0.07 + Math.random() * 0.08, grow: -0.7, color: [1, 0.62, 0.18], endColor: [0.9, 0.12, 0.02], alpha: 1 });
    else this.glow.emit({ x, y, z, vx: (Math.random() - 0.5) * 0.2, vy: (Math.random() - 0.5) * 0.2, vz: (Math.random() - 0.5) * 0.2, life: 0.45, size: 0.06, grow: 0.5, color: [0.85, 0.75, 1], endColor: [0.5, 0.3, 1], alpha: 0.9 });
  }

  /** Naga kill: a short spiral of dragon fire rising from the spot. */
  dragonBurst(x, y, z) {
    const high = weaponFx.high;
    this.boom.position.set(x, y + 1.5, z);
    this.boom.color.set('#ff7a1a');
    this.boom.intensity = Math.max(this.boom.intensity, 120);
    const n = high ? 46 : 14;
    for (let i = 0; i < n; i += 1) {
      const t = i / n;
      const a = t * Math.PI * 6;
      const r = 0.5 + t * 0.4;
      this.glow.emit({ x: x + Math.cos(a) * r, y: y + 0.2 + t * 2.2, z: z + Math.sin(a) * r, vx: -Math.sin(a) * 2.5, vy: 1.6 + Math.random(), vz: Math.cos(a) * 2.5, drag: 1.5, life: 0.6 + Math.random() * 0.4, size: 0.55 + (1 - t) * 0.4, grow: -0.6, color: [1, 0.75, 0.25], endColor: [0.85, 0.1, 0.02], alpha: 1 });
    }
    if (high) {
      for (let i = 0; i < 20; i += 1) { const a = (i / 20) * Math.PI * 2; this.glow.emit({ x, y: y + 0.15, z, vx: Math.cos(a) * 5, vy: 0.3, vz: Math.sin(a) * 5, drag: 3, life: 0.5, size: 0.4, grow: -0.5, color: [1, 0.55, 0.12], endColor: [0.7, 0.05, 0.02], alpha: 1 }); }
      for (let i = 0; i < 8; i += 1) this.smoke.emit({ x: x + (Math.random() - 0.5), y: y + 1 + Math.random(), z: z + (Math.random() - 0.5), vx: 0, vy: 1.5, vz: 0, life: 1.5, size: 1, grow: 2, color: [0.2, 0.12, 0.1], alpha: 0.4 });
    }
  }

  /** Rocket exhaust: flame at the tail and a long smoke trail. */
  rocketTrail(x, y, z) {
    this.glow.emit({ x, y, z, vx: (Math.random() - 0.5) * 0.5, vy: (Math.random() - 0.5) * 0.5, vz: (Math.random() - 0.5) * 0.5, life: 0.12, size: 0.6, grow: -0.6, color: [1, 0.85, 0.45], endColor: [1, 0.35, 0.05], alpha: 1 });
    this.smoke.emit({ x, y, z, vx: (Math.random() - 0.5) * 0.4, vy: 0.3 + Math.random() * 0.3, vz: (Math.random() - 0.5) * 0.4, drag: 0.5, life: 1.8 + Math.random(), size: 0.55, grow: 3, color: [0.78, 0.76, 0.74], alpha: 0.55 });
  }

  /** Show the grenade arc preview (pts = flat array of x,y,z; n points), or hide it with n = 0. */
  showArc(pts, n) {
    this.arcLine.visible = n > 1;
    this.arcRing.visible = n > 1;
    if (n < 2) return;
    this.arcPos.fill(0);
    this.arcPos.set(pts.subarray(0, n * 3));
    this.arcGeo.setDrawRange(0, n);
    this.arcGeo.attributes.position.needsUpdate = true;
    this.arcRing.position.set(pts[(n - 1) * 3], Math.max(0.05, pts[(n - 1) * 3 + 1] + 0.05), pts[(n - 1) * 3 + 2]);
  }

  dust(x, y, z) {
    for (let i = 0; i < 3; i += 1) {
      this.smoke.emit({ x, y, z, vx: (Math.random() - 0.5), vy: 1 + Math.random(), vz: (Math.random() - 0.5), life: 0.7, size: 0.5, grow: 2, color: [0.75, 0.7, 0.62], alpha: 0.6 });
    }
  }

  blood(x, y, z) {
    for (let i = 0; i < 10; i += 1) {
      this.smoke.emit({ x, y, z, vx: (Math.random() - 0.5) * 4, vy: Math.random() * 3, vz: (Math.random() - 0.5) * 4, gravity: 12, life: 0.45, size: 0.22, color: [0.62, 0.02, 0.05], alpha: 0.95 });
    }
  }

  tireSmoke(x, z) {
    this.smoke.emit({ x: x + (Math.random() - 0.5), y: 0.3, z: z + (Math.random() - 0.5), vx: (Math.random() - 0.5), vy: 0.8, vz: (Math.random() - 0.5), life: 1.2, size: 1, grow: 2.5, color: [0.9, 0.9, 0.92], alpha: 0.35 });
  }

  carSmoke(x, y, z, fire) {
    this.smoke.emit({ x, y, z, vx: (Math.random() - 0.5) * 0.6, vy: 2 + Math.random(), vz: (Math.random() - 0.5) * 0.6, life: 2, size: 1.1, grow: 3, color: fire ? [0.2, 0.18, 0.18] : [0.55, 0.55, 0.58], alpha: 0.55 });
    if (fire) this.glow.emit({ x: x + (Math.random() - 0.5), y, z: z + (Math.random() - 0.5), vx: 0, vy: 2.5, vz: 0, life: 0.5, size: 1.2, grow: -0.5, color: [1, 0.6, 0.15], endColor: [0.9, 0.15, 0.05], alpha: 0.9 });
  }

  explosion(x, y, z) {
    this.boom.position.set(x, y + 2, z);
    this.boom.color.set('#ff7a2e');
    this.boom.intensity = 400;
    this.shake = Math.max(this.shake, 1);
    for (let i = 0; i < 70; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const s = 4 + Math.random() * 12;
      this.glow.emit({ x, y: y + 1, z, vx: Math.cos(a) * s, vy: 2 + Math.random() * 10, vz: Math.sin(a) * s, drag: 3, life: 0.6 + Math.random() * 0.5, size: 2.4, grow: 1, color: [1, 0.85, 0.45], endColor: [0.8, 0.15, 0.02], alpha: 1 });
    }
    for (let i = 0; i < 40; i += 1) {
      this.smoke.emit({ x: x + (Math.random() - 0.5) * 3, y: y + 1, z: z + (Math.random() - 0.5) * 3, vx: (Math.random() - 0.5) * 5, vy: 3 + Math.random() * 5, vz: (Math.random() - 0.5) * 5, drag: 1, life: 2.5 + Math.random() * 1.5, size: 3, grow: 2, color: [0.25, 0.22, 0.22], alpha: 0.7 });
    }
    this.sparks(x, y + 1, z, 30);
  }

  update(dt) {
    this.smoke.update(dt);
    this.glow.update(dt);
    this.flash.intensity = Math.max(0, this.flash.intensity - dt * 600);
    this.boom.intensity = Math.max(0, this.boom.intensity - dt * 500);
    this.shake = Math.max(0, this.shake - dt * 1.6);
    tickWeaponFx(dt);
    // travelling tracers
    let n = 0;
    for (const t of this.tracers) {
      const tail = Math.max(0, t.head - t.len);
      if (tail >= t.dist) { t.done = true; continue; }
      const head = Math.min(t.dist, t.head);
      const o = n * 6;
      this.tracerPos[o] = t.ax + t.dx * tail; this.tracerPos[o + 1] = t.ay + t.dy * tail; this.tracerPos[o + 2] = t.az + t.dz * tail;
      this.tracerPos[o + 3] = t.ax + t.dx * head; this.tracerPos[o + 4] = t.ay + t.dy * head; this.tracerPos[o + 5] = t.az + t.dz * head;
      this.tracerCol[o] = t.c[0] * 0.35; this.tracerCol[o + 1] = t.c[1] * 0.35; this.tracerCol[o + 2] = t.c[2] * 0.35;
      this.tracerCol[o + 3] = t.c[0]; this.tracerCol[o + 4] = t.c[1]; this.tracerCol[o + 5] = t.c[2];
      t.head += t.speed * dt;
      n += 1;
    }
    if (this.tracers.some((t) => t.done)) this.tracers = this.tracers.filter((t) => !t.done);
    this.tracerGeo.attributes.position.needsUpdate = true;
    this.tracerGeo.attributes.color.needsUpdate = true;
    this.tracerGeo.setDrawRange(0, n * 2);
    // muzzle flash meshes
    for (const f of this.flashes) if (f.mesh.visible && (f.life -= dt) <= 0) f.mesh.visible = false;
    // shell casings: fly, bounce, lie still, vanish
    let moved = false;
    for (let i = 0; i < SHELLS; i += 1) {
      const sh = this.shells[i];
      if (!sh.on) continue;
      moved = true;
      sh.life -= dt;
      if (sh.life <= 0) { sh.on = false; this.shellMesh.setMatrixAt(i, ZERO); continue; }
      sh.vy -= 9.8 * dt;
      sh.x += sh.vx * dt; sh.y += sh.vy * dt; sh.z += sh.vz * dt;
      if (sh.y < 0.01) {
        sh.y = 0.01;
        if (Math.abs(sh.vy) > 0.6) { sh.vy = -sh.vy * 0.35; sh.vx *= 0.55; sh.vz *= 0.55; sh.spin *= 0.5; } else { sh.vy = 0; sh.vx *= 0.8; sh.vz *= 0.8; sh.spin *= 0.8; sh.rx = Math.PI / 2; }
      }
      sh.ry += sh.spin * dt;
      if (sh.y > 0.011) sh.rx += sh.spin * dt;
      tq.setFromEuler(te.set(sh.rx, sh.ry, 0));
      tm.compose(tv.set(sh.x, sh.y, sh.z), tq, ts.set(sh.s, sh.s, sh.s * (sh.s > 1 ? 1.2 : 1)));
      this.shellMesh.setMatrixAt(i, tm);
    }
    if (moved) this.shellMesh.instanceMatrix.needsUpdate = true;
  }
}
