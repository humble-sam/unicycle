# Decisions, assumptions and conflicts

## Inputs

- **The feature PDF (`finalise (1).pdf`) was not available.** The owner confirmed to proceed without it. Scope comes
  from `docs/BUILD_SPEC.md` §2–§4, which restates the PDF's feature list. Where the spec says "as defined in the
  PDF" (e.g. role definitions), the mapping in `PERMISSIONS.md` is our interpretation.
- **`unicycle.digital.zip` was not provided.** The source of truth used instead is the live server's working tree,
  which matched the public GitHub repo `humble-sam/unicycle@7c74969` plus a favicon change (captured in a commit).

## Product

- **Campus Lounge** is the third section (the spec named it as an assumption). It is a normal community row with
  `is_section = 1` and `template = 'lounge'`; swapping it is a data change (rename / re-template / re-flair), no code.
- **One engine for every community.** Sections and the nine platform communities share all code; differences
  (flairs, channels, rules, side panels) are data or `template`-driven panels.
- **University communities are public + restricted**: name, description, rules and moderators are visible to
  everyone (so students can find them); posts, chat, members and events need an approved membership. Fully private
  communities are invite-only and invisible to outsiders (404 everywhere).
- **Public communities auto-join on first action** (post, comment, vote, message) instead of forcing a separate
  Join click. Explicit Join/Leave buttons also exist.
- **Buy & Sell reuses marketplace listings**: posts link `products.id`; only the listing's owner can attach it;
  inactive/flagged listings show "no longer available". No second product table.
- **Payments**: Unicycle never processes payments; the copy says so wherever money is mentioned.
- **The old homepage's category counts (e.g. "245 Electronics") were hard-coded**, not real. The new homepage only
  shows numbers from the API.
- **Karma**: anonymous content earns none (privacy). See `KARMA.md`.
- **Forwarding** copies text and GIFs; attachments are not re-shared outside the chat they were posted in.
- **Video/screen share** in voice rooms: out of scope, as specified (tokens only allow microphone publishing).

## Technical

- **Marketplace routes keep priority.** `/api/reports` already belongs to the marketplace (product reports), so
  community reports live at `/api/reports/community`. `/api/profiles/*` is untouched; social profiles are
  `/api/users/:username`.
- **Admins and users stay separate** (existing design). Platform admin tools are inside the existing admin API at
  `/api/admin/platform`, using the existing admin JWT and roles.
- **Realtime does not depend on WebSockets** (see `ARCHITECTURE.md`): a DB-backed event log + WebSocket with
  automatic long-poll fallback, because Hostinger shared hosting may not proxy WebSocket upgrades. Whether `/ws`
  works on the live host is verified at deployment and recorded in `SERVER_CHANGELOG.md`.
- **Rate limits are in-memory per process**; with several Passenger processes the effective limit scales with
  process count. Acceptable at the target scale; a shared store (Redis) would be the upgrade path.
- **No staging database on this plan**: the hosting MySQL user can only access the production database and cannot
  create another. Per spec §0.5 step 3, migrations were tested on a local MariaDB 11.8.9 (same version) loaded with
  a dump of production; staging of the code itself runs in a separate directory on the server before cutover.
- **Signed media URLs**: `<img>` cannot send auth headers, so private media URLs carry a short-lived HMAC token
  naming the viewer; access is re-checked on every request.
- **Homepage prerender**: the hero is static HTML in `index.html` for first paint; React replaces it.
- **Fonts are self-hosted** (`@fontsource`), removing the Google Fonts request.

## Bugs found in the existing app (fixed)

See `AUDIT.md` → "Bugs found and fixed". Highlights: MariaDB reserved words breaking admin queries, maintenance
mode never taking effect, the Ambassadors page crashing for logged-in users and sending `Bearer null`, the
rate limiter throwing on every proxied request, and production secrets committed to the public repository
(rotated — see `SECURITY.md`).

## Revision round 2 (2026-10-23)

- **Guests see global communities only** and no marketplace listings or tasks (both are scoped to a college/city that
  a guest doesn't have). The mobile landing shows real global content and a sign-up prompt for the marketplace.
- **Existing users mapped by exact college strings only.** Anything blank, ambiguous or outside Lucknow/Bhopal/
  Gorakhpur is left un-onboarded and asked on next login, rather than guessed (docs/COLLEGES.md).
- **Freelancing community archived** (hidden, not deleted, not migrated into tasks) as the spec requires.
- **Pre-existing content keeps its original identity.** Round-1 posts and messages were published under real names;
  they are not retro-anonymised (that would misrepresent what the author chose). New content defaults to anonymous.
- **Listing posts must be published under your name**: a listing card shows the seller, which would unmask an
  anonymous post. The composer locks the mode to real name for listings and explains why.
- **One DM conversation per pair of accounts** (spec). Known limitation: if you contact someone from two different
  contexts (e.g. an anonymous post and their named listing), you land in the same conversation and can infer that both
  are the same person. The spec chose this to avoid one person appearing as two identities; the in-app note about
  guessing applies. Each side's identity in the conversation is fixed at the start (one-way reveal only).
- **DMs are started only from a context** (post, comment, listing, task); the server resolves the recipient, so the
  client never handles another user's id. First contact lands in **Requests**; the sender can send up to 5 messages
  until it's accepted. New conversations are limited per user per day (admin setting, default 20).
- **Handles, not ids.** Every author object is `{handle, name, isAnonymous}`; `handle` is an HMAC per context and per
  mode (and per alias generation), so a user's named and anonymous items in the same community are not linkable. Own
  items are recognised by `isMine` (REST) or by the viewer's own handles (realtime broadcasts are viewer-neutral).
- **Aliases**: HMAC of (context, user, generation, attempt) with `ALIAS_SECRET` (generated on the server at deploy,
  never printed, must never change). Unique per context via a DB constraint; "Get a new alias" bumps the generation.
- **Typing indicators carry only an opaque token**; read receipts in DMs carry the reader's conversation handle.
  Reactions are broadcast as absolute counts per emoji (no user ids).
- **Notifications never store the actor** (`actor_id` is always NULL for new rows); titles never contain real names
  of anonymous actors.
- **Moderation without identities**: moderators ban/time out by content reference; "Reveal author" needs a reason and
  is logged before the identity is returned. Bans list shows reasons and dates with an opaque token, no names.
- **Uploads**: `POST /api/media` answers 410 (no images/video/files/voice in communities or chats). Marketplace photos
  (`/api/products/upload`) and avatars are unaffected; existing media stays readable.
- **Transaction isolation**: pooled connections use READ COMMITTED. MariaDB 11.8 enables `innodb_snapshot_isolation`,
  which made concurrent signups fail with "Record has changed since last read" under REPEATABLE READ; all
  read-modify-write paths already use row locks or conditional updates. Membership counters are now incremented in
  community-id order inside the signup transaction (a full COUNT refresh there deadlocked).
- **Events** stay (reachable from the desktop sidebar and community pages) but never show who hosts or attends —
  counts only.
- **Demo data** is identified only by the seed's marker (`@demo.unicycle.test`). The cleanup tool reports real
  users' rows that hang off demo content ("collateral") before anything is deleted, and keeps real DM conversations a
  demo account started.
