import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight, ArrowUpRight, BadgeCheck, Lock, ShieldCheck, MessageCircle, ArrowBigUp, Compass, MessagesSquare,
  ShoppingBag, TrendingUp, Users, FileText, Activity, Store,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { CloudField } from "@/components/shell/Brand";
import {
  CommunityIcon, RichText, TimeAgo, UserAvatar, accentOf, compact, Skeleton,
} from "@/components/platform/primitives";
import { api } from "@/lib/platform/client";
import { useReveal, useSession } from "@/lib/platform/hooks";
import type { Community, Post, PublicStats, Message } from "@/lib/platform/types";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

const SECTIONS = [
  { slug: "coding-community", title: "Coding Community", copy: "Coding, programming and projects: ask for debugging help, find collaborators, share what you built. Anonymous or under your name — your choice every time.", icon: "code", accent: "sky" },
  { slug: "unicycle-general", title: "Unicycle General", copy: "Everyone on Unicycle is here: platform news, feedback and general campus talk.", icon: "globe", accent: "emerald" },
  { slug: "skill-zone", title: "Skill Zone", copy: "Learn together: resources, study groups and honest advice from seniors across your city.", icon: "sparkles", accent: "violet" },
] as const;

function Reveal({ children, className, delay = 0 }: { children: React.ReactNode; className?: string; delay?: number }) {
  const ref = useReveal<HTMLDivElement>();
  return <div ref={ref} className={className} style={{ transitionDelay: `${delay}ms` }}>{children}</div>;
}

function SectionHeading({ eyebrow, title, className }: { eyebrow: string; title: string; className?: string }) {
  return (
    <Reveal className={cn("max-w-3xl", className)}>
      <p className="eyebrow">{eyebrow}</p>
      <h2 className="display mt-3 text-balance text-4xl sm:text-5xl lg:text-6xl">{title}</h2>
    </Reveal>
  );
}

// ---- Section spotlights (live top posts) -----------------------------------------------------------

function PostTeaser({ post }: { post: Post }) {
  return (
    <Link to={`/c/${post.community.slug}/p/${post.id}`} className="block rounded-2xl border bg-card/80 p-4 transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="truncate">{post.author.name}</span>
        <span aria-hidden="true">·</span><TimeAgo date={post.createdAt} />
      </div>
      <p className="mt-2 line-clamp-2 font-medium">{post.title}</p>
      <div className="mt-2 flex items-center gap-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1"><ArrowBigUp className="h-4 w-4" />{post.score}</span>
        <span className="inline-flex items-center gap-1"><MessageCircle className="h-3.5 w-3.5" />{post.commentCount}</span>
      </div>
    </Link>
  );
}

function Spotlight({ section, index }: { section: (typeof SECTIONS)[number]; index: number }) {
  const { t } = useI18n();
  const posts = useQuery({
    queryKey: ["home", "spotlight", section.slug],
    queryFn: () => api<{ posts: Post[] }>("/posts", { query: { community: section.slug, sort: "trending", limit: 3 } }),
  });
  const a = accentOf(section.accent);
  return (
    <Reveal delay={index * 80}>
      <article className={cn("textured grid gap-8 overflow-hidden rounded-[2rem] border p-8 shadow-sm md:grid-cols-[1fr_1.1fr] md:p-12", index % 2 === 1 && "md:[&>*:first-child]:order-2")}>
        <div className="flex flex-col justify-between">
          <div>
            <CommunityIcon icon={section.icon} accent={section.accent} size="lg" />
            <h3 className="display mt-6 text-4xl sm:text-5xl">{section.title}</h3>
            <p className="mt-4 max-w-md text-pretty text-muted-foreground">{section.copy}</p>
          </div>
          <Button asChild className="mt-8 w-fit"><Link to={`/c/${section.slug}`}>{t("home.enterSection")}<ArrowUpRight className="h-4 w-4" /></Link></Button>
        </div>
        <div className={cn("rounded-3xl p-4", a.soft)}>
          <div className="mb-3 flex items-center justify-between px-1">
            <span className={cn("text-xs font-semibold uppercase tracking-wider", a.text)}>Top right now</span>
            <span className="text-xs text-muted-foreground">Live</span>
          </div>
          <div className="space-y-3">
            {posts.isLoading && [0, 1, 2].map((i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}
            {posts.data?.posts.map((p) => <PostTeaser key={p.id} post={p} />)}
            {posts.data && posts.data.posts.length === 0 && (
              <div className="rounded-2xl border border-dashed bg-card/60 p-6 text-center text-sm text-muted-foreground">{t("home.noPostsYet")}</div>
            )}
          </div>
        </div>
      </article>
    </Reveal>
  );
}

// ---- Vision cards ----------------------------------------------------------------------------------

const VISION = [
  { n: "01", title: "Verified students", body: "College-email verification and admin review keep university spaces for real students. Verified members get a badge." },
  { n: "02", title: "Real conversations", body: "Reddit-style threads for the long stuff, Discord-style channels for right now — in the same place." },
  { n: "03", title: "Safe trading", body: "Listings come from the marketplace with seller badges, safe-meetup tips, reports and blocks in every thread." },
  { n: "04", title: "Communities that fit", body: "Your city, your university, your career track and the interests in between — join as many as you like." },
];

function Vision() {
  const { t } = useI18n();
  return (
    <section className="container py-24 lg:py-32">
      <SectionHeading eyebrow={t("home.visionEyebrow")} title={t("home.visionTitle")} />
      <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {VISION.map((v, i) => (
          <Reveal key={v.n} delay={i * 70}>
            <div className="surface h-full p-6 transition hover:-translate-y-1 hover:shadow-lg">
              <span className="font-mono text-sm text-muted-foreground">{v.n}</span>
              <h3 className="mt-10 text-xl font-semibold">{v.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{v.body}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

// ---- Platform showcase (Discover → Connect → Trade → Grow), built from live data ------------------------

function DiscoverPanel({ communities }: { communities: Community[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {communities.slice(0, 4).map((c) => (
        <Link key={c.id} to={`/c/${c.slug}`} className="flex items-start gap-3 rounded-2xl border bg-card p-4 hover:shadow-md">
          <CommunityIcon icon={c.icon} accent={c.accent} />
          <div className="min-w-0">
            <div className="font-semibold">{c.name}</div>
            <div className="line-clamp-2 text-xs text-muted-foreground">{c.tagline}</div>
            <div className="mt-1 text-xs text-muted-foreground">{compact(c.memberCount)} members</div>
          </div>
        </Link>
      ))}
    </div>
  );
}

interface Landing { communities: Community[]; trendingPosts: Post[]; chat: { community: { slug: string; name: string }; messages: Message[] } | null }
const useLanding = () => useQuery({ queryKey: ["landing"], queryFn: () => api<Landing>("/landing"), staleTime: 60000 });

function ConnectPanel() {
  const landing = useLanding();
  const list = landing.data?.chat?.messages.filter((m) => !m.deleted && m.body).slice(-5) || [];
  return (
    <div className="rounded-2xl border bg-card">
      <div className="flex items-center gap-2 border-b px-4 py-3 text-sm font-semibold">Group chat <span className="text-xs font-normal text-muted-foreground">· read-only preview</span></div>
      <div className="space-y-4 p-4">
        {list.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">The chat is quiet right now — join and say hi.</p>}
        {list.map((m) => (
          <div key={m.id} className="flex gap-3">
            <UserAvatar name={m.author.name.replace(/_/g, " ")} size={32} />
            <div className="min-w-0">
              <div className="text-sm"><span className="font-semibold">{m.author.name}</span> <TimeAgo date={m.createdAt} className="text-xs" /></div>
              <RichText text={m.body} className="text-sm" clamp />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function TradePanel() {
  return (
    <div className="rounded-2xl border border-dashed bg-card/60 p-8 text-center">
      <Store className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
      <p className="mt-3 font-medium">Listings from your college and city</p>
      <p className="mt-1 text-sm text-muted-foreground">The marketplace is private to students — join to see what's for sale near you. Contact sellers through Unicycle messages.</p>
      <Button asChild className="mt-4"><Link to="/auth?mode=signup">Join to browse</Link></Button>
    </div>
  );
}

function GrowPanel() {
  return (
    <div className="rounded-2xl border bg-card p-6">
      <p className="font-medium">Freelancing tasks</p>
      <p className="mt-1 text-sm text-muted-foreground">Post a task with a fixed budget in ₹ — design, video editing, coding, tutoring — or pick one up from students in your city. Unicycle never handles payments.</p>
      <Button asChild variant="outline" className="mt-4"><Link to="/auth?mode=signup&next=/freelancing">Open Freelancing</Link></Button>
    </div>
  );
}

function PlatformShowcase({ communities }: { communities: Community[] }) {
  const { t } = useI18n();
  const steps = [
    { key: "discover", title: "Discover", icon: Compass, body: "Find your city, your university and the interests you care about.", panel: <DiscoverPanel communities={communities} /> },
    { key: "connect", title: "Connect", icon: MessagesSquare, body: "One group chat per community and private 1:1 messages — anonymous or under your name.", panel: <ConnectPanel /> },
    { key: "trade", title: "Trade", icon: ShoppingBag, body: "Buy and sell within your college or across your city.", panel: <TradePanel /> },
    { key: "grow", title: "Earn", icon: TrendingUp, body: "Post or pick up small paid tasks from students nearby.", panel: <GrowPanel /> },
  ];
  const [active, setActive] = useState(0);
  return (
    <section className="relative overflow-hidden py-24 lg:py-32">
      <div className="sky-backdrop absolute inset-0 opacity-60" aria-hidden="true" />
      <div className="container relative">
        <SectionHeading eyebrow={t("home.platformEyebrow")} title={t("home.platformTitle")} />
        <div className="mt-12 grid gap-8 lg:grid-cols-[0.9fr_1.4fr]">
          <div role="tablist" aria-label="Platform steps" aria-orientation="vertical" className="flex gap-2 overflow-x-auto lg:flex-col"
            onKeyDown={(e) => {
              if (["ArrowDown", "ArrowRight"].includes(e.key)) { e.preventDefault(); setActive((a) => (a + 1) % steps.length); }
              if (["ArrowUp", "ArrowLeft"].includes(e.key)) { e.preventDefault(); setActive((a) => (a + steps.length - 1) % steps.length); }
            }}>
            {steps.map((s, i) => (
              <button
                key={s.key}
                role="tab"
                id={`tab-${s.key}`}
                aria-selected={active === i}
                aria-controls={`panel-${s.key}`}
                tabIndex={active === i ? 0 : -1}
                onClick={() => setActive(i)}
                className={cn("min-w-[15rem] rounded-3xl border p-5 text-left transition lg:min-w-0", active === i ? "border-foreground/15 bg-card shadow-md" : "border-transparent hover:bg-card/60")}
              >
                <div className="flex items-center gap-3">
                  <span className="font-mono text-xs text-muted-foreground">0{i + 1}</span>
                  <s.icon className="h-4 w-4" />
                  <span className="text-lg font-semibold">{s.title}</span>
                </div>
                <p className={cn("mt-2 text-sm text-muted-foreground transition-all", active === i ? "opacity-100" : "opacity-70")}>{s.body}</p>
              </button>
            ))}
          </div>
          {steps.map((s, i) => (
            <div key={s.key} role="tabpanel" id={`panel-${s.key}`} aria-labelledby={`tab-${s.key}`} hidden={active !== i} className="textured animate-scale-in rounded-[2rem] border p-5 shadow-lg sm:p-8">
              {s.panel}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

// ---- Trust ------------------------------------------------------------------------------------------

function Trust() {
  const { t } = useI18n();
  const pillars = [
    { icon: BadgeCheck, title: "Verified students", body: "University communities are open only to students verified by college email or admin review." },
    { icon: Lock, title: "You control your data", body: "Choose who can DM you, hide your activity, block anyone, and post anonymously where communities allow it." },
    { icon: ShieldCheck, title: "Moderated & safe", body: "Report anything in two taps. Community moderators and Unicycle admins review reports, with every action logged." },
  ];
  return (
    <section className="container py-24 lg:py-32">
      <SectionHeading eyebrow={t("home.trustEyebrow")} title={t("home.trustTitle")} className="mx-auto text-center" />
      <div className="mt-14 grid gap-4 md:grid-cols-3">
        {pillars.map((p, i) => (
          <Reveal key={p.title} delay={i * 80}>
            <div className="surface h-full p-8 text-center">
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-secondary/10 text-secondary"><p.icon className="h-7 w-7" /></span>
              <h3 className="mt-6 text-xl font-semibold">{p.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{p.body}</p>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

// ---- Live stats strip --------------------------------------------------------------------------------

function StatsStrip() {
  const { t } = useI18n();
  const stats = useQuery({ queryKey: ["stats", "public"], queryFn: () => api<PublicStats>("/stats/public"), refetchInterval: 60000 });
  const items = [
    { icon: Users, label: "Members", value: stats.data?.members },
    { icon: FileText, label: "Posts today", value: stats.data?.postsToday },
    { icon: Activity, label: "Communities", value: stats.data?.communities },
  ];
  return (
    <section aria-label={t("home.statsTitle")} className="border-y border-border/60 bg-card/60">
      <div className="container grid grid-cols-2 gap-6 py-10 md:grid-cols-3">
        {items.map((s) => (
          <div key={s.label} className="flex items-center gap-4">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-muted"><s.icon className="h-5 w-5" /></span>
            <div>
              <div className="text-3xl font-semibold tabular-nums">{s.value === undefined ? <Skeleton className="h-8 w-12" /> : compact(s.value)}</div>
              <div className="text-sm text-muted-foreground">{s.label}</div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

// ---- Latest from the community -------------------------------------------------------------------------

function Latest() {
  const { t } = useI18n();
  const landing = useLanding();
  const posts = { isLoading: landing.isLoading, data: landing.data ? { posts: landing.data.trendingPosts } : undefined };
  const ann = useQuery({ queryKey: ["announcements"], queryFn: () => api<{ announcements: { id: string; title: string; body: string | null; link: string | null; created_at: string }[] }>("/announcements") });
  return (
    <section className="container py-24 lg:py-32">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <SectionHeading eyebrow={t("home.latestEyebrow")} title={t("home.latestTitle")} />
        <Button asChild variant="outline"><Link to="/auth?mode=signup">{t("nav.join")}<ArrowRight className="h-4 w-4" /></Link></Button>
      </div>
      {ann.data && ann.data.announcements.length > 0 && (
        <div className="mt-10 space-y-3">
          {ann.data.announcements.map((a) => (
            <div key={a.id} className="flex items-start gap-3 rounded-2xl border border-secondary/30 bg-secondary/5 p-4">
              <span className="pill border-secondary/30 text-secondary">Announcement</span>
              <div><div className="font-medium">{a.title}</div>{a.body && <p className="text-sm text-muted-foreground">{a.body}</p>}</div>
            </div>
          ))}
        </div>
      )}
      <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {posts.isLoading && [0, 1, 2].map((i) => <Skeleton key={i} className="h-44 rounded-3xl" />)}
        {posts.data?.posts.map((p, i) => (
          <Reveal key={p.id} delay={(i % 3) * 60}>
            <Link to={`/c/${p.community.slug}/p/${p.id}`} className="surface flex h-full flex-col p-6 transition hover:-translate-y-1 hover:shadow-lg">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <CommunityIcon icon={p.community.icon} accent={p.community.accent} size="sm" />
                <span className="font-medium text-foreground">{p.community.name}</span><span aria-hidden="true">·</span><TimeAgo date={p.createdAt} />
              </div>
              <h3 className="mt-4 line-clamp-3 text-lg font-semibold">{p.title}</h3>
              {p.body && <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{p.body}</p>}
              <div className="mt-auto flex items-center gap-4 pt-5 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1"><ArrowBigUp className="h-4 w-4" />{p.score}</span>
                <span className="inline-flex items-center gap-1"><MessageCircle className="h-3.5 w-3.5" />{p.commentCount}</span>
              </div>
            </Link>
          </Reveal>
        ))}
        {posts.data && posts.data.posts.length === 0 && (
          <div className="col-span-full rounded-3xl border border-dashed p-10 text-center text-muted-foreground">No posts yet. Communities are open — start the first conversation.</div>
        )}
      </div>
    </section>
  );
}

// ---- Final CTA ---------------------------------------------------------------------------------------

function FinalCta() {
  const { t } = useI18n();
  const { isSignedIn } = useSession();
  return (
    <section className="container pb-24">
      <Reveal>
        <div className="relative overflow-hidden rounded-[2.5rem] border px-6 py-20 text-center shadow-lg sm:px-12">
          <div className="sky-backdrop absolute inset-0" aria-hidden="true" />
          <CloudField />
          <div className="relative">
            <h2 className="display mx-auto max-w-3xl text-balance text-5xl sm:text-6xl lg:text-7xl">{t("home.finalTitle")}</h2>
            <p className="mx-auto mt-5 max-w-xl text-lg text-foreground/75">{t("home.finalSub")}</p>
            <Button asChild size="lg" className="mt-10"><Link to={isSignedIn ? "/home" : "/auth?mode=signup"}>{isSignedIn ? "Open your feed" : t("home.ctaJoin")}<ArrowRight className="h-4 w-4" /></Link></Button>
          </div>
        </div>
      </Reveal>
    </section>
  );
}


/** Everything below the hero + marquee; loaded as its own chunk after first paint. */
export default function HomeSections({ communities }: { communities: Community[] }) {
  const { t } = useI18n();
  return (
    <>
      <section className="container space-y-6 py-24 lg:py-32">
        <SectionHeading eyebrow={t("home.spotlightEyebrow")} title={t("home.spotlightTitle")} className="mb-14" />
        {SECTIONS.map((s, i) => <Spotlight key={s.slug} section={s} index={i} />)}
      </section>
      <Vision />
      <PlatformShowcase communities={communities.filter((c) => !c.isSection)} />
      <Trust />
      <StatsStrip />
      <Latest />
      <FinalCta />
    </>
  );
}
