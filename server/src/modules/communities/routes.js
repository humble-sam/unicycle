/**
 * Communities: open directory (round 3: every live non-private community, for everyone — no city/college
 * eligibility, no verification, no approval), detail, one-tap join/leave with explicit membership state, one group chat
 * per community (members only), member counts only (never names), identity/alias endpoints, invites (private
 * communities), and community-admin tools (settings, rules). Email verification, channel management and flairs are gone.
 */
const express = require('express');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const { body, param } = require('express-validator');
const db = require('../../config/database');
const access = require('./access');
const eligibility = require('./eligibility');
const identity = require('../identity');
const bus = require('../realtime/bus');
const { logModeration } = require('../moderation/log');
const { cleanText } = require('../moderation/filter');
const { requireUser, optionalUser } = require('../core/auth');
const { asyncHandler, validate, badRequest, forbidden, notFound } = require('../core/http');

const router = express.Router();
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const PERMANENT = new Set(['unicycle-general']); // everyone is a member; cannot leave

/** Membership state returned by every community API: { status: none|pending|member|banned, role }. */
function membershipState(a) {
  const status = a.isBanned ? 'banned' : a.isMember ? 'member' : a.membershipStatus === 'pending' ? 'pending' : 'none';
  return { status, role: a.isMember ? a.role : null };
}

function serializeCommunity(c, a) {
  const base = {
    id: c.id, slug: c.slug, name: c.name, tagline: c.tagline, description: c.description, type: c.type,
    scopeType: c.scope_type, visibility: c.visibility, requirePostApproval: Boolean(c.require_post_approval),
    isSection: Boolean(c.is_section), isFeatured: Boolean(c.is_featured), template: c.template, accent: c.accent, icon: c.icon,
    memberCount: c.member_count, postCount: c.post_count, canLeave: !PERMANENT.has(c.slug),
    cityName: c.city_name || null, collegeName: c.college_name || null, cityId: c.city_id || null, collegeId: c.college_id || null,
  };
  if (a) {
    base.membership = membershipState(a);
    base.viewer = {
      role: a.role, isMember: a.isMember, isModerator: a.isModerator, isAdmin: a.isAdmin, isBanned: a.isBanned,
      isTimedOut: a.isTimedOut, timeoutUntil: a.timeoutUntil, canViewContent: a.canViewContent,
      canParticipate: a.canParticipate, canJoinDirectly: a.canJoinDirectly,
    };
  }
  return base;
}

// GET /api/communities?mine=1 — every live public community (plus private ones I belong to), for everyone.
router.get('/', optionalUser, asyncHandler(async (req, res) => {
  const uid = req.user ? req.user.id : '';
  const where = [eligibility.eligibleSql('c'), `(c.visibility = 'public' OR m.status = 'active')`, `c.slug <> 'freelancing'`];
  const params = [uid];
  if (req.query.mine === '1') where.push(`m.status = 'active'`);
  const [rows] = await db.query(
    `SELECT c.*, ci.name AS city_name, co.name AS college_name, m.role AS m_role, m.status AS m_status,
            m.banned_until AS m_banned_until, m.timeout_until AS m_timeout_until
     FROM communities c
     LEFT JOIN cities ci ON ci.id = c.city_id LEFT JOIN colleges co ON co.id = c.college_id
     LEFT JOIN community_members m ON m.community_id = c.id AND m.user_id = ?
     WHERE ${where.join(' AND ')}
     ORDER BY c.is_featured DESC, c.member_count DESC, c.name
     LIMIT 300`,
    params
  );
  res.json({
    communities: rows.map((r) => {
      const membership = r.m_status ? { role: r.m_role, status: r.m_status, banned_until: r.m_banned_until, timeout_until: r.m_timeout_until } : null;
      return serializeCommunity(r, access.computeAccess(r, membership, req.user));
    }),
  });
}));

async function chatChannelId(communityId) {
  const [[ch]] = await db.query(
    `SELECT id FROM channels WHERE community_id = ? AND deleted_at IS NULL AND archived_at IS NULL ORDER BY slug = 'general' DESC, position LIMIT 1`,
    [communityId]
  );
  return ch ? ch.id : null;
}

// GET /api/communities/:slug
router.get('/:slug', optionalUser, asyncHandler(async (req, res) => {
  const { community, access: a } = await access.loadAccess(req.params.slug, req.user);
  const [rules] = await db.query('SELECT id, position, title, body FROM community_rules WHERE community_id = ? ORDER BY position', [community.id]);
  const out = {
    community: serializeCommunity(community, a),
    rules,
    chat: a.canViewContent ? { channelId: await chatChannelId(community.id) } : null,
    redirectedFrom: community.redirectedFrom || null,
  };
  if (req.user && a.canParticipate) out.identity = await identity.composerIdentity('community', community.id, req.user.id);
  res.json(out);
}));

// Identity in this community: my (one, permanent) alias + display name + default mode
router.get('/:slug/identity', requireUser, asyncHandler(async (req, res) => {
  const { community } = await access.loadAccess(req.params.slug, req.user);
  res.json(await identity.composerIdentity('community', community.id, req.user.id));
}));

// Round 3: the anonymous name is permanent — there is no way to change it.
router.post('/:slug/identity/rotate', (req, res) => {
  res.status(410).json({ error: 'Your anonymous name is permanent and cannot be changed', code: 'alias_permanent' });
});

// ---- Membership --------------------------------------------------------------------------------

router.post('/:slug/join', requireUser, asyncHandler(async (req, res) => {
  const { community, access: a } = await access.loadAccess(req.params.slug, req.user); // archived/private → 404
  if (a.isBanned) throw forbidden('You are banned from this community', 'banned');
  if (!a.isMember) {
    if (community.visibility === 'private') throw forbidden('This community is invite-only', 'invite_required');
    await access.addMember(community.id, req.user.id);
  }
  const fresh = await access.loadAccess(community.id, req.user);
  res.json({ membership: membershipState(fresh.access), memberCount: fresh.community.member_count });
}));

router.post('/:slug/leave', requireUser, asyncHandler(async (req, res) => {
  const { community, access: a } = await access.loadAccess(req.params.slug, req.user);
  if (PERMANENT.has(community.slug)) throw badRequest('Everyone is a member of Unicycle General', 'cannot_leave');
  if (a.isAdmin) {
    const [[{ n }]] = await db.query(`SELECT COUNT(*) AS n FROM community_members WHERE community_id = ? AND role = 'admin' AND status = 'active'`, [community.id]);
    if (n <= 1) throw badRequest('Transfer the admin role before leaving — you are the only admin');
  }
  // Banned rows stay so bans cannot be escaped by leaving.
  await db.query(`DELETE FROM community_members WHERE community_id = ? AND user_id = ? AND status <> 'banned'`, [community.id, req.user.id]);
  await access.refreshMemberCount(community.id);
  // The group chat is members-only: stop live delivery of it (and of everything, for private communities).
  const [chs] = await db.query('SELECT id FROM channels WHERE community_id = ?', [community.id]);
  const revoked = chs.map((c) => `channel:${c.id}`);
  if (community.visibility === 'private') revoked.push(`community:${community.id}`);
  await bus.publish(`user:${req.user.id}`, 'access_revoked', { topics: revoked });
  const fresh = await access.loadAccess(community.id, req.user);
  res.json({ membership: membershipState(fresh.access), memberCount: fresh.community.member_count });
}));

// Members are never listed by name — counts only.
router.get('/:slug/members', optionalUser, asyncHandler(async (req, res) => {
  const { community } = await access.requireView(req.params.slug, req.user);
  const [[{ online }]] = await db.query(
    `SELECT COUNT(*) AS online FROM community_members m JOIN profiles p ON p.user_id = m.user_id
     WHERE m.community_id = ? AND m.status = 'active' AND p.last_seen_at > NOW() - INTERVAL 120 SECOND`,
    [community.id]
  );
  res.json({ memberCount: community.member_count, onlineCount: Number(online) });
}));

// ---- Invites (the way into private communities: unguessable, expiring, revocable tokens) ----------

router.get('/:slug/invites', requireUser, asyncHandler(async (req, res) => {
  const { community } = await access.requireCommunityAdmin(req.params.slug, req.user);
  const [rows] = await db.query(
    'SELECT id, expires_at, max_uses, use_count, revoked_at, created_at FROM community_invites WHERE community_id = ? ORDER BY created_at DESC LIMIT 100',
    [community.id]
  );
  res.json({ invites: rows });
}));

router.post('/:slug/invites', requireUser, [
  body('expiresInHours').optional({ nullable: true }).isInt({ min: 1, max: 24 * 90 }),
  body('maxUses').optional({ nullable: true }).isInt({ min: 1, max: 10000 }),
  validate,
], asyncHandler(async (req, res) => {
  const { community } = await access.requireCommunityAdmin(req.params.slug, req.user);
  const token = crypto.randomBytes(24).toString('base64url');
  const id = uuidv4();
  const hours = req.body.expiresInHours || null;
  await db.query(
    `INSERT INTO community_invites (id, community_id, token_hash, created_by_user, expires_at, max_uses)
     VALUES (?, ?, ?, ?, ${hours ? 'NOW() + INTERVAL ? HOUR' : 'NULL'}, ?)`,
    hours ? [id, community.id, sha256(token), req.user.id, hours, req.body.maxUses || null] : [id, community.id, sha256(token), req.user.id, req.body.maxUses || null]
  );
  res.status(201).json({ id, token, url: `/invite/${token}` });
}));

router.delete('/:slug/invites/:id', requireUser, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const { community } = await access.requireCommunityAdmin(req.params.slug, req.user);
  const [r] = await db.query('UPDATE community_invites SET revoked_at = NOW() WHERE id = ? AND community_id = ? AND revoked_at IS NULL', [req.params.id, community.id]);
  if (!r.affectedRows) throw notFound('Invite not found');
  res.json({ ok: true });
}));

// ---- Community admin: settings, rules, roles --------------------------------------------------------

router.patch('/:slug', requireUser, [
  body('tagline').optional().isString().isLength({ max: 160 }),
  body('description').optional().isString().isLength({ max: 5000 }),
  body('requirePostApproval').optional().isBoolean(),
  validate,
], asyncHandler(async (req, res) => {
  const { community } = await access.requireCommunityAdmin(req.params.slug, req.user);
  const map = { tagline: 'tagline', description: 'description', requirePostApproval: 'require_post_approval' };
  const sets = [];
  const params = [];
  for (const [k, col] of Object.entries(map)) {
    if (req.body[k] === undefined) continue;
    sets.push(`${col} = ?`);
    const v = req.body[k];
    params.push(typeof v === 'boolean' ? (v ? 1 : 0) : cleanText(v, 5000));
  }
  if (!sets.length) throw badRequest('Nothing to update');
  await db.query(`UPDATE communities SET ${sets.join(', ')} WHERE id = ?`, [...params, community.id]);
  await logModeration({ communityId: community.id, actorUserId: req.user.id, action: 'update_settings', targetType: 'community', targetId: community.id, metadata: req.body });
  res.json({ ok: true });
}));

router.put('/:slug/rules', requireUser, [
  body('rules').isArray({ max: 15 }),
  body('rules.*.title').isString().trim().isLength({ min: 2, max: 120 }),
  body('rules.*.body').optional({ nullable: true }).isString().isLength({ max: 1000 }),
  validate,
], asyncHandler(async (req, res) => {
  const { community } = await access.requireCommunityAdmin(req.params.slug, req.user);
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('DELETE FROM community_rules WHERE community_id = ?', [community.id]);
    for (const [i, r] of req.body.rules.entries()) {
      await conn.query('INSERT INTO community_rules (id, community_id, position, title, body) VALUES (?, ?, ?, ?, ?)', [uuidv4(), community.id, i, cleanText(r.title, 120), cleanText(r.body, 1000)]);
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  res.json({ ok: true });
}));

// ---- Invite acceptance (mounted at /api/invites) ----------------------------------------------------

const invites = express.Router();

async function findInvite(token, conn = db, lock = false) {
  const [rows] = await conn.query(
    `SELECT i.*, c.slug, c.name, c.tagline, c.member_count FROM community_invites i JOIN communities c ON c.id = i.community_id
     WHERE i.token_hash = ? AND c.deleted_at IS NULL AND c.archived_at IS NULL ${lock ? 'FOR UPDATE' : ''}`,
    [sha256(String(token))]
  );
  const inv = rows[0];
  const valid = inv && !inv.revoked_at && (!inv.expires_at || new Date(inv.expires_at).getTime() > Date.now()) && (inv.max_uses === null || inv.use_count < inv.max_uses);
  return valid ? inv : null;
}

invites.get('/:token', optionalUser, asyncHandler(async (req, res) => {
  const inv = await findInvite(req.params.token);
  if (!inv) throw notFound('This invite link is invalid or has expired');
  res.json({ community: { slug: inv.slug, name: inv.name, tagline: inv.tagline, memberCount: inv.member_count } });
}));

invites.post('/:token/accept', requireUser, asyncHandler(async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const inv = await findInvite(req.params.token, conn, true);
    if (!inv) throw notFound('This invite link is invalid or has expired');
    const community = await access.getCommunity(inv.community_id, conn);
    if (!eligibility.isEligible(community)) throw notFound('This invite link is invalid or has expired');
    const membership = await access.getMembership(community.id, req.user.id, conn);
    const a = access.computeAccess(community, membership, req.user);
    if (a.isBanned) throw forbidden('You are banned from this community', 'banned');
    if (!a.isMember) {
      await access.addMember(community.id, req.user.id, { status: 'active' }, conn);
      await conn.query('UPDATE community_invites SET use_count = use_count + 1 WHERE id = ?', [inv.id]);
    }
    await conn.commit();
    res.json({ status: 'active', slug: community.slug });
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}));

module.exports = { router, invites, serializeCommunity, membershipState };
