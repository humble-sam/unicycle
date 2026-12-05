/**
 * Automated identity-leak test (round 2, section 9).
 *
 * Known users create content in both identity modes across community posts, comments, community chat, DMs and
 * tasks. Then, as *other* users and as a guest, we fetch every community, chat, DM, search, task, notification and
 * realtime output and scan the raw JSON for:
 *   - any user id, @username or email of any participant (except the viewer's own account endpoints), and
 *   - any alias↔name pairing: a response that contains an author's anonymous alias together with that author's
 *     real display name (which would let a reader connect the two).
 * The test fails on any match.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, teardown, api, db, signup, auth } = require('./helpers');

let ann; let raj; let viewer; let other;
const aliasesOf = new Map(); // userId -> Set(alias)

test.before(async () => {
  await setup();
  // Distinctive names so substring scans are meaningful.
  [ann, raj, viewer, other] = await Promise.all([
    signup('Annapurna Quixote'), signup('Rajivendra Zamorin'), signup('Vikrant Observer'), signup('Odalys Otherperson'),
  ]);
});
test.after(teardown);

function remember(user, author) {
  if (!author || !author.isAnonymous) return;
  if (!aliasesOf.has(user.id)) aliasesOf.set(user.id, new Set());
  aliasesOf.get(user.id).add(author.name);
}

const people = () => [ann, raj, viewer, other];

/** Scan a response body. `self` = the viewer (their own id may appear only in their own account endpoints). */
function scan(label, body, self) {
  const json = JSON.stringify(body);
  // Round 3: the phone number is private — never in any payload, for anyone, in any format (incl. the owner's own).
  for (const u of people()) {
    const d = String(u.phone).replace(/\D/g, '').slice(-10);
    for (const form of [d, `${d.slice(0, 5)} ${d.slice(5)}`, `+91${d}`]) assert.ok(!json.includes(form), `${label}: leaked the phone number of ${u.user.profile.full_name}`);
  }
  for (const u of people()) {
    if (self && u.id === self.id) continue;
    for (const [what, value] of [['id', u.id], ['username', u.username], ['email', u.email]]) {
      if (value) assert.ok(!json.includes(value), `${label}: leaked ${what} of ${u.user.profile.full_name}`);
    }
  }
  // alias ↔ name pairing (for authors other than the viewer). A feed may legitimately contain someone's anonymous
  // post and their named post side by side; the leak is anything that *links* the two: the same opaque handle on
  // both, or both values inside one object.
  const handles = new Map(); // handle -> Set(names)
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    const own = Object.values(node).filter((v) => typeof v === 'string');
    if (typeof node.handle === 'string' && typeof node.name === 'string') {
      if (!handles.has(node.handle)) handles.set(node.handle, new Set());
      handles.get(node.handle).add(node.name);
    }
    for (const u of [ann, raj]) {
      if (self && u.id === self.id) continue;
      const name = u.user.profile.full_name;
      for (const alias of aliasesOf.get(u.id) || []) {
        assert.ok(!(own.includes(alias) && own.some((v) => v.includes(name))), `${label}: one object holds ${alias} and ${name}`);
      }
    }
    Object.values(node).forEach(walk);
  };
  walk(body);
  for (const [handle, names] of handles) {
    for (const u of [ann, raj]) {
      if (self && u.id === self.id) continue;
      const aliases = aliasesOf.get(u.id) || new Set();
      const hasAlias = [...names].some((n) => aliases.has(n));
      assert.ok(!(hasAlias && names.has(u.user.profile.full_name)), `${label}: handle ${handle} links an alias to ${u.user.profile.full_name}`);
    }
  }
}

let annAnonPost; let rajRealPost; let chatId; let convId; let taskId;

test('create content in both modes across every surface', async () => {
  // Posts: Ann anonymous, Raj real; both in the same community so a feed mixes them.
  const p1 = await api().post('/api/posts').set(auth(ann)).send({ community: 'iiit-bhopal', type: 'text', title: 'Anon post by Ann', body: 'secret thoughts' });
  annAnonPost = p1.body.post.id; remember(ann, p1.body.post.author);
  const p2 = await api().post('/api/posts').set(auth(raj)).send({ community: 'iiit-bhopal', type: 'text', title: 'Named post by Raj', mode: 'real' });
  rajRealPost = p2.body.post.id;
  // Ann also posts under her real name elsewhere in the same community (must not be linkable to her alias).
  await api().post('/api/posts').set(auth(ann)).send({ community: 'iiit-bhopal', type: 'text', title: 'Named post by Ann', mode: 'real' });
  // Comments in both modes
  const c1 = await api().post(`/api/posts/${rajRealPost}/comments`).set(auth(ann)).send({ body: 'anon comment by Ann' });
  remember(ann, c1.body.comment.author);
  const c2 = await api().post(`/api/posts/${annAnonPost}/comments`).set(auth(raj)).send({ body: 'anon comment by Raj' });
  remember(raj, c2.body.comment.author);
  await api().post(`/api/posts/${annAnonPost}/comments`).set(auth(raj)).send({ body: 'named comment by Raj', mode: 'real' });
  await api().post(`/api/posts/${annAnonPost}/vote`).set(auth(raj)).send({ value: 1 });
  // Community chat in both modes, with a reaction and typing
  const d = await api().get('/api/communities/iiit-bhopal').set(auth(ann));
  chatId = d.body.chat.channelId;
  const m1 = await api().post(`/api/channels/${chatId}/messages`).set(auth(ann)).send({ body: 'anon chat by Ann' });
  remember(ann, m1.body.message.author);
  await api().post(`/api/channels/${chatId}/messages`).set(auth(ann)).send({ body: 'named chat by Ann', mode: 'real' });
  const m3 = await api().post(`/api/channels/${chatId}/messages`).set(auth(raj)).send({ body: 'anon reply by Raj', replyToId: m1.body.message.id });
  remember(raj, m3.body.message.author);
  await api().post(`/api/messages/${m1.body.message.id}/reactions`).set(auth(raj)).send({ emoji: '🔥' });
  // DM: Raj (anonymous) contacts Ann's anonymous post author
  const s = await api().post('/api/conversations/start').set(auth(raj)).send({ context: { type: 'post', id: annAnonPost }, mode: 'anonymous', body: 'hello from an anon' });
  convId = s.body.id;
  remember(raj, s.body.message.author);
  // Regression (round 3): before Ann answers the request, Raj must not see her name (NULL mode was treated as named).
  for (const r of [await api().get(`/api/conversations/${convId}`).set(auth(raj)), await api().get('/api/conversations').set(auth(raj)), await api().get('/api/inbox').set(auth(raj))]) {
    assert.ok(!JSON.stringify(r.body).includes('Annapurna Quixote'), 'pending recipient shown by name');
  }
  await api().post(`/api/conversations/${convId}/accept`).set(auth(ann)).send({ mode: 'anonymous' });
  const reply = await api().post(`/api/conversations/${convId}/messages`).set(auth(ann)).send({ body: 'anon hello back' });
  remember(ann, reply.body.message.author);
  // Task: Ann posts anonymously, Raj accepts under his name
  const t = await api().post('/api/tasks').set(auth(ann)).send({ title: 'Anonymous task by Ann', description: 'Please edit my video', categorySlug: 'video-editing', budget: 300 });
  taskId = t.body.task.id;
  remember(ann, t.body.task.poster);
  await api().post(`/api/tasks/${taskId}/accept`).set(auth(raj)).send({ mode: 'real' });
  // Report so moderators have queue content
  await api().post('/api/reports/community').set(auth(viewer)).send({ targetType: 'post', targetId: annAnonPost, reason: 'other' });
  // Round 3: one permanent alias per person — the same in posts, comments, group chat, DMs and tasks.
  assert.equal(aliasesOf.get(ann.id).size, 1, `Ann has one alias everywhere: ${[...aliasesOf.get(ann.id)]}`);
  assert.equal(aliasesOf.get(raj.id).size, 1, `Raj has one alias everywhere: ${[...aliasesOf.get(raj.id)]}`);
  assert.notEqual([...aliasesOf.get(ann.id)][0], [...aliasesOf.get(raj.id)][0]);
});

async function surfaces(u) {
  const h = u ? auth(u) : {};
  const get = (p) => api().get(p).set(h);
  const out = [
    ['directory', await get('/api/communities')],
    ['community', await get('/api/communities/iiit-bhopal')],
    ['members', await get('/api/communities/iiit-bhopal/members')],
    ['feed community', await get('/api/posts?community=iiit-bhopal&sort=new')],
    ['feed trending', await get('/api/posts?community=iiit-bhopal&sort=trending')],
    ['feed home', await get('/api/posts?feed=home')],
    ['post', await get(`/api/posts/${annAnonPost}`)],
    ['post2', await get(`/api/posts/${rajRealPost}`)],
    ['comments', await get(`/api/posts/${annAnonPost}/comments`)],
    ['comments2', await get(`/api/posts/${rajRealPost}/comments`)],
    ['chat info', await get(`/api/channels/${chatId}`)],
    ['chat messages', await get(`/api/channels/${chatId}/messages`)],
    ['search posts', await get('/api/search?q=post')],
    ['search comments', await get('/api/search?q=comment&type=comments')],
    ['landing', await get('/api/landing')],
  ];
  if (u) {
    out.push(
      ['notifications', await get('/api/notifications')],
      ['conversations', await get('/api/conversations')],
      ['requests', await get('/api/conversations?box=requests')],
      ['tasks find', await get('/api/tasks?view=find')],
      ['task', await get(`/api/tasks/${taskId}`)],
      ['saved', await get('/api/me/saved')],
    );
  }
  return out;
}

test('as an unrelated member: no ids, usernames, emails or alias↔name pairs anywhere', async () => {
  for (const [label, res] of await surfaces(viewer)) {
    if (res.status === 200) scan(`viewer ${label}`, res.body, viewer);
  }
});

test('as a guest: same scan', async () => {
  for (const [label, res] of await surfaces(null)) {
    if (res.status === 200) scan(`guest ${label}`, res.body, null);
  }
});

test('as the DM counterpart and the task acceptor: only what each side chose to show', async () => {
  // Raj sees Ann's DM side as her conversation alias only, and her task identity as her task alias only.
  const conv = await api().get(`/api/conversations/${convId}`).set(auth(raj));
  scan('raj conversation', conv.body, raj);
  const msgs = await api().get(`/api/conversations/${convId}/messages`).set(auth(raj));
  scan('raj dm messages', msgs.body, raj);
  const task = await api().get(`/api/tasks/${taskId}`).set(auth(raj));
  scan('raj task', task.body, raj);
  const notes = await api().get('/api/notifications').set(auth(ann));
  scan('ann notifications', notes.body, ann);
  const convAnn = await api().get(`/api/conversations/${convId}/messages`).set(auth(ann));
  scan('ann dm messages', convAnn.body, ann);
});

test('realtime events (long-poll) carry no identities', async () => {
  const topics = `channel:${chatId},conversation:${convId}`;
  const first = await api().get(`/api/realtime/poll?topics=${topics}`).set(auth(ann)).timeout(30000);
  const pending = api().get(`/api/realtime/poll?topics=${topics}&cursor=${first.body.cursor}`).set(auth(ann)).timeout(30000);
  await new Promise((r) => setTimeout(r, 300));
  await api().post('/api/realtime/typing').set(auth(raj)).send({ topic: `channel:${chatId}` });
  await api().post(`/api/channels/${chatId}/messages`).set(auth(raj)).send({ body: 'live anon by Raj' });
  await api().post(`/api/conversations/${convId}/messages`).set(auth(raj)).send({ body: 'live dm by Raj' });
  const res = await pending;
  assert.ok(res.body.events.length > 0);
  scan('realtime', res.body.events, ann);
});

test('moderator default views show aliases only; identity requires the audited reveal', async () => {
  await db().query(
    `INSERT INTO community_members (community_id, user_id, role, status) SELECT id, ?, 'moderator', 'active' FROM communities WHERE slug = 'iiit-bhopal'
     ON DUPLICATE KEY UPDATE role = 'moderator', status = 'active'`, [other.id]);
  const q = await api().get('/api/mod/iiit-bhopal/queue').set(auth(other));
  assert.equal(q.status, 200);
  scan('mod queue', q.body, other);
  const log = await api().get('/api/mod/iiit-bhopal/log').set(auth(other));
  scan('mod log', log.body, other);
});

test('error messages never name the account behind an alias', async () => {
  // Blocked DM attempt and duplicate report produce generic errors
  await api().post(`/api/conversations/${convId}/block`).set(auth(ann));
  const err = await api().post(`/api/conversations/${convId}/messages`).set(auth(raj)).send({ body: 'blocked?' });
  assert.equal(err.status, 403);
  scan('block error', err.body, raj);
  const dup = await api().post('/api/reports/community').set(auth(viewer)).send({ targetType: 'post', targetId: annAnonPost, reason: 'other' });
  scan('dup report error', dup.body, viewer);
});
