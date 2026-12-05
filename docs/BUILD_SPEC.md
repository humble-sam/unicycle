# PROJECT UNICYCLE — REDESIGN + COMMUNITY & CHAT PLATFORM (FINAL BUILD PROMPT)

## 0. ROLE AND MISSION

Act as a senior full-stack engineer, system architect, database engineer, security engineer, and product designer working together.

Deliver one cohesive, presentable result: **Unicycle**, my existing campus marketplace, redesigned with a premium visual identity inspired by https://www.trajectory.ai/ and expanded with a full Community & Chat Platform, including three Reddit-style chat/community sections.

Do not give me only a plan, mockup, or sample code. Implement directly in the existing project, **apply it on my server over SSH following section 0.5**, run it, test it, and give me a live build I can demo to an audience.

### Inputs (inspect all before changing anything)
1. `unicycle.digital.zip` — the existing full-stack app. This is the source of truth for what exists and must be preserved.
2. `finalise (1).pdf` — the Community & Chat Platform feature specification. This is the source of truth for product scope. Read it fully; where this prompt and the PDF differ, follow the PDF for features and this prompt for visual design and the three chat sections, and list any conflicts you found in `docs/DECISIONS.md`.
3. Design reference: https://www.trajectory.ai/ (open it, scroll it fully, and take screenshots if you have a browser tool; otherwise use the structure described in section 3).
4. Current live site: https://unicycle.digital/ — note: when last checked, this URL showed a "Startup Error Detected" screen instead of the app. Diagnose the cause in the local code (build config, env vars, API base URL, runtime error on boot) and fix it so the production build starts cleanly. Document the root cause.

---

## 0.5 SERVER ACCESS AND DEPLOYMENT (WORK DIRECTLY ON THE LIVE SERVER)

You have SSH access to the production server and must make the changes there directly, not only deliver files for me to upload.

**Connection**
- Host: `145.79.212.115`  Port: `65002`  User: `u577333243`
- The password is **not** written in this prompt. It is provided in the environment variable `UNICYCLE_SSH_PASS` (or via an SSH key/agent if I set one up). If neither is available, stop and ask me; do not guess, brute-force, or look for credentials elsewhere.
- Connect with: `ssh -p 65002 u577333243@145.79.212.115` (use `sshpass -e` with `SSHPASS=$UNICYCLE_SSH_PASS` only if key-based login is unavailable, and never echo or log the password).
- Never write the password, host credentials, DB passwords, or any secret into the repo, docs, logs, commit history, shell history, or command output. Read DB credentials from the server's existing `.env` on the server itself.

**Safe-deployment protocol (mandatory, in this order)**
1. **Recon, read-only first.** Locate the live app (likely under `~/domains/unicycle.digital/public_html/`; verify, don't assume). Record Node version, how the backend is run (PM2, Passenger, cron, hosting panel Node app), where the built frontend is served from, the web server config, and the DB name and host from the server `.env`. Check free disk space and whether WebSockets are supported on this hosting plan.
2. **Backups before any change.** Create timestamped backups on the server: a full copy of the app directory (excluding `node_modules`) and a `mysqldump` of the database (`~/backups/unicycle-YYYYMMDD-HHMM/`). Verify the backups are non-empty. Write the exact restore commands to `docs/ROLLBACK.md`.
3. **Develop in a copy, not in place.** Work in a staging directory on the server (for example `~/unicycle-staging/`) with a separate staging database (for example `unicycle_staging`, created from a dump of production), a separate `.env`, and a different port. Build and test there first. If the hosting plan cannot create a second database, say so, and use a local clone of the code plus an additive-only migration tested on a dump instead.
4. **Additive migrations only on production**, run inside transactions where MySQL allows, only after they pass on staging. Never `DROP`, `TRUNCATE`, or `DELETE` existing user/product data. Print row counts of key marketplace tables before and after and confirm they match.
5. **Cut over atomically.** Build the frontend on staging, then switch by swapping directories or symlinks so the change is reversible in seconds. Restart the backend with the process manager, then run health checks (homepage loads, login works, marketplace listing page loads, an API health endpoint returns OK, WebSocket handshake succeeds).
6. **Rollback ready.** If any health check fails, roll back immediately using the backup and report what failed.
7. **Do not touch** anything outside the Unicycle app directories and its database: no changes to other sites, cron jobs, mail settings, DNS, or hosting-panel settings unless I explicitly approve.
8. Do not run destructive or risky commands (`rm -rf` outside the build/staging directories you created, `chmod -R 777`, disabling security headers or firewalls, installing global packages, `git push --force`) and do not exfiltrate server data. Prefer exact, narrow commands over wildcards.
9. **Pause for approval** before the first production cutover. Show me a summary: what will change, backups taken, staging test results, and the rollback command. Continue only after I say go.
10. Keep a running log of every command that changed server state in `docs/SERVER_CHANGELOG.md` (timestamp, command, purpose, result), with secrets redacted.

**Shared-hosting realities to handle explicitly**
- If the plan does not allow long-running Node processes or WebSockets, tell me clearly, then implement real-time chat with the best supported option (for example a Node app via the hosting panel, or a documented fallback such as SSE/long-polling clearly labeled as a fallback) and document what would be needed for full WebSocket support (VPS or reverse-proxy settings). Do not claim real-time works until it is verified on the server.
- Respect memory/CPU/process limits when building on the server (run builds with limited memory; if the build fails due to limits, build locally and upload the `dist` output).

---

## 1. NON-NEGOTIABLE RULES

**Preserve the marketplace.** No rewrite, no new framework (no Next.js, NestJS, MongoDB, Postgres). Keep React 18 + TypeScript + Vite + React Router + Tailwind + TanStack Query + Lucide on the frontend; Node + Express (CommonJS) + MySQL/MariaDB (mysql2) + JWT + bcryptjs + express-validator on the backend. Reuse existing auth, users, DB connection, middleware, upload code, and components. Do not create duplicate user accounts. Do not remove or break existing routes. Marketplace listings, cart/contact flows, admin, and auth must keep working exactly as before, now with the new look.

**Database safety.** Additive migrations only, numbered and idempotent, with indexes, foreign keys, unique constraints, and transactions. Never truncate or drop existing user/product data. Seeds must be re-runnable. Document migration order and rollback notes.

**Security.** Enforce authorization on the backend for every privileged action (never rely on hidden buttons). Parameterized SQL only. Validate bodies, queries, and path params. Sanitize user content. Rate limit. No secrets in the repo; everything via `.env` with a committed `.env.example`. Private-community content must not leak through feeds, search, message APIs, notifications, or any alternate endpoint. Never expose internal errors.

**Honesty.** No fake buttons or fake interactions. If an external service (voice, push, S3, image-safety, CAPTCHA) is not configured, the UI must say so plainly and the rest of the app must keep working. Do not invent official college email domains; make them configurable and list which must be set before launch. Do not mark a feature complete just because its UI exists.

**Modularity.** Keep moderation, chat, voice, storage, notifications, and communities in separate modules. No giant route files.

---

## 2. THE THREE CHAT SECTIONS (top-level, Reddit-style)

Add three prominent top-level sections reachable from the main nav and the homepage. Each is a community in the same community engine (do not build three separate systems) with its own theme accent, rules, flairs, channels, and landing page. Each combines a Reddit-style post feed (sorting, voting, threaded comments) with Discord-style real-time channels.

1. **Freelancing** — students offer and find gigs: design, dev, content, tutoring, video editing, etc.
   - Post types/flairs: `Offering`, `Hiring`, `Collab`, `Portfolio`, `Question`.
   - Structured gig post fields: title, description, category, budget range (INR, optional), deadline, skills tags, contact via in-app DM.
   - Channels: `#general`, `#hiring`, `#portfolio-review`, `#collabs`, `#help`.
   - Rules page prominent: no payment collection by Unicycle, scam warnings, report button on every post.

2. **Buy & Sell** — the marketplace's social layer.
   - Must **reuse the existing marketplace listings**, not duplicate them. A post flaired `For Sale` can attach/link an existing product listing and render it as a rich listing card (image, price, condition, seller, verified-student badge). Provide a "Create listing" shortcut that uses the existing listing flow.
   - Flairs: `For Sale`, `Wanted`, `Free`, `Swap`, `Question`.
   - Channels: `#general`, `#electronics`, `#books-notes`, `#hostel-essentials`, `#wanted`.
   - A "Browse marketplace" panel inside the section links to the existing marketplace pages with filters preserved.
   - Safe-meetup tips and report/block controls in every listing thread.

3. **Campus Lounge** *(assumption — I only named two examples; implement this as the third and note in `docs/DECISIONS.md` that it is easy to swap)* — open campus talk: general discussion, memes, events, feedback, and "ask seniors".
   - Flairs: `Question`, `Event`, `Discussion`, `Announcement`, `Feedback`.
   - Channels: `#general`, `#ask-seniors`, `#events`, `#off-topic`, `#feedback`.

All three sections support: public viewing, login-required participation, anonymous posting toggle (configurable per community, rejected by backend when disabled), reporting, moderation, mentions, notifications, and the dark/light theme.

These three live **alongside** the nine communities from the PDF (Unicycle General, Lucknow City, Lucknow University, Bhopal City, IIIT Bhopal, MBA Zone, Skill Zone, Gorakhpur City, Gorakhpur University). Create all twelve via an idempotent initialization migration with default channels. Every registered user auto-joins Unicycle General. Provide a clean "Communities" directory page with type filters (General, City, University, Career, Interest).

---

## 3. REDESIGN: TRAJECTORY-INSPIRED VISUAL SYSTEM

Goal: Unicycle should feel as polished and editorial as trajectory.ai — calm, spacious, premium, with soft sky/cloud imagery and subtle motion — while staying clearly a student product with its own identity. **Do not copy Trajectory's brand assets, logos, images, or text.** Recreate the *feel and structure* with original Unicycle content, illustrations, and copy.

### 3.1 Design language to reproduce
- Light, airy canvas with soft sky/cloud textures and gradients as section backdrops; generous whitespace; large confident headline typography (editorial feel, tight tracking, one expressive display face plus a clean sans for body — pick free fonts and self-host or load via the allowed mechanism).
- Pill-shaped primary buttons, minimal top nav (logo left, 3–4 text links, two CTAs right), sticky with subtle blur on scroll.
- Cards with soft borders, large radii, subtle textured/gradient fills, gentle shadows.
- Scroll-triggered reveal animations, a slow infinite logo/community marquee, a stepped/tabbed "platform" showcase, and a soft parallax cloud layer in the hero. Respect `prefers-reduced-motion`.
- Full dark mode with equal polish (night-sky version of the same system), user-selectable and persisted (and defaulting to system preference).
- Define everything as design tokens (CSS variables + Tailwind theme extension): colors, radii, spacing, shadows, motion durations. Update the existing shared components (Button, Card, Input, Badge, Modal, etc.) to use the tokens so **every existing marketplace page inherits the new look** without functional change.

### 3.2 Homepage structure (mirror trajectory.ai's section rhythm with Unicycle content)

| Trajectory section | Unicycle section (original copy) |
|---|---|
| Hero: "Intelligence in motion" over cloud imagery, subline, two CTAs | Hero: a short original headline about campus life in motion (e.g. "Your campus, in motion."), subline about buy, sell, freelance and connect, CTAs: **Join Unicycle** / **Explore communities**. Animated cloud layer. |
| "Already in Motion" logo marquee | Marquee of the live communities and campuses (IIIT Bhopal, Lucknow, Gorakhpur, MBA Zone, Skill Zone…) rendered as text/pill badges. Only list ones that exist. |
| Three testimonial/use-case blocks with large quotes | Three large "section spotlight" blocks: **Freelancing**, **Buy & Sell**, **Campus Lounge** — each with headline, 1–2 lines, live preview of top posts pulled from the API, and "Enter section" button. Do **not** fabricate testimonials or user quotes; use real data or clearly labeled sample content in seed/demo mode. |
| "The Vision": every product is a living system, numbered signal cards | "Every campus is a living community": numbered cards explaining how the platform works (verified students, real conversations, safe trading). |
| "The Platform": 4-step tabbed showcase (Instrument / Understand / Steer / Learn) with textured cards | 4-step showcase: **Discover → Connect → Trade → Grow**, tabbed or stepper, each with a UI screenshot-style panel built from real components (feed, chat, listing, profile/karma). |
| "Design for trust": 3 icon pillars + badge | Trust section: **Verified students** (college-email verification), **You control your data** (privacy, blocking, anonymity), **Moderated & safe** (reports, mod tools). No fake certifications; no "SOC 2"-style claims. |
| Team logos marquee + funding badge | Replace with a live **community stats strip** (members, posts today, active chats) from real analytics endpoints. Remove any funding/backer idea. |
| "Field Notes" article list | "Latest from the community": trending posts and announcements from the API. |
| Final CTA "Change your trajectory" | Original closing CTA with a **Join Unicycle** button. |
| Footer with cloud imagery, nav, legal, socials | Footer with nav (Marketplace, Communities, Events, Help), legal (Privacy, Terms — create simple pages if missing), and socials only if real links exist in config. |

### 3.3 Logged-in app shell
- Left sidebar (collapsible; bottom tab bar on mobile): Home, Explore, Marketplace, **Freelancing**, **Buy & Sell**, **Campus Lounge**, Communities, Messages, Events, Notifications, Profile.
- Consistent top bar with global search, theme toggle, language toggle (English / Hinglish), notification bell, profile menu.
- The community feed, chat, and marketplace pages share the same shell so the product feels like one app.

### 3.4 Quality bar for the design
- Pixel-polish at 375px, 768px, 1280px, 1920px. No horizontal scroll. Accessible contrast (WCAG AA) in both themes. Visible focus states. Semantic HTML and ARIA for tabs, dialogs, menus.
- Lighthouse targets on the homepage (production build): Performance ≥ 85, Accessibility ≥ 95. Lazy-load imagery, use modern formats, avoid layout shift.
- Create original SVG cloud/sky illustrations (inline SVG or CSS gradients). Do not hotlink or copy Trajectory images.

---

## 4. COMMUNITY & CHAT PLATFORM — FULL SCOPE (from the specification PDF)

Implement everything below end to end (frontend, backend, DB, tests). Where the PDF has more detail, the PDF wins.

### 4.1 Communities, access, membership
- Types: General, City, University, Career, Interest. Visibility: public (viewable by guests, participation requires login) and private (invite/authorized only, never leaked anywhere).
- SuperAdmin can create, edit, configure, delete communities and feature them.
- **University verification:** configurable college email domains per institution (admin UI + DB table, empty by default, documented list of domains to configure before launch); user submits a membership request; email-domain verification with verification status; manual admin approval/rejection workflow for exceptions; verified-student badge; restricted university communities inaccessible without approval.
- **Anonymous posting:** per-community setting; hidden from members; identity retained for moderators/authorized admins; backend rejects when disabled.
- **Invitation links:** unguessable tokens, expiry, revocation, optional usage limits, eligibility checks.

### 4.2 Roles and permissions
SuperAdmin, CommunityAdmin, Moderator, Verified Member/Student, Member, Guest — as defined in the PDF. Map onto the existing role/admin system rather than creating a parallel one. Server-side checks on every privileged operation. Include a permission-matrix test.

### 4.3 Reddit-style discussion
- Post types: text, image, video, link, poll, file/document (PDF, study notes).
- Upvote/downvote (one vote per user per item, changeable/removable, no self-voting, scores updated transactionally), threaded comments, edit/delete own with "edited" indicator, pinned posts, announcements, save/bookmark, shareable URLs, cross-posting, anonymous posting where allowed, reporting posts/comments/users.
- Sorting: **New**, **Hot**, **Top**, **Controversial** with clearly documented, unit-tested formulas (document them in `docs/RANKING.md`).
- Flairs/tags (Question, Event, Job, Notes, Announcement + per-section flairs from section 2), admin-manageable.
- Karma/reputation: server-computed only, never client-supplied; documented in `docs/KARMA.md`.
- Home feed from joined communities; search across posts, comments, communities, users (indexed queries, private content excluded); polls with ≥2 options and one vote per user.

### 4.4 Discord-style real-time chat
- WebSocket architecture (e.g. `ws` or Socket.IO on the existing Express server), authenticated connections, per-channel membership checks on every read and write, persisted history with pagination.
- Features: typing indicators, presence, read receipts, replies, threads, edit/delete, pinned messages, emoji reactions, GIF support (provider configurable, optional), custom emojis/stickers, image/file sharing, voice notes, user/role mentions, channel muting, link previews (with SSRF protection), forwarding, search/filter, notification controls.
- Channels: multiple per community, role-restricted private channels, admins can create/rename/configure/delete.
- Direct messages: 1:1 and group DMs, member lists, history, read state, muting, replies, reactions, privacy controls, **block enforcement**. Use a **follow-based** social model; **no friend requests**.

### 4.5 Voice
Provider-independent WebRTC voice architecture (LiveKit-compatible adapter behind an interface). Room create/join, presence, join/leave lifecycle, mic mute/unmute, permission checks, failure handling, cleanup on disconnect, documented deployment config. If no provider is configured, the UI must clearly show "Voice not configured" — never pretend it works. Video and screen share are out of scope.

### 4.6 Profiles and social
Username, avatar, banner, bio, college, city, badges, karma, post/comment history, followers/following, follow/unfollow, block/unblock, privacy settings, public profile URLs, activity-visibility controls. Blocking affects interactions and DMs.

### 4.7 Moderation and safety
Reports for posts, comments, users, messages; moderation queue with status/review actions; content removal; timeouts; temporary/permanent bans; banned-word filters; spam prevention; link controls; rate limiting; rules pages; optional pre-approval of posts; moderation logs (actor, target, action, reason, timestamp, community); configurable image-safety provider; CAPTCHA/bot protection (configurable, e.g. Turnstile/hCaptcha, optional locally). Implement as separate maintainable modules.

### 4.8 Admin panel
Integrate with the existing admin area: communities CRUD, channels, visibility, anonymity, verification settings, membership requests, user search/management/roles, bans, reports, moderation history, content management, site-wide announcements, featured communities, analytics (active users, posts/day, top communities, user growth, membership growth, message activity).

### 4.9 Discovery and engagement
Explore page, trending posts/communities, recommended communities, top-contributor leaderboard, badges/achievements, events with creation, RSVP, and reminders. Use deterministic, explainable, tested rules (document in `docs/DISCOVERY.md`); no behavioral profiling.

### 4.10 Community-specific features
- University: notes sharing, previous-year papers, notices, club channels, verified-student badges.
- City: local events, room/PG listings, buy-and-sell discussion, local help (reuse marketplace; no duplicate product table).
- MBA Zone: case discussions, interview prep, learning resources.
- Skill Zone: courses/resources, mentorship, project collaboration, job and internship posts.
- Unicycle General: platform news, feedback, general discussion.
Drive these through configuration/flairs/templates on the shared engine, not separate engines.

### 4.11 Notifications
In-app (DMs, replies, mentions, follows, announcements, events/reminders, moderation/membership decisions) with read/unread, mark-as-read, history, deep links, preferences. Browser push via Web Push with explicit user-initiated permission prompt (never on page load), subscription management, documented VAPID config, graceful fallback when unconfigured. No email notifications required.

### 4.12 Media storage
Provider-independent storage abstraction: local disk (dev) and S3-compatible (S3/Cloudflare R2) for prod. Images, video, documents/PDFs, chat attachments, voice notes; size limits; MIME + extension validation; safe filenames; authorized/private access via signed or proxied URLs (never a public static dir for private files); deletion and cleanup. Environment-configured; works with no cloud credentials.

### 4.13 i18n and theming
English + Hinglish-friendly UI strings in organized translation files (no auto-translation of user content); user-selectable persisted dark/light theme applied across marketplace and community pages.

### 4.14 Performance and security
Designed for 1,000–10,000 users: indexes, pagination, efficient feed queries, pooled connections, rate/upload limits, safe rendering (XSS-safe markdown/HTML), secure tokens, transactions, error handling, structured logging, justified caching.

---

## 5. WORKFLOW (follow in order)

0. **Server recon and backups** per section 0.5 (read-only inspection, then backups) before anything else.
1. **Audit.** Map directory structure, routes, auth/JWT, user/profile schema, middleware, admin auth, DB config, uploads, styling, shared components, package manifests. Write a concise file map to `docs/AUDIT.md`. Reproduce and fix the "Startup Error Detected" boot failure first.
2. **Dependencies and conflicts.** Decide what to reuse; note schema constraints, auth conventions, and anything that must be preserved. Do not assume fields exist — inspect the real schema.
3. **Design the data model.** Additive migrations in `server/database/migrations/` with numbered files and an idempotent seed. Document an ERD summary and rollback notes in `docs/DATABASE.md`.
4. **Design system first.** Implement tokens, theme provider, updated shared components, app shell, and the new homepage so the whole site is visually consistent before adding features.
5. **Build backend modules** (communities, membership/verification, posts/comments/votes/polls, feeds/search, chat + WebSocket, DMs, voice adapter, profiles/social, moderation, notifications/push, storage, admin/analytics, events), each with validation, authorization, rate limits, and tests.
6. **Build frontend** for each module on the new design system with loading, empty, success, and error states; responsive; accessible; direct URLs and refresh work (SPA fallback verified).
7. **Build the three sections** (Freelancing, Buy & Sell, Campus Lounge) with marketplace integration for Buy & Sell.
8. **Seed demo data** (clearly labeled demo mode, toggled by env flag, never in production by default): sample users, posts, listings, chat history, events so the presentation looks alive.
9. **Test.** Backend unit/integration tests (auth, permission matrix, private-content leak tests, voting/karma consistency, ranking formulas, anonymous posting, invites, blocking, moderation, uploads validation); WebSocket tests; frontend component tests for critical flows; a smoke/E2E script covering signup → join → post → vote → comment → chat → DM → report → moderate. Run the full marketplace regression (browse, search, create/edit listing, auth, admin).
10. **Build and verify on staging.** `npm run build` passes with zero TypeScript errors; production start works; no console errors on key pages; Lighthouse targets met.
10b. **Deploy to production** using the section 0.5 protocol: ask for my approval, take fresh backups, run additive migrations, cut over atomically, run health checks, and roll back automatically on failure.
11. **Document.** `README.md` (install, env, migrate, seed, run, build, deploy), `.env.example`, `docs/DEPLOYMENT.md` (including WebSocket reverse-proxy config, LiveKit, S3/R2, VAPID, CAPTCHA, image-safety), `docs/COLLEGE_DOMAINS.md` (domains to configure before launch), `docs/DECISIONS.md` (assumptions and conflicts), `docs/DEMO_SCRIPT.md`.

---

## 6. FINAL DELIVERABLES

1. The changes **live on the server** (after my approval), plus the modified full source tree (zip-ready) with no secrets and no `node_modules`.
2. Migrations + idempotent seed + rollback notes.
3. Passing test suite with a short results summary.
4. All documentation listed above, plus `docs/ROLLBACK.md` and `docs/SERVER_CHANGELOG.md`.
5. `docs/DEMO_SCRIPT.md`: a 5–7 minute presentation walkthrough covering the new homepage, the three sections, a live chat between two browser sessions, a marketplace listing shared into Buy & Sell, moderation flow, admin analytics, dark/light toggle, and mobile view.
6. A final report listing: what is complete, what is partial or requires external configuration (voice, push, S3, CAPTCHA, image-safety, college domains), known limitations, and exact commands to run the demo locally.

Be explicit and honest about anything not fully working. Prefer a smaller feature set that works correctly over a larger one that is partly fake.
