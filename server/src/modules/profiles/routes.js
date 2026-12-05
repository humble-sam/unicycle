/**
 * Profiles (round 2). Public profile pages, user search, follow/unfollow and follower lists are removed — there is
 * no way to look someone up. Everything here is about the signed-in user's own account.
 *   /api/users/*                              404 (public profiles + follow removed; FEATURE_FOLLOW=false)
 *   GET   /api/me/settings                    default identity mode, DM privacy, language, college (+ cooldown)
 *   PATCH /api/me/settings                    {defaultIdentityMode, dmPrivacy, locale, fullName}
 *   GET   /api/me/posts | /api/me/comments    my own activity, including anonymous items (with a mode label)
 *   GET   /api/me/saved                       my saved posts
 *   GET   /api/me/communities                 communities I have joined (+ their chat id)
 *   GET   /api/me/blocks                      people I blocked, by the label I saw (alias or name)
 *   POST  /api/me/blocks                      {context:{type: post|comment|message, id}} block the author
 *   DELETE /api/me/blocks/:token              unblock
 */
const express = require('express');
const { body, param } = require('express-validator');
const db = require('../../config/database');
const access = require('../communities/access');
const identity = require('../identity');
const colleges = require('../colleges/service');
const { POST_SELECT, POST_JOINS, hydrate } = require('../posts/service');
const { cleanText } = require('../moderation/filter');
const { truncate } = require('../core/text');
const { requireUser } = require('../core/auth');
const { asyncHandler, validate, badRequest, notFound, pageParams } = require('../core/http');

const users = express.Router();
const me = express.Router();
me.use(requireUser);

// Public profiles, user search and following are gone. Every /api/users route is a plain 404.
users.use((req, res) => res.status(404).json({ error: 'Not found', code: 'not_found' }));

// ---- Settings ------------------------------------------------------------------------------------

me.get('/settings', asyncHandler(async (req, res) => {
  const [[p]] = await db.query(
    `SELECT p.full_name, p.default_identity_mode, p.dm_privacy, p.locale, u.college_changed_at, u.created_at,
            u.phone, u.college_other_name, u.city_other_name, u.anon_alias,
            co.id AS college_id, co.name AS college_name, ci.id AS city_id, ci.name AS city_name
     FROM profiles p JOIN users u ON u.id = p.user_id
     LEFT JOIN colleges co ON co.id = u.college_id LEFT JOIN cities ci ON ci.id = u.city_id
     WHERE p.user_id = ?`,
    [req.user.id]
  );
  const cooldown = await colleges.cooldownDays();
  const next = p.college_changed_at ? new Date(new Date(p.college_changed_at).getTime() + cooldown * 86400000) : null;
  res.json({
    settings: {
      fullName: p.full_name,
      defaultIdentityMode: p.default_identity_mode || 'anonymous',
      dmPrivacy: p.dm_privacy === 'nobody' ? 'nobody' : 'everyone',
      locale: p.locale || 'en',
      college: p.college_id ? { id: p.college_id, name: p.college_name } : p.college_other_name ? { id: null, name: p.college_other_name, isOther: true } : null,
      city: p.city_id ? { id: p.city_id, name: p.city_name } : p.city_other_name ? { id: null, name: p.city_other_name } : null,
      phoneMasked: require('../core/phone').maskPhone(p.phone), // never the full number
      anonAlias: p.anon_alias || null,
      collegeChangeCooldownDays: cooldown,
      nextCollegeChangeAt: next && next > new Date() ? next.toISOString() : null,
      joinedAt: p.created_at,
    },
  });
}));

me.patch('/settings', [
  body('defaultIdentityMode').optional().isIn(identity.MODES),
  body('dmPrivacy').optional().isIn(['everyone', 'nobody']),
  body('locale').optional().isIn(['en', 'hinglish']),
  body('fullName').optional().isString().trim().isLength({ min: 2, max: 60 }).withMessage('Name must be 2–60 characters'),
  validate,
], asyncHandler(async (req, res) => {
  const sets = [];
  const params = [];
  if (req.body.defaultIdentityMode !== undefined) { sets.push('default_identity_mode = ?'); params.push(req.body.defaultIdentityMode); }
  if (req.body.dmPrivacy !== undefined) { sets.push('dm_privacy = ?'); params.push(req.body.dmPrivacy); }
  if (req.body.locale !== undefined) { sets.push('locale = ?'); params.push(req.body.locale); }
  if (req.body.fullName !== undefined) { sets.push('full_name = ?'); params.push(cleanText(req.body.fullName, 60)); }
  if (!sets.length) throw badRequest('Nothing to update');
  await db.query(`UPDATE profiles SET ${sets.join(', ')} WHERE user_id = ?`, [...params, req.user.id]);
  res.json({ ok: true });
}));

// ---- My activity (private to me) -----------------------------------------------------------------

me.get('/posts', asyncHandler(async (req, res) => {
  const { limit, offset } = pageParams(req.query);
  const [rows] = await db.query(
    `SELECT ${POST_SELECT} FROM posts p ${POST_JOINS}
     WHERE p.author_id = ? AND p.status IN ('published','pending') AND ${access.visibleCommunitySql('c')}
     ORDER BY p.created_at DESC LIMIT ? OFFSET ?`,
    [req.user.id, ...access.visibleCommunityParams(req.user), limit + 1, offset]
  );
  const hasMore = rows.length > limit;
  const posts = await hydrate(rows.slice(0, limit), req.user);
  res.json({ posts: posts.map((p) => ({ ...p, mode: p.isAnonymous ? 'anonymous' : 'real' })), hasMore, nextOffset: hasMore ? offset + limit : null });
}));

me.get('/comments', asyncHandler(async (req, res) => {
  const { limit, offset } = pageParams(req.query);
  const [rows] = await db.query(
    `SELECT cm.id, cm.body, cm.score, cm.created_at, cm.is_anonymous, cm.alias, cm.post_id, po.title AS post_title,
            c.slug AS community_slug, c.name AS community_name
     FROM comments cm JOIN posts po ON po.id = cm.post_id JOIN communities c ON c.id = po.community_id
     WHERE cm.author_id = ? AND cm.status = 'published' AND po.status = 'published' AND ${access.visibleCommunitySql('c')}
     ORDER BY cm.created_at DESC LIMIT ? OFFSET ?`,
    [req.user.id, ...access.visibleCommunityParams(req.user), limit + 1, offset]
  );
  const hasMore = rows.length > limit;
  res.json({
    comments: rows.slice(0, limit).map((r) => ({
      id: r.id, body: r.body, score: r.score, createdAt: r.created_at,
      mode: r.is_anonymous ? 'anonymous' : 'real', alias: r.is_anonymous ? r.alias : null,
      post: { id: r.post_id, title: r.post_title }, community: { slug: r.community_slug, name: r.community_name },
    })),
    hasMore, nextOffset: hasMore ? offset + limit : null,
  });
}));

me.get('/saved', asyncHandler(async (req, res) => {
  const { limit, offset } = pageParams(req.query);
  const [rows] = await db.query(
    `SELECT ${POST_SELECT} FROM saved_posts s JOIN posts p ON p.id = s.post_id ${POST_JOINS}
     WHERE s.user_id = ? AND p.status = 'published' AND ${access.visibleCommunitySql('c')}
     ORDER BY s.created_at DESC LIMIT ? OFFSET ?`,
    [req.user.id, ...access.visibleCommunityParams(req.user), limit + 1, offset]
  );
  const hasMore = rows.length > limit;
  res.json({ posts: await hydrate(rows.slice(0, limit), req.user), hasMore, nextOffset: hasMore ? offset + limit : null });
}));

me.get('/communities', asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    `SELECT c.id, c.slug, c.name, c.icon, c.accent, c.member_count, c.scope_type, m.role,
       (SELECT ch.id FROM channels ch WHERE ch.community_id = c.id AND ch.deleted_at IS NULL AND ch.archived_at IS NULL ORDER BY ch.position LIMIT 1) AS chat_id
     FROM community_members m JOIN communities c ON c.id = m.community_id
     WHERE m.user_id = ? AND m.status = 'active' AND ${access.visibleCommunitySql('c')}
     ORDER BY c.is_section DESC, c.section_order, c.name`,
    [req.user.id, ...access.visibleCommunityParams(req.user)]
  );
  res.json({
    communities: rows.map((c) => ({
      id: c.id, slug: c.slug, name: c.name, icon: c.icon, accent: c.accent, memberCount: c.member_count,
      scopeType: c.scope_type, role: c.role, chatId: c.chat_id,
    })),
  });
}));

// ---- Blocking (works from anonymous contexts without exposing the account) -----------------------

const blockToken = (blockerId, blockedId) => identity.opaque('block', blockerId, blockedId);

me.get('/blocks', asyncHandler(async (req, res) => {
  const [rows] = await db.query('SELECT blocked_id, label, created_at FROM blocks WHERE blocker_id = ? ORDER BY created_at DESC', [req.user.id]);
  res.json({ blocks: rows.map((r) => ({ token: blockToken(req.user.id, r.blocked_id), label: r.label || 'Blocked person', createdAt: r.created_at })) });
}));

me.post('/blocks', [body('context.type').isIn(['post', 'comment', 'message']), body('context.id').isString().isLength({ min: 1, max: 36 }), validate], asyncHandler(async (req, res) => {
  const { type, id } = req.body.context;
  let authorId = null;
  let label = null;
  if (type === 'post' || type === 'comment') {
    const { loadPostForViewer } = require('../posts/routes');
    let postId = id;
    let row;
    if (type === 'comment') {
      const [[c]] = await db.query('SELECT post_id, author_id, is_anonymous, alias FROM comments WHERE id = ?', [id]);
      if (!c) throw notFound('Not found');
      postId = c.post_id;
      row = c;
    }
    const { row: post } = await loadPostForViewer(postId, req.user);
    row = row || post;
    authorId = row.author_id;
    if (row.is_anonymous) label = row.alias;
    else {
      const [[p]] = await db.query('SELECT full_name FROM profiles WHERE user_id = ?', [authorId]);
      label = p && p.full_name;
    }
  } else {
    const { authorizeMessage } = require('../chat/channels');
    const msgs = require('../chat/messages');
    const { row } = await authorizeMessage(id, req.user);
    authorId = row.author_id;
    const [m] = await msgs.serialize([row], req.user.id);
    label = m.author.name;
  }
  if (!authorId || authorId === req.user.id) throw badRequest('You cannot block yourself');
  await db.query('INSERT INTO blocks (blocker_id, blocked_id, label) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE label = VALUES(label)',
    [req.user.id, authorId, truncate(label || 'Blocked person', 80)]);
  res.json({ ok: true, token: blockToken(req.user.id, authorId) });
}));

me.delete('/blocks/:token', [param('token').isString().isLength({ min: 8, max: 32 }), validate], asyncHandler(async (req, res) => {
  const [rows] = await db.query('SELECT blocked_id FROM blocks WHERE blocker_id = ?', [req.user.id]);
  const match = rows.find((r) => blockToken(req.user.id, r.blocked_id) === req.params.token);
  if (!match) throw notFound('Not found');
  await db.query('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?', [req.user.id, match.blocked_id]);
  res.json({ ok: true });
}));

module.exports = { users, me };
