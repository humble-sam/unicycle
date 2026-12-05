import { Link } from "react-router-dom";
import { Instagram, Linkedin, Twitter } from "lucide-react";
import { Logo, CloudField } from "@/components/shell/Brand";
import { useI18n } from "@/i18n";

// Social links render only when real URLs are configured at build time (VITE_SOCIAL_*). No placeholders.
const SOCIALS = [
  { href: import.meta.env.VITE_SOCIAL_INSTAGRAM as string | undefined, label: "Instagram", icon: Instagram },
  { href: import.meta.env.VITE_SOCIAL_LINKEDIN as string | undefined, label: "LinkedIn", icon: Linkedin },
  { href: import.meta.env.VITE_SOCIAL_X as string | undefined, label: "X", icon: Twitter },
].filter((s) => s.href && /^https:\/\//.test(s.href));

const Footer = () => {
  const { t } = useI18n();
  const groups = [
    { title: "Product", links: [{ to: "/browse", label: t("nav.marketplace") }, { to: "/freelancing", label: t("nav.freelancing") }, { to: "/events", label: t("nav.events") }] },
    { title: "Sections", links: [{ to: "/c/unicycle-general", label: "Unicycle General" }, { to: "/browse", label: t("nav.marketplace") }, { to: "/c/coding-community", label: t("nav.lounge") }] },
    { title: "Help", links: [{ to: "/help", label: t("nav.help") }, { to: "/safety", label: t("nav.safety") }, { to: "/about", label: "About" }, { to: "/ambassadors", label: "Ambassadors" }] },
    { title: "Legal", links: [{ to: "/privacy", label: t("nav.privacy") }, { to: "/disclaimer", label: t("settings.disclaimer") }, { to: "/terms", label: t("nav.terms") }] },
  ];
  return (
    <footer className="relative mt-auto overflow-hidden border-t border-border/60">
      <div className="sky-backdrop absolute inset-0 rotate-180 opacity-70" aria-hidden="true" />
      <CloudField className="top-auto h-48 opacity-60" />
      <div className="container relative py-16">
        <div className="grid gap-10 md:grid-cols-[1.2fr_repeat(4,1fr)]">
          <div className="max-w-xs">
            <Logo />
            <p className="mt-4 text-sm text-muted-foreground">The student network for buying, selling, freelancing and talking — built for campuses in India.</p>
            {SOCIALS.length > 0 && (
              <div className="mt-5 flex gap-2">
                {SOCIALS.map((s) => (
                  <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer" aria-label={s.label} className="flex h-9 w-9 items-center justify-center rounded-full border bg-card text-muted-foreground hover:text-foreground">
                    <s.icon className="h-4 w-4" />
                  </a>
                ))}
              </div>
            )}
          </div>
          {groups.map((g) => (
            <div key={g.title}>
              <h2 className="eyebrow">{g.title}</h2>
              <ul className="mt-4 space-y-2.5">
                {g.links.map((l) => (
                  <li key={l.to}><Link to={l.to} className="text-sm text-foreground/80 hover:text-foreground">{l.label}</Link></li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-14 flex flex-col gap-2 border-t border-border/60 pt-6 text-xs text-muted-foreground sm:flex-row sm:justify-between">
          <span>© {new Date().getFullYear()} Unicycle. Made by students, for students.</span>
          <span>Unicycle never handles payments between students.</span>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
