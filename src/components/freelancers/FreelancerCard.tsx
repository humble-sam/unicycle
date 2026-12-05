import { Link } from "react-router-dom";
import { GraduationCap } from "lucide-react";
import { AliasAvatar, AuthorName } from "@/components/identity/Identity";
import { useI18n } from "@/i18n";
import { formatRate, type FreelancerProfile } from "@/lib/platform/freelancers";
import { cn } from "@/lib/utils";

export function AvailabilityPill({ availability }: { availability: FreelancerProfile["availability"] }) {
  const { t } = useI18n();
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-semibold",
      availability === "available" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200" : "bg-muted text-muted-foreground")}>
      {t(`freelancers.${availability}`)}
    </span>
  );
}

export function useRateLabel() {
  const { t } = useI18n();
  return (rate: FreelancerProfile["rate"]) => formatRate(rate, t("freelancers.perHour"), t("freelancers.perProject"), t("freelancers.rateOpen"));
}

/** Freelancer card: name or alias (per the owner's mode), headline, top skills, rate range, availability. */
export function FreelancerCard({ profile }: { profile: FreelancerProfile }) {
  const rateLabel = useRateLabel();
  return (
    <Link to={`/freelancing/f/${profile.id}`} className="surface block min-w-0 space-y-2 p-4 transition hover:border-foreground/15 hover:shadow-md">
      <div className="flex min-w-0 items-start gap-3">
        <AliasAvatar author={profile.person} size={40} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <AuthorName author={profile.person} className="truncate text-sm" />
            <AvailabilityPill availability={profile.availability} />
          </div>
          <h3 className="line-clamp-2 break-words font-semibold">{profile.headline}</h3>
        </div>
      </div>
      {profile.skills.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {profile.skills.slice(0, 5).map((s) => <span key={s} className="pill max-w-full truncate">{s}</span>)}
          {profile.skills.length > 5 && <span className="pill">+{profile.skills.length - 5}</span>}
        </div>
      )}
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="font-semibold text-foreground">{rateLabel(profile.rate)}</span>
        {profile.person.college && <span className="inline-flex min-w-0 items-center gap-1"><GraduationCap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{profile.person.college}</span></span>}
      </div>
    </Link>
  );
}
