/**
 * In-app notifications (+ optional Web Push). notify() never throws: a failed notification must not fail
 * the action that caused it.
 */
const db = require('../../config/database');
const bus = require('../realtime/bus');
const push = require('./push');
const { truncate } = require('../core/text');

const TYPES = ['dm', 'reply', 'task', 'announcement', 'event_reminder', 'moderation', 'membership'];

async function isBlockedEitherWay(a, b) {
  if (!a || !b) return false;
  const [rows] = await db.query(
    'SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?) LIMIT 1',
    [a, b, b, a]
  );
  return rows.length > 0;
}

async function preferences(userId, type) {
  const [rows] = await db.query(
    'SELECT in_app, push FROM notification_preferences WHERE user_id = ? AND type = ?',
    [userId, type]
  );
  return rows[0] || { in_app: 1, push: 1 };
}

/**
 * @param {string} userId recipient
 * @param {{type:string, actorId?:string, hideActor?:boolean, communityId?:string, entityType?:string,
 *          entityId?:string, title:string, body?:string, link?:string}} n
 * Round 2: the actor is used only for self/block checks and is never stored or exposed (identity system).
 */
async function notify(userId, n) {
  try {
    if (!userId || userId === n.actorId) return null;
    if (n.actorId && (await isBlockedEitherWay(userId, n.actorId))) return null;
    const prefs = await preferences(userId, n.type);
    if (!prefs.in_app && !prefs.push) return null;

    let id = null;
    if (prefs.in_app) {
      const [res] = await db.query(
        `INSERT INTO notifications (user_id, type, actor_id, community_id, entity_type, entity_id, title, body, link)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [userId, n.type, null, n.communityId || null, n.entityType || null,
          n.entityId ? String(n.entityId) : null, truncate(n.title, 200), n.body ? truncate(n.body, 500) : null, n.link || null]
      );
      id = Number(res.insertId);
      await bus.publish(`user:${userId}`, 'notification', {
        id, type: n.type, title: truncate(n.title, 200), body: n.body ? truncate(n.body, 500) : null, link: n.link || null, createdAt: new Date().toISOString(),
      });
    }
    if (prefs.push && push.isConfigured()) {
      push.sendToUser(userId, { title: n.title, body: n.body || '', link: n.link || '/notifications' }).catch(() => {});
    }
    return id;
  } catch (err) {
    console.error('[notify] failed:', err.message);
    return null;
  }
}

const notifyMany = (userIds, n) => Promise.all([...new Set(userIds)].map((u) => notify(u, n)));

module.exports = { notify, notifyMany, TYPES, isBlockedEitherWay };
