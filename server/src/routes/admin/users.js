/**
 * Admin — user accounts (round 2, round 3).
 * Shows college/city from the colleges table ("Other" colleges as typed). Round 3: the mobile number is shown MASKED
 * by default; the full number needs POST /:id/phone/reveal with a reason (audited). GET /meta/duplicate-phones lists
 * numbers shared by several accounts (counts + masked numbers; uniqueness is enforced for new numbers only). Supports changing
 * the college (same service as onboarding, byAdmin skips the cooldown), forcing re-onboarding (ends sessions),
 * suspension, community roles, and safe deletion through the same service as self-delete (never raw DELETEs).
 * The user detail never lists a user's anonymous content or aliases — that pairing is only possible via the audited
 * "Reveal author" action.
 */
const express = require('express');
const router = express.Router();
const { body, param, query } = require('express-validator');
const db = require('../../config/database');
const colleges = require('../../modules/colleges/service');
const { deleteAccount } = require('../../modules/profiles/deletion');
const { cleanText } = require('../../modules/moderation/filter');
const { maskPhone } = require('../../modules/core/phone');
const { logModeration } = require('../../modules/moderation/log');
const { asyncHandler, validate, badRequest, notFound, errorHandler } = require('../../modules/core/http');
const { authenticateAdmin, isAdmin, isSuperAdmin, logActivity } = require('../../middleware/adminAuth');

router.use(authenticateAdmin);

const log = (req, action, id, details) => logActivity(req.admin.id, action, 'user', id, details, req.ip);

async function withTransaction(fn) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await fn(conn);
    await conn.commit();
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

const USER_SELECT = `u.id, u.email, u.email_verified, u.created_at, u.last_sign_in, u.is_suspended, u.suspended_at, u.suspension_reason,
  u.deleted_at, u.onboarding_completed_at, u.college_id, u.city_id, u.college_changed_at, (u.google_sub IS NOT NULL) AS google_linked,
  u.phone, u.college_other_name, u.city_other_name,
  p.full_name, p.username, p.avatar_url, co.name AS college_name, ci.name AS city_name`;
const USER_JOINS = `LEFT JOIN profiles p ON u.id = p.user_id LEFT JOIN colleges co ON co.id = u.college_id LEFT JOIN cities ci ON ci.id = u.city_id`;

const statusOf = (u) => (u.deleted_at ? 'deleted' : u.is_suspended ? 'suspended'
  : (!u.onboarding_completed_at || !u.phone || !(u.college_id || u.college_other_name)) ? 'onboarding_pending' : 'active');

/** Never send the raw number: masked + a flag. College falls back to the "Other" text. */
const publicUser = (u) => {
  const { phone, ...rest } = u;
  return {
    ...rest, phone_masked: maskPhone(phone), has_phone: Boolean(phone),
    college_name: u.college_name || u.college_other_name || null, college_is_other: Boolean(!u.college_id && u.college_other_name),
    city_name: u.city_name || u.city_other_name || null, status: statusOf(u),
  };
};
const PENDING_SQL = '(u.onboarding_completed_at IS NULL OR u.phone IS NULL OR (u.college_id IS NULL AND u.college_other_name IS NULL))';

// GET /api/admin/users?search=&collegeId=&cityId=&status=active|suspended|onboarding_pending|deleted|all&page=&limit=
router.get('/', isAdmin, [
  query('search').optional().isString().isLength({ max: 100 }),
  query('collegeId').optional().isUUID(),
  query('cityId').optional().isUUID(),
  query('status').optional().isIn(['all', 'active', 'suspended', 'onboarding_pending', 'deleted']),
  query('sort').optional().isIn(['created_at', 'last_sign_in', 'name', 'products']),
  validate,
], asyncHandler(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
  const offset = (page - 1) * limit;
  const where = [];
  const params = [];
  if (req.query.search) {
    where.push('(u.email LIKE ? OR p.full_name LIKE ? OR co.name LIKE ? OR u.college_other_name LIKE ?)');
    params.push(`%${req.query.search}%`, `%${req.query.search}%`, `%${req.query.search}%`, `%${req.query.search}%`);
  }
  if (req.query.collegeId) { where.push('u.college_id = ?'); params.push(req.query.collegeId); }
  if (req.query.cityId) { where.push('u.city_id = ?'); params.push(req.query.cityId); }
  const status = req.query.status || 'all';
  if (status === 'deleted') where.push('u.deleted_at IS NOT NULL');
  else where.push('u.deleted_at IS NULL');
  if (status === 'active') where.push(`u.is_suspended = 0 AND NOT ${PENDING_SQL}`);
  if (status === 'suspended') where.push('u.is_suspended = 1');
  if (status === 'onboarding_pending') where.push(PENDING_SQL);
  const order = { name: 'p.full_name ASC', products: 'products_count DESC', last_sign_in: 'u.last_sign_in DESC' }[req.query.sort] || 'u.created_at DESC';
  const [users] = await db.query(
    `SELECT ${USER_SELECT}, (SELECT COUNT(*) FROM products WHERE user_id = u.id) AS products_count
     FROM users u ${USER_JOINS} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM users u ${USER_JOINS} WHERE ${where.join(' AND ')}`, params);
  res.json({
    users: users.map((u) => ({ ...publicUser(u), products_count: Number(u.products_count) })),
    pagination: { total: Number(total), page, limit, pages: Math.ceil(Number(total) / limit) },
  });
}));

// Colleges for the filter (from the colleges table, with user counts).
router.get('/meta/colleges', isAdmin, asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    `SELECT co.id, co.name, co.is_active, ci.id AS city_id, ci.name AS city_name,
            (SELECT COUNT(*) FROM users u WHERE u.college_id = co.id AND u.deleted_at IS NULL) AS users
     FROM colleges co JOIN cities ci ON ci.id = co.city_id ORDER BY ci.name, co.name`
  );
  res.json(rows.map((r) => ({ id: r.id, name: r.name, isActive: Boolean(r.is_active), cityId: r.city_id, cityName: r.city_name, users: Number(r.users) })));
}));

// Numbers used by more than one live account (masked). Existing duplicates are allowed; new signups are rejected.
router.get('/meta/duplicate-phones', isAdmin, asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    `SELECT u.phone, COUNT(*) AS accounts, GROUP_CONCAT(u.id ORDER BY u.created_at) AS ids
     FROM users u WHERE u.phone IS NOT NULL AND u.deleted_at IS NULL GROUP BY u.phone HAVING COUNT(*) > 1 ORDER BY accounts DESC LIMIT 500`
  );
  const ids = rows.flatMap((r) => r.ids.split(','));
  const [people] = ids.length ? await db.query(
    `SELECT u.id, u.email, p.full_name, u.created_at FROM users u LEFT JOIN profiles p ON p.user_id = u.id WHERE u.id IN (?)`, [ids]
  ) : [[]];
  const byId = new Map(people.map((x) => [x.id, x]));
  res.json({
    duplicates: rows.map((r) => ({
      phoneMasked: maskPhone(r.phone), accounts: Number(r.accounts),
      users: r.ids.split(',').map((id) => ({ id, email: byId.get(id)?.email, fullName: byId.get(id)?.full_name, createdAt: byId.get(id)?.created_at })),
    })),
  });
}));

// Audited reveal of the full number: reason required (>= 10 chars), written to the activity and moderation logs.
router.post('/:id/phone/reveal', isAdmin, [
  param('id').isUUID(), body('reason').isString().trim().isLength({ min: 10, max: 255 }).withMessage('Give a reason (at least 10 characters)'), validate,
], asyncHandler(async (req, res) => {
  const [[u]] = await db.query('SELECT id, phone FROM users WHERE id = ?', [req.params.id]);
  if (!u) throw notFound('User not found');
  if (!u.phone) throw badRequest('This user has not added a mobile number');
  const reason = cleanText(req.body.reason, 255);
  await log(req, 'reveal_phone', u.id, { reason });
  await logModeration({ actorAdminId: req.admin.id, action: 'reveal_phone', targetType: 'user', targetId: u.id, targetUserId: u.id, reason });
  res.json({ phone: u.phone });
}));

router.get('/:id', isAdmin, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const [[u]] = await db.query(`SELECT ${USER_SELECT} FROM users u ${USER_JOINS} WHERE u.id = ?`, [req.params.id]);
  if (!u) throw notFound('User not found');
  const [[stats]] = await db.query(
    `SELECT (SELECT COUNT(*) FROM products WHERE user_id = ?) AS products, (SELECT COUNT(*) FROM products WHERE user_id = ? AND is_active = 1) AS active_products,
            (SELECT COALESCE(SUM(view_count), 0) FROM products WHERE user_id = ?) AS views, (SELECT COUNT(*) FROM wishlist WHERE user_id = ?) AS wishlist,
            (SELECT COUNT(*) FROM tasks WHERE poster_id = ?) AS tasks_posted, (SELECT COUNT(*) FROM tasks WHERE acceptor_id = ?) AS tasks_accepted,
            (SELECT COUNT(*) FROM posts WHERE author_id = ? AND status <> 'deleted') AS posts, (SELECT COUNT(*) FROM comments WHERE author_id = ? AND status <> 'deleted') AS comments,
            (SELECT COUNT(*) FROM reports WHERE target_user_id = ?) AS reports_against`,
    Array(9).fill(u.id)
  );
  const cooldown = await colleges.cooldownDays();
  res.json({
    ...publicUser(u),
    nextSelfCollegeChange: u.college_changed_at ? new Date(new Date(u.college_changed_at).getTime() + cooldown * 86400000) : null,
    // Counts only: never a list of this user's posts/comments (they may be anonymous).
    stats: {
      productsCount: Number(stats.products), activeProducts: Number(stats.active_products), totalViews: Number(stats.views),
      wishlistCount: Number(stats.wishlist), tasksPosted: Number(stats.tasks_posted), tasksAccepted: Number(stats.tasks_accepted),
      posts: Number(stats.posts), comments: Number(stats.comments), reportsAgainst: Number(stats.reports_against),
    },
  });
}));

router.get('/:id/products', isAdmin, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const limit = Math.min(100, parseInt(req.query.limit, 10) || 50);
  const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
  const [products] = await db.query(
    `SELECT p.id, p.title, p.price, p.category, p.\`condition\`, p.images, p.is_active, p.is_flagged, p.flag_reason, p.view_count,
            p.visibility, p.created_at, co.name AS college_name
     FROM products p LEFT JOIN colleges co ON co.id = p.college_id WHERE p.user_id = ? ORDER BY p.created_at DESC LIMIT ? OFFSET ?`,
    [req.params.id, limit, offset]
  );
  const [[{ total }]] = await db.query('SELECT COUNT(*) AS total FROM products WHERE user_id = ?', [req.params.id]);
  res.json({ products, pagination: { total: Number(total), limit, offset } });
}));

// Community memberships (names of communities and the user's role; never aliases).
router.get('/:id/communities', isAdmin, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    `SELECT c.id, c.name, c.slug, c.scope_type, m.role, m.status, m.banned_until, m.timeout_until, m.joined_at
     FROM community_members m JOIN communities c ON c.id = m.community_id
     WHERE m.user_id = ? AND c.deleted_at IS NULL ORDER BY c.name`,
    [req.params.id]
  );
  res.json({ communities: rows.map((r) => ({ id: r.id, name: r.name, slug: r.slug, scopeType: r.scope_type, role: r.role, status: r.status, bannedUntil: r.banned_until, timeoutUntil: r.timeout_until, joinedAt: r.joined_at })) });
}));

// Display name only (college changes go through /college; phone and city text are no longer collected).
router.put('/:id', isAdmin, [param('id').isUUID(), body('full_name').isString().trim().isLength({ min: 1, max: 100 }), validate], asyncHandler(async (req, res) => {
  const [r] = await db.query('UPDATE profiles p JOIN users u ON u.id = p.user_id SET p.full_name = ?, p.updated_at = NOW() WHERE p.user_id = ? AND u.deleted_at IS NULL', [cleanText(req.body.full_name, 100), req.params.id]);
  if (!r.affectedRows) throw notFound('User not found');
  await log(req, 'update_user', req.params.id, { full_name: true });
  res.json({ message: 'User updated successfully' });
}));

router.post('/:id/college', isAdmin, [param('id').isUUID(), body('collegeId').isUUID(), validate], asyncHandler(async (req, res) => {
  const [[u]] = await db.query('SELECT id, college_id, deleted_at FROM users WHERE id = ?', [req.params.id]);
  if (!u || u.deleted_at) throw notFound('User not found');
  const college = await colleges.getActiveCollege(req.body.collegeId);
  if (!college) throw badRequest('Choose an active college in an active city');
  if (u.college_id === college.id) return res.json({ ok: true, unchanged: true });
  await withTransaction((conn) => colleges.assignCollege(conn, u.id, college, { byAdmin: true }));
  await log(req, 'change_user_college', u.id, { from: u.college_id, to: college.id });
  res.json({ ok: true, college: { id: college.id, name: college.name, city: college.city_name } });
}));

// Force re-onboarding: the user must pick their college again; existing sessions end (token version bump).
router.post('/:id/reonboard', isAdmin, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const [r] = await db.query('UPDATE users SET onboarding_completed_at = NULL, token_version = token_version + 1 WHERE id = ? AND deleted_at IS NULL', [req.params.id]);
  if (!r.affectedRows) throw notFound('User not found');
  await log(req, 'force_reonboarding', req.params.id);
  res.json({ ok: true });
}));

router.post('/:id/suspend', isAdmin, [param('id').isUUID(), body('reason').optional({ nullable: true }).isString().isLength({ max: 255 }), validate], asyncHandler(async (req, res) => {
  const [[u]] = await db.query('SELECT id, is_suspended, deleted_at FROM users WHERE id = ?', [req.params.id]);
  if (!u || u.deleted_at) throw notFound('User not found');
  if (u.is_suspended) throw badRequest('User is already suspended');
  const reason = cleanText(req.body.reason, 255) || null;
  await db.query('UPDATE users SET is_suspended = 1, suspended_at = NOW(), suspension_reason = ?, token_version = token_version + 1 WHERE id = ?', [reason, u.id]);
  await db.query('UPDATE products SET is_active = 0 WHERE user_id = ?', [u.id]);
  await log(req, 'suspend_user', u.id, { reason });
  res.json({ message: 'User suspended successfully' });
}));

router.post('/:id/activate', isAdmin, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const [[u]] = await db.query('SELECT id, is_suspended, deleted_at FROM users WHERE id = ?', [req.params.id]);
  if (!u || u.deleted_at) throw notFound('User not found');
  if (!u.is_suspended) throw badRequest('User is not suspended');
  await db.query('UPDATE users SET is_suspended = 0, suspended_at = NULL, suspension_reason = NULL WHERE id = ?', [u.id]);
  await log(req, 'activate_user', u.id);
  res.json({ message: 'User activated successfully' });
}));

// Safe delete: same service as self-delete (anonymises content, removes personal data, ends sessions).
router.delete('/:id', isSuperAdmin, [param('id').isUUID(), body('deleteContent').optional().isBoolean(), validate], asyncHandler(async (req, res) => {
  const [[u]] = await db.query('SELECT id, deleted_at FROM users WHERE id = ?', [req.params.id]);
  if (!u) throw notFound('User not found');
  if (u.deleted_at) throw badRequest('This account is already deleted');
  const result = await deleteAccount(u.id, { deleteContent: Boolean(req.body && req.body.deleteContent) });
  await log(req, 'delete_user', u.id, { deleteContent: Boolean(req.body && req.body.deleteContent) });
  res.json({ message: 'User deleted successfully', ...result });
}));

router.use(errorHandler);

module.exports = router;
