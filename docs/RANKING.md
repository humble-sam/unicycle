# Ranking

Implemented in `server/src/modules/posts/ranking.js`, unit-tested in `server/tests/ranking.test.js`. Scores are
recomputed server-side inside the vote transaction; clients never send scores.

## What users see (round 2)

Exactly two sorts, on Home → Joined and on every community page:

| Sort | API value | Formula |
|---|---|---|
| **New** (default) | `sort=new` | `created_at DESC` |
| **Trending** | `sort=trending` | Hot score: `sign(s)·log10(max(|s|,1)) + (t − EPOCH)/45000`, where `s = upvotes − downvotes`, `t` = creation time in seconds, `EPOCH` = 2026-01-01T00:00:00Z. Stored in `posts.hot_rank` (indexed). |

Explained: every 10× in net votes is worth 12.5 hours of recency, so a new post with a few votes beats a day-old post
with slightly more, and heavily down-voted posts sink. Comments affect ranking indirectly (they are shown with the post;
they do not add to `s`). The API still accepts `sort=hot` as a legacy alias of `trending`; `top` and `controversial`
are rejected (400) — the functions stay in `ranking.js` and are still unit-tested.

Community pages show pinned posts first on page one. Comments sort by **Best** (score, then oldest) or **New**.

## Freelancing

Tasks: **New** = `created_at DESC`; **Trending** = most recent activity (`last_activity_at`, bumped by accepts,
releases and withdrawals).
