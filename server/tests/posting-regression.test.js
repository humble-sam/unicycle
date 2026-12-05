/**
 * Posting regression snapshot (round 3, change 4: "posting stays exactly as it is").
 *
 * Recorded against the round-2 code BEFORE any round-3 change. It drives the whole posting surface — create (text,
 * link, poll; anonymous and real name), read, vote, comment (+ reply, edit, vote), edit, save/unsave, poll vote,
 * report, delete — and compares a normalised transcript (status codes + response shapes + stable values) with
 * tests/fixtures/posting-snapshot.json. Ids, dates, aliases and handles are replaced by placeholders.
 *
 * To re-record intentionally: UPDATE_SNAPSHOT=1 npm test   (never do this to make a posting change pass).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { setup, teardown, api, signup, auth } = require('./helpers');

const SNAPSHOT = path.join(__dirname, 'fixtures', 'posting-snapshot.json');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;
const ALIAS = /^[A-Z][a-z]+_[A-Z][a-z]+_\d{4}$/;

function normalise(value, key = '') {
  if (Array.isArray(value)) return value.map((v) => normalise(v));
  if (value && typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value).sort()) out[k] = normalise(value[k], k);
    return out;
  }
  if (typeof value === 'string') {
    if (UUID.test(value)) return '<uuid>';
    if (DATE.test(value)) return '<date>';
    if (ALIAS.test(value)) return '<alias>';
    if (key === 'handle' && value !== 'deleted') return '<handle>';
    if (/^(hot_?rank|hotRank)$/.test(key)) return '<number>';
  }
  if (typeof value === 'number' && /hot|rank|controvers/i.test(key)) return '<number>';
  return value;
}

let alice; let bob;
const transcript = [];
const record = (step, res) => transcript.push({ step, status: res.status, body: normalise(res.body) });

test.before(async () => {
  await setup();
  [alice, bob] = await Promise.all([signup('Posting Alice'), signup('Posting Bob')]);
  for (const u of [alice, bob]) await api().post('/api/communities/skill-zone/join').set(auth(u));
});
test.after(teardown);

test('posting behaviour matches the recorded snapshot', async () => {
  const A = auth(alice);
  const B = auth(bob);
  const c = 'skill-zone';

  const text = await api().post('/api/posts').set(A).send({ community: c, type: 'text', title: 'Snapshot text post', body: 'Body **bold**' });
  record('create text (default mode)', text);
  const real = await api().post('/api/posts').set(A).send({ community: c, type: 'text', title: 'Snapshot named post', body: 'Hi', mode: 'real' });
  record('create text (real name)', real);
  record('create link', await api().post('/api/posts').set(A).send({ community: c, type: 'link', title: 'Snapshot link post', url: 'https://example.com/a', mode: 'real' }));
  const poll = await api().post('/api/posts').set(A).send({ community: c, type: 'poll', title: 'Snapshot poll', pollOptions: ['Yes', 'No'] });
  record('create poll', poll);
  record('reject media', await api().post('/api/posts').set(A).send({ community: c, type: 'text', title: 'With media', mediaIds: ['x'] }));
  record('reject short title', await api().post('/api/posts').set(A).send({ community: c, type: 'text', title: 'x' }));

  const id = text.body.post.id;
  record('read as other', await api().get(`/api/posts/${id}`).set(B));
  record('read as guest', await api().get(`/api/posts/${id}`));
  record('upvote', await api().post(`/api/posts/${id}/vote`).set(B).send({ value: 1 }));
  record('self vote', await api().post(`/api/posts/${id}/vote`).set(A).send({ value: 1 }));
  record('downvote', await api().post(`/api/posts/${id}/vote`).set(B).send({ value: -1 }));
  record('unvote', await api().post(`/api/posts/${id}/vote`).set(B).send({ value: 0 }));

  const cm = await api().post(`/api/posts/${id}/comments`).set(B).send({ body: 'First comment' });
  record('comment (default mode)', cm);
  record('reply (real name)', await api().post(`/api/posts/${id}/comments`).set(A).send({ body: 'A reply', parentId: cm.body.comment.id, mode: 'real' }));
  record('edit comment', await api().patch(`/api/comments/${cm.body.comment.id}`).set(B).send({ body: 'First comment (edited)' }));
  record('edit comment as other', await api().patch(`/api/comments/${cm.body.comment.id}`).set(A).send({ body: 'nope' }));
  record('vote comment', await api().post(`/api/comments/${cm.body.comment.id}/vote`).set(A).send({ value: 1 }));
  record('list comments', await api().get(`/api/posts/${id}/comments`).set(B));

  record('edit post', await api().patch(`/api/posts/${id}`).set(A).send({ body: 'Edited body' }));
  record('edit post as other', await api().patch(`/api/posts/${id}`).set(B).send({ body: 'nope' }));
  record('save', await api().post(`/api/posts/${id}/save`).set(B));
  record('saved list', await api().get('/api/posts/saved').set(B));
  record('unsave', await api().delete(`/api/posts/${id}/save`).set(B));

  const opt = poll.body.post.poll.options[0].id;
  record('poll vote', await api().post(`/api/posts/${poll.body.post.id}/poll`).set(B).send({ optionId: opt }));
  record('report', await api().post('/api/reports/community').set(B).send({ targetType: 'post', targetId: id, reason: 'spam' }));
  record('community feed (new)', await api().get(`/api/posts?community=${c}&sort=new`).set(B));
  record('delete as other', await api().delete(`/api/posts/${real.body.post.id}`).set(B));
  record('delete', await api().delete(`/api/posts/${real.body.post.id}`).set(A));
  record('read deleted', await api().get(`/api/posts/${real.body.post.id}`).set(B));

  // Feed rows include other test files' posts only when run together; keep this file's own posts only.
  const feed = transcript.find((t) => t.step === 'community feed (new)');
  // Posts created within the same second tie on created_at, so compare them in title order.
  feed.body.posts = feed.body.posts.filter((p) => /^Snapshot /.test(p.title)).sort((a, b) => a.title.localeCompare(b.title));

  if (process.env.UPDATE_SNAPSHOT === '1' || !fs.existsSync(SNAPSHOT)) {
    fs.writeFileSync(SNAPSHOT, `${JSON.stringify(transcript, null, 2)}\n`);
    console.log(`posting snapshot written: ${SNAPSHOT}`);
    return;
  }
  const expected = JSON.parse(fs.readFileSync(SNAPSHOT, 'utf8'));
  for (let i = 0; i < expected.length; i++) {
    assert.deepEqual(transcript[i], expected[i], `posting step "${expected[i].step}" changed`);
  }
  assert.equal(transcript.length, expected.length);
});
