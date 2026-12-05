/**
 * Platform admin — site announcements (shown in the Joined feed, not a chat channel) and analytics.
 * Analytics are counts only: no names, aliases or user ids.
 */
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { body, param, query } = require('express-validator');
const db = require('../../config/database');
const { isAdmin, isModerator } = require('../../middleware/adminAuth');
const { cleanText } = require('../moderation/filter');
const { notifyMany } = require('../notifications/service');
const { asyncHandler, validate, notFound } = require('../core/http');
const { audit, num } = require('./shared');

const router = express.Router();

// ---- Announcements -------------------------------------------------------------------------------

router.get('/announcements', isModerator, asyncHandler(async (req, res) => {
  const [rows] = await db.query('SELECT * FROM site_announcements ORDER BY created_at DESC LIMIT 100');
  res.json({
    announcements: rows.map((a) => ({
      id: a.id, title: a.title, body: a.body, level: a.level, link: a.link, isActive: Boolean(a.is_active),
      startsAt: a.starts_at, endsAt: a.ends_at, createdAt: a.created_at,
    })),
  });
}));

const safeLink = (link) => (link && (/^\/[^/]/.test(link) || link === '/' || /^https:\/\//.test(link)) ? link : null);
const sqlDate = (v) => (v ? new Date(v).toISOString().slice(0, 19).replace('T', ' ') : null);

router.post('/announcements', isAdmin, [
  body('title').isString().trim().isLength({ min: 3, max: 200 }),
  body('body').optional({ nullable: true }).isString().isLength({ max: 1000 }),
  body('level').optional().isIn(['info', 'success', 'warning']),
  body('link').optional({ nullable: true }).isString().isLength({ max: 500 }),
  body('endsAt').optional({ nullable: true }).isISO8601(),
  body('notifyUsers').optional().isBoolean(),
  validate,
], asyncHandler(async (req, res) => {
  const id = uuidv4();
  const link = safeLink(req.body.link);
  await db.query(
    'INSERT INTO site_announcements (id, title, body, level, link, ends_at, created_by_admin) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, cleanText(req.body.title, 200), cleanText(req.body.body, 1000), req.body.level || 'info', link, sqlDate(req.body.endsAt), req.admin.id]
  );
  if (req.body.notifyUsers) {
    const [users] = await db.query('SELECT id FROM users WHERE is_suspended = 0 AND deleted_at IS NULL');
    notifyMany(users.map((u) => u.id), { type: 'announcement', title: cleanText(req.body.title, 200), body: cleanText(req.body.body, 500), link: link || '/' }).catch(() => {});
  }
  await audit(req, 'create_announcement', 'announcement', id);
  res.status(201).json({ id });
}));

router.patch('/announcements/:id', isAdmin, [
  param('id').isUUID(),
  body('isActive').optional().isBoolean(),
  body('title').optional().isString().trim().isLength({ min: 3, max: 200 }),
  body('body').optional({ nullable: true }).isString().isLength({ max: 1000 }),
  body('level').optional().isIn(['info', 'success', 'warning']),
  body('endsAt').optional({ nullable: true }).isISO8601(),
  validate,
], asyncHandler(async (req, res) => {
  const sets = [];
  const params = [];
  if (req.body.isActive !== undefined) { sets.push('is_active = ?'); params.push(req.body.isActive ? 1 : 0); }
  if (req.body.title !== undefined) { sets.push('title = ?'); params.push(cleanText(req.body.title, 200)); }
  if (req.body.body !== undefined) { sets.push('body = ?'); params.push(cleanText(req.body.body, 1000)); }
  if (req.body.level !== undefined) { sets.push('level = ?'); params.push(req.body.level); }
  if (req.body.endsAt !== undefined) { sets.push('ends_at = ?'); params.push(sqlDate(req.body.endsAt)); }
  if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
  const [r] = await db.query(`UPDATE site_announcements SET ${sets.join(', ')} WHERE id = ?`, [...params, req.params.id]);
  if (!r.affectedRows) throw notFound();
  await audit(req, 'update_announcement', 'announcement', req.params.id, req.body);
  res.json({ ok: true });
}));

// ---- Analytics -----------------------------------------------------------------------------------

router.get('/analytics', isModerator, [query('days').optional().isInt({ min: 7, max: 180 }), validate], asyncHandler(async (req, res) => {
  const days = parseInt(req.query.days, 10) || 30;
  const series = async (sql) => {
    const [rows] = await db.query(sql, [days]);
    return rows.map((r) => ({ date: r.d instanceof Date ? r.d.toISOString().slice(0, 10) : String(r.d), count: num(r.n) }));
  };
  const [[totals]] = await db.query(
    `SELECT
      (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL) AS users,
      (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL AND created_at > NOW() - INTERVAL ? DAY) AS signups,
      (SELECT COUNT(*) FROM profiles p JOIN users u ON u.id = p.user_id WHERE u.deleted_at IS NULL AND p.last_seen_at > NOW() - INTERVAL 1 DAY) AS active_day,
      (SELECT COUNT(*) FROM profiles p JOIN users u ON u.id = p.user_id WHERE u.deleted_at IS NULL AND p.last_seen_at > NOW() - INTERVAL 7 DAY) AS active_week,
      (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL AND (onboarding_completed_at IS NULL OR college_id IS NULL)) AS onboarding_pending,
      (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL AND is_suspended = 1) AS suspended,
      (SELECT COUNT(*) FROM posts WHERE status = 'published') AS posts,
      (SELECT COUNT(*) FROM comments WHERE status = 'published') AS comments,
      (SELECT COUNT(*) FROM messages WHERE deleted_at IS NULL AND channel_id IS NOT NULL) AS chat_messages,
      (SELECT COUNT(*) FROM messages WHERE deleted_at IS NULL AND conversation_id IS NOT NULL) AS direct_messages,
      (SELECT COUNT(*) FROM communities WHERE deleted_at IS NULL AND archived_at IS NULL) AS communities,
      (SELECT COUNT(*) FROM reports WHERE status = 'open') AS open_reports,
      (SELECT COUNT(*) FROM product_reports WHERE status = 'pending') AS open_listing_reports,
      (SELECT COUNT(*) FROM colleges WHERE needs_review = 1) AS colleges_needing_review,
      (SELECT COUNT(*) FROM products WHERE is_active = 1) AS active_listings`,
    [days]
  );
  const [tasksByStatus] = await db.query(`SELECT IF(removed_at IS NULL, status, 'removed') AS s, COUNT(*) AS n FROM tasks GROUP BY s`);
  const [[taskWindow]] = await db.query(
    `SELECT (SELECT COUNT(*) FROM tasks WHERE created_at > NOW() - INTERVAL ? DAY) AS posted,
            (SELECT COUNT(*) FROM tasks WHERE accepted_at > NOW() - INTERVAL ? DAY) AS accepted,
            (SELECT COUNT(*) FROM tasks WHERE completed_at > NOW() - INTERVAL ? DAY) AS completed`,
    [days, days, days]
  );
  const [listingsByScope] = await db.query(`SELECT visibility AS scope, COUNT(*) AS n FROM products WHERE is_active = 1 GROUP BY visibility`);
  const [usersByCity] = await db.query(
    `SELECT COALESCE(ci.name, 'No city (onboarding pending)') AS name, COUNT(*) AS n FROM users u LEFT JOIN cities ci ON ci.id = u.city_id
     WHERE u.deleted_at IS NULL GROUP BY ci.name ORDER BY n DESC`
  );
  const [usersByCollege] = await db.query(
    `SELECT co.name, ci.name AS city, COUNT(u.id) AS users,
            (SELECT COUNT(*) FROM products p WHERE p.college_id = co.id AND p.is_active = 1) AS listings
     FROM colleges co JOIN cities ci ON ci.id = co.city_id LEFT JOIN users u ON u.college_id = co.id AND u.deleted_at IS NULL
     GROUP BY co.id, co.name, ci.name HAVING users > 0 OR listings > 0 ORDER BY users DESC, listings DESC LIMIT 50`
  );
  const [listingsByCity] = await db.query(
    `SELECT COALESCE(ci.name, 'Unscoped') AS name, COUNT(*) AS n FROM products p LEFT JOIN cities ci ON ci.id = p.city_id
     WHERE p.is_active = 1 GROUP BY ci.name ORDER BY n DESC`
  );
  const [communities] = await db.query(
    `SELECT c.id, c.name, c.scope_type, c.member_count,
       (SELECT COUNT(*) FROM posts p WHERE p.community_id = c.id AND p.created_at > NOW() - INTERVAL ? DAY) AS posts,
       (SELECT COUNT(*) FROM messages m JOIN channels ch ON ch.id = m.channel_id WHERE ch.community_id = c.id AND m.created_at > NOW() - INTERVAL ? DAY) AS messages
     FROM communities c WHERE c.deleted_at IS NULL AND c.archived_at IS NULL ORDER BY c.member_count DESC, c.name LIMIT 30`,
    [days, days]
  );
  res.json({
    days,
    totals: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, num(v)])),
    tasks: { byStatus: Object.fromEntries(tasksByStatus.map((r) => [r.s, num(r.n)])), posted: num(taskWindow.posted), accepted: num(taskWindow.accepted), completed: num(taskWindow.completed) },
    listingsByScope: Object.fromEntries(listingsByScope.map((r) => [r.scope, num(r.n)])),
    usersByCity: usersByCity.map((r) => ({ name: r.name, count: num(r.n) })),
    usersByCollege: usersByCollege.map((r) => ({ name: r.name, city: r.city, users: num(r.users), listings: num(r.listings) })),
    listingsByCity: listingsByCity.map((r) => ({ name: r.name, count: num(r.n) })),
    communities: communities.map((c) => ({ id: c.id, name: c.name, scopeType: c.scope_type, members: num(c.member_count), posts: num(c.posts), messages: num(c.messages) })),
    signupsPerDay: await series(`SELECT DATE(created_at) AS d, COUNT(*) AS n FROM users WHERE created_at > NOW() - INTERVAL ? DAY GROUP BY d ORDER BY d`),
    postsPerDay: await series(`SELECT DATE(created_at) AS d, COUNT(*) AS n FROM posts WHERE created_at > NOW() - INTERVAL ? DAY GROUP BY d ORDER BY d`),
    commentsPerDay: await series(`SELECT DATE(created_at) AS d, COUNT(*) AS n FROM comments WHERE created_at > NOW() - INTERVAL ? DAY GROUP BY d ORDER BY d`),
    messagesPerDay: await series(`SELECT DATE(created_at) AS d, COUNT(*) AS n FROM messages WHERE created_at > NOW() - INTERVAL ? DAY GROUP BY d ORDER BY d`),
    tasksPerDay: await series(`SELECT DATE(created_at) AS d, COUNT(*) AS n FROM tasks WHERE created_at > NOW() - INTERVAL ? DAY GROUP BY d ORDER BY d`),
  });
}));

module.exports = { router };
