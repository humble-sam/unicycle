/**
 * GIF search (optional provider) and community custom emojis.
 *   GET  /api/gifs/status
 *   GET  /api/gifs/search?q=          proxied so the API key stays server-side (Tenor v2; GIF_PROVIDER=tenor, TENOR_API_KEY)
 *   GET  /api/emojis/:slug            custom emojis for a community
 *   POST /api/emojis/:slug            {name, mediaId} community admins
 *   DELETE /api/emojis/:slug/:id
 */
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { body, param, query } = require('express-validator');
const db = require('../../config/database');
const access = require('../communities/access');
const { requireUser, optionalUser } = require('../core/auth');
const { searchLimiter } = require('../core/limits');
const { asyncHandler, validate, badRequest, notFound, conflict } = require('../core/http');

const gifs = express.Router();
const emojis = express.Router();

const gifConfigured = () => process.env.GIF_PROVIDER === 'tenor' && Boolean(process.env.TENOR_API_KEY);

gifs.get('/status', (req, res) => res.json({ configured: gifConfigured(), provider: gifConfigured() ? 'tenor' : null }));

gifs.get('/search', requireUser, searchLimiter, [query('q').optional().isString().isLength({ max: 50 }), validate], asyncHandler(async (req, res) => {
  if (!gifConfigured()) return res.status(503).json({ error: 'GIF search is not configured', code: 'gif_not_configured' });
  const params = new URLSearchParams({
    key: process.env.TENOR_API_KEY, client_key: 'unicycle', limit: '24', contentfilter: 'high', media_filter: 'tinygif,gif',
  });
  const endpoint = req.query.q ? 'search' : 'featured';
  if (req.query.q) params.set('q', req.query.q);
  const r = await fetch(`https://tenor.googleapis.com/v2/${endpoint}?${params}`, { signal: AbortSignal.timeout(5000) });
  if (!r.ok) return res.status(502).json({ error: 'GIF provider is unavailable right now' });
  const data = await r.json();
  res.json({
    results: (data.results || []).map((g) => ({
      id: g.id, description: g.content_description,
      preview: g.media_formats.tinygif && g.media_formats.tinygif.url,
      url: (g.media_formats.gif || g.media_formats.tinygif).url,
    })).filter((g) => g.preview && g.url),
  });
}));

emojis.get('/:slug', optionalUser, asyncHandler(async (req, res) => {
  const { community } = await access.requireView(req.params.slug, req.user);
  const [rows] = await db.query('SELECT id, name, media_id FROM custom_emojis WHERE community_id = ? ORDER BY name', [community.id]);
  res.json({ emojis: rows.map((e) => ({ id: e.id, name: e.name, code: `:${e.name}:`, url: `/api/media/${e.media_id}` })) });
}));

emojis.post('/:slug', requireUser, [body('name').isString().matches(/^[a-z0-9_]{2,32}$/), body('mediaId').isUUID(), validate], asyncHandler(async (req, res) => {
  const { community } = await access.requireCommunityAdmin(req.params.slug, req.user);
  const [[m]] = await db.query(`SELECT id, kind, size_bytes FROM media WHERE id = ? AND owner_id = ? AND scope_type = 'draft' AND deleted_at IS NULL`, [req.body.mediaId, req.user.id]);
  if (!m || m.kind !== 'image') throw badRequest('Upload a small image first');
  if (m.size_bytes > 512 * 1024) throw badRequest('Emoji images must be under 512 KB');
  const [[{ n }]] = await db.query('SELECT COUNT(*) AS n FROM custom_emojis WHERE community_id = ?', [community.id]);
  if (n >= 50) throw badRequest('Communities can have up to 50 custom emojis');
  try {
    await db.query('INSERT INTO custom_emojis (id, community_id, name, media_id, created_by) VALUES (?, ?, ?, ?, ?)', [uuidv4(), community.id, req.body.name, m.id, req.user.id]);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw conflict('An emoji with that name exists');
    throw err;
  }
  await db.query(`UPDATE media SET scope_type = 'emoji', scope_id = ?, visibility = 'public' WHERE id = ?`, [community.id, m.id]);
  res.status(201).json({ ok: true });
}));

emojis.delete('/:slug/:id', requireUser, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const { community } = await access.requireCommunityAdmin(req.params.slug, req.user);
  const [r] = await db.query('DELETE FROM custom_emojis WHERE id = ? AND community_id = ?', [req.params.id, community.id]);
  if (!r.affectedRows) throw notFound();
  res.json({ ok: true });
}));

module.exports = { gifs, emojis };
