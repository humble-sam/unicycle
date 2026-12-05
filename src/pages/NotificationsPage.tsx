import { Link, useNavigate } from "react-router-dom";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck, MessageCircle, AtSign, UserPlus, Megaphone, CalendarClock, ShieldAlert, BadgeCheck, Settings } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { Button } from "@/components/ui/button";
import { EmptyState, Skeleton, TimeAgo, UserAvatar } from "@/components/platform/primitives";
import { api } from "@/lib/platform/client";
import { useSession } from "@/lib/platform/hooks";
import type { NotificationItem } from "@/lib/platform/types";
import { cn } from "@/lib/utils";

const ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  dm: MessageCircle, reply: MessageCircle, mention: AtSign, follow: UserPlus, announcement: Megaphone,
  event_reminder: CalendarClock, moderation: ShieldAlert, membership: BadgeCheck,
};

export default function NotificationsPage() {
  const { user } = useSession();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useInfiniteQuery({
    queryKey: ["notifications", "list"],
    queryFn: ({ pageParam }) => api<{ notifications: NotificationItem[]; unread: number }>("/notifications", { query: { before: pageParam || undefined, limit: 30 } }),
    initialPageParam: 0,
    getNextPageParam: (last) => (last.notifications.length === 30 ? last.notifications[last.notifications.length - 1].id : undefined),
    enabled: Boolean(user),
  });
  const items = q.data?.pages.flatMap((p) => p.notifications) || [];
  const markAll = async () => {
    await api("/notifications/read", { body: {} });
    qc.invalidateQueries({ queryKey: ["notifications"] });
  };
  const open = async (n: NotificationItem) => {
    if (!n.read_at) {
      api("/notifications/read", { body: { ids: [n.id] } }).then(() => qc.invalidateQueries({ queryKey: ["notifications"] })).catch(() => {});
    }
    if (n.link) navigate(n.link);
  };
  if (!user) return <AppShell><EmptyState icon={Bell} title="Sign in to see notifications" action={<Button asChild><Link to="/auth">Sign in</Link></Button>} /></AppShell>;
  return (
    <AppShell>
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><p className="eyebrow">Inbox</p><h1 className="display mt-2 text-5xl">Notifications</h1></div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={markAll}><CheckCheck className="h-4 w-4" />Mark all read</Button>
            <Button asChild variant="ghost" size="sm"><Link to="/settings#notifications"><Settings className="h-4 w-4" />Preferences</Link></Button>
          </div>
        </div>
        {q.isLoading && <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-16" />)}</div>}
        {q.data && items.length === 0 && <EmptyState icon={Bell} title="You're all caught up" body="Replies, messages, task updates and community news show up here." />}
        <ul className="overflow-hidden rounded-3xl border bg-card">
          {items.map((n) => {
            const Icon = ICON[n.type] || Bell;
            return (
              <li key={n.id} className="border-b last:border-0">
                <button type="button" onClick={() => open(n)} className={cn("flex w-full items-start gap-3 p-4 text-left transition hover:bg-muted/60", !n.read_at && "bg-secondary/5")}>
                  <span className="relative">
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-muted"><Icon className="h-5 w-5" /></span>
                    <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-card bg-card"><Icon className="h-3 w-3 text-secondary" /></span>
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className={cn("text-sm", !n.read_at && "font-semibold")}>{n.title}</p>
                    {n.body && <p className="line-clamp-2 text-sm text-muted-foreground">{n.body}</p>}
                    <TimeAgo date={n.created_at} className="text-xs" />
                  </div>
                  {!n.read_at && <span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-secondary" aria-label="unread" />}
                </button>
              </li>
            );
          })}
        </ul>
        {q.hasNextPage && <div className="text-center"><Button variant="outline" onClick={() => q.fetchNextPage()} disabled={q.isFetchingNextPage}>Load older</Button></div>}
      </div>
    </AppShell>
  );
}
