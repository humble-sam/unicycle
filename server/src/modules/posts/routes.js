/**
 * Posts (round 2): feeds (New / Trending), create/edit/delete with identity modes, votes, saves, polls,
 * moderator actions. Community posts are text, link, poll or listing — no images, video or files.
 * Comments are in ./comments.js.
 */
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { body, param, query } = require('express-validator');
const db = require('../../config/database');
const access = require('../communities/access');
const identity = require('../identity');
const { hotScore, orderBySql } = require('./ranking');
const { POST_SELECT, POST_JOINS, hydrate, loadPost, blockedUserIds } = require('./service');
const { cleanText, assertAllowed, assertLinkPolicy, isSafeHttpUrl, checkBannedWords } = require('../moderation/filter');
const { logModeration } = require('../moderation/log');
const { getPreview } = require('../core/linkPreview');
const { notify } = require('../notifications/service');
const { awardBadge } = require('../profiles/badges');
const { requireUser, optionalUser } = require('../core/auth');
const { postLimiter, voteLimiter } = require('../core/limits');
const { asyncHandler, validate, badRequest, forbidden, notFound, pageParams } = require('../core/http');

const router = express.Router();

// The frontend contract exposes exactly two sorts. ('hot' is accepted as a legacy alias of 'trending'.)
const SORT_MAP = { new: 'new', trending: 'hot', hot: 'hot' };
const POST_TYPES = ['text', 'link', 'poll', 'listing'];

/**
 * GET /api/posts?feed=home|community&community=<slug>&sort=new|trending&limit=&offset=
 *  home:      posts from communities the viewer joined (guests: eligible public communities)
 *  community: one community (pinned posts first on page 1)
 */
router.get('/', optionalUser, [
  query('feed').optional().isIn(['home', 'all', 'community']),
  query('sort').optional().isIn(Object.keys(SORT_MAP)),
  query('community').optional().isString().isLength({ max: 60 }),
  validate,
], asyncHandler(async (req, res) => {
  const sort = SORT_MAP[req.query.sort || 'new'];
  const { limit, offset } = pageParams(req.query);
  let feed = req.query.feed || (req.query.community ? 'community' : 'home');
  if (feed !== 'community' && !req.user) feed = 'all';

  const where = [];
  const params = [];
  if (feed === 'community') {
    if (!req.query.community) throw badRequest('community is required');
    const ctx = await access.requireView(req.query.community, req.user);
    where.push(ctx.access.canModerate ? `p.status IN ('published','pending')` : `p.status = 'published'`);
    where.push('p.community_id = ?');
    params.push(ctx.community.id);
  } else {
    where.push(`p.status = 'published'`, access.visibleCommunitySql('c'));
    params.push(...access.visibleCommunityParams(req.user));
    if (feed === 'home') {
      where.push(`p.community_id IN (SELECT community_id FROM community_members WHERE user_id = ? AND status = 'active')`);
      params.push(req.user.id);
    }
  }
  const blocked = await blockedUserIds(req.user && req.user.id);
  if (blocked.size) { where.push('p.author_id NOT IN (?)'); params.push([...blocked]); }

  const pinnedFirst = feed === 'community' && offset === 0 ? 'p.is_pinned DESC, ' : '';
  const [rows] = await db.query(
    `SELECT ${POST_SELECT} FROM posts p ${POST_JOINS} WHERE ${where.join(' AND ')}
     ORDER BY ${pinnedFirst}${orderBySql(sort)} LIMIT ? OFFSET ?`,
    [...params, limit + 1, offset]
  );
  const hasMore = rows.length > limit;
  res.json({ posts: await hydrate(rows.slice(0, limit), req.user), hasMore, nextOffset: hasMore ? offset + limit : null, sort: req.query.sort || 'new', feed });
}));

// GET /api/posts/saved — my saved posts (still subject to eligibility)
router.get('/saved', requireUser, asyncHandler(async (req, res) => {
  const { limit, offset } = pageParams(req.query);
  const [rows] = await db.query(
    `SELECT ${POST_SELECT} FROM saved_posts s JOIN posts p ON p.id = s.post_id ${POST_JOINS}
     WHERE s.user_id = ? AND p.status = 'published' AND ${access.visibleCommunitySql('c')}
     ORDER BY s.created_at DESC LIMIT ? OFFSET ?`,
    [req.user.id, ...access.visibleCommunityParams(req.user), limit, offset]
  );
  res.json({ posts: await hydrate(rows, req.user) });
}));

async function loadPostForViewer(postId, user) {
  const row = await loadPost(postId);
  if (!row) throw notFound('Post not found');
  const ctx = await access.requireView(row.community_id, user); // ineligible/private → 404
  const isAuthor = user && row.author_id === user.id;
  if (row.status === 'pending' && !ctx.access.canModerate && !isAuthor) throw notFound('Post not found');
  if (user && !ctx.access.canModerate && (await blockedUserIds(user.id)).has(row.author_id)) throw notFound('Post not found');
  return { row, ...ctx };
}

router.get('/:id', optionalUser, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const { row } = await loadPostForViewer(req.params.id, req.user);
  const [post] = await hydrate([row], req.user);
  res.json({ post });
}));

// ---- Create --------------------------------------------------------------------------------------

router.post('/', requireUser, postLimiter, [
  body('community').isString().isLength({ min: 2, max: 60 }),
  body('type').isIn(POST_TYPES).withMessage('Community posts can be text, a link, a poll or a marketplace listing'),
  body('title').isString().trim().isLength({ min: 3, max: 300 }).withMessage('Title must be 3–300 characters'),
  body('body').optional({ nullable: true }).isString().isLength({ max: 40000 }),
  body('url').optional({ nullable: true }).isString().isLength({ max: 2000 }),
  body('mode').optional().isIn(identity.MODES),
  body('anonymous').optional().isBoolean(), // legacy clients
  body('mediaIds').optional().custom((v) => { if (Array.isArray(v) && v.length) throw new Error('Images, videos and files cannot be posted in communities'); return true; }),
  body('pollOptions').optional().isArray({ min: 2, max: 6 }),
  body('pollOptions.*').isString().trim().isLength({ min: 1, max: 120 }),
  body('productId').optional({ nullable: true }).isUUID(),
  validate,
], asyncHandler(async (req, res) => {
  const { community, access: a } = await access.requireParticipation(req.body.community, req.user);
  const b = req.body;
  const type = b.type;
  const [[prof]] = await db.query('SELECT default_identity_mode FROM profiles WHERE user_id = ?', [req.user.id]);
  const mode = identity.normalizeMode(b.mode || (b.anonymous === true ? 'anonymous' : b.anonymous === false ? 'real' : null), prof.default_identity_mode);

  const [[author]] = await db.query('SELECT created_at FROM users WHERE id = ?', [req.user.id]);
  const title = cleanText(b.title, 300);
  const text = cleanText(b.body, 40000) || null;
  await assertAllowed([title, text], community.id);
  assertLinkPolicy(`${text || ''} ${b.url || ''}`, author.created_at);

  let url = null;
  let preview = null;
  if (type === 'link') {
    if (!b.url || !isSafeHttpUrl(b.url)) throw badRequest('Enter a valid http(s) link');
    url = b.url;
    preview = await getPreview(url).catch(() => null);
  }
  let pollOptions = null;
  if (type === 'poll') {
    pollOptions = (b.pollOptions || []).map((o) => cleanText(o, 120)).filter(Boolean);
    if (pollOptions.length < 2) throw badRequest('Polls need at least two options');
    if (new Set(pollOptions.map((o) => o.toLowerCase())).size !== pollOptions.length) throw badRequest('Poll options must be different');
    for (const o of pollOptions) await assertAllowed([o], community.id);
  }
  let productId = null;
  if (type === 'listing' || b.productId) {
    if (!b.productId) throw badRequest('Choose one of your marketplace listings to attach');
    // A listing shows the seller, so it would unmask an anonymous post.
    if (mode === 'anonymous') throw badRequest('Listings can only be shared under your name', 'listing_requires_real_name');
    const [[prod]] = await db.query('SELECT id, user_id, is_active, is_flagged FROM products WHERE id = ?', [b.productId]);
    if (!prod || prod.user_id !== req.user.id) throw badRequest('You can only attach your own listings');
    if (!prod.is_active || prod.is_flagged) throw badRequest('That listing is not active');
    productId = prod.id;
  }

  const alias = mode === 'anonymous' ? (await identity.getAlias('community', community.id, req.user.id)).alias : null;
  const flaggedWords = (await checkBannedWords(`${title} ${text || ''}`, community.id)).flagged;
  const status = (community.require_post_approval && !a.canModerate) || flaggedWords ? 'pending' : 'published';
  const id = uuidv4();
  const now = new Date();
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      `INSERT INTO posts (id, community_id, author_id, is_anonymous, alias, type, title, body, url, link_title, link_description,
         product_id, hot_rank, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, community.id, req.user.id, mode === 'anonymous' ? 1 : 0, alias, type, title, text, url,
        preview ? preview.title : null, preview ? preview.description : null, productId, hotScore(0, 0, now), status, now]
    );
    if (pollOptions) {
      for (const [i, label] of pollOptions.entries()) await conn.query('INSERT INTO poll_options (id, post_id, position, label) VALUES (?, ?, ?, ?)', [uuidv4(), id, i, label]);
    }
    if (status === 'published') await conn.query('UPDATE communities SET post_count = post_count + 1 WHERE id = ?', [community.id]);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  if (status === 'published') awardBadge(req.user.id, 'first-post').catch(() => {});
  const [post] = await hydrate([await loadPost(id)], req.user);
  res.status(201).json({ post, pendingApproval: status === 'pending' });
}));

// ---- Edit / delete (identity mode is immutable) ---------------------------------------------------

router.patch('/:id', requireUser, [param('id').isUUID(), body('body').optional({ nullable: true }).isString().isLength({ max: 40000 }), validate], asyncHandler(async (req, res) => {
  const { row, community, access: a } = await loadPostForViewer(req.params.id, req.user);
  if (row.author_id !== req.user.id) throw forbidden('You can only edit your own posts');
  if (row.status === 'removed' || row.status === 'deleted') throw badRequest('This post can no longer be edited');
  if (row.is_locked && !a.canModerate) throw forbidden('This post is locked');
  if (req.body.body === undefined) throw badRequest('Nothing to update');
  const text = cleanText(req.body.body, 40000) || null;
  await assertAllowed([text], community.id);
  await db.query('UPDATE posts SET body = ?, edited_at = NOW() WHERE id = ?', [text, row.id]);
  const [post] = await hydrate([await loadPost(row.id)], req.user);
  res.json({ post });
}));

router.delete('/:id', requireUser, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const row = await loadPost(req.params.id);
  if (!row || row.author_id !== req.user.id) throw notFound('Post not found');
  if (row.status === 'deleted') return res.json({ ok: true });
  await db.query(`UPDATE posts SET status = 'deleted', is_pinned = 0 WHERE id = ?`, [row.id]);
  if (row.status === 'published') await db.query('UPDATE communities SET post_count = GREATEST(post_count - 1, 0) WHERE id = ?', [row.community_id]);
  res.json({ ok: true });
}));

// ---- Votes (transactional) ------------------------------------------------------------------------

router.post('/:id/vote', requireUser, voteLimiter, [param('id').isUUID(), body('value').isIn([-1, 0, 1]).withMessage('value must be -1, 0 or 1'), validate], asyncHandler(async (req, res) => {
  const value = Number(req.body.value);
  const { row } = await loadPostForViewer(req.params.id, req.user);
  if (row.author_id === req.user.id) throw badRequest('You cannot vote on your own post', 'self_vote');
  if (row.status !== 'published') throw badRequest('This post cannot be voted on');
  await access.requireParticipation(row.community_id, req.user);
  res.json(await applyVote({ table: 'post_votes', target: 'posts', key: 'post_id', karma: 'post_karma', id: row.id, userId: req.user.id, value }));
}));

/**
 * Shared vote transaction for posts and comments: locks the row, upserts/removes the vote, updates counters
 * (and hot rank for posts) and stored karma. Anonymous content earns no karma (prevents de-anonymisation).
 */
async function applyVote({ table, target, key, karma, id, userId, value }) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[t]] = await conn.query(`SELECT id, author_id, is_anonymous, upvotes, downvotes, created_at FROM ${target} WHERE id = ? FOR UPDATE`, [id]);
    if (!t) throw notFound();
    const [[existing]] = await conn.query(`SELECT value FROM ${table} WHERE ${key} = ? AND user_id = ?`, [id, userId]);
    const old = existing ? existing.value : 0;
    if (old === value) {
      await conn.commit();
      return { vote: value, score: t.upvotes - t.downvotes, upvotes: t.upvotes, downvotes: t.downvotes };
    }
    if (value === 0) await conn.query(`DELETE FROM ${table} WHERE ${key} = ? AND user_id = ?`, [id, userId]);
    else await conn.query(`INSERT INTO ${table} (${key}, user_id, value) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)`, [id, userId, value]);
    const ups = t.upvotes + (value === 1 ? 1 : 0) - (old === 1 ? 1 : 0);
    const downs = t.downvotes + (value === -1 ? 1 : 0) - (old === -1 ? 1 : 0);
    if (target === 'posts') {
      await conn.query('UPDATE posts SET upvotes = ?, downvotes = ?, score = ?, hot_rank = ? WHERE id = ?', [ups, downs, ups - downs, hotScore(ups, downs, t.created_at), id]);
    } else {
      await conn.query('UPDATE comments SET upvotes = ?, downvotes = ?, score = ? WHERE id = ?', [ups, downs, ups - downs, id]);
    }
    if (!t.is_anonymous) await conn.query(`UPDATE profiles SET ${karma} = ${karma} + ? WHERE user_id = ?`, [value - old, t.author_id]);
    await conn.commit();
    return { vote: value, score: ups - downs, upvotes: ups, downvotes: downs };
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

// ---- Save / poll ---------------------------------------------------------------------------------

router.post('/:id/save', requireUser, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const { row } = await loadPostForViewer(req.params.id, req.user);
  await db.query('INSERT IGNORE INTO saved_posts (user_id, post_id) VALUES (?, ?)', [req.user.id, row.id]);
  res.json({ saved: true });
}));

router.delete('/:id/save', requireUser, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  await db.query('DELETE FROM saved_posts WHERE user_id = ? AND post_id = ?', [req.user.id, req.params.id]);
  res.json({ saved: false });
}));

router.post('/:id/poll', requireUser, voteLimiter, [param('id').isUUID(), body('optionId').isUUID(), validate], asyncHandler(async (req, res) => {
  const { row } = await loadPostForViewer(req.params.id, req.user);
  if (row.type !== 'poll' || row.status !== 'published') throw badRequest('This post has no open poll');
  await access.requireParticipation(row.community_id, req.user);
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[opt]] = await conn.query('SELECT id FROM poll_options WHERE id = ? AND post_id = ?', [req.body.optionId, row.id]);
    if (!opt) throw badRequest('Unknown option');
    const [[mine]] = await conn.query('SELECT option_id FROM poll_votes WHERE post_id = ? AND user_id = ? FOR UPDATE', [row.id, req.user.id]);
    if (mine) {
      if (mine.option_id !== opt.id) {
        await conn.query('UPDATE poll_options SET vote_count = GREATEST(vote_count - 1, 0) WHERE id = ?', [mine.option_id]);
        await conn.query('UPDATE poll_votes SET option_id = ? WHERE post_id = ? AND user_id = ?', [opt.id, row.id, req.user.id]);
        await conn.query('UPDATE poll_options SET vote_count = vote_count + 1 WHERE id = ?', [opt.id]);
      }
    } else {
      await conn.query('INSERT INTO poll_votes (post_id, user_id, option_id) VALUES (?, ?, ?)', [row.id, req.user.id, opt.id]);
      await conn.query('UPDATE poll_options SET vote_count = vote_count + 1 WHERE id = ?', [opt.id]);
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
  const [post] = await hydrate([await loadPost(row.id)], req.user);
  res.json({ poll: post.poll });
}));

// ---- Moderator actions ---------------------------------------------------------------------------

const MOD_ACTIONS = ['pin', 'unpin', 'lock', 'unlock', 'remove', 'approve', 'restore'];

router.post('/:id/moderate', requireUser, [
  param('id').isUUID(), body('action').isIn(MOD_ACTIONS), body('reason').optional().isString().isLength({ max: 255 }),
  body('reasonCode').optional().isIn(['spam', 'abuse', 'illegal', 'off_topic', 'other']), validate,
], asyncHandler(async (req, res) => {
  const row = await loadPost(req.params.id);
  if (!row) throw notFound('Post not found');
  const { community } = await access.requireModerator(row.community_id, req.user); // own communities only
  const reason = cleanText(req.body.reason, 255);
  const action = req.body.action;
  if (action === 'remove') {
    // Round 3: same soft-delete path as platform admins (reports resolved, author notified anonymously, logged).
    if (row.status === 'deleted') throw badRequest('The author deleted this post');
    await require('../moderation/removal').removeItem('post', row.id, {
      actor: { userId: req.user.id }, reason: req.body.reasonCode || reason, note: req.body.reasonCode ? reason : null,
      expectCommunityIds: [community.id],
    });
    const [post] = await hydrate([await loadPost(row.id)], req.user);
    return res.json({ post });
  }
  const updates = {
    pin: ['is_pinned = 1', []], unpin: ['is_pinned = 0', []],
    lock: ['is_locked = 1', []], unlock: ['is_locked = 0', []],
    remove: [`status = 'removed', removed_reason = ?, is_pinned = 0`, [reason]],
    approve: [`status = 'published'`, []],
    restore: [`status = 'published', removed_reason = NULL`, []],
  }[action];
  if (action === 'approve' && row.status !== 'pending') throw badRequest('Post is not pending');
  if (action === 'restore' && row.status !== 'removed') throw badRequest('Post is not removed');
  if (row.status === 'deleted') throw badRequest('The author deleted this post');
  await db.query(`UPDATE posts SET ${updates[0]} WHERE id = ?`, [...updates[1], row.id]);
  if ((action === 'approve' || action === 'restore') && row.status !== 'published') await db.query('UPDATE communities SET post_count = post_count + 1 WHERE id = ?', [community.id]);
  if (action === 'remove' && row.status === 'published') await db.query('UPDATE communities SET post_count = GREATEST(post_count - 1, 0) WHERE id = ?', [community.id]);
  await logModeration({ communityId: community.id, actorUserId: req.user.id, action: `${action}_post`, targetType: 'post', targetId: row.id, targetUserId: row.author_id, reason });
  if (action === 'remove' || action === 'approve') {
    await notify(row.author_id, {
      type: 'moderation', communityId: community.id, entityType: 'post', entityId: row.id,
      title: action === 'remove' ? `Your post in ${community.name} was removed` : `Your post in ${community.name} was approved`,
      body: action === 'remove' ? reason : null, link: `/c/${community.slug}/p/${row.id}`,
    });
  }
  const [post] = await hydrate([await loadPost(row.id)], req.user);
  res.json({ post });
}));

module.exports = { router, applyVote, loadPostForViewer };
