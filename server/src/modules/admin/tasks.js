/**
 * Platform admin — freelancing tasks (round 2, section 11).
 * Poster and acceptor appear only in the mode they chose (per-task alias or display name); the real account is
 * available only through the audited POST /reveal (targetType 'task', who 'poster' | 'acceptor').
 * Categories and prohibited-task rules are admin-configurable. Categories in use are deactivated, not deleted.
 */
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { body, param, query } = require('express-validator');
const db = require('../../config/database');
const svc = require('../tasks/service');
const { isAdmin, isModerator } = require('../../middleware/adminAuth');
const { logModeration } = require('../moderation/log');
const { cleanText } = require('../moderation/filter');
const { truncate } = require('../core/text');
const { asyncHandler, validate, badRequest, notFound, conflict, pageParams } = require('../core/http');
const { audit, slugify, num } = require('./shared');

const router = express.Router();

const STATUSES = ['open', 'accepted', 'completed', 'cancelled', 'expired', 'removed'];

function adminView(t) {
  const s = svc.serialize(t, null);
  const acceptor = t.acceptor_id ? svc.serialize(t, { id: t.acceptor_id }).acceptor : null;
  return {
    id: t.id, title: t.title, snippet: truncate(t.description || '', 240), budget: s.budget, currency: 'INR', deadline: t.deadline,
    isUrgent: s.isUrgent, status: s.status, category: s.category, college: t.college_name, city: t.city_name || null,
    poster: s.poster, acceptor: acceptor ? { ...acceptor, isMine: false } : null,
    removedReason: t.removed_reason, removedAt: t.removed_at, createdAt: t.created_at, lastActivityAt: t.last_activity_at,
    openReports: num(t.open_reports),
  };
}

router.get('/tasks', isModerator, [
  query('status').optional().isIn(STATUSES),
  query('q').optional().isString().isLength({ max: 100 }),
  query('cityId').optional().isUUID(),
  query('collegeId').optional().isUUID(),
  query('category').optional().isString().isLength({ max: 40 }),
  validate,
], asyncHandler(async (req, res) => {
  await svc.expireOverdue();
  const { limit, offset } = pageParams(req.query, { defaultLimit: 50, maxLimit: 200 });
  const where = ['1=1'];
  const params = [];
  if (req.query.status === 'removed') where.push('t.removed_at IS NOT NULL');
  else if (req.query.status) { where.push('t.status = ? AND t.removed_at IS NULL'); params.push(req.query.status); }
  if (req.query.q) { where.push('(t.title LIKE ? OR t.description LIKE ?)'); params.push(`%${req.query.q}%`, `%${req.query.q}%`); }
  if (req.query.cityId) { where.push('t.city_id = ?'); params.push(req.query.cityId); }
  if (req.query.collegeId) { where.push('t.college_id = ?'); params.push(req.query.collegeId); }
  if (req.query.category) { where.push('tc.slug = ?'); params.push(req.query.category); }
  const [rows] = await db.query(
    `SELECT ${svc.TASK_SELECT}, ci.name AS city_name,
            (SELECT COUNT(*) FROM reports r WHERE r.target_type = 'task' AND r.target_id = t.id AND r.status = 'open') AS open_reports
     FROM tasks t ${svc.TASK_JOINS} LEFT JOIN cities ci ON ci.id = t.city_id
     WHERE ${where.join(' AND ')} ORDER BY t.created_at DESC LIMIT ? OFFSET ?`,
    [...params, limit + 1, offset]
  );
  const [counts] = await db.query(`SELECT IF(removed_at IS NULL, status, 'removed') AS s, COUNT(*) AS n FROM tasks GROUP BY s`);
  res.json({
    tasks: rows.slice(0, limit).map(adminView), hasMore: rows.length > limit,
    byStatus: Object.fromEntries(counts.map((c) => [c.s, num(c.n)])),
  });
}));

router.post('/tasks/:id/remove', isModerator, [param('id').isUUID(), body('reason').isString().trim().isLength({ min: 3, max: 255 }), validate], asyncHandler(async (req, res) => {
  const reason = cleanText(req.body.reason, 255);
  const [[t]] = await db.query('SELECT id, poster_id FROM tasks WHERE id = ?', [req.params.id]);
  if (!t) throw notFound('Task not found');
  await db.query('UPDATE tasks SET removed_at = COALESCE(removed_at, NOW()), removed_reason = ? WHERE id = ?', [reason, t.id]);
  await db.query(`UPDATE reports SET status = 'actioned', resolution = ?, handled_by_admin = ?, handled_at = NOW() WHERE target_type = 'task' AND target_id = ? AND status = 'open'`, [reason, req.admin.id, t.id]);
  await logModeration({ actorAdminId: req.admin.id, action: 'remove_task', targetType: 'task', targetId: t.id, targetUserId: t.poster_id, reason });
  await audit(req, 'remove_task', 'task', t.id, { reason });
  res.json({ ok: true });
}));

router.post('/tasks/:id/restore', isModerator, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const [r] = await db.query('UPDATE tasks SET removed_at = NULL, removed_reason = NULL WHERE id = ? AND removed_at IS NOT NULL', [req.params.id]);
  if (!r.affectedRows) throw notFound('Removed task not found');
  await logModeration({ actorAdminId: req.admin.id, action: 'restore_task', targetType: 'task', targetId: req.params.id });
  await audit(req, 'restore_task', 'task', req.params.id);
  res.json({ ok: true });
}));

// ---- Categories ----------------------------------------------------------------------------------

router.get('/task-categories', isModerator, asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    `SELECT tc.*, (SELECT COUNT(*) FROM tasks t WHERE t.category_id = tc.id) AS tasks FROM task_categories tc ORDER BY tc.position, tc.name`
  );
  res.json({ categories: rows.map((c) => ({ id: c.id, slug: c.slug, name: c.name, position: c.position, isActive: Boolean(c.is_active), tasks: num(c.tasks) })) });
}));

router.post('/task-categories', isAdmin, [body('name').isString().trim().isLength({ min: 2, max: 60 }), body('slug').optional().matches(/^[a-z0-9-]{2,40}$/), body('position').optional().isInt({ min: 0, max: 1000 }), validate], asyncHandler(async (req, res) => {
  const id = uuidv4();
  const name = cleanText(req.body.name, 60);
  let position = req.body.position;
  if (position === undefined) { const [[m]] = await db.query('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM task_categories'); position = m.p; }
  try {
    await db.query('INSERT INTO task_categories (id, slug, name, position) VALUES (?, ?, ?, ?)', [id, req.body.slug || slugify(name, 40), name, position]);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw conflict('A category with that slug already exists');
    throw err;
  }
  await audit(req, 'create_task_category', 'task_category', id, { name });
  res.status(201).json({ id });
}));

router.patch('/task-categories/:id', isAdmin, [param('id').isUUID(), body('name').optional().isString().trim().isLength({ min: 2, max: 60 }), body('position').optional().isInt({ min: 0, max: 1000 }), body('isActive').optional().isBoolean(), validate], asyncHandler(async (req, res) => {
  const sets = [];
  const params = [];
  if (req.body.name !== undefined) { sets.push('name = ?'); params.push(cleanText(req.body.name, 60)); }
  if (req.body.position !== undefined) { sets.push('position = ?'); params.push(req.body.position); }
  if (req.body.isActive !== undefined) { sets.push('is_active = ?'); params.push(req.body.isActive ? 1 : 0); }
  if (!sets.length) throw badRequest('Nothing to update');
  const [r] = await db.query(`UPDATE task_categories SET ${sets.join(', ')} WHERE id = ?`, [...params, req.params.id]);
  if (!r.affectedRows) throw notFound('Category not found');
  await audit(req, 'update_task_category', 'task_category', req.params.id, req.body);
  res.json({ ok: true });
}));

router.delete('/task-categories/:id', isAdmin, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const [[{ n }]] = await db.query('SELECT COUNT(*) AS n FROM tasks WHERE category_id = ?', [req.params.id]);
  if (num(n)) throw conflict(`${num(n)} task(s) use this category. Deactivate it instead.`, 'in_use');
  const [r] = await db.query('DELETE FROM task_categories WHERE id = ?', [req.params.id]);
  if (!r.affectedRows) throw notFound('Category not found');
  await audit(req, 'delete_task_category', 'task_category', req.params.id);
  res.json({ ok: true });
}));

// ---- Prohibited-task rules (shown on the post form) ----------------------------------------------

router.get('/task-rules', isModerator, asyncHandler(async (req, res) => {
  const [rows] = await db.query('SELECT * FROM task_rules ORDER BY position, text');
  res.json({ rules: rows.map((r) => ({ id: r.id, text: r.text, position: r.position, isActive: Boolean(r.is_active) })) });
}));

router.post('/task-rules', isAdmin, [body('text').isString().trim().isLength({ min: 5, max: 255 }), body('position').optional().isInt({ min: 0, max: 1000 }), validate], asyncHandler(async (req, res) => {
  const id = uuidv4();
  let position = req.body.position;
  if (position === undefined) { const [[m]] = await db.query('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM task_rules'); position = m.p; }
  await db.query('INSERT INTO task_rules (id, text, position) VALUES (?, ?, ?)', [id, cleanText(req.body.text, 255), position]);
  await audit(req, 'create_task_rule', 'task_rule', id);
  res.status(201).json({ id });
}));

router.patch('/task-rules/:id', isAdmin, [param('id').isUUID(), body('text').optional().isString().trim().isLength({ min: 5, max: 255 }), body('position').optional().isInt({ min: 0, max: 1000 }), body('isActive').optional().isBoolean(), validate], asyncHandler(async (req, res) => {
  const sets = [];
  const params = [];
  if (req.body.text !== undefined) { sets.push('text = ?'); params.push(cleanText(req.body.text, 255)); }
  if (req.body.position !== undefined) { sets.push('position = ?'); params.push(req.body.position); }
  if (req.body.isActive !== undefined) { sets.push('is_active = ?'); params.push(req.body.isActive ? 1 : 0); }
  if (!sets.length) throw badRequest('Nothing to update');
  const [r] = await db.query(`UPDATE task_rules SET ${sets.join(', ')} WHERE id = ?`, [...params, req.params.id]);
  if (!r.affectedRows) throw notFound('Rule not found');
  await audit(req, 'update_task_rule', 'task_rule', req.params.id, req.body);
  res.json({ ok: true });
}));

router.delete('/task-rules/:id', isAdmin, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const [r] = await db.query('DELETE FROM task_rules WHERE id = ?', [req.params.id]);
  if (!r.affectedRows) throw notFound('Rule not found');
  await audit(req, 'delete_task_rule', 'task_rule', req.params.id);
  res.json({ ok: true });
}));

module.exports = { router };
