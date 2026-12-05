/**
 * Round 3, change 12: freelancer profiles — CRUD, validation, filters, scope, messaging, invite-to-task,
 * no contact details / ids in payloads, admin moderation and role checks.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { setup, teardown, api, db, signup, auth } = require('./helpers');

let alice; let bob; let carol; let lucky; let nocity; let mod;
const admins = {};

async function createAdmin(role) {
  const id = uuidv4();
  await db().query(
    `INSERT INTO admins (id, email, password_hash, full_name, role, is_active) VALUES (?, ?, '!not-a-real-hash', ?, ?, 1)`,
    [id, `${role}-${id.slice(0, 8)}@admin.test`, `Test ${role}`, role]
  );
  const { getAdminSecret } = require('../src/middleware/adminAuth');
  return { id, token: jwt.sign({ adminId: id, role }, getAdminSecret(), { expiresIn: '1h' }) };
}

const PROFILE = {
  headline: 'React and Node developer for student projects',
  bio: 'I build websites and small apps. Two years of hackathons.',
  skills: ['React', 'node.js', 'Figma', 'react'],
  categories: ['coding', 'design'],
  rateType: 'project', rateMin: 500, rateMax: 3000,
  availability: 'available', experience: 'intermediate',
  portfolioLinks: ['https://github.com/example', 'http://example.com/work'],
  identityMode: 'anonymous',
};

/** Recursively collects every string in a payload. */
function strings(v, out = []) {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => { out.push(k); strings(x, out); });
  return out;
}

async function assertNoLeak(body, user) {
  const [[u]] = await db().query('SELECT u.id, u.email, u.phone, p.username FROM users u JOIN profiles p ON p.user_id = u.id WHERE u.id = ?', [user.id]);
  const all = strings(body).join('\n');
  for (const secret of [u.id, u.email, u.phone, u.phone && u.phone.slice(3), u.username].filter(Boolean)) {
    assert.ok(!all.includes(secret), `payload leaked ${secret}`);
  }
}

test.before(async () => {
  await setup();
  [alice, bob, carol] = await Promise.all([signup('Fiona Freelancer'), signup('Bob Buyer'), signup('Carol Coder')]);
  lucky = await signup('Lucky Lucknow', { college: 'University of Lucknow' });
  nocity = await signup('Nora Nocity', { other: { name: 'Some Far College', cityId: 'other', cityText: 'Faraway' } });
  mod = await signup('Mod Person');
  admins.M = await createAdmin('moderator');
  admins.A = await createAdmin('admin');
  admins.S = await createAdmin('super_admin');
});
test.after(teardown);

let aliceProfileId;

test('create, read and update my profile; skills normalized; alias shown in anonymous mode', async () => {
  const empty = await api().get('/api/freelancers/me').set(auth(alice));
  assert.equal(empty.status, 200);
  assert.equal(empty.body.profile, null);

  const res = await api().put('/api/freelancers/me').set(auth(alice)).send(PROFILE);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const p = res.body.profile;
  aliceProfileId = p.id;
  assert.deepEqual(p.skills, ['react', 'node.js', 'figma']);
  assert.equal(p.person.isAnonymous, true);
  assert.match(p.person.name, /^[A-Z][a-z]+_[A-Z][a-z]+_\d{4}$/);
  assert.equal(p.person.college, null, 'no college tag in anonymous mode');
  assert.equal(p.rate.currency, 'INR');
  assert.equal(p.viewer.isOwner, true);
  const [[u]] = await db().query('SELECT anon_alias FROM users WHERE id = ?', [alice.id]);
  assert.equal(p.person.name, u.anon_alias, 'the single permanent alias');
  await assertNoLeak(res.body, alice);

  const upd = await api().put('/api/freelancers/me').set(auth(alice)).send({ ...PROFILE, identityMode: 'real', availability: 'busy' });
  assert.equal(upd.status, 200);
  assert.equal(upd.body.profile.id, aliceProfileId, 'one profile per user');
  assert.equal(upd.body.profile.person.name, 'Fiona Freelancer');
  assert.equal(upd.body.profile.person.college, 'IIIT Bhopal');
  assert.equal(upd.body.profile.availability, 'busy');
  await assertNoLeak(upd.body, alice);
  // back to anonymous + available for the rest of the tests
  await api().put('/api/freelancers/me').set(auth(alice)).send(PROFILE);
});

test('validation: links, contact details, skills limit, rates, categories', async () => {
  const bad = async (patch, field) => {
    const r = await api().put('/api/freelancers/me').set(auth(carol)).send({ ...PROFILE, ...patch });
    assert.equal(r.status, 400, `${JSON.stringify(patch)} → ${r.status}`);
    if (field) assert.equal(r.body.code || r.body.field, field, JSON.stringify(r.body));
  };
  await bad({ portfolioLinks: ['javascript:alert(1)'] }, 'portfolioLinks');
  await bad({ portfolioLinks: ['ftp://example.com/x'] }, 'portfolioLinks');
  await bad({ portfolioLinks: ['not a url'] }, 'portfolioLinks');
  await bad({ portfolioLinks: ['https://a.com/1', 'https://a.com/2', 'https://a.com/3', 'https://a.com/4', 'https://a.com/5', 'https://a.com/6'] }, 'portfolioLinks');
  await bad({ bio: 'Call me on 98765 43210 anytime' }, 'contact_details');
  await bad({ headline: 'Designer — mail me at someone@example.com' }, 'contact_details');
  await bad({ bio: 'ping me on whatsapp' }, 'contact_details');
  await bad({ skills: Array.from({ length: 16 }, (_, i) => `skill${i}`) }, 'skills');
  await bad({ skills: [] }, 'skills');
  await bad({ rateMin: 5000, rateMax: 100 }, 'rateMax');
  await bad({ categories: ['not-a-category'] }, 'categories');
  await bad({ headline: 'abc' }, 'headline');
  await bad({ rateType: 'month' }, 'rateType');
  const none = await api().get('/api/freelancers/me').set(auth(carol));
  assert.equal(none.body.profile, null, 'nothing was saved');
});

test('browse: filters by skill, category, rate, availability, text; sort; my college', async () => {
  await api().put('/api/freelancers/me').set(auth(carol)).send({
    ...PROFILE, headline: 'Video editor for reels and college fests', bio: 'Reels, aftermovies and colour grading.', skills: ['premiere pro', 'after effects'], categories: ['video-editing'],
    rateType: 'hour', rateMin: 200, rateMax: 400, availability: 'busy', identityMode: 'real',
  });
  const list = async (q) => {
    const r = await api().get(`/api/freelancers${q}`).set(auth(bob));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.profiles.map((p) => p.headline);
  };
  const all = await list('');
  assert.ok(all.includes(PROFILE.headline) && all.length >= 2);
  assert.deepEqual(await list('?skill=React'), [PROFILE.headline]);
  assert.deepEqual(await list('?category=video-editing'), ['Video editor for reels and college fests']);
  assert.ok(!(await list('?rateMin=3500')).includes(PROFILE.headline), 'rate range above max');
  assert.ok((await list('?rateMax=600')).includes(PROFILE.headline), 'overlapping range');
  assert.deepEqual(await list('?availability=busy'), ['Video editor for reels and college fests']);
  assert.deepEqual(await list('?q=hackathons'), [PROFILE.headline]);
  assert.ok((await list('?myCollege=1&sort=trending')).length >= 2);
  const skills = await api().get('/api/freelancers/skills?q=re').set(auth(bob));
  assert.ok(skills.body.skills.includes('react') && !skills.body.skills.includes('figma'), 'prefix match');
  const pr = await api().get('/api/freelancers/skills?q=Pre').set(auth(bob));
  assert.deepEqual(pr.body.skills, ['premiere pro']);
  const r = await api().get('/api/freelancers').set(auth(bob));
  for (const p of r.body.profiles) await assertNoLeak(p, p.headline === PROFILE.headline ? alice : carol);
});

test('scope: another city cannot see; users without a city see all; guests get 401', async () => {
  const other = await api().get('/api/freelancers').set(auth(lucky));
  assert.ok(!other.body.profiles.some((p) => p.id === aliceProfileId));
  assert.equal((await api().get(`/api/freelancers/${aliceProfileId}`).set(auth(lucky))).status, 404);
  const far = await api().get('/api/freelancers').set(auth(nocity));
  assert.ok(far.body.profiles.some((p) => p.id === aliceProfileId));
  assert.equal((await api().get(`/api/freelancers/${aliceProfileId}`).set(auth(nocity))).status, 200);
  assert.equal((await api().get('/api/freelancers')).status, 401);
});

test('message a freelancer (anonymous and real) through DMs with a freelancer chip', async () => {
  const anon = await api().post('/api/conversations/start').set(auth(bob))
    .send({ context: { type: 'freelancer', id: aliceProfileId }, mode: 'anonymous', body: 'Hi, are you free this week?' });
  assert.ok([200, 201].includes(anon.status), JSON.stringify(anon.body));
  assert.equal(anon.body.message.context.type, 'freelancer');
  await assertNoLeak(anon.body, alice);
  const view = await api().get(`/api/conversations/${anon.body.id}`).set(auth(alice));
  assert.equal(view.body.conversation.other.isAnonymous, true);
  await assertNoLeak(view.body, bob);

  const real = await api().post('/api/conversations/start').set(auth(nocity))
    .send({ context: { type: 'freelancer', id: aliceProfileId }, mode: 'real', body: 'Hello from far away' });
  assert.ok([200, 201].includes(real.status), JSON.stringify(real.body));
  const v2 = await api().get(`/api/conversations/${real.body.id}`).set(auth(alice));
  assert.equal(v2.body.conversation.other.name, 'Nora Nocity');

  const self = await api().post('/api/conversations/start').set(auth(alice))
    .send({ context: { type: 'freelancer', id: aliceProfileId }, body: 'me' });
  assert.equal(self.status, 400);
  const outOfScope = await api().post('/api/conversations/start').set(auth(lucky))
    .send({ context: { type: 'freelancer', id: aliceProfileId }, body: 'hi' });
  assert.equal(outOfScope.status, 404);
});

test('invite to task: only my own open task; sends a DM with a task chip', async () => {
  const t = await api().post('/api/tasks').set(auth(carol)).send({ title: 'Edit my fest aftermovie', description: 'Need a 2 minute edit by Friday.', categorySlug: 'video-editing', budget: 1500 });
  assert.equal(t.status, 201, JSON.stringify(t.body));
  const notMine = await api().post(`/api/freelancers/${aliceProfileId}/invite`).set(auth(bob)).send({ taskId: t.body.task.id });
  assert.equal(notMine.status, 404);
  const inv = await api().post(`/api/freelancers/${aliceProfileId}/invite`).set(auth(carol)).send({ taskId: t.body.task.id, mode: 'anonymous' });
  assert.ok([200, 201].includes(inv.status), JSON.stringify(inv.body));
  const msgs = await api().get(`/api/conversations/${inv.body.conversationId}/messages`).set(auth(alice));
  const last = msgs.body.messages[msgs.body.messages.length - 1];
  assert.equal(last.context.type, 'task');
  assert.match(last.body, /Edit my fest aftermovie/);
  await api().post(`/api/tasks/${t.body.task.id}/cancel`).set(auth(carol));
  const closed = await api().post(`/api/freelancers/${aliceProfileId}/invite`).set(auth(carol)).send({ taskId: t.body.task.id });
  assert.equal(closed.status, 400);
});

test('report a freelancer profile', async () => {
  const r = await api().post('/api/reports/community').set(auth(bob)).send({ targetType: 'freelancer', targetId: aliceProfileId, reason: 'spam' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
});

test('hidden and deleted profiles disappear immediately', async () => {
  const hide = await api().put('/api/freelancers/me').set(auth(carol)).send({
    ...PROFILE, headline: 'Video editor for reels and college fests', skills: ['premiere pro'], isPublished: false,
  });
  assert.equal(hide.body.profile.status, 'hidden');
  const id = hide.body.profile.id;
  assert.equal((await api().get(`/api/freelancers/${id}`).set(auth(bob))).status, 404);
  assert.equal((await api().get(`/api/freelancers/${id}`).set(auth(carol))).status, 200, 'owner still sees it');
  assert.ok(!(await api().get('/api/freelancers').set(auth(bob))).body.profiles.some((p) => p.id === id));
  const del = await api().delete('/api/freelancers/me').set(auth(carol));
  assert.equal(del.body.deleted, true);
  assert.equal((await api().get(`/api/freelancers/${id}`).set(auth(carol))).status, 404);
  assert.equal((await api().get('/api/freelancers/me').set(auth(carol))).body.profile, null);
});

test('admin: list, remove (logged, reports actioned), restore, hide; role checks', async () => {
  const base = '/api/admin/platform/freelancers';
  assert.equal((await api().get(base)).status, 401);
  assert.ok([401, 403].includes((await api().get(base).set(auth(mod))).status), 'normal user token rejected');
  for (const role of ['M', 'A', 'S']) {
    const r = await api().get(base).set('Authorization', `Bearer ${admins[role].token}`);
    assert.equal(r.status, 200, role);
  }
  const list = await api().get(`${base}?q=hackathons`).set('Authorization', `Bearer ${admins.M.token}`);
  const item = list.body.profiles.find((p) => p.id === aliceProfileId);
  assert.ok(item);
  assert.equal(item.person.isAnonymous, true, 'admin view shows the alias only');
  await assertNoLeak(list.body, alice);

  const noReason = await api().post(`${base}/${aliceProfileId}/remove`).set('Authorization', `Bearer ${admins.M.token}`).send({});
  assert.equal(noReason.status, 400);
  const rm = await api().post(`${base}/${aliceProfileId}/remove`).set('Authorization', `Bearer ${admins.M.token}`).send({ reason: 'Spam profile' });
  assert.equal(rm.status, 200);
  const [[log]] = await db().query(`SELECT * FROM moderation_logs WHERE action = 'remove_freelancer_profile' AND target_id = ?`, [aliceProfileId]);
  assert.ok(log && log.reason === 'Spam profile' && log.actor_admin_id === admins.M.id);
  const [[rep]] = await db().query(`SELECT status FROM reports WHERE target_type = 'freelancer' AND target_id = ?`, [aliceProfileId]);
  assert.equal(rep.status, 'actioned');
  assert.equal((await api().get(`/api/freelancers/${aliceProfileId}`).set(auth(bob))).status, 404);
  const mine = await api().get('/api/freelancers/me').set(auth(alice));
  assert.equal(mine.body.profile.status, 'removed');
  assert.equal(mine.body.profile.removedReason, 'Spam profile');

  assert.equal((await api().post(`${base}/${aliceProfileId}/restore`).set('Authorization', `Bearer ${admins.A.token}`)).status, 200);
  assert.equal((await api().get(`/api/freelancers/${aliceProfileId}`).set(auth(bob))).status, 200);
  assert.equal((await api().post(`${base}/${aliceProfileId}/hide`).set('Authorization', `Bearer ${admins.S.token}`)).status, 200);
  assert.equal((await api().get(`/api/freelancers/${aliceProfileId}`).set(auth(bob))).status, 404);
});
