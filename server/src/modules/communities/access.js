/**
 * Community access control — the single source of truth for who can see and do what.
 * Every platform route that touches community content goes through these helpers.
 *
 * Roles (highest first): platform SuperAdmin (admins table, admin panel only) > community admin >
 * moderator > member > guest. See docs/PERMISSIONS.md for the full matrix.
 *
 * Round 3 (open joining): no eligibility by city/college, no "restricted" communities, no verification.
 *   public   — anyone can see the community and read its posts; any signed-in user can join with one tap
 *              (posting auto-joins on first action, unchanged). The group chat is for members only.
 *   private  — invisible unless you are an active member; everyone else gets 404 (invite-only)
 */
const db = require('../../config/database');
const { notFound, forbidden, unauthorized } = require('../core/http');
const eligibility = require('./eligibility');

const ROLE_RANK = { member: 1, moderator: 2, admin: 3 };

async function getCommunity(idOrSlug, conn = db) {
  const [rows] = await conn.query(
    'SELECT * FROM communities WHERE (id = ? OR slug = ?) AND deleted_at IS NULL AND archived_at IS NULL LIMIT 1',
    [idOrSlug, idOrSlug]
  );
  if (rows[0]) return rows[0];
  // Renamed communities (e.g. campus-lounge / community-chat → coding-community)
  const [r] = await conn.query(
    `SELECT c.* FROM community_slug_redirects r JOIN communities c ON c.id = r.community_id
     WHERE r.old_slug = ? AND c.deleted_at IS NULL AND c.archived_at IS NULL`,
    [idOrSlug]
  );
  return r[0] ? { ...r[0], redirectedFrom: idOrSlug } : null;
}

async function getMembership(communityId, userId, conn = db) {
  if (!userId) return null;
  const [rows] = await conn.query(
    'SELECT * FROM community_members WHERE community_id = ? AND user_id = ?',
    [communityId, userId]
  );
  return rows[0] || null;
}

const isFuture = (ts) => ts && new Date(ts).getTime() > Date.now();

/**
 * Pure function: derive the viewer's capabilities from community + membership rows.
 * Exported separately so the permission matrix can be unit-tested without a database.
 */
function computeAccess(community, membership, user) {
  const signedIn = Boolean(user);
  const status = membership ? membership.status : null;
  const banned = status === 'banned' && (membership.banned_until === null || isFuture(membership.banned_until));
  const active = status === 'active' || (status === 'banned' && !banned); // expired ban behaves as active
  const role = active ? membership.role : null;
  const rank = role ? ROLE_RANK[role] : 0;
  const isModerator = rank >= ROLE_RANK.moderator;
  const isAdmin = rank >= ROLE_RANK.admin;
  const timedOut = Boolean(active && isFuture(membership.timeout_until));

  const isPrivate = community.visibility === 'private';

  // Can the viewer know this community exists? Every live non-private community, for everyone.
  const canSeeCommunity = !isPrivate || active;
  // Can the viewer read posts and comments? (The group chat additionally needs membership — see channelAccess.)
  const canViewContent = canSeeCommunity && !banned && (isPrivate ? active : true);
  // Can the viewer join with one tap? Any signed-in user, any public community, unless banned.
  const canJoinDirectly = signedIn && !isPrivate && !banned && !active;
  // Can the viewer write content right now? Public communities auto-join on first action.
  const canParticipate = signedIn && !banned && !timedOut && (active || canJoinDirectly);

  return {
    signedIn, role, membershipStatus: status, isMember: active, isModerator, isAdmin,
    isBanned: banned, isTimedOut: timedOut, timeoutUntil: timedOut ? membership.timeout_until : null,
    canSeeCommunity, canViewContent, canJoinDirectly, canParticipate,
    canModerate: isModerator, canManage: isAdmin,
    canPostAnonymously: Boolean(community.allow_anonymous),
  };
}

async function loadAccess(idOrSlug, user, conn = db) {
  const community = await getCommunity(idOrSlug, conn);
  if (!community) throw notFound('Community not found');
  const membership = await getMembership(community.id, user && user.id, conn);
  const access = computeAccess(community, membership, user);
  if (!access.canSeeCommunity) throw notFound('Community not found');
  return { community, membership, access };
}

async function requireView(idOrSlug, user, conn = db) {
  const ctx = await loadAccess(idOrSlug, user, conn);
  if (!ctx.access.canViewContent) {
    if (ctx.access.isBanned) throw forbidden('You are banned from this community', 'banned');
    throw forbidden('Join this community to see its posts and chat', 'membership_required');
  }
  return ctx;
}

async function addMember(communityId, userId, { role = 'member', status = 'active', isVerified = 0 } = {}, conn = db) {
  const [result] = await conn.query(
    `INSERT INTO community_members (community_id, user_id, role, status, is_verified)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       status = IF(status = 'banned' AND (banned_until IS NULL OR banned_until > NOW()), status, VALUES(status)),
       is_verified = GREATEST(is_verified, VALUES(is_verified))`,
    [communityId, userId, role, status, isVerified]
  );
  await refreshMemberCount(communityId, conn);
  return result;
}

async function refreshMemberCount(communityId, conn = db) {
  await conn.query(
    `UPDATE communities SET member_count =
       (SELECT COUNT(*) FROM community_members WHERE community_id = ? AND status = 'active')
     WHERE id = ?`,
    [communityId, communityId]
  );
}

/**
 * For write actions: verifies the viewer may participate and auto-joins public communities.
 * Returns the fresh context.
 */
async function requireParticipation(idOrSlug, user, conn = db) {
  if (!user) throw unauthorized();
  const ctx = await loadAccess(idOrSlug, user, conn);
  const { access, community } = ctx;
  if (access.isBanned) throw forbidden('You are banned from this community', 'banned');
  if (access.isTimedOut) throw forbidden('You are timed out in this community for now', 'timed_out');
  if (!access.canParticipate) throw forbidden('Join this community to take part', 'membership_required');
  if (!access.isMember) {
    await addMember(community.id, user.id, {}, conn);
    return loadAccess(community.id, user, conn);
  }
  return ctx;
}

async function requireModerator(idOrSlug, user, conn = db) {
  if (!user) throw unauthorized();
  const ctx = await loadAccess(idOrSlug, user, conn);
  if (!ctx.access.canModerate) throw forbidden('Moderators only');
  return ctx;
}

async function requireCommunityAdmin(idOrSlug, user, conn = db) {
  if (!user) throw unauthorized();
  const ctx = await loadAccess(idOrSlug, user, conn);
  if (!ctx.access.canManage) throw forbidden('Community admins only');
  return ctx;
}

// ---- Channels ------------------------------------------------------------------------------

// 'verified' is a legacy round-1 value: verification no longer exists, so it means "member".
const CHANNEL_MIN = { member: 1, verified: 1, moderator: 2, admin: 3 };

/** The community group chat is for members only: non-members, guests and banned users can neither read nor write. */
function channelAccess(channel, access) {
  const rank = access.isAdmin ? 3 : access.isModerator ? 2 : access.isMember ? 1 : 0;
  const needed = CHANNEL_MIN[channel.min_role] || 1;
  const canRead = access.canViewContent && access.isMember && rank >= needed;
  const writeNeeded = channel.type === 'announcement' ? Math.max(needed, 2) : needed;
  const canWrite = canRead && access.canParticipate && !access.isTimedOut && rank >= writeNeeded;
  return { canRead, canWrite };
}

async function getChannel(channelId, conn = db) {
  const [rows] = await conn.query('SELECT * FROM channels WHERE id = ? AND deleted_at IS NULL AND archived_at IS NULL', [channelId]);
  return rows[0] || null;
}

async function requireChannelRead(channelId, user, conn = db) {
  const channel = await getChannel(channelId, conn);
  if (!channel) throw notFound('Channel not found');
  const ctx = await loadAccess(channel.community_id, user, conn); // 404 for hidden private communities
  const ca = channelAccess(channel, ctx.access);
  if (!ca.canRead) {
    if (ctx.access.isBanned) throw forbidden('You are banned from this community', 'banned');
    if (!ctx.access.isMember) throw forbidden('Join this community to read and send messages', 'membership_required');
    throw notFound('Channel not found');
  }
  return { ...ctx, channel, channelAccess: ca };
}

async function requireChannelWrite(channelId, user, conn = db) {
  if (!user) throw unauthorized();
  const ctx = await requireChannelRead(channelId, user, conn);
  if (ctx.access.isTimedOut) throw forbidden('You are timed out in this community for now', 'timed_out');
  if (!ctx.channelAccess.canWrite) throw forbidden('You cannot post in this chat');
  return ctx;
}

/**
 * SQL fragment restricting community rows to those whose content the viewer can read: live (not archived/deleted),
 * public or joined, and not banned. Used by feeds, search and discovery so private content never leaks via listings.
 * Usage: `WHERE ${visibleCommunitySql('c')}` with params from visibleCommunityParams(user).
 */
function visibleCommunitySql(alias = 'c') {
  return `(${eligibility.eligibleSql(alias)} AND (
    ${alias}.visibility = 'public'
    OR EXISTS (SELECT 1 FROM community_members vm
               WHERE vm.community_id = ${alias}.id AND vm.user_id = ? AND vm.status = 'active')
  ) AND NOT EXISTS (SELECT 1 FROM community_members bm
               WHERE bm.community_id = ${alias}.id AND bm.user_id = ? AND bm.status = 'banned'
                 AND (bm.banned_until IS NULL OR bm.banned_until > NOW())))`;
}
const visibleCommunityParams = (user) => {
  const id = user ? user.id : '';
  return [id, id];
};

module.exports = {
  ROLE_RANK, getCommunity, getMembership, computeAccess, loadAccess, requireView, requireParticipation,
  requireModerator, requireCommunityAdmin, addMember, refreshMemberCount,
  channelAccess, getChannel, requireChannelRead, requireChannelWrite,
  visibleCommunitySql, visibleCommunityParams,
};
