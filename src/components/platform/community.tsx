import { useEffect, useState } from "react";
import { Link, NavLink, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Users, Settings2, MessageCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { CommunityIcon, accentOf, compact } from "./primitives";
import { useLoginSheet } from "@/components/auth/LoginSheet";
import { api, ApiError } from "@/lib/platform/client";
import { useSession } from "@/lib/platform/hooks";
import { useI18n } from "@/i18n";
import type { Community, CommunityDetail, Membership } from "@/lib/platform/types";
import { cn } from "@/lib/utils";

/**
 * What a community is about (round 3: anyone can join any community, so this is a topic label, not an eligibility
 * claim): "Global", the city name, or the college name.
 */
export const scopeLabel = (c?: { scopeType?: string; cityName?: string | null; collegeName?: string | null }) =>
  !c || c.scopeType === "global" || !c.scopeType ? "Global" : c.scopeType === "city" ? (c.cityName || "City") : (c.collegeName || "College");

type MembershipResult = { membership: Membership; memberCount: number };

/**
 * Join / leave with optimistic updates (rolled back on error), cache invalidation, toasts, and resume-after-login:
 * guests get the login sheet with intent=join:<slug>, and the join runs automatically when they come back.
 */
export function useMembership(community: Pick<Community, "slug" | "name" | "membership" | "memberCount">) {
  const qc = useQueryClient();
  const { t } = useI18n();
  const { requireAuth } = useLoginSheet();
  const [optimistic, setOptimistic] = useState<{ status: Membership["status"]; count: number } | null>(null);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["community", community.slug] });
    qc.invalidateQueries({ queryKey: ["communities"] });
    qc.invalidateQueries({ queryKey: ["me", "communities"] });
    qc.invalidateQueries({ queryKey: ["feed"] });
  };
  const mutate = useMutation({
    mutationFn: (action: "join" | "leave") => api<MembershipResult>(`/communities/${community.slug}/${action}`, { method: "POST" }),
    onMutate: (action) => {
      setOptimistic({ status: action === "join" ? "member" : "none", count: community.memberCount + (action === "join" ? 1 : -1) });
    },
    onSuccess: (r, action) => {
      setOptimistic({ status: r.membership.status, count: r.memberCount });
      toast.success(t(action === "join" ? "home.joinedToast" : "home.leftToast", { name: community.name }));
      refresh();
    },
    onError: (e) => {
      setOptimistic(null);
      toast.error(e instanceof ApiError ? e.message : t("common.errorTitle"));
    },
  });
  // Server state wins once it catches up.
  useEffect(() => { setOptimistic(null); }, [community.membership?.status, community.memberCount]);

  const status = optimistic?.status ?? community.membership?.status ?? "none";
  return {
    status,
    memberCount: optimistic?.count ?? community.memberCount,
    busy: mutate.isPending,
    join: () => { if (requireAuth(`join:${community.slug}`)) mutate.mutate("join"); },
    leave: () => mutate.mutate("leave"),
  };
}

/** Runs a pending "join" after the guest signed in (intent=join:<slug> in the URL). */
export function useResumeJoin(community: Community | undefined, join: () => void) {
  const [params, setParams] = useSearchParams();
  const { isSignedIn } = useSession();
  useEffect(() => {
    const intent = params.get("intent");
    if (!community || !isSignedIn || intent !== `join:${community.slug}`) return;
    const p = new URLSearchParams(params);
    p.delete("intent");
    setParams(p, { replace: true });
    if (community.membership?.status !== "member") join();
  }, [community, isSignedIn, params, setParams, join]);
}

export function JoinButton({ community, size = "default", className }: { community: Community; size?: "sm" | "default"; className?: string }) {
  const { t } = useI18n();
  const m = useMembership(community);
  const [confirm, setConfirm] = useState(false);
  useResumeJoin(community, m.join);

  if (m.status === "banned") return <Button size={size} variant="outline" disabled className={className}>Banned</Button>;
  if (m.status === "pending") return <Button size={size} variant="outline" disabled className={className}>Pending</Button>;
  if (m.status === "member") {
    return (
      <>
        <Button
          size={size}
          variant="secondary"
          className={cn("min-h-11 sm:min-h-9", className)}
          disabled={m.busy || !community.canLeave}
          aria-label={community.canLeave ? `${t("home.joinedCheck")} — ${t("home.leave")} ${community.name}` : t("home.cannotLeave")}
          title={community.canLeave ? undefined : t("home.cannotLeave")}
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); if (community.canLeave) setConfirm(true); }}
        >
          {m.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" aria-hidden="true" />}{t("home.joinedCheck")}
        </Button>
        <AlertDialog open={confirm} onOpenChange={setConfirm}>
          <AlertDialogContent onClick={(e) => e.stopPropagation()}>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("home.leave")} {community.name}?</AlertDialogTitle>
              <AlertDialogDescription>You can join again any time.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
              <AlertDialogAction onClick={() => m.leave()}>{t("home.leave")}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </>
    );
  }
  return (
    <Button size={size} className={cn("min-h-11 sm:min-h-9", className)} disabled={m.busy} onClick={(e) => { e.preventDefault(); e.stopPropagation(); m.join(); }}>
      {m.busy && <Loader2 className="h-4 w-4 animate-spin" />}{t("home.join")}
    </Button>
  );
}

export function CommunityCard({ community }: { community: Community }) {
  const { t } = useI18n();
  const a = accentOf(community.accent);
  return (
    <div className="surface flex flex-col p-4 sm:p-5">
      <Link to={`/c/${community.slug}`} className="flex items-start gap-3">
        <CommunityIcon icon={community.icon} accent={community.accent} size="md" />
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{community.name}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <span className={cn("font-medium", a.text)}>{scopeLabel(community)}</span>
            <span>· {t("home.members", { count: compact(community.memberCount) })}</span>
          </div>
        </div>
      </Link>
      {(community.tagline || community.description) && <p className="mt-3 line-clamp-2 text-sm text-muted-foreground">{community.tagline || community.description}</p>}
      <div className="mt-4"><JoinButton community={community} size="sm" className="w-full sm:w-auto" /></div>
    </div>
  );
}

export function CommunityHeader({ detail }: { detail: CommunityDetail }) {
  const { t } = useI18n();
  const c = detail.community;
  const a = accentOf(c.accent);
  const m = useMembership(c);
  const tabs = [
    { to: `/c/${c.slug}`, label: "Posts", end: true },
    ...(detail.chat?.channelId ? [{ to: `/c/${c.slug}/chat`, label: t("chat.title") }] : []),
    { to: `/c/${c.slug}/about`, label: "About" },
    ...(c.viewer?.isModerator ? [{ to: `/c/${c.slug}/mod`, label: "Mod tools" }] : []),
  ];
  return (
    <header className="overflow-hidden rounded-3xl border bg-card shadow-sm">
      <div className={cn("h-16 sm:h-24", a.soft)} aria-hidden="true" />
      <div className="px-4 pb-1 sm:px-8">
        <div className="-mt-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex items-end gap-3">
            <CommunityIcon icon={c.icon} accent={c.accent} size="lg" className="border-4 border-card bg-card shadow-md" />
            <div className="min-w-0 pb-1">
              <h1 className="display truncate text-2xl sm:text-4xl">{c.name}</h1>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                <span className="inline-flex items-center gap-1"><Users className="h-4 w-4" aria-hidden="true" />{t("home.members", { count: compact(m.memberCount) })}</span>
                <span className={cn("font-medium", a.text)}>{scopeLabel(c)}</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 pb-1">
            {c.viewer?.isAdmin && <Button asChild variant="outline" size="sm"><Link to={`/c/${c.slug}/settings`}><Settings2 className="h-4 w-4" />Settings</Link></Button>}
            {detail.chat?.channelId && <Button asChild variant="outline" size="sm" className="min-h-11 sm:min-h-9"><Link to={`/c/${c.slug}/chat`}><MessageCircle className="h-4 w-4" />{t("home.openChat")}</Link></Button>}
            <JoinButton community={c} />
          </div>
        </div>
        {c.tagline && <p className="mt-3 max-w-3xl text-pretty text-sm text-muted-foreground sm:text-base">{c.tagline}</p>}
        <nav aria-label={`${c.name} sections`} className="mt-3 flex gap-1 overflow-x-auto">
          {tabs.map((tab) => (
            <NavLink key={tab.to} to={tab.to} end={tab.end} className={({ isActive }) => cn("min-h-11 shrink-0 border-b-2 px-4 py-3 text-sm font-medium transition", isActive ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
              {tab.label}
            </NavLink>
          ))}
        </nav>
      </div>
    </header>
  );
}
