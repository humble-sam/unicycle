/**
 * Community chat (round 2: one WhatsApp-style text chat per community) + message-level actions shared with DMs.
 *   GET  /api/channels/:id                      chat info + my identity (alias / display name / default mode)
 *   GET  /api/channels/:id/messages?before|after|q
 *   POST /api/channels/:id/messages             {body, replyToId?, mode?: anonymous|real}
 *   POST /api/channels/:id/read                 {messageId}
 *   PUT  /api/channels/:id/notifications        {level, mutedHours}   (mute)
 *   GET  /api/channels/unread/summary
 *   GET/PATCH/DELETE /api/messages/:id, POST/DELETE /api/messages/:id/reactions
 * Removed: attachments, GIFs, voice, threads, pins, forwarding, link previews, named mentions.
 */
const express = require('express');
const { body, param, query } = require('express-validator');
const db = require('../../config/database');
const access = require('../communities/access');
const identity = require('../identity');
const bus = require('../realtime/bus');
const msgs = require('./messages');
const { blockedUserIds } = require('../posts/service');
const { cleanText, assertAllowed } = require('../moderation/filter');
const { logModeration } = require('../moderation/log');
const { notify } = require('../notifications/service');
const { truncate } = require('../core/text');
const { requireUser, optionalUser } = require('../core/auth');
const { messageLimiter } = require('../core/limits');
const { asyncHandler, validate, badRequest, forbidden, notFound, clampInt, tooMany } = require('../core/http');

const channels = express.Router();
const messages = express.Router();

const EMOJI_RE = /^(\p{Extended_Pictographic}|\p{Emoji_Presentation}|\p{Regional_Indicator}|[‍️\u{1F3FB}-\u{1F3FF}])+$/u;

const listValidators = [
  query('before').optional().isInt({ min: 1 }), query('after').optional().isInt({ min: 1 }),
  query('q').optional().isString().isLength({ max: 100 }), query('limit').optional().isInt({ min: 1, max: 100 }),
];

const listOpts = (q) => ({
  before: q.before ? Number(q.before) : null,
  after: q.after ? Number(q.after) : null,
  q: q.q ? String(q.q) : null,
  limit: clampInt(q.limit, { min: 1, max: 100, fallback: 50 }),
});

/** The viewer's identity in a community: what the composer chip shows, plus handles to recognise own messages. */
async function myCommunityIdentity(communityId, userId) {
  const me = await identity.composerIdentity('community', communityId, userId);
  return {
    ...me,
    handles: {
      anonymous: identity.handleFor('community', communityId, userId, 'anonymous', me.alias),
      real: identity.handleFor('community', communityId, userId, 'real'),
    },
  };
}

// ---- Chat ---------------------------------------------------------------------------------------

channels.get('/unread/summary', requireUser, asyncHandler(async (req, res) => {
  const [rows] = await db.query(
    `SELECT ch.id AS channel_id, ch.community_id,
       (SELECT COUNT(*) FROM messages m WHERE m.channel_id = ch.id AND m.deleted_at IS NULL AND m.thread_root_id IS NULL
          AND m.author_id <> ? AND m.id > COALESCE(cr.last_read_message_id, 0)) AS unread
     FROM channels ch
     JOIN community_members cm ON cm.community_id = ch.community_id AND cm.user_id = ? AND cm.status = 'active'
     LEFT JOIN channel_reads cr ON cr.channel_id = ch.id AND cr.user_id = ?
     WHERE ch.deleted_at IS NULL AND ch.archived_at IS NULL AND ch.type <> 'voice'`,
    [req.user.id, req.user.id, req.user.id]
  );
  res.json({ unread: rows.filter((r) => Number(r.unread) > 0).map((r) => ({ channelId: r.channel_id, communityId: r.community_id, count: Math.min(Number(r.unread), 99) })) });
}));

channels.get('/:id', optionalUser, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const { channel, community, channelAccess, access: a } = await access.requireChannelRead(req.params.id, req.user);
  let read = null;
  let me = null;
  if (req.user) {
    const [[r]] = await db.query('SELECT last_read_message_id, muted_until, notify_level FROM channel_reads WHERE channel_id = ? AND user_id = ?', [channel.id, req.user.id]);
    read = r ? { lastReadMessageId: Number(r.last_read_message_id), mutedUntil: r.muted_until, notifyLevel: r.notify_level } : null;
    me = { ...(await myCommunityIdentity(community.id, req.user.id)), typingToken: identity.opaque('typing', `channel:${channel.id}`, req.user.id) };
  }
  res.json({
    channel: { id: channel.id, name: 'Group chat', canWrite: channelAccess.canWrite, canModerate: a.canModerate, slowmodeSeconds: channel.slowmode_seconds },
    community: { id: community.id, slug: community.slug, name: community.name, accent: community.accent, memberCount: community.member_count },
    read,
    me,
  });
}));

channels.get('/:id/messages', optionalUser, [param('id').isUUID(), ...listValidators, validate], asyncHandler(async (req, res) => {
  const { channel } = await access.requireChannelRead(req.params.id, req.user);
  const blocked = await blockedUserIds(req.user && req.user.id);
  res.json(await msgs.listMessages({ channelId: channel.id }, { ...listOpts(req.query), excludeAuthors: [...blocked] }, req.user && req.user.id));
}));

const lastSent = new Map(); // slowmode bookkeeping: `${channel}|${user}` -> ms

channels.post('/:id/messages', requireUser, messageLimiter, [
  param('id').isUUID(),
  body('body').isString().isLength({ min: 1, max: 4000 }).withMessage('Message must be 1–4,000 characters'),
  body('replyToId').optional({ nullable: true }).isInt({ min: 1 }),
  body('mode').optional().isIn(identity.MODES),
  validate,
], asyncHandler(async (req, res) => {
  msgs.assertTextOnly(req.body);
  const { channel, community, access: a } = await access.requireChannelWrite(req.params.id, req.user);
  if (channel.slowmode_seconds && !a.canModerate) {
    const key = `${channel.id}|${req.user.id}`;
    const wait = channel.slowmode_seconds * 1000 - (Date.now() - (lastSent.get(key) || 0));
    if (wait > 0) throw tooMany(`Slowmode is on — wait ${Math.ceil(wait / 1000)}s`);
    lastSent.set(key, Date.now());
  }
  const text = cleanText(req.body.body, 4000);
  await assertAllowed([text], community.id);
  const [[prof]] = await db.query('SELECT default_identity_mode FROM profiles WHERE user_id = ?', [req.user.id]);
  const mode = identity.normalizeMode(req.body.mode, prof.default_identity_mode);
  const alias = mode === 'anonymous' ? (await identity.getAlias('community', community.id, req.user.id)).alias : null;
  const message = await msgs.createMessage({ channelId: channel.id }, req.user.id, { body: text, replyToId: req.body.replyToId, mode, alias });
  if (message.replyTo) notifyReply({ channel, community, authorId: req.user.id, message }).catch(() => {});
  res.status(201).json({ message });
}));

async function notifyReply({ channel, community, authorId, message }) {
  const [[orig]] = await db.query('SELECT author_id FROM messages WHERE id = ?', [message.replyTo.id]);
  if (!orig || orig.author_id === authorId) return;
  const ctx = await access.requireChannelRead(channel.id, { id: orig.author_id }).catch(() => null);
  if (!ctx) return;
  const [[r]] = await db.query('SELECT muted_until, notify_level FROM channel_reads WHERE channel_id = ? AND user_id = ?', [channel.id, orig.author_id]);
  if (r && (r.notify_level === 'none' || (r.muted_until && new Date(r.muted_until) > new Date()))) return;
  await notify(orig.author_id, {
    type: 'reply', actorId: authorId, communityId: community.id, entityType: 'message', entityId: String(message.id),
    title: `New reply in ${community.name} chat`, body: truncate(message.body || '', 140), link: `/c/${community.slug}/chat?m=${message.id}`,
  });
}

channels.post('/:id/read', requireUser, [param('id').isUUID(), body('messageId').isInt({ min: 0 }), validate], asyncHandler(async (req, res) => {
  const { channel } = await access.requireChannelRead(req.params.id, req.user);
  await db.query(
    `INSERT INTO channel_reads (channel_id, user_id, last_read_message_id) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE last_read_message_id = GREATEST(COALESCE(last_read_message_id, 0), VALUES(last_read_message_id))`,
    [channel.id, req.user.id, req.body.messageId]
  );
  res.json({ ok: true });
}));

channels.put('/:id/notifications', requireUser, [
  param('id').isUUID(), body('level').optional().isIn(['all', 'mentions', 'none']), body('mutedHours').optional({ nullable: true }).isInt({ min: 0, max: 24 * 365 }), validate,
], asyncHandler(async (req, res) => {
  const { channel } = await access.requireChannelRead(req.params.id, req.user);
  const hours = req.body.mutedHours;
  await db.query(
    `INSERT INTO channel_reads (channel_id, user_id, notify_level, muted_until) VALUES (?, ?, ?, ${hours ? 'NOW() + INTERVAL ? HOUR' : 'NULL'})
     ON DUPLICATE KEY UPDATE notify_level = VALUES(notify_level), muted_until = VALUES(muted_until)`,
    hours ? [channel.id, req.user.id, req.body.level || 'mentions', hours] : [channel.id, req.user.id, req.body.level || 'mentions']
  );
  res.json({ ok: true });
}));

// ---- Message-level actions -----------------------------------------------------------------------

/** Authorizes the viewer for the message's scope. Returns { row, scope, canModerate, community? }. */
async function authorizeMessage(id, user, { write = false } = {}) {
  const row = await msgs.loadMessage(id);
  if (!row) throw notFound('Message not found');
  if (row.channel_id) {
    const ctx = write ? await access.requireChannelWrite(row.channel_id, user) : await access.requireChannelRead(row.channel_id, user);
    return { row, scope: { channelId: row.channel_id }, canModerate: ctx.access.canModerate, community: ctx.community, channel: ctx.channel };
  }
  if (!user) throw notFound('Message not found');
  const { assertCanRead, assertCanSend } = require('./dms');
  if (write) await assertCanSend(row.conversation_id, user.id);
  else await assertCanRead(row.conversation_id, user.id);
  return { row, scope: { conversationId: row.conversation_id }, canModerate: false };
}

messages.get('/:id', optionalUser, [param('id').isInt({ min: 1 }), validate], asyncHandler(async (req, res) => {
  const { row } = await authorizeMessage(req.params.id, req.user || null);
  const [message] = await msgs.serialize([row], req.user && req.user.id);
  res.json({ message });
}));

messages.patch('/:id', requireUser, [param('id').isInt({ min: 1 }), body('body').isString().trim().isLength({ min: 1, max: 4000 }), validate], asyncHandler(async (req, res) => {
  const { row, community } = await authorizeMessage(req.params.id, req.user);
  if (row.author_id !== req.user.id) throw forbidden('You can only edit your own messages');
  if (row.deleted_at) throw badRequest('Message was deleted');
  const text = cleanText(req.body.body, 4000);
  if (community) await assertAllowed([text], community.id);
  await db.query('UPDATE messages SET body = ?, edited_at = NOW() WHERE id = ?', [text, row.id]);
  const payload = { id: Number(row.id), body: text, editedAt: new Date().toISOString() };
  await bus.publish(msgs.topicFor(row), 'message_updated', payload);
  res.json(payload);
}));

messages.delete('/:id', requireUser, [param('id').isInt({ min: 1 }), validate], asyncHandler(async (req, res) => {
  const { row, canModerate, community } = await authorizeMessage(req.params.id, req.user);
  const isAuthor = row.author_id === req.user.id;
  if (!isAuthor && !canModerate) throw forbidden('You can only delete your own messages');
  if (!row.deleted_at) {
    await db.query('UPDATE messages SET deleted_at = NOW(), pinned_at = NULL WHERE id = ?', [row.id]);
    if (!isAuthor) {
      await logModeration({ communityId: community.id, actorUserId: req.user.id, action: 'delete_message', targetType: 'message', targetId: row.id, targetUserId: row.author_id });
    }
  }
  await bus.publish(msgs.topicFor(row), 'message_deleted', { id: Number(row.id) });
  res.json({ ok: true });
}));

messages.post('/:id/reactions', requireUser, messageLimiter, [param('id').isInt({ min: 1 }), body('emoji').isString().isLength({ min: 1, max: 32 }), validate], asyncHandler(async (req, res) => {
  const { row } = await authorizeMessage(req.params.id, req.user, { write: true });
  const emoji = String(req.body.emoji);
  if (!EMOJI_RE.test(emoji)) throw badRequest('Unsupported emoji');
  if (row.deleted_at) throw badRequest('Message was deleted');
  const [[{ n }]] = await db.query('SELECT COUNT(DISTINCT emoji) AS n FROM message_reactions WHERE message_id = ?', [row.id]);
  if (n >= 20) throw badRequest('This message has too many different reactions');
  await db.query('INSERT IGNORE INTO message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?)', [row.id, req.user.id, emoji]);
  const count = await msgs.reactionCount(row.id, emoji);
  await bus.publish(msgs.topicFor(row), 'reaction', { messageId: Number(row.id), emoji, count });
  res.json({ ok: true, count, me: true });
}));

messages.delete('/:id/reactions/:emoji', requireUser, [param('id').isInt({ min: 1 }), validate], asyncHandler(async (req, res) => {
  const { row } = await authorizeMessage(req.params.id, req.user);
  const emoji = String(req.params.emoji);
  const [r] = await db.query('DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?', [row.id, req.user.id, emoji]);
  const count = await msgs.reactionCount(row.id, emoji);
  if (r.affectedRows) await bus.publish(msgs.topicFor(row), 'reaction', { messageId: Number(row.id), emoji, count });
  res.json({ ok: true, count, me: false });
}));

module.exports = { channels, messages, authorizeMessage, myCommunityIdentity };
