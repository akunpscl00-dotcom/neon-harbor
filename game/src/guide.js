// Panduan Misi (Bos, 4 Des 2026 19:27 WIB): an in-game mission guide for every player, easiest first.
//   - "Langkah Berikutnya": the next mission's goal step by step, where to go (gold beam in the world + gold
//     arrow on the minimap rim), and the Koin reward.
//   - "Semua Misi": the 50 Misi Online grouped Kerja (Mudah) -> Pekerjaan Kotor (Sulit) -> Perang Geng
//     (Paling Sulit), each done / next / locked.
//   - Offline (story mode) it guides through the story missions, then the jobs.
//   - New players (0 missions done) get a short walkthrough: move, car, guide, first job, Koin & shop.
// Opens when entering the game (unless the player turned that off), from the HUD button "Panduan" or key N.
// Display state is saved per account on the server (logged in) or in localStorage (offline / guest).
import * as THREE from 'three';
import { ONLINE_MISSIONS, OM_COUNT, OM_TIERS, OM_MILESTONE, omTier, omRewardRange, omWhere, findOM, omSteps } from './onlinemissions.js';
import { STORY } from './missions.js';
import { JOBS, SPOTS, jobPay } from './jobs.js';
import { makeMarker } from './places.js';
import { tr, t } from './i18n.js';
import { play } from './audio.js';

const LS_KEY = 'nh_guide';
const esc = (s) => String(s ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);
const num = (n) => Number(n || 0).toLocaleString('id-ID');
const koinRange = ([lo, hi]) => (lo === hi ? `${num(lo)} Koin` : `${num(lo)}–${num(hi)} Koin`);
const $ = (id) => document.getElementById(id);

/** Short type label for a mission row. */
function kindLabel(m) {
  if (m.kind === 'job') return JOBS[m.job].name;
  if (m.kind === 'heist') return tr('Bank robbery', 'Rampok Bank');
  if (m.kind === 'thugs') return tr(`Beat ${m.n} thugs`, `Hajar ${m.n} preman`);
  if (m.kind === 'escape') return tr(`Escape ${m.stars}-star police`, `Kabur polisi bintang ${m.stars}`);
  if (m.kind === 'geng') return tr(`Gang war: ${m.n} rivals`, `Perang geng: ${m.n} lawan`);
  const [a, b] = m.steps;
  return a.kind === 'geng' ? tr(`Gang war ${a.n} + escape ${b.stars}★`, `Perang geng ${a.n} + kabur ${b.stars}★`) : tr(`${a.n} thugs + escape ${b.stars}★`, `${a.n} preman + kabur ${b.stars}★`);
}

/** The mission brief in the chosen language (the data keeps the Indonesian one). */
function brief(m) {
  if (tr('en', 'id') === 'id') return m.brief;
  if (m.kind === 'job') return `${JOBS[m.job].name}: finish within ${m.limitSec} s${m.steps > 1 ? `, ${m.steps} times` : ''}.`;
  if (m.kind === 'heist') return `Crack the vault (${m.crackSec} s), escape ${m.escapeMeters} m. Police start at ${m.heat} stars!`;
  if (m.kind === 'thugs') return `Beat ${m.n} thugs who scare the locals.`;
  if (m.kind === 'escape') return `Get the police chasing you up to ${m.stars} stars, then lose them all.`;
  if (m.kind === 'geng') return `A rival gang holds ${m.zone.name}. Beat ${m.n} of them. Playable any time.`;
  const [a, b] = m.steps;
  return a.kind === 'geng' ? `Beat the rival gang at ${a.zone.name} (${a.n}), then escape ${b.stars}-star police.` : `Beat ${a.n} thugs, then escape ${b.stars}-star police.`;
}

/** Step-by-step plan for one Misi Online mission. */
function omPlan(m) {
  const where = omWhere(m);
  const steps = [];
  if (m.kind === 'job') {
    const j = JOBS[m.job];
    if (j.vehicle) steps.push(tr(`Press "Start mission": the ${j.vehicle === 'motor' ? 'motorbike' : j.vehicle} waits for you at ${where.name}.`, `Tekan "Mulai Misi": ${j.vehicle === 'motor' ? 'motor' : j.vehicle} langsung siap di ${where.name}.`));
    else steps.push(tr(`Go to ${where.name} first: follow the gold arrow on the minimap.`, `Pergi dulu ke ${where.name}: ikuti panah emas di peta kecil.`), tr('Then press "Start mission" (the timer starts right away).', 'Baru tekan "Mulai Misi" (waktunya langsung jalan).'));
    if (m.job === 'pelayan') steps.push(tr(`Take each order from the kitchen to the table, ${m.steps} times.`, `Ambil pesanan di dapur, antar ke meja, ${m.steps} kali.`));
    else if (m.job === 'valet') steps.push(tr(`Park ${m.steps} guest cars in the marked boxes. No scratches!`, `Parkir ${m.steps} mobil tamu di kotak bertanda. Jangan sampai lecet!`));
    else if (m.job === 'ambulans') steps.push(tr('Pick up the patient (gold marker), bring them to Saint Mira Medical.', 'Jemput pasien (tanda emas), bawa ke Saint Mira Medical.'));
    else steps.push(tr('Pick up the passenger (gold marker), drop them at the destination.', 'Jemput penumpang (tanda emas), antar ke tujuan.'));
    steps.push(tr(`Finish within ${m.limitSec} seconds.`, `Selesai sebelum ${m.limitSec} detik.`));
  } else if (m.kind === 'heist') {
    steps.push(tr(`Go to ${where.name} (gold arrow), make sure you have a weapon and full health.`, `Pergi ke ${where.name} (panah emas), siapkan senjata dan darah penuh.`), tr('Press "Start mission", stand in the vault ring until it cracks.', 'Tekan "Mulai Misi", berdiri di lingkaran brankas sampai terbuka.'), tr(`Police jump to ${m.heat} stars: escape ${m.escapeMeters} m from the bank.`, `Polisi langsung bintang ${m.heat}: kabur ${m.escapeMeters} m dari bank.`));
  } else {
    for (const st of omSteps(m)) {
      if (st.kind === 'thugs') steps.push(tr('Press "Start mission": the thugs appear just ahead of you (orange ring).', 'Tekan "Mulai Misi": preman muncul di depanmu (lingkaran oranye).'), tr(`Beat all ${st.n} thugs. They carry guns: keep moving.`, `Kalahkan ke-${st.n} preman. Mereka bersenjata: jangan diam di tempat.`));
      if (st.kind === 'geng') steps.push(tr(`Go to ${st.zone.name} (gold arrow), then press "Start mission".`, `Pergi ke ${st.zone.name} (panah emas), lalu tekan "Mulai Misi".`), tr(`Beat all ${st.n} rival gang members inside the red ring.`, `Kalahkan ke-${st.n} anggota geng saingan di dalam lingkaran merah.`));
      if (st.kind === 'escape') steps.push(tr(`Cause trouble until the police reach ${st.stars} stars.`, `Bikin keributan sampai polisi bintang ${st.stars}.`), tr('Then lose every star: get out of sight or use Glossworks Respray.', 'Lalu hilangkan semua bintang: menjauh dari polisi atau cat ulang di Glossworks Respray.'));
    }
    steps.push(tr(`Time limit ${Math.ceil(m.limitSec / 60)} minutes. Fail = retry, no penalty.`, `Batas waktu ${Math.ceil(m.limitSec / 60)} menit. Gagal = ulangi, tanpa denda.`));
  }
  return { where, steps };
}

export class Guide {
  constructor(game) {
    this.game = game;
    this.isOpen = false;
    this.view = 'next'; // 'next' | 'list'
    this.target = null; // { x, z, name } the gold arrow points at (null = none)
    this.beam = null;
    this.tour = null; // { step, from, startedAt }
    this.pendingEnter = false;
    this.local = this.readLocal();
    this.buildHud();
  }

  // ------------------------------------------------------------ display state
  readLocal() { try { return { auto: true, tour: false, ...JSON.parse(localStorage.getItem(LS_KEY) || '{}') }; } catch { return { auto: true, tour: false }; } }
  prefs() {
    const on = this.game.online;
    if (on && on.loggedIn && on.profile && on.profile.guide) return on.profile.guide;
    return this.local;
  }
  savePrefs(patch) {
    this.local = { ...this.local, ...patch };
    try { localStorage.setItem(LS_KEY, JSON.stringify(this.local)); } catch { /* private mode */ }
    const on = this.game.online;
    if (on && on.loggedIn && on.profile) {
      on.profile.guide = { ...(on.profile.guide || {}), ...patch };
      on.request('POST', '/api/guide', patch).then((r) => { if (r.guide && on.profile) on.profile.guide = r.guide; }).catch(() => {});
    }
  }

  /** Misi Online state when the player can play it (online + login), else null. */
  omState() {
    const on = this.game.online;
    return on && on.connected && on.loggedIn && on.omState && on.omState.allowed ? on.omState : null;
  }
  missionsDone() {
    const st = this.omState();
    const g = this.game;
    return (st ? st.level : 0) + (g.missions ? g.missions.next : 0) + (g.stats ? g.stats.missions : 0);
  }

  // ------------------------------------------------------------ what to do next
  /** The plan the guide shows: { kind, title, tag, steps, where, reward, level?, m? }. */
  plan() {
    const g = this.game;
    const st = this.omState();
    if (st) {
      const lvl = st.level;
      const running = g.omRun && g.omRun.active;
      if (running) {
        const m = running.m; const p = omPlan(m);
        return { kind: 'om-running', level: m.level, m, title: tr(`Mission ${m.level}: ${m.name}`, `Misi ${m.level}: ${m.name}`), tag: tr('In progress', 'Sedang jalan'), steps: [brief(m), tr('Follow the objective at the top left and the markers on the minimap.', 'Ikuti tujuan di kiri atas dan tanda di peta kecil.')], where: null, reward: omRewardRange(m), tier: omTier(m.level), _p: p };
      }
      if (lvl >= OM_COUNT) return { kind: 'om-done', title: tr('All 50 missions done!', 'Semua 50 misi tamat!'), tag: tr('Legend of Port Halcyon', 'Legenda Port Halcyon'), steps: [tr('Join the real Perang Geng (20.00 WIB) with your geng.', 'Ikut Perang Geng asli (20.00 WIB) bareng gengmu.'), tr('Do the 3 Misi Harian every day (tab Kerja & Misi, key K).', 'Kerjakan 3 Misi Harian tiap hari (tab Kerja & Misi, tombol K).')], where: null, reward: null };
      const m = findOM(lvl + 1);
      const p = omPlan(m);
      const bonus = OM_MILESTONE[m.level];
      return { kind: 'om', level: m.level, m, title: tr(`Mission ${m.level}: ${m.name}`, `Misi ${m.level}: ${m.name}`), tag: `${tr(omTier(m.level).en, omTier(m.level).name)} · ${tr(`Mission ${m.level} of ${OM_COUNT}`, `Misi ${m.level} dari ${OM_COUNT}`)}`, brief: brief(m), steps: p.steps, where: p.where, reward: omRewardRange(m), bonus, tier: omTier(m.level) };
    }
    // offline / guest: the story, then the jobs
    const ms = g.missions;
    if (ms && ms.active) {
      const s = STORY[ms.active.index];
      return { kind: 'story-running', title: t(s.title), tag: tr(`Story ${ms.active.index + 1} of ${STORY.length} · in progress`, `Cerita ${ms.active.index + 1} dari ${STORY.length} · sedang jalan`), steps: [tr('Follow the objective at the top left.', 'Ikuti tujuan di kiri atas.'), tr('The yellow dot on the minimap shows where to go.', 'Titik kuning di peta kecil menunjukkan tujuannya.')], where: null, reward: storyReward(s) };
    }
    if (ms && STORY[ms.next]) {
      const s = STORY[ms.next];
      const where = s.start ? { x: s.start.x, z: s.start.z, name: s.start.name || s.giver } : null;
      return { kind: 'story', title: t(s.title), tag: tr(`Story ${ms.next + 1} of ${STORY.length}`, `Cerita ${ms.next + 1} dari ${STORY.length}`), steps: [where ? tr(`Go to ${s.giver} at ${where.name}: follow the gold arrow on the minimap.`, `Temui ${s.giver} di ${where.name}: ikuti panah emas di peta kecil.`) : tr('The story starts right here.', 'Ceritanya mulai di sini.'), tr('Step into the yellow ring to start the story mission.', 'Masuk ke lingkaran kuning untuk mulai misi cerita.'), tr('Meanwhile you can earn Koin with jobs (key K).', 'Sambil nunggu, cari Koin dari kerjaan (tombol K).')], where, reward: storyReward(s) };
    }
    const j = JOBS.pelayan; const s = SPOTS[j.at];
    return { kind: 'job', jobId: 'pelayan', title: j.name, tag: tr('Story done · earn Koin', 'Cerita tamat · cari Koin'), steps: [tr(`Go to ${s.name} (gold arrow).`, `Pergi ke ${s.name} (panah emas).`), tr('Stand in the ring and press E (or Pakai).', 'Berdiri di lingkaran lalu tekan E (atau Pakai).'), tr('Other jobs: valet, ojek, taksi, ambulans (key K).', 'Kerjaan lain: valet, ojek, taksi, ambulans (tombol K).')], where: { x: s.x, z: s.z, name: s.name }, reward: [jobPay('pelayan', { steps: j.steps }), jobPay('pelayan', { steps: j.steps })] };
  }

  /** Where the gold arrow points while the player is free (no job / mission already pointing somewhere). */
  computeTarget() {
    const g = this.game;
    if ((g.jobs && g.jobs.active) || (g.omRun && g.omRun.active)) return null;
    if (!this.omState() && g.missions && g.missions.active) return null; // offline: the story mission points the way itself
    const pl = this.plan();
    return pl.where || null;
  }

  /** For the minimap: [x, z, label] or null. */
  pointer() { return this.target; }

  // ------------------------------------------------------------ HUD: button, tracker, 3D beam
  buildHud() {
    const ui = $('online-ui');
    if (!ui) return;
    const b = document.createElement('button');
    b.id = 'ui-guide';
    b.innerHTML = `<span class="g-ico">?</span> <span class="g-lbl"></span> <small class="key">N</small>`;
    ui.prepend(b);
    const next = document.createElement('div');
    next.id = 'ui-guide-next';
    ui.insertBefore(next, $('chat-log'));
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    next.addEventListener('pointerdown', (e) => e.stopPropagation());
    b.addEventListener('click', (e) => { e.stopPropagation(); this.toggle(); });
    next.addEventListener('click', (e) => { e.stopPropagation(); this.open('next'); });
    this.btn = b; this.nextEl = next;
    this.labels();
  }
  labels() { if (this.btn) this.btn.querySelector('.g-lbl').textContent = tr('Guide', 'Panduan'); }

  setBeam(tg) {
    const g = this.game;
    const key = tg ? `${Math.round(tg.x)}:${Math.round(tg.z)}` : '';
    if (key === this.beamKey) return;
    this.beamKey = key;
    if (this.beam) { g.scene.remove(this.beam.group); this.beam = null; }
    if (!tg) return;
    const m = makeMarker(g.scene, tg.x, tg.z, '#ffd23f', 3.2);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 60, 10, 1, true), new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    col.position.y = 30;
    m.group.add(col);
    this.beam = { ...m, col };
  }

  // ------------------------------------------------------------ entering the game
  /** Called when the player starts playing (new game, continue, going online). */
  onEnter() { this.pendingEnter = true; this.enterAt = performance.now(); }

  async enterNow() {
    const g = this.game; const on = g.online;
    if (on && on.connected && on.loggedIn && !on.omState) { try { await Promise.race([on.loadOM(), new Promise((r) => setTimeout(r, 2500))]); } catch { /* offline guide */ } }
    if (g.mode !== 'play') return;
    const pr = this.prefs();
    if (!pr.tour && this.missionsDone() === 0) { this.startTour(); return; }
    if (pr.auto !== false) this.open('next');
  }

  // ------------------------------------------------------------ the panel
  toggle() { if (this.isOpen) this.close(); else this.open(this.view); }

  open(view = 'next') {
    const g = this.game;
    if (g.mode !== 'play' && !this.isOpen) return;
    this.view = view;
    if (!this.isOpen) {
      this.isOpen = true;
      g.setMode('shop'); // freeze our own controls while reading
      play('click');
      const on = g.online;
      if (on && on.connected && on.loggedIn) on.loadOM().then(() => this.render()).catch(() => {});
    }
    if (this.tour && this.tour.step === 2) this.tourNext();
    this.render();
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    const el = $('guide');
    if (el) el.remove();
    if (this.game.mode === 'shop') this.game.setMode('play');
  }

  render() {
    if (!this.isOpen) return;
    let box = $('guide');
    if (!box) {
      box = document.createElement('div');
      box.id = 'guide';
      box.className = 'overlay guide';
      box.addEventListener('pointerdown', (e) => e.stopPropagation());
      box.addEventListener('click', (e) => { if (e.target === box) this.close(); });
      document.body.appendChild(box);
    }
    const pr = this.prefs();
    box.innerHTML = `<div class="panel">
      <div class="g-head"><h2>${tr('Mission Guide', 'Panduan Misi')}</h2><button class="g-x" id="guide-close" aria-label="${tr('Close', 'Tutup')}">&times;</button></div>
      <div class="g-tabs"><button data-v="next" class="${this.view === 'next' ? 'sel' : ''}">${tr('Next step', 'Langkah Berikutnya')}</button><button data-v="list" class="${this.view === 'list' ? 'sel' : ''}">${tr('All missions', 'Semua Misi')}</button></div>
      <div class="g-body">${this.view === 'list' ? this.listHtml() : this.nextHtml()}</div>
      <div class="g-foot"><label><input type="checkbox" id="guide-auto" ${pr.auto !== false ? 'checked' : ''}> ${tr('Show this guide when I enter the game', 'Tampilkan panduan ini tiap masuk game')}</label><span class="g-hint">${tr('Open again: Guide button or N', 'Buka lagi: tombol Panduan atau N')}</span></div>
    </div>`;
    box.querySelector('#guide-close').onclick = () => this.close();
    for (const b of box.querySelectorAll('.g-tabs button')) b.onclick = () => { this.view = b.dataset.v; play('click'); this.render(); };
    box.querySelector('#guide-auto').onchange = (e) => this.savePrefs({ auto: !!e.target.checked });
    for (const b of box.querySelectorAll('[data-act]')) b.onclick = () => this.act(b.dataset.act, b.dataset.lvl);
    if (this.view === 'list') { const nx = box.querySelector('.g-row.next'); if (nx) nx.scrollIntoView({ block: 'center' }); }
  }

  nextHtml() {
    const g = this.game;
    const pl = this.plan();
    const st = this.omState();
    const p = g.player;
    const far = pl.where ? Math.round(Math.hypot(pl.where.x - p.x, pl.where.z - p.z)) : null;
    const tierBar = OM_TIERS.map((ti) => `<span class="g-tier ${pl.tier && pl.tier.id === ti.id ? 'on' : ''} t-${ti.id}">${esc(tr(ti.en, ti.name))}</span>`).join('<i>&rsaquo;</i>');
    const btns = [];
    if (pl.kind === 'om') btns.push(`<button class="g-go" data-act="start" data-lvl="${pl.level}"${g.jobs.active ? ' disabled' : ''}>${tr('Start mission', 'Mulai Misi')} ${pl.level}</button>`);
    if (pl.where) btns.push(`<button data-act="mark">${tr('Show on map', 'Tandai di peta')}</button>`);
    if (pl.kind === 'om-running') btns.push(`<button data-act="close">${tr('Continue', 'Lanjut main')}</button>`);
    btns.push(`<button data-act="list">${tr('All missions', 'Semua Misi')}</button>`);
    if (this.prefs().tour) btns.push(`<button data-act="tour" class="g-small">${tr('Walkthrough again', 'Ulangi tutorial')}</button>`);
    const note = st ? '' : `<p class="g-note">${g.online && g.online.connected && g.online.loggedIn ? tr('Loading Misi Online...', 'Memuat Misi Online...') : tr('Misi Online (50 levels, 2x Koin) opens with Play Online + login. Offline you follow the story and the jobs.', 'Misi Online (50 level, Koin 2x) terbuka kalau Main Online + login. Offline kamu ikuti cerita dan kerjaan.')}</p>`;
    return `${st ? `<div class="g-tiers">${tierBar}</div>` : ''}
      <div class="g-card ${pl.tier ? `t-${pl.tier.id}` : ''}">
        <div class="g-tag">${esc(pl.tag)}</div>
        <h3>${esc(pl.title)}</h3>
        ${pl.brief ? `<p class="g-brief">${esc(pl.brief)}</p>` : ''}
        <ol class="g-steps">${pl.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
        <div class="g-meta">
          ${pl.where ? `<span class="g-where"><b>&#10148;</b> ${esc(pl.where.name)}${far != null ? ` · ${num(far)} m` : ''}</span>` : pl.kind === 'om' ? `<span class="g-where"><b>&#10148;</b> ${tr('Anywhere in the city', 'Di mana saja di kota')}</span>` : ''}
          ${pl.reward ? `<span class="g-reward">${tr('Reward', 'Hadiah')}: <b>${koinRange(pl.reward)}</b>${pl.bonus ? ` <em>${tr('incl. level bonus', 'termasuk bonus level')} ${num(pl.bonus)}</em>` : ''}</span>` : ''}
        </div>
        <div class="g-btns">${btns.join('')}</div>
      </div>${note}`;
  }

  listHtml() {
    const st = this.omState();
    const lvl = st ? st.level : 0;
    const head = st ? `<p class="g-note">${tr(`Level ${lvl}/${OM_COUNT}. Play in order 1→50; the higher, the harder and the bigger the reward (2x Koin).`, `Level ${lvl}/${OM_COUNT}. Main berurutan 1→50; makin tinggi makin susah dan hadiahnya makin besar (Koin 2x).`)}</p>`
      : `<p class="g-note">${tr('Locked: Play Online + login to unlock the 50 missions. Progress is saved on the server.', 'Terkunci: Main Online + login untuk membuka 50 misi. Progres disimpan di server.')}</p>`;
    const groups = OM_TIERS.map((ti) => {
      const ms = ONLINE_MISSIONS.filter((m) => m.level >= ti.from && m.level <= ti.to);
      const done = ms.filter((m) => m.level <= lvl).length;
      const rows = ms.map((m) => {
        const state = !st ? 'locked' : m.level <= lvl ? 'done' : m.level === lvl + 1 ? 'next' : 'locked';
        const ico = state === 'done' ? '&#10003;' : state === 'next' ? '&#9654;' : '<i class="lock"></i>';
        const r = omRewardRange(m);
        return `<div class="g-row ${state}"><span class="g-ico">${ico}</span><span class="g-txt"><b>${tr('Mission', 'Misi')} ${m.level}</b> ${esc(m.name)}<small>${esc(kindLabel(m))} · ${koinRange(r)}${OM_MILESTONE[m.level] ? ` · ${tr('bonus', 'bonus')} ${num(OM_MILESTONE[m.level])}` : ''}</small></span>${state === 'next' ? `<button data-act="start" data-lvl="${m.level}">${tr('Start', 'Mulai')}</button>` : `<span class="g-st">${state === 'done' ? tr('Done', 'Selesai') : tr('Locked', 'Terkunci')}</span>`}</div>`;
      }).join('');
      return `<section class="g-group t-${ti.id}"><h3>${esc(tr(ti.en, ti.name))} <small>${tr(`Missions ${ti.from}–${ti.to}`, `Misi ${ti.from}–${ti.to}`)} · ${done}/${ms.length} ${tr('done', 'selesai')}</small></h3><p class="g-desc">${esc(tr(ti.descEn, ti.desc))}</p>${rows}</section>`;
    }).join('');
    return head + groups;
  }

  act(what, lvl) {
    const g = this.game;
    if (what === 'close') { this.close(); return; }
    if (what === 'list') { this.view = 'list'; this.render(); return; }
    if (what === 'tour') { this.close(); this.startTour(); return; }
    if (what === 'mark') { const pl = this.plan(); if (pl.where) g.hud.feed(tr(`Follow the gold arrow to ${pl.where.name}`, `Ikuti panah emas ke ${pl.where.name}`)); this.close(); return; }
    if (what === 'start') { this.close(); g.omRun.start(Number(lvl)); if (this.tour && this.tour.step === 3) this.tourNext(); }
  }

  // ------------------------------------------------------------ first-time walkthrough (3-5 steps)
  tourSteps() {
    const touch = this.game.touch && this.game.touch.enabled;
    const online = !!this.omState();
    return [
      { h: tr('Move', 'Bergerak'), p: touch ? tr('Drag the left thumb stick to walk. Drag the right side to look around.', 'Geser stik jempol kiri untuk jalan. Geser sisi kanan layar untuk lihat sekitar.') : tr('W A S D to walk, mouse to look, Shift to run.', 'W A S D untuk jalan, mouse untuk lihat sekitar, Shift untuk lari.') },
      { h: tr('Get in a car', 'Naik mobil'), p: touch ? tr('Walk to a car and tap "Masuk Mobil". Tap again to get out.', 'Samperin mobil lalu tekan "Masuk Mobil". Tekan lagi untuk turun.') : tr('Walk to a car and press F. Press F again to get out.', 'Samperin mobil lalu tekan F. Tekan F lagi untuk turun.') },
      { h: tr('Open the guide', 'Buka panduan'), p: touch ? tr('Tap "Panduan" (top left) any time to see what to do next.', 'Tekan tombol "Panduan" (kiri atas) kapan saja untuk lihat langkah berikutnya.') : tr('Press N (or the Guide button) any time to see what to do next.', 'Tekan N (atau tombol Panduan) kapan saja untuk lihat langkah berikutnya.') },
      { h: tr('Start your first job', 'Mulai kerja pertama'), p: online ? tr('In the guide press "Start mission 1": Pelayan Resto. Follow the gold arrow on the minimap.', 'Di panduan tekan "Mulai Misi 1": Pelayan Resto. Ikuti panah emas di peta kecil.') : tr('Follow the gold arrow on the minimap. Jobs: stand in the coloured ring and press E (Pakai). Or play the story.', 'Ikuti panah emas di peta kecil. Kerjaan: berdiri di lingkaran warna lalu tekan E (Pakai). Atau main ceritanya.') },
      { h: tr('Koin & shop', 'Koin & Toko'), p: tr('Every job pays Koin (top right). Spend it in the Toko (B): weapons, food, cars and houses.', 'Tiap kerjaan dibayar Koin (kanan atas). Belanja di Toko (B): senjata, makanan, mobil dan rumah.') },
    ];
  }

  startTour() {
    const p = this.game.player;
    this.tour = { step: 0, from: { x: p.x, z: p.z }, at: performance.now() };
    this.renderTour();
  }
  tourNext() {
    if (!this.tour) return;
    this.tour.step += 1;
    play('pickup');
    if (this.tour.step >= this.tourSteps().length) { this.endTour(); return; }
    const p = this.game.player; this.tour.from = { x: p.x, z: p.z }; this.tour.at = performance.now();
    this.renderTour();
  }
  endTour() {
    this.tour = null;
    const el = $('guide-tour');
    if (el) el.remove();
    this.savePrefs({ tour: true });
  }
  renderTour() {
    let el = $('guide-tour');
    if (!this.tour) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'guide-tour';
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
      document.body.appendChild(el);
    }
    const steps = this.tourSteps();
    const s = steps[this.tour.step];
    const last = this.tour.step === steps.length - 1;
    el.innerHTML = `<div class="gt-top"><span class="gt-n">${tr('Tutorial', 'Tutorial')} ${this.tour.step + 1}/${steps.length}</span><span class="gt-dots">${steps.map((_, i) => `<i class="${i < this.tour.step ? 'done' : i === this.tour.step ? 'on' : ''}"></i>`).join('')}</span></div>
      <h4>${esc(s.h)}</h4><p>${esc(s.p)}</p>${this.game.touch && this.game.touch.enabled ? '' : `<p class="gt-auto">${tr('Continues by itself once you do it.', 'Lanjut sendiri begitu kamu lakukan.')}</p>`}
      <div class="gt-btns"><button id="gt-skip">${tr('Skip', 'Lewati')}</button>${this.tour.step === 2 ? `<button id="gt-open" class="gt-go">${tr('Open guide', 'Buka Panduan')}</button>` : ''}<button id="gt-next" class="gt-go">${last ? tr('Done', 'Selesai') : tr('Next', 'Lanjut')}</button></div>`;
    el.querySelector('#gt-skip').onclick = () => this.endTour();
    el.querySelector('#gt-next').onclick = () => this.tourNext();
    const o = el.querySelector('#gt-open');
    if (o) o.onclick = () => this.open('next');
  }

  /** Steps that finish themselves when the player does them. */
  tourCheck() {
    const g = this.game; const tu = this.tour; const p = g.player;
    if (!tu) return;
    const shopOpen = $('shop') && !$('shop').classList.contains('hidden');
    if (tu.step === 4 && (shopOpen || performance.now() - tu.at > 15000)) { this.tourNext(); return; }
    if (g.mode !== 'play') return;
    if (tu.step === 0 && Math.hypot(p.x - tu.from.x, p.z - tu.from.z) > 6) this.tourNext();
    else if (tu.step === 1 && p.vehicle) this.tourNext();
    else if (tu.step === 3 && ((g.jobs && g.jobs.active) || (g.omRun && g.omRun.active))) this.tourNext();
  }

  // ------------------------------------------------------------ per frame
  update(dt) {
    const g = this.game;
    this.tick = (this.tick || 0) + dt;
    const blocking = $('bulletin') || $('maint-screen') || ($('charpick') && !$('charpick').classList.contains('hidden')) || ($('login') && !$('login').classList.contains('hidden'));
    if (this.pendingEnter && g.mode === 'play' && !blocking && performance.now() - this.enterAt > 1200) { this.pendingEnter = false; this.enterNow(); }
    if (this.tick < 0.25) { if (this.beam) { this.beam.gem.rotation.y = g.time * 2; } return; }
    this.tick = 0;
    this.labels();
    this.target = g.mode === 'title' ? null : this.computeTarget();
    this.setBeam(this.target);
    if (this.beam) this.beam.col.material.opacity = 0.2 + Math.sin(g.time * 3) * 0.08;
    this.tourCheck();
    // tracker line under the HUD buttons
    if (this.nextEl) {
      const pl = g.mode === 'title' ? null : this.plan();
      if (!pl || pl.kind === 'om-running' || pl.kind === 'story-running' || pl.kind === 'om-done') this.nextEl.classList.add('hidden');
      else {
        const p = g.player;
        const d = pl.where ? ` · ${num(Math.round(Math.hypot(pl.where.x - p.x, pl.where.z - p.z)))} m` : '';
        this.nextEl.classList.remove('hidden');
        this.nextEl.innerHTML = `<b>&#9654;</b> ${esc(pl.title)}${d}`;
      }
    }
  }
}

function storyReward(s) {
  const r = (s.stages || []).filter((x) => x.type === 'reward').reduce((tot, x) => tot + (x.money || 0), 0);
  return r ? [r, r] : null;
}
