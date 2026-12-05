import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowBigUp, ArrowBigDown, MessageCircle, Bookmark, BookmarkCheck, Share2, MoreHorizontal, Flag, Pin, Lock,
  Megaphone, Trash2, Pencil, ShieldAlert, ExternalLink, Ban,
} from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { CommunityIcon, RichText, TimeAgo, formatINR, compact } from "./primitives";
import { AliasAvatar, AuthorName } from "@/components/identity/Identity";
import { StartChatButton } from "@/components/dm/StartChatButton";
import { RemovePostDialog, hasAdminSession } from "./RemovePostDialog";
import { useLoginSheet } from "@/components/auth/LoginSheet";
import { ReportDialog } from "./ReportDialog";
import { api, ApiError, mediaSrc } from "@/lib/platform/client";
import { useSession } from "@/lib/platform/hooks";
import type { Post } from "@/lib/platform/types";
import { cn } from "@/lib/utils";

export function postUrl(p: Pick<Post, "id" | "community">) {
  return `/c/${p.community.slug}/p/${p.id}`;
}

/** Up/down vote control with optimistic updates. Guests are sent to sign in. */
export function VoteButtons({ score, vote, onVote, disabled, orientation = "vertical", size = "md" }: {
  score: number; vote: -1 | 0 | 1; onVote: (v: -1 | 0 | 1) => void; disabled?: boolean; orientation?: "vertical" | "horizontal"; size?: "sm" | "md";
}) {
  const icon = size === "sm" ? "h-4 w-4" : "h-5 w-5";
  return (
    <div className={cn("flex items-center", orientation === "vertical" ? "flex-col gap-0.5" : "gap-1 rounded-full bg-muted/70 px-1")} aria-label="Votes">
      <button type="button" disabled={disabled} onClick={() => onVote(vote === 1 ? 0 : 1)} aria-pressed={vote === 1} aria-label="Upvote"
        className={cn("rounded-full p-1 transition hover:bg-community-emerald/10", vote === 1 ? "text-community-emerald" : "text-muted-foreground hover:text-community-emerald")}>
        <ArrowBigUp className={cn(icon, vote === 1 && "fill-current")} />
      </button>
      <span className={cn("min-w-[2ch] text-center text-sm font-semibold tabular-nums", vote === 1 && "text-community-emerald", vote === -1 && "text-community-rose")}>{compact(score)}</span>
      <button type="button" disabled={disabled} onClick={() => onVote(vote === -1 ? 0 : -1)} aria-pressed={vote === -1} aria-label="Downvote"
        className={cn("rounded-full p-1 transition hover:bg-community-rose/10", vote === -1 ? "text-community-rose" : "text-muted-foreground hover:text-community-rose")}>
        <ArrowBigDown className={cn(icon, vote === -1 && "fill-current")} />
      </button>
    </div>
  );
}

export function ListingCard({ listing }: { listing: NonNullable<Post["listing"]> }) {
  if (listing.unavailable) {
    return <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">This listing isn't available in your college or city.</div>;
  }
  return (
    <Link to={`/product/${listing.id}`} className="flex gap-4 overflow-hidden rounded-2xl border bg-muted/40 p-3 transition hover:bg-muted/70" onClick={(e) => e.stopPropagation()}>
      <img src={mediaSrc(listing.image) || "/placeholder.svg"} alt="" loading="lazy" className="h-24 w-24 shrink-0 rounded-xl object-cover bg-muted sm:h-28 sm:w-28" />
      <div className="min-w-0 flex-1 py-1">
        <div className="line-clamp-2 font-semibold">{listing.title}</div>
        <div className="mt-1 text-lg font-semibold">{formatINR(listing.price)}{listing.negotiable && <span className="ml-2 text-xs font-normal text-muted-foreground">negotiable</span>}</div>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {listing.condition && <span className="pill">{listing.condition.replace("-", " ")}</span>}
          {listing.college && <span>{listing.college}</span>}
        </div>
      </div>
      <span className="self-center text-xs font-semibold text-secondary">View listing →</span>
    </Link>
  );
}

export function PollView({ post, onChange }: { post: Post; onChange?: (poll: Post["poll"]) => void }) {
  const { requireAuth } = useLoginSheet();
  const [poll, setPoll] = useState(post.poll!);
  const vote = async (optionId: string) => {
    if (!requireAuth()) return;
    try {
      const res = await api<{ poll: Post["poll"] }>(`/posts/${post.id}/poll`, { body: { optionId } });
      setPoll(res.poll!);
      onChange?.(res.poll);
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not vote"); }
  };
  const voted = Boolean(poll.myOptionId);
  return (
    <div className="space-y-2" role="group" aria-label="Poll">
      {poll.options.map((o) => {
        const pct = poll.totalVotes ? Math.round((o.votes / poll.totalVotes) * 100) : 0;
        const mine = poll.myOptionId === o.id;
        return (
          <button key={o.id} type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); vote(o.id); }} aria-pressed={mine}
            className={cn("relative w-full overflow-hidden rounded-2xl border px-4 py-3 text-left text-sm transition hover:border-foreground/30", mine && "border-foreground/40")}>
            {voted && <span className="absolute inset-y-0 left-0 bg-secondary/15 transition-all" style={{ width: `${pct}%` }} aria-hidden="true" />}
            <span className="relative flex justify-between gap-3"><span className={cn(mine && "font-semibold")}>{o.label}</span>{voted && <span className="tabular-nums text-muted-foreground">{pct}%</span>}</span>
          </button>
        );
      })}
      <p className="text-xs text-muted-foreground">{poll.totalVotes} vote{poll.totalVotes === 1 ? "" : "s"}{voted ? " · tap another option to change your vote" : ""}</p>
    </div>
  );
}

export function LinkPreview({ link }: { link: NonNullable<Post["link"]> }) {
  let host = "";
  try { host = new URL(link.url).hostname.replace(/^www\./, ""); } catch { /* ignore */ }
  return (
    <a href={link.url} target="_blank" rel="noopener noreferrer nofollow ugc" onClick={(e) => e.stopPropagation()} className="flex overflow-hidden rounded-2xl border transition hover:bg-muted/50">
      <div className="min-w-0 flex-1 p-4">
        <div className="flex items-center gap-1 text-xs text-muted-foreground"><ExternalLink className="h-3 w-3" />{host}</div>
        <div className="mt-1 line-clamp-2 font-medium">{link.title || link.url}</div>
        {link.description && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{link.description}</p>}
      </div>
      {link.image && <img src={link.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="hidden w-36 shrink-0 object-cover sm:block" />}
    </a>
  );
}

export function usePostActions(post: Post, onUpdate?: (p: Post) => void, onRemove?: () => void) {
  const { requireAuth } = useLoginSheet();
  const qc = useQueryClient();
  const [state, setState] = useState(post);
  const update = (p: Post) => { setState(p); onUpdate?.(p); };

  const vote = useMutation({
    mutationFn: (value: -1 | 0 | 1) => api<{ score: number; vote: -1 | 0 | 1 }>(`/posts/${post.id}/vote`, { body: { value } }),
    onMutate: (value) => {
      const prev = state;
      const delta = value - prev.viewer.vote;
      update({ ...prev, score: prev.score + delta, viewer: { ...prev.viewer, vote: value } });
      return { prev };
    },
    onError: (e, _v, ctx) => { if (ctx) update(ctx.prev); toast.error(e instanceof ApiError ? e.message : "Vote failed"); },
    onSuccess: (r) => setState((s) => ({ ...s, score: r.score })),
  });

  const onVote = (v: -1 | 0 | 1) => { if (requireAuth()) vote.mutate(v); };
  const toggleSave = async () => {
    if (!requireAuth()) return;
    const saved = !state.viewer.saved;
    update({ ...state, viewer: { ...state.viewer, saved } });
    try { await api(`/posts/${post.id}/save`, { method: saved ? "POST" : "DELETE" }); qc.invalidateQueries({ queryKey: ["me", "saved"] }); }
    catch { update({ ...state }); toast.error("Could not update saved posts"); }
  };
  const share = async () => {
    const url = `${window.location.origin}${postUrl(post)}`;
    if (navigator.share) { try { await navigator.share({ title: post.title, url }); return; } catch { /* fall through */ } }
    await navigator.clipboard.writeText(url);
    toast.success("Link copied");
  };
  const moderate = async (action: string) => {
    let reason: string | undefined;
    if (action === "remove") { reason = window.prompt("Reason for removal (shown to the author):") || undefined; if (reason === undefined) return; }
    try {
      const res = await api<{ post: Post }>(`/posts/${post.id}/moderate`, { body: { action, reason } });
      update(res.post);
      toast.success("Done");
      if (action === "remove") onRemove?.();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Action failed"); }
  };
  const remove = async () => {
    if (!window.confirm("Delete this post? This cannot be undone.")) return;
    try { await api(`/posts/${post.id}`, { method: "DELETE" }); toast.success("Post deleted"); onRemove?.(); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not delete"); }
  };
  return { state, update, onVote, toggleSave, share, moderate, remove, afterRemove: () => onRemove?.() };
}

/** Block whoever wrote a post/comment/message — works on anonymous content without revealing the account. */
export async function blockAuthor(type: "post" | "comment" | "message", id: string | number, label: string) {
  if (!window.confirm(`Block ${label}? You won't see their posts, comments or messages.`)) return;
  try { await api("/me/blocks", { body: { context: { type, id: String(id) } } }); toast.success(`Blocked ${label}`); }
  catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not block"); }
}

export function PostMenu({ post, actions, onReport, onEdit }: { post: Post; actions: ReturnType<typeof usePostActions>; onReport: () => void; onEdit?: () => void }) {
  const { isSignedIn } = useSession();
  // Round 3: Delete with a reason — community moderators (their communities) or platform admins (any community).
  const [removeAs, setRemoveAs] = useState<"admin" | "moderator" | null>(null);
  const admin = hasAdminSession();
  const live = post.status !== "removed" && post.status !== "deleted";
  return (
    <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Post options" onClick={(e) => e.stopPropagation()}><MoreHorizontal className="h-4 w-4" /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
        {post.viewer.isAuthor && onEdit && <DropdownMenuItem onClick={onEdit}><Pencil className="mr-2 h-4 w-4" />Edit</DropdownMenuItem>}
        {post.viewer.isAuthor && <DropdownMenuItem onClick={actions.remove} className="text-destructive"><Trash2 className="mr-2 h-4 w-4" />Delete</DropdownMenuItem>}
        {isSignedIn && !post.viewer.isAuthor && <DropdownMenuItem onClick={onReport}><Flag className="mr-2 h-4 w-4" />Report</DropdownMenuItem>}
        {isSignedIn && !post.viewer.isAuthor && <DropdownMenuItem onClick={() => blockAuthor("post", post.id, post.author.name)}><Ban className="mr-2 h-4 w-4" />Block {post.author.name}</DropdownMenuItem>}
        {post.viewer.canModerate && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => actions.moderate(post.isPinned ? "unpin" : "pin")}><Pin className="mr-2 h-4 w-4" />{post.isPinned ? "Unpin" : "Pin"}</DropdownMenuItem>
            <DropdownMenuItem onClick={() => actions.moderate(post.isLocked ? "unlock" : "lock")}><Lock className="mr-2 h-4 w-4" />{post.isLocked ? "Unlock" : "Lock comments"}</DropdownMenuItem>
            {post.status === "pending" && <DropdownMenuItem onClick={() => actions.moderate("approve")}><ShieldAlert className="mr-2 h-4 w-4" />Approve</DropdownMenuItem>}
            {post.status === "removed" ? (
              <DropdownMenuItem onClick={() => actions.moderate("restore")}><ShieldAlert className="mr-2 h-4 w-4" />Restore</DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => setRemoveAs("moderator")} className="text-destructive"><Trash2 className="mr-2 h-4 w-4" />Delete post</DropdownMenuItem>
            )}
          </>
        )}
        {admin && !post.viewer.canModerate && !post.viewer.isAuthor && live && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setRemoveAs("admin")} className="text-destructive"><Trash2 className="mr-2 h-4 w-4" />Delete post (admin)</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
    {removeAs && (
      <RemovePostDialog post={post} as={removeAs} open={Boolean(removeAs)} onOpenChange={(o) => { if (!o) setRemoveAs(null); }}
        onRemoved={(updated) => { actions.update(updated || { ...post, status: "removed" }); actions.afterRemove(); }} />
    )}
    </>
  );
}

export function PostMeta({ post, showCommunity }: { post: Post; showCommunity?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      {showCommunity && (
        <Link to={`/c/${post.community.slug}`} onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:underline">
          <CommunityIcon icon={post.community.icon} accent={post.community.accent} size="sm" className="h-5 w-5 rounded-md [&_svg]:h-3 [&_svg]:w-3" />{post.community.name}
        </Link>
      )}
      {showCommunity && <span aria-hidden="true">·</span>}
      <span className="inline-flex min-w-0 items-center gap-1.5"><AliasAvatar author={post.author} size={20} /><AuthorName author={post.author} className="text-xs" /></span>
      <span aria-hidden="true">·</span>
      <TimeAgo date={post.createdAt} />
      {post.editedAt && <span className="italic">· edited</span>}
      {post.isPinned && <span className="inline-flex items-center gap-1 text-community-emerald"><Pin className="h-3 w-3" />Pinned</span>}
      {post.isAnnouncement && <span className="inline-flex items-center gap-1 text-community-rose"><Megaphone className="h-3 w-3" />Announcement</span>}
      {post.isLocked && <span className="inline-flex items-center gap-1"><Lock className="h-3 w-3" />Locked</span>}
      {post.status === "pending" && <span className="pill border-amber-500/30 py-0 text-community-amber">Awaiting approval</span>}
      {post.status === "removed" && <span className="pill border-destructive/30 py-0 text-destructive">Removed{post.removedReason ? `: ${post.removedReason}` : ""}</span>}
    </div>
  );
}

export function PostBody({ post, full }: { post: Post; full?: boolean }) {
  return (
    <div className="space-y-3">
      {post.body && <RichText text={post.body} clamp={!full} className={cn("text-[15px]", !full && "text-foreground/85")} />}
      {post.listing && <ListingCard listing={post.listing} />}
      {post.link && <LinkPreview link={post.link} />}
      {post.poll && <PollView post={post} />}
    </div>
  );
}

/** Feed card. Clicking anywhere opens the post; inner controls stop propagation. */
export function PostCard({ post: initial, showCommunity = true, onRemove }: { post: Post; showCommunity?: boolean; onRemove?: () => void }) {
  const navigate = useNavigate();
  const actions = usePostActions(initial, undefined, onRemove);
  const post = actions.state;
  const [reporting, setReporting] = useState(false);
  const open = () => navigate(postUrl(post));
  return (
    <article
      className={cn("surface group flex cursor-pointer gap-3 p-4 transition hover:border-foreground/15 hover:shadow-md sm:p-5", post.status !== "published" && "opacity-80")}
      onClick={open}
      onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) open(); }}
      tabIndex={0}
      aria-labelledby={`post-${post.id}-title`}
    >
      <div className="hidden sm:block" onClick={(e) => e.stopPropagation()}>
        <VoteButtons score={post.score} vote={post.viewer.vote} onVote={actions.onVote} disabled={post.viewer.isAuthor} />
      </div>
      <div className="min-w-0 flex-1 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <PostMeta post={post} showCommunity={showCommunity} />
          <PostMenu post={post} actions={actions} onReport={() => setReporting(true)} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <h3 id={`post-${post.id}-title`} className="text-lg font-semibold leading-snug">
            <Link to={postUrl(post)} onClick={(e) => e.stopPropagation()} className="focus-visible:underline">{post.title}</Link>
          </h3>
        </div>
        <PostBody post={post} />
        {/* Wraps instead of overflowing the card on narrow screens (320–430px). */}
        <div className="flex min-w-0 flex-wrap items-center gap-1 pt-1 text-sm text-muted-foreground" onClick={(e) => e.stopPropagation()}>
          <div className="sm:hidden"><VoteButtons orientation="horizontal" size="sm" score={post.score} vote={post.viewer.vote} onVote={actions.onVote} disabled={post.viewer.isAuthor} /></div>
          <Button asChild variant="ghost" size="sm" className="text-muted-foreground"><Link to={postUrl(post)}><MessageCircle className="h-4 w-4" />{post.commentCount}</Link></Button>
          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={actions.toggleSave} aria-pressed={post.viewer.saved}>
            {post.viewer.saved ? <BookmarkCheck className="h-4 w-4 text-secondary" /> : <Bookmark className="h-4 w-4" />}<span className="hidden sm:inline">{post.viewer.saved ? "Saved" : "Save"}</span>
          </Button>
          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={actions.share}><Share2 className="h-4 w-4" /><span className="hidden sm:inline">Share</span></Button>
          {!post.viewer.isAuthor && post.author.handle !== "deleted" && <StartChatButton context={{ type: "post", id: post.id }} variant="ghost" className="text-muted-foreground" />}
        </div>
      </div>
      <ReportDialog target={{ type: "post", id: post.id, label: "post" }} open={reporting} onOpenChange={setReporting} />
    </article>
  );
}
