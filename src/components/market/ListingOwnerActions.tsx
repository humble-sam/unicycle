import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CheckCircle2, Loader2, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useI18n } from "@/i18n";
import { api, ApiError } from "@/lib/platform/client";
import { cn } from "@/lib/utils";
import { isFlat, type Listing } from "./flats";

/**
 * Owner actions on a listing (round 3, change 9): Edit, Mark as sold / rented (reversible), Delete (confirmed, soft
 * delete server-side). The server enforces ownership (403 for anyone else). compact = My listings grid.
 */
export function ListingOwnerActions({ listing, compact, onChanged }: { listing: Listing; compact?: boolean; onChanged?: () => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState<"sold" | "delete" | null>(null);
  const flat = isFlat(listing);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["products"] }); qc.invalidateQueries({ queryKey: ["product", listing.id] }); onChanged?.(); };

  const toggleSold = async () => {
    setBusy("sold");
    try {
      const r = await api<{ is_sold: boolean }>(`/products/${listing.id}/sold`, { method: "POST", body: { sold: !listing.is_sold } });
      toast.success(r.is_sold ? (flat ? t("listing.rentedDone") : t("listing.soldDone")) : t("listing.availableDone"));
      refresh();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : t("common.errorTitle")); }
    finally { setBusy(null); }
  };
  const remove = async () => {
    setBusy("delete");
    try {
      await api(`/products/${listing.id}`, { method: "DELETE" });
      toast.success(t("listing.deleted"));
      qc.invalidateQueries({ queryKey: ["products"] });
      if (!compact) navigate("/browse?mine=1", { replace: true });
      else onChanged?.();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : t("common.errorTitle")); }
    finally { setBusy(null); setConfirmDelete(false); }
  };

  const size = compact ? "sm" : "default";
  return (
    <div className={cn("flex min-w-0 flex-wrap gap-2", compact && "gap-1")}>
      <Button asChild variant="outline" size={size} className={cn(compact ? "min-h-9 px-2.5" : "min-h-11 flex-1")}>
        <Link to={`/edit/${listing.id}`}><Pencil className="h-4 w-4" /><span className={cn(compact && "sr-only")}>{t("listing.edit")}</span></Link>
      </Button>
      <Button variant="outline" size={size} className={cn(compact ? "min-h-9 px-2.5" : "min-h-11 flex-1")} disabled={busy !== null} onClick={toggleSold}>
        {busy === "sold" ? <Loader2 className="h-4 w-4 animate-spin" /> : listing.is_sold ? <RotateCcw className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
        <span className={cn(compact && "sr-only sm:not-sr-only")}>{listing.is_sold ? t("listing.markAvailable") : flat ? t("listing.markRented") : t("listing.markSold")}</span>
      </Button>
      <Button variant="outline" size={size} className={cn("text-destructive hover:text-destructive", compact ? "min-h-9 px-2.5" : "min-h-11")} disabled={busy !== null} onClick={() => setConfirmDelete(true)} aria-label={t("listing.delete")}>
        <Trash2 className="h-4 w-4" /><span className={cn(compact && "sr-only")}>{t("listing.delete")}</span>
      </Button>
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("listing.deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("listing.deleteBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={(e) => { e.preventDefault(); remove(); }}>
              {busy === "delete" && <Loader2 className="h-4 w-4 animate-spin" />}{t("listing.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
