# Admin panel audit (revision round 2, change 19)

Audited 2026-10-23 against the round-2 feature set. Frontend: `src/pages/admin/AdminPages.tsx` (+ `AdminLoginPage.tsx`,
`components/admin/AdminLayout.tsx`, `AdminSidebar.tsx`, `AdminUI.tsx`). Backend: `server/src/routes/admin/*` (legacy
marketplace admin) and `server/src/modules/admin/*` (platform admin, mounted at `/api/admin/platform`).
Enforced by `server/tests/admin.test.js` (permission matrix over every route × role, plus behaviour tests).

## Page-by-page result

| Page | Before round 2 | Status now | What changed |
|---|---|---|---|
| Login | works | works | unchanged |
| Dashboard | worked (marketplace-only stats, "revenue potential") | **fixed** | Now platform-wide counts from `/platform/analytics`: users, sign-ups, active, onboarding pending, suspended, posts, comments, messages, listings, tasks, open reports. Counts only. |
| Analytics | worked (communities/posts) | **fixed** | 7/30/90-day series (sign-ups, posts, comments, messages, tasks), users by city/college, listings by scope, tasks by status, per-community activity. No identities. |
| Users | list + detail worked; showed phone/city text | **fixed** | Filters: search, status (active / onboarding pending / suspended / deleted), college. Detail: change college (re-scopes memberships and listings; ignores the user's cooldown), **force re-onboarding** (clears onboarding, bumps `token_version` → signed out), suspend/reactivate, **safe delete** via `profiles/deletion.js` (super admin). No list of a user's posts/comments (they may be anonymous) — counts only. |
| Sellers | worked | **dead → removed** | Folded into Users (listing counts) and Marketplace. Route and API removed. |
| Products → Marketplace | worked, no scope | **fixed** | Filters for status (incl. *unscoped*), city, college, visibility; scope shown on every row; hide/show, flag/unflag, delete (admin). Admins see all listings regardless of scope. |
| Reports | legacy product reports only | **fixed** | Two tabs: community/DM/listing/task reports (`/platform/reports`, author shown as public alias/name, *remove content*, *actioned*, *dismiss*, audited reveal) and legacy listing reports. |
| Moderation | posts list showed real usernames | **fixed** | "Content & logs": posts, comments, chat messages with public author only; remove / restore / approve; ban / timeout by content reference; suspend account (admin); **Reveal author** (admin, reason ≥ 10 chars, logged); moderation log; **reveal log** (super admin). |
| Communities | CRUD; created `#announcements` + flairs; hard delete | **fixed** | Scope type (global / city / college) with city/college pickers; exactly one `#general` chat on create, *Repair chat* if a community has ≠ 1 chat; **archive/unarchive** (no hard delete; Unicycle General can't be archived). |
| Verifications | manual verification queue | **dead → removed** | College-email verification was removed (change 6). Table kept. |
| Domains | college email domains | **dead → removed** | Same reason. Table kept. |
| Channels / flairs | inside community admin | **dead → removed** | One chat per community, no flairs (changes 15, 16). Tables kept. |
| Freelancing | — | **added** | Task list with status/search filters, poster/acceptor shown in their chosen mode, remove with reason (poster sees it) / restore, reveal poster or acceptor (audited), **categories** CRUD/activate, **prohibited-task rules** CRUD/show/hide. |
| Colleges & cities | — | **added** | Colleges: add, rename, activate/deactivate, **needs-review queue** with approve; cities: add, activate/deactivate; delete refused while referenced (users, communities, colleges) — deactivate instead. Cities without a city community are flagged (their students can't sign up). |
| Announcements | worked | works | unchanged API; shown in the home feed. |
| Settings | worked | **fixed** | Round-2 feature flags in category `features`: `feature_follow` (false), `feature_karma` (false), `college_change_cooldown_days` (30), `dm_new_conversations_per_day` (20), `legal_placeholders_pending` (true). Maintenance toggle super-admin only. |
| Activity logs | worked | works | Admin audit trail (`admin_activity_logs`). |
| Admins | worked | works | Super admin only; the last active super admin can't be removed or demoted. |
| Database | read-only table browser | works (super admin) | Overview of allow-listed tables. |
| Follow management, karma/leaderboard controls, group DM management | partly present via settings | **dead → hidden** | Features removed (following, karma UI, group DMs). Data kept. |

Mobile: every page uses stacked rows (no wide tables), ≥ 44px controls, and a drawer sidebar under `lg`; no
page-level horizontal scroll at 360–412px.

## Permission matrix

M = moderator, A = admin, S = super admin. "–" = 401/403 for every role (removed). Users with a normal app token and
requests without a token are rejected everywhere (tested).

| Area | Read | Write |
|---|---|---|
| Auth (`/auth/me`, change password) | M A S | M A S |
| Dashboard charts, top products, engagement | M A S | — |
| Recent users, activity logs | A S | — |
| Users (list, detail, edit, college, re-onboard, suspend, activate) | A S | A S |
| Users: delete account | — | S |
| Products: list, detail, toggle, flag/unflag | M A S | M A S |
| Products: edit, delete | — | A S |
| Legacy listing reports | M A S | M A S |
| Settings (read, edit, bulk) | A S | A S |
| Maintenance toggle, emergency shutdown | — | S |
| Admins, database browser | S | S |
| Communities (list) | M A S | — |
| Communities (create, edit, archive, unarchive, repair chat, member role/ban) | — | A S |
| Cities / colleges (list) | M A S | — |
| Cities / colleges (create, edit, approve, delete-if-unreferenced) | — | A S |
| Reports (community/DM/listing/task): list, resolve | M A S | M A S |
| Content: list, remove/restore/approve, ban/timeout by content | M A S | M A S |
| Suspend account from content | — | A S (checked in handler) |
| **Reveal author** | — | A S (reason ≥ 10 chars, logged first) |
| Reveal log | S | — |
| Moderation log | M A S | — |
| Site-wide banned words | M A S | A S |
| Tasks: list, remove, restore | M A S | M A S |
| Task categories / rules | M A S | A S |
| Announcements | M A S | A S |
| Analytics | M A S | — |
| Removed: `/platform/domains`, `/platform/verifications`, `/platform/communities/:id/members`, `DELETE /platform/communities/:id`, `/sellers` | – | – |

## Identity rules in admin

- Default views (content, reports, tasks, moderation log) never show a user id, username or email next to anonymous
  content: authors are rendered with `identity.publicAuthor` exactly as the public sees them (tested).
- Real identity is only available through **Reveal author** (`POST /platform/reveal`): admin or super admin, mandatory
  reason (≥ 10 characters), written to `moderation_logs` (`reveal_author`, actor, target, reason, community) **before**
  the identity is returned. Community moderators have the same audited action in the app (`POST /api/mod/:slug/reveal`).
- The reveal log lists who looked up what and why — never the revealed identity.
