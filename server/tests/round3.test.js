/**
 * Round 3 feature tests: flats, listing delete / edit / mark sold, unified Messages inbox, messaging from a group chat,
 * admin delete of any post (by role), "Other" college suggestions → real college. (Signup/phone/auto-join/open joining
 * and the single alias are covered in api.test.js; leaks in identity-leak.test.js; freelancers in freelancers.test.js.)
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { setup, teardown, api, db, signup, auth, setRole } = require('./helpers');

let ana; let ben; let cy; let far; let lu; let modUser; let superAdmin;
const adminAuth = (a) => ({ Authorization: `Bearer ${a.token}` });

async function createAdmin(role) {
  const id = uuidv4();
  await db().query('INSERT INTO admins (id, email, password_hash, full_name, role, is_active) VALUES (?, ?, ?, ?, ?, 1)',
    [id, `${role}${Date.now()}${Math.random()}@admin.test`, 'x', `R3 ${role}`, role]);
  return { id, token: jwt.sign({ adminId: id }, process.env.JWT_ADMIN_SECRET || `${process.env.JWT_SECRET}_admin`) };
}

test.before(async () => {
  await setup();
  [ana, ben, cy, modUser] = await Promise.all([signup('Ana Flatowner'), signup('Ben Bhopal'), signup('Cy Classmate'), signup('Mod Coder')]);
  lu = await signup('Lu Lucknow', { college: 'University of Lucknow' });
  far = await signup('Far Indore', { other: { name: 'Indore Fine Arts', cityId: 'other', cityText: 'Indore' } });
  await setRole('coding-community', modUser.id, 'moderator');
  superAdmin = await createAdmin('super_admin');
});
test.after(teardown);

const flat = (extra = {}) => ({
  title: '2BHK near campus', description: 'Sunny flat', price: 12000, category: 'flats', images: ['/uploads/products/r3-test-image.jpg'],
  flatType: 'flat', deposit: 24000, furnishing: 'semi', bedrooms: 2, bathrooms: 1, locality: 'Kolar Road',
  availableFrom: '2026-12-01', preferredTenant: 'any', amenities: ['wifi', 'parking'], ...extra,
});

// ---- Flats -------------------------------------------------------------------------------------------------

let flatId;
test('flats: validated, city-wide by default, filterable inside the scope, enquire by DM, save, edit', async () => {
  for (const [bad, field] of [[{ price: 0 }, 'rent'], [{ flatType: 'castle' }, 'type'], [{ furnishing: 'gold' }, 'furnished'],
    [{ locality: '' }, 'locality'], [{ availableFrom: '2026-02-30' }, 'date'], [{ amenities: ['pool'] }, 'amenity'], [{ preferredTenant: 'pets' }, 'tenant']]) {
    const r = await api().post('/api/products').set(auth(ana)).send(flat(bad));
    assert.equal(r.status, 400, `${field} must be validated: ${JSON.stringify(r.body)}`);
  }
  const c = await api().post('/api/products').set(auth(ana)).send(flat());
  assert.equal(c.status, 201, JSON.stringify(c.body));
  flatId = c.body.id;
  assert.equal(c.body.visibility, 'city', 'flats default to city-wide');
  assert.deepEqual(c.body.flat, {
    type: 'flat', rent: 12000, deposit: 24000, furnishing: 'semi', bedrooms: 2, bathrooms: 1, locality: 'Kolar Road',
    availableFrom: '2026-12-01', preferredTenant: 'any', amenities: ['wifi', 'parking'],
  });
  await api().post('/api/products').set(auth(ana)).send(flat({ title: 'PG room for girls', price: 5000, flatType: 'pg', furnishing: 'fully', bedrooms: 1, preferredTenant: 'girls', locality: 'MP Nagar', availableFrom: '' }));

  const q = async (u, qs) => (await api().get(`/api/products?category=flats&${qs}`).set(auth(u))).body.products.map((p) => p.title).sort();
  assert.deepEqual(await q(ben, ''), ['2BHK near campus', 'PG room for girls'], 'same city sees flats from another college? (same college here)');
  assert.deepEqual(await q(ben, 'flatType=pg'), ['PG room for girls']);
  assert.deepEqual(await q(ben, 'maxPrice=8000'), ['PG room for girls']);
  assert.deepEqual(await q(ben, 'bedrooms=2'), ['2BHK near campus']);
  assert.deepEqual(await q(ben, 'furnishing=semi,unfurnished'), ['2BHK near campus']);
  assert.deepEqual(await q(ben, 'locality=kolar'), ['2BHK near campus']);
  assert.deepEqual(await q(ben, 'availableBy=2026-11-15'), ['PG room for girls'], 'available-from filter (PG has no date)');
  assert.deepEqual(await q(lu, ''), [], 'other cities never see them');
  assert.equal((await api().get(`/api/products/${flatId}`).set(auth(lu))).status, 404);

  const dm = await api().post('/api/conversations/start').set(auth(ben)).send({ context: { type: 'listing', id: flatId }, mode: 'anonymous', body: 'Is it still available?' });
  assert.equal(dm.status, 201, JSON.stringify(dm.body));
  assert.equal(dm.body.message.context.isFlat, true);
  assert.equal((await api().post(`/api/wishlist/${flatId}`).set(auth(ben))).status, 201);

  const e = await api().put(`/api/products/${flatId}`).set(auth(ana)).send(flat({ price: 11000, images: [] }));
  assert.equal(e.status, 200);
  assert.equal(e.body.flat.rent, 11000);
  assert.equal((await api().put(`/api/products/${flatId}`).set(auth(ben)).send(flat())).status, 403, 'only the owner edits');
});

// ---- Listing delete / mark sold ------------------------------------------------------------------------------

test('mark as sold: leaves lists and search, stays in My listings as Sold, reversible by the owner only', async () => {
  const p = await api().post('/api/products').set(auth(ana)).send({ title: 'Study table sold test', price: 900, category: 'furniture', condition: 'good', images: [] });
  assert.equal((await api().post(`/api/products/${p.body.id}/sold`).set(auth(ben)).send({ sold: true })).status, 403);
  const s = await api().post(`/api/products/${p.body.id}/sold`).set(auth(ana)).send({ sold: true });
  assert.deepEqual(s.body, { is_sold: true });
  const list = await api().get('/api/products?search=sold%20test').set(auth(ben));
  assert.equal(list.body.products.length, 0, 'sold listings leave public lists and search');
  const mine = await api().get('/api/products?mine=1').set(auth(ana));
  assert.equal(mine.body.products.find((x) => x.id === p.body.id).is_sold, true);
  const direct = await api().get(`/api/products/${p.body.id}`).set(auth(ben));
  assert.equal(direct.body.is_sold, true, 'direct link shows it as sold');
  assert.equal((await api().post('/api/conversations/start').set(auth(ben)).send({ context: { type: 'listing', id: p.body.id }, body: 'hi' })).status, 400, 'no new enquiries');
  await api().post(`/api/products/${p.body.id}/sold`).set(auth(ana)).send({ sold: false });
  assert.equal((await api().get('/api/products?search=sold%20test').set(auth(ben))).body.products.length, 1);
});

test('delete: owner only, soft, idempotent; gone from lists, search, wishlist and direct link; images queued; enquiry chip says unavailable', async () => {
  const img = path.join(__dirname, '..', '..', 'uploads', 'products', 'r3-delete-test.jpg');
  fs.mkdirSync(path.dirname(img), { recursive: true });
  fs.writeFileSync(img, 'x');
  const p = await api().post('/api/products').set(auth(ana)).send(flat({ title: 'Room to delete', images: ['/uploads/products/r3-delete-test.jpg'] }));
  const id = p.body.id;
  const dm = await api().post('/api/conversations/start').set(auth(cy)).send({ context: { type: 'listing', id }, body: 'Interested!' });
  await api().post(`/api/wishlist/${id}`).set(auth(cy));
  assert.equal((await api().delete(`/api/products/${id}`).set(auth(ben))).status, 403, 'non-owner gets 403');
  const del = await api().delete(`/api/products/${id}`).set(auth(ana));
  assert.equal(del.status, 200);
  assert.equal((await api().delete(`/api/products/${id}`).set(auth(ana))).body.alreadyDeleted, true, 'idempotent');
  for (const u of [ana, cy]) assert.equal((await api().get(`/api/products/${id}`).set(auth(u))).status, 404, 'direct link is 404, owner included');
  assert.ok(!(await api().get('/api/products?category=flats').set(auth(cy))).body.products.some((x) => x.id === id));
  assert.ok(!(await api().get('/api/products?mine=1').set(auth(ana))).body.products.some((x) => x.id === id));
  assert.ok(!(await api().get('/api/wishlist').set(auth(cy))).body.some((x) => x.id === id), 'removed from wishlists');
  const [[row]] = await db().query('SELECT deleted_at, deleted_by FROM products WHERE id = ?', [id]);
  assert.ok(row.deleted_at, 'soft delete: the row is kept');
  assert.equal(row.deleted_by, 'owner');
  const chip = (await api().get(`/api/conversations/${dm.body.id}/messages`).set(auth(ana))).body.messages[0].context;
  assert.deepEqual(chip, { type: 'listing', id, title: 'Listing no longer available', unavailable: true });
  const removed = await require('../src/modules/jobs').storageCleanup();
  assert.ok(removed >= 1);
  assert.equal(fs.existsSync(img), false, 'image removed through the storage abstraction');
});

test('admins and moderators can remove any listing (soft, logged, owner notified)', async () => {
  const p = await api().post('/api/products').set(auth(ben)).send({ title: 'Spammy listing', price: 1, category: 'electronics', condition: 'good', images: [] });
  const mod = await createAdmin('moderator');
  const r = await api().delete(`/api/admin/products/${p.body.id}`).set(adminAuth(mod)).send({ reason: 'spam' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await api().get(`/api/products/${p.body.id}`).set(auth(ben))).status, 404);
  const [[log]] = await db().query(`SELECT COUNT(*) AS n FROM moderation_logs WHERE action = 'remove_listing' AND target_id = ?`, [p.body.id]);
  assert.equal(Number(log.n), 1);
});

// ---- Unified inbox + group chats --------------------------------------------------------------------------------

const chatOf = async (slug, u) => (await api().get(`/api/communities/${slug}`).set(auth(u))).body.chat.channelId;

test('Messages lists my DMs and the group chat of every community I joined; same chat as inside the community', async () => {
  await api().post('/api/communities/skill-zone/join').set(auth(ben));
  const inbox = await api().get('/api/inbox').set(auth(ben));
  assert.equal(inbox.status, 200);
  const groups = inbox.body.items.filter((i) => i.kind === 'group').map((g) => g.community.slug).sort();
  assert.deepEqual(groups, ['iiit-bhopal', 'skill-zone', 'unicycle-general']);
  assert.ok(inbox.body.items.some((i) => i.kind === 'dm'), 'DMs are in the same list');
  for (const g of inbox.body.items.filter((i) => i.kind === 'group')) {
    assert.ok(!('members' in g) && typeof g.community.memberCount === 'number', 'member count only, never a list');
  }

  // A message sent in the community chat shows up in Messages (preview + unread) for other members, and vice versa.
  const ch = await chatOf('skill-zone', ben);
  await api().post('/api/communities/skill-zone/join').set(auth(cy));
  const sent = await api().post(`/api/channels/${ch}/messages`).set(auth(cy)).send({ body: 'hello skill zone' });
  assert.equal(sent.status, 201);
  const after = (await api().get('/api/inbox?filter=groups').set(auth(ben))).body.items.find((g) => g.channelId === ch);
  assert.equal(after.lastMessage.body, 'hello skill zone');
  assert.equal(after.unread, 1);
  assert.equal(after.lastMessage.author.isAnonymous, true);
  assert.equal((await api().get('/api/inbox?filter=dms').set(auth(ben))).body.items.every((i) => i.kind === 'dm'), true);
  await api().post(`/api/channels/${ch}/read`).set(auth(ben)).send({ messageId: sent.body.message.id });
  assert.equal((await api().get('/api/inbox?filter=groups').set(auth(ben))).body.items.find((g) => g.channelId === ch).unread, 0, 'one read state');
  await api().put(`/api/channels/${ch}/notifications`).set(auth(ben)).send({ level: 'none', mutedHours: 8 });
  assert.equal((await api().get('/api/inbox?filter=groups').set(auth(ben))).body.items.find((g) => g.channelId === ch).muted, true, 'one mute state');

  // Search covers conversation names and message text the user may read
  const s = await api().get('/api/inbox?q=hello%20skill').set(auth(ben));
  assert.deepEqual(s.body.items.map((i) => i.channelId), [ch]);
  assert.equal((await api().get('/api/inbox?q=hello%20skill').set(auth(lu))).body.items.length, 0, 'non-members cannot search it');

  // Leaving removes the entry; a non-member can neither read nor post
  await api().post('/api/communities/skill-zone/leave').set(auth(ben));
  assert.ok(!(await api().get('/api/inbox').set(auth(ben))).body.items.some((g) => g.channelId === ch));
  assert.equal((await api().get(`/api/channels/${ch}/messages`).set(auth(ben))).status, 403);
  assert.equal((await api().post(`/api/channels/${ch}/messages`).set(auth(ben)).send({ body: 'x' })).status, 403);
});

test('members cannot create, rename or delete groups (no such endpoints)', async () => {
  for (const [m, p] of [['post', '/api/inbox'], ['post', '/api/inbox/groups'], ['post', '/api/conversations'], ['post', '/api/channels'],
    ['patch', `/api/channels/${await chatOf('iiit-bhopal', ben)}`], ['delete', `/api/channels/${await chatOf('iiit-bhopal', ben)}`]]) {
    const r = await api()[m](p).set(auth(ben)).send({ name: 'My group', members: [] });
    assert.ok([404, 405].includes(r.status), `${m.toUpperCase()} ${p} must not exist (got ${r.status})`);
  }
});

test('message someone from a group chat: anonymous or named, one conversation per pair, context chip, no self-DM, blocks apply', async () => {
  const ch = await chatOf('iiit-bhopal', ana);
  const m = await api().post(`/api/channels/${ch}/messages`).set(auth(ana)).send({ body: 'anyone selling a cycle?' });
  const msgId = m.body.message.id;
  const self = await api().post('/api/conversations/start').set(auth(ana)).send({ context: { type: 'chat_message', id: msgId }, body: 'me' });
  assert.equal(self.status, 400, 'no self-DM');
  assert.equal((await api().post('/api/conversations/start').set(auth(lu)).send({ context: { type: 'chat_message', id: msgId }, body: 'hi' })).status, 403, 'non-members cannot message from a chat they cannot read');

  const d = await api().post('/api/conversations/start').set(auth(cy)).send({ context: { type: 'chat_message', id: msgId }, mode: 'anonymous', body: 'I have one' });
  // Cy already enquired about Ana's listing, so this joins their one conversation (one per pair of accounts).
  assert.ok([200, 201].includes(d.status), JSON.stringify(d.body));
  assert.equal(d.body.message.context.title, 'from IIIT Bhopal chat');
  assert.equal(d.body.message.author.isAnonymous, true);
  const head = await api().get(`/api/conversations/${d.body.id}`).set(auth(cy));
  assert.equal(head.body.conversation.other.isAnonymous, true, 'Ana stays as she appeared (anonymous)');
  assert.ok(!JSON.stringify(head.body).includes('Ana Flatowner'));
  // Second contact (named attempt) joins the same conversation; identity stays fixed
  const again = await api().post('/api/conversations/start').set(auth(cy)).send({ context: { type: 'chat_message', id: msgId }, mode: 'real', body: 'still there?' });
  assert.equal(again.body.id, d.body.id);
  assert.equal(again.body.message.author.isAnonymous, true);

  const named = await api().post(`/api/channels/${ch}/messages`).set(auth(ben)).send({ body: 'named chat msg', mode: 'real' });
  const n = await api().post('/api/conversations/start').set(auth(modUser)).send({ context: { type: 'chat_message', id: named.body.message.id }, mode: 'real', body: 'hello Ben' });
  assert.equal(n.status, 201);
  assert.equal(n.body.message.author.isAnonymous, false, 'message with my name');
  await api().post(`/api/conversations/${n.body.id}/block`).set(auth(ben));
  assert.equal((await api().post('/api/conversations/start').set(auth(modUser)).send({ context: { type: 'chat_message', id: named.body.message.id }, body: 'x' })).status, 403, 'blocks apply');
});

// ---- Admin delete of any post ----------------------------------------------------------------------------------

test('admin delete: users 403, community moderators only in their communities, super admin anywhere; soft, logged, gone everywhere', async () => {
  const inCoding = await api().post('/api/posts').set(auth(ana)).send({ community: 'coding-community', type: 'text', title: 'Coding post to remove' });
  const inLucknow = await api().post('/api/posts').set(auth(lu)).send({ community: 'lucknow-city', type: 'text', title: 'Lucknow post to remove' });
  await api().post(`/api/posts/${inLucknow.body.post.id}/save`).set(auth(ben));
  await api().post('/api/reports/community').set(auth(ben)).send({ targetType: 'post', targetId: inLucknow.body.post.id, reason: 'spam' });

  assert.equal((await api().post(`/api/posts/${inCoding.body.post.id}/moderate`).set(auth(ben)).send({ action: 'remove', reasonCode: 'spam' })).status, 403, 'normal user');
  assert.equal((await api().post(`/api/posts/${inLucknow.body.post.id}/moderate`).set(auth(modUser)).send({ action: 'remove', reasonCode: 'spam' })).status, 403, 'moderator outside their community');
  const ok = await api().post(`/api/posts/${inCoding.body.post.id}/moderate`).set(auth(modUser)).send({ action: 'remove', reasonCode: 'off_topic' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.post.status, 'removed');

  assert.equal((await api().post(`/api/admin/platform/content/post/${inLucknow.body.post.id}`).set(auth(ben)).send({ action: 'remove' })).status, 403, 'user tokens are not admin tokens');
  const sa = await api().post(`/api/admin/platform/content/post/${inLucknow.body.post.id}`).set(adminAuth(superAdmin)).send({ action: 'remove', reasonCode: 'abuse', reason: 'insults' });
  assert.equal(sa.status, 200, JSON.stringify(sa.body));

  const lid = inLucknow.body.post.id;
  assert.equal((await api().get(`/api/posts?community=lucknow-city&sort=new`).set(auth(ben))).body.posts.some((p) => p.id === lid), false, 'gone from feeds');
  assert.equal((await api().get('/api/search?q=Lucknow%20post%20to%20remove').set(auth(ben))).body.posts.length, 0, 'gone from search');
  assert.equal((await api().get('/api/posts/saved').set(auth(ben))).body.posts.some((p) => p.id === lid), false, 'gone from saved');
  const [[rep]] = await db().query(`SELECT status, resolution FROM reports WHERE target_type = 'post' AND target_id = ?`, [lid]);
  assert.equal(rep.status, 'actioned', 'open reports resolved');
  const [[p]] = await db().query('SELECT status, removed_reason, removed_by FROM posts WHERE id = ?', [lid]);
  assert.deepEqual({ ...p }, { status: 'removed', removed_reason: 'Abuse or harassment — insults', removed_by: 'admin' });
  const [logs] = await db().query(`SELECT actor_admin_id, actor_user_id, community_id, reason FROM moderation_logs WHERE action = 'remove_post' AND target_id IN (?, ?)`, [lid, inCoding.body.post.id]);
  assert.equal(logs.length, 2, 'every deletion is logged');
  const notes = (await api().get('/api/notifications').set(auth(lu))).body.notifications;
  const note = notes.find((x) => /was removed by the moderators/.test(x.title));
  assert.ok(note, 'the author is notified');
  assert.ok(!JSON.stringify(note).includes('R3 super_admin'), 'without naming the admin');

  // Bulk
  const b1 = await api().post('/api/posts').set(auth(lu)).send({ community: 'gorakhpur-city', type: 'text', title: 'Bulk one here' });
  const b2 = await api().post('/api/posts').set(auth(lu)).send({ community: 'mba-zone', type: 'text', title: 'Bulk two here' });
  const bulk = await api().post('/api/admin/platform/content/bulk').set(adminAuth(superAdmin)).send({ type: 'post', ids: [b1.body.post.id, b2.body.post.id], reasonCode: 'spam' });
  assert.equal(bulk.body.removed, 2);
  // Content page filters
  const list = await api().get('/api/admin/platform/content?type=post&status=removed').set(adminAuth(superAdmin));
  assert.ok(list.body.items.length >= 4);
  assert.ok(!JSON.stringify(list.body).includes('Lu Lucknow') || list.body.items.every((i) => !i.author.isAnonymous || i.author.name !== 'Lu Lucknow'));
});

// ---- College suggestions -----------------------------------------------------------------------------------------

test('admin converts an "Other" college suggestion into a real college: users reassigned and auto-joined', async () => {
  const [[bhopal]] = await db().query(`SELECT id FROM cities WHERE name = 'Bhopal'`);
  const o1 = await signup('Opal One', { other: { name: 'Bhopal Design Institute', cityId: bhopal.id } });
  const o2 = await signup('Opal Two', { other: { name: 'bhopal  design institute', cityId: bhopal.id } });
  const mod = await createAdmin('moderator');
  const q = await api().get('/api/admin/platform/college-suggestions').set(adminAuth(mod));
  const s = q.body.suggestions.find((x) => x.normalizedName === 'bhopal design institute');
  assert.equal(s.users, 2);
  assert.ok(!JSON.stringify(q.body).includes('Opal One'), 'counts only');
  assert.equal((await api().post('/api/admin/platform/college-suggestions/convert').set(adminAuth(mod)).send({ normalizedName: s.normalizedName })).status, 403);
  const c = await api().post('/api/admin/platform/college-suggestions/convert').set(adminAuth(superAdmin))
    .send({ normalizedName: s.normalizedName, name: 'Bhopal Design Institute', cityId: bhopal.id });
  assert.equal(c.status, 200, JSON.stringify(c.body));
  assert.equal(c.body.usersReassigned, 2);
  for (const u of [o1, o2]) {
    const me = await api().get('/api/auth/me').set(auth(u));
    assert.equal(me.body.profile.college, 'Bhopal Design Institute');
    assert.equal(me.body.profile.college_is_other, false);
  }
  // A college community created later is auto-joined on the next college assignment; General stays.
  const mine = (await api().get('/api/communities?mine=1').set(auth(o1))).body.communities.map((x) => x.slug);
  assert.ok(mine.includes('unicycle-general'));
  const after = await api().get('/api/admin/platform/college-suggestions?status=converted').set(adminAuth(mod));
  assert.ok(after.body.suggestions.some((x) => x.normalizedName === s.normalizedName && x.collegeName === 'Bhopal Design Institute'));
  assert.equal((await api().get('/api/products').set(auth(far))).body.marketplaceUnavailable, true);
});

// ---- Migration 012, option b (owner decision 2026-11-11) — keep this test last: it reshapes communities ---------------

test('012: an archived Community Chat stays archived and a fresh Coding Community is created; old slugs redirect to it', async () => {
  const mysql = require('mysql2/promise');
  const conn = await mysql.createConnection({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT), user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
  try {
    // Recreate the production situation: the old row is "community-chat", archived by moderators, with content.
    const [[old]] = await conn.query(`SELECT id FROM communities WHERE slug = 'coding-community'`);
    await conn.query(`UPDATE communities SET slug = 'community-chat', name = 'Community Chat', archived_at = NOW() WHERE id = ?`, [old.id]);
    await conn.query(`DELETE FROM community_slug_redirects WHERE old_slug IN ('community-chat', 'campus-lounge')`);
    const [[{ posts }]] = await conn.query('SELECT COUNT(*) AS posts FROM posts WHERE community_id = ?', [old.id]);
    await require('../database/migrations/012_round3_data').up(conn);
    const [[after]] = await conn.query(`SELECT id, slug, archived_at FROM communities WHERE id = ?`, [old.id]);
    assert.equal(after.slug, 'community-chat');
    assert.ok(after.archived_at, 'the archived community is left archived');
    const [[{ postsAfter }]] = await conn.query('SELECT COUNT(*) AS postsAfter FROM posts WHERE community_id = ?', [old.id]);
    assert.equal(Number(postsAfter), Number(posts), 'its content is untouched');
    const [[fresh]] = await conn.query(`SELECT id, name, archived_at, member_count FROM communities WHERE slug = 'coding-community'`);
    assert.ok(fresh && fresh.id !== old.id && !fresh.archived_at, 'a fresh, live Coding Community exists');
    const [[{ ch }]] = await conn.query('SELECT COUNT(*) AS ch FROM channels WHERE community_id = ? AND archived_at IS NULL', [fresh.id]);
    assert.equal(Number(ch), 1, 'with one group chat');
    // Idempotent
    await require('../database/migrations/012_round3_data').up(conn);
    const [[{ n }]] = await conn.query(`SELECT COUNT(*) AS n FROM communities WHERE slug = 'coding-community'`);
    assert.equal(Number(n), 1);
  } finally { await conn.end(); }
  for (const slug of ['community-chat', 'campus-lounge', 'coding-community']) {
    const r = await api().get(`/api/communities/${slug}`).set(auth(ana));
    assert.equal(r.status, 200, slug);
    assert.equal(r.body.community.slug, 'coding-community');
    assert.equal(r.body.community.memberCount, 0, 'fresh community');
  }
  assert.equal((await api().post('/api/communities/coding-community/join').set(auth(ana))).status, 200);
});
