/**
 * Admin — legacy marketplace listing reports (product_reports). New reports on listings, tasks and community content
 * live in the `reports` table and are handled at /api/admin/platform/reports. Reporter identities are not shown.
 */
const express = require('express');
const router = express.Router();
const { body, param, query } = require('express-validator');
const db = require('../../config/database');
const { asyncHandler, validate, notFound, errorHandler } = require('../../modules/core/http');
const { authenticateAdmin, isModerator, logActivity } = require('../../middleware/adminAuth');

router.use(authenticateAdmin);

const SELECT = `r.id, r.product_id, r.reason, r.description, r.status, r.reviewed_at, r.created_at,
  p.title AS product_title, p.images AS product_images, p.is_active AS product_active, p.is_flagged AS product_flagged,
  ps.full_name AS seller_name, co.name AS college_name, a.full_name AS reviewer_name`;
const JOINS = `JOIN products p ON r.product_id = p.id LEFT JOIN profiles ps ON p.user_id = ps.user_id
  LEFT JOIN colleges co ON co.id = p.college_id LEFT JOIN admins a ON r.reviewed_by = a.id`;

router.get('/', isModerator, [query('status').optional().isIn(['', 'all', 'pending', 'reviewed', 'resolved', 'dismissed']), query('reason').optional().isString().isLength({ max: 30 }), validate], asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
  const where = ['1=1'];
  const params = [];
  if (req.query.status && req.query.status !== 'all') { where.push('r.status = ?'); params.push(req.query.status); }
  if (req.query.reason) { where.push('r.reason = ?'); params.push(req.query.reason); }
  const [reports] = await db.query(`SELECT ${SELECT} FROM product_reports r ${JOINS} WHERE ${where.join(' AND ')} ORDER BY r.created_at DESC LIMIT ? OFFSET ?`, [...params, limit, (page - 1) * limit]);
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM product_reports r WHERE ${where.join(' AND ')}`, params);
  res.json({ reports, pagination: { total: Number(total), page, limit, pages: Math.ceil(Number(total) / limit) } });
}));

router.get('/stats/summary', isModerator, asyncHandler(async (req, res) => {
  const [rows] = await db.query('SELECT status, COUNT(*) AS n FROM product_reports GROUP BY status');
  const by = Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
  const [reasons] = await db.query('SELECT reason, COUNT(*) AS count FROM product_reports GROUP BY reason ORDER BY count DESC');
  const summary = { pending: by.pending || 0, reviewed: by.reviewed || 0, resolved: by.resolved || 0, dismissed: by.dismissed || 0 };
  res.json({ summary: { ...summary, total: summary.pending + summary.reviewed + summary.resolved + summary.dismissed }, byReason: reasons });
}));

router.get('/:id', isModerator, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const [[r]] = await db.query(`SELECT ${SELECT}, p.description AS product_description FROM product_reports r ${JOINS} WHERE r.id = ?`, [req.params.id]);
  if (!r) throw notFound('Report not found');
  res.json(r);
}));

router.patch('/:id/status', isModerator, [param('id').isUUID(), body('status').isIn(['pending', 'reviewed', 'resolved', 'dismissed']), validate], asyncHandler(async (req, res) => {
  const { status } = req.body;
  const reviewed = status !== 'pending';
  const [r] = await db.query(
    `UPDATE product_reports SET status = ?, reviewed_by = ?, reviewed_at = ${reviewed ? 'NOW()' : 'NULL'} WHERE id = ?`,
    [status, reviewed ? req.admin.id : null, req.params.id]
  );
  if (!r.affectedRows) throw notFound('Report not found');
  await logActivity(req.admin.id, 'update_report', 'product_report', req.params.id, { status }, req.ip);
  res.json({ message: 'Report status updated successfully' });
}));

router.use(errorHandler);

module.exports = router;
