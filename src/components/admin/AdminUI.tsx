/**
 * Shared building blocks for admin pages. Mobile-first: lists are stacked rows (cards) that widen into a grid on
 * larger screens — no wide tables, so there is never page-level horizontal scroll at 360–412px. Interactive
 * controls are at least 44px tall.
 */
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Eye, Inbox, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AdminApiError, currentAdmin, hasRole, platformApi, type AdminRole } from "@/lib/adminApi";
import { cn } from "@/lib/utils";

export const useAdmin = () => currentAdmin();
export const useCan = (min: AdminRole) => hasRole(currentAdmin(), min);

export function PageHead({ title, sub, action }: { title: string; sub?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold sm:text-2xl">{title}</h1>
        {sub && <p className="mt-1 text-sm text-muted-foreground">{sub}</p>}
      </div>
      {action && <div className="flex flex-wrap gap-2">{action}</div>}
    </div>
  );
}

export function Toolbar({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center", className)}>{children}</div>;
}

export function NativeSelect({ value, onChange, label, children, className }: { value: string; onChange: (v: string) => void; label: string; children: ReactNode; className?: string }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}
      className={cn("h-11 w-full min-w-0 rounded-xl border bg-card px-3 text-sm sm:w-auto", className)}>
      {children}
    </select>
  );
}

/** Segmented filter (wraps on small screens). */
export function Segments<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: readonly (readonly [T, string])[] }) {
  return (
    <div className="flex flex-wrap gap-2" role="tablist">
      {options.map(([k, label]) => (
        <Button key={k} role="tab" aria-selected={value === k} variant={value === k ? "default" : "outline"} className="h-11 px-4" onClick={() => onChange(k)}>{label}</Button>
      ))}
    </div>
  );
}

const TONES = {
  neutral: "bg-muted text-foreground",
  good: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  warn: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  bad: "bg-destructive/10 text-destructive",
  info: "bg-sky-500/15 text-sky-800 dark:text-sky-300",
} as const;
export type Tone = keyof typeof TONES;

export function Pill({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium", TONES[tone])}>{children}</span>;
}

export function Stat({ label, value, to, tone }: { label: string; value: ReactNode; to?: string; tone?: Tone }) {
  const body = (
    <div className={cn("h-full rounded-2xl border bg-card p-4", to && "transition-colors hover:bg-muted/60")}>
      <div className={cn("text-2xl font-semibold tabular-nums", tone === "bad" && "text-destructive", tone === "warn" && "text-amber-700 dark:text-amber-300")}>{value}</div>
      <div className="mt-1 text-xs text-muted-foreground">{label}</div>
    </div>
  );
  return to ? <Link to={to} className="block min-h-[44px]">{body}</Link> : body;
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
      <Inbox className="h-6 w-6" />
      {children}
    </div>
  );
}

/** Loading / error / empty wrapper for a TanStack query. */
export function QueryState<T>({ query, isEmpty, empty, children }: { query: UseQueryResult<T>; isEmpty?: (d: T) => boolean; empty?: ReactNode; children: (d: T) => ReactNode }) {
  if (query.isLoading) {
    return (
      <div className="space-y-2" aria-busy="true">
        {[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-muted" />)}
      </div>
    );
  }
  if (query.isError) {
    const msg = query.error instanceof Error ? query.error.message : "Something went wrong";
    return (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm sm:flex-row sm:items-center">
        <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
        <span className="flex-1">{msg}</span>
        <Button variant="outline" className="h-11" onClick={() => query.refetch()}><RefreshCw className="h-4 w-4" />Retry</Button>
      </div>
    );
  }
  const data = query.data as T;
  if (data === undefined) return null;
  if (isEmpty && isEmpty(data)) return <EmptyState>{empty || "Nothing here yet."}</EmptyState>;
  return <>{children(data)}</>;
}

/** Stacked list container; each Row is a card on mobile and a row on desktop. */
export function List({ children }: { children: ReactNode }) {
  return <ul className="divide-y overflow-hidden rounded-2xl border bg-card">{children}</ul>;
}

export function Row({ children, actions, muted }: { children: ReactNode; actions?: ReactNode; muted?: boolean }) {
  return (
    <li className={cn("flex flex-col gap-3 p-4 md:flex-row md:items-center", muted && "opacity-60")}>
      <div className="min-w-0 flex-1 break-words">{children}</div>
      {actions && <div className="flex flex-wrap gap-2 md:justify-end">{actions}</div>}
    </li>
  );
}

export function Meta({ children }: { children: ReactNode }) {
  return <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">{children}</div>;
}

export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-between gap-2 text-sm">
      <Button variant="outline" className="h-11" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
      <span className="text-muted-foreground">Page {page} of {pages}</span>
      <Button variant="outline" className="h-11" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</Button>
    </div>
  );
}

/** Runs a mutation with a toast and invalidates admin queries whose key starts with one of `prefixes`. */
export function useRun(prefixes: string[]) {
  const qc = useQueryClient();
  return async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast.success(ok);
      prefixes.forEach((p) => qc.invalidateQueries({ queryKey: [p] }));
      return true;
    } catch (e) {
      toast.error(e instanceof AdminApiError || e instanceof Error ? e.message : "Action failed");
      return false;
    }
  };
}

/** Confirmation dialog that requires a typed reason (min length). */
export function ReasonDialog({ open, onOpenChange, title, description, minLength = 3, confirmLabel = "Confirm", destructive, onConfirm, children }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: ReactNode; minLength?: number; confirmLabel?: string;
  destructive?: boolean; onConfirm: (reason: string) => Promise<unknown> | void; children?: ReactNode;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const ok = reason.trim().length >= minLength;
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) setReason(""); onOpenChange(o); }}>
      <DialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children}
        <label className="block text-sm font-medium">
          {minLength > 0 ? <>Reason <span className="font-normal text-muted-foreground">(at least {minLength} characters)</span></> : <>Note <span className="font-normal text-muted-foreground">(optional)</span></>}
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className="mt-1" rows={3} />
        </label>
        <DialogFooter className="gap-2">
          <Button variant="ghost" className="h-11" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant={destructive ? "destructive" : "default"} className="h-11" disabled={!ok || busy}
            onClick={async () => { setBusy(true); try { await onConfirm(reason.trim()); setReason(""); } finally { setBusy(false); } }}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}{confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export interface PublicAuthor { handle?: string | null; name: string; isAnonymous: boolean }

/** Shows an author exactly as the public sees them (alias or display name — never both). */
export function AuthorChip({ author }: { author: PublicAuthor | null | undefined }) {
  if (!author) return <span>—</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span className="font-medium text-foreground">{author.name}</span>
      <Pill tone={author.isAnonymous ? "info" : "neutral"}>{author.isAnonymous ? "anonymous alias" : "real name"}</Pill>
    </span>
  );
}

interface Revealed { userId: string | null; name: string; username: string | null; college: string | null; city: string | null; joinedAt: string | null; isSuspended: boolean; isDeleted: boolean }

/**
 * Audited "Reveal author": admins and super admins only. Requires a reason (>= 10 chars), which the server writes to
 * the moderation log before returning the identity.
 */
export function RevealButton({ targetType, targetId, who, label = "Reveal author" }: { targetType: "post" | "comment" | "message" | "task" | "freelancer"; targetId: string; who?: "poster" | "acceptor"; label?: string }) {
  const can = useCan("admin");
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<Revealed | null>(null);
  if (!can) return null;
  return (
    <>
      <Button variant="outline" className="h-11" onClick={() => { setResult(null); setOpen(true); }}><Eye className="h-4 w-4" />{label}</Button>
      {result ? (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-md">
            <DialogHeader><DialogTitle>Author revealed</DialogTitle><DialogDescription>This lookup was written to the moderation log with your reason.</DialogDescription></DialogHeader>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Name</dt><dd className="font-medium">{result.name}</dd>
              <dt className="text-muted-foreground">College</dt><dd>{result.college || "—"}{result.city ? `, ${result.city}` : ""}</dd>
              <dt className="text-muted-foreground">Joined</dt><dd>{result.joinedAt ? new Date(result.joinedAt).toLocaleDateString() : "—"}</dd>
              <dt className="text-muted-foreground">Status</dt><dd>{result.isDeleted ? "Deleted" : result.isSuspended ? "Suspended" : "Active"}</dd>
            </dl>
            <DialogFooter className="gap-2">
              {result.userId && <Button asChild variant="outline" className="h-11"><Link to={`/admin/users/${result.userId}`}>Open account</Link></Button>}
              <Button className="h-11" onClick={() => setOpen(false)}>Close</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : (
        <ReasonDialog open={open} onOpenChange={setOpen} minLength={10} confirmLabel="Reveal and log" title="Reveal the real author?"
          description="Use this only when moderation requires it. Your name, the content and your reason are logged permanently and visible to super admins."
          onConfirm={async (reason) => {
            try {
              const r = await platformApi<{ revealed: Revealed | null }>("/reveal", { body: { targetType, targetId, who, reason } });
              if (r.revealed) setResult(r.revealed); else { toast.error("Author not found"); setOpen(false); }
            } catch (e) {
              toast.error(e instanceof Error ? e.message : "Could not reveal");
            }
          }} />
      )}
    </>
  );
}

export const fmtDate = (d: string | null | undefined) => (d ? new Date(d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—");
export const fmtDay = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString(undefined, { dateStyle: "medium" }) : "—");
export const inr = (n: number) => `₹${Number(n || 0).toLocaleString("en-IN")}`;
