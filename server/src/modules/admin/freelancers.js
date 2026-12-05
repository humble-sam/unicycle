/**
 * Platform admin — freelancer profiles (round 3, change 12). Mounted at /api/admin/platform.
 * Profiles appear only in the identity mode the owner chose (alias or display name); the real account is available
 * only through the audited reveal. Removal is soft (removed_at + reason), logged, and reversible (restore).
 *   GET  /freelancers?q=&status=published|hidden|removed|deleted|all&limit=&offset=     moderator+
 *   GET  /freelancers/:id                                                                 moderator+
 *   POST /freelancers/:id/hide | /freelancers/:id/remove {reason} | /freelancers/:id/restore   moderator+
 */
const express = require('express');
const { body, param, query } = require('express-validator');
const db = require('../../config/database');
const svc = require('../freelancers/service');
const { isModerator } = require('../../middleware/adminAuth');
const { logModeration } = require('../moderation/log');
const { cleanText } = require('../moderation/filter');
const { notify } = require('../notifications/service');
const { truncate } = require('../core/text');
const { asyncHandler, validate, notFound, pageParams } = require('../core/http');
const { audit, num } = require('./shared');

const router = express.Router();

const STATUSES = ['published', 'hidden', 'removed', 'deleted', 'all'];

function adminView(fp, names) {
  const s = svc.serialize(fp, null, { categoryNames: names });
  return {
    id: fp.id, headline: fp.headline, snippet: truncate(fp.bio || '', 240), skills: s.skills, categories: s.categories, rate: s.rate,
    availability: s.availability, experience: s.experience, portfolioLinks: s.portfolioLinks, identityMode: fp.identity_mode,
    person: { ...s.person, isMine: false }, city: fp.city_name || null,
    status: fp.deleted_at ? 'deleted' : s.status, removedReason: fp.removed_reason, removedAt: fp.removed_at,
    createdAt: fp.created_at, updatedAt: fp.updated_at, openReports: num(fp.open_reports),
  };
}

const REPORTS = `(SELECT COUNT(*) FROM reports r WHERE r.target_type = 'freelancer' AND r.target_id = fp.id AND r.status = 'open') AS open_reports`;

router.get('/freelancers', isModerator, [
  query('q').optional().isString().isLength({ max: 100 }),
  query('status').optional().isIn(STATUSES),
  validate,
], asyncHandler(async (req, res) => {
  const { limit, offset } = pageParams(req.query, { defaultLimit: 50, maxLimit: 200 });
  const where = ['1=1'];
  const params = [];
  const status = req.query.status || 'all';
  if (status === 'deleted') where.push('fp.deleted_at IS NOT NULL');
  else if (status !== 'all') where.push('fp.deleted_at IS NULL');
  if (status === 'published') where.push('fp.is_published = 1 AND fp.removed_at IS NULL');
  if (status === 'hidden') where.push('fp.is_published = 0 AND fp.removed_at IS NULL');
  if (status === 'removed') where.push('fp.removed_at IS NOT NULL');
  if (req.query.q) {
    const term = `%${req.query.q.replace(/[%_\\]/g, '')}%`;
    where.push('(fp.headline LIKE ? OR fp.bio LIKE ? OR fp.skills LIKE ?)');
    params.push(term, term, term);
  }
  const [rows] = await db.query(
    `SELECT ${svc.PROFILE_SELECT}, ${REPORTS} FROM freelancer_profiles fp ${svc.PROFILE_JOINS}
     WHERE ${where.join(' AND ')} ORDER BY fp.created_at DESC LIMIT ? OFFSET ?`,
    [...params, limit + 1, offset]
  );
  const [counts] = await db.query(
    `SELECT CASE WHEN deleted_at IS NOT NULL THEN 'deleted' WHEN removed_at IS NOT NULL THEN 'removed'
                 WHEN is_published = 0 THEN 'hidden' ELSE 'published' END AS s, COUNT(*) AS n FROM freelancer_profiles GROUP BY s`
  );
  const names = await svc.categoryNameMap();
  res.json({
    profiles: rows.slice(0, limit).map((fp) => adminView(fp, names)), hasMore: rows.length > limit,
    byStatus: Object.fromEntries(counts.map((c) => [c.s, num(c.n)])),
  });
}));

async function load(id) {
  const [[fp]] = await db.query(`SELECT ${svc.PROFILE_SELECT}, ${REPORTS} FROM freelancer_profiles fp ${svc.PROFILE_JOINS} WHERE fp.id = ?`, [id]);
  if (!fp) throw notFound('Freelancer profile not found');
  return fp;
}

router.get('/freelancers/:id', isModerator, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  res.json({ profile: adminView(await load(req.params.id), await svc.categoryNameMap()) });
}));

router.post('/freelancers/:id/hide', isModerator, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const fp = await load(req.params.id);
  await db.query('UPDATE freelancer_profiles SET is_published = 0 WHERE id = ?', [fp.id]);
  await logModeration({ actorAdminId: req.admin.id, action: 'hide_freelancer_profile', targetType: 'freelancer', targetId: fp.id, targetUserId: fp.user_id });
  await audit(req, 'hide_freelancer_profile', 'freelancer', fp.id);
  res.json({ ok: true });
}));

router.post('/freelancers/:id/remove', isModerator, [
  param('id').isUUID(), body('reason').isString().trim().isLength({ min: 3, max: 255 }).withMessage('Give a reason (3–255 characters)'), validate,
], asyncHandler(async (req, res) => {
  const fp = await load(req.params.id);
  const reason = cleanText(req.body.reason, 255);
  await db.query('UPDATE freelancer_profiles SET removed_at = COALESCE(removed_at, NOW()), removed_reason = ? WHERE id = ?', [reason, fp.id]);
  await db.query(
    `UPDATE reports SET status = 'actioned', resolution = ?, handled_by_admin = ?, handled_at = NOW() WHERE target_type = 'freelancer' AND target_id = ? AND status = 'open'`,
    [reason, req.admin.id, fp.id]
  );
  await logModeration({ actorAdminId: req.admin.id, action: 'remove_freelancer_profile', targetType: 'freelancer', targetId: fp.id, targetUserId: fp.user_id, reason });
  await audit(req, 'remove_freelancer_profile', 'freelancer', fp.id, { reason });
  await notify(fp.user_id, {
    type: 'moderation', entityType: 'freelancer', entityId: fp.id,
    title: 'Your freelancer profile was removed by moderators', body: reason, link: '/freelancing?tab=profile',
  }).catch(() => {});
  res.json({ ok: true });
}));

router.post('/freelancers/:id/restore', isModerator, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const [r] = await db.query('UPDATE freelancer_profiles SET removed_at = NULL, removed_reason = NULL WHERE id = ? AND removed_at IS NOT NULL AND deleted_at IS NULL', [req.params.id]);
  if (!r.affectedRows) throw notFound('Removed profile not found');
  await logModeration({ actorAdminId: req.admin.id, action: 'restore_freelancer_profile', targetType: 'freelancer', targetId: req.params.id });
  await audit(req, 'restore_freelancer_profile', 'freelancer', req.params.id);
  res.json({ ok: true });
}));

module.exports = { router };
