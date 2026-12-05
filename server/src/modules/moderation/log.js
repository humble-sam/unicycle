// Moderation log writer: every moderator/admin action is recorded with actor, target, reason and community.
const db = require('../../config/database');

async function logModeration({ communityId = null, actorUserId = null, actorAdminId = null, action, targetType, targetId,
  targetUserId = null, reason = null, metadata = null }, conn = db) {
  await conn.query(
    `INSERT INTO moderation_logs
       (community_id, actor_user_id, actor_admin_id, action, target_type, target_id, target_user_id, reason, metadata)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [communityId, actorUserId, actorAdminId, action, targetType, String(targetId), targetUserId,
      reason ? String(reason).slice(0, 500) : null, metadata ? JSON.stringify(metadata) : null]
  );
}

module.exports = { logModeration };
