/**
 * Realtime event bus.
 *
 * publish() appends to `realtime_events` and notifies in-process listeners immediately. A tailer in every
 * process reads new rows (by id) so events published by other processes are delivered too. Both the
 * WebSocket server and the long-poll endpoint consume this bus, so delivery semantics are identical.
 *
 * Topics: channel:<id> | conversation:<id> | user:<id> | community:<id>
 */
const { EventEmitter } = require('events');
const db = require('../../config/database');

const emitter = new EventEmitter();
emitter.setMaxListeners(0);

let lastId = 0;        // tailer cursor: only advanced by reading the table, never by local publishes
let latestSeen = 0;    // highest id seen from any source (exposed as the resume cursor)
let tailing = null;
const delivered = new Set(); // ids already emitted locally (avoid double delivery from the tailer)

function remember(id) {
  delivered.add(id);
  if (delivered.size > 5000) {
    const first = delivered.values().next().value;
    delivered.delete(first);
  }
}

function emitEvent(evt) {
  remember(evt.id);
  if (evt.id > latestSeen) latestSeen = evt.id;
  emitter.emit('event', evt);
}

async function publish(topic, event, payload) {
  const json = JSON.stringify(payload ?? {});
  try {
    const [res] = await db.query(
      'INSERT INTO realtime_events (topic, event, payload) VALUES (?, ?, ?)',
      [topic, event, json]
    );
    emitEvent({ id: Number(res.insertId), topic, event, payload: payload ?? {}, at: Date.now() });
  } catch (err) {
    // Realtime is best-effort: never fail the user's write because fan-out failed.
    console.error('[realtime] publish failed:', err.message);
  }
}

const publishMany = (topics, event, payload) => Promise.all(topics.map((t) => publish(t, event, payload)));

async function initCursor() {
  const [[row]] = await db.query('SELECT COALESCE(MAX(id), 0) AS id FROM realtime_events');
  lastId = Math.max(lastId, Number(row.id));
  latestSeen = Math.max(latestSeen, lastId);
}

async function tailOnce() {
  const [rows] = await db.query(
    'SELECT id, topic, event, payload FROM realtime_events WHERE id > ? ORDER BY id LIMIT 500',
    [lastId]
  );
  for (const r of rows) {
    const id = Number(r.id);
    if (id > lastId) lastId = id;
    if (id > latestSeen) latestSeen = id;
    if (delivered.has(id)) continue;
    remember(id);
    const payload = typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload;
    emitter.emit('event', { id, topic: r.topic, event: r.event, payload, at: Date.now() });
  }
}

function startTailer(intervalMs = 700) {
  if (tailing) return;
  let busy = false;
  const tick = async () => {
    if (busy || emitter.listenerCount('event') === 0) return;
    busy = true;
    try { await tailOnce(); } catch (err) { console.error('[realtime] tail error:', err.message); }
    busy = false;
  };
  initCursor().catch(() => {}).finally(() => {
    tailing = setInterval(tick, intervalMs);
    tailing.unref();
  });
}

function stopTailer() {
  if (tailing) clearInterval(tailing);
  tailing = null;
}

/** Events after `cursor` for the given topics (used by long-poll and WS resume). */
async function eventsSince(topics, cursor, limit = 200) {
  if (topics.length === 0) return [];
  const [rows] = await db.query(
    `SELECT id, topic, event, payload FROM realtime_events
     WHERE id > ? AND topic IN (?) ORDER BY id LIMIT ?`,
    [cursor, topics, limit]
  );
  return rows.map((r) => ({
    id: Number(r.id), topic: r.topic, event: r.event,
    payload: typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload,
  }));
}

const currentCursor = () => latestSeen;
const subscribe = (fn) => { emitter.on('event', fn); return () => emitter.off('event', fn); };

module.exports = { publish, publishMany, subscribe, eventsSince, startTailer, stopTailer, currentCursor, initCursor };
