#!/bin/bash
# Production cutover with fresh backups, additive migrations, atomic directory swap, health checks and automatic
# rollback. Run ON THE SERVER only after explicit approval.
#   bash deploy/cutover.sh ~/unicycle-releases/r-YYYYMMDD-HHMM
set -euo pipefail
R="${1:?release dir}"
APP=~/domains/unicycle.digital
LIVE="$APP/public_html"
TS=$(date -u +%Y%m%d-%H%M)
B=~/backups/unicycle-$TS
SITE=https://unicycle.digital
export PATH=/opt/alt/alt-nodejs22/root/bin:$PATH
UA="Mozilla/5.0 (UnicycleDeployCheck) Chrome/141"

get(){ sed -n "s/^$1=//p" "$LIVE/server/.env.production" | tr -d '\r'; }
export MYSQL_PWD="$(get DB_PASSWORD)"; DBH="$(get DB_HOST)"; DBU="$(get DB_USER)"; DBN="$(get DB_NAME)"
# Loopback TCP is intermittently blocked in Hostinger SSH sessions: use the local Unix socket for CLI tools and scripts.
SOCK=/var/lib/mysql/mysql.sock
if [ -S "$SOCK" ] && { [ "$DBH" = "127.0.0.1" ] || [ "$DBH" = "localhost" ]; }; then DBH=localhost; export DB_SOCKET="$SOCK"; fi
counts(){ for t in users profiles products wishlist admins product_reports; do printf "%s=%s " "$t" "$(mysql -h "$DBH" -u "$DBU" "$DBN" -N -e "SELECT COUNT(*) FROM $t")"; done; }

echo "== 1. Fresh backups -> $B"
mkdir -p "$B"; chmod 700 "$B"
mysqldump -h "$DBH" -u "$DBU" --single-transaction --routines --triggers --no-tablespaces "$DBN" | gzip > "$B/db.sql.gz"
tar czf "$B/app.tgz" -C "$APP" --exclude=public_html/node_modules --exclude=public_html/server/node_modules --exclude=public_html/stderr.log public_html storage
[ -s "$B/db.sql.gz" ] && [ -s "$B/app.tgz" ] || { echo "backup failed"; exit 1; }
gunzip -c "$B/db.sql.gz" | tail -1
BEFORE="$(counts)"; echo "row counts before: $BEFORE" | tee "$B/rowcounts-before.txt"

echo "== 2. Additive migrations (production DB)"
(cd "$R/server" && NODE_ENV=production node database/migrate.js)
AFTER="$(counts)"; echo "row counts after:  $AFTER" | tee "$B/rowcounts-after.txt"
[ "$BEFORE" = "$AFTER" ] || { echo "ROW COUNTS CHANGED — aborting before cutover"; exit 1; }

echo "== 3. Atomic swap"
cp -p "$LIVE/stderr.log" "$B/stderr.log.pre-cutover" 2>/dev/null || true
mv "$LIVE" "$APP/public_html.prev-$TS"
mv "$R" "$LIVE"
touch "$LIVE/tmp/restart.txt"
echo "$APP/public_html.prev-$TS" > ~/unicycle-releases/LAST_PREVIOUS

rollback(){
  echo "!! Health check failed: $1 — rolling back"
  mv "$LIVE" "$APP/public_html.failed-$TS"
  mv "$APP/public_html.prev-$TS" "$LIVE"
  touch "$LIVE/tmp/restart.txt"
  echo "Rolled back. Failed release kept at $APP/public_html.failed-$TS"
  exit 1
}

echo "== 4. Health checks"
sleep 8
code(){ curl -s -o /dev/null -w "%{http_code}" -A "$UA" -m 30 "$@"; }
for i in 1 2 3 4 5; do [ "$(code "$SITE/health")" = "200" ] && break; sleep 5; done
[ "$(code "$SITE/health")" = "200" ] || rollback "/health"
curl -s -A "$UA" -m 30 "$SITE/health" | grep -q '"status":"ok"' || rollback "/health status not ok"
[ "$(code "$SITE/")" = "200" ] || rollback "homepage"
curl -s -A "$UA" -m 30 "$SITE/" | grep -q 'assets/index-' || rollback "homepage is not the built index.html"
[ "$(code "$SITE/api/products")" = "200" ] || rollback "marketplace listing API"
[ "$(code "$SITE/browse")" = "200" ] || rollback "SPA route /browse"
[ "$(code -X POST -H 'Content-Type: application/json' -d '{"email":"nobody@example.test","password":"x"}' "$SITE/api/auth/login")" = "401" ] || rollback "login endpoint"
[ "$(code "$SITE/api/communities")" = "200" ] || rollback "communities API"
[ "$(code "$SITE/api/colleges")" = "200" ] || rollback "colleges API (round 2)"
[ "$(code "$SITE/api/landing")" = "200" ] || rollback "guest landing API (round 2)"
[ "$(code "$SITE/api/realtime/poll?cursor=0")" = "200" ] || rollback "realtime long-poll"
[ "$(code "$SITE/server/package.json")" = "403" ] || rollback "source files are publicly readable"
echo "All health checks passed."
unset MYSQL_PWD
