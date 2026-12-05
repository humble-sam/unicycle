import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTheme } from "next-themes";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Moon, Sun, Monitor, Languages, Bell, Search } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { api } from "@/lib/platform/client";
import { useRealtime, useSession } from "@/lib/platform/hooks";
import { UserAvatar } from "@/components/platform/primitives";
import { cn } from "@/lib/utils";

export function ThemeToggle({ className }: { className?: string }) {
  const { theme, setTheme, resolvedTheme } = useTheme();
  const { t } = useI18n();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const Icon = !mounted ? Sun : resolvedTheme === "dark" ? Moon : Sun;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className={className} aria-label={t("theme.toggle")}><Icon className="h-[18px] w-[18px]" /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {([["light", Sun], ["dark", Moon], ["system", Monitor]] as const).map(([value, I]) => (
          <DropdownMenuItem key={value} onClick={() => setTheme(value)} className={cn(theme === value && "font-semibold")}>
            <I className="mr-2 h-4 w-4" /> {t(`theme.${value}`)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function LanguageToggle({ className }: { className?: string }) {
  const { locale, setLocale, t } = useI18n();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className={className} aria-label={t("lang.label")}><Languages className="h-[18px] w-[18px]" /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>{t("lang.label")}</DropdownMenuLabel>
        <DropdownMenuItem onClick={() => setLocale("en")} className={cn(locale === "en" && "font-semibold")}>{t("lang.en")}</DropdownMenuItem>
        <DropdownMenuItem onClick={() => setLocale("hinglish")} className={cn(locale === "hinglish" && "font-semibold")}>{t("lang.hinglish")}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function useUnreadCount() {
  const { user } = useSession();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["notifications", "unread"],
    queryFn: () => api<{ unread: number }>("/notifications/unread-count"),
    enabled: Boolean(user),
    refetchInterval: 120000,
  });
  useRealtime([user ? `user:${user.id}` : null], (evt) => {
    if (evt.event === "notification") {
      qc.setQueryData(["notifications", "unread"], (old: { unread: number } | undefined) => ({ unread: (old?.unread || 0) + 1 }));
      qc.invalidateQueries({ queryKey: ["notifications", "list"] });
    }
    if (evt.event === "dm") qc.invalidateQueries({ queryKey: ["conversations"] });
    if (evt.event === "access_revoked") qc.invalidateQueries();
  });
  return q.data?.unread || 0;
}

export function NotificationBell({ className }: { className?: string }) {
  const unread = useUnreadCount();
  const { t } = useI18n();
  return (
    <Button asChild variant="ghost" size="icon" className={cn("relative", className)}>
      <Link to="/notifications" aria-label={`${t("nav.notifications")}${unread ? ` (${unread} unread)` : ""}`}>
        <Bell className="h-[18px] w-[18px]" />
        {unread > 0 && (
          <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </Link>
    </Button>
  );
}

export function GlobalSearch({ className, autoFocus }: { className?: string; autoFocus?: boolean }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "/" || (e.key === "k" && (e.metaKey || e.ctrlKey))) && !/input|textarea/i.test((e.target as HTMLElement).tagName)) {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <form
      role="search"
      className={cn("relative", className)}
      onSubmit={(e) => { e.preventDefault(); if (q.trim().length >= 2) navigate(`/search?q=${encodeURIComponent(q.trim())}`); }}
    >
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={ref}
        autoFocus={autoFocus}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t("nav.search")}
        aria-label={t("nav.search")}
        className="h-10 w-full rounded-full border border-input bg-muted/60 pl-10 pr-12 text-sm outline-none transition placeholder:text-muted-foreground focus:border-ring focus:bg-card"
      />
      <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-md border bg-card px-1.5 text-[10px] text-muted-foreground lg:block">/</kbd>
    </form>
  );
}

/** Round 2: no avatar dropdown — the avatar goes straight to the Profile page (Settings is a gear icon there). */
export function ProfileAvatarLink() {
  const { user } = useSession();
  const { t } = useI18n();
  if (!user) return null;
  const p = user.profile || {};
  return (
    <Link to="/me" className="inline-flex h-11 w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={t("nav.profile")}>
      <UserAvatar name={p.full_name} size={34} />
    </Link>
  );
}
