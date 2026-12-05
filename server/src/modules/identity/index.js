/**
 * Identity & anonymity (round 3: one permanent anonymous name per person).
 *
 * Modes: 'anonymous' (default) shows only the user's alias like "Zippy_Camel_7790";
 *        'real' shows only the display name (never the @username, email, avatar URL or user id).
 *
 * Every user has exactly ONE alias (users.anon_alias): created on first use, unique across all users, and immutable.
 * It is the same in every community, group chat, DM, task and freelancer profile. There is no way to change it
 * (the round-2 "Get a new alias" endpoint returns 410). Old content was rewritten to this alias by migration 013;
 * the old per-context rows in identity_aliases are kept (additive policy) but no longer used.
 * Aliases are HMAC-derived from a server secret (ALIAS_SECRET) and cannot be reversed without it.
 *
 * Payloads never carry user ids. Each author gets an opaque per-context *handle* (also HMAC) that differs between
 * anonymous and real mode, so a user's named posts cannot be linked to their anonymous ones by handle.
 */
const db = require('../../config/database');

const { ADJECTIVES, ANIMALS, hmac, makeAlias } = require('./alias');

/**
 * Opaque, per-context, per-mode handle. Never reveals or links to the user id across contexts or modes.
 * In anonymous mode it is salted with the alias, so a new alias also yields a new, unlinkable handle.
 */
function handleFor(contextType, contextId, userId, mode, alias = '') {
  return hmac(`handle|${contextType}|${contextId}|${userId}|${mode}|${mode === 'anonymous' ? alias : ''}`).toString('base64url').slice(0, 16);
}

/** Generic opaque token (e.g. typing indicators). Not linkable to user ids or handles without the secret. */
const opaque = (...parts) => hmac(`opaque|${parts.join('|')}`).toString('base64url').slice(0, 16);

/**
 * The user's one permanent alias (created on first use; unique across users; never changes once set).
 * Concurrency-safe: the UPDATE only fills a NULL, and a duplicate alias (another user) retries with the next attempt.
 */
async function userAlias(userId, conn = db) {
  const [[u]] = await conn.query('SELECT anon_alias FROM users WHERE id = ?', [userId]);
  if (!u) throw new Error('user not found');
  if (u.anon_alias) return u.anon_alias;
  for (let attempt = 0; attempt < 50; attempt++) {
    const alias = makeAlias(userId, attempt);
    try {
      await conn.query('UPDATE users SET anon_alias = ? WHERE id = ? AND anon_alias IS NULL', [alias, userId]);
    } catch (err) {
      if (err.code !== 'ER_DUP_ENTRY') throw err;
      continue;
    }
    const [[again]] = await conn.query('SELECT anon_alias FROM users WHERE id = ?', [userId]);
    if (again && again.anon_alias) return again.anon_alias; // ours, or one set concurrently by the same user
  }
  throw new Error('could not allocate a unique alias');
}

/** Compatibility wrapper for round-2 callers: the alias no longer depends on the context. */
async function getAlias(contextType, contextId, userId, conn = db) {
  return { alias: await userAlias(userId, conn), generation: 0 };
}

const MODES = ['anonymous', 'real'];
const normalizeMode = (m, fallback = 'anonymous') => (MODES.includes(m) ? m : fallback);

/**
 * Public author object for community content. `row` needs author_id, is_anonymous, alias and the author's display
 * name as `author_name` (and optionally `author_deleted`). Never includes user id, username, email or avatar URL.
 */
function publicAuthor(row, { contextType, contextId, viewerId }) {
  const deleted = Boolean(row.author_deleted) || row.alias === 'Deleted user';
  const anonymous = Boolean(row.is_anonymous);
  const mode = anonymous ? 'anonymous' : 'real';
  return {
    handle: deleted ? 'deleted' : handleFor(contextType, contextId, row.author_id, mode, row.alias || ''),
    name: deleted ? 'Deleted user' : anonymous ? (row.alias || 'Anonymous') : (row.author_name || 'Student'),
    isAnonymous: anonymous,
    isMine: Boolean(viewerId && row.author_id === viewerId && !deleted),
  };
}

/** The composer state for a user in a context: their alias, display name and default mode. */
async function composerIdentity(contextType, contextId, userId) {
  const [alias, [[p]]] = await Promise.all([
    userAlias(userId),
    db.query('SELECT full_name, default_identity_mode FROM profiles WHERE user_id = ?', [userId]),
  ]);
  return { alias, displayName: (p && p.full_name) || 'Student', defaultMode: (p && p.default_identity_mode) || 'anonymous' };
}

module.exports = { makeAlias, handleFor, opaque, userAlias, getAlias, publicAuthor, composerIdentity, normalizeMode, MODES, ADJECTIVES, ANIMALS };
