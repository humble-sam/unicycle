# Rollback

## Fast path (release swap, seconds)

Every cutover keeps the previous release next to the live one:

```bash
bash ~/domains/unicycle.digital/public_html/deploy/rollback.sh      # swaps back to the path in ~/unicycle-releases/LAST_PREVIOUS
```

The database needs no rollback: migrations are additive and the previous code ignores the new tables/columns.
`deploy/cutover.sh` performs this swap automatically if any post-cutover health check fails.

## Full restore from backup (only if data itself must be restored)

## Backups

| Taken (UTC) | Location on server | Contents |
|---|---|---|
| 2026-10-22 12:34 | `~/backups/unicycle-20261022-1234/` | `db.sql.gz` (full mysqldump), `app.tgz` (`public_html` + `storage`, no `node_modules`), `rowcounts.txt` |

Baseline row counts: users 31, profiles 31, products 11, wishlist 3, admins 1,
system_settings 13, analytics_events 1036, admin_activity_logs 27; all other tables 0.

## Restore the database

Run on the server. The password is read from the live env file, never typed or printed.

```bash
B=~/backups/unicycle-20261022-1234
ENVF=~/domains/unicycle.digital/public_html/server/.env.production
get(){ sed -n "s/^$1=//p" "$ENVF" | tr -d '\r'; }
export MYSQL_PWD="$(get DB_PASSWORD)"
gunzip -c "$B/db.sql.gz" | mysql -h "$(get DB_HOST)" -u "$(get DB_USER)" "$(get DB_NAME)"
unset MYSQL_PWD
```

The dump contains `DROP TABLE IF EXISTS` + `CREATE TABLE` for the original tables only. Tables added
by later migrations are not removed by this restore; drop them explicitly if a full revert is needed
(list them from `server/database/migrations/`).

## Restore the application files

```bash
B=~/backups/unicycle-20261022-1234
cd ~/domains/unicycle.digital
mv public_html public_html.failed-$(date -u +%Y%m%d-%H%M)
tar xzf "$B/app.tgz"                      # recreates public_html/ and storage/
cd public_html && npm install --omit=dev --prefix server   # node_modules were not backed up
touch tmp/restart.txt                      # Passenger restart
```

`storage/` is also recreated by the tar; if uploads were added after the backup, extract to a temp
dir and copy `public_html` only, leaving the live `storage/` in place.

## Verify

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://unicycle.digital/
curl -s https://unicycle.digital/api/products | head -c 200
```

## Round 2 (2026-10-23)

Migrations `009_round2_schema.sql` and `010_round2_data.js` are additive: new tables (`cities`, `colleges`,
`identity_aliases`, `tasks`, `task_categories`, `task_rules`, `community_slug_redirects`) and new nullable/defaulted
columns. No table or column is dropped. Data steps in 010 (recorded so they can be reversed by hand if ever needed):

| Step | Reverse |
|---|---|
| `campus-lounge` renamed to `community-chat` (+ redirect row) | `UPDATE communities SET slug='campus-lounge', name='Campus Lounge' WHERE slug='community-chat'` |
| `freelancing` community archived (`archived_at`) | `UPDATE communities SET archived_at=NULL WHERE slug='freelancing'` |
| All non-general channels archived (`channels.archived_at`) | `UPDATE channels SET archived_at=NULL` |
| `allow_anonymous=1` everywhere | previous values are in the pre-cutover backup |
| Users mapped to colleges by exact legacy strings; ineligible memberships removed | memberships are in the pre-cutover backup (`community_members`) |
| Group DMs set `read_only=1` | `UPDATE conversations SET read_only=0` |
| Feature flags inserted into `system_settings` (category `features`) | `DELETE FROM system_settings WHERE category='features'` |

The **code** rollback is the usual release swap (`deploy/rollback.sh`). Round-1 code runs against the round-2 schema
(it ignores the new tables/columns), so a code rollback does not need a database restore. `ALIAS_SECRET` added to
`.env.production` is harmless for the old code and must be kept for later releases.

Demo-data deletion (if approved) is not reversible except from the backup taken immediately before it.
