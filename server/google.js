// Google Sign-In: verifies the ID token ("credential") that Google Identity Services gives the
// browser. No extra packages: the token is a JWT signed RS256 with one of Google's published keys.
//   - signature checked against Google's JWKS (keys cached for as long as Google says, refetched
//     when an unknown key id shows up, at most once a minute)
//   - iss must be accounts.google.com, aud must be our OAuth Client ID, exp/iat must be sane
import crypto from 'node:crypto';

const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const SKEW_S = 60;

const b64json = (s) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));

export function makeGoogleVerifier({ clientId, jwksUrl = 'https://www.googleapis.com/oauth2/v3/certs', fetchImpl = fetch }) {
  let keys = new Map();
  let expiresAt = 0;
  let lastFetch = 0;

  async function loadKeys(force = false) {
    const now = Date.now();
    if (!force && keys.size && now < expiresAt) return;
    if (force && now - lastFetch < 60_000 && keys.size) return;
    lastFetch = now;
    const r = await fetchImpl(jwksUrl, { headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error(`jwks ${r.status}`);
    const j = await r.json();
    const next = new Map();
    for (const jwk of j.keys || []) {
      if (jwk.kty !== 'RSA' || !jwk.kid) continue;
      try { next.set(jwk.kid, crypto.createPublicKey({ key: jwk, format: 'jwk' })); } catch { /* skip bad key */ }
    }
    keys = next;
    const m = /max-age=(\d+)/.exec(r.headers.get('cache-control') || '');
    expiresAt = now + Math.min(Number(m ? m[1] : 3600), 24 * 3600) * 1000;
  }

  /** Returns the verified claims or throws. */
  return async function verify(idToken) {
    if (!clientId) throw new Error('login not configured');
    const parts = String(idToken || '').split('.');
    if (parts.length !== 3 || parts.some((p) => !/^[\w-]*$/.test(p))) throw new Error('malformed token');
    let header; let claims;
    try { header = b64json(parts[0]); claims = b64json(parts[1]); } catch { throw new Error('malformed token'); }
    if (header.alg !== 'RS256' || !header.kid) throw new Error('bad alg');
    await loadKeys();
    if (!keys.has(header.kid)) await loadKeys(true);
    const key = keys.get(header.kid);
    if (!key) throw new Error('unknown key');
    const okSig = crypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], 'base64url'));
    if (!okSig) throw new Error('bad signature');
    const now = Math.floor(Date.now() / 1000);
    if (!ISSUERS.has(claims.iss)) throw new Error('bad issuer');
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!aud.includes(clientId)) throw new Error('bad audience');
    if (typeof claims.exp !== 'number' || claims.exp + SKEW_S < now) throw new Error('expired');
    if (typeof claims.iat === 'number' && claims.iat - SKEW_S > now) throw new Error('issued in the future');
    if (!claims.sub || typeof claims.sub !== 'string') throw new Error('no subject');
    return claims;
  };
}
