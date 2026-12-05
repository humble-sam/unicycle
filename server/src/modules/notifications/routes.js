const express = require('express');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const { body, param } = require('express-validator');
const db = require('../../config/database');
const push = require('./push');
const { TYPES } = require('./service');
const { requireUser } = require('../core/auth');
const { asyncHandler, validate, clampInt, notFound } = require('../core/http');

const router = express.Router();
router.use(requireUser);

// GET /api/notifications?before=<id>&limit=
router.get('/', asyncHandler(async (req, res) => {
  const limit = clampInt(req.query.limit, { min: 1, max: 50, fallback: 20 });
  const before = clampInt(req.query.before, { min: 0, max: Number.MAX_SAFE_INTEGER, fallback: 0 });
  const params = [req.user.id];
  let where = 'n.user_id = ? AND n.hidden_at IS NULL';
  if (before) { where += ' AND n.id < ?'; params.push(before); }
  if (req.query.unread === '1') where += ' AND n.read_at IS NULL';
  const [rows] = await db.query(
    `SELECT n.id, n.type, n.title, n.body, n.link, n.read_at, n.created_at, n.community_id
     FROM notifications n
     WHERE ${where} ORDER BY n.id DESC LIMIT ?`,
    [...params, limit]
  );
  const [[{ unread }]] = await db.query(
    'SELECT COUNT(*) AS unread FROM notifications WHERE user_id = ? AND read_at IS NULL AND hidden_at IS NULL', [req.user.id]
  );
  res.json({ notifications: rows.map((r) => ({ ...r, id: Number(r.id) })), unread: Number(unread) });
}));

router.get('/unread-count', asyncHandler(async (req, res) => {
  const [[{ unread }]] = await db.query(
    'SELECT COUNT(*) AS unread FROM notifications WHERE user_id = ? AND read_at IS NULL AND hidden_at IS NULL', [req.user.id]
  );
  res.json({ unread: Number(unread) });
}));

router.post('/read', [body('ids').optional().isArray({ max: 200 }), validate], asyncHandler(async (req, res) => {
  if (Array.isArray(req.body.ids) && req.body.ids.length) {
    const ids = req.body.ids.map((i) => parseInt(i, 10)).filter(Number.isFinite);
    if (ids.length) {
      await db.query('UPDATE notifications SET read_at = NOW() WHERE user_id = ? AND id IN (?) AND read_at IS NULL', [req.user.id, ids]);
    }
  } else {
    await db.query('UPDATE notifications SET read_at = NOW() WHERE user_id = ? AND read_at IS NULL', [req.user.id]);
  }
  res.json({ ok: true });
}));

// ---- Preferences ----
router.get('/preferences', asyncHandler(async (req, res) => {
  const [rows] = await db.query('SELECT type, in_app, push FROM notification_preferences WHERE user_id = ?', [req.user.id]);
  const map = Object.fromEntries(rows.map((r) => [r.type, { inApp: !!r.in_app, push: !!r.push }]));
  res.json({
    preferences: TYPES.map((t) => ({ type: t, inApp: map[t] ? map[t].inApp : true, push: map[t] ? map[t].push : true })),
    push: { configured: push.isConfigured(), publicKey: push.publicKey() },
  });
}));

router.put('/preferences', [
  body('preferences').isArray({ max: 20 }),
  body('preferences.*.type').isIn(TYPES),
  body('preferences.*.inApp').isBoolean(),
  body('preferences.*.push').isBoolean(),
  validate,
], asyncHandler(async (req, res) => {
  for (const p of req.body.preferences) {
    await db.query(
      `INSERT INTO notification_preferences (user_id, type, in_app, push) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE in_app = VALUES(in_app), push = VALUES(push)`,
      [req.user.id, p.type, p.inApp ? 1 : 0, p.push ? 1 : 0]
    );
  }
  res.json({ ok: true });
}));

// ---- Web Push subscriptions (registered only after an explicit user click in the UI) ----
router.post('/push/subscribe', [
  body('endpoint').isURL({ protocols: ['https'], require_protocol: true }).isLength({ max: 1000 }),
  body('keys.p256dh').isString().isLength({ min: 10, max: 255 }),
  body('keys.auth').isString().isLength({ min: 8, max: 255 }),
  validate,
], asyncHandler(async (req, res) => {
  if (!push.isConfigured()) return res.status(503).json({ error: 'Push notifications are not configured on this server', code: 'push_not_configured' });
  const { endpoint, keys } = req.body;
  const hash = crypto.createHash('sha256').update(endpoint).digest('hex');
  await db.query(
    `INSERT INTO push_subscriptions (id, user_id, endpoint_hash, endpoint, p256dh, auth, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), p256dh = VALUES(p256dh), auth = VALUES(auth)`,
    [uuidv4(), req.user.id, hash, endpoint, keys.p256dh, keys.auth, String(req.headers['user-agent'] || '').slice(0, 255)]
  );
  res.status(201).json({ ok: true });
}));

router.post('/push/unsubscribe', [body('endpoint').isString().isLength({ max: 1000 }), validate], asyncHandler(async (req, res) => {
  const hash = crypto.createHash('sha256').update(req.body.endpoint).digest('hex');
  await db.query('DELETE FROM push_subscriptions WHERE endpoint_hash = ? AND user_id = ?', [hash, req.user.id]);
  res.json({ ok: true });
}));

router.delete('/:id', [param('id').isInt({ min: 1 }), validate], asyncHandler(async (req, res) => {
  const [r] = await db.query('DELETE FROM notifications WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!r.affectedRows) throw notFound();
  res.json({ ok: true });
}));

module.exports = router;
