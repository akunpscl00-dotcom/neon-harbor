// Neon Harbor online server: serves the game, keeps guest accounts (cash, Berlian, houses),
// sells Berlian through Midtrans Snap, and runs WebSocket rooms so players see each other.
//
// Environment:
//   PORT                      port to listen on (default 8080)
//   DATA_DIR                  where db.json lives (default ./data). Free hosts may wipe it on redeploy.
//   MIDTRANS_SERVER_KEY       Midtrans server key. Never commit it. Unset = top up runs in "Mode Demo".
//   MIDTRANS_IS_PRODUCTION    "true" for real money. Default false (Sandbox).
//   MIDTRANS_STATUS_CHECK     "0" to skip the extra status-API confirmation (testing only).
//   TOPUP_DEMO                "1" allows Mode Demo even when NODE_ENV=production (never do this live).
//   MIDTRANS_SNAP_URL / MIDTRANS_API_URL  override Midtrans endpoints (tests use a local mock).
//   GOOGLE_CLIENT_ID          OAuth Client ID (Web) from Google Cloud. Set = players must "Masuk dengan Google"
//                             before Main Online / Berlian / Top Up. Unset = guest accounts, but only in
//                             local dev (NODE_ENV not production); a live server without it has online OFF.
//   ALLOW_GUEST               "1" allows guest accounts even when NODE_ENV=production (testing only).
//   GOOGLE_JWKS_URL           override Google's key list (tests use a local mock).
//   GM_EMAILS                 comma-separated Google emails of the game master(s) (the owner). Compared
//                             case-insensitively with the Google-verified email. Never commit it.
//   GM_SUBS                   comma-separated Google account IDs ("sub") that are GM, as an alternative.
//                             Neither set = nobody is GM. Guest accounts can never be GM.
//   BREVO_API_KEY / MAIL_FROM / MAIL_FROM_NAME   "Daftar dengan Email" (OTP by email over the Brevo HTTPS
//                             API; Railway blocks SMTP). Unset = email sign-up OFF. See server/emailauth.js.
//   EVENT_NOW                 pretend the clock is this time (ISO, e.g. 2026-12-24T20:00+07:00) for events.
//                             Ignored when NODE_ENV=production. DEV_CLOCK=1 also opens POST /api/dev/clock.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { makeGoogleVerifier } from './google.js';
import { entranceTier, entranceMessage } from './entrance.js';
import { createEmailAuth, hashPassword, verifyPassword, normEmail, validEmail, passwordError } from './emailauth.js';
import { HOUSES, PREMIUM_ITEMS, TOPUP_PACKAGES, TITLES, GM_TITLE, findHouse, findPremium, findPackage, titleFor, titleRank, PAYMENT_METHODS, findPaymentMethod, topupQuote } from '../game/src/catalog.js';
import { OLD_ITEMS, itemCurrency, itemPrice, WEAPON_SKINS, findSkin } from '../game/src/catalog.js';
import { NEWBIE_TITLE, FIRST_TOPUP_PROMO, REGULAR_TOPUP_BONUS, promoTierFor, promoBonus, regularBonus } from '../game/src/catalog.js';
import { COSTUMES, findCostume } from '../game/src/costumes.js';
import { normalizeAppearance, encodeAppearance } from '../game/src/appearance.js';
import { PVP, HEIST } from '../game/src/jobs.js';
import { createEvents } from './events.js';
import { createSocial } from './social.js';
import { GARAGE_MODS } from '../game/src/catalog.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GAME_DIR = path.resolve(HERE, '../game');
const PORT = Number(process.env.PORT || 8080);
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(HERE, 'data'));
const DB_FILE = path.join(DATA_DIR, 'db.json');
const SERVER_KEY = process.env.MIDTRANS_SERVER_KEY || '';
const IS_PRODUCTION = process.env.MIDTRANS_IS_PRODUCTION === 'true';
const STATUS_CHECK = process.env.MIDTRANS_STATUS_CHECK !== '0';
const DEMO_ALLOWED = !SERVER_KEY && (process.env.NODE_ENV !== 'production' || process.env.TOPUP_DEMO === '1');
const SNAP_URL = process.env.MIDTRANS_SNAP_URL || (IS_PRODUCTION ? 'https://app.midtrans.com/snap/v1/transactions' : 'https://app.sandbox.midtrans.com/snap/v1/transactions');
const API_URL = process.env.MIDTRANS_API_URL || (IS_PRODUCTION ? 'https://api.midtrans.com' : 'https://api.sandbox.midtrans.com');
const GOOGLE_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID || '').trim();
const LOGIN_MODE = GOOGLE_CLIENT_ID ? 'google' : (process.env.NODE_ENV !== 'production' || process.env.ALLOW_GUEST === '1') ? 'guest' : 'off';
const EMAIL = createEmailAuth();
const verifyGoogle = makeGoogleVerifier({ clientId: GOOGLE_CLIENT_ID, ...(process.env.GOOGLE_JWKS_URL ? { jwksUrl: process.env.GOOGLE_JWKS_URL } : {}) });
// payment methods shown on the Midtrans page: QRIS (any bank / e-wallet app), GoPay, ShopeePay, bank VAs.
// Midtrans only shows the ones activated on the merchant account.
// v1.4.2 (Bos 23:53): + Indomaret / Alfamart counters (pay cash at the cashier with a code). DANA's own channel only when
// MIDTRANS_DANA=1 (it has to be activated on the Midtrans account first); DANA users can always pay by scanning QRIS.
// Google Play billing is NOT possible here: this is a web game (Play Billing needs an Android app on Play Store).
export const ENABLED_PAYMENTS = ['other_qris', 'gopay', 'shopeepay', ...(process.env.MIDTRANS_DANA === '1' ? ['dana'] : []), 'bca_va', 'bni_va', 'bri_va', 'permata_va', 'echannel', 'indomaret', 'alfamart'];
/** v1.4.2 (Bos 5 Des 00:11): the player picks one way to pay in the game first and pays pack price + admin fee
 *  (fee table: PAYMENT_METHODS in game/src/catalog.js). Methods that need an env flag (DANA) show only when it is '1'. */
export const activeMethods = () => PAYMENT_METHODS.filter((m) => !m.needsEnv || process.env[m.needsEnv] === '1');
/** Old cached game builds send no method; only allowed when this is '1' (tests / dev). Live: the game must pick one. */
const ALLOW_NO_METHOD = process.env.TOPUP_ALLOW_NO_METHOD === '1';
/** What a top up is worth for titles, promo and bonus: the PACK PRICE, never the admin fee (old orders: amount). */
export const orderPrice = (o) => (Number.isFinite(Number(o.price)) && Number(o.price) > 0 ? Math.round(Number(o.price)) : Math.max(0, Math.round(Number(o.amount) || 0)));
/** Snap payment page + codes (VA numbers, store codes) stay valid this long; unpaid orders are closed after it. */
const TOPUP_EXPIRY_HOURS = Math.max(1, Math.min(72, Number(process.env.TOPUP_EXPIRY_HOURS) || 24));
const CLOSED = ['deny', 'cancel', 'expire', 'failure'];
const envList = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
const GM_EMAILS = new Set(envList(process.env.GM_EMAILS).map((e) => e.toLowerCase()));
const GM_SUBS = new Set(envList(process.env.GM_SUBS));
// Co-GM moderators (owner's list, max 6 — Bos 01:53 WIB 5 Dec): position in the list = number (Co-GM1..Co-GM6). Exact address,
// so name+cogm1@gmail.com is its own account. Taking an email out of the env removes the title + powers.
const CO_GM_MAX = 6;
const CO_GM_EMAILS = envList(process.env.CO_GM_EMAILS).map((e) => e.toLowerCase()).slice(0, CO_GM_MAX);
const MAX_SESSIONS = 5;
const ROOM_SIZE = Math.max(1, Number(process.env.ROOM_SIZE_TEST) || 25); // 25 per server (env only for tests)
const TICK_MS = 100;

// ---------------------------------------------------------------- storage
fs.mkdirSync(DATA_DIR, { recursive: true });
let db = { players: {}, orders: {} };
try { db = { players: {}, orders: {}, ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) }; } catch { /* fresh */ }
let saveTimer = null;
function persist(now = false) {
  const write = () => {
    saveTimer = null;
    const tmp = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, DB_FILE);
  };
  if (now) { clearTimeout(saveTimer); write(); return; }
  if (!saveTimer) saveTimer = setTimeout(write, 500);
}
const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');
// each player keeps up to MAX_SESSIONS login tokens (phones/laptops); old db rows had one tokenHash
const byTokenHash = new Map();
const byGoogleSub = new Map();
for (const p of Object.values(db.players)) {
  if (!p.sessions) p.sessions = p.tokenHash ? [p.tokenHash] : [];
  delete p.tokenHash;
  for (const h of p.sessions) byTokenHash.set(h, p.id);
  if (p.googleSub) byGoogleSub.set(p.googleSub, p.id);
  // 4 Des 2026 shop: old item ids -> new ones (e.g. Paket Senjata Lengkap -> Pistol + Uzi + Shotgun)
  if (Array.isArray(p.permanent)) p.permanent = [...new Set(p.permanent.flatMap((id) => OLD_ITEMS[id] || [id]))];
}
// Gelar: lifetime Rupiah of credited top ups. Rebuilt from the order book on every start, so old
// accounts get their title (migration) and a hand-edited `spent` can't stick. Demo orders only count
// on a server that is itself in Mode Demo (local testing); a live server never counts them.
const countsForTitle = (o) => o.status === 'paid' && (o.via === 'midtrans' || (o.via === 'demo' && DEMO_ALLOWED));
/**
 * GM (game master = the owner): decided only here, from the Google-verified account and the GM_EMAILS /
 * GM_SUBS env settings. Guests (no Google account) are never GM. The game can't claim it.
 */
/** A real account: Google, or an email account whose address was verified with an OTP code. */
const hasAccount = (p) => !!(p && (p.googleSub || (p.emailAccount && p.emailVerified)));
const isGM = (p) => !!(p && hasAccount(p) && LOGIN_MODE === 'google' && ((p.googleSub && GM_SUBS.has(p.googleSub)) || (p.email && p.emailVerified && GM_EMAILS.has(String(p.email).toLowerCase()))));
/** Co-GM number 1..6, or 0. Only for a verified account (Google, or email after its OTP); never the GM. */
const coGmNo = (p) => {
  if (!p || !hasAccount(p) || LOGIN_MODE !== 'google' || isGM(p) || !p.email || !p.emailVerified) return 0;
  const i = CO_GM_EMAILS.indexOf(String(p.email).toLowerCase());
  return i >= 0 ? i + 1 : 0;
};
/** GM or Co-GM: owns every weapon, weapon skin and costume (computed, so future items too). */
const ownsAll = (p) => isGM(p) || coGmNo(p) > 0;
/** What a Co-GM sees as their Koin and Berlian: always full, for their own shopping only (never stored, never transferable). */
export const CO_GM_FUNDS = 999_999;
const WEAPON_ITEMS = () => PREMIUM_ITEMS.filter((i) => i.permanent && (i.weapons || []).length).map((i) => i.id);
for (const p of Object.values(db.players)) p.spent = 0;
for (const o of Object.values(db.orders)) {
  const p = db.players[o.playerId];
  if (p && !isGM(p) && countsForTitle(o)) p.spent += orderPrice(o);
}
// GM outranks every spender title and replaces it
const titleId = (p) => { if (isGM(p)) return GM_TITLE.id; if (coGmNo(p)) return `cogm${coGmNo(p)}`; const t = titleFor(p.spent || 0); return t ? t.id : (p.starterTitle === NEWBIE_TITLE.id ? NEWBIE_TITLE.id : null); };
function newSession(p) {
  const token = crypto.randomBytes(24).toString('hex');
  const h = hashToken(token);
  p.sessions.push(h);
  byTokenHash.set(h, p.id);
  while (p.sessions.length > MAX_SESSIONS) byTokenHash.delete(p.sessions.shift());
  return token;
}
function dropSession(p, h) {
  p.sessions = p.sessions.filter((x) => x !== h);
  byTokenHash.delete(h);
}
/** In Google mode only Google accounts may play online; leftover guest accounts can only be linked. */
const allowedOnline = (p) => (LOGIN_MODE === 'google' ? hasAccount(p) : LOGIN_MODE === 'guest');
/** The account that owns this (verified) email: an email account, or a Google account with that address. */
function findByEmail(email) {
  const e = normEmail(email);
  if (!e) return null;
  const list = Object.values(db.players).filter((x) => x.email && x.emailVerified && normEmail(x.email) === e && hasAccount(x));
  return list.find((x) => x.pwHash) || list.find((x) => x.googleSub) || list[0] || null;
}

/** GM's display name (Bos 01:18 WIB 5 Dec): forced on the GM account, reserved for everyone else. */
const GM_NAME = String(process.env.GM_NAME || 'NEWONE').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 16) || 'NEWONE';
/** Staff-only names: GM name, "GM", Co-GM*, anything with admin/moderator (case-insensitive, ignoring spaces . _ -). */
export function isReservedName(raw, gmName = GM_NAME) {
  const k = String(raw ?? '').toLowerCase().replace(/[\s._-]/g, '');
  if (!k) return false;
  const gm = String(gmName).toLowerCase().replace(/[\s._-]/g, '');
  return k === gm || k === 'gm' || k.startsWith('cogm') || k.includes('admin') || k.includes('moderator');
}
const RESERVED_MSG = 'Nama itu khusus staf';
function rawName(raw) { return String(raw ?? '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 16); }
/** Name for a new/renamed player; a reserved (staff) name falls back to a random Pemain#### name. */
function cleanName(raw) {
  const s = rawName(raw);
  return s && !isReservedName(s) ? s : `Pemain${Math.floor(1000 + Math.random() * 9000)}`;
}

/**
 * GM owns EVERY catalog item, computed from the catalogue each time (so items added later are owned too):
 * all houses, shop items (weapons, ammo, food, cars, gifts), costumes (also event-only) and weapon skins.
 */
function gmOwns() {
  return [...HOUSES.map((h) => h.id), ...PREMIUM_ITEMS.map((i) => i.id), ...COSTUMES.map((c) => c.id), ...WEAPON_SKINS.map((x) => x.id), ...GARAGE_MODS.map((m) => m.id)];
}
/** Every id in the catalogue (tests check the GM owns all of them). */
export const allCatalogIds = () => gmOwns();

// ---------------------------------------------------------------- maintenance
// MAINTENANCE=1 (env) forces it on (MAINTENANCE_MSG, MAINTENANCE_END = "2026-12-05T10:00" WIB or ISO).
// The GM can also start it from the game with a warning countdown (POST /api/maintenance). While it is on
// only the GM can log in / go online; offline play never needs the server.
const WARN_MIN = Math.max(0, Number(process.env.MAINTENANCE_WARN_MIN ?? 5));
const parseWhen = (v) => { if (!v) return null; const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : `${v}${v.length <= 16 ? ':00' : ''}+07:00`); return Number.isFinite(t) ? t : null; };
function maintenance(now = Date.now()) {
  if (process.env.MAINTENANCE === '1') return { on: true, active: true, message: process.env.MAINTENANCE_MSG || 'Server sedang diperbarui', startsAt: 0, endsAt: parseWhen(process.env.MAINTENANCE_END), env: true };
  const m = db.maint;
  if (!m || !m.on) return { on: false, active: false };
  return { on: true, active: now >= m.startsAt, message: m.message, startsAt: m.startsAt, endsAt: m.endsAt || null };
}
const blockedByMaintenance = (p) => maintenance().active && !isGM(p);
const maintBody = () => { const m = maintenance(); return { error: 'Sedang Maintenance', maintenance: m }; };
let kicked = 0;
function maintTick() {
  const m = maintenance();
  if (!m.on) { kicked = 0; return; }
  if (!m.active) {
    // warning countdown to everyone online
    for (const [ws] of clients) if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'maint', maintenance: m, now: Date.now() }));
    return;
  }
  if (kicked === m.startsAt) return;
  kicked = m.startsAt;
  persist(true); // everything is saved before anyone is sent away
  for (const [ws, c] of clients) {
    if (isGM(c.player)) continue;
    if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'maint', maintenance: m, now: Date.now(), kick: true }));
    ws.close(4006, 'maintenance');
  }
}
setInterval(maintTick, 1000).unref();

function publicProfile(p) {
  if (isGM(p)) {
    if (p.name !== GM_NAME) { p.name = GM_NAME; persist(); } // GM's main account is always shown as GM_NAME (default NEWONE)
    // the owner's account: every house and every permanent item, no spend counted
    // Bos 01:17 WIB 5 Dec: GM wallet shows full (\u221e) like Co-GM; stored balance untouched, spending is free and never counted
    return { id: p.id, name: p.name, cash: CO_GM_FUNDS, berlian: CO_GM_FUNDS, unlimited: true, shopFree: true, houses: HOUSES.map((h) => h.id), permanent: PREMIUM_ITEMS.map((i) => i.id), google: !!p.googleSub, account: true, via: p.googleSub ? 'google' : 'email', spent: 0, title: GM_TITLE.id, gm: true, ...extraProfile(p, true), owns: gmOwns() };
  }
  const co = coGmNo(p);
  const prof = { id: p.id, name: p.name, cash: p.cash, berlian: p.berlian, houses: p.houses, permanent: p.permanent, google: !!p.googleSub, account: hasAccount(p), via: p.googleSub ? 'google' : p.emailAccount ? 'email' : 'tamu', spent: p.spent || 0, title: titleId(p), gm: false, coGm: co, ...extraProfile(p, false) };
  if (co) {
    // Co-GM (20:20 WIB): owns all weapons, skins and costumes; shopping is free (shopFree), nothing can be passed on
    prof.permanent = [...new Set([...(p.permanent || []), ...WEAPON_ITEMS()])];
    prof.costumes = COSTUMES.map((c) => c.id);
    prof.skins = WEAPON_SKINS.map((x) => x.id);
    prof.shopFree = true;
    prof.spent = 0;
    // Koin & Berlian always look full (Bos 23:39 WIB): spending never lowers them and the stored balance is untouched
    prof.cash = CO_GM_FUNDS;
    prof.berlian = CO_GM_FUNDS;
    prof.unlimited = true;
  }
  return prof;
}
/** Does the account own this weapon (through a permanent shop item)? GM owns all. */
function ownsWeapon(p, weapon) {
  if (ownsAll(p)) return true;
  return (p.permanent || []).some((id) => { const it = findPremium(id); return it && (it.weapons || []).includes(weapon); });
}
/** Costumes, worn costume, weapon skins and first-top-up promo status (events branch). GM owns every costume and skin. */
function extraProfile(p, gm) {
  return {
    costumes: gm ? COSTUMES.map((c) => c.id) : p.costumes || [],
    costume: p.costume || null,
    look: p.look ? normalizeAppearance(p.look) : null,
    skins: gm ? WEAPON_SKINS.map((x) => x.id) : p.skins || [],
    skinOn: p.skinOn || {},
    starterTitle: p.starterTitle || null,
    promo: gm ? { claimed: true, tier: null } : { claimed: !!p.promo, tier: p.promo ? p.promo.tier : null },
    mods: gm ? GARAGE_MODS.map((m) => m.id) : p.mods || [],
    carMods: p.carMods || {},
    gang: p.gang && db.gangs && db.gangs[p.gang] ? { id: p.gang, tag: db.gangs[p.gang].tag, name: db.gangs[p.gang].name, leader: db.gangs[p.gang].leader === p.id } : null,
    omLevel: p.om || 0,
    guide: { auto: !(p.guide && p.guide.auto === false), tour: !!(p.guide && p.guide.tour) }, // Panduan Misi: show on entering? first-time walkthrough done?
    playMin: Math.floor((p.playSec || 0) / 60),
    newbie: !gm && (p.playSec || 0) < PVP.newbieMin * 60,
    heistReadyIn: Math.max(0, (p.heistAt || 0) + HEIST.cooldownMin * 60_000 - Date.now()),
  };
}

// ---------------------------------------------------------------- http helpers
function send(res, status, body, headers = {}) {
  const data = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    'content-type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type, authorization',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    ...headers,
  });
  res.end(data);
}

function readJson(req, limit = 32 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new Error('bad json')); }
    });
    req.on('error', reject);
  });
}

/** Player behind the bearer token (any kind), or null. */
function tokenPlayer(req) {
  const m = /^Bearer (\w{20,})$/.exec(req.headers.authorization || '');
  if (!m) return null;
  const id = byTokenHash.get(hashToken(m[1]));
  return id ? db.players[id] : null;
}
const bearerHash = (req) => { const m = /^Bearer (\w{20,})$/.exec(req.headers.authorization || ''); return m ? hashToken(m[1]) : null; };

// tiny per-IP limiter for account creation and top up attempts
const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(key, list);
  return list.length > max;
}
const ipOf = (req) => (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress;

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.resolve(GAME_DIR, `.${rel}`);
  if (!file.startsWith(GAME_DIR + path.sep)) { send(res, 403, 'forbidden'); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { send(res, 404, 'not found'); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
}

// ---------------------------------------------------------------- top up / Midtrans
const midtransAuth = () => `Basic ${Buffer.from(`${SERVER_KEY}:`).toString('base64')}`;

function creditOrder(order, how) {
  if (order.status === 'paid') return false; // idempotent: never credit twice
  const p = db.players[order.playerId];
  if (!p) return false;
  order.status = 'paid';
  order.paidAt = new Date().toISOString();
  order.via = how;
  p.berlian += order.berlian;
  const before = titleId(p);
  if (!isGM(p) && countsForTitle(order)) p.spent = (p.spent || 0) + orderPrice(order);
  // PROMO TOP UP PERTAMA: the first counted top up that reaches a tier; once per account, ever
  let promo = null;
  if (!isGM(p) && countsForTitle(order) && !p.promo) {
    const tier = promoTierFor(orderPrice(order));
    if (tier) {
      const bonus = promoBonus(tier, order.berlian);
      p.promo = { tier: tier.id, orderId: order.orderId, bonus, at: order.paidAt };
      p.berlian += bonus;
      if (tier.title) p.starterTitle = tier.title;
      for (const id of tier.items) if (!p.permanent.includes(id)) p.permanent.push(id);
      if (tier.costume) { p.costumes = p.costumes || []; if (!p.costumes.includes(tier.costume)) p.costumes.push(tier.costume); if (!p.costume) p.costume = tier.costume; }
      order.promo = tier.id;
      order.bonusBerlian = bonus;
      promo = { tier: tier.id, bonus, gets: tier.gets };
    }
  }
  // regular bonus on every other paid top up (not on the promo order, never for GM)
  const regBonus = !promo && !isGM(p) && countsForTitle(order) ? regularBonus(orderPrice(order), order.berlian) : 0;
  if (regBonus) { p.berlian += regBonus; order.regularBonus = regBonus; }
  // Event Bonus Top Up (off by default)
  const evPct = isGM(p) ? 0 : events.topupBonusPct();
  const evBonus = evPct ? Math.round((order.berlian * evPct) / 100) : 0;
  if (evBonus) { p.berlian += evBonus; order.eventBonus = evBonus; }
  const after = titleId(p);
  persist(true);
  const up = !isGM(p) && after && titleRank(after) > titleRank(before) ? after : null;
  const extra = (promo && promo.bonus ? promo.bonus : 0) + regBonus + evBonus;
  const note = `+${order.berlian}${extra ? ` (+${extra} bonus)` : ''} Berlian masuk${promo ? ` · Promo top up pertama: ${promo.gets.join(', ')}` : ''}`;
  notifyPlayer(p.id, { t: 'wallet', profile: publicProfile(p), note, ...(up ? { titleUp: up } : {}), ...(promo ? { promo } : {}) });
  if (up) {
    const name = TITLES[titleRank(up)].name;
    const sent = new Set();
    for (const c of clients.values()) {
      if (c.player.id !== p.id || sent.has(c.room)) continue;
      sent.add(c.room);
      broadcast(c.room, { t: 'sys', text: `${p.name} naik gelar jadi ${name}!`, g: up });
    }
  }
  return true;
}

/** Midtrans signature: sha512(order_id + status_code + gross_amount + server_key). */
export function midtransSignature(orderId, statusCode, grossAmount, key = SERVER_KEY) {
  return crypto.createHash('sha512').update(`${orderId}${statusCode}${grossAmount}${key}`).digest('hex');
}

function safeEqualHex(a, b) {
  const x = Buffer.from(String(a), 'utf8');
  const y = Buffer.from(String(b), 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

const isPaid = (n) => n.transaction_status === 'settlement' || (n.transaction_status === 'capture' && (n.fraud_status || 'accept') === 'accept');

/** Close an unpaid order once its code/page has expired (+1 h grace for late notifications). A late real payment
 *  still credits: the notification is verified with Midtrans' own status API first. */
function closeIfStale(order, now = Date.now()) {
  if (order.status !== 'pending' || !order.expiresAt) return false;
  if (now < Date.parse(order.expiresAt) + 3600_000) return false;
  order.status = 'expire';
  order.closedAt = new Date(now).toISOString();
  persist();
  return true;
}
setInterval(() => { for (const o of Object.values(db.orders)) closeIfStale(o); }, 15 * 60_000).unref();

async function handleNotification(req, res) {
  let n;
  try { n = await readJson(req); } catch { send(res, 400, { error: 'bad body' }); return; }
  if (!SERVER_KEY) { send(res, 503, { error: 'midtrans not configured' }); return; }
  const { order_id: orderId, status_code: statusCode, gross_amount: gross, signature_key: sig } = n;
  if (!orderId || !statusCode || !gross || !sig || !safeEqualHex(sig, midtransSignature(orderId, statusCode, gross))) {
    console.warn('[midtrans] rejected notification with bad signature', orderId);
    send(res, 403, { error: 'bad signature' });
    return;
  }
  const order = db.orders[orderId];
  if (!order) { send(res, 404, { error: 'unknown order' }); return; }
  if (Math.round(Number(gross)) !== order.amount) { send(res, 400, { error: 'amount mismatch' }); return; }
  let state = n;
  if (STATUS_CHECK) {
    // ask Midtrans directly, so a replayed or stale notification can't grant anything on its own
    try {
      const r = await fetch(`${API_URL}/v2/${encodeURIComponent(orderId)}/status`, { headers: { accept: 'application/json', authorization: midtransAuth() } });
      state = await r.json();
      if (String(state.order_id) !== orderId || Math.round(Number(state.gross_amount)) !== order.amount) { send(res, 400, { error: 'status mismatch' }); return; }
    } catch (e) {
      send(res, 502, { error: 'status check failed' }); // Midtrans retries notifications
      return;
    }
  }
  if (state.payment_type && order.method && order.method !== 'semua') {
    const m = findPaymentMethod(order.method);
    const pt = String(state.payment_type).slice(0, 30);
    order.paymentType = pt;
    if (m && !m.family.includes(pt)) console.warn('[midtrans] paid with a different way than picked', orderId, order.method, pt); // amount already checked, still credit
  }
  if (isPaid(state)) creditOrder(order, 'midtrans');
  else if (CLOSED.includes(state.transaction_status) && order.status !== 'paid') { order.status = state.transaction_status; order.closedAt = new Date().toISOString(); persist(); }
  // pending (e.g. Indomaret/Alfamart code made, not paid yet): no Berlian; a closed order never re-opens
  else if (order.status !== 'paid' && !CLOSED.includes(order.status)) { order.status = 'pending'; if (state.payment_type) order.paymentType = String(state.payment_type).slice(0, 30); persist(); }
  send(res, 200, { ok: true, status: order.status });
}

async function createTopup(p, body, req, res) {
  const pack = findPackage(body.packageId);
  if (!pack) { send(res, 400, { error: 'paket tidak ada' }); return; }
  if (limited(`topup:${p.id}`, 10, 60_000)) { send(res, 429, { error: 'terlalu sering, coba lagi sebentar' }); return; }
  if (!SERVER_KEY && !DEMO_ALLOWED) { send(res, 503, { error: 'Top up belum aktif' }); return; }
  const methodId = body.method == null || body.method === '' ? null : String(body.method).slice(0, 20);
  let method = null;
  if (!methodId) {
    if (!ALLOW_NO_METHOD) { send(res, 400, { error: 'Pilih cara bayar dulu (perbarui game kalau pilihannya belum muncul)' }); return; }
  } else {
    method = activeMethods().find((m) => m.id === methodId) || null;
    if (!method) { send(res, 400, { error: 'Cara bayar ini belum tersedia' }); return; }
  }
  // server-side quote only; whatever the phone shows is just a preview
  const q = method ? topupQuote(pack.price, method.id) : { method: 'semua', price: pack.price, fee: 0, total: pack.price };
  const orderId = `NH-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
  const order = { orderId, playerId: p.id, packageId: pack.id, berlian: pack.berlian, price: pack.price, fee: q.fee, amount: q.total, method: q.method, status: 'pending', createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + TOPUP_EXPIRY_HOURS * 3600_000).toISOString() };
  const items = [{ id: pack.id, price: pack.price, quantity: 1, name: `Neon Harbor ${pack.label}`.slice(0, 50) }];
  if (q.fee > 0) items.push({ id: `admin-${q.method}`, price: q.fee, quantity: 1, name: `Biaya admin ${method.name}`.slice(0, 50) });
  const quote = { price: pack.price, fee: q.fee, total: q.total, method: q.method };
  if (SERVER_KEY) {
    try {
      const r = await fetch(SNAP_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json', authorization: midtransAuth() },
        body: JSON.stringify({
          transaction_details: { order_id: orderId, gross_amount: q.total },
          item_details: items,
          customer_details: { first_name: p.name },
          enabled_payments: method ? method.snap : ENABLED_PAYMENTS,
          expiry: { unit: 'hour', duration: TOPUP_EXPIRY_HOURS },
        }),
      });
      const j = await r.json();
      if (!r.ok || !j.token) { console.warn('[midtrans] snap error', r.status, j); send(res, 502, { error: 'gagal membuat pembayaran' }); return; }
      order.mode = 'midtrans';
      db.orders[orderId] = order;
      persist();
      send(res, 200, { orderId, mode: 'midtrans', sandbox: !IS_PRODUCTION, token: j.token, redirectUrl: j.redirect_url, ...quote });
    } catch (e) {
      send(res, 502, { error: 'gagal menghubungi Midtrans' });
    }
    return;
  }
  if (!DEMO_ALLOWED) { send(res, 503, { error: 'Top up belum aktif' }); return; }
  order.mode = 'demo';
  db.orders[orderId] = order;
  persist();
  send(res, 200, { orderId, mode: 'demo', ...quote });
}

// ---------------------------------------------------------------- Google login
async function googleLogin(req, res, body) {
  if (LOGIN_MODE !== 'google') { send(res, 503, { error: 'Login Google belum diaktifkan' }); return; }
  if (limited(`glogin:${ipOf(req)}`, 30, 600_000)) { send(res, 429, { error: 'terlalu sering, coba lagi sebentar' }); return; }
  let claims;
  try { claims = await verifyGoogle(body.credential); } catch (e) {
    console.warn('[google] login rejected:', e.message);
    send(res, 401, { error: 'Login Google gagal, coba lagi' });
    return;
  }
  let linked = false;
  let p = db.players[byGoogleSub.get(claims.sub)];
  if (!p) {
    // first Google login: optionally carry over this phone's old guest account (only once, only unlinked guests)
    const guest = body.linkGuest ? tokenPlayer(req) : null;
    if (guest && !hasAccount(guest)) {
      p = guest;
      for (const h of p.sessions) byTokenHash.delete(h); // the old guest token stops working
      p.sessions = [];
      linked = true;
    } else if ((claims.email_verified === true || claims.email_verified === 'true') && findByEmail(claims.email) && !findByEmail(claims.email).googleSub) {
      // this Google address already has a verified email account: same player, now also with Google
      p = findByEmail(claims.email);
      linked = true;
    } else {
      const id = crypto.randomUUID();
      p = { id, name: cleanName(claims.given_name || claims.name), sessions: [], cash: 250, berlian: 0, houses: [], permanent: [], createdAt: new Date().toISOString() };
      db.players[id] = p;
    }
    p.googleSub = claims.sub;
    p.linkedAt = new Date().toISOString();
    byGoogleSub.set(claims.sub, p.id);
  }
  p.email = typeof claims.email === 'string' ? claims.email.slice(0, 120) : null; // kept server-side only (support, GM check)
  p.emailVerified = claims.email_verified === true || claims.email_verified === 'true';
  if (db.bans && db.bans[p.id]) { send(res, 403, { error: `Akun diblokir: ${db.bans[p.id].reason}`, ban: db.bans[p.id] }); return; }
  if (blockedByMaintenance(p)) { send(res, 503, maintBody()); return; }
  p.lastLogin = new Date().toISOString();
  const token = newSession(p);
  persist(true);
  send(res, 200, { token, linked, profile: publicProfile(p) });
}

// ---------------------------------------------------------------- Email sign-up / login (OTP)
/** Logged in: ban + maintenance checks, then a new session token. */
function finishLogin(res, p, extra = {}) {
  if (db.bans && db.bans[p.id]) { send(res, 403, { error: `Akun diblokir: ${db.bans[p.id].reason}`, ban: db.bans[p.id] }); return; }
  if (blockedByMaintenance(p)) { persist(true); send(res, 503, maintBody()); return; }
  p.lastLogin = new Date().toISOString();
  const token = newSession(p);
  persist(true);
  send(res, 200, { token, ...extra, profile: publicProfile(p) });
}

async function emailRoute(req, res, route, body) {
  const ip = ipOf(req);
  const email = normEmail(body.email);
  if (EMAIL.mode === 'off') { send(res, 503, { error: 'Daftar dengan Email belum aktif', email: 'off' }); return; }
  if (!validEmail(email)) { send(res, 400, { error: 'Alamat email tidak valid' }); return; }
  const reply = (r) => send(res, r.ok ? 200 : r.status, r.ok ? { ok: true, cooldown: r.cooldown, expiresIn: r.expiresIn, to: r.to } : { error: r.error, retryIn: r.retryIn });

  if (route === 'POST /api/email/register') {
    const perr = passwordError(body.password);
    if (perr) { send(res, 400, { error: perr }); return; }
    const owner = findByEmail(email);
    if (owner && owner.pwHash) { send(res, 409, { error: 'Email ini sudah terdaftar. Pilih Masuk.', exists: true }); return; }
    const staffMail = GM_EMAILS.has(email) || CO_GM_EMAILS.includes(email);
    if (isReservedName(rawName(body.name)) && !staffMail) { send(res, 400, { error: RESERVED_MSG, reserved: true }); return; }
    const pwHash = await hashPassword(body.password);
    reply(await EMAIL.issue(email, 'register', { name: staffMail ? (rawName(body.name) || cleanName('')) : cleanName(body.name), pwHash }, ip));
    return;
  }
  if (route === 'POST /api/email/reset') {
    // same answer whether or not the address has an account (nobody can probe who plays)
    const owner = findByEmail(email);
    if (!owner) { send(res, 200, { ok: true, cooldown: 60, expiresIn: 600, to: email.replace(/^(.{2}).*@/, '$1***@') }); return; }
    reply(await EMAIL.issue(email, 'reset', { name: owner.name }, ip));
    return;
  }
  if (route === 'POST /api/email/resend') { reply(await EMAIL.resend(email, ip)); return; }
  if (route === 'POST /api/email/verify') {
    if (limited(`everify:${ip}`, 40, 600_000)) { send(res, 429, { error: 'Terlalu sering, coba lagi sebentar' }); return; }
    if (EMAIL.purposeOf(email) === 'reset') {
      const perr = passwordError(body.password);
      if (perr) { send(res, 400, { error: `Password baru: ${perr}` }); return; }
    }
    const r = EMAIL.check(email, body.code);
    if (!r.ok) { send(res, r.status, { error: r.error, left: r.left, dead: !!r.dead, expired: !!r.expired }); return; }
    if (r.purpose === 'reset') {
      const p = findByEmail(email);
      if (!p) { send(res, 404, { error: 'Akun tidak ditemukan' }); return; }
      p.pwHash = await hashPassword(body.password);
      p.emailAccount = true;
      for (const h of p.sessions) byTokenHash.delete(h); // new password logs out every other phone
      p.sessions = [];
      finishLogin(res, p, { reset: true });
      return;
    }
    // register: a Google account with this address gets the password (same player, no duplicate)
    let p = findByEmail(email);
    let linked = false;
    if (p) {
      if (p.pwHash) { send(res, 409, { error: 'Email ini sudah terdaftar. Pilih Masuk.', exists: true }); return; }
      linked = true;
    } else {
      const id = crypto.randomUUID();
      p = { id, name: r.data.name, sessions: [], cash: 250, berlian: 0, houses: [], permanent: [], createdAt: new Date().toISOString() };
      db.players[id] = p;
    }
    p.email = email;
    p.emailVerified = true;
    p.emailAccount = true;
    p.pwHash = r.data.pwHash;
    p.emailVerifiedAt = new Date().toISOString();
    finishLogin(res, p, { linked, created: !linked });
    return;
  }
  if (route === 'POST /api/login/email') {
    if (limited(`elogin:${ip}`, 30, 600_000) || limited(`elogin:${email}`, 10, 600_000)) { send(res, 429, { error: 'Terlalu banyak percobaan, coba lagi 10 menit lagi' }); return; }
    const p = findByEmail(email);
    const good = p && p.pwHash && await verifyPassword(String(body.password ?? ''), p.pwHash);
    if (!good) { send(res, 401, { error: 'Email atau password salah' }); return; }
    finishLogin(res, p);
    return;
  }
  send(res, 404, { error: 'not found' });
}

// ---------------------------------------------------------------- API routes
async function api(req, res, url) {
  const route = `${req.method} ${url.pathname}`;
  if (req.method === 'OPTIONS') { send(res, 204, ''); return; }
  if (route === 'GET /api/rooms') { send(res, 200, roomsPublic()); return; }
  if (route === 'GET /api/health' || route === 'GET /healthz') {
    send(res, 200, { ok: true, maintenance: maintenance(), online: LOGIN_MODE !== 'off', login: LOGIN_MODE, email: EMAIL.mode !== 'off' && LOGIN_MODE !== 'off' ? 'on' : 'off', googleClientId: GOOGLE_CLIENT_ID || null, topup: SERVER_KEY ? (IS_PRODUCTION ? 'midtrans' : 'midtrans-sandbox') : DEMO_ALLOWED ? 'demo' : 'off', payments: ENABLED_PAYMENTS, methods: activeMethods().map((m) => ({ id: m.id, name: m.name })), players: clients.size });
    return;
  }
  if (route === 'GET /api/catalog') { send(res, 200, { houses: HOUSES, premium: PREMIUM_ITEMS, packages: TOPUP_PACKAGES, titles: TITLES, costumes: COSTUMES, skins: WEAPON_SKINS, promo: FIRST_TOPUP_PROMO, regularBonus: REGULAR_TOPUP_BONUS.map((r) => ({ ...r, max: Number.isFinite(r.max) ? r.max : null })) }); return; }
  if (route === 'POST /api/dev/clock') {
    // tests / previews only: move the event clock. Never on a live server.
    if (!DEV_CLOCK) { send(res, 404, { error: 'not found' }); return; }
    let b = {};
    try { b = await readJson(req); } catch { /* */ }
    const at = Date.parse(b.at);
    if (!Number.isFinite(at)) { send(res, 400, { error: 'bad time' }); return; }
    clockOffset = at - Date.now();
    send(res, 200, { ok: true, now: eventNow() });
    return;
  }
  if (route === 'POST /api/midtrans/notification') { await handleNotification(req, res); return; }

  let body = {};
  if (req.method === 'POST') {
    try { body = await readJson(req); } catch { send(res, 400, { error: 'bad body' }); return; }
  }
  if (LOGIN_MODE === 'off') { send(res, 503, { error: 'Login belum diaktifkan', login: 'off' }); return; }
  if (route === 'POST /api/login/google') { await googleLogin(req, res, body); return; }
  if (route.startsWith('POST /api/email/') || route === 'POST /api/login/email') { await emailRoute(req, res, route, body); return; }
  if (route === 'GET /api/guest/info') {
    // lets a phone that played as a guest before Google login was switched on see what it could bring along
    const g = tokenPlayer(req);
    if (!g || hasAccount(g)) { send(res, 404, { error: 'tidak ada akun tamu' }); return; }
    send(res, 200, { guest: { name: g.name, berlian: g.berlian, houses: g.houses.length, permanent: g.permanent.length } });
    return;
  }
  if (route === 'POST /api/guest') {
    if (LOGIN_MODE !== 'guest') { send(res, 403, { error: 'Masuk atau Daftar dulu (Google atau Email)', login: LOGIN_MODE }); return; }
    if (maintenance().active) { send(res, 503, maintBody()); return; }
    if (limited(`guest:${ipOf(req)}`, 20, 3600_000)) { send(res, 429, { error: 'terlalu banyak akun baru' }); return; }
    const id = crypto.randomUUID();
    const p = { id, name: cleanName(body.name), sessions: [], cash: 250, berlian: 0, houses: [], permanent: [], createdAt: new Date().toISOString() };
    db.players[id] = p;
    const token = newSession(p);
    persist();
    send(res, 200, { token, profile: publicProfile(p) });
    return;
  }
  const p = tokenPlayer(req);
  if (!p) { send(res, 401, { error: 'login dulu' }); return; }
  if (!allowedOnline(p)) { send(res, 401, { error: 'Masuk atau Daftar dulu (Google atau Email)', guest: true }); return; }
  if (route === 'POST /api/maintenance') {
    // GM only: start (with a warning countdown) or end maintenance. env MAINTENANCE=1 can't be ended here.
    if (!isGM(p)) { send(res, 403, { error: 'khusus GM' }); return; }
    if (body.on) {
      const warn = Math.max(0, Math.min(60, Number(body.minutes ?? WARN_MIN)));
      const startsAt = Date.now() + warn * 60_000;
      const endsAt = parseWhen(body.endsAt) || (body.durationMin ? startsAt + Math.min(1440, Number(body.durationMin)) * 60_000 : null);
      db.maint = { on: true, startsAt, endsAt, message: String(body.message || 'Update game').replace(/[\u0000-\u001f<>]/g, '').slice(0, 160), by: p.id };
    } else db.maint = { on: false };
    persist(true);
    maintTick();
    send(res, 200, { maintenance: maintenance() });
    return;
  }
  if (db.bans && db.bans[p.id] && route !== 'POST /api/logout') { send(res, 403, { error: `Akun diblokir: ${db.bans[p.id].reason}`, ban: db.bans[p.id] }); return; }
  if (route !== 'POST /api/logout' && blockedByMaintenance(p)) { send(res, 503, maintBody()); return; }
  if (route === 'POST /api/logout') {
    dropSession(p, bearerHash(req));
    persist();
    for (const [ws, c] of clients) if (c.tokenHash === bearerHash(req)) ws.close(4005, 'logout');
    send(res, 200, { ok: true });
    return;
  }

  if (route === 'GET /api/me') { send(res, 200, { profile: publicProfile(p) }); return; }
  // Panduan Misi (guide) display state per account: auto-open on entering the game, walkthrough done
  if (route === 'POST /api/guide') {
    p.guide = { auto: body.auto == null ? !(p.guide && p.guide.auto === false) : body.auto !== false, tour: body.tour == null ? !!(p.guide && p.guide.tour) : !!body.tour };
    persist();
    send(res, 200, { guide: publicProfile(p).guide });
    return;
  }
  if (route === 'POST /api/name') {
    const staff = isGM(p) || coGmNo(p) > 0; // Co-GMs keep (and may pick) their own names; GM is forced to GM_NAME anyway
    if (!staff && isReservedName(rawName(body.name))) { send(res, 400, { error: RESERVED_MSG, reserved: true }); return; }
    p.name = staff ? (rawName(body.name) || p.name) : cleanName(body.name); persist(); send(res, 200, { profile: publicProfile(p) }); return;
  }
  if (route === 'POST /api/sync') {
    // in-game cash is earned by the game running on the phone, so it is reported by the client
    // anti-cheat: the phone may only raise its Koin by what it could have earned (server/social.js)
    social.reportCash(p, Math.floor(Number(body.cash)));
    persist();
    send(res, 200, { profile: publicProfile(p) });
    return;
  }
  if (route === 'POST /api/buy') {
    // TOKO: every price comes from catalog.js; the item decides the currency (Koin or Berlian), never the phone.
    // Koin is the in-game money the phone earns, so its current balance is taken from the request first.
    if (findSkin(body.itemId)) { send(res, 400, { error: 'skin senjata hanya bisa dibeli pakai Berlian (tab Berlian > Skin Senjata)' }); return; }
    const house = findHouse(body.itemId);
    const item = house ? null : findPremium(body.itemId);
    if (!house && !item) { send(res, 400, { error: 'barang tidak ada' }); return; }
    if (item && item.gift) { send(res, 403, { error: 'item ini hadiah, tidak dijual' }); return; }
    const currency = house ? 'koin' : itemCurrency(item);
    const price = house ? house.cash : itemPrice(item);
    if (body.currency && ({ cash: 'koin', koin: 'koin', berlian: 'berlian' })[body.currency] !== currency) {
      send(res, 400, { error: currency === 'koin' ? 'barang ini dibeli pakai Koin' : 'barang ini dibeli pakai Berlian' });
      return;
    }
    const permanent = house || item.permanent;
    const owned = house ? p.houses.includes(house.id) : item.permanent && p.permanent.includes(item.id);
    if (isGM(p)) {
      // GM already owns every house and permanent item; one-off items (food, ammo, rockets, Koper) are free
      if (permanent) { send(res, 409, { error: 'GM sudah punya semuanya' }); return; }
      persist(true);
      send(res, 200, { profile: publicProfile(p), grant: { item: item.id }, currency, price: 0 });
      return;
    }
    if (owned || (coGmNo(p) && item && item.permanent && (item.weapons || []).length)) { send(res, 409, { error: house ? 'rumah ini sudah punyamu' : 'sudah punya' }); return; }
    if (coGmNo(p)) {
      // Co-GM: everything in the shop is free for themselves (never deducted, never counted as spent);
      // Koper Koin still converts into their own Koin, which they can't pass on to anyone
      if (house) p.houses.push(house.id);
      else { if (item.permanent) p.permanent.push(item.id); if (item.cash) p.cash += item.cash; }
      persist(true);
      send(res, 200, { profile: publicProfile(p), grant: house ? { house: house.id } : { item: item.id }, currency, price: 0 });
      return;
    }
    if (item && item.needs && !ownsWeapon(p, item.needs)) { send(res, 409, { error: `beli ${item.needs === 'bazooka' ? 'Basoka' : 'senjatanya'} dulu` }); return; }
    if (currency === 'koin') {
      if (body.cash != null) social.reportCash(p, Math.floor(Number(body.cash)));
      if (p.cash < price) { send(res, 402, { error: 'Koin kurang' }); return; }
      p.cash -= price;
    } else {
      if (p.berlian < price) { send(res, 402, { error: 'Berlian kurang' }); return; }
      p.berlian -= price;
    }
    if (house) p.houses.push(house.id);
    else {
      if (item.permanent) p.permanent.push(item.id);
      if (item.cash) p.cash += item.cash;
    }
    persist(true);
    send(res, 200, { profile: publicProfile(p), grant: house ? { house: house.id } : { item: item.id }, currency, price });
    return;
  }
  // ---------------------------------------------------------------- phase 2: kerja, misi, peringkat, garasi, teman, geng
  if (route === 'POST /api/job/start') {
    const r = social.startJob(p, String(body.id || ''), null);
    if (r.error) { send(res, r.status, { error: r.error }); return; }
    persist();
    send(res, 200, r);
    return;
  }
  if (route === 'POST /api/job/finish') {
    if (body.cash != null) social.reportCash(p, Math.floor(Number(body.cash)));
    const r = social.finishJob(p, body, posOfPlayer);
    if (r.error) { send(res, r.status, { error: r.error, profile: publicProfile(p) }); return; }
    send(res, 200, { ...r, profile: publicProfile(p) });
    return;
  }
  if (route === 'POST /api/job/cancel') { p.job = null; persist(); send(res, 200, { ok: true }); return; }
  // ---------------------------------------------------------------- v1.4.0 Misi Online + wilayah geng
  if (route === 'GET /api/om') { send(res, 200, { om: social.omState(p), areas: social.areasPublic() }); return; }
  if (route === 'POST /api/om/start') {
    const r = social.omStart(p, body.level);
    if (r.error) { send(res, r.status, { error: r.error }); return; }
    send(res, 200, { ...r, om: social.omState(p) });
    return;
  }
  if (route === 'POST /api/om/finish') {
    if (body.cash != null) social.reportCash(p, Math.floor(Number(body.cash)));
    const r = social.omFinish(p, body);
    if (r.error) { send(res, r.status, { error: r.error, om: social.omState(p) }); return; }
    send(res, 200, { ...r, om: social.omState(p), profile: publicProfile(p) });
    return;
  }
  if (route === 'POST /api/om/cancel') { social.omCancel(p); send(res, 200, { ok: true, om: social.omState(p) }); return; }
  if (route === 'GET /api/areas') { send(res, 200, { areas: social.areasPublic() }); return; }
  if (route === 'GET /api/daily') { send(res, 200, { daily: social.dailyState(p) }); return; }
  if (route === 'POST /api/daily/claim') {
    if (body.cash != null) social.reportCash(p, Math.floor(Number(body.cash)));
    const r = social.claimDaily(p, String(body.id || ''));
    if (r.error) { send(res, r.status, { error: r.error }); return; }
    send(res, 200, { ...r, daily: social.dailyState(p), profile: publicProfile(p) });
    return;
  }
  if (route === 'GET /api/leaderboard') { social.weeklyReset(); send(res, 200, social.boards(p)); return; }
  if (route === 'POST /api/garage/buy') {
    const r = social.buyMod(p, String(body.id || ''), body.cash != null ? Math.floor(Number(body.cash)) : NaN);
    if (r.error) { send(res, r.status, { error: r.error, profile: publicProfile(p) }); return; }
    send(res, 200, { ...r, profile: publicProfile(p) });
    return;
  }
  if (route === 'POST /api/garage/set') {
    const r = social.setMods(p, String(body.car || ''), body.set || {});
    if (r.error) { send(res, r.status, { error: r.error }); return; }
    send(res, 200, { ...r, profile: publicProfile(p) });
    return;
  }
  if (route === 'GET /api/social') { send(res, 200, social.social(p)); return; }
  const sm = /^POST \/api\/(friend|gang)\/(request|accept|remove|create|join|leave|kick)$/.exec(route);
  if (sm) {
    const k = `${sm[1]}/${sm[2]}`;
    const cash = body.cash != null ? Math.floor(Number(body.cash)) : NaN;
    const r = k === 'friend/request' ? social.friendRequest(p, body.name || body.id)
      : k === 'friend/accept' ? social.acceptFriend(p, String(body.id || ''))
        : k === 'friend/remove' ? social.removeFriend(p, String(body.id || ''))
          : k === 'gang/create' ? social.gangCreate(p, body, cash)
            : k === 'gang/join' ? social.gangJoin(p, String(body.id || ''))
              : k === 'gang/leave' ? social.gangLeave(p)
                : k === 'gang/kick' ? social.gangKick(p, String(body.id || '')) : { status: 404, error: 'not found' };
    if (r.error) { send(res, r.status, { error: r.error }); return; }
    send(res, 200, { ...r, social: social.social(p), profile: publicProfile(p) });
    return;
  }
  // ---- skin senjata (Berlian), seen by everyone in the room
  if (route === 'POST /api/skin/buy') {
    const sk = findSkin(body.id);
    if (!sk) { send(res, 400, { error: 'skin tidak ada' }); return; }
    // skins are Berlian ONLY (Bos, 4 Des): any other currency is refused, never charged in Koin
    if (body.currency !== undefined && body.currency !== 'berlian') { send(res, 400, { error: 'skin senjata hanya bisa dibeli pakai Berlian' }); return; }
    p.skins = p.skins || [];
    if (ownsAll(p) || p.skins.includes(sk.id)) { send(res, 409, { error: 'skin ini sudah punyamu' }); return; }
    if (p.berlian < sk.berlian) { send(res, 402, { error: 'Berlian kurang' }); return; }
    p.berlian -= sk.berlian;
    p.skins.push(sk.id);
    p.skinOn = { ...(p.skinOn || {}), [sk.weapon]: sk.id };
    persist(true);
    send(res, 200, { profile: publicProfile(p) });
    return;
  }
  if (route === 'POST /api/skin/wear') {
    const weapon = String(body.weapon || '');
    const id = body.id ? String(body.id) : null;
    const sk = id ? findSkin(id) : null;
    if (id && (!sk || sk.weapon !== weapon || !(ownsAll(p) || (p.skins || []).includes(id)))) { send(res, 403, { error: 'skin ini belum punyamu' }); return; }
    p.skinOn = { ...(p.skinOn || {}) };
    if (id) p.skinOn[weapon] = id; else delete p.skinOn[weapon];
    persist();
    send(res, 200, { profile: publicProfile(p) });
    return;
  }
  if (route === 'POST /api/topup') { await createTopup(p, body, req, res); return; }
  // ---- events + costumes
  if (route === 'GET /api/events') {
    const room = [...clients.values()].find((c) => c.player.id === p.id)?.room || null;
    send(res, 200, { events: events.state(p, room), profile: publicProfile(p) });
    return;
  }
  if (route === 'POST /api/events/login' || route === 'POST /api/events/season') {
    const r = route.endsWith('login') ? events.claimLogin(p) : events.claimSeason(p, String(body.id || ''));
    if (r.error) { send(res, 409, { error: r.error }); return; }
    send(res, 200, { ...r, profile: publicProfile(p), events: events.state(p, null) });
    return;
  }
  if (route === 'POST /api/costume/buy') {
    const c = findCostume(body.id);
    if (!c) { send(res, 400, { error: 'kostum tidak ada' }); return; }
    p.costumes = p.costumes || [];
    if (ownsAll(p) || p.costumes.includes(c.id)) { send(res, 409, { error: 'kostum ini sudah punyamu' }); return; }
    if (c.berlian === null) { send(res, 403, { error: `kostum ini cuma dari ${c.from}` }); return; }
    if (p.berlian < c.berlian) { send(res, 402, { error: 'Berlian kurang' }); return; }
    p.berlian -= c.berlian;
    p.costumes.push(c.id);
    p.costume = c.id;
    persist(true);
    send(res, 200, { profile: publicProfile(p) });
    return;
  }
  if (route === 'POST /api/appearance') {
    // Pilih Karakter: free, any time; every field must be one of the allowed values
    const look = normalizeAppearance(body.look);
    if (!look) { send(res, 400, { error: 'pilihan karakter tidak valid' }); return; }
    p.look = look;
    persist();
    send(res, 200, { profile: publicProfile(p) });
    return;
  }
  if (route === 'POST /api/costume/wear') {
    const id = body.id ? String(body.id) : null;
    if (id && !(ownsAll(p) ? findCostume(id) : (p.costumes || []).includes(id))) { send(res, 403, { error: 'kostum ini belum punyamu' }); return; }
    p.costume = id;
    persist();
    send(res, 200, { profile: publicProfile(p) });
    return;
  }
  if (route === 'POST /api/topup/demo-confirm') {
    const order = db.orders[body.orderId];
    if (!order || order.playerId !== p.id) { send(res, 404, { error: 'order tidak ada' }); return; }
    if (order.mode !== 'demo' || !DEMO_ALLOWED) { send(res, 403, { error: 'bukan order demo' }); return; }
    if (closeIfStale(order) || CLOSED.includes(order.status)) { send(res, 410, { error: 'order sudah kedaluwarsa', status: order.status }); return; }
    creditOrder(order, 'demo');
    send(res, 200, { profile: publicProfile(p), status: order.status });
    return;
  }
  const m = /^GET \/api\/topup\/([\w-]+)$/.exec(route);
  if (m) {
    const order = db.orders[m[1]];
    if (!order || order.playerId !== p.id) { send(res, 404, { error: 'order tidak ada' }); return; }
    closeIfStale(order);
    send(res, 200, { status: order.status, berlian: order.berlian, expiresAt: order.expiresAt || null, paymentType: order.paymentType || null, price: orderPrice(order), fee: order.fee || 0, total: order.amount, method: order.method || null, profile: publicProfile(p) });
    return;
  }
  send(res, 404, { error: 'not found' });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/api/') || url.pathname === '/healthz') {
    api(req, res, url).catch((e) => { console.error(e); if (!res.headersSent) send(res, 500, { error: 'server error' }); });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { send(res, 405, 'method not allowed'); return; }
  serveStatic(req, res, url.pathname);
});

// ---------------------------------------------------------------- multiplayer rooms
const clients = new Map(); // ws -> { player, room, state, lastChat }
const rooms = new Map(); // roomId -> Set<ws>
// ---------------------------------------------------------------- events (server/events.js)
const DEV_CLOCK = process.env.NODE_ENV !== 'production' && process.env.DEV_CLOCK === '1';
let clockOffset = process.env.NODE_ENV !== 'production' && process.env.EVENT_NOW && Number.isFinite(Date.parse(process.env.EVENT_NOW)) ? Date.parse(process.env.EVENT_NOW) - Date.now() : 0;
const eventNow = () => Date.now() + clockOffset;
const roomMembers = (room) => [...(rooms.get(room) || [])].map((ws) => clients.get(ws)?.player).filter(Boolean);
const events = createEvents({ db, persist, isGM, notifyPlayer, broadcast, publicProfile, nowFn: eventNow, onStat: (p, k) => social.stat(p, k) });
const social = createSocial({ db, persist, isGM, isCoGM: coGmNo, notifyPlayer, broadcast, publicProfile, clients, rooms, nowFn: eventNow, omAllowed: (p) => isGM(p) || allowedOnline(p) });
social.setOwnsWeapon(ownsWeapon);
setInterval(() => social.tick(), 5000).unref();
/** Last position the server saw for an online player (for job / heist checks). */
function posOfPlayer(p) { for (const [, c] of clients) if (c.player.id === p.id && c.state) return { x: c.state.x, z: c.state.z }; return null; }
setInterval(() => events.tick([...rooms.keys()]), 5000).unref();
const roomTick = (room) => events.tick([room]);

// Pilih Server (Bos 01:23 WIB 5 Dec): 10 fixed channels "Server 1-1" .. "Server 1-10" on this one backend
// (separate backends would split accounts/Berlian). 25 players each; auto = first non-full in order.
export const CHANNELS = Array.from({ length: 10 }, (_, i) => `1-${i + 1}`);
const SERVER_REGION_LABEL = String(process.env.SERVER_REGION_LABEL || 'Asia (Singapura)').slice(0, 40);
const roomCount = (id) => (rooms.get(id) ? rooms.get(id).size : 0);
const channelStatus = (n) => (n >= ROOM_SIZE ? 'penuh' : n >= 11 ? 'ramai' : 'sepi'); // bar: 0-10 hijau, 11-19 kuning, 20-25 merah
function roomsPublic() {
  return { region: SERVER_REGION_LABEL, max: ROOM_SIZE, channels: CHANNELS.map((id) => { const n = roomCount(id); return { id, name: `Server ${id}`, players: n, status: channelStatus(n) }; }) };
}
/** Room to join: the chosen channel (if not full, or staff), else auto. Returns null when nothing fits. */
function pickRoom(want = null, staff = false) {
  let id = null;
  if (want && CHANNELS.includes(want)) id = roomCount(want) < ROOM_SIZE || staff ? want : null;
  else id = CHANNELS.find((c) => roomCount(c) < ROOM_SIZE) || (staff ? CHANNELS[0] : null);
  if (id && !rooms.has(id)) rooms.set(id, new Set());
  return id;
}

const lastEntrance = new Map(); // playerId -> last fancy entrance time
function broadcast(roomId, msg, except = null) {
  const data = JSON.stringify(msg);
  for (const ws of rooms.get(roomId) || []) if (ws !== except && ws.readyState === 1) ws.send(data);
}

function notifyPlayer(playerId, msg) {
  for (const [ws, c] of clients) if (c.player.id === playerId && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

const num = (v, lim) => (Number.isFinite(v) && Math.abs(v) <= lim ? v : null);

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
wss.on('connection', (ws) => {
  const hello = setTimeout(() => ws.close(4001, 'no hello'), 5000);
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const c = clients.get(ws);
    if (!c) {
      if (msg.t !== 'hello') return;
      if (LOGIN_MODE === 'off') { ws.close(4004, 'login off'); return; }
      const tokenHash = hashToken(String(msg.token || ''));
      const id = byTokenHash.get(tokenHash);
      const player = id && db.players[id];
      if (!player || !allowedOnline(player)) { ws.close(4003, 'bad token'); return; }
      if (blockedByMaintenance(player)) { ws.send(JSON.stringify({ t: 'maint', maintenance: maintenance(), kick: true })); ws.close(4006, 'maintenance'); return; }
      if (db.bans[player.id]) { ws.send(JSON.stringify({ t: 'kicked', ban: true, reason: db.bans[player.id].reason })); ws.close(4007, 'banned'); return; }
      clearTimeout(hello);
      const fr = msg.join ? social.roomOfFriend(player, String(msg.join), ROOM_SIZE) : null;
      const want = msg.room != null ? String(msg.room).slice(0, 8) : null;
      const room = fr ? fr.room : pickRoom(want && want !== 'auto' ? want : null, isGM(player) || coGmNo(player) > 0);
      if (!room) { ws.send(JSON.stringify({ t: 'full', error: want && want !== 'auto' ? `Server ${want} penuh. Pilih server lain atau Otomatis.` : 'Semua server penuh, coba lagi sebentar lagi.', rooms: roomsPublic() })); ws.close(4009, 'full'); return; }
      rooms.get(room).add(ws);
      clients.set(ws, { player, room, tokenHash, state: null, lastChat: 0, chatCount: 0, hp: 100, allowJumpUntil: Date.now() + 5000 });
      ws.send(JSON.stringify({ t: 'welcome', id: player.id, room, max: ROOM_SIZE, profile: publicProfile(player), near: fr ? fr.at : null, areas: social.areasPublic() }));
      roomTick(room);
      const hunt = events.huntOf(room);
      if (hunt) ws.send(JSON.stringify({ t: 'hunt', hunt }));
      {
        // entrance announcement (Bos 01:21 WIB 5 Dec): GM > Co-GM > MYTHIC > LEGEND get effects, max 1 per player per 10 min
        const tier = entranceTier({ gm: isGM(player), coGm: coGmNo(player), title: titleId(player) });
        const { msg: ent, fancy } = entranceMessage({ id: player.id, name: player.name, tier, title: tier ? titleId(player) : null, coGm: coGmNo(player) }, lastEntrance);
        broadcast(room, ent, fancy && tier !== 'plain' ? null : ws); // a fancy entrance is shown to the newcomer too; plain name toast only to others
      }
      return;
    }
    if (msg.t === 'ping') { if (ws.readyState === 1 && Number.isFinite(Number(msg.c))) ws.send(JSON.stringify({ t: 'pong', c: Number(msg.c) })); return; }
    if (msg.t === 's') {
      const x = num(msg.x, 2000); const z = num(msg.z, 2000);
      if (x === null || z === null) return;
      if (!social.checkMove(c, x, z)) return; // anti-cheat: impossible jump, position not accepted
      c.inHouse = !!msg.in;
      if (Number.isFinite(msg.hp)) c.hp = Math.max(1, Math.min(100, Math.round(msg.hp)));
      c.state = {
        x, z, y: num(msg.y, 500) ?? 0, h: num(msg.h, 100) ?? 0, sp: num(msg.sp, 200) ?? 0,
        v: typeof msg.v === 'string' ? msg.v.slice(0, 16) : null, c: typeof msg.c === 'string' ? msg.c.slice(0, 9) : null,
        w: typeof msg.w === 'string' ? msg.w.slice(0, 12) : 'fists', a: msg.a ? 1 : 0,
      };
    } else if (msg.t === 'chat') {
      const text = social.chat(c, msg.text); // filter (***), anti-spam, mute
      if (!text) return;
      if (msg.ch === 'geng') { if (!social.gangChat(c, text)) ws.send(JSON.stringify({ t: 'sys', text: 'Kamu belum punya geng' })); return; }
      broadcast(c.room, { t: 'chat', from: c.player.name, id: c.player.id, g: titleId(c.player), gm: isGM(c.player), text });
    } else if (msg.t === 'hunt') {
      events.onHunt(c, msg);
    } else if (msg.t === 'report') {
      ws.send(JSON.stringify({ t: 'reportres', ...social.report(c, msg) }));
    } else if (msg.t === 'hit') {
      social.onHit(c, msg, maintenance().on);
    } else if (msg.t === 'npc') {
      const got = social.onNpcKill(c, msg);
      if (got) ws.send(JSON.stringify({ t: 'wallet', profile: publicProfile(c.player), grant: { cash: got }, quiet: true }));
    } else if (msg.t === 'escape') {
      social.onEscape(c, msg);
    } else if (msg.t === 'tp') {
      // respawn / hospital / garage: the next big jump is expected (max once per 5 s)
      if (!c.lastTp || Date.now() - c.lastTp > 5000) { c.lastTp = Date.now(); c.allowJumpUntil = Date.now() + 2500; }
    } else if (msg.t === 'gm') {
      const mod = social.moderate(c, msg);
      if (mod) { ws.send(JSON.stringify({ t: 'gmres', op: msg.op, ...mod })); return; }
      const r = events.onGM(c, msg, roomMembers);
      ws.send(JSON.stringify({ t: 'gmres', op: msg.op, ...r }));
    }
  });
  ws.on('close', () => {
    clearTimeout(hello);
    const c = clients.get(ws);
    if (!c) return;
    clients.delete(ws);
    const set = rooms.get(c.room);
    set.delete(ws);
    broadcast(c.room, { t: 'leave', id: c.player.id });
    broadcast(c.room, { t: 'sys', text: `${c.player.name} keluar` });
    if (!set.size) rooms.delete(c.room);
  });
});

setInterval(() => {
  const now = Date.now();
  for (const [roomId, set] of rooms) {
    const list = [];
    for (const ws of set) {
      const c = clients.get(ws);
      if (c && c.state) list.push({ ...c.state, id: c.player.id, n: c.player.name, g: titleId(c.player), gm: isGM(c.player), k: c.player.costume || null, ap: c.player.look ? encodeAppearance(c.player.look) : null, sk: (c.player.skinOn || {})[c.state.w] || null, cl: c.state.v ? social.carLook(c.player, c.state.v) : null, gt: c.player.gang && db.gangs[c.player.gang] ? db.gangs[c.player.gang].tag : null });
    }
    broadcast(roomId, { t: 'snap', ts: now, p: list });
  }
}, TICK_MS);

server.listen(PORT, () => {
  console.log(`Neon Harbor server on :${PORT} | login: ${LOGIN_MODE} | GM: ${GM_EMAILS.size + GM_SUBS.size ? 'set' : 'none'} | Co-GM: ${CO_GM_EMAILS.length} | top up: ${SERVER_KEY ? (IS_PRODUCTION ? 'Midtrans PRODUCTION' : 'Midtrans Sandbox') : DEMO_ALLOWED ? 'Mode Demo' : 'off'} | data: ${DB_FILE}`);
});

process.on('SIGTERM', () => { persist(true); process.exit(0); });
