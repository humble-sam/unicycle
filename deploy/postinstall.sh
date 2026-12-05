#!/bin/sh
set -e
npm --prefix server install --omit=dev

# When Hostinger Git auto-deploy (hbuilds) builds into an ephemeral release directory,
# storage/.env.production and storage/uploads live outside hbuilds & public_html.
STORAGE="$HOME/domains/unicycle.digital/storage"
if [ -d "$STORAGE/uploads" ]; then
  if [ -d uploads ] && [ ! -L uploads ]; then rm -rf uploads; fi
  [ -L uploads ] || ln -s "$STORAGE/uploads" uploads
  if [ -f "$STORAGE/.env.production" ] && [ ! -e server/.env.production ]; then
    cp -p "$STORAGE/.env.production" server/.env.production
  fi
  if [ ! -f dist/index.html ]; then
    npm run build
  fi
fi
