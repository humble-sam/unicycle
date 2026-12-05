/**
 * Admin panel (round 2, change 19): permission matrix for every admin route × role, audited identity reveal,
 * college/city delete protection, identity-safe content lists, community creation, user actions.
 * Matrix source of truth: docs/ADMIN_AUDIT.md. Roles: none (no token), user (a normal user JWT), M = moderator,
 * A = admin, S = super_admin. Allowed requests use dummy ids / empty bodies so they fail *after* the role check
 * (400/404) without changing data.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { setup, teardown, api, db, signup, auth, collegeId, communityId } = require('./helpers');

const X = '00000000-0000-4000-8000-000000000000'; // dummy UUID

// [method, path, allowed roles, body?, opts?]
const MATRIX = [
  // Auth (any admin)
  ['get', '/api/admin/auth/me', 'MAS'],
  ['post', '/api/admin/auth/change-password', 'MAS', {}],
  // Dashboard (legacy overview)
  ['get', '/api/admin/dashboard/overview', 'MAS'],
  ['get', '/api/admin/dashboard/charts/users', 'MAS'],
  ['get', '/api/admin/dashboard/charts/products', 'MAS'],
  ['get', '/api/admin/dashboard/charts/categories', 'MAS'],
  ['get', '/api/admin/dashboard/charts/colleges', 'MAS'],
  ['get', '/api/admin/dashboard/top-products', 'MAS'],
  ['get', '/api/admin/dashboard/engagement', 'MAS'],
  ['get', '/api/admin/dashboard/recent-users', 'AS'],
  ['get', '/api/admin/dashboard/activity-logs', 'AS'],
  // Users
  ['get', '/api/admin/users', 'AS'],
  ['get', '/api/admin/users/meta/colleges', 'AS'],
  ['get', `/api/admin/users/${X}`, 'AS'],
  ['get', `/api/admin/users/${X}/products`, 'AS'],
  ['get', `/api/admin/users/${X}/communities`, 'AS'],
  ['put', `/api/admin/users/${X}`, 'AS', {}],
  ['post', `/api/admin/users/${X}/college`, 'AS', {}],
  ['post', `/api/admin/users/${X}/reonboard`, 'AS'],
  ['post', `/api/admin/users/${X}/suspend`, 'AS', {}],
  ['post', `/api/admin/users/${X}/activate`, 'AS'],
  ['delete', `/api/admin/users/${X}`, 'S'],
  ['get', '/api/admin/users/meta/duplicate-phones', 'AS'],
  ['post', `/api/admin/users/${X}/phone/reveal`, 'AS', {}],
  // Marketplace
  ['get', '/api/admin/products', 'MAS'],
  ['get', '/api/admin/products/meta/categories', 'MAS'],
  ['get', `/api/admin/products/${X}`, 'MAS'],
  ['put', `/api/admin/products/${X}`, 'AS', {}],
  ['patch', `/api/admin/products/${X}/toggle`, 'MAS'],
  ['post', `/api/admin/products/${X}/flag`, 'MAS', {}],
  ['post', `/api/admin/products/${X}/unflag`, 'MAS'],
  ['delete', `/api/admin/products/${X}`, 'MAS'], // round 3: moderators may remove any listing (soft delete)
  // Legacy listing reports
  ['get', '/api/admin/reports', 'MAS'],
  ['get', '/api/admin/reports/stats/summary', 'MAS'],
  ['get', `/api/admin/reports/${X}`, 'MAS'],
  ['patch', `/api/admin/reports/${X}/status`, 'MAS', {}],
  // Settings
  ['get', '/api/admin/settings', 'AS'],
  ['get', '/api/admin/settings/no_such_key', 'AS'],
  ['put', '/api/admin/settings/bulk', 'AS', {}],
  ['put', '/api/admin/settings/no_such_key', 'AS', { value: 1 }],
  ['post', '/api/admin/settings/maintenance/toggle', 'S', undefined, { skipAllowed: true }],
  ['post', '/api/admin/settings/emergency/shutdown', 'S', undefined, { skipAllowed: true }],
  // Admin accounts + database viewer
  ['get', '/api/admin/admins', 'S'],
  ['get', `/api/admin/admins/${X}`, 'S'],
  ['post', '/api/admin/admins', 'S', {}],
  ['put', `/api/admin/admins/${X}`, 'S', {}],
  ['post', `/api/admin/admins/${X}/password`, 'S', {}],
  ['delete', `/api/admin/admins/${X}`, 'S'],
  ['get', '/api/admin/database/tables', 'S'],
  ['get', '/api/admin/database/stats', 'S'],
  ['get', '/api/admin/database/tables/users/schema', 'S'],
  ['get', '/api/admin/database/tables/users', 'S'],
  // Platform: communities
  ['get', '/api/admin/platform/communities', 'MAS'],
  ['post', '/api/admin/platform/communities', 'AS', {}],
  ['patch', `/api/admin/platform/communities/${X}`, 'AS', {}],
  ['post', `/api/admin/platform/communities/${X}/archive`, 'AS', {}],
  ['post', `/api/admin/platform/communities/${X}/unarchive`, 'AS'],
  ['post', `/api/admin/platform/communities/${X}/chat/repair`, 'AS'],
  ['put', `/api/admin/platform/communities/${X}/members/${X}`, 'AS', {}],
  // Platform: cities & colleges
  ['get', '/api/admin/platform/cities', 'MAS'],
  ['post', '/api/admin/platform/cities', 'AS', {}],
  ['patch', `/api/admin/platform/cities/${X}`, 'AS', {}],
  ['delete', `/api/admin/platform/cities/${X}`, 'AS'],
  ['get', '/api/admin/platform/colleges', 'MAS'],
  ['post', '/api/admin/platform/colleges', 'AS', {}],
  ['patch', `/api/admin/platform/colleges/${X}`, 'AS', {}],
  ['post', `/api/admin/platform/colleges/${X}/approve`, 'AS'],
  ['delete', `/api/admin/platform/colleges/${X}`, 'AS'],
  // Platform: "Other" college suggestions (round 3)
  ['get', '/api/admin/platform/college-suggestions', 'MAS'],
  ['post', '/api/admin/platform/college-suggestions/convert', 'AS', {}],
  ['post', '/api/admin/platform/college-suggestions/dismiss', 'AS', {}],
  // Platform: reports, content, actions, identity
  ['get', '/api/admin/platform/reports', 'MAS'],
  ['post', `/api/admin/platform/reports/${X}`, 'MAS', {}],
  ['get', '/api/admin/platform/content', 'MAS'],
  ['post', `/api/admin/platform/content/post/${X}`, 'MAS', {}],
  ['post', '/api/admin/platform/content/bulk', 'MAS', {}],
  ['post', '/api/admin/platform/actions', 'MAS', {}],
  ['post', '/api/admin/platform/reveal', 'AS', {}],
  ['get', '/api/admin/platform/reveal-log', 'S'],
  ['get', '/api/admin/platform/moderation-log', 'MAS'],
  ['get', '/api/admin/platform/banned-words', 'MAS'],
  ['post', '/api/admin/platform/banned-words', 'AS', {}],
  ['delete', `/api/admin/platform/banned-words/${X}`, 'AS'],
  // Platform: tasks
  ['get', '/api/admin/platform/tasks', 'MAS'],
  ['post', `/api/admin/platform/tasks/${X}/remove`, 'MAS', {}],
  ['post', `/api/admin/platform/tasks/${X}/restore`, 'MAS'],
  ['get', '/api/admin/platform/task-categories', 'MAS'],
  ['post', '/api/admin/platform/task-categories', 'AS', {}],
  ['patch', `/api/admin/platform/task-categories/${X}`, 'AS', {}],
  ['delete', `/api/admin/platform/task-categories/${X}`, 'AS'],
  ['get', '/api/admin/platform/task-rules', 'MAS'],
  ['post', '/api/admin/platform/task-rules', 'AS', {}],
  ['patch', `/api/admin/platform/task-rules/${X}`, 'AS', {}],
  ['delete', `/api/admin/platform/task-rules/${X}`, 'AS'],
  // Platform: announcements + analytics
  ['get', '/api/admin/platform/announcements', 'MAS'],
  ['post', '/api/admin/platform/announcements', 'AS', {}],
  ['patch', `/api/admin/platform/announcements/${X}`, 'AS', {}],
  ['get', '/api/admin/platform/analytics', 'MAS'],
];

// Removed in round 2: these must not be reachable for any role.
const REMOVED = [
  ['get', '/api/admin/platform/domains'],
  ['get', '/api/admin/platform/verifications'],
  ['get', `/api/admin/platform/communities/${X}/members`],
  ['delete', `/api/admin/platform/communities/${X}`],
  ['get', '/api/admin/sellers'],
];

const admins = {};
let user;
let other;

async function createAdmin(role) {
  const id = uuidv4();
  await db().query(
    `INSERT INTO admins (id, email, password_hash, full_name, role, is_active) VALUES (?, ?, '!not-a-real-hash', ?, ?, 1)`,
    [id, `${role}-${id.slice(0, 8)}@admin.test`, `Test ${role}`, role]
  );
  const { getAdminSecret } = require('../src/middleware/adminAuth');
  return { id, token: jwt.sign({ adminId: id, role }, getAdminSecret(), { expiresIn: '1h' }) };
}

const call = (method, path, token, body) => {
  let r = api()[method](path);
  if (token) r = r.set('Authorization', `Bearer ${token}`);
  return body !== undefined ? r.send(body) : r;
};

test.before(async () => {
  await setup();
  admins.M = await createAdmin('moderator');
  admins.A = await createAdmin('admin');
  admins.S = await createAdmin('super_admin');
  user = await signup('Riya Realname');
  other = await signup('Omar Otheruser');
});
test.after(teardown);

test('permission matrix: every admin route × role', async () => {
  const failures = [];
  for (const [method, path, allowed, body, opts = {}] of MATRIX) {
    const label = `${method.toUpperCase()} ${path}`;
    const none = await call(method, path, null, body);
    if (none.status !== 401) failures.push(`${label} as none: expected 401, got ${none.status}`);
    const asUser = await call(method, path, user.token, body);
    if (asUser.status !== 403 && asUser.status !== 401) failures.push(`${label} as normal user: expected 401/403, got ${asUser.status}`);
    for (const role of ['M', 'A', 'S']) {
      const should = allowed.includes(role);
      if (should && opts.skipAllowed) continue;
      const res = await call(method, path, admins[role].token, body);
      const denied = res.status === 401 || res.status === 403;
      if (should && denied) failures.push(`${label} as ${role}: expected allowed, got ${res.status} ${JSON.stringify(res.body)}`);
      if (!should && res.status !== 403) failures.push(`${label} as ${role}: expected 403, got ${res.status}`);
      if (should && res.status >= 500) failures.push(`${label} as ${role}: server error ${res.status}`);
    }
  }
  assert.deepEqual(failures, []);
});

test('super-admin-only toggles work for super admins (and are reverted)', async () => {
  const on = await call('post', '/api/admin/settings/maintenance/toggle', admins.S.token);
  assert.equal(on.status, 200);
  const off = await call('post', '/api/admin/settings/maintenance/toggle', admins.S.token);
  assert.equal(off.status, 200);
  assert.equal(on.body.maintenance_mode, !off.body.maintenance_mode);
  // Admins may edit feature flags but not system/security settings
  assert.equal((await call('put', '/api/admin/settings/college_change_cooldown_days', admins.A.token, { value: 14 })).status, 200);
  assert.equal((await call('put', '/api/admin/settings/college_change_cooldown_days', admins.A.token, { value: -1 })).status, 400);
  assert.equal((await call('put', '/api/admin/settings/maintenance_mode', admins.A.token, { value: false })).status, 403);
  await call('put', '/api/admin/settings/college_change_cooldown_days', admins.S.token, { value: 30 });
});

test('removed admin modules are gone for every role', async () => {
  for (const [method, path] of REMOVED) {
    for (const role of ['M', 'A', 'S']) {
      const res = await call(method, path, admins[role].token);
      assert.equal(res.status, 404, `${method} ${path} as ${role} should be 404, got ${res.status}`);
    }
  }
});

test('admin content and report lists never show the real identity of anonymous authors', async () => {
  const p = await api().post('/api/posts').set(auth(user)).send({ community: 'iiit-bhopal', type: 'text', title: 'Anonymous admin-test zebrafish', body: 'secret body', mode: 'anonymous' });
  assert.equal(p.status, 201, JSON.stringify(p.body));
  const postId = p.body.post.id;
  const alias = p.body.post.author.name;
  const rep = await api().post('/api/reports/community').set(auth(other)).send({ targetType: 'post', targetId: postId, reason: 'spam' });
  assert.equal(rep.status, 201, JSON.stringify(rep.body));

  const [[prof]] = await db().query('SELECT full_name, username FROM profiles WHERE user_id = ?', [user.id]);
  const forbiddenStrings = [prof.full_name, prof.username, user.email, user.id, 'Omar Otheruser', other.id, other.email].filter(Boolean);

  const content = await call('get', '/api/admin/platform/content?type=post&q=zebrafish', admins.S.token);
  assert.equal(content.status, 200);
  const item = content.body.items.find((i) => i.id === postId);
  assert.ok(item, 'post is listed');
  assert.equal(item.author.name, alias);
  assert.equal(item.author.isAnonymous, true);

  const reports = await call('get', '/api/admin/platform/reports?type=post', admins.M.token);
  assert.equal(reports.status, 200);
  const r = reports.body.reports.find((x) => x.targetId === postId);
  assert.ok(r, 'report is queued');
  assert.equal(r.preview.author.name, alias);

  const log = await call('get', '/api/admin/platform/moderation-log', admins.M.token);
  for (const body of [content.body, reports.body, log.body]) {
    const json = JSON.stringify(body);
    for (const s of forbiddenStrings) assert.ok(!json.includes(s), `admin payload leaks ${s}`);
  }
});

test('reveal author requires a reason, is admin-only, and writes the audit log', async () => {
  const p = await api().post('/api/posts').set(auth(user)).send({ community: 'iiit-bhopal', type: 'text', title: 'Reveal me later please', mode: 'anonymous' });
  const postId = p.body.post.id;
  assert.equal((await call('post', '/api/admin/platform/reveal', admins.A.token, { targetType: 'post', targetId: postId })).status, 400);
  assert.equal((await call('post', '/api/admin/platform/reveal', admins.A.token, { targetType: 'post', targetId: postId, reason: 'short' })).status, 400);
  assert.equal((await call('post', '/api/admin/platform/reveal', admins.M.token, { targetType: 'post', targetId: postId, reason: 'Harassment report #12 needs action' })).status, 403);
  const [[{ n: before }]] = await db().query(`SELECT COUNT(*) AS n FROM moderation_logs WHERE action = 'reveal_author'`);

  const ok = await call('post', '/api/admin/platform/reveal', admins.A.token, { targetType: 'post', targetId: postId, reason: 'Harassment report #12 needs action' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.revealed.name, 'Riya Realname');
  assert.equal(ok.body.revealed.userId, user.id);

  const [rows] = await db().query(`SELECT * FROM moderation_logs WHERE action = 'reveal_author' ORDER BY id DESC LIMIT 1`);
  const [[{ n: after }]] = await db().query(`SELECT COUNT(*) AS n FROM moderation_logs WHERE action = 'reveal_author'`);
  assert.equal(Number(after), Number(before) + 1);
  assert.equal(rows[0].actor_admin_id, admins.A.id);
  assert.equal(rows[0].target_type, 'post');
  assert.equal(rows[0].target_id, postId);
  assert.equal(rows[0].target_user_id, user.id);
  assert.equal(rows[0].reason, 'Harassment report #12 needs action');

  // Super admins can read the reveal log, which shows who/why but not the revealed identity
  const revealLog = await call('get', '/api/admin/platform/reveal-log', admins.S.token);
  assert.equal(revealLog.status, 200);
  const entry = revealLog.body.log.find((l) => l.targetId === postId);
  assert.ok(entry);
  assert.equal(entry.reason, 'Harassment report #12 needs action');
  assert.equal(entry.actor.kind, 'admin');
  assert.ok(!JSON.stringify(revealLog.body).includes('Riya Realname'));
});

test('cities and colleges: CRUD, review queue, and referenced rows cannot be deleted', async () => {
  const iiit = await collegeId('IIIT Bhopal');
  const refused = await call('delete', `/api/admin/platform/colleges/${iiit}`, admins.S.token);
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /Deactivate/);
  const [[bhopal]] = await db().query('SELECT city_id FROM colleges WHERE id = ?', [iiit]);
  assert.equal((await call('delete', `/api/admin/platform/cities/${bhopal.city_id}`, admins.S.token)).status, 409);

  const city = await call('post', '/api/admin/platform/cities', admins.A.token, { name: 'Testpur' });
  assert.equal(city.status, 201);
  const col = await call('post', '/api/admin/platform/colleges', admins.A.token, { name: 'Testpur Institute', cityId: city.body.id, needsReview: true });
  assert.equal(col.status, 201);
  assert.equal((await call('post', '/api/admin/platform/colleges', admins.A.token, { name: 'Testpur Institute', cityId: city.body.id })).status, 409);
  const queue = await call('get', '/api/admin/platform/colleges?needsReview=1', admins.M.token);
  assert.ok(queue.body.colleges.some((c) => c.id === col.body.id));
  assert.equal((await call('post', `/api/admin/platform/colleges/${col.body.id}/approve`, admins.A.token)).status, 200);
  assert.equal((await call('patch', `/api/admin/platform/colleges/${iiit}`, admins.A.token, { isActive: false })).status, 200);
  assert.equal((await call('patch', `/api/admin/platform/colleges/${iiit}`, admins.A.token, { isActive: true })).status, 200);
  assert.equal((await call('delete', `/api/admin/platform/colleges/${col.body.id}`, admins.A.token)).status, 200);
  assert.equal((await call('delete', `/api/admin/platform/cities/${city.body.id}`, admins.A.token)).status, 200);
});

test('communities: created with scope and exactly one #general chat, no flairs; archive instead of delete', async () => {
  const iiit = await collegeId('IIIT Bhopal');
  const res = await call('post', '/api/admin/platform/communities', admins.A.token, { name: 'IIIT Bhopal Coders', slug: 'iiitb-coders', scopeType: 'college', collegeId: iiit });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const [channels] = await db().query('SELECT slug, type FROM channels WHERE community_id = ?', [res.body.id]);
  assert.deepEqual(channels.map((c) => c.slug), ['general']);
  const [flairs] = await db().query('SELECT id FROM community_flairs WHERE community_id = ?', [res.body.id]);
  assert.equal(flairs.length, 0);
  const [[c]] = await db().query('SELECT scope_type, college_id, city_id FROM communities WHERE id = ?', [res.body.id]);
  assert.equal(c.scope_type, 'college');
  assert.equal(c.college_id, iiit);
  assert.ok(c.city_id, 'city derived from the college');
  assert.equal((await call('post', '/api/admin/platform/communities', admins.A.token, { name: 'Bad city', slug: 'bad-city-x', scopeType: 'city' })).status, 400);

  const general = await communityId('unicycle-general');
  assert.equal((await call('post', `/api/admin/platform/communities/${general}/archive`, admins.A.token, {})).status, 400);
  assert.equal((await call('post', `/api/admin/platform/communities/${res.body.id}/archive`, admins.A.token, {})).status, 200);
  const list = await call('get', '/api/admin/platform/communities?status=archived', admins.M.token);
  assert.ok(list.body.communities.some((x) => x.id === res.body.id && x.archivedAt));
  assert.equal((await call('post', `/api/admin/platform/communities/${res.body.id}/unarchive`, admins.A.token)).status, 200);
});

test('users: change college, force re-onboarding ends sessions, safe delete via the deletion service', async () => {
  const u = await signup('Kabir Changer');
  const lucknow = await collegeId('IIIT Lucknow');
  const ch = await call('post', `/api/admin/users/${u.id}/college`, admins.A.token, { collegeId: lucknow });
  assert.equal(ch.status, 200, JSON.stringify(ch.body));
  const [[row]] = await db().query('SELECT college_id, city_id FROM users WHERE id = ?', [u.id]);
  assert.equal(row.college_id, lucknow);
  // Round 3: memberships are never removed on a college change; the new college community is auto-joined (if any).
  assert.equal((await api().get('/api/communities/iiit-bhopal').set(auth(u))).body.community.membership.status, 'member');

  const detail = await call('get', `/api/admin/users/${u.id}`, admins.A.token);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.college_name, 'IIIT Lucknow');
  // Round 3: phone masked by default; the full number only through the audited reveal.
  assert.ok(!('phone' in detail.body));
  assert.ok(!JSON.stringify(detail.body).includes(u.phone));
  assert.match(detail.body.phone_masked, /^\+91 \d{2}••• ••\d{3}$/);
  const list = await call('get', `/api/admin/users?search=${encodeURIComponent(u.email)}`, admins.A.token);
  assert.ok(!JSON.stringify(list.body).includes(u.phone), 'user list never shows the full number');
  assert.equal((await call('post', `/api/admin/users/${u.id}/phone/reveal`, admins.A.token, { reason: 'short' })).status, 400);
  const rev = await call('post', `/api/admin/users/${u.id}/phone/reveal`, admins.A.token, { reason: 'Safety report needs follow-up call' });
  assert.equal(rev.status, 200);
  assert.equal(rev.body.phone, `+91${u.phone}`);
  const [[logged]] = await db().query(`SELECT COUNT(*) AS n FROM moderation_logs WHERE action = 'reveal_phone' AND target_id = ?`, [u.id]);
  assert.equal(Number(logged.n), 1, 'the reveal is audited');
  // Existing duplicates are allowed and reported (masked)
  await db().query('UPDATE users SET phone = ? WHERE id = ?', [`+91${u.phone}`, other.id]);
  const dups = await call('get', '/api/admin/users/meta/duplicate-phones', admins.A.token);
  assert.ok(dups.body.duplicates.some((d) => d.accounts === 2 && d.phoneMasked && !JSON.stringify(d).includes(u.phone)));
  await db().query('UPDATE users SET phone = ? WHERE id = ?', [`+91${other.phone}`, other.id]);

  assert.equal((await call('post', `/api/admin/users/${u.id}/reonboard`, admins.A.token)).status, 200);
  assert.equal((await api().get('/api/auth/me').set(auth(u))).status, 401);
  const [[after]] = await db().query('SELECT onboarding_completed_at FROM users WHERE id = ?', [u.id]);
  assert.equal(after.onboarding_completed_at, null);

  const del = await call('delete', `/api/admin/users/${u.id}`, admins.S.token, { deleteContent: false });
  assert.equal(del.status, 200, JSON.stringify(del.body));
  const [[gone]] = await db().query('SELECT deleted_at, email FROM users WHERE id = ?', [u.id]);
  assert.ok(gone.deleted_at);
  assert.match(gone.email, /@deleted\.invalid$/);
  assert.equal((await call('delete', `/api/admin/users/${u.id}`, admins.S.token)).status, 400);
});

test('tasks: admin list shows poster by chosen mode; remove with reason is logged', async () => {
  const t = await api().post('/api/tasks').set(auth(user)).send({ title: 'Edit my admin-test video', description: 'Two minute reel, simple cuts.', categorySlug: 'video-editing', budget: 300, mode: 'anonymous' });
  assert.equal(t.status, 201, JSON.stringify(t.body));
  const id = t.body.task.id;
  const list = await call('get', '/api/admin/platform/tasks?q=admin-test', admins.M.token);
  const item = list.body.tasks.find((x) => x.id === id);
  assert.ok(item);
  assert.equal(item.poster.isAnonymous, true);
  assert.ok(!JSON.stringify(list.body).includes('Riya Realname'));
  assert.equal((await call('post', `/api/admin/platform/tasks/${id}/remove`, admins.M.token, {})).status, 400);
  assert.equal((await call('post', `/api/admin/platform/tasks/${id}/remove`, admins.M.token, { reason: 'Academic dishonesty' })).status, 200);
  const [[row]] = await db().query('SELECT removed_at, removed_reason FROM tasks WHERE id = ?', [id]);
  assert.ok(row.removed_at);
  assert.equal(row.removed_reason, 'Academic dishonesty');
  const [[logRow]] = await db().query(`SELECT actor_admin_id FROM moderation_logs WHERE action = 'remove_task' AND target_id = ?`, [id]);
  assert.equal(logRow.actor_admin_id, admins.M.id);
});
