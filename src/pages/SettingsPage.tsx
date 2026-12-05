import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useTheme } from "next-themes";
import { BellRing, Shield, User, Palette, Trash2, ArrowLeft, EyeOff, MessageCircle, FileText, LogOut } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AppShell } from "@/components/shell/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/platform/primitives";
import { CollegeChoiceFields, collegeChoiceError, collegeChoicePayload, emptyCollegeChoice, type CollegeChoice } from "@/components/auth/CollegePicker";
import { PhoneField, isValidIndianMobile } from "@/components/auth/PhoneField";
import { authApi } from "@/lib/api";
import { api, ApiError } from "@/lib/platform/client";
import { useSession } from "@/lib/platform/hooks";
import type { IdentityMode } from "@/lib/platform/types";
import { useI18n, type Locale } from "@/i18n";
import { GoogleSignInButton } from "@/components/GoogleSignInButton";
import { cn } from "@/lib/utils";

interface Prefs { preferences: { type: string; inApp: boolean; push: boolean }[]; push: { configured: boolean; publicKey: string | null } }

const PREF_LABEL: Record<string, string> = {
  dm: "Messages and message requests", reply: "Replies to your posts, comments and chat messages", task: "Freelancing task updates",
  announcement: "Site announcements", event_reminder: "Event reminders", moderation: "Moderation decisions", membership: "Membership",
};

function Section({ id, icon: Icon, title, children }: { id: string; icon: React.ComponentType<{ className?: string }>; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="surface scroll-mt-24 p-6">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><Icon className="h-5 w-5" />{title}</h2>
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  );
}

const urlB64ToUint8 = (b64: string) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};

function PushControl({ prefs }: { prefs: Prefs }) {
  const [state, setState] = useState<"unknown" | "on" | "off" | "denied" | "unsupported">("unknown");
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) { setState("unsupported"); return; }
    if (Notification.permission === "denied") { setState("denied"); return; }
    navigator.serviceWorker.getRegistration("/sw.js").then((reg) => reg?.pushManager.getSubscription()).then((sub) => setState(sub ? "on" : "off")).catch(() => setState("off"));
  }, []);
  if (!prefs.push.configured) return <p className="rounded-2xl bg-muted p-4 text-sm text-muted-foreground">Browser push isn't configured on this server yet. You'll still get in-app notifications.</p>;
  if (state === "unsupported") return <p className="text-sm text-muted-foreground">This browser doesn't support push notifications.</p>;
  if (state === "denied") return <p className="text-sm text-muted-foreground">Notifications are blocked in your browser settings. Allow them for this site to turn push on.</p>;
  // The permission prompt only ever appears after this explicit click — never on page load.
  const enable = async () => {
    try {
      const reg = await navigator.serviceWorker.register("/sw.js");
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setState(perm === "denied" ? "denied" : "off"); return; }
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8(prefs.push.publicKey!) });
      await api("/notifications/push/subscribe", { body: sub.toJSON() });
      setState("on"); toast.success("Push notifications are on for this browser");
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not enable push"); }
  };
  const disable = async () => {
    const reg = await navigator.serviceWorker.getRegistration("/sw.js");
    const sub = await reg?.pushManager.getSubscription();
    if (sub) { await api("/notifications/push/unsubscribe", { body: { endpoint: sub.endpoint } }).catch(() => {}); await sub.unsubscribe(); }
    setState("off"); toast.success("Push notifications turned off");
  };
  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl bg-muted/60 p-4">
      <div><div className="text-sm font-medium">Browser push on this device</div><div className="text-xs text-muted-foreground">{state === "on" ? "On" : "Off"} — you choose which types below.</div></div>
      {state === "on" ? <Button variant="outline" size="sm" onClick={disable}>Turn off</Button> : <Button size="sm" onClick={enable}>Enable push</Button>}
    </div>
  );
}

function GoogleConnect() {
  const qc = useQueryClient();
  const st = useQuery({ queryKey: ["google-status"], queryFn: () => api<{ configured: boolean; connected: boolean }>("/auth/google/status") });
  return (
    <Section id="google" icon={Shield} title="Sign-in methods">
      {st.data?.connected ? (
        <p className="text-sm">Google is connected — you can sign in with Google or your password.</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">Connect the Google account that uses the same email to sign in with one click.</p>
          <GoogleSignInButton divider={false} text="continue_with" onCredential={async (credential) => {
            try { await api("/auth/google/link", { body: { credential } }); toast.success("Google connected"); qc.invalidateQueries({ queryKey: ["google-status"] }); }
            catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not connect Google"); }
          }} />
        </>
      )}
    </Section>
  );
}

function DeleteAccount() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleteContent, setDeleteContent] = useState(false);
  const reauth = useQuery({ queryKey: ["reauth"], queryFn: () => api<{ password: boolean; google: boolean }>("/account/reauth"), enabled: open });

  const run = async (body: Record<string, string>) => {
    setBusy(true);
    try {
      await api("/account", { method: "DELETE", body: { confirm, deleteContent, ...body } });
      localStorage.removeItem("access_token");
      localStorage.removeItem("user");
      qc.clear();
      window.dispatchEvent(new CustomEvent("auth:logout"));
      toast.success("Your account has been deleted.");
      navigate("/", { replace: true });
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not delete your account");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="delete" className="scroll-mt-24 rounded-3xl border border-destructive/30 bg-destructive/5 p-6">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-destructive"><Trash2 className="h-5 w-5" />Delete account</h2>
      <p className="mt-3 text-sm text-muted-foreground">Permanently delete your Unicycle account. This can't be undone.</p>
      <Button variant="destructive" className="mt-4" onClick={() => setOpen(true)}>Delete my account</Button>
      <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setConfirm(""); setPassword(""); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete your account?</DialogTitle>
            <DialogDescription>This is permanent.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div className="rounded-2xl bg-muted/60 p-4">
              <p className="font-medium">Deleted right away</p>
              <p className="mt-1 text-muted-foreground">Your profile (name, photo, college), email and password, your marketplace listings and their photos, aliases, blocks, community memberships, saved posts, wishlist and notifications. Open tasks you posted are cancelled.</p>
            </div>
            <div className="rounded-2xl bg-muted/60 p-4">
              <p className="font-medium">Anonymised, not removed</p>
              <p className="mt-1 text-muted-foreground">Your posts and comments stay but show "Deleted user" instead of your name or alias, so other people's replies stay readable. Your chat and DM messages are erased. Reports you filed stay with moderators.</p>
            </div>
            <label className="flex min-h-11 items-start gap-3">
              <input type="checkbox" className="mt-0.5 h-5 w-5" checked={deleteContent} onChange={(e) => setDeleteContent(e.target.checked)} />
              <span>Also remove my posts and comments from view (they become "[deleted]").</span>
            </label>
            <label className="block space-y-1.5"><span className="font-medium">Type DELETE to confirm</span>
              <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="DELETE" autoComplete="off" aria-label="Type DELETE to confirm" />
            </label>
            <label className="block space-y-1.5"><span className="font-medium">Your password</span>
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" aria-label="Your password" />
            </label>
            {reauth.data?.google && (
              <div>
                <p className="mb-2 text-xs text-muted-foreground">Signed up with Google and never set a password? Confirm with Google instead:</p>
                <GoogleSignInButton divider={false} text="continue_with" disabled={confirm !== "DELETE" || busy} onCredential={(googleCredential) => run({ googleCredential })} />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="destructive" disabled={confirm !== "DELETE" || !password || busy} onClick={() => run({ password })}>{busy ? "Deleting…" : "Delete forever"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

interface MySettingsFull {
  settings: {
    fullName: string; defaultIdentityMode: IdentityMode; dmPrivacy: "everyone" | "nobody"; locale: Locale;
    college: { id: string | null; name: string; isOther?: boolean } | null; city: { id: string | null; name: string } | null;
    collegeChangeCooldownDays: number; nextCollegeChangeAt: string | null; joinedAt: string;
    phoneMasked: string | null; anonAlias: string | null;
  };
}

function ChangeCollege({ s, onDone }: { s: MySettingsFull["settings"]; onDone: () => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<CollegeChoice>(emptyCollegeChoice);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (collegeChoiceError(choice)) { toast.error(t(collegeChoiceError(choice) as string)); return; }
    setBusy(true);
    try {
      await api("/account/college", { method: "PUT", body: collegeChoicePayload(choice) });
      await authApi.getUser();
      window.dispatchEvent(new CustomEvent("auth:login"));
      toast.success(t("settings.collegeChanged"));
      setOpen(false); onDone();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : t("common.errorTitle")); }
    finally { setBusy(false); }
  };
  return (
    <div className="space-y-2">
      <div className="text-sm font-medium">{t("settings.college")}</div>
      <p className="text-sm">{s.college ? `${s.college.name} · ${s.city?.name || ""}` : "—"}</p>
      {s.nextCollegeChangeAt ? (
        <p className="text-xs text-muted-foreground">{t("settings.collegeCooldown", { date: new Date(s.nextCollegeChangeAt).toLocaleDateString() })}</p>
      ) : (
        <Button variant="outline" size="sm" className="min-h-10" onClick={() => setOpen(true)}>{t("settings.changeCollege")}</Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("settings.changeCollege")}</DialogTitle>
            <DialogDescription>Your communities, marketplace and tasks follow your college. You can change it again after {s.collegeChangeCooldownDays} days.</DialogDescription>
          </DialogHeader>
          <CollegeChoiceFields idPrefix="settings-college" value={choice} onChange={setChoice} />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>{t("common.cancel")}</Button>
            <Button disabled={!choice.collegeId || busy} onClick={save}>{t("common.save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** The private mobile number: shown masked; can be replaced (the full number never comes back from the server). */
function ChangePhone({ s, onDone }: { s: MySettingsFull["settings"]; onDone: () => void }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!isValidIndianMobile(phone)) { toast.error(t("phone.invalid")); return; }
    setBusy(true);
    try {
      await api("/account/phone", { method: "PUT", body: { phone } });
      await authApi.getUser();
      toast.success(t("phone.saved"));
      setEditing(false); setPhone(""); onDone();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : t("common.errorTitle")); }
    finally { setBusy(false); }
  };
  return (
    <div className="space-y-2">
      <div className="text-sm font-medium">{t("phone.label")}</div>
      {!editing ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm">{s.phoneMasked ? t("phone.current", { masked: s.phoneMasked }) : "—"}</p>
          <Button variant="outline" size="sm" className="min-h-10" onClick={() => setEditing(true)}>{t("phone.change")}</Button>
        </div>
      ) : (
        <div className="space-y-2">
          <PhoneField id="settings-phone" value={phone} onChange={setPhone} />
          <div className="flex gap-2">
            <Button size="sm" className="min-h-10" disabled={busy} onClick={save}>{t("phone.save")}</Button>
            <Button size="sm" variant="ghost" className="min-h-10" onClick={() => { setEditing(false); setPhone(""); }}>{t("common.cancel")}</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function BlockedList() {
  const { t } = useI18n();
  const q = useQuery({ queryKey: ["me", "blocks"], queryFn: () => api<{ blocks: { token: string; label: string }[] }>("/me/blocks") });
  const unblock = async (token: string) => {
    try { await api(`/me/blocks/${token}`, { method: "DELETE" }); q.refetch(); } catch (e) { toast.error(e instanceof ApiError ? e.message : t("common.errorTitle")); }
  };
  return (
    <div>
      <div className="text-sm font-medium">{t("settings.blocked")}</div>
      {q.data && q.data.blocks.length === 0 && <p className="mt-1 text-sm text-muted-foreground">{t("settings.noBlocked")}</p>}
      <ul className="mt-2 divide-y">
        {q.data?.blocks.map((b) => (
          <li key={b.token} className="flex min-h-12 items-center justify-between gap-2">
            <span className="truncate text-sm">{b.label}</span>
            <Button variant="outline" size="sm" className="min-h-10" onClick={() => unblock(b.token)}>{t("dm.unblock")}</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Choice<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-2 sm:grid-cols-2">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
          className={cn("min-h-11 rounded-xl border-2 px-3 py-2 text-left text-sm", value === o.value ? "border-primary bg-primary/5 font-semibold" : "border-border")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export default function SettingsPage() {
  const { t, locale, setLocale } = useI18n();
  const { theme, setTheme } = useTheme();
  const { isSignedIn } = useSession();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["me", "settings"], queryFn: () => api<MySettingsFull>("/me/settings"), enabled: isSignedIn });
  const prefs = useQuery({ queryKey: ["notification-prefs"], queryFn: () => api<Prefs>("/notifications/preferences"), enabled: isSignedIn });
  const [name, setName] = useState("");
  useEffect(() => { if (q.data) setName(q.data.settings.fullName); }, [q.data]);

  if (!isSignedIn) return <Navigate to="/auth?next=/settings" replace />;

  const save = async (body: Record<string, unknown>) => {
    try {
      await api("/me/settings", { method: "PATCH", body });
      toast.success(t("settings.saved"));
      qc.invalidateQueries({ queryKey: ["me", "settings"] });
      qc.invalidateQueries({ queryKey: ["identity"] });
      if (body.fullName) { await authApi.getUser(); window.dispatchEvent(new CustomEvent("auth:login")); }
    } catch (e) { toast.error(e instanceof ApiError ? e.message : t("common.errorTitle")); }
  };
  const setPref = async (type: string, key: "inApp" | "push", v: boolean) => {
    const list = prefs.data!.preferences.map((p) => (p.type === type ? { ...p, [key]: v } : p));
    qc.setQueryData(["notification-prefs"], { ...prefs.data, preferences: list });
    try { await api("/notifications/preferences", { method: "PUT", body: { preferences: list } }); }
    catch (e) { toast.error(e instanceof ApiError ? e.message : t("common.errorTitle")); prefs.refetch(); }
  };
  const s = q.data?.settings;

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl space-y-5 pb-8">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" className="h-11 w-11" onClick={() => navigate("/me")} aria-label="Back to profile"><ArrowLeft className="h-5 w-5" /></Button>
          <h1 className="display text-3xl">{t("settings.title")}</h1>
        </div>
        {!s && <Skeleton className="h-64 rounded-3xl" />}
        {s && (
          <>
            <Section id="account" icon={User} title={t("settings.account")}>
              <div className="space-y-1.5">
                <label htmlFor="display-name" className="text-sm font-medium">{t("settings.displayName")}</label>
                <div className="flex gap-2">
                  <Input id="display-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className="h-11" />
                  <Button className="min-h-11" disabled={name.trim().length < 2 || name === s.fullName} onClick={() => save({ fullName: name.trim() })}>{t("common.save")}</Button>
                </div>
                <p className="text-xs text-muted-foreground">{t("onboarding.nameHelp")}</p>
              </div>
              <ChangeCollege s={s} onDone={() => q.refetch()} />
              <ChangePhone s={s} onDone={() => q.refetch()} />
            </Section>

            <Section id="identity" icon={EyeOff} title={t("settings.identity")}>
              <p className="text-sm text-muted-foreground">{t("settings.identityHelp")}</p>
              {s.anonAlias && (
                <div className="rounded-xl border bg-muted/40 p-3 text-sm">
                  <div className="font-medium">{t("alias.chip", { name: s.anonAlias })}</div>
                  <p className="mt-1 text-xs text-muted-foreground">{t("alias.permanent")} {t("reveal.note")}</p>
                </div>
              )}
              <Choice label={t("settings.identity")} value={s.defaultIdentityMode} onChange={(v) => save({ defaultIdentityMode: v })}
                options={[{ value: "anonymous", label: t("identity.anonymous") }, { value: "real", label: `${t("identity.realName")} (${s.fullName})` }]} />
              <p className="text-xs text-muted-foreground">{t("identity.guessNote")}</p>
            </Section>

            <Section id="messages" icon={MessageCircle} title={t("settings.dms")}>
              <Choice label={t("settings.dms")} value={s.dmPrivacy} onChange={(v) => save({ dmPrivacy: v })}
                options={[{ value: "everyone", label: t("settings.dmsEveryone") }, { value: "nobody", label: t("settings.dmsNobody") }]} />
            </Section>

            <Section id="appearance" icon={Palette} title={t("settings.appearance")}>
              <div className="space-y-2">
                <div className="text-sm font-medium">{t("settings.theme")}</div>
                <Choice label={t("settings.theme")} value={(theme || "system") as "light" | "dark" | "system"} onChange={setTheme}
                  options={[{ value: "light", label: t("theme.light") }, { value: "dark", label: t("theme.dark") }, { value: "system", label: t("theme.system") }]} />
              </div>
              <div className="space-y-2">
                <div className="text-sm font-medium">{t("settings.language")}</div>
                <Choice label={t("settings.language")} value={locale} onChange={(l) => { setLocale(l); save({ locale: l }); }}
                  options={[{ value: "en", label: t("lang.en") }, { value: "hinglish", label: t("lang.hinglish") }]} />
              </div>
            </Section>

            {prefs.data && (
              <Section id="notifications" icon={BellRing} title={t("settings.notifications")}>
                <PushControl prefs={prefs.data} />
                <ul className="divide-y">
                  {prefs.data.preferences.filter((p) => PREF_LABEL[p.type]).map((p) => (
                    <li key={p.type} className="flex min-h-12 items-center justify-between gap-3 py-2">
                      <span className="text-sm">{PREF_LABEL[p.type]}</span>
                      <span className="flex items-center gap-3 text-xs text-muted-foreground">
                        <label className="flex items-center gap-1.5">In-app <Switch checked={p.inApp} onCheckedChange={(v) => setPref(p.type, "inApp", v)} /></label>
                        {prefs.data.push.configured && <label className="flex items-center gap-1.5">Push <Switch checked={p.push} onCheckedChange={(v) => setPref(p.type, "push", v)} /></label>}
                      </span>
                    </li>
                  ))}
                </ul>
              </Section>
            )}

            <Section id="safety" icon={Shield} title={t("settings.safety")}>
              <p className="text-sm text-muted-foreground">{t("settings.safetyBody")}</p>
              <div className="rounded-2xl bg-muted/60 p-4">
                <div className="text-sm font-medium">{t("settings.meetupTitle")}</div>
                <p className="mt-1 text-sm text-muted-foreground">{t("settings.meetupTips")}</p>
                <Link to="/safety" className="mt-2 inline-block text-sm font-medium underline-offset-4 hover:underline">Safety guide →</Link>
              </div>
              <BlockedList />
            </Section>

            <GoogleConnect />

            <Section id="legal" icon={FileText} title={t("settings.legal")}>
              <ul className="grid gap-2 sm:grid-cols-3">
                {[["/privacy", t("settings.privacy")], ["/disclaimer", t("settings.disclaimer")], ["/terms", t("settings.terms")]].map(([to, label]) => (
                  <li key={to}><Link to={to} className="flex min-h-11 items-center rounded-xl border px-3 text-sm hover:bg-muted">{label}</Link></li>
                ))}
              </ul>
            </Section>

            <DeleteAccount />

            <Button variant="outline" size="lg" className="min-h-12 w-full" onClick={async () => { await authApi.signOut(); navigate("/", { replace: true }); }}>
              <LogOut className="h-4 w-4" />{t("settings.signOut")}
            </Button>
          </>
        )}
      </div>
    </AppShell>
  );
}
