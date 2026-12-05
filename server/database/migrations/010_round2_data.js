/**
 * 010: Revision round 2 data (idempotent).
 *  - cities + colleges (needs_review) + task categories/rules + feature settings
 *  - community scopes (global / city / college), "Campus Lounge" → "Community Chat" with slug redirect,
 *    Freelancing feed archived (it becomes the task marketplace), anonymity available everywhere
 *  - one group chat per community: the `general` channel stays, every other channel is archived (not deleted)
 *  - existing users: college mapped only from exact legacy strings; mapped users are onboarded and auto-joined;
 *    everyone else must pick a college on next login (no guessing)
 *  - marketplace listings backfilled with the seller's college/city; existing group DMs become read-only
 */
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { CITIES, COLLEGES, TASK_CATEGORIES, TASK_RULES } = require(path.join(__dirname, '..', '..', 'src', 'modules', 'colleges', 'seed-data'));

const GLOBAL = ['unicycle-general', 'mba-zone', 'skill-zone', 'community-chat', 'buy-sell'];

async function up(conn) {
  await conn.beginTransaction();
  try {
    // Cities & colleges
    for (const c of CITIES) {
      await conn.query('INSERT IGNORE INTO cities (id, name, slug) VALUES (?, ?, ?)', [uuidv4(), c.name, c.slug]);
    }
    const [cityRows] = await conn.query('SELECT id, slug FROM cities');
    const cityId = Object.fromEntries(cityRows.map((r) => [r.slug, r.id]));
    for (const c of COLLEGES) {
      await conn.query('INSERT IGNORE INTO colleges (id, city_id, name, slug, needs_review) VALUES (?, ?, ?, ?, 1)', [uuidv4(), cityId[c.city], c.name, c.slug]);
    }
    const [collegeRows] = await conn.query('SELECT id, slug, city_id FROM colleges');
    const college = Object.fromEntries(collegeRows.map((r) => [r.slug, r]));

    for (const [i, t] of TASK_CATEGORIES.entries()) {
      await conn.query('INSERT IGNORE INTO task_categories (id, slug, name, position) VALUES (?, ?, ?, ?)', [uuidv4(), t.slug, t.name, i]);
    }
    const [[{ n: ruleCount }]] = await conn.query('SELECT COUNT(*) AS n FROM task_rules');
    if (!ruleCount) for (const [i, text] of TASK_RULES.entries()) await conn.query('INSERT INTO task_rules (id, text, position) VALUES (?, ?, ?)', [uuidv4(), text, i]);

    // Feature settings (existing system_settings table)
    for (const [key, value, type, desc] of [
      ['feature_follow', 'false', 'boolean', 'Following between users (removed in round 2)'],
      ['feature_karma', 'false', 'boolean', 'Karma, leaderboards and badges in the UI'],
      ['college_change_cooldown_days', '30', 'number', 'Days a user must wait between college changes'],
      ['dm_new_conversations_per_day', '20', 'number', 'New DM conversations a user may start per day'],
      ['legal_placeholders_pending', 'true', 'boolean', 'Privacy Policy / Disclaimer still contain placeholders'],
    ]) {
      await conn.query(
        `INSERT IGNORE INTO system_settings (id, setting_key, setting_value, setting_type, description, category) VALUES (?, ?, ?, ?, ?, 'features')`,
        [uuidv4(), key, value, type, desc]
      );
    }

    // Community Chat rename (+ redirect from the old slug)
    const [[lounge]] = await conn.query(`SELECT id FROM communities WHERE slug = 'campus-lounge'`);
    if (lounge) {
      await conn.query(`UPDATE communities SET slug = 'community-chat', name = 'Community Chat', tagline = 'Open campus talk — events, questions, feedback and everything in between.' WHERE id = ?`, [lounge.id]);
      await conn.query('INSERT IGNORE INTO community_slug_redirects (old_slug, community_id) VALUES (?, ?)', ['campus-lounge', lounge.id]);
    }

    // Scopes
    await conn.query(`UPDATE communities SET scope_type = 'global', city_id = NULL, college_id = NULL WHERE slug IN (?)`, [GLOBAL]);
    for (const c of CITIES) {
      await conn.query(`UPDATE communities SET scope_type = 'city', city_id = ?, college_id = NULL WHERE slug = ?`, [cityId[c.slug], c.community]);
    }
    for (const c of COLLEGES.filter((x) => x.community)) {
      await conn.query(`UPDATE communities SET scope_type = 'college', city_id = ?, college_id = ?, is_restricted = 0 WHERE slug = ?`, [college[c.slug].city_id, college[c.slug].id, c.community]);
    }
    // Freelancing is now a task marketplace: archive its feed (posts hidden, not deleted)
    await conn.query(`UPDATE communities SET archived_at = COALESCE(archived_at, NOW()), is_featured = 0 WHERE slug = 'freelancing'`);
    // Anonymous mode is available everywhere
    await conn.query('UPDATE communities SET allow_anonymous = 1');

    // One group chat per community: keep `general`, archive the rest
    await conn.query(`UPDATE channels SET archived_at = COALESCE(archived_at, NOW()) WHERE slug <> 'general' AND archived_at IS NULL`);

    // Existing users: map college from exact legacy strings only
    const legacy = new Map();
    for (const c of COLLEGES) for (const s of (c.legacy || [])) legacy.set(s.trim().toLowerCase(), college[c.slug]);
    const [users] = await conn.query(
      `SELECT u.id, p.college FROM users u JOIN profiles p ON p.user_id = u.id WHERE u.college_id IS NULL AND u.deleted_at IS NULL`
    );
    for (const u of users) {
      const match = u.college && legacy.get(String(u.college).trim().toLowerCase());
      if (!match) continue;
      await conn.query(
        'UPDATE users SET college_id = ?, city_id = ?, onboarding_completed_at = COALESCE(onboarding_completed_at, NOW()) WHERE id = ?',
        [match.id, match.city_id, u.id]
      );
    }

    // Auto-join city + college communities for onboarded users (General membership already exists)
    await conn.query(
      `INSERT IGNORE INTO community_members (community_id, user_id, role, status)
       SELECT c.id, u.id, 'member', 'active' FROM users u JOIN communities c
         ON (c.scope_type = 'city' AND c.city_id = u.city_id) OR (c.scope_type = 'college' AND c.college_id = u.college_id)
       WHERE u.onboarding_completed_at IS NOT NULL AND u.deleted_at IS NULL AND c.deleted_at IS NULL`
    );
    // Remove memberships that the new eligibility rules no longer allow
    await conn.query(
      `DELETE m FROM community_members m JOIN communities c ON c.id = m.community_id
       LEFT JOIN users u ON u.id = m.user_id
       WHERE m.status <> 'banned' AND (
         (c.scope_type = 'city' AND (u.city_id IS NULL OR u.city_id <> c.city_id)) OR
         (c.scope_type = 'college' AND (u.college_id IS NULL OR u.college_id <> c.college_id)))`
    );
    await conn.query(`UPDATE communities c SET member_count = (SELECT COUNT(*) FROM community_members m WHERE m.community_id = c.id AND m.status = 'active')`);

    // Marketplace: listings take the seller's college/city (sellers without a valid college stay NULL → hidden)
    await conn.query(
      `UPDATE products p JOIN users u ON u.id = p.user_id SET p.college_id = u.college_id, p.city_id = u.city_id
       WHERE p.college_id IS NULL AND u.college_id IS NOT NULL`
    );

    // Group DMs are no longer offered: existing ones become read-only (no data deleted)
    await conn.query('UPDATE conversations SET read_only = 1 WHERE is_group = 1');
    // Existing 1:1 conversations: participants appear by their real name (that is how they were created)
    await conn.query(`UPDATE conversation_members SET identity_mode = 'real', request_status = 'accepted' WHERE identity_mode IS NULL`);

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  }
}

module.exports = { up };
