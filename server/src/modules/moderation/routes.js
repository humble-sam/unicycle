/**
 * Reports + community moderation tools (round 2, identity-safe).
 *   POST /api/reports/community                           {targetType: post|comment|message|listing|task|freelancer, targetId, reason, details}
 *   GET  /api/mod/:slug/queue?status=open                 reports + pending posts — authors shown as they appear publicly
 *   POST /api/mod/:slug/reports/:id                       {action: dismiss|actioned, resolution}
 *   POST /api/mod/:slug/reveal                            {targetType, targetId, reason}  audited "Reveal author"
 *   POST /api/mod/:slug/actions                           {targetType, targetId, action: ban|timeout, days?, minutes?, reason}
 *   GET  /api/mod/:slug/banned                            bans by opaque token (no names)
 *   DELETE /api/mod/:slug/banned/:token                   unban
 *   GET/POST/DELETE /api/mod/:slug/banned-words
 *   GET  /api/mod/:slug/log
 *
 * Moderators never see who wrote anonymous content unless they use "Reveal author", which requires a reason and is
 * written to the moderation log (actor, target, reason, time, community). Bans and timeouts are applied to the real
 * account by content reference, so moderators can act without learning identities.
 */
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { body, param, query } = require('express-validator');
const db = require('../../config/database');
const access = require('../communities/access');
const identity = require('../identity');
const bus = require('../realtime/bus');
const { logModeration } = require('./log');
const { cleanText, clearBannedWordCache } = require('./filter');
const { notify } = require('../notifications/service');
const { truncate } = require('../core/text');
const { requireUser } = require('../core/auth');
const { reportLimiter } = require('../core/limits');
const { asyncHandler, validate, badRequest, notFound, forbidden, conflict, pageParams } = require('../core/http');

const reports = express.Router();
const mod = express.Router();

const REASONS = ['spam', 'harassment', 'hate', 'scam', 'nsfw', 'misinformation', 'off_topic', 'other'];
const CONTENT_TYPES = ['post', 'comment', 'message'];

/** Resolve a report target to {communityId, targetUserId} — and check the reporter can actually see it. */
async function resolveTarget(type, id, user) {
  switch (type) {
    case 'post': {
      const [[p]] = await db.query('SELECT id, community_id, author_id FROM posts WHERE id = ?', [id]);
      if (!p) return null;
      await access.requireView(p.community_id, user);
      return { communityId: p.community_id, targetUserId: p.author_id };
    }
    case 'comment': {
      const [[c]] = await db.query('SELECT c.id, c.author_id, p.community_id FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.id = ?', [id]);
      if (!c) return null;
      await access.requireView(c.community_id, user);
      return { communityId: c.community_id, targetUserId: c.author_id };
    }
    case 'message': {
      const { authorizeMessage } = require('../chat/channels');
      const { row, community } = await authorizeMessage(id, user);
      return { communityId: community ? community.id : null, targetUserId: row.author_id };
    }
    case 'listing': {
      const { canViewProduct } = require('../marketplace/scope');
      const [[p]] = await db.query('SELECT id, user_id, is_active, is_flagged, college_id, city_id, visibility FROM products WHERE id = ?', [id]);
      if (!p || !canViewProduct(user, p)) return null;
      return { communityId: null, targetUserId: p.user_id };
    }
    case 'task': {
      const { loadTaskForViewer } = require('../tasks/service');
      const t = await loadTaskForViewer(id, user);
      return { communityId: null, targetUserId: t.poster_id };
    }
    case 'freelancer': {
      const { loadProfileForViewer } = require('../freelancers/service');
      const fp = await loadProfileForViewer(id, user);
      return { communityId: null, targetUserId: fp.user_id };
    }
    default:
      return null;
  }
}

reports.post('/', requireUser, reportLimiter, [
  body('targetType').isIn(['post', 'comment', 'message', 'listing', 'task', 'freelancer']),
  body('targetId').isString().isLength({ min: 1, max: 36 }),
  body('reason').isIn(REASONS),
  body('details').optional({ nullable: true }).isString().isLength({ max: 1000 }),
  validate,
], asyncHandler(async (req, res) => {
  const { targetType, targetId } = req.body;
  let target;
  try {
    target = await resolveTarget(targetType, targetId, req.user);
  } catch {
    target = null;
  }
  if (!target) throw notFound('Could not find what you are reporting');
  if (target.targetUserId === req.user.id) throw badRequest('You cannot report your own content');
  try {
    await db.query(
      `INSERT INTO reports (id, reporter_id, target_type, target_id, target_user_id, community_id, reason, details)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [uuidv4(), req.user.id, targetType, String(targetId), target.targetUserId, target.communityId, req.body.reason, cleanText(req.body.details, 1000)]
    );
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw conflict('You already reported this', 'already_reported');
    throw err;
  }
  res.status(201).json({ ok: true, message: 'Thanks — moderators will review this.' });
}));

// ---- Content in a community (for previews, reveal and actions) ----------------------------------

/** Loads a piece of community content with its author, verifying it belongs to `communityId`. */
async function loadContent(type, id, communityId) {
  if (type === 'post') {
    const [[p]] = await db.query(
      `SELECT p.id, p.title, p.body, p.status, p.author_id, p.is_anonymous, p.alias, p.community_id, pr.full_name AS author_name,
              (u.deleted_at IS NOT NULL) AS author_deleted
       FROM posts p JOIN profiles pr ON pr.user_id = p.author_id JOIN users u ON u.id = p.author_id WHERE p.id = ?`, [id]);
    if (!p || p.community_id !== communityId) return null;
    return { row: p, snippet: truncate(p.body || '', 200), title: p.title, status: p.status, link: `/p/${p.id}` };
  }
  if (type === 'comment') {
    const [[c]] = await db.query(
      `SELECT c.id, c.post_id, c.body, c.status, c.author_id, c.is_anonymous, c.alias, p.community_id, pr.full_name AS author_name,
              (u.deleted_at IS NOT NULL) AS author_deleted
       FROM comments c JOIN posts p ON p.id = c.post_id JOIN profiles pr ON pr.user_id = c.author_id JOIN users u ON u.id = c.author_id
       WHERE c.id = ?`, [id]);
    if (!c || c.community_id !== communityId) return null;
    return { row: c, snippet: truncate(c.body, 200), status: c.status, link: `/p/${c.post_id}#comment-${c.id}` };
  }
  if (type === 'message') {
    const [[m]] = await db.query(
      `SELECT m.id, m.body, m.deleted_at, m.author_id, m.is_anonymous, m.alias, ch.community_id, pr.full_name AS author_name,
              (u.deleted_at IS NOT NULL) AS author_deleted
       FROM messages m JOIN channels ch ON ch.id = m.channel_id JOIN profiles pr ON pr.user_id = m.author_id JOIN users u ON u.id = m.author_id
       WHERE m.id = ?`, [id]);
    if (!m || m.community_id !== communityId) return null;
    return { row: m, snippet: m.deleted_at ? '[deleted]' : truncate(m.body || '', 200), status: m.deleted_at ? 'deleted' : 'published' };
  }
  return null;
}

const publicAuthorOf = (content, communityId) => identity.publicAuthor(content.row, { contextType: 'community', contextId: communityId, viewerId: null });

mod.get('/:slug/queue', requireUser, [query('status').optional().isIn(['open', 'actioned', 'dismissed']), validate], asyncHandler(async (req, res) => {
  const { community } = await access.requireModerator(req.params.slug, req.user);
  const { limit, offset } = pageParams(req.query, { defaultLimit: 30, maxLimit: 100 });
  const [rows] = await db.query(
    `SELECT r.id, r.target_type, r.target_id, r.reason, r.details, r.status, r.resolution, r.created_at
     FROM reports r WHERE r.community_id = ? AND r.status = ? ORDER BY r.created_at DESC LIMIT ? OFFSET ?`,
    [community.id, req.query.status || 'open', limit, offset]
  );
  const items = await Promise.all(rows.map(async (r) => {
    const content = CONTENT_TYPES.includes(r.target_type) ? await loadContent(r.target_type, r.target_id, community.id) : null;
    return {
      id: r.id, targetType: r.target_type, targetId: r.target_id, reason: r.reason, details: r.details, status: r.status,
      preview: content ? { title: content.title || null, snippet: content.snippet, status: content.status, link: content.link || null, author: publicAuthorOf(content, community.id) } : null,
      createdAt: r.created_at, resolution: r.resolution,
    };
  }));
  const [pending] = await db.query(
    `SELECT p.id, p.title, p.body, p.created_at, p.author_id, p.is_anonymous, p.alias, pr.full_name AS author_name,
            (u.deleted_at IS NOT NULL) AS author_deleted
     FROM posts p JOIN profiles pr ON pr.user_id = p.author_id JOIN users u ON u.id = p.author_id
     WHERE p.community_id = ? AND p.status = 'pending' ORDER BY p.created_at LIMIT 50`,
    [community.id]
  );
  res.json({
    reports: items,
    pendingPosts: pending.map((p) => ({
      id: p.id, title: p.title, snippet: truncate(p.body || '', 200), createdAt: p.created_at,
      author: identity.publicAuthor(p, { contextType: 'community', contextId: community.id, viewerId: null }),
    })),
  });
}));

mod.post('/:slug/reports/:id', requireUser, [param('id').isUUID(), body('action').isIn(['dismiss', 'actioned']), body('resolution').optional().isString().isLength({ max: 500 }), validate], asyncHandler(async (req, res) => {
  const { community } = await access.requireModerator(req.params.slug, req.user);
  const status = req.body.action === 'dismiss' ? 'dismissed' : 'actioned';
  const resolution = cleanText(req.body.resolution, 500);
  const [r] = await db.query(
    `UPDATE reports SET status = ?, resolution = ?, handled_by_user = ?, handled_at = NOW() WHERE id = ? AND community_id = ? AND status = 'open'`,
    [status, resolution, req.user.id, req.params.id, community.id]
  );
  if (!r.affectedRows) throw notFound('Report not found or already handled');
  await logModeration({ communityId: community.id, actorUserId: req.user.id, action: `report_${status}`, targetType: 'report', targetId: req.params.id, reason: resolution });
  res.json({ ok: true, status });
}));

// ---- Reveal author (audited) ---------------------------------------------------------------------

mod.post('/:slug/reveal', requireUser, [
  body('targetType').isIn(CONTENT_TYPES), body('targetId').isString().isLength({ min: 1, max: 36 }),
  body('reason').isString().trim().isLength({ min: 10, max: 500 }).withMessage('Give a reason of at least 10 characters — it is logged'),
  validate,
], asyncHandler(async (req, res) => {
  const { community } = await access.requireModerator(req.params.slug, req.user);
  const content = await loadContent(req.body.targetType, req.body.targetId, community.id);
  if (!content) throw notFound('Content not found in this community');
  const reason = cleanText(req.body.reason, 500);
  await logModeration({
    communityId: community.id, actorUserId: req.user.id, action: 'reveal_author', targetType: req.body.targetType,
    targetId: req.body.targetId, targetUserId: content.row.author_id, reason,
  });
  const [[p]] = await db.query(
    `SELECT pr.full_name, pr.username, u.created_at, co.name AS college FROM profiles pr JOIN users u ON u.id = pr.user_id
     LEFT JOIN colleges co ON co.id = u.college_id WHERE pr.user_id = ?`, [content.row.author_id]);
  res.json({
    revealed: { name: p ? p.full_name : 'Deleted user', username: p ? p.username : null, college: p ? p.college : null, joinedAt: p ? p.created_at : null },
    loggedAt: new Date().toISOString(),
  });
}));

// ---- Ban / timeout by content reference -----------------------------------------------------------

async function revokeTopics(community, userId) {
  const [chs] = await db.query('SELECT id FROM channels WHERE community_id = ?', [community.id]);
  await bus.publish(`user:${userId}`, 'access_revoked', { topics: [`community:${community.id}`, ...chs.map((c) => `channel:${c.id}`)] });
}

mod.post('/:slug/actions', requireUser, [
  body('targetType').isIn(CONTENT_TYPES), body('targetId').isString().isLength({ min: 1, max: 36 }),
  body('action').isIn(['ban', 'timeout']),
  body('days').optional({ nullable: true }).isInt({ min: 1, max: 3650 }),
  body('minutes').optional().isInt({ min: 1, max: 60 * 24 * 28 }),
  body('reason').isString().trim().isLength({ min: 3, max: 255 }),
  validate,
], asyncHandler(async (req, res) => {
  const { community, access: a } = await access.requireModerator(req.params.slug, req.user);
  const content = await loadContent(req.body.targetType, req.body.targetId, community.id);
  if (!content) throw notFound('Content not found in this community');
  const targetUserId = content.row.author_id;
  if (targetUserId === req.user.id) throw badRequest('You cannot act on your own content');
  const target = await access.getMembership(community.id, targetUserId);
  if (!target) throw notFound('The author is no longer a member of this community');
  const rank = { member: 1, moderator: 2, admin: 3 };
  if (rank[target.role] >= (a.isAdmin ? 3 : 2)) throw forbidden('You cannot moderate someone with an equal or higher role');
  const reason = cleanText(req.body.reason, 255);
  const ref = { targetType: req.body.targetType, targetId: String(req.body.targetId) };
  if (req.body.action === 'ban') {
    const days = req.body.days || null;
    await db.query(
      `UPDATE community_members SET status = 'banned', ban_reason = ?, banned_until = ${days ? 'NOW() + INTERVAL ? DAY' : 'NULL'}
       WHERE community_id = ? AND user_id = ?`,
      days ? [reason, days, community.id, targetUserId] : [reason, community.id, targetUserId]
    );
    await access.refreshMemberCount(community.id);
    await logModeration({ communityId: community.id, actorUserId: req.user.id, action: days ? 'temp_ban' : 'perm_ban', targetType: ref.targetType, targetId: ref.targetId, targetUserId, reason, metadata: { days } });
    await revokeTopics(community, targetUserId);
    await notify(targetUserId, { type: 'moderation', communityId: community.id, title: `You were banned from ${community.name}${days ? ` for ${days} day(s)` : ''}`, body: reason, link: '/' });
  } else {
    const minutes = req.body.minutes || 60;
    await db.query('UPDATE community_members SET timeout_until = NOW() + INTERVAL ? MINUTE WHERE community_id = ? AND user_id = ?', [minutes, community.id, targetUserId]);
    await logModeration({ communityId: community.id, actorUserId: req.user.id, action: 'timeout', targetType: ref.targetType, targetId: ref.targetId, targetUserId, reason, metadata: { minutes } });
    await notify(targetUserId, { type: 'moderation', communityId: community.id, title: `You are timed out in ${community.name} for ${minutes} minute(s)`, body: reason, link: `/c/${community.slug}` });
  }
  res.json({ ok: true });
}));

const banToken = (communityId, userId) => identity.opaque('ban', communityId, userId);

mod.get('/:slug/banned', requireUser, asyncHandler(async (req, res) => {
  const { community } = await access.requireModerator(req.params.slug, req.user);
  const [rows] = await db.query(
    `SELECT user_id, ban_reason, banned_until FROM community_members WHERE community_id = ? AND status = 'banned' ORDER BY banned_until IS NULL, banned_until`,
    [community.id]
  );
  res.json({ banned: rows.map((r) => ({ token: banToken(community.id, r.user_id), reason: r.ban_reason, bannedUntil: r.banned_until })) });
}));

mod.delete('/:slug/banned/:token', requireUser, asyncHandler(async (req, res) => {
  const { community } = await access.requireModerator(req.params.slug, req.user);
  const [rows] = await db.query(`SELECT user_id FROM community_members WHERE community_id = ? AND status = 'banned'`, [community.id]);
  const match = rows.find((r) => banToken(community.id, r.user_id) === req.params.token);
  if (!match) throw notFound('That ban was not found');
  await db.query(`UPDATE community_members SET status = 'active', banned_until = NULL, ban_reason = NULL WHERE community_id = ? AND user_id = ?`, [community.id, match.user_id]);
  await access.refreshMemberCount(community.id);
  await logModeration({ communityId: community.id, actorUserId: req.user.id, action: 'unban', targetType: 'ban', targetId: req.params.token, targetUserId: match.user_id });
  res.json({ ok: true });
}));

// ---- Banned words + log ----------------------------------------------------------------------------

mod.get('/:slug/banned-words', requireUser, asyncHandler(async (req, res) => {
  const { community } = await access.requireModerator(req.params.slug, req.user);
  const [rows] = await db.query('SELECT id, word, action FROM banned_words WHERE community_id = ? ORDER BY word', [community.id]);
  res.json({ words: rows });
}));

mod.post('/:slug/banned-words', requireUser, [body('word').isString().trim().isLength({ min: 2, max: 100 }), body('action').optional().isIn(['block', 'flag']), validate], asyncHandler(async (req, res) => {
  const { community } = await access.requireCommunityAdmin(req.params.slug, req.user);
  try {
    await db.query('INSERT INTO banned_words (id, community_id, word, action) VALUES (?, ?, ?, ?)', [uuidv4(), community.id, req.body.word.toLowerCase(), req.body.action || 'block']);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw conflict('That word is already on the list');
    throw err;
  }
  clearBannedWordCache();
  await logModeration({ communityId: community.id, actorUserId: req.user.id, action: 'add_banned_word', targetType: 'community', targetId: community.id, metadata: { word: req.body.word } });
  res.status(201).json({ ok: true });
}));

mod.delete('/:slug/banned-words/:id', requireUser, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const { community } = await access.requireCommunityAdmin(req.params.slug, req.user);
  const [r] = await db.query('DELETE FROM banned_words WHERE id = ? AND community_id = ?', [req.params.id, community.id]);
  if (!r.affectedRows) throw notFound();
  clearBannedWordCache();
  res.json({ ok: true });
}));

// The log shows which moderator did what to which content — never the target's identity.
mod.get('/:slug/log', requireUser, asyncHandler(async (req, res) => {
  const { community } = await access.requireModerator(req.params.slug, req.user);
  const { limit, offset } = pageParams(req.query, { defaultLimit: 50, maxLimit: 200 });
  const [rows] = await db.query(
    `SELECT l.id, l.action, l.target_type, l.target_id, l.reason, l.created_at, ap.full_name AS actor_name, a.full_name AS actor_admin
     FROM moderation_logs l LEFT JOIN profiles ap ON ap.user_id = l.actor_user_id LEFT JOIN admins a ON a.id = l.actor_admin_id
     WHERE l.community_id = ? ORDER BY l.id DESC LIMIT ? OFFSET ?`,
    [community.id, limit, offset]
  );
  res.json({
    log: rows.map((r) => ({
      id: Number(r.id), action: r.action, targetType: r.target_type, targetId: r.target_type === 'ban' ? null : r.target_id,
      reason: r.reason, createdAt: r.created_at, actor: r.actor_name || (r.actor_admin ? `Admin: ${r.actor_admin}` : null),
    })),
  });
}));

module.exports = { reports, mod, REASONS, resolveTarget, loadContent };
