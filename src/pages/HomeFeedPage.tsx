import { useEffect, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Megaphone, MessageCircle, Compass, Search } from "lucide-react";
import { AppShell, useMyCommunities } from "@/components/shell/AppShell";
import { Feed } from "@/components/platform/Feed";
import { CommunityCard } from "@/components/platform/community";
import { CommunityIcon, EmptyState, ErrorState } from "@/components/platform/primitives";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/platform/client";
import { useSession } from "@/lib/platform/hooks";
import type { Community } from "@/lib/platform/types";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

function Announcements() {
  const ann = useQuery({ queryKey: ["announcements"], queryFn: () => api<{ announcements: { id: string; title: string; body: string | null; link: string | null }[] }>("/announcements"), staleTime: 300000 });
  if (!ann.data?.announcements.length) return null;
  return (
    <div className="space-y-2">
      {ann.data.announcements.map((a) => (
        <section key={a.id} className="rounded-2xl border border-secondary/30 bg-secondary/5 p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold"><Megaphone className="h-4 w-4" aria-hidden="true" />{a.title}</h2>
          {a.body && <p className="mt-1 text-sm text-muted-foreground">{a.body}</p>}
          {a.link && <Link to={a.link} className="mt-1 inline-block text-sm font-semibold underline-offset-4 hover:underline">Learn more →</Link>}
        </section>
      ))}
    </div>
  );
}

/** Horizontally scrollable row of my joined communities, each with a shortcut to its group chat. */
function JoinedRow() {
  const { t } = useI18n();
  const mine = useMyCommunities();
  const list = mine.data?.communities || [];
  if (mine.isLoading) return <div className="flex gap-3 overflow-hidden">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 w-40 shrink-0 rounded-2xl" />)}</div>;
  if (!list.length) return null;
  return (
    <section aria-label={t("home.yourCommunities")} className="min-w-0">
      <h2 className="eyebrow mb-2">{t("home.yourCommunities")}</h2>
      <ul className="flex w-full max-w-full snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain pb-2">
        {list.map((c) => (
          <li key={c.id} className="w-40 shrink-0 snap-start">
            <div className="surface flex h-full flex-col gap-2 p-3">
              <Link to={`/c/${c.slug}`} className="flex min-h-11 items-center gap-2">
                <CommunityIcon icon={c.icon} accent={c.accent} size="sm" />
                <span className="line-clamp-2 text-sm font-medium leading-tight">{c.name}</span>
              </Link>
              {c.chatId && (
                <Link to={`/c/${c.slug}/chat`} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-muted px-3 text-xs font-medium hover:bg-muted/70">
                  <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />{t("home.openChat")}
                </Link>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

type ScopeChip = "all" | "city" | "colleges" | "global";

/**
 * Everything (round 3, open joining): every live community — other colleges' and cities' included — with one-tap Join.
 * Suggested first (global, then my city, then my college community), then the rest grouped by city. Joined ones are
 * hidden behind a toggle (they are in "Your communities" already). Search + chips: All / My city / Colleges / Global.
 */
function EverythingList() {
  const { t } = useI18n();
  const { user } = useSession();
  const q = useQuery({ queryKey: ["communities", "all"], queryFn: () => api<{ communities: Community[] }>("/communities") });
  const [chip, setChip] = useState<ScopeChip>("all");
  const [search, setSearch] = useState("");
  const [showJoined, setShowJoined] = useState(false);
  if (q.isLoading) return <div className="grid gap-3 sm:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-36 rounded-2xl" />)}</div>;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;

  const myCity = user?.profile?.city_id || null;
  const myCollege = user?.profile?.college_id || null;
  const needle = search.trim().toLowerCase();
  const all = (q.data?.communities || []).filter((c) => {
    if (!showJoined && c.membership?.status === "member") return false;
    if (needle && ![c.name, c.tagline || "", c.cityName || "", c.collegeName || ""].some((s) => s.toLowerCase().includes(needle))) return false;
    if (chip === "global") return c.scopeType === "global";
    if (chip === "colleges") return c.scopeType === "college";
    if (chip === "city") return Boolean(myCity) && c.cityId === myCity;
    return true;
  });
  // Rank: global (0), my city community (1), my college community (2), everything else (3); joined always last.
  const rank = (c: Community) => (c.scopeType === "global" ? 0 : c.scopeType === "city" && c.cityId === myCity ? 1 : c.scopeType === "college" && c.collegeId === myCollege ? 2 : 3);
  const byRank = (a: Community, b: Community) => Number(a.membership?.status === "member") - Number(b.membership?.status === "member") || rank(a) - rank(b) || (b.memberCount || 0) - (a.memberCount || 0);
  const suggested = all.filter((c) => rank(c) < 3).sort(byRank);
  const rest = all.filter((c) => rank(c) === 3);
  const groups = new Map<string, Community[]>();
  for (const c of rest) {
    const key = c.cityName || c.collegeName || t("everything.other");
    groups.set(key, [...(groups.get(key) || []), c]);
  }
  const groupList = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  // CommunityCard shows member count and the Join / "Joined ✓" button.
  const card = (c: Community) => <div key={c.id} className="min-w-0"><CommunityCard community={c} /></div>;

  return (
    <div className="min-w-0 space-y-4">
      <p className="text-sm text-muted-foreground">{t("home.everythingIntro")}</p>
      <div className="flex h-11 min-w-0 items-center gap-2 rounded-full border bg-card px-3">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <label htmlFor="everything-search" className="sr-only">{t("everything.search")}</label>
        <input id="everything-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("everything.search")}
          className="h-full min-w-0 flex-1 bg-transparent text-base outline-none sm:text-sm" />
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {(["all", "city", "colleges", "global"] as const).map((k) => (
          <button key={k} type="button" aria-pressed={chip === k} onClick={() => setChip(k)}
            className={cn("min-h-9 shrink-0 rounded-full border px-3 text-sm font-medium", chip === k ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground")}>
            {t(`everything.${k === "city" ? "myCity" : k}`)}
          </button>
        ))}
        <label className="ml-auto inline-flex min-h-9 shrink-0 items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" checked={showJoined} onChange={(e) => setShowJoined(e.target.checked)} className="h-4 w-4" />
          {t("everything.joinedToggle")}
        </label>
      </div>
      {all.length === 0 && <EmptyState icon={Compass} title={t("everything.noResults")} />}
      {suggested.length > 0 && (
        <section aria-label={t("everything.suggested")} className="space-y-2">
          <h2 className="eyebrow">{t("everything.suggested")}</h2>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">{suggested.map(card)}</div>
        </section>
      )}
      {groupList.map(([name, list]) => (
        <section key={name} aria-label={name} className="space-y-2">
          <h2 className="eyebrow">{name}</h2>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">{list.sort(byRank).map(card)}</div>
        </section>
      ))}
    </div>
  );
}

export default function HomeFeedPage() {
  const { isSignedIn } = useSession();
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  useEffect(() => { document.title = "Your feed · Unicycle"; }, []);
  if (!isSignedIn) return <Navigate to={`/${params.get("tab") === "everything" ? "?tab=communities" : ""}`} replace />;
  const tab = params.get("tab") === "everything" ? "everything" : "joined";
  const setTab = (v: string) => { const p = new URLSearchParams(); if (v === "everything") p.set("tab", v); setParams(p); };

  return (
    <AppShell>
      <div className="mx-auto w-full min-w-0 max-w-3xl space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h1 className="display text-3xl sm:text-4xl">{t("home.feed")}</h1>
          <div role="tablist" aria-label={t("home.feed")} className="flex rounded-full border bg-card p-1">
            {(["joined", "everything"] as const).map((f) => (
              <button key={f} role="tab" aria-selected={tab === f} onClick={() => setTab(f)}
                className={cn("min-h-10 rounded-full px-4 text-sm font-medium", tab === f ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>
                {t(`home.${f}`)}
              </button>
            ))}
          </div>
        </div>
        <Announcements />
        {tab === "joined" ? (
          <>
            <JoinedRow />
            <Feed
              feed="home"
              emptyTitle={t("home.emptyJoined")}
              emptyBody={t("home.emptyJoinedBody")}
              emptyAction={<Button onClick={() => setTab("everything")}>{t("home.browseEverything")}</Button>}
            />
          </>
        ) : (
          <EverythingList />
        )}
      </div>
    </AppShell>
  );
}
