/**
 * Unified Messages inbox (round 3, change 4) — WhatsApp-style, one list sorted by latest activity:
 *   - my one-to-one DMs (including message requests, flagged), and
 *   - the group chat of every community I have joined (one entry per community).
 *
 *   GET /api/inbox?filter=all|dms|groups&q=     q searches conversation names and message text I may read
 *   GET /api/inbox/unread                         { dms, groups, requests, total } for the tab badge
 *
 * A group entry is NOT a copy: it points at the community's one chat channel (same messages, same read state in
 * channel_reads, same mute). Membership is checked live: leaving a community removes its entry; banned members
 * and archived communities never appear. There is no way to create, rename or delete a group (no such endpoint).
 * Group entries never list members — only the member count — and authors appear exactly as they chose.
 */
const express = require('express');
const { query } = require('express-validator');
const db = require('../../config/database');
const msgs = require('./messages');
const { listConversations } = require('./dms');
const { requireUser } = require('../core/auth');
const { asyncHandler, validate } = require('../core/http');

const router = express.Router();
router.use(requireUser);

/** One row per joined live community that has a chat: channel id, community, unread, mute, last message id. */
async function myGroupChats(userId) {
  const [rows] = await db.query(
    `SELECT c.id AS community_id, c.slug, c.name, c.icon, c.accent, c.member_count, c.allow_anonymous,
            ch.id AS channel_id, ch.created_at AS channel_created_at,
            COALESCE(cr.last_read_message_id, 0) AS last_read, cr.muted_until, cr.notify_level,
            (SELECT MAX(m.id) FROM messages m WHERE m.channel_id = ch.id AND m.deleted_at IS NULL) AS last_id
     FROM community_members cm
     JOIN communities c ON c.id = cm.community_id AND c.deleted_at IS NULL AND c.archived_at IS NULL
     JOIN channels ch ON ch.id = (
       SELECT x.id FROM channels x WHERE x.community_id = c.id AND x.deleted_at IS NULL AND x.archived_at IS NULL
       ORDER BY x.slug = 'general' DESC, x.position LIMIT 1)
     LEFT JOIN channel_reads cr ON cr.channel_id = ch.id AND cr.user_id = cm.user_id
     WHERE cm.user_id = ? AND (cm.status = 'active' OR (cm.status = 'banned' AND cm.banned_until IS NOT NULL AND cm.banned_until <= NOW()))`,
    [userId]
  );
  if (!rows.length) return [];
  // Unread: messages after my read marker, not mine, not deleted, not from people I blocked.
  const [unread] = await db.query(
    `SELECT m.channel_id, COUNT(*) AS n FROM messages m
     LEFT JOIN channel_reads cr ON cr.channel_id = m.channel_id AND cr.user_id = ?
     WHERE m.channel_id IN (?) AND m.id > COALESCE(cr.last_read_message_id, 0) AND m.author_id <> ? AND m.deleted_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_id = ? AND b.blocked_id = m.author_id)
     GROUP BY m.channel_id`,
    [userId, rows.map((r) => r.channel_id), userId, userId]
  );
  const unreadMap = new Map(unread.map((u) => [u.channel_id, Number(u.n)]));
  const lastIds = rows.map((r) => r.last_id).filter(Boolean);
  const lastMap = new Map();
  if (lastIds.length) {
    const [lm] = await db.query(`SELECT ${msgs.MESSAGE_SELECT} FROM messages m ${msgs.MESSAGE_JOIN} WHERE m.id IN (?)`, [lastIds]);
    const serialized = await msgs.serialize(lm, userId);
    serialized.forEach((m, i) => lastMap.set(lm[i].channel_id, { ...m, createdAt: m.createdAt || lm[i].created_at }));
  }
  const now = Date.now();
  return rows.map((r) => {
    const last = lastMap.get(r.channel_id) || null;
    const mutedUntil = r.muted_until && new Date(r.muted_until).getTime() > now ? r.muted_until : null;
    return {
      kind: 'group',
      id: r.channel_id, // the community's one chat channel
      channelId: r.channel_id,
      community: { id: r.community_id, slug: r.slug, name: r.name, icon: r.icon, accent: r.accent, memberCount: r.member_count },
      name: r.name,
      lastMessage: last,
      unread: Math.min(unreadMap.get(r.channel_id) || 0, 99),
      muted: Boolean(mutedUntil || r.notify_level === 'none'),
      mutedUntil,
      updatedAt: last ? last.createdAt : r.channel_created_at,
      link: `/c/${r.slug}/chat`,
    };
  });
}

async function dmEntries(user) {
  const now = Date.now();
  return (await listConversations(user, 'all')).map((c) => ({
    kind: 'dm',
    ...c,
    name: c.other ? c.other.name : 'Conversation',
    muted: Boolean(c.mutedUntil && new Date(c.mutedUntil).getTime() > now),
    link: `/messages/${c.id}`,
  }));
}

/** Entries (of the given lists) with at least one message containing `q` that the viewer can read. */
async function textMatches(q, dmIds, channelIds, userId) {
  const like = `%${String(q).replace(/[%_\\]/g, '')}%`;
  const out = new Set();
  if (dmIds.length) {
    const [r] = await db.query(
      'SELECT DISTINCT conversation_id AS id FROM messages WHERE conversation_id IN (?) AND deleted_at IS NULL AND body LIKE ? LIMIT 200',
      [dmIds, like]
    );
    r.forEach((x) => out.add(x.id));
  }
  if (channelIds.length) {
    const [r] = await db.query(
      `SELECT DISTINCT m.channel_id AS id FROM messages m WHERE m.channel_id IN (?) AND m.deleted_at IS NULL AND m.body LIKE ?
         AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_id = ? AND b.blocked_id = m.author_id) LIMIT 200`,
      [channelIds, like, userId]
    );
    r.forEach((x) => out.add(x.id));
  }
  return out;
}

router.get('/', [
  query('filter').optional().isIn(['all', 'dms', 'groups']),
  query('q').optional().isString().isLength({ max: 100 }),
  validate,
], asyncHandler(async (req, res) => {
  const filter = req.query.filter || 'all';
  const [dms, groups] = await Promise.all([
    filter === 'groups' ? [] : dmEntries(req.user),
    filter === 'dms' ? [] : myGroupChats(req.user.id),
  ]);
  let items = [...dms, ...groups];
  const q = (req.query.q || '').trim();
  if (q) {
    const lower = q.toLowerCase();
    const hits = await textMatches(q, dms.map((d) => d.id), groups.map((g) => g.channelId), req.user.id);
    items = items.filter((i) => (i.name || '').toLowerCase().includes(lower) || hits.has(i.kind === 'group' ? i.channelId : i.id))
      .map((i) => ({ ...i, matchedText: hits.has(i.kind === 'group' ? i.channelId : i.id) }));
  }
  items.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  res.json({ items, filter });
}));

router.get('/unread', asyncHandler(async (req, res) => {
  const [dms, groups] = await Promise.all([dmEntries(req.user), myGroupChats(req.user.id)]);
  const dmUnread = dms.filter((d) => !d.isRequest).reduce((n, d) => n + d.unread, 0);
  const requests = dms.filter((d) => d.isRequest).length;
  // Muted groups do not count towards the badge (like WhatsApp).
  const groupUnread = groups.filter((g) => !g.muted).reduce((n, g) => n + g.unread, 0);
  res.json({ dms: Math.min(dmUnread, 99), groups: Math.min(groupUnread, 99), requests, total: Math.min(dmUnread + groupUnread + requests, 99) });
}));

module.exports = { router, myGroupChats };
