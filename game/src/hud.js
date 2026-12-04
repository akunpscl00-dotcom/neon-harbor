// The HUD: money, clock, heat, weapon, health and armour, vehicle and radio, mission objective,
// subtitles, feed, prompts and the big centre-screen titles.
import { t, tPrompt, tSubtitle } from './i18n.js';
import { WEAPONS } from './config.js';
import { clockText } from './sky.js';
import { drawMinimap } from './minimap.js';
import { radioName } from './audio.js';
import { findTitle } from './catalog.js';

/** A coloured gelar badge (span) for HTML UI, or null if no title. */
export function titleBadge(id) {
  const t = findTitle(id);
  if (!t) return null;
  const s = document.createElement('span');
  s.className = `gelar gelar-${t.id}${t.cogm ? ' gelar-cogm' : ''}`;
  s.style.setProperty('--gc', t.color);
  s.textContent = t.name;
  return s;
}

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor(game) {
    this.game = game;
    this.root = $('hud');
    this.minimap = $('hud-minimap');
    this.bigTimer = 0;
    this.districtTimer = 0;
    this.lastDistrict = '';
    this.prompt = '';
    this.promptSet = false;
    this.shownMoney = 0;
    this.hitTimer = 0;
  }

  show(on) {
    this.root.classList.toggle('hidden', !on);
    this.modeChanged(this.game.mode);
  }

  /** The online buttons float above the touch layer, so they're shown only while actually playing. */
  modeChanged(mode) {
    const playing = !this.root.classList.contains('hidden') && (mode === 'play' || mode === 'dead');
    $('online-ui').classList.toggle('hidden', !playing);
  }

  berlian(online) {
    $('ui-berlian-n').textContent = online.unlimited ? '\u221e' : online.berlian.toLocaleString('id-ID');
    this.online(online);
  }

  /** Small ping indicator in the HUD (v1.4.2). */
  ping(ms) {
    let el = document.getElementById('hud-ping');
    if (!el) { el = document.createElement('div'); el.id = 'hud-ping'; document.body.appendChild(el); }
    el.classList.toggle('hidden', ms == null);
    if (ms == null) return;
    el.className = ms < 80 ? 'ping-good' : ms < 150 ? 'ping-mid' : 'ping-bad';
    el.textContent = `${this.pingRoom ? `Server ${this.pingRoom} · ` : ''}${ms} ms`;
  }

  online(online) {
    this.pingRoom = online.connected ? online.room : null;
    if (!online.connected) this.ping(null);
    const el = $('ui-online');
    const n = online.remotes.size + 1;
    el.textContent = online.connected ? `Online · ${n} pemain` : online.available ? 'Server ada · belum online' : 'Offline (main sendiri)';
    el.classList.toggle('on', online.connected);
    $('ui-chat').classList.toggle('hidden', !online.connected);
  }

  chat(from, text, mine = false, title = null, gm = false) {
    const el = document.createElement('div');
    const badge = titleBadge(title);
    if (from) {
      el.className = mine ? 'me' : '';
      const b = document.createElement('b');
      if (gm) b.className = 'gm-name';
      else if (typeof title === 'string' && /^cogm[1-5]$/.test(title)) b.className = 'cogm-name';
      b.textContent = `${from}: `;
      if (badge) el.append(badge);
      el.append(b, document.createTextNode(text));
    } else {
      el.className = badge ? 'sys gelar-up' : 'sys';
      el.textContent = text;
      if (badge) { el.style.setProperty('--gc', findTitle(title).color); el.prepend(badge); }
    }
    if (title === 'geng') el.classList.add('geng'); // chat geng: blue, only the geng sees it
    const log = $('chat-log');
    log.appendChild(el);
    while (log.children.length > 6) log.firstChild.remove();
    setTimeout(() => el.remove(), 20000);
  }

  openChat() {
    const g = this.game;
    const input = $('chat-input');
    g.setMode('shop'); // freeze our own controls while typing; the room keeps moving
    $('online-ui').classList.remove('hidden');
    input.classList.remove('hidden');
    input.value = '';
    input.focus();
  }

  closeChat(send) {
    const g = this.game;
    const input = $('chat-input');
    if (send) g.online.sendChat(input.value);
    input.blur();
    input.classList.add('hidden');
    g.setMode('play');
  }

  bindOnline() {
    const g = this.game;
    const input = $('chat-input');
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') this.closeChat(true);
      else if (e.key === 'Escape') this.closeChat(false);
    });
    input.addEventListener('keyup', (e) => e.stopPropagation());
    const tap = (id, fn) => $(id).addEventListener('click', (e) => { e.stopPropagation(); fn(); });
    tap('ui-berlian', () => g.mode === 'play' && g.menu.openShop('topup'));
    tap('ui-toko', () => g.mode === 'play' && g.menu.openShop('koin'));
    tap('ui-event', () => g.mode === 'play' && g.menu.openShop('event'));
    tap('ui-chat', () => { if (g.mode === 'play') this.openChat(); else if (!$('chat-input').classList.contains('hidden')) this.closeChat(true); });
    for (const id of ['ui-berlian', 'ui-toko', 'ui-event', 'ui-chat', 'chat-input']) $(id).addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  setObjective(title, text) {
    $('hud-mission-title').textContent = t(title);
    $('hud-mission-text').textContent = t(text);
    $('hud-objective').classList.toggle('empty', !title);
  }

  setTimer(seconds) {
    $('hud-timer').textContent = seconds === null ? '' : `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
  }

  subtitle(html) {
    $('hud-subtitle').innerHTML = tSubtitle(html);
  }

  setPrompt(html) {
    this.prompt = tPrompt(html);
    this.promptSet = true;
  }

  feed(text) {
    const el = document.createElement('div');
    el.textContent = t(text);
    $('hud-feed').appendChild(el);
    setTimeout(() => el.remove(), 4000);
    while ($('hud-feed').children.length > 5) $('hud-feed').firstChild.remove();
  }

  toast(text) {
    this.feed(text);
  }

  big(title, sub = '') {
    const el = $('hud-big');
    el.innerHTML = `${t(title)}<small>${t(sub)}</small>`;
    el.classList.add('show');
    this.bigTimer = 3.2;
  }

  /** Celebration when a top up lifts the player into a new gelar. */
  titleUp(t, note = '') {
    const el = $('hud-big');
    el.innerHTML = '';
    const head = document.createElement('span');
    head.className = `gelar-big gelar-${t.id}`;
    head.style.setProperty('--gc', t.color);
    head.textContent = `Gelar baru: ${t.name}!`;
    const sub = document.createElement('small');
    sub.textContent = note;
    el.append(head, sub);
    el.classList.add('show');
    this.bigTimer = 4.5;
    this.feed(`Gelar baru: ${t.name}!`);
  }

  hitMarker(head = false) {
    this.hitTimer = head ? 0.3 : 0.15;
    this.headHit = !!head;
  }

  /** Magazine pips (one per round) and the reload bar under the ammo count. */
  magHud(p, w) {
    const pips = $('hud-mag-pips');
    const key = w.melee || !w.mag ? '' : `${p.weapon}|${p.mag}|${w.mag}`;
    if (key !== this.magKey) {
      this.magKey = key;
      pips.className = w.mag > 20 ? 'small' : '';
      pips.innerHTML = key ? Array.from({ length: w.mag }, (_, i) => `<b class="${i < p.mag ? '' : 'off'}"></b>`).join('') : '';
    }
    const r = $('hud-reload');
    r.classList.toggle('hidden', !(p.reload > 0));
    if (p.reload > 0) $('hud-reload-fill').style.width = `${Math.round((1 - p.reload / (p.reloadDur || 1)) * 100)}%`;
  }

  showVehicle(v) {
    $('hud-vehicle').classList.toggle('hidden', !v);
    if (v) {
      $('hud-vehicle-name').textContent = v.model.name;
      $('hud-radio').textContent = radioName();
    }
  }

  district(name) {
    if (name === this.lastDistrict) return;
    this.lastDistrict = name;
    $('hud-district').textContent = name;
    $('hud-district').classList.add('show');
    this.districtTimer = 3.5;
  }

  update(dt, yaw, time) {
    const g = this.game;
    const p = g.player;
    this.shownMoney += (g.money - this.shownMoney) * Math.min(1, dt * 6);
    if (Math.abs(g.money - this.shownMoney) < 1) this.shownMoney = g.money;
    $('hud-money').textContent = g.online && g.online.unlimited ? '\u221e Koin' : `${Math.round(this.shownMoney).toLocaleString('id-ID')} Koin`;
    $('hud-clock').textContent = clockText(g.clock);
    const heat = g.police.level;
    let stars = '';
    for (let i = 1; i <= 5; i += 1) stars += `<span class="${i <= heat ? 'on' : 'off'}">\u25C6</span>`;
    const wanted = $('hud-wanted');
    wanted.innerHTML = stars;
    wanted.classList.toggle('flash', heat > 0 && !g.police.seen);
    const w = WEAPONS[p.weapon];
    $('hud-weapon-name').textContent = w.name;
    const left = p.ammo[p.weapon] - p.mag;
    $('hud-ammo').textContent = w.melee ? '' : `${p.mag} / ${Number.isFinite(left) ? Math.max(0, left) : '∞'}`;
    this.magHud(p, w);
    $('hud-health').style.width = `${Math.max(0, p.health)}%`;
    $('hud-armor').style.width = `${Math.max(0, p.armor)}%`;
    if (p.vehicle) {
      $('hud-speed').textContent = `${Math.round(Math.abs(p.vehicle.speed) * 3.6)} km/h`;
      $('hud-radio').textContent = radioName();
    }
    $('hud-damage').style.opacity = String(Math.min(1, p.hurtFlash * 2 + (p.health < 25 ? 0.35 + Math.sin(time * 6) * 0.15 : 0)));
    const scoped = !!p.body.scope && !p.vehicle && g.camera.fov < 30;
    $('hud-scope').classList.toggle('hidden', !scoped);
    $('hud-crosshair').classList.toggle('hidden', scoped || !(p.body.aiming || (p.vehicle && p.weapon !== 'fists')));
    if (!w.melee && p.spread) {
      // the ticks sit where the spread cone meets the screen
      const px = (Math.tan(p.spread()) / Math.tan((g.camera.fov * Math.PI) / 360)) * (window.innerHeight / 2);
      $('hud-crosshair').style.setProperty('--gap', `${Math.round(Math.max(5, Math.min(90, px)))}px`);
    }
    this.hitTimer -= dt;
    $('hud-crosshair').classList.toggle('hit', this.hitTimer > 0);
    $('hud-crosshair').classList.toggle('head', this.hitTimer > 0 && this.headHit);
    $('hud-prompt').innerHTML = this.promptSet ? this.prompt : this.defaultPrompt();
    this.promptSet = false;
    this.bigTimer -= dt;
    if (this.bigTimer <= 0) $('hud-big').classList.remove('show');
    this.districtTimer -= dt;
    if (this.districtTimer <= 0) $('hud-district').classList.remove('show');
    drawMinimap(this.minimap, g, yaw, time);
  }

  defaultPrompt() {
    const p = this.game.player;
    if (p.vehicle || !p.alive) return '';
    const v = p.nearbyVehicle();
    if (!v) return '';
    return v.driver ? `<kbd>F</kbd> Jack the ${v.model.name}` : `<kbd>F</kbd> Get in the ${v.model.name}`;
  }
}
