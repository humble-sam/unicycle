/**
 * Admin panel pages (round 2). Built on the shared AdminUI kit (mobile-first stacked rows, ≥44px controls).
 * Identity rules: content and tasks show authors exactly as the public sees them; real identity only through the
 * audited RevealButton. Role checks here only hide UI — the server enforces the matrix in docs/ADMIN_AUDIT.md.
 */
import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  PageHead, Toolbar, NativeSelect, Segments, Pill, Stat, QueryState, List, Row, Meta, Pager, useRun, ReasonDialog,
  AuthorChip, RevealButton, useCan, fmtDate, fmtDay, inr, type PublicAuthor,
} from "@/components/admin/AdminUI";
import { adminRequest, platformApi } from "@/lib/adminApi";

const yes = (b: boolean) => (b ? "Yes" : "No");

// ---- Shared lookups ---------------------------------------------------------------------------------

interface City { id: string; name: string; slug: string; isActive: boolean; colleges: number; users: number; hasCityCommunity: boolean }
interface College { id: string; name: string; cityId: string; cityName: string; isActive: boolean; needsReview: boolean; users: number; communities: number }
const useCities = () => useQuery({ queryKey: ["admin-cities"], queryFn: () => platformApi<{ cities: City[] }>("/cities") });
const useColleges = (q: Record<string, string> = {}) => useQuery({ queryKey: ["admin-colleges", q], queryFn: () => platformApi<{ colleges: College[] }>("/colleges", { query: q }) });

function CollegeSelect({ value, onChange, label = "College", allowAll = true }: { value: string; onChange: (v: string) => void; label?: string; allowAll?: boolean }) {
  const c = useColleges({ active: "1" });
  return (
    <NativeSelect value={value} onChange={onChange} label={label}>
      <option value="">{allowAll ? "All colleges" : "Choose…"}</option>
      {c.data?.colleges.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.cityName}</option>)}
    </NativeSelect>
  );
}
function CitySelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const c = useCities();
  return (
    <NativeSelect value={value} onChange={onChange} label="City">
      <option value="">All cities</option>
      {c.data?.cities.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
    </NativeSelect>
  );
}

// ---- Dashboard + analytics ----------------------------------------------------------------------------

interface Analytics {
  days: number;
  totals: Record<string, number>;
  tasks: { byStatus: Record<string, number>; posted: number; accepted: number; completed: number };
  listingsByScope: Record<string, number>;
  usersByCity: { name: string; count: number }[];
  usersByCollege: { name: string; city: string; users: number; listings: number }[];
  listingsByCity: { name: string; count: number }[];
  communities: { id: string; name: string; scopeType: string; members: number; posts: number; messages: number }[];
  signupsPerDay: { date: string; count: number }[];
  postsPerDay: { date: string; count: number }[];
  commentsPerDay: { date: string; count: number }[];
  messagesPerDay: { date: string; count: number }[];
  tasksPerDay: { date: string; count: number }[];
}
const useAnalytics = (days: number) => useQuery({ queryKey: ["admin-analytics", days], queryFn: () => platformApi<Analytics>("/analytics", { query: { days } }) });
const LABELS: Record<string, string> = {
  users: "Users", signups: "New sign-ups", active_day: "Active today", active_week: "Active this week", onboarding_pending: "Onboarding pending",
  suspended: "Suspended", posts: "Posts", comments: "Comments", messages: "Chat messages", listings: "Active listings", tasks: "Tasks",
  open_reports: "Open reports", communities: "Communities",
};

export function AdminDashboard() {
  const a = useAnalytics(30);
  return (
    <div>
      <PageHead title="Dashboard" sub="Counts only — no identities. Last 30 days where noted." />
      <QueryState query={a}>{(d) => (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {Object.entries(d.totals).map(([k, v]) => (
            <Stat key={k} label={LABELS[k] || k.replace(/_/g, " ")} value={v.toLocaleString("en-IN")}
              to={k === "onboarding_pending" ? "/admin/users?status=onboarding_pending" : k === "open_reports" ? "/admin/reports" : undefined}
              tone={k === "open_reports" && v > 0 ? "warn" : undefined} />
          ))}
          <Stat label="Tasks open" value={d.tasks.byStatus.open || 0} to="/admin/tasks" />
          <Stat label="Tasks completed (30d)" value={d.tasks.completed} />
        </div>
      )}</QueryState>
    </div>
  );
}

function Bars({ title, data }: { title: string; data: { date: string; count: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.count));
  const total = data.reduce((s, d) => s + d.count, 0);
  return (
    <section className="rounded-2xl border bg-card p-4">
      <div className="flex items-baseline justify-between"><h3 className="font-semibold">{title}</h3><span className="text-sm text-muted-foreground">{total.toLocaleString("en-IN")} total</span></div>
      <div className="mt-3 flex h-24 items-end gap-0.5" role="img" aria-label={`${title}: ${total} in the period`}>
        {data.map((d) => <div key={d.date} title={`${d.date}: ${d.count}`} className="flex-1 rounded-t bg-primary/70" style={{ height: `${Math.max(2, (d.count / max) * 100)}%` }} />)}
      </div>
      {data.length === 0 && <p className="text-sm text-muted-foreground">No activity in this period.</p>}
    </section>
  );
}

function CountList({ title, rows }: { title: string; rows: { label: string; value: ReactNode }[] }) {
  return (
    <section className="rounded-2xl border bg-card p-4">
      <h3 className="font-semibold">{title}</h3>
      <ul className="mt-2 divide-y text-sm">
        {rows.length === 0 && <li className="py-2 text-muted-foreground">—</li>}
        {rows.map((r) => <li key={r.label} className="flex justify-between gap-3 py-2"><span className="min-w-0 truncate">{r.label}</span><span className="tabular-nums">{r.value}</span></li>)}
      </ul>
    </section>
  );
}

export function AdminAnalytics() {
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const a = useAnalytics(Number(days));
  return (
    <div>
      <PageHead title="Analytics" sub="Aggregate counts only." action={<Segments value={days} onChange={(v) => setDays(v as never)} options={[["7", "7 days"], ["30", "30 days"], ["90", "90 days"]] as const} />} />
      <QueryState query={a}>{(d) => (
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Bars title="Sign-ups" data={d.signupsPerDay} />
            <Bars title="Posts" data={d.postsPerDay} />
            <Bars title="Comments" data={d.commentsPerDay} />
            <Bars title="Chat & DM messages" data={d.messagesPerDay} />
            <Bars title="Tasks posted" data={d.tasksPerDay} />
            <CountList title="Tasks by status" rows={Object.entries(d.tasks.byStatus).map(([k, v]) => ({ label: k, value: v }))} />
            <CountList title="Users by city" rows={d.usersByCity.map((r) => ({ label: r.name, value: r.count }))} />
            <CountList title="Listings by scope" rows={Object.entries(d.listingsByScope).map(([k, v]) => ({ label: k, value: v }))} />
            <CountList title="Users by college" rows={d.usersByCollege.map((r) => ({ label: `${r.name} · ${r.city}`, value: `${r.users} users · ${r.listings} listings` }))} />
            <CountList title="Communities" rows={d.communities.map((c) => ({ label: `${c.name} (${c.scopeType})`, value: `${c.members} members · ${c.posts} posts · ${c.messages} msgs` }))} />
          </div>
        </div>
      )}</QueryState>
    </div>
  );
}

// ---- Reports ------------------------------------------------------------------------------------------

interface CommunityReport {
  id: string; targetType: string; targetId: string; reason: string; details: string | null; status: string; resolution: string | null;
  createdAt: string; reportCount: number; preview: { title?: string | null; snippet?: string; author?: PublicAuthor | null; link?: string | null; community?: string | null } | null;
}
interface ListingReport { id: string; product_id: string; product_title?: string; reason: string; description?: string | null; status: string; created_at: string }

export function AdminReports() {
  const [tab, setTab] = useState<"community" | "listings">("community");
  const [status, setStatus] = useState("open");
  const [type, setType] = useState("");
  const run = useRun(["admin-reports"]);
  const r = useQuery({ queryKey: ["admin-reports", "community", status, type], queryFn: () => platformApi<{ reports: CommunityReport[]; openByType: Record<string, number> }>("/reports", { query: { status, type } }), enabled: tab === "community" });
  const [lStatus, setLStatus] = useState("pending");
  const l = useQuery({ queryKey: ["admin-reports", "listings", lStatus], queryFn: () => adminRequest<{ reports: ListingReport[] }>("/reports", { query: { status: lStatus } }), enabled: tab === "listings" });
  return (
    <div>
      <PageHead title="Reports" sub="Authors appear as the public sees them. Use “Reveal author” only when needed — it is logged." />
      <Toolbar><Segments value={tab} onChange={(v) => setTab(v as never)} options={[["community", "Communities, DMs, tasks"], ["listings", "Listings (legacy)"]] as const} /></Toolbar>
      {tab === "community" ? (
        <>
          <Toolbar>
            <NativeSelect value={status} onChange={setStatus} label="Status"><option value="open">Open</option><option value="actioned">Actioned</option><option value="dismissed">Dismissed</option></NativeSelect>
            <NativeSelect value={type} onChange={setType} label="Type"><option value="">All types</option>{["post", "comment", "message", "listing", "task"].map((x) => <option key={x} value={x}>{x}</option>)}</NativeSelect>
          </Toolbar>
          <QueryState query={r} isEmpty={(d) => d.reports.length === 0} empty="No reports here.">{(d) => (
            <List>{d.reports.map((x) => (
              <Row key={x.id} actions={x.status === "open" && (
                <>
                  {["post", "comment", "message", "task"].includes(x.targetType) && <Button variant="destructive" className="h-11" onClick={() => run(() => platformApi(`/reports/${x.id}`, { body: { action: "remove_content" } }), "Content removed")}>Remove content</Button>}
                  <Button variant="outline" className="h-11" onClick={() => run(() => platformApi(`/reports/${x.id}`, { body: { action: "actioned" } }), "Marked actioned")}>Actioned</Button>
                  <Button variant="ghost" className="h-11" onClick={() => run(() => platformApi(`/reports/${x.id}`, { body: { action: "dismiss" } }), "Dismissed")}>Dismiss</Button>
                  {["post", "comment", "message", "task"].includes(x.targetType) && <RevealButton targetType={x.targetType as "post"} targetId={x.targetId} />}
                </>
              )}>
                <div className="flex flex-wrap items-center gap-2"><Pill tone="warn">{x.reason}</Pill><Pill>{x.targetType}</Pill>{x.reportCount > 1 && <Pill tone="bad">{x.reportCount} reports</Pill>}</div>
                {x.preview?.title && <div className="mt-1 font-medium">{x.preview.title}</div>}
                {x.preview?.snippet && <p className="mt-1 text-sm text-muted-foreground">{x.preview.snippet}</p>}
                {x.details && <p className="mt-1 text-sm">“{x.details}”</p>}
                <Meta>{x.preview?.author && <AuthorChip author={x.preview.author} />}{x.preview?.community && <span>· {x.preview.community}</span>}<span>· {fmtDate(x.createdAt)}</span>{x.preview?.link && <Link className="underline" to={x.preview.link} target="_blank">open</Link>}</Meta>
                {x.resolution && <Meta>Resolution: {x.resolution}</Meta>}
              </Row>
            ))}</List>
          )}</QueryState>
        </>
      ) : (
        <>
          <Toolbar><NativeSelect value={lStatus} onChange={setLStatus} label="Status">{["pending", "reviewed", "resolved", "dismissed", "all"].map((s) => <option key={s} value={s}>{s}</option>)}</NativeSelect></Toolbar>
          <QueryState query={l} isEmpty={(d) => d.reports.length === 0} empty="No listing reports.">{(d) => (
            <List>{d.reports.map((x) => (
              <Row key={x.id} actions={x.status === "pending" && (
                <>
                  <Button variant="outline" className="h-11" onClick={() => run(() => adminRequest(`/reports/${x.id}/status`, { method: "PATCH", body: { status: "resolved" } }), "Resolved")}>Resolve</Button>
                  <Button variant="ghost" className="h-11" onClick={() => run(() => adminRequest(`/reports/${x.id}/status`, { method: "PATCH", body: { status: "dismissed" } }), "Dismissed")}>Dismiss</Button>
                </>
              )}>
                <div className="flex flex-wrap items-center gap-2"><Pill tone="warn">{x.reason}</Pill><Pill>{x.status}</Pill></div>
                <div className="mt-1 font-medium"><Link to={`/product/${x.product_id}`} className="underline" target="_blank">{x.product_title || "Listing"}</Link></div>
                {x.description && <p className="text-sm text-muted-foreground">{x.description}</p>}
                <Meta>{fmtDate(x.created_at)}</Meta>
              </Row>
            ))}</List>
          )}</QueryState>
        </>
      )}
    </div>
  );
}

// ---- Content & logs ---------------------------------------------------------------------------------------

interface ContentItem { id: string; type: "post" | "comment" | "message"; title: string | null; snippet: string; status: string; createdAt: string; removedReason: string | null; community: { name: string; slug: string }; link: string | null; author: PublicAuthor }

export function AdminModeration() {
  const canAdmin = useCan("admin");
  const canSuper = useCan("super_admin");
  const [tab, setTab] = useState<"content" | "log" | "reveals">("content");
  const [type, setType] = useState<"post" | "comment" | "message">("post");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  // Round 3: search across all communities by community, text, date and reported status; bulk delete with a reason.
  const [community, setCommunity] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [reported, setReported] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [reasonCode, setReasonCode] = useState("spam");
  const [action, setAction] = useState<{ item: ContentItem; kind: "remove" | "ban" | "timeout" | "suspend" } | null>(null);
  const run = useRun(["admin-content", "admin-modlog"]);
  const communities = useQuery({ queryKey: ["admin-communities", "all"], queryFn: () => platformApi<{ communities: { id: string; name: string }[] }>("/communities", { query: { status: "all" } }), enabled: tab === "content" });
  const content = useQuery({
    queryKey: ["admin-content", type, status, q, community, from, to, reported],
    queryFn: () => platformApi<{ items: ContentItem[] }>("/content", { query: { type, status, q, community, from, to, reported: reported ? 1 : undefined } }),
    enabled: tab === "content",
  });
  const toggle = (id: string) => setSelected((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const REASONS = [["spam", "Spam"], ["abuse", "Abuse or harassment"], ["illegal", "Illegal content"], ["off_topic", "Off-topic"], ["other", "Other"]] as const;
  const reasonPicker = (
    <NativeSelect value={reasonCode} onChange={setReasonCode} label="Reason">
      {REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </NativeSelect>
  );
  const log = useQuery({ queryKey: ["admin-modlog"], queryFn: () => platformApi<{ log: { id: number; action: string; targetType: string; reason: string | null; createdAt: string; community: string | null; actor: string | null }[] }>("/moderation-log"), enabled: tab === "log" });
  const reveals = useQuery({ queryKey: ["admin-reveals"], queryFn: () => platformApi<{ log: { id: number; targetType: string; targetId: string; reason: string; createdAt: string; community: string | null; actor: { kind: string; name: string } }[] }>("/reveal-log"), enabled: tab === "reveals" && canSuper });

  return (
    <div>
      <PageHead title="Content & logs" sub="Community posts, comments and chat messages. Authors are shown as aliases or display names only." />
      <Toolbar><Segments value={tab} onChange={(v) => setTab(v as never)} options={(canSuper ? [["content", "Content"], ["log", "Moderation log"], ["reveals", "Reveal log"]] : [["content", "Content"], ["log", "Moderation log"]]) as readonly (readonly ["content" | "log" | "reveals", string])[]} /></Toolbar>
      {tab === "content" && (
        <>
          <Toolbar>
            <NativeSelect value={type} onChange={(v) => setType(v as "post")} label="Type"><option value="post">Posts</option><option value="comment">Comments</option><option value="message">Chat messages</option></NativeSelect>
            <NativeSelect value={status} onChange={setStatus} label="Status"><option value="">Any status</option>{["published", "pending", "removed", "deleted"].map((s) => <option key={s} value={s}>{s}</option>)}</NativeSelect>
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search text" aria-label="Search text" className="h-11 max-w-xs" />
            <NativeSelect value={community} onChange={setCommunity} label="Community"><option value="">All communities</option>{(communities.data?.communities || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect>
            <label className="flex flex-col text-xs text-muted-foreground">From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-11 rounded-xl border bg-card px-2 text-sm text-foreground" /></label>
            <label className="flex flex-col text-xs text-muted-foreground">To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-11 rounded-xl border bg-card px-2 text-sm text-foreground" /></label>
            <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={reported} onChange={(e) => setReported(e.target.checked)} />Reported only</label>
          </Toolbar>
          {selected.size > 0 && (
            <div className="sticky top-0 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3 shadow-sm">
              <span className="text-sm font-medium">{selected.size} selected</span>
              <Button variant="destructive" className="h-11" onClick={() => setBulkOpen(true)}><Trash2 className="h-4 w-4" />Delete selected</Button>
              <Button variant="ghost" className="h-11" onClick={() => setSelected(new Set())}>Clear</Button>
            </div>
          )}
          <QueryState query={content} isEmpty={(d) => d.items.length === 0}>{(d) => (
            <List>{d.items.map((x) => (
              <Row key={x.id} muted={x.status !== "published"} actions={
                <>
                  {x.status === "published" || x.status === "pending"
                    ? <Button variant="outline" className="h-11" onClick={() => setAction({ item: x, kind: "remove" })}>Remove</Button>
                    : x.status === "removed" && <Button variant="outline" className="h-11" onClick={() => run(() => platformApi(`/content/${x.type}/${x.id}`, { body: { action: "restore" } }), "Restored")}>Restore</Button>}
                  {x.status === "pending" && <Button className="h-11" onClick={() => run(() => platformApi(`/content/${x.type}/${x.id}`, { body: { action: "approve" } }), "Approved")}>Approve</Button>}
                  <Button variant="outline" className="h-11" onClick={() => setAction({ item: x, kind: "timeout" })}>Timeout</Button>
                  <Button variant="outline" className="h-11" onClick={() => setAction({ item: x, kind: "ban" })}>Ban</Button>
                  {canAdmin && <Button variant="destructive" className="h-11" onClick={() => setAction({ item: x, kind: "suspend" })}>Suspend account</Button>}
                  <RevealButton targetType={x.type} targetId={x.id} />
                </>
              }>
                <div className="flex min-w-0 items-start gap-2">
                  {(x.status === "published" || x.status === "pending") && (
                    <input type="checkbox" className="mt-1 h-5 w-5 shrink-0" aria-label="Select" checked={selected.has(x.id)} onChange={() => toggle(x.id)} />
                  )}
                  <div className="min-w-0">
                    {x.title && <div className="font-medium">{x.title}</div>}
                    <p className="break-words text-sm text-muted-foreground">{x.snippet}</p>
                  </div>
                </div>
                <Meta><AuthorChip author={x.author} /><span>· {x.community.name}</span><span>· {fmtDate(x.createdAt)}</span><Pill>{x.status}</Pill>{x.link && <Link className="underline" to={x.link} target="_blank">open</Link>}</Meta>
              </Row>
            ))}</List>
          )}</QueryState>
          <ReasonDialog open={Boolean(action)} onOpenChange={(o) => !o && setAction(null)} destructive
            title={action?.kind === "remove" ? "Remove content" : action?.kind === "suspend" ? "Suspend the author's account" : action?.kind === "ban" ? "Ban the author from this community (7 days)" : "Time out the author (60 minutes)"}
            description={action?.kind === "remove" ? "Soft delete: it disappears everywhere, open reports are resolved, and the author is told it was removed (not by whom). Logged." : "Applied to the real account behind this content without showing who it is."}
            confirmLabel="Confirm"
            onConfirm={async (reason) => {
              const it = action!.item;
              const ok = action!.kind === "remove"
                ? await run(() => platformApi(`/content/${it.type}/${it.id}`, { body: { action: "remove", reasonCode, reason } }), "Removed")
                : await run(() => platformApi("/actions", { body: { targetType: it.type, targetId: it.id, action: action!.kind, reason, ...(action!.kind === "ban" ? { days: 7 } : action!.kind === "timeout" ? { minutes: 60 } : {}) } }), "Done");
              if (ok) setAction(null);
            }}>{action?.kind === "remove" && reasonPicker}</ReasonDialog>
          <ReasonDialog open={bulkOpen} onOpenChange={setBulkOpen} destructive minLength={0}
            title={`Delete ${selected.size} ${type === "message" ? "chat messages" : `${type}s`}`}
            description="Each one is soft-deleted, its reports resolved and its author notified (without naming you). Logged individually."
            confirmLabel="Delete"
            onConfirm={async (reason) => {
              const ok = await run(() => platformApi("/content/bulk", { body: { type, ids: [...selected], reasonCode, reason } }), "Deleted");
              if (ok) { setBulkOpen(false); setSelected(new Set()); }
            }}>{reasonPicker}</ReasonDialog>
        </>
      )}
      {tab === "log" && (
        <QueryState query={log} isEmpty={(d) => d.log.length === 0}>{(d) => (
          <List>{d.log.map((x) => (
            <Row key={x.id}><div className="text-sm"><b>{x.actor || "System"}</b> · {x.action.replace(/_/g, " ")} · {x.targetType}{x.community && ` · ${x.community}`}</div>{x.reason && <Meta>{x.reason}</Meta>}<Meta>{fmtDate(x.createdAt)}</Meta></Row>
          ))}</List>
        )}</QueryState>
      )}
      {tab === "reveals" && (
        <QueryState query={reveals} isEmpty={(d) => d.log.length === 0} empty="No reveals yet.">{(d) => (
          <List>{d.log.map((x) => (
            <Row key={x.id}><div className="text-sm"><b>{x.actor.name}</b> ({x.actor.kind.replace("_", " ")}) revealed the author of a {x.targetType}{x.community && ` in ${x.community}`}</div><Meta>Reason: {x.reason}</Meta><Meta>{fmtDate(x.createdAt)}</Meta></Row>
          ))}</List>
        )}</QueryState>
      )}
    </div>
  );
}

// ---- Communities ----------------------------------------------------------------------------------------

interface AdminCommunity {
  id: string; slug: string; name: string; tagline: string | null; description: string | null; type: string; scopeType: "global" | "city" | "college";
  cityId: string | null; cityName: string | null; collegeId: string | null; collegeName: string | null; requirePostApproval: boolean; isFeatured: boolean;
  memberCount: number; postCount: number; chatChannels: number; archivedAt: string | null; isPermanent: boolean;
}

function CommunityForm({ initial, onSave, onClose }: { initial?: AdminCommunity; onSave: (body: Record<string, unknown>) => Promise<boolean>; onClose: () => void }) {
  const [f, setF] = useState({
    name: initial?.name || "", slug: initial?.slug || "", tagline: initial?.tagline || "", description: initial?.description || "",
    type: initial?.type || "interest", scopeType: initial?.scopeType || "global", cityId: initial?.cityId || "", collegeId: initial?.collegeId || "",
    requirePostApproval: initial?.requirePostApproval || false, isFeatured: initial?.isFeatured || false,
  });
  const cities = useCities();
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>{initial ? `Edit ${initial.name}` : "New community"}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <Input aria-label="Name" placeholder="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="h-11" />
          {!initial && <Input aria-label="Slug" placeholder="slug-like-this" value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })} className="h-11" />}
          <Input aria-label="Tagline" placeholder="Tagline" value={f.tagline} onChange={(e) => setF({ ...f, tagline: e.target.value })} className="h-11" />
          <Textarea aria-label="Description" placeholder="Description" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
          <NativeSelect value={f.type} onChange={(v) => setF({ ...f, type: v })} label="Type">{["general", "city", "university", "career", "interest"].map((t) => <option key={t} value={t}>{t}</option>)}</NativeSelect>
          <NativeSelect value={f.scopeType} onChange={(v) => setF({ ...f, scopeType: v as "global" })} label="Who can join"><option value="global">Global (everyone)</option><option value="city">One city</option><option value="college">One college</option></NativeSelect>
          {f.scopeType === "city" && (
            <NativeSelect value={f.cityId} onChange={(v) => setF({ ...f, cityId: v })} label="City"><option value="">Choose…</option>{cities.data?.cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect>
          )}
          {f.scopeType === "college" && <CollegeSelect value={f.collegeId} onChange={(v) => setF({ ...f, collegeId: v })} allowAll={false} />}
          <label className="flex min-h-11 items-center justify-between gap-3 text-sm">Require post approval<Switch checked={f.requirePostApproval} onCheckedChange={(v) => setF({ ...f, requirePostApproval: v })} /></label>
          <label className="flex min-h-11 items-center justify-between gap-3 text-sm">Featured<Switch checked={f.isFeatured} onCheckedChange={(v) => setF({ ...f, isFeatured: v })} /></label>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="ghost" className="h-11" onClick={onClose}>Cancel</Button>
          <Button className="h-11" onClick={async () => {
            const body: Record<string, unknown> = { ...f, cityId: f.scopeType === "city" ? f.cityId || null : null, collegeId: f.scopeType === "college" ? f.collegeId || null : null };
            if (initial) delete body.slug;
            if (await onSave(body)) onClose();
          }}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AdminCommunities() {
  const canAdmin = useCan("admin");
  const [status, setStatus] = useState<"active" | "archived" | "all">("active");
  const [scope, setScope] = useState("");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<AdminCommunity | "new" | null>(null);
  const [archiving, setArchiving] = useState<AdminCommunity | null>(null);
  const run = useRun(["admin-communities"]);
  const list = useQuery({ queryKey: ["admin-communities", status, scope, q], queryFn: () => platformApi<{ communities: AdminCommunity[] }>("/communities", { query: { status, scope, q } }) });
  return (
    <div>
      <PageHead title="Communities" sub="One chat per community. Communities are archived, never deleted." action={canAdmin && <Button className="h-11" onClick={() => setEditing("new")}><Plus className="h-4 w-4" />New</Button>} />
      <Toolbar>
        <Segments value={status} onChange={(v) => setStatus(v as never)} options={[["active", "Active"], ["archived", "Archived"], ["all", "All"]] as const} />
        <NativeSelect value={scope} onChange={setScope} label="Scope"><option value="">All scopes</option><option value="global">Global</option><option value="city">City</option><option value="college">College</option></NativeSelect>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search communities" className="h-11 max-w-xs" />
      </Toolbar>
      <QueryState query={list} isEmpty={(d) => d.communities.length === 0}>{(d) => (
        <List>{d.communities.map((c) => (
          <Row key={c.id} muted={Boolean(c.archivedAt)} actions={canAdmin && (
            <>
              <Button variant="outline" className="h-11" onClick={() => setEditing(c)}>Edit</Button>
              {c.chatChannels !== 1 && !c.archivedAt && <Button variant="outline" className="h-11" onClick={() => run(() => platformApi(`/communities/${c.id}/chat/repair`, { method: "POST" }), "Chat repaired")}>Repair chat</Button>}
              {c.archivedAt
                ? <Button variant="outline" className="h-11" onClick={() => run(() => platformApi(`/communities/${c.id}/unarchive`, { method: "POST" }), "Unarchived")}>Unarchive</Button>
                : !c.isPermanent && <Button variant="ghost" className="h-11 text-destructive" onClick={() => setArchiving(c)}>Archive</Button>}
            </>
          )}>
            <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{c.name}</span><Pill tone="info">{c.scopeType}{c.cityName ? `: ${c.cityName}` : c.collegeName ? `: ${c.collegeName}` : ""}</Pill>{c.archivedAt && <Pill>archived</Pill>}{c.isFeatured && <Pill tone="good">featured</Pill>}</div>
            <Meta><span>/c/{c.slug}</span><span>· {c.memberCount} members</span><span>· {c.postCount} posts</span><span>· {c.chatChannels} chat</span></Meta>
          </Row>
        ))}</List>
      )}</QueryState>
      {editing && <CommunityForm initial={editing === "new" ? undefined : editing} onClose={() => setEditing(null)}
        onSave={(body) => run(() => (editing === "new" ? platformApi("/communities", { body }) : platformApi(`/communities/${editing.id}`, { method: "PATCH", body })), "Saved")} />}
      <ReasonDialog open={Boolean(archiving)} onOpenChange={(o) => !o && setArchiving(null)} destructive title={`Archive ${archiving?.name}?`}
        description="The community and its chat disappear for everyone; content is kept and can be restored." confirmLabel="Archive"
        onConfirm={async (reason) => { if (await run(() => platformApi(`/communities/${archiving!.id}/archive`, { body: { reason } }), "Archived")) setArchiving(null); }} />
    </div>
  );
}

// ---- Marketplace -------------------------------------------------------------------------------------------

interface AdminProduct { id: string; title: string; price: number; category: string; is_active: boolean | number; is_flagged: boolean | number; is_sold?: boolean; is_deleted?: boolean; deleted_by?: string | null;
  flat?: { type: string; rent: number; furnishing: string; bedrooms: number | null; locality: string; availableFrom: string | null } | null; flag_reason?: string | null; seller_name?: string; college_name?: string | null; city_name?: string | null; visibility?: string; created_at: string; view_count?: number; open_reports: number }

export function AdminProducts() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [collegeId, setCollegeId] = useState("");
  const [cityId, setCityId] = useState("");
  const [visibility, setVisibility] = useState("");
  const [category, setCategory] = useState("");
  const [flatType, setFlatType] = useState("");
  const [flagging, setFlagging] = useState<AdminProduct | null>(null);
  const [removing, setRemoving] = useState<AdminProduct | null>(null);
  const run = useRun(["admin-products"]);
  const q = useQuery({ queryKey: ["admin-products", page, search, status, collegeId, cityId, visibility, category, flatType], queryFn: () => adminRequest<{ products: AdminProduct[]; pagination: { pages: number } }>("/products", { query: { page, search, status, collegeId, cityId, visibility, category, flatType: category === "flats" ? flatType : undefined } }) });
  return (
    <div>
      <PageHead title="Marketplace" sub="Admins see every listing regardless of scope." />
      <Toolbar>
        <Input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search title" aria-label="Search listings" className="h-11 max-w-xs" />
        <NativeSelect value={status} onChange={(v) => { setStatus(v); setPage(1); }} label="Status">{["all", "active", "inactive", "flagged", "sold", "deleted", "unscoped"].map((s) => <option key={s} value={s}>{s}</option>)}</NativeSelect>
        <NativeSelect value={category} onChange={(v) => { setCategory(v); setPage(1); }} label="Category"><option value="">Any category</option>{["flats", "electronics", "books-stationary", "furniture", "kitchen-items", "vehicles", "giveaways"].map((c) => <option key={c} value={c}>{c}</option>)}</NativeSelect>
        {category === "flats" && <NativeSelect value={flatType} onChange={(v) => { setFlatType(v); setPage(1); }} label="Flat type"><option value="">Any type</option><option value="flat">Flat</option><option value="room">Room</option><option value="pg">PG</option></NativeSelect>}
        <CitySelect value={cityId} onChange={(v) => { setCityId(v); setPage(1); }} />
        <CollegeSelect value={collegeId} onChange={(v) => { setCollegeId(v); setPage(1); }} />
        <NativeSelect value={visibility} onChange={setVisibility} label="Visibility"><option value="">Any visibility</option><option value="college">College only</option><option value="city">City-wide</option></NativeSelect>
      </Toolbar>
      <QueryState query={q} isEmpty={(d) => d.products.length === 0}>{(d) => (
        <>
          <List>{d.products.map((p) => (
            <Row key={p.id} muted={!p.is_active || Boolean(p.is_deleted)} actions={p.is_deleted ? undefined :
              <>
                <Button variant="outline" className="h-11" onClick={() => run(() => adminRequest(`/products/${p.id}/toggle`, { method: "PATCH" }), "Updated")}>{p.is_active ? "Hide" : "Show"}</Button>
                {p.is_flagged ? <Button variant="outline" className="h-11" onClick={() => run(() => adminRequest(`/products/${p.id}/unflag`, { method: "POST" }), "Unflagged")}>Unflag</Button>
                  : <Button variant="outline" className="h-11" onClick={() => setFlagging(p)}>Flag</Button>}
                <Button variant="ghost" className="h-11 text-destructive" onClick={() => setRemoving(p)} aria-label="Remove listing"><Trash2 className="h-4 w-4" />Remove</Button>
              </>
            }>
              <div className="flex flex-wrap items-center gap-2"><Link to={`/product/${p.id}`} target="_blank" className="font-medium underline-offset-4 hover:underline">{p.title}</Link><span>{inr(p.price)}</span>{p.flat && <Pill tone="info">{p.flat.type} · {p.flat.locality}</Pill>}{p.is_sold && <Pill>sold</Pill>}{p.is_deleted && <Pill tone="bad">deleted by {p.deleted_by}</Pill>}{Boolean(p.is_flagged) && <Pill tone="bad">flagged</Pill>}{p.open_reports > 0 && <Pill tone="warn">{p.open_reports} reports</Pill>}</div>
              <Meta><span>{p.seller_name}</span><span>· {p.college_name || "no college"}</span>{p.city_name && <span>· {p.city_name}</span>}<span>· {p.visibility === "city" ? "city-wide" : "college only"}</span><span>· {fmtDay(p.created_at)}</span></Meta>
            </Row>
          ))}</List>
          <Pager page={page} pages={d.pagination.pages} onPage={setPage} />
        </>
      )}</QueryState>
      <ReasonDialog open={Boolean(removing)} onOpenChange={(o) => !o && setRemoving(null)} destructive title="Remove listing"
        description="Soft delete: the listing disappears from the marketplace, search and wishlists; the owner is notified; logged." confirmLabel="Remove"
        onConfirm={async (reason) => { if (await run(() => adminRequest(`/products/${removing!.id}`, { method: "DELETE", body: { reason } }), "Removed")) setRemoving(null); }} />
      <ReasonDialog open={Boolean(flagging)} onOpenChange={(o) => !o && setFlagging(null)} title="Flag listing" description="Flagged listings are hidden from buyers." confirmLabel="Flag"
        onConfirm={async (reason) => { if (await run(() => adminRequest(`/products/${flagging!.id}/flag`, { body: { reason } }), "Flagged")) setFlagging(null); }} />
    </div>
  );
}

// ---- Freelancing tasks -------------------------------------------------------------------------------------

interface AdminTask { id: string; title: string; snippet: string; budget: number; status: string; isUrgent: boolean; category: { name: string } | null; college: string; city: string | null; poster: PublicAuthor; acceptor: PublicAuthor | null; removedReason: string | null; createdAt: string; openReports: number }

export function AdminTasks() {
  const canAdmin = useCan("admin");
  const [tab, setTab] = useState<"tasks" | "categories" | "rules">("tasks");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [removing, setRemoving] = useState<AdminTask | null>(null);
  const [newCat, setNewCat] = useState("");
  const [newRule, setNewRule] = useState("");
  const run = useRun(["admin-tasks"]);
  const tasks = useQuery({ queryKey: ["admin-tasks", "list", status, q], queryFn: () => platformApi<{ tasks: AdminTask[]; byStatus: Record<string, number> }>("/tasks", { query: { status, q } }), enabled: tab === "tasks" });
  const cats = useQuery({ queryKey: ["admin-tasks", "cats"], queryFn: () => platformApi<{ categories: { id: string; slug: string; name: string; position: number; isActive: boolean; tasks: number }[] }>("/task-categories"), enabled: tab === "categories" });
  const rules = useQuery({ queryKey: ["admin-tasks", "rules"], queryFn: () => platformApi<{ rules: { id: string; text: string; position: number; isActive: boolean }[] }>("/task-rules"), enabled: tab === "rules" });
  return (
    <div>
      <PageHead title="Freelancing" sub="Posters and acceptors appear in the mode they chose. Unicycle handles no payments." />
      <Toolbar><Segments value={tab} onChange={(v) => setTab(v as never)} options={[["tasks", "Tasks"], ["categories", "Categories"], ["rules", "Prohibited tasks"]] as const} /></Toolbar>
      {tab === "tasks" && (
        <>
          <Toolbar>
            <NativeSelect value={status} onChange={setStatus} label="Status"><option value="">All</option>{["open", "accepted", "completed", "cancelled", "expired", "removed"].map((s) => <option key={s} value={s}>{s}</option>)}</NativeSelect>
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search tasks" className="h-11 max-w-xs" />
          </Toolbar>
          <QueryState query={tasks} isEmpty={(d) => d.tasks.length === 0}>{(d) => (
            <List>{d.tasks.map((t) => (
              <Row key={t.id} muted={t.status === "removed"} actions={
                <>
                  {t.status === "removed"
                    ? <Button variant="outline" className="h-11" onClick={() => run(() => platformApi(`/tasks/${t.id}/restore`, { method: "POST" }), "Restored")}>Restore</Button>
                    : <Button variant="outline" className="h-11 text-destructive" onClick={() => setRemoving(t)}>Remove</Button>}
                  <RevealButton targetType="task" targetId={t.id} who="poster" label="Reveal poster" />
                  {t.acceptor && <RevealButton targetType="task" targetId={t.id} who="acceptor" label="Reveal acceptor" />}
                </>
              }>
                <div className="flex flex-wrap items-center gap-2"><Link to={`/freelancing/${t.id}`} target="_blank" className="font-medium hover:underline">{t.title}</Link><span>{inr(t.budget)}</span><Pill>{t.status}</Pill>{t.isUrgent && <Pill tone="warn">urgent</Pill>}{t.openReports > 0 && <Pill tone="bad">{t.openReports} reports</Pill>}</div>
                <p className="text-sm text-muted-foreground">{t.snippet}</p>
                <Meta><span>Poster:</span><AuthorChip author={t.poster} />{t.acceptor && <><span>· Acceptor:</span><AuthorChip author={t.acceptor} /></>}<span>· {t.college}{t.city ? `, ${t.city}` : ""}</span><span>· {fmtDay(t.createdAt)}</span></Meta>
                {t.removedReason && <Meta>Removed: {t.removedReason}</Meta>}
              </Row>
            ))}</List>
          )}</QueryState>
        </>
      )}
      {tab === "categories" && (
        <>
          {canAdmin && (
            <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (newCat.trim()) run(() => platformApi("/task-categories", { body: { name: newCat.trim() } }), "Added").then((ok) => ok && setNewCat("")); }}>
              <Input value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="New category" aria-label="New category" className="h-11" /><Button type="submit" className="h-11">Add</Button>
            </form>
          )}
          <QueryState query={cats} isEmpty={(d) => d.categories.length === 0}>{(d) => (
            <List>{d.categories.map((c) => (
              <Row key={c.id} muted={!c.isActive} actions={canAdmin && (
                <>
                  <Button variant="outline" className="h-11" onClick={() => run(() => platformApi(`/task-categories/${c.id}`, { method: "PATCH", body: { isActive: !c.isActive } }), "Updated")}>{c.isActive ? "Deactivate" : "Activate"}</Button>
                  <Button variant="ghost" className="h-11" onClick={() => { const name = window.prompt("Rename category", c.name); if (name) run(() => platformApi(`/task-categories/${c.id}`, { method: "PATCH", body: { name } }), "Renamed"); }}>Rename</Button>
                  {c.tasks === 0 && <Button variant="ghost" className="h-11 text-destructive" onClick={() => run(() => platformApi(`/task-categories/${c.id}`, { method: "DELETE" }), "Deleted")}><Trash2 className="h-4 w-4" /></Button>}
                </>
              )}>
                <span className="font-medium">{c.name}</span><Meta>{c.slug} · {c.tasks} tasks · active: {yes(c.isActive)}</Meta>
              </Row>
            ))}</List>
          )}</QueryState>
        </>
      )}
      {tab === "rules" && (
        <>
          {canAdmin && (
            <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (newRule.trim().length >= 5) run(() => platformApi("/task-rules", { body: { text: newRule.trim() } }), "Added").then((ok) => ok && setNewRule("")); }}>
              <Input value={newRule} onChange={(e) => setNewRule(e.target.value)} placeholder="e.g. No exam impersonation" aria-label="New rule" className="h-11" /><Button type="submit" className="h-11">Add</Button>
            </form>
          )}
          <QueryState query={rules} isEmpty={(d) => d.rules.length === 0}>{(d) => (
            <List>{d.rules.map((r) => (
              <Row key={r.id} muted={!r.isActive} actions={canAdmin && (
                <>
                  <Button variant="outline" className="h-11" onClick={() => run(() => platformApi(`/task-rules/${r.id}`, { method: "PATCH", body: { isActive: !r.isActive } }), "Updated")}>{r.isActive ? "Hide" : "Show"}</Button>
                  <Button variant="ghost" className="h-11 text-destructive" onClick={() => run(() => platformApi(`/task-rules/${r.id}`, { method: "DELETE" }), "Deleted")}><Trash2 className="h-4 w-4" /></Button>
                </>
              )}>{r.text}</Row>
            ))}</List>
          )}</QueryState>
        </>
      )}
      <ReasonDialog open={Boolean(removing)} onOpenChange={(o) => !o && setRemoving(null)} destructive title="Remove task" description="The poster sees the reason; the task disappears for everyone else." confirmLabel="Remove"
        onConfirm={async (reason) => { if (await run(() => platformApi(`/tasks/${removing!.id}/remove`, { body: { reason } }), "Removed")) setRemoving(null); }} />
    </div>
  );
}

// ---- Colleges & cities ---------------------------------------------------------------------------------------

export function AdminColleges() {
  const canAdmin = useCan("admin");
  const [tab, setTab] = useState<"colleges" | "review" | "cities">("colleges");
  const [cityId, setCityId] = useState("");
  const [q, setQ] = useState("");
  const [newCollege, setNewCollege] = useState({ name: "", cityId: "" });
  const [newCity, setNewCity] = useState("");
  const run = useRun(["admin-colleges", "admin-cities"]);
  const cities = useCities();
  const colleges = useColleges(tab === "review" ? { needsReview: "1" } : { ...(cityId ? { cityId } : {}), ...(q ? { q } : {}) });
  const del = (path: string) => run(() => platformApi(path, { method: "DELETE" }), "Deleted");
  return (
    <div>
      <PageHead title="Colleges & cities" sub="Referenced colleges and cities can't be deleted — deactivate them instead." />
      <Toolbar><Segments value={tab} onChange={(v) => setTab(v as never)} options={[["colleges", "Colleges"], ["review", "Review queue"], ["cities", "Cities"]] as const} /></Toolbar>
      {tab !== "cities" ? (
        <>
          {tab === "colleges" && (
            <Toolbar>
              <CitySelect value={cityId} onChange={setCityId} />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search colleges" className="h-11 max-w-xs" />
            </Toolbar>
          )}
          {canAdmin && tab === "colleges" && (
            <form className="mb-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); run(() => platformApi("/colleges", { body: newCollege }), "College added").then((ok) => ok && setNewCollege({ name: "", cityId: "" })); }}>
              <Input value={newCollege.name} onChange={(e) => setNewCollege({ ...newCollege, name: e.target.value })} placeholder="New college name" aria-label="New college name" className="h-11 max-w-sm" />
              <NativeSelect value={newCollege.cityId} onChange={(v) => setNewCollege({ ...newCollege, cityId: v })} label="City"><option value="">City…</option>{cities.data?.cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect>
              <Button type="submit" className="h-11" disabled={newCollege.name.trim().length < 2 || !newCollege.cityId}>Add</Button>
            </form>
          )}
          <QueryState query={colleges} isEmpty={(d) => d.colleges.length === 0} empty={tab === "review" ? "Nothing waiting for review." : "No colleges."}>{(d) => (
            <List>{d.colleges.map((c) => (
              <Row key={c.id} muted={!c.isActive} actions={canAdmin && (
                <>
                  {c.needsReview && <Button className="h-11" onClick={() => run(() => platformApi(`/colleges/${c.id}/approve`, { method: "POST" }), "Approved")}>Approve</Button>}
                  <Button variant="outline" className="h-11" onClick={() => { const name = window.prompt("College name", c.name); if (name && name !== c.name) run(() => platformApi(`/colleges/${c.id}`, { method: "PATCH", body: { name } }), "Renamed"); }}>Rename</Button>
                  <Button variant="outline" className="h-11" onClick={() => run(() => platformApi(`/colleges/${c.id}`, { method: "PATCH", body: { isActive: !c.isActive } }), "Updated")}>{c.isActive ? "Deactivate" : "Activate"}</Button>
                  {c.users === 0 && c.communities === 0 && <Button variant="ghost" className="h-11 text-destructive" onClick={() => del(`/colleges/${c.id}`)}><Trash2 className="h-4 w-4" /></Button>}
                </>
              )}>
                <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{c.name}</span>{c.needsReview && <Pill tone="warn">needs review</Pill>}{!c.isActive && <Pill>inactive</Pill>}</div>
                <Meta>{c.cityName} · {c.users} users · {c.communities} communities</Meta>
              </Row>
            ))}</List>
          )}</QueryState>
        </>
      ) : (
        <>
          {canAdmin && (
            <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); run(() => platformApi("/cities", { body: { name: newCity.trim() } }), "City added").then((ok) => ok && setNewCity("")); }}>
              <Input value={newCity} onChange={(e) => setNewCity(e.target.value)} placeholder="New city" aria-label="New city" className="h-11 max-w-sm" /><Button type="submit" className="h-11" disabled={newCity.trim().length < 2}>Add</Button>
            </form>
          )}
          <QueryState query={cities} isEmpty={(d) => d.cities.length === 0}>{(d) => (
            <List>{d.cities.map((c) => (
              <Row key={c.id} muted={!c.isActive} actions={canAdmin && (
                <>
                  <Button variant="outline" className="h-11" onClick={() => run(() => platformApi(`/cities/${c.id}`, { method: "PATCH", body: { isActive: !c.isActive } }), "Updated")}>{c.isActive ? "Deactivate" : "Activate"}</Button>
                  {c.colleges === 0 && c.users === 0 && <Button variant="ghost" className="h-11 text-destructive" onClick={() => del(`/cities/${c.id}`)}><Trash2 className="h-4 w-4" /></Button>}
                </>
              )}>
                <span className="font-medium">{c.name}</span>
                <Meta>{c.colleges} colleges · {c.users} users · city community: {yes(c.hasCityCommunity)}</Meta>
                {!c.hasCityCommunity && <Meta>Students here can't sign up until a city community exists (create one under Communities with scope “One city”).</Meta>}
              </Row>
            ))}</List>
          )}</QueryState>
        </>
      )}
    </div>
  );
}

// ---- Announcements ---------------------------------------------------------------------------------------------

export function AdminAnnouncements() {
  const canAdmin = useCan("admin");
  const run = useRun(["admin-announcements"]);
  const [f, setF] = useState({ title: "", body: "", link: "", level: "info" });
  const q = useQuery({ queryKey: ["admin-announcements"], queryFn: () => platformApi<{ announcements: { id: string; title: string; body: string | null; level: string; link: string | null; isActive: boolean; createdAt: string }[] }>("/announcements") });
  return (
    <div>
      <PageHead title="Announcements" sub="Shown at the top of everyone's home feed while active." />
      {canAdmin && (
        <form className="mb-4 space-y-2 rounded-2xl border bg-card p-4" onSubmit={(e) => { e.preventDefault(); run(() => platformApi("/announcements", { body: { ...f, body: f.body || null, link: f.link || null } }), "Published").then((ok) => ok && setF({ title: "", body: "", link: "", level: "info" })); }}>
          <Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Title" aria-label="Title" className="h-11" />
          <Textarea value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} placeholder="Body (optional)" aria-label="Body" />
          <div className="flex flex-wrap gap-2">
            <Input value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} placeholder="/path or https://…" aria-label="Link" className="h-11 max-w-sm" />
            <NativeSelect value={f.level} onChange={(v) => setF({ ...f, level: v })} label="Level"><option value="info">Info</option><option value="success">Success</option><option value="warning">Warning</option></NativeSelect>
            <Button type="submit" className="h-11" disabled={f.title.trim().length < 3}>Publish</Button>
          </div>
        </form>
      )}
      <QueryState query={q} isEmpty={(d) => d.announcements.length === 0}>{(d) => (
        <List>{d.announcements.map((a) => (
          <Row key={a.id} muted={!a.isActive} actions={canAdmin && <Button variant="outline" className="h-11" onClick={() => run(() => platformApi(`/announcements/${a.id}`, { method: "PATCH", body: { isActive: !a.isActive } }), "Updated")}>{a.isActive ? "Deactivate" : "Activate"}</Button>}>
            <div className="flex items-center gap-2"><span className="font-medium">{a.title}</span><Pill>{a.level}</Pill></div>
            {a.body && <p className="text-sm text-muted-foreground">{a.body}</p>}
            <Meta>{fmtDate(a.createdAt)}{a.link && ` · ${a.link}`}</Meta>
          </Row>
        ))}</List>
      )}</QueryState>
    </div>
  );
}

// ---- Users ------------------------------------------------------------------------------------------------------

interface AdminUser {
  id: string; email: string; full_name: string | null; college_name: string | null; city_name: string | null; created_at: string; last_sign_in: string | null;
  status: "active" | "suspended" | "onboarding_pending" | "deleted"; products_count: number; google_linked: number | boolean; suspension_reason?: string | null;
  phone_masked: string | null; has_phone: boolean; college_is_other?: boolean;
}

export function AdminUsers() {
  const initialStatus = new URLSearchParams(window.location.search).get("status") || "all";
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(initialStatus);
  const [collegeId, setCollegeId] = useState("");
  const q = useQuery({ queryKey: ["admin-users", page, search, status, collegeId], queryFn: () => adminRequest<{ users: AdminUser[]; pagination: { pages: number; total: number } }>("/users", { query: { page, search, status, collegeId } }) });
  return (
    <div>
      <PageHead title="Users" sub="Account administration. Users' posts and comments are never listed here (they may be anonymous). Phone numbers are masked."
        action={<Button asChild variant="outline" className="h-11"><Link to="/admin/duplicate-phones">Duplicate phones</Link></Button>} />
      <Toolbar>
        <Input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Name, email or college" aria-label="Search users" className="h-11 max-w-xs" />
        <NativeSelect value={status} onChange={(v) => { setStatus(v); setPage(1); }} label="Status">{["all", "active", "onboarding_pending", "suspended", "deleted"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</NativeSelect>
        <CollegeSelect value={collegeId} onChange={(v) => { setCollegeId(v); setPage(1); }} />
      </Toolbar>
      <QueryState query={q} isEmpty={(d) => d.users.length === 0}>{(d) => (
        <>
          <p className="mb-2 text-sm text-muted-foreground">{d.pagination.total} users</p>
          <List>{d.users.map((u) => (
            <Row key={u.id} muted={u.status === "deleted"} actions={<Button asChild variant="outline" className="h-11"><Link to={`/admin/users/${u.id}`}>Open</Link></Button>}>
              <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{u.full_name || "—"}</span><Pill tone={u.status === "active" ? "good" : u.status === "suspended" ? "bad" : "warn"}>{u.status.replace("_", " ")}</Pill></div>
              <Meta><span>{u.email}</span><span>· {u.phone_masked || "no phone"}</span><span>· {u.college_name || "no college"}{u.college_is_other ? " (Other)" : ""}</span><span>· joined {fmtDay(u.created_at)}</span><span>· {u.products_count} listings</span></Meta>
            </Row>
          ))}</List>
          <Pager page={page} pages={d.pagination.pages} onPage={setPage} />
        </>
      )}</QueryState>
    </div>
  );
}

interface AdminUserDetail extends AdminUser {
  college_id: string | null; onboarding_completed_at: string | null; college_changed_at: string | null; nextSelfCollegeChange: string | null;
  stats: { productsCount: number; activeProducts: number; totalViews: number; wishlistCount: number; tasksPosted: number; tasksAccepted: number; posts: number; comments: number; reportsAgainst: number };
}

/** Masked by default; the full number needs a reason and is written to the activity + moderation logs. */
function PhoneReveal({ userId, masked }: { userId: string; masked: string | null }) {
  const canAdmin = useCan("admin");
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState<string | null>(null);
  if (!masked) return <Meta>Mobile: not added yet</Meta>;
  return (
    <Meta>
      <span>Mobile: {phone || masked}</span>
      {!phone && canAdmin && <button type="button" className="min-h-9 underline" onClick={() => setOpen(true)}>Reveal (audited)</button>}
      <ReasonDialog open={open} onOpenChange={setOpen} minLength={10} title="Reveal mobile number" description="The full number is shown once and the reveal is logged with your reason." confirmLabel="Reveal"
        onConfirm={async (reason) => { const r = await adminRequest<{ phone: string }>(`/users/${userId}/phone/reveal`, { body: { reason } }); setPhone(r.phone); setOpen(false); }} />
    </Meta>
  );
}

export function AdminUserDetail() {
  const { id = "" } = useParams();
  const canSuper = useCan("super_admin");
  const run = useRun(["admin-user", "admin-users"]);
  const q = useQuery({ queryKey: ["admin-user", id], queryFn: () => adminRequest<AdminUserDetail>(`/users/${id}`) });
  const [collegeId, setCollegeId] = useState("");
  const [suspending, setSuspending] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteContent, setDeleteContent] = useState(false);
  return (
    <div>
      <PageHead title="User" action={<Button asChild variant="ghost" className="h-11"><Link to="/admin/users">Back</Link></Button>} />
      <QueryState query={q}>{(u) => (
        <div className="space-y-4">
          <section className="rounded-2xl border bg-card p-4">
            <div className="flex flex-wrap items-center gap-2"><h2 className="text-xl font-semibold">{u.full_name || "—"}</h2><Pill tone={u.status === "active" ? "good" : u.status === "suspended" ? "bad" : "warn"}>{u.status.replace("_", " ")}</Pill></div>
            <Meta><span>{u.email}</span><span>· Google: {yes(Boolean(u.google_linked))}</span><span>· joined {fmtDay(u.created_at)}</span><span>· last sign-in {fmtDate(u.last_sign_in)}</span></Meta>
            <Meta><span>{u.college_name || "No college"}{u.college_is_other ? " (Other — self-declared)" : ""}{u.city_name ? `, ${u.city_name}` : ""}</span>{u.college_changed_at && <span>· college changed {fmtDay(u.college_changed_at)}</span>}</Meta>
            <PhoneReveal userId={id} masked={u.phone_masked} />
            {u.suspension_reason && <Meta>Suspended: {u.suspension_reason}</Meta>}
          </section>
          <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Listings" value={`${u.stats.activeProducts}/${u.stats.productsCount}`} />
            <Stat label="Tasks posted / accepted" value={`${u.stats.tasksPosted} / ${u.stats.tasksAccepted}`} />
            <Stat label="Posts / comments" value={`${u.stats.posts} / ${u.stats.comments}`} />
            <Stat label="Reports against" value={u.stats.reportsAgainst} tone={u.stats.reportsAgainst > 0 ? "warn" : undefined} />
          </section>
          {u.status !== "deleted" && (
            <section className="space-y-3 rounded-2xl border bg-card p-4">
              <h3 className="font-semibold">Change college</h3>
              <p className="text-sm text-muted-foreground">Moves memberships and listings to the new scope. Admin changes ignore the user's cooldown.</p>
              <div className="flex flex-wrap gap-2">
                <CollegeSelect value={collegeId} onChange={setCollegeId} allowAll={false} label="New college" />
                <Button className="h-11" disabled={!collegeId} onClick={() => run(() => adminRequest(`/users/${id}/college`, { body: { collegeId } }), "College changed")}>Change</Button>
              </div>
              <div className="flex flex-wrap gap-2 border-t pt-3">
                <Button variant="outline" className="h-11" onClick={() => { if (window.confirm("Force re-onboarding? The user is signed out everywhere and must pick a college again.")) run(() => adminRequest(`/users/${id}/reonboard`, { method: "POST" }), "User must re-onboard"); }}>Force re-onboarding</Button>
                {u.status === "suspended"
                  ? <Button variant="outline" className="h-11" onClick={() => run(() => adminRequest(`/users/${id}/activate`, { method: "POST" }), "Reactivated")}>Reactivate</Button>
                  : <Button variant="outline" className="h-11 text-destructive" onClick={() => setSuspending(true)}>Suspend</Button>}
                {canSuper && <Button variant="destructive" className="h-11" onClick={() => setDeleting(true)}>Delete account</Button>}
              </div>
            </section>
          )}
          <ReasonDialog open={suspending} onOpenChange={setSuspending} destructive title="Suspend account" description="Signs the user out everywhere and hides their listings." confirmLabel="Suspend"
            onConfirm={async (reason) => { if (await run(() => adminRequest(`/users/${id}/suspend`, { body: { reason } }), "Suspended")) setSuspending(false); }} />
          <Dialog open={deleting} onOpenChange={setDeleting}>
            <DialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-md">
              <DialogHeader><DialogTitle>Delete this account?</DialogTitle></DialogHeader>
              <p className="text-sm text-muted-foreground">Uses the same safe deletion as self-service: personal data is erased, contributions are attributed to “Deleted user”. This cannot be undone.</p>
              <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={deleteContent} onChange={(e) => setDeleteContent(e.target.checked)} />Also remove their posts and comments from view</label>
              <DialogFooter className="gap-2">
                <Button variant="ghost" className="h-11" onClick={() => setDeleting(false)}>Cancel</Button>
                <Button variant="destructive" className="h-11" onClick={async () => { if (await run(() => adminRequest(`/users/${id}`, { method: "DELETE", body: { deleteContent } }), "Account deleted")) setDeleting(false); }}>Delete</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      )}</QueryState>
    </div>
  );
}

// ---- Settings & feature flags -------------------------------------------------------------------------------------

interface Setting { key: string; value: unknown; type: "boolean" | "number" | "string" | "json"; description: string | null; category: string }

function SettingRow({ s, onSave }: { s: Setting; onSave: (v: unknown) => void }) {
  const [v, setV] = useState(String(s.type === "json" ? JSON.stringify(s.value) : s.value ?? ""));
  return (
    <Row actions={s.type === "boolean"
      ? <Switch checked={Boolean(s.value)} onCheckedChange={(on) => onSave(on)} aria-label={s.key} />
      : <div className="flex gap-2"><Input value={v} onChange={(e) => setV(e.target.value)} aria-label={s.key} className="h-11 w-40" /><Button variant="outline" className="h-11" onClick={() => onSave(s.type === "number" ? Number(v) : s.type === "json" ? JSON.parse(v) : v)}>Save</Button></div>}>
      <div className="font-mono text-sm">{s.key}</div>
      {s.description && <Meta>{s.description}</Meta>}
    </Row>
  );
}

export function AdminSettings() {
  const canSuper = useCan("super_admin");
  const run = useRun(["admin-settings"]);
  const q = useQuery({ queryKey: ["admin-settings"], queryFn: () => adminRequest<{ settings: Record<string, Setting[]> }>("/settings") });
  return (
    <div>
      <PageHead title="Settings & feature flags" sub="Round-2 flags (category “features”): following, karma, college-change cooldown, new-DM limit, legal placeholders." />
      <QueryState query={q}>{(d) => (
        <div className="space-y-4">
          {Object.entries(d.settings).sort(([a], [b]) => (a === "features" ? -1 : b === "features" ? 1 : a.localeCompare(b))).map(([cat, list]) => (
            <section key={cat}>
              <h2 className="mb-2 font-semibold capitalize">{cat}</h2>
              <List>{list.map((s) => <SettingRow key={s.key} s={s} onSave={(value) => run(() => adminRequest(`/settings/${s.key}`, { method: "PUT", body: { value } }), "Saved")} />)}</List>
            </section>
          ))}
          {canSuper && (
            <section className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4">
              <h2 className="font-semibold">Maintenance</h2>
              <Button variant="outline" className="mt-2 h-11" onClick={() => { if (window.confirm("Toggle maintenance mode for all users?")) run(() => adminRequest("/settings/maintenance/toggle", { method: "POST" }), "Maintenance toggled"); }}>Toggle maintenance mode</Button>
            </section>
          )}
        </div>
      )}</QueryState>
    </div>
  );
}

// ---- Activity logs, admins, database --------------------------------------------------------------------------------

export function AdminActivityLogs() {
  const [offset, setOffset] = useState(0);
  const q = useQuery({ queryKey: ["admin-activity", offset], queryFn: () => adminRequest<{ logs: { id: string; action: string; entity_type: string | null; entity_id: string | null; admin_name: string | null; admin_email: string | null; created_at: string; details: unknown }[]; pagination: { total: number; limit: number } }>("/dashboard/activity-logs", { query: { limit: 50, offset } }) });
  return (
    <div>
      <PageHead title="Admin activity" sub="Every admin action, newest first." />
      <QueryState query={q} isEmpty={(d) => d.logs.length === 0}>{(d) => (
        <>
          <List>{d.logs.map((l) => (
            <Row key={l.id}><div className="text-sm"><b>{l.admin_name || l.admin_email || "Admin"}</b> · {l.action.replace(/_/g, " ")}{l.entity_type && ` · ${l.entity_type}`}</div><Meta>{fmtDate(l.created_at)}</Meta></Row>
          ))}</List>
          <Pager page={Math.floor(offset / 50) + 1} pages={Math.ceil(d.pagination.total / 50)} onPage={(p) => setOffset((p - 1) * 50)} />
        </>
      )}</QueryState>
    </div>
  );
}

export function AdminAdmins() {
  const run = useRun(["admin-admins"]);
  const [f, setF] = useState({ email: "", full_name: "", password: "", role: "moderator" });
  const q = useQuery({ queryKey: ["admin-admins"], queryFn: () => adminRequest<{ admins: { id: string; email: string; full_name: string; role: string; is_active: boolean | number; last_login: string | null }[] }>("/admins") });
  return (
    <div>
      <PageHead title="Admins" sub="Roles: super_admin > admin > moderator (see docs/ADMIN_AUDIT.md)." />
      <form className="mb-4 grid gap-2 rounded-2xl border bg-card p-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run(() => adminRequest("/admins", { body: f }), "Admin created").then((ok) => ok && setF({ email: "", full_name: "", password: "", role: "moderator" })); }}>
        <Input value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} placeholder="Full name" aria-label="Full name" className="h-11" />
        <Input value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="Email" type="email" aria-label="Email" className="h-11" />
        <Input value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} placeholder="Initial password (8+)" type="password" aria-label="Password" className="h-11" autoComplete="new-password" />
        <NativeSelect value={f.role} onChange={(v) => setF({ ...f, role: v })} label="Role"><option value="moderator">Moderator</option><option value="admin">Admin</option><option value="super_admin">Super admin</option></NativeSelect>
        <Button type="submit" className="h-11 sm:col-span-2" disabled={!f.email || f.password.length < 8 || !f.full_name}>Create admin</Button>
      </form>
      <QueryState query={q} isEmpty={(d) => d.admins.length === 0}>{(d) => (
        <List>{d.admins.map((a) => (
          <Row key={a.id} muted={!a.is_active} actions={<Button variant="outline" className="h-11" onClick={() => run(() => adminRequest(`/admins/${a.id}`, { method: "PUT", body: { is_active: !a.is_active } }), "Updated")}>{a.is_active ? "Deactivate" : "Activate"}</Button>}>
            <div className="flex items-center gap-2"><span className="font-medium">{a.full_name}</span><Pill>{a.role}</Pill></div>
            <Meta>{a.email} · last login {fmtDate(a.last_login)}</Meta>
          </Row>
        ))}</List>
      )}</QueryState>
    </div>
  );
}

export function AdminDatabase() {
  const q = useQuery({ queryKey: ["admin-db"], queryFn: () => adminRequest<{ name: string; row_count: number; data_size: number }[]>("/database/tables") });
  return (
    <div>
      <PageHead title="Database" sub="Read-only overview (approximate row counts)." />
      <QueryState query={q} isEmpty={(d) => d.length === 0}>{(d) => (
        <List>{d.map((t) => <Row key={t.name}><span className="font-mono text-sm">{t.name}</span><Meta>~{Number(t.row_count || 0).toLocaleString("en-IN")} rows · {(Number(t.data_size || 0) / 1024).toFixed(0)} KB</Meta></Row>)}</List>
      )}</QueryState>
    </div>
  );
}
