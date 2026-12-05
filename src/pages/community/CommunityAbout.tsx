import { Shield, Users, Globe, EyeOff, CheckSquare } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useCommunity } from "./CommunityLayout";
import { RichText, compact } from "@/components/platform/primitives";
import { scopeLabel } from "@/components/platform/community";
import { api } from "@/lib/platform/client";
import { useI18n } from "@/i18n";

/** About: description, facts and rules. Members are shown as counts only — never listed by name. */
export default function CommunityAbout() {
  const { detail } = useCommunity();
  const { t } = useI18n();
  const c = detail.community;
  const counts = useQuery({
    queryKey: ["community", c.slug, "members"],
    queryFn: () => api<{ memberCount: number; onlineCount: number }>(`/communities/${c.slug}/members`),
    enabled: Boolean(c.viewer?.canViewContent),
  });
  const facts = [
    { icon: Globe, label: "Who can join", value: `Anyone — no verification (${scopeLabel(c)})` },
    { icon: Users, label: "Members", value: `${compact(counts.data?.memberCount ?? c.memberCount)}${counts.data ? ` · ${compact(counts.data.onlineCount)} online` : ""}` },
    { icon: EyeOff, label: "Identity", value: "Anonymous or real name — your choice for each post, comment and message" },
    { icon: CheckSquare, label: "Post approval", value: c.requirePostApproval ? "Moderators approve posts" : "Posts go live immediately" },
  ];
  return (
    <div className="space-y-5">
      <section className="surface p-5 sm:p-6">
        <h2 className="text-lg font-semibold">About {c.name}</h2>
        {c.description && <RichText text={c.description} className="mt-3 text-muted-foreground" />}
        <dl className="mt-5 grid gap-3 sm:grid-cols-2">
          {facts.map((f) => (
            <div key={f.label} className="flex items-center gap-3 rounded-2xl bg-muted/60 p-3">
              <f.icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <div><dt className="text-xs text-muted-foreground">{f.label}</dt><dd className="text-sm font-medium">{f.value}</dd></div>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-xs text-muted-foreground">{t("identity.guessNote")}</p>
      </section>
      {detail.rules.length > 0 && (
        <section className="surface p-5 sm:p-6">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><Shield className="h-5 w-5" aria-hidden="true" />Rules</h2>
          <ol className="mt-4 space-y-4">
            {detail.rules.map((r, i) => (
              <li key={r.id} className="flex gap-4">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-xs">{i + 1}</span>
                <div><div className="font-medium">{r.title}</div>{r.body && <p className="mt-0.5 text-sm text-muted-foreground">{r.body}</p>}</div>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
