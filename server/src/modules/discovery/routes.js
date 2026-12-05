/**
 * Search, guest landing data, public stats and announcements (round 2).
 * Removed: user search, leaderboard and /explore (redirected to Home → Everything in the UI).
 * Every result is restricted to communities the viewer is eligible for and may read, and authors are shown only
 * through identity.publicAuthor (alias or display name, never ids/usernames).
 *   GET /api/search?q=&type=all|posts|comments|communities
 *   GET /api/landing                    guest landing: global communities, trending posts, Coding Community chat preview
 *   GET /api/stats/public               real counts only
 *   GET /api/announcements              active site-wide announcements
 */
const express = require('express');
const { query } = require('express-validator');
const db = require('../../config/database');
const access = require('../communities/access');
const identity = require('../identity');
const msgs = require('../chat/messages');
const { POST_SELECT, POST_JOINS, hydrate, blockedUserIds } = require('../posts/service');
const { truncate } = require('../core/text');
const { optionalUser } = require('../core/auth');
const { searchLimiter } = require('../core/limits');
const { asyncHandler, validate } = require('../core/http');

const router = express.Router();

// Turn free text into a safe BOOLEAN MODE query: words as required prefix terms.
function booleanQuery(q) {
  const words = String(q).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length >= 3).slice(0, 8); // InnoDB ignores tokens < 3 chars
  return words.map((w) => `+${w}*`).join(' ');
}

router.get('/search', optionalUser, searchLimiter, [
  query('q').isString().trim().isLength({ min: 2, max: 100 }).withMessage('Type at least 2 characters'),
  query('type').optional().isIn(['all', 'posts', 'comments', 'communities']),
  validate,
], asyncHandler(async (req, res) => {
  const type = req.query.type || 'all';
  const q = req.query.q;
  const bq = booleanQuery(q);
  const like = `%${q.replace(/[%_]/g, '')}%`;
  const vis = access.visibleCommunitySql('c');
  const visParams = access.visibleCommunityParams(req.user);
  const blocked = [...(await blockedUserIds(req.user && req.user.id))];
  const viewerId = req.user ? req.user.id : null;
  const out = {};

  if (type === 'all' || type === 'posts') {
    const [rows] = bq ? await db.query(
      `SELECT ${POST_SELECT}, MATCH(p.title, p.body) AGAINST (? IN BOOLEAN MODE) AS relevance
       FROM posts p ${POST_JOINS}
       WHERE MATCH(p.title, p.body) AGAINST (? IN BOOLEAN MODE) AND p.status = 'published' AND ${vis}
         ${blocked.length ? 'AND p.author_id NOT IN (?)' : ''}
       ORDER BY relevance DESC, p.score DESC LIMIT 20`,
      [bq, bq, ...visParams, ...(blocked.length ? [blocked] : [])]
    ) : await db.query(
      `SELECT ${POST_SELECT} FROM posts p ${POST_JOINS}
       WHERE p.title LIKE ? AND p.status = 'published' AND ${vis} ${blocked.length ? 'AND p.author_id NOT IN (?)' : ''}
       ORDER BY p.score DESC LIMIT 20`,
      [like, ...visParams, ...(blocked.length ? [blocked] : [])]
    );
    out.posts = await hydrate(rows, req.user);
  }
  if (type === 'all' || type === 'comments') {
    const [rows] = bq ? await db.query(
      `SELECT cm.id, cm.body, cm.score, cm.created_at, cm.post_id, cm.author_id, cm.is_anonymous, cm.alias, po.title AS post_title,
              po.community_id, c.slug AS community_slug, c.name AS community_name, pr.full_name AS author_name,
              (u.deleted_at IS NOT NULL) AS author_deleted
       FROM comments cm JOIN posts po ON po.id = cm.post_id JOIN communities c ON c.id = po.community_id
       JOIN profiles pr ON pr.user_id = cm.author_id JOIN users u ON u.id = cm.author_id
       WHERE MATCH(cm.body) AGAINST (? IN BOOLEAN MODE) AND cm.status = 'published' AND po.status = 'published' AND ${vis}
         ${blocked.length ? 'AND cm.author_id NOT IN (?)' : ''}
       ORDER BY cm.score DESC LIMIT 20`,
      [bq, ...visParams, ...(blocked.length ? [blocked] : [])]
    ) : [[]];
    out.comments = rows.map((r) => ({
      id: r.id, body: truncate(r.body, 300), score: r.score, createdAt: r.created_at, postId: r.post_id, postTitle: r.post_title,
      community: { slug: r.community_slug, name: r.community_name },
      author: identity.publicAuthor(r, { contextType: 'community', contextId: r.community_id, viewerId }),
    }));
  }
  if (type === 'all' || type === 'communities') {
    const [rows] = await db.query(
      `SELECT c.id, c.slug, c.name, c.tagline, c.type, c.icon, c.accent, c.member_count, c.is_restricted FROM communities c
       WHERE ${vis} AND c.slug <> 'freelancing' AND (c.name LIKE ? OR c.tagline LIKE ? OR c.description LIKE ?)
       ORDER BY c.member_count DESC LIMIT 10`,
      [...visParams, like, like, like]
    );
    out.communities = rows.map((r) => ({ id: r.id, slug: r.slug, name: r.name, tagline: r.tagline, type: r.type, icon: r.icon, accent: r.accent, memberCount: r.member_count, isRestricted: Boolean(r.is_restricted) }));
  }
  res.json(out);
}));

// Guest landing: real data only. Guests are eligible for global communities only (no city/college content).
let landingCache = { at: 0, data: null };
router.get('/landing', optionalUser, asyncHandler(async (req, res) => {
  if (!req.user && Date.now() - landingCache.at < 60000 && landingCache.data) return res.json(landingCache.data);
  const vis = access.visibleCommunitySql('c');
  const visParams = access.visibleCommunityParams(null);
  const [communities] = await db.query(
    `SELECT c.id, c.slug, c.name, c.tagline, c.icon, c.accent, c.member_count FROM communities c
     WHERE ${vis} AND c.slug <> 'freelancing' ORDER BY c.is_section DESC, c.section_order, c.member_count DESC LIMIT 10`,
    visParams
  );
  const [postRows] = await db.query(
    `SELECT ${POST_SELECT} FROM posts p ${POST_JOINS}
     WHERE p.status = 'published' AND ${vis} ORDER BY p.hot_rank DESC LIMIT 6`,
    visParams
  );
  let chat = null;
  const [[cc]] = await db.query(
    `SELECT c.id, c.slug, c.name, ch.id AS channel_id FROM communities c
     JOIN channels ch ON ch.community_id = c.id AND ch.deleted_at IS NULL AND ch.archived_at IS NULL
     WHERE c.slug = 'coding-community' AND c.deleted_at IS NULL AND c.archived_at IS NULL ORDER BY ch.position LIMIT 1`
  );
  if (cc) {
    const { messages } = await msgs.listMessages({ channelId: cc.channel_id }, { limit: 6 }, null);
    chat = { community: { slug: cc.slug, name: cc.name }, messages: messages.filter((m) => !m.deleted) };
  }
  const data = {
    communities: communities.map((c) => ({ id: c.id, slug: c.slug, name: c.name, tagline: c.tagline, icon: c.icon, accent: c.accent, memberCount: c.member_count })),
    trendingPosts: await hydrate(postRows, null),
    chat,
  };
  if (!req.user) landingCache = { at: Date.now(), data };
  res.json(data);
}));

// Public stats strip — real counts only, from public data.
let statsCache = { at: 0, data: null };
router.get('/stats/public', asyncHandler(async (req, res) => {
  if (Date.now() - statsCache.at < 60000 && statsCache.data) return res.json(statsCache.data);
  const [[row]] = await db.query(
    `SELECT
       (SELECT COUNT(*) FROM users WHERE is_suspended = 0 AND deleted_at IS NULL) AS members,
       (SELECT COUNT(*) FROM posts WHERE status = 'published' AND created_at >= CURDATE()) AS posts_today,
       (SELECT COUNT(*) FROM communities WHERE deleted_at IS NULL AND archived_at IS NULL AND visibility = 'public') AS communities`
  );
  const data = { members: Number(row.members), postsToday: Number(row.posts_today), communities: Number(row.communities), generatedAt: new Date().toISOString() };
  statsCache = { at: Date.now(), data };
  res.json(data);
}));

router.get('/announcements', asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    `SELECT id, title, body, level, link, created_at FROM site_announcements
     WHERE is_active = 1 AND (starts_at IS NULL OR starts_at <= NOW()) AND (ends_at IS NULL OR ends_at > NOW())
     ORDER BY created_at DESC LIMIT 3`
  );
  res.json({ announcements: rows });
}));

module.exports = { router, booleanQuery };
