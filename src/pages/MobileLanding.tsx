import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowBigUp, MessageCircle, Store, Briefcase, ChevronRight } from "lucide-react";
import Header from "@/components/Header";
import { Button } from "@/components/ui/button";
import { CommunityIcon, TimeAgo, compact, Skeleton } from "@/components/platform/primitives";
import { AliasAvatar, AuthorName } from "@/components/identity/Identity";
import { JoinButton } from "@/components/platform/community";
import { useLoginSheet } from "@/components/auth/LoginSheet";
import { api } from "@/lib/platform/client";
import { useI18n } from "@/i18n";
import type { Community, Message, Post } from "@/lib/platform/types";

interface Landing { communities: Community[]; trendingPosts: Post[]; chat: { community: { slug: string; name: string }; messages: Message[] } | null }

function SectionTitle({ title, to }: { title: string; to?: string }) {
  const { t } = useI18n();
  return (
    <div className="flex items-center justify-between px-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      {to && <Link to={to} className="inline-flex min-h-11 items-center text-sm font-medium text-muted-foreground">{t("landing.seeAll")}<ChevronRight className="h-4 w-4" /></Link>}
    </div>
  );
}

/**
 * Mobile guest home (< 768px): app-like and content-first — compact hero (≤ ~45% of the viewport), scroll-snap
 * community cards, trending posts, a read-only chat preview, and a sticky Join / Log in bar above the tab bar.
 * No slides, marquees or heavy effects. Real data only (GET /api/landing).
 */
export default function MobileLanding() {
  const { t } = useI18n();
  const { openSheet } = useLoginSheet();
  const q = useQuery({ queryKey: ["landing"], queryFn: () => api<Landing>("/landing"), staleTime: 60000 });
  const d = q.data;

  return (
    <div className="min-h-[100dvh] bg-background pb-[calc(8.5rem+var(--safe-bottom,env(safe-area-inset-bottom,0px)))]">
      <Header />
      <main id="main" className="space-y-7">
        <section className="flex max-h-[45dvh] flex-col justify-center gap-3 px-4 pb-2 pt-6">
          <h1 className="display text-[2rem] leading-tight">{t("landing.headline")}</h1>
          <p className="text-base text-muted-foreground">{t("landing.sub")}</p>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <Button asChild size="lg" className="h-12"><Link to="/auth?mode=signup">{t("landing.join")}</Link></Button>
            <Button asChild size="lg" variant="outline" className="h-12"><Link to="/auth">{t("landing.login")}</Link></Button>
          </div>
        </section>

        <section aria-label={t("landing.communities")} className="space-y-2">
          <SectionTitle title={t("landing.communities")} />
          <ul className="flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-1">
            {q.isLoading && [0, 1].map((i) => <li key={i} className="w-[72%] shrink-0"><Skeleton className="aspect-square rounded-2xl" /></li>)}
            {d?.communities.map((c) => (
              <li key={c.id} className="w-[72%] max-w-[300px] shrink-0 snap-start">
                <div className="surface flex aspect-square flex-col p-4">
                  <Link to={`/c/${c.slug}`} className="flex items-center gap-3">
                    <CommunityIcon icon={c.icon} accent={c.accent} size="md" />
                    <div className="min-w-0"><div className="truncate font-semibold">{c.name}</div><div className="text-xs text-muted-foreground">{compact(c.memberCount)} {t("common.members")}</div></div>
                  </Link>
                  <p className="mt-3 line-clamp-4 flex-1 text-sm text-muted-foreground">{c.tagline}</p>
                  <JoinButton community={{ ...c, canLeave: true, membership: { status: "none", role: null } } as Community} className="w-full" />
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section aria-label={t("landing.trending")} className="space-y-2">
          <SectionTitle title={t("landing.trending")} />
          <ul className="space-y-3 px-4">
            {d && d.trendingPosts.length === 0 && <li className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">{t("landing.emptyPosts")}</li>}
            {d?.trendingPosts.map((p) => (
              <li key={p.id}>
                <Link to={`/c/${p.community.slug}/p/${p.id}`} className="surface block space-y-2 p-4">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <CommunityIcon icon={p.community.icon} accent={p.community.accent} size="sm" className="h-5 w-5 rounded-md [&_svg]:h-3 [&_svg]:w-3" />
                    <span className="font-medium text-foreground">{p.community.name}</span>·<TimeAgo date={p.createdAt} />
                  </div>
                  <p className="line-clamp-2 font-medium">{p.title}</p>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <AuthorName author={p.author} className="text-xs" showYou={false} />
                    <span className="ml-auto inline-flex items-center gap-1"><ArrowBigUp className="h-4 w-4" aria-hidden="true" />{p.score}</span>
                    <span className="inline-flex items-center gap-1"><MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />{p.commentCount}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        {d?.chat && d.chat.messages.length > 0 && (
          <section aria-label={t("landing.chatPreview")} className="space-y-2">
            <SectionTitle title={t("landing.chatPreview")} to={`/c/${d.chat.community.slug}/chat`} />
            <ul className="mx-4 space-y-2 rounded-2xl bg-muted/50 p-3">
              {d.chat.messages.slice(-4).map((m) => (
                <li key={m.id} className="flex items-end gap-2">
                  <AliasAvatar author={m.author} size={28} />
                  <div className="max-w-[85%] rounded-2xl rounded-bl-md border bg-card px-3 py-2 text-sm">
                    <div className="text-[11px]"><AuthorName author={m.author} showYou={false} /></div>
                    <p className="line-clamp-3 break-words">{m.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="grid gap-3 px-4">
          <button type="button" onClick={() => openSheet()} className="surface flex min-h-11 items-start gap-3 p-4 text-left">
            <Store className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span><span className="block font-semibold">{t("landing.marketplaceTitle")}</span><span className="text-sm text-muted-foreground">{t("landing.marketplaceBody")}</span></span>
          </button>
          <button type="button" onClick={() => openSheet()} className="surface flex min-h-11 items-start gap-3 p-4 text-left">
            <Briefcase className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <span><span className="block font-semibold">{t("landing.tasksTitle")}</span><span className="text-sm text-muted-foreground">{t("landing.tasksBody")}</span></span>
          </button>
        </section>

        <nav aria-label="Legal" className="flex flex-wrap gap-x-4 gap-y-1 px-4 text-xs text-muted-foreground">
          <Link to="/privacy" className="py-2">Privacy</Link><Link to="/disclaimer" className="py-2">Disclaimer</Link><Link to="/terms" className="py-2">Terms</Link><Link to="/about" className="py-2">About</Link>
        </nav>
      </main>

      {/* Sticky, thumb-reachable actions above the tab bar */}
      <div className="surface-glass fixed inset-x-0 bottom-[calc(56px+var(--safe-bottom,env(safe-area-inset-bottom,0px)))] z-40 border-t px-4 py-2">
        <div className="mx-auto grid max-w-lg grid-cols-2 gap-2">
          <Button asChild className="h-11"><Link to="/auth?mode=signup">{t("landing.stickyCta")}</Link></Button>
          <Button asChild variant="outline" className="h-11"><Link to="/auth">{t("landing.login")}</Link></Button>
        </div>
      </div>
    </div>
  );
}
