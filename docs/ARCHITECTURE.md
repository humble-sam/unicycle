# Architecture

One Express app serves the existing marketplace API, the community platform API and the built frontend. The
platform lives in `server/src/modules/`, one folder per feature, mounted at `/api` after the marketplace routes.

```
server/src/
  app.js                 express app: helmet/CSP, compression, rate limit, marketplace routes, /api platform router, static + SPA fallback
  index.js               http.createServer(app) + WebSocket attach + background jobs (Passenger startup file)
  modules/
    router.js            wires paths; /api/platform/status
    core/                http errors + validation, auth helpers, rate limits, SSRF-safe link previews, mailer, captcha
    communities/         definitions (12 launch communities), access.js (permission core), routes (directory, membership,
                         verification, invites, community-admin tools)
    posts/               ranking.js, service.js (serialization), routes.js (feeds, CRUD, votes, polls, crossposts, mod actions), comments.js
    chat/                messages.js (shared pipeline), channels.js (+ message actions), dms.js, extras.js (GIFs, custom emoji)
    realtime/            bus.js (DB-backed event log), server.js (WebSocket), routes.js (long-poll), authorize.js, presence.js, typing.js
    profiles/            routes (profiles, follow, block, privacy), summary (author projection + anonymity), badges, onboarding, username
    moderation/          routes (reports, mod queue, bans, timeouts, banned words, logs), filter.js, log.js, imageSafety.js
    notifications/       service.js (notify), push.js (Web Push), routes.js
    storage/             providers.js (local | S3/R2), routes.js (upload, authorized serving), signing.js (viewer-bound URLs)
    events/ voice/ discovery/ admin/  events + RSVP, LiveKit adapter, search/explore/leaderboard/stats, platform admin (/api/admin/platform)
    jobs.js              event reminders, voice cleanup, realtime log pruning
```

## Security model

- **Single permission core.** `communities/access.js` derives a viewer's capabilities from (community, membership,
  user) with a pure `computeAccess()` that is unit-tested against the full matrix (`tests/permissions.test.js`).
  Every route that reads or writes community content goes through `requireView`, `requireParticipation`,
  `requireModerator`, `requireCommunityAdmin`, `requireChannelRead/Write`.
- **No leaks through listings.** Feeds, search, explore, profiles and saved posts filter with
  `visibleCommunitySql()` (public & unrestricted, or active member, and not banned). Hidden private communities
  return 404, never 403, so their existence isn't revealed. Notifications for mentions are only sent to users who
  can read the content. Realtime topics are authorized on subscribe and revalidated every 60 s; bans/leaves push
  an `access_revoked` event that drops subscriptions immediately. The integration suite checks each of these paths.
- **Anonymity.** `author_id` is always stored; serializers hide it unless the viewer moderates the community or is
  the author. Anonymous content never appears on profiles, earns no karma (no karma-diff de-anonymisation), and
  notifications it triggers carry no actor.
- **Media.** Uploads are sniffed by content (magic numbers), must match the extension, images are re-encoded (EXIF
  stripped), filenames are UUIDs, files live outside the web root. `/api/media/:id` re-checks what the file is
  attached to on every request. `<img>` tags get short-lived viewer-bound HMAC URLs; realtime broadcasts strip them.
- **Input.** express-validator on every body/param; parameterized SQL only; HTML stripped from all user text and
  rendered client-side by a React-element renderer (no `dangerouslySetInnerHTML`); http(s)-only links.
- **Link previews.** DNS resolved first, private/reserved ranges refused, request pinned to the vetted IP, manual
  redirects re-validated, 4 s / 512 KB limits.
- **Abuse.** Per-user rate limits on posts, comments, votes, messages, reports, uploads, follows, verification;
  banned-word filter (block/flag) site-wide and per community; link limit for accounts under 24 h; optional post
  approval; optional CAPTCHA on signup; optional image-safety provider.

## Realtime

WebSockets may not be available on shared hosting, so delivery does not depend on them:

1. Every event is appended to `realtime_events` (and emitted in-process immediately).
2. Each Node process tails the table by id (~0.7 s), so events from other processes are delivered too.
3. Clients connect to `/ws` (token sent in the first frame, never in the URL). If that fails twice they switch to
   `GET /api/realtime/poll` long-polling (25 s waits), which reads the same log. The UI shows the transport
   ("Live" / "Live (fallback mode)").
4. Presence is `profiles.last_seen_at` (written at most every 45 s per user), so it is correct across processes.
5. Old events are pruned hourly (kept 6 h).

## Frontend

- `src/lib/platform/` — typed API client, realtime client (WS → long-poll fallback, ref-counted subscriptions), hooks.
- `src/components/shell/` — header, sidebar, mobile tab bar, cloud illustrations; `src/components/platform/` — posts,
  feed, comments, community UI; `src/components/chat/` — chat engine (`useChat`), message list, composer, voice.
- All platform routes are code-split. The homepage hero is prerendered in `index.html` for a fast first paint.
- Design tokens are CSS variables in `src/index.css` (light + dark), exposed to Tailwind in `tailwind.config.ts`.
