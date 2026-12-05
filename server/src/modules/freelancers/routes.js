/**
 * Freelancer profiles API (round 3, change 12). Unicycle does not vet skills or handle payments.
 *   GET    /api/freelancers?q=&skill=&category=&rateMin=&rateMax=&availability=&myCollege=1&sort=new|trending&limit=&offset=
 *   GET    /api/freelancers/skills?q=          skill autocomplete (from existing tags)
 *   GET    /api/freelancers/me                 my profile (or null)
 *   PUT    /api/freelancers/me                 create / update
 *   DELETE /api/freelancers/me                 soft delete
 *   GET    /api/freelancers/:id
 *   POST   /api/freelancers/:id/invite         {taskId, mode?, body?} — invite to one of my open tasks (sends a DM)
 * Messaging a freelancer uses POST /api/conversations/start with context {type: 'freelancer', id}.
 * Reporting uses POST /api/reports/community with targetType 'freelancer'.
 */
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { body, param, query } = require('express-validator');
const db = require('../../config/database');
const identity = require('../identity');
const svc = require('./service');
const { cleanText, assertAllowed } = require('../moderation/filter');
const { requireUser } = require('../core/auth');
const { postLimiter, messageLimiter } = require('../core/limits');
const { asyncHandler, validate, badRequest, notFound, pageParams } = require('../core/http');

const router = express.Router();
router.use(requireUser);

const yes = (v) => v === '1' || v === 'true';

router.get('/', [
  query('q').optional().isString().isLength({ max: 100 }),
  query('skill').optional().isString().isLength({ max: 40 }),
  query('category').optional().isString().isLength({ max: 40 }),
  query('rateMin').optional({ checkFalsy: true }).isInt({ min: 0, max: 1000000 }),
  query('rateMax').optional({ checkFalsy: true }).isInt({ min: 0, max: 1000000 }),
  query('availability').optional({ checkFalsy: true }).isIn(svc.AVAILABILITY),
  query('myCollege').optional().isIn(['0', '1', 'true', 'false']),
  query('sort').optional().isIn(['new', 'trending']),
  validate,
], asyncHandler(async (req, res) => {
  const { limit, offset } = pageParams(req.query);
  const where = ['fp.deleted_at IS NULL', 'fp.removed_at IS NULL', 'fp.is_published = 1', 'u.deleted_at IS NULL', 'u.is_suspended = 0'];
  const params = [];
  if (req.user.cityId) { where.push('fp.city_id = ?'); params.push(req.user.cityId); }
  if (yes(req.query.myCollege)) { where.push('fp.college_id = ?'); params.push(req.user.collegeId || '__none__'); }
  if (req.query.skill) {
    where.push('EXISTS (SELECT 1 FROM freelancer_skills fs WHERE fs.profile_id = fp.id AND fs.skill = ?)');
    params.push(svc.normSkill(req.query.skill));
  }
  if (req.query.category) { where.push('fp.categories LIKE ?'); params.push(`%"${String(req.query.category).replace(/[%_"\\]/g, '')}"%`); }
  // Rate filter: the profile's range overlaps the requested range.
  if (req.query.rateMin) { where.push('(fp.rate_max IS NULL OR fp.rate_max >= ?)'); params.push(Number(req.query.rateMin)); }
  if (req.query.rateMax) { where.push('(fp.rate_min IS NULL OR fp.rate_min <= ?)'); params.push(Number(req.query.rateMax)); }
  if (req.query.availability) { where.push('fp.availability = ?'); params.push(req.query.availability); }
  if (req.query.q && req.query.q.trim()) {
    const term = `%${req.query.q.trim().replace(/[%_\\]/g, '')}%`;
    where.push('(fp.headline LIKE ? OR fp.bio LIKE ? OR fp.skills LIKE ?)');
    params.push(term, term, term);
  }
  const order = req.query.sort === 'trending' ? 'fp.last_activity_at DESC, fp.created_at DESC' : 'fp.created_at DESC';
  const [rows] = await db.query(
    `SELECT ${svc.PROFILE_SELECT} FROM freelancer_profiles fp ${svc.PROFILE_JOINS} WHERE ${where.join(' AND ')}
     ORDER BY ${order} LIMIT ? OFFSET ?`,
    [...params, limit + 1, offset]
  );
  const names = await svc.categoryNameMap();
  const hasMore = rows.length > limit;
  res.json({
    profiles: rows.slice(0, limit).map((fp) => svc.serialize(fp, req.user, { categoryNames: names })),
    hasMore, nextOffset: hasMore ? offset + limit : null,
  });
}));

router.get('/skills', [query('q').optional().isString().isLength({ max: 40 }), validate], asyncHandler(async (req, res) => {
  const q = svc.normSkill(req.query.q || '');
  const [rows] = await db.query(
    `SELECT fs.skill, COUNT(*) AS n FROM freelancer_skills fs JOIN freelancer_profiles fp ON fp.id = fs.profile_id
     WHERE fp.deleted_at IS NULL AND fp.removed_at IS NULL AND fp.is_published = 1 ${q ? 'AND fs.skill LIKE ?' : ''}
     GROUP BY fs.skill ORDER BY n DESC, fs.skill LIMIT 15`,
    q ? [`${q.replace(/[%_\\]/g, '')}%`] : []
  );
  res.json({ skills: rows.map((r) => r.skill) });
}));

router.get('/me', asyncHandler(async (req, res) => {
  const fp = await svc.loadMine(req.user.id);
  const [[p]] = await db.query('SELECT default_identity_mode FROM profiles WHERE user_id = ?', [req.user.id]);
  res.json({
    profile: fp ? svc.serialize(fp, req.user, { categoryNames: await svc.categoryNameMap() }) : null,
    defaultIdentityMode: (p && p.default_identity_mode) || 'anonymous',
    alias: await identity.userAlias(req.user.id),
  });
}));

router.put('/me', postLimiter, asyncHandler(async (req, res) => {
  const [[p]] = await db.query('SELECT default_identity_mode FROM profiles WHERE user_id = ?', [req.user.id]);
  const v = await svc.validateInput(req.body || {}, (p && p.default_identity_mode) || 'anonymous');
  await assertAllowed([v.headline, v.bio || ''], null);
  if (v.identityMode === 'anonymous') await identity.userAlias(req.user.id);
  const existing = await svc.loadMine(req.user.id);
  const id = existing ? existing.id : uuidv4();
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const cols = [v.headline, v.bio, JSON.stringify(v.skills), JSON.stringify(v.categories), v.rateType, v.rateMin, v.rateMax,
      v.availability, v.experience, JSON.stringify(v.links), v.identityMode, v.isPublished ? 1 : 0, req.user.cityId || null, req.user.collegeId || null];
    if (existing) {
      await conn.query(
        `UPDATE freelancer_profiles SET headline = ?, bio = ?, skills = ?, categories = ?, rate_type = ?, rate_min = ?, rate_max = ?,
           availability = ?, experience = ?, portfolio_links = ?, identity_mode = ?, is_published = ?, city_id = ?, college_id = ?,
           last_activity_at = NOW() WHERE id = ?`,
        [...cols, id]
      );
    } else {
      await conn.query(
        `INSERT INTO freelancer_profiles (headline, bio, skills, categories, rate_type, rate_min, rate_max, availability, experience,
           portfolio_links, identity_mode, is_published, city_id, college_id, id, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [...cols, id, req.user.id]
      );
    }
    await conn.query('DELETE FROM freelancer_skills WHERE profile_id = ?', [id]);
    for (const s of v.skills) await conn.query('INSERT IGNORE INTO freelancer_skills (profile_id, skill) VALUES (?, ?)', [id, s]);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  const fp = await svc.loadProfile(id);
  res.status(existing ? 200 : 201).json({ profile: svc.serialize(fp, req.user, { categoryNames: await svc.categoryNameMap() }) });
}));

router.delete('/me', asyncHandler(async (req, res) => {
  const [r] = await db.query('UPDATE freelancer_profiles SET deleted_at = NOW(), is_published = 0 WHERE user_id = ? AND deleted_at IS NULL', [req.user.id]);
  res.json({ ok: true, deleted: r.affectedRows > 0 });
}));

router.get('/:id', [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const fp = await svc.loadProfileForViewer(req.params.id, req.user);
  res.json({ profile: svc.serialize(fp, req.user, { categoryNames: await svc.categoryNameMap() }) });
}));

router.post('/:id/invite', messageLimiter, [
  param('id').isUUID(),
  body('taskId').isUUID().withMessage('Choose one of your open tasks'),
  body('mode').optional().isIn(identity.MODES),
  body('body').optional({ nullable: true }).isString().isLength({ max: 1000 }),
  validate,
], asyncHandler(async (req, res) => {
  const fp = await svc.loadProfileForViewer(req.params.id, req.user);
  if (fp.user_id === req.user.id) throw badRequest('This is your own profile');
  const [[t]] = await db.query('SELECT id, title, poster_id, status, removed_at FROM tasks WHERE id = ?', [req.body.taskId]);
  if (!t || t.poster_id !== req.user.id) throw notFound('Task not found');
  if (t.status !== 'open' || t.removed_at) throw badRequest('Only open tasks can be shared');
  const note = cleanText(req.body.body, 1000);
  if (note) await assertAllowed([note], null);
  const text = note || `Hi! I'd like to invite you to my task: "${t.title}". Have a look and accept it if you're interested.`;
  const { startConversation } = require('../chat/dms');
  const out = await startConversation(req.user, fp.user_id, { context: { type: 'task', id: t.id }, mode: req.body.mode, text });
  res.status(out.created ? 201 : 200).json({ conversationId: out.id, existing: !out.created });
}));

module.exports = router;
