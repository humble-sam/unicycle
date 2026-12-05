// Shared helpers for the platform admin API (see docs/ADMIN_AUDIT.md for the permission matrix).
const db = require('../../config/database');
const { logActivity } = require('../../middleware/adminAuth');

/** Writes to admin_activity_logs (the admin audit trail). */
const audit = (req, action, entityType, entityId, details) => logActivity(req.admin.id, action, entityType, entityId, details, req.ip);

const slugify = (s, max = 60) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max);

/** Runs fn(conn) in a transaction on a pooled connection. */
async function withTransaction(fn) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn(conn);
    await conn.commit();
    return out;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

const num = (v) => Number(v || 0);

module.exports = { audit, slugify, withTransaction, num };
