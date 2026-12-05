import { Link } from "react-router-dom";
import { BedDouble, Bath, CalendarDays, MapPin, ShieldAlert, Sofa, Users } from "lucide-react";
import { useI18n } from "@/i18n";
import { amenityLabel, rupees, type FlatInfo, type Listing } from "./flats";
import { cn } from "@/lib/utils";

const dateLabel = (iso: string | null, now: string) => {
  if (!iso) return now;
  const d = new Date(`${iso}T00:00:00`);
  return d <= new Date() ? now : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
};

/** "Visit before paying" etc. — shown on flat pages and the flat form. */
export function FlatSafetyTips({ className }: { className?: string }) {
  const { t } = useI18n();
  return (
    <aside className={cn("rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm", className)} aria-label={t("flats.safetyTitle")}>
      <h3 className="flex items-center gap-2 font-semibold"><ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />{t("flats.safetyTitle")}</h3>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
        <li>{t("flats.safety1")}</li><li>{t("flats.safety2")}</li><li>{t("flats.safety3")}</li>
      </ul>
      <Link to="/disclaimer" className="mt-2 inline-block text-xs font-medium underline-offset-4 hover:underline">Disclaimer</Link>
    </aside>
  );
}

/** Key facts of a flat (detail page). */
export function FlatFacts({ flat }: { flat: FlatInfo }) {
  const { t } = useI18n();
  const facts = [
    { icon: Sofa, label: t("flats.furnished"), value: t(`flats.${flat.furnishing}`) },
    flat.bedrooms != null && { icon: BedDouble, label: t("flats.bedrooms"), value: String(flat.bedrooms) },
    flat.bathrooms != null && { icon: Bath, label: t("flats.bathrooms"), value: String(flat.bathrooms) },
    { icon: CalendarDays, label: t("flats.availableFrom"), value: dateLabel(flat.availableFrom, t("flats.availableNow")) },
    { icon: Users, label: t("flats.preferredTenant"), value: t(`flats.tenant_${flat.preferredTenant}`) },
    { icon: MapPin, label: t("flats.locality"), value: flat.locality },
  ].filter(Boolean) as { icon: typeof Sofa; label: string; value: string }[];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-3xl font-bold">{rupees(flat.rent)}<span className="text-base font-normal text-muted-foreground">{t("flats.perMonth")}</span></span>
        {flat.deposit != null && <span className="text-sm text-muted-foreground">{t("flats.deposit").replace(/ \(.*\)/, "")}: {rupees(flat.deposit)}</span>}
      </div>
      <dl className="grid min-w-0 grid-cols-2 gap-3">
        {facts.map((f) => (
          <div key={f.label} className="flex min-w-0 items-start gap-2 rounded-xl border bg-card p-3">
            <f.icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div className="min-w-0"><dt className="text-xs text-muted-foreground">{f.label}</dt><dd className="break-words text-sm font-medium">{f.value}</dd></div>
          </div>
        ))}
      </dl>
      {flat.amenities.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-medium">{t("flats.amenities")}</h3>
          <ul className="flex flex-wrap gap-2">{flat.amenities.map((a) => <li key={a} className="rounded-full bg-muted px-3 py-1 text-xs">{amenityLabel(a)}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

/** Card for the Flats list: photo, rent, type, locality, availability. */
export function FlatCard({ listing }: { listing: Listing }) {
  const { t } = useI18n();
  const f = listing.flat;
  if (!f) return null;
  return (
    <Link to={`/product/${listing.id}`} className="surface group flex min-w-0 flex-col overflow-hidden">
      <div className="relative aspect-[4/3] overflow-hidden bg-muted">
        <img src={listing.images?.[0] || "/placeholder.svg"} alt="" loading="lazy" className="h-full w-full object-cover transition group-hover:scale-[1.02]" />
        <span className="absolute left-2 top-2 rounded-full bg-background/90 px-2 py-0.5 text-[11px] font-semibold uppercase">{t(`flats.${f.type}`)}</span>
        {listing.is_sold && <span className="absolute right-2 top-2 rounded-full bg-foreground px-2 py-0.5 text-[11px] font-semibold text-background">{t("listing.rented")}</span>}
      </div>
      <div className="min-w-0 space-y-1 p-3">
        <div className="text-base font-bold">{rupees(f.rent)}<span className="text-xs font-normal text-muted-foreground">{t("flats.perMonth")}</span></div>
        <p className="line-clamp-1 text-sm font-medium">{listing.title}</p>
        <p className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground"><MapPin className="h-3 w-3 shrink-0" aria-hidden="true" /><span className="truncate">{f.locality}</span></p>
        <p className="text-xs text-muted-foreground">{t(`flats.${f.furnishing}`)}{f.bedrooms != null ? ` · ${f.bedrooms} BR` : ""} · {dateLabel(f.availableFrom, t("flats.availableNow"))}</p>
      </div>
    </Link>
  );
}
