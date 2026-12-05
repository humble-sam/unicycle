/**
 * Platform admin — cities and colleges (round 2, section 3).
 * Colleges belong to a city; the signup dropdown shows active colleges in active cities that have a city community.
 * Seeded colleges start with needs_review = 1 and are approved here. Rows that are referenced (users, communities,
 * listings, tasks, colleges) are never deleted — deactivate them instead.
 */
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { body, param, query } = require('express-validator');
const db = require('../../config/database');
const eligibility = require('../communities/eligibility');
const { isAdmin, isModerator } = require('../../middleware/adminAuth');
const { cleanText } = require('../moderation/filter');
const { asyncHandler, validate, badRequest, notFound, conflict } = require('../core/http');
const { audit, slugify, withTransaction, num } = require('./shared');

const router = express.Router();

// ---- Cities --------------------------------------------------------------------------------------

router.get('/cities', isModerator, asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    `SELECT ci.*, (SELECT COUNT(*) FROM colleges co WHERE co.city_id = ci.id) AS colleges,
            (SELECT COUNT(*) FROM users u WHERE u.city_id = ci.id AND u.deleted_at IS NULL) AS users,
            (SELECT COUNT(*) FROM communities c WHERE c.city_id = ci.id AND c.scope_type = 'city' AND c.deleted_at IS NULL AND c.archived_at IS NULL) AS city_communities
     FROM cities ci ORDER BY ci.name`
  );
  res.json({
    cities: rows.map((c) => ({
      id: c.id, name: c.name, slug: c.slug, isActive: Boolean(c.is_active), colleges: num(c.colleges), users: num(c.users),
      hasCityCommunity: num(c.city_communities) > 0, createdAt: c.created_at,
    })),
  });
}));

router.post('/cities', isAdmin, [body('name').isString().trim().isLength({ min: 2, max: 100 }), body('slug').optional().matches(/^[a-z0-9-]{2,60}$/), validate], asyncHandler(async (req, res) => {
  const id = uuidv4();
  const name = cleanText(req.body.name, 100);
  try {
    await db.query('INSERT INTO cities (id, name, slug) VALUES (?, ?, ?)', [id, name, req.body.slug || slugify(name)]);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw conflict('A city with that slug already exists');
    throw err;
  }
  await audit(req, 'create_city', 'city', id, { name });
  res.status(201).json({ id });
}));

router.patch('/cities/:id', isAdmin, [param('id').isUUID(), body('name').optional().isString().trim().isLength({ min: 2, max: 100 }), body('isActive').optional().isBoolean(), validate], asyncHandler(async (req, res) => {
  const sets = [];
  const params = [];
  if (req.body.name !== undefined) { sets.push('name = ?'); params.push(cleanText(req.body.name, 100)); }
  if (req.body.isActive !== undefined) { sets.push('is_active = ?'); params.push(req.body.isActive ? 1 : 0); }
  if (!sets.length) throw badRequest('Nothing to update');
  const [r] = await db.query(`UPDATE cities SET ${sets.join(', ')} WHERE id = ?`, [...params, req.params.id]);
  if (!r.affectedRows) throw notFound('City not found');
  await audit(req, 'update_city', 'city', req.params.id, req.body);
  res.json({ ok: true });
}));

router.delete('/cities/:id', isAdmin, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const [[refs]] = await db.query(
    `SELECT (SELECT COUNT(*) FROM colleges WHERE city_id = ?) AS colleges, (SELECT COUNT(*) FROM users WHERE city_id = ?) AS users,
            (SELECT COUNT(*) FROM communities WHERE city_id = ?) AS communities, (SELECT COUNT(*) FROM tasks WHERE city_id = ?) AS tasks,
            (SELECT COUNT(*) FROM products WHERE city_id = ?) AS listings`,
    Array(5).fill(req.params.id)
  );
  const used = Object.entries(refs).filter(([, n]) => num(n) > 0).map(([k, n]) => `${num(n)} ${k}`);
  if (used.length) throw conflict(`This city is in use (${used.join(', ')}). Deactivate it instead.`, 'in_use');
  const [r] = await db.query('DELETE FROM cities WHERE id = ?', [req.params.id]);
  if (!r.affectedRows) throw notFound('City not found');
  await audit(req, 'delete_city', 'city', req.params.id);
  res.json({ ok: true });
}));

// ---- Colleges ------------------------------------------------------------------------------------

router.get('/colleges', isModerator, [
  query('cityId').optional().isUUID(),
  query('q').optional().isString().isLength({ max: 100 }),
  query('needsReview').optional().isIn(['0', '1']),
  query('active').optional().isIn(['0', '1']),
  validate,
], asyncHandler(async (req, res) => {
  const where = ['1=1'];
  const params = [];
  if (req.query.cityId) { where.push('co.city_id = ?'); params.push(req.query.cityId); }
  if (req.query.q) { where.push('co.name LIKE ?'); params.push(`%${req.query.q}%`); }
  if (req.query.needsReview) { where.push('co.needs_review = ?'); params.push(Number(req.query.needsReview)); }
  if (req.query.active) { where.push('co.is_active = ?'); params.push(Number(req.query.active)); }
  const [rows] = await db.query(
    `SELECT co.*, ci.name AS city_name,
            (SELECT COUNT(*) FROM users u WHERE u.college_id = co.id AND u.deleted_at IS NULL) AS users,
            (SELECT COUNT(*) FROM communities c WHERE c.college_id = co.id AND c.deleted_at IS NULL) AS communities
     FROM colleges co JOIN cities ci ON ci.id = co.city_id
     WHERE ${where.join(' AND ')} ORDER BY co.needs_review DESC, ci.name, co.name LIMIT 1000`,
    params
  );
  res.json({
    colleges: rows.map((c) => ({
      id: c.id, name: c.name, slug: c.slug, cityId: c.city_id, cityName: c.city_name, isActive: Boolean(c.is_active),
      needsReview: Boolean(c.needs_review), users: num(c.users), communities: num(c.communities), createdAt: c.created_at,
    })),
  });
}));

const nameTaken = (err) => err.code === 'ER_DUP_ENTRY' && conflict('That college already exists in this city (or the slug is taken)');

router.post('/colleges', isAdmin, [
  body('name').isString().trim().isLength({ min: 2, max: 255 }),
  body('cityId').isUUID(),
  body('needsReview').optional().isBoolean(),
  validate,
], asyncHandler(async (req, res) => {
  const [[city]] = await db.query('SELECT id, slug FROM cities WHERE id = ?', [req.body.cityId]);
  if (!city) throw badRequest('City not found');
  const id = uuidv4();
  const name = cleanText(req.body.name, 255);
  try {
    await db.query('INSERT INTO colleges (id, city_id, name, slug, needs_review) VALUES (?, ?, ?, ?, ?)',
      [id, city.id, name, `${slugify(name, 100)}-${city.slug}`.slice(0, 120), req.body.needsReview ? 1 : 0]);
  } catch (err) {
    throw nameTaken(err) || err;
  }
  await audit(req, 'create_college', 'college', id, { name, cityId: city.id });
  res.status(201).json({ id });
}));

router.patch('/colleges/:id', isAdmin, [
  param('id').isUUID(),
  body('name').optional().isString().trim().isLength({ min: 2, max: 255 }),
  body('cityId').optional().isUUID(),
  body('isActive').optional().isBoolean(),
  body('needsReview').optional().isBoolean(),
  validate,
], asyncHandler(async (req, res) => {
  const [[college]] = await db.query('SELECT id, city_id, name FROM colleges WHERE id = ?', [req.params.id]);
  if (!college) throw notFound('College not found');
  const sets = [];
  const params = [];
  const name = req.body.name !== undefined ? cleanText(req.body.name, 255) : null;
  if (name) { sets.push('name = ?'); params.push(name); }
  if (req.body.isActive !== undefined) { sets.push('is_active = ?'); params.push(req.body.isActive ? 1 : 0); }
  if (req.body.needsReview !== undefined) { sets.push('needs_review = ?'); params.push(req.body.needsReview ? 1 : 0); }
  const moveCity = req.body.cityId && req.body.cityId !== college.city_id;
  if (moveCity) {
    const [[city]] = await db.query('SELECT id FROM cities WHERE id = ?', [req.body.cityId]);
    if (!city) throw badRequest('City not found');
    sets.push('city_id = ?'); params.push(city.id);
  }
  if (!sets.length) throw badRequest('Nothing to update');
  let movedUsers = 0;
  try {
    await withTransaction(async (conn) => {
      await conn.query(`UPDATE colleges SET ${sets.join(', ')} WHERE id = ?`, [...params, college.id]);
      if (name && name !== college.name) await conn.query('UPDATE profiles p JOIN users u ON u.id = p.user_id SET p.college = ? WHERE u.college_id = ?', [name, college.id]);
      if (moveCity) {
        // City mapping changed: everything scoped to this college follows it. Memberships are never removed.
        const city = req.body.cityId;
        await conn.query('UPDATE users SET city_id = ? WHERE college_id = ?', [city, college.id]);
        await conn.query('UPDATE products SET city_id = ? WHERE college_id = ?', [city, college.id]);
        await conn.query('UPDATE tasks SET city_id = ? WHERE college_id = ?', [city, college.id]);
        await conn.query(`UPDATE communities SET city_id = ? WHERE college_id = ? AND scope_type = 'college'`, [city, college.id]);
        const [users] = await conn.query('SELECT id FROM users WHERE college_id = ? AND deleted_at IS NULL', [college.id]);
        for (const u of users) await eligibility.autoJoin(conn, u.id);
        movedUsers = users.length;
      }
    });
  } catch (err) {
    throw nameTaken(err) || err;
  }
  await audit(req, 'update_college', 'college', college.id, { ...req.body, movedUsers });
  res.json({ ok: true, movedUsers });
}));

router.post('/colleges/:id/approve', isAdmin, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const [r] = await db.query('UPDATE colleges SET needs_review = 0 WHERE id = ?', [req.params.id]);
  if (!r.affectedRows) throw notFound('College not found');
  await audit(req, 'approve_college', 'college', req.params.id);
  res.json({ ok: true });
}));

router.delete('/colleges/:id', isAdmin, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const [[refs]] = await db.query(
    `SELECT (SELECT COUNT(*) FROM users WHERE college_id = ?) AS users, (SELECT COUNT(*) FROM communities WHERE college_id = ?) AS communities,
            (SELECT COUNT(*) FROM tasks WHERE college_id = ?) AS tasks, (SELECT COUNT(*) FROM products WHERE college_id = ?) AS listings`,
    Array(4).fill(req.params.id)
  );
  const used = Object.entries(refs).filter(([, n]) => num(n) > 0).map(([k, n]) => `${num(n)} ${k}`);
  if (used.length) throw conflict(`This college is in use (${used.join(', ')}). Deactivate it instead.`, 'in_use');
  const [r] = await db.query('DELETE FROM colleges WHERE id = ?', [req.params.id]);
  if (!r.affectedRows) throw notFound('College not found');
  await audit(req, 'delete_college', 'college', req.params.id);
  res.json({ ok: true });
}));

module.exports = { router };
