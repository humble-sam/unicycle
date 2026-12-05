# Unicycle

Mobile-first student platform for India: open communities (anyone can join any college's or city's community) with
posts and one WhatsApp-style group chat each, a unified Messages inbox (1:1 DMs + the group chats of joined
communities), a campus marketplace scoped by college and city (including flats, rooms and PG), and freelancing (tasks
and freelancer profiles). Every post, comment, message, task and profile can be anonymous — under the user's one
permanent anonymous name — or under their name; identities are never paired in any API, notification or realtime
event, and the mandatory mobile number is never shown to anyone.

**Stack:** React 18 · TypeScript · Vite · React Router · Tailwind · TanStack Query · Lucide (frontend) — Node.js ·
Express (CommonJS) · MariaDB/MySQL (mysql2) · JWT · bcryptjs · express-validator · `ws` (backend).

```
src/                      React app (pages/, components/, lib/platform = community API client, i18n/)
server/src/app.js         Express app (marketplace routes + /api platform modules)
server/src/index.js       Process entry: HTTP server + WebSocket (/ws) + background jobs
server/src/modules/       Community platform, one folder per feature (communities, posts, chat, realtime, ...)
server/database/          migrate.js, numbered migrations, seed-demo.js
server/tests/             node:test unit + integration suites
e2e/smoke.mjs             Two-browser end-to-end smoke test
e2e/ui-audit.mjs          Mobile UI audit (5 widths × 2 themes, overflow + bottom-nav checks, screenshots → docs/ui-qa/)
docs/                     Audit, architecture, deployment, rollback, decisions, demo script
```

## Run it locally

Prerequisites: Node 20 or 22, MariaDB 10.6+ (production runs 11.8) or MySQL 8, Chrome/Edge for the E2E test.

```bash
# 1. Install
npm install                       # also installs server deps (postinstall)

# 2. Database
mysql -u root -e "CREATE DATABASE unicycle CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
mysql -u root unicycle < server/tests/fixtures/base-schema.sql   # marketplace tables (fresh install only)
cp server/.env.example server/.env                               # fill DB_* and JWT secrets
npm --prefix server run migrate                                  # community platform tables (idempotent)

# 3. Optional demo data (local development only; refuses to run in production)
DEMO_MODE=true DEMO_PASSWORD=demo-pass-2026 npm --prefix server run seed:demo

# 4. Run (two terminals)
npm --prefix server start         # API on :3000 (+ WebSocket at /ws)
npm run dev                       # app on :8080
```

Open http://localhost:8080 and sign up with a college from the list (cities and colleges are seeded by migration 010).
`npm run build` and open http://localhost:3000 to use the API-served production build instead.

## Test

```bash
npm --prefix server test          # 136 tests: open joining + auto-join, phone/onboarding, single alias, identity +
                                  # phone leak scan, inbox + group chats, DMs, flats, listing delete/sold, admin
                                  # delete, freelancer profiles, tasks, admin permission matrix, posting snapshot
node e2e/smoke.mjs http://localhost:3000   # two-browser mobile smoke test against a running build (11 steps)
node e2e/ui-audit.mjs http://localhost:3000 docs/ui-qa/after   # mobile UI audit (fails on overflow / missing nav)
npx tsc -p tsconfig.app.json --noEmit && npm run build
```

Integration tests rebuild a disposable database named `unicycle_test` (configurable with `TEST_DB_*`); they
refuse to run against any database whose name does not contain `test`.

## Build & deploy

`npm run build` writes `dist/`. Production runs on Hostinger (LiteSpeed + Passenger, Node 22). The full
procedure — backups, migrations, atomic cutover, health checks, rollback — is in `docs/DEPLOYMENT.md` and
`docs/ROLLBACK.md`. Every server change is logged in `docs/SERVER_CHANGELOG.md`.

## Configuration

All configuration is environment variables; see `server/.env.example`. `ALIAS_SECRET` (HMAC key for anonymous
aliases and handles) must be set once in production and never changed; locally it falls back to a value derived from
`JWT_SECRET`. Optional services (push, CAPTCHA, image safety, S3/R2, Google sign-in) can be left unset.
Feature flags (following, karma, college-change cooldown, new-DM limit) live in Admin → Settings.

## Documentation

| Doc | Contents |
|---|---|
| `docs/AUDIT.md` | Existing-app audit, startup-error root cause, bugs fixed |
| `docs/ARCHITECTURE.md` | Modules, realtime design, security model |
| `docs/PERMISSIONS.md` | Roles and the permission matrix |
| `docs/DATABASE.md` | Schema summary, migrations, rollback notes |
| `docs/RANKING.md` · `docs/KARMA.md` · `docs/DISCOVERY.md` | Ranking, karma and recommendation rules |
| `docs/DEPLOYMENT.md` | Hostinger deployment, WebSockets, LiveKit, S3/R2, VAPID, SMTP, CAPTCHA, image safety |
| `docs/REVISION_AUDIT.md` | Round-2 audit: reported bugs, root causes, file map |
| `docs/LATEST_CHANGES_AUDIT.md` | Round-3 audit: recon, root causes, file map and status per change |
| `docs/ui-qa/CHANGES.md` | Mobile UI before/after with screenshots |
| `docs/COLLEGES.md` | Cities, colleges, onboarding, eligibility and scoping rules |
| `docs/ADMIN_AUDIT.md` | Admin page audit and permission matrix |
| `docs/ACCOUNT_DELETION.md` · `docs/LEGAL_PLACEHOLDERS.md` | Deletion behaviour; legal text still to complete |
| `docs/DECISIONS.md` | Assumptions, conflicts and trade-offs |
| `docs/DEMO_SCRIPT.md` | 5–7 minute presentation walkthrough |
| `docs/SECURITY.md` · `docs/ROLLBACK.md` · `docs/SERVER_CHANGELOG.md` | Security notes, restore steps, server log |
