import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { NAV_ITEMS, TAB_ITEMS, isActive } from "./nav";
import { useLoginSheet } from "@/components/auth/LoginSheet";
import { useI18n } from "@/i18n";
import { api } from "@/lib/platform/client";
import { useRealtime, useSession } from "@/lib/platform/hooks";
import { cn } from "@/lib/utils";

/** Unread count for the Messages tab: DMs + message requests + unmuted community group chats (round 3). */
export function useDmUnread() {
  const { user } = useSession();
  const q = useQuery({
    queryKey: ["inbox", "unread"],
    queryFn: () => api<{ dms: number; groups: number; requests: number; total: number }>("/inbox/unread"),
    enabled: Boolean(user),
    refetchInterval: 60000,
  });
  useRealtime([user ? `user:${user.id}` : null], (evt) => { if (evt.event === "dm") q.refetch(); });
  return q.data?.total || 0;
}

/**
 * Bottom tab bar on small screens — Home, Freelancing, Marketplace, Messages, Profile — for signed-in users and
 * guests alike. For guests, gated tabs open the login sheet instead of navigating. ≥ 44px targets, safe-area aware.
 */
export function MobileTabBar() {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const { isSignedIn } = useSession();
  const { openSheet } = useLoginSheet();
  const unread = useDmUnread();
  const items = TAB_ITEMS.map((k) => NAV_ITEMS.find((i) => i.key === k)!).filter(Boolean);
  // Reserve space at the bottom of the page so content is never hidden behind the bar.
  useEffect(() => {
    document.body.classList.add("has-tabbar");
    return () => document.body.classList.remove("has-tabbar");
  }, []);
  return (
    <nav aria-label="Primary" className="surface-glass fixed inset-x-0 bottom-0 z-50 border-t border-border/60 pb-[var(--safe-bottom,env(safe-area-inset-bottom,0px))] lg:hidden">
      <ul className="mx-auto grid max-w-lg grid-cols-5">
        {items.map((item) => {
          const active = isActive(item, pathname);
          const badge = item.key === "nav.messages" && unread > 0 ? unread : null;
          const content = (
            <>
              <span className="relative">
                <item.icon className={cn("h-6 w-6", active && "stroke-[2.4]")} aria-hidden="true" />
                {badge && <span className="absolute -right-2.5 -top-1.5 min-w-[18px] rounded-full bg-destructive px-1 text-center text-[10px] font-bold leading-[18px] text-destructive-foreground">{badge > 99 ? "99+" : badge}</span>}
              </span>
              <span className="max-w-full truncate leading-tight">{t(item.key)}</span>
            </>
          );
          const cls = cn("flex min-h-[56px] w-full flex-col items-center justify-center gap-1 px-0.5 py-1 text-[10.5px] sm:text-[11px] font-medium", active ? "text-foreground" : "text-muted-foreground");
          return (
            <li key={item.key}>
              {!isSignedIn && item.guestGated ? (
                <button type="button" className={cls} onClick={() => openSheet()} aria-label={`${t(item.key)} — ${t("auth.sheetTitle")}`}>{content}</button>
              ) : (
                <Link to={!isSignedIn && item.key === "nav.home" ? "/" : item.to} aria-current={active ? "page" : undefined} className={cls} aria-label={badge ? `${t(item.key)} (${badge})` : undefined}>{content}</Link>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
