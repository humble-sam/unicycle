import type { ReactNode } from "react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { useI18n } from "@/i18n";

/** Marks text the Unicycle team must complete before launch (tracked in docs/LEGAL_PLACEHOLDERS.md). */
export function Placeholder({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <mark className="rounded bg-amber-100 px-1 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100" title={t("legal.placeholder")}>
      [{t("legal.placeholder")}: {children}]
    </mark>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">{title}</h2>
      <div className="space-y-3 text-[15px] leading-relaxed text-muted-foreground [&_li]:ml-5 [&_li]:list-disc [&_strong]:text-foreground">{children}</div>
    </section>
  );
}

export function LegalLayout({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-[100dvh] flex-col bg-background">
      <Header />
      <main id="main" className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:py-12">
        <h1 className="display text-3xl sm:text-4xl">{title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("legal.lastUpdated", { date: updated })}</p>
        <p className="mt-4 rounded-2xl border border-amber-300/50 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-100">{t("legal.placeholderNote")}</p>
        <div className="mt-8 space-y-8">{children}</div>
      </main>
      <Footer />
    </div>
  );
}
