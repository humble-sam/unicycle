# Server Changelog

Every command that changed server state goes here: timestamp, command, purpose, result. Secrets are redacted.

| Timestamp | Command | Purpose | Result |
|---|---|---|---|
| 2026-10-22 12:34 UTC | `mkdir -p ~/backups/unicycle-20261022-1234 && chmod 700` | Backup directory | OK |
| 2026-10-22 12:34 UTC | `mysqldump --single-transaction --routines --triggers --no-tablespaces <DB> \| gzip > db.sql.gz` (password via `MYSQL_PWD` read from server `.env.production`, never printed) | Pre-change DB backup | OK, 47 KB, dump completed |
| 2026-10-22 12:34 UTC | `tar czf app.tgz public_html storage` (excluding `node_modules`, `stderr.log`) | Pre-change app + uploads backup | OK, 6.0 MB, 274 files |
| 2026-10-22 12:34 UTC | Exact `COUNT(*)` per table → `rowcounts.txt` | Baseline for migration verification | OK (users 31, profiles 31, products 11, wishlist 3) |
| 2026-10-22 13:32 UTC | `cp -p server/.env.production ~/backups/env-20261022-1332/` | Backup env before secret rotation | OK, 367 bytes, mode 600 |
| 2026-10-22 13:32 UTC | Replaced `JWT_SECRET`, added `JWT_ADMIN_SECRET` (both `openssl rand -hex 48`, generated on the server, never printed); atomic `mv` of a temp file | Rotate secrets leaked via the public repo | OK, fingerprint changed |
| 2026-10-22 13:33 UTC | `touch tmp/restart.txt` | Passenger restart to load new secrets | OK: `/health` ok, `/api/products` 200, homepage 200 |
| 2026-10-22 13:34 UTC | Signed test tokens with the old user/admin secrets and called `/api/auth/me` and `/api/admin/dashboard/stats` | Verify the leaked secrets no longer work | Both rejected (`Invalid token`, `Invalid admin token`) |
| 2026-10-22 14:55 UTC | `mkdir ~/unicycle-releases/r-20261022-1455`, upload + extract release, `npm ci --omit=dev` (server deps) | Staging build outside the live app | OK; native deps (sharp, ws, mysql2) load |
| 2026-10-22 14:56 UTC | `curl` GET `https://unicycle.digital/ws` with Upgrade headers (read-only probe) | Check WebSocket support | Upgrade stripped by CDN/LiteSpeed → long-poll mode in production |
| 2026-10-22 15:01 UTC | Upload release `r-20261022-1500` (commit f363647); reuse node_modules; `deploy/prepare-release.sh` | Prepare release in staging (live untouched) | OK |
| 2026-10-22 15:03 UTC | In-process staging check over a Unix socket (loopback TCP is blocked in the SSH sandbox) | Verify the release boots against the live DB (read-only) | `/health` 200, `/api/products` 200, `/`, `/browse`, `/c/*` 200; community APIs 500 until migrations (expected) |
| 2026-10-22 15:06 UTC | `deploy/cutover.sh ~/unicycle-releases/r-20261022-1500` (approved by owner) | **Production cutover** | Backups `~/backups/unicycle-20261022-1506/`; migrations 001–006 applied; row counts unchanged (users 32, profiles 32, products 11, wishlist 3, admins 1); swap done; 9/9 health checks passed. Previous release: `~/domains/unicycle.digital/public_html.prev-20261022-1506` |
| 2026-10-22 15:07 UTC | External checks: `/`, `/health`, `/api/communities`, `/c/freelancing`, `/browse` 200; `/server/package.json`, `/stderr.log` 403 | Verify live site + web-root hardening | OK — source/log exposure closed |
| 2026-10-22 15:08 UTC | `DEMO_MODE=true node database/seed-demo.js` (production, approved) | Labelled demo data for the presentation | 8 `@demo.unicycle.test` accounts + content; remove with `--remove` |
| 2026-10-22 15:10 UTC | Two demo users: post in a channel while the other long-polls through the CDN (test messages deleted) | Verify realtime on production | 5/5 delivered, 123–323 ms |
| 2026-10-22 15:15 UTC | `deploy/cutover.sh ~/unicycle-releases/r-20261022-1514` (commit 42218d9) | Deploy Google sign-in (hidden until GOOGLE_CLIENT_ID is set) | Backups `~/backups/unicycle-20261022-1515/`; migration 007 applied; row counts unchanged (users 40 incl. 8 demo, products 14 incl. 3 demo); 9/9 health checks passed |
| 2026-10-22 15:26–15:34 UTC | Google Cloud (owner's account, via browser): project `unicycle-512415`, Google Auth Platform (External, published), web client for `https://unicycle.digital` + `http://localhost:8080` | Google sign-in setup | Client ID `935237203670-1ifocfml6htpvvv3u86f085q0lefa8rc.apps.googleusercontent.com`; client secret not used or stored |
| 2026-10-22 15:34 UTC | Backed up `.env.production` to `~/backups/env-20261022-1534/`; added `GOOGLE_CLIENT_ID`; `touch tmp/restart.txt` | Enable Google sign-in | Live: status reports client id, CSP allows GSI |
| 2026-10-22 15:40 UTC | `deploy/cutover.sh ~/unicycle-releases/r-20261022-1540` (commit 16dc9c6) | Deploy account deletion | Backups `~/backups/unicycle-20261022-1540/`; migration 008 applied; row counts unchanged; 9/9 health checks passed |
| 2026-10-22 15:42 UTC | `deploy/cutover.sh ~/unicycle-releases/r-20261022-1542` | Fix: wrong password on delete returns 403 | 9/9 health checks passed |
