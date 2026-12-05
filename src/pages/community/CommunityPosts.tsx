import { Link } from "react-router-dom";
import { Plus, ShieldAlert, Lock, MapPinned, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Feed } from "@/components/platform/Feed";
import { EmptyState } from "@/components/platform/primitives";
import { useLoginSheet } from "@/components/auth/LoginSheet";
import { useCommunity } from "./CommunityLayout";
import { useI18n } from "@/i18n";

function Panel({ title, icon: Icon, children }: { title: string; icon: React.ComponentType<{ className?: string }>; children: React.ReactNode }) {
  return (
    <section className="surface p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold"><Icon className="h-4 w-4" aria-hidden="true" />{title}</h2>
      <div className="mt-3 text-sm text-muted-foreground">{children}</div>
    </section>
  );
}

export default function CommunityPosts() {
  const { detail } = useCommunity();
  const { t } = useI18n();
  const { requireAuth } = useLoginSheet();
  const c = detail.community;
  const v = c.viewer;
  const restricted = !v?.canViewContent;
  const submitPath = `/c/${c.slug}/submit`;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0 space-y-4">
        {restricted ? (
          <EmptyState
            icon={v?.isBanned ? ShieldAlert : Lock}
            title={v?.isBanned ? "You are banned from this community" : "Members only"}
            body={v?.isBanned ? "If you think this is a mistake, contact the moderators." : `Join ${c.name} to see its posts and chat.`}
          />
        ) : (
          <>
            <div className="flex items-center gap-3 rounded-3xl border bg-card p-3 shadow-sm">
              <Link to={submitPath} onClick={(e) => { if (!requireAuth()) e.preventDefault(); }} className="flex h-11 flex-1 items-center rounded-full bg-muted px-5 text-sm text-muted-foreground hover:bg-muted/70">
                Start a conversation…
              </Link>
              <Button asChild size="icon" className="h-11 w-11" aria-label="Create post"><Link to={submitPath} onClick={(e) => { if (!requireAuth()) e.preventDefault(); }}><Plus className="h-4 w-4" /></Link></Button>
            </div>
            <Feed feed="community" community={c.slug} showCommunity={false}
              emptyAction={<Button asChild><Link to={submitPath}>Create the first post</Link></Button>} />
          </>
        )}
      </div>
      <aside className="space-y-4">
        {detail.chat?.channelId && !restricted && (
          <Panel title={t("chat.title")} icon={MessageCircle}>
            <p>One group chat for everyone in {c.name}. Text only — choose anonymous or your name for each message.</p>
            <Button asChild size="sm" variant="outline" className="mt-3 min-h-10"><Link to={`/c/${c.slug}/chat`}>{t("home.openChat")}</Link></Button>
          </Panel>
        )}
        {c.template === "buysell" && (
          <Panel title="Safe meetup tips" icon={MapPinned}>
            <ul className="list-disc space-y-1.5 pl-4">
              <li>Meet in a busy campus spot in daylight.</li>
              <li>Inspect the item before paying.</li>
              <li>Never share OTPs or pay advance "tokens".</li>
            </ul>
            <Button asChild size="sm" className="mt-3 min-h-10"><Link to="/browse">Open the marketplace</Link></Button>
          </Panel>
        )}
        {detail.rules.length > 0 && (
          <Panel title="Rules" icon={ShieldAlert}>
            <ol className="list-decimal space-y-1.5 pl-4">
              {detail.rules.slice(0, 5).map((r) => <li key={r.id} className="text-foreground"><span className="font-medium">{r.title}</span></li>)}
            </ol>
            <Link to={`/c/${c.slug}/about`} className="mt-3 inline-block font-medium text-secondary hover:underline">All rules →</Link>
          </Panel>
        )}
        <p className="px-1 text-xs text-muted-foreground">{t("identity.guessNote")}</p>
      </aside>
    </div>
  );
}
