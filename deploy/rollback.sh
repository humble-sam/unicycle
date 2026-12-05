#!/bin/bash
# Swap back to the previous release (seconds). Run ON THE SERVER.
#   bash deploy/rollback.sh            # uses ~/unicycle-releases/LAST_PREVIOUS
#   bash deploy/rollback.sh <prev-dir>
set -euo pipefail
APP=~/domains/unicycle.digital
PREV="${1:-$(cat ~/unicycle-releases/LAST_PREVIOUS)}"
[ -d "$PREV" ] || { echo "previous release not found: $PREV"; exit 1; }
TS=$(date -u +%Y%m%d-%H%M)
mv "$APP/public_html" "$APP/public_html.rolledback-$TS"
mv "$PREV" "$APP/public_html"
touch "$APP/public_html/tmp/restart.txt"
echo "Rolled back to $PREV (the replaced release is at $APP/public_html.rolledback-$TS)."
echo "Database migrations are additive and stay in place; the previous code ignores the new tables."
