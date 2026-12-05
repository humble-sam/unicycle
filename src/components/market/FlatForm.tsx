import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import ImageUpload from "@/components/ImageUpload";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/i18n";
import { api, ApiError } from "@/lib/platform/client";
import { useSession } from "@/lib/platform/hooks";
import { cn } from "@/lib/utils";
import { AMENITIES, FLATS, FLAT_TYPES, FURNISHING, TENANTS, type Listing } from "./flats";
import { FlatSafetyTips } from "./FlatDetails";

const field = "h-12 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-base sm:text-sm";

/**
 * Create or edit a flat / room / PG listing. Same listing model and photo upload as every marketplace item; the
 * server validates rent > 0, dates, enums and lengths. Flats are city-wide by default (docs/DECISIONS.md).
 */
export function FlatForm({ existing }: { existing?: Listing }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { user } = useSession();
  const f = existing?.flat;
  const [v, setV] = useState({
    title: existing?.title || "", description: existing?.description || "", rent: f ? String(f.rent) : "",
    deposit: f?.deposit != null ? String(f.deposit) : "", flatType: f?.type || "", furnishing: f?.furnishing || "",
    bedrooms: f?.bedrooms != null ? String(f.bedrooms) : "", bathrooms: f?.bathrooms != null ? String(f.bathrooms) : "",
    locality: f?.locality || "", availableFrom: f?.availableFrom || "", preferredTenant: f?.preferredTenant || "any",
    amenities: f?.amenities || [] as string[], negotiable: existing?.negotiable || false,
    visibility: existing?.visibility || "city",
  });
  const [images, setImages] = useState<string[]>(existing?.images || []);
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  const set = (patch: Partial<typeof v>) => setV((x) => ({ ...x, ...patch }));
  const rentOk = /^\d+$/.test(v.rent) && Number(v.rent) > 0;
  const ok = v.title.trim().length >= 3 && rentOk && v.flatType && v.furnishing && v.locality.trim().length >= 2;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!ok) { toast.error("Fill in the title, type, rent, furnishing and locality"); return; }
    setBusy(true);
    const body = {
      title: v.title.trim(), description: v.description.trim(), price: Number(v.rent), category: FLATS, condition: "good",
      negotiable: v.negotiable, images, visibility: user?.profile?.college_id ? v.visibility : "city",
      flatType: v.flatType, deposit: v.deposit ? Number(v.deposit) : null, furnishing: v.furnishing,
      bedrooms: v.bedrooms === "" ? null : Number(v.bedrooms), bathrooms: v.bathrooms === "" ? null : Number(v.bathrooms),
      locality: v.locality.trim(), availableFrom: v.availableFrom || null, preferredTenant: v.preferredTenant, amenities: v.amenities,
    };
    try {
      const r = existing
        ? await api<{ id: string }>(`/products/${existing.id}`, { method: "PUT", body: { ...body, is_active: existing.is_active } })
        : await api<{ id: string }>("/products", { method: "POST", body });
      toast.success(existing ? "Listing updated" : "Your flat is listed");
      navigate(`/product/${r.id}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.errorTitle"));
    } finally { setBusy(false); }
  };

  const chip = (on: boolean) => cn("min-h-10 rounded-full border px-4 text-sm", on && "border-foreground bg-foreground text-background");
  return (
    <form onSubmit={submit} className="min-w-0 space-y-5" noValidate>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t("flats.type")}</legend>
        <div className="flex flex-wrap gap-2">
          {FLAT_TYPES.map((x) => <button key={x} type="button" aria-pressed={v.flatType === x} className={chip(v.flatType === x)} onClick={() => set({ flatType: x })}>{t(`flats.${x}`)}</button>)}
        </div>
        {touched && !v.flatType && <p className="text-xs text-destructive">Choose flat, room or PG</p>}
      </fieldset>
      <label className="block space-y-1.5">
        <span className="text-sm font-medium">Title</span>
        <Input className="h-12 text-base sm:text-sm" maxLength={120} value={v.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. 2BHK near IIIT gate" aria-invalid={touched && v.title.trim().length < 3 ? true : undefined} />
      </label>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <label className="block min-w-0 space-y-1.5">
          <span className="text-sm font-medium">{t("flats.rent")}</span>
          <Input className="h-12 text-base sm:text-sm" inputMode="numeric" value={v.rent} onChange={(e) => set({ rent: e.target.value.replace(/\D/g, "") })} aria-invalid={touched && !rentOk ? true : undefined} />
        </label>
        <label className="block min-w-0 space-y-1.5">
          <span className="text-sm font-medium">{t("flats.deposit")}</span>
          <Input className="h-12 text-base sm:text-sm" inputMode="numeric" value={v.deposit} onChange={(e) => set({ deposit: e.target.value.replace(/\D/g, "") })} />
        </label>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t("flats.furnished")}</legend>
        <div className="flex flex-wrap gap-2">
          {FURNISHING.map((x) => <button key={x} type="button" aria-pressed={v.furnishing === x} className={chip(v.furnishing === x)} onClick={() => set({ furnishing: x })}>{t(`flats.${x}`)}</button>)}
        </div>
      </fieldset>
      <div className="grid min-w-0 grid-cols-2 gap-3">
        <label className="block min-w-0 space-y-1.5">
          <span className="text-sm font-medium">{t("flats.bedrooms")}</span>
          <select className={field} value={v.bedrooms} onChange={(e) => set({ bedrooms: e.target.value })}>
            <option value="">—</option>{[0, 1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label className="block min-w-0 space-y-1.5">
          <span className="text-sm font-medium">{t("flats.bathrooms")}</span>
          <select className={field} value={v.bathrooms} onChange={(e) => set({ bathrooms: e.target.value })}>
            <option value="">—</option>{[0, 1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </div>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <label className="block min-w-0 space-y-1.5">
          <span className="text-sm font-medium">{t("flats.locality")}</span>
          <Input className="h-12 text-base sm:text-sm" maxLength={120} value={v.locality} onChange={(e) => set({ locality: e.target.value })} placeholder={t("flats.localityPlaceholder")} aria-invalid={touched && v.locality.trim().length < 2 ? true : undefined} />
        </label>
        <label className="block min-w-0 space-y-1.5">
          <span className="text-sm font-medium">{t("flats.availableFrom")}</span>
          <input type="date" className={field} value={v.availableFrom} onChange={(e) => set({ availableFrom: e.target.value })} />
        </label>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t("flats.preferredTenant")}</legend>
        <div className="flex flex-wrap gap-2">
          {TENANTS.map((x) => <button key={x} type="button" aria-pressed={v.preferredTenant === x} className={chip(v.preferredTenant === x)} onClick={() => set({ preferredTenant: x })}>{t(`flats.tenant_${x}`)}</button>)}
        </div>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t("flats.amenities")}</legend>
        <div className="flex flex-wrap gap-2">
          {AMENITIES.map((a) => {
            const on = v.amenities.includes(a.id);
            return <button key={a.id} type="button" aria-pressed={on} className={cn(chip(on), "min-h-9 px-3")} onClick={() => set({ amenities: on ? v.amenities.filter((x) => x !== a.id) : [...v.amenities, a.id] })}>{a.label}</button>;
          })}
        </div>
      </fieldset>
      <label className="block space-y-1.5">
        <span className="text-sm font-medium">Description</span>
        <Textarea rows={4} maxLength={5000} value={v.description} onChange={(e) => set({ description: e.target.value })} placeholder="Rules, nearby places, what's included…" />
      </label>
      <div className="space-y-1.5">
        <span className="text-sm font-medium">Photos</span>
        <ImageUpload userId={user?.id || ""} images={images} onImagesChange={setImages} />
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" className="h-4 w-4" checked={v.negotiable} onChange={(e) => set({ negotiable: e.target.checked })} />Rent is negotiable
      </label>
      {user?.profile?.college_id ? (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Who can see it</legend>
          <div className="flex flex-wrap gap-2">
            <button type="button" aria-pressed={v.visibility === "city"} className={chip(v.visibility === "city")} onClick={() => set({ visibility: "city" })}>Everyone in my city</button>
            <button type="button" aria-pressed={v.visibility === "college"} className={chip(v.visibility === "college")} onClick={() => set({ visibility: "college" })}>My college only</button>
          </div>
        </fieldset>
      ) : <p className="text-xs text-muted-foreground">{t("flats.cityWide")}</p>}
      <FlatSafetyTips />
      <Button type="submit" size="lg" className="h-12 w-full" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{existing ? "Save changes" : "Post listing"}</Button>
    </form>
  );
}
