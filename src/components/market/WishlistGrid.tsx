import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Heart } from "lucide-react";
import ProductCard from "@/components/ProductCard";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, Skeleton, timeAgo } from "@/components/platform/primitives";
import { api } from "@/lib/platform/client";
import { useI18n } from "@/i18n";

export interface WishlistItem {
  id: string; title: string; price: number; images: string[]; condition: "like-new" | "good" | "well-used";
  negotiable: boolean; created_at: string; seller_college: string | null;
}

/** My wishlist (scoped server-side: listings that left my college/city scope disappear). Used on the Profile page. */
export function WishlistGrid() {
  const { t } = useI18n();
  const q = useQuery({ queryKey: ["wishlist"], queryFn: () => api<WishlistItem[]>("/wishlist") });
  if (q.isLoading) return <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="aspect-[4/5] rounded-2xl" />)}</div>;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data?.length) {
    return <EmptyState icon={Heart} title={t("profile.emptyWishlist")} action={<Button asChild><Link to="/browse">{t("nav.marketplace")}</Link></Button>} />;
  }
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {q.data.map((p) => (
        <ProductCard key={p.id} id={p.id} title={p.title} price={p.price} image={p.images?.[0] || "/placeholder.svg"}
          college={p.seller_college || ""} postedAt={timeAgo(p.created_at)} condition={p.condition} negotiable={p.negotiable} />
      ))}
    </div>
  );
}
