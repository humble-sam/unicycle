#!/bin/bash
# Prepare an uploaded release directory so it can replace public_html. Run ON THE SERVER. Changes nothing live.
#   bash deploy/prepare-release.sh ~/unicycle-releases/r-YYYYMMDD-HHMM
set -euo pipefail
R="${1:?release dir}"
APP=~/domains/unicycle.digital
LIVE="$APP/public_html"
export PATH=/opt/alt/alt-nodejs22/root/bin:$PATH

cd "$R"
[ -f dist/index.html ] || { echo "dist/ missing — upload a built release"; exit 1; }

# Server dependencies (Linux build of sharp etc.)
[ -d server/node_modules ] || (cd server && npm ci --omit=dev --no-audit --no-fund)

# Secrets come from the live server, never from the repo.
cp -p "$LIVE/server/.env.production" server/.env.production
chmod 600 server/.env.production
grep -q '^REALTIME_WEBSOCKET=' server/.env.production || echo 'REALTIME_WEBSOCKET=off' >> server/.env.production
# Round 2: secret for anonymous aliases / opaque handles. Generated once on the server, never printed, then carried
# forward by every later release (each release copies the live env). Must never change once set.
grep -q '^ALIAS_SECRET=' server/.env.production || echo "ALIAS_SECRET=$(openssl rand -hex 32)" >> server/.env.production

# Web root layout expected by LiteSpeed: built index.html + static files at the top, assets symlink, uploads symlink.
cp deploy/htaccess .htaccess
cp dist/index.html index.html
for f in dist/*; do
  b=$(basename "$f")
  [ "$b" = "assets" ] || [ "$b" = "index.html" ] || cp -p "$f" "./$b"
done
rm -rf assets && ln -s dist/assets assets
# Hashed build assets never change: long cache (separate file keeps the root .htaccess simple for LiteSpeed).
printf '<IfModule mod_headers.c>
Header set Cache-Control "public, max-age=31536000, immutable"
</IfModule>
' > dist/assets/.htaccess
rm -rf uploads && ln -s "$APP/storage/uploads" uploads   # absolute: valid both in staging and after the swap
mkdir -p tmp "$APP/storage/platform"

# Syntax + dependency check of the new server code (does not start it).
node -e "require('./server/node_modules/sharp'); require('./server/node_modules/ws');"
for f in $(find server/src -name '*.js'); do node --check "$f"; done
echo "Release prepared: $R"
