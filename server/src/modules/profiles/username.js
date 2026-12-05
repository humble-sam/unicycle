// Username rules shared by signup, profile editing and the backfill migration.

const USERNAME_RE = /^[a-z0-9_]{3,30}$/;

const RESERVED = new Set([
  'admin', 'administrator', 'mod', 'moderator', 'unicycle', 'support', 'help', 'api', 'system',
  'root', 'staff', 'official', 'anonymous', 'deleted', 'me', 'settings', 'null', 'undefined',
]);

function isValidUsername(name) {
  return typeof name === 'string' && USERNAME_RE.test(name) && !RESERVED.has(name);
}

// Deterministic first candidate from a display name; falls back to part of the user id.
function baseUsername(fullName, userId) {
  let base = String(fullName || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  if (base.length < 3) base = `student_${String(userId).replace(/-/g, '').slice(0, 6)}`;
  if (RESERVED.has(base)) base = `${base}_${String(userId).replace(/-/g, '').slice(0, 4)}`;
  return base;
}

module.exports = { USERNAME_RE, RESERVED, isValidUsername, baseUsername };
