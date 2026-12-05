import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AuthorChip, List, Meta, NativeSelect, PageHead, Pill, QueryState, ReasonDialog, RevealButton, Row, Toolbar, fmtDay, inr, useRun,
} from "@/components/admin/AdminUI";
import { platformApi } from "@/lib/adminApi";

interface AdminFreelancer {
  id: string;
  headline: string;
  snippet: string;
  skills: string[];
  rate: { type: "hour" | "project"; min: number | null; max: number | null };
  availability: "available" | "busy";
  experience: string;
  portfolioLinks: string[];
  identityMode: "anonymous" | "real";
  person: { handle: string; name: string; isAnonymous: boolean };
  city: string | null;
  status: "published" | "hidden" | "removed" | "deleted";
  removedReason: string | null;
  createdAt: string;
  openReports: number;
}

const rateText = (r: AdminFreelancer["rate"]) =>
  r.min == null && r.max == null ? "rate on request" : `${r.min != null ? inr(r.min) : "…"}–${r.max != null ? inr(r.max) : "…"} / ${r.type}`;

/** Admin: freelancer profiles — list, search, hide, remove (logged, with reason), restore. Identity per mode only. */
export default function AdminFreelancers() {
  const [status, setStatus] = useState("all");
  const [q, setQ] = useState("");
  const [removing, setRemoving] = useState<AdminFreelancer | null>(null);
  const run = useRun(["admin-freelancers"]);
  const list = useQuery({
    queryKey: ["admin-freelancers", status, q],
    queryFn: () => platformApi<{ profiles: AdminFreelancer[]; byStatus: Record<string, number> }>("/freelancers", { query: { status, q } }),
  });
  return (
    <div>
      <PageHead title="Freelancer profiles" sub="Profiles appear in the mode the owner chose (anonymous name or display name). Unicycle does not vet skills or handle payments." />
      <Toolbar>
        <NativeSelect value={status} onChange={setStatus} label="Status">
          {["all", "published", "hidden", "removed", "deleted"].map((s) => <option key={s} value={s}>{s}{list.data?.byStatus[s] !== undefined ? ` (${list.data.byStatus[s]})` : ""}</option>)}
        </NativeSelect>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search headline, bio, skills" aria-label="Search freelancer profiles" className="h-11 max-w-xs" />
      </Toolbar>
      <QueryState query={list} isEmpty={(d) => d.profiles.length === 0}>{(d) => (
        <List>{d.profiles.map((p) => (
          <Row key={p.id} muted={p.status !== "published"} actions={p.status === "deleted" ? undefined : (
            <>
              {p.status === "removed"
                ? <Button variant="outline" className="h-11" onClick={() => run(() => platformApi(`/freelancers/${p.id}/restore`, { method: "POST" }), "Restored")}>Restore</Button>
                : <>
                    {p.status === "published" && <Button variant="outline" className="h-11" onClick={() => run(() => platformApi(`/freelancers/${p.id}/hide`, { method: "POST" }), "Hidden")}>Hide</Button>}
                    <Button variant="outline" className="h-11 text-destructive" onClick={() => setRemoving(p)}>Remove</Button>
                  </>}
              <RevealButton targetType="freelancer" targetId={p.id} label="Reveal owner" />
            </>
          )}>
            <div className="flex flex-wrap items-center gap-2">
              <Link to={`/freelancing/f/${p.id}`} target="_blank" className="font-medium hover:underline">{p.headline}</Link>
              <Pill tone={p.status === "published" ? "good" : p.status === "removed" ? "bad" : "neutral"}>{p.status}</Pill>
              <Pill>{p.availability}</Pill>
              {p.openReports > 0 && <Pill tone="bad">{p.openReports} reports</Pill>}
            </div>
            {p.snippet && <p className="text-sm text-muted-foreground">{p.snippet}</p>}
            <Meta><AuthorChip author={p.person} /><span>· {rateText(p.rate)}</span><span>· {p.experience}</span>{p.city && <span>· {p.city}</span>}<span>· {fmtDay(p.createdAt)}</span></Meta>
            {p.skills.length > 0 && <Meta>{p.skills.join(", ")}</Meta>}
            {p.removedReason && <Meta>Removed: {p.removedReason}</Meta>}
          </Row>
        ))}</List>
      )}</QueryState>
      <ReasonDialog open={Boolean(removing)} onOpenChange={(o) => !o && setRemoving(null)} destructive title={`Remove "${removing?.headline || ""}"?`}
        description="The profile disappears from Freelancers immediately. The owner is notified with your reason; it is logged and can be restored."
        confirmLabel="Remove"
        onConfirm={async (reason) => {
          if (!removing) return;
          const ok = await run(() => platformApi(`/freelancers/${removing.id}/remove`, { body: { reason } }), "Removed");
          if (ok) setRemoving(null);
        }} />
    </div>
  );
}
