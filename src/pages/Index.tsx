import { lazy, Suspense, useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { Button } from "@/components/ui/button";
import { CloudField } from "@/components/shell/Brand";
import { CommunityIcon } from "@/components/platform/primitives";
import { api } from "@/lib/platform/client";
import { useSession } from "@/lib/platform/hooks";
import type { Community } from "@/lib/platform/types";
import { useI18n } from "@/i18n";

const HomeSections = lazy(() => import("./HomeSections"));
const MobileLanding = lazy(() => import("./MobileLanding"));

/** True below the md breakpoint (768px). Only one landing is rendered, so mobile never downloads desktop sections. */
function useIsMobile() {
  const query = "(max-width: 767px)";
  const [mobile, setMobile] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMobile(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return mobile;
}

// ---- Hero ----------------------------------------------------------------------------------------

function Hero() {
  const { t } = useI18n();
  const { isSignedIn } = useSession();
  return (
    <section className="relative -mt-16 overflow-hidden pt-16">
      <div className="sky-backdrop absolute inset-0" aria-hidden="true" />
      <CloudField dense />
      <div className="container relative flex min-h-[78vh] flex-col items-center justify-center py-24 text-center">
        <p className="pill animate-fade-in surface-glass border-white/50 text-foreground/80 dark:border-white/10">{t("home.eyebrow")}</p>
        <h1 className="display mt-6 max-w-5xl text-balance text-[3.25rem] sm:text-7xl lg:text-[6.5rem]">
          {t("home.heroTitle")}
        </h1>
        <p className="mt-6 max-w-2xl text-pretty text-lg text-foreground/75 sm:text-xl">
          {t("home.heroSub")}
        </p>
        <div className="animate-slide-up mt-10 flex flex-col gap-3 sm:flex-row" style={{ animationDelay: "240ms" }}>
          <Button asChild size="lg"><Link to={isSignedIn ? "/home" : "/auth?mode=signup"}>{isSignedIn ? "Open your feed" : t("home.ctaJoin")}<ArrowRight className="h-4 w-4" /></Link></Button>
          <Button asChild size="lg" variant="glass"><Link to="/c/coding-community">{t("home.ctaExplore")}</Link></Button>
        </div>
      </div>
    </section>
  );
}

// ---- Marquee of live communities ------------------------------------------------------------------

function CommunityMarquee({ communities }: { communities: Community[] }) {
  const { t } = useI18n();
  if (!communities.length) return null;
  const items = [...communities, ...communities];
  return (
    <section aria-label={t("home.marquee")} className="border-y border-border/60 bg-card/60 py-6">
      <div className="container mb-4 text-center"><span className="eyebrow">{t("home.marquee")}</span></div>
      <div className="group relative overflow-hidden [mask-image:linear-gradient(90deg,transparent,black_10%,black_90%,transparent)]">
        <ul className="animate-marquee flex w-max gap-3 group-hover:[animation-play-state:paused]">
          {items.map((c, i) => (
            <li key={`${c.id}-${i}`} aria-hidden={i >= communities.length}>
              <Link to={`/c/${c.slug}`} tabIndex={i >= communities.length ? -1 : 0} className="flex items-center gap-2 rounded-full border bg-card px-4 py-2 text-sm font-medium shadow-sm transition hover:-translate-y-0.5">
                <CommunityIcon icon={c.icon} accent={c.accent} size="sm" />{c.name}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

const Index = () => {
  const { isSignedIn } = useSession();
  const mobile = useIsMobile();
  const dir = useQuery({ queryKey: ["communities", "all"], queryFn: () => api<{ communities: Community[] }>("/communities"), enabled: !mobile && !isSignedIn });
  const communities = dir.data?.communities || [];
  if (isSignedIn) return <Navigate to="/home" replace />;
  if (mobile) return <Suspense fallback={<div className="min-h-[100dvh]" />}><MobileLanding /></Suspense>;
  return (
    <div className="flex min-h-screen flex-col">
      <Header transparent />
      <main id="main">
        <Hero />
        <CommunityMarquee communities={communities} />
        <Suspense fallback={<div className="min-h-[60vh]" aria-hidden="true" />}>
          <HomeSections communities={communities} />
        </Suspense>
      </main>
      <Footer />
    </div>
  );
};

export default Index;
