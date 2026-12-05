import { useEffect, useState, type FormEvent } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Logo } from "@/components/shell/Brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CollegeChoiceFields, collegeChoiceError, collegeChoicePayload, emptyCollegeChoice, type CollegeChoice } from "@/components/auth/CollegePicker";
import { PhoneField, isValidIndianMobile } from "@/components/auth/PhoneField";
import { ConsentCheckbox } from "./AuthPage";
import { authApi } from "@/lib/api";
import { useSession } from "@/lib/platform/hooks";
import { useI18n } from "@/i18n";

/**
 * Mandatory onboarding (the API answers 403 ONBOARDING_REQUIRED until this is done):
 *  - new Google sign-ins: name + mobile number + college (listed or "Other") + consent
 *  - existing users missing something (round 3: usually the mobile number): a blocking "Complete your profile"
 *    screen that asks only for what is missing; their college is kept.
 */
export default function OnboardingPage() {
  const { t } = useI18n();
  const { user } = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const rawNext = params.get("next") || "";
  const nextPath = rawNext.startsWith("/") && !rawNext.startsWith("//") && !rawNext.startsWith("/onboarding") ? rawNext : "/home";
  const [fullName, setFullName] = useState(user?.profile?.full_name || "");
  const [college, setCollege] = useState<CollegeChoice>(emptyCollegeChoice);
  const [phone, setPhone] = useState("");
  // Older sessions have no `missing`: ask for everything.
  const missing = user?.missing || ["phone", "college", "profile"];
  const needCollege = missing.includes("college");
  const needPhone = missing.includes("phone");
  const isExisting = !needCollege && Boolean(user?.profile?.college);
  const [consent, setConsent] = useState(false);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (user?.profile?.full_name && !fullName) setFullName(user.profile.full_name); }, [user, fullName]);

  if (!user) return <Navigate to="/auth" replace />;
  if (user.onboarded) return <Navigate to={nextPath} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (fullName.trim().length < 2) { toast.error("Enter your name"); return; }
    if (needPhone && !isValidIndianMobile(phone)) { toast.error(t("phone.invalid")); return; }
    if (needCollege && collegeChoiceError(college)) { toast.error(t(collegeChoiceError(college) as string)); return; }
    if (!consent) { toast.error(t("auth.consentRequired")); return; }
    setBusy(true);
    try {
      await authApi.completeOnboarding({
        fullName: fullName.trim(), ...(needPhone ? { phone } : {}), ...(needCollege ? collegeChoicePayload(college) : {}), consent: "true",
      });
      toast.success("You're all set!");
      navigate(nextPath, { replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save your details");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-background">
      <header className="flex h-16 items-center px-4"><Logo /></header>
      <main id="main" className="mx-auto w-full max-w-md px-4 pb-16 pt-4">
        <h1 className="font-display text-3xl font-semibold tracking-tight">{isExisting ? t("complete.title") : t("onboarding.title")}</h1>
        <p className="mt-1 text-muted-foreground">{isExisting ? (needPhone ? t("complete.phoneWhy") : t("complete.subtitle")) : t("onboarding.subtitle")}</p>
        <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="ob-name">{t("onboarding.name")}</Label>
            <Input id="ob-name" className="h-12 text-base sm:text-sm" value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" aria-invalid={touched && fullName.trim().length < 2 ? true : undefined} />
            <p className="text-xs text-muted-foreground">{t("onboarding.nameHelp")}</p>
          </div>
          {needPhone && <PhoneField id="ob-phone" value={phone} onChange={setPhone} invalid={touched && !isValidIndianMobile(phone)} />}
          {needCollege && <CollegeChoiceFields idPrefix="ob-college" value={college} onChange={setCollege} touched={touched} />}
          {isExisting && <p className="text-sm text-muted-foreground">{t("auth.college")}: <span className="font-medium text-foreground">{user.profile.college}</span></p>}
          <ConsentCheckbox checked={consent} onChange={setConsent} invalid={touched && !consent} />
          <Button type="submit" size="lg" className="h-12 w-full" disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}{t("onboarding.submit")}
          </Button>
          <Button type="button" variant="ghost" className="h-11 w-full" onClick={async () => { await authApi.signOut(); navigate("/"); }}>
            {t("onboarding.signOut")}
          </Button>
        </form>
      </main>
    </div>
  );
}
