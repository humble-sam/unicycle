import { Link } from "react-router-dom";
import Header from "@/components/Header";
import Footer from "@/components/Footer";

const FAQ = [
  { q: "What is Unicycle?", a: "A student network for buying and selling on campus, finding freelance gigs and collaborators, and talking in city, university, career and interest communities." },
  { q: "Does Unicycle handle payments?", a: "No. Unicycle never collects, holds or processes money. Buyers and sellers, and freelancers and clients, agree terms and pay each other directly. Anyone asking you to pay a \"Unicycle fee\" is a scammer — report them." },
  { q: "How do I join my university community?", a: "Open the university community and choose Verify to join. You can verify with your college email (when your college's domain is configured) or request a manual review by an admin." },
  { q: "Who can see my anonymous posts?", a: "Other members see \"Anonymous\". Community moderators and Unicycle admins can see who posted, so they can act on rule violations. Anonymous posts never appear on your profile and earn no karma." },
  { q: "How do I report something?", a: "Use the ⋯ menu on any post, comment, chat message or profile and choose Report. Reports are private and reviewed by moderators." },
  { q: "How do I stop someone contacting me?", a: "Block them from their profile. Blocking stops DMs both ways, removes follows, and hides their posts and replies from you. You can also limit who can DM you in Settings → Privacy." },
  { q: "What is karma?", a: "Karma is the net upvotes your posts and comments receive. It's calculated by the server — it can't be bought or transferred." },
  { q: "Why do some features say \"not configured\"?", a: "Voice rooms, browser push notifications, GIF search and college-email verification depend on external services. Until an admin connects them, the app tells you plainly instead of pretending they work." },
];

export default function HelpPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main id="main" className="container max-w-3xl flex-1 py-16">
        <p className="eyebrow">Help centre</p>
        <h1 className="display mt-2 text-5xl">Questions, answered.</h1>
        <div className="mt-10 divide-y rounded-3xl border bg-card">
          {FAQ.map((f) => (
            <details key={f.q} className="group p-6">
              <summary className="cursor-pointer list-none font-semibold marker:hidden">{f.q}<span className="float-right text-muted-foreground transition group-open:rotate-45">+</span></summary>
              <p className="mt-3 text-muted-foreground">{f.a}</p>
            </details>
          ))}
        </div>
        <p className="mt-8 text-sm text-muted-foreground">Still stuck? Post in <Link to="/c/unicycle-general" className="font-medium text-secondary hover:underline">Unicycle General → #feedback</Link>, or read the <Link to="/safety" className="font-medium text-secondary hover:underline">safety guide</Link>.</p>
      </main>
      <Footer />
    </div>
  );
}
