/**
 * Account deletion (DELETE /api/account; /api/auth/account is an alias). See docs/ACCOUNT_DELETION.md.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, teardown, api, db, signup, auth, communityId } = require('./helpers');

let del; let friend; let wiper;
let postId; let friendCommentId; let delCommentId; let productId; let convId; let taskId; let acceptedTaskId;

test.before(async () => {
  await setup();
  [del, friend, wiper] = await Promise.all([signup('Dee Leeter'), signup('Fran Friend'), signup('Wanda Wiper')]);
  // Content the deleted user leaves behind, plus other people's replies to it.
  const p = await api().post('/api/posts').set(auth(del)).send({ community: 'coding-community', type: 'text', title: 'My original post', body: 'personal details here', mode: 'real' });
  postId = p.body.post.id;
  const c1 = await api().post(`/api/posts/${postId}/comments`).set(auth(friend)).send({ body: 'friend reply' });
  friendCommentId = c1.body.comment.id;
  const c2 = await api().post(`/api/posts/${postId}/comments`).set(auth(del)).send({ body: 'my own reply', parentId: friendCommentId, mode: 'real' });
  delCommentId = c2.body.comment.id;
  await api().post(`/api/posts/${postId}/comments`).set(auth(friend)).send({ body: 'reply to the deleted user', parentId: delCommentId });
  const prod = await api().post('/api/products').set(auth(del)).send({ title: 'Old bicycle', description: 'x', price: 1500, category: 'vehicles', condition: 'good', images: [] });
  productId = prod.body.id;
  await api().post(`/api/wishlist/${productId}`).set(auth(friend));
  const fp = await api().post('/api/posts').set(auth(friend)).send({ community: 'coding-community', type: 'text', title: 'Friend post' });
  const conv = await api().post('/api/conversations/start').set(auth(del)).send({ context: { type: 'post', id: fp.body.post.id }, body: 'hi there', mode: 'real' });
  convId = conv.body.id;
  await api().post(`/api/conversations/${convId}/accept`).set(auth(friend)).send({ mode: 'real' });
  await api().post(`/api/conversations/${convId}/messages`).set(auth(friend)).send({ body: 'friend message' });
  await api().post(`/api/conversations/${convId}/messages`).set(auth(del)).send({ body: 'my secret reply' });
  const t = await api().post('/api/tasks').set(auth(del)).send({ title: 'Open task by Dee', description: 'needs doing soon', categorySlug: 'writing', budget: 100 });
  taskId = t.body.task.id;
  const t2 = await api().post('/api/tasks').set(auth(friend)).send({ title: 'Task Dee accepts', description: 'needs doing soon', categorySlug: 'writing', budget: 100 });
  acceptedTaskId = t2.body.task.id;
  await api().post(`/api/tasks/${acceptedTaskId}/accept`).set(auth(del));
});
test.after(teardown);

test('requires typing DELETE and re-authentication; a wrong password is 403 (not a logout)', async () => {
  assert.equal((await api().delete('/api/account').set(auth(del)).send({ password: 'password123' })).status, 400);
  assert.equal((await api().delete('/api/account').set(auth(del)).send({ confirm: 'DELETE' })).body.code, 'reauth_required');
  const wrong = await api().delete('/api/account').set(auth(del)).send({ confirm: 'DELETE', password: 'wrong' });
  assert.equal(wrong.body.code, 'wrong_password');
  assert.equal(wrong.status, 403);
  assert.equal((await api().get('/api/auth/me').set(auth(del))).status, 200, 'still signed in after a typo');
  assert.equal((await api().delete('/api/account').send({ confirm: 'DELETE', password: 'password123' })).status, 401);
  assert.equal((await api().get('/api/account/reauth').set(auth(del))).body.password, true);
});

test('a failure mid-deletion rolls everything back (forced failure)', async () => {
  process.env.TEST_FAIL_DELETION = '1';
  const r = await api().delete('/api/account').set(auth(del)).send({ confirm: 'DELETE', password: 'password123' });
  delete process.env.TEST_FAIL_DELETION;
  assert.equal(r.status, 500);
  assert.match(r.body.error, /Nothing was changed/);
  const [[u]] = await db().query('SELECT deleted_at, email FROM users WHERE id = ?', [del.id]);
  assert.equal(u.deleted_at, null);
  assert.equal(u.email, del.email);
  const [[{ n: products }]] = await db().query('SELECT COUNT(*) AS n FROM products WHERE user_id = ?', [del.id]);
  assert.equal(products, 1, 'listings survive a failed deletion');
  const [[task]] = await db().query('SELECT status FROM tasks WHERE id = ?', [taskId]);
  assert.equal(task.status, 'open', 'task updates were rolled back');
  assert.equal((await api().get('/api/auth/me').set(auth(del))).status, 200, 'session still valid');
});

test('deletes the account: personal data gone, contributions attributed to "Deleted user", others keep their content', async () => {
  const r = await api().delete('/api/account').set(auth(del)).send({ confirm: 'DELETE', password: 'password123' });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  // Sessions and login are dead (token version bumped)
  assert.equal((await api().get('/api/auth/me').set(auth(del))).status, 401);
  assert.equal((await api().post('/api/auth/login').send({ email: del.email, password: 'password123' })).status, 401);

  // Profile scrubbed
  const [[p]] = await db().query('SELECT full_name, username, phone, college, avatar_url, bio FROM profiles WHERE user_id = ?', [del.id]);
  assert.deepEqual(p, { full_name: 'Deleted user', username: null, phone: null, college: null, avatar_url: null, bio: null });
  const [[u]] = await db().query('SELECT college_id, city_id, token_version FROM users WHERE id = ?', [del.id]);
  assert.equal(u.college_id, null);
  assert.ok(u.token_version >= 1);

  // Post stays readable but shows "Deleted user"; the thread survives
  const post = await api().get(`/api/posts/${postId}`).set(auth(friend));
  assert.equal(post.body.post.title, 'My original post');
  assert.equal(post.body.post.author.name, 'Deleted user');
  assert.ok(!JSON.stringify(post.body).includes('Dee Leeter'));
  const comments = await api().get(`/api/posts/${postId}/comments`).set(auth(friend));
  assert.ok(comments.body.comments.some((c) => c.body === 'friend reply'));
  assert.equal(comments.body.comments.find((c) => c.id === delCommentId).author.name, 'Deleted user');

  // Listing gone (and from the friend's wishlist); memberships cleared; counts right
  assert.equal((await api().get(`/api/products/${productId}`).set(auth(friend))).status, 404);
  const [[{ n: wl }]] = await db().query('SELECT COUNT(*) AS n FROM wishlist WHERE product_id = ?', [productId]);
  assert.equal(wl, 0);
  const [[{ n: m }]] = await db().query('SELECT COUNT(*) AS n FROM community_members WHERE user_id = ?', [del.id]);
  assert.equal(m, 0);
  const gid = await communityId('unicycle-general');
  const [[{ member_count }]] = await db().query('SELECT member_count FROM communities WHERE id = ?', [gid]);
  const [[{ n: actual }]] = await db().query(`SELECT COUNT(*) AS n FROM community_members WHERE community_id = ? AND status = 'active'`, [gid]);
  assert.equal(member_count, actual);

  // Tasks: own open task cancelled, accepted task back to open
  const [[t1]] = await db().query('SELECT status FROM tasks WHERE id = ?', [taskId]);
  assert.equal(t1.status, 'cancelled');
  const [[t2]] = await db().query('SELECT status, acceptor_id FROM tasks WHERE id = ?', [acceptedTaskId]);
  assert.deepEqual(t2, { status: 'open', acceptor_id: null });

  // DM history stays for the friend; the deleted user's messages are blanked and they show as "Deleted user"
  const msgs = await api().get(`/api/conversations/${convId}/messages`).set(auth(friend));
  const texts = msgs.body.messages.map((x) => x.body);
  assert.ok(texts.includes('friend message'));
  assert.ok(!texts.includes('my secret reply'));
  const conv = await api().get(`/api/conversations/${convId}`).set(auth(friend));
  assert.equal(conv.body.conversation.other.name, 'Deleted user');
  const [[{ n: aliases }]] = await db().query('SELECT COUNT(*) AS n FROM identity_aliases WHERE user_id = ?', [del.id]);
  assert.equal(aliases, 0);

  // Email is free to register again
  const again = await api().post('/api/auth/signup').send({
    email: del.email, password: 'password123', fullName: 'New Person', phone: require('./helpers').uniquePhone(), collegeId: (await db().query('SELECT id FROM colleges LIMIT 1'))[0][0].id, consent: 'true',
  });
  assert.equal(again.status, 201);
});

test('optional "delete my content" removes posts and comments from view', async () => {
  const p = await api().post('/api/posts').set(auth(wiper)).send({ community: 'coding-community', type: 'text', title: 'Please wipe this', body: 'private' });
  const r = await api().delete('/api/auth/account').set(auth(wiper)).send({ confirm: 'DELETE', password: 'password123', deleteContent: true });
  assert.equal(r.status, 200);
  const [[row]] = await db().query('SELECT status, title, body FROM posts WHERE id = ?', [p.body.post.id]);
  assert.deepEqual(row, { status: 'deleted', title: '[deleted]', body: null });
  assert.equal((await api().get(`/api/posts/${p.body.post.id}`).set(auth(friend))).body.post.title, '[deleted]');
});

test('deleting twice is harmless', async () => {
  const { deleteAccount } = require('../src/modules/profiles/deletion');
  assert.deepEqual(await deleteAccount(del.id), { alreadyDeleted: true });
});
