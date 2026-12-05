import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { MessageSquare, MoreHorizontal, Flag, Pencil, Trash2, ShieldAlert, EyeOff, ChevronDown, ChevronRight, Ban } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { AliasAvatar, AuthorName, IdentityToggle } from "@/components/identity/Identity";
import { useCommunityIdentity } from "@/components/identity/useCommunityIdentity";
import { StartChatButton } from "@/components/dm/StartChatButton";
import { useLoginSheet } from "@/components/auth/LoginSheet";
import { VoteButtons, blockAuthor } from "./PostCard";
import { ReportDialog, type ReportTarget } from "./ReportDialog";
import { RichText, TimeAgo, EmptyState, Skeleton } from "./primitives";
import { api, ApiError } from "@/lib/platform/client";
import { useSession } from "@/lib/platform/hooks";
import type { Comment, Post } from "@/lib/platform/types";
import { cn } from "@/lib/utils";

interface Node extends Comment { children: Node[] }

function buildTree(list: Comment[]): Node[] {
  const map = new Map<string, Node>();
  list.forEach((c) => map.set(c.id, { ...c, children: [] }));
  const roots: Node[] = [];
  map.forEach((n) => {
    if (n.parentId && map.has(n.parentId)) map.get(n.parentId)!.children.push(n);
    else roots.push(n);
  });
  return roots;
}

/** Comment box with the identity chip (anonymous alias / real name); the mode is stored with the comment. */
export function CommentComposer({ postId, communitySlug, parentId, onPosted, onCancel, autoFocus, placeholder = "Add a comment…" }: {
  postId: string; communitySlug: string; parentId?: string; onPosted: (c: Comment) => void; onCancel?: () => void; autoFocus?: boolean; placeholder?: string;
}) {
  const { identity, mode, setMode } = useCommunityIdentity(communitySlug);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!body.trim()) return;
    setBusy(true);
    try {
      const r = await api<{ comment: Comment }>(`/posts/${postId}/comments`, { body: { body, parentId, mode } });
      setBody("");
      onPosted(r.comment);
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not post comment"); }
    finally { setBusy(false); }
  };
  return (
    <div className="space-y-2 rounded-2xl border bg-card p-2 focus-within:border-ring">
      <IdentityToggle mode={mode} onChange={setMode} verb="comment" alias={identity?.alias} displayName={identity?.displayName} />
      <Textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder={placeholder} autoFocus={autoFocus} maxLength={10000}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(); }}
        className="min-h-[72px] resize-y border-0 bg-transparent p-2 text-base focus-visible:ring-0 sm:text-sm" aria-label={placeholder} />
      <div className="flex items-center justify-end gap-2 px-1">
        {onCancel && <Button variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>}
        <Button size="sm" className="min-h-10" onClick={submit} disabled={busy || !body.trim()}>{busy ? "Posting…" : "Comment"}</Button>
      </div>
    </div>
  );
}

function CommentNode({ node, post, onChange, onReport }: { node: Node; post: Post; onChange: () => void; onReport: (t: ReportTarget) => void }) {
  const { isSignedIn } = useSession();
  const { requireAuth } = useLoginSheet();
  const [c, setC] = useState(node);
  const [replying, setReplying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(node.body);
  const [collapsed, setCollapsed] = useState(false);
  const live = c.status === "published";

  const vote = async (value: -1 | 0 | 1) => {
    if (!requireAuth()) return;
    const prev = c;
    setC({ ...c, score: c.score + (value - c.viewer.vote), viewer: { ...c.viewer, vote: value } });
    try { const r = await api<{ score: number }>(`/comments/${c.id}/vote`, { body: { value } }); setC((s) => ({ ...s, score: r.score })); }
    catch (e) { setC(prev); toast.error(e instanceof ApiError ? e.message : "Vote failed"); }
  };
  const saveEdit = async () => {
    try { const r = await api<{ body: string; editedAt: string }>(`/comments/${c.id}`, { method: "PATCH", body: { body: draft } }); setC({ ...c, body: r.body, editedAt: r.editedAt }); setEditing(false); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not save"); }
  };
  const del = async () => {
    if (!window.confirm("Delete this comment?")) return;
    try { await api(`/comments/${c.id}`, { method: "DELETE" }); setC({ ...c, status: "deleted", body: "[deleted]", author: null }); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not delete"); }
  };
  const moderate = async (action: "remove" | "restore") => {
    try { await api(`/comments/${c.id}/moderate`, { body: { action } }); onChange(); } catch (e) { toast.error(e instanceof ApiError ? e.message : "Failed"); }
  };

  return (
    <li id={`comment-${c.id}`} className="relative">
      <div className="flex gap-3">
        <div className="flex flex-col items-center">
          {c.author ? <AliasAvatar author={c.author} size={30} /> : <span className="flex h-[30px] w-[30px] items-center justify-center rounded-full bg-muted"><EyeOff className="h-3.5 w-3.5 text-muted-foreground" /></span>}
          {(c.children.length > 0 || replying) && !collapsed && (
            <button type="button" onClick={() => setCollapsed(true)} className="mt-1 w-full flex-1 cursor-pointer" aria-label="Collapse thread"><span className="mx-auto block h-full w-px bg-border hover:bg-foreground/40" /></button>
          )}
        </div>
        <div className="min-w-0 flex-1 pb-3">
          <div className="flex flex-wrap items-center gap-x-2 text-xs">
            <AuthorName author={c.author} className="text-xs" />
            <span className="text-muted-foreground">·</span><TimeAgo date={c.createdAt} />
            {c.editedAt && <span className="italic text-muted-foreground">· edited</span>}
            {collapsed && <button type="button" onClick={() => setCollapsed(false)} className="inline-flex min-h-9 items-center gap-0.5 font-medium text-secondary"><ChevronRight className="h-3 w-3" />{c.children.length} hidden</button>}
          </div>
          {!collapsed && (
            <>
              {editing ? (
                <div className="mt-2 space-y-2">
                  <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={10000} aria-label="Edit comment" />
                  <div className="flex gap-2"><Button size="sm" onClick={saveEdit}>Save</Button><Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button></div>
                </div>
              ) : (
                <RichText text={c.body} className={cn("mt-1 text-sm", !live && "italic text-muted-foreground")} />
              )}
              {live && (
                <div className="mt-1 flex flex-wrap items-center gap-1 text-muted-foreground">
                  <VoteButtons orientation="horizontal" size="sm" score={c.score} vote={c.viewer.vote} onVote={vote} disabled={c.viewer.isAuthor} />
                  {!post.isLocked && <Button variant="ghost" size="sm" className="h-9 px-2 text-xs text-muted-foreground" onClick={() => { if (requireAuth()) setReplying((r) => !r); }}><MessageSquare className="h-3.5 w-3.5" />Reply</Button>}
                  {!c.viewer.isAuthor && c.author && c.author.handle !== "deleted" && <StartChatButton context={{ type: "comment", id: c.id }} variant="ghost" className="h-9 px-2 text-xs text-muted-foreground" />}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" className="h-9 w-9" aria-label="Comment options"><MoreHorizontal className="h-3.5 w-3.5" /></Button></DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                      {c.viewer.isAuthor && <DropdownMenuItem onClick={() => setEditing(true)}><Pencil className="mr-2 h-4 w-4" />Edit</DropdownMenuItem>}
                      {c.viewer.isAuthor && <DropdownMenuItem onClick={del} className="text-destructive"><Trash2 className="mr-2 h-4 w-4" />Delete</DropdownMenuItem>}
                      {isSignedIn && !c.viewer.isAuthor && <DropdownMenuItem onClick={() => onReport({ type: "comment", id: c.id, label: "comment" })}><Flag className="mr-2 h-4 w-4" />Report</DropdownMenuItem>}
                      {isSignedIn && !c.viewer.isAuthor && c.author && <DropdownMenuItem onClick={() => blockAuthor("comment", c.id, c.author!.name)}><Ban className="mr-2 h-4 w-4" />Block</DropdownMenuItem>}
                      {c.viewer.canModerate && <DropdownMenuItem onClick={() => moderate("remove")} className="text-destructive"><ShieldAlert className="mr-2 h-4 w-4" />Remove</DropdownMenuItem>}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              )}
              {!live && c.status === "removed" && c.viewer.canModerate && <Button size="sm" variant="ghost" className="h-9 text-xs" onClick={() => moderate("restore")}>Restore</Button>}
              {replying && (
                <div className="mt-2">
                  <CommentComposer postId={post.id} communitySlug={post.community.slug} parentId={c.id} autoFocus placeholder={`Reply to ${c.author?.name || "this comment"}…`}
                    onCancel={() => setReplying(false)} onPosted={() => { setReplying(false); onChange(); }} />
                </div>
              )}
              {c.children.length > 0 && (
                <ul className="mt-3 space-y-1">
                  {c.children.map((ch) => <CommentNode key={ch.id} node={ch} post={post} onChange={onChange} onReport={onReport} />)}
                </ul>
              )}
            </>
          )}
        </div>
      </div>
    </li>
  );
}

export function CommentsSection({ post }: { post: Post }) {
  const [sort, setSort] = useState<"best" | "new">("best");
  const { isSignedIn } = useSession();
  const { openSheet } = useLoginSheet();
  const qc = useQueryClient();
  const [report, setReport] = useState<ReportTarget | null>(null);
  const q = useQuery({ queryKey: ["comments", post.id, sort], queryFn: () => api<{ comments: Comment[] }>(`/posts/${post.id}/comments`, { query: { sort } }) });
  const tree = useMemo(() => buildTree(q.data?.comments || []), [q.data]);
  const refresh = () => qc.invalidateQueries({ queryKey: ["comments", post.id] });

  return (
    <section aria-label="Comments" className="space-y-5">
      {post.isLocked ? (
        <div className="rounded-2xl bg-muted p-4 text-sm text-muted-foreground">Comments are locked by moderators.</div>
      ) : isSignedIn ? (
        <CommentComposer postId={post.id} communitySlug={post.community.slug} onPosted={refresh} />
      ) : (
        <button type="button" onClick={() => openSheet()} className="min-h-11 w-full rounded-2xl border border-dashed p-4 text-sm text-muted-foreground hover:bg-muted">Sign in to join the conversation</button>
      )}
      <div className="flex items-center gap-2 text-sm">
        <span className="text-muted-foreground">Sort by</span>
        <button type="button" className="inline-flex min-h-9 items-center gap-1 font-medium" onClick={() => setSort((s) => (s === "best" ? "new" : "best"))}>
          {sort === "best" ? "Best" : "New"}<ChevronDown className="h-3.5 w-3.5" />
        </button>
      </div>
      {q.isLoading && <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16" />)}</div>}
      {q.data && tree.length === 0 && <EmptyState icon={MessageSquare} title="No comments yet" body="Start the conversation." />}
      <ul className="space-y-2">
        {tree.map((n) => <CommentNode key={n.id} node={n} post={post} onChange={refresh} onReport={setReport} />)}
      </ul>
      <ReportDialog target={report} open={Boolean(report)} onOpenChange={(o) => !o && setReport(null)} />
    </section>
  );
}
