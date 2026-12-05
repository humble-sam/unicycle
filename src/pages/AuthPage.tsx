import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import Header from "@/components/Header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { GoogleSignInButton } from "@/components/GoogleSignInButton";
import { CollegeChoiceFields, collegeChoiceError, collegeChoicePayload, emptyCollegeChoice, type CollegeChoice } from "@/components/auth/CollegePicker";
import { PhoneField, isValidIndianMobile } from "@/components/auth/PhoneField";
import { authApi } from "@/lib/api";
import { useI18n } from "@/i18n";

/** "I agree to the Privacy Policy and Disclaimer" — required at signup and onboarding (stored with a version). */
export function ConsentCheckbox({ checked, onChange, invalid }: { checked: boolean; onChange: (v: boolean) => void; invalid?: boolean }) {
  const { t } = useI18n();
  const parts = t("auth.consent").split(/(\{privacy\}|\{disclaimer\})/);
  const render: ReactNode[] = parts.map((p, i) => {
    if (p === "{privacy}") return <Link key={i} to="/privacy" target="_blank" className="font-medium underline">{t("auth.privacy")}</Link>;
    if (p === "{disclaimer}") return <Link key={i} to="/disclaimer" target="_blank" className="font-medium underline">{t("auth.disclaimer")}</Link>;
    return <span key={i}>{p}</span>;
  });
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-primary" aria-invalid={invalid || undefined} />
      <span className={invalid ? "text-destructive" : "text-muted-foreground"}>{render}</span>
    </label>
  );
}

const API = import.meta.env.VITE_API_URL || (import.meta.env.PROD ? "/api" : "http://localhost:3000/api");

const AuthPage = () => {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  // Only same-site relative paths are allowed as post-login destinations (no open redirects).
  const rawNext = params.get("next") || "";
  const nextPath = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/home";
  const [isLogin, setIsLogin] = useState(params.get("mode") !== "signup");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ fullName: "", email: "", password: "", phone: "" });
  const [college, setCollege] = useState<CollegeChoice>(emptyCollegeChoice);
  const [consent, setConsent] = useState(false);
  const [touched, setTouched] = useState(false);
  const [flags, setFlags] = useState({ registration: true, login: true });

  useEffect(() => { if (authApi.getSession()) navigate(nextPath, { replace: true }); }, [navigate, nextPath]);
  useEffect(() => {
    fetch(`${API}/admin/settings/public/status`).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (d) setFlags({ registration: d.registration_enabled !== false, login: d.login_enabled !== false });
    }).catch(() => {});
  }, []);

  const afterAuth = (onboarded: boolean | undefined) => {
    if (onboarded === false) navigate(`/onboarding?next=${encodeURIComponent(nextPath)}`, { replace: true });
    else navigate(nextPath, { replace: true });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!form.email || form.password.length < 6) { toast.error("Enter your email and a password of at least 6 characters"); return; }
    if (!isLogin && !form.fullName.trim()) { toast.error("Enter your name"); return; }
    if (!isLogin && !isValidIndianMobile(form.phone)) { toast.error(t("phone.invalid")); return; }
    if (!isLogin && collegeChoiceError(college)) { toast.error(t(collegeChoiceError(college) as string)); return; }
    if (!isLogin && !consent) { toast.error(t("auth.consentRequired")); return; }
    setBusy(true);
    try {
      if (isLogin) {
        const r = await authApi.signIn(form.email, form.password);
        toast.success("Welcome back!");
        afterAuth(r.user?.onboarded);
      } else {
        await authApi.signUp({ email: form.email, password: form.password, fullName: form.fullName.trim(), phone: form.phone, ...collegeChoicePayload(college), consent: "true" });
        toast.success("Welcome to Unicycle!");
        navigate(nextPath, { replace: true });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  const disabled = isLogin ? !flags.login : !flags.registration;

  return (
    <div className="min-h-[100dvh] bg-background">
      <Header />
      <main id="main" className="mx-auto w-full max-w-md px-4 pb-16 pt-6 sm:pt-12">
        <h1 className="font-display text-3xl font-semibold tracking-tight">{isLogin ? "Welcome back" : "Join Unicycle"}</h1>
        <p className="mt-1 text-muted-foreground">{isLogin ? "Sign in to your campus." : "Your college, your city, your people."}</p>

        {disabled && (
          <Alert className="mt-4"><AlertDescription>{isLogin ? "Sign-in is temporarily disabled." : "New registrations are currently closed."}</AlertDescription></Alert>
        )}

        <div className="mt-6">
          <GoogleSignInButton
            disabled={busy || disabled}
            text={isLogin ? "signin_with" : "signup_with"}
            onCredential={async (credential) => {
              setBusy(true);
              try {
                const r = await authApi.googleSignIn(credential);
                if (r.needsOnboarding) toast.success(r.isNew ? "Welcome! Add your college and mobile number to finish." : "Complete your profile to continue.");
                afterAuth(!r.needsOnboarding);
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Google sign-in failed");
              } finally {
                setBusy(false);
              }
            }}
          />
        </div>

        <form onSubmit={submit} className="mt-4 space-y-4" noValidate>
          {!isLogin && (
            <div className="space-y-1.5">
              <Label htmlFor="fullName">{t("onboarding.name")}</Label>
              <Input id="fullName" autoComplete="name" className="h-12 text-base sm:text-sm" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} aria-invalid={touched && !form.fullName.trim() ? true : undefined} />
              <p className="text-xs text-muted-foreground">{t("onboarding.nameHelp")}</p>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" autoComplete="email" inputMode="email" className="h-12 text-base sm:text-sm" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="password">Password</Label>
            <Input id="password" type="password" autoComplete={isLogin ? "current-password" : "new-password"} className="h-12 text-base sm:text-sm" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </div>
          {!isLogin && (
            <>
              <PhoneField id="phone" value={form.phone} onChange={(phone) => setForm({ ...form, phone })} invalid={touched && !isValidIndianMobile(form.phone)} />
              <CollegeChoiceFields idPrefix="college" value={college} onChange={setCollege} touched={touched} />
              <ConsentCheckbox checked={consent} onChange={setConsent} invalid={touched && !consent} />
            </>
          )}
          <Button type="submit" size="lg" className="h-12 w-full" disabled={busy || disabled}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}{isLogin ? t("nav.signIn") : t("nav.join")}
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          {isLogin ? "New here?" : "Already have an account?"}{" "}
          <button type="button" className="min-h-11 font-semibold text-foreground underline-offset-4 hover:underline" onClick={() => { setIsLogin(!isLogin); setTouched(false); }}>
            {isLogin ? t("nav.join") : t("nav.signIn")}
          </button>
        </p>
      </main>
    </div>
  );
};

export default AuthPage;
