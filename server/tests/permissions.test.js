/**
 * Permission matrix (docs/PERMISSIONS.md) — exercised on the pure computeAccess/channelAccess functions so every
 * role × community-visibility combination is covered without a database.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { computeAccess, channelAccess } = require('../src/modules/communities/access');

const future = new Date(Date.now() + 3600e3);
const past = new Date(Date.now() - 3600e3);

const COMMUNITIES = {
  public: { visibility: 'public', is_restricted: 0, allow_anonymous: 0 },
  restricted: { visibility: 'public', is_restricted: 1, allow_anonymous: 0 },
  private: { visibility: 'private', is_restricted: 0, allow_anonymous: 0 },
};

const user = { id: 'u1' };
const m = (role, extra = {}) => ({ role, status: 'active', is_verified: 0, timeout_until: null, banned_until: null, ...extra });

const ROLES = {
  guest: { user: null, membership: null },
  nonMember: { user, membership: null },
  pending: { user, membership: m('member', { status: 'pending' }) },
  member: { user, membership: m('member') },
  verified: { user, membership: m('member', { is_verified: 1 }) },
  moderator: { user, membership: m('moderator') },
  admin: { user, membership: m('admin') },
  timedOut: { user, membership: m('member', { timeout_until: future }) },
  banned: { user, membership: m('member', { status: 'banned', banned_until: null }) },
  banExpired: { user, membership: m('member', { status: 'banned', banned_until: past }) },
};

// [canSeeCommunity, canViewContent, canParticipate, canModerate, canManage]
const EXPECTED = {
  public: {
    // pending only exists if a restricted community was opened up; joining is then open to anyone
    guest: [1, 1, 0, 0, 0], nonMember: [1, 1, 1, 0, 0], pending: [1, 1, 1, 0, 0], member: [1, 1, 1, 0, 0],
    verified: [1, 1, 1, 0, 0], moderator: [1, 1, 1, 1, 0], admin: [1, 1, 1, 1, 1], timedOut: [1, 1, 0, 0, 0],
    banned: [1, 0, 0, 0, 0], banExpired: [1, 1, 1, 0, 0],
  },
  // Round 3: "restricted" no longer exists — a legacy flag behaves exactly like public (open joining).
  restricted: {
    guest: [1, 1, 0, 0, 0], nonMember: [1, 1, 1, 0, 0], pending: [1, 1, 1, 0, 0], member: [1, 1, 1, 0, 0],
    verified: [1, 1, 1, 0, 0], moderator: [1, 1, 1, 1, 0], admin: [1, 1, 1, 1, 1], timedOut: [1, 1, 0, 0, 0],
    banned: [1, 0, 0, 0, 0], banExpired: [1, 1, 1, 0, 0],
  },
  private: {
    guest: [0, 0, 0, 0, 0], nonMember: [0, 0, 0, 0, 0], pending: [0, 0, 0, 0, 0], member: [1, 1, 1, 0, 0],
    verified: [1, 1, 1, 0, 0], moderator: [1, 1, 1, 1, 0], admin: [1, 1, 1, 1, 1], timedOut: [1, 1, 0, 0, 0],
    banned: [0, 0, 0, 0, 0], banExpired: [1, 1, 1, 0, 0],
  },
};

for (const [cName, community] of Object.entries(COMMUNITIES)) {
  for (const [rName, r] of Object.entries(ROLES)) {
    test(`matrix: ${rName} in ${cName} community`, () => {
      const a = computeAccess(community, r.membership, r.user);
      const got = [a.canSeeCommunity, a.canViewContent, a.canParticipate, a.canModerate, a.canManage].map(Number);
      assert.deepEqual(got, EXPECTED[cName][rName]);
    });
  }
}

test('anonymous capability follows the community setting', () => {
  assert.equal(computeAccess({ ...COMMUNITIES.public, allow_anonymous: 1 }, null, user).canPostAnonymously, true);
  assert.equal(computeAccess(COMMUNITIES.public, null, user).canPostAnonymously, false);
});

const channel = (type, min_role) => ({ type, min_role });
const acc = (rName, cName = 'public') => computeAccess(COMMUNITIES[cName], ROLES[rName].membership, ROLES[rName].user);

test('channels: the group chat is for members only — guests and non-members can neither read nor write', () => {
  assert.deepEqual(channelAccess(channel('text', 'member'), acc('guest')), { canRead: false, canWrite: false });
  assert.deepEqual(channelAccess(channel('text', 'member'), acc('nonMember')), { canRead: false, canWrite: false });
  assert.deepEqual(channelAccess(channel('text', 'member'), acc('member')), { canRead: true, canWrite: true });
});

test('channels: announcement channels are read-only for members, writable by moderators', () => {
  assert.deepEqual(channelAccess(channel('announcement', 'member'), acc('member')), { canRead: true, canWrite: false });
  assert.deepEqual(channelAccess(channel('announcement', 'member'), acc('moderator')), { canRead: true, canWrite: true });
});

test('channels: legacy verified-only channels now mean members (verification no longer exists)', () => {
  assert.equal(channelAccess(channel('text', 'verified'), acc('member')).canRead, true);
  assert.equal(channelAccess(channel('text', 'verified'), acc('verified')).canRead, true);
  assert.equal(channelAccess(channel('text', 'verified'), acc('guest')).canRead, false);
});

test('channels: moderator-only and admin-only channels', () => {
  assert.equal(channelAccess(channel('text', 'moderator'), acc('member')).canRead, false);
  assert.equal(channelAccess(channel('text', 'moderator'), acc('moderator')).canWrite, true);
  assert.equal(channelAccess(channel('text', 'admin'), acc('moderator')).canRead, false);
  assert.equal(channelAccess(channel('text', 'admin'), acc('admin')).canWrite, true);
});

test('channels: timed-out members can read but not write; banned users cannot read', () => {
  assert.deepEqual(channelAccess(channel('text', 'member'), acc('timedOut')), { canRead: true, canWrite: false });
  assert.deepEqual(channelAccess(channel('text', 'member'), acc('banned')), { canRead: false, canWrite: false });
});

test('channels: nothing is readable in a private community by outsiders', () => {
  assert.equal(channelAccess(channel('text', 'member'), acc('guest', 'private')).canRead, false);
  assert.equal(channelAccess(channel('text', 'member'), acc('nonMember', 'private')).canRead, false);
  assert.equal(channelAccess(channel('text', 'member'), acc('member', 'private')).canRead, true);
});

// ---- Round 3: open joining (no eligibility by city/college) ---------------------------------------------------
const { isEligible, eligibleSql } = require('../src/modules/communities/eligibility');
const { canViewProduct } = require('../src/modules/marketplace/scope');

test('open joining: every live community is available to everyone; archived/deleted to nobody', () => {
  assert.equal(isEligible({ scope_type: 'global' }), true);
  assert.equal(isEligible({ scope_type: 'city', city_id: 'lucknow' }), true);
  assert.equal(isEligible({ scope_type: 'college', college_id: 'manit' }), true);
  assert.equal(isEligible({ scope_type: 'global', archived_at: new Date() }), false);
  assert.equal(isEligible({ scope_type: 'global', deleted_at: new Date() }), false);
  assert.equal(eligibleSql('c'), '(c.deleted_at IS NULL AND c.archived_at IS NULL)');
});

test('a public community is visible and joinable for any signed-in non-member', () => {
  const a = computeAccess(COMMUNITIES.public, null, user);
  assert.deepEqual([a.canSeeCommunity, a.canViewContent, a.canJoinDirectly].map(Number), [1, 1, 1]);
});

test('marketplace scope: own college, or city-visible in own city; owners always; guests never', () => {
  const viewer = { id: 'v', onboarded: true, collegeId: 'iiit', cityId: 'bhopal' };
  const other = { id: 'o', onboarded: true, collegeId: null, cityId: 'bhopal' }; // "Other" college in Bhopal
  const p = (x) => ({ user_id: 's', is_active: 1, is_flagged: 0, college_id: 'iiit', city_id: 'bhopal', visibility: 'college', ...x });
  assert.equal(canViewProduct(viewer, p()), true);
  assert.equal(canViewProduct(viewer, p({ college_id: 'manit' })), false);
  assert.equal(canViewProduct(viewer, p({ college_id: 'manit', visibility: 'city' })), true);
  assert.equal(canViewProduct(viewer, p({ college_id: 'lu', city_id: 'lucknow', visibility: 'city' })), false);
  assert.equal(canViewProduct(null, p()), false);
  assert.equal(canViewProduct(viewer, p({ is_active: 0 })), false);
  assert.equal(canViewProduct({ ...viewer, id: 's' }, p({ is_active: 0, college_id: null })), true, 'owner sees own inactive listing');
  // Round 3
  assert.equal(canViewProduct(other, p()), false, '"Other" college users never see college-only listings');
  assert.equal(canViewProduct(other, p({ visibility: 'city' })), true, '…but see city-visible listings in their city');
  assert.equal(canViewProduct({ ...other, cityId: null }, p({ visibility: 'city' })), false, '"Other city" users see none');
  assert.equal(canViewProduct(viewer, p({ deleted_at: new Date() })), false, 'deleted listings are gone');
  assert.equal(canViewProduct({ ...viewer, id: 's' }, p({ deleted_at: new Date() })), false, '…even for the owner');
  assert.equal(canViewProduct(viewer, p({ sold_at: new Date() })), true, 'a sold listing is still reachable by direct link (shown as sold)');
});
