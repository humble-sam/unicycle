/**
 * Ranking formulas (documented in docs/RANKING.md, unit-tested in tests/ranking.test.js).
 * All functions are pure; scores are recomputed server-side on every vote.
 */

// Fixed epoch so hot scores are comparable across time: 2026-01-01T00:00:00Z.
const EPOCH_SECONDS = 1767225600;
// One order of magnitude of net votes is worth this many seconds of recency (12.5 hours).
const HOT_DECAY_SECONDS = 45000;

/**
 * Hot: log-scaled net score plus a linear time bonus.
 *   order = log10(max(|ups - downs|, 1))
 *   sign  = sign(ups - downs)
 *   hot   = sign * order + (createdSeconds - EPOCH) / 45000
 * A post needs 10x the net votes to outrank one posted 12.5 hours later.
 */
function hotScore(ups, downs, createdAt) {
  const s = ups - downs;
  const order = Math.log10(Math.max(Math.abs(s), 1));
  const sign = s > 0 ? 1 : s < 0 ? -1 : 0;
  const seconds = Math.floor(new Date(createdAt).getTime() / 1000) - EPOCH_SECONDS;
  return Number((sign * order + seconds / HOT_DECAY_SECONDS).toFixed(7));
}

/**
 * Controversial: high when there are many votes AND they are evenly split.
 *   magnitude = ups + downs
 *   balance   = min(ups, downs) / max(ups, downs)
 *   controversial = magnitude ^ balance          (0 if either side has no votes)
 */
function controversialScore(ups, downs) {
  if (ups <= 0 || downs <= 0) return 0;
  const magnitude = ups + downs;
  const balance = ups > downs ? downs / ups : ups / downs;
  return Math.pow(magnitude, balance);
}

/** Top: plain net score; ties broken by newer first in SQL. */
const topScore = (ups, downs) => ups - downs;

const SORTS = ['hot', 'new', 'top', 'controversial'];
const TOP_WINDOWS = { day: 1, week: 7, month: 30, year: 365, all: null };

/**
 * SQL ORDER BY for a sort (alias p = posts). Controversial is computed in SQL with the same formula.
 * Pinned posts are handled by the caller (they float to the top of community feeds only).
 */
function orderBySql(sort) {
  switch (sort) {
    case 'new':
      return 'p.created_at DESC, p.id DESC';
    case 'top':
      return 'p.score DESC, p.created_at DESC';
    case 'controversial':
      return `CASE WHEN p.upvotes > 0 AND p.downvotes > 0
                THEN POW(p.upvotes + p.downvotes, LEAST(p.upvotes, p.downvotes) / GREATEST(p.upvotes, p.downvotes))
                ELSE 0 END DESC, p.created_at DESC`;
    case 'hot':
    default:
      return 'p.hot_rank DESC, p.created_at DESC';
  }
}

module.exports = { EPOCH_SECONDS, HOT_DECAY_SECONDS, hotScore, controversialScore, topScore, SORTS, TOP_WINDOWS, orderBySql };
