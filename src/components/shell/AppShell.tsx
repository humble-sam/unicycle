import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { PanelLeftClose, PanelLeftOpen, Plus } from "lucide-react";
import Header from "@/components/Header";
import { Logo } from "./Brand";
import { NAV_ITEMS, isActive } from "./nav";
import { useUnreadCount } from "./Controls";
import { useDmUnread } from "./MobileTabBar";
import { useI18n } from "@/i18n";
import { useSession } from "@/lib/platform/hooks";
import { api } from "@/lib/platform/client";
import { CommunityIcon } from "@/components/platform/primitives";
import { cn } from "@/lib/utils";

export interface MyCommunity { id: string; slug: string; name: string; icon: string; accent: string; memberCount: number; scopeType: string; role: string; chatId: string | null }

/** Communities I have joined (+ their chat id) — sidebar, home "Joined" row. */
export function useMyCommunities() {
  const { user } = useSession();
  return useQuery({ queryKey: ["me", "communities"], queryFn: () => api<{ communities: MyCommunity[] }>("/me/communities"), enabled: Boolean(user), staleTime: 60000 });
}

function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const { user } = useSession();
  const unread = useUnreadCount();
  const dmUnread = useDmUnread();
  const mine = useMyCommunities();
  const joined = mine.data?.communities || [];

  return (
    <aside
      aria-label="Sidebar"
      className={cn(
        "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border/60 bg-sidebar transition-[width] duration-300 ease-out-soft lg:flex",
        collapsed ? "w-[76px]" : "w-64",
      )}
    >
      <div className={cn("flex h-16 items-center px-4", collapsed ? "justify-center" : "justify-between")}>
        <Logo compact={collapsed} />
        {!collapsed && (
          <button type="button" onClick={onToggle} className="rounded-full p-2 text-muted-foreground hover:bg-muted" aria-label={t("nav.collapse")}>
            <PanelLeftClose className="h-4 w-4" />
          </button>
        )}
      </div>
      <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label="App">
        <ul className="space-y-0.5">
          {NAV_ITEMS.filter((i) => !i.authOnly || user).map((item) => {
            const active = isActive(item, pathname);
            const to = item.to;
            const badge = item.key === "nav.notifications" && unread > 0 ? unread : item.key === "nav.messages" && dmUnread > 0 ? dmUnread : null;
            return (
              <li key={item.key}>
                <Link
                  to={to}
                  title={collapsed ? t(item.key) : undefined}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm transition-colors",
                    collapsed && "justify-center",
                    active ? "bg-muted font-semibold text-foreground" : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                  )}
                >
                  <item.icon className="h-[18px] w-[18px] shrink-0" />
                  {!collapsed && <span className="truncate">{t(item.key)}</span>}
                  {badge && <span className={cn("ml-auto rounded-full bg-destructive px-1.5 text-[10px] font-bold text-destructive-foreground", collapsed && "absolute right-1.5 top-1.5")}>{badge > 99 ? "99+" : badge}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
        {!collapsed && joined.length > 0 && (
          <div className="mt-6">
            <div className="eyebrow px-3 pb-2">{t("home.yourCommunities")}</div>
            <ul className="space-y-0.5">
              {joined.slice(0, 12).map((c) => (
                <li key={c.id}>
                  <Link to={`/c/${c.slug}`} className={cn("flex items-center gap-2.5 rounded-2xl px-3 py-2 text-sm hover:bg-muted/70", pathname.startsWith(`/c/${c.slug}`) ? "font-semibold text-foreground" : "text-muted-foreground")}>
                    <CommunityIcon icon={c.icon} accent={c.accent} size="sm" />
                    <span className="truncate">{c.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </nav>
      <div className={cn("border-t border-border/60 p-3", collapsed && "flex flex-col items-center gap-2")}>
        {collapsed ? (
          <>
            <Link to="/submit" className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-primary-foreground" aria-label={t("feed.createPost")}><Plus className="h-4 w-4" /></Link>
            <button type="button" onClick={onToggle} className="rounded-full p-2 text-muted-foreground hover:bg-muted" aria-label={t("nav.expand")}><PanelLeftOpen className="h-4 w-4" /></button>
          </>
        ) : (
          <Link to="/submit" className="flex h-11 items-center justify-center gap-2 rounded-full bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90">
            <Plus className="h-4 w-4" /> {t("feed.createPost")}
          </Link>
        )}
      </div>
    </aside>
  );
}

/**
 * Shell for the community side of the app: collapsible left sidebar on desktop, bottom tab bar on mobile
 * (rendered by Header), and the shared top bar. The bottom tab bar is on every top-level screen; only chatMode hides it.
 */
export function AppShell({ children, wide, bleed, chatMode }: { children: ReactNode; wide?: boolean; bleed?: boolean; chatMode?: boolean }) {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("unicycle.sidebar") === "collapsed");
  useEffect(() => { localStorage.setItem("unicycle.sidebar", collapsed ? "collapsed" : "open"); }, [collapsed]);
  return (
    <div className="flex min-h-[100dvh] w-full max-w-full bg-background">
      <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
      <div className="flex min-w-0 flex-1 flex-col">
        {/* chatMode (an open conversation or group chat on mobile): no bottom nav and no top bar — the chat has its own
            header with a back button, and the composer sits at the bottom of the screen. */}
        <Header withSidebar hideTabBar={chatMode} hideOnMobile={chatMode} />
        <main id="main" className={cn("flex-1", !bleed && "px-4 py-6 sm:px-6 lg:px-8", !bleed && !wide && "mx-auto w-full max-w-6xl")}>
          {children}
        </main>
      </div>
    </div>
  );
}
