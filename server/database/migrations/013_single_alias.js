/**
 * 013: Single permanent anonymous identity per user (idempotent).
 *  - Assigns every non-deleted user without `users.anon_alias` a unique, immutable HMAC alias.
 *  - Rewrites existing anonymous posts, comments, messages, DM member aliases, and tasks to that user's
 *    single alias so a user has one consistent anonymous identity across the entire platform.
 */
const path = require('path');
const { makeAlias } = require(path.join(__dirname, '..', '..', 'src', 'modules', 'identity', 'alias'));

async function up(conn) {
  await conn.beginTransaction();
  try {
    const [existingRows] = await conn.query('SELECT anon_alias FROM users WHERE anon_alias IS NOT NULL');
    const used = new Set(existingRows.map((r) => r.anon_alias));

    const [users] = await conn.query('SELECT id FROM users WHERE anon_alias IS NULL AND deleted_at IS NULL');
    for (const u of users) {
      let assigned = null;
      for (let attempt = 0; attempt < 50; attempt++) {
        const candidate = makeAlias(u.id, attempt);
        if (!used.has(candidate)) {
          used.add(candidate);
          assigned = candidate;
          break;
        }
      }
      if (!assigned) throw new Error(`Could not allocate unique alias for user ${u.id}`);
      await conn.query('UPDATE users SET anon_alias = ? WHERE id = ? AND anon_alias IS NULL', [assigned, u.id]);
    }

    // Rewrite historical anonymous content for active accounts to their single permanent alias.
    await conn.query(
      `UPDATE posts p JOIN users u ON u.id = p.author_id
       SET p.alias = u.anon_alias
       WHERE p.is_anonymous = 1 AND u.deleted_at IS NULL AND u.anon_alias IS NOT NULL
         AND (p.alias IS NULL OR p.alias <> 'Deleted user')`
    );
    await conn.query(
      `UPDATE comments c JOIN users u ON u.id = c.author_id
       SET c.alias = u.anon_alias
       WHERE c.is_anonymous = 1 AND u.deleted_at IS NULL AND u.anon_alias IS NOT NULL
         AND (c.alias IS NULL OR c.alias <> 'Deleted user')`
    );
    await conn.query(
      `UPDATE messages m JOIN users u ON u.id = m.author_id
       SET m.alias = u.anon_alias
       WHERE m.is_anonymous = 1 AND m.deleted_at IS NULL AND u.deleted_at IS NULL AND u.anon_alias IS NOT NULL`
    );
    await conn.query(
      `UPDATE conversation_members cm JOIN users u ON u.id = cm.user_id
       SET cm.alias = u.anon_alias
       WHERE cm.identity_mode = 'anonymous' AND u.deleted_at IS NULL AND u.anon_alias IS NOT NULL`
    );
    await conn.query(
      `UPDATE tasks t JOIN users u ON u.id = t.poster_id
       SET t.poster_alias = u.anon_alias
       WHERE t.poster_mode = 'anonymous' AND u.deleted_at IS NULL AND u.anon_alias IS NOT NULL`
    );
    await conn.query(
      `UPDATE tasks t JOIN users u ON u.id = t.acceptor_id
       SET t.acceptor_alias = u.anon_alias
       WHERE t.acceptor_mode = 'anonymous' AND u.deleted_at IS NULL AND u.anon_alias IS NOT NULL`
    );

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  }
}

module.exports = { up };
