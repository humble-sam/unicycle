/**
 * Message service shared by community chats and DMs (round 2): loading, identity-safe serialization, creation.
 * Authorization is done by the callers (channels.js / dms.js) before calling into this module.
 *
 * Messages are text only (with an optional reply-to). No attachments, GIFs, voice, threads, forwarding or link
 * previews. Authors are exposed only as { handle, name, isAnonymous } — never user ids, usernames or avatars:
 *   - community chat: the mode chosen for each message (stored alias or display name), handle per community
 *   - DMs: each side's per-conversation identity (alias until they reveal, or their display name)
 */
const db = require('../../config/database');
const bus = require('../realtime/bus');
const identity = require('../identity');
const { cleanText } = require('../moderation/filter');
const { truncate } = require('../core/text');
const { badRequest } = require('../core/http');

const MESSAGE_SELECT = `m.*, ch.community_id AS ch_community_id, ap.full_name AS author_name, (au.deleted_at IS NOT NULL) AS author_deleted`;
const MESSAGE_JOIN = `LEFT JOIN channels ch ON ch.id = m.channel_id
  JOIN profiles ap ON ap.user_id = m.author_id JOIN users au ON au.id = m.author_id`;

const topicFor = (m) => (m.channel_id ? `channel:${m.channel_id}` : `conversation:${m.conversation_id}`);

/** Per-conversation identity of each member: Map(conversationId -> Map(userId -> {mode, alias, revealed, name, deleted})) */
async function conversationIdentities(conversationIds) {
  const map = new Map();
  if (!conversationIds.length) return map;
  const [rows] = await db.query(
    `SELECT cm.conversation_id, cm.user_id, cm.identity_mode, cm.alias, cm.revealed_at, cm.request_status, p.full_name, u.anon_alias,
            (u.deleted_at IS NOT NULL) AS deleted
     FROM conversation_members cm JOIN profiles p ON p.user_id = cm.user_id JOIN users u ON u.id = cm.user_id
     WHERE cm.conversation_id IN (?)`,
    [conversationIds]
  );
  for (const r of rows) {
    if (!map.has(r.conversation_id)) map.set(r.conversation_id, new Map());
    map.get(r.conversation_id).set(r.user_id, r);
  }
  return map;
}

/**
 * Public identity of a conversation member, as the other side sees it.
 * Named only if they chose real-name mode or revealed. A recipient who has not answered a request yet has no mode
 * (NULL) and appears under their anonymous alias — never their name (round-3 fix of the round-2 leak where NULL was
 * treated as "named"; docs/LATEST_CHANGES_AUDIT.md).
 */
function memberIdentity(conversationId, m, viewerId) {
  if (!m || m.deleted) return { handle: 'deleted', name: 'Deleted user', isAnonymous: false, isMine: false };
  const named = m.identity_mode === 'real' || Boolean(m.revealed_at);
  return {
    handle: identity.handleFor('conversation', conversationId, m.user_id, 'member'),
    name: named ? (m.full_name || 'Student') : (m.alias || m.anon_alias || 'Anonymous'),
    isAnonymous: !named,
    isMine: Boolean(viewerId && m.user_id === viewerId),
  };
}

function authorOf(r, ids, viewerId) {
  if (r.channel_id) {
    return identity.publicAuthor(r, { contextType: 'community', contextId: r.ch_community_id, viewerId });
  }
  const members = ids.get(r.conversation_id);
  return memberIdentity(r.conversation_id, members && members.get(r.author_id), viewerId);
}

async function reactionsFor(ids, viewerId) {
  if (!ids.length) return new Map();
  const [rows] = await db.query(
    `SELECT message_id, emoji, COUNT(*) AS n, SUM(user_id = ?) AS mine
     FROM message_reactions WHERE message_id IN (?) GROUP BY message_id, emoji ORDER BY MIN(created_at)`,
    [viewerId || '', ids]
  );
  const map = new Map();
  for (const r of rows) {
    const key = Number(r.message_id);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({ emoji: r.emoji, count: Number(r.n), me: Number(r.mine) > 0 });
  }
  return map;
}

/** Contexts attached to DM messages (listing / task / post chips), only with what the viewer may already see. */
async function contextsFor(rows) {
  const out = new Map();
  const byType = { listing: [], task: [], post: [], community: [], freelancer: [] };
  for (const r of rows) if (r.context_type && byType[r.context_type]) byType[r.context_type].push(r.context_id);
  const add = (type, list) => list.forEach((x) => out.set(`${type}:${x.id}`, { type, id: x.id, title: x.title }));
  if (byType.listing.length) {
    // Deleted listings keep the chip (so the enquiry still makes sense) but say the listing is gone; no title leaks.
    const [rows] = await db.query('SELECT id, title, category, deleted_at, sold_at FROM products WHERE id IN (?)', [byType.listing]);
    rows.forEach((x) => out.set(`listing:${x.id}`, x.deleted_at
      ? { type: 'listing', id: x.id, title: 'Listing no longer available', unavailable: true }
      : { type: 'listing', id: x.id, title: x.title, isFlat: x.category === 'flats', sold: Boolean(x.sold_at) }));
  }
  if (byType.task.length) add('task', (await db.query('SELECT id, title FROM tasks WHERE id IN (?)', [byType.task]))[0]);
  // "from <community> chat" — the community name only (public information).
  if (byType.community.length) {
    const [rows] = await db.query('SELECT id, name, slug FROM communities WHERE id IN (?)', [byType.community]);
    rows.forEach((x) => out.set(`community:${x.id}`, { type: 'community', id: x.id, title: `from ${x.name} chat`, communitySlug: x.slug }));
  }
  if (byType.freelancer.length) {
    const [rows] = await db.query('SELECT id, headline, deleted_at, removed_at FROM freelancer_profiles WHERE id IN (?)', [byType.freelancer]);
    rows.forEach((x) => out.set(`freelancer:${x.id}`, x.deleted_at || x.removed_at
      ? { type: 'freelancer', id: x.id, title: 'Freelancer profile no longer available', unavailable: true }
      : { type: 'freelancer', id: x.id, title: x.headline }));
  }
  if (byType.post.length) {
    const [posts] = await db.query(
      `SELECT p.id, p.title, c.slug FROM posts p JOIN communities c ON c.id = p.community_id WHERE p.id IN (?) AND p.status = 'published'`,
      [byType.post]
    );
    posts.forEach((x) => out.set(`post:${x.id}`, { type: 'post', id: x.id, title: x.title, communitySlug: x.slug }));
  }
  return out;
}

async function serialize(rows, viewerId) {
  if (!rows.length) return [];
  const ids = rows.map((r) => Number(r.id));
  const convIds = [...new Set(rows.map((r) => r.conversation_id).filter(Boolean))];
  const replyIds = [...new Set(rows.map((r) => r.reply_to_id).filter(Boolean))];
  const [reactions, convIdentities, contexts, replyRows] = await Promise.all([
    reactionsFor(ids, viewerId),
    conversationIdentities(convIds),
    contextsFor(rows),
    replyIds.length ? db.query(`SELECT ${MESSAGE_SELECT} FROM messages m ${MESSAGE_JOIN} WHERE m.id IN (?)`, [replyIds]).then((r) => r[0]) : [],
  ]);
  const replies = new Map(replyRows.map((r) => [Number(r.id), {
    id: Number(r.id),
    authorName: r.deleted_at ? null : authorOf(r, convIdentities, viewerId).name,
    snippet: r.deleted_at ? '[message deleted]' : truncate(r.body || '', 120),
  }]));
  return rows.map((r) => {
    const deleted = Boolean(r.deleted_at);
    const legacyMedia = !deleted && !r.body && r.type !== 'text';
    return {
      id: Number(r.id),
      channelId: r.channel_id, conversationId: r.conversation_id,
      author: authorOf(r, convIdentities, viewerId),
      type: 'text',
      body: deleted ? null : (legacyMedia ? '[attachment removed]' : r.body),
      deleted,
      replyTo: r.reply_to_id ? replies.get(Number(r.reply_to_id)) || { id: Number(r.reply_to_id), snippet: '[unavailable]' } : null,
      context: r.context_type ? contexts.get(`${r.context_type}:${r.context_id}`) || null : null,
      reactions: reactions.get(Number(r.id)) || [],
      editedAt: r.edited_at,
      createdAt: r.created_at,
    };
  });
}

async function loadMessage(id) {
  const [rows] = await db.query(`SELECT ${MESSAGE_SELECT} FROM messages m ${MESSAGE_JOIN} WHERE m.id = ?`, [id]);
  return rows[0] || null;
}

/**
 * Page through a channel or conversation. Thread replies (legacy) are not shown.
 * opts: { before, after, limit, q, excludeAuthors }
 */
async function listMessages(scope, opts, viewerId) {
  const where = [scope.channelId ? 'm.channel_id = ?' : 'm.conversation_id = ?', 'm.thread_root_id IS NULL'];
  const params = [scope.channelId || scope.conversationId];
  if (opts.before) { where.push('m.id < ?'); params.push(opts.before); }
  if (opts.after) { where.push('m.id > ?'); params.push(opts.after); }
  if (opts.q) { where.push('m.body LIKE ? AND m.deleted_at IS NULL'); params.push(`%${opts.q}%`); }
  if (opts.excludeAuthors && opts.excludeAuthors.length) { where.push('m.author_id NOT IN (?)'); params.push(opts.excludeAuthors); }
  const asc = Boolean(opts.after);
  const [rows] = await db.query(
    `SELECT ${MESSAGE_SELECT} FROM messages m ${MESSAGE_JOIN} WHERE ${where.join(' AND ')}
     ORDER BY m.id ${asc ? 'ASC' : 'DESC'} LIMIT ?`,
    [...params, opts.limit + 1]
  );
  const hasMore = rows.length > opts.limit;
  const page = rows.slice(0, opts.limit);
  if (!asc) page.reverse();
  return { messages: await serialize(page, viewerId), hasMore };
}

/** Rejects any non-text payload (attachments, GIFs, voice, threads, forwards). */
function assertTextOnly(body) {
  const banned = ['attachments', 'mediaIds', 'gifUrl', 'voice', 'threadRootId', 'forwardedFromId', 'stickerId'];
  for (const k of banned) {
    const v = body[k];
    if (v === undefined || v === null || (Array.isArray(v) && !v.length)) continue;
    throw badRequest('Only text messages can be sent here', 'text_only');
  }
}

/**
 * Inserts a text message and publishes it. `scope` = {channelId} | {conversationId}.
 * input: { body, replyToId, mode ('anonymous'|'real', channels only), alias, context: {type, id} }
 */
async function createMessage(scope, authorId, input) {
  const body = cleanText(input.body, 4000) || null;
  if (!body) throw badRequest('Message is empty');
  const conn = await db.getConnection();
  let id;
  try {
    await conn.beginTransaction();
    if (input.replyToId) {
      const [[r]] = await conn.query(
        `SELECT id FROM messages WHERE id = ? AND ${scope.channelId ? 'channel_id' : 'conversation_id'} = ?`,
        [input.replyToId, scope.channelId || scope.conversationId]
      );
      if (!r) throw badRequest('The message you are replying to is not in this chat');
    }
    const anonymous = input.mode === 'anonymous';
    const [res] = await conn.query(
      `INSERT INTO messages (channel_id, conversation_id, author_id, type, body, reply_to_id, is_anonymous, alias, context_type, context_id)
       VALUES (?, ?, ?, 'text', ?, ?, ?, ?, ?, ?)`,
      [scope.channelId || null, scope.conversationId || null, authorId, body, input.replyToId || null,
        anonymous ? 1 : 0, anonymous ? input.alias : null, input.context ? input.context.type : null, input.context ? input.context.id : null]
    );
    id = Number(res.insertId);
    if (scope.conversationId) {
      await conn.query('UPDATE conversations SET last_message_at = NOW() WHERE id = ?', [scope.conversationId]);
      await conn.query('UPDATE conversation_members SET last_read_message_id = ? WHERE conversation_id = ? AND user_id = ?', [id, scope.conversationId, authorId]);
    } else {
      await conn.query(
        `INSERT INTO channel_reads (channel_id, user_id, last_read_message_id) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE last_read_message_id = GREATEST(last_read_message_id, VALUES(last_read_message_id))`,
        [scope.channelId, authorId, id]
      );
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }

  const row = await loadMessage(id);
  // Broadcast is viewer-neutral: no isMine, no reaction "me" flags. Clients recognise their own messages by handle.
  const [neutral] = await serialize([row], null);
  await bus.publish(topicFor(row), 'message', neutral);
  const [message] = await serialize([row], authorId);
  return message;
}

/** Absolute reaction counts for one emoji (broadcast without any user identifier). */
async function reactionCount(messageId, emoji) {
  const [[{ n }]] = await db.query('SELECT COUNT(*) AS n FROM message_reactions WHERE message_id = ? AND emoji = ?', [messageId, emoji]);
  return Number(n);
}

module.exports = {
  MESSAGE_SELECT, MESSAGE_JOIN, topicFor, serialize, loadMessage, listMessages, createMessage, assertTextOnly,
  conversationIdentities, memberIdentity, reactionCount,
};
