/**
 * 006: Idempotent initialization of the 12 launch communities, their channels, flairs and rules, badges,
 * username backfill, and auto-joining every existing user to Unicycle General.
 *
 * Re-running is safe: rows are matched on natural keys (slug, (community, slug)) and existing rows —
 * including anything an admin edited — are never overwritten.
 */
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const { COMMUNITIES, BADGES, flairsFor } = require(path.join(__dirname, '..', '..', 'src', 'modules', 'communities', 'definitions'));
const { baseUsername } = require(path.join(__dirname, '..', '..', 'src', 'modules', 'profiles', 'username'));

async function up(conn) {
  await conn.beginTransaction();
  try {
    for (const c of COMMUNITIES) {
      await conn.query(
        `INSERT IGNORE INTO communities
          (id, slug, name, tagline, description, type, visibility, is_restricted, allow_anonymous,
           is_section, section_order, is_featured, template, accent, icon, institution, city)
         VALUES (?, ?, ?, ?, ?, ?, 'public', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [uuidv4(), c.slug, c.name, c.tagline || null, c.description || null, c.type,
          c.restricted ? 1 : 0, c.allowAnonymous ? 1 : 0, c.isSection ? 1 : 0, c.sectionOrder || 0,
          c.featured ? 1 : 0, c.template, c.accent, c.icon, c.institution || null, c.city || null]
      );
      const [[row]] = await conn.query('SELECT id FROM communities WHERE slug = ?', [c.slug]);
      const communityId = row.id;

      for (const [i, chn] of c.channels.entries()) {
        await conn.query(
          `INSERT IGNORE INTO channels (id, community_id, slug, name, topic, type, min_role, position)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [uuidv4(), communityId, chn.slug, chn.name, chn.topic || null, chn.type, chn.minRole, i]
        );
      }

      for (const [i, f] of flairsFor(c).entries()) {
        await conn.query(
          `INSERT IGNORE INTO community_flairs (id, community_id, slug, name, color, position, mod_only)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [uuidv4(), communityId, f.slug, f.name, f.color, i, f.modOnly ? 1 : 0]
        );
      }

      const [[{ n }]] = await conn.query('SELECT COUNT(*) AS n FROM community_rules WHERE community_id = ?', [communityId]);
      if (n === 0) {
        for (const [i, r] of c.rules.entries()) {
          await conn.query(
            'INSERT INTO community_rules (id, community_id, position, title, body) VALUES (?, ?, ?, ?, ?)',
            [uuidv4(), communityId, i, r.title, r.body]
          );
        }
      }
    }

    for (const b of BADGES) {
      await conn.query(
        'INSERT IGNORE INTO badges (id, slug, name, description, icon) VALUES (?, ?, ?, ?, ?)',
        [uuidv4(), b.slug, b.name, b.description, b.icon]
      );
    }

    // Usernames for existing profiles (users can change them later).
    const [missing] = await conn.query('SELECT id, user_id, full_name FROM profiles WHERE username IS NULL');
    for (const p of missing) {
      const base = baseUsername(p.full_name, p.user_id);
      for (let attempt = 0; attempt < 50; attempt++) {
        const candidate = attempt === 0 ? base : `${base.slice(0, 26)}${Math.floor(1000 + Math.random() * 9000)}`;
        const [[taken]] = await conn.query('SELECT COUNT(*) AS n FROM profiles WHERE username = ?', [candidate]);
        if (taken.n === 0) {
          await conn.query('UPDATE profiles SET username = ? WHERE id = ? AND username IS NULL', [candidate, p.id]);
          break;
        }
      }
    }

    // Every registered user is a member of the auto-join communities.
    const autoJoin = COMMUNITIES.filter((c) => c.autoJoin).map((c) => c.slug);
    for (const slug of autoJoin) {
      await conn.query(
        `INSERT IGNORE INTO community_members (community_id, user_id, role, status)
         SELECT c.id, u.id, 'member', 'active' FROM users u JOIN communities c ON c.slug = ?`,
        [slug]
      );
    }

    // Existing users get the early-member badge.
    await conn.query(
      `INSERT IGNORE INTO user_badges (user_id, badge_id)
       SELECT u.id, b.id FROM users u JOIN badges b ON b.slug = 'early-member'`
    );

    await conn.query(
      `UPDATE communities c SET member_count =
         (SELECT COUNT(*) FROM community_members m WHERE m.community_id = c.id AND m.status = 'active')`
    );

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  }
}

module.exports = { up };
