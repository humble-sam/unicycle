import { Link } from "react-router-dom";
import { LegalLayout, LegalSection, Placeholder } from "@/components/LegalLayout";

/** Privacy Policy (consent version 2026-11-11; see server/src/routes/auth.js CONSENT_VERSION). */
const PrivacyPage = () => (
  <LegalLayout title="Privacy Policy" updated="11 November 2026">
    <LegalSection title="1. Who we are">
      <p>Unicycle is a student platform for communities, chat, a campus marketplace and small freelancing tasks, operated by <Placeholder>legal entity name and registered address</Placeholder>. Contact: <Placeholder>privacy contact email</Placeholder>.</p>
    </LegalSection>

    <LegalSection title="2. What we collect">
      <ul>
        <li><strong>Account:</strong> your name, email address, password (stored only as a secure hash) or your Google account identifier if you sign in with Google, your college, and the city derived from it.</li>
        <li><strong>Mobile number (required):</strong> an Indian mobile number you give at signup or when completing your profile. <em>Why:</em> account safety, abuse prevention and contacting you about your account. <em>Who sees it:</em> nobody else on Unicycle — it never appears in communities, chats, DMs, search, listings, tasks, freelancer profiles or notifications. You see it masked in Settings. Authorised admins see it masked; showing the full number requires a stated reason and is recorded in an audit log. We do not verify it by SMS at the moment and we never send marketing messages to it.</li>
        <li><strong>College (self-declared):</strong> the college you choose from our list, or — if yours is not listed — the name and city you type under “Other”. Colleges are self-declared and <strong>not verified</strong> (no college-email check). Names typed under “Other” are reviewed by admins and may be added to the list; if so, your account is moved to that college.</li>
        <li><strong>Consent:</strong> when and which version of this policy and the Disclaimer you accepted.</li>
        <li><strong>Content you create:</strong> posts, comments, polls, chat and direct messages, marketplace listings (including listing photos) and freelancing tasks, together with the identity mode you chose for each.</li>
        <li><strong>Technical data:</strong> basic logs (IP address, browser, timestamps) used for security, abuse prevention and rate limiting.</li>
      </ul>
    </LegalSection>

    <LegalSection title="3. Anonymous mode and your anonymous name">
      <p>In communities, chats, DMs, tasks and freelancer profiles you can appear under your anonymous name (for example “Zippy_Camel_7790”) instead of your real name. <strong>Each person has one permanent anonymous name. It is the same everywhere on Unicycle and it never changes.</strong> Other users never see which account is behind it, and our apps and APIs never show your anonymous name together with your real identity.</p>
      <p><strong>Revealing your name in a DM:</strong> because your anonymous name is the same everywhere, revealing your name to someone in a chat tells that person that this anonymous name is you. They can then recognise <em>all</em> posts, comments and messages you have ever written, or will write, under that anonymous name — in every community. A reveal cannot be undone. Unicycle asks you to confirm twice before revealing.</p>
      <p><strong>Please be careful:</strong> people can sometimes guess who is behind an alias from writing style, details you share, or timing. Anonymous mode reduces, but cannot remove, that risk.</p>
      <p>We keep the link between your account and your aliases so that rules can be enforced. Moderators and authorised admins can see the author of anonymous content only through a “Reveal author” action that requires a reason and is recorded in an audit log. We may also disclose information when required by law <Placeholder>applicable law and process for law-enforcement requests</Placeholder>.</p>
    </LegalSection>

    <LegalSection title="4. How we use your information">
      <ul>
        <li>To run the service: show you the communities, listings and tasks for your college and city, deliver messages and notifications.</li>
        <li>To keep the platform safe: moderation, spam and abuse prevention, enforcing bans and blocks.</li>
        <li>To improve Unicycle using aggregate, non-identifying statistics.</li>
      </ul>
      <p>We do not sell your personal data and we do not show third-party advertising based on it.</p>
    </LegalSection>

    <LegalSection title="5. Who can see what">
      <ul>
        <li>Community posts and comments are visible to anyone who can see that community. Every public community — including other colleges’ and cities’ communities — can be seen and joined by any signed-in user, with no verification. A community’s group chat is visible to its members only (members appear as a count, never as a list).</li>
        <li>Marketplace listings show your name and college to buyers in your college (or city, if you choose). Contact happens through Unicycle messages, not your email or phone.</li>
        <li>Your Profile page (your posts, comments, saved items and wishlist) is private to you. There are no public profiles.</li>
      </ul>
    </LegalSection>

    <LegalSection title="6. Storage, security and retention">
      <p>Data is stored on servers operated by our hosting provider in <Placeholder>hosting country / region</Placeholder>. Images you upload to listings are re-encoded to remove location and camera metadata. We keep backups for <Placeholder>backup retention period</Placeholder>.</p>
    </LegalSection>

    <LegalSection title="7. Your choices and rights">
      <ul>
        <li>Change your name, default identity mode, message settings and language in <Link to="/settings" className="underline">Settings</Link>.</li>
        <li>Delete your account at any time from Settings. Your personal data is erased immediately; posts and comments stay readable as “Deleted user” unless you also choose to remove them. See the details shown before you confirm.</li>
        <li>For other requests (access, correction) contact <Placeholder>privacy contact email</Placeholder>. Grievance officer: <Placeholder>name and contact of grievance officer</Placeholder>.</li>
      </ul>
    </LegalSection>

    <LegalSection title="8. Children">
      <p>Unicycle is intended for college students aged <Placeholder>minimum age</Placeholder> or older.</p>
    </LegalSection>

    <LegalSection title="9. Changes">
      <p>If we change this policy materially we will ask you to accept the new version before you continue using Unicycle.</p>
    </LegalSection>
  </LegalLayout>
);

export default PrivacyPage;
