/**
 * WebSocket endpoint at /ws.
 *
 * Protocol (JSON frames):
 *   client → {type:'auth', token}                       must be first, within 10 s
 *   client → {type:'subscribe', topics:[...], cursor?}  server authorizes each topic, replays missed events
 *   client → {type:'unsubscribe', topics:[...]}
 *   client → {type:'typing', topic}                     channel:/conversation: topics the user can write to
 *   client → {type:'ping'}
 *   server → {type:'ready', userId, cursor} | {type:'subscribed', topics} | {type:'event', id, topic, event, payload}
 *            {type:'error', error} | {type:'pong'}
 *
 * Tokens are sent in the first frame rather than the URL so they never land in access logs.
 */
const { WebSocketServer } = require('ws');
const bus = require('./bus');
const presence = require('./presence');
const { authorizeTopics, canSubscribe } = require('./authorize');
const { userFromToken } = require('../core/auth');
const { handleTyping } = require('./typing');

const REVALIDATE_MS = 60000;
const HEARTBEAT_MS = 30000;

function send(ws, msg) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function attach(server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  bus.startTailer();

  server.on('upgrade', (req, socket, head) => {
    let pathname;
    try {
      pathname = new URL(req.url, 'http://localhost').pathname;
    } catch {
      pathname = '';
    }
    if (pathname !== '/ws') return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.user = null;
    ws.topics = new Set();
    ws.on('pong', () => { ws.isAlive = true; });

    const authTimer = setTimeout(() => { if (!ws.user) ws.close(4001, 'auth timeout'); }, 10000);

    const unsubscribeBus = bus.subscribe((evt) => {
      if (ws.topics.has(evt.topic)) send(ws, { type: 'event', ...evt });
      // Access revoked for this user: drop the topic immediately.
      if (ws.user && evt.topic === `user:${ws.user.id}` && evt.event === 'access_revoked') {
        for (const t of evt.payload.topics || []) ws.topics.delete(t);
      }
    });

    const revalidate = setInterval(async () => {
      if (!ws.user || ws.topics.size === 0) return;
      const allowed = new Set(await authorizeTopics([...ws.topics], ws.user));
      for (const t of [...ws.topics]) if (!allowed.has(t)) ws.topics.delete(t);
    }, REVALIDATE_MS);

    ws.on('message', async (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return send(ws, { type: 'error', error: 'bad frame' });
      }

      if (!ws.user) {
        if (msg.type !== 'auth') return ws.close(4001, 'auth required');
        const user = await userFromToken(msg.token);
        if (!user) return ws.close(4003, 'invalid token');
        clearTimeout(authTimer);
        ws.user = user;
        ws.topics.add(`user:${user.id}`);
        presence.connected(user.id);
        return send(ws, { type: 'ready', userId: user.id, cursor: bus.currentCursor() });
      }

      switch (msg.type) {
        case 'subscribe': {
          const requested = Array.isArray(msg.topics) ? msg.topics.filter((t) => typeof t === 'string') : [];
          const allowed = await authorizeTopics(requested, ws.user);
          allowed.forEach((t) => ws.topics.add(t));
          send(ws, { type: 'subscribed', topics: allowed, denied: requested.filter((t) => !allowed.includes(t)) });
          const cursor = Number(msg.cursor);
          if (Number.isFinite(cursor) && cursor > 0 && allowed.length) {
            const missed = await bus.eventsSince(allowed, cursor);
            missed.forEach((evt) => send(ws, { type: 'event', ...evt }));
          }
          break;
        }
        case 'unsubscribe':
          (msg.topics || []).forEach((t) => { if (t !== `user:${ws.user.id}`) ws.topics.delete(t); });
          break;
        case 'typing':
          if (typeof msg.topic === 'string' && ws.topics.has(msg.topic) && (await canSubscribe(msg.topic, ws.user))) {
            handleTyping(msg.topic, ws.user.id).catch(() => {});
          }
          break;
        case 'ping':
          presence.touch(ws.user.id);
          send(ws, { type: 'pong' });
          break;
        default:
          send(ws, { type: 'error', error: 'unknown type' });
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimer);
      clearInterval(revalidate);
      unsubscribeBus();
      if (ws.user) presence.disconnected(ws.user.id);
    });
    ws.on('error', () => {});
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.ping();
    }
  }, HEARTBEAT_MS);
  heartbeat.unref();
  wss.on('close', () => clearInterval(heartbeat));

  return wss;
}

module.exports = { attach };
