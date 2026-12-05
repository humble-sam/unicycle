# Roles and permissions

Mapped onto the existing account model — no parallel user system:

| Spec role | Implementation |
|---|---|
| **SuperAdmin** | `admins.role = 'super_admin'` (existing admin table, separate admin JWT). Uses the admin panel: create/delete communities, college domains, everything below. `admin` and `moderator` admin roles get progressively less (see `modules/admin/routes.js`). |
| **CommunityAdmin** | `community_members.role = 'admin'` — settings, channels, flairs, rules, invites, roles, banned words, plus moderator powers. |
| **Moderator** | `community_members.role = 'moderator'` — remove/restore/approve/pin/lock posts and comments, delete messages, pin messages, ban/timeout members below them, review verification requests, see anonymous authors, mod log. |
| **Verified Member/Student** | `community_members.is_verified = 1` (and `profiles.is_verified_student` + badge) — required for restricted (university) communities and `verified`-level channels. |
| **Member** | active `community_members` row. Public, unrestricted communities auto-join on first post/comment/vote/message. |
| **Guest** | not signed in — can read public, unrestricted communities; cannot write anything. |

Suspended users (`users.is_suspended`, existing) are treated as guests by optional auth and rejected by required auth.

## Matrix (enforced in `communities/access.js`, tested in `server/tests/permissions.test.js`)

`see` = know the community exists · `read` = posts, comments, channels · `write` = post/comment/vote/chat ·
`mod` = moderator tools · `manage` = community-admin tools

| Viewer \ community | Public | Public + restricted (university) | Private |
|---|---|---|---|
| Guest | see, read | see (name, rules, mods) | — (404) |
| Signed-in non-member | see, read, write (auto-join) | see | — (404) |
| Pending verification | see, read, write¹ | see | — (404) |
| Member / verified | see, read, write | see, read, write | see, read, write |
| Moderator | + mod | + mod | + mod |
| Community admin | + manage | + manage | + manage |
| Timed out | see, read | see, read | see, read |
| Banned (active ban) | see | see | — (404) |
| Ban expired | as member | as member | as member |

¹ "Pending" only persists in a public, unrestricted community if it used to be restricted; joining is then open.

## Channels

| `min_role` | Read | Write |
|---|---|---|
| member | anyone who can read the community (guests in public communities) | members (auto-join in public) |
| verified | verified members, moderators, admins | same |
| moderator | moderators, admins | same |
| admin | community admins | same |

Announcement channels: read per `min_role`, write requires moderator.

## Platform admin roles (admin panel)

| Action | super_admin | admin | moderator |
|---|---|---|---|
| Delete community, manage college domains | ✓ | | |
| Create/configure/feature communities, assign community roles, announcements, site banned words | ✓ | ✓ | |
| Reports, content removal/restore/approve, verification review, moderation log, analytics | ✓ | ✓ | ✓ |
