import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/platform/client";
import { useSession } from "@/lib/platform/hooks";
import type { ComposerIdentity, IdentityMode } from "@/lib/platform/types";

/**
 * My identity in a community (alias + display name + default mode) and the composer's current mode.
 * The mode starts at my default every time; the server stores the mode with each item.
 */
export function useCommunityIdentity(slug: string | undefined) {
  const { isSignedIn } = useSession();
  const q = useQuery({
    queryKey: ["identity", slug],
    queryFn: () => api<ComposerIdentity>(`/communities/${slug}/identity`),
    enabled: Boolean(slug && isSignedIn),
    staleTime: 5 * 60 * 1000,
  });
  const [mode, setMode] = useState<IdentityMode>("anonymous");
  useEffect(() => { if (q.data) setMode(q.data.defaultMode); }, [q.data?.defaultMode]); // eslint-disable-line react-hooks/exhaustive-deps
  // Round 3: one permanent alias per person — there is no rotate.
  return { identity: q.data, mode, setMode };
}
