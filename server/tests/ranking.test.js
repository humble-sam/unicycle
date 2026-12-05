const test = require('node:test');
const assert = require('node:assert/strict');
const { hotScore, controversialScore, topScore, EPOCH_SECONDS, HOT_DECAY_SECONDS } = require('../src/modules/posts/ranking');

const at = (secondsAfterEpoch) => new Date((EPOCH_SECONDS + secondsAfterEpoch) * 1000);

test('hot: a fresh post with no votes scores its age term only', () => {
  assert.equal(hotScore(0, 0, at(0)), 0);
  assert.equal(hotScore(0, 0, at(HOT_DECAY_SECONDS)), 1);
});

test('hot: 10x net votes is worth exactly one decay period (12.5 h)', () => {
  const older = hotScore(10, 0, at(0));          // log10(10) = 1
  const newer = hotScore(0, 0, at(HOT_DECAY_SECONDS));
  assert.equal(older, newer);
  assert.ok(hotScore(100, 0, at(0)) > hotScore(1, 0, at(HOT_DECAY_SECONDS)));
});

test('hot: net-negative posts sink below neutral ones of the same age', () => {
  assert.ok(hotScore(0, 5, at(1000)) < hotScore(0, 0, at(1000)));
  assert.ok(hotScore(5, 0, at(1000)) > hotScore(0, 0, at(1000)));
});

test('hot: score is monotonic in upvotes and in recency', () => {
  let prev = -Infinity;
  for (let ups = 0; ups < 50; ups++) {
    const s = hotScore(ups, 0, at(5000));
    assert.ok(s >= prev);
    prev = s;
  }
  assert.ok(hotScore(3, 0, at(2000)) > hotScore(3, 0, at(1000)));
});

test('controversial: zero unless both sides have votes', () => {
  assert.equal(controversialScore(10, 0), 0);
  assert.equal(controversialScore(0, 10), 0);
  assert.equal(controversialScore(0, 0), 0);
});

test('controversial: even splits beat lopsided ones at equal volume', () => {
  assert.ok(controversialScore(50, 50) > controversialScore(90, 10));
  assert.equal(controversialScore(50, 50), 100); // 100^(50/50)
  assert.equal(controversialScore(10, 90), controversialScore(90, 10)); // symmetric
});

test('controversial: more votes beat fewer at the same balance', () => {
  assert.ok(controversialScore(100, 100) > controversialScore(10, 10));
});

test('top: plain net score', () => {
  assert.equal(topScore(10, 3), 7);
  assert.equal(topScore(0, 4), -4);
});
