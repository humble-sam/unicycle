/**
 * Voice rooms (voice channels). Presence is tracked in voice_participants with a heartbeat; stale rows are
 * removed by the cleanup job, and on explicit leave.
 *   GET  /api/voice/status
 *   GET  /api/voice/:channelId/participants
 *   POST /api/voice/:channelId/join        → { token, url } (403 if no permission, 503 if not configured)
 *   POST /api/voice/:channelId/heartbeat   { muted }
 *   POST /api/voice/:channelId/leave
 */
const express = require('express');
const { body, param } = require('express-validator');
const db = require('../../config/database');
const access = require('../communities/access');
const bus = require('../realtime/bus');
const voice = require('./adapter');
const { requireUser, optionalUser } = require('../core/auth');
const { asyncHandler, validate, badRequest } = require('../core/http');

const router = express.Router();
const STALE_SECONDS = 45;

router.get('/status', (req, res) => {
  const adapter = voice.current();
  res.json({ configured: adapter.isConfigured(), provider: adapter.info().provider });
});

async function participants(channelId) {
  const [rows] = await db.query(
    `SELECT v.user_id, v.is_muted, v.joined_at, p.username, p.full_name, p.avatar_url FROM voice_participants v
     JOIN profiles p ON p.user_id = v.user_id
     WHERE v.channel_id = ? AND v.last_seen_at > NOW() - INTERVAL ${STALE_SECONDS} SECOND ORDER BY v.joined_at`,
    [channelId]
  );
  return rows.map((r) => ({ id: r.user_id, username: r.username, name: r.full_name, avatarUrl: r.avatar_url, muted: Boolean(r.is_muted), joinedAt: r.joined_at }));
}

async function voiceChannel(channelId, user, write) {
  const ctx = write ? await access.requireChannelWrite(channelId, user) : await access.requireChannelRead(channelId, user);
  if (ctx.channel.type !== 'voice') throw badRequest('Not a voice channel');
  return ctx;
}

router.get('/:channelId/participants', optionalUser, [param('channelId').isUUID(), validate], asyncHandler(async (req, res) => {
  await voiceChannel(req.params.channelId, req.user, false);
  res.json({ participants: await participants(req.params.channelId), configured: voice.current().isConfigured() });
}));

router.post('/:channelId/join', requireUser, [param('channelId').isUUID(), validate], asyncHandler(async (req, res) => {
  const { channel } = await voiceChannel(req.params.channelId, req.user, true);
  const adapter = voice.current();
  if (!adapter.isConfigured()) {
    return res.status(503).json({ error: 'Voice is not configured on this server yet', code: 'voice_not_configured' });
  }
  const [[p]] = await db.query('SELECT full_name, username FROM profiles WHERE user_id = ?', [req.user.id]);
  const token = await adapter.createJoinToken({ roomName: `channel-${channel.id}`, identity: req.user.id, name: p.full_name || p.username });
  await db.query(
    `INSERT INTO voice_participants (channel_id, user_id) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE joined_at = IF(last_seen_at < NOW() - INTERVAL ${STALE_SECONDS} SECOND, NOW(), joined_at), last_seen_at = NOW(), is_muted = 0`,
    [channel.id, req.user.id]
  );
  await bus.publish(`channel:${channel.id}`, 'voice_participants', { participants: await participants(channel.id) });
  res.json({ token, url: adapter.info().url, room: `channel-${channel.id}` });
}));

router.post('/:channelId/heartbeat', requireUser, [param('channelId').isUUID(), body('muted').optional().isBoolean(), validate], asyncHandler(async (req, res) => {
  const { channel } = await voiceChannel(req.params.channelId, req.user, false);
  const [r] = await db.query('UPDATE voice_participants SET last_seen_at = NOW(), is_muted = ? WHERE channel_id = ? AND user_id = ?', [req.body.muted ? 1 : 0, channel.id, req.user.id]);
  if (!r.affectedRows) throw badRequest('Join the room first');
  if (req.body.muted !== undefined) await bus.publish(`channel:${channel.id}`, 'voice_participants', { participants: await participants(channel.id) });
  res.json({ ok: true });
}));

router.post('/:channelId/leave', requireUser, [param('channelId').isUUID(), validate], asyncHandler(async (req, res) => {
  await db.query('DELETE FROM voice_participants WHERE channel_id = ? AND user_id = ?', [req.params.channelId, req.user.id]);
  await bus.publish(`channel:${req.params.channelId}`, 'voice_participants', { participants: await participants(req.params.channelId) });
  res.json({ ok: true });
}));

module.exports = { router, participants };
