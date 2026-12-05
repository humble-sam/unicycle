import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Trash2, Plus, Copy, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { EmptyState, TimeAgo } from "@/components/platform/primitives";
import { useCommunity } from "./CommunityLayout";
import { api, ApiError } from "@/lib/platform/client";

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="surface space-y-4 p-6"><h2 className="text-lg font-semibold">{title}</h2>{children}</section>;
}

export default function CommunitySettings() {
  const { detail, refetch } = useCommunity();
  const c = detail.community;
  const qc = useQueryClient();
  const [tagline, setTagline] = useState(c.tagline || "");
  const [description, setDescription] = useState(c.description || "");
  const [rules, setRules] = useState(detail.rules.map((r) => ({ title: r.title, body: r.body || "" })));
  const [newInvite, setNewInvite] = useState<string | null>(null);
  const invites = useQuery({ queryKey: ["invites", c.slug], queryFn: () => api<{ invites: { id: string; expires_at: string | null; max_uses: number | null; use_count: number; revoked_at: string | null; created_at: string }[] }>(`/communities/${c.slug}/invites`), enabled: Boolean(c.viewer?.isAdmin) });

  if (!c.viewer?.isAdmin) return <EmptyState title="Community admins only" />;
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); toast.success(ok); refetch(); qc.invalidateQueries({ queryKey: ["invites", c.slug] }); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not save"); }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title="About & settings">
        <label className="block space-y-1.5 text-sm"><span className="font-medium">Tagline</span><Input value={tagline} onChange={(e) => setTagline(e.target.value)} maxLength={160} /></label>
        <label className="block space-y-1.5 text-sm"><span className="font-medium">Description</span><Textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={5000} /></label>
        <Button onClick={() => run(() => api(`/communities/${c.slug}`, { method: "PATCH", body: { tagline, description } }), "Saved")}>Save</Button>
        <div className="space-y-3 border-t pt-4">
          <label className="flex items-center justify-between text-sm"><span><span className="font-medium">Require post approval</span><span className="block text-xs text-muted-foreground">New posts wait for a moderator.</span></span><Switch checked={c.requirePostApproval} onCheckedChange={(v) => run(() => api(`/communities/${c.slug}`, { method: "PATCH", body: { requirePostApproval: v } }), "Saved")} /></label>
          <p className="text-xs text-muted-foreground">Who can join (global, city or college), the chat and featured status are set by Unicycle admins. Anonymous posting is always available.</p>
        </div>
      </Card>

      <Card title="Rules">
        <ol className="space-y-3">
          {rules.map((r, i) => (
            <li key={i} className="space-y-1.5 rounded-2xl border p-3">
              <div className="flex gap-2"><Input value={r.title} onChange={(e) => setRules(rules.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} maxLength={120} aria-label={`Rule ${i + 1} title`} /><Button size="icon" variant="ghost" onClick={() => setRules(rules.filter((_, j) => j !== i))} aria-label="Remove rule"><Trash2 className="h-4 w-4" /></Button></div>
              <Textarea value={r.body} onChange={(e) => setRules(rules.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))} maxLength={1000} className="min-h-[60px]" aria-label={`Rule ${i + 1} details`} />
            </li>
          ))}
        </ol>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setRules([...rules, { title: "", body: "" }])} disabled={rules.length >= 15}><Plus className="h-4 w-4" />Add rule</Button>
          <Button onClick={() => run(() => api(`/communities/${c.slug}/rules`, { method: "PUT", body: { rules: rules.filter((r) => r.title.trim().length >= 2) } }), "Rules saved")}>Save rules</Button>
        </div>
      </Card>

      <Card title="Invite links">
        <p className="text-sm text-muted-foreground">Invite links let people join {c.visibility === "private" ? "this private community" : "directly"}. The link is shown only once — copy it now.</p>
        <Button onClick={async () => { try { const r = await api<{ token: string; url: string }>(`/communities/${c.slug}/invites`, { body: { expiresInHours: 24 * 7, maxUses: 50 } }); setNewInvite(`${window.location.origin}${r.url}`); qc.invalidateQueries({ queryKey: ["invites", c.slug] }); } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not create invite"); } }}><Link2 className="h-4 w-4" />New link (7 days, 50 uses)</Button>
        {newInvite && <div className="flex gap-2"><Input readOnly value={newInvite} aria-label="Invite link" /><Button variant="outline" onClick={() => navigator.clipboard.writeText(newInvite).then(() => toast.success("Copied"))}><Copy className="h-4 w-4" /></Button></div>}
        <ul className="space-y-2">
          {invites.data?.invites.map((inv) => (
            <li key={inv.id} className="flex items-center justify-between gap-2 rounded-xl border p-3 text-sm">
              <span>{inv.use_count}/{inv.max_uses ?? "∞"} uses · {inv.revoked_at ? "revoked" : inv.expires_at ? `expires ${new Date(inv.expires_at).toLocaleDateString()}` : "no expiry"} · created <TimeAgo date={inv.created_at} /></span>
              {!inv.revoked_at && <Button size="sm" variant="ghost" onClick={() => run(() => api(`/communities/${c.slug}/invites/${inv.id}`, { method: "DELETE" }), "Revoked")}>Revoke</Button>}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
