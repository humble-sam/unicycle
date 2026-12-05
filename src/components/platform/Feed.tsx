import { useEffect, useRef } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Flame, Sparkles, Inbox } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { PostCard } from "./PostCard";
import { EmptyState, ErrorState, PostSkeleton } from "./primitives";
import { api } from "@/lib/platform/client";
import type { Post } from "@/lib/platform/types";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

// Round 2: exactly two sorts (New, Trending). See docs/RANKING.md for the Trending formula.
const SORTS = [
  { key: "new", icon: Sparkles },
  { key: "trending", icon: Flame },
] as const;

interface FeedPage { posts: Post[]; hasMore: boolean; nextOffset: number | null }

/**
 * Infinite feed with the New / Trending switch (kept in the URL so links and refresh preserve it).
 * feed: "home" (my joined communities) | "community" (one community, slug in `community`).
 */
export function Feed({ feed, community, showCommunity = true, emptyAction, emptyTitle, emptyBody }: {
  feed: "home" | "all" | "community"; community?: string; showCommunity?: boolean; emptyAction?: React.ReactNode; emptyTitle?: string; emptyBody?: string;
}) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const sort = (params.get("sort") === "trending" ? "trending" : "new") as (typeof SORTS)[number]["key"];
  const set = (k: string, v: string) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }); };

  const q = useInfiniteQuery({
    queryKey: ["feed", feed, community, sort],
    queryFn: ({ pageParam }) => api<FeedPage>("/posts", { query: { feed, community, sort, offset: pageParam, limit: 15 } }),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset ?? undefined,
  });

  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting && q.hasNextPage && !q.isFetchingNextPage) q.fetchNextPage(); }, { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [q.hasNextPage, q.isFetchingNextPage, q.fetchNextPage]);

  const posts = q.data?.pages.flatMap((p) => p.posts) || [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Sort posts" className="flex rounded-full border bg-card p-1 shadow-sm">
          {SORTS.map((s) => (
            <button key={s.key} role="tab" aria-selected={sort === s.key} onClick={() => set("sort", s.key === "new" ? "" : s.key)}
              className={cn("inline-flex min-h-10 items-center gap-1.5 rounded-full px-4 text-sm font-medium transition", sort === s.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
              <s.icon className="h-3.5 w-3.5" />{t(`feed.${s.key}`)}
            </button>
          ))}
        </div>
      </div>

      {q.isLoading && <div className="space-y-4">{[0, 1, 2].map((i) => <PostSkeleton key={i} />)}</div>}
      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && posts.length === 0 && <EmptyState icon={Inbox} title={emptyTitle || t("feed.noPosts")} body={emptyBody || (feed === "home" ? t("home.emptyJoinedBody") : t("landing.emptyPosts"))} action={emptyAction} />}
      <div className="space-y-4">
        {posts.map((p) => <PostCard key={p.id} post={p} showCommunity={showCommunity} onRemove={() => q.refetch()} />)}
      </div>
      <div ref={sentinel} aria-hidden="true" />
      {q.isFetchingNextPage && <PostSkeleton />}
      {q.data && posts.length > 0 && !q.hasNextPage && <p className="py-6 text-center text-sm text-muted-foreground">{t("feed.endOfFeed")}</p>}
    </div>
  );
}
