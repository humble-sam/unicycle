/**
 * 012: Revision round 3 data (idempotent).
 *  - Coding Community:
 *      * On existing production DB where `buy-sell` is live: rename `buy-sell` -> `coding-community`
 *        ("Coding Community"), preserving its members and chat channel, and add slug redirects for
 *        `buy-sell`, `community-chat`, and `campus-lounge`.
 *      * Otherwise (if `coding-community` does not exist yet, e.g. `community-chat` was archived): create a
 *        fresh live `coding-community` with its `#general` channel, flairs and rules, and add redirects for
 *        `community-chat` and `campus-lounge`.
 *      * Archived `community-chat` stays archived with its content untouched.
 *  - Open joining: clear `is_restricted` on all communities (no verification required to join).
 *  - Ensure every live user is in `unicycle-general` and recompute community member counts.
 */
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { COMMUNITIES, flairsFor } = require(path.join(__dirname, '..', '..', 'src', 'modules', 'communities', 'definitions'));

async function ensureSingleGeneralChannel(conn, communityId, chDef) {
  const [[gen]] = await conn.query(
    `SELECT id FROM channels WHERE community_id = ? AND slug = 'general' AND deleted_at IS NULL LIMIT 1`,
    [communityId]
  );
  if (gen) {
    await conn.query(`UPDATE channels SET archived_at = NULL, topic = COALESCE(?, topic) WHERE id = ?`, [chDef.topic || null, gen.id]);
  } else {
    await conn.query(
      `INSERT INTO channels (id, community_id, slug, name, topic, type, min_role, position)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
      [uuidv4(), communityId, chDef.slug, chDef.name, chDef.topic || null, chDef.type || 'text', chDef.minRole || 'member']
    );
  }
  await conn.query(
    `UPDATE channels SET archived_at = COALESCE(archived_at, NOW()) WHERE community_id = ? AND slug <> 'general' AND archived_at IS NULL`,
    [communityId]
  );
}

async function seedFlairsAndRules(conn, communityId, def, { replaceRules = false } = {}) {
  for (const [i, f] of flairsFor(def).entries()) {
    await conn.query(
      `INSERT IGNORE INTO community_flairs (id, community_id, slug, name, color, position, mod_only)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [uuidv4(), communityId, f.slug, f.name, f.color, i, f.modOnly ? 1 : 0]
    );
  }
  if (replaceRules) {
    await conn.query('DELETE FROM community_rules WHERE community_id = ?', [communityId]);
  }
  const [[{ n }]] = await conn.query('SELECT COUNT(*) AS n FROM community_rules WHERE community_id = ?', [communityId]);
  if (Number(n) === 0) {
    for (const [i, r] of def.rules.entries()) {
      await conn.query(
        'INSERT INTO community_rules (id, community_id, position, title, body) VALUES (?, ?, ?, ?, ?)',
        [uuidv4(), communityId, i, r.title, r.body]
      );
    }
  }
}

async function up(conn) {
  const def = COMMUNITIES.find((c) => c.slug === 'coding-community');
  await conn.beginTransaction();
  try {
    let [[coding]] = await conn.query(
      `SELECT id FROM communities WHERE slug = 'coding-community' AND deleted_at IS NULL LIMIT 1`
    );
    const [[buySell]] = await conn.query(
      `SELECT id FROM communities WHERE slug = 'buy-sell' AND deleted_at IS NULL AND archived_at IS NULL LIMIT 1`
    );

    if (!coding && buySell) {
      // Production DB: rename Buy & Sell -> Coding Community in place so existing members stay joined.
      await conn.query(
        `UPDATE communities
         SET slug = 'coding-community', name = ?, tagline = ?, description = ?, type = ?, template = ?,
             accent = ?, icon = ?, is_section = 1, section_order = ?, is_featured = 1, allow_anonymous = 1,
             is_restricted = 0, scope_type = 'global', city_id = NULL, college_id = NULL
         WHERE id = ?`,
        [
          def.name, def.tagline, def.description, def.type, def.template,
          def.accent, def.icon, def.sectionOrder || 2, buySell.id,
        ]
      );
      coding = { id: buySell.id };
      await ensureSingleGeneralChannel(conn, coding.id, def.channels[0]);
      await seedFlairsAndRules(conn, coding.id, def, { replaceRules: true });
      for (const oldSlug of ['buy-sell', 'community-chat', 'campus-lounge']) {
        await conn.query(
          `INSERT INTO community_slug_redirects (old_slug, community_id) VALUES (?, ?)
           ON DUPLICATE KEY UPDATE community_id = VALUES(community_id)`,
          [oldSlug, coding.id]
        );
      }
    } else if (!coding) {
      // Fresh Coding Community (e.g. archived Community Chat stays archived with its content untouched).
      const id = uuidv4();
      await conn.query(
        `INSERT INTO communities
          (id, slug, name, tagline, description, type, visibility, is_restricted, allow_anonymous,
           is_section, section_order, is_featured, template, accent, icon, scope_type, city_id, college_id)
         VALUES (?, 'coding-community', ?, ?, ?, ?, 'public', 0, 1, 1, ?, 1, ?, ?, ?, 'global', NULL, NULL)`,
        [id, def.name, def.tagline, def.description, def.type, def.sectionOrder || 2, def.template, def.accent, def.icon]
      );
      coding = { id };
      await ensureSingleGeneralChannel(conn, id, def.channels[0]);
      await seedFlairsAndRules(conn, id, def);
      for (const oldSlug of ['community-chat', 'campus-lounge']) {
        await conn.query(
          `INSERT INTO community_slug_redirects (old_slug, community_id) VALUES (?, ?)
           ON DUPLICATE KEY UPDATE community_id = VALUES(community_id)`,
          [oldSlug, id]
        );
      }
    } else {
      await ensureSingleGeneralChannel(conn, coding.id, def.channels[0]);
      for (const oldSlug of ['community-chat', 'campus-lounge']) {
        await conn.query('INSERT IGNORE INTO community_slug_redirects (old_slug, community_id) VALUES (?, ?)', [oldSlug, coding.id]);
      }
    }

    // Open joining: no community requires verification or is restricted.
    await conn.query('UPDATE communities SET is_restricted = 0 WHERE is_restricted <> 0');

    // Ensure every live user is a member of Unicycle General.
    await conn.query(
      `INSERT IGNORE INTO community_members (community_id, user_id, role, status)
       SELECT c.id, u.id, 'member', 'active'
       FROM users u JOIN communities c ON c.slug = 'unicycle-general'
       WHERE u.deleted_at IS NULL AND c.deleted_at IS NULL`
    );

    // Recompute member counts.
    await conn.query(
      `UPDATE communities c SET member_count =
         (SELECT COUNT(*) FROM community_members m WHERE m.community_id = c.id AND m.status = 'active')`
    );

    await conn.query(
      `INSERT IGNORE INTO system_settings (id, setting_key, setting_value, setting_type, description, category)
       VALUES (?, 'phone_otp_enabled', 'false', 'boolean', 'Require OTP verification for mobile numbers', 'features')`,
      [uuidv4()]
    );

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  }
}

module.exports = { up };
