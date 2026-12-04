// Skin shop 3D preview (v1.4.1): one small WebGL renderer that shows the chosen weapon + skin turning
// slowly. Naga gets a showcase loop (glow sweep along the gun, ember pulse light, flame flash at the
// muzzle). Created when the Skin Senjata tab opens, disposed when the shop closes or the tab changes.
import * as THREE from 'three';
import { buildWeapon, tickWeaponFx } from './weaponmodels.js';

const FLASH_GEO = new THREE.SphereGeometry(1, 8, 6);

export class SkinPreview {
  constructor(width = 300, height = 170) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'skin-preview';
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(width, height, false);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, width / height, 0.05, 20);
    this.scene.add(new THREE.HemisphereLight('#dfe8ff', '#3a2a40', 1.6));
    const key = new THREE.DirectionalLight('#ffffff', 2.2);
    key.position.set(1.5, 2, 2.5);
    this.scene.add(key);
    this.ember = new THREE.PointLight('#ff7a1a', 0, 3);
    this.scene.add(this.ember);
    this.flashMat = new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    this.flash = new THREE.Mesh(FLASH_GEO, this.flashMat);
    this.scene.add(this.flash);
    this.pivot = new THREE.Group();
    this.scene.add(this.pivot);
    this.time = 0;
    this.last = performance.now();
    this.key = '';
    this.alive = true;
    const loop = () => {
      if (!this.alive) return;
      this.raf = requestAnimationFrame(loop);
      this.frame();
    };
    loop();
  }

  /** Show weaponId with skin (catalog entry or null). */
  show(weaponId, skin) {
    const key = `${weaponId}|${skin ? skin.id : ''}`;
    if (key === this.key) return;
    this.key = key;
    this.skin = skin;
    this.pivot.clear(); // meshes share cached geometry/materials, nothing to dispose per model
    const m = buildWeapon(weaponId === 'fists' ? 'glove' : weaponId, skin);
    this.model = m;
    // frame the gun itself (the reload glow ring is a big hidden torus: keep it out of the bounds)
    if (m.sweep) m.group.remove(m.sweep);
    const box = new THREE.Box3().setFromObject(m.group, true);
    if (m.sweep) m.group.add(m.sweep);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    m.group.position.sub(center);
    this.pivot.add(m.group);
    const r = Math.max(size.x, size.y, size.z, 0.12);
    this.radius = r;
    this.camera.position.set(0, r * 0.3, r * 1.9);
    this.camera.lookAt(0, 0, 0);
    this.muzzle = new THREE.Vector3(m.def.muzzle ? m.def.muzzle[0] : 0, m.def.muzzle ? m.def.muzzle[1] : 0, m.def.muzzle ? m.def.muzzle[2] : r / 2).sub(center);
    this.time = 0;
  }

  frame() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    tickWeaponFx(dt * 0.5); // the game is paused in the shop; keep the skin animations alive
    this.pivot.rotation.y = Math.sin(this.time * 0.6) * 1.1 + Math.PI / 2;
    this.pivot.rotation.x = Math.sin(this.time * 0.4) * 0.12;
    const fx = this.skin ? this.skin.fx : 0;
    const m = this.model;
    // showcase: every 3 s a glow sweep runs down the gun, then a flame flash at the muzzle (Naga)
    const cyc = this.time % 3;
    if (m && m.sweep && fx >= 2) {
      const k = Math.min(1, cyc / 0.9);
      m.sweep.visible = cyc < 0.9;
      const len = m.def.length || this.radius;
      m.sweep.position.set(0, 0, (m.def.muzzle ? m.def.muzzle[2] : len / 2) - k * len);
      m.sweep.scale.setScalar((m.def.width || 0.06) * 1.3);
    }
    if (fx >= 3) {
      this.ember.intensity = 1.2 + Math.sin(this.time * 5) * 0.6 + (cyc > 1 && cyc < 1.25 ? 6 : 0);
      this.ember.position.set(0, this.radius * 0.3, this.radius * 0.6);
      const f = cyc > 1 && cyc < 1.25 ? 1 - (cyc - 1) / 0.25 : 0;
      this.flashMat.opacity = f * 0.9;
      this.flash.scale.setScalar(0.02 + f * this.radius * 0.18);
      this.flash.position.copy(this.muzzle).applyEuler(this.pivot.rotation);
    } else {
      this.ember.intensity = fx >= 2 ? 0.6 + Math.sin(this.time * 3) * 0.3 : 0;
      this.ember.color.set(fx >= 2 ? '#9a6bff' : '#ff7a1a');
      this.ember.position.set(0, this.radius * 0.3, this.radius * 0.6);
      this.flashMat.opacity = 0;
    }
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.alive = false;
    cancelAnimationFrame(this.raf);
    this.pivot.clear();
    this.flashMat.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}
