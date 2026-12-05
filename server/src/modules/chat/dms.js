/**
 * Direct messages (round 2): one-to-one only, anonymous-capable, started from a context (never from a directory).
 *
 *   GET  /api/conversations?box=inbox|requests      my conversations (requests = first contact from someone new)
 *   GET  /api/conversations/unread                  {inbox, requests} badge counts
 *   POST /api/conversations/start                   {context:{type: post|comment|listing|task|chat_message|freelancer, id}, mode, body}
 *   GET  /api/conversations/:id                     header: my identity banner + the other side as they chose to appear
 *   POST /api/conversations/:id/accept {mode} | /decline | /block | /reveal {confirm:true}
 *   GET/POST /api/conversations/:id/messages         text only (+ reply-to)
 *   POST /api/conversations/:id/read, PUT /:id/mute, POST /:id/leave
 *
 * Rules: one conversation per pair of accounts (dm_key); each side picks its own identity mode once (anonymous with
 * a per-conversation alias, or display name); the only allowed change is a one-way reveal (anonymous → name).
 * The target account is resolved server-side from the context, so clients never handle other users' ids.
 * Legacy group conversations are read-only. New conversations are rate-limited per user per day.
 *
 * Round 3: a DM can also start from a community group-chat message (context chat_message → chip "from <community>
 * chat"; the sender stays shown only as they appeared in the chat) and from a freelancer profile. The start logic is
 * exported as startConversation() for server-side flows such as "Invite to task".
 */
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { body, param, query } = require('express-validator');
const db = require('../../config/database');
const bus = require('../realtime/bus');
const identity = require('../identity');
const msgs = require('./messages');
const { notify } = require('../notifications/service');
const { cleanText, assertAllowed } = require('../moderation/filter');
const { truncate } = require('../core/text');
const { getSettingValue } = require('../../middleware/settings');
const { requireUser } = require('../core/auth');
const { messageLimiter } = require('../core/limits');
const { asyncHandler, validate, badRequest, forbidden, notFound, clampInt, tooMany } = require('../core/http');

const router = express.Router();
router.use(requireUser);

const PENDING_MESSAGE_LIMIT = 5; // messages an initiator may send before the request is accepted

async function blockedBetween(a, b) {
  const [rows] = await db.query(
    'SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?) LIMIT 1', [a, b, b, a]
  );
  return rows.length > 0;
}

/** Can `senderId` open a DM with `recipientId`? Returns null if allowed, or a user-facing reason (never naming anyone). */
async function dmBlockReason(senderId, recipientId) {
  if (await blockedBetween(senderId, recipientId)) return 'You cannot message this person';
  const [[p]] = await db.query(
    'SELECT p.dm_privacy, u.deleted_at, u.is_suspended FROM profiles p JOIN users u ON u.id = p.user_id WHERE p.user_id = ?', [recipientId]
  );
  if (!p || p.deleted_at || p.is_suspended) return 'You cannot message this person';
  if (p.dm_privacy === 'nobody') return 'This person is not accepting messages';
  return null;
}

async function membership(conversationId, userId) {
  const [[m]] = await db.query(
    `SELECT cm.*, c.is_group, c.read_only, c.dm_key, c.created_by FROM conversation_members cm JOIN conversations c ON c.id = cm.conversation_id
     WHERE cm.conversation_id = ? AND cm.user_id = ?`,
    [conversationId, userId]
  );
  return m || null;
}

async function otherMember(conversationId, userId) {
  const [[o]] = await db.query('SELECT * FROM conversation_members WHERE conversation_id = ? AND user_id <> ? LIMIT 1', [conversationId, userId]);
  return o || null;
}

/** Read access: a member who has not declined (declined requests disappear for the recipient). */
async function assertCanRead(conversationId, userId) {
  const m = await membership(conversationId, userId);
  if (!m || m.request_status === 'declined') throw notFound('Conversation not found');
  return m;
}

async function assertCanSend(conversationId, userId) {
  const m = await assertCanRead(conversationId, userId);
  if (m.is_group || m.read_only) throw forbidden('This conversation is read-only', 'read_only');
  if (m.request_status === 'pending') throw forbidden('Accept this message request to reply', 'request_pending');
  if (!m.identity_mode) throw badRequest('Choose how you appear in this chat first', 'mode_required');
  const other = await otherMember(conversationId, userId);
  if (!other || (await blockedBetween(userId, other.user_id))) throw forbidden('You cannot message this person', 'blocked');
  if (other.request_status === 'declined') throw forbidden('This person is not accepting your messages', 'declined');
  if (other.request_status === 'pending') {
    const [[{ n }]] = await db.query('SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? AND author_id = ?', [conversationId, userId]);
    if (n >= PENDING_MESSAGE_LIMIT) throw tooMany('Wait for this person to accept your message request');
  }
  return { m, other };
}

/** Resolve a context to its owner (server-side) after checking the viewer may see it. */
async function resolveContext(ctx, user) {
  const { type, id } = ctx || {};
  if (type === 'post') {
    const { loadPostForViewer } = require('../posts/routes');
    const { row } = await loadPostForViewer(id, user);
    if (row.status !== 'published') throw notFound('Post not found');
    return { userId: row.author_id, context: { type: 'post', id: row.id } };
  }
  if (type === 'comment') {
    const [[c]] = await db.query(`SELECT id, post_id, author_id, status FROM comments WHERE id = ?`, [id]);
    if (!c || c.status !== 'published') throw notFound('Comment not found');
    const { loadPostForViewer } = require('../posts/routes');
    await loadPostForViewer(c.post_id, user);
    return { userId: c.author_id, context: { type: 'post', id: c.post_id } };
  }
  if (type === 'listing') {
    const { canViewProduct } = require('../marketplace/scope');
    const [[p]] = await db.query('SELECT id, user_id, is_active, is_flagged, college_id, city_id, visibility, deleted_at, sold_at FROM products WHERE id = ?', [id]);
    if (!p || !canViewProduct(user, p)) throw notFound('Listing not found');
    if (p.sold_at && p.user_id !== user.id) throw badRequest('This listing has been marked as sold');
    return { userId: p.user_id, context: { type: 'listing', id: p.id } };
  }
  if (type === 'task') {
    const { loadTaskForViewer } = require('../tasks/service');
    const t = await loadTaskForViewer(id, user);
    // The poster can message the acceptor and vice versa; anyone else in scope can ask the poster.
    const target = t.poster_id === user.id ? t.acceptor_id : t.poster_id;
    if (!target) throw badRequest('Nobody has accepted this task yet');
    return { userId: target, context: { type: 'task', id: t.id } };
  }
  if (type === 'chat_message') {
    // Message someone from a community group chat: the viewer must be able to read that chat (members only).
    const access = require('../communities/access');
    const [[m]] = await db.query('SELECT id, channel_id, author_id, deleted_at FROM messages WHERE id = ? AND channel_id IS NOT NULL', [id]);
    if (!m || m.deleted_at) throw notFound('Message not found');
    const { community } = await access.requireChannelRead(m.channel_id, user);
    return { userId: m.author_id, context: { type: 'community', id: community.id } };
  }
  if (type === 'freelancer') {
    const { loadProfileForViewer } = require('../freelancers/service');
    const fp = await loadProfileForViewer(id, user);
    return { userId: fp.user_id, context: { type: 'freelancer', id: fp.id } };
  }
  throw badRequest('Start a conversation from a post, comment, listing, task, chat message or freelancer profile');
}

async function setIdentity(conn, conversationId, userId, mode) {
  const alias = mode === 'anonymous' ? (await identity.getAlias('conversation', conversationId, userId, conn)).alias : null;
  await conn.query('UPDATE conversation_members SET identity_mode = ?, alias = ? WHERE conversation_id = ? AND user_id = ?', [mode, alias, conversationId, userId]);
}

function myBanner(conversationId, m, displayName) {
  if (!m.identity_mode) return { mode: null, name: null, revealed: false };
  const named = m.identity_mode === 'real' || Boolean(m.revealed_at);
  return {
    mode: named ? 'real' : 'anonymous',
    name: named ? displayName : m.alias,
    alias: m.identity_mode === 'anonymous' ? m.alias : null,
    revealed: Boolean(m.revealed_at),
    canReveal: m.identity_mode === 'anonymous' && !m.revealed_at,
    handle: identity.handleFor('conversation', conversationId, m.user_id, 'member'),
    typingToken: identity.opaque('typing', `conversation:${conversationId}`, m.user_id),
  };
}

async function sendAndNotify(conversationId, sender, input, { isRequest = false } = {}) {
  const message = await msgs.createMessage({ conversationId }, sender.id, input);
  const [recipients] = await db.query(
    'SELECT user_id, muted_until, request_status FROM conversation_members WHERE conversation_id = ? AND user_id <> ?',
    [conversationId, sender.id]
  );
  for (const r of recipients) {
    await db.query('UPDATE conversation_members SET left_at = NULL WHERE conversation_id = ? AND user_id = ?', [conversationId, r.user_id]);
    await bus.publish(`user:${r.user_id}`, 'dm', { conversationId, messageId: message.id, request: r.request_status === 'pending' });
    if (r.muted_until && new Date(r.muted_until) > new Date()) continue;
    notify(r.user_id, {
      type: 'dm', actorId: sender.id, entityType: 'conversation', entityId: conversationId,
      title: isRequest || r.request_status === 'pending' ? `New message request from ${message.author.name}` : `New message from ${message.author.name}`,
      body: truncate(message.body || '', 140), link: `/messages/${conversationId}`,
    }).catch(() => {});
  }
  return message;
}

// ---- Lists ---------------------------------------------------------------------------------------

/**
 * My one-to-one conversations, newest first. box: 'inbox' (accepted), 'requests' (first contact from someone new),
 * or 'all' (both — used by the unified Messages inbox).
 */
async function listConversations(user, box = 'inbox') {
  const req = { user };
  const statusSql = box === 'requests' ? `= 'pending'` : box === 'all' ? `IN ('none','accepted','pending')` : `IN ('none','accepted')`;
  const [rows] = await db.query(
    `SELECT c.id, c.is_group, c.read_only, c.last_message_at, c.created_at, cm.last_read_message_id, cm.muted_until, cm.request_status,
       (SELECT MAX(m.id) FROM messages m WHERE m.conversation_id = c.id AND m.deleted_at IS NULL) AS last_id,
       (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.id > cm.last_read_message_id
          AND m.author_id <> ? AND m.deleted_at IS NULL) AS unread
     FROM conversation_members cm JOIN conversations c ON c.id = cm.conversation_id
     WHERE cm.user_id = ? AND cm.left_at IS NULL AND cm.request_status ${statusSql}
     ORDER BY COALESCE(c.last_message_at, c.created_at) DESC LIMIT 100`,
    [req.user.id, req.user.id]
  );
  const ids = rows.map((r) => r.id);
  const idents = await msgs.conversationIdentities(ids);
  const lastIds = rows.map((r) => r.last_id).filter(Boolean);
  const lastMap = new Map();
  if (lastIds.length) {
    const [lm] = await db.query(`SELECT ${msgs.MESSAGE_SELECT} FROM messages m ${msgs.MESSAGE_JOIN} WHERE m.id IN (?)`, [lastIds]);
    (await msgs.serialize(lm, req.user.id)).forEach((m) => lastMap.set(m.conversationId, m));
  }
  return rows.map((r) => {
      const members = idents.get(r.id) || new Map();
      const others = [...members.values()].filter((m) => m.user_id !== req.user.id);
      const mine = members.get(req.user.id);
      return {
        id: r.id,
        isGroup: Boolean(r.is_group), readOnly: Boolean(r.is_group || r.read_only),
        other: r.is_group ? { handle: 'group', name: `Group chat (${members.size})`, isAnonymous: false } : msgs.memberIdentity(r.id, others[0], req.user.id),
        myMode: mine && mine.identity_mode ? (mine.identity_mode === 'real' || mine.revealed_at ? 'real' : 'anonymous') : null,
        lastMessage: lastMap.get(r.id) || null,
        unread: Math.min(Number(r.unread), 99),
        isRequest: r.request_status === 'pending',
        mutedUntil: r.muted_until,
        updatedAt: r.last_message_at || r.created_at,
      };
    });
}

router.get('/', [query('box').optional().isIn(['inbox', 'requests', 'all']), validate], asyncHandler(async (req, res) => {
  res.json({ conversations: await listConversations(req.user, req.query.box || 'inbox') });
}));

router.get('/unread', asyncHandler(async (req, res) => {
  const [[row]] = await db.query(
    `SELECT
       SUM(CASE WHEN cm.request_status IN ('none','accepted') THEN (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = cm.conversation_id
            AND m.id > cm.last_read_message_id AND m.author_id <> ? AND m.deleted_at IS NULL) ELSE 0 END) AS inbox,
       SUM(cm.request_status = 'pending') AS requests
     FROM conversation_members cm WHERE cm.user_id = ? AND cm.left_at IS NULL`,
    [req.user.id, req.user.id]
  );
  res.json({ inbox: Math.min(Number(row.inbox || 0), 99), requests: Number(row.requests || 0) });
}));

// ---- Start from a context --------------------------------------------------------------------------

/**
 * Opens (or reuses) the one conversation between `user` and `targetId` and sends `text` with a context chip.
 * Applies every DM rule: no self-DM, blocks and DM privacy, one conversation per pair, message requests,
 * per-day limit on new conversations, identity fixed once chosen. Returns { id, created, message }.
 * Callers resolve `targetId` server-side (never from client input) and validate `text`.
 */
async function startConversation(user, targetId, { context, mode: requestedMode, text }) {
  if (targetId === user.id) throw badRequest('This is your own — you cannot message yourself');
  const reason = await dmBlockReason(user.id, targetId);
  if (reason) throw forbidden(reason, 'dm_not_allowed');
  const req = { user, body: { mode: requestedMode } }; // keeps the original variable names below

  const key = [req.user.id, targetId].sort().join(':');
  const [[existing]] = await db.query('SELECT id FROM conversations WHERE dm_key = ?', [key]);
  let conversationId = existing ? existing.id : null;
  let created = false;

  if (!conversationId) {
    const perDay = Number(await getSettingValue('dm_new_conversations_per_day', 20)) || 20;
    const [[{ n }]] = await db.query('SELECT COUNT(*) AS n FROM conversations WHERE created_by = ? AND created_at > NOW() - INTERVAL 1 DAY', [req.user.id]);
    if (n >= perDay) throw tooMany('You have started too many new conversations today. Try again tomorrow.');
    const [[prof]] = await db.query('SELECT default_identity_mode FROM profiles WHERE user_id = ?', [req.user.id]);
    const mode = identity.normalizeMode(req.body.mode, prof.default_identity_mode);
    const id = uuidv4();
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query('INSERT INTO conversations (id, is_group, dm_key, created_by) VALUES (?, 0, ?, ?)', [id, key, req.user.id]);
      await conn.query(
        `INSERT INTO conversation_members (conversation_id, user_id, request_status) VALUES (?, ?, 'accepted'), (?, ?, 'pending')`,
        [id, req.user.id, id, targetId]
      );
      await setIdentity(conn, id, req.user.id, mode);
      await conn.commit();
      conversationId = id;
      created = true;
    } catch (err) {
      await conn.rollback();
      if (err.code !== 'ER_DUP_ENTRY') throw err;
      const [[again]] = await db.query('SELECT id FROM conversations WHERE dm_key = ?', [key]);
      conversationId = again.id;
    } finally {
      conn.release();
    }
  }

  // Existing conversation: my identity there is fixed. If I had a pending request from them, replying accepts it.
  let m = await membership(conversationId, req.user.id);
  if (m.request_status === 'pending' || m.request_status === 'declined' || !m.identity_mode) {
    const [[prof]] = await db.query('SELECT default_identity_mode FROM profiles WHERE user_id = ?', [req.user.id]);
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      if (!m.identity_mode) await setIdentity(conn, conversationId, req.user.id, identity.normalizeMode(req.body.mode, prof.default_identity_mode));
      await conn.query(`UPDATE conversation_members SET request_status = 'accepted', left_at = NULL WHERE conversation_id = ? AND user_id = ?`, [conversationId, req.user.id]);
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
    m = await membership(conversationId, req.user.id);
  } else if (m.left_at) {
    await db.query('UPDATE conversation_members SET left_at = NULL WHERE conversation_id = ? AND user_id = ?', [conversationId, req.user.id]);
  }
  await assertCanSend(conversationId, req.user.id);
  const message = await sendAndNotify(conversationId, req.user, { body: text, context }, { isRequest: created });
  return { id: conversationId, created, message };
}

router.post('/start', messageLimiter, [
  body('context.type').isIn(['post', 'comment', 'listing', 'task', 'chat_message', 'freelancer']),
  body('context.id').custom((v, { req }) => (req.body.context && req.body.context.type === 'chat_message'
    ? /^\d{1,18}$/.test(String(v)) : /^[0-9a-f-]{36}$/i.test(String(v)))).withMessage('Invalid context'),
  body('mode').optional().isIn(identity.MODES),
  body('body').isString().trim().isLength({ min: 1, max: 4000 }).withMessage('Write a first message (1–4,000 characters)'),
  body('userId').not().exists().withMessage('Conversations start from a post, comment, listing, task or chat message'),
  validate,
], asyncHandler(async (req, res) => {
  msgs.assertTextOnly(req.body);
  const { userId: targetId, context } = await resolveContext(req.body.context, req.user);
  const text = cleanText(req.body.body, 4000);
  await assertAllowed([text], null);
  const out = await startConversation(req.user, targetId, { context, mode: req.body.mode, text });
  res.status(out.created ? 201 : 200).json({ id: out.id, existing: !out.created, message: out.message });
}));

// ---- One conversation ----------------------------------------------------------------------------

router.get('/:id', [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const m = await assertCanRead(req.params.id, req.user.id);
  const [[me]] = await db.query('SELECT full_name FROM profiles WHERE user_id = ?', [req.user.id]);
  const idents = (await msgs.conversationIdentities([req.params.id])).get(req.params.id) || new Map();
  const others = [...idents.values()].filter((x) => x.user_id !== req.user.id);
  let blocked = false;
  let blockedByMe = false;
  if (!m.is_group && others[0]) {
    blocked = await blockedBetween(req.user.id, others[0].user_id);
    const [b] = await db.query('SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?', [req.user.id, others[0].user_id]);
    blockedByMe = b.length > 0;
  }
  const readOnly = Boolean(m.is_group || m.read_only);
  res.json({
    conversation: {
      id: req.params.id,
      isGroup: Boolean(m.is_group), readOnly,
      me: myBanner(req.params.id, m, (me && me.full_name) || 'Student'),
      other: m.is_group ? { handle: 'group', name: `Group chat (${idents.size})`, isAnonymous: false } : msgs.memberIdentity(req.params.id, others[0], req.user.id),
      requestStatus: m.request_status,
      otherRequestStatus: others[0] ? others[0].request_status : null,
      mutedUntil: m.muted_until,
      blocked, blockedByMe,
      canSend: !readOnly && !blocked && m.request_status !== 'pending' && Boolean(m.identity_mode),
    },
  });
}));

router.post('/:id/accept', [param('id').isUUID(), body('mode').optional().isIn(identity.MODES), validate], asyncHandler(async (req, res) => {
  const m = await assertCanRead(req.params.id, req.user.id);
  if (m.request_status !== 'pending') return res.json({ ok: true });
  const [[prof]] = await db.query('SELECT default_identity_mode FROM profiles WHERE user_id = ?', [req.user.id]);
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    if (!m.identity_mode) await setIdentity(conn, req.params.id, req.user.id, identity.normalizeMode(req.body.mode, prof.default_identity_mode));
    await conn.query(`UPDATE conversation_members SET request_status = 'accepted' WHERE conversation_id = ? AND user_id = ?`, [req.params.id, req.user.id]);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  await bus.publish(`conversation:${req.params.id}`, 'identity_updated', { conversationId: req.params.id });
  res.json({ ok: true });
}));

router.post('/:id/decline', [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const m = await assertCanRead(req.params.id, req.user.id);
  if (m.request_status !== 'pending') throw badRequest('Only message requests can be declined');
  await db.query(`UPDATE conversation_members SET request_status = 'declined' WHERE conversation_id = ? AND user_id = ?`, [req.params.id, req.user.id]);
  await bus.publish(`user:${req.user.id}`, 'access_revoked', { topics: [`conversation:${req.params.id}`] });
  res.json({ ok: true });
}));

// Block the other side without ever exposing who they are. The block label is what *I* saw (alias or name).
router.post('/:id/block', [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const m = await assertCanRead(req.params.id, req.user.id);
  if (m.is_group) throw badRequest('Leave group chats instead');
  const idents = (await msgs.conversationIdentities([req.params.id])).get(req.params.id) || new Map();
  const other = [...idents.values()].find((x) => x.user_id !== req.user.id);
  if (!other) throw notFound('Conversation not found');
  const label = msgs.memberIdentity(req.params.id, other, req.user.id).name;
  await db.query(
    `INSERT INTO blocks (blocker_id, blocked_id, label) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE label = VALUES(label)`,
    [req.user.id, other.user_id, truncate(label, 80)]
  );
  if (m.request_status === 'pending') {
    await db.query(`UPDATE conversation_members SET request_status = 'declined' WHERE conversation_id = ? AND user_id = ?`, [req.params.id, req.user.id]);
  }
  res.json({ ok: true, blocked: true });
}));

router.delete('/:id/block', [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  await assertCanRead(req.params.id, req.user.id);
  const other = await otherMember(req.params.id, req.user.id);
  if (other) await db.query('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?', [req.user.id, other.user_id]);
  res.json({ ok: true, blocked: false });
}));

// One-way reveal: anonymous → display name, confirmed, irreversible.
router.post('/:id/reveal', [param('id').isUUID(), body('confirm').equals('true').withMessage('Confirm that you want to reveal your name'), validate], asyncHandler(async (req, res) => {
  const m = await assertCanRead(req.params.id, req.user.id);
  if (m.is_group || m.read_only) throw badRequest('This conversation is read-only');
  if (m.identity_mode !== 'anonymous') throw badRequest('You are already chatting under your name');
  if (m.revealed_at) return res.json({ ok: true });
  await db.query('UPDATE conversation_members SET revealed_at = NOW() WHERE conversation_id = ? AND user_id = ? AND revealed_at IS NULL', [req.params.id, req.user.id]);
  await bus.publish(`conversation:${req.params.id}`, 'identity_updated', { conversationId: req.params.id });
  res.json({ ok: true });
}));

router.get('/:id/messages', [
  param('id').isUUID(), query('before').optional().isInt({ min: 1 }), query('after').optional().isInt({ min: 1 }),
  query('q').optional().isString().isLength({ max: 100 }), validate,
], asyncHandler(async (req, res) => {
  await assertCanRead(req.params.id, req.user.id);
  res.json(await msgs.listMessages({ conversationId: req.params.id }, {
    before: req.query.before ? Number(req.query.before) : null,
    after: req.query.after ? Number(req.query.after) : null,
    q: req.query.q || null,
    limit: clampInt(req.query.limit, { min: 1, max: 100, fallback: 50 }),
  }, req.user.id));
}));

router.post('/:id/messages', messageLimiter, [
  param('id').isUUID(),
  body('body').isString().isLength({ min: 1, max: 4000 }).withMessage('Message must be 1–4,000 characters'),
  body('replyToId').optional({ nullable: true }).isInt({ min: 1 }),
  validate,
], asyncHandler(async (req, res) => {
  msgs.assertTextOnly(req.body);
  await assertCanSend(req.params.id, req.user.id);
  const text = cleanText(req.body.body, 4000);
  await assertAllowed([text], null);
  const message = await sendAndNotify(req.params.id, req.user, { body: text, replyToId: req.body.replyToId });
  res.status(201).json({ message });
}));

router.post('/:id/read', [param('id').isUUID(), body('messageId').isInt({ min: 0 }), validate], asyncHandler(async (req, res) => {
  const m = await assertCanRead(req.params.id, req.user.id);
  const id = Number(req.body.messageId);
  if (id > Number(m.last_read_message_id || 0)) {
    await db.query('UPDATE conversation_members SET last_read_message_id = GREATEST(COALESCE(last_read_message_id, 0), ?) WHERE conversation_id = ? AND user_id = ?', [id, req.params.id, req.user.id]);
    await bus.publish(`conversation:${req.params.id}`, 'read', { handle: identity.handleFor('conversation', req.params.id, req.user.id, 'member'), messageId: id });
  }
  res.json({ ok: true });
}));

router.put('/:id/mute', [param('id').isUUID(), body('hours').isInt({ min: 0, max: 24 * 365 }), validate], asyncHandler(async (req, res) => {
  await assertCanRead(req.params.id, req.user.id);
  const hours = Number(req.body.hours);
  await db.query(
    `UPDATE conversation_members SET muted_until = ${hours ? 'NOW() + INTERVAL ? HOUR' : 'NULL'} WHERE conversation_id = ? AND user_id = ?`,
    hours ? [hours, req.params.id, req.user.id] : [req.params.id, req.user.id]
  );
  res.json({ ok: true });
}));

// Hides the conversation from my inbox (it comes back if a new message arrives).
router.post('/:id/leave', [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  await assertCanRead(req.params.id, req.user.id);
  await db.query('UPDATE conversation_members SET left_at = NOW() WHERE conversation_id = ? AND user_id = ?', [req.params.id, req.user.id]);
  res.json({ ok: true });
}));

module.exports = { router, listConversations, assertCanSend, assertCanRead, dmBlockReason, blockedBetween, startConversation, resolveContext };
