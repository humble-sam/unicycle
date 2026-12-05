/**
 * Google Identity Services ID-token verification without extra dependencies.
 * Verifies the RS256 signature against Google's published JWKS (cached per Cache-Control), plus issuer, audience
 * (our GOOGLE_CLIENT_ID), expiry and a verified email. Disabled unless GOOGLE_CLIENT_ID is set.
 * https://developers.google.com/identity/gsi/web/guides/verify-google-id-token
 */
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];

let cache = { keys: null, expires: 0 };
let testKeys = null; // tests inject their own JWKS

const isConfigured = () => Boolean(process.env.GOOGLE_CLIENT_ID);

async function getKeys() {
  if (testKeys) return testKeys;
  if (cache.keys && Date.now() < cache.expires) return cache.keys;
  const res = await fetch(JWKS_URL, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error('could not fetch Google keys');
  const { keys } = await res.json();
  const maxAge = Number((res.headers.get('cache-control') || '').match(/max-age=(\d+)/)?.[1] || 3600);
  cache = { keys, expires: Date.now() + Math.min(maxAge, 86400) * 1000 };
  return keys;
}

/** Returns { sub, email, name, picture } or throws. */
async function verifyIdToken(idToken) {
  if (!isConfigured()) throw new Error('Google sign-in is not configured');
  if (typeof idToken !== 'string' || idToken.length > 4096) throw new Error('invalid token');
  const decoded = jwt.decode(idToken, { complete: true });
  if (!decoded || decoded.header.alg !== 'RS256' || !decoded.header.kid) throw new Error('invalid token');
  let jwk = (await getKeys()).find((k) => k.kid === decoded.header.kid);
  if (!jwk && !testKeys) {
    cache.expires = 0; // keys rotated: refetch once
    jwk = (await getKeys()).find((k) => k.kid === decoded.header.kid);
  }
  if (!jwk) throw new Error('unknown signing key');
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const payload = jwt.verify(idToken, key, {
    algorithms: ['RS256'],
    audience: process.env.GOOGLE_CLIENT_ID,
    issuer: ISSUERS,
    clockTolerance: 30,
  });
  if (!payload.sub || !payload.email || payload.email_verified !== true) throw new Error('Google account email is not verified');
  return { sub: String(payload.sub), email: String(payload.email).toLowerCase(), name: payload.name || payload.given_name || null, picture: payload.picture || null };
}

const setTestKeys = (keys) => { testKeys = keys; };

module.exports = { isConfigured, verifyIdToken, setTestKeys };
