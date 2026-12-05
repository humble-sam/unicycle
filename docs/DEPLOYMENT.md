# Deployment

## Production host (verified 2026-10-22)

Hostinger shared hosting · LiteSpeed web server behind Hostinger's CDN (`hcdn`) · Node apps via Passenger
(`/opt/alt/alt-nodejs22`, Node 22.23) · MariaDB 11.8 · app root `~/domains/unicycle.digital/public_html` · uploads in
`~/domains/unicycle.digital/storage/uploads` (marketplace) and `storage/platform` (community media), both outside
the release so swaps never touch user files.

LiteSpeed serves files that exist in `public_html` directly (the built `index.html`, `/assets/*`, top-level statics,
`/uploads/*`); every other request goes to Node (`server/src/index.js`). Restart = `touch public_html/tmp/restart.txt`.

### WebSockets: not available on this plan → long-poll fallback

A `GET /ws` with `Upgrade: websocket` headers reaches Node as a plain HTTP request — the CDN/LiteSpeed layer strips the
upgrade. So production runs with `REALTIME_WEBSOCKET=off`: clients go straight to **HTTP long-polling**
(`/api/realtime/poll`, 25 s waits). Messages, typing, reactions, read receipts and notifications still arrive live
(typically well under a second after the event; worst case the next poll cycle). The UI labels this
"Live (fallback mode)". The two-browser E2E smoke test passes in this mode.

**For true WebSockets** move the Node app to a VPS / Hostinger Cloud/VPS (or any host where you control the proxy)
and proxy upgrades, e.g. nginx:

```nginx
location /ws {
  proxy_pass http://127.0.0.1:3000;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header Host $host;
  proxy_read_timeout 75s;
}
location / { proxy_pass http://127.0.0.1:3000; proxy_set_header Host $host; proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; }
```

then set `REALTIME_WEBSOCKET=on`. No code changes: the realtime layer already works across multiple processes.

## Release procedure

Everything is scripted in `deploy/`. Secrets are never in the release: `prepare-release.sh` copies the live
`server/.env.production`.

```bash
# Local machine
npm ci && npm run build && npm --prefix server test
TS=$(date -u +%Y%m%d-%H%M)
git archive --format=tar HEAD | tar -x -C /tmp/release && cp -r dist /tmp/release/   # tracked files + fresh build
tar czf release-$TS.tgz -C /tmp/release .
ssh -p 65002 u577333243@145.79.212.115 "mkdir -p ~/unicycle-releases/r-$TS && tar xzf - -C ~/unicycle-releases/r-$TS" < release-$TS.tgz

# Server (staging: nothing live changes)
bash ~/unicycle-releases/r-$TS/deploy/prepare-release.sh ~/unicycle-releases/r-$TS

# Server (production — only after approval)
bash ~/unicycle-releases/r-$TS/deploy/cutover.sh ~/unicycle-releases/r-$TS
```

`cutover.sh`: fresh DB dump + app archive → marketplace row counts → **additive** migrations → row counts must match
(aborts otherwise) → atomic swap (`public_html` → `public_html.prev-<ts>`, release → `public_html`) → restart → health
checks (homepage is the built page, `/health`, marketplace API, SPA route, login endpoint, communities API,
long-poll, source files return 403). Any failure **rolls back automatically**. Manual rollback:
`bash deploy/rollback.sh` (seconds) — see `ROLLBACK.md`.

Hostinger's Git auto-deploy (post-merge hook in the old `public_html/.git`) is not used by this procedure. If the
hosting panel is configured to pull from GitHub on push, disable it or point it at a repo containing this code before
pushing, otherwise a push would deploy the old code.

### Web root hardening

The release `.htaccess` (`deploy/htaccess`) returns 403 for `server/`, `src/`, `node_modules/`, `docs/`, `*.log`,
`*.md`, `*.sql`, `package*.json` and similar, and sets CSP + security headers on the LiteSpeed-served `index.html`.
(The previous site exposed its source code, schema and `stderr.log` publicly.)

## Optional services

All optional; unset = feature off and the UI says so. Configure in `server/.env.production`, then restart.

### Google sign-in
1. Google Cloud Console → create/select a project → **Google Auth Platform / OAuth consent screen**: app name
   "Unicycle", support email, authorized domain `unicycle.digital`, scopes `openid email profile` (defaults),
   audience **External**, then **Publish** (otherwise only listed test users can sign in).
2. **Clients → Create client → Web application**. Authorized JavaScript origins: `https://unicycle.digital` and
   `http://localhost:8080`. No redirect URI is needed (popup flow), and there is no client secret to store.
3. Put the Client ID (`…apps.googleusercontent.com`) in `GOOGLE_CLIENT_ID` and restart. The button appears on the
   sign-in page and in Settings → Sign-in methods; it stays hidden while unset.

How accounts are matched: by Google account id; else by email **only if that Unicycle account's email is verified**
(Google-created accounts are). Existing password accounts (emails were never verified by the old app) get
"sign in with your password, then connect Google in Settings" — this prevents pre-registration account takeover.
New Google users are asked to add their college on `/profile`.

### Voice (LiveKit)
Create a LiveKit Cloud project (or self-host LiveKit), then set `LIVEKIT_URL=wss://<project>.livekit.cloud`,
`LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`. The CSP `connect-src` automatically allows the LiveKit host. Tokens are
issued per voice channel after a permission check, last 1 hour and only allow microphone publishing.

### Media on S3 / Cloudflare R2
`STORAGE_PROVIDER=s3`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, and for R2 `S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com`,
`S3_REGION=auto`. Keep the bucket private — files are served through `/api/media/:id` (access-checked); public
post media is redirected to 5-minute signed URLs. Existing local files keep working (each row records its provider).

### Browser push (VAPID)
`npx web-push generate-vapid-keys` → `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:you@domain`.
Users enable push from Settings → Notifications (the permission prompt only appears after that click).

### College-email verification (SMTP)
`SMTP_HOST=smtp.hostinger.com`, `SMTP_PORT=465`, `SMTP_USER`/`SMTP_PASS` (a mailbox such as no-reply@unicycle.digital),
`MAIL_FROM="Unicycle <no-reply@unicycle.digital>"`. Then add domains — see `COLLEGE_DOMAINS.md`.

### GIFs
`GIF_PROVIDER=tenor`, `TENOR_API_KEY` (Google Cloud → Tenor API). Only Tenor/Giphy media hosts are accepted in messages.

### CAPTCHA on signup
`CAPTCHA_PROVIDER=turnstile` (or `hcaptcha`), `CAPTCHA_SITE_KEY`, `CAPTCHA_SECRET`. Note: the existing signup form
does not render a widget yet — enable only together with the widget, or signups will be rejected.

### Image safety
`IMAGE_SAFETY_PROVIDER=sightengine`, `SIGHTENGINE_USER`, `SIGHTENGINE_SECRET`. Fails open on provider errors (logged).

## Capacity notes (1k–10k users)

- Indexed feed/chat/notification queries, pooled connections (10), pagination everywhere, 60 s caches for public
  stats and banned words, compression, immutable asset caching.
- Long-polling holds one request per online tab (25 s). Node handles this asynchronously; if LiteSpeed's Node
  process limits become a bottleneck at peak, the upgrade path is a VPS with WebSockets (above).
- `realtime_events` is pruned hourly (6 h retention).
