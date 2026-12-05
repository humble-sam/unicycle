const test = require('node:test');
const assert = require('node:assert/strict');
const { isPrivateIP, vetUrl } = require('../src/modules/core/linkPreview');
const { cleanText, extractMentions, countLinks, isSafeHttpUrl } = require('../src/modules/moderation/filter');
const { isValidUsername, baseUsername } = require('../src/modules/profiles/username');

test('SSRF: private, loopback, link-local and metadata addresses are refused', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '224.0.0.1']) {
    assert.equal(isPrivateIP(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111']) {
    assert.equal(isPrivateIP(ip), false, ip);
  }
});

test('SSRF: URL vetting rejects bad schemes, ports, credentials and internal hosts', async () => {
  for (const url of ['file:///etc/passwd', 'ftp://example.com', 'http://127.0.0.1/', 'http://localhost/', 'http://169.254.169.254/latest/meta-data',
    'http://example.com:8080/', 'http://user:pass@example.com/', 'http://[::1]/', 'http://foo.internal/', 'gopher://x']) {
    assert.equal(await vetUrl(url), null, url);
  }
});

test('cleanText strips tags and control characters and truncates', () => {
  assert.equal(cleanText('<script>alert(1)</script>hi<b>!</b>'), 'alert(1)hi!');
  assert.equal(cleanText('a\u0000b\u0007c'), 'abc');
  assert.equal(cleanText('abcdef', 3), 'abc');
  assert.equal(cleanText(null), null);
});

test('mentions: users and role mentions are extracted, emails are not mentions', () => {
  const m = extractMentions('hey @ansh and @Riya_99, cc @mods — mail me at x@ansh.com');
  assert.deepEqual(m.usernames.sort(), ['ansh', 'riya_99']);
  assert.deepEqual(m.roles, ['moderator']);
});

test('link counting and URL safety', () => {
  assert.equal(countLinks('see https://a.com and http://b.org/x?y=1 ok'), 2);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('https://unicycle.digital'), true);
});

test('usernames: validation and deterministic base generation', () => {
  assert.equal(isValidUsername('ansh_g'), true);
  assert.equal(isValidUsername('Ansh'), false);
  assert.equal(isValidUsername('ab'), false);
  assert.equal(isValidUsername('admin'), false);
  assert.equal(baseUsername('Riya Sharma', 'x'), 'riya_sharma');
  assert.equal(baseUsername('जय', 'abcd-ef12'), 'student_abcdef');
});
