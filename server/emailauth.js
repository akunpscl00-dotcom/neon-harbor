// "Daftar dengan Email": OTP codes by email + scrypt password hashes.
//
// Railway (Trial/Hobby) blocks outbound SMTP, so mail goes out over HTTPS through the Brevo API.
// Environment:
//   BREVO_API_KEY    Brevo API key (Brevo -> SMTP & API -> API Keys). Never commit it. Unset = email OFF.
//   MAIL_FROM        sender address verified in Brevo (e.g. no-reply@yourdomain or your Gmail).
//   MAIL_FROM_NAME   sender name, default "Neon Harbor".
//   BREVO_API_URL    override the Brevo endpoint (tests use a local mock).
//   EMAIL_DEV_LOG    "1" = without a key, print codes to the server console instead of mailing them.
//                    Local testing only: ignored when NODE_ENV=production.
// Codes are never written to the console in production and are stored only as hashes.
import crypto from 'node:crypto';

export const OTP = {
  digits: 6,
  ttlMs: 10 * 60_000, // code valid 10 minutes
  maxTries: 5, // 5 wrong codes -> code dropped, ask for a new one
  resendMs: 60_000, // "Kirim ulang kode" cooldown
  sendsPerHour: 5, // per email + IP
  sendsPerHourIp: 15, // per IP, any email
};
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72;

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
const scrypt = (pw, salt, o = SCRYPT) => new Promise((res, rej) => crypto.scrypt(pw, salt, o.keylen, { N: o.N, r: o.r, p: o.p, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? rej(e) : res(k))));

/** "scrypt$N$r$p$salt$hash" (base64). */
export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(pw).normalize('NFKC'), salt);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}
export async function verifyPassword(pw, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, salt, hash] = parts;
  const want = Buffer.from(hash, 'base64');
  try {
    const got = await scrypt(String(pw).normalize('NFKC'), Buffer.from(salt, 'base64'), { N: Number(N), r: Number(r), p: Number(p), keylen: want.length });
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  } catch { return false; }
}

export const normEmail = (e) => String(e ?? '').trim().toLowerCase().slice(0, 120);
export const validEmail = (e) => /^[^\s@<>()"',;:]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(e) && e.length <= 120;
export const passwordError = (pw) => {
  const s = String(pw ?? '');
  if (s.length < PASSWORD_MIN) return `Password minimal ${PASSWORD_MIN} karakter`;
  if (s.length > PASSWORD_MAX) return `Password maksimal ${PASSWORD_MAX} karakter`;
  return null;
};
export const maskEmail = (e) => { const [u, d] = String(e).split('@'); return `${u.slice(0, 2)}${'*'.repeat(Math.max(1, u.length - 2))}@${d}`; };

export function createEmailAuth({ env = process.env, now = () => Date.now(), log = console } = {}) {
  const key = (env.BREVO_API_KEY || '').trim();
  const from = (env.MAIL_FROM || '').trim();
  const fromName = (env.MAIL_FROM_NAME || 'Neon Harbor').trim();
  const url = env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email';
  const production = env.NODE_ENV === 'production';
  let mode = 'off';
  if (key && from) mode = 'brevo';
  else if (key && !from) log.warn('[email] BREVO_API_KEY is set but MAIL_FROM is missing: Daftar dengan Email stays OFF');
  else if (!production && env.EMAIL_DEV_LOG === '1') mode = 'dev';

  const pending = new Map(); // email -> { codeHash, purpose, data, expires, tries, lastSent }
  const sends = new Map(); // rate-limit key -> [timestamps]
  const codeHash = (email, code) => crypto.createHash('sha256').update(`${email}:${code}`).digest('hex');
  const hit = (k, max) => {
    const t = now();
    const list = (sends.get(k) || []).filter((x) => t - x < 3600_000);
    if (list.length >= max) { sends.set(k, list); return true; }
    list.push(t);
    sends.set(k, list);
    return false;
  };

  async function mail(email, code, purpose, name) {
    const what = purpose === 'reset' ? 'atur ulang password' : 'daftar akun baru';
    const subject = `Kode OTP Neon Harbor: ${code}`;
    const text = `Halo${name ? ` ${name}` : ''},\n\nKode OTP untuk ${what} di Neon Harbor:\n\n${code}\n\nKode berlaku 10 menit. Jangan kasih kode ini ke siapa pun, termasuk yang mengaku admin/GM.\nKalau kamu tidak merasa minta kode ini, abaikan email ini.\n\nNeon Harbor`;
    const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;background:#140a22;color:#f3eaff;padding:24px;border-radius:12px">
<h2 style="margin:0 0 8px;color:#ff4fd8">NEON HARBOR</h2>
<p>Halo${name ? ` <b>${String(name).replace(/[<>&]/g, '')}</b>` : ''},</p>
<p>Kode OTP untuk ${what}:</p>
<p style="font-size:34px;letter-spacing:10px;font-weight:bold;color:#4ff3ff;margin:16px 0">${code}</p>
<p>Kode berlaku <b>10 menit</b>. Jangan kasih kode ini ke siapa pun, termasuk yang mengaku admin/GM.</p>
<p style="color:#a99bc0;font-size:12px">Kalau kamu tidak merasa minta kode ini, abaikan email ini.</p></div>`;
    if (mode === 'dev') { log.log(`[email:dev] OTP ${purpose} untuk ${email}: ${code}`); return; }
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { email: from, name: fromName }, to: [{ email, ...(name ? { name: String(name).slice(0, 40) } : {}) }], subject, htmlContent: html, textContent: text, tags: ['otp'] }),
    });
    if (!r.ok) throw new Error(`brevo HTTP ${r.status}`);
  }

  /**
   * Create (or replace) the code for this email and mail it.
   * Returns { ok, cooldown, expiresIn } or { error, status, retryIn }.
   */
  async function issue(email, purpose, data, ip) {
    if (mode === 'off') return { status: 503, error: 'Daftar dengan Email belum aktif' };
    const old = pending.get(email);
    const t = now();
    if (old && t - old.lastSent < OTP.resendMs) {
      const retryIn = Math.ceil((OTP.resendMs - (t - old.lastSent)) / 1000);
      return { status: 429, error: `Tunggu ${retryIn} detik sebelum kirim ulang kode`, retryIn };
    }
    if (hit(`ip:${ip}`, OTP.sendsPerHourIp) || hit(`em:${email}|${ip}`, OTP.sendsPerHour)) {
      return { status: 429, error: 'Terlalu banyak permintaan kode. Coba lagi 1 jam lagi.' };
    }
    const code = String(crypto.randomInt(0, 10 ** OTP.digits)).padStart(OTP.digits, '0');
    try { await mail(email, code, purpose, data && data.name); } catch (e) {
      log.warn('[email] send failed:', e.message); // never the code
      return { status: 502, error: 'Email gagal dikirim, coba lagi sebentar' };
    }
    pending.set(email, { codeHash: codeHash(email, code), purpose, data, expires: t + OTP.ttlMs, tries: 0, lastSent: t });
    return { ok: true, cooldown: OTP.resendMs / 1000, expiresIn: OTP.ttlMs / 1000, to: maskEmail(email) };
  }

  /** New code for the same pending sign-up / reset. */
  async function resend(email, ip) {
    const old = pending.get(email);
    if (!old || now() - old.lastSent > 2 * 3600_000) { pending.delete(email); return { status: 410, error: 'Sesi kode sudah habis, mulai lagi dari awal' }; }
    return issue(email, old.purpose, old.data, ip);
  }

  /** Check a code. Success removes it and returns { ok, purpose, data }. */
  function check(email, code) {
    const rec = pending.get(email);
    if (!rec) return { status: 410, error: 'Kode tidak ada atau sudah kedaluwarsa. Minta kode baru.' };
    // keep dead/expired records so "Kirim ulang kode" still knows what the code was for
    if (rec.codeHash === 'dead') return { status: 429, error: 'Kode diblokir karena salah 5 kali. Minta kode baru.', dead: true };
    if (now() > rec.expires) return { status: 410, error: 'Kode sudah kedaluwarsa (10 menit). Minta kode baru.', expired: true };
    const c = String(code ?? '').replace(/\D/g, '');
    const good = c.length === OTP.digits && crypto.timingSafeEqual(Buffer.from(codeHash(email, c)), Buffer.from(rec.codeHash));
    if (!good) {
      rec.tries += 1;
      if (rec.tries >= OTP.maxTries) {
        // keep lastSent so the resend cooldown still applies, but the code is dead
        pending.set(email, { ...rec, codeHash: 'dead', expires: 0 });
        return { status: 429, error: 'Salah 5 kali. Kode diblokir, minta kode baru.', dead: true };
      }
      return { status: 400, error: `Kode salah. Sisa ${OTP.maxTries - rec.tries} kali coba.`, left: OTP.maxTries - rec.tries };
    }
    pending.delete(email);
    return { ok: true, purpose: rec.purpose, data: rec.data };
  }

  const hasPending = (email) => { const r = pending.get(email); return !!(r && r.expires > now()); };
  const purposeOf = (email) => (pending.get(email) || {}).purpose || null;
  return { get mode() { return mode; }, issue, resend, check, hasPending, purposeOf };
}
