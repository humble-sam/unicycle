import { useState } from "react";
import { toast } from "sonner";
import { Flag } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiError } from "@/lib/platform/client";
import { cn } from "@/lib/utils";

const REASONS = [
  { value: "spam", label: "Spam or ads" },
  { value: "scam", label: "Scam or fraud" },
  { value: "harassment", label: "Harassment or bullying" },
  { value: "hate", label: "Hate speech" },
  { value: "nsfw", label: "Sexual or violent content" },
  { value: "misinformation", label: "Misinformation" },
  { value: "off_topic", label: "Off-topic for this community" },
  { value: "other", label: "Something else" },
];

export type ReportTarget = { type: "post" | "comment" | "message" | "listing" | "task" | "freelancer"; id: string | number; label?: string };

export function ReportDialog({ target, open, onOpenChange }: { target: ReportTarget | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!target || !reason) return;
    setBusy(true);
    try {
      await api("/reports/community", { body: { targetType: target.type, targetId: String(target.id), reason, details: details || null } });
      toast.success("Thanks — moderators will review this.");
      onOpenChange(false);
      setReason(""); setDetails("");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not send report");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Flag className="h-4 w-4" /> Report {target?.label || target?.type}</DialogTitle>
          <DialogDescription>Reports are private. Moderators see what you reported and why — not shared with the person you report.</DialogDescription>
        </DialogHeader>
        <div role="radiogroup" aria-label="Reason" className="grid gap-2 sm:grid-cols-2">
          {REASONS.map((r) => (
            <button key={r.value} type="button" role="radio" aria-checked={reason === r.value} onClick={() => setReason(r.value)}
              className={cn("rounded-2xl border px-4 py-3 text-left text-sm transition", reason === r.value ? "border-foreground bg-muted font-medium" : "hover:bg-muted/60")}>
              {r.label}
            </button>
          ))}
        </div>
        <Textarea value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} placeholder="Anything else moderators should know? (optional)" />
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={!reason || busy}>{busy ? "Sending…" : "Send report"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
