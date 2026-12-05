/**
 * Platform admin — reports queue, content moderation, audited identity reveal and logs.
 *
 * Identity rule (round 2, section 9): admin default views never show both an alias and the real identity of the
 * same user. Content and report previews carry only the *public* author (alias for anonymous content, display name
 * otherwise, never a user id/username/email). Reporter identities are not shown either. The real author is only
 * returned by POST /reveal, which requires a reason (>= 10 chars) and writes an immutable `reveal_author` entry to
 * moderation_logs. Bans/timeouts/suspensions act on the real account by content reference, without revealing it.
 */
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { body, param, query } = require('express-validator');
const db = require('../../config/database');
const access = require('../communities/access');
const identity = require('../identity');
const tasks = require('../tasks/service');
const bus = require('../realtime/bus');
const { isSuperAdmin, isAdmin, isModerator } = require('../../middleware/adminAuth');
const { logModeration } = require('../moderation/log');
const { cleanText, clearBannedWordCache } = require('../moderation/filter');
const { notify } = require('../notifications/service');
const { truncate } = require('../core/text');
const { asyncHandler, validate, badRequest, notFound, forbidden, conflict, pageParams } = require('../core/http');
const { audit } = require('./shared');
const removal = require('../moderation/removal');

const router = express.Router();

const TARGET_TYPES = ['post', 'comment', 'message', 'listing', 'task', 'freelancer', 'user'];
const REVEALABLE = ['post', 'comment', 'message', 'task', 'freelancer'];
const COMMUNITY_CONTENT = ['post', 'comment', 'message'];

/**
 * Loads any reportable target. Returns { authorUserId (internal only — never serialize), communityId, view } where
 * `view` is safe to send: preview text + public author.
 */
async function loadTarget(type, id, { who = 'poster' } = {}) {
  if (type === 'post') {
    const [[p]] = await db.query(
      `SELECT p.id, p.title, p.body, p.status, p.author_id, p.is_anonymous, p.alias, p.community_id, pr.full_name AS author_name,
              (u.deleted_at IS NOT NULL) AS author_deleted, c.slug AS community_slug, c.name AS community_name
       FROM posts p JOIN profiles pr ON pr.user_id = p.author_id JOIN users u ON u.id = p.author_id JOIN communities c ON c.id = p.community_id
       WHERE p.id = ?`, [id]);
    if (!p) return null;
    return {
      authorUserId: p.author_id, communityId: p.community_id,
      view: { title: p.title, snippet: truncate(p.body || '', 300), status: p.status, link: `/c/${p.community_slug}/p/${p.id}`,
        community: { name: p.community_name, slug: p.community_slug },
        author: identity.publicAuthor(p, { contextType: 'community', contextId: p.community_id, viewerId: null }) },
    };
  }
  if (type === 'comment') {
    const [[c]] = await db.query(
      `SELECT c.id, c.post_id, c.body, c.status, c.author_id, c.is_anonymous, c.alias, p.community_id, pr.full_name AS author_name,
              (u.deleted_at IS NOT NULL) AS author_deleted, co.slug AS community_slug, co.name AS community_name
       FROM comments c JOIN posts p ON p.id = c.post_id JOIN profiles pr ON pr.user_id = c.author_id JOIN users u ON u.id = c.author_id
       JOIN communities co ON co.id = p.community_id WHERE c.id = ?`, [id]);
    if (!c) return null;
    return {
      authorUserId: c.author_id, communityId: c.community_id,
      view: { title: null, snippet: truncate(c.body || '', 300), status: c.status, link: `/c/${c.community_slug}/p/${c.post_id}#comment-${c.id}`,
        community: { name: c.community_name, slug: c.community_slug },
        author: identity.publicAuthor(c, { contextType: 'community', contextId: c.community_id, viewerId: null }) },
    };
  }
  if (type === 'message') {
    const [[m]] = await db.query(
      `SELECT m.id, m.body, m.deleted_at, m.author_id, m.is_anonymous, m.alias, m.channel_id, m.conversation_id, ch.community_id,
              pr.full_name AS author_name, (u.deleted_at IS NOT NULL) AS author_deleted, co.slug AS community_slug, co.name AS community_name
       FROM messages m LEFT JOIN channels ch ON ch.id = m.channel_id LEFT JOIN communities co ON co.id = ch.community_id
       JOIN profiles pr ON pr.user_id = m.author_id JOIN users u ON u.id = m.author_id WHERE m.id = ?`, [id]);
    if (!m) return null;
    const ctx = m.community_id ? { contextType: 'community', contextId: m.community_id } : { contextType: 'conversation', contextId: m.conversation_id };
    return {
      authorUserId: m.author_id, communityId: m.community_id || null,
      view: { title: null, snippet: m.deleted_at ? '[deleted]' : truncate(m.body || '', 300), status: m.deleted_at ? 'deleted' : 'published',
        link: null, community: m.community_id ? { name: m.community_name, slug: m.community_slug } : null,
        where: m.community_id ? 'community chat' : 'direct message',
        author: identity.publicAuthor(m, { ...ctx, viewerId: null }) },
    };
  }
  if (type === 'listing') {
    // Marketplace listings are not anonymous: the seller name is what the marketplace already shows.
    const [[p]] = await db.query(
      `SELECT p.id, p.title, p.description, p.is_active, p.is_flagged, p.user_id, pr.full_name, co.name AS college_name
       FROM products p LEFT JOIN profiles pr ON pr.user_id = p.user_id LEFT JOIN colleges co ON co.id = p.college_id WHERE p.id = ?`, [id]);
    if (!p) return null;
    return {
      authorUserId: p.user_id, communityId: null,
      view: { title: p.title, snippet: truncate(p.description || '', 300), status: p.is_active ? (p.is_flagged ? 'flagged' : 'active') : 'hidden',
        link: `/product/${p.id}`, community: null, college: p.college_name || null,
        author: { handle: null, name: p.full_name || 'Seller', isAnonymous: false, isMine: false } },
    };
  }
  if (type === 'task') {
    const t = await tasks.loadTask(id);
    if (!t) return null;
    const s = tasks.serialize(t, null);
    const acceptor = t.acceptor_id ? tasks.serialize(t, { id: t.acceptor_id }).acceptor : null;
    return {
      authorUserId: who === 'acceptor' ? t.acceptor_id : t.poster_id, communityId: null,
      view: { title: t.title, snippet: truncate(t.description || '', 300), status: s.status, link: `/freelancing/${t.id}`, community: null,
        college: t.college_name, author: s.poster, acceptor: acceptor ? { ...acceptor, isMine: false } : null },
    };
  }
  if (type === 'freelancer') {
    // Freelancer profiles appear only in the mode the owner chose (alias or display name).
    const fsvc = require('../freelancers/service');
    const fp = await fsvc.loadProfile(id);
    if (!fp) return null;
    const v = fsvc.serialize(fp, null);
    return {
      authorUserId: fp.user_id, communityId: null,
      view: { title: fp.headline, snippet: truncate(fp.bio || '', 300), status: fp.deleted_at ? 'deleted' : v.status,
        link: `/freelancing/f/${fp.id}`, community: null, author: { ...v.person, isMine: false } },
    };
  }
  if (type === 'user') {
    const [[u]] = await db.query('SELECT id FROM users WHERE id = ?', [id]);
    if (!u) return null;
    return { authorUserId: u.id, communityId: null, view: { title: 'User account', snippet: null, status: null, link: null, community: null, author: { handle: null, name: 'Hidden — use Reveal', isAnonymous: true, isMine: false } } };
  }
  return null;
}

// ---- Reports (community content, DMs, listings, tasks) --------------------------------------------

router.get('/reports', isModerator, [
  query('status').optional().isIn(['open', 'actioned', 'dismissed']),
  query('type').optional().isIn(TARGET_TYPES),
  query('community').optional().isUUID(),
  validate,
], asyncHandler(async (req, res) => {
  const { limit, offset } = pageParams(req.query, { defaultLimit: 50, maxLimit: 200 });
  const where = ['r.status = ?'];
  const params = [req.query.status || 'open'];
  if (req.query.type) { where.push('r.target_type = ?'); params.push(req.query.type); }
  if (req.query.community) { where.push('r.community_id = ?'); params.push(req.query.community); }
  const [rows] = await db.query(
    `SELECT r.id, r.target_type, r.target_id, r.reason, r.details, r.status, r.resolution, r.created_at, r.handled_at,
            (SELECT COUNT(*) FROM reports r2 WHERE r2.target_type = r.target_type AND r2.target_id = r.target_id) AS report_count
     FROM reports r WHERE ${where.join(' AND ')} ORDER BY r.created_at DESC LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  const items = await Promise.all(rows.map(async (r) => {
    const t = await loadTarget(r.target_type, r.target_id).catch(() => null);
    return {
      id: r.id, targetType: r.target_type, targetId: r.target_id, reason: r.reason, details: r.details, status: r.status,
      resolution: r.resolution, createdAt: r.created_at, handledAt: r.handled_at, reportCount: Number(r.report_count),
      preview: t ? t.view : null,
    };
  }));
  const [counts] = await db.query(`SELECT target_type, COUNT(*) AS n FROM reports WHERE status = 'open' GROUP BY target_type`);
  res.json({ reports: items, openByType: Object.fromEntries(counts.map((c) => [c.target_type, Number(c.n)])) });
}));

async function removeContent(type, id, reason) {
  if (type === 'post') {
    const [[p]] = await db.query('SELECT community_id FROM posts WHERE id = ?', [id]);
    await db.query(`UPDATE posts SET status = 'removed', removed_reason = ?, is_pinned = 0 WHERE id = ? AND status <> 'deleted'`, [reason || 'Removed by admin', id]);
    if (p) await db.query(`UPDATE communities c SET post_count = (SELECT COUNT(*) FROM posts WHERE community_id = c.id AND status = 'published') WHERE c.id = ?`, [p.community_id]);
  } else if (type === 'comment') {
    await db.query(`UPDATE comments SET status = 'removed' WHERE id = ? AND status <> 'deleted'`, [id]);
  } else if (type === 'message') {
    await db.query('UPDATE messages SET deleted_at = COALESCE(deleted_at, NOW()) WHERE id = ?', [id]);
    const [[m]] = await db.query('SELECT channel_id, conversation_id FROM messages WHERE id = ?', [id]);
    if (m) await bus.publish(m.channel_id ? `channel:${m.channel_id}` : `conversation:${m.conversation_id}`, 'message_deleted', { id: Number(id) });
  } else if (type === 'listing') {
    await db.query('UPDATE products SET is_active = 0, is_flagged = 1, flagged_at = NOW(), flag_reason = ? WHERE id = ?', [reason || 'Removed by admin', id]);
  } else if (type === 'task') {
    await db.query('UPDATE tasks SET removed_at = COALESCE(removed_at, NOW()), removed_reason = ? WHERE id = ?', [reason || 'Removed by admin', id]);
  } else if (type === 'freelancer') {
    await db.query('UPDATE freelancer_profiles SET removed_at = COALESCE(removed_at, NOW()), removed_reason = ? WHERE id = ?', [reason || 'Removed by admin', id]);
  } else {
    throw badRequest('Use user management to act on an account');
  }
}

router.post('/reports/:id', isModerator, [
  param('id').isUUID(), body('action').isIn(['dismiss', 'remove_content', 'actioned']), body('resolution').optional({ nullable: true }).isString().isLength({ max: 500 }), validate,
], asyncHandler(async (req, res) => {
  const [[r]] = await db.query('SELECT * FROM reports WHERE id = ?', [req.params.id]);
  if (!r) throw notFound('Report not found');
  const resolution = cleanText(req.body.resolution, 500);
  if (req.body.action === 'remove_content') {
    await removeContent(r.target_type, r.target_id, resolution);
    await logModeration({ communityId: r.community_id, actorAdminId: req.admin.id, action: `remove_${r.target_type}`, targetType: r.target_type, targetId: r.target_id, targetUserId: r.target_user_id, reason: resolution });
  }
  const status = req.body.action === 'dismiss' ? 'dismissed' : 'actioned';
  // Close every open report on the same target at once.
  await db.query(
    `UPDATE reports SET status = ?, resolution = ?, handled_by_admin = ?, handled_at = NOW() WHERE target_type = ? AND target_id = ? AND status = 'open'`,
    [status, resolution, req.admin.id, r.target_type, r.target_id]
  );
  await logModeration({ communityId: r.community_id, actorAdminId: req.admin.id, action: `report_${status}`, targetType: 'report', targetId: r.id, reason: resolution });
  await audit(req, `report_${req.body.action}`, 'report', r.id, { targetType: r.target_type, targetId: r.target_id });
  res.json({ ok: true, status });
}));

// ---- Content (community posts, comments and chat messages; DMs are only reachable through reports) ---

router.get('/content', isModerator, [
  query('type').optional().isIn(COMMUNITY_CONTENT),
  query('q').optional().isString().isLength({ max: 100 }),
  query('status').optional().isIn(['published', 'pending', 'removed', 'deleted']),
  query('community').optional().isUUID(),
  query('from').optional({ checkFalsy: true }).isISO8601(),
  query('to').optional({ checkFalsy: true }).isISO8601(),
  query('reported').optional().isIn(['0', '1']),
  validate,
], asyncHandler(async (req, res) => {
  const { limit, offset } = pageParams(req.query, { defaultLimit: 50, maxLimit: 200 });
  const type = req.query.type || 'post';
  const where = ['1=1'];
  const params = [];
  // Shared filters (round 3): date range and "has open reports". Column prefix depends on the type.
  const col = { post: 'p', comment: 'cm', message: 'm' }[type];
  if (req.query.from) { where.push(`${col}.created_at >= ?`); params.push(req.query.from.slice(0, 10)); }
  if (req.query.to) { where.push(`${col}.created_at < ? + INTERVAL 1 DAY`); params.push(req.query.to.slice(0, 10)); }
  if (req.query.reported === '1') {
    where.push(`EXISTS (SELECT 1 FROM reports rr WHERE rr.target_type = ? AND rr.target_id = ${col}.id AND rr.status = 'open')`);
    params.push(type);
  }
  let sql;
  if (type === 'post') {
    if (req.query.status) { where.push('p.status = ?'); params.push(req.query.status); }
    if (req.query.q) { where.push('(p.title LIKE ? OR p.body LIKE ?)'); params.push(`%${req.query.q}%`, `%${req.query.q}%`); }
    if (req.query.community) { where.push('p.community_id = ?'); params.push(req.query.community); }
    sql = `SELECT p.id, p.title, p.body, p.status, p.score, p.comment_count, p.created_at, p.removed_reason, p.author_id, p.is_anonymous, p.alias,
                  p.community_id, pr.full_name AS author_name, (u.deleted_at IS NOT NULL) AS author_deleted, c.name AS community_name, c.slug AS community_slug
           FROM posts p JOIN communities c ON c.id = p.community_id JOIN profiles pr ON pr.user_id = p.author_id JOIN users u ON u.id = p.author_id
           WHERE ${where.join(' AND ')} ORDER BY p.created_at DESC LIMIT ? OFFSET ?`;
  } else if (type === 'comment') {
    if (req.query.status) { where.push('cm.status = ?'); params.push(req.query.status); }
    if (req.query.q) { where.push('cm.body LIKE ?'); params.push(`%${req.query.q}%`); }
    if (req.query.community) { where.push('p.community_id = ?'); params.push(req.query.community); }
    sql = `SELECT cm.id, NULL AS title, cm.body, cm.status, cm.score, 0 AS comment_count, cm.created_at, NULL AS removed_reason, cm.author_id, cm.is_anonymous,
                  cm.alias, p.community_id, p.id AS post_id, pr.full_name AS author_name, (u.deleted_at IS NOT NULL) AS author_deleted, c.name AS community_name, c.slug AS community_slug
           FROM comments cm JOIN posts p ON p.id = cm.post_id JOIN communities c ON c.id = p.community_id JOIN profiles pr ON pr.user_id = cm.author_id
           JOIN users u ON u.id = cm.author_id WHERE ${where.join(' AND ')} ORDER BY cm.created_at DESC LIMIT ? OFFSET ?`;
  } else {
    if (req.query.status === 'deleted' || req.query.status === 'removed') where.push('m.deleted_at IS NOT NULL');
    else if (req.query.status) where.push('m.deleted_at IS NULL');
    if (req.query.q) { where.push('m.body LIKE ?'); params.push(`%${req.query.q}%`); }
    if (req.query.community) { where.push('ch.community_id = ?'); params.push(req.query.community); }
    sql = `SELECT m.id, NULL AS title, m.body, IF(m.deleted_at IS NULL, 'published', 'deleted') AS status, 0 AS score, 0 AS comment_count, m.created_at,
                  NULL AS removed_reason, m.author_id, m.is_anonymous, m.alias, ch.community_id, pr.full_name AS author_name,
                  (u.deleted_at IS NOT NULL) AS author_deleted, c.name AS community_name, c.slug AS community_slug
           FROM messages m JOIN channels ch ON ch.id = m.channel_id JOIN communities c ON c.id = ch.community_id
           JOIN profiles pr ON pr.user_id = m.author_id JOIN users u ON u.id = m.author_id
           WHERE m.channel_id IS NOT NULL AND ${where.join(' AND ')} ORDER BY m.id DESC LIMIT ? OFFSET ?`;
  }
  const [rows] = await db.query(sql, [...params, limit, offset]);
  res.json({
    type,
    items: rows.map((r) => ({
      id: String(r.id), type, title: r.title, snippet: r.status === 'deleted' ? '[deleted]' : truncate(r.body || '', 240), status: r.status,
      score: Number(r.score || 0), commentCount: Number(r.comment_count || 0), createdAt: r.created_at, removedReason: r.removed_reason,
      community: { id: r.community_id, name: r.community_name, slug: r.community_slug },
      link: type === 'post' ? `/c/${r.community_slug}/p/${r.id}` : type === 'comment' ? `/c/${r.community_slug}/p/${r.post_id}#comment-${r.id}` : null,
      author: identity.publicAuthor(r, { contextType: 'community', contextId: r.community_id, viewerId: null }),
    })),
  });
}));

// Bulk remove (Content page selection): { type, ids: [...], reasonCode, reason }
router.post('/content/bulk', isModerator, [
  body('type').isIn(COMMUNITY_CONTENT), body('ids').isArray({ min: 1, max: 100 }), body('ids.*').isString().isLength({ min: 1, max: 36 }),
  body('reasonCode').optional().isIn(Object.keys(removal.REASONS)), body('reason').optional({ nullable: true }).isString().isLength({ max: 255 }), validate,
], asyncHandler(async (req, res) => {
  const results = [];
  for (const id of [...new Set(req.body.ids)]) {
    try {
      const r = await removal.removeItem(req.body.type, id, { actor: { adminId: req.admin.id }, reason: req.body.reasonCode || 'other', note: req.body.reason });
      results.push({ id, ...r });
    } catch (err) {
      results.push({ id, removed: false, error: err.status === 404 ? 'not_found' : 'failed' });
    }
  }
  await audit(req, `bulk_remove_${req.body.type}`, req.body.type, null, { count: results.filter((r) => r.removed).length });
  res.json({ results, removed: results.filter((r) => r.removed).length });
}));

router.post('/content/:type/:id', isModerator, [
  param('type').isIn(COMMUNITY_CONTENT), param('id').isString().isLength({ min: 1, max: 36 }),
  body('action').isIn(['remove', 'restore', 'approve']), body('reason').optional({ nullable: true }).isString().isLength({ max: 255 }),
  body('reasonCode').optional().isIn(Object.keys(removal.REASONS)), validate,
], asyncHandler(async (req, res) => {
  const { type, id } = req.params;
  const t = await loadTarget(type, id);
  if (!t) throw notFound('Content not found');
  if (t.view.status === 'deleted') throw badRequest('The author deleted this');
  const reason = cleanText(req.body.reason, 255);
  const action = req.body.action;
  if (action === 'remove') {
    // Soft delete + reports resolved + author notified + moderation log (modules/moderation/removal.js)
    const r = await removal.removeItem(type, id, { actor: { adminId: req.admin.id }, reason: req.body.reasonCode || reason, note: req.body.reasonCode ? reason : null });
    await audit(req, `remove_${type}`, type, id);
    return res.json({ ok: true, ...r });
  }
  if (type === 'post') {
    await db.query(`UPDATE posts SET status = 'published', removed_reason = NULL WHERE id = ?`, [id]);
    await db.query(`UPDATE communities c SET post_count = (SELECT COUNT(*) FROM posts WHERE community_id = c.id AND status = 'published') WHERE c.id = ?`, [t.communityId]);
  } else if (type === 'comment') await db.query(`UPDATE comments SET status = 'published' WHERE id = ?`, [id]);
  else throw badRequest('Deleted chat messages cannot be restored');
  await logModeration({ communityId: t.communityId, actorAdminId: req.admin.id, action: `${action}_${type}`, targetType: type, targetId: id, targetUserId: t.authorUserId, reason });
  await audit(req, `${action}_${type}`, type, id);
  res.json({ ok: true });
}));

// ---- Ban / timeout / suspend by content reference (no identity shown) ------------------------------

router.post('/actions', isModerator, [
  body('targetType').isIn(REVEALABLE), body('targetId').isString().isLength({ min: 1, max: 36 }),
  body('action').isIn(['ban', 'timeout', 'suspend']),
  body('days').optional({ nullable: true }).isInt({ min: 1, max: 3650 }),
  body('minutes').optional().isInt({ min: 1, max: 60 * 24 * 28 }),
  body('reason').isString().trim().isLength({ min: 3, max: 255 }),
  validate,
], asyncHandler(async (req, res) => {
  const t = await loadTarget(req.body.targetType, req.body.targetId);
  if (!t || !t.authorUserId) throw notFound('Content not found');
  const userId = t.authorUserId;
  const reason = cleanText(req.body.reason, 255);
  const ref = { targetType: req.body.targetType, targetId: String(req.body.targetId) };
  if (req.body.action === 'suspend') {
    if (!['admin', 'super_admin'].includes(req.admin.role)) throw forbidden('Only admins can suspend accounts');
    await db.query(`UPDATE users SET is_suspended = 1, suspended_at = NOW(), suspension_reason = ?, token_version = token_version + 1 WHERE id = ? AND deleted_at IS NULL`, [reason, userId]);
    await db.query('UPDATE products SET is_active = 0 WHERE user_id = ?', [userId]);
    await logModeration({ communityId: t.communityId, actorAdminId: req.admin.id, action: 'suspend_account', ...ref, targetUserId: userId, reason });
  } else {
    if (!t.communityId) throw badRequest('Community bans and timeouts only apply to community content');
    const community = await access.getCommunity(t.communityId);
    if (!community) throw notFound('Community not found');
    const membership = await access.getMembership(community.id, userId);
    if (!membership) throw notFound('The author is no longer a member of this community');
    if (req.body.action === 'ban') {
      const days = req.body.days || null;
      await db.query(
        `UPDATE community_members SET status = 'banned', role = 'member', ban_reason = ?, banned_until = ${days ? 'NOW() + INTERVAL ? DAY' : 'NULL'} WHERE community_id = ? AND user_id = ?`,
        days ? [reason, days, community.id, userId] : [reason, community.id, userId]
      );
      await access.refreshMemberCount(community.id);
      const [chs] = await db.query('SELECT id FROM channels WHERE community_id = ?', [community.id]);
      await bus.publish(`user:${userId}`, 'access_revoked', { topics: [`community:${community.id}`, ...chs.map((c) => `channel:${c.id}`)] });
      await logModeration({ communityId: community.id, actorAdminId: req.admin.id, action: days ? 'temp_ban' : 'perm_ban', ...ref, targetUserId: userId, reason, metadata: { days } });
      await notify(userId, { type: 'moderation', communityId: community.id, title: `You were banned from ${community.name}${days ? ` for ${days} day(s)` : ''}`, body: reason, link: '/' }).catch(() => {});
    } else {
      const minutes = req.body.minutes || 60;
      await db.query('UPDATE community_members SET timeout_until = NOW() + INTERVAL ? MINUTE WHERE community_id = ? AND user_id = ?', [minutes, community.id, userId]);
      await logModeration({ communityId: community.id, actorAdminId: req.admin.id, action: 'timeout', ...ref, targetUserId: userId, reason, metadata: { minutes } });
      await notify(userId, { type: 'moderation', communityId: community.id, title: `You are timed out in ${community.name} for ${minutes} minute(s)`, body: reason, link: `/c/${community.slug}` }).catch(() => {});
    }
  }
  await audit(req, `content_${req.body.action}`, req.body.targetType, req.body.targetId, { reason });
  res.json({ ok: true });
}));

// ---- Reveal author (audited) -------------------------------------------------------------------------

router.post('/reveal', isAdmin, [
  body('targetType').isIn(REVEALABLE), body('targetId').isString().isLength({ min: 1, max: 36 }),
  body('who').optional().isIn(['poster', 'acceptor']),
  body('reason').isString().trim().isLength({ min: 10, max: 500 }).withMessage('Give a reason of at least 10 characters — it is logged'),
  validate,
], asyncHandler(async (req, res) => {
  const t = await loadTarget(req.body.targetType, req.body.targetId, { who: req.body.who });
  if (!t || !t.authorUserId) throw notFound('Content not found');
  const reason = cleanText(req.body.reason, 500);
  // Log first: if logging fails, nothing is revealed.
  await logModeration({
    communityId: t.communityId, actorAdminId: req.admin.id, action: 'reveal_author', targetType: req.body.targetType,
    targetId: req.body.targetId, targetUserId: t.authorUserId, reason, metadata: req.body.who ? { who: req.body.who } : null,
  });
  await audit(req, 'reveal_author', req.body.targetType, req.body.targetId, { reason });
  const [[p]] = await db.query(
    `SELECT u.id, pr.full_name, pr.username, u.created_at, u.is_suspended, (u.deleted_at IS NOT NULL) AS deleted, co.name AS college, ci.name AS city
     FROM users u JOIN profiles pr ON pr.user_id = u.id LEFT JOIN colleges co ON co.id = u.college_id LEFT JOIN cities ci ON ci.id = u.city_id
     WHERE u.id = ?`, [t.authorUserId]);
  res.json({
    revealed: p ? {
      userId: p.deleted ? null : p.id, name: p.deleted ? 'Deleted user' : p.full_name, username: p.deleted ? null : p.username,
      college: p.college, city: p.city, joinedAt: p.created_at, isSuspended: Boolean(p.is_suspended), isDeleted: Boolean(p.deleted),
    } : null,
    loggedAt: new Date().toISOString(),
  });
}));

// Who revealed what, when and why — never the revealed identity itself. Super admins only.
router.get('/reveal-log', isSuperAdmin, asyncHandler(async (req, res) => {
  const { limit, offset } = pageParams(req.query, { defaultLimit: 100, maxLimit: 500 });
  const [rows] = await db.query(
    `SELECT l.id, l.target_type, l.target_id, l.reason, l.created_at, c.name AS community_name, a.full_name AS actor_admin, a.email AS actor_admin_email,
            ap.full_name AS actor_user
     FROM moderation_logs l LEFT JOIN communities c ON c.id = l.community_id LEFT JOIN admins a ON a.id = l.actor_admin_id
     LEFT JOIN profiles ap ON ap.user_id = l.actor_user_id
     WHERE l.action = 'reveal_author' ORDER BY l.id DESC LIMIT ? OFFSET ?`,
    [limit, offset]
  );
  res.json({
    log: rows.map((r) => ({
      id: Number(r.id), targetType: r.target_type, targetId: r.target_id, reason: r.reason, createdAt: r.created_at,
      community: r.community_name || null,
      actor: r.actor_admin ? { kind: 'admin', name: r.actor_admin, email: r.actor_admin_email } : { kind: 'community_moderator', name: r.actor_user || 'Unknown' },
    })),
  });
}));

// ---- Moderation log (no target identities) -------------------------------------------------------

router.get('/moderation-log', isModerator, [query('community').optional().isUUID(), query('action').optional().isString().isLength({ max: 40 }), validate], asyncHandler(async (req, res) => {
  const { limit, offset } = pageParams(req.query, { defaultLimit: 100, maxLimit: 500 });
  const where = ['1=1'];
  const params = [];
  if (req.query.community) { where.push('l.community_id = ?'); params.push(req.query.community); }
  if (req.query.action) { where.push('l.action = ?'); params.push(req.query.action); }
  const [rows] = await db.query(
    `SELECT l.id, l.action, l.target_type, l.target_id, l.reason, l.created_at, c.name AS community_name,
            ap.full_name AS actor_user, a.full_name AS actor_admin
     FROM moderation_logs l LEFT JOIN communities c ON c.id = l.community_id LEFT JOIN profiles ap ON ap.user_id = l.actor_user_id
     LEFT JOIN admins a ON a.id = l.actor_admin_id
     WHERE ${where.join(' AND ')} ORDER BY l.id DESC LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  res.json({
    log: rows.map((r) => ({
      id: Number(r.id), action: r.action, targetType: r.target_type, targetId: r.target_type === 'ban' ? null : r.target_id,
      reason: r.reason, createdAt: r.created_at, community: r.community_name || null,
      actor: r.actor_admin ? `Admin: ${r.actor_admin}` : r.actor_user ? `Moderator: ${r.actor_user}` : null,
    })),
  });
}));

// ---- Site-wide banned words ----------------------------------------------------------------------

router.get('/banned-words', isModerator, asyncHandler(async (req, res) => {
  const [rows] = await db.query('SELECT id, word, action, created_at FROM banned_words WHERE community_id IS NULL ORDER BY word');
  res.json({ words: rows });
}));

router.post('/banned-words', isAdmin, [body('word').isString().trim().isLength({ min: 2, max: 100 }), body('action').optional().isIn(['block', 'flag']), validate], asyncHandler(async (req, res) => {
  const word = req.body.word.toLowerCase();
  const [[exists]] = await db.query('SELECT id FROM banned_words WHERE community_id IS NULL AND word = ?', [word]);
  if (exists) throw conflict('That word is already on the list');
  await db.query('INSERT INTO banned_words (id, community_id, word, action) VALUES (?, NULL, ?, ?)', [uuidv4(), word, req.body.action || 'block']);
  clearBannedWordCache();
  await audit(req, 'add_banned_word', 'banned_word', null, { word });
  res.status(201).json({ ok: true });
}));

router.delete('/banned-words/:id', isAdmin, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const [r] = await db.query('DELETE FROM banned_words WHERE id = ? AND community_id IS NULL', [req.params.id]);
  if (!r.affectedRows) throw notFound();
  clearBannedWordCache();
  await audit(req, 'remove_banned_word', 'banned_word', req.params.id);
  res.json({ ok: true });
}));

module.exports = { router, loadTarget };
