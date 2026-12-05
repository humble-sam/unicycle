/**
 * Platform admin — communities (round 2).
 * Scope: global | city (city_id) | college (college_id, city derived from the college). Members are shown as a count
 * only. Every community has exactly one visible group chat (#general); communities are archived, never deleted.
 * Flairs, announcement channels and channel management were removed in round 2.
 */
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { body, param, query } = require('express-validator');
const db = require('../../config/database');
const access = require('../communities/access');
const bus = require('../realtime/bus');
const { isAdmin, isModerator } = require('../../middleware/adminAuth');
const { logModeration } = require('../moderation/log');
const { cleanText } = require('../moderation/filter');
const { asyncHandler, validate, badRequest, notFound, conflict } = require('../core/http');
const { audit, num } = require('./shared');

const router = express.Router();

const TYPES = ['general', 'city', 'university', 'career', 'interest'];
const SCOPES = ['global', 'city', 'college'];
const PERMANENT = new Set(['unicycle-general']);

const serialize = (c) => ({
  id: c.id, slug: c.slug, name: c.name, tagline: c.tagline, description: c.description, type: c.type,
  scopeType: c.scope_type, cityId: c.city_id, cityName: c.city_name || null, collegeId: c.college_id, collegeName: c.college_name || null,
  visibility: c.visibility, requirePostApproval: Boolean(c.require_post_approval), isFeatured: Boolean(c.is_featured),
  isSection: Boolean(c.is_section), sectionOrder: c.section_order, accent: c.accent, icon: c.icon,
  memberCount: num(c.member_count), postCount: num(c.post_count), chatChannels: num(c.chat_channels),
  archivedAt: c.archived_at || c.deleted_at || null, isPermanent: PERMANENT.has(c.slug),
});

router.get('/communities', isModerator, [
  query('q').optional().isString().isLength({ max: 100 }),
  query('scope').optional().isIn(SCOPES),
  query('status').optional().isIn(['active', 'archived', 'all']),
  validate,
], asyncHandler(async (req, res) => {
  const where = ['1=1'];
  const params = [];
  const status = req.query.status || 'active';
  if (status === 'active') where.push('c.deleted_at IS NULL AND c.archived_at IS NULL');
  if (status === 'archived') where.push('(c.deleted_at IS NOT NULL OR c.archived_at IS NOT NULL)');
  if (req.query.scope) { where.push('c.scope_type = ?'); params.push(req.query.scope); }
  if (req.query.q) { where.push('(c.name LIKE ? OR c.slug LIKE ?)'); params.push(`%${req.query.q}%`, `%${req.query.q}%`); }
  const [rows] = await db.query(
    `SELECT c.*, ci.name AS city_name, co.name AS college_name,
            (SELECT COUNT(*) FROM channels ch WHERE ch.community_id = c.id AND ch.deleted_at IS NULL AND ch.archived_at IS NULL) AS chat_channels
     FROM communities c LEFT JOIN cities ci ON ci.id = c.city_id LEFT JOIN colleges co ON co.id = c.college_id
     WHERE ${where.join(' AND ')}
     ORDER BY FIELD(c.scope_type, 'global', 'city', 'college'), c.is_section DESC, c.section_order, c.name LIMIT 500`,
    params
  );
  res.json({ communities: rows.map(serialize) });
}));

/** Validates and resolves scope fields to column values ({scope_type, city_id, college_id}). */
async function resolveScope(scopeType, cityId, collegeId) {
  if (scopeType === 'global') return { scope_type: 'global', city_id: null, college_id: null };
  if (scopeType === 'city') {
    if (!cityId) throw badRequest('Choose the city for a city community');
    const [[city]] = await db.query('SELECT id FROM cities WHERE id = ?', [cityId]);
    if (!city) throw badRequest('City not found');
    return { scope_type: 'city', city_id: city.id, college_id: null };
  }
  if (!collegeId) throw badRequest('Choose the college for a college community');
  const [[college]] = await db.query('SELECT id, city_id FROM colleges WHERE id = ?', [collegeId]);
  if (!college) throw badRequest('College not found');
  return { scope_type: 'college', city_id: college.city_id, college_id: college.id };
}

/** Exactly one visible chat channel: un-archive or create #general if none, archive extras if several. */
async function ensureSingleChat(communityId) {
  const [active] = await db.query(
    `SELECT id FROM channels WHERE community_id = ? AND deleted_at IS NULL AND archived_at IS NULL ORDER BY (slug = 'general') DESC, position, created_at`,
    [communityId]
  );
  if (active.length > 1) {
    await db.query('UPDATE channels SET archived_at = NOW() WHERE community_id = ? AND id <> ? AND archived_at IS NULL', [communityId, active[0].id]);
    return { kept: active[0].id, archived: active.length - 1 };
  }
  if (active.length === 1) return { kept: active[0].id, archived: 0 };
  const [[general]] = await db.query(`SELECT id FROM channels WHERE community_id = ? AND slug = 'general'`, [communityId]);
  if (general) {
    await db.query(`UPDATE channels SET archived_at = NULL, deleted_at = NULL, type = 'text', min_role = 'member' WHERE id = ?`, [general.id]);
    return { kept: general.id, archived: 0, restored: true };
  }
  const id = uuidv4();
  await db.query(`INSERT INTO channels (id, community_id, slug, name, topic, type, position) VALUES (?, ?, 'general', 'general', 'Community chat', 'text', 0)`, [id, communityId]);
  return { kept: id, archived: 0, created: true };
}

const communityValidators = [
  body('name').optional().isString().trim().isLength({ min: 3, max: 100 }),
  body('slug').optional().isString().matches(/^[a-z0-9-]{3,50}$/).withMessage('Slug: 3–50 lowercase letters, digits or dashes'),
  body('tagline').optional({ nullable: true }).isString().isLength({ max: 160 }),
  body('description').optional({ nullable: true }).isString().isLength({ max: 5000 }),
  body('type').optional().isIn(TYPES),
  body('scopeType').optional().isIn(SCOPES),
  body('cityId').optional({ nullable: true }).isUUID(),
  body('collegeId').optional({ nullable: true }).isUUID(),
  body('visibility').optional().isIn(['public', 'private']),
  body('requirePostApproval').optional().isBoolean(),
  body('isFeatured').optional().isBoolean(),
  body('isSection').optional().isBoolean(),
  body('sectionOrder').optional().isInt({ min: 0, max: 100 }),
  body('accent').optional().isIn(['sky', 'emerald', 'violet', 'amber', 'rose', 'slate']),
  body('icon').optional().isString().isLength({ max: 50 }),
];
const COLS = {
  name: 'name', tagline: 'tagline', description: 'description', type: 'type', visibility: 'visibility',
  requirePostApproval: 'require_post_approval', isFeatured: 'is_featured', isSection: 'is_section',
  sectionOrder: 'section_order', accent: 'accent', icon: 'icon',
};
const colValue = (v) => (typeof v === 'boolean' ? (v ? 1 : 0) : typeof v === 'string' ? cleanText(v, 5000) : v);
const DEFAULT_TYPE = { global: 'interest', city: 'city', college: 'university' };

router.post('/communities', isAdmin, [body('name').exists(), body('slug').exists(), ...communityValidators, validate], asyncHandler(async (req, res) => {
  const scopeType = req.body.scopeType || 'global';
  const scope = await resolveScope(scopeType, req.body.cityId, req.body.collegeId);
  const id = uuidv4();
  const cols = ['id', 'slug', 'scope_type', 'city_id', 'college_id', 'allow_anonymous', 'is_restricted'];
  const vals = [id, req.body.slug, scope.scope_type, scope.city_id, scope.college_id, 1, 0];
  const input = { type: DEFAULT_TYPE[scopeType], ...req.body };
  for (const [k, col] of Object.entries(COLS)) {
    if (input[k] === undefined) continue;
    cols.push(col); vals.push(colValue(input[k]));
  }
  try {
    await db.query(`INSERT INTO communities (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, vals);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw conflict('That slug is taken');
    throw err;
  }
  // Round 2: exactly one group chat (#general). No #announcements channel and no flairs.
  await ensureSingleChat(id);
  await audit(req, 'create_community', 'community', id, { slug: req.body.slug, scopeType });
  await logModeration({ communityId: id, actorAdminId: req.admin.id, action: 'create_community', targetType: 'community', targetId: id });
  res.status(201).json({ id });
}));

router.patch('/communities/:id', isAdmin, [param('id').isUUID(), ...communityValidators, validate], asyncHandler(async (req, res) => {
  const [[c]] = await db.query('SELECT id, slug, scope_type, city_id, college_id FROM communities WHERE id = ? AND deleted_at IS NULL', [req.params.id]);
  if (!c) throw notFound('Community not found');
  const sets = [];
  const params = [];
  for (const [k, col] of Object.entries(COLS)) {
    if (req.body[k] === undefined) continue;
    sets.push(`${col} = ?`); params.push(colValue(req.body[k]));
  }
  if (req.body.slug && req.body.slug !== c.slug) {
    if (PERMANENT.has(c.slug)) throw badRequest('The slug of Unicycle General cannot change');
    sets.push('slug = ?'); params.push(req.body.slug);
  }
  let scopeChanged = false;
  if (req.body.scopeType !== undefined || req.body.cityId !== undefined || req.body.collegeId !== undefined) {
    const scopeType = req.body.scopeType || c.scope_type;
    if (PERMANENT.has(c.slug) && scopeType !== 'global') throw badRequest('Unicycle General must stay global');
    const scope = await resolveScope(scopeType,
      req.body.cityId !== undefined ? req.body.cityId : c.city_id,
      req.body.collegeId !== undefined ? req.body.collegeId : c.college_id);
    sets.push('scope_type = ?', 'city_id = ?', 'college_id = ?');
    params.push(scope.scope_type, scope.city_id, scope.college_id);
  }
  if (!sets.length) throw badRequest('Nothing to update');
  try {
    await db.query(`UPDATE communities SET ${sets.join(', ')} WHERE id = ?`, [...params, c.id]);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw conflict('That slug is taken');
    throw err;
  }
  if (req.body.slug && req.body.slug !== c.slug) {
    await db.query('INSERT IGNORE INTO community_slug_redirects (old_slug, community_id) VALUES (?, ?)', [c.slug, c.id]);
  }
  // Round 3: scope is a label for discovery and auto-join only; changing it never removes members.
  await audit(req, 'update_community', 'community', c.id, req.body);
  await logModeration({ communityId: c.id, actorAdminId: req.admin.id, action: 'update_community', targetType: 'community', targetId: c.id, metadata: req.body });
  res.json({ ok: true });
}));

router.post('/communities/:id/archive', isAdmin, [param('id').isUUID(), body('reason').optional().isString().isLength({ max: 255 }), validate], asyncHandler(async (req, res) => {
  const [[c]] = await db.query('SELECT id, slug FROM communities WHERE id = ? AND deleted_at IS NULL', [req.params.id]);
  if (!c) throw notFound('Community not found');
  if (PERMANENT.has(c.slug)) throw badRequest('Unicycle General cannot be archived');
  await db.query('UPDATE communities SET archived_at = COALESCE(archived_at, NOW()), is_featured = 0 WHERE id = ?', [c.id]);
  await audit(req, 'archive_community', 'community', c.id, { reason: req.body.reason || null });
  await logModeration({ communityId: c.id, actorAdminId: req.admin.id, action: 'archive_community', targetType: 'community', targetId: c.id, reason: cleanText(req.body.reason, 255) });
  res.json({ ok: true });
}));

router.post('/communities/:id/unarchive', isAdmin, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const [r] = await db.query('UPDATE communities SET archived_at = NULL WHERE id = ? AND deleted_at IS NULL AND archived_at IS NOT NULL', [req.params.id]);
  if (!r.affectedRows) throw notFound('Archived community not found');
  await audit(req, 'unarchive_community', 'community', req.params.id);
  await logModeration({ communityId: req.params.id, actorAdminId: req.admin.id, action: 'unarchive_community', targetType: 'community', targetId: req.params.id });
  res.json({ ok: true });
}));

router.post('/communities/:id/chat/repair', isAdmin, [param('id').isUUID(), validate], asyncHandler(async (req, res) => {
  const [[c]] = await db.query('SELECT id FROM communities WHERE id = ?', [req.params.id]);
  if (!c) throw notFound('Community not found');
  const result = await ensureSingleChat(c.id);
  await audit(req, 'repair_community_chat', 'community', c.id, result);
  res.json({ ok: true, ...result });
}));

// Community roles, bans and timeouts for one user (used from the user detail page; never lists members by name).
router.put('/communities/:id/members/:userId', isAdmin, [
  param('id').isUUID(), param('userId').isUUID(),
  body('role').optional().isIn(['member', 'moderator', 'admin']),
  body('status').optional().isIn(['active', 'banned', 'removed']),
  body('banDays').optional({ nullable: true }).isInt({ min: 1, max: 3650 }),
  body('timeoutMinutes').optional({ nullable: true }).isInt({ min: 0, max: 60 * 24 * 28 }),
  body('reason').optional().isString().isLength({ max: 255 }),
  validate,
], asyncHandler(async (req, res) => {
  const community = await access.getCommunity(req.params.id);
  if (!community || community.deleted_at) throw notFound('Community not found');
  const [[u]] = await db.query('SELECT id, city_id, college_id, onboarding_completed_at, deleted_at FROM users WHERE id = ?', [req.params.userId]);
  if (!u || u.deleted_at) throw notFound('User not found');
  const reason = cleanText(req.body.reason, 255);
  const revoke = async () => {
    const [chs] = await db.query('SELECT id FROM channels WHERE community_id = ?', [community.id]);
    await bus.publish(`user:${u.id}`, 'access_revoked', { topics: [`community:${community.id}`, ...chs.map((c) => `channel:${c.id}`)] }).catch(() => {});
  };
  if (req.body.status === 'removed') {
    if (PERMANENT.has(community.slug)) throw badRequest('Everyone is a member of Unicycle General');
    await db.query('DELETE FROM community_members WHERE community_id = ? AND user_id = ? AND status <> ?', [community.id, u.id, 'banned']);
    await revoke();
  } else {
    const existing = await access.getMembership(community.id, u.id);
    if (!existing) await access.addMember(community.id, u.id, { role: 'member' });
    if (req.body.role) await db.query('UPDATE community_members SET role = ? WHERE community_id = ? AND user_id = ?', [req.body.role, community.id, u.id]);
    if (req.body.status === 'banned') {
      const days = req.body.banDays || null;
      await db.query(`UPDATE community_members SET status = 'banned', role = 'member', ban_reason = ?, banned_until = ${days ? 'NOW() + INTERVAL ? DAY' : 'NULL'} WHERE community_id = ? AND user_id = ?`,
        days ? [reason, days, community.id, u.id] : [reason, community.id, u.id]);
      await revoke();
    } else if (req.body.status === 'active') {
      await db.query(`UPDATE community_members SET status = 'active', banned_until = NULL, ban_reason = NULL WHERE community_id = ? AND user_id = ?`, [community.id, u.id]);
    }
    if (req.body.timeoutMinutes !== undefined && req.body.timeoutMinutes !== null) {
      const m = Number(req.body.timeoutMinutes);
      await db.query(`UPDATE community_members SET timeout_until = ${m ? 'NOW() + INTERVAL ? MINUTE' : 'NULL'} WHERE community_id = ? AND user_id = ?`,
        m ? [m, community.id, u.id] : [community.id, u.id]);
    }
  }
  await access.refreshMemberCount(community.id);
  const action = req.body.status === 'banned' ? 'ban' : req.body.status === 'removed' ? 'remove_member'
    : req.body.status === 'active' ? 'unban' : req.body.timeoutMinutes ? 'timeout' : 'set_member';
  await audit(req, `community_${action}`, 'community', community.id, { userId: u.id, ...req.body });
  await logModeration({ communityId: community.id, actorAdminId: req.admin.id, action, targetType: 'user', targetId: u.id, targetUserId: u.id, reason, metadata: req.body });
  res.json({ ok: true });
}));

module.exports = { router, ensureSingleChat };
