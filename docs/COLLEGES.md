# Cities, colleges and eligibility (round 2, changes 4–6)

## Data

- `cities` (`name`, `slug`, `is_active`) and `colleges` (`city_id`, `name`, `slug`, `is_active`, `needs_review`; unique
  per city). Seeded by migration `010_round2_data.js` from `server/src/modules/colleges/seed-data.js`: Lucknow, Bhopal and
  Gorakhpur with 33 colleges (the Bhopal list comes from the old signup dropdown). Seeded colleges start with
  `needs_review = 1` so an admin can confirm names in **Admin → Colleges & cities → Review queue**.
- `users.college_id` / `users.city_id` (city is always derived from the college — never typed by the user),
  `users.onboarding_completed_at`, `college_changed_at`, `consent_at`, `consent_version`.
- `communities.scope_type` = `global` | `city` | `college`, with `city_id` / `college_id`.
- `products.college_id`, `city_id`, `visibility` (`college` | `city`).

## Signup and onboarding

- Email signup requires name, email, password, a college from the list (`GET /api/colleges`, grouped by city — only
  cities that have a city community are offered) and consent to the Privacy Policy and Disclaimer. No city or phone.
- New Google accounts start un-onboarded. Every API except `/auth/me|logout|onboarding|google*`, `/colleges`,
  `/platform/status` and `/account` answers **403 `ONBOARDING_REQUIRED`** until `POST /api/auth/onboarding` (name,
  college, consent) succeeds; the frontend redirects to `/onboarding`.
- Existing users were mapped by **exact** legacy college strings only (`legacy` list in the seed file). Users whose
  college was blank, ambiguous or in an unsupported city were left un-onboarded and pick their college on next login
  (8 real users on the 2026-10-23 copy). Nobody was guessed into a college.
- Changing college: `PUT /api/account/college`, once per `college_change_cooldown_days` (default 30, admin setting).
  Admins can change it any time and can force re-onboarding.

## Eligibility (single source of truth: `server/src/modules/communities/eligibility.js`)

A user may see and join a community iff it is **global**, or the **city** community of their city, or the **college**
community of their college. Guests see global communities only. Ineligible communities are a plain **404**
everywhere (directory, detail, feeds, search, posts, chat, realtime topics, invites) — never "join first".

On onboarding or a college change the user automatically joins Unicycle General, their city and their college
community; memberships they are no longer eligible for are removed (bans are kept).

## Marketplace scope (`server/src/modules/marketplace/scope.js`)

A buyer sees listings from their own college, plus `visibility = 'city'` listings from their own city. Never other
cities. Applied to lists, search, filters, detail (404), wishlist, listing cards inside posts and DM context chips.
Listings without a college (seller not onboarded) are visible to the owner only. Guests see none.

## Freelancing scope

Tasks are visible to onboarded users in the task's **city** (all colleges, with a college tag and a "My college only"
filter); poster and acceptor always see their own tasks. Other cities get 404.

## Adding a city or college

Admin → Colleges & cities: add the city, add its colleges, then create a **city community** (Admin → Communities, scope
"One city") — the signup list only offers cities that have one. Optionally create college communities (scope "One
college"). A referenced college/city can't be deleted; deactivate it instead.
