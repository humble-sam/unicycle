import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, BellOff, Bell, MessageCircle, Ban, EyeOff, UserRound, MoreVertical, Inbox, Trash2, Search, Users } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AliasAvatar, AuthorName } from "@/components/identity/Identity";
import { useMySettings } from "@/components/dm/StartChatButton";
import { ChatThread } from "@/components/chat/ChatThread";
import { useChat } from "@/components/chat/useChat";
import { TimeAgo, EmptyState, Skeleton, CommunityIcon } from "@/components/platform/primitives";
import { api, ApiError } from "@/lib/platform/client";
import { useRealtime, useSession } from "@/lib/platform/hooks";
import type { ConversationDetail, IdentityMode, Message, PublicAuthor } from "@/lib/platform/types";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

type InboxFilter = "all" | "dms" | "groups";
interface InboxBase { id: string; name: string; unread: number; muted: boolean; updatedAt: string; link: string; lastMessage: Message | null; matchedText?: boolean }
interface DmItem extends InboxBase { kind: "dm"; other: PublicAuthor; isRequest: boolean; readOnly: boolean; myMode: IdentityMode | null }
interface GroupItem extends InboxBase { kind: "group"; channelId: string; community: { id: string; slug: string; name: string; icon: string; accent: string; memberCount: number } }
type InboxItem = DmItem | GroupItem;

/**
 * Unified, WhatsApp-style list (round 3): my DMs (requests flagged inline) and the group chat of every community I
 * joined, sorted by latest activity. A group entry opens the community's one chat (same messages, read state, mute).
 */
function InboxList({ activeId }: { activeId?: string }) {
  const { t } = useI18n();
  const { user } = useSession();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const raw = params.get("filter");
  const filter: InboxFilter = raw === "dms" || raw === "groups" ? raw : "all";
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => { const h = setTimeout(() => setDebounced(search.trim()), 300); return () => clearTimeout(h); }, [search]);
  const q = useQuery({
    queryKey: ["inbox", filter, debounced],
    queryFn: () => api<{ items: InboxItem[] }>("/inbox", { query: { filter, ...(debounced ? { q: debounced } : {}) } }),
    refetchInterval: 45000,
  });
  const list = q.data?.items || [];
  // Live updates: my user topic (DMs, requests) + every joined group chat (members only — checked server-side).
  const groupTopics = list.filter((i): i is GroupItem => i.kind === "group").slice(0, 45).map((g) => `channel:${g.channelId}`);
  useRealtime([user ? `user:${user.id}` : null, ...groupTopics], (evt) => {
    if (["dm", "message", "message_deleted", "access_revoked"].includes(evt.event)) {
      qc.invalidateQueries({ queryKey: ["inbox"] });
      qc.invalidateQueries({ queryKey: ["inbox", "unread"] });
      qc.invalidateQueries({ queryKey: ["conversations"] });
    }
  });
  const setFilter = (f: InboxFilter) => {
    const next = new URLSearchParams(params);
    if (f === "all") next.delete("filter"); else next.set("filter", f);
    setParams(next, { replace: true });
  };
  return (
    <div className="flex h-full min-w-0 flex-col">
      <div className="px-4 pb-2 pt-4"><h1 className="display text-2xl">{t("nav.messages")}</h1></div>
      <div className="px-4">
        <label className="sr-only" htmlFor="inbox-search">{t("inbox.search")}</label>
        <div className="flex h-11 items-center gap-2 rounded-full border bg-card px-3">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input id="inbox-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("inbox.search")}
            className="h-full min-w-0 flex-1 bg-transparent text-base outline-none sm:text-sm" />
        </div>
      </div>
      <div role="tablist" aria-label={t("nav.messages")} className="flex gap-2 overflow-x-auto px-4 py-2 [scrollbar-width:none]">
        {(["all", "dms", "groups"] as const).map((f) => (
          <button key={f} type="button" role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
            className={cn("min-h-9 shrink-0 rounded-full border px-4 text-sm font-medium", filter === f ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground")}>
            {t(`inbox.${f}`)}
          </button>
        ))}
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto pb-4">
        {q.isLoading && [0, 1, 2].map((i) => <li key={i} className="px-4 py-3"><Skeleton className="h-12" /></li>)}
        {q.data && list.length === 0 && (
          <li className="p-6">
            <EmptyState icon={Inbox}
              title={debounced ? t("inbox.noResults", { q: debounced }) : t("inbox.empty")}
              body={debounced ? undefined : filter === "groups" ? t("inbox.emptyGroups") : filter === "dms" ? t("inbox.emptyDms") : t("dm.noChatsBody")} />
          </li>
        )}
        {list.map((c) => (
          <li key={`${c.kind}:${c.id}`}>
            <Link to={c.kind === "group" ? `${c.link}?from=messages` : c.link}
              className={cn("flex min-h-16 min-w-0 items-center gap-3 px-4 py-3 hover:bg-muted/60", activeId === c.id && "bg-muted")}>
              {c.kind === "group"
                ? <CommunityIcon icon={c.community.icon} accent={c.community.accent} size="md" className="shrink-0" />
                : <AliasAvatar author={c.other} size={44} />}
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center justify-between gap-2">
                  {c.kind === "group" ? (
                    <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
                      <Users className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label={t("inbox.groupHint")} />
                      <span className="truncate">{c.name}</span>
                    </span>
                  ) : <AuthorName author={c.other} className="min-w-0 text-sm" showYou={false} />}
                  <span className="flex shrink-0 items-center gap-1">
                    {c.muted && <BellOff className="h-3.5 w-3.5 text-muted-foreground" aria-label={t("inbox.muted")} />}
                    <TimeAgo date={c.lastMessage?.createdAt || c.updatedAt} className="text-xs" />
                  </span>
                </div>
                <div className="flex min-w-0 items-center gap-2">
                  <p className={cn("min-w-0 flex-1 truncate text-sm", c.unread ? "font-semibold text-foreground" : "text-muted-foreground")}>
                    {c.kind === "dm" && c.isRequest && <span className="mr-1 rounded-full bg-amber-500/15 px-1.5 py-px text-[11px] font-semibold text-amber-700 dark:text-amber-300">{t("inbox.request")}</span>}
                    {c.kind === "dm" && c.readOnly && "🔒 "}
                    {c.kind === "group" && c.lastMessage && !c.lastMessage.deleted && <span className="font-medium">{c.lastMessage.author.isMine ? t("identity.you") : c.lastMessage.author.name}: </span>}
                    {c.lastMessage ? (c.lastMessage.deleted ? t("chat.deleted") : c.lastMessage.body) : c.kind === "group" ? t("inbox.members", { count: c.community.memberCount }) : ""}
                  </p>
                  {c.unread > 0 && <span className={cn("shrink-0 rounded-full px-1.5 text-[11px] font-bold", c.muted ? "bg-muted-foreground/30 text-foreground" : "bg-primary text-primary-foreground")}>{c.unread}</span>}
                </div>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ModePicker({ value, onChange }: { value: IdentityMode; onChange: (m: IdentityMode) => void }) {
  const { t } = useI18n();
  return (
    <div role="radiogroup" aria-label={t("dm.acceptAs")} className="grid grid-cols-2 gap-2">
      {(["anonymous", "real"] as const).map((m) => (
        <button key={m} type="button" role="radio" aria-checked={value === m} onClick={() => onChange(m)}
          className={cn("flex min-h-11 items-center justify-center gap-2 rounded-xl border-2 px-3 text-sm font-medium", value === m ? "border-primary bg-primary/5" : "border-border", m === "anonymous" && "border-dashed")}>
          {m === "anonymous" ? <EyeOff className="h-4 w-4" /> : <UserRound className="h-4 w-4" />}{m === "anonymous" ? t("identity.anonymous") : t("identity.realName")}
        </button>
      ))}
    </div>
  );
}

function Conversation({ id }: { id: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const settings = useMySettings();
  const q = useQuery({ queryKey: ["conversation", id], queryFn: () => api<{ conversation: ConversationDetail }>(`/conversations/${id}`), retry: false });
  const c = q.data?.conversation;
  const chat = useChat({ kind: "conversation", id }, { myHandles: c?.me.handle ? [c.me.handle] : [], typingToken: c?.me.typingToken, onIdentityUpdated: () => q.refetch() });
  const [acceptMode, setAcceptMode] = useState<IdentityMode | null>(null);
  const [revealOpen, setRevealOpen] = useState(false);
  const [revealStep, setRevealStep] = useState(1);
  const refresh = () => { q.refetch(); qc.invalidateQueries({ queryKey: ["conversations"] }); qc.invalidateQueries({ queryKey: ["inbox"] }); };
  const act = async (path: string, body?: unknown, msg?: string) => {
    try { await api(`/conversations/${id}/${path}`, { method: path === "block" && c?.blockedByMe ? "DELETE" : "POST", body }); if (msg) toast.success(msg); refresh(); return true; }
    catch (e) { toast.error(e instanceof ApiError ? e.message : t("common.errorTitle")); return false; }
  };

  if (q.error instanceof ApiError && q.error.status === 404) return <EmptyState icon={MessageCircle} title="Conversation not found" />;
  if (!c) return <div className="p-6"><Skeleton className="h-[60dvh]" /></div>;

  const muted = Boolean(c.mutedUntil && new Date(c.mutedUntil) > new Date());
  const mode = acceptMode || settings.data?.settings.defaultIdentityMode || "anonymous";
  let disabled: React.ReactNode = null;
  if (c.readOnly) disabled = t("dm.readOnly");
  else if (c.blockedByMe) disabled = t("dm.blocked");
  else if (c.blocked) disabled = t("dm.blockedBy");
  else if (c.requestStatus === "pending") {
    disabled = (
      <div className="space-y-3 text-left">
        <p className="text-center font-medium text-foreground">{t("dm.requestFrom", { name: c.other.name })}</p>
        <p className="text-xs">{t("dm.acceptAs")}</p>
        <ModePicker value={mode} onChange={setAcceptMode} />
        <div className="grid grid-cols-3 gap-2">
          <Button className="min-h-11" onClick={() => act("accept", { mode })}>{t("dm.accept")}</Button>
          <Button className="min-h-11" variant="outline" onClick={async () => { if (await act("decline")) navigate("/messages"); }}>{t("dm.decline")}</Button>
          <Button className="min-h-11" variant="outline" onClick={async () => { if (await act("block")) navigate("/messages"); }}><Ban className="h-4 w-4" />{t("dm.block")}</Button>
        </div>
      </div>
    );
  } else if (!c.me.mode) disabled = t("dm.chooseMode");

  // Compact one-line identity chip (round 3).
  const banner = c.me.mode && (
    <div className={cn("flex min-h-9 min-w-0 items-center gap-2 rounded-full py-1 pl-3 pr-1 text-xs font-medium", c.me.mode === "anonymous" ? "border border-dashed border-foreground/30 bg-muted/40" : "border border-primary/40 bg-primary/5")}>
      {c.me.mode === "anonymous" ? <EyeOff className="h-3.5 w-3.5 shrink-0" /> : <UserRound className="h-3.5 w-3.5 shrink-0" />}
      <span className={cn("min-w-0 flex-1 truncate", c.me.mode === "anonymous" && "font-mono")}>{c.me.mode === "anonymous" ? t("alias.chip", { name: c.me.name || "" }) : t("identity.chatAs", { name: c.me.name || "" })}</span>
      {c.me.canReveal && !c.readOnly && (
        <button type="button" className="min-h-8 shrink-0 rounded-full border bg-card px-2.5 text-[11px] font-semibold hover:bg-muted" onClick={() => { setRevealStep(1); setRevealOpen(true); }} aria-label={t("dm.reveal")}>
          <span className="sm:hidden">{t("reveal.short")}</span><span className="hidden sm:inline">{t("dm.reveal")}</span>
        </button>
      )}
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex min-w-0 items-center gap-2 border-b px-2 py-2 pt-[calc(0.5rem+env(safe-area-inset-top))] sm:px-4 lg:pt-2">
        <Button variant="ghost" size="icon" className="h-11 w-11 lg:hidden" onClick={() => navigate("/messages")} aria-label="Back"><ArrowLeft className="h-5 w-5" /></Button>
        <AliasAvatar author={c.other} size={36} />
        <div className="min-w-0 flex-1">
          <AuthorName author={c.other} showYou={false} />
          {c.otherRequestStatus === "pending" && <div className="text-xs text-muted-foreground">{t("dm.pendingTheirs")}</div>}
        </div>
        {!c.readOnly && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-11 w-11" aria-label="Conversation options"><MoreVertical className="h-5 w-5" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={async () => { try { await api(`/conversations/${id}/mute`, { method: "PUT", body: { hours: muted ? 0 : 24 * 365 } }); refresh(); } catch { /* ignore */ } }}>
                {muted ? <Bell className="mr-2 h-4 w-4" /> : <BellOff className="mr-2 h-4 w-4" />}{muted ? t("chat.unmute") : t("chat.mute")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => act("block", undefined, c.blockedByMe ? undefined : t("dm.blocked"))}><Ban className="mr-2 h-4 w-4" />{c.blockedByMe ? t("dm.unblock") : t("dm.block")}</DropdownMenuItem>
              <DropdownMenuItem onClick={async () => { if (await act("leave")) navigate("/messages"); }}><Trash2 className="mr-2 h-4 w-4" />Hide chat</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </header>
      <ChatThread
        chat={chat}
        placeholder={t("dm.placeholder", { name: c.other.name })}
        disabled={disabled}
        composerTop={banner}
        onSend={(body, replyTo) => chat.send({ body, replyTo, author: { handle: c.me.handle || "me", name: c.me.name || "", isAnonymous: c.me.mode === "anonymous", isMine: true } })}
      />
      <AlertDialog open={revealOpen} onOpenChange={setRevealOpen}>
        <AlertDialogContent>
          {/* Two-step confirmation (round 3): one permanent alias, so revealing links ALL of it to you for this person. */}
          <AlertDialogHeader>
            <AlertDialogTitle>{t("reveal.title")}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                {revealStep === 1 ? (
                  <>
                    <p>{t("reveal.step1", { alias: c.me.alias || c.me.name || "" })}</p>
                    <p className="font-medium text-foreground">{t("reveal.step2", { alias: c.me.alias || c.me.name || "" })}</p>
                  </>
                ) : (
                  <>
                    <p className="font-medium text-foreground">{t("dm.revealBody", { name: c.other.name })}</p>
                    <p>{t("reveal.step3")}</p>
                  </>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("reveal.cancel")}</AlertDialogCancel>
            {revealStep === 1
              ? <Button onClick={() => setRevealStep(2)}>{t("reveal.continue")}</Button>
              : <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => act("reveal", { confirm: "true" }, t("dm.revealed"))}>{t("reveal.confirm")}</AlertDialogAction>}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default function MessagesPage() {
  const { conversationId } = useParams();
  const { isSignedIn } = useSession();
  const { t } = useI18n();
  useEffect(() => { document.title = "Messages · Unicycle"; }, []);
  if (!isSignedIn) return <Navigate to="/auth?next=/messages" replace />;
  // An open conversation on mobile is full-screen: no top bar, no bottom nav, back button in the chat header.
  return (
    <AppShell bleed chatMode={Boolean(conversationId)}>
      <div className={cn("mx-auto grid w-full max-w-6xl lg:h-[calc(100dvh-4rem)] lg:grid-cols-[340px_minmax(0,1fr)] lg:border-x",
        conversationId ? "h-[100dvh]" : "h-[calc(100dvh-4rem-4.25rem-var(--safe-bottom,env(safe-area-inset-bottom,0px)))]")}>
        <div className={cn("min-h-0 min-w-0 border-r", conversationId && "hidden lg:block")}><InboxList activeId={conversationId} /></div>
        <div className={cn("min-h-0 min-w-0", !conversationId && "hidden lg:flex lg:items-center lg:justify-center")}>
          {conversationId ? <Conversation key={conversationId} id={conversationId} /> : <p className="text-sm text-muted-foreground">{t("dm.selectChat")}</p>}
        </div>
      </div>
    </AppShell>
  );
}
