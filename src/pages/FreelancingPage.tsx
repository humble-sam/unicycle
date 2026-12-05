import { useEffect } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Plus, Briefcase, Info } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, ErrorState, Skeleton } from "@/components/platform/primitives";
import { TaskCard, useTaskMeta } from "@/components/tasks/TaskCard";
import { FreelancerList } from "@/components/freelancers/FreelancerList";
import { FreelancerProfileForm } from "@/components/freelancers/FreelancerProfileForm";
import { api } from "@/lib/platform/client";
import { useSession } from "@/lib/platform/hooks";
import { useI18n } from "@/i18n";
import type { Task } from "@/lib/platform/types";
import { cn } from "@/lib/utils";

interface Page { tasks: Task[]; hasMore: boolean; nextOffset: number | null }

type View = "find" | "freelancers" | "mine" | "profile";
const VIEWS: View[] = ["find", "freelancers", "mine", "profile"];
const TAB_LABEL: Record<View, string> = { find: "freelancers.tabFind", freelancers: "freelancers.tabFreelancers", mine: "freelancers.tabMine", profile: "freelancers.tabProfile" };

/**
 * Freelancing: Find work (open tasks in my city), Freelancers (profiles), My tasks (posted + accepted) and
 * My profile (my freelancer profile). The tab lives in ?view= (also accepts ?tab=).
 */
export default function FreelancingPage() {
  const { isSignedIn } = useSession();
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  useEffect(() => { document.title = "Freelancing · Unicycle"; }, []);
  const meta = useTaskMeta();
  const requested = (params.get("view") || params.get("tab") || "find") as View;
  const view: View = VIEWS.includes(requested) ? requested : "find";
  const isTaskView = view === "find" || view === "mine";
  const filters = {
    view,
    category: params.get("category") || undefined,
    minBudget: params.get("minBudget") || undefined,
    maxBudget: params.get("maxBudget") || undefined,
    urgent: params.get("urgent") === "1" ? "1" : undefined,
    myCollege: params.get("myCollege") === "1" ? "1" : undefined,
    status: view === "mine" ? params.get("status") || undefined : undefined,
    sort: params.get("sort") === "trending" ? "trending" : "new",
  };
  const set = (k: string, v?: string) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }); };

  const q = useInfiniteQuery({
    queryKey: ["tasks", filters],
    queryFn: ({ pageParam }) => api<Page>("/tasks", { query: { ...filters, offset: pageParam, limit: 20 } }),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset ?? undefined,
    enabled: isSignedIn && isTaskView,
  });
  if (!isSignedIn) return <Navigate to="/auth?next=/freelancing" replace />;
  const list = q.data?.pages.flatMap((p) => p.tasks) || [];

  return (
    <AppShell>
      <div className="mx-auto max-w-3xl space-y-4 pb-20">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="display text-3xl sm:text-4xl">{t("tasks.title")}</h1>
            <p className="text-sm text-muted-foreground">{t("tasks.cityNote")}</p>
          </div>
          <Button asChild className="hidden min-h-11 lg:inline-flex"><Link to="/freelancing/new"><Plus className="h-4 w-4" />{t("tasks.post")}</Link></Button>
        </div>
        <p className="flex gap-2 rounded-2xl border bg-muted/40 p-3 text-xs text-muted-foreground"><Info className="h-4 w-4 shrink-0" aria-hidden="true" />{t("tasks.noPayments")}</p>

        <div role="tablist" className="-mx-1 flex max-w-full gap-1 overflow-x-auto rounded-full border bg-card p-1 sm:mx-0 sm:grid sm:grid-cols-4">
          {VIEWS.map((v) => (
            <button key={v} role="tab" aria-selected={view === v} onClick={() => setParams(v === "find" ? {} : { view: v })}
              className={cn("min-h-10 shrink-0 whitespace-nowrap rounded-full px-4 text-sm font-medium sm:px-2", view === v ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>{t(TAB_LABEL[v])}</button>
          ))}
        </div>

        {view === "freelancers" && <FreelancerList onCreate={() => setParams({ view: "profile" })} />}
        {view === "profile" && <FreelancerProfileForm />}
        {isTaskView && (<>

        <div className="flex gap-2 overflow-x-auto pb-1" aria-label="Filters">
          <select aria-label={t("tasks.form.category")} value={filters.category || ""} onChange={(e) => set("category", e.target.value)} className="h-10 shrink-0 rounded-full border bg-card px-3 text-sm">
            <option value="">{t("tasks.allCategories")}</option>
            {meta.data?.categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
          </select>
          {view === "find" ? (
            <>
              <button type="button" aria-pressed={Boolean(filters.myCollege)} onClick={() => set("myCollege", filters.myCollege ? "" : "1")} className={cn("h-10 shrink-0 rounded-full border px-4 text-sm", filters.myCollege && "border-foreground bg-foreground text-background")}>{t("tasks.myCollege")}</button>
              <button type="button" aria-pressed={Boolean(filters.urgent)} onClick={() => set("urgent", filters.urgent ? "" : "1")} className={cn("h-10 shrink-0 rounded-full border px-4 text-sm", filters.urgent && "border-foreground bg-foreground text-background")}>{t("tasks.urgent")}</button>
            </>
          ) : (
            <select aria-label="Status" value={filters.status || ""} onChange={(e) => set("status", e.target.value)} className="h-10 shrink-0 rounded-full border bg-card px-3 text-sm">
              <option value="">All statuses</option>
              {["open", "accepted", "completed", "cancelled", "expired"].map((s) => <option key={s} value={s}>{t(`tasks.status.${s}`)}</option>)}
            </select>
          )}
          <Input aria-label={t("tasks.minBudget")} placeholder={t("tasks.minBudget")} inputMode="numeric" defaultValue={filters.minBudget} onBlur={(e) => set("minBudget", e.target.value.replace(/\D/g, ""))} className="h-10 w-24 shrink-0 rounded-full" />
          <Input aria-label={t("tasks.maxBudget")} placeholder={t("tasks.maxBudget")} inputMode="numeric" defaultValue={filters.maxBudget} onBlur={(e) => set("maxBudget", e.target.value.replace(/\D/g, ""))} className="h-10 w-24 shrink-0 rounded-full" />
          <select aria-label="Sort" value={filters.sort} onChange={(e) => set("sort", e.target.value === "trending" ? "trending" : "")} className="h-10 shrink-0 rounded-full border bg-card px-3 text-sm">
            <option value="new">{t("tasks.sortNew")}</option>
            <option value="trending">{t("tasks.sortTrending")}</option>
          </select>
        </div>

        {q.isLoading && <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-32 rounded-2xl" />)}</div>}
        {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
        {q.data && list.length === 0 && (
          <EmptyState icon={Briefcase} title={view === "mine" ? t("tasks.emptyMine") : t("tasks.empty")} body={view === "find" ? t("tasks.emptyBody") : undefined}
            action={<Button asChild><Link to="/freelancing/new">{t("tasks.post")}</Link></Button>} />
        )}
        <div className="space-y-3">{list.map((task) => <TaskCard key={task.id} task={task} />)}</div>
        {q.hasNextPage && <Button variant="outline" className="min-h-11 w-full" disabled={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>{t("tasks.loadMore")}</Button>}
        </>)}
      </div>
      {view !== "profile" && <Link to="/freelancing/new" aria-label={t("tasks.post")}
        className="fixed bottom-[calc(4.5rem+var(--safe-bottom,env(safe-area-inset-bottom,0px)))] right-4 z-40 flex h-14 items-center gap-2 rounded-full bg-primary px-5 font-semibold text-primary-foreground shadow-lg lg:hidden">
        <Plus className="h-5 w-5" />{t("tasks.post")}
      </Link>}
    </AppShell>
  );
}
