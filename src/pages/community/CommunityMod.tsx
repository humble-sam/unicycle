import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ShieldCheck, Flag, Ban, ListX, ScrollText, Eye, Inbox } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, TimeAgo } from "@/components/platform/primitives";
import { AuthorName } from "@/components/identity/Identity";
import { useCommunity } from "./CommunityLayout";
import { api, ApiError } from "@/lib/platform/client";
import type { PublicAuthor } from "@/lib/platform/types";
import { cn } from "@/lib/utils";

type ContentType = "post" | "comment" | "message";
interface Queue {
  reports: { id: string; targetType: string; targetId: string; reason: string; details: string | null; createdAt: string;
    preview: { title: string | null; snippet: string; status: string; link: string | null; author: PublicAuthor } | null }[];
  pendingPosts: { id: string; title: string; snippet: string; createdAt: string; author: PublicAuthor }[];
}

const TABS = [
  { key: "queue", label: "Queue", icon: Flag },
  { key: "bans", label: "Bans", icon: Ban },
  { key: "words", label: "Banned words", icon: ListX },
  { key: "log", label: "Log", icon: ScrollText },
] as const;

/**
 * Community moderation without identities: content shows the author as they appear publicly. "Reveal author" needs a
 * reason and is logged; bans and timeouts are applied by content reference.
 */
export default function CommunityMod() {
  const { detail } = useCommunity();
  const c = detail.community;
  const qc = useQueryClient();
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("queue");
  const queue = useQuery({ queryKey: ["mod", c.slug, "queue"], queryFn: () => api<Queue>(`/mod/${c.slug}/queue`), enabled: tab === "queue" });
  const bans = useQuery({ queryKey: ["mod", c.slug, "bans"], queryFn: () => api<{ banned: { token: string; reason: string | null; bannedUntil: string | null }[] }>(`/mod/${c.slug}/banned`), enabled: tab === "bans" });
  const words = useQuery({ queryKey: ["mod", c.slug, "words"], queryFn: () => api<{ words: { id: string; word: string; action: string }[] }>(`/mod/${c.slug}/banned-words`), enabled: tab === "words" });
  const log = useQuery({ queryKey: ["mod", c.slug, "log"], queryFn: () => api<{ log: { id: number; action: string; targetType: string; targetId: string | null; reason: string | null; actor: string | null; createdAt: string }[] }>(`/mod/${c.slug}/log`), enabled: tab === "log" });
  const [newWord, setNewWord] = useState("");
  const [reveal, setReveal] = useState<{ type: ContentType; id: string } | null>(null);
  const [revealReason, setRevealReason] = useState("");
  const [revealed, setRevealed] = useState<{ name: string; college: string | null } | null>(null);

  if (!c.viewer?.isModerator) return <EmptyState icon={ShieldCheck} title="Moderators only" />;
  const run = async (fn: () => Promise<unknown>, ok: string, keys: string[]) => {
    try { await fn(); toast.success(ok); keys.forEach((k) => qc.invalidateQueries({ queryKey: ["mod", c.slug, k] })); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Action failed"); }
  };
  const act = (type: ContentType, id: string, action: "ban" | "timeout") => {
    const reason = window.prompt(action === "ban" ? "Ban reason (shown to the author):" : "Timeout reason:");
    if (!reason) return;
    const body: Record<string, unknown> = { targetType: type, targetId: id, action, reason };
    if (action === "ban") { const d = window.prompt("Ban length in days (empty = permanent):", "7"); body.days = d ? Number(d) : null; }
    else body.minutes = Number(window.prompt("Minutes:", "60")) || 60;
    run(() => api(`/mod/${c.slug}/actions`, { body }), action === "ban" ? "Author banned" : "Author timed out", ["bans", "queue", "log"]);
  };
  const removePost = (id: string) => run(() => api(`/posts/${id}/moderate`, { body: { action: "remove", reason: window.prompt("Reason (shown to the author):") || undefined } }), "Removed", ["queue"]);

  const Actions = ({ type, id }: { type: ContentType; id: string }) => (
    <div className="mt-3 flex flex-wrap gap-2">
      <Button size="sm" variant="outline" className="min-h-10" onClick={() => act(type, id, "timeout")}>Timeout author</Button>
      <Button size="sm" variant="outline" className="min-h-10" onClick={() => act(type, id, "ban")}><Ban className="h-4 w-4" />Ban author</Button>
      <Button size="sm" variant="ghost" className="min-h-10" onClick={() => { setReveal({ type, id }); setRevealReason(""); setRevealed(null); }}><Eye className="h-4 w-4" />Reveal author</Button>
    </div>
  );

  return (
    <div className="space-y-5">
      <div role="tablist" className="flex gap-2 overflow-x-auto">
        {TABS.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)} className={cn("inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-medium", tab === t.key ? "border-foreground bg-foreground text-background" : "bg-card hover:bg-muted")}>
            <t.icon className="h-4 w-4" />{t.label}
          </button>
        ))}
      </div>

      {tab === "queue" && queue.data && (
        <div className="space-y-5">
          {queue.data.pendingPosts.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-semibold">Awaiting approval</h2>
              {queue.data.pendingPosts.map((p) => (
                <div key={p.id} className="surface p-4">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><AuthorName author={p.author} /> · <TimeAgo date={p.createdAt} /></div>
                  <Link to={`/p/${p.id}`} className="mt-1 block font-medium hover:underline">{p.title}</Link>
                  <p className="text-sm text-muted-foreground">{p.snippet}</p>
                  <div className="mt-3 flex gap-2">
                    <Button size="sm" className="min-h-10" onClick={() => run(() => api(`/posts/${p.id}/moderate`, { body: { action: "approve" } }), "Approved", ["queue"])}>Approve</Button>
                    <Button size="sm" variant="outline" className="min-h-10" onClick={() => removePost(p.id)}>Remove</Button>
                  </div>
                  <Actions type="post" id={p.id} />
                </div>
              ))}
            </section>
          )}
          <section className="space-y-3">
            <h2 className="font-semibold">Reports</h2>
            {queue.data.reports.length === 0 && <EmptyState icon={Inbox} title="No open reports" />}
            {queue.data.reports.map((r) => (
              <div key={r.id} className="surface p-4">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="pill capitalize">{r.reason.replace("_", " ")}</span>
                  <span className="text-muted-foreground">{r.targetType} · <TimeAgo date={r.createdAt} /></span>
                </div>
                {r.details && <p className="mt-2 text-sm">“{r.details}”</p>}
                {r.preview && (
                  <div className="mt-2 rounded-xl bg-muted/60 p-3 text-sm">
                    <div className="text-xs"><AuthorName author={r.preview.author} /></div>
                    {r.preview.title && <div className="font-medium">{r.preview.title}</div>}
                    <p className="text-muted-foreground">{r.preview.snippet}</p>
                    {r.preview.link && <Link to={r.preview.link} className="text-xs font-medium underline">Open</Link>}
                  </div>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {r.targetType === "post" && <Button size="sm" variant="outline" className="min-h-10" onClick={() => removePost(r.targetId)}>Remove post</Button>}
                  {r.targetType === "comment" && <Button size="sm" variant="outline" className="min-h-10" onClick={() => run(() => api(`/comments/${r.targetId}/moderate`, { body: { action: "remove" } }), "Removed", ["queue"])}>Remove comment</Button>}
                  {r.targetType === "message" && <Button size="sm" variant="outline" className="min-h-10" onClick={() => run(() => api(`/messages/${r.targetId}`, { method: "DELETE" }), "Deleted", ["queue"])}>Delete message</Button>}
                  <Button size="sm" className="min-h-10" onClick={() => run(() => api(`/mod/${c.slug}/reports/${r.id}`, { body: { action: "actioned" } }), "Resolved", ["queue"])}>Mark resolved</Button>
                  <Button size="sm" variant="ghost" className="min-h-10" onClick={() => run(() => api(`/mod/${c.slug}/reports/${r.id}`, { body: { action: "dismiss" } }), "Dismissed", ["queue"])}>Dismiss</Button>
                </div>
                {["post", "comment", "message"].includes(r.targetType) && <Actions type={r.targetType as ContentType} id={r.targetId} />}
              </div>
            ))}
          </section>
        </div>
      )}

      {tab === "bans" && (
        <section className="space-y-2">
          {bans.data?.banned.length === 0 && <EmptyState icon={Ban} title="No bans" />}
          {bans.data?.banned.map((b) => (
            <div key={b.token} className="surface flex items-center justify-between gap-3 p-4 text-sm">
              <div><div>{b.reason || "No reason given"}</div><div className="text-xs text-muted-foreground">{b.bannedUntil ? `Until ${new Date(b.bannedUntil).toLocaleDateString()}` : "Permanent"}</div></div>
              <Button size="sm" variant="outline" className="min-h-10" onClick={() => run(() => api(`/mod/${c.slug}/banned/${b.token}`, { method: "DELETE" }), "Unbanned", ["bans"])}>Unban</Button>
            </div>
          ))}
        </section>
      )}

      {tab === "words" && (
        <section className="space-y-3">
          {detail.community.viewer?.isAdmin && (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (newWord.trim()) run(() => api(`/mod/${c.slug}/banned-words`, { body: { word: newWord.trim() } }), "Added", ["words"]).then(() => setNewWord("")); }}>
              <Input value={newWord} onChange={(e) => setNewWord(e.target.value)} placeholder="Add a word or phrase" className="h-11" aria-label="Banned word" />
              <Button type="submit" className="min-h-11">Add</Button>
            </form>
          )}
          <ul className="flex flex-wrap gap-2">
            {words.data?.words.map((w) => (
              <li key={w.id} className="pill">{w.word}{detail.community.viewer?.isAdmin && <button type="button" className="ml-1 text-muted-foreground" aria-label={`Remove ${w.word}`} onClick={() => run(() => api(`/mod/${c.slug}/banned-words/${w.id}`, { method: "DELETE" }), "Removed", ["words"])}>×</button>}</li>
            ))}
          </ul>
        </section>
      )}

      {tab === "log" && (
        <ul className="divide-y rounded-2xl border bg-card">
          {log.data?.log.map((l) => (
            <li key={l.id} className="p-3 text-sm">
              <span className="font-medium">{l.actor || "System"}</span> · {l.action.replace(/_/g, " ")} · {l.targetType}
              {l.reason && <span className="text-muted-foreground"> — {l.reason}</span>}
              <div className="text-xs text-muted-foreground"><TimeAgo date={l.createdAt} /></div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={Boolean(reveal)} onOpenChange={(o) => !o && setReveal(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reveal author</DialogTitle>
            <DialogDescription>Only use this when needed to enforce the rules. Your name, the content and your reason are written to the moderation log.</DialogDescription>
          </DialogHeader>
          {revealed ? (
            <div className="rounded-xl bg-muted p-4 text-sm"><div className="font-semibold">{revealed.name}</div><div className="text-muted-foreground">{revealed.college}</div></div>
          ) : (
            <Textarea value={revealReason} onChange={(e) => setRevealReason(e.target.value)} placeholder="Reason (required, at least 10 characters)" maxLength={500} aria-label="Reason" />
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setReveal(null)}>Close</Button>
            {!revealed && (
              <Button disabled={revealReason.trim().length < 10} onClick={async () => {
                try {
                  const r = await api<{ revealed: { name: string; college: string | null } }>(`/mod/${c.slug}/reveal`, { body: { targetType: reveal!.type, targetId: reveal!.id, reason: revealReason.trim() } });
                  setRevealed(r.revealed);
                  qc.invalidateQueries({ queryKey: ["mod", c.slug, "log"] });
                } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not reveal"); }
              }}>Reveal (logged)</Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
