/**
 * Threaded comments (round 2). Returned flat (with parentId + depth) and assembled into a tree on the client.
 * Each comment is published as Anonymous (per-community alias) or under the author's display name; the mode is
 * stored with the comment and cannot change afterwards.
 *   GET    /api/posts/:postId/comments?sort=best|new
 *   POST   /api/posts/:postId/comments        {body, parentId?, mode?: anonymous|real}
 *   PATCH  /api/comments/:id                  {body}
 *   DELETE /api/comments/:id
 *   POST   /api/comments/:id/vote             {value}
 *   POST   /api/comments/:id/moderate         {action: remove|restore, reason?}
 */
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { body, param, query } = require('express-validator');
const db = require('../../config/database');
const access = require('../communities/access');
const identity = require('../identity');
const { blockedUserIds } = require('./service');
const { applyVote, loadPostForViewer } = require('./routes');
const { cleanText, assertAllowed, assertLinkPolicy } = require('../moderation/filter');
const { logModeration } = require('../moderation/log');
const { notify } = require('../notifications/service');
const { truncate } = require('../core/text');
const { requireUser, optionalUser } = require('../core/auth');
const { commentLimiter, voteLimiter } = require('../core/limits');
const { asyncHandler, validate, badRequest, forbidden, notFound } = require('../core/http');

const postComments = express.Router({ mergeParams: true });
const comments = express.Router();
const MAX_DEPTH = 8;

const ORDER = {
  best: 'c.score DESC, c.created_at ASC',
  new: 'c.created_at DESC',
  top: 'c.score DESC, c.created_at DESC', // legacy alias
};

const COMMENT_SELECT = `c.*, p.community_id, ap.full_name AS author_name, (au.deleted_at IS NOT NULL) AS author_deleted
  FROM comments c JOIN posts p ON p.id = c.post_id JOIN profiles ap ON ap.user_id = c.author_id JOIN users au ON au.id = c.author_id`;

function serialize(row, { viewerId, canModerate, votes }) {
  const removed = row.status !== 'published';
  const author = removed ? null : identity.publicAuthor(row, { contextType: 'community', contextId: row.community_id, viewerId });
  return {
    id: row.id, postId: row.post_id, parentId: row.parent_id, depth: row.depth,
    author, isAnonymous: Boolean(row.is_anonymous),
    body: removed ? (row.status === 'removed' ? '[removed by moderator]' : '[deleted]') : row.body,
    status: row.status, score: row.score, upvotes: row.upvotes, downvotes: row.downvotes,
    editedAt: row.edited_at, createdAt: row.created_at,
    viewer: { vote: votes.get(row.id) || 0, isAuthor: Boolean(author && author.isMine), canModerate },
  };
}

postComments.get('/', optionalUser, [param('postId').isUUID(), query('sort').optional().isIn(Object.keys(ORDER)), validate], asyncHandler(async (req, res) => {
  const { row: post, access: a } = await loadPostForViewer(req.params.postId, req.user);
  const viewerId = req.user ? req.user.id : null;
  const blocked = await blockedUserIds(viewerId);
  const [rows] = await db.query(`SELECT ${COMMENT_SELECT} WHERE c.post_id = ? ORDER BY ${ORDER[req.query.sort || 'best']} LIMIT 500`, [post.id]);
  const ids = rows.map((r) => r.id);
  const votes = new Map();
  if (viewerId && ids.length) {
    const [v] = await db.query('SELECT comment_id, value FROM comment_votes WHERE user_id = ? AND comment_id IN (?)', [viewerId, ids]);
    v.forEach((x) => votes.set(x.comment_id, x.value));
  }
  const visible = rows.filter((r) => !blocked.has(r.author_id) || a.canModerate);
  res.json({ comments: visible.map((r) => serialize(r, { viewerId, canModerate: a.canModerate, votes })) });
}));

postComments.post('/', requireUser, commentLimiter, [
  param('postId').isUUID(),
  body('body').isString().trim().isLength({ min: 1, max: 10000 }).withMessage('Comment must be 1–10,000 characters'),
  body('parentId').optional({ nullable: true }).isUUID(),
  body('mode').optional().isIn(identity.MODES),
  body('anonymous').optional().isBoolean(), // legacy clients
  validate,
], asyncHandler(async (req, res) => {
  const { row: post } = await loadPostForViewer(req.params.postId, req.user);
  const { community, access: a } = await access.requireParticipation(post.community_id, req.user);
  if (post.status !== 'published') throw badRequest('Comments are closed on this post');
  if (post.is_locked && !a.canModerate) throw forbidden('This thread is locked', 'locked');

  const [[prof]] = await db.query('SELECT default_identity_mode FROM profiles WHERE user_id = ?', [req.user.id]);
  const legacy = req.body.anonymous === true ? 'anonymous' : req.body.anonymous === false ? 'real' : null;
  const mode = identity.normalizeMode(req.body.mode || legacy, prof.default_identity_mode);

  const text = cleanText(req.body.body, 10000);
  if (!text) throw badRequest('Comment cannot be empty');
  await assertAllowed([text], community.id);
  const [[u]] = await db.query('SELECT created_at FROM users WHERE id = ?', [req.user.id]);
  assertLinkPolicy(text, u.created_at);

  let depth = 0;
  let parent = null;
  if (req.body.parentId) {
    const [[p]] = await db.query('SELECT id, author_id, depth, status FROM comments WHERE id = ? AND post_id = ?', [req.body.parentId, post.id]);
    if (!p) throw badRequest('The comment you are replying to was not found');
    if (p.status !== 'published') throw badRequest('You cannot reply to a removed comment');
    parent = p;
    depth = Math.min(p.depth + 1, MAX_DEPTH);
  }

  // Blocking: you cannot reply to someone who blocked you (or whom you blocked).
  const blocked = await blockedUserIds(req.user.id);
  if (parent && blocked.has(parent.author_id)) throw forbidden('You cannot reply to this person');

  const alias = mode === 'anonymous' ? (await identity.getAlias('community', community.id, req.user.id)).alias : null;
  const id = uuidv4();
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      'INSERT INTO comments (id, post_id, parent_id, author_id, is_anonymous, alias, body, depth) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [id, post.id, parent ? parent.id : null, req.user.id, mode === 'anonymous' ? 1 : 0, alias, text, depth]
    );
    await conn.query('UPDATE posts SET comment_count = comment_count + 1 WHERE id = ?', [post.id]);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  const recipient = parent ? parent.author_id : post.author_id;
  if (!blocked.has(recipient)) {
    notify(recipient, {
      type: 'reply', actorId: req.user.id, communityId: community.id, entityType: 'comment', entityId: id,
      title: parent ? 'New reply to your comment' : `New comment on your post "${truncate(post.title, 80)}"`,
      body: truncate(text, 140), link: `/c/${community.slug}/p/${post.id}#comment-${id}`,
    }).catch(() => {});
  }

  const [rows] = await db.query(`SELECT ${COMMENT_SELECT} WHERE c.id = ?`, [id]);
  res.status(201).json({ comment: serialize(rows[0], { viewerId: req.user.id, canModerate: a.canModerate, votes: new Map() }) });
}));

async function loadComment(id, user) {
  const [[c]] = await db.query('SELECT * FROM comments WHERE id = ?', [id]);
  if (!c) throw notFound('Comment not found');
  const ctx = await loadPostForViewer(c.post_id, user);
  return { comment: c, ...ctx };
}

comments.patch('/:id', requireUser, [param('id').isUUID(), body('body').isString().trim().isLength({ min: 1, max: 10000 }), validate], asyncHandler(async (req, res) => {
  const { comment, row: post, community } = await loadComment(req.params.id, req.user);
  if (comment.author_id !== req.user.id) throw forbidden('You can only edit your own comments');
  if (comment.status !== 'published') throw badRequest('This comment can no longer be edited');
  if (post.is_locked) throw forbidden('This thread is locked');
  const text = cleanText(req.body.body, 10000);
  await assertAllowed([text], community.id);
  await db.query('UPDATE comments SET body = ?, edited_at = NOW() WHERE id = ?', [text, comment.id]);
  res.json({ ok: true, body: text, editedAt: new Date().toISOString() });
}));

comments.delete('/:id', requireUser, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const [[c]] = await db.query('SELECT id, author_id, status FROM comments WHERE id = ?', [req.params.id]);
  if (!c || c.author_id !== req.user.id) throw notFound('Comment not found');
  if (c.status === 'published') await db.query(`UPDATE comments SET status = 'deleted' WHERE id = ?`, [c.id]);
  res.json({ ok: true });
}));

comments.post('/:id/vote', requireUser, voteLimiter, [param('id').isUUID(), body('value').isIn([-1, 0, 1]), validate], asyncHandler(async (req, res) => {
  const { comment, row: post } = await loadComment(req.params.id, req.user);
  if (comment.author_id === req.user.id) throw badRequest('You cannot vote on your own comment', 'self_vote');
  if (comment.status !== 'published') throw badRequest('This comment cannot be voted on');
  await access.requireParticipation(post.community_id, req.user);
  res.json(await applyVote({ table: 'comment_votes', target: 'comments', key: 'comment_id', karma: 'comment_karma', id: comment.id, userId: req.user.id, value: Number(req.body.value) }));
}));

comments.post('/:id/moderate', requireUser, [param('id').isUUID(), body('action').isIn(['remove', 'restore']), body('reason').optional().isString().isLength({ max: 255 }), validate], asyncHandler(async (req, res) => {
  const [[c]] = await db.query('SELECT c.*, p.community_id FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.id = ?', [req.params.id]);
  if (!c) throw notFound('Comment not found');
  const { community } = await access.requireModerator(c.community_id, req.user);
  if (c.status === 'deleted') throw badRequest('The author deleted this comment');
  const status = req.body.action === 'remove' ? 'removed' : 'published';
  await db.query('UPDATE comments SET status = ? WHERE id = ?', [status, c.id]);
  const reason = cleanText(req.body.reason, 255);
  await logModeration({ communityId: community.id, actorUserId: req.user.id, action: `${req.body.action}_comment`, targetType: 'comment', targetId: c.id, targetUserId: c.author_id, reason });
  res.json({ ok: true, status });
}));

module.exports = { postComments, comments, COMMENT_SELECT };
