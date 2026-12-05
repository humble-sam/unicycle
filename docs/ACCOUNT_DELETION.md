# Account deletion

## How users delete their account

Profile → gear icon → Settings → **Delete account**. They type `DELETE` and confirm with their password (or with
Google if they only ever signed in with Google). Optionally they tick **"Also remove my posts and comments from view"**.

API: `DELETE /api/account` `{ confirm: "DELETE", password | googleCredential, deleteContent?: boolean }`
(`DELETE /api/auth/account` is kept as an alias). A wrong password returns **403** (not 401, so the app does not sign
the user out on a typo). Rate limited (10/hour).

## What happens (one database transaction — `server/src/modules/profiles/deletion.js`)

| Data | Result |
|---|---|
| Email, password, Google link | Email replaced by `deleted-<id>@deleted.invalid` (the address can register again), password replaced with an unusable value, Google link removed |
| Sessions | `token_version` incremented → every existing token is rejected immediately |
| Profile | Name → "Deleted user"; username, phone, college, city, photo, banner, bio cleared; `college_id`/`city_id` cleared |
| Marketplace listings + photos, wishlist | Deleted (photos removed from disk after commit); posts that linked a listing keep the post without the card |
| Freelancing | Open/accepted tasks they posted → cancelled; tasks they had accepted → reopened |
| Aliases | All `identity_aliases` rows deleted |
| Posts and comments | Default: kept and attributed to **"Deleted user"** (anonymous flag set, alias replaced) so threads stay readable. With *deleteContent*: posts become `[deleted]`, comments `[deleted]` |
| Chat and DM messages | Bodies erased and marked deleted; their reactions removed; the other person keeps the conversation, which shows "Deleted user" |
| Memberships, follows, blocks, saved posts, notifications, push subscriptions, read state, RSVPs, badges | Deleted; community member counts recomputed; upcoming events they hosted cancelled |
| Reports they filed | Kept (moderation records) |
| `users` row | Kept as an anonymous tombstone (`deleted_at`, suspended) so foreign keys stay valid |

If anything fails, the whole transaction rolls back and the user sees "Nothing was changed — please try again".
This is tested with a forced failure (`TEST_FAIL_DELETION=1`, `server/tests/deletion.test.js`): listings, tasks,
email and the session all survive a failed deletion.

## Admin deletion

Admin → Users → user → **Delete account** (super admin only) uses the same function, with the same
`deleteContent` option. Admins never delete user rows directly.

## Root cause of the reported "deletion failing"

Before 2026-10-22 there was no deletion feature at all while the Privacy Policy promised one. Round 1 added it; a 401
on a wrong password then logged users out mid-flow (fixed to 403). Round 2 moved it to `DELETE /api/account`, added
token-version invalidation, the content option, task handling and the rollback test.
