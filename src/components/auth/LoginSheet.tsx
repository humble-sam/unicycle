import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { useSession } from "@/lib/platform/hooks";

/**
 * Guest login bottom sheet. Any action that needs an account calls `requireAuth(intent?)`: signed-in users get
 * `true` back; guests see the sheet and come back to the same page after signing in (`next`), where an optional
 * `intent` query param (e.g. "join:mba-zone") lets the page resume the action.
 */
interface LoginSheetValue { requireAuth: (intent?: string) => boolean; openSheet: (intent?: string) => void }
const Ctx = createContext<LoginSheetValue | null>(null);

export function LoginSheetProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { pathname, search } = useLocation();
  const { isSignedIn } = useSession();
  const [open, setOpen] = useState(false);
  const [intent, setIntent] = useState<string | undefined>();

  const openSheet = useCallback((i?: string) => { setIntent(i); setOpen(true); }, []);
  const requireAuth = useCallback((i?: string) => {
    if (isSignedIn) return true;
    openSheet(i);
    return false;
  }, [isSignedIn, openSheet]);

  const params = new URLSearchParams(search);
  params.delete("intent");
  if (intent) params.set("intent", intent);
  const back = `${pathname}${params.toString() ? `?${params}` : ""}`;
  const next = encodeURIComponent(back);
  const value = useMemo(() => ({ requireAuth, openSheet }), [requireAuth, openSheet]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="rounded-t-3xl pb-[calc(1.5rem+var(--safe-bottom,env(safe-area-inset-bottom,0px)))]">
          <SheetHeader className="text-left">
            <SheetTitle>{t("auth.sheetTitle")}</SheetTitle>
            <SheetDescription>{t("auth.sheetBody")}</SheetDescription>
          </SheetHeader>
          <div className="mt-5 grid gap-2 sm:grid-cols-2">
            <Button asChild size="lg" className="h-12"><Link to={`/auth?mode=signup&next=${next}`} onClick={() => setOpen(false)}>{t("nav.join")}</Link></Button>
            <Button asChild size="lg" variant="outline" className="h-12"><Link to={`/auth?next=${next}`} onClick={() => setOpen(false)}>{t("nav.signIn")}</Link></Button>
          </div>
        </SheetContent>
      </Sheet>
    </Ctx.Provider>
  );
}

export function useLoginSheet() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useLoginSheet must be used inside LoginSheetProvider");
  return ctx;
}
