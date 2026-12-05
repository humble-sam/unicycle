import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { PostCard } from "@/components/platform/PostCard";
import { CommunityIcon, EmptyState, PostSkeleton, UserAvatar, VerifiedBadge, compact } from "@/components/platform/primitives";
import { api } from "@/lib/platform/client";
import type { Post, PublicAuthor } from "@/lib/platform/types";
import { AuthorName } from "@/components/identity/Identity";
import { cn } from "@/lib/utils";

type Tab = "all" | "posts" | "comments" | "communities";
interface Results {
  posts?: Post[];
  comments?: { id: string; body: string; postId: string; postTitle: string; community: { slug: string; name: string }; author: PublicAuthor | null }[];
  communities?: { id: string; slug: string; name: string; tagline: string; icon: string; accent: string; memberCount: number }[];
}

export default function SearchPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") || "";
  const [tab, setTab] = useState<Tab>("all");
  const [draft, setDraft] = useState(q);
  const r = useQuery({ queryKey: ["search", q, tab], queryFn: () => api<Results>("/search", { query: { q, type: tab } }), enabled: q.length >= 2 });
  const d = r.data;
  const empty = d && !d.posts?.length && !d.comments?.length && !d.communities?.length;
  return (
    <AppShell>
      <div className="mx-auto max-w-4xl space-y-6">
        <form role="search" onSubmit={(e) => { e.preventDefault(); if (draft.trim().length >= 2) setParams({ q: draft.trim() }); }} className="relative">
          <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
          <input value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus placeholder="Search posts, comments, communities and people" aria-label="Search" className="h-14 w-full rounded-full border bg-card pl-12 pr-4 text-lg outline-none focus:border-ring" />
        </form>
        <div role="tablist" className="flex flex-wrap gap-2">
          {(["all", "posts", "comments", "communities"] as Tab[]).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cn("rounded-full border px-4 py-1.5 text-sm font-medium capitalize", tab === t ? "border-foreground bg-foreground text-background" : "bg-card hover:bg-muted")}>{t}</button>
          ))}
        </div>
        {q.length < 2 && <EmptyState icon={Search} title="Search Unicycle" body="Type at least 2 characters. Only content you're allowed to see is searched." />}
        {r.isLoading && <PostSkeleton />}
        {empty && <EmptyState icon={Search} title={`No results for “${q}”`} body="Try fewer or different words." />}
        {d?.communities && d.communities.length > 0 && (
          <section><h2 className="mb-3 font-semibold">Communities</h2>
            <div className="grid gap-3 sm:grid-cols-2">{d.communities.map((c) => (
              <Link key={c.id} to={`/c/${c.slug}`} className="surface flex items-center gap-3 p-4 hover:shadow-md"><CommunityIcon icon={c.icon} accent={c.accent} /><div className="min-w-0"><div className="font-medium">{c.name}</div><div className="truncate text-xs text-muted-foreground">{compact(c.memberCount)} members · {c.tagline}</div></div></Link>
            ))}</div>
          </section>
        )}
        {d?.posts && d.posts.length > 0 && <section className="space-y-3"><h2 className="font-semibold">Posts</h2>{d.posts.map((p) => <PostCard key={p.id} post={p} />)}</section>}
        {d?.comments && d.comments.length > 0 && (
          <section className="space-y-3"><h2 className="font-semibold">Comments</h2>
            {d.comments.map((c) => (
              <Link key={c.id} to={`/c/${c.community.slug}/p/${c.postId}#comment-${c.id}`} className="surface block p-4 hover:shadow-md">
                <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground"><AuthorName author={c.author} className="text-xs" /> on <b className="text-foreground">{c.postTitle}</b> · {c.community.name}</div>
                <p className="mt-1 line-clamp-3 text-sm">{c.body}</p>
              </Link>
            ))}
          </section>
        )}
      </div>
    </AppShell>
  );
}
