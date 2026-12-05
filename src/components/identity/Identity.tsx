import { EyeOff, UserRound } from "lucide-react";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import type { IdentityMode, PublicAuthor } from "@/lib/platform/types";

/**
 * Identity UI (round 2). Anonymous authors show an alias + alias-coloured avatar; real-name authors show their
 * display name. The mode is always visible as text + icon + shape (never colour alone).
 */

const PALETTE = [
  "from-sky-300 to-indigo-300 text-slate-800 dark:from-sky-800 dark:to-indigo-800 dark:text-sky-50",
  "from-emerald-300 to-teal-300 text-slate-800 dark:from-emerald-800 dark:to-teal-800 dark:text-emerald-50",
  "from-amber-300 to-orange-300 text-slate-800 dark:from-amber-800 dark:to-orange-800 dark:text-amber-50",
  "from-rose-300 to-pink-300 text-slate-800 dark:from-rose-800 dark:to-pink-800 dark:text-rose-50",
  "from-violet-300 to-purple-300 text-slate-800 dark:from-violet-800 dark:to-purple-800 dark:text-violet-50",
  "from-lime-300 to-green-300 text-slate-800 dark:from-lime-800 dark:to-green-800 dark:text-lime-50",
];

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function initialsOf(author: Pick<PublicAuthor, "name" | "isAnonymous">) {
  const parts = author.isAnonymous ? author.name.split("_").slice(0, 2) : author.name.split(/\s+/).filter(Boolean).slice(0, 2);
  return parts.map((w) => w[0]?.toUpperCase() || "").join("") || "?";
}

export function AliasAvatar({ author, size = 36, className }: { author: Pick<PublicAuthor, "name" | "isAnonymous" | "handle">; size?: number; className?: string }) {
  const tone = PALETTE[hash(author.handle || author.name) % PALETTE.length];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br font-semibold",
        tone,
        author.isAnonymous && "outline-dashed outline-2 outline-offset-2 outline-foreground/30",
        className,
      )}
      style={{ width: size, height: size, fontSize: size * 0.36 }}
      aria-hidden="true"
    >
      {initialsOf(author)}
    </span>
  );
}

/** Author name with an explicit "Anonymous" marker (icon + text) when they posted anonymously. */
export function AuthorName({ author, className, showYou = true }: { author: PublicAuthor | null; className?: string; showYou?: boolean }) {
  const { t } = useI18n();
  if (!author) return <span className={cn("font-medium text-muted-foreground", className)}>{t("identity.deleted")}</span>;
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5", className)}>
      <span className={cn("truncate font-medium", author.isAnonymous && "font-mono text-[0.95em]")}>{author.name}</span>
      {author.isAnonymous && (
        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-dashed border-foreground/30 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          <EyeOff className="h-2.5 w-2.5" aria-hidden="true" />{t("identity.anonShort")}
        </span>
      )}
      {showYou && author.isMine && <span className="shrink-0 text-[11px] text-muted-foreground">({t("identity.you")})</span>}
    </span>
  );
}

/** Small mode label for my own items (profile Posts / Comments tabs). */
export function ModeLabel({ mode, alias, className }: { mode: IdentityMode; alias?: string | null; className?: string }) {
  const { t } = useI18n();
  const anon = mode === "anonymous";
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium", anon ? "border border-dashed border-foreground/30 text-muted-foreground" : "bg-muted text-foreground", className)}>
      {anon ? <EyeOff className="h-3 w-3" aria-hidden="true" /> : <UserRound className="h-3 w-3" aria-hidden="true" />}
      {anon ? (alias ? t("identity.postedAs", { name: alias }) : t("identity.anonymous")) : t("identity.realName")}
    </span>
  );
}

/**
 * Composer chip (round 3): one compact line — "Anonymous · Zippy_Camel_7790" or "Posting as Shivendra Tiwari" — with a
 * one-tap "Use my name" / "Go anonymous" switch. The anonymous name is the user's one permanent alias: there is no
 * way to change it, so there is no refresh control. verb picks the wording of the named state.
 */
export function IdentityToggle({
  mode, onChange, alias, displayName, verb = "post", disabled, className,
}: {
  mode: IdentityMode;
  onChange: (m: IdentityMode) => void;
  alias?: string | null;
  displayName?: string | null;
  verb?: "post" | "comment" | "message" | "task" | "chat";
  disabled?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const anon = mode === "anonymous";
  const label = anon ? t("alias.chip", { name: alias || t("identity.anonymous") }) : t(`identity.${verb}As`, { name: displayName || "" });
  return (
    <div
      className={cn(
        "flex min-h-9 min-w-0 items-center gap-2 rounded-full py-1 pl-3 pr-1 text-xs",
        anon ? "border border-dashed border-foreground/30 bg-muted/40" : "border border-solid border-primary/40 bg-primary/5",
        className,
      )}
      role="group"
      aria-label={t("identity.modeGroup")}
      title={anon ? t("alias.permanent") : undefined}
    >
      {anon ? <EyeOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <UserRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      <span className={cn("min-w-0 flex-1 truncate font-medium", anon && "font-mono")} aria-live="polite">{label}</span>
      {!disabled && (
        <button
          type="button"
          role="switch"
          aria-checked={!anon}
          onClick={() => onChange(anon ? "real" : "anonymous")}
          className="min-h-8 shrink-0 rounded-full border border-border bg-card px-2.5 text-[11px] font-semibold hover:bg-muted"
        >
          {anon ? t("alias.useName") : t("alias.goAnon")}
        </button>
      )}
    </div>
  );
}
