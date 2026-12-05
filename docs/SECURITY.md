# Security notes

## 2026-10-22 — Production secrets committed to the public repository

**Finding.** `server/.env.production` was tracked in git (commit `7885451` onward) in the public
repository `github.com/humble-sam/unicycle`. On 2026-10-22 its contents were verified byte-identical
(md5) to the live file on the production server. It contains `DB_PASSWORD` and `JWT_SECRET`.

**Impact.** Anyone with the published `JWT_SECRET` can sign valid JWTs and impersonate any user
(and any admin, if admin tokens use the same secret). The DB password is only usable if the
`127.0.0.1`, so it is not usable remotely — but it must still be treated as compromised.

**Done in this repo.** The file is no longer tracked; `.gitignore` excludes it; `server/.env.example`
documents the keys with placeholder values.

**Admin tokens were exposed too.** `middleware/adminAuth.js` falls back to `JWT_SECRET + '_admin'` when
`JWT_ADMIN_SECRET` is unset (it was), so the leaked secret also allowed forging admin tokens.

**Rotated 2026-10-22 13:32 UTC.** New random `JWT_SECRET` and a separate `JWT_ADMIN_SECRET` were generated on the
server; tokens signed with the old secrets are verified rejected (see `SERVER_CHANGELOG.md`). All users and admins
had to sign in again once.

**Still required (owner action).**
1. Rotate the MySQL user password in the Hostinger panel, then update `server/.env.production` on the server.
2. Change the SSH/hosting password (it was shared in a chat session) and switch to key-based SSH.
3. Purge the file from GitHub history (e.g. `git filter-repo`) — this rewrites history and needs a
   force push, which must be explicitly approved by the repository owner.

**Deployment caveat.** The server pulls from GitHub via a post-merge hook. Because this commit
removes the file from git, a `git pull` on the server would *delete* the live `.env.production`.
Before deploying any commit after this one, back the file up and restore it after the pull
(or deploy by directory swap per `docs/BUILD_SPEC.md` §0.5, which is the planned approach).
