/**
 * Admin screens added in round 3: "Other" college suggestions (convert into a real college → users reassigned and
 * auto-joined) and the duplicate mobile-number report (numbers are masked). Role checks only hide UI.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHead, Toolbar, NativeSelect, Segments, Pill, QueryState, List, Row, Meta, useRun, useCan, fmtDate, fmtDay } from "@/components/admin/AdminUI";
import { adminRequest, platformApi } from "@/lib/adminApi";

interface Suggestion { normalizedName: string; name: string; suggestions: number; users: number; cities: string; firstAt: string; lastAt: string; collegeName: string | null }
interface City { id: string; name: string }
interface College { id: string; name: string; cityName: string }

export function AdminCollegeSuggestions() {
  const canAdmin = useCan("admin");
  const [status, setStatus] = useState<"pending" | "converted" | "dismissed">("pending");
  const [converting, setConverting] = useState<Suggestion | null>(null);
  const run = useRun(["admin-suggestions", "admin-colleges"]);
  const q = useQuery({ queryKey: ["admin-suggestions", status], queryFn: () => platformApi<{ counts: Record<string, number>; suggestions: Suggestion[] }>("/college-suggestions", { query: { status } }) });
  const counts = q.data?.counts;
  return (
    <div>
      <PageHead title="College suggestions" sub={'Colleges typed in with "Other" at signup. Converting one creates (or picks) a real college, moves every matching user to it and auto-joins them to its community.'} />
      <Toolbar>
        <Segments value={status} onChange={(v) => setStatus(v as typeof status)} options={[
          ["pending", `Pending${counts ? ` (${counts.pending})` : ""}`], ["converted", `Converted${counts ? ` (${counts.converted})` : ""}`], ["dismissed", `Dismissed${counts ? ` (${counts.dismissed})` : ""}`],
        ] as const} />
      </Toolbar>
      <QueryState query={q} isEmpty={(d) => d.suggestions.length === 0} empty="Nothing here.">{(d) => (
        <List>{d.suggestions.map((s) => (
          <Row key={s.normalizedName} actions={status === "pending" && canAdmin && (
            <>
              <Button className="h-11" onClick={() => setConverting(s)}>Convert to college</Button>
              <Button variant="outline" className="h-11" onClick={() => { if (window.confirm(`Dismiss "${s.name}"? Users keep their "Other" college.`)) run(() => platformApi("/college-suggestions/dismiss", { body: { normalizedName: s.normalizedName } }), "Dismissed"); }}>Dismiss</Button>
            </>
          )}>
            <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{s.name}</span><Pill tone="info">{s.users} {s.users === 1 ? "user" : "users"}</Pill>{s.collegeName && <Pill tone="good">→ {s.collegeName}</Pill>}</div>
            <Meta><span>{s.cities || "no city"}</span><span>· first {fmtDay(s.firstAt)}</span><span>· latest {fmtDate(s.lastAt)}</span></Meta>
          </Row>
        ))}</List>
      )}</QueryState>
      {converting && <ConvertDialog s={converting} onClose={() => setConverting(null)} run={run} />}
    </div>
  );
}

function ConvertDialog({ s, onClose, run }: { s: Suggestion; onClose: () => void; run: ReturnType<typeof useRun> }) {
  const [mode, setMode] = useState<"new" | "existing">("new");
  const [name, setName] = useState(s.name);
  const [cityId, setCityId] = useState("");
  const [collegeId, setCollegeId] = useState("");
  const cities = useQuery({ queryKey: ["admin-cities"], queryFn: () => platformApi<{ cities: City[] }>("/cities") });
  const colleges = useQuery({ queryKey: ["admin-colleges", {}], queryFn: () => platformApi<{ colleges: College[] }>("/colleges") });
  const ok = mode === "new" ? name.trim().length >= 2 && Boolean(cityId) : Boolean(collegeId);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-md">
        <DialogHeader><DialogTitle>Convert “{s.name}”</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">{s.users} {s.users === 1 ? "user" : "users"} will be moved to this college and auto-joined to Unicycle General and the college community (if one exists). Existing memberships are kept.</p>
        <Segments value={mode} onChange={(v) => setMode(v as "new" | "existing")} options={[["new", "New college"], ["existing", "Existing college"]] as const} />
        {mode === "new" ? (
          <div className="space-y-2">
            <label className="block text-sm font-medium">College name<Input className="mt-1 h-11" value={name} onChange={(e) => setName(e.target.value)} maxLength={255} /></label>
            <NativeSelect value={cityId} onChange={setCityId} label="City"><option value="">Choose a city</option>{(cities.data?.cities || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect>
          </div>
        ) : (
          <NativeSelect value={collegeId} onChange={setCollegeId} label="College"><option value="">Choose a college</option>{(colleges.data?.colleges || []).map((c) => <option key={c.id} value={c.id}>{c.name} · {c.cityName}</option>)}</NativeSelect>
        )}
        <DialogFooter className="gap-2">
          <Button variant="ghost" className="h-11" onClick={onClose}>Cancel</Button>
          <Button className="h-11" disabled={!ok} onClick={async () => {
            const body = mode === "new" ? { normalizedName: s.normalizedName, name: name.trim(), cityId } : { normalizedName: s.normalizedName, collegeId };
            if (await run(() => platformApi("/college-suggestions/convert", { body }), "Converted")) onClose();
          }}>Convert</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface Duplicate { phoneMasked: string; accounts: number; users: { id: string; email?: string; fullName?: string; createdAt?: string }[] }

export function AdminDuplicatePhones() {
  const q = useQuery({ queryKey: ["admin-duplicate-phones"], queryFn: () => adminRequest<{ duplicates: Duplicate[] }>("/users/meta/duplicate-phones") });
  return (
    <div>
      <PageHead title="Duplicate mobile numbers" sub="Numbers used by more than one account (masked). New signups can't reuse a number; existing duplicates are kept and listed here for review."
        action={<Button asChild variant="ghost" className="h-11"><Link to="/admin/users">Back to users</Link></Button>} />
      <QueryState query={q} isEmpty={(d) => d.duplicates.length === 0} empty="No duplicate numbers.">{(d) => (
        <List>{d.duplicates.map((x) => (
          <Row key={x.phoneMasked + x.users[0]?.id}>
            <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{x.phoneMasked}</span><Pill tone="warn">{x.accounts} accounts</Pill></div>
            <ul className="mt-1 space-y-1 text-sm">
              {x.users.map((u) => <li key={u.id}><Link className="underline" to={`/admin/users/${u.id}`}>{u.fullName || "—"}</Link> <span className="text-muted-foreground">· {u.email} · joined {fmtDay(u.createdAt)}</span></li>)}
            </ul>
          </Row>
        ))}</List>
      )}</QueryState>
    </div>
  );
}
