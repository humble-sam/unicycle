/**
 * Round 2 + round 3 integration tests against a disposable MariaDB database (see helpers.js).
 * Covers: signup/onboarding with colleges, eligibility (global + own city + own college), membership state, slug
 * redirect, posts with identity modes (aliases, immutability, text-only), sorting, comments, polls, listing posts,
 * WhatsApp-style community chat, uploads rejected, 1:1 anonymous DMs, freelancing tasks (atomic accept), marketplace
 * scope + filters, follow/profile removal, moderation (audited reveal, ban by content), realtime payloads.
 * The automated identity-leak scan lives in identity-leak.test.js.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, teardown, api, db, signup, auth, communityId, collegeId, setRole, uniquePhone } = require('./helpers');

let alice; let bob; let carol; let mod; let lucky; let manit; let otto;
// alice, bob, carol, mod: IIIT Bhopal. manit: MANIT (Bhopal, no college community). lucky: University of Lucknow.
// otto: "Other" college in Bhopal (round 3).

const ALIAS_RE = /^[A-Z][a-z]+_[A-Z][a-z]+_\d{4}$/;
const GLOBAL = ['coding-community', 'mba-zone', 'skill-zone', 'unicycle-general'];
const ALL_LIVE = [...GLOBAL, 'bhopal-city', 'iiit-bhopal', 'lucknow-city', 'lucknow-university', 'gorakhpur-city', 'gorakhpur-university'].sort();

test.before(async () => {
  await setup();
  [alice, bob, carol, mod] = await Promise.all([signup('Alice Rao'), signup('Bob Singh'), signup('Carol Das'), signup('Mona Mod')]);
  manit = await signup('Manu Tiwari', { college: 'Maulana Azad National Institute of Technology (MANIT)' });
  lucky = await signup('Lucky Verma', { college: 'University of Lucknow' });
  const [[bhopal]] = await db().query(`SELECT id FROM cities WHERE name = 'Bhopal'`);
  otto = await signup('Otto Other', { other: { name: 'Bhopal School of Arts', cityId: bhopal.id } });
  await setRole('coding-community', mod.id, 'moderator');
  await setRole('iiit-bhopal', mod.id, 'moderator');
});

test.after(teardown);

async function chatOf(slug, user) {
  const d = await api().get(`/api/communities/${slug}`).set(auth(user));
  return d.body.chat.channelId;
}

async function unonboardedUser(name = 'Gia Google') {
  const { v4: uuidv4 } = require('uuid');
  const { signToken } = require('../src/modules/core/session');
  const id = uuidv4();
  await db().query('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)', [id, `g${Date.now()}@example.test`, '!google-only']);
  await db().query('INSERT INTO profiles (id, user_id, full_name) VALUES (?, ?, ?)', [uuidv4(), id, name]);
  return { id, token: signToken(id, 0) };
}

const mySlugs = async (u) => (await api().get('/api/communities?mine=1').set(auth(u))).body.communities.map((c) => c.slug).sort();

// ---- Signup, onboarding, auto-join, open joining ----------------------------------------------------------

test('signup requires a valid mobile number, a college and consent; auto-joins General + own college only', async () => {
  const base = { email: `x${Date.now()}@example.test`, password: 'password123', fullName: 'No College', consent: 'true' };
  const cid = await collegeId();
  assert.equal((await api().post('/api/auth/signup').send({ ...base, phone: uniquePhone() })).status, 400, 'college required');
  assert.equal((await api().post('/api/auth/signup').send({ ...base, collegeId: cid })).status, 400, 'phone required');
  for (const bad of ['12345', '5123456789', '+1 4155550123', '98765abcde', '+91 98765 4321']) {
    const r = await api().post('/api/auth/signup').send({ ...base, collegeId: cid, phone: bad });
    assert.equal(r.status, 400, `phone ${bad} must be rejected`);
    assert.equal(r.body.field, 'phone');
  }
  const p = uniquePhone();
  const ok = await api().post('/api/auth/signup').send({ ...base, email: `y${Date.now()}@example.test`, collegeId: cid, phone: `+91 ${p.slice(0, 5)} ${p.slice(5)}` });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.ok(!JSON.stringify(ok.body).includes(p), 'the full phone number is never returned');
  assert.match(ok.body.user.phoneMasked, /^\+91 \d{2}••• ••\d{3}$/);
  const [[stored]] = await db().query('SELECT phone FROM users WHERE id = ?', [ok.body.user.id]);
  assert.equal(stored.phone, `+91${p}`, 'stored as E.164');
  const dup = await api().post('/api/auth/signup').send({ ...base, email: `z${Date.now()}@example.test`, collegeId: cid, phone: `0${p}` });
  assert.equal(dup.status, 400, 'phone numbers are unique for new signups');
  assert.equal(dup.body.field, 'phone');

  const me = await api().get('/api/auth/me').set(auth(alice));
  assert.equal(me.body.onboarded, true);
  assert.equal(me.body.profile.college, 'IIIT Bhopal');
  assert.equal(me.body.profile.city, 'Bhopal');
  assert.deepEqual(await mySlugs(alice), ['iiit-bhopal', 'unicycle-general'], 'own college community + General; never the city');
  assert.deepEqual(await mySlugs(manit), ['unicycle-general'], 'college without a community → General only');
  assert.deepEqual(await mySlugs(lucky), ['lucknow-university', 'unicycle-general']);
});

test('"Other" college: free-text name + city, General only, queued for admin review, city-scoped marketplace', async () => {
  const me = await api().get('/api/auth/me').set(auth(otto));
  assert.equal(me.body.onboarded, true);
  assert.equal(me.body.profile.college, 'Bhopal School of Arts');
  assert.equal(me.body.profile.college_is_other, true);
  assert.deepEqual(await mySlugs(otto), ['unicycle-general']);
  const [[s]] = await db().query(`SELECT name, status FROM college_suggestions WHERE user_id = ?`, [otto.id]);
  assert.deepEqual({ ...s }, { name: 'Bhopal School of Arts', status: 'pending' });
  // Markup is stripped and names are required
  const bad = await api().post('/api/auth/signup').send({
    email: `o${Date.now()}@example.test`, password: 'password123', fullName: 'X Y', consent: 'true', phone: uniquePhone(),
    collegeId: 'other', collegeOtherName: '<b></b>', cityId: 'other', cityOtherName: 'Indore',
  });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.field, 'collegeOtherName');
  const far = await signup('Far Away', { other: { name: 'Indore Arts College', cityId: 'other', cityText: 'Indore' } });
  const m = await api().get('/api/products').set(auth(far));
  assert.equal(m.body.marketplaceUnavailable, true, '"Other city" users get the not-yet-available state');
  assert.equal((await api().post('/api/products').set(auth(far)).send({ title: 'Lamp', price: 100, category: 'furniture', condition: 'good' })).status, 403);
  const colleges = await api().get('/api/colleges');
  assert.equal(colleges.body.allowOther, true);
  assert.ok(colleges.body.otherCities.some((c) => c.name === 'Bhopal'));
});

test('the colleges list is grouped by city and public', async () => {
  const r = await api().get('/api/colleges');
  assert.equal(r.status, 200);
  const bhopal = r.body.cities.find((c) => c.name === 'Bhopal');
  assert.ok(bhopal.colleges.some((c) => c.name === 'IIIT Bhopal'));
});

test('users without a phone or college get 403 ONBOARDING_REQUIRED until they complete their profile', async () => {
  const g = await unonboardedUser();
  const blocked = await api().get('/api/posts?feed=home').set(auth(g));
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.code, 'ONBOARDING_REQUIRED');
  assert.equal((await api().get('/api/products').set(auth(g))).body.code, 'ONBOARDING_REQUIRED');
  const me = await api().get('/api/auth/me').set(auth(g));
  assert.equal(me.status, 200);
  assert.equal(me.body.onboarded, false);
  const noPhone = await api().post('/api/auth/onboarding').set(auth(g)).send({ fullName: 'Gia Google', collegeId: await collegeId('IIIT Lucknow'), consent: 'true' });
  assert.equal(noPhone.status, 400);
  assert.equal(noPhone.body.field, 'phone');
  const done = await api().post('/api/auth/onboarding').set(auth(g)).send({ fullName: 'Gia Google', phone: uniquePhone(), collegeId: await collegeId('IIIT Lucknow'), consent: 'true' });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal((await api().get('/api/posts?feed=home').set(auth(g))).status, 200);

  // Existing user without a phone number: blocked on next request; the "Complete your profile" step needs only the phone.
  const old = await signup('Old Timer');
  await db().query('UPDATE users SET phone = NULL WHERE id = ?', [old.id]);
  assert.equal((await api().get('/api/posts?feed=home').set(auth(old))).body.code, 'ONBOARDING_REQUIRED');
  const meOld = await api().get('/api/auth/me').set(auth(old));
  assert.deepEqual(meOld.body.missing, ['phone']);
  const before = await mySlugs(old).catch(() => null);
  assert.equal(before, null, 'still blocked');
  const fix = await api().post('/api/auth/onboarding').set(auth(old)).send({ fullName: 'Old Timer', phone: uniquePhone(), consent: 'true' });
  assert.equal(fix.status, 200, JSON.stringify(fix.body));
  assert.equal(fix.body.user.profile.college, 'IIIT Bhopal', 'college kept');
  assert.equal((await api().get('/api/posts?feed=home').set(auth(old))).status, 200);
});

test('open joining: every live community is visible and joinable by anyone, with no verification', async () => {
  const dir = async (u) => (await api().get('/api/communities').set(u ? auth(u) : {})).body.communities.map((c) => c.slug).sort();
  for (const u of [alice, manit, lucky, otto, null]) assert.deepEqual(await dir(u), ALL_LIVE);
  assert.ok(!(await dir(alice)).includes('freelancing'), 'freelancing community is archived');
  assert.ok(!(await dir(alice)).includes('buy-sell'), 'no Buy & Sell community');

  for (const path of ['/api/communities/lucknow-city', '/api/posts?community=lucknow-city', '/api/communities/gorakhpur-university']) {
    assert.equal((await api().get(path).set(auth(alice))).status, 200, `${path} must be readable`);
  }
  const join = await api().post('/api/communities/lucknow-university/join').set(auth(alice));
  assert.equal(join.status, 200, JSON.stringify(join.body));
  assert.deepEqual(join.body.membership, { status: 'member', role: 'member' }, 'one tap, no pending state');
  const chat = await api().get('/api/communities/lucknow-university').set(auth(alice));
  assert.ok(chat.body.chat.channelId, 'members of other colleges get the group chat');
  assert.equal((await api().get('/api/communities/bhopal-city')).status, 200, 'guests can see every public community');
  await api().post('/api/communities/lucknow-university/leave').set(auth(alice));
});

test('content of other colleges\' and cities\' communities is readable through feeds, search and direct links', async () => {
  const p = await api().post('/api/posts').set(auth(lucky)).send({ community: 'lucknow-city', type: 'text', title: 'Lucknow zebracorn post', mode: 'real' });
  assert.equal(p.status, 201, JSON.stringify(p.body));
  assert.equal((await api().get(`/api/posts/${p.body.post.id}`).set(auth(alice))).status, 200);
  const s = await api().get('/api/search?q=zebracorn').set(auth(alice));
  assert.equal(s.body.posts.length, 1);
});

test('Community Chat is now Coding Community; old slugs redirect; Buy & Sell is gone', async () => {
  for (const old of ['campus-lounge', 'community-chat']) {
    const r = await api().get(`/api/communities/${old}`).set(auth(alice));
    assert.equal(r.status, 200, old);
    assert.equal(r.body.community.slug, 'coding-community');
    assert.equal(r.body.community.name, 'Coding Community');
    assert.equal(r.body.redirectedFrom, old);
  }
  assert.equal((await api().get('/api/communities/buy-sell').set(auth(alice))).status, 404);
  assert.equal((await api().post('/api/communities/buy-sell/join').set(auth(alice))).status, 404);
});

test('membership state is returned everywhere and survives refresh; General cannot be left', async () => {
  const join = await api().post('/api/communities/mba-zone/join').set(auth(bob));
  assert.deepEqual(join.body.membership, { status: 'member', role: 'member' });
  const again = await api().get('/api/communities/mba-zone').set(auth(bob));
  assert.equal(again.body.community.membership.status, 'member');
  const list = await api().get('/api/communities').set(auth(bob));
  assert.equal(list.body.communities.find((c) => c.slug === 'mba-zone').membership.status, 'member');
  const leave = await api().post('/api/communities/mba-zone/leave').set(auth(bob));
  assert.equal(leave.body.membership.status, 'none');
  assert.equal((await api().post('/api/communities/unicycle-general/leave').set(auth(bob))).status, 400);
});

test('members are counts only — no member lists anywhere', async () => {
  const r = await api().get('/api/communities/iiit-bhopal/members').set(auth(alice));
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body).sort(), ['memberCount', 'onlineCount']);
});

// ---- Posts + identity -----------------------------------------------------------------------------------

let anonPostId; let realPostId; let aliceAlias;

test('posts default to anonymous with the user\'s alias; real-name mode shows the display name only', async () => {
  const a = await api().post('/api/posts').set(auth(alice)).send({ community: 'iiit-bhopal', type: 'text', title: 'Anonymous question here', body: 'hello' });
  assert.equal(a.status, 201, JSON.stringify(a.body));
  anonPostId = a.body.post.id;
  aliceAlias = a.body.post.author.name;
  assert.match(aliceAlias, ALIAS_RE);
  assert.equal(a.body.post.author.isAnonymous, true);
  assert.equal(a.body.post.author.isMine, true);
  assert.ok(!JSON.stringify(a.body).includes(alice.id), 'no user id in the payload');

  const r = await api().post('/api/posts').set(auth(alice)).send({ community: 'iiit-bhopal', type: 'text', title: 'Named post here', mode: 'real' });
  realPostId = r.body.post.id;
  assert.equal(r.body.post.author.name, 'Alice Rao');
  assert.notEqual(r.body.post.author.handle, a.body.post.author.handle, 'anonymous and named handles are unlinkable');

  const asBob = await api().get(`/api/posts/${anonPostId}`).set(auth(bob));
  assert.equal(asBob.body.post.author.name, aliceAlias);
  assert.equal(asBob.body.post.author.isMine, false);
  for (const leak of [alice.id, alice.username, alice.email, 'Alice Rao']) assert.ok(!JSON.stringify(asBob.body).includes(leak), `leaked ${leak}`);
});

test('one permanent alias: the same in every community and DM, and it cannot be changed', async () => {
  const again = await api().post('/api/posts').set(auth(alice)).send({ community: 'iiit-bhopal', type: 'text', title: 'Second anonymous post' });
  assert.equal(again.body.post.author.name, aliceAlias);
  const other = await api().post('/api/posts').set(auth(alice)).send({ community: 'coding-community', type: 'text', title: 'Coding anonymous post' });
  assert.equal(other.body.post.author.name, aliceAlias, 'same alias in another community');
  const rot = await api().post('/api/communities/iiit-bhopal/identity/rotate').set(auth(alice));
  assert.equal(rot.status, 410, 'there is no way to change the alias');
  const id = await api().get('/api/communities/iiit-bhopal/identity').set(auth(alice));
  assert.equal(id.body.alias, aliceAlias);
  const me = await api().get('/api/auth/me').set(auth(alice));
  assert.equal(me.body.anonAlias, aliceAlias, 'the owner sees their alias in the session');
  const [[{ n }]] = await db().query('SELECT COUNT(*) AS n FROM users WHERE anon_alias = ?', [aliceAlias]);
  assert.equal(Number(n), 1, 'aliases are unique across users');
});

test('the identity mode of a published post is immutable and client-supplied names are ignored', async () => {
  const e = await api().patch(`/api/posts/${anonPostId}`).set(auth(alice)).send({ body: 'edited', mode: 'real', anonymous: false, authorName: 'Someone Else' });
  assert.equal(e.status, 200);
  assert.equal(e.body.post.author.isAnonymous, true);
  assert.equal(e.body.post.author.name, aliceAlias);
  const forged = await api().post('/api/posts').set(auth(bob)).send({ community: 'iiit-bhopal', type: 'text', title: 'Forged name attempt', mode: 'real', authorName: 'Fake Person', alias: 'Calm_Otter_1111' });
  assert.equal(forged.body.post.author.name, 'Bob Singh');
});

test('communities are text, links and polls only: images, video and files are rejected', async () => {
  for (const type of ['image', 'video', 'file']) {
    assert.equal((await api().post('/api/posts').set(auth(bob)).send({ community: 'iiit-bhopal', type, title: 'Media attempt here' })).status, 400);
  }
  const withMedia = await api().post('/api/posts').set(auth(bob)).send({ community: 'iiit-bhopal', type: 'text', title: 'Sneaky media ids', mediaIds: ['00000000-0000-4000-8000-000000000000'] });
  assert.equal(withMedia.status, 400);
  assert.equal((await api().post('/api/media').set(auth(bob)).attach('file', Buffer.from('GIF89a'), 'x.gif')).status, 410);
});

test('sorting offers New and Trending only', async () => {
  assert.equal((await api().get('/api/posts?community=iiit-bhopal&sort=new').set(auth(bob))).status, 200);
  assert.equal((await api().get('/api/posts?community=iiit-bhopal&sort=trending').set(auth(bob))).status, 200);
  for (const s of ['top', 'controversial']) assert.equal((await api().get(`/api/posts?community=iiit-bhopal&sort=${s}`).set(auth(bob))).status, 400);
  const home = await api().get('/api/posts?feed=home&sort=new').set(auth(bob));
  assert.ok(home.body.posts.every((p) => ['iiit-bhopal', 'bhopal-city', 'unicycle-general'].includes(p.community.slug)), 'home = joined communities only');
});

test('votes: one per user, no self-voting; anonymous content earns no karma', async () => {
  assert.equal((await api().post(`/api/posts/${anonPostId}/vote`).set(auth(alice)).send({ value: 1 })).status, 400);
  const v = await api().post(`/api/posts/${anonPostId}/vote`).set(auth(bob)).send({ value: 1 });
  assert.equal(v.body.score, 1);
  assert.equal((await api().post(`/api/posts/${anonPostId}/vote`).set(auth(bob)).send({ value: 1 })).body.score, 1);
  const [[p]] = await db().query('SELECT post_karma FROM profiles WHERE user_id = ?', [alice.id]);
  assert.equal(p.post_karma, 0);
});

test('comments carry their own identity mode', async () => {
  const c = await api().post(`/api/posts/${realPostId}/comments`).set(auth(bob)).send({ body: 'anon comment' });
  assert.equal(c.status, 201);
  assert.match(c.body.comment.author.name, ALIAS_RE);
  const r = await api().post(`/api/posts/${realPostId}/comments`).set(auth(bob)).send({ body: 'named reply', mode: 'real', parentId: c.body.comment.id });
  assert.equal(r.body.comment.author.name, 'Bob Singh');
  const list = await api().get(`/api/posts/${realPostId}/comments`).set(auth(carol));
  assert.equal(list.body.comments.length, 2);
  assert.ok(!JSON.stringify(list.body).includes(bob.id));
  const n = await api().get('/api/notifications').set(auth(alice));
  const reply = n.body.notifications.find((x) => x.type === 'reply');
  assert.ok(reply, 'post author is notified');
  assert.ok(!('actor_username' in reply) && !('actor_name' in reply), 'notifications carry no actor identity');
});

test('polls: two or more options, one vote per user, changeable', async () => {
  const p = await api().post('/api/posts').set(auth(carol)).send({ community: 'iiit-bhopal', type: 'poll', title: 'Best canteen?', pollOptions: ['North', 'South'] });
  assert.equal(p.status, 201);
  const [o1, o2] = p.body.post.poll.options;
  await api().post(`/api/posts/${p.body.post.id}/poll`).set(auth(bob)).send({ optionId: o1.id });
  const ch = await api().post(`/api/posts/${p.body.post.id}/poll`).set(auth(bob)).send({ optionId: o2.id });
  assert.equal(ch.body.poll.totalVotes, 1);
  assert.equal(ch.body.poll.myOptionId, o2.id);
});

test('listing posts require real-name mode and respect marketplace scope', async () => {
  const prod = await api().post('/api/products').set(auth(alice)).send({ title: 'Desk lamp', description: 'works', price: 300, category: 'furniture', condition: 'good', images: [] });
  assert.equal(prod.status, 201, JSON.stringify(prod.body));
  const anon = await api().post('/api/posts').set(auth(alice)).send({ community: 'iiit-bhopal', type: 'listing', title: 'Selling a lamp', productId: prod.body.id });
  assert.equal(anon.status, 400);
  assert.equal(anon.body.code, 'listing_requires_real_name');
  const ok = await api().post('/api/posts').set(auth(alice)).send({ community: 'iiit-bhopal', type: 'listing', title: 'Selling a lamp', productId: prod.body.id, mode: 'real' });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(ok.body.post.listing.title, 'Desk lamp');
  const asLucky = await api().get(`/api/posts/${ok.body.post.id}`).set(auth(lucky));
  assert.deepEqual(asLucky.body.post.listing, { unavailable: true }, 'out-of-scope viewers see nothing about the listing');
});

// ---- Community chat ------------------------------------------------------------------------------------

test('community chat: one text-only chat; per-message identity; reactions as counts; removed features are gone', async () => {
  const chId = await chatOf('iiit-bhopal', alice);
  const info = await api().get(`/api/channels/${chId}`).set(auth(alice));
  assert.equal(info.body.channel.name, 'Group chat');
  assert.match(info.body.me.alias, ALIAS_RE);

  const m = await api().post(`/api/channels/${chId}/messages`).set(auth(alice)).send({ body: 'hi anon' });
  assert.equal(m.status, 201);
  assert.equal(m.body.message.author.isAnonymous, true);
  assert.equal(m.body.message.author.handle, info.body.me.handles.anonymous);
  const named = await api().post(`/api/channels/${chId}/messages`).set(auth(alice)).send({ body: 'hi named', mode: 'real', replyToId: m.body.message.id });
  assert.equal(named.body.message.author.name, 'Alice Rao');
  assert.equal(named.body.message.replyTo.id, m.body.message.id);

  for (const extra of [{ attachments: ['00000000-0000-4000-8000-000000000000'] }, { gifUrl: 'https://media.tenor.com/x.gif' }, { threadRootId: m.body.message.id }]) {
    const r = await api().post(`/api/channels/${chId}/messages`).set(auth(alice)).send({ body: 'x', ...extra });
    assert.equal(r.status, 400, JSON.stringify(extra));
  }
  assert.equal((await api().post(`/api/messages/${m.body.message.id}/pin`).set(auth(mod))).status, 404);
  assert.equal((await api().post(`/api/messages/${m.body.message.id}/forward`).set(auth(bob)).send({ channelId: chId })).status, 404);
  assert.equal((await api().get('/api/gifs/search?q=cat').set(auth(bob))).status, 404);

  const react = await api().post(`/api/messages/${m.body.message.id}/reactions`).set(auth(bob)).send({ emoji: '👍' });
  assert.equal(react.body.count, 1);
  const list = await api().get(`/api/channels/${chId}/messages`).set(auth(carol));
  const got = list.body.messages.find((x) => x.id === m.body.message.id);
  assert.deepEqual(got.reactions, [{ emoji: '👍', count: 1, me: false }]);
  assert.ok(!JSON.stringify(list.body).includes(alice.id) && !JSON.stringify(list.body).includes(bob.id));
});

test('realtime: chat events and typing carry no user ids or names', async () => {
  const chId = await chatOf('iiit-bhopal', bob);
  const first = await api().get(`/api/realtime/poll?topics=channel:${chId}`).set(auth(bob)).timeout(30000);
  const pending = api().get(`/api/realtime/poll?topics=channel:${chId}&cursor=${first.body.cursor}`).set(auth(bob)).timeout(30000);
  await new Promise((r) => setTimeout(r, 300));
  await api().post('/api/realtime/typing').set(auth(carol)).send({ topic: `channel:${chId}` });
  await api().post(`/api/channels/${chId}/messages`).set(auth(carol)).send({ body: 'realtime ping' });
  const res = await pending;
  const all = JSON.stringify(res.body.events);
  assert.ok(res.body.events.some((e) => e.event === 'message' || e.event === 'typing'));
  for (const leak of [carol.id, carol.username, carol.email]) assert.ok(!all.includes(leak), `realtime leaked ${leak}`);
  const typing = res.body.events.find((e) => e.event === 'typing');
  if (typing) assert.deepEqual(Object.keys(typing.payload), ['token']);
});

// ---- Direct messages --------------------------------------------------------------------------------------

let convId;

test('DMs start from a context (never a user id); first contact lands in Requests', async () => {
  assert.equal((await api().post('/api/conversations').set(auth(bob)).send({ userIds: [alice.id] })).status, 404, 'group/direct creation endpoint is gone');
  const viaId = await api().post('/api/conversations/start').set(auth(bob)).send({ userId: alice.id, context: { type: 'post', id: anonPostId }, body: 'hi' });
  assert.equal(viaId.status, 400);
  const self = await api().post('/api/conversations/start').set(auth(alice)).send({ context: { type: 'post', id: anonPostId }, body: 'me' });
  assert.equal(self.status, 400);

  const s = await api().post('/api/conversations/start').set(auth(bob)).send({ context: { type: 'post', id: anonPostId }, mode: 'anonymous', body: 'About your question' });
  assert.equal(s.status, 201, JSON.stringify(s.body));
  convId = s.body.id;
  assert.equal(s.body.message.context.type, 'post');

  const inbox = await api().get('/api/conversations').set(auth(alice));
  assert.ok(!inbox.body.conversations.some((c) => c.id === convId));
  const req = await api().get('/api/conversations?box=requests').set(auth(alice));
  const item = req.body.conversations.find((c) => c.id === convId);
  assert.ok(item.isRequest);
  assert.match(item.other.name, ALIAS_RE, 'Bob appears by his conversation alias');
  assert.ok(!JSON.stringify(req.body).includes('Bob Singh') && !JSON.stringify(req.body).includes(bob.id));

  const blockedSend = await api().post(`/api/conversations/${convId}/messages`).set(auth(alice)).send({ body: 'reply before accepting' });
  assert.equal(blockedSend.body.code, 'request_pending');
});

test('each side picks its own identity; banners show my mode; the other side appears as they chose', async () => {
  const acc = await api().post(`/api/conversations/${convId}/accept`).set(auth(alice)).send({ mode: 'real' });
  assert.equal(acc.status, 200);
  const mine = await api().get(`/api/conversations/${convId}`).set(auth(alice));
  assert.equal(mine.body.conversation.me.mode, 'real');
  assert.equal(mine.body.conversation.me.name, 'Alice Rao');
  assert.equal(mine.body.conversation.other.isAnonymous, true);
  const theirs = await api().get(`/api/conversations/${convId}`).set(auth(bob));
  assert.equal(theirs.body.conversation.me.mode, 'anonymous');
  assert.equal(theirs.body.conversation.other.name, 'Alice Rao');
  assert.equal((await api().post(`/api/conversations/${convId}/messages`).set(auth(alice)).send({ body: 'hey' })).status, 201);
  assert.equal((await api().post(`/api/conversations/${convId}/messages`).set(auth(alice)).send({ body: 'x', attachments: ['00000000-0000-4000-8000-000000000000'] })).status, 400, 'text only');
});

test('one conversation per pair: a second context joins the same conversation and identity stays fixed', async () => {
  const s = await api().post('/api/conversations/start').set(auth(bob)).send({ context: { type: 'post', id: realPostId }, mode: 'real', body: 'Also this post' });
  assert.equal(s.status, 200);
  assert.equal(s.body.id, convId);
  assert.equal(s.body.message.author.isAnonymous, true, 'mode chosen at the start cannot be switched silently');
});

test('reveal is one-way, confirmed, and real → anonymous is impossible', async () => {
  assert.equal((await api().post(`/api/conversations/${convId}/reveal`).set(auth(alice)).send({ confirm: 'true' })).status, 400, 'already named');
  assert.equal((await api().post(`/api/conversations/${convId}/reveal`).set(auth(bob)).send({})).status, 400, 'needs confirmation');
  assert.equal((await api().post(`/api/conversations/${convId}/reveal`).set(auth(bob)).send({ confirm: 'true' })).status, 200);
  const seen = await api().get(`/api/conversations/${convId}`).set(auth(alice));
  assert.equal(seen.body.conversation.other.name, 'Bob Singh');
  assert.equal(seen.body.conversation.other.isAnonymous, false);
});

test('blocking from a conversation stops messages without exposing the account', async () => {
  const b = await api().post(`/api/conversations/${convId}/block`).set(auth(alice));
  assert.equal(b.status, 200);
  assert.equal((await api().post(`/api/conversations/${convId}/messages`).set(auth(bob)).send({ body: 'still there?' })).status, 403);
  const blocks = await api().get('/api/me/blocks').set(auth(alice));
  assert.equal(blocks.body.blocks[0].label, 'Bob Singh');
  assert.ok(!JSON.stringify(blocks.body).includes(bob.id));
  await api().delete(`/api/me/blocks/${blocks.body.blocks[0].token}`).set(auth(alice));
  assert.equal((await api().post(`/api/conversations/${convId}/messages`).set(auth(bob)).send({ body: 'back' })).status, 201);
});

test('new conversations are rate limited per day', async () => {
  // Bob already started one conversation today (the DM tests above), so a limit of 2 allows exactly one more.
  await db().query(`UPDATE system_settings SET setting_value = '2' WHERE setting_key = 'dm_new_conversations_per_day'`);
  require('../src/middleware/settings').clearCache();
  const p1 = await api().post('/api/posts').set(auth(carol)).send({ community: 'iiit-bhopal', type: 'text', title: 'Carol post one' });
  const p2 = await api().post('/api/posts').set(auth(mod)).send({ community: 'iiit-bhopal', type: 'text', title: 'Mod post one' });
  const a = await api().post('/api/conversations/start').set(auth(manit)).send({ context: { type: 'post', id: p1.body.post.id }, body: 'x' });
  assert.equal(a.status, 201, 'round 3: content of any community is readable, so its author can be messaged');
  const self = await api().post('/api/conversations/start').set(auth(carol)).send({ context: { type: 'post', id: p1.body.post.id }, body: 'x' });
  assert.equal(self.status, 400, 'no self-DM');
  const ok = await api().post('/api/conversations/start').set(auth(bob)).send({ context: { type: 'post', id: p1.body.post.id }, body: 'first new' });
  assert.equal(ok.status, 201);
  const limited = await api().post('/api/conversations/start').set(auth(bob)).send({ context: { type: 'post', id: p2.body.post.id }, body: 'second new' });
  assert.equal(limited.status, 429);
  await db().query(`UPDATE system_settings SET setting_value = '20' WHERE setting_key = 'dm_new_conversations_per_day'`);
  require('../src/middleware/settings').clearCache();
});

// ---- Freelancing tasks ---------------------------------------------------------------------------------------

let taskId;

test('tasks: city scope with a college tag, "my college" filter, other cities get 404', async () => {
  const meta = await api().get('/api/tasks/meta').set(auth(alice));
  assert.ok(meta.body.categories.some((c) => c.slug === 'video-editing'));
  assert.equal(meta.body.paymentsHandled, false);
  const t = await api().post('/api/tasks').set(auth(alice)).send({ title: 'Edit my reel', description: 'Need a 30s reel edited', categorySlug: 'video-editing', budget: 200, urgent: true });
  assert.equal(t.status, 201, JSON.stringify(t.body));
  taskId = t.body.task.id;
  assert.equal(t.body.task.poster.isAnonymous, true);
  assert.equal(t.body.task.college.name, 'IIIT Bhopal');

  const find = await api().get('/api/tasks?view=find').set(auth(manit));
  assert.ok(find.body.tasks.some((x) => x.id === taskId), 'same city, other college');
  const mine = await api().get('/api/tasks?view=find&myCollege=1').set(auth(manit));
  assert.ok(!mine.body.tasks.some((x) => x.id === taskId));
  assert.equal((await api().get(`/api/tasks/${taskId}`).set(auth(lucky))).status, 404);
  assert.ok(!(await api().get('/api/tasks?view=find').set(auth(lucky))).body.tasks.some((x) => x.id === taskId));
  const budget = await api().get('/api/tasks?view=find&minBudget=500').set(auth(manit));
  assert.ok(!budget.body.tasks.some((x) => x.id === taskId));
  assert.ok(!JSON.stringify(find.body).includes(alice.id));
});

test('tasks: accept is atomic — exactly one of two simultaneous accepts wins', async () => {
  assert.equal((await api().post(`/api/tasks/${taskId}/accept`).set(auth(alice))).status, 400, 'poster cannot accept');
  const [r1, r2] = await Promise.all([
    api().post(`/api/tasks/${taskId}/accept`).set(auth(bob)).send({ mode: 'real' }),
    api().post(`/api/tasks/${taskId}/accept`).set(auth(manit)).send({}),
  ]);
  assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);
  const [[row]] = await db().query('SELECT status, acceptor_id FROM tasks WHERE id = ?', [taskId]);
  assert.equal(row.status, 'accepted');
  assert.ok([bob.id, manit.id].includes(row.acceptor_id));
});

test('tasks: lifecycle transitions are validated on the server', async () => {
  const [[row]] = await db().query('SELECT acceptor_id FROM tasks WHERE id = ?', [taskId]);
  const acceptor = row.acceptor_id === bob.id ? bob : manit;
  const outsider = acceptor === bob ? manit : bob;
  assert.equal((await api().post(`/api/tasks/${taskId}/complete`).set(auth(acceptor))).status, 403);
  assert.equal((await api().post(`/api/tasks/${taskId}/withdraw`).set(auth(outsider))).status, 403);
  assert.equal((await api().post(`/api/tasks/${taskId}/withdraw`).set(auth(acceptor))).body.task.status, 'open');
  assert.equal((await api().post(`/api/tasks/${taskId}/complete`).set(auth(alice))).status, 409, 'cannot complete an open task');
  await api().post(`/api/tasks/${taskId}/accept`).set(auth(acceptor));
  assert.equal((await api().post(`/api/tasks/${taskId}/release`).set(auth(alice))).body.task.status, 'open');
  await api().post(`/api/tasks/${taskId}/accept`).set(auth(acceptor));
  const done = await api().post(`/api/tasks/${taskId}/complete`).set(auth(alice));
  assert.equal(done.body.task.status, 'completed');
  assert.equal((await api().post(`/api/tasks/${taskId}/cancel`).set(auth(alice))).status, 409);
  const my = await api().get('/api/tasks?view=mine').set(auth(acceptor));
  assert.ok(my.body.tasks.some((t) => t.id === taskId && t.viewer.isAcceptor));
});

test('tasks: asking the poster a question uses an anonymous-capable DM', async () => {
  const t = await api().post('/api/tasks').set(auth(carol)).send({ title: 'Design a poster', description: 'A3 poster for fest', categorySlug: 'design', budget: 500, mode: 'real' });
  const q = await api().post('/api/conversations/start').set(auth(manit)).send({ context: { type: 'task', id: t.body.task.id }, mode: 'anonymous', body: 'What size exactly?' });
  // manit and carol already share a conversation (one per pair), so this joins it with a task chip.
  assert.ok([200, 201].includes(q.status), JSON.stringify(q.body));
  assert.equal(q.body.message.context.type, 'task');
});

// ---- Marketplace scope + filters -----------------------------------------------------------------------------------

test('marketplace: college listings stay in the college; city listings reach the city; other cities never', async () => {
  const mk = (u, body) => api().post('/api/products').set(auth(u)).send({ description: 'd', category: 'electronics', condition: 'good', images: [], ...body });
  const col = await mk(bob, { title: 'College only calculator', price: 400 });
  const city = await mk(bob, { title: 'City wide monitor', price: 3000, visibility: 'city', condition: 'like-new' });
  assert.equal(col.body.visibility, 'college');
  assert.equal(city.body.visibility, 'city');
  assert.ok(!('user_id' in col.body) && !('seller_email' in col.body) && !('seller_phone' in col.body));

  const ids = async (u, q = '') => (await api().get(`/api/products?limit=60${q}`).set(auth(u))).body.products.map((p) => p.id);
  assert.ok((await ids(carol)).includes(col.body.id));
  assert.ok(!(await ids(manit)).includes(col.body.id));
  assert.ok((await ids(manit)).includes(city.body.id));
  assert.ok(!(await ids(lucky)).includes(city.body.id));
  assert.equal((await api().get(`/api/products/${col.body.id}`).set(auth(manit))).status, 404);
  assert.equal((await api().get(`/api/products/${city.body.id}`).set(auth(lucky))).status, 404);
  assert.deepEqual((await api().get('/api/products')).body.products, [], 'guests see no listings');
  assert.equal((await api().post(`/api/wishlist/${city.body.id}`).set(auth(lucky))).status, 404);

  // Filters apply inside scope
  assert.deepEqual(await ids(carol, '&minPrice=1000'), [city.body.id]);
  assert.ok(!(await ids(carol, '&maxPrice=500')).includes(city.body.id));
  assert.deepEqual(await ids(carol, '&condition=like-new&category=electronics'), [city.body.id]);
  assert.deepEqual(await ids(carol, '&search=calculator'), [col.body.id]);
  assert.deepEqual(await ids(carol, '&scope=city'), [], 'carol shares bob\'s college, so "city" (other colleges) is empty');
  assert.deepEqual(await ids(manit, '&scope=city&search=monitor'), [city.body.id]);
  const sorted = (await api().get('/api/products?sort=price-high').set(auth(carol))).body.products.map((p) => p.price);
  assert.deepEqual(sorted, [...sorted].sort((a, b) => b - a));
  const mine = await ids(bob, '&mine=1');
  assert.ok(mine.includes(col.body.id) && mine.includes(city.body.id));
});

// ---- Removed social features --------------------------------------------------------------------------------------

test('public profiles, user search, following and leaderboards are gone (404)', async () => {
  for (const path of [`/api/users/${alice.username}`, '/api/users/search?q=ali', `/api/users/${alice.username}/followers`, '/api/leaderboard', '/api/explore']) {
    assert.equal((await api().get(path).set(auth(bob))).status, 404, path);
  }
  assert.equal((await api().post(`/api/users/${alice.username}/follow`).set(auth(bob))).status, 404);
  assert.equal((await api().get(`/api/profiles/${alice.id}`).set(auth(bob))).status, 404, 'legacy profile endpoint no longer exposes other users');
  assert.equal((await api().get('/api/search?q=alice&type=users').set(auth(bob))).status, 400);
});

test('my activity: own posts and comments include anonymous items with a mode label', async () => {
  const posts = await api().get('/api/me/posts').set(auth(alice));
  assert.ok(posts.body.posts.some((p) => p.id === anonPostId && p.mode === 'anonymous'));
  assert.ok(posts.body.posts.some((p) => p.id === realPostId && p.mode === 'real'));
  const comments = await api().get('/api/me/comments').set(auth(bob));
  assert.ok(comments.body.comments.some((c) => c.mode === 'anonymous') && comments.body.comments.some((c) => c.mode === 'real'));
  const settings = await api().patch('/api/me/settings').set(auth(carol)).send({ defaultIdentityMode: 'real' });
  assert.equal(settings.status, 200);
  const p = await api().post('/api/posts').set(auth(carol)).send({ community: 'iiit-bhopal', type: 'text', title: 'Default real now' });
  assert.equal(p.body.post.author.name, 'Carol Das');
});

test('college change has a cooldown', async () => {
  const r = await api().put('/api/account/college').set(auth(carol)).send({ collegeId: await collegeId('IISER Bhopal') });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const again = await api().put('/api/account/college').set(auth(carol)).send({ collegeId: await collegeId('IIIT Bhopal') });
  assert.equal(again.status, 429);
  assert.equal(again.body.code, 'college_cooldown');
  // Round 3: a college change auto-joins the new college community (none for IISER) and never removes memberships.
  const mine = (await api().get('/api/communities?mine=1').set(auth(carol))).body.communities.map((c) => c.slug);
  assert.ok(mine.includes('iiit-bhopal') && mine.includes('unicycle-general'), 'existing memberships are kept');
});

// ---- Moderation -----------------------------------------------------------------------------------------------------

test('moderators see aliases; "Reveal author" needs a reason and is logged; bans apply by content', async () => {
  const rep = await api().post('/api/reports/community').set(auth(bob)).send({ targetType: 'post', targetId: anonPostId, reason: 'spam' });
  assert.equal(rep.status, 201);
  const q = await api().get('/api/mod/iiit-bhopal/queue').set(auth(mod));
  const item = q.body.reports.find((r) => r.targetId === anonPostId);
  assert.equal(item.preview.author.name, aliceAlias);
  assert.ok(!JSON.stringify(q.body).includes('Alice Rao') && !JSON.stringify(q.body).includes(alice.id));

  assert.equal((await api().post('/api/mod/iiit-bhopal/reveal').set(auth(mod)).send({ targetType: 'post', targetId: anonPostId })).status, 400);
  assert.equal((await api().post('/api/mod/iiit-bhopal/reveal').set(auth(bob)).send({ targetType: 'post', targetId: anonPostId, reason: 'checking a spam report' })).status, 403);
  const rv = await api().post('/api/mod/iiit-bhopal/reveal').set(auth(mod)).send({ targetType: 'post', targetId: anonPostId, reason: 'repeated spam reports on this post' });
  assert.equal(rv.status, 200);
  assert.equal(rv.body.revealed.name, 'Alice Rao');
  const [[log]] = await db().query(`SELECT * FROM moderation_logs WHERE action = 'reveal_author' ORDER BY id DESC LIMIT 1`);
  assert.equal(log.actor_user_id, mod.id);
  assert.equal(log.target_id, anonPostId);
  assert.match(log.reason, /repeated spam/);

  const ban = await api().post('/api/mod/iiit-bhopal/actions').set(auth(mod)).send({ targetType: 'post', targetId: anonPostId, action: 'ban', days: 1, reason: 'spam' });
  assert.equal(ban.status, 200);
  assert.equal((await api().post('/api/posts').set(auth(alice)).send({ community: 'iiit-bhopal', type: 'text', title: 'Banned user tries' })).status, 403);
  const banned = await api().get('/api/mod/iiit-bhopal/banned').set(auth(mod));
  assert.equal(banned.body.banned.length, 1);
  assert.ok(!JSON.stringify(banned.body).includes(alice.id) && !JSON.stringify(banned.body).includes('Alice'));
  await api().delete(`/api/mod/iiit-bhopal/banned/${banned.body.banned[0].token}`).set(auth(mod));
  assert.equal((await api().post('/api/posts').set(auth(alice)).send({ community: 'iiit-bhopal', type: 'text', title: 'Unbanned user posts' })).status, 201);
});

test('platform status no longer advertises removed features', async () => {
  const s = await api().get('/api/platform/status');
  assert.equal(s.status, 200);
  for (const k of ['voice', 'gifs', 'emailVerification']) assert.ok(!(k in s.body), k);
});
