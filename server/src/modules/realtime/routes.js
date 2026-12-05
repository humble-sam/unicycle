/**
 * HTTP long-poll fallback for hosts without WebSocket support (clearly a fallback; see docs/DEPLOYMENT.md).
 *   GET  /api/realtime/poll?topics=a,b&cursor=N   waits up to 25 s for events after cursor
 *   POST /api/realtime/typing {topic}
 *   GET  /api/realtime/status                     reports which transports the server offers
 */
const express = require('express');
const bus = require('./bus');
const presence = require('./presence');
const { authorizeTopics, canSubscribe } = require('./authorize');
const { handleTyping } = require('./typing');
const { requireUser, optionalUser } = require('../core/auth');
const { asyncHandler, badRequest } = require('../core/http');

const router = express.Router();
const WAIT_MS = 25000;

router.get('/status', (req, res) => {
  res.json({
    websocket: process.env.REALTIME_WEBSOCKET !== 'off',
    longPoll: true,
    note: 'Clients try WebSocket at /ws first and fall back to long-polling automatically.',
  });
});

router.get('/poll', optionalUser, asyncHandler(async (req, res) => {
  bus.startTailer();
  const requested = String(req.query.topics || '').split(',').map((t) => t.trim()).filter(Boolean);
  if (req.user) requested.push(`user:${req.user.id}`);
  const topics = await authorizeTopics(requested, req.user);
  if (req.user) presence.touch(req.user.id);
  // No cursor = handshake: answer immediately with the current position so the next poll can wait for new events.
  if (req.query.cursor === undefined || req.query.cursor === '') {
    const [[row]] = await require('../../config/database').query('SELECT COALESCE(MAX(id), 0) AS id FROM realtime_events');
    return res.json({ events: [], cursor: Number(row.id), topics });
  }
  let cursor = Number(req.query.cursor);
  if (!Number.isFinite(cursor) || cursor < 0) cursor = bus.currentCursor();

  const immediate = await bus.eventsSince(topics, cursor);
  if (immediate.length || topics.length === 0) {
    const next = immediate.length ? immediate[immediate.length - 1].id : Math.max(cursor, bus.currentCursor());
    return res.json({ events: immediate, cursor: next, topics });
  }

  const wanted = new Set(topics);
  let done = false;
  const finish = (events) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    unsubscribe();
    const next = events.length ? events[events.length - 1].id : Math.max(cursor, bus.currentCursor());
    res.json({ events, cursor: next, topics });
  };
  const unsubscribe = bus.subscribe((evt) => {
    if (evt.id > cursor && wanted.has(evt.topic)) {
      // Small delay batches bursts (e.g. message + notification) into one response.
      setTimeout(async () => finish(await bus.eventsSince(topics, cursor)), 50);
    }
  });
  const timer = setTimeout(() => finish([]), WAIT_MS);
  req.on('close', () => {
    if (!done) { done = true; clearTimeout(timer); unsubscribe(); }
  });
}));

router.post('/typing', requireUser, asyncHandler(async (req, res) => {
  const topic = String(req.body.topic || '');
  if (!(await canSubscribe(topic, req.user))) throw badRequest('Unknown topic');
  await handleTyping(topic, req.user.id);
  res.json({ ok: true });
}));

module.exports = router;
