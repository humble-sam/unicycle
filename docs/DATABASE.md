# Database

MariaDB 11.8 in production (MySQL 8 compatible). All community-platform changes are **additive**: new tables and
new nullable/defaulted columns on `profiles`. No existing marketplace table is altered destructively, truncated or
dropped. IDs are `CHAR(36)` UUIDs like the existing schema, except high-volume logs (`messages`, `notifications`,
`realtime_events`, `moderation_logs`) which use `BIGINT AUTO_INCREMENT` for cheap ordered pagination.

## Migrations

`server/database/migrate.js` applies `server/database/migrations/NNN_*.sql|.js` in order and records each in
`schema_migrations` (filename + checksum). Every file is safe to re-run (`CREATE TABLE IF NOT EXISTS`,
`ADD COLUMN IF NOT EXISTS`, `INSERT IGNORE`); the runner also refuses SQL files containing `DROP TABLE`, `TRUNCATE`
or `DELETE FROM` on marketplace tables.

```bash
npm --prefix server run migrate:status
npm --prefix server run migrate          # NODE_ENV=production uses server/.env.production
```

| # | File | Adds |
|---|---|---|
| 001 | profiles_social | profile columns (username, bio, banner, city, karma, verified flags, privacy, locale, last_seen) · follows · blocks · badges · user_badges |
| 002 | communities | communities · community_members · community_rules · community_flairs · college_domains · verification_requests · community_invites |
| 003 | posts | posts · post_votes · comments · comment_votes · saved_posts · poll_options · poll_votes |
| 004 | chat | channels · conversations · conversation_members · messages · message_reactions · channel_reads · custom_emojis · voice_participants · realtime_events |
| 005 | moderation_notifications_media_events | reports · moderation_logs · banned_words · notifications · notification_preferences · push_subscriptions · media · events · event_rsvps · site_announcements |
| 006 | init_communities.js | 12 communities with channels, flairs, rules · badges · username backfill · every existing user joins Unicycle General · early-member badge |
| 007 | google_auth | `users.google_sub` (nullable, unique) for Google sign-in |
| 008 | account_deletion | `users.deleted_at` — self-service deletion tombstone (personal data scrubbed, contributions anonymised) |

Verified against a copy of production (2026-10-22): marketplace row counts identical before/after, and re-running
every file (bypassing the tracking table) created no duplicates.

## Entity summary

```
users 1─1 profiles                         users ─< follows >─ users, users ─< blocks >─ users
communities ─< community_members >─ users  communities ─< channels ─< messages >─ users
communities ─< posts >─ users              posts ─< comments (self-ref parent) ─< comment_votes
posts ─< post_votes, poll_options ─< poll_votes, saved_posts
posts.product_id ─> products (existing marketplace listing; no duplicate product table)
conversations ─< conversation_members, conversations ─< messages
messages ─< message_reactions; messages.reply_to_id / thread_root_id / forwarded_from_id ─> messages
reports (post|comment|message|user), moderation_logs, banned_words, notifications, push_subscriptions
media (owner, scope_type/scope_id → post|message|profile|emoji), events ─< event_rsvps, site_announcements
college_domains, verification_requests, community_invites (token hashes only)
```

Key indexes: feed queries use `(community_id, status, created_at|hot_rank|score)`; chat uses `(channel_id, id)` /
`(conversation_id, id)`; notifications `(user_id, id)`; FULLTEXT on posts(title, body), comments(body), messages(body).

## Rollback notes

- Code rollback (directory swap, `docs/ROLLBACK.md`) is enough on its own: the old marketplace code ignores the new
  tables and columns.
- A full schema rollback is not needed and not recommended. If ever required, drop only the new tables listed
  above (`DROP TABLE` in reverse order of the migrations) and leave `profiles` columns in place — they are nullable
  or defaulted and harmless. Remove the `schema_migrations` rows to allow re-applying.
- `server/database/seed-demo.js --remove` deletes all demo accounts and their content (by email domain).
