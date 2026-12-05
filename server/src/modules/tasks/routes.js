/**
 * Freelancing task marketplace API (round 2). Unicycle handles no payments — the budget is settled between users.
 *   GET  /api/tasks/meta                                   categories + prohibited-task rules
 *   GET  /api/tasks?view=find|mine&category=&minBudget=&maxBudget=&urgent=1&myCollege=1&sort=new|trending&limit=&offset=
 *   GET  /api/tasks/:id
 *   POST /api/tasks                                        {title, description, categorySlug, budget, deadline?, urgent?, mode}
 *   POST /api/tasks/:id/accept {mode}                      atomic: first valid accept wins
 *   POST /api/tasks/:id/withdraw                           acceptor → back to open
 *   POST /api/tasks/:id/release                            poster → back to open
 *   POST /api/tasks/:id/complete                           poster, accepted → completed
 *   POST /api/tasks/:id/cancel                             poster, open|accepted → cancelled
 * Lifecycle: open → accepted → completed (also cancelled, expired). Every transition is a conditional UPDATE.
 */
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { body, param, query } = require('express-validator');
const db = require('../../config/database');
const identity = require('../identity');
const svc = require('./service');
const { cleanText, assertAllowed, assertLinkPolicy } = require('../moderation/filter');
const { notify } = require('../notifications/service');
const { truncate } = require('../core/text');
const { requireUser } = require('../core/auth');
const { postLimiter } = require('../core/limits');
const { asyncHandler, validate, badRequest, forbidden, conflict, pageParams } = require('../core/http');

const router = express.Router();
router.use(requireUser);

const MAX_BUDGET = 1000000;

router.get('/meta', asyncHandler(async (req, res) => {
  const [[categories], [rules]] = await Promise.all([
    db.query('SELECT slug, name FROM task_categories WHERE is_active = 1 ORDER BY position, name'),
    db.query('SELECT text FROM task_rules WHERE is_active = 1 ORDER BY position'),
  ]);
  res.json({ categories, rules: rules.map((r) => r.text), currency: 'INR', paymentsHandled: false });
}));

router.get('/', [
  query('view').optional().isIn(['find', 'mine']),
  query('category').optional().isString().isLength({ max: 40 }),
  query('minBudget').optional().isInt({ min: 0, max: MAX_BUDGET }),
  query('maxBudget').optional().isInt({ min: 0, max: MAX_BUDGET }),
  query('urgent').optional().isIn(['0', '1', 'true', 'false']),
  query('myCollege').optional().isIn(['0', '1', 'true', 'false']),
  query('status').optional().isIn(['open', 'accepted', 'completed', 'cancelled', 'expired']),
  query('sort').optional().isIn(['new', 'trending']),
  validate,
], asyncHandler(async (req, res) => {
  await svc.expireOverdue();
  const { limit, offset } = pageParams(req.query);
  const view = req.query.view || 'find';
  const yes = (v) => v === '1' || v === 'true';
  const where = [];
  const params = [];
  if (view === 'mine') {
    where.push('(t.poster_id = ? OR t.acceptor_id = ?)');
    params.push(req.user.id, req.user.id);
    if (req.query.status) { where.push('t.status = ?'); params.push(req.query.status); }
  } else {
    if (!req.user.cityId) return res.json({ tasks: [], hasMore: false, nextOffset: null });
    where.push(`t.status = 'open'`, 't.removed_at IS NULL', 't.city_id = ?', 't.poster_id <> ?');
    params.push(req.user.cityId, req.user.id);
    if (yes(req.query.myCollege)) { where.push('t.college_id = ?'); params.push(req.user.collegeId || '__none__'); }
  }
  if (req.query.category) { where.push('tc.slug = ?'); params.push(req.query.category); }
  if (req.query.minBudget) { where.push('t.budget >= ?'); params.push(Number(req.query.minBudget)); }
  if (req.query.maxBudget) { where.push('t.budget <= ?'); params.push(Number(req.query.maxBudget)); }
  if (yes(req.query.urgent)) where.push('t.is_urgent = 1');
  // Trending = most recent activity (accepts, releases, questions bump it); New = newest first.
  const order = req.query.sort === 'trending' ? 't.last_activity_at DESC, t.created_at DESC' : 't.created_at DESC';
  const [rows] = await db.query(
    `SELECT ${svc.TASK_SELECT} FROM tasks t ${svc.TASK_JOINS} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ? OFFSET ?`,
    [...params, limit + 1, offset]
  );
  const hasMore = rows.length > limit;
  res.json({ tasks: rows.slice(0, limit).map((t) => svc.serialize(t, req.user)), hasMore, nextOffset: hasMore ? offset + limit : null });
}));

router.get('/:id', [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  await svc.expireOverdue();
  const t = await svc.loadTaskForViewer(req.params.id, req.user);
  res.json({ task: svc.serialize(t, req.user) });
}));

router.post('/', postLimiter, [
  body('title').isString().trim().isLength({ min: 5, max: 160 }).withMessage('Title must be 5–160 characters'),
  body('description').isString().trim().isLength({ min: 10, max: 5000 }).withMessage('Description must be 10–5,000 characters'),
  body('categorySlug').isString().isLength({ min: 1, max: 40 }),
  body('budget').isInt({ min: 1, max: MAX_BUDGET }).withMessage('Budget must be between ₹1 and ₹10,00,000'),
  body('deadline').optional({ nullable: true, checkFalsy: true }).isISO8601(),
  body('urgent').optional().isBoolean(),
  body('mode').optional().isIn(identity.MODES),
  body('mediaIds').optional().custom((v) => { if (Array.isArray(v) && v.length) throw new Error('Tasks are text only'); return true; }),
  validate,
], asyncHandler(async (req, res) => {
  if (!req.user.collegeId || !req.user.cityId) throw forbidden('Choose your college before posting a task', 'college_required');
  const [[cat]] = await db.query('SELECT id FROM task_categories WHERE slug = ? AND is_active = 1', [req.body.categorySlug]);
  if (!cat) throw badRequest('Choose a category');
  const title = cleanText(req.body.title, 160);
  const description = cleanText(req.body.description, 5000);
  await assertAllowed([title, description], null);
  const [[u]] = await db.query('SELECT created_at FROM users WHERE id = ?', [req.user.id]);
  assertLinkPolicy(description, u.created_at);
  let deadline = null;
  if (req.body.deadline) {
    deadline = String(req.body.deadline).slice(0, 10);
    if (deadline < new Date().toISOString().slice(0, 10)) throw badRequest('The deadline cannot be in the past');
  }
  const [[prof]] = await db.query('SELECT default_identity_mode FROM profiles WHERE user_id = ?', [req.user.id]);
  const mode = identity.normalizeMode(req.body.mode, prof.default_identity_mode);
  const id = uuidv4();
  const alias = mode === 'anonymous' ? (await identity.getAlias('task', id, req.user.id)).alias : null;
  await db.query(
    `INSERT INTO tasks (id, poster_id, city_id, college_id, category_id, title, description, budget, deadline, is_urgent, poster_mode, poster_alias)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, req.user.id, req.user.cityId, req.user.collegeId, cat.id, title, description, Number(req.body.budget), deadline,
      req.body.urgent ? 1 : 0, mode, alias]
  );
  res.status(201).json({ task: svc.serialize(await svc.loadTask(id), req.user) });
}));

async function notifyTask(userId, actorId, t, title) {
  await notify(userId, { type: 'task', actorId, entityType: 'task', entityId: t.id, title, body: truncate(t.title, 140), link: `/freelancing/${t.id}` });
}

router.post('/:id/accept', [param('id').isUUID(), body('mode').optional().isIn(identity.MODES), validate], asyncHandler(async (req, res) => {
  const t = await svc.loadTaskForViewer(req.params.id, req.user);
  if (t.poster_id === req.user.id) throw badRequest('You cannot accept your own task');
  if (!req.user.cityId || t.city_id !== req.user.cityId) throw forbidden('This task is outside your city');
  const [[prof]] = await db.query('SELECT default_identity_mode FROM profiles WHERE user_id = ?', [req.user.id]);
  const mode = identity.normalizeMode(req.body.mode, prof.default_identity_mode);
  const alias = mode === 'anonymous' ? (await identity.getAlias('task', t.id, req.user.id)).alias : null;
  // Atomic: only one UPDATE can move the row out of 'open'.
  const [r] = await db.query(
    `UPDATE tasks SET status = 'accepted', acceptor_id = ?, acceptor_mode = ?, acceptor_alias = ?, accepted_at = NOW(), last_activity_at = NOW()
     WHERE id = ? AND status = 'open' AND removed_at IS NULL AND poster_id <> ?`,
    [req.user.id, mode, alias, t.id, req.user.id]
  );
  if (!r.affectedRows) throw conflict('Someone else accepted this task first, or it is no longer open', 'task_taken');
  const fresh = await svc.loadTask(t.id);
  notifyTask(t.poster_id, req.user.id, fresh, 'Your task was accepted').catch(() => {});
  res.json({ task: svc.serialize(fresh, req.user) });
}));

/** Conditional transition helper: runs `sql` guarded by `guard`; 409 if the state changed underneath us. */
async function transition(req, { who, from, sql, notifyTitle }) {
  const t = await svc.loadTaskForViewer(req.params.id, req.user);
  const isPoster = t.poster_id === req.user.id;
  const isAcceptor = t.acceptor_id === req.user.id;
  if ((who === 'poster' && !isPoster) || (who === 'acceptor' && !isAcceptor)) throw forbidden('You cannot change this task');
  if (!from.includes(t.status) || t.removed_at) throw conflict(`This task is ${t.status}`, 'invalid_state');
  const [r] = await db.query(`UPDATE tasks SET ${sql}, last_activity_at = NOW() WHERE id = ? AND status IN (?) AND removed_at IS NULL`, [t.id, from]);
  if (!r.affectedRows) throw conflict('This task changed — refresh and try again', 'invalid_state');
  const fresh = await svc.loadTask(t.id);
  const counterpart = isPoster ? t.acceptor_id : t.poster_id;
  if (counterpart && notifyTitle) notifyTask(counterpart, req.user.id, fresh, notifyTitle).catch(() => {});
  return svc.serialize(fresh, req.user);
}

const RELEASE = `status = 'open', acceptor_id = NULL, acceptor_mode = NULL, acceptor_alias = NULL, accepted_at = NULL`;

router.post('/:id/withdraw', [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  res.json({ task: await transition(req, { who: 'acceptor', from: ['accepted'], sql: RELEASE, notifyTitle: 'The person who accepted your task withdrew' }) });
}));

router.post('/:id/release', [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  res.json({ task: await transition(req, { who: 'poster', from: ['accepted'], sql: RELEASE, notifyTitle: 'A task you accepted was released by the poster' }) });
}));

router.post('/:id/complete', [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  res.json({ task: await transition(req, { who: 'poster', from: ['accepted'], sql: `status = 'completed', completed_at = NOW()`, notifyTitle: 'A task you accepted was marked completed' }) });
}));

router.post('/:id/cancel', [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  res.json({ task: await transition(req, { who: 'poster', from: ['open', 'accepted'], sql: `status = 'cancelled', cancelled_at = NOW()`, notifyTitle: 'A task you accepted was cancelled' }) });
}));

module.exports = router;
