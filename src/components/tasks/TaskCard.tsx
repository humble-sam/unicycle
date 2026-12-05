import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Zap, CalendarClock, GraduationCap } from "lucide-react";
import { AuthorName } from "@/components/identity/Identity";
import { TimeAgo, formatINR } from "@/components/platform/primitives";
import { api } from "@/lib/platform/client";
import { useI18n } from "@/i18n";
import type { Task } from "@/lib/platform/types";
import { cn } from "@/lib/utils";

export interface TaskMeta { categories: { slug: string; name: string }[]; rules: string[]; currency: "INR"; paymentsHandled: false }
export const useTaskMeta = () => useQuery({ queryKey: ["tasks", "meta"], queryFn: () => api<TaskMeta>("/tasks/meta"), staleTime: 10 * 60 * 1000 });

const STATUS_STYLE: Record<Task["status"], string> = {
  open: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200",
  accepted: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200",
  completed: "bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200",
  cancelled: "bg-muted text-muted-foreground",
  expired: "bg-muted text-muted-foreground",
  removed: "bg-destructive/10 text-destructive",
};

export function TaskStatus({ status }: { status: Task["status"] }) {
  const { t } = useI18n();
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold", STATUS_STYLE[status])}>{t(`tasks.status.${status}`)}</span>;
}

export function TaskCard({ task }: { task: Task }) {
  const { t } = useI18n();
  return (
    <Link to={`/freelancing/${task.id}`} className="surface block space-y-2 p-4 transition hover:border-foreground/15 hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <h3 className="line-clamp-2 font-semibold">{task.title}</h3>
        <span className="shrink-0 text-lg font-semibold">{formatINR(task.budget)}</span>
      </div>
      <p className="line-clamp-2 text-sm text-muted-foreground">{task.description}</p>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <TaskStatus status={task.status} />
        {task.isUrgent && <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900 dark:bg-amber-900/40 dark:text-amber-100"><Zap className="h-3 w-3" aria-hidden="true" />{t("tasks.urgent")}</span>}
        {task.category && <span className="pill">{task.category.name}</span>}
        <span className="inline-flex items-center gap-1"><GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />{task.college.name}</span>
        {task.deadline && <span className="inline-flex items-center gap-1"><CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />{t("tasks.by", { date: new Date(task.deadline).toLocaleDateString(undefined, { day: "numeric", month: "short" }) })}</span>}
      </div>
      <div className="flex items-center gap-2 text-xs text-muted-foreground"><AuthorName author={task.poster} className="text-xs" />· <TimeAgo date={task.createdAt} /></div>
    </Link>
  );
}
