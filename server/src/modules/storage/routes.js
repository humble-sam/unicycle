/**
 * Media upload + authorized serving.
 *   POST /api/media            multipart field "file", optional "kind" hint (voice). Returns {id, kind, ...}.
 *   GET  /api/media/:id        streams the file if the viewer may see what it is attached to.
 *   DELETE /api/media/:id      owner deletes an unattached (draft) upload.
 *
 * Validation: size limit per kind, extension + declared MIME + magic-number sniffing must agree; images are
 * re-encoded with sharp (strips EXIF/GPS). Filenames are generated (uuid) — user names are never used on disk.
 */
const express = require('express');
const multer = require('multer');
const sharp = require('sharp');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { param } = require('express-validator');
const db = require('../../config/database');
const providers = require('./providers');
const access = require('../communities/access');
const safety = require('../moderation/imageSafety');
const signing = require('./signing');
const { requireUser, optionalUser } = require('../core/auth');
const { uploadLimiter } = require('../core/limits');
const { asyncHandler, validate, badRequest, notFound, forbidden } = require('../core/http');

const router = express.Router();

const MB = 1024 * 1024;
const KINDS = {
  image: { max: 10 * MB, types: { 'image/jpeg': ['jpg', 'jpeg'], 'image/png': ['png'], 'image/webp': ['webp'], 'image/gif': ['gif'] } },
  video: { max: 50 * MB, types: { 'video/mp4': ['mp4'], 'video/webm': ['webm'], 'video/quicktime': ['mov'] } },
  file: { max: 20 * MB, types: { 'application/pdf': ['pdf'] } },
  voice: { max: 5 * MB, types: { 'audio/webm': ['webm', 'weba'], 'audio/ogg': ['ogg', 'oga'], 'audio/mp4': ['m4a', 'mp4'], 'audio/mpeg': ['mp3'] } },
};
const MAX_UPLOAD = Math.max(...Object.values(KINDS).map((k) => k.max));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD, files: 1 } });

async function sniff(buffer) {
  const { fileTypeFromBuffer } = await import('file-type');
  return fileTypeFromBuffer(buffer);
}

function kindFor(mime, hint) {
  if (hint === 'voice' && KINDS.voice.types[mime]) return 'voice';
  // A webm/mp4 container can be audio or video; trust the client hint only to pick between them.
  for (const [kind, def] of Object.entries(KINDS)) {
    if (kind === 'voice') continue;
    if (def.types[mime]) return kind;
  }
  if (KINDS.voice.types[mime]) return 'voice';
  return null;
}

// Round 2: no images, videos, voice notes or files in communities, chats or DMs. Uploads are rejected before any
// bytes are parsed. (Marketplace listing photos use /api/products; existing media stays readable below.)
router.post('/', (req, res) => {
  res.status(410).json({ error: 'Images, videos and files cannot be shared in communities or chats', code: 'uploads_disabled' });
});

/** Can `user` view media `m`? Mirrors the visibility of what the file is attached to. */
async function canView(m, user) {
  if (user && m.owner_id === user.id) return true;
  switch (m.scope_type) {
    case 'post': {
      const [[p]] = await db.query('SELECT community_id, status FROM posts WHERE id = ?', [m.scope_id]);
      if (!p || p.status === 'deleted') return false;
      const ctx = await access.loadAccess(p.community_id, user).catch(() => null);
      return Boolean(ctx && ctx.access.canViewContent && (p.status === 'published' || ctx.access.canModerate));
    }
    case 'message': {
      const [[msg]] = await db.query('SELECT channel_id, conversation_id, deleted_at FROM messages WHERE id = ?', [m.scope_id]);
      if (!msg || msg.deleted_at) return false;
      if (msg.channel_id) return Boolean(await access.requireChannelRead(msg.channel_id, user).catch(() => null));
      if (!user) return false;
      const [r] = await db.query('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ? AND left_at IS NULL', [msg.conversation_id, user.id]);
      return r.length > 0;
    }
    case 'community':
    case 'profile':
    case 'emoji':
      return true;
    default:
      return false; // drafts: owner only
  }
}

router.get('/:id', optionalUser, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const [[m]] = await db.query('SELECT * FROM media WHERE id = ? AND deleted_at IS NULL', [req.params.id]);
  let viewer = req.user;
  if (!viewer && req.query.t) {
    const signedFor = signing.verify(req.params.id, String(req.query.t));
    if (signedFor) {
      const [[u]] = await db.query('SELECT id FROM users WHERE id = ? AND is_suspended = 0', [signedFor]);
      if (u) viewer = { id: u.id };
    }
  }
  if (!m || !(await canView(m, viewer))) throw notFound('File not found');
  const provider = providers.byName(m.provider);
  // Public S3 objects can be redirected to a short-lived signed URL; everything else is streamed.
  if (provider.name === 's3' && m.visibility === 'public') {
    const url = await provider.signedUrl(m.storage_key, 300);
    if (url) return res.redirect(302, url);
  }
  res.setHeader('Content-Type', m.mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', m.visibility === 'public' ? 'public, max-age=86400' : 'private, no-store');
  const inline = ['image', 'video', 'voice'].includes(m.kind) || m.mime === 'application/pdf';
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(m.original_name || 'file')}"`);
  if (m.mime === 'application/pdf') res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'");
  const stream = await provider.get(m.storage_key);
  stream.on('error', () => { if (!res.headersSent) res.status(404).end(); else res.end(); });
  stream.pipe(res);
}));

router.delete('/:id', requireUser, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const [[m]] = await db.query('SELECT * FROM media WHERE id = ? AND deleted_at IS NULL', [req.params.id]);
  if (!m || m.owner_id !== req.user.id) throw notFound('File not found');
  if (m.scope_type !== 'draft') throw forbidden('Delete the post or message this file is attached to instead');
  await db.query('UPDATE media SET deleted_at = NOW() WHERE id = ?', [m.id]);
  await providers.byName(m.provider).remove(m.storage_key);
  res.json({ ok: true });
}));

module.exports = { router, canView, KINDS };
