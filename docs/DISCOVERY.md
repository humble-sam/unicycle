# Discovery rules

Deterministic and explainable (`modules/discovery/routes.js`). No behavioural profiling: nothing about what a
user views or clicks is recorded for recommendations.

| Surface | Rule |
|---|---|
| Trending posts | Highest `hot_rank` among published posts from the last 7 days, restricted to communities the viewer can read. |
| Trending communities | Public communities ordered by `posts_last_7_days × 3 + channel_messages_last_7_days`, then members. |
| Recommended communities | Public communities the viewer hasn't joined (or been banned from), ordered by reason: **Matches your college** (profile college contains the community's institution) → **In your city** (profile city matches) → **Featured by Unicycle** → **Popular** (member count). Guests see featured communities. The reason is shown in the UI. |
| Leaderboard | See `KARMA.md`. |
| Upcoming events | Scheduled events starting in the future, in communities the viewer can read, soonest first. |
| Search | MariaDB FULLTEXT (boolean mode, prefix terms ≥ 3 chars) on posts and comments; LIKE on community names and usernames. Same visibility filter as feeds; blocked users excluded. |
| Home stats strip | Members (non-suspended users), active listings, posts today, distinct chats with a message in the last 24 h. Cached 60 s. |
