import { useMemo, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Type, Link2, BarChart3, Store, X, Plus, Loader2 } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { IdentityToggle } from "@/components/identity/Identity";
import { useCommunityIdentity } from "@/components/identity/useCommunityIdentity";
import { formatINR } from "@/components/platform/primitives";
import { api, ApiError } from "@/lib/platform/client";
import { useSession } from "@/lib/platform/hooks";
import { useI18n } from "@/i18n";
import type { Community, Post } from "@/lib/platform/types";
import { cn } from "@/lib/utils";

type PostType = Post["type"];
// Round 2: communities are text, links and polls (plus a link to your own marketplace listing). No images/video/files.
const TYPES: { key: PostType; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: "text", label: "Text", icon: Type },
  { key: "link", label: "Link", icon: Link2 },
  { key: "poll", label: "Poll", icon: BarChart3 },
  { key: "listing", label: "Listing", icon: Store },
];

interface MyProduct { id: string; title: string; price: number; is_active: boolean }

export default function SubmitPage() {
  const { slug: routeSlug } = useParams();
  const navigate = useNavigate();
  const { t } = useI18n();
  const { isSignedIn } = useSession();
  const eligible = useQuery({ queryKey: ["communities", "eligible"], queryFn: () => api<{ communities: Community[] }>("/communities"), enabled: isSignedIn });
  const [slug, setSlug] = useState(routeSlug || "");
  const { identity, mode, setMode } = useCommunityIdentity(slug || undefined);

  const [type, setType] = useState<PostType>("text");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [url, setUrl] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [productId, setProductId] = useState("");
  const [busy, setBusy] = useState(false);

  const products = useQuery({
    queryKey: ["products", "mine"],
    queryFn: () => api<{ products: MyProduct[] }>("/products", { query: { mine: 1, limit: 50 } }),
    enabled: isSignedIn && type === "listing",
  });
  const myListings = (products.data?.products || []).filter((p) => p.is_active);
  const postable = useMemo(() => (eligible.data?.communities || []).filter((x) => x.viewer?.canParticipate), [eligible.data]);

  if (!isSignedIn) return <Navigate to={`/auth?next=${encodeURIComponent(routeSlug ? `/c/${routeSlug}/submit` : "/submit")}`} replace />;

  // A listing shows the seller's name, so it can only be shared under your name.
  const effectiveMode = type === "listing" ? "real" : mode;

  const submit = async () => {
    if (!slug) return;
    setBusy(true);
    try {
      const payload: Record<string, unknown> = { community: slug, type, title, body: body || null, mode: effectiveMode };
      if (type === "link") payload.url = url;
      if (type === "poll") payload.pollOptions = options.map((o) => o.trim()).filter(Boolean);
      if (type === "listing") payload.productId = productId || null;
      const r = await api<{ post: Post; pendingApproval: boolean }>("/posts", { body: payload });
      toast.success(r.pendingApproval ? "Posted — waiting for moderator approval" : "Posted!");
      navigate(`/c/${r.post.community.slug}/p/${r.post.id}`);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not create post");
    } finally {
      setBusy(false);
    }
  };

  const canSubmit = slug && title.trim().length >= 3 && !busy
    && (type !== "link" || /^https?:\/\//.test(url))
    && (type !== "poll" || options.filter((o) => o.trim()).length >= 2)
    && (type !== "listing" || productId);

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl space-y-5">
        <h1 className="display text-3xl sm:text-4xl">Create a post</h1>

        <section className="surface space-y-2 p-4 sm:p-5">
          <label htmlFor="community" className="text-sm font-medium">Community</label>
          <select id="community" value={slug} onChange={(e) => setSlug(e.target.value)} className="h-12 w-full rounded-xl border bg-card px-3 text-base sm:text-sm">
            <option value="">Choose a community…</option>
            {postable.map((x) => <option key={x.id} value={x.slug}>{x.name}</option>)}
          </select>
        </section>

        <section className="surface space-y-4 p-4 sm:p-5">
          <div role="tablist" aria-label="Post type" className="grid grid-cols-4 gap-1 rounded-2xl border p-1">
            {TYPES.map((x) => (
              <button key={x.key} type="button" role="tab" aria-selected={type === x.key} onClick={() => setType(x.key)}
                className={cn("flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl text-xs font-medium sm:flex-row sm:gap-1.5 sm:text-sm", type === x.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>
                <x.icon className="h-4 w-4" />{x.label}
              </button>
            ))}
          </div>

          <div>
            <label htmlFor="title" className="sr-only">Title</label>
            <Input id="title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} placeholder="Title" className="h-12 text-base font-medium" />
          </div>

          {type === "link" && <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" inputMode="url" aria-label="Link URL" className="h-12 text-base sm:text-sm" />}

          {type === "poll" && (
            <div className="space-y-2">
              {options.map((o, i) => (
                <div key={i} className="flex gap-2">
                  <Input value={o} onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))} maxLength={120} placeholder={`Option ${i + 1}`} aria-label={`Option ${i + 1}`} className="h-11" />
                  {options.length > 2 && <Button type="button" variant="ghost" size="icon" className="h-11 w-11" onClick={() => setOptions(options.filter((_, j) => j !== i))} aria-label="Remove option"><X className="h-4 w-4" /></Button>}
                </div>
              ))}
              {options.length < 6 && <Button type="button" variant="outline" size="sm" onClick={() => setOptions([...options, ""])}><Plus className="h-4 w-4" />Add option</Button>}
            </div>
          )}

          {type === "listing" && (
            <div className="space-y-2">
              {products.isLoading && <p className="text-sm text-muted-foreground">{t("common.loading")}</p>}
              {!products.isLoading && myListings.length === 0 && (
                <p className="text-sm text-muted-foreground">You have no active listings. <Link to="/sell" className="font-medium underline">Create one</Link> first.</p>
              )}
              {myListings.map((p) => (
                <label key={p.id} className={cn("flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border p-3", productId === p.id && "border-foreground")}>
                  <input type="radio" name="listing" checked={productId === p.id} onChange={() => setProductId(p.id)} className="h-4 w-4" />
                  <span className="flex-1 truncate text-sm font-medium">{p.title}</span>
                  <span className="text-sm">{formatINR(p.price)}</span>
                </label>
              ))}
            </div>
          )}

          <Textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={40000} placeholder="Text (optional)" className="min-h-[140px] text-base sm:text-sm" aria-label="Body" />
          <p className="text-xs text-muted-foreground">Photos, videos and files can't be posted in communities.</p>
        </section>

        <section className="space-y-2">
          <IdentityToggle mode={effectiveMode} onChange={setMode} verb="post" alias={identity?.alias} displayName={identity?.displayName} disabled={type === "listing" || !slug} />
          {type === "listing" && <p className="text-xs text-muted-foreground">Listings are always shared under your name because they show the seller.</p>}
          <p className="text-xs text-muted-foreground">{t("identity.immutable")} {t("identity.guessNote")}</p>
        </section>

        <div className="flex justify-end gap-2 pb-4">
          <Button variant="ghost" onClick={() => navigate(-1)}>{t("common.cancel")}</Button>
          <Button size="lg" className="min-h-12" disabled={!canSubmit} onClick={submit}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Post</Button>
        </div>
      </div>
    </AppShell>
  );
}
