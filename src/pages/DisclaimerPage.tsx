import { LegalLayout, LegalSection, Placeholder } from "@/components/LegalLayout";

const DisclaimerPage = () => (
  <LegalLayout title="Disclaimer" updated="11 November 2026">
    <LegalSection title="User content">
      <p>Posts, comments, messages, listings and tasks are created by users, not by Unicycle. We do not verify them and are not responsible for their accuracy. Anonymous content is not endorsed by Unicycle or by any college.</p>
    </LegalSection>

    <LegalSection title="Marketplace">
      <p>Unicycle is a venue that lets students find each other. We are not a party to any sale, do not hold money, and do not guarantee the quality, safety, legality or delivery of any item. Meet in safe public places, inspect items before paying, and never share OTPs or passwords.</p>
    </LegalSection>

    <LegalSection title="Flats, rooms and PG rentals">
      <p><strong>Unicycle does not handle rent, deposits or any other payments, charges no brokerage, and does not verify any property, owner or tenant.</strong> Listings are posted by users. Always visit a place in person before paying anything, never pay an advance or “token amount” to someone you have not met, and check the agreement yourself. Unicycle is not a party to any rental and is not responsible for disputes, losses or the condition of any property.</p>
    </LegalSection>

    <LegalSection title="Freelancing tasks">
      <p><strong>Unicycle does not handle any payments and offers no escrow.</strong> The budget shown on a task is an amount agreed and settled directly between the people involved. Unicycle is not responsible for unpaid work, unfinished work or disputes.</p>
      <p>Tasks must not involve illegal goods or services, harassment, or anything that breaks your college’s academic-integrity rules (for example ghost-writing graded assignments or exam impersonation). Such tasks are removed and accounts may be banned.</p>
    </LegalSection>

    <LegalSection title="Freelancer profiles">
      <p>Freelancer profiles are written by users. <strong>Unicycle does not vet skills, experience, portfolios or rates, and does not handle payments.</strong> Agree scope and payment directly, keep first contact inside Unicycle messages, and report anything suspicious.</p>
    </LegalSection>

    <LegalSection title="No affiliation">
      <p>College and city names are used only to group students. Colleges are self-declared and not verified, and anyone may join any public community. Unless stated otherwise, Unicycle is not affiliated with or endorsed by any college or university.</p>
    </LegalSection>

    <LegalSection title="Limitation of liability">
      <p><Placeholder>limitation-of-liability clause reviewed by counsel, governing law and jurisdiction</Placeholder></p>
    </LegalSection>

    <LegalSection title="Contact">
      <p><Placeholder>support / grievance contact</Placeholder></p>
    </LegalSection>
  </LegalLayout>
);

export default DisclaimerPage;
