import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/i18n";
import { api, ApiError } from "@/lib/platform/client";
import { currentAdmin, platformApi, AdminApiError } from "@/lib/adminApi";
import type { Post } from "@/lib/platform/types";
import { cn } from "@/lib/utils";

export const REMOVAL_REASONS = ["spam", "abuse", "illegal", "off_topic", "other"] as const;

/**
 * True when this browser also holds a platform admin session (the admin panel lives on the same origin). The menu
 * then offers "Delete" on any post; the server re-checks the admin token and role on every call.
 */
export const hasAdminSession = () => Boolean(localStorage.getItem("admin_access_token") && currentAdmin());

/**
 * Delete a post with a reason (round 3, change 10). as="admin": platform admins, any community
 * (POST /api/admin/platform/content/post/:id). as="moderator": community admins/moderators, their communities only
 * (POST /api/posts/:id/moderate). Both soft-delete, resolve reports, notify the author anonymously and log it.
 */
export function RemovePostDialog({ post, as, open, onOpenChange, onRemoved }: {
  post: Post; as: "admin" | "moderator"; open: boolean; onOpenChange: (o: boolean) => void; onRemoved: (updated?: Post) => void;
}) {
  const { t } = useI18n();
  const [reason, setReason] = useState<(typeof REMOVAL_REASONS)[number]>("spam");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (reason === "other" && !note.trim()) { toast.error(t("removal.note")); return; }
    setBusy(true);
    try {
      if (as === "admin") {
        await platformApi(`/content/post/${post.id}`, { method: "POST", body: { action: "remove", reasonCode: reason, reason: note.trim() || null } });
        onRemoved();
      } else {
        const r = await api<{ post: Post }>(`/posts/${post.id}/moderate`, { body: { action: "remove", reasonCode: reason, reason: note.trim() || undefined } });
        onRemoved(r.post);
      }
      toast.success(t("removal.done"));
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof ApiError || e instanceof AdminApiError ? e.message : t("common.errorTitle"));
    } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" onClick={(e) => e.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>{t("removal.title")}</DialogTitle>
          <DialogDescription>{t("removal.body")}</DialogDescription>
        </DialogHeader>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{t("removal.reason")}</legend>
          <div className="flex flex-wrap gap-2">
            {REMOVAL_REASONS.map((r) => (
              <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(r)}
                className={cn("min-h-10 rounded-full border px-3 text-sm", reason === r && "border-foreground bg-foreground text-background")}>{t(`removal.${r}`)}</button>
            ))}
          </div>
        </fieldset>
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">{t("removal.note")}</span>
          <Textarea rows={2} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>{t("common.cancel")}</Button>
          <Button variant="destructive" onClick={submit} disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{t("removal.confirm")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
