import { useSearchParams } from "react-router-dom";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, ErrorState, Skeleton } from "@/components/platform/primitives";
import { useTaskMeta } from "@/components/tasks/TaskCard";
import { FreelancerCard } from "./FreelancerCard";
import { freelancersApi, type FreelancerFilters } from "@/lib/platform/freelancers";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

/** "Freelancers" tab: browse published profiles in scope with search, filters, sort and pagination. */
export function FreelancerList({ onCreate }: { onCreate: () => void }) {
  const { t } = useI18n();
  const meta = useTaskMeta();
  const [params, setParams] = useSearchParams();
  const filters: FreelancerFilters = {
    q: params.get("q") || undefined,
    skill: params.get("skill") || undefined,
    category: params.get("category") || undefined,
    rateMin: params.get("rateMin") || undefined,
    rateMax: params.get("rateMax") || undefined,
    availability: params.get("availability") || undefined,
    myCollege: params.get("myCollege") === "1" ? "1" : undefined,
    sort: params.get("sort") === "trending" ? "trending" : "new",
  };
  const set = (k: string, v?: string) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }); };

  const q = useInfiniteQuery({
    queryKey: ["freelancers", filters],
    queryFn: ({ pageParam }) => freelancersApi.list(filters, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset ?? undefined,
  });
  const list = q.data?.pages.flatMap((p) => p.profiles) || [];
  const chip = "h-10 shrink-0 rounded-full border bg-card px-3 text-sm";

  return (
    <div className="min-w-0 space-y-3">
      <Input type="search" aria-label={t("freelancers.search")} placeholder={t("freelancers.search")} defaultValue={filters.q}
        onKeyDown={(e) => { if (e.key === "Enter") set("q", (e.target as HTMLInputElement).value.trim()); }}
        onBlur={(e) => set("q", e.target.value.trim())} className="h-11 rounded-full" />
      <div className="flex max-w-full gap-2 overflow-x-auto pb-1" aria-label="Filters">
        <select aria-label={t("tasks.form.category")} value={filters.category || ""} onChange={(e) => set("category", e.target.value)} className={chip}>
          <option value="">{t("tasks.allCategories")}</option>
          {meta.data?.categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
        </select>
        <select aria-label={t("freelancers.form.availability")} value={filters.availability || ""} onChange={(e) => set("availability", e.target.value)} className={chip}>
          <option value="">{t("freelancers.allAvailability")}</option>
          <option value="available">{t("freelancers.available")}</option>
          <option value="busy">{t("freelancers.busy")}</option>
        </select>
        <button type="button" aria-pressed={Boolean(filters.myCollege)} onClick={() => set("myCollege", filters.myCollege ? "" : "1")}
          className={cn("h-10 shrink-0 rounded-full border px-4 text-sm", filters.myCollege && "border-foreground bg-foreground text-background")}>{t("tasks.myCollege")}</button>
        {filters.skill && (
          <button type="button" onClick={() => set("skill", "")} className="h-10 shrink-0 rounded-full border border-foreground bg-foreground px-4 text-sm text-background">{filters.skill} ✕</button>
        )}
        <Input aria-label={t("freelancers.minRate")} placeholder={t("freelancers.minRate")} inputMode="numeric" defaultValue={filters.rateMin} onBlur={(e) => set("rateMin", e.target.value.replace(/\D/g, ""))} className="h-10 w-24 shrink-0 rounded-full" />
        <Input aria-label={t("freelancers.maxRate")} placeholder={t("freelancers.maxRate")} inputMode="numeric" defaultValue={filters.rateMax} onBlur={(e) => set("rateMax", e.target.value.replace(/\D/g, ""))} className="h-10 w-24 shrink-0 rounded-full" />
        <select aria-label="Sort" value={filters.sort} onChange={(e) => set("sort", e.target.value === "trending" ? "trending" : "")} className={chip}>
          <option value="new">{t("tasks.sortNew")}</option>
          <option value="trending">{t("tasks.sortTrending")}</option>
        </select>
      </div>

      {q.isLoading && <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}</div>}
      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.data && list.length === 0 && (
        <EmptyState icon={Users} title={t("freelancers.empty")} body={t("freelancers.emptyBody")} action={<Button onClick={onCreate}>{t("freelancers.create")}</Button>} />
      )}
      <div className="space-y-3">{list.map((p) => <FreelancerCard key={p.id} profile={p} />)}</div>
      {q.hasNextPage && <Button variant="outline" className="min-h-11 w-full" disabled={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>{t("tasks.loadMore")}</Button>}
    </div>
  );
}
