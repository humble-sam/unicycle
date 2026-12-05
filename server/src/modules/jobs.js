/**
 * Lightweight in-process background jobs (no external scheduler needed on shared hosting).
 * Every job is idempotent, so running in several processes at once is harmless.
 *  - every minute:  event reminders (1 hour before start), stale voice participants cleanup
 *  - every hour:    prune realtime_events older than 6 hours, expire old verification codes
 *  - every 5 min:   storage cleanup queue (images of deleted listings), through the storage abstraction
 */
const db = require('../config/database');
const bus = require('./realtime/bus');
const { notify } = require('./notifications/service');

async function eventReminders() {
  const [rows] = await db.query(
    `SELECT r.event_id, r.user_id, e.title, e.starts_at, e.community_id FROM event_rsvps r JOIN events e ON e.id = r.event_id
     WHERE e.status = 'scheduled' AND r.reminder_sent_at IS NULL
       AND e.starts_at BETWEEN NOW() AND NOW() + INTERVAL 60 MINUTE LIMIT 500`
  );
  for (const r of rows) {
    const [res] = await db.query('UPDATE event_rsvps SET reminder_sent_at = NOW() WHERE event_id = ? AND user_id = ? AND reminder_sent_at IS NULL', [r.event_id, r.user_id]);
    if (!res.affectedRows) continue; // another process got it
    await notify(r.user_id, {
      type: 'event_reminder', communityId: r.community_id, entityType: 'event', entityId: r.event_id,
      title: `Starting soon: ${r.title}`, body: 'Your event starts within the hour.', link: `/events/${r.event_id}`,
    });
  }
}

async function voiceCleanup() {
  const [stale] = await db.query('SELECT DISTINCT channel_id FROM voice_participants WHERE last_seen_at < NOW() - INTERVAL 45 SECOND');
  if (!stale.length) return;
  await db.query('DELETE FROM voice_participants WHERE last_seen_at < NOW() - INTERVAL 45 SECOND');
  const { participants } = require('./voice/routes');
  for (const s of stale) {
    await bus.publish(`channel:${s.channel_id}`, 'voice_participants', { participants: await participants(s.channel_id) });
  }
}

/** Removes files queued by soft deletes (e.g. listing images). Failures are retried up to 5 times. */
async function storageCleanup(limit = 100) {
  const { byName } = require('./storage/providers');
  const [rows] = await db.query('SELECT id, provider, storage_key FROM storage_cleanup_queue WHERE processed_at IS NULL AND attempts < 5 ORDER BY id LIMIT ?', [limit]);
  let removed = 0;
  for (const r of rows) {
    try {
      await byName(r.provider).remove(r.storage_key);
      await db.query('UPDATE storage_cleanup_queue SET processed_at = NOW(), attempts = attempts + 1, last_error = NULL WHERE id = ?', [r.id]);
      removed += 1;
    } catch (err) {
      await db.query('UPDATE storage_cleanup_queue SET attempts = attempts + 1, last_error = ? WHERE id = ?', [String(err.message).slice(0, 255), r.id]);
    }
  }
  return removed;
}

async function hourly() {
  await require('./tasks/service').expireOverdue();
  await db.query('DELETE FROM realtime_events WHERE created_at < NOW() - INTERVAL 6 HOUR');
  await db.query(`UPDATE verification_requests SET code_hash = NULL WHERE code_expires_at < NOW() - INTERVAL 1 DAY AND code_hash IS NOT NULL`);
}

const safe = (fn) => () => fn().catch((err) => {
  if (err.code !== 'ER_NO_SUCH_TABLE') console.error(`[jobs] ${fn.name} failed:`, err.message);
});

let started = false;
function start() {
  if (started || process.env.NODE_ENV === 'test') return;
  started = true;
  setInterval(safe(eventReminders), 60 * 1000).unref();
  setInterval(safe(voiceCleanup), 30 * 1000).unref();
  setInterval(safe(hourly), 60 * 60 * 1000).unref();
  setInterval(safe(storageCleanup), 5 * 60 * 1000).unref();
  setTimeout(safe(hourly), 10 * 1000).unref();
}

module.exports = { start, eventReminders, voiceCleanup, hourly, storageCleanup };
