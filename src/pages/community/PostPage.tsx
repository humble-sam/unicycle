import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Bookmark, BookmarkCheck, Share2, MessageCircle } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { VoteButtons, PostMeta, PostBody, PostMenu, usePostActions } from "@/components/platform/PostCard";
import { CommentsSection } from "@/components/platform/Comments";
import { StartChatButton } from "@/components/dm/StartChatButton";
import { ReportDialog } from "@/components/platform/ReportDialog";
import { ErrorState, PostSkeleton, CommunityIcon } from "@/components/platform/primitives";
import { api, ApiError } from "@/lib/platform/client";
import type { CommunityDetail, Post } from "@/lib/platform/types";
import NotFound from "@/pages/NotFound";

function PostView({ initial, detail }: { initial: Post; detail?: CommunityDetail }) {
  const navigate = useNavigate();
  const actions = usePostActions(initial, undefined, () => navigate(`/c/${initial.community.slug}`));
  const post = actions.state;
  const [reporting, setReporting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(post.body || "");
  useEffect(() => { document.title = `${post.title} · ${post.community.name}`; }, [post.title, post.community.name]);
  useEffect(() => {
    if (window.location.hash.startsWith("#comment-")) setTimeout(() => document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ behavior: "smooth", block: "center" }), 600);
  }, []);
  const saveEdit = async () => {
    try { const r = await api<{ post: Post }>(`/posts/${post.id}`, { method: "PATCH", body: { body: draft } }); actions.update(r.post); setEditing(false); toast.success("Post updated"); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not save"); }
  };
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <article className="min-w-0 space-y-6">
        <div className="surface flex gap-4 p-5 sm:p-7">
          <div className="hidden sm:block"><VoteButtons score={post.score} vote={post.viewer.vote} onVote={actions.onVote} disabled={post.viewer.isAuthor} /></div>
          <div className="min-w-0 flex-1 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <PostMeta post={post} showCommunity />
              <PostMenu post={post} actions={actions} onReport={() => setReporting(true)} onEdit={() => setEditing(true)} />
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl font-semibold leading-tight sm:text-3xl">{post.title}</h1>
            </div>
            {editing ? (
              <div className="space-y-2">
                <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} className="min-h-[160px]" maxLength={40000} aria-label="Edit post" />
                <div className="flex gap-2"><Button size="sm" onClick={saveEdit}>Save</Button><Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button></div>
              </div>
            ) : <PostBody post={post} full />}
            <div className="flex flex-wrap items-center gap-1 border-t pt-3 text-muted-foreground">
              <div className="sm:hidden"><VoteButtons orientation="horizontal" size="sm" score={post.score} vote={post.viewer.vote} onVote={actions.onVote} disabled={post.viewer.isAuthor} /></div>
              <span className="inline-flex items-center gap-1.5 px-3 text-sm"><MessageCircle className="h-4 w-4" />{post.commentCount} comments</span>
              <Button variant="ghost" size="sm" onClick={actions.toggleSave}>{post.viewer.saved ? <BookmarkCheck className="h-4 w-4 text-secondary" /> : <Bookmark className="h-4 w-4" />}{post.viewer.saved ? "Saved" : "Save"}</Button>
              <Button variant="ghost" size="sm" onClick={actions.share}><Share2 className="h-4 w-4" />Share</Button>
              {!post.viewer.isAuthor && post.author.handle !== "deleted" && <StartChatButton context={{ type: "post", id: post.id }} variant="ghost" />}
            </div>
          </div>
        </div>
        {post.status === "published" && <CommentsSection post={post} />}
      </article>
      <aside className="space-y-4">
        {detail && (
          <section className="surface p-5">
            <Link to={`/c/${detail.community.slug}`} className="flex items-center gap-3">
              <CommunityIcon icon={detail.community.icon} accent={detail.community.accent} />
              <div><div className="font-semibold">{detail.community.name}</div><div className="text-xs text-muted-foreground">{detail.community.memberCount} members</div></div>
            </Link>
            <p className="mt-3 text-sm text-muted-foreground">{detail.community.tagline}</p>
            <p className="mt-3 text-xs text-muted-foreground">Unicycle never shows who is behind an alias, but people can sometimes guess from writing style or timing.</p>
            <ol className="mt-4 list-decimal space-y-1 pl-4 text-sm">{detail.rules.slice(0, 4).map((r) => <li key={r.id}>{r.title}</li>)}</ol>
          </section>
        )}
        {(post.listing || post.community.template === "buysell") && (
          <section className="surface p-5 text-sm text-muted-foreground">
            <h2 className="font-semibold text-foreground">Trading safely</h2>
            <p className="mt-2">Meet in public on campus, inspect before paying, and never share OTPs. Report anything suspicious using the ⋯ menu.</p>
          </section>
        )}
      </aside>
      <ReportDialog target={{ type: "post", id: post.id, label: "post" }} open={reporting} onOpenChange={setReporting} />
    </div>
  );
}

export default function PostPage() {
  const { postId = "" } = useParams();
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ["post", postId], queryFn: () => api<{ post: Post }>(`/posts/${postId}`), retry: false });
  const slug = q.data?.post.community.slug;
  const detail = useQuery({ queryKey: ["community", slug], queryFn: () => api<CommunityDetail>(`/communities/${slug}`), enabled: Boolean(slug) });
  if (q.error instanceof ApiError && q.error.status === 404) return <NotFound />;
  return (
    <AppShell wide>
      <div className="mx-auto w-full max-w-6xl space-y-4">
        <Button variant="ghost" size="sm" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate(slug ? `/c/${slug}` : "/home"))}><ArrowLeft className="h-4 w-4" />Back</Button>
        {q.isLoading && <PostSkeleton />}
        {q.isError && !(q.error instanceof ApiError && q.error.status === 404) && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
        {q.data && <PostView key={q.data.post.id} initial={q.data.post} detail={detail.data} />}
      </div>
    </AppShell>
  );
}
