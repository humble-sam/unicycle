import { useEffect, useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Loader2, ShieldAlert, Info } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { IdentityToggle } from "@/components/identity/Identity";
import { useMySettings } from "@/components/dm/StartChatButton";
import { useTaskMeta } from "@/components/tasks/TaskCard";
import { api, ApiError } from "@/lib/platform/client";
import { useSession } from "@/lib/platform/hooks";
import { useI18n } from "@/i18n";
import type { IdentityMode, Task } from "@/lib/platform/types";

export default function NewTaskPage() {
  const { isSignedIn } = useSession();
  const { t } = useI18n();
  const navigate = useNavigate();
  const meta = useTaskMeta();
  const settings = useMySettings();
  const [form, setForm] = useState({ title: "", description: "", categorySlug: "", budget: "", deadline: "", urgent: false });
  const [mode, setMode] = useState<IdentityMode>("anonymous");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (settings.data) setMode(settings.data.settings.defaultIdentityMode); }, [settings.data]);
  if (!isSignedIn) return <Navigate to="/auth?next=/freelancing/new" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ task: Task }>("/tasks", {
        body: { title: form.title.trim(), description: form.description.trim(), categorySlug: form.categorySlug, budget: Number(form.budget), deadline: form.deadline || null, urgent: form.urgent, mode },
      });
      toast.success("Task posted");
      navigate(`/freelancing/${r.task.id}`, { replace: true });
    } catch (err) { toast.error(err instanceof ApiError ? err.message : t("common.errorTitle")); }
    finally { setBusy(false); }
  };
  const valid = form.title.trim().length >= 5 && form.description.trim().length >= 10 && form.categorySlug && Number(form.budget) >= 1;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <AppShell>
      <form onSubmit={submit} className="mx-auto max-w-2xl space-y-4 pb-10">
        <h1 className="display text-3xl">{t("tasks.post")}</h1>
        <section className="surface space-y-4 p-4 sm:p-5">
          <label className="block space-y-1.5"><span className="text-sm font-medium">{t("tasks.form.title")}</span>
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={160} className="h-12 text-base sm:text-sm" placeholder="e.g. Edit a 30-second reel" /></label>
          <label className="block space-y-1.5"><span className="text-sm font-medium">{t("tasks.form.description")}</span>
            <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={5000} className="min-h-[140px] text-base sm:text-sm" /></label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5"><span className="text-sm font-medium">{t("tasks.form.category")}</span>
              <select value={form.categorySlug} onChange={(e) => setForm({ ...form, categorySlug: e.target.value })} className="h-12 w-full rounded-xl border bg-card px-3 text-base sm:text-sm">
                <option value="">—</option>
                {meta.data?.categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
              </select></label>
            <label className="block space-y-1.5"><span className="text-sm font-medium">{t("tasks.form.budget")}</span>
              <Input value={form.budget} onChange={(e) => setForm({ ...form, budget: e.target.value.replace(/\D/g, "").slice(0, 7) })} inputMode="numeric" placeholder="200" className="h-12 text-base sm:text-sm" /></label>
            <label className="block space-y-1.5"><span className="text-sm font-medium">{t("tasks.form.deadline")}</span>
              <Input type="date" min={today} value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} className="h-12 text-base sm:text-sm" /></label>
            <label className="flex min-h-12 items-center justify-between gap-3 rounded-xl border px-3 sm:mt-7">
              <span className="text-sm font-medium">{t("tasks.form.urgent")}</span>
              <Switch checked={form.urgent} onCheckedChange={(v) => setForm({ ...form, urgent: v })} />
            </label>
          </div>
        </section>

        <IdentityToggle mode={mode} onChange={setMode} verb="task" alias="a task alias" displayName={settings.data?.settings.fullName} />
        <p className="text-xs text-muted-foreground">{t("identity.immutable")}</p>

        {meta.data && meta.data.rules.length > 0 && (
          <section className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
            <h2 className="flex items-center gap-2 font-semibold"><ShieldAlert className="h-4 w-4" aria-hidden="true" />{t("tasks.rules")}</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">{meta.data.rules.map((r) => <li key={r}>{r}</li>)}</ul>
          </section>
        )}
        <p className="flex gap-2 text-xs text-muted-foreground"><Info className="h-4 w-4 shrink-0" aria-hidden="true" />{t("tasks.noPayments")}</p>
        <Button type="submit" size="lg" className="min-h-12 w-full" disabled={!valid || busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{t("tasks.form.submit")}</Button>
      </form>
    </AppShell>
  );
}
