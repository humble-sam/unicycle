import { Navigate } from "react-router-dom";
import { MapPinOff } from "lucide-react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { FlatForm } from "@/components/market/FlatForm";
import { EmptyState } from "@/components/platform/primitives";
import { useSession } from "@/lib/platform/hooks";
import { useI18n } from "@/i18n";

/** New flat / room / PG listing (round 3, change 1). Users who chose "Other city" have no marketplace yet. */
export default function NewFlatPage() {
  const { t } = useI18n();
  const { user, isSignedIn } = useSession();
  if (!isSignedIn) return <Navigate to="/auth?next=/sell/flat" replace />;
  const noCity = !user?.profile?.city_id;
  return (
    <div className="flex min-h-[100dvh] flex-col bg-background">
      <Header />
      <main id="main" className="container max-w-2xl flex-1 px-4 py-6">
        <h1 className="display text-3xl">{t("flats.newOption")}</h1>
        <p className="mb-5 mt-1 text-sm text-muted-foreground">{t("flats.cityWide")}</p>
        {noCity ? <EmptyState icon={MapPinOff} title={t("listing.unavailableCity")} body={t("listing.unavailableCityHelp")} /> : <FlatForm />}
      </main>
      <Footer />
    </div>
  );
}
