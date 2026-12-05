/**
 * Community onboarding for new accounts, called from the existing marketplace signup.
 * Failures are logged but never fail signup, so the marketplace keeps working even if the community
 * migrations have not been applied yet.
 */
const db = require('../../config/database');
const { baseUsername } = require('./username');
const { COMMUNITIES } = require('../communities/definitions');

async function assignUsername(userId, fullName) {
  const base = baseUsername(fullName, userId);
  for (let attempt = 0; attempt < 20; attempt++) {
    const candidate = attempt === 0 ? base : `${base.slice(0, 25)}${Math.floor(1000 + Math.random() * 9000)}`;
    try {
      const [r] = await db.query('UPDATE profiles SET username = ? WHERE user_id = ? AND username IS NULL', [candidate, userId]);
      return r.affectedRows ? candidate : null;
    } catch (err) {
      if (err.code !== 'ER_DUP_ENTRY') throw err;
    }
  }
  return null;
}

async function onboardUser(userId, fullName) {
  try {
    const username = await assignUsername(userId, fullName);
    for (const c of COMMUNITIES.filter((x) => x.autoJoin)) {
      await db.query(
        `INSERT IGNORE INTO community_members (community_id, user_id, role, status)
         SELECT id, ?, 'member', 'active' FROM communities WHERE slug = ? AND deleted_at IS NULL`,
        [userId, c.slug]
      );
      await db.query(
        `UPDATE communities SET member_count = (SELECT COUNT(*) FROM community_members WHERE community_id = communities.id AND status = 'active') WHERE slug = ?`,
        [c.slug]
      );
    }
    return { username };
  } catch (err) {
    console.error('[onboarding] skipped:', err.message);
    return { username: null };
  }
}

/** Social fields to merge into auth responses; empty if the columns do not exist yet. */
async function socialFields(userId) {
  try {
    const [[p]] = await db.query('SELECT username, is_verified_student, locale FROM profiles WHERE user_id = ?', [userId]);
    return p ? { username: p.username, is_verified_student: Boolean(p.is_verified_student), locale: p.locale } : {};
  } catch {
    return {};
  }
}

module.exports = { onboardUser, socialFields, assignUsername };
