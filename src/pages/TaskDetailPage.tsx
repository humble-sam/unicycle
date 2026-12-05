import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, CalendarClock, GraduationCap, Zap, Flag, Info, Briefcase, EyeOff, UserRound } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AuthorName, AliasAvatar } from "@/components/identity/Identity";
import { StartChatButton, useMySettings } from "@/components/dm/StartChatButton";
import { ReportDialog } from "@/components/platform/ReportDialog";
import { EmptyState, ErrorState, RichText, Skeleton, TimeAgo, formatINR } from "@/components/platform/primitives";
import { TaskStatus } from "@/components/tasks/TaskCard";
import { api, ApiError } from "@/lib/platform/client";
import { useI18n } from "@/i18n";
import type { IdentityMode, Task } from "@/lib/platform/types";
import { cn } from "@/lib/utils";

export default function TaskDetailPage() {
  const { taskId = "" } = useParams();
  const { t } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const settings = useMySettings();
  const q = useQuery({ queryKey: ["task", taskId], queryFn: () => api<{ task: Task }>(`/tasks/${taskId}`), retry: false });
  const [accepting, setAccepting] = useState(false);
  const [mode, setMode] = useState<IdentityMode | null>(null);
  const [reporting, setReporting] = useState(false);
  const [busy, setBusy] = useState(false);

  if (q.error instanceof ApiError && q.error.status === 404) {
    return <AppShell><EmptyState icon={Briefcase} title={t("tasks.notFound")} action={<Button asChild><Link to="/freelancing">{t("tasks.title")}</Link></Button>} /></AppShell>;
  }
  const task = q.data?.task;
  const act = async (action: string, body?: unknown, confirm = true) => {
    if (confirm && !window.confirm(t("tasks.confirm"))) return;
    setBusy(true);
    try {
      const r = await api<{ task: Task }>(`/tasks/${taskId}/${action}`, { body: body ?? {} });
      qc.setQueryData(["task", taskId], r);
      qc.invalidateQueries({ queryKey: ["tasks"] });
      if (action === "accept") toast.success(t("tasks.accepted"));
    } catch (e) {
      if (e instanceof ApiError && e.code === "task_taken") { toast.error(t("tasks.taken")); q.refetch(); }
      else toast.error(e instanceof ApiError ? e.message : t("common.errorTitle"));
    } finally { setBusy(false); setAccepting(false); }
  };
  const acceptMode: IdentityMode = mode || settings.data?.settings.defaultIdentityMode || "anonymous";

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl space-y-4 pb-10">
        <Button variant="ghost" size="sm" className="min-h-10" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/freelancing"))}><ArrowLeft className="h-4 w-4" />{t("common.back")}</Button>
        {q.isLoading && <Skeleton className="h-64 rounded-3xl" />}
        {q.isError && !(q.error instanceof ApiError && q.error.status === 404) && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
        {task && (
          <>
            <article className="surface space-y-4 p-5 sm:p-6">
              <div className="flex flex-wrap items-center gap-2">
                <TaskStatus status={task.status} />
                {task.isUrgent && <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-900/40 dark:text-amber-100"><Zap className="h-3 w-3" />{t("tasks.urgent")}</span>}
                {task.category && <span className="pill text-xs">{task.category.name}</span>}
              </div>
              <h1 className="text-2xl font-semibold leading-tight">{task.title}</h1>
              <div className="text-3xl font-semibold">{formatINR(task.budget)} <span className="text-sm font-normal text-muted-foreground">{t("tasks.budget")}</span></div>
              <dl className="grid gap-2 text-sm sm:grid-cols-2">
                <div className="flex items-center gap-2"><GraduationCap className="h-4 w-4 text-muted-foreground" />{task.college.name}</div>
                {task.deadline && <div className="flex items-center gap-2"><CalendarClock className="h-4 w-4 text-muted-foreground" />{t("tasks.by", { date: new Date(task.deadline).toLocaleDateString() })}</div>}
              </dl>
              <RichText text={task.description} className="text-[15px]" />
              <div className="space-y-2 border-t pt-3 text-sm">
                <div className="flex items-center gap-2"><span className="text-muted-foreground">{t("tasks.posted")}</span><AliasAvatar author={task.poster} size={22} /><AuthorName author={task.poster} /><span className="text-muted-foreground">· <TimeAgo date={task.createdAt} /></span></div>
                {task.acceptor && <div className="flex items-center gap-2"><span className="text-muted-foreground">{t("tasks.acceptedBy")}</span><AliasAvatar author={task.acceptor} size={22} /><AuthorName author={task.acceptor} /></div>}
                {task.removedReason && <p className="text-destructive">Removed: {task.removedReason}</p>}
              </div>
            </article>

            <div className="flex flex-wrap gap-2">
              {task.viewer.canAccept && <Button size="lg" className="min-h-12 flex-1" disabled={busy} onClick={() => setAccepting(true)}>{t("tasks.accept")}</Button>}
              {task.viewer.canMessage && task.status !== "removed" && (
                <StartChatButton size="lg" className="min-h-12 flex-1" context={{ type: "task", id: task.id }}
                  label={task.viewer.isPoster ? t("tasks.messageAcceptor") : task.viewer.isAcceptor ? t("tasks.messagePoster") : t("tasks.ask")} />
              )}
              {task.viewer.isAcceptor && task.status === "accepted" && <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => act("withdraw")}>{t("tasks.withdraw")}</Button>}
              {task.viewer.isPoster && task.status === "accepted" && (
                <>
                  <Button className="min-h-11" disabled={busy} onClick={() => act("complete")}>{t("tasks.complete")}</Button>
                  <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => act("release")}>{t("tasks.release")}</Button>
                </>
              )}
              {task.viewer.isPoster && (task.status === "open" || task.status === "accepted") && <Button variant="ghost" className="min-h-11 text-destructive" disabled={busy} onClick={() => act("cancel")}>{t("tasks.cancel")}</Button>}
              {!task.viewer.isPoster && <Button variant="ghost" className="min-h-11" onClick={() => setReporting(true)}><Flag className="h-4 w-4" />{t("tasks.report")}</Button>}
            </div>
            <p className="flex gap-2 rounded-2xl border bg-muted/40 p-3 text-xs text-muted-foreground"><Info className="h-4 w-4 shrink-0" aria-hidden="true" />{t("tasks.noPayments")}</p>

            <Dialog open={accepting} onOpenChange={setAccepting}>
              <DialogContent>
                <DialogHeader><DialogTitle>{t("tasks.acceptTitle")}</DialogTitle><DialogDescription>{t("tasks.acceptBody")}</DialogDescription></DialogHeader>
                <div role="radiogroup" className="grid grid-cols-2 gap-2">
                  {(["anonymous", "real"] as const).map((m) => (
                    <button key={m} type="button" role="radio" aria-checked={acceptMode === m} onClick={() => setMode(m)}
                      className={cn("flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 text-sm font-medium", acceptMode === m ? "border-primary bg-primary/5" : "border-border", m === "anonymous" && "border-dashed")}>
                      {m === "anonymous" ? <EyeOff className="h-4 w-4" /> : <UserRound className="h-4 w-4" />}
                      {m === "anonymous" ? t("identity.anonymous") : settings.data?.settings.fullName || t("identity.realName")}
                    </button>
                  ))}
                </div>
                <DialogFooter>
                  <Button variant="ghost" onClick={() => setAccepting(false)}>{t("common.cancel")}</Button>
                  <Button disabled={busy} onClick={() => act("accept", { mode: acceptMode }, false)}>{t("tasks.accept")}</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            <ReportDialog target={{ type: "task", id: task.id, label: "task" }} open={reporting} onOpenChange={setReporting} />
          </>
        )}
      </div>
    </AppShell>
  );
}
