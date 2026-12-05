# Audit — existing Unicycle app (2026-10-22)

Source of truth: `github.com/humble-sam/unicycle` @ `7c74969` (identical to the code on the
production server, apart from a favicon change captured in `ac10782`).

## Hosting

| Item | Value |
|---|---|
| Host | Hostinger shared hosting (`in-mum-web2109`), CloudLinux + CageFS |
| Web server | LiteSpeed, fronted by Hostinger CDN (`hcdn`, has a bot-check challenge) |
| Node | Passenger, `/opt/alt/alt-nodejs22/root/bin/node`, startup file `server/src/index.js` (`.htaccess`) |
| App dir | `~/domains/unicycle.digital/public_html` (a git clone; post-merge hook runs `deploy.sh`) |
| Uploads | `~/domains/unicycle.digital/storage/uploads` symlinked to `public_html/uploads` |
| DB | MariaDB 11.8.9, one database; DB user only granted from `127.0.0.1` and on that one DB (cannot create a staging DB from SSH) |
| Restart | `touch public_html/tmp/restart.txt` |
| Static | LiteSpeed serves existing files in `public_html` (`/`, `/index.html`, `/assets/*`, `/uploads/*`) directly; everything else goes to Node |

## Stack

- Frontend: React 18 + TS + Vite 5 + React Router 6 + Tailwind 3 + shadcn/ui (Radix) + TanStack Query + Lucide. `next-themes` is installed, and `darkMode: ["class"]` plus `.dark` tokens exist in `src/index.css`, but there is no theme toggle.
- Backend: Express 4 (CommonJS), mysql2 pool, JWT (`access_token` in localStorage), bcryptjs, express-validator, helmet, express-rate-limit, multer + sharp + file-type, DOMPurify/jsdom sanitizing.

## File map

```
server/src/index.js              app bootstrap, "safe" route loading, static + SPA fallback
server/src/config/database.js    mysql2 pool
server/src/middleware/           auth.js (JWT users) · adminAuth.js (separate admin JWT, roles super_admin/admin/moderator)
                                 settings.js (system_settings cache, maintenance/api/feature flags)
                                 upload.js (multer→sharp→webp, products/avatars) · sanitize.js
server/src/routes/               auth · products · profiles · wishlist · analytics · reports · ambassadors
server/src/routes/admin/         auth · dashboard · users · sellers · products · reports · admins · settings · database
server/database/*.sql            schema files (no migration runner)
src/pages/                       Index, Browse, ProductDetail, Sell, EditProduct, Dashboard, Profile, Wishlist, Auth,
                                 About, Safety, Terms, Privacy, Ambassadors, Maintenance, NotFound, admin/*
src/lib/api.ts, adminApi.ts      fetch clients · src/lib/constants.ts colleges/cities
```

## Schema (live)

`users`(id CHAR36, email, password_hash, email_verified, is_suspended…) 1:1 `profiles`(full_name, college, phone, avatar_url) ·
`products`(user_id→users, title, price INT, category, `condition`, images JSON, college, is_active, is_flagged…) ·
`wishlist` · `product_reports`(→products, →users, reviewed_by→admins) · `admins` (separate table, role enum) ·
`admin_activity_logs` · `system_settings` · `analytics_events`/`analytics_daily` · `campus_ambassadors`/`ambassador_applications` ·
`refresh_tokens`, `email_verification_tokens`, `password_reset_tokens`.

Row counts at audit: users 31, profiles 31, products 11, wishlist 3, admins 1.

## "Startup Error Detected" — root cause

The server boots fine (`/health` → ok, API answers). The message came from a debug overlay hard-coded in
`index.html`: inline `window.onerror` / `onunhandledrejection` handlers replaced the whole page on **any**
uncaught error or rejected promise, including non-fatal ones and errors thrown by browser extensions.

- On routes served by Node, helmet's CSP (`script-src 'self'`) blocks that inline script, so the overlay never ran.
- `/` is served as a static file by LiteSpeed without that CSP, so the overlay was active on the homepage — where visitors land.
- Real errors that could trigger it: `AmbassadorsPage` called a non-existent `authApi.getStoredUser()` (TypeError for every
  logged-in visitor), `EditProductPage` used `AlertCircle` without importing it (ReferenceError), plus any failed fetch
  surfacing as an unhandled rejection.

Fix: overlay removed; React `ErrorBoundary` shows a friendly recovery page; `public/boot-check.js` (external, CSP-safe)
shows a fallback only if the bundle never mounts; the underlying code errors are fixed.

## Bugs found and fixed

| Bug | Effect | Fix |
|---|---|---|
| Unquoted `condition` in SQL (`admin/users.js`, `admin/sellers.js`) | Admin "user products"/"seller products" queries fail (MariaDB reserved word) | Backtick-quoted |
| Alias `rows` in `admin/database.js` | Admin database stats page fails (reserved word) | Backtick-quoted |
| No `trust proxy` | express-rate-limit throws `ERR_ERL_UNEXPECTED_X_FORWARDED_FOR` on every proxied request (1 MB+ of `stderr.log`) and rate-limits by proxy IP | `app.set('trust proxy', 1)` |
| Settings middleware mounted after routes | Maintenance mode and the API kill-switch never took effect | Mounted before routes |
| Admin bypass used `req.path` under an `/api` mount | Once fixed above, admins would have been locked out during maintenance | Uses `req.originalUrl` |
| `AmbassadorsPage` read `localStorage.token` | Sent `Bearer null` → 403; logged-in users could not see or submit applications | Uses `access_token` |
| `authApi.getStoredUser` missing / `AlertCircle` not imported | Runtime crashes (see above) | Added / imported |
| `/uploads` mounted after SPA catch-all | Missing images returned `index.html` (only visible when Node serves uploads) | Reordered; missing files → 404 |
| Public `/debug/upload-path`, `/health` env dump, error handler echoing `err.message` on 5xx, route-load errors echoed | Information disclosure | Removed / generic messages |
| Unsplash fallback image | Blocked by CSP `img-src 'self'` | Local `/placeholder.svg` |
| `server/.env.production` committed to public repo | Live `JWT_SECRET` + DB password public | Untracked — rotation pending, see `SECURITY.md` |
| Admin role typed as `string` | 4 TypeScript errors | Typed; `tsc` now clean |

## Constraints to respect

- Users and admins are **separate** tables with separate JWTs. Community roles (SuperAdmin, CommunityAdmin, Moderator) must
  map onto this: platform SuperAdmin = `admins.role = 'super_admin'`; community-scoped roles live in a membership table.
- IDs are `CHAR(36)` UUIDs generated in Node (`uuid`). New tables follow the same convention.
- No migration runner exists; schema files were applied by hand. A numbered, idempotent runner is added in `server/database/migrations/`.
- LiteSpeed serves `/` statically from `public_html/index.html`, so CSP headers set by Node do not apply to the homepage.
