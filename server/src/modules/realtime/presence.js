/**
 * Presence: a user is "online" if profiles.last_seen_at is within ONLINE_WINDOW. Each process tracks its
 * own open sockets / long-poll clients and writes last_seen_at at most once per 45 s per user, which keeps
 * presence correct across processes without a shared in-memory store.
 */
const db = require('../../config/database');

const ONLINE_WINDOW_SECONDS = 120;
const WRITE_EVERY_MS = 45000;

const connections = new Map(); // userId -> open connection count
const lastWrite = new Map();   // userId -> ms

async function writeSeen(userId, force = false) {
  const now = Date.now();
  if (!force && now - (lastWrite.get(userId) || 0) < WRITE_EVERY_MS) return;
  lastWrite.set(userId, now);
  try {
    await db.query('UPDATE profiles SET last_seen_at = NOW() WHERE user_id = ?', [userId]);
  } catch {
    /* best effort */
  }
}

function connected(userId) {
  connections.set(userId, (connections.get(userId) || 0) + 1);
  writeSeen(userId, true);
}

function disconnected(userId) {
  const n = (connections.get(userId) || 1) - 1;
  if (n <= 0) connections.delete(userId);
  else connections.set(userId, n);
}

const touch = (userId) => writeSeen(userId);

// Keep connected users fresh even if they are idle.
const timer = setInterval(() => {
  for (const userId of connections.keys()) writeSeen(userId);
}, WRITE_EVERY_MS);
timer.unref();

/** Returns the subset of userIds currently online. */
async function onlineAmong(userIds) {
  if (!userIds.length) return new Set();
  const [rows] = await db.query(
    `SELECT user_id FROM profiles WHERE user_id IN (?) AND last_seen_at > NOW() - INTERVAL ${ONLINE_WINDOW_SECONDS} SECOND`,
    [userIds]
  );
  return new Set(rows.map((r) => r.user_id));
}

module.exports = { connected, disconnected, touch, onlineAmong, ONLINE_WINDOW_SECONDS };
