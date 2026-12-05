#!/usr/bin/env node
/**
 * Demo data for presentations — clearly labelled and fully removable.
 *
 *   DEMO_MODE=true node database/seed-demo.js           create (idempotent: skips if demo users exist)
 *   DEMO_MODE=true node database/seed-demo.js --remove  delete every demo account and everything they created
 *
 * Never runs unless DEMO_MODE=true. All accounts use @demo.unicycle.test emails and say "Demo account" in their
 * bio; demo marketplace listings say "(demo listing)" in their description. Removing the accounts cascades to all
 * of their posts, comments, votes, messages, listings and memberships.
 */
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const envFile = process.env.NODE_ENV === 'production' ? '.env.production' : '.env';
require('dotenv').config({ path: path.join(__dirname, '..', process.env.ENV_FILE || envFile) });
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const { v4: uuid } = require('uuid');
const { hotScore } = require('../src/modules/posts/ranking');

const DOMAIN = 'demo.unicycle.test';

const USERS = [
  { key: 'riya', name: 'Riya Sharma', college: 'IIIT Bhopal', city: 'Bhopal', bio: 'UI/UX designer · 3rd year CSE' },
  { key: 'arjun', name: 'Arjun Verma', college: 'IIIT Bhopal', city: 'Bhopal', bio: 'Full-stack dev, React + Node' },
  { key: 'sana', name: 'Sana Khan', college: 'Lucknow University', city: 'Lucknow', bio: 'BCom · runs the campus photography club' },
  { key: 'kabir', name: 'Kabir Singh', college: 'Lucknow University', city: 'Lucknow', bio: 'Selling my hostel stuff before graduating' },
  { key: 'meera', name: 'Meera Iyer', college: 'Gorakhpur University', city: 'Gorakhpur', bio: 'MBA aspirant · CAT 2026' },
  { key: 'dev', name: 'Dev Patel', college: 'IIIT Bhopal', city: 'Bhopal', bio: 'Video editor · reels, YouTube, events' },
  { key: 'ananya', name: 'Ananya Gupta', college: 'Gorakhpur University', city: 'Gorakhpur', bio: 'Maths tutor · notes nerd' },
  { key: 'rohan', name: 'Rohan Mehta', college: 'Lucknow University', city: 'Lucknow', bio: 'Moderator · Campus Lounge' },
];

const minutesAgo = (m) => new Date(Date.now() - m * 60000);

async function connect() {
  return mysql.createConnection({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT) || 3306, user: process.env.DB_USER,
    password: process.env.DB_PASSWORD, database: process.env.DB_NAME, multipleStatements: true,
  });
}

async function remove(conn) {
  const [users] = await conn.query('SELECT id FROM users WHERE email LIKE ?', [`%@${DOMAIN}`]);
  if (!users.length) return console.log('No demo data found.');
  const ids = users.map((u) => u.id);
  await conn.query('DELETE FROM users WHERE id IN (?)', [ids]); // cascades to everything they own
  await conn.query(`UPDATE communities c SET
      member_count = (SELECT COUNT(*) FROM community_members m WHERE m.community_id = c.id AND m.status = 'active'),
      post_count = (SELECT COUNT(*) FROM posts p WHERE p.community_id = c.id AND p.status = 'published')`);
  console.log(`Removed ${ids.length} demo accounts and all of their content.`);
}

async function seed(conn) {
  const [[existing]] = await conn.query('SELECT COUNT(*) AS n FROM users WHERE email LIKE ?', [`%@${DOMAIN}`]);
  if (existing.n > 0) return console.log('Demo data already present — nothing to do (use --remove first to reseed).');

  const password = process.env.DEMO_PASSWORD || crypto.randomBytes(6).toString('base64url');
  const hash = await bcrypt.hash(password, 10);
  const [comms] = await conn.query('SELECT id, slug FROM communities');
  const C = Object.fromEntries(comms.map((c) => [c.slug, c.id]));
  const [flairs] = await conn.query('SELECT id, community_id, slug FROM community_flairs');
  const flair = (slug, f) => (flairs.find((x) => x.community_id === C[slug] && x.slug === f) || {}).id || null;
  const [channels] = await conn.query('SELECT id, community_id, slug FROM channels');
  const channel = (slug, ch) => channels.find((x) => x.community_id === C[slug] && x.slug === ch).id;

  await conn.beginTransaction();
  const U = {};
  for (const u of USERS) {
    const id = uuid();
    U[u.key] = id;
    await conn.query('INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)', [id, `${u.key}@${DOMAIN}`, hash, minutesAgo(60 * 24 * 20)]);
    await conn.query(
      `INSERT INTO profiles (id, user_id, full_name, username, college, city, bio, is_verified_student, verified_college, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [uuid(), id, u.name, `${u.key}_demo`, u.college, u.city, `${u.bio} · Demo account`, u.key === 'kabir' ? 0 : 1, u.key === 'kabir' ? null : u.college]
    );
  }
  const join = async (slug, key, role = 'member', verified = 0) => conn.query(
    `INSERT IGNORE INTO community_members (community_id, user_id, role, status, is_verified, joined_at) VALUES (?, ?, ?, 'active', ?, ?)`,
    [C[slug], U[key], role, verified, minutesAgo(60 * 24 * 10)]
  );
  for (const u of USERS) {
    for (const s of ['unicycle-general', 'freelancing', 'buy-sell', 'campus-lounge']) await join(s, u.key);
    await join(`${u.city.toLowerCase()}-city`, u.key);
  }
  await conn.query(`UPDATE community_members SET role = 'moderator' WHERE user_id = ? AND community_id IN (?)`, [U.rohan, [C['campus-lounge'], C['buy-sell']]]);
  await conn.query(`UPDATE community_members SET role = 'moderator' WHERE user_id = ? AND community_id = ?`, [U.riya, C.freelancing]);
  for (const k of ['riya', 'arjun', 'dev']) await join('iiit-bhopal', k, 'member', 1);
  for (const k of ['sana', 'rohan']) await join('lucknow-university', k, 'member', 1);
  for (const k of ['meera', 'ananya']) await join('gorakhpur-university', k, 'member', 1);
  await join('mba-zone', 'meera'); await join('skill-zone', 'arjun'); await join('skill-zone', 'ananya');

  // Demo marketplace listings (for the Buy & Sell section)
  const listings = [];
  for (const [key, title, price, category, condition] of [
    ['kabir', 'Philips room heater, 2000W', 900, 'kitchen-items', 'good'],
    ['kabir', 'Study table + chair set', 1800, 'furniture', 'well-used'],
    ['arjun', 'Casio fx-991EX scientific calculator', 750, 'electronics', 'like-new'],
  ]) {
    const id = uuid();
    listings.push({ id, key });
    await conn.query(
      `INSERT INTO products (id, user_id, title, description, price, category, \`condition\`, negotiable, images, college, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, '[]', ?, ?)`,
      [id, U[key], title, 'Pick up from hostel gate. (demo listing)', price, category, condition, USERS.find((u) => u.key === key).college, minutesAgo(60 * 30)]
    );
  }

  const posts = [];
  const post = async (slug, key, title, body, opts = {}) => {
    const id = uuid();
    const at = minutesAgo(opts.ago || 60);
    await conn.query(
      `INSERT INTO posts (id, community_id, author_id, is_anonymous, type, title, body, flair_id, product_id, gig_category, budget_min, budget_max, deadline, skills, is_pinned, hot_rank, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, C[slug], U[key], opts.anon ? 1 : 0, opts.type || 'text', title, body, opts.flair ? flair(slug, opts.flair) : null, opts.product || null,
        opts.gig?.category || null, opts.gig?.min ?? null, opts.gig?.max ?? null, opts.gig?.deadline || null, opts.gig?.skills ? JSON.stringify(opts.gig.skills) : null,
        opts.pinned ? 1 : 0, hotScore(0, 0, at), at]
    );
    posts.push({ id, key, anon: Boolean(opts.anon), slug });
    return id;
  };

  await post('freelancing', 'riya', 'Offering: logo + brand kit for clubs and student startups', 'I design logos, colour palettes and social templates in Figma.\n- 3 concepts, 2 revisions\n- Source files included\n\nPortfolio in my profile. DM me with your club name and deadline!', { flair: 'offering', ago: 180, gig: { category: 'Design', min: 1500, max: 4000, skills: ['figma', 'branding', 'illustrator'] } });
  await post('freelancing', 'arjun', 'Hiring: React dev to finish our fest website (2 weeks)', 'We have designs ready. Need someone comfortable with React + Tailwind for landing, schedule and registration pages. Paid per milestone, agreed in DMs.', { flair: 'hiring', ago: 95, gig: { category: 'Development', min: 5000, max: 8000, deadline: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10), skills: ['react', 'tailwind'] } });
  await post('freelancing', 'dev', 'Portfolio: 60-second fest aftermovie I cut last weekend', 'Shot on a phone, edited in DaVinci Resolve. Happy to do reels for your club events — feedback welcome!', { flair: 'portfolio', ago: 400 });
  await post('freelancing', 'ananya', 'How do you price tutoring for first-years?', 'I tutor Maths-I. Per hour, per chapter, or per month? What has worked for you?', { flair: 'question', ago: 30 });

  await post('buy-sell', 'kabir', 'Graduating — room heater going cheap', 'Works perfectly, used one winter. Pickup from Lucknow hostel gate.', { flair: 'for-sale', type: 'listing', product: listings[0].id, ago: 120 });
  await post('buy-sell', 'arjun', 'Casio fx-991EX, like new', 'Bought last sem, barely used. Can meet at the library.', { flair: 'for-sale', type: 'listing', product: listings[2].id, ago: 70 });
  await post('buy-sell', 'sana', 'Wanted: second-hand DSLR under ₹15k', 'Looking for a Canon/Nikon entry-level body for the photography club. Lens optional.', { flair: 'wanted', ago: 220 });
  await post('buy-sell', 'meera', 'Free: RS Aggarwal + Arun Sharma quant books', 'Done with CAT prep books — free to anyone preparing. Gorakhpur pickup.', { flair: 'free', ago: 50 });

  await post('campus-lounge', 'rohan', 'Welcome to Campus Lounge — read the rules 👋', 'Be kind, keep it campus, and use flairs. Anonymous posting is on here — moderators can still see who posted if rules are broken.', { flair: 'announcement', pinned: true, ago: 60 * 24 * 3 });
  await post('campus-lounge', 'sana', 'Fest season: which college has the best cultural fest in UP?', 'Making a list for our club trip. Drop your favourites!', { flair: 'discussion', ago: 160 });
  await post('campus-lounge', 'kabir', 'Confession: I still don\'t know where the admin block is', 'Third year. Too late to ask now.', { flair: 'discussion', anon: true, ago: 40 });
  await post('campus-lounge', 'meera', 'Seniors: is it worth taking a drop year for CAT?', 'Got 92 percentile this year. Thinking of preparing again while working. Thoughts?', { flair: 'question', ago: 300 });
  await post('unicycle-general', 'rohan', 'Unicycle now has communities and chat', 'Freelancing, Buy & Sell and Campus Lounge are live, plus city and university spaces. Tell us what to build next in #feedback.', { flair: 'announcement', ago: 60 * 24 });

  // Poll in the lounge
  const pollId = await post('campus-lounge', 'dev', 'Best time for the weekly open mic?', '', { flair: 'event', type: 'poll', ago: 25 });
  const opts = [];
  for (const [i, label] of ['Friday 7 pm', 'Saturday 6 pm', 'Sunday 5 pm'].entries()) { const id = uuid(); opts.push(id); await conn.query('INSERT INTO poll_options (id, post_id, position, label) VALUES (?, ?, ?, ?)', [id, pollId, i, label]); }
  for (const [k, oi] of [['riya', 0], ['arjun', 1], ['sana', 0], ['meera', 0], ['ananya', 2]]) {
    await conn.query('INSERT INTO poll_votes (post_id, user_id, option_id) VALUES (?, ?, ?)', [pollId, U[k], opts[oi]]);
  }
  await conn.query('UPDATE poll_options o SET vote_count = (SELECT COUNT(*) FROM poll_votes v WHERE v.option_id = o.id) WHERE post_id = ?', [pollId]);

  // Votes: everyone else upvotes most posts; a couple of downvotes for realism.
  for (const p of posts) {
    for (const u of USERS) {
      if (u.key === p.key) continue;
      const r = (p.id.charCodeAt(0) + u.key.charCodeAt(0)) % 10;
      if (r < 6) await conn.query('INSERT INTO post_votes (post_id, user_id, value) VALUES (?, ?, 1)', [p.id, U[u.key]]);
      else if (r === 9) await conn.query('INSERT INTO post_votes (post_id, user_id, value) VALUES (?, ?, -1)', [p.id, U[u.key]]);
    }
  }

  // Comments
  const comment = async (postIdx, key, body, parent = null) => {
    const id = uuid();
    await conn.query('INSERT INTO comments (id, post_id, parent_id, author_id, body, depth, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [id, posts[postIdx].id, parent, U[key], body, parent ? 1 : 0, minutesAgo(20)]);
    return id;
  };
  const c1 = await comment(0, 'sana', 'Love the portfolio! Photography club needs a logo — DMing you.');
  await comment(0, 'riya', 'Yay! Check your messages 🙌', c1);
  await comment(1, 'dev', 'I can do the schedule page if someone else takes registration.');
  await comment(3, 'meera', 'Per chapter worked best for me — students like knowing the total upfront.');
  await comment(6, 'kabir', 'My cousin has a Nikon D3500, I\'ll ask him.');
  await comment(9, 'arjun', 'Moodi Indigo is IIT Bombay but for UP… Lucknow\'s fests are underrated.');
  await comment(11, 'rohan', 'Talk to people who did it — DM me, happy to share my experience.');

  // Chat history
  const msg = async (slug, ch, key, body, ago) => conn.query('INSERT INTO messages (channel_id, author_id, body, created_at) VALUES (?, ?, ?, ?)', [channel(slug, ch), U[key], body, minutesAgo(ago)]);
  await msg('campus-lounge', 'general', 'rohan', 'Morning everyone ☀️ canteen has samosas today', 90);
  await msg('campus-lounge', 'general', 'sana', 'Already gone by 10 😭', 88);
  await msg('campus-lounge', 'general', 'dev', 'Open mic poll is up in the feed, vote!', 30);
  await msg('campus-lounge', 'general', 'meera', 'Voted Friday. Anyone from Gorakhpur here?', 12);
  await msg('campus-lounge', 'ask-seniors', 'ananya', 'Which electives are easiest to score in 5th sem?', 200);
  await msg('campus-lounge', 'ask-seniors', 'rohan', 'Depends on the prof more than the subject honestly', 190);
  await msg('freelancing', 'general', 'arjun', 'Anyone used Razorpay links for client payments? Or just UPI?', 75);
  await msg('freelancing', 'general', 'riya', 'UPI for small gigs, 50% upfront. Always put scope in writing in DMs.', 70);
  await msg('buy-sell', 'electronics', 'kabir', 'Anyone selling a monitor around ₹4k?', 140);
  await msg('buy-sell', 'electronics', 'arjun', 'Check the marketplace electronics filter, saw a Dell one yesterday', 135);

  // A DM
  const conv = uuid();
  await conn.query('INSERT INTO conversations (id, is_group, dm_key, created_by, last_message_at) VALUES (?, 0, ?, ?, NOW())', [conv, [U.sana, U.riya].sort().join(':'), U.sana]);
  await conn.query('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?), (?, ?)', [conv, U.sana, conv, U.riya]);
  await conn.query('INSERT INTO messages (conversation_id, author_id, body, created_at) VALUES (?, ?, ?, ?), (?, ?, ?, ?)',
    [conv, U.sana, 'Hi Riya! Photography club logo — could you do it by next Friday?', minutesAgo(18), conv, U.riya, 'Hey! Yes, send me your club colours and a few references.', minutesAgo(15)]);

  // Event
  await conn.query(
    `INSERT INTO events (id, community_id, created_by, title, description, location, starts_at, going_count) VALUES (?, ?, ?, ?, ?, ?, ?, 3)`,
    [uuid(), C['campus-lounge'], U.dev, 'Open mic night', 'Poetry, music, stand-up — sign up in #events. (demo event)', 'Auditorium, Block A', new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 19).replace('T', ' ')]
  );

  // Follows
  for (const [a, b] of [['sana', 'riya'], ['arjun', 'riya'], ['dev', 'arjun'], ['meera', 'ananya'], ['kabir', 'rohan']]) {
    await conn.query('INSERT IGNORE INTO follows (follower_id, followee_id) VALUES (?, ?)', [U[a], U[b]]);
  }

  // Recompute counters, hot ranks and karma from the source tables so everything is consistent.
  await conn.query(`UPDATE posts p SET
      upvotes = (SELECT COUNT(*) FROM post_votes v WHERE v.post_id = p.id AND v.value = 1),
      downvotes = (SELECT COUNT(*) FROM post_votes v WHERE v.post_id = p.id AND v.value = -1),
      comment_count = (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id)
    WHERE p.author_id IN (?)`, [Object.values(U)]);
  await conn.query('UPDATE posts SET score = upvotes - downvotes WHERE author_id IN (?)', [Object.values(U)]);
  const [rows] = await conn.query('SELECT id, upvotes, downvotes, created_at FROM posts WHERE author_id IN (?)', [Object.values(U)]);
  for (const r of rows) await conn.query('UPDATE posts SET hot_rank = ? WHERE id = ?', [hotScore(r.upvotes, r.downvotes, r.created_at), r.id]);
  await conn.query(`UPDATE profiles pr SET post_karma = COALESCE((SELECT SUM(score) FROM posts p WHERE p.author_id = pr.user_id AND p.is_anonymous = 0), 0) WHERE pr.user_id IN (?)`, [Object.values(U)]);
  await conn.query(`UPDATE communities c SET
      member_count = (SELECT COUNT(*) FROM community_members m WHERE m.community_id = c.id AND m.status = 'active'),
      post_count = (SELECT COUNT(*) FROM posts p WHERE p.community_id = c.id AND p.status = 'published')`);
  await conn.query(`INSERT IGNORE INTO user_badges (user_id, badge_id) SELECT u.id, b.id FROM users u JOIN badges b ON b.slug IN ('first-post') WHERE u.id IN (SELECT DISTINCT author_id FROM posts WHERE author_id IN (?))`, [Object.values(U)]);
  await conn.query(`INSERT IGNORE INTO user_badges (user_id, badge_id) SELECT p.user_id, b.id FROM profiles p JOIN badges b ON b.slug = 'verified-student' WHERE p.is_verified_student = 1 AND p.user_id IN (?)`, [Object.values(U)]);
  await conn.commit();

  console.log(`Created ${USERS.length} demo accounts (emails: <name>@${DOMAIN}).`);
  console.log(process.env.DEMO_PASSWORD ? 'Password: value of DEMO_PASSWORD.' : `Password for all demo accounts: ${password}`);
  console.log('Moderators: rohan (Campus Lounge, Buy & Sell), riya (Freelancing).');
}

(async () => {
  // Local development only: production never seeds demo data, whatever DEMO_MODE says.
  if (process.env.NODE_ENV === 'production' || fs.existsSync(path.join(__dirname, '..', '.env.production'))) {
    console.error('Refusing to run: demo data is for local development only.');
    process.exit(1);
  }
  if (process.env.DEMO_MODE !== 'true') {
    console.error('Refusing to run: set DEMO_MODE=true to create or remove demo data.');
    process.exit(1);
  }
  const conn = await connect();
  try {
    if (process.argv.includes('--remove')) await remove(conn);
    else await seed(conn);
  } catch (err) {
    await conn.rollback().catch(() => {});
    console.error('Demo seed failed:', err.message);
    process.exitCode = 1;
  } finally {
    await conn.end();
  }
})();
