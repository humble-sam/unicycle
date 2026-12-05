/**
 * Community events with RSVP and reminders (reminders sent by modules/jobs 1 hour before start).
 *   GET  /api/events?community=<slug>&scope=upcoming|mine|past
 *   POST /api/events                    {community, title, description, location, isOnline, startsAt, endsAt, capacity}
 *   GET  /api/events/:id
 *   PATCH /api/events/:id               creator or moderator
 *   POST /api/events/:id/cancel         creator or moderator
 *   POST /api/events/:id/rsvp           {status: going|interested|none}
 */
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { body, param, query } = require('express-validator');
const db = require('../../config/database');
const access = require('../communities/access');
const { cleanText, assertAllowed } = require('../moderation/filter');
const { notifyMany } = require('../notifications/service');
const { requireUser, optionalUser } = require('../core/auth');
const { postLimiter } = require('../core/limits');
const { asyncHandler, validate, badRequest, forbidden, notFound, pageParams } = require('../core/http');

const router = express.Router();

// Round 2: events never expose the host's identity (no ids, usernames or avatars) — only whether it is me.
const shape = (e, rsvp, viewerId) => ({
  id: e.id, title: e.title, description: e.description, location: e.location, isOnline: Boolean(e.is_online),
  startsAt: e.starts_at, endsAt: e.ends_at, capacity: e.capacity, goingCount: e.going_count, interestedCount: e.interested_count,
  status: e.status, createdAt: e.created_at,
  community: { id: e.community_id, slug: e.c_slug, name: e.c_name, accent: e.c_accent },
  host: { isMine: Boolean(viewerId && e.created_by === viewerId) },
  myRsvp: rsvp || null,
});

const SELECT = `SELECT e.*, c.slug AS c_slug, c.name AS c_name, c.accent AS c_accent
  FROM events e JOIN communities c ON c.id = e.community_id`;

async function myRsvps(ids, userId) {
  if (!userId || !ids.length) return new Map();
  const [rows] = await db.query('SELECT event_id, status FROM event_rsvps WHERE user_id = ? AND event_id IN (?)', [userId, ids]);
  return new Map(rows.map((r) => [r.event_id, r.status]));
}

router.get('/', optionalUser, [query('scope').optional().isIn(['upcoming', 'mine', 'past']), query('community').optional().isString().isLength({ max: 60 }), validate], asyncHandler(async (req, res) => {
  const { limit, offset } = pageParams(req.query);
  const where = [];
  const params = [];
  if (req.query.community) {
    const { community } = await access.requireView(req.query.community, req.user);
    where.push('e.community_id = ?'); params.push(community.id);
  } else {
    where.push(access.visibleCommunitySql('c')); params.push(...access.visibleCommunityParams(req.user));
  }
  const scope = req.query.scope || 'upcoming';
  if (scope === 'past') where.push('COALESCE(e.ends_at, e.starts_at) < NOW()');
  else where.push(`COALESCE(e.ends_at, e.starts_at) >= NOW() AND e.status = 'scheduled'`);
  if (scope === 'mine') {
    if (!req.user) return res.json({ events: [] });
    where.push('(e.created_by = ? OR EXISTS (SELECT 1 FROM event_rsvps r WHERE r.event_id = e.id AND r.user_id = ?))');
    params.push(req.user.id, req.user.id);
  }
  const [rows] = await db.query(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY e.starts_at ${scope === 'past' ? 'DESC' : 'ASC'} LIMIT ? OFFSET ?`, [...params, limit, offset]);
  const rsvps = await myRsvps(rows.map((r) => r.id), req.user && req.user.id);
  res.json({ events: rows.map((e) => shape(e, rsvps.get(e.id), req.user && req.user.id)) });
}));

const eventValidators = [
  body('title').optional().isString().trim().isLength({ min: 3, max: 200 }),
  body('description').optional({ nullable: true }).isString().isLength({ max: 5000 }),
  body('location').optional({ nullable: true }).isString().isLength({ max: 255 }),
  body('isOnline').optional().isBoolean(),
  body('startsAt').optional().isISO8601(),
  body('endsAt').optional({ nullable: true }).isISO8601(),
  body('capacity').optional({ nullable: true }).isInt({ min: 1, max: 100000 }),
];

const toSqlDate = (iso) => new Date(iso).toISOString().slice(0, 19).replace('T', ' ');

router.post('/', requireUser, postLimiter, [body('community').isString(), body('title').exists(), body('startsAt').exists(), ...eventValidators, validate], asyncHandler(async (req, res) => {
  const { community } = await access.requireParticipation(req.body.community, req.user);
  const starts = new Date(req.body.startsAt);
  if (starts.getTime() < Date.now() - 60000) throw badRequest('The event must start in the future');
  if (req.body.endsAt && new Date(req.body.endsAt) <= starts) throw badRequest('The event must end after it starts');
  const title = cleanText(req.body.title, 200);
  const description = cleanText(req.body.description, 5000);
  await assertAllowed([title, description], community.id);
  const id = uuidv4();
  await db.query(
    `INSERT INTO events (id, community_id, created_by, title, description, location, is_online, starts_at, ends_at, capacity, going_count)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    [id, community.id, req.user.id, title, description, cleanText(req.body.location, 255), req.body.isOnline ? 1 : 0,
      toSqlDate(starts), req.body.endsAt ? toSqlDate(req.body.endsAt) : null, req.body.capacity || null]
  );
  await db.query(`INSERT INTO event_rsvps (event_id, user_id, status) VALUES (?, ?, 'going')`, [id, req.user.id]);
  const [[e]] = await db.query(`${SELECT} WHERE e.id = ?`, [id]);
  res.status(201).json({ event: shape(e, 'going', req.user.id) });
}));

async function loadEvent(id, user) {
  const [[e]] = await db.query(`${SELECT} WHERE e.id = ?`, [id]);
  if (!e) throw notFound('Event not found');
  const ctx = await access.requireView(e.community_id, user);
  return { e, ...ctx };
}

router.get('/:id', optionalUser, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const { e } = await loadEvent(req.params.id, req.user);
  const rsvps = await myRsvps([e.id], req.user && req.user.id);
  // Attendees are counts only (members are never listed by name).
  res.json({ event: shape(e, rsvps.get(e.id), req.user && req.user.id) });
}));

router.patch('/:id', requireUser, [param('id').isUUID(), ...eventValidators, validate], asyncHandler(async (req, res) => {
  const { e, access: a, community } = await loadEvent(req.params.id, req.user);
  if (e.created_by !== req.user.id && !a.canModerate) throw forbidden('Only the host or a moderator can edit this event');
  const map = { title: 'title', description: 'description', location: 'location', isOnline: 'is_online', startsAt: 'starts_at', endsAt: 'ends_at', capacity: 'capacity' };
  const sets = [];
  const params = [];
  for (const [k, col] of Object.entries(map)) {
    if (req.body[k] === undefined) continue;
    let v = req.body[k];
    if (k === 'startsAt' || k === 'endsAt') v = v ? toSqlDate(v) : null;
    else if (k === 'isOnline') v = v ? 1 : 0;
    else if (typeof v === 'string') v = cleanText(v, k === 'description' ? 5000 : 255);
    sets.push(`${col} = ?`); params.push(v);
  }
  if (!sets.length) throw badRequest('Nothing to update');
  await assertAllowed([req.body.title, req.body.description], community.id);
  await db.query(`UPDATE events SET ${sets.join(', ')} WHERE id = ?`, [...params, e.id]);
  res.json({ ok: true });
}));

router.post('/:id/cancel', requireUser, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const { e, access: a, community } = await loadEvent(req.params.id, req.user);
  if (e.created_by !== req.user.id && !a.canModerate) throw forbidden('Only the host or a moderator can cancel this event');
  await db.query(`UPDATE events SET status = 'cancelled' WHERE id = ?`, [e.id]);
  const [rsvps] = await db.query('SELECT user_id FROM event_rsvps WHERE event_id = ?', [e.id]);
  await notifyMany(rsvps.map((r) => r.user_id), { type: 'event_reminder', actorId: req.user.id, communityId: community.id, entityType: 'event', entityId: e.id, title: `Cancelled: ${e.title}`, link: `/events/${e.id}` });
  res.json({ ok: true });
}));

router.post('/:id/rsvp', requireUser, [param('id').isUUID(), body('status').isIn(['going', 'interested', 'none']), validate], asyncHandler(async (req, res) => {
  const { e } = await loadEvent(req.params.id, req.user);
  await access.requireParticipation(e.community_id, req.user);
  if (e.status !== 'scheduled') throw badRequest('This event was cancelled');
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[ev]] = await conn.query('SELECT going_count, capacity FROM events WHERE id = ? FOR UPDATE', [e.id]);
    const [[existing]] = await conn.query('SELECT status FROM event_rsvps WHERE event_id = ? AND user_id = ?', [e.id, req.user.id]);
    const old = existing ? existing.status : 'none';
    const next = req.body.status;
    if (old !== next) {
      if (next === 'going' && ev.capacity && ev.going_count >= ev.capacity) throw badRequest('This event is full');
      if (next === 'none') await conn.query('DELETE FROM event_rsvps WHERE event_id = ? AND user_id = ?', [e.id, req.user.id]);
      else await conn.query('INSERT INTO event_rsvps (event_id, user_id, status) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE status = VALUES(status)', [e.id, req.user.id, next]);
      const dGoing = (next === 'going' ? 1 : 0) - (old === 'going' ? 1 : 0);
      const dInt = (next === 'interested' ? 1 : 0) - (old === 'interested' ? 1 : 0);
      await conn.query('UPDATE events SET going_count = GREATEST(going_count + ?, 0), interested_count = GREATEST(interested_count + ?, 0) WHERE id = ?', [dGoing, dInt, e.id]);
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
  const [[after]] = await db.query('SELECT going_count, interested_count FROM events WHERE id = ?', [e.id]);
  res.json({ myRsvp: req.body.status === 'none' ? null : req.body.status, goingCount: after.going_count, interestedCount: after.interested_count });
}));

module.exports = router;
