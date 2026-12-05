import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useInfiniteQuery } from "@tanstack/react-query";
import { SlidersHorizontal, Plus, Search, Store, Laptop, BookOpen, Sofa, UtensilsCrossed, Car, Gift, LayoutGrid, Building2, MapPinOff } from "lucide-react";
import { FlatCard, FlatSafetyTips } from "@/components/market/FlatDetails";
import { ListingOwnerActions } from "@/components/market/ListingOwnerActions";
import { FLATS, FLAT_TYPES, FURNISHING, isFlat, type Listing } from "@/components/market/flats";
import { useI18n } from "@/i18n";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import ProductCard from "@/components/ProductCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { EmptyState, ErrorState, Skeleton, timeAgo } from "@/components/platform/primitives";
import { useLoginSheet } from "@/components/auth/LoginSheet";
import { api } from "@/lib/platform/client";
import { useSession } from "@/lib/platform/hooks";
import { cn } from "@/lib/utils";

type Product = Listing;
interface Page { products: Product[]; total: number; limit: number; offset: number; requiresCollege?: boolean; marketplaceUnavailable?: boolean }

const CATEGORIES = [
  { id: "", label: "All", icon: LayoutGrid },
  { id: FLATS, label: "Flats", icon: Building2 },
  { id: "electronics", label: "Electronics", icon: Laptop },
  { id: "books-stationary", label: "Books & Stationery", icon: BookOpen },
  { id: "furniture", label: "Furniture", icon: Sofa },
  { id: "kitchen-items", label: "Kitchen", icon: UtensilsCrossed },
  { id: "vehicles", label: "Vehicles", icon: Car },
  { id: "giveaways", label: "Giveaways", icon: Gift },
];
const CONDITIONS = [{ id: "like-new", label: "Like new" }, { id: "good", label: "Good" }, { id: "well-used", label: "Well used" }];
const SORTS = [{ id: "recent", label: "Newest" }, { id: "price-low", label: "Price: low to high" }, { id: "price-high", label: "Price: high to low" }, { id: "popular", label: "Most viewed" }];
const SCOPES = [{ id: "", label: "College + city" }, { id: "college", label: "My college" }, { id: "city", label: "My city" }];
const PAGE = 24;

/**
 * Marketplace (round 2). Every filter lives in the URL and is applied by the server *inside* my scope: my college's
 * listings plus city-visible listings from my city. (Old bug: the location filter was never sent; price and
 * condition filters did not exist — see docs/REVISION_AUDIT.md.)
 */
export default function BrowsePage() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  useEffect(() => { document.title = "Marketplace · Unicycle"; }, []);
  const { isSignedIn } = useSession();
  const { openSheet } = useLoginSheet();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const mine = params.get("mine") === "1";
  const f = {
    category: params.get("category") || "",
    search: params.get("search") || "",
    minPrice: params.get("minPrice") || "",
    maxPrice: params.get("maxPrice") || "",
    condition: params.get("condition") || "",
    sort: params.get("sort") || "recent",
    scope: params.get("scope") || "",
    // Flats filters (category=flats)
    flatType: params.get("flatType") || "",
    furnishing: params.get("furnishing") || "",
    bedrooms: params.get("bedrooms") || "",
    locality: params.get("locality") || "",
    availableBy: params.get("availableBy") || "",
  };
  const flatsMode = f.category === FLATS;
  const [locality, setLocality] = useState(f.locality);
  const [searchText, setSearchText] = useState(f.search);
  const [price, setPrice] = useState({ min: f.minPrice, max: f.maxPrice });
  const set = (patch: Record<string, string>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) { if (v) p.set(k, v); else p.delete(k); }
    setParams(p, { replace: true });
  };
  const conditions = f.condition ? f.condition.split(",") : [];

  const q = useInfiniteQuery({
    queryKey: ["products", "browse", mine, f],
    queryFn: ({ pageParam }) => api<Page>("/products", {
      query: {
        ...(mine ? { mine: 1 } : { scope: f.scope || undefined }), category: f.category, search: f.search, minPrice: f.minPrice, maxPrice: f.maxPrice,
        condition: flatsMode ? undefined : f.condition, sort: f.sort, limit: PAGE, offset: pageParam,
        ...(flatsMode ? { flatType: f.flatType || undefined, furnishing: f.furnishing || undefined, bedrooms: f.bedrooms || undefined, locality: f.locality || undefined, availableBy: f.availableBy || undefined } : {}),
      },
    }),
    initialPageParam: 0,
    getNextPageParam: (last) => (last.offset + last.products.length < last.total ? last.offset + PAGE : undefined),
    enabled: isSignedIn,
  });
  const products = q.data?.pages.flatMap((p) => p.products) || [];
  const total = q.data?.pages[0]?.total ?? 0;
  const activeFilters = (flatsMode ? [f.minPrice, f.maxPrice, f.scope, f.flatType, f.furnishing, f.bedrooms, f.locality, f.availableBy] : [f.minPrice, f.maxPrice, f.condition, f.scope]).filter(Boolean).length;
  const unavailable = q.data?.pages[0]?.marketplaceUnavailable;
  const csvToggle = (cur: string, id: string) => { const list = cur ? cur.split(",") : []; return (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]).join(","); };

  const submitSearch = (e: FormEvent) => { e.preventDefault(); set({ search: searchText.trim() }); };
  const applyPrice = () => set({ minPrice: price.min.replace(/\D/g, ""), maxPrice: price.max.replace(/\D/g, "") });

  const FilterControls = (
    <div className="space-y-5">
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Where</legend>
        <div className="flex flex-wrap gap-2">
          {SCOPES.map((s) => (
            <button key={s.id} type="button" aria-pressed={f.scope === s.id} onClick={() => set({ scope: s.id })}
              className={cn("min-h-10 rounded-full border px-4 text-sm", f.scope === s.id && "border-foreground bg-foreground text-background")}>{s.label}</button>
          ))}
        </div>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{flatsMode ? t("flats.rentRange") : "Price (₹)"}</legend>
        <div className="flex items-center gap-2">
          <Input aria-label="Minimum price" inputMode="numeric" placeholder="Min" value={price.min} onChange={(e) => setPrice({ ...price, min: e.target.value })} onBlur={applyPrice} className="h-11" />
          <span className="text-muted-foreground">–</span>
          <Input aria-label="Maximum price" inputMode="numeric" placeholder="Max" value={price.max} onChange={(e) => setPrice({ ...price, max: e.target.value })} onBlur={applyPrice} className="h-11" />
        </div>
      </fieldset>
      {flatsMode && (
        <>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t("flats.type")}</legend>
            <div className="flex flex-wrap gap-2">
              {FLAT_TYPES.map((x) => { const on = f.flatType.split(",").includes(x); return (
                <button key={x} type="button" aria-pressed={on} onClick={() => set({ flatType: csvToggle(f.flatType, x) })} className={cn("min-h-10 rounded-full border px-4 text-sm", on && "border-foreground bg-foreground text-background")}>{t(`flats.${x}`)}</button>
              ); })}
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t("flats.furnished")}</legend>
            <div className="flex flex-wrap gap-2">
              {FURNISHING.map((x) => { const on = f.furnishing.split(",").includes(x); return (
                <button key={x} type="button" aria-pressed={on} onClick={() => set({ furnishing: csvToggle(f.furnishing, x) })} className={cn("min-h-10 rounded-full border px-4 text-sm", on && "border-foreground bg-foreground text-background")}>{t(`flats.${x}`)}</button>
              ); })}
            </div>
          </fieldset>
          <label className="block space-y-2">
            <span className="text-sm font-medium">{t("flats.minBedrooms")}</span>
            <select value={f.bedrooms} onChange={(e) => set({ bedrooms: e.target.value })} className="h-11 w-full rounded-xl border bg-card px-3 text-sm">
              <option value="">—</option>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}+</option>)}
            </select>
          </label>
          <label className="block space-y-2">
            <span className="text-sm font-medium">{t("flats.locality")}</span>
            <Input value={locality} onChange={(e) => setLocality(e.target.value)} onBlur={() => set({ locality: locality.trim() })} placeholder={t("flats.localityPlaceholder")} className="h-11" />
          </label>
          <label className="block space-y-2">
            <span className="text-sm font-medium">{t("flats.availableBy")}</span>
            <input type="date" value={f.availableBy} onChange={(e) => set({ availableBy: e.target.value })} className="h-11 w-full rounded-xl border bg-card px-3 text-sm" />
          </label>
        </>
      )}
      {!flatsMode && <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Condition</legend>
        <div className="flex flex-wrap gap-2">
          {CONDITIONS.map((c) => {
            const on = conditions.includes(c.id);
            return (
              <button key={c.id} type="button" aria-pressed={on} onClick={() => set({ condition: (on ? conditions.filter((x) => x !== c.id) : [...conditions, c.id]).join(",") })}
                className={cn("min-h-10 rounded-full border px-4 text-sm", on && "border-foreground bg-foreground text-background")}>{c.label}</button>
            );
          })}
        </div>
      </fieldset>}
      <label className="block space-y-2">
        <span className="text-sm font-medium">Sort</span>
        <select value={f.sort} onChange={(e) => set({ sort: e.target.value === "recent" ? "" : e.target.value })} className="h-11 w-full rounded-xl border bg-card px-3 text-sm">
          {SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </label>
      {activeFilters > 0 && <Button variant="ghost" className="min-h-10" onClick={() => { setPrice({ min: "", max: "" }); setLocality(""); set({ minPrice: "", maxPrice: "", condition: "", scope: "", flatType: "", furnishing: "", bedrooms: "", locality: "", availableBy: "" }); }}>Clear filters</Button>}
    </div>
  );

  return (
    <div className="flex min-h-[100dvh] flex-col bg-background">
      <Header />
      <main id="main" className="container flex-1 space-y-4 px-4 py-5 sm:py-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="display text-3xl sm:text-4xl">{mine ? "My listings" : "Marketplace"}</h1>
            {!mine && <p className="text-sm text-muted-foreground">{flatsMode ? t("flats.title") : "Listings from your college, plus city-wide listings from your city."}</p>}
          </div>
          <Button asChild className="hidden min-h-11 md:inline-flex"><Link to={flatsMode ? "/sell/flat" : "/sell"}><Plus className="h-4 w-4" />New listing</Link></Button>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1">
          <button type="button" aria-pressed={!mine} onClick={() => set({ mine: "" })} className={cn("min-h-10 shrink-0 rounded-full border px-4 text-sm font-medium", !mine && "border-foreground bg-foreground text-background")}>Browse</button>
          <button type="button" aria-pressed={mine} onClick={() => (isSignedIn ? set({ mine: "1" }) : openSheet())} className={cn("min-h-10 shrink-0 rounded-full border px-4 text-sm font-medium", mine && "border-foreground bg-foreground text-background")}>My listings</button>
        </div>

        {!mine && (
          <>
            <form onSubmit={submitSearch} role="search" className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input value={searchText} onChange={(e) => setSearchText(e.target.value)} placeholder="Search listings…" aria-label="Search listings" className="h-11 pl-9 text-base sm:text-sm" />
              </div>
              <Button type="button" variant="outline" className="min-h-11 lg:hidden" onClick={() => setFiltersOpen(true)} aria-label="Filters">
                <SlidersHorizontal className="h-4 w-4" />{activeFilters > 0 && <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground">{activeFilters}</span>}
              </Button>
            </form>
            <div className="flex gap-2 overflow-x-auto pb-1" aria-label="Categories">
              {CATEGORIES.map((c) => (
                <button key={c.id || "all"} type="button" aria-pressed={f.category === c.id} onClick={() => set({ category: c.id, flatType: "", furnishing: "", bedrooms: "", locality: "", availableBy: "", condition: "" })}
                  className={cn("inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm", f.category === c.id && "border-foreground bg-foreground text-background")}>
                  <c.icon className="h-4 w-4" aria-hidden="true" />{c.label}
                </button>
              ))}
            </div>
          </>
        )}

        <div className={cn("grid gap-6", !mine && "lg:grid-cols-[260px_minmax(0,1fr)]")}>
          {!mine && <aside className="hidden lg:block"><div className="surface sticky top-20 p-5">{FilterControls}</div></aside>}
          <section className="min-w-0 space-y-4">
            {!isSignedIn ? (
              <EmptyState icon={Store} title="Listings from your college and city" body="The marketplace is private to students. Join or sign in to see what's for sale near you."
                action={<Button onClick={() => openSheet()}>Join Unicycle</Button>} />
            ) : (
              <>
                {q.data && <p className="text-sm text-muted-foreground">{total} {total === 1 ? "listing" : "listings"}</p>}
                {q.isLoading && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="aspect-[4/5] rounded-2xl" />)}</div>}
                {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
                {unavailable && <EmptyState icon={MapPinOff} title={t("listing.unavailableCity")} body={t("listing.unavailableCityHelp")} />}
                {flatsMode && !mine && q.data && !unavailable && <FlatSafetyTips />}
                {q.data && !unavailable && products.length === 0 && (flatsMode && !mine ? <EmptyState icon={Building2} title={t("flats.empty")} action={<Button asChild><Link to="/sell/flat"><Plus className="h-4 w-4" />{t("flats.newOption")}</Link></Button>} /> : 
                  <EmptyState icon={Store} title={mine ? "You have no listings yet" : "No listings match"} body={mine ? "Sell something you no longer need." : "Try clearing filters or widening to your city."}
                    action={<Button asChild><Link to="/sell"><Plus className="h-4 w-4" />New listing</Link></Button>} />
                )}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                  {products.map((p) => (
                    <div key={p.id} className="relative min-w-0">
                      {isFlat(p) ? <FlatCard listing={p} /> : (
                        <div className={cn(p.is_sold && "opacity-60")}>
                          <ProductCard id={p.id} title={p.title} price={p.price} image={p.images?.[0] || "/placeholder.svg"} college={p.seller_college || ""} postedAt={timeAgo(p.created_at)} condition={p.condition} negotiable={p.negotiable} />
                        </div>
                      )}
                      {mine && (
                        <div className="mt-1 space-y-1 text-xs">
                          <div className="flex min-w-0 flex-wrap items-center gap-1">
                            <span className={cn("rounded-full px-2 py-0.5", p.is_sold ? "bg-foreground text-background" : p.is_active ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200" : "bg-muted text-muted-foreground")}>
                              {p.is_sold ? (isFlat(p) ? t("listing.rented") : t("listing.sold")) : p.is_active ? "Active" : "Hidden"}
                            </span>
                            <span className="truncate text-muted-foreground">{p.visibility === "city" ? "City-wide" : "College only"}</span>
                          </div>
                          <ListingOwnerActions listing={p} compact onChanged={() => q.refetch()} />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                {q.hasNextPage && <Button variant="outline" className="min-h-11 w-full" disabled={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>Load more</Button>}
              </>
            )}
          </section>
        </div>
      </main>
      <Footer />

      <Link to={flatsMode ? "/sell/flat" : "/sell"} onClick={(e) => { if (!isSignedIn) { e.preventDefault(); openSheet(); } }} aria-label="New listing"
        className="fixed bottom-[calc(4.5rem+var(--safe-bottom,env(safe-area-inset-bottom,0px)))] right-4 z-40 flex h-14 items-center gap-2 rounded-full bg-primary px-5 font-semibold text-primary-foreground shadow-lg md:hidden">
        <Plus className="h-5 w-5" />New listing
      </Link>

      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
        <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto rounded-t-3xl pb-[calc(1rem+var(--safe-bottom,env(safe-area-inset-bottom,0px)))]">
          <SheetHeader className="text-left"><SheetTitle>Filters</SheetTitle></SheetHeader>
          <div className="mt-4">{FilterControls}</div>
          <Button className="mt-5 min-h-12 w-full" onClick={() => { applyPrice(); setFiltersOpen(false); }}>Show results</Button>
        </SheetContent>
      </Sheet>
    </div>
  );
}
