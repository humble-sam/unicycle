# Karma and badges

**Karma is server-computed only.** It is never accepted from clients.

- `post_karma` = Σ net votes on the user's non-anonymous posts; `comment_karma` = same for comments.
- Updated in the same transaction as the vote (`applyVote` in `modules/posts/routes.js`), by the delta between the
  old and new vote, so changing or removing a vote is exact. Self-votes are rejected.
- **Anonymous posts and comments earn no karma**, so watching someone's karma change can't reveal what they posted
  anonymously.
- Removing or deleting a post does not claw back karma already earned (matches common practice and avoids
  surprising jumps).
- The integration suite fires concurrent votes and checks `posts.score/upvotes/downvotes` and the author's karma
  against the vote table.

## Badges (`modules/profiles/badges.js`, idempotent awards)

| Badge | Rule |
|---|---|
| Verified student | College email verified, or manual verification approved |
| Early member | Account existed before the community launch (migration 006) |
| First post | Published a first community post |
| Helpful | ≥ 50 comment karma |
| Top contributor | ≥ 250 total karma |
| Trusted seller | ≥ 5 marketplace listings (checked when a listing is created) |

## Leaderboard

Week / month: Σ score of non-anonymous posts and comments **created in the window**. All-time: total karma.
Suspended users are excluded.
