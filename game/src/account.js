// Account screens: "Daftar Baru" (Google or Email), "Masuk", the email form, "Verifikasi Kode OTP"
// (6 boxes, 10 minute code, kirim ulang after 60 s) and "Lupa password". All text Indonesian/English.
import { play } from './audio.js';
import { tr } from './i18n.js';
import { showCharacter } from './charpick.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Open the account panel.
 * mode: 'register' (Daftar Baru choice), 'login' (Masuk), 'email' (email sign-up form),
 *       'otp' (code entry), 'forgot' (Lupa password).
 */
export async function showAccount(menu, after, mode = 'register', st = {}) {
  const game = menu.game;
  const on = game.online;
  let box = $('login');
  if (!box) {
    box = document.createElement('div');
    box.id = 'login';
    box.className = 'screen';
    document.body.appendChild(box);
  }
  box.classList.remove('hidden');
  clearInterval(box.timer);
  const emailOn = on.emailMode === 'on';
  const go = (m, s = {}) => showAccount(menu, after, m, { ...st, ...s });
  const close = () => { clearInterval(box.timer); box.classList.add('hidden'); };
  const done = (j, note) => {
    play('cash');
    close();
    if (note) game.hud.feed(note);
    menu.showTitle();
    const next = () => { if (after) after(); else if (j) menu.bulletinOnce(); };
    // new account (no look saved yet): Pilih Karakter first
    if (on.profile && !on.profile.look) showCharacter(game, () => { menu.showTitle(); next(); }, { first: true });
    else next();
  };
  const fail = (e, msgEl) => {
    play('fail');
    if (e && e.maintenance && e.maintenance.active) { close(); menu.showMaintenance(); return; }
    if (msgEl) { msgEl.textContent = e.message; msgEl.className = 'note err'; }
  };
  const emailOffNote = tr('Email sign-up is not active yet. Use Google for now.', 'Daftar dengan Email belum aktif. Pakai Google dulu ya.');
  const back = `<button class="link" id="acc-back">${tr('Back', 'Kembali')}</button>`;
  const offline = `<button id="login-close">${tr('Later, play offline', 'Nanti aja, main offline')}</button>`;

  let html = '';
  if (mode === 'register' || mode === 'login') {
    const reg = mode === 'register';
    html = `<div class="panel login-panel">
      <div class="panel-head">${reg ? tr('Sign Up', 'Daftar Baru') : tr('Log In', 'Masuk')}</div>
      <p>${reg ? tr('New here? Make an account for Online play, Berlian, houses and Top Up. Pick one:', 'Baru mau main? Bikin akun buat Main Online, Berlian, rumah dan Top Up. Pilih salah satu:')
    : tr('Already have an account? Log in with the same way you signed up.', 'Udah punya akun? Masuk pakai cara yang sama waktu daftar.')}</p>
      <div class="login-label">${reg ? tr('Sign up with Google', 'Daftar dengan Google') : tr('Log in with Google', 'Masuk dengan Google')}</div>
      <div id="login-google"><p class="note">${tr('Loading Google button...', 'Memuat tombol Google...')}</p></div>
      <label id="login-link" class="hidden"><input type="checkbox" id="login-link-cb" checked> <span></span></label>
      <div class="acc-or"><span>${tr('or', 'atau')}</span></div>
      ${reg ? `<button class="acc-big" id="acc-email" ${emailOn ? '' : 'disabled'}>${tr('Sign up with Email', 'Daftar dengan Email')}</button>
        ${emailOn ? '' : `<p class="note small">${emailOffNote}</p>`}`
    : `<div class="login-label">${tr('Log in with Email', 'Masuk dengan Email')}</div>
        ${emailOn ? `<input id="acc-mail" type="email" autocomplete="email" placeholder="${tr('Email address', 'Alamat email')}" value="${esc(st.email)}">
        <input id="acc-pass" type="password" autocomplete="current-password" placeholder="Password">
        <button class="acc-big" id="acc-login">${tr('Log In', 'Masuk')}</button>
        <button class="link" id="acc-forgot">${tr('Forgot password?', 'Lupa password?')}</button>` : `<p class="note small">${emailOffNote}</p>`}`}
      <p class="note" id="login-msg"></p>
      <button class="link" id="acc-switch">${reg ? tr('Already have an account? Log In', 'Sudah punya akun? Masuk') : tr('No account yet? Sign Up', 'Belum punya akun? Daftar Baru')}</button>
      ${offline}
      <p class="note small">${tr('We only keep your name and email for the game account. Offline play works without an account.', 'Kami cuma simpan nama dan email-mu buat akun game. Main offline tetap bisa tanpa akun.')}</p>
    </div>`;
  } else if (mode === 'email') {
    html = `<div class="panel login-panel">
      <div class="panel-head">${tr('Sign up with Email', 'Daftar dengan Email')}</div>
      <p>${tr('We will send a 6-digit OTP code to your email to verify it.', 'Kami kirim kode OTP 6 digit ke email-mu buat verifikasi.')}</p>
      <input id="acc-mail" type="email" autocomplete="email" placeholder="${tr('Email address', 'Alamat email')}" value="${esc(st.email)}">
      <input id="acc-name" maxlength="16" autocomplete="nickname" placeholder="${tr('Name in the city (max 16)', 'Nama di kota (maks 16 huruf)')}" value="${esc(st.name)}">
      <input id="acc-pass" type="password" autocomplete="new-password" placeholder="${tr('Password (min. 8 characters)', 'Password (minimal 8 karakter)')}">
      <input id="acc-pass2" type="password" autocomplete="new-password" placeholder="${tr('Repeat password', 'Ulangi password')}">
      <button class="acc-big" id="acc-send">${tr('Send OTP code', 'Kirim Kode OTP')}</button>
      <p class="note" id="login-msg"></p>
      ${back}
    </div>`;
  } else if (mode === 'forgot') {
    html = `<div class="panel login-panel">
      <div class="panel-head">${tr('Forgot password', 'Lupa Password')}</div>
      <p>${tr('Enter your account email. We will send an OTP code so you can set a new password.', 'Masukin email akunmu. Kami kirim kode OTP biar kamu bisa bikin password baru.')}</p>
      <input id="acc-mail" type="email" autocomplete="email" placeholder="${tr('Email address', 'Alamat email')}" value="${esc(st.email)}">
      <button class="acc-big" id="acc-send">${tr('Send OTP code', 'Kirim Kode OTP')}</button>
      <p class="note" id="login-msg"></p>
      ${back}
    </div>`;
  } else if (mode === 'otp') {
    const reset = st.purpose === 'reset';
    html = `<div class="panel login-panel">
      <div class="panel-head">${tr('Verify OTP Code', 'Verifikasi Kode OTP')}</div>
      <p>${tr(`Enter the 6-digit code we sent to <b>${esc(st.to || st.email)}</b>. The code is valid for 10 minutes.`, `Masukin kode 6 digit yang kami kirim ke <b>${esc(st.to || st.email)}</b>. Kode berlaku 10 menit.`)}</p>
      <div class="otp-boxes">${[0, 1, 2, 3, 4, 5].map((i) => `<input class="otp" inputmode="numeric" autocomplete="${i ? 'off' : 'one-time-code'}" maxlength="1" data-i="${i}" aria-label="${tr('Digit', 'Angka')} ${i + 1}">`).join('')}</div>
      ${reset ? `<input id="acc-pass" type="password" autocomplete="new-password" placeholder="${tr('New password (min. 8 characters)', 'Password baru (minimal 8 karakter)')}">` : ''}
      <button class="acc-big" id="acc-verify">${tr('Verify', 'Verifikasi')}</button>
      <p class="note" id="login-msg"></p>
      <button class="link" id="acc-resend" disabled></button>
      <p class="note small">${tr('Check your Spam / Promotions folder if it does not arrive. Never share this code with anyone, including someone claiming to be admin/GM.', 'Cek folder Spam / Promosi kalau belum masuk. Jangan kasih kode ini ke siapa pun, termasuk yang ngaku admin/GM.')}</p>
      ${back}
    </div>`;
  }
  box.innerHTML = html;
  const msgEl = $('login-msg');
  const msg = (s, cls = 'note') => { msgEl.textContent = s; msgEl.className = cls; };
  const bind = (id, fn) => { const b = $(id); if (b) b.addEventListener('click', () => { play('click'); fn(); }); };
  bind('login-close', () => { close(); menu.showTitle(); });
  bind('acc-switch', () => go(mode === 'register' ? 'login' : 'register'));
  bind('acc-back', () => go(mode === 'otp' && st.purpose === 'reset' ? 'forgot' : mode === 'otp' ? 'email' : mode === 'forgot' ? 'login' : 'register'));
  bind('acc-email', () => go('email'));
  bind('acc-forgot', () => go('forgot', { email: ($('acc-mail') || {}).value || st.email }));

  if (mode === 'register' || mode === 'login') {
    bind('acc-login', async () => {
      const email = $('acc-mail').value.trim();
      const pw = $('acc-pass').value;
      if (!email || !pw) { msg(tr('Fill in email and password', 'Isi email dan password dulu'), 'note err'); return; }
      msg(tr('Logging in...', 'Masuk...'));
      try { const j = await on.loginEmail(email, pw); done(j); } catch (e) { fail(e, msgEl); }
    });
    if ($('acc-pass')) $('acc-pass').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('acc-login').click(); });
    const guest = await on.guestInfo();
    if (guest && (guest.berlian || guest.houses || guest.permanent)) {
      const l = $('login-link');
      l.classList.remove('hidden');
      l.querySelector('span').textContent = tr(`Bring guest account "${guest.name}" (${guest.berlian} Berlian, ${guest.houses} houses) into this Google account. Only once.`, `Bawa progres akun tamu "${guest.name}" (${guest.berlian} Berlian, ${guest.houses} rumah) ke akun Google ini. Cuma bisa sekali.`);
    }
    if (!on.googleClientId) { $('login-google').innerHTML = `<p class="note small">${tr('Google login is not active on this server.', 'Login Google belum aktif di server ini.')}</p>`; return; }
    try {
      const google = await on.loadGoogle();
      google.accounts.id.initialize({
        client_id: on.googleClientId,
        ux_mode: 'popup',
        auto_select: false,
        callback: async (resp) => {
          msg(tr('Logging in...', 'Masuk...'));
          try {
            const link = !$('login-link').classList.contains('hidden') && $('login-link-cb').checked;
            const j = await on.loginGoogle(resp.credential, link);
            done(j, j.linked ? tr('Progress moved into your account', 'Progres akun tamu sudah pindah ke akun Google') : null);
          } catch (e) { fail(e, msgEl); }
        },
      });
      const slot = $('login-google');
      if (!slot) return;
      slot.innerHTML = '';
      google.accounts.id.renderButton(slot, { theme: 'filled_black', size: 'large', shape: 'pill', text: mode === 'register' ? 'signup_with' : 'signin_with', locale: tr('en', 'id'), width: 260 });
    } catch (e) {
      if ($('login-google')) $('login-google').innerHTML = '';
      msg(e.message, 'note err');
    }
    return;
  }

  if (mode === 'email') {
    bind('acc-send', async () => {
      const email = $('acc-mail').value.trim();
      const name = $('acc-name').value.trim();
      const pw = $('acc-pass').value;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg(tr('Enter a valid email address', 'Alamat email belum benar'), 'note err'); return; }
      if (!name) { msg(tr('Fill in your name', 'Isi nama dulu'), 'note err'); return; }
      if (pw.length < 8) { msg(tr('Password must be at least 8 characters', 'Password minimal 8 karakter'), 'note err'); return; }
      if (pw !== $('acc-pass2').value) { msg(tr('The passwords are not the same', 'Password-nya nggak sama'), 'note err'); return; }
      msg(tr('Sending code...', 'Mengirim kode...'));
      try {
        const j = await on.emailRegister(email, name, pw);
        go('otp', { email, name, to: j.to, purpose: 'register', sentAt: Date.now(), cooldown: j.cooldown || 60 });
      } catch (e) {
        if (e.exists) { go('login', { email }); setTimeout(() => { const m = $('login-msg'); if (m) { m.textContent = e.message; m.className = 'note err'; } }, 0); return; }
        if (e.retryIn) { go('otp', { email, name, purpose: 'register', sentAt: Date.now() - (60 - e.retryIn) * 1000, cooldown: 60 }); return; }
        fail(e, msgEl);
      }
    });
    return;
  }

  if (mode === 'forgot') {
    bind('acc-send', async () => {
      const email = $('acc-mail').value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg(tr('Enter a valid email address', 'Alamat email belum benar'), 'note err'); return; }
      msg(tr('Sending code...', 'Mengirim kode...'));
      try {
        const j = await on.emailReset(email);
        go('otp', { email, to: j.to, purpose: 'reset', sentAt: Date.now(), cooldown: j.cooldown || 60 });
      } catch (e) {
        if (e.retryIn) { go('otp', { email, purpose: 'reset', sentAt: Date.now() - (60 - e.retryIn) * 1000, cooldown: 60 }); return; }
        fail(e, msgEl);
      }
    });
    return;
  }

  // ---- OTP screen
  const boxes = [...box.querySelectorAll('input.otp')];
  const code = () => boxes.map((b) => b.value).join('');
  const fill = (digits, from = 0) => {
    const d = digits.replace(/\D/g, '').slice(0, 6 - from);
    [...d].forEach((c, k) => { boxes[from + k].value = c; });
    const next = Math.min(5, from + d.length);
    boxes[next].focus();
    if (code().length === 6 && st.purpose !== 'reset') $('acc-verify').click();
  };
  boxes.forEach((b, i) => {
    b.addEventListener('input', () => { const v = b.value; b.value = ''; if (v) fill(v, i); });
    b.addEventListener('paste', (e) => { e.preventDefault(); fill((e.clipboardData || window.clipboardData).getData('text'), 0); });
    b.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !b.value && i > 0) { boxes[i - 1].value = ''; boxes[i - 1].focus(); e.preventDefault(); }
      if (e.key === 'Enter') $('acc-verify').click();
    });
  });
  setTimeout(() => boxes[0] && boxes[0].focus(), 50);
  const resendBtn = $('acc-resend');
  const tick = () => {
    const left = Math.ceil(((st.cooldown || 60) * 1000 - (Date.now() - (st.sentAt || 0))) / 1000);
    if (!resendBtn.isConnected) { clearInterval(box.timer); return; }
    resendBtn.disabled = left > 0;
    resendBtn.textContent = left > 0 ? tr(`Resend code (${left}s)`, `Kirim ulang kode (${left} dtk)`) : tr('Resend code', 'Kirim ulang kode');
  };
  tick();
  box.timer = setInterval(tick, 500);
  bind('acc-resend', async () => {
    msg(tr('Sending a new code...', 'Mengirim kode baru...'));
    try {
      const j = await on.emailResend(st.email);
      st.sentAt = Date.now();
      st.cooldown = j.cooldown || 60;
      boxes.forEach((b) => { b.value = ''; });
      boxes[0].focus();
      msg(tr('New code sent. The old code no longer works.', 'Kode baru udah dikirim. Kode lama nggak berlaku lagi.'));
      tick();
    } catch (e) {
      if (e.retryIn) { st.sentAt = Date.now() - (60 - e.retryIn) * 1000; tick(); }
      fail(e, msgEl);
    }
  });
  bind('acc-verify', async () => {
    const c = code();
    if (c.length !== 6) { msg(tr('Enter all 6 digits', 'Isi 6 angka kodenya'), 'note err'); return; }
    const pw = $('acc-pass') ? $('acc-pass').value : null;
    if (st.purpose === 'reset' && (!pw || pw.length < 8)) { msg(tr('New password must be at least 8 characters', 'Password baru minimal 8 karakter'), 'note err'); return; }
    msg(tr('Checking code...', 'Mengecek kode...'));
    try {
      const j = await on.emailVerify(st.email, c, pw);
      done(j, j.reset ? tr('Password changed. You are logged in.', 'Password sudah diganti. Kamu sudah masuk.')
        : j.linked ? tr('Email linked to your existing account', 'Email ditautkan ke akunmu yang sudah ada') : tr('Account created. Welcome to Neon Harbor!', 'Akun jadi. Selamat datang di Neon Harbor!'));
    } catch (e) {
      boxes.forEach((b) => { b.value = ''; });
      boxes[0].focus();
      if (e.dead || e.expired) { st.sentAt = 0; tick(); }
      fail(e, msgEl);
    }
  });
}
