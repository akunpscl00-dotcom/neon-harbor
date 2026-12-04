// "Instal Game" (v1.4.2): put Neon Harbor on the phone's home screen as an app (PWA).
// index.html captures `beforeinstallprompt` into window.__nhInstall as early as possible;
// this module shows the button, fires the native prompt when Chrome offers one, and otherwise
// opens a short how-to popup (iPhone Safari, Chrome after a dismiss, in-app browsers like WA/IG).
import { tr } from './i18n.js';

const state = () => (window.__nhInstall = window.__nhInstall || { evt: null, installed: false, subs: [] });

/** True when the game is already running as an installed app (home-screen icon). */
export function isInstalledApp() {
  try {
    if (navigator.standalone) return true;
    return ['standalone', 'fullscreen', 'minimal-ui'].some((m) => window.matchMedia && window.matchMedia(`(display-mode: ${m})`).matches);
  } catch { return false; }
}

/** Should the "Instal Game" button be shown at all? */
export function canShowInstall() { return !isInstalledApp() && !state().installed; }

/** Call fn() whenever install availability changes (prompt arrived / app installed). */
export function onInstallChange(fn) { state().subs.push(fn); }

function inAppBrowser() {
  const ua = navigator.userAgent || '';
  return /FBAN|FBAV|Instagram|Line\/|WhatsApp|; wv\)|MuseApp|Muse\//i.test(ua);
}
function isIOS() {
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function toast(text) {
  const el = document.createElement('div');
  el.className = 'install-toast';
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

/** Tap on "Instal Game": native prompt if available, else the help popup. */
export async function installGame() {
  const s = state();
  if (s.evt) {
    const evt = s.evt;
    s.evt = null; // a prompt can only be used once
    try {
      evt.prompt();
      const choice = await evt.userChoice;
      if (choice && choice.outcome === 'accepted') { s.installed = true; s.subs.forEach((f) => f()); }
      return choice && choice.outcome;
    } catch { /* fall through to help */ }
  }
  showInstallHelp();
  return 'help';
}

/** How-to popup when the browser gives no install prompt. `force` = 'android' | 'ios' | 'inapp' (screenshots). */
export function showInstallHelp(force = null) {
  document.getElementById('install-help')?.remove();
  const kind = force || (inAppBrowser() ? 'inapp' : isIOS() ? 'ios' : 'android');
  const box = document.createElement('div');
  box.id = 'install-help';
  box.className = 'overlay install-help';
  const step = (cls, en, id) => `<li class="${cls}${cls === kind ? ' now' : ''}">${tr(en, id)}</li>`;
  box.innerHTML = `<div class="panel"><div class="panel-head">${tr('Install Game', 'Instal Game')}</div>
    <p class="note">${tr('Put Neon Harbor on your home screen so it opens like an app, full screen, without the browser bar.', 'Pasang Neon Harbor di layar utama HP, biar bisa dibuka kayak aplikasi, layar penuh tanpa bar browser.')}</p>
    <ol class="install-steps">
      ${step('inapp', '<b>Opened from WhatsApp / Instagram / another app?</b> Tap the menu (⋮ or …) and choose <b>Open in Chrome</b> (or Safari on iPhone) first.', '<b>Dibuka dari WhatsApp / Instagram / aplikasi lain?</b> Ketuk menu (⋮ atau …), pilih <b>Buka di Chrome</b> (atau Safari di iPhone) dulu.')}
      ${step('android', '<b>Android (Chrome):</b> tap the menu <b>⋮</b> at the top right, then <b>Install app</b> or <b>Add to Home screen</b>, then <b>Install</b>.', '<b>Android (Chrome):</b> ketuk menu <b>⋮</b> di kanan atas, pilih <b>Instal aplikasi</b> atau <b>Tambahkan ke layar utama</b>, lalu <b>Instal</b>.')}
      ${step('ios', '<b>iPhone (Safari):</b> tap the <b>Share</b> button (square with an arrow), then <b>Add to Home Screen</b>, then <b>Add</b>.', '<b>iPhone (Safari):</b> ketuk tombol <b>Bagikan</b> (kotak dengan panah ke atas), pilih <b>Tambah ke Layar Utama</b>, lalu <b>Tambah</b>.')}
    </ol>
    <p class="note small">${tr('After that, open the game from the Neon Harbor icon on your home screen. Your account and progress stay the same.', 'Setelah itu buka game dari ikon Neon Harbor di layar utama. Akun dan progresmu tetap sama.')}</p>
    <button id="install-help-close">${tr('Close', 'Tutup')}</button></div>`;
  document.body.appendChild(box);
  box.querySelector('#install-help-close').onclick = () => box.remove();
  box.addEventListener('click', (e) => { if (e.target === box) box.remove(); });
  return box;
}

/** Wire the global listeners once (called from main.js at startup). */
export function initInstall() {
  const s = state();
  if (s.wired) return;
  s.wired = true;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); s.evt = e; s.subs.forEach((f) => f()); });
  window.addEventListener('appinstalled', () => {
    s.installed = true; s.evt = null;
    s.subs.forEach((f) => f());
    toast(tr('Neon Harbor is now on your home screen', 'Neon Harbor sudah terpasang di layar utama'));
  });
}
