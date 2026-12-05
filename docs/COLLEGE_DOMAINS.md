# College email domains — configure before launch

Instant verification for university communities needs **both**:

1. **SMTP** configured in `server/.env.production` (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`) —
   a Hostinger mailbox works (`smtp.hostinger.com`, port 465). Until then the verification dialog says email
   verification isn't configured and offers manual review.
2. **Domains** added in Admin → College domains (stored in `college_domains`). The table is **empty by default** —
   no domain has been guessed or invented.

Subdomains are accepted automatically (a domain `example.ac.in` also matches `cse.example.ac.in`).

## Domains to confirm with each institution

Confirm the exact student email domain with the institution (or from a real student address) before adding it.
Do not add a domain used by staff only, or a public provider (gmail.com etc.).

| Community | Institution | Student email domain | Status |
|---|---|---|---|
| IIIT Bhopal | Indian Institute of Information Technology, Bhopal | _to confirm_ | not configured |
| Lucknow University | University of Lucknow | _to confirm_ | not configured |
| Gorakhpur University | Deen Dayal Upadhyaya Gorakhpur University | _to confirm_ | not configured |

Until a domain is configured, students can still join through **manual review**: they submit a short note, and a
community moderator or platform admin approves or rejects it (Admin → Verification, or the community's Mod tools).
Approval grants membership, the verified-student badge and `profiles.is_verified_student`.
