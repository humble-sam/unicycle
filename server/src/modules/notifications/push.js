/**
 * Web Push adapter (VAPID). Disabled unless VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT are set.
 * Generate keys with: npx web-push generate-vapid-keys
 */
const db = require('../../config/database');

let webpush = null;
let configured = false;

function init() {
  if (webpush !== null) return;
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) {
    webpush = false;
    return;
  }
  try {
    webpush = require('web-push');
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    configured = true;
  } catch (err) {
    console.error('[push] init failed:', err.message);
    webpush = false;
  }
}

const isConfigured = () => { init(); return configured; };
const publicKey = () => (isConfigured() ? process.env.VAPID_PUBLIC_KEY : null);

async function sendToUser(userId, payload) {
  if (!isConfigured()) return 0;
  const [subs] = await db.query('SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?', [userId]);
  let sent = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload),
        { TTL: 3600 }
      );
      sent++;
    } catch (err) {
      // 404/410: subscription is gone; remove it.
      if (err.statusCode === 404 || err.statusCode === 410) {
        await db.query('DELETE FROM push_subscriptions WHERE id = ?', [s.id]);
      }
    }
  }
  return sent;
}

module.exports = { isConfigured, publicKey, sendToUser };
