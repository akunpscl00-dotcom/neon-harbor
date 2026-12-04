// Menus: the title screen, the pause menu (map, story, stats, settings, controls, save/load) and the Lockbox Arms shop.
import { SHOP_ITEMS, WEAPONS } from './config.js';
import { HOUSES, PREMIUM_ITEMS, TOPUP_PACKAGES, TITLES, findHouse, findPremium, findTitle, nextTitle, rupiah } from './catalog.js';
import { titleBadge } from './hud.js';
import { hasSave, readSave, writeSettings } from './save.js';
import { drawFullMap } from './minimap.js';
import { play, volume, setVolumes } from './audio.js';
import { STORY } from './missions.js';

const $ = (id) => document.getElementById(id);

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
  ['1-4, wheel', 'Choose weapon'],
  ['Esc / P', 'Pause menu, map and save'],
  ['B', 'Toko: senjata, item premium, rumah, Top Up Berlian'],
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
    const items = [
      ['Continue', () => this.game.continueGame(), !hasSave()],
      ['New Game', () => this.game.newGame(), false],
      [this.onlineLabel(), () => this.goOnline(), false],
      ...(this.game.online && this.game.online.loginMode === 'google' && this.game.online.loggedIn
        ? [[`Keluar akun (${this.game.online.profile.name})`, () => this.logout(), false]] : []),
      ['Controls', () => this.openInfo('controls'), false],
      ['Credits', () => this.openInfo('credits'), false],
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
    el.append(document.createTextNode('Akun: '));
    const b = document.createElement('b');
    b.textContent = on.profile.name;
    el.append(b);
    const badge = titleBadge(on.title);
    if (badge) el.append(' ', badge);
  }

  onlineLabel() {
    const on = this.game.online;
    if (!on) return 'Main Online';
    if (on.connected) return `Online: ${on.profile.name}`;
    if (!on.available) return on.loginMode === 'off' && on.probed ? 'Main Online (login belum aktif)' : 'Main Online (server tidak ada)';
    return on.loginMode === 'google' && !on.loggedIn ? 'Main Online (masuk Google)' : 'Main Online';
  }

  async goOnline() {
    const g = this.game;
    const on = g.online;
    await on.ready;
    if (!on.available) { await on.probe(); }
    if (!on.available) {
      if (on.loginMode === 'off' && on.probed) window.alert('Login belum diaktifkan di server ini. Main offline dulu ya.');
      this.showTitle();
      return;
    }
    if (on.loginMode === 'google') {
      if (!on.loggedIn) { this.showLogin(() => this.goOnline()); return; }
      on.wantOnline = true;
      on.connect();
      if (hasSave()) g.continueGame(); else g.newGame();
      return;
    }
    let name = on.profile ? on.profile.name : '';
    if (!on.profile) {
      name = (window.prompt('Nama kamu di kota (maks 16 huruf):', '') || '').trim();
    }
    try {
      await on.login(name);
      on.wantOnline = true;
      on.connect();
    } catch (e) {
      window.alert(`Gagal online: ${e.message}`);
      return;
    }
    if (hasSave()) g.continueGame(); else g.newGame();
  }

  // ---- Google login panel ----
  async showLogin(after) {
    const on = this.game.online;
    let box = $('login');
    if (!box) {
      box = document.createElement('div');
      box.id = 'login';
      box.className = 'screen';
      document.body.appendChild(box);
    }
    box.classList.remove('hidden');
    box.innerHTML = `<div class="panel login-panel">
      <div class="panel-head">Masuk dulu</div>
      <p>Main Online, Berlian, rumah premium dan Top Up butuh akun. Masuk pakai akun Google, nggak perlu bikin password baru.</p>
      <div class="login-label">Masuk dengan Google</div>
      <div id="login-google"><p class="note">Memuat tombol Google...</p></div>
      <label id="login-link" class="hidden"><input type="checkbox" id="login-link-cb" checked> <span></span></label>
      <p class="note" id="login-msg"></p>
      <button id="login-close">Nanti aja, main offline</button>
      <p class="note small">Kami cuma simpan nama dan email Google-mu buat akun game. Main offline tetap bisa tanpa login.</p>
    </div>`;
    const close = () => box.classList.add('hidden');
    $('login-close').addEventListener('click', () => { play('click'); close(); this.showTitle(); });
    const msg = (t) => { $('login-msg').textContent = t; };
    const guest = await on.guestInfo();
    if (guest && (guest.berlian || guest.houses || guest.permanent)) {
      const l = $('login-link');
      l.classList.remove('hidden');
      l.querySelector('span').textContent = `Bawa progres akun tamu "${guest.name}" (${guest.berlian} Berlian, ${guest.houses} rumah) ke akun Google ini. Cuma bisa sekali.`;
    }
    try {
      const google = await on.loadGoogle();
      google.accounts.id.initialize({
        client_id: on.googleClientId,
        ux_mode: 'popup',
        auto_select: false,
        callback: async (resp) => {
          msg('Masuk...');
          try {
            const link = !$('login-link').classList.contains('hidden') && $('login-link-cb').checked;
            const j = await on.loginGoogle(resp.credential, link);
            play('cash');
            close();
            if (j.linked) this.game.hud.feed('Progres akun tamu sudah pindah ke akun Google');
            this.showTitle();
            if (after) after();
          } catch (e) { play('fail'); msg(e.message); }
        },
      });
      const slot = $('login-google');
      slot.innerHTML = '';
      google.accounts.id.renderButton(slot, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'signin_with', locale: 'id', width: 260 });
    } catch (e) {
      $('login-google').innerHTML = '';
      msg(e.message);
    }
  }

  async logout() {
    await this.game.online.logout();
    this.showTitle();
  }

  markTitle() {
    this.titleButtons.forEach((b, i) => b.classList.toggle('sel', i === this.titleIndex));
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
      ? [[this.tab, this.tab === 'controls' ? 'Controls' : 'Credits'], ['back', 'Back']]
      : [['map', 'Map'], ['story', 'Story'], ['stats', 'Stats'], ['settings', 'Settings'], ['controls', 'Controls'], ['game', 'Game']];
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
      body.innerHTML = `<div class="log"><h3>Nico Vale &middot; Port Halcyon</h3>${log.map((m) => `<p><b>${m.title}.</b> ${m.text}</p>`).join('') || '<p>Nico just got off the bus at Bayview.</p>'}
        ${next ? `<h3>Next</h3><p><b>${next.title}</b> &middot; ${next.giver === 'Nico' ? 'in progress' : `see ${next.giver} (yellow ${next.giver[0]} on the map)`}</p>` : '<h3>Story complete</h3><p>The Ferro Ledger is out. Sun Tokens and the city are still waiting.</p>'}</div>`;
    } else if (this.tab === 'stats') {
      const s = g.stats;
      const rows = [
        ['Missions passed', `${s.missions} / ${STORY.length}`], ['Cash', `$${g.money.toLocaleString('en-US')}`], ['Sun Tokens', `${g.places.takenTokens().length} / 20`],
        ['Cars stolen', s.carsStolen], ['Cars sold to Rustline', s.carsSold], ['Distance driven', `${(s.distance / 1000).toFixed(1)} km`],
        ['Takedowns', s.kills], ['Highest heat', s.maxHeat], ['Times flatlined', s.deaths], ['Times arrested', s.busts], ['Time on the streets', `${Math.floor(s.playTime / 60)} min`],
      ];
      body.innerHTML = `<table>${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>`;
    } else if (this.tab === 'settings') {
      body.innerHTML = '';
      const add = (label, value, min, max, step, onInput) => {
        const row = document.createElement('div');
        row.className = 'row';
        row.innerHTML = `<span>${label}</span>`;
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
    } else if (this.tab === 'controls') {
      body.innerHTML = `<table>${CONTROLS.map(([k, v]) => `<tr><td>${v}</td><td>${k}</td></tr>`).join('')}</table>`;
    } else if (this.tab === 'credits') {
      body.innerHTML = `<div class="log"><h3>Neon Harbor</h3><p>An original open-world crime game set in the fictional coastal city of Port Halcyon.</p>
        <p>City, characters, vehicles, story, radio music and sound are all made for this game, procedurally, in code. Rendering by three.js (MIT).</p>
        <p>Made by an AI agent for the make.fun bounty.</p></div>`;
    } else if (this.tab === 'game') {
      const save = readSave();
      body.innerHTML = '';
      const info = document.createElement('p');
      info.textContent = save ? `Last save: ${new Date(save.savedAt).toLocaleString()} \u00b7 mission ${Math.min(save.next + 1, STORY.length)}` : 'No save yet. Save here or at the Bayview safehouse (H on the map).';
      body.appendChild(info);
      const buttons = [
        ['Resume', () => g.resume()],
        ['Save game', () => { g.saveGame(); this.renderPause(); }],
        ['Load last save', () => g.continueGame(), !save],
        ['Quit to title', () => g.quitToTitle()],
      ];
      for (const [label, action, disabled] of buttons) {
        const b = document.createElement('button');
        b.textContent = label;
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
    writeSettings({ master: volume.master, music: volume.music, sfx: volume.sfx, sensitivity: this.game.rig.sensitivity });
  }

  // ---- shop: weapons ($), premium items (Berlian), houses ($ or Berlian), top up (Rupiah -> Berlian) ----
  openShop(tab = 'senjata', houseId = null) {
    const g = this.game;
    this.shopTab = tab;
    this.focusHouse = houseId;
    this.shopMsg = '';
    g.setMode('shop');
    $('shop').classList.remove('hidden');
    this.renderShop();
  }

  openHouse(id) {
    this.openShop('rumah', id);
  }

  refreshOpenPanels() {
    if (!$('shop').classList.contains('hidden')) this.renderShop();
  }

  say(msg) {
    this.shopMsg = msg;
    this.renderShop();
  }

  renderShop() {
    const g = this.game;
    const on = g.online;
    const body = $('shop-body');
    $('shop-title').textContent = { senjata: 'Lockbox Arms', premium: 'Toko Premium', rumah: 'Halcyon Properti', topup: 'Top Up Berlian' }[this.shopTab];
    body.innerHTML = '';
    const tabs = document.createElement('div');
    tabs.className = 'shop-tabs';
    for (const [id, label] of [['senjata', 'Senjata'], ['premium', 'Premium'], ['rumah', 'Rumah'], ['topup', 'Top Up']]) {
      const b = document.createElement('button');
      b.textContent = label;
      b.classList.toggle('sel', id === this.shopTab);
      b.addEventListener('click', () => { play('click'); this.shopTab = id; this.shopMsg = ''; this.renderShop(); });
      tabs.appendChild(b);
    }
    body.appendChild(tabs);
    const wallet = document.createElement('p');
    wallet.innerHTML = `Uang: <b>$${g.money.toLocaleString('en-US')}</b> &nbsp; Berlian: <b class="gem">&#9670; ${on.berlian.toLocaleString('id-ID')}</b>`;
    body.appendChild(wallet);
    if (this.shopMsg) {
      const m = document.createElement('p');
      m.className = 'note demo';
      m.textContent = this.shopMsg;
      body.appendChild(m);
    }
    ({ senjata: () => this.shopWeapons(body), premium: () => this.shopPremium(body), rumah: () => this.shopHouses(body), topup: () => this.shopTopup(body) })[this.shopTab]();
    const close = document.createElement('button');
    close.textContent = 'Keluar (Esc)';
    close.style.marginTop = '10px';
    close.addEventListener('click', () => this.closeShop());
    body.appendChild(close);
  }

  row(body, title, sub, buttons) {
    const row = document.createElement('div');
    row.className = 'row';
    const t = document.createElement('span');
    t.innerHTML = `${title}${sub ? `<small>${sub}</small>` : ''}`;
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

  needOnline(body) {
    const on = this.game.online;
    if (on.available && on.profile) return false;
    const p = document.createElement('p');
    p.className = 'note';
    p.textContent = !on.available ? (on.loginMode === 'off' && on.probed ? 'Login belum diaktifkan di server ini. Berlian & Top Up belum bisa dipakai.' : 'Berlian & Top Up butuh server online. Sekarang lagi main offline.')
      : on.loginMode === 'google' ? 'Masuk dengan Google dulu (menu awal > Main Online) biar bisa pakai Berlian & Top Up.'
        : 'Masuk "Main Online" dulu dari menu awal biar bisa pakai Berlian.';
    body.appendChild(p);
    return true;
  }

  shopWeapons(body) {
    const g = this.game;
    const p = g.player;
    for (const item of SHOP_ITEMS) {
      const owned = item.weapon && p.owned.has(item.weapon);
      const needs = item.ammoFor && !p.owned.has(item.ammoFor);
      this.row(body, `${item.label}${owned ? ' (punya)' : ''}`, '', [[`$${item.price}`, owned || needs || g.money < item.price || (item.armor && p.armor >= 100), () => {
        if (g.money < item.price) return;
        g.addMoney(-item.price);
        if (item.weapon) p.giveWeapon(item.weapon, item.ammo);
        if (item.ammoFor) p.ammo[item.ammoFor] += item.ammo;
        if (item.armor) p.armor = 100;
        play('cash');
        g.online.syncCash();
        this.renderShop();
      }]]);
    }
  }

  shopPremium(body) {
    const g = this.game;
    const on = g.online;
    if (this.needOnline(body)) return;
    for (const item of PREMIUM_ITEMS) {
      const owned = item.permanent && on.profile.permanent.includes(item.id);
      this.row(body, `${item.name}${owned ? ' (punya)' : ''}`, item.desc, [[`&#9670; ${item.berlian}`, owned || on.berlian < item.berlian, async (b) => {
        b.disabled = true;
        try {
          const j = await on.buy(item.id, 'berlian');
          g.applyItem(findPremium(j.grant.item));
          play('cash');
          await on.syncCash();
          this.say(`${item.name} berhasil dibeli`);
        } catch (e) { play('fail'); this.say(e.message); }
      }]]);
    }
    if (on.berlian < 20) {
      const p = document.createElement('p');
      p.className = 'note';
      p.textContent = 'Berlian kurang? Buka tab Top Up.';
      body.appendChild(p);
    }
  }

  shopHouses(body) {
    const g = this.game;
    const on = g.online;
    const list = this.focusHouse ? [findHouse(this.focusHouse), ...HOUSES.filter((h) => h.id !== this.focusHouse)] : HOUSES;
    for (const h of list) {
      const owned = g.houses.has(h.id);
      const sub = owned ? `Punyamu · sewa +$${h.rent}/menit · tempat simpan & bangun lagi` : `Sewa +$${h.rent}/menit kalau sudah dibeli`;
      if (owned) {
        const here = this.focusHouse === h.id;
        this.row(body, `${h.name}`, sub, here ? [['Simpan game', false, () => { g.saveGame(); this.say(`Game disimpan di ${h.name}`); }]] : []);
        continue;
      }
      const canOnline = on.available && on.profile;
      const buy = async (currency, b) => {
        b.disabled = true;
        if (currency === 'cash' && !canOnline) {
          // offline: houses bought with cash live in the local save
          if (g.money < h.cash) { play('fail'); this.say('Uang kurang'); return; }
          g.addMoney(-h.cash);
        } else {
          try {
            await on.buy(h.id, currency);
            if (currency === 'cash') g.addMoney(-h.cash);
          } catch (e) { play('fail'); this.say(e.message); return; }
        }
        g.houses.add(h.id);
        g.places.refreshHouses();
        play('cash');
        g.saveGame();
        this.say(`Selamat, ${h.name} sekarang punyamu!`);
      };
      this.row(body, h.name, sub, [
        [`$${h.cash.toLocaleString('en-US')}`, g.money < h.cash, (b) => buy('cash', b)],
        [`&#9670; ${h.berlian}`, !canOnline || on.berlian < h.berlian, (b) => buy('berlian', b)],
      ]);
    }
    const p = document.createElement('p');
    p.className = 'note';
    p.textContent = 'Rumah ditandai cincin emas di peta kota. Kalau pingsan atau ditangkap, kamu bangun di rumah terdekat.';
    body.appendChild(p);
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
    for (const pack of TOPUP_PACKAGES) {
      this.row(body, `<span class="gem">&#9670;</span> ${pack.label}`, pack.note || '', [[rupiah(pack.price), false, async (b) => {
        b.disabled = true;
        try {
          const order = await on.topup(pack.id);
          if (order.mode === 'demo') this.demoPay(order, pack);
          else this.realPay(order, pack);
        } catch (e) { play('fail'); this.say(e.message); }
      }]]);
    }
    const p = document.createElement('p');
    p.className = 'note';
    p.textContent = 'Harga masih draf. Berlian dipakai buat beli senjata premium dan rumah.';
    body.appendChild(p);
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
    body.innerHTML = `<p class="demo">MODE DEMO</p><p>Pesanan ${pack.label} (${rupiah(pack.price)}). Ini simulasi, tidak ada uang yang ditarik.</p>`;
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

  realPay(order, pack) {
    const g = this.game;
    window.open(order.redirectUrl, '_blank', 'noopener');
    const body = $('shop-body');
    body.innerHTML = `<p>Selesaikan pembayaran ${pack.label} (${rupiah(pack.price)}) di halaman Midtrans yang baru terbuka.</p><p class="note">Berlian masuk otomatis setelah pembayaran dikonfirmasi Midtrans.</p>`;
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
    $('shop').classList.add('hidden');
    this.game.setMode('play');
  }
}

export { WEAPONS };
