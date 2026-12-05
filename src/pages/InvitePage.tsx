import { useNavigate, useParams, Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Users } from "lucide-react";
import Header from "@/components/Header";
import { Button } from "@/components/ui/button";
import { CloudField } from "@/components/shell/Brand";
import { EmptyState, Skeleton } from "@/components/platform/primitives";
import { api, ApiError } from "@/lib/platform/client";
import { useSession } from "@/lib/platform/hooks";

export default function InvitePage() {
  const { token = "" } = useParams();
  const navigate = useNavigate();
  const { isSignedIn } = useSession();
  const q = useQuery({ queryKey: ["invite", token], queryFn: () => api<{ community: { slug: string; name: string; tagline: string | null; memberCount: number } }>(`/invites/${token}`), retry: false });
  const accept = async () => {
    if (!isSignedIn) return navigate(`/auth?next=/invite/${token}`);
    try { const r = await api<{ slug: string }>(`/invites/${token}/accept`, { method: "POST" }); toast.success("Welcome in!"); navigate(`/c/${r.slug}`); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not accept invite"); }
  };
  return (
    <div className="min-h-screen">
      <Header />
      <main id="main" className="relative flex min-h-[80vh] items-center justify-center overflow-hidden px-4">
        <div className="sky-backdrop absolute inset-0" aria-hidden="true" /><CloudField />
        <div className="relative w-full max-w-md">
          {q.isLoading && <Skeleton className="h-64 rounded-[2rem]" />}
          {q.isError && <EmptyState title="This invite isn't valid" body="It may have expired, been revoked or used up. Ask for a new link." action={<Button asChild><Link to="/communities">Browse communities</Link></Button>} />}
          {q.data && (
            <div className="surface-glass rounded-[2rem] border p-8 text-center shadow-xl">
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-secondary/10 text-secondary"><Users className="h-7 w-7" /></span>
              <p className="eyebrow mt-6">You're invited to</p>
              <h1 className="display mt-2 text-4xl">{q.data.community.name}</h1>
              {q.data.community.tagline && <p className="mt-3 text-muted-foreground">{q.data.community.tagline}</p>}
              <p className="mt-2 text-sm text-muted-foreground">{q.data.community.memberCount} members</p>
              <Button size="lg" className="mt-8 w-full" onClick={accept}>{isSignedIn ? "Accept invite" : "Sign in to accept"}</Button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
