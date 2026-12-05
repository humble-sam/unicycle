// Typing indicators: throttled to one event per user per topic every 3 s. Round 2: events carry no identity —
// only an opaque per-topic token so a client can ignore its own events ("someone is typing…").
const bus = require('./bus');
const identity = require('../identity');

const last = new Map();

async function handleTyping(topic, userId) {
  if (!/^(channel|conversation):/.test(topic)) return;
  const key = `${topic}|${userId}`;
  const now = Date.now();
  if (now - (last.get(key) || 0) < 3000) return;
  last.set(key, now);
  if (last.size > 10000) last.clear();
  await bus.publish(topic, 'typing', { token: identity.opaque('typing', topic, userId) });
}

module.exports = { handleTyping };
