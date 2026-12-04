// Pilih Karakter: gender, skin, hair, outfit (+ sleeve / pants length) and colours, with a rotating
// 3D preview. Shown after a new account is made (no saved look yet) and from "Ubah Karakter".
import * as THREE from 'three';
import { Human } from './human.js';
import { play } from './audio.js';
import { tr } from './i18n.js';
import {
  OUTFITS, SKIN_TONES, HAIR_COLORS, TOP_COLORS, PANTS_COLORS, DEFAULT_APPEARANCE,
  normalizeAppearance, randomAppearance, fitOutfit, loadLocalAppearance, saveLocalAppearance,
} from './appearance.js';

const $ = (id) => document.getElementById(id);

/** Open the picker. after(look) runs once the player pressed Simpan (or closed it). */
export function showCharacter(game, after, { first = false } = {}) {
  const on = game.online;
  const start = normalizeAppearance((on && on.profile && on.profile.look) || loadLocalAppearance()) || { ...DEFAULT_APPEARANCE };
  let a = { ...start };
  let box = $('charpick');
  if (!box) {
    box = document.createElement('div');
    box.id = 'charpick';
    box.className = 'screen';
    document.body.appendChild(box);
  }
  box.classList.remove('hidden');
  box.innerHTML = `<div class="panel cp-panel">
    <div class="panel-head">${tr('Choose Character', 'Pilih Karakter')}</div>
    <div class="cp-body">
      <div class="cp-view"><canvas id="cp-canvas"></canvas><p class="note small">${tr('Drag to turn', 'Geser buat muter')}</p></div>
      <div class="cp-opts" id="cp-opts"></div>
    </div>
    <p class="note" id="cp-msg">${first ? tr('Welcome! Make your own look first. You can change it later for free.', 'Selamat datang! Bikin tampilanmu dulu. Nanti bisa diubah lagi gratis.') : ''}</p>
    <div class="cp-actions">
      <button id="cp-rand">${tr('Random', 'Acak')}</button>
      <button id="cp-save" class="acc-big">${tr('Save', 'Simpan')}</button>
      ${first ? '' : `<button id="cp-cancel">${tr('Cancel', 'Batal')}</button>`}
    </div>
  </div>`;

  // ---- preview: its own small renderer + scene
  const canvas = $('cp-canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(34, 1, 0.1, 50);
  cam.position.set(0, 1.25, 3.7);
  cam.lookAt(0, 1.0, 0);
  scene.add(new THREE.HemisphereLight('#ffe9ff', '#2a1440', 1.4));
  const sun = new THREE.DirectionalLight('#ffffff', 1.4);
  sun.position.set(2, 4, 3);
  scene.add(sun);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(0.9, 24), new THREE.MeshBasicMaterial({ color: '#ff4fd8', transparent: true, opacity: 0.25 }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const body = new Human(scene, 'player', 0, 0);
  const size = () => {
    const w = canvas.clientWidth || 220;
    const h = canvas.clientHeight || 280;
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
  };
  let spin = 0.35;
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => { drag = e.clientX; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { if (drag !== null) { spin += (e.clientX - drag) * 0.012; drag = e.clientX; } });
  canvas.addEventListener('pointerup', () => { drag = null; });
  let alive = true;
  let last = performance.now();
  const loop = (now) => {
    if (!alive) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (drag === null) spin += dt * 0.35;
    body.heading = spin;
    body.speed = 0;
    body.animate(dt);
    body.sync();
    renderer.render(scene, cam);
    requestAnimationFrame(loop);
  };
  size();
  window.addEventListener('resize', size);
  requestAnimationFrame(loop);
  const close = () => {
    alive = false;
    window.removeEventListener('resize', size);
    renderer.dispose();
    box.classList.add('hidden');
    box.innerHTML = '';
  };

  // ---- option rows
  const L = (pair) => tr(pair[0], pair[1]);
  const opts = $('cp-opts');
  const row = (label, items, cur, pick, swatch = false) => {
    const r = document.createElement('div');
    r.className = 'cp-row';
    r.innerHTML = `<div class="cp-label">${label}</div>`;
    const wrap = document.createElement('div');
    wrap.className = swatch ? 'cp-choices sw' : 'cp-choices';
    items.forEach(([val, text], i) => {
      const b = document.createElement('button');
      b.className = val === cur ? 'on' : '';
      if (swatch) { b.style.background = text; b.setAttribute('aria-label', `${label} ${i + 1}`); } else b.textContent = text;
      b.addEventListener('click', () => { play('click'); pick(val); spin = 0.35; render(); });
      wrap.appendChild(b);
    });
    r.appendChild(wrap);
    opts.appendChild(r);
  };
  const render = () => {
    a = normalizeAppearance(fitOutfit(a)) || { ...DEFAULT_APPEARANCE };
    body.setAppearance(a);
    opts.innerHTML = '';
    row(tr('Gender', 'Jenis kelamin'), [['l', tr('Male', 'Laki-laki')], ['p', tr('Female', 'Perempuan')]], a.g, (v) => { a.g = v; });
    row(tr('Skin colour', 'Warna kulit'), SKIN_TONES.map((c, i) => [i, c]), a.skin, (v) => { a.skin = v; }, true);
    row(tr('Hair colour', 'Warna rambut'), HAIR_COLORS.map((c, i) => [i, c]), a.hair, (v) => { a.hair = v; }, true);
    const outfits = OUTFITS[a.g];
    row(tr('Top', 'Baju'), outfits.map((o) => [o.id, L(o.name)]), a.top, (v) => { a.top = v; const o = outfits.find((x) => x.id === v); a.sleeve = o.sleeves[0]; });
    const o = outfits.find((x) => x.id === a.top);
    if (o.sleeves.length > 1) row(tr('Sleeves', 'Lengan'), o.sleeves.map((s) => [s, s === 'panjang' ? tr('Long', 'Panjang') : tr('Short', 'Pendek')]), a.sleeve, (v) => { a.sleeve = v; });
    row(tr('Top colour', 'Warna baju'), TOP_COLORS.map((c, i) => [i, c]), a.topColor, (v) => { a.topColor = v; }, true);
    row(tr('Pants', 'Celana'), [['panjang', tr('Long', 'Panjang')], ['pendek', tr('Short', 'Pendek')]], a.pants, (v) => { a.pants = v; });
    row(tr('Pants colour', 'Warna celana'), PANTS_COLORS.map((c, i) => [i, c]), a.pantsColor, (v) => { a.pantsColor = v; }, true);
  };
  render();

  const msg = $('cp-msg');
  $('cp-rand').addEventListener('click', () => { play('click'); a = randomAppearance(); render(); });
  if ($('cp-cancel')) $('cp-cancel').addEventListener('click', () => { play('click'); close(); if (after) after(null); });
  $('cp-save').addEventListener('click', async () => {
    play('click');
    const look = normalizeAppearance(a);
    saveLocalAppearance(look);
    if (on && on.token && on.profile) {
      msg.textContent = tr('Saving...', 'Menyimpan...');
      msg.className = 'note';
      try {
        const j = await on.saveAppearance(look);
        if (j && j.profile) on.setProfile(j.profile);
      } catch (e) {
        play('fail');
        msg.textContent = e.message || tr('Could not save, try again', 'Gagal menyimpan, coba lagi');
        msg.className = 'note err';
        return;
      }
    }
    if (game.player) game.player.body.setAppearance(look);
    play('cash');
    close();
    if (game.hud) game.hud.feed(tr('Character saved', 'Karakter tersimpan'));
    if (after) after(look);
  });
}
