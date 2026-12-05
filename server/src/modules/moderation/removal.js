/**
 * Removal of community content by moderators and admins (round 3, change 10) — one code path for:
 *   - platform admins (admin panel Content page, bulk, and the in-app "…" menu when an admin session is present)
 *   - community admins / moderators (in-app, their own communities only — enforced by the callers)
 *
 * Always a soft delete, in one transaction:
 *   posts/comments → status 'removed' (+ reason, removed_at); chat messages → deleted_at
 *   open reports on the item → 'actioned' with the reason; notifications about it → hidden
 *   community post_count recomputed; realtime 'message_deleted' for chat
 * After commit: moderation log (actor, item, community, reason) and a notification to the author that never says
 * which admin/moderator acted. Saved lists, feeds and search already show published content only.
 */
const db = require('../../config/database');
const bus = require('../realtime/bus');
const { logModeration } = require('./log');
const { notify } = require('../notifications/service');
const { cleanText } = require('./filter');
const { badRequest, notFound } = require('../core/http');

const REASONS = { spam: 'Spam', abuse: 'Abuse or harassment', illegal: 'Illegal content', off_topic: 'Off-topic', other: 'Other' };

/** { reason: 'spam'|..., note? } or a free-text string → stored reason text ("Spam — note"). */
function reasonText(reason, note) {
  const label = REASONS[reason] || null;
  const extra = cleanText(note, 200) || null;
  if (!label && !extra && reason) return cleanText(reason, 255);
  if (!label) return extra || 'Removed by moderators';
  return extra ? `${label} — ${extra}`.slice(0, 255) : label;
}

const TYPES = ['post', 'comment', 'message'];

async function loadItem(conn, type, id) {
  if (type === 'post') {
    const [[r]] = await conn.query(
      `SELECT p.id, p.status, p.author_id, p.community_id, c.name AS community_name, c.slug FROM posts p
       JOIN communities c ON c.id = p.community_id WHERE p.id = ? FOR UPDATE`, [id]);
    return r && { ...r, gone: r.status === 'deleted' || r.status === 'removed' };
  }
  if (type === 'comment') {
    const [[r]] = await conn.query(
      `SELECT cm.id, cm.status, cm.author_id, cm.post_id, p.community_id, c.name AS community_name, c.slug FROM comments cm
       JOIN posts p ON p.id = cm.post_id JOIN communities c ON c.id = p.community_id WHERE cm.id = ? FOR UPDATE`, [id]);
    return r && { ...r, gone: r.status === 'deleted' || r.status === 'removed' };
  }
  const [[r]] = await conn.query(
    `SELECT m.id, m.deleted_at, m.author_id, m.channel_id, ch.community_id, c.name AS community_name, c.slug FROM messages m
     JOIN channels ch ON ch.id = m.channel_id JOIN communities c ON c.id = ch.community_id WHERE m.id = ? FOR UPDATE`, [id]);
  return r && { ...r, gone: Boolean(r.deleted_at) };
}

/**
 * Removes one item. actor = { adminId } or { userId }. Returns { removed, alreadyGone, communityId }.
 * `expectCommunityIds` (optional): community moderators may only act inside these communities.
 */
async function removeItem(type, id, { actor, reason, note, expectCommunityIds = null }) {
  if (!TYPES.includes(type)) throw badRequest('Unsupported content type');
  const text = reasonText(reason, note);
  const conn = await db.getConnection();
  let item;
  try {
    await conn.beginTransaction();
    item = await loadItem(conn, type, id);
    if (!item) throw notFound('Content not found');
    if (expectCommunityIds && !expectCommunityIds.includes(item.community_id)) throw notFound('Content not found');
    if (item.gone) { await conn.rollback(); return { removed: false, alreadyGone: true, communityId: item.community_id }; }
    if (type === 'post') {
      await conn.query(
        `UPDATE posts SET status = 'removed', removed_reason = ?, removed_at = NOW(), removed_by = ?, is_pinned = 0 WHERE id = ?`,
        [text, actor.adminId ? 'admin' : 'moderator', id]);
      await conn.query(`UPDATE communities c SET post_count = (SELECT COUNT(*) FROM posts WHERE community_id = c.id AND status = 'published') WHERE c.id = ?`, [item.community_id]);
    } else if (type === 'comment') {
      await conn.query(`UPDATE comments SET status = 'removed', removed_reason = ?, removed_at = NOW() WHERE id = ?`, [text, id]);
      await conn.query(`UPDATE posts p SET comment_count = (SELECT COUNT(*) FROM comments WHERE post_id = p.id AND status = 'published') WHERE p.id = ?`, [item.post_id]);
    } else {
      await conn.query('UPDATE messages SET deleted_at = NOW(), pinned_at = NULL WHERE id = ?', [id]);
    }
    await conn.query(
      `UPDATE reports SET status = 'actioned', resolution = ?, handled_at = NOW(), handled_by_admin = ?, handled_by_user = ?
       WHERE target_type = ? AND target_id = ? AND status = 'open'`,
      [`Removed: ${text}`.slice(0, 500), actor.adminId || null, actor.userId || null, type, String(id)]);
    await conn.query(`UPDATE notifications SET hidden_at = NOW() WHERE entity_type = ? AND entity_id = ? AND hidden_at IS NULL`, [type, String(id)]);
    await conn.commit();
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }

  await logModeration({
    communityId: item.community_id, actorAdminId: actor.adminId || null, actorUserId: actor.userId || null,
    action: `remove_${type}`, targetType: type, targetId: id, targetUserId: item.author_id, reason: text,
  });
  if (type === 'message') await bus.publish(`channel:${item.channel_id}`, 'message_deleted', { id: Number(id) });
  const what = { post: 'post', comment: 'comment', message: 'chat message' }[type];
  // Never says who acted ("the moderators" covers admins and community moderators alike).
  await notify(item.author_id, {
    type: 'moderation', communityId: item.community_id, entityType: `${type}_removed`, entityId: String(id),
    title: `Your ${what} in ${item.community_name} was removed by the moderators`, body: `Reason: ${text}`,
    link: type === 'post' ? `/c/${item.slug}` : type === 'comment' ? `/c/${item.slug}/p/${item.post_id}` : `/c/${item.slug}/chat`,
  }).catch(() => {});
  return { removed: true, alreadyGone: false, communityId: item.community_id };
}

module.exports = { REASONS, TYPES, reasonText, removeItem };
