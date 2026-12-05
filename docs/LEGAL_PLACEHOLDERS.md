# Legal placeholders to complete before launch

The Privacy Policy (`src/pages/PrivacyPage.tsx`, `/privacy`) and Disclaimer (`src/pages/DisclaimerPage.tsx`,
`/disclaimer`) are written for the round-2 product, but some facts only the Unicycle team can supply. They are shown on
the pages as highlighted **[Placeholder: …]** marks, and a banner on both pages says details will be completed before
launch. The admin setting `legal_placeholders_pending` (category `features`) records that this is outstanding.

| Page | Placeholder | Needed |
|---|---|---|
| Privacy | Legal entity name and registered address | Who operates Unicycle |
| Privacy | Privacy contact email | Where people send requests |
| Privacy | Applicable law and process for law-enforcement requests | When identities may be disclosed |
| Privacy | Hosting country / region | Where data is stored |
| Privacy | Backup retention period | How long backups are kept |
| Privacy | Grievance officer name and contact | Indian IT Rules requirement |
| Privacy | Minimum age | Who may use the service |
| Disclaimer | Limitation-of-liability clause, governing law, jurisdiction | Reviewed by counsel |
| Disclaimer | Support / grievance contact | Contact point |

Consent: users accept both documents at signup / onboarding; the version stored is `2026-10-23`
(`CONSENT_VERSION` in `server/src/routes/auth.js`). If the text changes materially, bump the version; the app can then
ask users to re-accept.

When done: replace the `<Placeholder>` elements with the final text, set `legal_placeholders_pending` to `false`.
