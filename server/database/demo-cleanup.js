/**
 * Demo-data cleanup (revision round 2, section 13).
 *
 * Demo rows are identified only by the seed script's own markers (database/seed-demo.js): accounts whose email ends in
 * "@demo.unicycle.test". Everything they own is demo content. Nothing else is touched, except that real users' rows
 * which hang off demo content would be lost by the cascade — those are listed separately ("collateral") so the owner
 * can decide before anything is deleted. Real DM conversations created by a demo account are preserved by moving
 * `conversations.created_by` to the real participant first.
 *
 *   node database/demo-cleanup.js [--report=demo-report.json]                 dry run (default): counts + samples
 *   node database/demo-cleanup.js --apply --expect-users=8 [--report=...]      delete in one transaction
 *
 * --apply refuses to run unless the number of demo accounts equals --expect-users (the number approved from the dry
 * run). It prints row counts of every table before and after and rolls back if any table outside the expected set
 * changed. DB credentials come from the server's own .env / .env.production (never from the command line).
 */
const fs = require('fs');
const path = require('path');

const envFile = process.env.NODE_ENV === 'production' ? '.env.production' : '.env';
require('dotenv').config({ path: path.join(__dirname, '..', process.env.ENV_FILE || envFile) });
const mysql = require('mysql2/promise');

const DOMAIN = 'demo.unicycle.test';
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v === undefined ? true : v]; }));
const reportPath = path.resolve(args.report || 'demo-cleanup-report.json');

const snippet = (s, n = 60) => (s ? String(s).replace(/\s+/g, ' ').slice(0, n) : s);

// Tables added by later migrations may not exist yet (e.g. a dry run before the round-2 cutover): count them as 0.
const missing = (err) => err && err.code === 'ER_NO_SUCH_TABLE';
async function count(conn, sql, params) {
  try {
    const [[r]] = await conn.query(`SELECT COUNT(*) AS n FROM ${sql}`, params);
    return Number(r.n);
  } catch (err) {
    if (missing(err)) return 0;
    throw err;
  }
}
async function rows(conn, sql, params) {
  try {
    return (await conn.query(sql, params))[0];
  } catch (err) {
    if (missing(err)) return [];
    throw err;
  }
}

async function identify(conn) {
  const [users] = await conn.query(
    `SELECT u.id, p.full_name, u.created_at FROM users u LEFT JOIN profiles p ON p.user_id = u.id WHERE u.email LIKE ? ORDER BY u.created_at`,
    [`%@${DOMAIN}`]
  );
  const ids = users.map((u) => u.id);
  const none = ['__none__'];
  const U = ids.length ? ids : none;
  const demoPosts = await rows(conn, 'SELECT id, title FROM posts WHERE author_id IN (?)', [U]);
  const P = demoPosts.length ? demoPosts.map((p) => p.id) : none;
  const demoProducts = await rows(conn, 'SELECT id, title FROM products WHERE user_id IN (?)', [U]);
  const PR = demoProducts.length ? demoProducts.map((p) => p.id) : none;
  const demoComments = await rows(conn, 'SELECT id, body FROM comments WHERE author_id IN (?)', [U]);
  const C = demoComments.length ? demoComments.map((c) => c.id) : none;
  const demoMessages = await rows(conn, 'SELECT id, body FROM messages WHERE author_id IN (?)', [U]);
  const M = demoMessages.length ? demoMessages.map((m) => m.id) : none;
  const demoEvents = await rows(conn, 'SELECT id, title FROM events WHERE created_by IN (?)', [U]);
  const E = demoEvents.length ? demoEvents.map((e) => e.id) : none;
  const demoTasks = await rows(conn, 'SELECT id, title FROM tasks WHERE poster_id IN (?)', [U]);

  const demo = {
    users: users.map((u) => ({ id: u.id, name: u.full_name, createdAt: u.created_at })),
    posts: demoPosts.length, products: demoProducts.length, comments: demoComments.length, messages: demoMessages.length,
    events: demoEvents.length, tasks: demoTasks.length,
    communityMemberships: await count(conn, 'community_members WHERE user_id IN (?)', [U]),
    votes: await count(conn, 'post_votes WHERE user_id IN (?)', [U]) + await count(conn, 'comment_votes WHERE user_id IN (?)', [U]),
    conversationsOnlyDemo: await count(conn, `conversations c WHERE NOT EXISTS (SELECT 1 FROM conversation_members m WHERE m.conversation_id = c.id AND m.user_id NOT IN (?))`, [U]),
    samples: {
      posts: demoPosts.slice(0, 5).map((p) => snippet(p.title)),
      products: demoProducts.slice(0, 5).map((p) => snippet(p.title)),
      comments: demoComments.slice(0, 3).map((c) => snippet(c.body)),
      messages: demoMessages.slice(0, 3).map((m) => snippet(m.body)),
      events: demoEvents.slice(0, 3).map((e) => snippet(e.title)),
    },
  };

  // Real users' rows that the cascade would remove (or that depend on demo content).
  const collateral = {
    realCommentsOnDemoPosts: await count(conn, 'comments WHERE post_id IN (?) AND author_id NOT IN (?)', [P, U]),
    realRepliesUnderDemoComments: await count(conn, 'comments WHERE parent_id IN (?) AND author_id NOT IN (?)', [C, U]),
    realVotesOnDemoContent: await count(conn, 'post_votes WHERE post_id IN (?) AND user_id NOT IN (?)', [P, U])
      + await count(conn, 'comment_votes WHERE comment_id IN (?) AND user_id NOT IN (?)', [C, U]),
    realSavesOfDemoPosts: await count(conn, 'saved_posts WHERE post_id IN (?) AND user_id NOT IN (?)', [P, U]),
    realPollVotesOnDemoPosts: await count(conn, 'poll_votes WHERE post_id IN (?) AND user_id NOT IN (?)', [P, U]),
    realWishlistOfDemoListings: await count(conn, 'wishlist WHERE product_id IN (?) AND user_id NOT IN (?)', [PR, U]),
    realReportsOfDemoListings: await count(conn, 'product_reports WHERE product_id IN (?) AND reporter_id NOT IN (?)', [PR, U]),
    realReactionsOnDemoMessages: await count(conn, 'message_reactions WHERE message_id IN (?) AND user_id NOT IN (?)', [M, U]),
    realRsvpsOnDemoEvents: await count(conn, 'event_rsvps WHERE event_id IN (?) AND user_id NOT IN (?)', [E, U]),
    realMessagesInDemoCreatedConversations_preserved: await count(conn, `messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.created_by IN (?) AND m.author_id NOT IN (?)`, [U, U]),
    realPostsLinkingDemoListings_linkCleared: await count(conn, 'posts WHERE product_id IN (?) AND author_id NOT IN (?)', [PR, U]),
  };
  return { ids, demo, collateral };
}

async function tableCounts(conn) {
  const [tables] = await conn.query(`SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' ORDER BY t`);
  const out = {};
  for (const { t } of tables) out[t] = await count(conn, `\`${t}\``);
  return out;
}

// Tables whose row counts may change when demo accounts are removed (everything else must be unchanged).
const EXPECTED_CHANGES = new Set([
  'users', 'profiles', 'posts', 'comments', 'post_votes', 'comment_votes', 'poll_options', 'poll_votes', 'saved_posts', 'products', 'wishlist',
  'product_reports', 'messages', 'message_reactions', 'conversations', 'conversation_members', 'community_members', 'channel_reads', 'events',
  'event_rsvps', 'notifications', 'notification_preferences', 'follows', 'blocks', 'media', 'identity_aliases', 'tasks', 'reports',
  'user_badges', 'verification_requests', 'push_subscriptions', 'refresh_tokens', 'voice_participants', 'ambassador_applications',
  'campus_ambassadors', 'email_verification_tokens', 'password_reset_tokens', 'analytics_events', 'realtime_events',
]);

async function main() {
  const conn = await mysql.createConnection({
    // DB_SOCKET: use the local Unix socket (loopback TCP is blocked in Hostinger SSH sessions).
    ...(process.env.DB_SOCKET ? { socketPath: process.env.DB_SOCKET } : {}),
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT) || 3306, user: process.env.DB_USER,
    password: process.env.DB_PASSWORD, database: process.env.DB_NAME,
  });
  try {
    const found = await identify(conn);
    const report = { database: process.env.DB_NAME, generatedAt: new Date().toISOString(), mode: args.apply ? 'apply' : 'dry-run', marker: `email ends with @${DOMAIN}`, ...found };
    delete report.ids;
    console.log(`Demo accounts: ${found.ids.length}`);
    console.log('Demo content:', JSON.stringify({ ...found.demo, users: found.demo.users.length, samples: undefined }));
    console.log('Collateral (real users\' rows linked to demo content):', JSON.stringify(found.collateral));

    if (!args.apply) {
      fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
      console.log(`Dry run only. Report written to ${reportPath}`);
      return;
    }
    if (String(found.ids.length) !== String(args['expect-users'])) {
      throw new Error(`Refusing: found ${found.ids.length} demo accounts but --expect-users=${args['expect-users']}`);
    }
    if (!found.ids.length) { console.log('Nothing to delete.'); return; }

    const before = await tableCounts(conn);
    await conn.beginTransaction();
    // Preserve real DM conversations created by demo accounts: hand them to a real participant.
    await conn.query(
      `UPDATE conversations c SET c.created_by = (
         SELECT m.user_id FROM conversation_members m WHERE m.conversation_id = c.id AND m.user_id NOT IN (?) ORDER BY m.user_id LIMIT 1)
       WHERE c.created_by IN (?) AND EXISTS (SELECT 1 FROM conversation_members m2 WHERE m2.conversation_id = c.id AND m2.user_id NOT IN (?))`,
      [found.ids, found.ids, found.ids]
    );
    await conn.query('UPDATE posts SET product_id = NULL WHERE product_id IN (SELECT id FROM products WHERE user_id IN (?))', [found.ids]);
    await conn.query('DELETE FROM users WHERE id IN (?)', [found.ids]); // cascades to everything they own
    // Recount denormalised counters touched by the cascade.
    await conn.query(`UPDATE communities c SET
        member_count = (SELECT COUNT(*) FROM community_members m WHERE m.community_id = c.id AND m.status = 'active'),
        post_count = (SELECT COUNT(*) FROM posts p WHERE p.community_id = c.id AND p.status = 'published')`);
    await conn.query(`UPDATE posts p SET
        comment_count = (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id AND c.status = 'published'),
        upvotes = (SELECT COUNT(*) FROM post_votes v WHERE v.post_id = p.id AND v.value = 1),
        downvotes = (SELECT COUNT(*) FROM post_votes v WHERE v.post_id = p.id AND v.value = -1)`);
    await conn.query('UPDATE posts SET score = upvotes - downvotes');
    await conn.query('UPDATE poll_options o SET vote_count = (SELECT COUNT(*) FROM poll_votes v WHERE v.option_id = o.id)');
    await conn.query(`UPDATE events e SET going_count = (SELECT COUNT(*) FROM event_rsvps r WHERE r.event_id = e.id AND r.status = 'going'),
        interested_count = (SELECT COUNT(*) FROM event_rsvps r WHERE r.event_id = e.id AND r.status = 'interested')`);
    const after = await tableCounts(conn);
    const unexpected = Object.keys(before).filter((t) => before[t] !== after[t] && !EXPECTED_CHANGES.has(t));
    if (unexpected.length) {
      await conn.rollback();
      throw new Error(`Rolled back: unexpected tables changed: ${unexpected.join(', ')}`);
    }
    const [[left]] = await conn.query('SELECT COUNT(*) AS n FROM users WHERE email LIKE ?', [`%@${DOMAIN}`]);
    if (Number(left.n) !== 0) { await conn.rollback(); throw new Error('Rolled back: demo accounts still present'); }
    await conn.commit();
    report.before = before;
    report.after = after;
    report.changed = Object.fromEntries(Object.keys(before).filter((t) => before[t] !== after[t]).map((t) => [t, { before: before[t], after: after[t] }]));
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    console.log('Deleted. Changed tables:');
    for (const [t, v] of Object.entries(report.changed)) console.log(`  ${t}: ${v.before} -> ${v.after}`);
    console.log(`Report written to ${reportPath}`);
  } finally {
    await conn.end();
  }
}

main().catch((err) => { console.error(err.message); process.exit(1); });
