/**
 * Who may subscribe to a realtime topic. Called on every WS subscribe, every long-poll request and on
 * periodic re-validation, so revoked access (ban, leave, block, channel made private) stops delivery.
 */
const db = require('../../config/database');
const { requireChannelRead, loadAccess } = require('../communities/access');

const TOPIC_RE = /^(channel|conversation|user|community):([0-9a-f-]{36})$/;

async function canSubscribe(topic, user) {
  const m = TOPIC_RE.exec(topic);
  if (!m) return false;
  const [, kind, id] = m;
  try {
    switch (kind) {
      case 'user':
        return Boolean(user && user.id === id);
      case 'channel':
        await requireChannelRead(id, user);
        return true;
      case 'community': {
        const { access } = await loadAccess(id, user);
        return access.canViewContent;
      }
      case 'conversation': {
        if (!user) return false;
        const [rows] = await db.query(
          `SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ? AND request_status <> 'declined'`,
          [id, user.id]
        );
        return rows.length > 0;
      }
      default:
        return false;
    }
  } catch {
    return false;
  }
}

/** Filters a list of requested topics to those the user may receive. */
async function authorizeTopics(topics, user) {
  const unique = [...new Set(topics)].slice(0, 50);
  const results = await Promise.all(unique.map((t) => canSubscribe(t, user)));
  return unique.filter((_, i) => results[i]);
}

module.exports = { canSubscribe, authorizeTopics, TOPIC_RE };
