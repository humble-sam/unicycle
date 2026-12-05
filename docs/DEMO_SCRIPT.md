# Demo script, round 2 (6–8 minutes, mobile-first)

## Before you present

- Production has no demo data (round 2 removes it). Use two real test accounts at the **same college** (e.g. IIIT
  Bhopal) — create them on the live site with your own email aliases — plus one at another college in the same city
  (e.g. MANIT) and one in another city (e.g. University of Lucknow) to show scoping.
- Phone (or devtools at 390 px) for **A**, a second phone or a private window for **B**. Keep a desktop tab on
  `/admin/login`.

| Time | Show | Say |
|---|---|---|
| 0:00 | Guest home on the phone (`/`) | "Built for phones: compact hero, real communities and posts, a read-only chat preview, and a bottom bar like the app. Gated tabs open a login sheet that brings you back." |
| 0:45 | Sign up as A: college dropdown (grouped by city), consent checkbox; no city or phone | "Your college decides your city and your communities." |
| 1:15 | Home → **Joined** (feed + row of my communities with chat shortcuts) → **Everything** (only eligible communities, Join / Joined ✓) | "You only ever see global communities plus your own city and college. Lucknow content simply doesn't exist for a Bhopal student." |
| 2:00 | Create a post in the college community: the chip says **"Posting anonymously as Calm_Otter_4821"**; switch to name and back; publish | "Anonymous is the default, one tap to use your name, and it can't be changed after publishing." |
| 2:45 | B opens the post: sees the alias only; comments under their name; votes | "Different alias in every community; no profile to click, nothing links the two." |
| 3:15 | Community Chat on both phones: WhatsApp-style bubbles, reply, reaction counts, "Someone is typing…" | "One chat per community, text only, each message anonymous or named." |
| 4:00 | B taps **Message** on A's post → chooses anonymous → first message; A sees it in **Requests**, accepts as real name; banner shows each side's mode; B reveals their name (warning dialog) | "One-to-one only, started from context, each side chooses how they appear, reveal is one-way." |
| 5:00 | Freelancing tab: **+ Post a task** (₹ budget, urgent, identity), B accepts (atomic), status badges, "No payments are handled by Unicycle" | "A task board for the whole city with a college filter." |
| 5:45 | Marketplace: filters in a bottom sheet (scope, price, condition), **+ New listing** button, **My listings** chip; listing detail → **Contact seller** opens a DM | "College-only or city-wide listings; never other cities." |
| 6:30 | Profile: no karma/followers; tabs Posts, Comments (with anonymous labels), Saved, Wishlist; gear → Settings (default identity, college change cooldown, Safety, legal, delete account, sign out) | |
| 7:00 | Admin (desktop): Reports with alias-only previews → **Reveal author** needs a reason → shows in the reveal log; Colleges & cities review queue; Freelancing categories | "Moderation stays possible, and every identity lookup is audited." |

## Talking points if asked

- Anonymity limits: the system never shows the pairing, but people can guess from writing style — the app says so.
- Realtime runs over long-polling on this host (WebSockets are stripped by the CDN); measured ~120–320 ms.
- Everything removed in round 2 (follows, karma UI, group DMs, media in communities) kept its data.
