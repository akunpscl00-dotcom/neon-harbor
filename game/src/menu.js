// Menus: the title screen, the pause menu (map, story, stats, settings, controls, save/load) and the Lockbox Arms shop.
import { showCharacter } from './charpick.js';
import { WEAPONS, VEHICLES } from './config.js';
import { HOUSES, PREMIUM_ITEMS, TOPUP_PACKAGES, TITLES, WEAPON_SKINS, SKIN_STYLES, SKIN_WEAPONS, findSkin, FIRST_TOPUP_PROMO, findHouse, findTitle, nextTitle, rupiah, itemCurrency, itemPrice, regularBonusPct, PAYMENT_METHODS, topupQuote } from './catalog.js';
import { COSTUMES, SHOP_COSTUMES, findCostume } from './costumes.js';
import { BULLETIN, BULLETIN_VERSION } from './bulletin.js';
import { titleBadge } from './hud.js';
import { hasSave, readSave, writeSettings } from './save.js';
import { drawFullMap } from './minimap.js';
import { play, volume, setVolumes } from './audio.js';
import { STORY } from './missions.js';
import { t, tr, getLang, toggleLang, LANGS } from './i18n.js';
import { menuPhase2, PHASE2_TABS, PHASE2_TITLES } from './menu2.js';
import { SkinPreview } from './skinpreview.js';
import { weaponFx } from './weaponmodels.js';
import { showAccount } from './account.js';
import { serverChoice, setServerChoice, pingClass } from './net.js';
import { canShowInstall, installGame, onInstallChange } from './install.js';

const $ = (id) => document.getElementById(id);
/** "500 Koin + 5 Berlian" for an event reward. */
const rewardText = (r) => [r.cash && `${r.cash.toLocaleString('id-ID')} Koin`, r.berlian && `${r.berlian} Berlian`, r.ammoAll && `${r.ammoAll} peluru`, r.armor && 'rompi', r.costume && `kostum ${findCostume(r.costume)?.name || ''}`].filter(Boolean).join(' + ');
/** "3 hari 4 jam" / "2 jam 5 menit" from milliseconds. */
export const countdown = (ms) => {
  const m = Math.max(0, Math.floor(ms / 60000));
  const d = Math.floor(m / 1440); const h = Math.floor((m % 1440) / 60); const mm = m % 60;
  return d ? `${d} hari ${h} jam` : h ? `${h} jam ${mm} menit` : `${mm} menit`;
};
const whenWIB = (ms) => { const d = new Date(ms + 7 * 3600_000).toISOString(); return `${d.slice(8, 10)}/${d.slice(5, 7)} ${d.slice(11, 16)} WIB`; };
const wibClock = (ms) => new Date(ms + 7 * 3600_000).toISOString().slice(11, 16) + ' WIB';

const CONTROLS = [
  ['W A S D', 'Walk / drive'],
  ['Mouse', 'Look and aim (click the game to capture the mouse)'],
  ['Left click', 'Fire / punch'],
  ['Right click', 'Aim over the shoulder'],
  ['Shift', 'Sprint'],
  ['Space', 'Jump / handbrake'],
  ['F', 'Get in, jack or leave a car'],
  ['E', 'Use (shop, safehouse, respray, salvage)'],
  ['R', 'Reload / change radio station'],
  ['H', 'Horn'],
  ['1-9, wheel', 'Pilih senjata (Pukulan, Pisau, Pistol, Uzi, AK47, Shotgun, Sniper, Granat, Basoka)'],
  ['Esc / P', 'Pause menu, map and save'],
  ['B', 'Toko: Koin, Berlian, Makanan, Rumah & Mobil, Top Up'],
  ['J', 'Panel Event (login 7 hari, Berburu, Natal & Tahun Baru, GM)'],
  ['K', 'Kerja, Rampok Bank & Misi Harian'],
  ['N', 'Panduan Misi: langkah berikutnya & semua misi (mudah ke sulit)'],
  ['G', 'Teman & Geng (lapor pemain, gabung room teman)'],
  ['/g pesan', 'Chat ke geng saja'],
  ['T / Enter', 'Chat (saat Main Online)'],
  ['Touch', 'Left thumb: stick to walk / drive. Right thumb: drag to look. Buttons: Pukul/Tembak, Bidik, Lompat (Rem Tangan), Masuk Mobil / Keluar, Lari, Pakai, Senjata, Isi Peluru / Radio, Klakson. II = pause'],
];

export class Menu {
  constructor(game) {
    this.game = game;
    this.tab = 'map';
    this.titleIndex = 0;
    $('pause').addEventListener('click', (e) => e.stopPropagation());
  }

  // ---- title ----
  showTitle() {
    $('title').classList.remove('hidden');
    const on = this.game.online;
    const needAccount = on && on.available && on.loginMode === 'google' && !on.loggedIn;
    const items = [
      [t('Continue'), () => this.game.continueGame(), !hasSave()],
      [t('New Game'), () => this.game.newGame(), false],
      [this.onlineLabel(), () => this.goOnline(), false],
      ...(on && on.available ? [[tr(`Choose Server (${serverChoice() === 'auto' ? 'Auto' : `Server ${serverChoice()}`})`, `Pilih Server (${serverChoice() === 'auto' ? 'Otomatis' : `Server ${serverChoice()}`})`), () => this.showServerPicker(), false]] : []),
      ...(needAccount ? [
        [tr('Sign Up (new player)', 'Daftar Baru (pemain baru)'), () => this.showLogin(null, 'register'), false],
        [tr('Log In', 'Masuk'), () => this.showLogin(null, 'login'), false],
      ] : []),
      ...(on && on.loginMode === 'google' && on.loggedIn
        ? [[tr(`Log out (${on.profile.name})`, `Keluar akun (${on.profile.name})`), () => this.logout(), false]] : []),
      ...(canShowInstall() ? [[tr('Install Game', 'Instal Game'), () => this.doInstall(), false]] : []),
      [tr('Change Character', 'Ubah Karakter'), () => showCharacter(this.game, () => this.showTitle()), false],
      [tr('Patch Notes', 'Info Pembaruan'), () => this.openBulletin(), false],
      [tr('Terms & Policies', 'Syarat & Kebijakan'), () => window.open('legal/syarat.html', '_blank', 'noopener'), false],
      [t('Controls'), () => this.openInfo('controls'), false],
      [t('Credits'), () => this.openInfo('credits'), false],
      [this.langLabel(), () => { toggleLang(); this.showTitle(); this.titleIndex = this.titleButtons.length - 1; this.markTitle(); }, false],
    ];
    const menu = $('title-menu');
    menu.innerHTML = '';
    this.titleButtons = items.map(([label, action, disabled], i) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.disabled = disabled;
      b.addEventListener('click', () => { play('click'); action(); });
      b.addEventListener('mouseenter', () => { this.titleIndex = i; this.markTitle(); });
      menu.appendChild(b);
      return b;
    });
    this.titleIndex = hasSave() ? 0 : 1;
    this.markTitle();
    this.accountLine();
    this.maintLine();
    this.langPill();
    this.installPill();
    this.fitTitleMenu();
  }

  /** Phone landscape: the title menu can be taller than the screen, so cap its height and let it scroll. */
  fitTitleMenu() {
    const menu = $('title-menu');
    const title = $('title');
    if (!menu || !title) return;
    if (!this.fitWired) {
      this.fitWired = true;
      const refit = () => { if (!title.classList.contains('hidden')) this.fitTitleMenu(); };
      window.addEventListener('resize', refit);
      window.addEventListener('orientationchange', () => setTimeout(refit, 250));
      menu.addEventListener('scroll', () => this.titleMoreHint(), { passive: true });
    }
    menu.style.maxHeight = 'none';
    let used = 0;
    for (const el of title.children) {
      if (el === menu) continue;
      const cs = getComputedStyle(el);
      if (cs.position === 'absolute' || cs.position === 'fixed' || cs.display === 'none') continue;
      used += el.getBoundingClientRect().height + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
    }
    const foot = title.querySelector('.title-foot');
    const footH = foot ? foot.getBoundingClientRect().height + 12 : 0;
    const avail = Math.floor(window.innerHeight - used - footH - 16);
    const full = menu.scrollHeight;
    if (full > avail) menu.style.maxHeight = `${Math.max(120, avail)}px`;
    else menu.style.maxHeight = '';
    this.titleMoreHint();
  }

  titleMoreHint() {
    const menu = $('title-menu');
    if (!menu) return;
    const more = menu.scrollHeight - menu.clientHeight - menu.scrollTop > 4;
    menu.classList.toggle('more-below', more);
    let hint = $('title-more');
    if (!hint) { hint = document.createElement('div'); hint.id = 'title-more'; hint.setAttribute('aria-hidden', 'true'); menu.after(hint); }
    hint.classList.toggle('on', more);
  }

  /** Small "Instal Game" pill at the top-left of the title screen (hidden when already installed). */
  installPill() {
    if (!this.installWired) { this.installWired = true; onInstallChange(() => { if (this.game.mode === 'title' && !$('title').classList.contains('hidden')) this.showTitle(); }); }
    let el = $('title-install');
    if (!canShowInstall()) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('button'); el.id = 'title-install'; $('title').prepend(el); el.addEventListener('click', () => { play('click'); this.doInstall(); }); }
    el.innerHTML = `<i class="dl"></i>${tr('Install Game', 'Instal Game')}`;
  }

  async doInstall() {
    const r = await installGame();
    if (r === 'accepted') this.showTitle();
  }

  /** Always-visible language switch at the top of the title screen: [Indonesia | English]. */
  langPill() {
    let el = $('title-lang');
    if (!el) {
      el = document.createElement('div');
      el.id = 'title-lang';
      $('title').prepend(el);
    }
    const cur = getLang();
    el.innerHTML = `<span>${tr('Language', 'Bahasa')}</span><button data-l="id" class="${cur === 'id' ? 'on' : ''}">Indonesia</button><button data-l="en" class="${cur === 'en' ? 'on' : ''}">English</button>`;
    el.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.l === getLang()) return;
      play('click');
      toggleLang();
      this.showTitle();
    }));
  }

  /** A strip on the title screen while the server is in maintenance (offline play stays open). */
  langLabel() { return getLang() === 'en' ? `Language: ${LANGS.en}  >  Indonesia` : `Bahasa: ${LANGS.id}  >  English`; }

  maintLine() {
    let el = $('title-maint');
    const m = this.game.online && this.game.online.maintenance;
    if (!m || !m.on) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'title-maint'; $('title-menu').before(el); }
    el.className = 'maint-strip';
    el.textContent = m.active ? `Server sedang maintenance${m.endsAt ? ` · perkiraan selesai ${whenWIB(m.endsAt)}` : ''}. Main offline tetap bisa.` : `Maintenance mulai ${whenWIB(m.startsAt)}: ${m.message || ''}`;
  }

  /** Full "Sedang Maintenance" screen: message, estimated finish, and a way back to offline play. */
  /**
   * Pilih Server (v1.4.2): 10 fixed channels "Server 1-1".."1-10" on the one backend, 25 players each.
   * Load bar by player count (0-10 hijau, 11-19 kuning, 20-25 merah), status, ping (ms) from this phone.
   * `fake` = { rooms, ping } only for the headless screenshot tool.
   */
  async showServerPicker(fake = null) {
    const on = this.game.online;
    let box = $('server-picker');
    if (box) box.remove();
    box = document.createElement('div');
    box.id = 'server-picker';
    box.className = 'overlay server-picker';
    box.innerHTML = `<div class="panel"><div class="panel-head">${tr('Choose Server', 'Pilih Server')}</div><p class="server-region"></p><div class="server-list"><p class="note">${tr('Loading…', 'Memuat…')}</p></div><p class="note small">${tr('Tap a server to choose it. Your choice is saved on this device. Full servers (25/25) can\'t be joined.', 'Ketuk server untuk memilih. Pilihanmu disimpan di HP ini. Server penuh (25/25) tidak bisa dimasuki.')}</p><button id="server-close">${tr('Back', 'Kembali')}</button></div>`;
    document.body.appendChild(box);
    box.querySelector('#server-close').onclick = () => { box.remove(); if (this.game.mode === 'title') this.showTitle(); };
    let data = fake && fake.rooms;
    let ping = fake ? fake.ping : null;
    try {
      if (!data) {
        const t0 = performance.now();
        const r = await fetch(`${on.base}/api/rooms`, { cache: 'no-store' });
        ping = Math.round(performance.now() - t0);
        data = await r.json();
        // two more quick samples, keep the best (first request includes connection setup)
        for (let i = 0; i < 2; i += 1) { const t1 = performance.now(); await fetch(`${on.base}/healthz`, { cache: 'no-store' }); ping = Math.min(ping, Math.round(performance.now() - t1)); }
      }
    } catch { data = null; }
    const list = box.querySelector('.server-list');
    if (!data) { list.innerHTML = `<p class="note">${tr('Server list not available. Try again later.', 'Daftar server belum bisa dimuat. Coba lagi nanti.')}</p>`; return; }
    box.querySelector('.server-region').textContent = data.region || 'Asia (Singapura)';
    list.innerHTML = '';
    const max = data.max || 25;
    const staff = !!(on.gm || on.coGm);
    const pick = serverChoice();
    const choose = (id) => {
      setServerChoice(id);
      play('click');
      box.remove();
      if (on.connected && on.room !== id && id !== 'auto') { on.wantOnline = true; on.ws && on.ws.close(); }
      if (this.game.mode === 'title') this.showTitle();
    };
    const pingHtml = ping != null ? `<span class="sv-ping ${pingClass(ping)}">${ping} ms</span>` : '<span class="sv-ping">– ms</span>';
    const auto = document.createElement('button');
    auto.className = `server-row${pick === 'auto' ? ' picked' : ''}`;
    auto.innerHTML = `<span class="sv-name">${tr('Auto (best)', 'Otomatis (terbaik)')}</span><span class="sv-status">${tr('least full', 'paling longgar')}</span>${pingHtml}`;
    auto.onclick = () => choose('auto');
    list.appendChild(auto);
    for (const c of data.channels || []) {
      const n = c.players || 0;
      const full = n >= max;
      const col = n <= 10 ? 'bar-green' : n <= 19 ? 'bar-yellow' : 'bar-red';
      const st = full ? tr('Full', 'Penuh') : n >= 11 ? tr('Busy', 'Ramai') : tr('Quiet', 'Sepi');
      const b = document.createElement('button');
      b.className = `server-row${pick === c.id ? ' picked' : ''}${on.connected && on.room === c.id ? ' here' : ''}`;
      b.disabled = full && !staff;
      b.innerHTML = `<span class="sv-name">${c.name || `Server ${c.id}`}</span><span class="sv-bar"><i class="${col}" style="width:${Math.min(100, Math.round((n / max) * 100))}%"></i></span><span class="sv-count">${n}/${max}</span><span class="sv-status ${full ? 'penuh' : n >= 11 ? 'ramai' : 'sepi'}">${st}</span>${pingHtml}`;
      b.onclick = () => choose(c.id);
      list.appendChild(b);
    }
  }

  showMaintenance() {
    const m = (this.game.online && this.game.online.maintenance) || {};
    let box = $('maint-screen');
    if (box) box.remove();
    box = document.createElement('div');
    box.id = 'maint-screen';
    box.className = 'overlay maint';
    box.innerHTML = `<div class="panel"><div class="maint-icon"></div><h2>Sedang Maintenance</h2><p class="maint-msg"></p><p class="maint-eta"></p><p class="note">Progres dan Berlian kamu aman tersimpan di server. Sambil nunggu, kamu tetap bisa main offline.</p><button id="maint-offline">Main Offline</button> <button id="maint-retry">Coba lagi</button></div>`;
    document.body.appendChild(box);
    box.querySelector('.maint-msg').textContent = m.message || 'Server lagi diperbarui.';
    box.querySelector('.maint-eta').textContent = m.endsAt ? `Perkiraan selesai: ${whenWIB(m.endsAt)}` : 'Perkiraan selesai: secepatnya';
    box.querySelector('#maint-offline').onclick = () => { box.remove(); this.showTitle(); };
    box.querySelector('#maint-retry').onclick = async () => { box.remove(); await this.game.online.probe(); this.goOnline(); };
  }

  /** After a login: show the patch bulletin once per new version. */
  bulletinOnce() {
    let seen = null;
    try { seen = localStorage.getItem('nh_bulletin_seen'); } catch { /* */ }
    if (seen === BULLETIN_VERSION) return false;
    try { localStorage.setItem('nh_bulletin_seen', BULLETIN_VERSION); } catch { /* */ }
    this.openBulletin();
    return true;
  }

  /** Line under the title menu: who is logged in, with their gelar. */
  accountLine() {
    let el = $('title-account');
    if (!el) {
      el = document.createElement('div');
      el.id = 'title-account';
      $('title-menu').after(el);
    }
    el.innerHTML = '';
    const on = this.game.online;
    if (!on || !on.profile) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    el.append(document.createTextNode(tr('Account: ', 'Akun: ')));
    const b = document.createElement('b');
    b.textContent = on.profile.name;
    el.append(b);
    const badge = titleBadge(on.title);
    if (badge) el.append(' ', badge);
  }

  onlineLabel() {
    const on = this.game.online;
    if (!on) return tr('Play Online', 'Main Online');
    if (on.connected) return `Online: ${on.profile.name}`;
    if (!on.available) return on.loginMode === 'off' && on.probed ? tr('Play Online (login not active)', 'Main Online (login belum aktif)') : tr('Play Online (no server)', 'Main Online (server tidak ada)');
    return on.loginMode === 'google' && !on.loggedIn ? tr('Play Online (log in / sign up)', 'Main Online (masuk / daftar)') : tr('Play Online', 'Main Online');
  }

  async goOnline() {
    const g = this.game;
    const on = g.online;
    await on.ready;
    if (!on.available) { await on.probe(); }
    if (!on.available) {
      if (on.loginMode === 'off' && on.probed) window.alert(tr('Login is not active on this server yet. Play offline for now.', 'Login belum diaktifkan di server ini. Main offline dulu ya.'));
      this.showTitle();
      return;
    }
    // maintenance: only the GM gets through (the server checks too)
    if (on.maintenance && on.maintenance.active && !on.gm) {
      if (on.loginMode === 'google' && !on.loggedIn) { this.showLogin(() => this.goOnline()); return; }
      this.showMaintenance();
      return;
    }
    if (on.loginMode === 'google') {
      if (!on.loggedIn) { this.showLogin(() => this.goOnline()); return; }
      this.bulletinOnce();
      on.wantOnline = true;
      on.connect();
      if (hasSave()) g.continueGame(); else g.newGame();
      return;
    }
    let name = on.profile ? on.profile.name : '';
    if (!on.profile) {
      name = (window.prompt(tr('Your name in the city (max 16 letters):', 'Nama kamu di kota (maks 16 huruf):'), '') || '').trim();
    }
    try {
      await on.login(name);
      on.wantOnline = true;
      on.connect();
      this.bulletinOnce();
    } catch (e) {
      if (e.maintenance && e.maintenance.active) { this.showMaintenance(); return; }
      window.alert(`${tr('Could not go online', 'Gagal online')}: ${e.message}`);
      return;
    }
    if (hasSave()) g.continueGame(); else g.newGame();
  }

  // ---- account panel (Daftar Baru / Masuk: Google or Email + OTP) ----
  /** Pilih Karakter / Ubah Karakter. */
  pickCharacter(after, opts) { return showCharacter(this.game, after, opts); }

  showLogin(after, mode) {
    const on = this.game.online;
    return showAccount(this, after, mode || (on && on.emailMode === 'on' ? 'register' : 'login'));
  }

  async logout() {
    await this.game.online.logout();
    this.showTitle();
  }

  markTitle() {
    this.titleButtons.forEach((b, i) => b.classList.toggle('sel', i === this.titleIndex));
    const b = this.titleButtons[this.titleIndex];
    const menu = $('title-menu');
    if (b && menu && menu.scrollHeight > menu.clientHeight + 1) {
      const top = b.offsetTop - menu.offsetTop;
      if (top < menu.scrollTop) menu.scrollTop = top;
      else if (top + b.offsetHeight > menu.scrollTop + menu.clientHeight) menu.scrollTop = top + b.offsetHeight - menu.clientHeight;
      this.titleMoreHint();
    }
  }

  titleKey(code) {
    if (!this.titleButtons) return;
    const n = this.titleButtons.length;
    const step = code === 'ArrowDown' || code === 'KeyS' ? 1 : code === 'ArrowUp' || code === 'KeyW' ? -1 : 0;
    if (step) {
      do { this.titleIndex = (this.titleIndex + step + n) % n; } while (this.titleButtons[this.titleIndex].disabled);
      this.markTitle();
      play('click');
    }
    if (code === 'Enter' || code === 'Space') this.titleButtons[this.titleIndex].click();
  }

  hideTitle() {
    $('title').classList.add('hidden');
  }

  openInfo(which) {
    this.tab = which;
    this.infoOnly = true;
    $('pause').classList.remove('hidden');
    this.renderPause();
  }

  // ---- pause ----
  openPause() {
    this.infoOnly = false;
    this.tab = 'map';
    $('pause').classList.remove('hidden');
    this.renderPause();
  }

  closePause() {
    $('pause').classList.add('hidden');
  }

  renderPause() {
    const tabs = this.infoOnly
      ? [[this.tab, t(this.tab === 'controls' ? 'Controls' : 'Credits')], ['back', t('Back')]]
      : [['map', 'Map'], ['story', 'Story'], ['stats', 'Stats'], ['settings', 'Settings'], ['controls', 'Controls'], ['game', 'Game']].map(([a, b]) => [a, t(b)]);
    const bar = $('pause-tabs');
    bar.innerHTML = '';
    for (const [id, label] of tabs) {
      const b = document.createElement('button');
      b.textContent = label;
      b.classList.toggle('sel', id === this.tab);
      b.addEventListener('click', () => {
        play('click');
        if (id === 'back') { this.closePause(); return; }
        this.tab = id;
        this.renderPause();
      });
      bar.appendChild(b);
    }
    const body = $('pause-body');
    body.innerHTML = '';
    const g = this.game;
    if (this.tab === 'map') {
      const c = document.createElement('canvas');
      c.width = 520;
      c.height = 520;
      body.appendChild(c);
      drawFullMap(c, g, g.time);
    } else if (this.tab === 'story') {
      const log = g.missions.briefLog();
      const next = STORY[g.missions.next];
      body.innerHTML = `<div class="log"><h3>Nico Vale &middot; Port Halcyon</h3>${log.map((m) => `<p><b>${t(m.title)}.</b> ${t(m.text)}</p>`).join('') || `<p>${tr('Nico just got off the bus at Bayview.', 'Nico baru turun dari bus di Bayview.')}</p>`}
        ${next ? `<h3>${tr('Next', 'Berikutnya')}</h3><p><b>${t(next.title)}</b> &middot; ${next.giver === 'Nico' ? tr('in progress', 'sedang jalan') : tr(`see ${next.giver} (yellow ${next.giver[0]} on the map)`, `temui ${next.giver} (huruf kuning ${next.giver[0]} di peta)`)}</p>` : tr('<h3>Story complete</h3><p>The Ferro Ledger is out. Sun Tokens and the city are still waiting.</p>', '<h3>Cerita tamat</h3><p>Buku Besar Ferro udah kebongkar. Sun Token dan kotanya masih nungguin kamu.</p>')}</div>`;
    } else if (this.tab === 'stats') {
      const s = g.stats;
      const rows = [
        ['Missions passed', `${s.missions} / ${STORY.length}`], ['Cash', `$${g.money.toLocaleString('en-US')}`], ['Sun Tokens', `${g.places.takenTokens().length} / 20`],
        ['Cars stolen', s.carsStolen], ['Cars sold to Rustline', s.carsSold], ['Distance driven', `${(s.distance / 1000).toFixed(1)} km`],
        ['Takedowns', s.kills], ['Highest heat', s.maxHeat], ['Times flatlined', s.deaths], ['Times arrested', s.busts], ['Time on the streets', `${Math.floor(s.playTime / 60)} min`],
      ];
      body.innerHTML = `<table>${rows.map(([a, b]) => `<tr><td>${t(a)}</td><td>${b}</td></tr>`).join('')}</table>`;
    } else if (this.tab === 'settings') {
      body.innerHTML = '';
      const add = (label, value, min, max, step, onInput) => {
        const row = document.createElement('div');
        row.className = 'row';
        row.innerHTML = `<span>${t(label)}</span>`;
        const input = document.createElement('input');
        Object.assign(input, { type: 'range', min, max, step, value });
        input.addEventListener('input', () => { onInput(Number(input.value)); this.saveSettings(); });
        row.appendChild(input);
        body.appendChild(row);
      };
      add('Master volume', volume.master, 0, 1, 0.05, (v) => { volume.master = v; setVolumes(); });
      add('Radio volume', volume.music, 0, 1, 0.05, (v) => { volume.music = v; setVolumes(); });
      add('Effects volume', volume.sfx, 0, 1, 0.05, (v) => { volume.sfx = v; setVolumes(); });
      add('Mouse sensitivity', g.rig.sensitivity * 1000, 0.8, 6, 0.1, (v) => { g.rig.sensitivity = v / 1000; });
      add('Time of day', g.clock, 0, 23.9, 0.1, (v) => { g.clock = v; });
      const lr = document.createElement('div');
      lr.className = 'row';
      lr.innerHTML = `<span>${tr('Language', 'Bahasa')}</span>`;
      const lb = document.createElement('button');
      lb.id = 'lang-toggle';
      lb.textContent = getLang() === 'en' ? 'English' : 'Indonesia';
      lb.title = 'Bahasa: Indonesia / English';
      lb.addEventListener('click', () => { play('click'); toggleLang(); this.renderPause(); });
      lr.appendChild(lb);
      body.appendChild(lr);
      // Efek senjata (v1.4.1): Rendah turns off skin auras and extra particles for slower phones
      const fr = document.createElement('div');
      fr.className = 'row';
      fr.innerHTML = `<span>${tr('Weapon effects', 'Efek senjata')}</span>`;
      const fb = document.createElement('button');
      fb.id = 'fx-toggle';
      fb.textContent = weaponFx.high ? tr('High', 'Tinggi') : tr('Low', 'Rendah');
      fb.title = tr('Low: no auras or extra particles (faster on phones)', 'Rendah: tanpa aura & partikel tambahan (lebih ringan di HP)');
      fb.addEventListener('click', () => { play('click'); weaponFx.high = !weaponFx.high; this.saveSettings(); this.renderPause(); });
      fr.appendChild(fb);
      body.appendChild(fr);
    } else if (this.tab === 'controls') {
      body.innerHTML = `<table>${CONTROLS.map(([k, v]) => `<tr><td>${t(v)}</td><td>${t(k)}</td></tr>`).join('')}</table>`;
    } else if (this.tab === 'credits') {
      body.innerHTML = tr(`<div class="log"><h3>Neon Harbor</h3><p>An original open-world crime game set in the fictional coastal city of Port Halcyon.</p>
        <p>City, characters, vehicles, story, radio music and sound are all made for this game, procedurally, in code. Rendering by three.js (MIT).</p>
        <p>Made by an AI agent for the make.fun bounty.</p></div>`, `<div class="log"><h3>Neon Harbor</h3><p>Game kriminal open-world original di kota pantai fiksi Port Halcyon.</p>
        <p>Kota, karakter, kendaraan, cerita, musik radio dan suara semuanya dibikin khusus buat game ini, langsung lewat kode. Grafis pakai three.js (MIT).</p>
        <p>Dibikin oleh agen AI untuk bounty make.fun.</p></div>`);
    } else if (this.tab === 'game') {
      const save = readSave();
      body.innerHTML = '';
      const info = document.createElement('p');
      info.textContent = save ? tr(`Last save: ${new Date(save.savedAt).toLocaleString()} \u00b7 mission ${Math.min(save.next + 1, STORY.length)}`, `Simpanan terakhir: ${new Date(save.savedAt).toLocaleString('id-ID')} \u00b7 misi ${Math.min(save.next + 1, STORY.length)}`) : tr('No save yet. Save here or at the Bayview safehouse (H on the map).', 'Belum ada simpanan. Simpan di sini atau di rumah aman Bayview (H di peta).');
      body.appendChild(info);
      const buttons = [
        ['Resume', () => g.resume()],
        ['Save game', () => { g.saveGame(); this.renderPause(); }],
        [tr('Change Character', 'Ubah Karakter'), () => showCharacter(g, () => this.renderPause())],
        ['Load last save', () => g.continueGame(), !save],
        ['Quit to title', () => g.quitToTitle()],
      ];
      for (const [label, action, disabled] of buttons) {
        const b = document.createElement('button');
        b.textContent = t(label);
        b.disabled = !!disabled;
        b.style.display = 'block';
        b.style.margin = '8px 0';
        b.style.width = '280px';
        b.addEventListener('click', () => { play('click'); action(); });
        body.appendChild(b);
      }
    }
  }

  saveSettings() {
    writeSettings({ master: volume.master, music: volume.music, sfx: volume.sfx, sensitivity: this.game.rig.sensitivity, fx: weaponFx.high ? 'high' : 'low' });
  }

  // ---- TOKO (4 Des 2026): two currencies. Koin = in-game money (earned by playing), Berlian = premium (top up).
  // Tabs: Koin | Berlian | Makanan | Rumah & Mobil | Top Up | Event. Every price comes from catalog.js; the
  // online server checks every purchase. Offline, Koin things still work from the local save.
  openShop(tab = 'koin', houseId = null) {
    const g = this.game;
    this.shopTab = tab === 'senjata' ? 'koin' : tab === 'premium' ? 'berlian' : tab;
    this.focusHouse = houseId;
    this.shopMsg = '';
    g.setMode('shop');
    $('shop').classList.remove('hidden');
    this.renderShop();
    if (this.shopTab === 'event' && g.online.loggedIn) g.online.events().then(() => this.refreshOpenPanels()).catch(() => {});
    this.loadPhase2(this.shopTab);
    if (this.shopTab === 'teman' && g.online.gm) g.online.modCmd('reports');
  }

  openHouse(id) {
    this.openShop('rumah', id);
  }

  refreshOpenPanels() {
    if (!$('shop').classList.contains('hidden') && !this.paying) this.renderShop();
  }

  say(msg) {
    this.shopMsg = msg;
    this.paying = false;
    this.renderShop();
  }

  renderShop() {
    const g = this.game;
    const on = g.online;
    const body = $('shop-body');
    if (!(this.shopTab === 'berlian' && this.berlianSub === 'skin' && on && (on.profile || on.demoMode))) this.disposeSkinPreview();
    $('shop-title').textContent = { koin: 'Toko Koin', berlian: 'Toko Berlian', makanan: 'Warung Makan', rumah: 'Rumah & Mobil', topup: 'Top Up Berlian', event: 'Event', ...PHASE2_TITLES }[this.shopTab];
    body.innerHTML = '';
    const tabs = document.createElement('div');
    tabs.className = 'shop-tabs';
    for (const [id, label] of [['koin', 'Koin'], ['berlian', 'Berlian'], ['makanan', 'Makanan'], ['rumah', 'Rumah & Mobil'], ['topup', 'Top Up'], ['event', 'Event'], ...PHASE2_TABS]) {
      const b = document.createElement('button');
      b.textContent = label;
      b.classList.toggle('sel', id === this.shopTab);
      b.addEventListener('click', () => { play('click'); this.openShop(id); });
      tabs.appendChild(b);
    }
    body.appendChild(tabs);
    // both balances are always on top
    const wallet = document.createElement('p');
    wallet.className = 'wallet';
    wallet.innerHTML = on.unlimited
      ? '<span class="koin">&#9679; &#8734; Koin</span> &nbsp; <span class="gem">&#9670; &#8734; Berlian</span> &nbsp; <small>' + (on.gm ? 'GM: belanja gratis' : 'Co-GM: belanja gratis untuk diri sendiri') + '</small>'
      : `<span class="koin">&#9679; ${Math.floor(g.money).toLocaleString('id-ID')} Koin</span> &nbsp; <span class="gem">&#9670; ${on.berlian.toLocaleString('id-ID')} Berlian</span>${on.demoMode ? ' &nbsp; <small class="demo-tag">Akun Demo (offline) — Berlian demo tidak bisa dipakai online</small>' : ''}`;
    body.appendChild(wallet);
    if (this.shopMsg) {
      const m = document.createElement('p');
      m.className = 'note demo';
      m.textContent = this.shopMsg;
      body.appendChild(m);
    }
    ({ koin: () => this.shopKoin(body), berlian: () => this.shopBerlian(body), makanan: () => this.shopFood(body), rumah: () => this.shopHouses(body), topup: () => this.shopTopup(body), event: () => this.shopEvent(body), kerja: () => this.shopKerja(body), peringkat: () => this.shopBoards(body), garasi: () => this.shopGarage(body), teman: () => this.shopSocial(body) })[this.shopTab]();
    const close = document.createElement('button');
    close.textContent = 'Keluar (Esc)';
    close.style.marginTop = '10px';
    close.addEventListener('click', () => this.closeShop());
    body.appendChild(close);
  }

  row(body, title, sub, buttons, swatch = null) {
    const row = document.createElement('div');
    row.className = 'row';
    const t = document.createElement('span');
    t.innerHTML = `${swatch ? `<i class="swatch" style="background:${swatch}"></i>` : ''}${title}${sub ? `<small>${sub}</small>` : ''}`;
    const btns = document.createElement('span');
    btns.className = 'btns';
    for (const [label, disabled, fn] of buttons) {
      const b = document.createElement('button');
      b.innerHTML = label;
      b.disabled = !!disabled;
      b.addEventListener('click', () => { if (!b.disabled) fn(b); });
      btns.appendChild(b);
    }
    row.append(t, btns);
    body.appendChild(row);
  }

  head(body, text) {
    const h = document.createElement('h3');
    h.className = 'shop-head';
    h.textContent = text;
    body.appendChild(h);
  }

  /** Berlian shop: online account, or the offline Akun Demo when there's no account on this run. */
  needBerlian(body) {
    const on = this.game.online;
    if (on.demoMode) return false;
    return this.needOnline(body);
  }

  needOnline(body) {
    const on = this.game.online;
    if (on.available && on.profile) return false;
    const p = document.createElement('p');
    p.className = 'note';
    p.textContent = !on.available ? (on.loginMode === 'off' && on.probed ? 'Login belum diaktifkan di server ini. Berlian & Top Up belum bisa dipakai.' : 'Berlian & Top Up butuh server online. Sekarang lagi main offline.')
      : on.loginMode === 'google' ? tr('Log in or sign up first (title menu > Masuk / Daftar Baru) to use Berlian & Top Up.', 'Masuk atau Daftar dulu (menu awal > Masuk / Daftar Baru) biar bisa pakai Berlian & Top Up.')
        : 'Masuk "Main Online" dulu dari menu awal biar bisa pakai Berlian.';
    body.appendChild(p);
    return true;
  }

  priceLabel(item) {
    return itemCurrency(item) === 'koin' ? `&#9679; ${itemPrice(item).toLocaleString('id-ID')} Koin` : `&#9670; ${itemPrice(item).toLocaleString('id-ID')}`;
  }

  /** Is this shop item already owned (permanent weapons/cars), or can't it be bought yet? */
  itemState(item) {
    const g = this.game;
    const p = g.player;
    const on = g.online;
    const prof = on.profile || (on.demoMode ? on.demoAcct.profile : null);
    const owned = item.permanent && ((prof && prof.permanent.includes(item.id)) || (item.weapons && item.weapons.every((w) => p.owned.has(w))) || (item.car && g.cars.has(item.car)));
    const needs = item.needs && !p.owned.has(item.needs) ? WEAPONS[item.needs].name : null;
    return { owned, needs };
  }

  /** Buy one shop item. Online: the server checks and charges; offline: Koin items from the local save. */
  async buyItem(item, b) {
    const g = this.game;
    const on = g.online;
    const p = g.player;
    if (b) b.disabled = true;
    const koin = itemCurrency(item) === 'koin';
    if (item.heal && p.body.health >= 100) { this.say('Darahmu masih penuh'); return; }
    try {
      if (on.available && on.profile) {
        await on.buy(item.id, koin ? 'koin' : 'berlian');
        if (koin && !on.shopFree) g.addMoney(-itemPrice(item));
      } else {
        if (!koin) {
          if (!on.demoMode) { this.say('Barang Berlian butuh Main Online'); return; }
          await on.demoAcct.buy(item.id); // Akun Demo: local demo Berlian only
        } else {
          if (g.money < itemPrice(item)) { play('fail'); this.say('Koin kurang'); return; }
          g.addMoney(-itemPrice(item));
        }
      }
    } catch (e) { play('fail'); this.say(e.message); return; }
    g.applyItem(item);
    if (item.car) { g.cars.add(item.car); g.saveGame(true); }
    play('cash');
    if (on.loggedIn) on.syncCash();
    this.say(item.heal ? `${item.name} dimakan, darah +${item.heal}` : `${item.name} berhasil dibeli`);
  }

  itemRow(body, item) {
    const g = this.game;
    const { owned, needs } = this.itemState(item);
    const koin = itemCurrency(item) === 'koin';
    const broke = g.online.shopFree ? false : koin ? g.money < itemPrice(item) : g.online.berlian < itemPrice(item);
    const w = item.weapons && WEAPONS[item.weapons[0]];
    const sub = [item.desc, w && !item.ammo?.grenade ? `kelas ${w.tier}/8` : '', needs ? `butuh ${needs}` : ''].filter(Boolean).join(' · ');
    this.row(body, `${item.name}${owned ? ' (punya)' : ''}`, sub, [[owned ? 'Sudah punya' : this.priceLabel(item), owned || needs || broke || (item.armor && g.player.armor >= 100), (b) => this.buyItem(item, b)]]);
  }

  shopKoin(body) {
    this.head(body, 'Senjata (Koin)');
    for (const item of PREMIUM_ITEMS.filter((i) => i.cat === 'senjata' && itemCurrency(i) === 'koin')) this.itemRow(body, item);
    this.head(body, 'Peluru (Koin)');
    for (const item of PREMIUM_ITEMS.filter((i) => i.cat === 'peluru' && itemCurrency(i) === 'koin')) this.itemRow(body, item);
    this.head(body, 'Lain-lain');
    for (const item of PREMIUM_ITEMS.filter((i) => i.cat === 'lain' && itemCurrency(i) === 'koin')) this.itemRow(body, item);
    const p = document.createElement('p');
    p.className = 'note';
    p.textContent = 'Koin didapat dari main (misi, sewa rumah, event). Senjata lain, skin, kostum dan roket Basoka ada di tab Berlian.';
    body.appendChild(p);
  }

  shopBerlian(body) {
    const g = this.game;
    const on = g.online;
    if (this.needBerlian(body)) return;
    const sub = this.berlianSub || 'senjata';
    const tabs = document.createElement('div');
    tabs.className = 'shop-tabs sub';
    for (const [id, label] of [['senjata', 'Senjata'], ['skin', 'Skin Senjata'], ['kostum', 'Kostum'], ['roket', 'Peluru Basoka']]) {
      const b = document.createElement('button');
      b.textContent = label;
      b.classList.toggle('sel', id === sub);
      b.addEventListener('click', () => { play('click'); this.berlianSub = id; this.shopMsg = ''; this.renderShop(); });
      tabs.appendChild(b);
    }
    body.appendChild(tabs);
    if (sub === 'senjata') {
      for (const item of PREMIUM_ITEMS.filter((i) => i.cat === 'senjata' && itemCurrency(i) === 'berlian')) this.itemRow(body, item);
      this.head(body, 'Tukar');
      for (const item of PREMIUM_ITEMS.filter((i) => i.cat === 'lain' && itemCurrency(i) === 'berlian')) this.itemRow(body, item);
    } else if (sub === 'roket') {
      for (const item of PREMIUM_ITEMS.filter((i) => i.cat === 'peluru' && itemCurrency(i) === 'berlian')) this.itemRow(body, item);
    } else if (sub === 'skin') this.shopSkins(body);
    else this.shopCostumes(body);
    if (on.berlian < 50) {
      const p = document.createElement('p');
      p.className = 'note';
      p.textContent = on.demoMode ? 'Berlian demo habis. Top Up Berlian asli cuma ada di Main Online.' : 'Berlian kurang? Buka tab Top Up.';
      body.appendChild(p);
    }
  }

  // Skin Senjata (v1.4.1): pick a weapon, see it turn in 3D with the skin, buy with Berlian only, wear / take off.
  shopSkins(body) {
    const g = this.game;
    const on = g.online.shopAcct; // online account or offline Akun Demo
    const prof = on.profile;
    const mine = new Set(prof.skins || []);
    const wearing = prof.skinOn || {};
    const weapon = this.skinWeapon || 'pistol';
    const tabs = document.createElement('div');
    tabs.className = 'shop-tabs sub skin-weapons';
    for (const id of SKIN_WEAPONS) {
      const b = document.createElement('button');
      b.textContent = WEAPONS[id].name;
      b.classList.toggle('sel', id === weapon);
      b.addEventListener('click', () => { play('click'); this.skinWeapon = id; this.skinLook = wearing[id] || null; this.renderShop(); });
      tabs.appendChild(b);
    }
    body.appendChild(tabs);
    const worn = wearing[weapon] ? findSkin(wearing[weapon]) : null;
    const lookId = this.skinLook !== undefined && this.skinLook !== null && this.skinLook.startsWith(`${weapon}_`) ? this.skinLook : worn ? worn.id : null;
    const look = lookId ? findSkin(lookId) : null;
    // one preview renderer for the whole tab; the canvas moves into each new render
    try {
      if (!this.skinPreview) this.skinPreview = new SkinPreview(320, 170);
      const box = document.createElement('div');
      box.className = 'skin-preview-box';
      box.appendChild(this.skinPreview.canvas);
      const cap = document.createElement('small');
      cap.textContent = `${WEAPONS[weapon].name} · ${look ? look.name : 'standar'}${look && look.fx >= 3 ? ' · efek naga (kosmetik)' : look && look.fx >= 2 ? ' · efek galaksi (kosmetik)' : ''}`;
      box.appendChild(cap);
      body.appendChild(box);
      this.skinPreview.show(weapon, look);
    } catch { /* no WebGL for a second canvas: the list still works */ }
    this.head(body, `Skin ${WEAPONS[weapon].name}${g.player.owned.has(weapon) || weapon === 'fists' ? '' : ' (belum punya senjatanya)'}`);
    if (worn) this.row(body, `Dipakai: ${worn.name}`, '', [['Lepas skin', false, async () => { try { await on.wearSkin(weapon, null); this.skinLook = null; this.say(`Skin ${WEAPONS[weapon].name} dilepas`); } catch (e) { this.say(e.message); } }]]);
    for (const st of SKIN_STYLES) {
      const sk = WEAPON_SKINS.find((x) => x.id === `${weapon}_${st.key}`);
      if (!sk) continue;
      const has = mine.has(sk.id);
      const on1 = wearing[weapon] === sk.id;
      const view = ['Lihat', lookId === sk.id, () => { play('click'); this.skinLook = sk.id; this.renderShop(); }];
      const btn = has
        ? [on1 ? 'Dipakai' : 'Pakai', on1, async () => { try { await on.wearSkin(weapon, sk.id); this.skinLook = sk.id; this.say(`Skin ${sk.name} dipakai di ${WEAPONS[weapon].name}`); } catch (e) { this.say(e.message); } }]
        : [`&#9670; ${sk.berlian}`, on.berlian < sk.berlian, async (b) => { b.disabled = true; try { await on.buySkin(sk.id); play('cash'); this.skinLook = sk.id; this.say(`Skin ${WEAPONS[weapon].name} ${sk.name} dibeli & dipakai`); } catch (e) { play('fail'); this.say(e.message); } }];
      const sub = st.fx >= 3 ? 'pola naga bergerak, aura bara, tembakan api, efek kill naga' : st.fx >= 2 ? 'bintang berkilau, peluru ungu' : st.fx >= 1 ? 'berkilau' : st.glow ? 'garis menyala' : 'pola kamuflase';
      this.row(body, `${sk.name}${has ? ' (punya)' : ''}`, `${sub} · kosmetik, kelihatan pemain lain`, [view, btn], skinSwatch(st));
    }
    const note = document.createElement('p');
    note.className = 'note';
    note.textContent = 'Skin cuma bisa dibeli pakai Berlian. Cuma tampilan: damage & statistik senjata tetap sama.';
    body.appendChild(note);
  }

  /** Drop the skin preview renderer (shop closed or another tab). */
  disposeSkinPreview() {
    if (this.skinPreview) { this.skinPreview.dispose(); this.skinPreview = null; }
  }

  shopCostumes(body) {
    const g = this.game;
    const on = g.online.shopAcct; // online account or offline Akun Demo
    const prof = on.profile;
    const mine = new Set(prof.costumes || []);
    const wear = async (id) => { try { await on.wearCostume(id); this.say(id ? `Kostum ${findCostume(id).name} dipakai` : 'Kostum dilepas'); } catch (e) { this.say(e.message); } };
    if (prof.costume) this.row(body, `Dipakai: ${findCostume(prof.costume)?.name || '-'}`, '', [['Lepas', false, () => wear(null)]]);
    for (const c of SHOP_COSTUMES) {
      const has = mine.has(c.id);
      const btn = has ? [prof.costume === c.id ? 'Dipakai' : 'Pakai', prof.costume === c.id, () => wear(c.id)]
        : [`&#9670; ${c.berlian}`, on.berlian < c.berlian, async (b) => { b.disabled = true; try { await on.buyCostume(c.id); play('cash'); this.say(`Kostum ${c.name} dibeli`); } catch (e) { play('fail'); this.say(e.message); } }];
      this.row(body, c.name, c.desc, [btn], c.look.glow || c.look.shirt);
    }
    this.head(body, 'Kostum event (tidak dijual)');
    for (const c of COSTUMES.filter((x) => x.berlian === null)) {
      const has = mine.has(c.id);
      this.row(body, `${c.name}${has ? '' : ' (terkunci)'}`, c.from || c.desc, has ? [[prof.costume === c.id ? 'Dipakai' : 'Pakai', prof.costume === c.id, () => wear(c.id)]] : [], c.look.glow || c.look.shirt);
    }
    const p = document.createElement('p');
    p.className = 'note';
    p.textContent = g.online.demoMode ? 'Akun Demo: kostum ini cuma tersimpan di HP ini untuk main offline. Kostum event cuma dari event Main Online.' : 'Kostum permanen dan kelihatan pemain lain saat Main Online.';
    body.appendChild(p);
  }

  shopFood(body) {
    this.head(body, 'Makanan (Koin) · nambah darah');
    for (const item of PREMIUM_ITEMS.filter((i) => i.cat === 'makanan')) this.itemRow(body, item);
    const p = document.createElement('p');
    p.className = 'note';
    p.textContent = `Darahmu sekarang ${Math.round(this.game.player.body.health)}/100.`;
    body.appendChild(p);
  }

  shopHouses(body) {
    const g = this.game;
    const on = g.online;
    this.head(body, 'Rumah (Koin)');
    const list = this.focusHouse ? [findHouse(this.focusHouse), ...HOUSES.filter((h) => h.id !== this.focusHouse)] : HOUSES;
    for (const h of list) {
      const owned = g.houses.has(h.id);
      const sub = owned ? `Punyamu · sewa +${h.rent} Koin/menit · tempat simpan & bangun lagi` : `Sewa +${h.rent} Koin/menit kalau sudah dibeli`;
      if (owned) {
        const here = this.focusHouse === h.id;
        this.row(body, `${h.name}`, sub, here ? [['Simpan game', false, () => { g.saveGame(); this.say(`Game disimpan di ${h.name}`); }]] : []);
        continue;
      }
      const canOnline = on.available && on.profile;
      const buy = async (b) => {
        b.disabled = true;
        const free = canOnline && on.shopFree;
        if (!free && g.money < h.cash) { play('fail'); this.say('Koin kurang'); return; }
        if (canOnline) {
          try { await on.buy(h.id, 'koin'); } catch (e) { play('fail'); this.say(e.message); return; }
        }
        if (!free) g.addMoney(-h.cash);
        g.houses.add(h.id);
        g.places.refreshHouses();
        play('cash');
        g.saveGame();
        this.say(`Selamat, ${h.name} sekarang punyamu!`);
      };
      this.row(body, h.name, sub, [[`&#9679; ${h.cash.toLocaleString('id-ID')} Koin`, !(canOnline && on.shopFree) && g.money < h.cash, (b) => buy(b)]]);
    }
    this.head(body, 'Mobil (Koin) · punya selamanya, panggil dari sini');
    for (const item of PREMIUM_ITEMS.filter((i) => i.cat === 'mobil')) {
      const has = g.cars.has(item.car) || (on.profile && on.profile.permanent.includes(item.id));
      if (has) {
        this.row(body, `${item.name} (punya)`, `${item.desc} · top speed ${VEHICLES[item.car].maxSpeed}`, [['Panggil', !!g.player.vehicle, () => { g.callCar(item.car); this.closeShop(); }]]);
      } else this.row(body, item.name, `${item.desc} · top speed ${VEHICLES[item.car].maxSpeed}`, [[this.priceLabel(item), g.money < itemPrice(item), (b) => this.buyItem(item, b)]]);
    }
    const p = document.createElement('p');
    p.className = 'note';
    p.textContent = 'Rumah ditandai cincin emas di peta kota. Mobilmu muncul di sebelahmu (tanda hijau di peta).';
    body.appendChild(p);
  }

  // ---- Event panel (data from the server's /api/events; the server decides every reward)
  shopEvent(body) {
    const g = this.game;
    const on = g.online;
    if (this.needOnline(body)) return;
    const ev = on.eventState;
    if (!ev) { const p = document.createElement('p'); p.textContent = 'Memuat event...'; body.appendChild(p); return; }
    const L = ev.login;
    this.head(body, 'Kumpul Login 7 Hari');
    const days = document.createElement('div');
    days.className = 'login-days';
    L.rewards.forEach((r, i) => {
      const d = document.createElement('div');
      const n = i + 1;
      const done = n <= L.streak;
      d.className = `day${done ? ' done' : ''}${!L.claimedToday && n === L.nextDay ? ' next' : ''}`;
      d.innerHTML = `<b>Hari ${n}</b><small>${rewardText(r)}</small>`;
      days.appendChild(d);
    });
    body.appendChild(days);
    this.row(body, L.claimedToday ? 'Hadiah hari ini sudah diambil' : `Ambil hadiah hari ${L.nextDay}`, 'Login tiap hari (WIB). Bolong sehari = mulai lagi dari hari 1. Hari 7: kostum Login Setia.', [[L.claimedToday ? 'Besok lagi' : 'Ambil', L.claimedToday, async (b) => { b.disabled = true; try { await on.claimLogin(); play('cash'); this.say('Hadiah login diambil'); } catch (e) { this.say(e.message); } }]]);

    this.head(body, 'Berburu Harta & Bos');
    const h = ev.hunt;
    const act = on.hunt || h.active;
    if (act) this.row(body, 'BERBURU SEDANG JALAN', `${act.chests.filter((c) => !c.takenBy).length} peti tersisa · ${act.boss.name} darah ${act.boss.hp} ${act.boss.killedBy ? `(dikalahkan ${act.boss.killedBy})` : ''} · tanda emas di peta`, []);
    else this.row(body, 'Jadwal Berburu', `Tiap hari jam ${h.hoursWIB.map((x) => `${String(x).padStart(2, '0')}.00`).join(', ')} WIB, ${h.durationMin} menit${h.nextAt ? ` · berikutnya ${wibClock(h.nextAt)}` : ''}. Hadiah bos: kostum Pemburu Harta.`, []);

    this.head(body, 'Event Musiman');
    for (const c of ev.season.claims) {
      const got = ev.season.claimed.includes(c.id);
      const soon = c.soon;
      const sub = `${findCostume(c.costume)?.name || ''} · ${c.active ? 'AKTIF sampai' : soon ? `SEGERA HADIR · mulai ${countdown(c.startsIn)} lagi ·` : 'mulai'} ${c.active ? c.to.replace('T', ' ') : c.from.replace('T', ' ')} WIB`;
      this.row(body, `${c.name}${soon ? ' (Segera hadir)' : ''}`, sub, c.active ? [[got ? 'Sudah diambil' : 'Ambil kostum', got, async (b) => { b.disabled = true; try { await on.claimSeason(c.id); play('cash'); this.say(`${c.name} diambil`); } catch (e) { this.say(e.message); } }]] : []);
    }
    for (const u of ev.upcoming || []) if (!ev.season.claims.some((c) => c.id === u.id)) this.row(body, `${u.name} (Segera hadir)`, `mulai ${countdown(u.startsIn)} lagi · ${u.from.replace('T', ' ')} WIB`, []);
    const tb = ev.topupBonus;
    this.head(body, 'Bonus Top Up');
    this.row(body, tb.enabled ? `Bonus Top Up +${tb.pct}% AKTIF` : 'Event Bonus Top Up belum aktif', tb.enabled ? `sampai ${tb.to.replace('T', ' ')} WIB` : 'Nanti diumumkan. Bonus top up biasa (+2% s/d +10%) tetap jalan.', []);

    if (ev.gm && on.gm) { this.gmPanel(body); this.gmModeration(body); }
  }

  gmPanel(body) {
    const on = this.game.online;
    this.head(body, 'Panel GM (khusus GM)');
    const box = document.createElement('div');
    box.className = 'gm-panel';
    const ids = [...on.remotes.values()].map((r) => `<option value="${r.id}">${r.name.replace(/[<>&"]/g, '')}</option>`).join('');
    box.innerHTML = `
      <label>Kirim ke <select id="gm-to"><option value="room">Semua di room</option>${ids}</select></label>
      <label>Hadiah <select id="gm-kind"><option value="berlian">Berlian</option><option value="cash">Koin</option><option value="costume">Kostum</option><option value="item">Item permanen</option></select></label>
      <label>Jumlah / id <input id="gm-amount" value="50" maxlength="24"></label>
      <button id="gm-gift">Bagi hadiah</button>
      <label>Pengumuman <input id="gm-text" maxlength="160" placeholder="Tulis pengumuman"></label>
      <button id="gm-announce">Umumkan</button>
      <button id="gm-hunt">Mulai Berburu sekarang</button>
      <label>Maintenance (menit) <input id="gm-mt-min" value="5" maxlength="3"></label>
      <label>Pesan <input id="gm-mt-msg" maxlength="160" value="Update event baru"></label>
      <button id="gm-mt-on">Mulai Maintenance</button> <button id="gm-mt-off">Selesai Maintenance</button>`;
    body.appendChild(box);
    const v = (id) => box.querySelector(id).value;
    box.querySelector('#gm-gift').onclick = () => {
      const kind = v('#gm-kind');
      on.gmCmd('gift', { to: v('#gm-to'), kind, amount: Number(v('#gm-amount')), id: v('#gm-amount') });
      if (kind === 'costume' && !findCostume(v('#gm-amount'))) this.say(`Id kostum: ${COSTUMES.map((c) => c.id).join(', ')}`);
    };
    box.querySelector('#gm-announce').onclick = () => on.gmCmd('announce', { text: v('#gm-text') });
    box.querySelector('#gm-hunt').onclick = () => on.gmCmd('hunt');
    box.querySelector('#gm-mt-on').onclick = async () => { try { await on.setMaintenance(true, Number.isFinite(parseFloat(v('#gm-mt-min'))) ? parseFloat(v('#gm-mt-min')) : 5, v('#gm-mt-msg')); this.say('Maintenance dimulai: pemain dapat peringatan hitung mundur'); } catch (e) { this.say(e.message); } };
    box.querySelector('#gm-mt-off').onclick = async () => { try { await on.setMaintenance(false); this.say('Maintenance selesai, pemain bisa masuk lagi'); } catch (e) { this.say(e.message); } };
  }

  // ---- Info Pembaruan (patch bulletin)
  openBulletin(onClose = null) {
    const old = document.getElementById('bulletin');
    if (old) old.remove();
    const box = document.createElement('div');
    box.id = 'bulletin';
    box.className = 'overlay bulletin';
    const notes = BULLETIN.map((b) => `<section><h3>Versi ${b.version} <small>${b.date}</small></h3><p class="b-title">${b.title}</p><ul>${b.changes.map((c) => `<li>${c}</li>`).join('')}</ul></section>`).join('');
    box.innerHTML = `<div class="panel"><h2>Info Pembaruan</h2>${notes}<button id="bulletin-close">Tutup</button></div>`;
    document.body.appendChild(box);
    box.querySelector('#bulletin-close').onclick = () => { box.remove(); if (onClose) onClose(); };
  }

  shopTopup(body) {
    const g = this.game;
    const on = g.online;
    if (this.needOnline(body)) return;
    if (on.topupMode === 'off') {
      const p = document.createElement('p');
      p.className = 'note';
      p.textContent = 'Top Up belum aktif di server ini.';
      body.appendChild(p);
      return;
    }
    const mode = document.createElement('p');
    mode.className = 'note demo';
    mode.textContent = on.topupMode === 'demo' ? 'MODE DEMO: tidak ada uang sungguhan. Tombol bayar cuma simulasi untuk uji coba.'
      : on.topupMode === 'midtrans-sandbox' ? 'MODE SANDBOX MIDTRANS: pembayaran uji coba, bukan uang sungguhan.' : 'Bayar lewat Midtrans: QRIS (scan pakai m-banking / DANA / OVO / GoPay / ShopeePay), GoPay, atau Virtual Account bank.';
    body.appendChild(mode);
    if (on.topupMode !== 'demo') this.payLegend(body, on.payments || []);
    // first-top-up promo banner, until the first top up is done (GM never sees it)
    const promoOpen = on.profile && on.profile.promo && !on.profile.promo.claimed;
    if (promoOpen) {
      const ban = document.createElement('div');
      ban.className = 'promo-banner';
      ban.innerHTML = `<b>PROMO TOP UP PERTAMA</b><small>Cuma sekali, untuk top up pertamamu:</small>${FIRST_TOPUP_PROMO.tiers.map((t) => `<div class="tier"><b>${t.label}${t.id === 'elite' ? ' ke atas' : ''}</b> ${t.gets.join(' · ')}</div>`).join('')}<small>Top up Rp10.000 belum dapat promo.</small>`;
      body.appendChild(ban);
    }
    const ev = on.eventState && on.eventState.topupBonus;
    for (const pack of TOPUP_PACKAGES) {
      // what this pack gives on top: promo (first top up) or the regular % (later top ups) + event bonus
      const tier = promoOpen ? FIRST_TOPUP_PROMO.tiers.filter((t) => pack.price >= t.min).pop() : null;
      const pct = tier ? tier.bonusPct : regularBonusPct(pack.price);
      const extra = Math.round((pack.berlian * pct) / 100);
      const bonus = tier ? `<b class="bonus promo">Promo +${pct}% (+${extra})</b>` : `<b class="bonus">Bonus +${pct}% (+${extra})</b>`;
      const evb = ev && ev.enabled ? ` <b class="bonus promo">Event +${ev.pct}%</b>` : '';
      this.row(body, `<span class="gem">&#9670;</span> ${pack.label} ${bonus}${evb}`, pack.note || '', [[rupiah(pack.price), false, () => this.payPicker(pack)]]);
    }
    const p = document.createElement('p');
    p.className = 'note';
    p.textContent = 'Harga & jumlah Berlian masih draf. Berlian dipakai buat senjata, skin senjata, kostum dan roket Basoka. Bonus top up biasa: s/d Rp50.000 +2%, Rp50.001–99.999 +3%, Rp100.000–500.000 +5%, di atas Rp500.000 +10%.';
    body.appendChild(p);
    const legal = document.createElement('p');
    legal.className = 'note legal-links';
    legal.innerHTML = 'Dengan top up kamu setuju <a href="legal/syarat.html" target="_blank" rel="noopener">Syarat &amp; Ketentuan</a>, <a href="legal/privasi.html" target="_blank" rel="noopener">Kebijakan Privasi</a> dan <a href="legal/refund.html" target="_blank" rel="noopener">Kebijakan Refund</a>.';
    body.appendChild(legal);
    this.gelarBox(body);
  }

  /** Gelar progress + the table of all titles (Top Up tab). */
  gelarBox(body) {
    const on = this.game.online;
    const spent = (on.profile && on.profile.spent) || 0;
    const box = document.createElement('div');
    box.className = 'gelar-box';
    const head = document.createElement('div');
    head.className = 'gelar-head';
    head.append('Gelar kamu: ');
    const now = titleBadge(on.title);
    head.append(now || Object.assign(document.createElement('i'), { textContent: 'belum ada' }));
    box.append(head);
    const next = on.gm ? null : nextTitle(spent);
    const prog = document.createElement('div');
    prog.className = 'gelar-prog';
    if (on.gm) {
      prog.innerHTML = '<small>Akun pembuat game (GM): di atas semua gelar. Darah tak habis, semua senjata, peluru tak terbatas, semua rumah.</small>';
    } else if (next) {
      const prev = findTitle(on.title);
      const from = prev ? prev.min : 0;
      const pct = Math.max(0, Math.min(100, ((spent - from) / (next.min - from)) * 100));
      prog.innerHTML = `<div class="bar"><i style="width:${pct.toFixed(1)}%;background:${next.color}"></i></div>`;
      const txt = document.createElement('small');
      txt.append(`Total top up ${rupiah(spent)} · ${rupiah(next.min - spent)} lagi ke gelar `);
      txt.append(titleBadge(next.id));
      prog.append(txt);
    } else {
      prog.innerHTML = `<small>Total top up ${rupiah(spent)} · gelar tertinggi sudah kamu pegang!</small>`;
    }
    box.append(prog);
    const table = document.createElement('div');
    table.className = 'gelar-table';
    for (const t of TITLES) {
      const r = document.createElement('div');
      r.className = `gelar-row${on.title === t.id ? ' mine' : ''}`;
      r.append(titleBadge(t.id));
      const v = document.createElement('span');
      v.textContent = `total top up ${rupiah(t.min)}+`;
      r.append(v);
      table.append(r);
    }
    box.append(table);
    const n = document.createElement('p');
    n.className = 'note';
    n.textContent = 'Gelar dihitung dari total semua top up yang sudah dibayar, muncul di atas namamu dan di chat.';
    box.append(n);
    body.appendChild(box);
  }

  demoPay(order, pack) {
    const g = this.game;
    const body = $('shop-body');
    body.innerHTML = `<p class="demo">MODE DEMO</p><p>Pesanan ${pack.label} (total ${rupiah(order.total || pack.price)}). Ini simulasi, tidak ada uang yang ditarik.</p>`;
    this.row(body, 'Bayar (simulasi)', '', [['Bayar', false, async (b) => {
      b.disabled = true;
      try {
        await g.online.demoConfirm(order.orderId);
        play('cash');
        this.shopTab = 'topup';
        this.say(`+${pack.berlian} Berlian masuk (demo)`);
      } catch (e) { this.say(e.message); }
    }], ['Batal', false, () => { this.shopTab = 'topup'; this.renderShop(); }]]);
  }

  /** v1.4.2 (Bos 5 Des): pick the way to pay first; the screen shows Harga paket + Biaya admin = Total bayar.
   *  This is only a preview; the server recomputes the total and Midtrans charges that. */
  payPicker(pack, chosen = null) {
    const on = this.game.online;
    const body = $('shop-body');
    const list = on.methods || PAYMENT_METHODS.filter((m) => !m.needsEnv || (on.payments || []).includes('dana')).map((m) => m.id);
    const methods = PAYMENT_METHODS.filter((m) => list.includes(m.id));
    body.innerHTML = `<h3 class="pay-head">Pilih cara bayar</h3><p class="note">${pack.label} · harga paket ${rupiah(pack.price)}. Biaya admin dari penyedia pembayaran ditambahkan ke total.</p>`;
    if (pack.price < 50000) {
      const h = document.createElement('p');
      h.className = 'note pay-hint';
      h.textContent = 'Tips: untuk paket kecil, Scan QRIS paling murah biaya adminnya. Transfer Bank dan Indomaret/Alfamart kena biaya tetap.';
      body.appendChild(h);
    }
    const grid = document.createElement('div');
    grid.className = 'pay-pick';
    for (const m of methods) {
      const q = topupQuote(pack.price, m.id);
      const b = document.createElement('button');
      b.className = `pay-opt${chosen === m.id ? ' on' : ''}`;
      b.innerHTML = `<span class="pay pay-${m.id}"><i>${m.mark}</i>${m.name}</span><small>admin ${rupiah(q.fee)}</small><b>${rupiah(q.total)}</b>`;
      b.onclick = () => this.payPicker(pack, m.id);
      grid.appendChild(b);
    }
    body.appendChild(grid);
    if (chosen) {
      const m = methods.find((x) => x.id === chosen);
      const q = topupQuote(pack.price, chosen);
      const box = document.createElement('div');
      box.className = 'pay-sum';
      box.innerHTML = `<div><span>Harga paket</span><b>${rupiah(q.price)}</b></div><div><span>Biaya admin ${m.name}</span><b>${rupiah(q.fee)}</b></div><div class="tot"><span>Total bayar</span><b>${rupiah(q.total)}</b></div>`
        + (['indomaret', 'alfamart'].includes(chosen) ? '<small>Kamu dapat kode bayar, tunjukkan ke kasir dan bayar tunai. Berlaku sekitar 24 jam.</small>' : '')
        + '<small>Biaya admin dibayar ke penyedia pembayaran dan tidak bisa dikembalikan.</small>';
      body.appendChild(box);
    }
    this.row(body, '', '', [[chosen ? `Bayar ${rupiah(topupQuote(pack.price, chosen).total)}` : 'Pilih cara bayar dulu', !chosen, async (b) => {
      if (!chosen) return;
      b.disabled = true;
      try {
        const order = await on.topup(pack.id, chosen);
        if (order.mode === 'demo') this.demoPay(order, pack);
        else this.realPay(order, pack);
      } catch (e) { play('fail'); this.say(e.message); b.disabled = false; }
    }], ['Kembali', false, () => { this.shopTab = 'topup'; this.renderShop(); }]]);
  }

  /** v1.4.2: which ways to pay (text/CSS marks only, no brand logos). DANA shows only if the server enabled it. */
  payLegend(body, list) {
    const has = (x) => !list.length || list.includes(x);
    const items = [
      ['qris', 'QR', 'Scan QRIS', has('other_qris')],
      ['gopay', 'GP', 'GoPay', has('gopay')],
      ['shopee', 'SP', 'ShopeePay', has('shopeepay')],
      ['dana', 'DA', 'DANA', list.includes('dana')],
      ['va', 'VA', 'Transfer Bank (VA)', ['bca_va', 'bni_va', 'bri_va', 'permata_va', 'echannel'].some(has)],
      ['idm', 'IM', 'Indomaret', has('indomaret')],
      ['alfa', 'AF', 'Alfamart', has('alfamart')],
    ].filter((x) => x[3]);
    const box = document.createElement('div');
    box.className = 'pay-legend';
    box.innerHTML = `<b>Cara bayar:</b> ${items.map(([k, mark, name]) => `<span class="pay pay-${k}"><i>${mark}</i>${name}</span>`).join('')}`
      + '<small>QRIS bisa di-scan pakai m-banking atau e-wallet apa saja (DANA, OVO, LinkAja, GoPay, ShopeePay). Indomaret/Alfamart: kamu dapat kode bayar, tunjukkan ke kasir dan bayar tunai. Berlian masuk otomatis setelah pembayaran dikonfirmasi (lewat toko bisa beberapa menit). Kode bayar berlaku sekitar 24 jam, lewat dari itu batal sendiri.</small>';
    body.appendChild(box);
  }

  realPay(order, pack) {
    const g = this.game;
    window.open(order.redirectUrl, '_blank', 'noopener');
    const body = $('shop-body');
    body.innerHTML = `<p>Selesaikan pembayaran ${pack.label} (total ${rupiah(order.total || pack.price)}, sudah termasuk biaya admin) di halaman Midtrans yang baru terbuka.</p><p class="note">Berlian masuk otomatis setelah pembayaran dikonfirmasi Midtrans. Bayar di Indomaret/Alfamart? Simpan kode bayarnya, bayar di kasir (berlaku ~24 jam). Berlian masuk beberapa menit setelah bayar, walau game ditutup.</p>`;
    this.row(body, 'Halaman bayar tidak terbuka?', '', [['Buka lagi', false, () => window.open(order.redirectUrl, '_blank', 'noopener')], ['Tutup', false, () => this.closeShop()]]);
    let tries = 0;
    const poll = async () => {
      tries += 1;
      try {
        const s = await g.online.orderStatus(order.orderId);
        if (s.status === 'paid') { play('cash'); this.shopTab = 'topup'; this.say(`+${pack.berlian} Berlian masuk`); return; }
        if (['deny', 'cancel', 'expire', 'failure'].includes(s.status)) { this.shopTab = 'topup'; this.say('Pembayaran batal atau kedaluwarsa'); return; }
      } catch { /* keep trying */ }
      if (tries < 100) setTimeout(poll, 4000);
    };
    setTimeout(poll, 4000);
  }

  closeShop() {
    this.disposeSkinPreview();
    $('shop').classList.add('hidden');
    this.game.setMode('play');
  }
}

/** CSS swatch hinting at a skin pattern. */
function skinSwatch(st) {
  switch (st.pattern) {
    case 'camo': return `radial-gradient(circle at 30% 30%, ${st.camo} 0 25%, transparent 26%), radial-gradient(circle at 70% 70%, #6b7a3a 0 22%, transparent 23%), ${st.color}`;
    case 'carbon': return `repeating-linear-gradient(45deg, #1b1c1f 0 3px, #3a3c42 3px 6px)`;
    case 'crystal': return `linear-gradient(135deg, #e8fbff, ${st.color} 45%, #5aa6e0)`;
    case 'gold': return `linear-gradient(135deg, #fff1a8, ${st.color} 50%, #8a6210)`;
    case 'galaxy': return `radial-gradient(circle at 30% 40%, #fff 0 1px, transparent 2px), radial-gradient(circle at 70% 60%, #d6c2ff 0 1px, transparent 2px), linear-gradient(135deg, #3b1d8f, ${st.color})`;
    case 'dragon': return `radial-gradient(circle at 50% 60%, ${st.glow} 0 20%, transparent 45%), repeating-radial-gradient(circle at 50% 0, #a3160f 0 3px, #4a0606 3px 6px)`;
    default: return st.glow ? `linear-gradient(90deg, ${st.color} 60%, ${st.glow})` : st.color;
  }
}

export { WEAPONS };

Object.assign(Menu.prototype, menuPhase2);
