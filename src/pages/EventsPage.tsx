import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarDays, MapPin, Globe2, Users, Plus, Ban, ArrowLeft, Check, Star } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, ErrorState, RichText, Skeleton, UserAvatar, accentOf } from "@/components/platform/primitives";
import { api, ApiError } from "@/lib/platform/client";
import { useSession } from "@/lib/platform/hooks";
import type { Community, EventItem } from "@/lib/platform/types";
import { cn } from "@/lib/utils";
import NotFound from "./NotFound";

const fmtDate = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function EventCard({ e }: { e: EventItem }) {
  const d = new Date(e.startsAt);
  const a = accentOf(e.community.accent);
  return (
    <Link to={`/events/${e.id}`} className={cn("surface flex gap-4 p-4 transition hover:-translate-y-0.5 hover:shadow-md", e.status === "cancelled" && "opacity-60")}>
      <div className={cn("flex w-16 shrink-0 flex-col items-center justify-center rounded-2xl py-2", a.soft)}>
        <span className={cn("text-xs font-semibold uppercase", a.text)}>{d.toLocaleDateString(undefined, { month: "short" })}</span>
        <span className="text-2xl font-semibold">{d.getDate()}</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-xs text-muted-foreground">{e.community.name}</div>
        <h3 className="truncate font-semibold">{e.status === "cancelled" ? "Cancelled: " : ""}{e.title}</h3>
        <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1"><CalendarDays className="h-3 w-3" />{fmtDate(e.startsAt)}</span>
          {e.location && <span className="inline-flex items-center gap-1">{e.isOnline ? <Globe2 className="h-3 w-3" /> : <MapPin className="h-3 w-3" />}{e.location}</span>}
          <span className="inline-flex items-center gap-1"><Users className="h-3 w-3" />{e.goingCount} going</span>
        </div>
      </div>
      {e.myRsvp && <span className="pill h-fit bg-community-emerald/10 text-community-emerald">{e.myRsvp === "going" ? "Going" : "Interested"}</span>}
    </Link>
  );
}

export function CreateEventDialog({ open, onOpenChange, defaultCommunity }: { open: boolean; onOpenChange: (o: boolean) => void; defaultCommunity?: string }) {
  const navigate = useNavigate();
  const mine = useQuery({ queryKey: ["communities", "mine"], queryFn: () => api<{ communities: Community[] }>("/communities", { query: { mine: 1 } }), enabled: open });
  const [f, setF] = useState({ community: defaultCommunity || "", title: "", description: "", location: "", isOnline: false, startsAt: "", endsAt: "", capacity: "" });
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      const r = await api<{ event: EventItem }>("/events", { body: {
        community: f.community, title: f.title, description: f.description || null, location: f.location || null, isOnline: f.isOnline,
        startsAt: new Date(f.startsAt).toISOString(), endsAt: f.endsAt ? new Date(f.endsAt).toISOString() : null, capacity: f.capacity ? Number(f.capacity) : null,
      } });
      toast.success("Event created");
      onOpenChange(false);
      navigate(`/events/${r.event.id}`);
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not create event"); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader><DialogTitle>Host an event</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <select value={f.community} onChange={(e) => setF({ ...f, community: e.target.value })} className="h-11 w-full rounded-xl border bg-card px-3" aria-label="Community">
            <option value="">Community…</option>
            {(mine.data?.communities || []).filter((c) => c.viewer?.canParticipate).map((c) => <option key={c.id} value={c.slug}>{c.name}</option>)}
          </select>
          <Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Event name" maxLength={200} aria-label="Event name" />
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs text-muted-foreground">Starts<Input type="datetime-local" value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} /></label>
            <label className="text-xs text-muted-foreground">Ends (optional)<Input type="datetime-local" value={f.endsAt} onChange={(e) => setF({ ...f, endsAt: e.target.value })} /></label>
          </div>
          <Input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder={f.isOnline ? "Meeting link or platform" : "Where? e.g. Seminar Hall, Block B"} aria-label="Location" />
          <div className="flex items-center justify-between gap-4">
            <label className="flex items-center gap-2 text-sm"><Switch checked={f.isOnline} onCheckedChange={(v) => setF({ ...f, isOnline: v })} />Online event</label>
            <Input type="number" min={1} value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value })} placeholder="Capacity (optional)" className="w-44" aria-label="Capacity" />
          </div>
          <Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="What's happening? Who should come?" maxLength={5000} />
        </div>
        <DialogFooter><Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button><Button onClick={submit} disabled={busy || !f.community || f.title.length < 3 || !f.startsAt}>{busy ? "Creating…" : "Create event"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function EventList({ community, scopeDefault = "upcoming" }: { community?: string; scopeDefault?: "upcoming" | "mine" | "past" }) {
  const { isSignedIn } = useSession();
  const [scope, setScope] = useState(scopeDefault);
  const [creating, setCreating] = useState(false);
  const q = useQuery({ queryKey: ["events", community, scope], queryFn: () => api<{ events: EventItem[] }>("/events", { query: { community, scope } }) });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" className="flex rounded-full border bg-card p-1">
          {(["upcoming", ...(isSignedIn ? ["mine"] : []), "past"] as const).map((s) => (
            <button key={s} role="tab" aria-selected={scope === s} onClick={() => setScope(s as typeof scope)} className={cn("rounded-full px-4 py-1.5 text-sm font-medium capitalize", scope === s ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>{s === "mine" ? "Mine" : s}</button>
          ))}
        </div>
        {isSignedIn && <Button onClick={() => setCreating(true)}><Plus className="h-4 w-4" />Host an event</Button>}
      </div>
      {q.isLoading && <Skeleton className="h-24" />}
      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && q.data.events.length === 0 && <EmptyState icon={CalendarDays} title={scope === "past" ? "No past events" : "No upcoming events"} body="Fests, study groups, meetups — anyone can host one in their communities." />}
      <div className="grid gap-3 md:grid-cols-2">{q.data?.events.map((e) => <EventCard key={e.id} e={e} />)}</div>
      <CreateEventDialog open={creating} onOpenChange={setCreating} defaultCommunity={community} />
    </div>
  );
}

export default function EventsPage() {
  return (
    <AppShell>
      <div className="mx-auto max-w-4xl space-y-6">
        <div><p className="eyebrow">Calendar</p><h1 className="display mt-2 text-5xl">Events</h1><p className="mt-2 text-muted-foreground">RSVP and get a reminder an hour before it starts.</p></div>
        <EventList />
      </div>
    </AppShell>
  );
}

export function EventDetailPage() {
  const { eventId = "" } = useParams();
  const { user } = useSession();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["event", eventId], queryFn: () => api<{ event: EventItem; attendees: { id: string; username: string; name: string; avatarUrl: string | null }[] }>(`/events/${eventId}`), retry: false });
  if (q.error instanceof ApiError && q.error.status === 404) return <NotFound />;
  const e = q.data?.event;
  const rsvp = async (status: "going" | "interested" | "none") => {
    if (!user) return navigate("/auth");
    try { await api(`/events/${eventId}/rsvp`, { body: { status } }); qc.invalidateQueries({ queryKey: ["event", eventId] }); qc.invalidateQueries({ queryKey: ["events"] }); }
    catch (err) { toast.error(err instanceof ApiError ? err.message : "Could not RSVP"); }
  };
  const cancel = async () => {
    if (!window.confirm("Cancel this event? Everyone who RSVP'd will be notified.")) return;
    try { await api(`/events/${eventId}/cancel`, { method: "POST" }); qc.invalidateQueries({ queryKey: ["event", eventId] }); toast.success("Event cancelled"); }
    catch (err) { toast.error(err instanceof ApiError ? err.message : "Could not cancel"); }
  };
  return (
    <AppShell>
      <div className="mx-auto max-w-3xl space-y-4">
        <Button variant="ghost" size="sm" onClick={() => navigate(-1)}><ArrowLeft className="h-4 w-4" />Back</Button>
        {q.isLoading && <Skeleton className="h-64 rounded-3xl" />}
        {e && (
          <article className="surface overflow-hidden">
            <div className={cn("h-28", accentOf(e.community.accent).soft)} />
            <div className="space-y-5 p-6 sm:p-8">
              <div>
                <Link to={`/c/${e.community.slug}`} className="text-sm font-medium text-secondary hover:underline">{e.community.name}</Link>
                <h1 className="display mt-1 text-4xl">{e.status === "cancelled" && <span className="text-destructive">Cancelled · </span>}{e.title}</h1>
              </div>
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-muted-foreground" /><span>{fmtDate(e.startsAt)}{e.endsAt ? ` – ${fmtDate(e.endsAt)}` : ""}</span></div>
                {e.location && <div className="flex items-center gap-2">{e.isOnline ? <Globe2 className="h-4 w-4 text-muted-foreground" /> : <MapPin className="h-4 w-4 text-muted-foreground" />}<span>{e.location}</span></div>}
                <div className="flex items-center gap-2"><Users className="h-4 w-4 text-muted-foreground" /><span>{e.goingCount} going{e.capacity ? ` of ${e.capacity}` : ""} · {e.interestedCount} interested</span></div>
                {e.host.isMine && <div className="flex items-center gap-2 text-muted-foreground">You are hosting this event</div>}
              </dl>
              {e.status === "scheduled" && (
                <div className="flex flex-wrap gap-2">
                  <Button variant={e.myRsvp === "going" ? "secondary" : "default"} onClick={() => rsvp(e.myRsvp === "going" ? "none" : "going")}><Check className="h-4 w-4" />{e.myRsvp === "going" ? "You're going" : "Going"}</Button>
                  <Button variant={e.myRsvp === "interested" ? "secondary" : "outline"} onClick={() => rsvp(e.myRsvp === "interested" ? "none" : "interested")}><Star className="h-4 w-4" />Interested</Button>
                  {e.host.isMine && <Button variant="ghost" onClick={cancel} className="text-destructive"><Ban className="h-4 w-4" />Cancel event</Button>}
                </div>
              )}
              {e.description && <RichText text={e.description} className="border-t pt-5" />}
            </div>
          </article>
        )}
      </div>
    </AppShell>
  );
}
