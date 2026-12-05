import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { IdentityToggle } from "@/components/identity/Identity";
import { useMySettings } from "@/components/dm/StartChatButton";
import { formatINR } from "@/components/platform/primitives";
import { api, ApiError } from "@/lib/platform/client";
import { freelancersApi } from "@/lib/platform/freelancers";
import { useI18n } from "@/i18n";
import { useSession } from "@/lib/platform/hooks";
import type { IdentityMode, Task } from "@/lib/platform/types";
import { cn } from "@/lib/utils";

/** "Invite to task": pick one of my open tasks; the freelancer gets a DM with the task attached. */
export function InviteToTaskButton({ profileId }: { profileId: string }) {
  const { t } = useI18n();
  const { user: sessionUser } = useSession();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [mode, setMode] = useState<IdentityMode | null>(null);
  const [busy, setBusy] = useState(false);
  const settings = useMySettings(open);
  const tasks = useQuery({
    queryKey: ["tasks", "mine-open"],
    queryFn: () => api<{ tasks: Task[] }>("/tasks", { query: { view: "mine", status: "open", limit: 50 } }),
    enabled: open,
  });
  const mineOpen = (tasks.data?.tasks || []).filter((x) => x.viewer.isPoster);
  const effectiveMode: IdentityMode = mode || settings.data?.settings.defaultIdentityMode || "anonymous";

  const send = async () => {
    if (!taskId) return;
    setBusy(true);
    try {
      const r = await freelancersApi.invite(profileId, taskId, effectiveMode);
      toast.success(t("freelancers.inviteSent"));
      setOpen(false);
      navigate(`/messages/${r.conversationId}`);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t("common.errorTitle"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button type="button" variant="outline" className="min-h-11" onClick={() => setOpen(true)}><Send className="h-4 w-4" />{t("freelancers.invite")}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("freelancers.inviteTitle")}</DialogTitle>
            <DialogDescription>{t("freelancers.inviteBody")}</DialogDescription>
          </DialogHeader>
          {tasks.isLoading && <Loader2 className="mx-auto h-5 w-5 animate-spin" />}
          {tasks.data && mineOpen.length === 0 && (
            <p className="text-sm text-muted-foreground">{t("freelancers.inviteNone")} <Link to="/freelancing/new" className="font-medium underline">{t("tasks.post")}</Link></p>
          )}
          {mineOpen.length > 0 && (
            <div role="radiogroup" aria-label={t("freelancers.chooseTask")} className="space-y-2">
              {mineOpen.map((task) => (
                <button key={task.id} type="button" role="radio" aria-checked={taskId === task.id} onClick={() => setTaskId(task.id)}
                  className={cn("flex w-full min-w-0 items-center justify-between gap-3 rounded-xl border p-3 text-left text-sm", taskId === task.id && "border-foreground bg-muted")}>
                  <span className="min-w-0 truncate font-medium">{task.title}</span>
                  <span className="shrink-0 font-semibold">{formatINR(task.budget)}</span>
                </button>
              ))}
            </div>
          )}
          {mineOpen.length > 0 && (
            <IdentityToggle mode={effectiveMode} onChange={setMode} verb="chat" alias={sessionUser?.anonAlias} displayName={settings.data?.settings.fullName} />
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>{t("common.cancel")}</Button>
            <Button onClick={send} disabled={busy || !taskId}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{t("common.send")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
