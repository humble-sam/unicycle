const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { setup, teardown, api, db, signup, auth, collegeId , uniquePhone } = require('./helpers');

const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const kid = 'test-key-1';

function googleToken(claims = {}, opts = {}) {
  return jwt.sign({
    iss: 'https://accounts.google.com', aud: opts.aud || CLIENT_ID, sub: claims.sub || '1000001',
    email: claims.email || 'g.user@gmail.com', email_verified: claims.email_verified ?? true,
    name: claims.name || 'Gita Google', picture: 'https://lh3.googleusercontent.com/a/x', ...claims,
  }, opts.key || privateKey, { algorithm: 'RS256', keyid: kid, expiresIn: opts.expiresIn || '10m' });
}

test.before(async () => {
  process.env.GOOGLE_CLIENT_ID = CLIENT_ID;
  await setup();
  require('../src/modules/core/google').setTestKeys([{ ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' }]);
});
test.after(teardown);

test('rejects garbage and forged tokens', async () => {
  assert.equal((await api().post('/api/auth/google').send({ credential: 'nope' })).status, 401);
  const { privateKey: other } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  assert.equal((await api().post('/api/auth/google').send({ credential: googleToken({}, { key: other }) })).status, 401, 'wrong signature');
  assert.equal((await api().post('/api/auth/google').send({ credential: googleToken({}, { aud: 'someone-else' }) })).status, 401, 'wrong audience');
  assert.equal((await api().post('/api/auth/google').send({ credential: googleToken({ email_verified: false }) })).status, 401, 'unverified Google email');
  assert.equal((await api().post('/api/auth/google').send({ credential: googleToken({}, { expiresIn: '-1m' }) })).status, 401, 'expired');
});

test('creates a new account that must finish onboarding (name + mobile number + college + consent) before using the app', async () => {
  const r = await api().post('/api/auth/google').send({ credential: googleToken({ sub: 'g-new-1', email: 'Gita.New@gmail.com' }) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.isNew, true);
  assert.equal(r.body.needsOnboarding, true);
  assert.equal(r.body.user.email, 'gita.new@gmail.com');
  assert.equal(r.body.user.profile.avatar_url, null, 'no Google photo is copied');
  const h = { Authorization: `Bearer ${r.body.accessToken}` };
  const gated = await api().get('/api/communities/unicycle-general').set(h);
  assert.equal(gated.status, 403);
  assert.equal(gated.body.code, 'ONBOARDING_REQUIRED');
  const noPhone = await api().post('/api/auth/onboarding').set(h).send({ fullName: 'Gita Google', collegeId: await collegeId(), consent: 'true' });
  assert.equal(noPhone.status, 400, 'the Google onboarding step requires a mobile number');
  assert.equal(noPhone.body.field, 'phone');
  const done = await api().post('/api/auth/onboarding').set(h).send({ fullName: 'Gita Google', phone: uniquePhone(), collegeId: await collegeId(), consent: 'true' });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  const me = await api().get('/api/communities/unicycle-general').set(h);
  assert.equal(me.body.community.membership.status, 'member', 'auto-joined Unicycle General after onboarding');
  const again = await api().post('/api/auth/google').send({ credential: googleToken({ sub: 'g-new-1', email: 'gita.new@gmail.com' }) });
  assert.equal(again.body.isNew, false);
  assert.equal(again.body.needsOnboarding, false);
  assert.equal(again.body.user.id, r.body.user.id);
  // Password login is impossible for a Google-only account.
  assert.equal((await api().post('/api/auth/login').send({ email: 'gita.new@gmail.com', password: 'anything' })).status, 401);
});

test('existing password account with unverified email is not auto-linked; owner links from Settings', async () => {
  const u = await signup('Linky Person');
  const tok = googleToken({ sub: 'g-link-1', email: u.email });
  const r = await api().post('/api/auth/google').send({ credential: tok });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'link_required');
  assert.equal((await api().post('/api/auth/google/link').set(auth(u)).send({ credential: googleToken({ sub: 'g-link-1', email: 'other@gmail.com' }) })).status, 400, 'email must match');
  const link = await api().post('/api/auth/google/link').set(auth(u)).send({ credential: tok });
  assert.equal(link.status, 200);
  assert.equal((await api().get('/api/auth/google/status').set(auth(u))).body.connected, true);
  const login = await api().post('/api/auth/google').send({ credential: tok });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.id, u.id);
  assert.equal(login.body.isNew, false);
});

test('a Google account cannot be linked to two Unicycle accounts', async () => {
  const u = await signup('Second Linker');
  const r = await api().post('/api/auth/google/link').set(auth(u)).send({ credential: googleToken({ sub: 'g-link-1', email: u.email }) });
  assert.equal(r.status, 409);
});

test('suspended users cannot sign in with Google', async () => {
  const r = await api().post('/api/auth/google').send({ credential: googleToken({ sub: 'g-susp', email: 'susp@gmail.com' }) });
  await db().query('UPDATE users SET is_suspended = 1 WHERE id = ?', [r.body.user.id]);
  assert.equal((await api().post('/api/auth/google').send({ credential: googleToken({ sub: 'g-susp', email: 'susp@gmail.com' }) })).status, 403);
});

test('reports not configured when GOOGLE_CLIENT_ID is unset', async () => {
  const saved = process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_ID;
  const r = await api().post('/api/auth/google').send({ credential: googleToken() });
  assert.equal(r.status, 503);
  assert.equal(r.body.code, 'google_not_configured');
  assert.equal((await api().get('/api/platform/status')).body.googleClientId, null);
  process.env.GOOGLE_CLIENT_ID = saved;
});
