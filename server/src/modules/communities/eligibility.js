/**
 * Community availability and auto-join (round 3: open joining).
 *
 * Round 2 limited every user to global communities plus their own city and college ("eligibility"). Round 3 removes
 * that restriction from every layer: any signed-in user may see and join any non-private community, with no
 * email-domain check, no approval and no verified badge. The only things that hide a community now are:
 *   - it is archived or deleted (e.g. the Buy & Sell community), or
 *   - it is private (invite-only; handled by access.computeAccess).
 *
 * Auto-join (new onboarding and college changes only — existing memberships are never removed):
 *   Unicycle General (cannot be left) + the user's own college community, if one exists. Never the city community.
 */
const db = require('../../config/database');

/** A community that exists and is not archived. (Name kept for callers; nobody is "ineligible" any more.) */
function isEligible(community) {
  return Boolean(community && !community.deleted_at && !community.archived_at);
}

/** SQL fragment: community alias `c` is live (not deleted, not archived). Takes no parameters. */
function eligibleSql(alias = 'c') {
  return `(${alias}.deleted_at IS NULL AND ${alias}.archived_at IS NULL)`;
}

/**
 * Communities a user joins automatically on onboarding / college change: Unicycle General + their college community.
 * Runs inside the caller's transaction. Target community rows are locked FOR UPDATE in id order before inserting
 * memberships; otherwise the membership FK check takes a shared lock on the community row and the counter update then
 * needs an exclusive one — two concurrent signups deadlock (seen in round-2 tests).
 */
async function autoJoin(conn, userId) {
  const [[u]] = await conn.query('SELECT college_id FROM users WHERE id = ?', [userId]);
  const [targets] = await conn.query(
    `SELECT c.id FROM communities c
     WHERE c.deleted_at IS NULL AND c.archived_at IS NULL AND (
       c.slug = 'unicycle-general'
       OR (c.scope_type = 'college' AND c.college_id = ?))
     ORDER BY c.id FOR UPDATE`,
    [(u && u.college_id) || '']
  );
  for (const t of targets) {
    const [r] = await conn.query(
      `INSERT IGNORE INTO community_members (community_id, user_id, role, status) VALUES (?, ?, 'member', 'active')`,
      [t.id, userId]
    );
    if (r.affectedRows) await conn.query('UPDATE communities SET member_count = member_count + 1 WHERE id = ?', [t.id]);
  }
}

async function refreshCounts(conn = db) {
  await conn.query(
    `UPDATE communities c SET member_count = (SELECT COUNT(*) FROM community_members m WHERE m.community_id = c.id AND m.status = 'active')`
  );
}

module.exports = { isEligible, eligibleSql, autoJoin, refreshCounts };
