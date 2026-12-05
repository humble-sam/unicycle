/**
 * Self-service account deletion.
 *
 * Personal data is erased; contributions other people depend on are anonymised instead of removed:
 *  - erased: email (freed for re-registration), password, Google link, profile (name, username, photo, banner, bio,
 *    phone, college, city), marketplace listings + their images, wishlist, uploaded files, memberships, follows,
 *    blocks, saved posts, notifications, push subscriptions, read state, verification requests, RSVPs.
 *  - anonymised: posts/comments are attributed to "Deleted user" (or removed from view with deleteContent),
 *    chat/DM messages become "Message deleted", upcoming events they host are cancelled.
 *  - kept: aggregate vote counts (not linkable once the account is anonymous) and reports they filed
 *    (moderation records).
 * The users row stays as an anonymous tombstone (deleted_at set, suspended) so foreign keys remain valid and every
 * existing JWT for the account is rejected.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('../../config/database');
const providers = require('../storage/providers');

const UPLOADS_DIR = path.resolve(__dirname, '..', '..', '..', '..', 'uploads');

function parseImages(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  try { return JSON.parse(value); } catch { return []; }
}

// Only delete files inside the marketplace uploads directory (never follow arbitrary paths).
function uploadPath(url) {
  if (typeof url !== 'string' || !url.startsWith('/uploads/')) return null;
  const full = path.resolve(UPLOADS_DIR, url.slice('/uploads/'.length));
  return full.startsWith(UPLOADS_DIR + path.sep) ? full : null;
}

async function deleteAccount(userId, { deleteContent = false } = {}) {
  const conn = await db.getConnection();
  const filesToRemove = [];
  const mediaToRemove = [];
  try {
    await conn.beginTransaction();
    const [[user]] = await conn.query('SELECT id, deleted_at FROM users WHERE id = ? FOR UPDATE', [userId]);
    if (!user || user.deleted_at) { await conn.rollback(); return { alreadyDeleted: true }; }

    // Files to clean up after commit
    const [[profile]] = await conn.query('SELECT avatar_url FROM profiles WHERE user_id = ?', [userId]);
    if (profile && uploadPath(profile.avatar_url)) filesToRemove.push(uploadPath(profile.avatar_url));
    const [products] = await conn.query('SELECT images FROM products WHERE user_id = ?', [userId]);
    for (const p of products) for (const img of parseImages(p.images)) { const f = uploadPath(img); if (f) filesToRemove.push(f); }
    const [media] = await conn.query('SELECT id, provider, storage_key FROM media WHERE owner_id = ? AND deleted_at IS NULL', [userId]);
    mediaToRemove.push(...media);

    // Marketplace: listings (cascades wishlist entries and listing reports) + own wishlist
    await conn.query('UPDATE posts SET product_id = NULL WHERE product_id IN (SELECT id FROM products WHERE user_id = ?)', [userId]);
    await conn.query('DELETE FROM products WHERE user_id = ?', [userId]);
    await conn.query('DELETE FROM wishlist WHERE user_id = ?', [userId]);

    // Freelancing: open tasks I posted are cancelled; tasks I accepted go back to open
    await conn.query(`UPDATE tasks SET status = 'cancelled', cancelled_at = NOW() WHERE poster_id = ? AND status IN ('open','accepted')`, [userId]);
    await conn.query(`UPDATE tasks SET status = 'open', acceptor_id = NULL, acceptor_mode = NULL, acceptor_alias = NULL, accepted_at = NULL WHERE acceptor_id = ? AND status = 'accepted'`, [userId]);
    // Freelancer profile: soft-deleted (hidden immediately)
    await conn.query('UPDATE freelancer_profiles SET deleted_at = COALESCE(deleted_at, NOW()), is_published = 0 WHERE user_id = ?', [userId]);
    await conn.query('DELETE FROM identity_aliases WHERE user_id = ?', [userId]);
    if (process.env.NODE_ENV === 'test' && process.env.TEST_FAIL_DELETION === '1') throw new Error('forced failure (test)');

    // Community content: anonymised to "Deleted user" (or fully removed from view if the user asked)
    if (deleteContent) {
      await conn.query(
        `UPDATE posts SET status = 'deleted', title = '[deleted]', body = NULL, url = NULL, link_title = NULL,
           link_description = NULL, link_image = NULL, media = NULL, skills = NULL, is_pinned = 0, alias = NULL WHERE author_id = ?`,
        [userId]
      );
      await conn.query(`UPDATE comments SET status = 'deleted', body = '[deleted]', alias = NULL WHERE author_id = ?`, [userId]);
    } else {
      // Content stays readable but is attributed to "Deleted user" (anonymous flag hides any name; alias cleared)
      await conn.query(`UPDATE posts SET is_anonymous = 1, alias = 'Deleted user', media = NULL WHERE author_id = ?`, [userId]);
      await conn.query(`UPDATE comments SET is_anonymous = 1, alias = 'Deleted user' WHERE author_id = ?`, [userId]);
    }
    await conn.query(
      `UPDATE messages SET body = NULL, attachments = NULL, link_preview = NULL, mentions = NULL,
         deleted_at = COALESCE(deleted_at, NOW()), pinned_at = NULL WHERE author_id = ?`,
      [userId]
    );
    await conn.query('DELETE FROM message_reactions WHERE user_id = ?', [userId]);
    await conn.query(`UPDATE media SET deleted_at = NOW() WHERE owner_id = ?`, [userId]);

    // Social graph and personal state
    await conn.query('DELETE FROM follows WHERE follower_id = ? OR followee_id = ?', [userId, userId]);
    await conn.query('DELETE FROM blocks WHERE blocker_id = ? OR blocked_id = ?', [userId, userId]);
    await conn.query('DELETE FROM saved_posts WHERE user_id = ?', [userId]);
    await conn.query('DELETE FROM notifications WHERE user_id = ?', [userId]);
    await conn.query('UPDATE notifications SET actor_id = NULL WHERE actor_id = ?', [userId]);
    await conn.query('DELETE FROM notification_preferences WHERE user_id = ?', [userId]);
    await conn.query('DELETE FROM push_subscriptions WHERE user_id = ?', [userId]);
    await conn.query('DELETE FROM channel_reads WHERE user_id = ?', [userId]);
    await conn.query('DELETE FROM voice_participants WHERE user_id = ?', [userId]);
    await conn.query('DELETE FROM verification_requests WHERE user_id = ?', [userId]);
    await conn.query('DELETE FROM user_badges WHERE user_id = ?', [userId]);
    await conn.query('UPDATE college_suggestions SET user_id = NULL WHERE user_id = ?', [userId]);
    await conn.query('UPDATE conversation_members SET left_at = COALESCE(left_at, NOW()) WHERE user_id = ?', [userId]);

    // Communities: leave everything, keep counts right
    const [memberships] = await conn.query('SELECT community_id FROM community_members WHERE user_id = ?', [userId]);
    await conn.query('DELETE FROM community_members WHERE user_id = ?', [userId]);
    for (const m of memberships) {
      await conn.query(
        `UPDATE communities SET member_count = (SELECT COUNT(*) FROM community_members WHERE community_id = ? AND status = 'active') WHERE id = ?`,
        [m.community_id, m.community_id]
      );
    }

    // Events: drop RSVPs (recount), cancel upcoming events they host
    const [rsvps] = await conn.query('SELECT event_id FROM event_rsvps WHERE user_id = ?', [userId]);
    await conn.query('DELETE FROM event_rsvps WHERE user_id = ?', [userId]);
    for (const r of rsvps) {
      await conn.query(
        `UPDATE events SET going_count = (SELECT COUNT(*) FROM event_rsvps WHERE event_id = ? AND status = 'going'),
           interested_count = (SELECT COUNT(*) FROM event_rsvps WHERE event_id = ? AND status = 'interested') WHERE id = ?`,
        [r.event_id, r.event_id, r.event_id]
      );
    }
    await conn.query(`UPDATE events SET status = 'cancelled' WHERE created_by = ? AND starts_at > NOW()`, [userId]);

    // Profile + account tombstone
    await conn.query(
      `UPDATE profiles SET full_name = 'Deleted user', username = NULL, phone = NULL, college = NULL, avatar_url = NULL,
         bio = NULL, banner_url = NULL, city = NULL, verified_college = NULL, is_verified_student = 0, show_activity = 0,
         dm_privacy = 'nobody', last_seen_at = NULL WHERE user_id = ?`,
      [userId]
    );
    await conn.query(
      `UPDATE users SET email = ?, password_hash = ?, google_sub = NULL, email_verified = 0, is_suspended = 1,
         suspended_at = NOW(), suspension_reason = 'Account deleted by user', deleted_at = NOW(),
         token_version = token_version + 1, college_id = NULL, city_id = NULL,
         phone = NULL, phone_updated_at = NULL, college_other_name = NULL, city_other_name = NULL, anon_alias = NULL
       WHERE id = ?`,
      [`deleted-${userId}@deleted.invalid`, `!deleted-${crypto.randomBytes(16).toString('hex')}`, userId]
    );
    await conn.query('DELETE FROM refresh_tokens WHERE user_id = ?', [userId]).catch(() => {});
    await conn.query('DELETE FROM password_reset_tokens WHERE user_id = ?', [userId]).catch(() => {});
    await conn.query('DELETE FROM email_verification_tokens WHERE user_id = ?', [userId]).catch(() => {});

    await conn.commit();
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }

  // Best-effort file cleanup after the database commit
  for (const f of filesToRemove) await fs.promises.unlink(f).catch(() => {});
  for (const m of mediaToRemove) await providers.byName(m.provider).remove(m.storage_key).catch(() => {});
  return { deleted: true, filesRemoved: filesToRemove.length, mediaRemoved: mediaToRemove.length };
}

module.exports = { deleteAccount, uploadPath };
