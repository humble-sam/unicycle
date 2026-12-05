import { useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Flag, GraduationCap, Info, Link2, MapPin, Users } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { Button } from "@/components/ui/button";
import { AliasAvatar, AuthorName } from "@/components/identity/Identity";
import { StartChatButton } from "@/components/dm/StartChatButton";
import { ReportDialog } from "@/components/platform/ReportDialog";
import { EmptyState, ErrorState, RichText, Skeleton } from "@/components/platform/primitives";
import { AvailabilityPill, useRateLabel } from "@/components/freelancers/FreelancerCard";
import { InviteToTaskButton } from "@/components/freelancers/InviteToTaskButton";
import { freelancersApi } from "@/lib/platform/freelancers";
import { useSession } from "@/lib/platform/hooks";
import { useI18n } from "@/i18n";

/** Freelancer profile detail: Message (anonymous-capable DM), Invite to task, Report. No contact details, ever. */
export default function FreelancerProfilePage() {
  const { id = "" } = useParams();
  const { isSignedIn } = useSession();
  const { t } = useI18n();
  const rateLabel = useRateLabel();
  const [reporting, setReporting] = useState(false);
  const q = useQuery({ queryKey: ["freelancers", "one", id], queryFn: () => freelancersApi.get(id), enabled: isSignedIn, retry: false });
  if (!isSignedIn) return <Navigate to={`/auth?next=/freelancing/f/${id}`} replace />;

  const back = (
    <Link to="/freelancing?view=freelancers" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="h-4 w-4" />{t("freelancers.back")}
    </Link>
  );
  if (q.isLoading) return <AppShell><div className="mx-auto max-w-3xl space-y-3">{back}<Skeleton className="h-64 rounded-2xl" /></div></AppShell>;
  if (q.isError) {
    const status = (q.error as { status?: number }).status;
    return (
      <AppShell>
        <div className="mx-auto max-w-3xl">{back}
          {status === 404
            ? <EmptyState icon={Users} title={t("freelancers.notFound")} action={<Button asChild><Link to="/freelancing?view=freelancers">{t("freelancers.back")}</Link></Button>} />
            : <ErrorState error={q.error} onRetry={() => q.refetch()} />}
        </div>
      </AppShell>
    );
  }
  const p = q.data!.profile;

  return (
    <AppShell>
      <div className="mx-auto max-w-3xl min-w-0 space-y-4 pb-24">
        {back}
        <article className="surface min-w-0 space-y-4 p-4 sm:p-6">
          <div className="flex min-w-0 items-start gap-3">
            <AliasAvatar author={p.person} size={56} />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <AuthorName author={p.person} className="truncate font-semibold" />
                <AvailabilityPill availability={p.availability} />
              </div>
              <h1 className="break-words text-xl font-semibold sm:text-2xl">{p.headline}</h1>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span>{t(`freelancers.experience.${p.experience}`)}</span>
                {p.person.college && <span className="inline-flex min-w-0 items-center gap-1"><GraduationCap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{p.person.college}</span></span>}
                {p.city && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" aria-hidden="true" />{p.city}</span>}
              </div>
            </div>
          </div>
          <p className="text-lg font-semibold">{rateLabel(p.rate)}</p>
          {p.skills.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {p.skills.map((s) => <Link key={s} to={`/freelancing?view=freelancers&skill=${encodeURIComponent(s)}`} className="pill max-w-full truncate hover:bg-muted">{s}</Link>)}
            </div>
          )}
          {p.categories.length > 0 && <div className="flex flex-wrap gap-1.5 text-xs text-muted-foreground">{p.categories.map((c) => <span key={c.slug} className="rounded-full border px-2 py-0.5">{c.name}</span>)}</div>}
          {p.bio && (
            <section className="space-y-1">
              <h2 className="text-sm font-semibold">{t("freelancers.about")}</h2>
              <RichText text={p.bio} className="break-words text-sm" />
            </section>
          )}
          {p.portfolioLinks.length > 0 && (
            <section className="space-y-1">
              <h2 className="text-sm font-semibold">{t("freelancers.portfolio")}</h2>
              <ul className="space-y-1">
                {p.portfolioLinks.map((l) => (
                  <li key={l} className="min-w-0">
                    <a href={l} target="_blank" rel="noopener noreferrer nofollow ugc" className="inline-flex min-h-9 max-w-full items-center gap-1.5 text-sm text-primary underline-offset-2 hover:underline">
                      <Link2 className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="truncate">{l.replace(/^https?:\/\//, "")}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {p.viewer.isOwner ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted-foreground">{t("freelancers.yours")}</span>
              <Button asChild variant="outline" className="min-h-11"><Link to="/freelancing?view=profile">{t("freelancers.edit")}</Link></Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <StartChatButton context={{ type: "freelancer", id: p.id }} size="default" variant="default" className="min-h-11" label={t("freelancers.message")} />
              <InviteToTaskButton profileId={p.id} />
              <Button type="button" variant="ghost" className="min-h-11 text-muted-foreground" onClick={() => setReporting(true)}><Flag className="h-4 w-4" />{t("freelancers.report")}</Button>
            </div>
          )}
        </article>
        <p className="flex gap-2 rounded-2xl border bg-muted/40 p-3 text-xs text-muted-foreground"><Info className="h-4 w-4 shrink-0" aria-hidden="true" />{t("freelancers.noPayments")}</p>
      </div>
      <ReportDialog target={reporting ? { type: "freelancer", id: p.id, label: p.headline } : null} open={reporting} onOpenChange={setReporting} />
    </AppShell>
  );
}
