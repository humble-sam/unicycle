/**
 * Phone numbers (round 3, change 5). Indian mobiles only, stored as E.164 (+91XXXXXXXXXX) in users.phone.
 *
 * Private by design: the full number is never sent to any client — not to other users, not in session payloads, not
 * in public APIs or realtime events. The owner sees a masked form; admins see it masked by default and can reveal it
 * through an audited action (routes/admin/users.js). Collected but not verified (no OTP yet — see the
 * `phone_otp_enabled` setting, a hook for later).
 */
const db = require('../../config/database');

/** '+91 98765 43210', '098765-43210', '9876543210', '919876543210' → '+919876543210'; anything else → null. */
function normalizePhone(input) {
  if (input === undefined || input === null) return null;
  let d = String(input).trim();
  if (!/^[+\d\s().-]{10,20}$/.test(d)) return null;
  d = d.replace(/[\s().-]/g, '');
  if (d.startsWith('+91')) d = d.slice(3);
  else if (d.startsWith('+')) return null; // other country codes are not supported
  else if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (!/^[6-9]\d{9}$/.test(d)) return null;
  return `+91${d}`;
}

/** '+919876543210' → '+91 98••• ••210' (enough to recognise your own number, not enough to use it). */
function maskPhone(e164) {
  if (!e164) return null;
  const d = String(e164).replace(/^\+91/, '');
  if (d.length !== 10) return '••••••••••';
  return `+91 ${d.slice(0, 2)}••• ••${d.slice(7)}`;
}

const PHONE_ERROR = 'Enter a valid Indian mobile number (10 digits starting with 6–9)';

/** Is this number already used by another (non-deleted) account? Application-level uniqueness for new numbers. */
async function phoneTaken(e164, exceptUserId = null, conn = db) {
  const [rows] = await conn.query(
    'SELECT id FROM users WHERE phone = ? AND deleted_at IS NULL AND id <> ? LIMIT 1',
    [e164, exceptUserId || '']
  );
  return rows.length > 0;
}

module.exports = { normalizePhone, maskPhone, phoneTaken, PHONE_ERROR };
