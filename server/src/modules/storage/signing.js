/**
 * Viewer-bound media URLs. <img>/<audio> tags cannot send Authorization headers, so media URLs carry a short-lived
 * HMAC token identifying the viewer: /api/media/<id>?t=<token>. The token only says *who* is asking; the media
 * route still re-checks that this viewer may see what the file is attached to, so a leaked URL stops working as
 * soon as the viewer loses access (and expires after TTL anyway).
 */
const crypto = require('crypto');

const TTL_SECONDS = 6 * 3600;
const key = () => crypto.createHash('sha256').update(`media:${process.env.JWT_SECRET || ''}`).digest();

function sign(mediaId, userId, ttl = TTL_SECONDS) {
  const exp = Math.floor(Date.now() / 1000) + ttl;
  const payload = `${userId}.${exp}`;
  const mac = crypto.createHmac('sha256', key()).update(`${mediaId}.${payload}`).digest('base64url').slice(0, 32);
  return `${Buffer.from(payload).toString('base64url')}.${mac}`;
}

/** Returns the userId the token was issued to, or null. */
function verify(mediaId, token) {
  if (typeof token !== 'string' || token.length > 200) return null;
  const [p, mac] = token.split('.');
  if (!p || !mac) return null;
  let payload;
  try { payload = Buffer.from(p, 'base64url').toString('utf8'); } catch { return null; }
  const [userId, exp] = payload.split('.');
  if (!userId || !exp || Number(exp) < Date.now() / 1000) return null;
  const expected = crypto.createHmac('sha256', key()).update(`${mediaId}.${payload}`).digest('base64url').slice(0, 32);
  if (expected.length !== mac.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(mac))) return null;
  return userId;
}

/** URL for a media id as seen by viewer (unsigned for guests — only public media will load). */
const urlFor = (mediaId, viewerId) => (viewerId ? `/api/media/${mediaId}?t=${sign(mediaId, viewerId)}` : `/api/media/${mediaId}`);

module.exports = { sign, verify, urlFor, TTL_SECONDS };
