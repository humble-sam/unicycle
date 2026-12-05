/**
 * Platform admin — "Other" college suggestions (round 3, change 8). Mounted under /api/admin/platform.
 *
 *   GET  /college-suggestions?status=pending|converted|dismissed   grouped by normalized name, with user counts
 *   POST /college-suggestions/convert   { normalizedName, collegeId } or { normalizedName, name, cityId }
 *        → creates (or reuses) a real college, reassigns every user whose "Other" college matches, applies the
 *          auto-join rule (Unicycle General + the college community, if one exists), marks suggestions converted
 *   POST /college-suggestions/dismiss   { normalizedName }
 *
 * Users are never shown by name or email here — only counts (the suggestion text is what they typed).
 */
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { body, query } = require('express-validator');
const db = require('../../config/database');
const colleges = require('../colleges/service');
const { isAdmin, isModerator } = require('../../middleware/adminAuth');
const { cleanText } = require('../moderation/filter');
const { asyncHandler, validate, badRequest, notFound, conflict } = require('../core/http');
const { audit, slugify, withTransaction, num } = require('./shared');

const router = express.Router();

router.get('/college-suggestions', isModerator, [query('status').optional().isIn(['pending', 'converted', 'dismissed']), validate], asyncHandler(async (req, res) => {
  const status = req.query.status || 'pending';
  const [rows] = await db.query(
    `SELECT s.normalized_name, MIN(s.name) AS name, COUNT(*) AS suggestions, COUNT(DISTINCT s.user_id) AS users,
            GROUP_CONCAT(DISTINCT COALESCE(ci.name, s.city_text) ORDER BY 1 SEPARATOR ', ') AS cities,
            MIN(s.created_at) AS first_at, MAX(s.created_at) AS last_at, MAX(co.name) AS college_name
     FROM college_suggestions s LEFT JOIN cities ci ON ci.id = s.city_id LEFT JOIN colleges co ON co.id = s.college_id
     WHERE s.status = ? GROUP BY s.normalized_name ORDER BY users DESC, last_at DESC LIMIT 500`,
    [status]
  );
  const [counts] = await db.query('SELECT status, COUNT(DISTINCT normalized_name) AS n FROM college_suggestions GROUP BY status');
  res.json({
    status,
    counts: Object.fromEntries(['pending', 'converted', 'dismissed'].map((s) => [s, num((counts.find((c) => c.status === s) || {}).n)])),
    suggestions: rows.map((r) => ({
      normalizedName: r.normalized_name, name: r.name, suggestions: num(r.suggestions), users: num(r.users),
      cities: r.cities || '', firstAt: r.first_at, lastAt: r.last_at, collegeName: r.college_name || null,
    })),
  });
}));

router.post('/college-suggestions/convert', isAdmin, [
  body('normalizedName').isString().isLength({ min: 1, max: 120 }),
  body('collegeId').optional({ nullable: true }).isUUID(),
  body('name').optional({ nullable: true }).isString().trim().isLength({ min: 2, max: 255 }),
  body('cityId').optional({ nullable: true }).isUUID(),
  validate,
], asyncHandler(async (req, res) => {
  const key = req.body.normalizedName;
  const [[pending]] = await db.query(`SELECT COUNT(*) AS n FROM college_suggestions WHERE normalized_name = ? AND status = 'pending'`, [key]);
  if (!num(pending.n)) throw notFound('No pending suggestions with that name');

  let collegeId = req.body.collegeId || null;
  let created = false;
  if (!collegeId) {
    if (!req.body.name || !req.body.cityId) throw badRequest('Choose an existing college, or give a name and a city for a new one');
    const [[city]] = await db.query('SELECT id, slug FROM cities WHERE id = ?', [req.body.cityId]);
    if (!city) throw badRequest('City not found');
    const name = cleanText(req.body.name, 255);
    collegeId = uuidv4();
    try {
      await db.query('INSERT INTO colleges (id, city_id, name, slug, needs_review, is_active) VALUES (?, ?, ?, ?, 0, 1)',
        [collegeId, city.id, name, `${slugify(name, 100)}-${city.slug}`.slice(0, 120)]);
      created = true;
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') throw conflict('That college already exists in this city — pick it from the list instead');
      throw err;
    }
  }
  const college = await colleges.getActiveCollege(collegeId);
  if (!college) throw badRequest('Choose an active college in an active city');

  // Every live user whose "Other" college text matches, whether or not they are in this suggestion batch.
  const [users] = await db.query(
    'SELECT id, college_other_name FROM users WHERE college_id IS NULL AND college_other_name IS NOT NULL AND deleted_at IS NULL'
  );
  const targets = users.filter((u) => colleges.normalizeName(u.college_other_name) === key).map((u) => u.id);
  await withTransaction(async (conn) => {
    for (const uid of targets) {
      await conn.query('UPDATE users SET college_other_name = NULL, city_other_name = NULL WHERE id = ?', [uid]);
      await colleges.assignCollege(conn, uid, college, { byAdmin: true }); // auto-join General + college community
    }
    await conn.query(
      `UPDATE college_suggestions SET status = 'converted', college_id = ?, resolved_by = ?, resolved_at = NOW()
       WHERE normalized_name = ? AND status = 'pending'`,
      [college.id, req.admin.id, key]
    );
  });
  await audit(req, 'convert_college_suggestion', 'college', college.id, { normalizedName: key, created, users: targets.length });
  res.json({ ok: true, college: { id: college.id, name: college.name, city: college.city_name }, created, usersReassigned: targets.length });
}));

router.post('/college-suggestions/dismiss', isAdmin, [body('normalizedName').isString().isLength({ min: 1, max: 120 }), validate], asyncHandler(async (req, res) => {
  const [r] = await db.query(
    `UPDATE college_suggestions SET status = 'dismissed', resolved_by = ?, resolved_at = NOW() WHERE normalized_name = ? AND status = 'pending'`,
    [req.admin.id, req.body.normalizedName]
  );
  if (!r.affectedRows) throw notFound('No pending suggestions with that name');
  await audit(req, 'dismiss_college_suggestion', 'college_suggestion', null, { normalizedName: req.body.normalizedName });
  res.json({ ok: true, dismissed: r.affectedRows });
}));

module.exports = { router };
