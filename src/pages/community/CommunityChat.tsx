import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Bell, BellOff, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CommunityIcon, EmptyState, compact } from "@/components/platform/primitives";
import { IdentityToggle } from "@/components/identity/Identity";
import { JoinButton } from "@/components/platform/community";
import { useLoginSheet } from "@/components/auth/LoginSheet";
import { ChatThread } from "@/components/chat/ChatThread";
import { GroupMessageSheet } from "@/components/chat/GroupMessageSheet";
import { useChat } from "@/components/chat/useChat";
import { useCommunity } from "./CommunityLayout";
import { api, ApiError } from "@/lib/platform/client";
import { useSession } from "@/lib/platform/hooks";
import { useI18n } from "@/i18n";
import type { IdentityMode, Message } from "@/lib/platform/types";

interface ChannelInfo {
  channel: { id: string; name: string; canWrite: boolean; canModerate: boolean };
  community: { id: string; slug: string; name: string; memberCount: number };
  read: { mutedUntil: string | null; notifyLevel: string } | null;
  me: { alias: string; displayName: string; defaultMode: IdentityMode; handles: { anonymous: string; real: string }; typingToken: string } | null;
}

/** One WhatsApp-style text chat per community. Each message is sent anonymously (community alias) or by name. */
export default function CommunityChat() {
  const { detail } = useCommunity();
  const { t } = useI18n();
  const navigate = useNavigate();
  const { isSignedIn } = useSession();
  const { openSheet } = useLoginSheet();
  const [params] = useSearchParams();
  const fromMessages = params.get("from") === "messages";
  const [dmFrom, setDmFrom] = useState<Message | null>(null);
  const channelId = detail.chat?.channelId || "";
  const info = useQuery({ queryKey: ["channel", channelId], queryFn: () => api<ChannelInfo>(`/channels/${channelId}`), enabled: Boolean(channelId) });
  const me = info.data?.me;
  const [mode, setMode] = useState<IdentityMode>("anonymous");
  const [alias, setAlias] = useState<string | undefined>();
  useEffect(() => { if (me) { setMode(me.defaultMode); setAlias(me.alias); } }, [me?.defaultMode, me?.alias]); // eslint-disable-line react-hooks/exhaustive-deps

  const chat = useChat({ kind: "channel", id: channelId }, { myHandles: me ? [me.handles.anonymous, me.handles.real] : [], typingToken: me?.typingToken });
  const muted = Boolean(info.data?.read?.mutedUntil && new Date(info.data.read.mutedUntil) > new Date());

  const toggleMute = async () => {
    try {
      await api(`/channels/${channelId}/notifications`, { method: "PUT", body: { level: muted ? "mentions" : "none", mutedHours: muted ? 0 : 24 * 365 } });
      toast.success(muted ? t("chat.unmuted") : t("chat.muted"));
      info.refetch();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : t("common.errorTitle")); }
  };

  if (!channelId) return <div className="p-6"><EmptyState icon={Users} title="Members only" body={`Join ${detail.community.name} to read and send messages.`} action={<JoinButton community={detail.community} />} /></div>;

  const c = detail.community;
  let disabled: React.ReactNode = null;
  if (!isSignedIn) disabled = <Button onClick={() => openSheet()} className="min-h-11">{t("auth.sheetTitle")}</Button>;
  else if (info.data && !info.data.channel.canWrite) disabled = c.viewer?.isBanned ? "You are banned from this community." : c.viewer?.isTimedOut ? "You are timed out for now." : <JoinButton community={c} />;

  return (
    <div className="flex h-[100dvh] flex-col lg:h-[calc(100dvh-4rem)]">
      <header className="flex items-center gap-2 border-b bg-background px-2 py-2 pt-[calc(0.5rem+env(safe-area-inset-top))] sm:px-4 lg:pt-2">
        <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0" onClick={() => navigate(fromMessages ? "/messages" : `/c/${c.slug}`)} aria-label={fromMessages ? "Back to messages" : "Back to community"}><ArrowLeft className="h-5 w-5" /></Button>
        <Link to={`/c/${c.slug}`} className="flex min-w-0 flex-1 items-center gap-2">
          <CommunityIcon icon={c.icon} accent={c.accent} size="sm" />
          <div className="min-w-0">
            <div className="truncate font-semibold">{c.name}</div>
            <div className="text-xs text-muted-foreground">{t("chat.title")} · {t("chat.membersCount", { count: compact(c.memberCount) })}</div>
          </div>
        </Link>
        {isSignedIn && info.data && (
          <Button variant="ghost" size="icon" className="h-11 w-11" onClick={toggleMute} aria-label={muted ? t("chat.unmute") : t("chat.mute")} aria-pressed={muted}>
            {muted ? <BellOff className="h-5 w-5" /> : <Bell className="h-5 w-5" />}
          </Button>
        )}
      </header>
      <ChatThread
        chat={chat}
        placeholder={t("chat.placeholder")}
        canModerate={info.data?.channel.canModerate}
        onMessageSender={isSignedIn && info.data?.channel.canWrite ? setDmFrom : undefined}
        disabled={disabled}
        composerTop={me ? (
          <IdentityToggle
            mode={mode}
            onChange={setMode}
            verb="message"
            alias={alias}
            displayName={me.displayName}
          />
        ) : null}
        onSend={(body, replyTo) => chat.send({
          body, replyTo, mode,
          author: { handle: mode === "anonymous" ? me!.handles.anonymous : me!.handles.real, name: mode === "anonymous" ? (alias || "") : me!.displayName, isAnonymous: mode === "anonymous", isMine: true },
        })}
      />
      <GroupMessageSheet message={dmFrom} communityName={c.name} onClose={() => setDmFrom(null)} />
    </div>
  );
}
