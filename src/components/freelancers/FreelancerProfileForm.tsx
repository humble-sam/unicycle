import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, Trash2, UserRoundPlus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { IdentityToggle } from "@/components/identity/Identity";
import { ErrorState, Skeleton } from "@/components/platform/primitives";
import { useMySettings } from "@/components/dm/StartChatButton";
import { useTaskMeta } from "@/components/tasks/TaskCard";
import { SkillsInput } from "./SkillsInput";
import { ApiError } from "@/lib/platform/client";
import { freelancersApi, type FreelancerInput, type FreelancerProfile } from "@/lib/platform/freelancers";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

const toInput = (p: FreelancerProfile | null, defaultMode: FreelancerInput["identityMode"]): FreelancerInput => ({
  headline: p?.headline || "", bio: p?.bio || "", skills: p?.skills || [], categories: p?.categories.map((c) => c.slug) || [],
  rateType: p?.rate.type || "project", rateMin: p?.rate.min ?? null, rateMax: p?.rate.max ?? null,
  availability: p?.availability || "available", experience: p?.experience || "student", portfolioLinks: p?.portfolioLinks || [],
  identityMode: p?.identityMode || defaultMode, isPublished: p ? p.isPublished : true,
});

const numOrNull = (v: string) => (v.replace(/\D/g, "") === "" ? null : Number(v.replace(/\D/g, "")));

/** "My profile" tab: create, edit, hide and delete my (single) freelancer profile. */
export function FreelancerProfileForm() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const meta = useTaskMeta();
  const settings = useMySettings();
  const mine = useQuery({ queryKey: ["freelancers", "me"], queryFn: freelancersApi.mine });
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<FreelancerInput | null>(null);
  useEffect(() => { if (mine.data && !form) setForm(toInput(mine.data.profile, mine.data.defaultIdentityMode)); }, [mine.data, form]);

  const save = useMutation({
    mutationFn: (input: FreelancerInput) => freelancersApi.save(input),
    onSuccess: (r) => {
      toast.success(t("freelancers.saved"));
      qc.invalidateQueries({ queryKey: ["freelancers"] });
      setForm(toInput(r.profile, r.profile.identityMode));
      setEditing(false);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t("common.errorTitle")),
  });
  const del = useMutation({
    mutationFn: freelancersApi.remove,
    onSuccess: () => { toast.success(t("freelancers.deleted")); setForm(null); qc.invalidateQueries({ queryKey: ["freelancers"] }); setEditing(false); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t("common.errorTitle")),
  });

  if (mine.isLoading || !form) return mine.isError ? <ErrorState error={mine.error} onRetry={() => mine.refetch()} /> : <Skeleton className="h-64 rounded-2xl" />;
  const profile = mine.data?.profile || null;

  if (!profile && !editing) {
    return (
      <div className="surface space-y-3 p-5 text-center">
        <UserRoundPlus className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
        <h2 className="text-lg font-semibold">{t("freelancers.createTitle")}</h2>
        <p className="text-sm text-muted-foreground">{t("freelancers.createBody")}</p>
        <Button className="min-h-11" onClick={() => setEditing(true)}>{t("freelancers.create")}</Button>
      </div>
    );
  }

  if (profile && !editing) {
    return (
      <div className="surface min-w-0 space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", profile.status === "published" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200" : profile.status === "removed" ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground")}>
            {t(`freelancers.${profile.status}`)}
          </span>
          {profile.removedReason && <span className="text-xs text-muted-foreground">{profile.removedReason}</span>}
        </div>
        <h2 className="break-words text-lg font-semibold">{profile.headline}</h2>
        <div className="flex flex-wrap gap-1.5">{profile.skills.map((s) => <span key={s} className="pill">{s}</span>)}</div>
        <div className="flex flex-wrap gap-2">
          <Button className="min-h-11" onClick={() => setEditing(true)}>{t("freelancers.edit")}</Button>
          <Button asChild variant="outline" className="min-h-11"><Link to={`/freelancing/f/${profile.id}`}>{t("freelancers.back")} →</Link></Button>
        </div>
      </div>
    );
  }

  const set = <K extends keyof FreelancerInput>(k: K, v: FreelancerInput[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const field = "space-y-1.5";
  const label = "text-sm font-medium";
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    save.mutate({ ...form, portfolioLinks: form.portfolioLinks.map((l) => l.trim()).filter(Boolean), bio: form.bio?.trim() || null });
  };

  return (
    <form onSubmit={submit} className="surface min-w-0 space-y-4 p-4" noValidate>
      <p className="rounded-xl bg-muted/50 p-3 text-xs text-muted-foreground">{t("freelancers.form.noContact")}</p>
      <div className={field}>
        <label htmlFor="fp-headline" className={label}>{t("freelancers.form.headline")}</label>
        <Input id="fp-headline" value={form.headline} maxLength={120} placeholder={t("freelancers.form.headlineHint")} onChange={(e) => set("headline", e.target.value)} required />
      </div>
      <div className={field}>
        <label htmlFor="fp-bio" className={label}>{t("freelancers.form.bio")}</label>
        <Textarea id="fp-bio" value={form.bio || ""} maxLength={2000} rows={4} onChange={(e) => set("bio", e.target.value)} />
      </div>
      <div className={field}>
        <label htmlFor="fp-skills" className={label}>{t("freelancers.form.skills")}</label>
        <SkillsInput id="fp-skills" value={form.skills} onChange={(v) => set("skills", v)} placeholder={t("freelancers.form.skillsAdd")} />
      </div>
      <fieldset className={field}>
        <legend className={label}>{t("freelancers.form.categories")}</legend>
        <div className="flex flex-wrap gap-1.5">
          {meta.data?.categories.map((c) => {
            const on = form.categories.includes(c.slug);
            return (
              <button key={c.slug} type="button" aria-pressed={on} onClick={() => set("categories", on ? form.categories.filter((x) => x !== c.slug) : [...form.categories, c.slug])}
                className={cn("min-h-9 rounded-full border px-3 text-xs", on && "border-foreground bg-foreground text-background")}>{c.name}</button>
            );
          })}
        </div>
      </fieldset>
      <fieldset className={field}>
        <legend className={label}>{t("freelancers.form.rateType")}</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <select aria-label={t("freelancers.form.rateType")} value={form.rateType} onChange={(e) => set("rateType", e.target.value as FreelancerInput["rateType"])} className="col-span-2 h-10 rounded-md border bg-background px-3 text-sm">
            <option value="project">{t("freelancers.form.project")}</option>
            <option value="hour">{t("freelancers.form.hour")}</option>
          </select>
          <Input aria-label={t("freelancers.form.rateMin")} placeholder={t("freelancers.form.rateMin")} inputMode="numeric" value={form.rateMin ?? ""} onChange={(e) => set("rateMin", numOrNull(e.target.value))} />
          <Input aria-label={t("freelancers.form.rateMax")} placeholder={t("freelancers.form.rateMax")} inputMode="numeric" value={form.rateMax ?? ""} onChange={(e) => set("rateMax", numOrNull(e.target.value))} />
        </div>
      </fieldset>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className={field}>
          <label htmlFor="fp-avail" className={label}>{t("freelancers.form.availability")}</label>
          <select id="fp-avail" value={form.availability} onChange={(e) => set("availability", e.target.value as FreelancerInput["availability"])} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
            <option value="available">{t("freelancers.available")}</option>
            <option value="busy">{t("freelancers.busy")}</option>
          </select>
        </div>
        <div className={field}>
          <label htmlFor="fp-exp" className={label}>{t("freelancers.form.experience")}</label>
          <select id="fp-exp" value={form.experience} onChange={(e) => set("experience", e.target.value as FreelancerInput["experience"])} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
            {(["student", "beginner", "intermediate", "experienced"] as const).map((x) => <option key={x} value={x}>{t(`freelancers.experience.${x}`)}</option>)}
          </select>
        </div>
      </div>
      <fieldset className={field}>
        <legend className={label}>{t("freelancers.form.links")}</legend>
        {form.portfolioLinks.map((l, i) => (
          <div key={i} className="flex min-w-0 gap-2">
            <Input type="url" inputMode="url" value={l} placeholder="https://" className="min-w-0 flex-1" aria-label={`${t("freelancers.portfolio")} ${i + 1}`}
              onChange={(e) => set("portfolioLinks", form.portfolioLinks.map((x, j) => (j === i ? e.target.value : x)))} />
            <Button type="button" variant="ghost" size="icon" aria-label="Remove link" onClick={() => set("portfolioLinks", form.portfolioLinks.filter((_, j) => j !== i))}><X className="h-4 w-4" /></Button>
          </div>
        ))}
        {form.portfolioLinks.length < 5 && (
          <Button type="button" variant="outline" size="sm" onClick={() => set("portfolioLinks", [...form.portfolioLinks, ""])}><Plus className="h-4 w-4" />{t("freelancers.form.addLink")}</Button>
        )}
      </fieldset>
      <div className={field}>
        <span className={label}>{t("freelancers.form.identity")}</span>
        <IdentityToggle mode={form.identityMode} onChange={(m) => set("identityMode", m)} verb="post" alias={mine.data?.alias} displayName={settings.data?.settings.fullName} />
      </div>
      <label className="flex min-h-11 items-center justify-between gap-3 text-sm">
        <span>{t("freelancers.visibility")}</span>
        <Switch checked={form.isPublished} onCheckedChange={(v) => set("isPublished", v)} />
      </label>
      <p className="text-xs text-muted-foreground">{t("freelancers.noPayments")}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="min-h-11" disabled={save.isPending || form.headline.trim().length < 5 || !form.skills.length}>
          {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}{profile ? t("freelancers.save") : t("freelancers.create")}
        </Button>
        <Button type="button" variant="ghost" className="min-h-11" onClick={() => { setEditing(false); setForm(toInput(profile, mine.data?.defaultIdentityMode || "anonymous")); }}>{t("common.cancel")}</Button>
        {profile && (
          <Button type="button" variant="ghost" className="min-h-11 text-destructive sm:ml-auto" disabled={del.isPending}
            onClick={() => { if (window.confirm(t("freelancers.deleteConfirm"))) del.mutate(); }}>
            <Trash2 className="h-4 w-4" />{t("freelancers.delete")}
          </Button>
        )}
      </div>
    </form>
  );
}
