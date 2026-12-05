// Badge awards: deterministic, rule-based (see docs/KARMA.md). Awarding is idempotent.
const db = require('../../config/database');

async function awardBadge(userId, slug) {
  await db.query(
    'INSERT IGNORE INTO user_badges (user_id, badge_id) SELECT ?, id FROM badges WHERE slug = ?',
    [userId, slug]
  );
}

async function checkKarmaBadges(userId) {
  const [[p]] = await db.query('SELECT post_karma, comment_karma FROM profiles WHERE user_id = ?', [userId]);
  if (!p) return;
  if (p.comment_karma >= 50) await awardBadge(userId, 'helpful');
  if (p.post_karma + p.comment_karma >= 250) await awardBadge(userId, 'top-contributor');
}

async function checkSellerBadge(userId) {
  const [[{ n }]] = await db.query('SELECT COUNT(*) AS n FROM products WHERE user_id = ?', [userId]);
  if (n >= 5) await awardBadge(userId, 'trusted-seller');
}

module.exports = { awardBadge, checkKarmaBadges, checkSellerBadge };
