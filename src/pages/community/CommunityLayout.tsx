import { useEffect } from "react";
import { Navigate, Outlet, useLocation, useOutletContext, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AppShell } from "@/components/shell/AppShell";
import { CommunityHeader } from "@/components/platform/community";
import { ErrorState, Skeleton } from "@/components/platform/primitives";
import { api, ApiError } from "@/lib/platform/client";
import type { CommunityDetail } from "@/lib/platform/types";
import NotFound from "@/pages/NotFound";

export interface CommunityContext { detail: CommunityDetail; refetch: () => void }
export const useCommunity = () => useOutletContext<CommunityContext>();

export function useCommunityDetail(slug: string) {
  return useQuery({
    queryKey: ["community", slug],
    queryFn: () => api<CommunityDetail>(`/communities/${slug}`),
    retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2,
  });
}

export default function CommunityLayout({ bare }: { bare?: boolean }) {
  const { slug = "" } = useParams();
  const { pathname, search } = useLocation();
  const q = useCommunityDetail(slug);
  useEffect(() => { if (q.data) document.title = `${q.data.community.name} · Unicycle`; }, [q.data]);

  // Unknown, archived (e.g. Buy & Sell) or private-and-not-a-member communities are 404.
  if (q.error instanceof ApiError && q.error.status === 404) return <NotFound />;
  // Renamed communities (campus-lounge / community-chat → coding-community): move to the canonical URL.
  if (q.data && q.data.community.slug !== slug) {
    return <Navigate to={pathname.replace(`/c/${slug}`, `/c/${q.data.community.slug}`) + search} replace />;
  }
  const ctx: CommunityContext | null = q.data ? { detail: q.data, refetch: () => q.refetch() } : null;

  if (bare) {
    // Chat uses the full-height layout without the big header; on mobile it is full-screen (no top bar, no bottom
    // nav — the chat header has a back button), like WhatsApp.
    return (
      <AppShell bleed chatMode>
        {q.isLoading && <div className="p-4"><Skeleton className="h-[70dvh] rounded-3xl" /></div>}
        {q.isError && <div className="p-4"><ErrorState error={q.error} onRetry={() => q.refetch()} /></div>}
        {ctx && <Outlet context={ctx} />}
      </AppShell>
    );
  }

  return (
    <AppShell wide>
      <div className="mx-auto w-full max-w-5xl space-y-5">
        {q.isLoading && <Skeleton className="h-48 rounded-3xl" />}
        {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
        {ctx && (
          <>
            <CommunityHeader detail={ctx.detail} />
            <Outlet context={ctx} />
          </>
        )}
      </div>
    </AppShell>
  );
}
