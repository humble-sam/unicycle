/**
 * Admin — marketplace listings across every scope (round 2, section 12). Admins see everything; filters by college,
 * city, visibility (college | city), status and category. Seller is shown by name and college, as the marketplace
 * itself shows them (no email or phone).
 */
const express = require('express');
const router = express.Router();
const { body, param, query } = require('express-validator');
const db = require('../../config/database');
const { cleanText } = require('../../modules/moderation/filter');
const { asyncHandler, validate, notFound, badRequest, errorHandler } = require('../../modules/core/http');
const { authenticateAdmin, isAdmin, isModerator, logActivity } = require('../../middleware/adminAuth');

router.use(authenticateAdmin);

const log = (req, action, id, details) => logActivity(req.admin.id, action, 'product', id, details, req.ip);

const SELECT = `p.id, p.title, p.description, p.price, p.category, p.\`condition\`, p.negotiable, p.images, p.is_active, p.is_flagged,
  p.flag_reason, p.view_count, p.created_at, p.updated_at, p.user_id, p.visibility, p.college_id, p.city_id,
  p.sold_at, p.deleted_at, p.deleted_by, p.flat_type, p.deposit, p.furnishing, p.bedrooms, p.bathrooms, p.locality, p.available_from,
  p.preferred_tenant, p.amenities,
  co.name AS college_name, ci.name AS city_name, pr.full_name AS seller_name, u.is_suspended AS seller_suspended,
  (u.deleted_at IS NOT NULL) AS seller_deleted,
  (SELECT COUNT(*) FROM product_reports r WHERE r.product_id = p.id AND r.status = 'pending') AS open_reports,
  (SELECT COUNT(*) FROM reports r WHERE r.target_type = 'listing' AND r.target_id = p.id AND r.status = 'open') AS open_reports_new`;
const JOINS = `LEFT JOIN profiles pr ON p.user_id = pr.user_id LEFT JOIN users u ON p.user_id = u.id
  LEFT JOIN colleges co ON co.id = p.college_id LEFT JOIN cities ci ON ci.id = p.city_id`;

const shape = (p) => ({
  ...p, open_reports: Number(p.open_reports || 0) + Number(p.open_reports_new || 0), open_reports_new: undefined,
  is_sold: Boolean(p.sold_at), is_deleted: Boolean(p.deleted_at),
  flat: require('../../modules/marketplace/listings').serializeFlat(p),
});

router.get('/', isModerator, [
  query('search').optional().isString().isLength({ max: 100 }),
  query('category').optional().isString().isLength({ max: 60 }),
  query('status').optional().isIn(['', 'all', 'active', 'inactive', 'flagged', 'unscoped', 'sold', 'deleted']),
  query('flatType').optional().isIn(['flat', 'room', 'pg']),
  query('collegeId').optional().isUUID(),
  query('cityId').optional().isUUID(),
  query('visibility').optional().isIn(['college', 'city']),
  query('sort').optional().isIn(['created_at', 'views', 'price']),
  validate,
], asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
  const offset = (page - 1) * limit;
  const where = ['1=1'];
  const params = [];
  if (req.query.search) { where.push('(p.title LIKE ? OR p.description LIKE ? OR pr.full_name LIKE ?)'); params.push(`%${req.query.search}%`, `%${req.query.search}%`, `%${req.query.search}%`); }
  if (req.query.category) { where.push('p.category = ?'); params.push(req.query.category); }
  if (req.query.collegeId) { where.push('p.college_id = ?'); params.push(req.query.collegeId); }
  if (req.query.cityId) { where.push('p.city_id = ?'); params.push(req.query.cityId); }
  if (req.query.visibility) { where.push('p.visibility = ?'); params.push(req.query.visibility); }
  if (req.query.flatType) { where.push('p.flat_type = ?'); params.push(req.query.flatType); }
  const status = req.query.status;
  if (status === 'deleted') where.push('p.deleted_at IS NOT NULL');
  else if (status !== 'all') where.push('p.deleted_at IS NULL'); // deleted listings only under "Deleted" or "All"
  if (status === 'active') where.push('p.is_active = 1 AND p.sold_at IS NULL');
  else if (status === 'inactive') where.push('p.is_active = 0');
  else if (status === 'flagged') where.push('p.is_flagged = 1');
  else if (status === 'sold') where.push('p.sold_at IS NOT NULL');
  else if (status === 'unscoped') where.push('p.college_id IS NULL AND p.city_id IS NULL'); // visible to the seller only
  const order = { views: 'p.view_count', price: 'p.price' }[req.query.sort] || 'p.created_at';
  const dir = req.query.order === 'asc' ? 'ASC' : 'DESC';
  const [products] = await db.query(`SELECT ${SELECT} FROM products p ${JOINS} WHERE ${where.join(' AND ')} ORDER BY ${order} ${dir} LIMIT ? OFFSET ?`, [...params, limit, offset]);
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM products p ${JOINS} WHERE ${where.join(' AND ')}`, params);
  res.json({ products: products.map(shape), pagination: { total: Number(total), page, limit, pages: Math.ceil(Number(total) / limit) } });
}));

router.get('/meta/categories', isModerator, asyncHandler(async (req, res) => {
  const [categories] = await db.query(
    `SELECT category, COUNT(*) AS count FROM products WHERE category IS NOT NULL AND category <> '' GROUP BY category ORDER BY count DESC`
  );
  res.json(categories);
}));

router.get('/:id', isModerator, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const [[p]] = await db.query(`SELECT ${SELECT} FROM products p ${JOINS} WHERE p.id = ?`, [req.params.id]);
  if (!p) throw notFound('Product not found');
  const [[{ wishlist_count }]] = await db.query('SELECT COUNT(*) AS wishlist_count FROM wishlist WHERE product_id = ?', [p.id]);
  res.json({ ...shape(p), wishlist_count: Number(wishlist_count) });
}));

router.put('/:id', isAdmin, [
  param('id').isUUID(),
  body('title').optional().isString().trim().isLength({ min: 1, max: 255 }),
  body('description').optional().isString().isLength({ max: 5000 }),
  body('price').optional().isInt({ min: 0 }),
  body('category').optional().isString().trim().isLength({ max: 60 }),
  body('condition').optional().isIn(['like-new', 'good', 'well-used']),
  body('negotiable').optional().isBoolean(),
  body('is_active').optional().isBoolean(),
  body('visibility').optional().isIn(['college', 'city']),
  validate,
], asyncHandler(async (req, res) => {
  const map = { title: 'title', description: 'description', price: 'price', category: 'category', condition: '`condition`', negotiable: 'negotiable', is_active: 'is_active', visibility: 'visibility' };
  const sets = [];
  const params = [];
  for (const [k, col] of Object.entries(map)) {
    if (req.body[k] === undefined) continue;
    sets.push(`${col} = ?`);
    params.push(typeof req.body[k] === 'string' ? cleanText(req.body[k], 5000) : req.body[k]);
  }
  if (!sets.length) throw badRequest('Nothing to update');
  const [r] = await db.query(`UPDATE products SET ${sets.join(', ')}, updated_at = NOW() WHERE id = ?`, [...params, req.params.id]);
  if (!r.affectedRows) throw notFound('Product not found');
  await log(req, 'update_product', req.params.id, { fields: Object.keys(req.body) });
  res.json({ message: 'Product updated successfully' });
}));

router.patch('/:id/toggle', isModerator, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const [[p]] = await db.query('SELECT id, is_active, title FROM products WHERE id = ?', [req.params.id]);
  if (!p) throw notFound('Product not found');
  const next = !p.is_active;
  await db.query('UPDATE products SET is_active = ?, updated_at = NOW() WHERE id = ?', [next, p.id]);
  await log(req, next ? 'show_product' : 'hide_product', p.id, { title: p.title });
  res.json({ message: `Product ${next ? 'shown' : 'hidden'} successfully`, is_active: next });
}));

router.post('/:id/flag', isModerator, [param('id').isUUID(), body('reason').isString().trim().isLength({ min: 1, max: 255 }).withMessage('Flag reason is required'), validate], asyncHandler(async (req, res) => {
  const reason = cleanText(req.body.reason, 255);
  const [r] = await db.query('UPDATE products SET is_flagged = 1, flagged_at = NOW(), flag_reason = ? WHERE id = ?', [reason, req.params.id]);
  if (!r.affectedRows) throw notFound('Product not found');
  await log(req, 'flag_product', req.params.id, { reason });
  res.json({ message: 'Product flagged successfully' });
}));

router.post('/:id/unflag', isModerator, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const [r] = await db.query('UPDATE products SET is_flagged = 0, flagged_at = NULL, flag_reason = NULL WHERE id = ? AND is_flagged = 1', [req.params.id]);
  if (!r.affectedRows) throw notFound('Flagged product not found');
  await log(req, 'unflag_product', req.params.id);
  res.json({ message: 'Product unflagged successfully' });
}));

// Remove a listing (round 3: soft delete — same transaction as an owner delete; admins and moderators). Idempotent.
router.delete('/:id', isModerator, [param('id').isUUID(), body('reason').optional({ nullable: true }).isString().isLength({ max: 255 }), validate], asyncHandler(async (req, res) => {
  const [[p]] = await db.query('SELECT id, title, user_id FROM products WHERE id = ?', [req.params.id]);
  if (!p) throw notFound('Product not found');
  const result = await require('../../modules/marketplace/listings').softDelete(p.id, 'admin');
  if (result.deleted) {
    const reason = cleanText(req.body && req.body.reason, 255) || null;
    await log(req, 'delete_product', p.id, { title: p.title, reason });
    await require('../../modules/moderation/log').logModeration({
      actorAdminId: req.admin.id, action: 'remove_listing', targetType: 'listing', targetId: p.id, targetUserId: p.user_id, reason,
    });
    await require('../../modules/notifications/service').notify(p.user_id, {
      type: 'moderation', entityType: 'listing_removed', entityId: p.id,
      title: 'Your marketplace listing was removed', body: `"${p.title}"${reason ? ` — ${reason}` : ''}`.slice(0, 500), link: '/browse?mine=1',
    }).catch(() => {});
  }
  res.json({ message: 'Product removed', alreadyDeleted: result.alreadyDeleted });
}));

router.use(errorHandler);

module.exports = router;
