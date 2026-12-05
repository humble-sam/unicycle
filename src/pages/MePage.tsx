import { useEffect } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Settings, FileText, MessageSquare, Bookmark, Heart } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { Button } from "@/components/ui/button";
import { PostCard } from "@/components/platform/PostCard";
import { EmptyState, ErrorState, PostSkeleton, RichText, TimeAgo, UserAvatar } from "@/components/platform/primitives";
import { ModeLabel } from "@/components/identity/Identity";
import { WishlistGrid } from "@/components/market/WishlistGrid";
import { api } from "@/lib/platform/client";
import { useSession } from "@/lib/platform/hooks";
import { useI18n } from "@/i18n";
import type { IdentityMode, Post } from "@/lib/platform/types";
import { cn } from "@/lib/utils";

interface MyComment {
  id: string; body: string; score: number; createdAt: string; mode: IdentityMode; alias: string | null;
  post: { id: string; title: string }; community: { slug: string; name: string };
}
type Page<K extends string, T> = Record<K, T[]> & { hasMore: boolean; nextOffset: number | null };

function useMyList<K extends "posts" | "comments", T>(path: string, key: K) {
  return useInfiniteQuery({
    queryKey: ["me", path],
    queryFn: ({ pageParam }) => api<Page<K, T>>(`/me/${path}`, { query: { offset: pageParam, limit: 20 } }),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset ?? undefined,
  });
}

function PostsTab({ path }: { path: "posts" | "saved" }) {
  const { t } = useI18n();
  const q = useMyList<"posts", Post>(path, "posts");
  const list = q.data?.pages.flatMap((p) => p.posts) || [];
  if (q.isLoading) return <div className="space-y-3"><PostSkeleton /><PostSkeleton /></div>;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!list.length) return <EmptyState icon={path === "posts" ? FileText : Bookmark} title={t(path === "posts" ? "profile.emptyPosts" : "profile.emptySaved")} />;
  return (
    <div className="space-y-3">
      {list.map((p) => (
        <div key={p.id} className="space-y-1">
          {path === "posts" && <ModeLabel mode={p.mode || (p.isAnonymous ? "anonymous" : "real")} alias={p.isAnonymous ? p.author.name : null} />}
          <PostCard post={p} onRemove={() => q.refetch()} />
        </div>
      ))}
      {q.hasNextPage && <Button variant="outline" className="w-full" onClick={() => q.fetchNextPage()} disabled={q.isFetchingNextPage}>Load more</Button>}
    </div>
  );
}

function CommentsTab() {
  const { t } = useI18n();
  const q = useMyList<"comments", MyComment>("comments", "comments");
  const list = q.data?.pages.flatMap((p) => p.comments) || [];
  if (q.isLoading) return <PostSkeleton />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!list.length) return <EmptyState icon={MessageSquare} title={t("profile.emptyComments")} />;
  return (
    <ul className="space-y-3">
      {list.map((c) => (
        <li key={c.id}>
          <Link to={`/c/${c.community.slug}/p/${c.post.id}#comment-${c.id}`} className="surface block space-y-1.5 p-4 hover:border-foreground/15">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <ModeLabel mode={c.mode} alias={c.alias} />
              <span className="font-medium text-foreground">{c.community.name}</span>·<TimeAgo date={c.createdAt} />
            </div>
            <div className="text-sm font-medium">{c.post.title}</div>
            <RichText text={c.body} clamp className="text-sm text-muted-foreground" />
          </Link>
        </li>
      ))}
      {q.hasNextPage && <Button variant="outline" className="w-full" onClick={() => q.fetchNextPage()}>Load more</Button>}
    </ul>
  );
}

const TABS = [
  { key: "posts", icon: FileText },
  { key: "comments", icon: MessageSquare },
  { key: "saved", icon: Bookmark },
  { key: "wishlist", icon: Heart },
] as const;

/**
 * My profile (private): avatar initials, display name, college and join date — no karma, followers or badges.
 * Tabs: Posts, Comments (incl. anonymous ones, with a mode label), Saved, Wishlist. Gear → Settings.
 */
export default function MePage() {
  const { user } = useSession();
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  useEffect(() => { document.title = "Profile · Unicycle"; }, []);
  if (!user) return <Navigate to="/auth?next=/me" replace />;
  const tab = (TABS.find((x) => x.key === params.get("tab"))?.key || "posts") as (typeof TABS)[number]["key"];
  const p = user.profile || {};
  return (
    <AppShell>
      <div className="mx-auto max-w-3xl space-y-5">
        <header className="surface flex items-center gap-4 p-5">
          <UserAvatar name={p.full_name} size={64} />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-2xl font-semibold">{p.full_name}</h1>
            <p className="truncate text-sm text-muted-foreground">{[p.college, p.city].filter(Boolean).join(" · ")}</p>
            {p.created_at && <p className="text-xs text-muted-foreground">{t("profile.joined", { date: new Date(p.created_at).toLocaleDateString(undefined, { month: "long", year: "numeric" }) })}</p>}
          </div>
          <Button asChild variant="outline" size="icon" className="h-11 w-11 shrink-0" aria-label={t("profile.settings")}>
            <Link to="/settings"><Settings className="h-5 w-5" /></Link>
          </Button>
        </header>

        <div role="tablist" aria-label="Profile" className="grid grid-cols-4 gap-1 rounded-2xl border bg-card p-1">
          {TABS.map((x) => (
            <button key={x.key} role="tab" aria-selected={tab === x.key} onClick={() => setParams(x.key === "posts" ? {} : { tab: x.key }, { replace: true })}
              className={cn("flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl text-xs font-medium sm:flex-row sm:gap-1.5 sm:text-sm", tab === x.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>
              <x.icon className="h-4 w-4" aria-hidden="true" />{t(`profile.${x.key}`)}
            </button>
          ))}
        </div>
        {(tab === "posts" || tab === "comments") && <p className="text-xs text-muted-foreground">{t("profile.privateNote")}</p>}

        {tab === "posts" && <PostsTab path="posts" />}
        {tab === "comments" && <CommentsTab />}
        {tab === "saved" && <PostsTab path="saved" />}
        {tab === "wishlist" && <WishlistGrid />}
      </div>
    </AppShell>
  );
}
