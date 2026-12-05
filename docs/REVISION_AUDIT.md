# Revision Round 2 — audit (2026-10-23)

Recon: live app `~/domains/unicycle.digital/public_html` (release swap layout), Passenger + Node 22, MariaDB 11.8,
WebSockets stripped by the host (long-poll in production). Backup before any change:
`~/backups/unicycle-20261023-0847/` (db 81 KB gz, app 8.4 MB). Production at audit time: 43 users (35 real, 8 demo,
2 via Google), 14 products (3 demo), 18 posts (4 real), 32 messages (12 real), 12 communities.

## Reported bugs — reproduced, root causes

| Bug | Root cause |
|---|---|
| Anonymous posting fails in many communities | `communities.allow_anonymous` was `0` everywhere except Campus Lounge (seed default), and the backend correctly rejected anonymous posts there with `anonymous_disabled`. Fixed by the new identity system: anonymous is available in every community and is the default. |
| Real names on posts | By design of round 1: posts were named unless the author ticked "anonymous", and payloads carried `author.id`, `username`, avatar. Replaced by identity modes with per-community aliases and opaque handles (no user ids/usernames in community payloads). |
| Account deletion failing | Before 2026-10-22 the app had **no deletion at all** while `/privacy` promised it. Round-1 deletion then shipped; testing found a 401-on-wrong-password logout (fixed). This round: `DELETE /api/account`, token-version invalidation, optional content deletion, task cancellation, forced-failure rollback test. |
| Joined state not visible | `JoinButton` swapped "Joined" for "Leave" on `:hover`. On touch screens the hover state sticks after the tap, so right after joining testers saw **Leave**. Also no optimistic update, and list caches weren't all invalidated. |
| Marketplace filters not working | `BrowsePage` keeps a `selectedLocation` ("Within My College / City / All") but **never sends it** to the API; products only carried a free-text `college`, so scoping was impossible; no price/condition filters existed server-side. |
| (found in audit) realtime publish failures | `stderr.log`: `CONSTRAINT realtime_events.payload failed`. Notification bodies were truncated with `.slice()`, which can split an emoji surrogate pair; MariaDB's `JSON_VALID` rejects lone surrogates. |

## File map per change (as built)

| # | Change | Main files |
|---|---|---|
| 1 | Mobile guest landing, PWA basics | `src/pages/MobileLanding.tsx`, `src/pages/Index.tsx` (renders it below 768 px), `components/shell/MobileTabBar.tsx` (guest tab bar), `components/auth/LoginSheet.tsx`, `server/src/modules/discovery/routes.js` (`GET /api/landing`), `public/manifest.webmanifest`, icons, `index.html` |
| 2, 13 | Joined / Everything, New / Trending | `src/pages/HomeFeedPage.tsx`, `components/platform/Feed.tsx`, `server/src/modules/posts/routes.js`, `docs/RANKING.md` |
| 3 | Demo data removal | `server/database/demo-cleanup.js` (dry run / apply), `seed-demo.js` (refuses in production) |
| 4 | Mandatory college, onboarding | `server/src/routes/auth.js`, `routes/account.js`, `routes/colleges.js`, `modules/core/session.js`, `modules/colleges/*`, `src/pages/AuthPage.tsx`, `OnboardingPage.tsx`, `components/auth/CollegePicker.tsx`, `App.tsx` (OnboardingGate) |
| 5, 6 | Eligibility, no email verification | `modules/communities/eligibility.js`, `access.js`, `communities/routes.js`, migrations `009`/`010` |
| 7, 8 | Profile tabs, no avatar dropdown, Settings | `src/pages/MePage.tsx`, `SettingsPage.tsx`, `components/shell/Controls.tsx` (`ProfileAvatarLink`), `Header.tsx`, `modules/profiles/routes.js` (`/api/me/*`) |
| 9 | DMs: 1:1, anonymous, requests, reveal | `modules/chat/dms.js`, `chat/messages.js`, `src/pages/MessagesPage.tsx`, `components/dm/StartChatButton.tsx` |
| 10 | Marketplace scope + filters + New listing | `server/src/routes/products.js`, `routes/wishlist.js`, `modules/marketplace/scope.js`, `src/pages/BrowsePage.tsx`, `SellPage.tsx`, `ProductDetailPage.tsx`, `components/market/WishlistGrid.tsx` |
| 11 | Bottom nav (Home, Freelancing, Marketplace, Messages, Profile); `/explore` redirect | `components/shell/nav.ts`, `MobileTabBar.tsx`, `App.tsx` |
| 12 | Freelancing task marketplace | `modules/tasks/*`, `src/pages/FreelancingPage.tsx`, `NewTaskPage.tsx`, `TaskDetailPage.tsx`, `components/tasks/TaskCard.tsx` |
| 14 | No media in communities | `modules/posts/routes.js`, `chat/messages.js` (`assertTextOnly`), `modules/storage/routes.js` (`POST /api/media` → 410) |
| 15 | One WhatsApp-style chat | `modules/chat/channels.js`, `src/pages/community/CommunityChat.tsx`, `components/chat/ChatThread.tsx`, `useChat.ts` |
| 16 | No post filters / flairs | `Feed.tsx`, `community/SubmitPage.tsx`, `CommunityPosts.tsx`, `PostCard.tsx` |
| 17, 18 | Counts only, aliases, no identity mapping | `modules/identity/index.js`, `posts/service.js`, `posts/comments.js`, `chat/*`, `notifications/*`, `realtime/typing.js`, `events/routes.js`, `discovery/routes.js`, `moderation/routes.js` (audited reveal), `components/identity/*`, `server/tests/identity-leak.test.js` |
| 19 | Admin panel | `modules/admin/*`, `routes/admin/*`, `src/pages/admin/AdminPages.tsx`, `components/admin/*`, `docs/ADMIN_AUDIT.md`, `server/tests/admin.test.js` |
| 20 | Carried over: no following, Community Chat rename, joined state, legal pages, deletion | `profiles/routes.js` (`/api/users/*` → 404), migration 010 + `community_slug_redirects`, `components/platform/community.tsx` (optimistic join, no hover swap), `PrivacyPage.tsx`, `DisclaimerPage.tsx`, `components/LegalLayout.tsx`, `profiles/deletion.js`, `docs/ACCOUNT_DELETION.md` |

## Verification (local, 2026-10-23)

- `npm --prefix server test`: **117 passed, 0 failed** (incl. the identity-leak scan, which was mutation-checked: it
  fails when a user id is injected into author objects).
- `node e2e/smoke.mjs http://127.0.0.1:3000`: **11/11 steps** on a mobile viewport (signup → Everything → join →
  anonymous post → vote + comment → realtime chat between two sessions → DM from post via Requests → task → marketplace
  filter → report).
- Type-check clean; production build OK. Screenshots at 360/390/412/768 px (light + dark); no horizontal overflow on
  the guest home.
- Lighthouse (mobile, guest home, local production build): Performance 90, Accessibility 100, Best practices 100,
  CLS 0. To be re-measured on production after cutover (the CDN challenge page can affect headless runs).
- Migrations 009/010 applied to a copy of the 2026-10-23 production dump on MariaDB 11.8.9.
- Bug found while testing: concurrent signups deadlocked / hit MariaDB 11.8 snapshot-isolation errors (fixed: ordered
  row locks + READ COMMITTED; see DECISIONS.md).
- Realtime chat verified locally only; production long-poll to be re-verified after cutover.
