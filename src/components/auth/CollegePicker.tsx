import { useMemo, useRef, useState, useEffect, useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronsUpDown, Search } from "lucide-react";
import { useI18n } from "@/i18n";
import { api } from "@/lib/platform/client";
import type { CollegeGroup } from "@/lib/platform/types";
import { cn } from "@/lib/utils";

export interface CollegesResponse { cities: CollegeGroup[]; otherCities?: { id: string; name: string }[]; allowOther?: boolean }
export function useColleges() {
  return useQuery({ queryKey: ["colleges"], queryFn: () => api<CollegesResponse>("/colleges"), staleTime: 10 * 60 * 1000 });
}

export const OTHER = "other";

/**
 * Searchable college dropdown grouped by city (only supported cities). Required at signup and onboarding; the
 * user's city is derived from the college server-side. Round 3: the last option is "Other" (value "other"), which
 * reveals a free-text college name and a city choice (see CollegeChoiceFields).
 */
export function CollegePicker({ value, onChange, invalid, id }: { value: string; onChange: (id: string) => void; invalid?: boolean; id?: string }) {
  const { t } = useI18n();
  const { data, isLoading } = useColleges();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const listId = useId();

  const selected = useMemo(() => {
    for (const city of data?.cities || []) {
      const c = city.colleges.find((x) => x.id === value);
      if (c) return { ...c, city: city.name };
    }
    return null;
  }, [data, value]);

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.cities || [])
      .map((city) => ({ ...city, colleges: city.colleges.filter((c) => !needle || c.name.toLowerCase().includes(needle) || city.name.toLowerCase().includes(needle)) }))
      .filter((g) => g.colleges.length);
  }, [data, q]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  return (
    <div ref={box} className="relative">
      <button
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-invalid={invalid || undefined}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex h-12 w-full items-center gap-2 rounded-xl border bg-background px-3 text-left text-base sm:text-sm",
          invalid ? "border-destructive" : "border-input",
        )}
      >
        <span className={cn("flex-1 truncate", !selected && "text-muted-foreground")}>
          {value === OTHER ? t("other.option") : selected ? `${selected.name} · ${selected.city}` : isLoading ? t("common.loading") : t("auth.collegePlaceholder")}
        </span>
        <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
      {open && (
        <div className="absolute z-50 mt-1 w-full overflow-hidden rounded-xl border bg-popover shadow-lg">
          <div className="flex items-center gap-2 border-b px-3">
            <Search className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("auth.collegePlaceholder")}
              aria-label={t("auth.collegePlaceholder")}
              className="h-11 w-full bg-transparent text-base outline-none sm:text-sm"
            />
          </div>
          <ul id={listId} role="listbox" className="max-h-72 overflow-y-auto py-1">
            {groups.map((g) => (
              <li key={g.id} role="presentation">
                <div className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{g.name}</div>
                <ul role="group" aria-label={g.name}>
                  {g.colleges.map((c) => (
                    <li key={c.id} role="option" aria-selected={c.id === value}>
                      <button
                        type="button"
                        onClick={() => { onChange(c.id); setOpen(false); setQ(""); }}
                        className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted"
                      >
                        <Check className={cn("h-4 w-4 shrink-0", c.id === value ? "opacity-100" : "opacity-0")} aria-hidden="true" />
                        {c.name}
                      </button>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
            {!isLoading && groups.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground">{t("auth.collegeMissing")}</li>}
            {!isLoading && (
              <li role="option" aria-selected={value === OTHER} className="border-t">
                <button
                  type="button"
                  onClick={() => { onChange(OTHER); setOpen(false); setQ(""); }}
                  className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium hover:bg-muted"
                >
                  <Check className={cn("h-4 w-4 shrink-0", value === OTHER ? "opacity-100" : "opacity-0")} aria-hidden="true" />
                  {t("other.option")}
                </button>
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

export interface CollegeChoice { collegeId: string; collegeOtherName: string; cityId: string; cityOtherName: string }
export const emptyCollegeChoice: CollegeChoice = { collegeId: "", collegeOtherName: "", cityId: "", cityOtherName: "" };

/** First problem with a choice (i18n key) or null. Mirrors the server's resolveChoice(). */
export function collegeChoiceError(c: CollegeChoice): string | null {
  if (!c.collegeId) return "auth.collegePlaceholder";
  if (c.collegeId !== OTHER) return null;
  if (c.collegeOtherName.trim().length < 3) return "other.nameRequired";
  if (!c.cityId) return "other.cityRequired";
  if (c.cityId === OTHER && c.cityOtherName.trim().length < 2) return "other.cityRequired";
  return null;
}

/** Request body fields for signup / onboarding / college change. */
export function collegeChoicePayload(c: CollegeChoice) {
  if (c.collegeId !== OTHER) return { collegeId: c.collegeId };
  return {
    collegeId: OTHER, collegeOtherName: c.collegeOtherName.trim(), cityId: c.cityId,
    ...(c.cityId === OTHER ? { cityOtherName: c.cityOtherName.trim() } : {}),
  };
}

/** College dropdown + (for "Other") college name and city fields. */
export function CollegeChoiceFields({ idPrefix = "college", value, onChange, touched }: {
  idPrefix?: string; value: CollegeChoice; onChange: (v: CollegeChoice) => void; touched?: boolean;
}) {
  const { t } = useI18n();
  const { data } = useColleges();
  const err = touched ? collegeChoiceError(value) : null;
  const isOther = value.collegeId === OTHER;
  const fieldCls = (bad: boolean) => cn("h-12 w-full min-w-0 rounded-xl border bg-background px-3 text-base sm:text-sm", bad ? "border-destructive" : "border-input");
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <label htmlFor={idPrefix} className="text-sm font-medium leading-none">{t("auth.college")}</label>
        <CollegePicker id={idPrefix} value={value.collegeId} onChange={(collegeId) => onChange({ ...value, collegeId })} invalid={err === "auth.collegePlaceholder"} />
        {!isOther && <p className="text-xs text-muted-foreground">{t("auth.collegeHelp")}</p>}
      </div>
      {isOther && (
        <div className="space-y-3 rounded-xl border border-dashed p-3">
          <div className="space-y-1.5">
            <label htmlFor={`${idPrefix}-other-name`} className="text-sm font-medium leading-none">{t("other.collegeName")}</label>
            <input id={`${idPrefix}-other-name`} className={fieldCls(err === "other.nameRequired")} maxLength={120} autoComplete="organization"
              placeholder={t("other.collegeNamePlaceholder")} value={value.collegeOtherName}
              onChange={(e) => onChange({ ...value, collegeOtherName: e.target.value.replace(/[<>]/g, "") })} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`${idPrefix}-other-city`} className="text-sm font-medium leading-none">{t("other.city")}</label>
            <select id={`${idPrefix}-other-city`} className={fieldCls(err === "other.cityRequired" && !value.cityId)} value={value.cityId}
              onChange={(e) => onChange({ ...value, cityId: e.target.value })}>
              <option value="">{t("other.cityPlaceholder")}</option>
              {(data?.otherCities || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              <option value={OTHER}>{t("other.otherCity")}</option>
            </select>
          </div>
          {value.cityId === OTHER && (
            <div className="space-y-1.5">
              <label htmlFor={`${idPrefix}-other-city-name`} className="text-sm font-medium leading-none">{t("other.otherCityName")}</label>
              <input id={`${idPrefix}-other-city-name`} className={fieldCls(err === "other.cityRequired")} maxLength={80} autoComplete="address-level2"
                value={value.cityOtherName} onChange={(e) => onChange({ ...value, cityOtherName: e.target.value.replace(/[<>]/g, "") })} />
            </div>
          )}
          <p className="text-xs text-muted-foreground">{t("other.help")}</p>
        </div>
      )}
      {err && err !== "auth.collegePlaceholder" && <p className="text-xs text-destructive">{t(err)}</p>}
    </div>
  );
}
