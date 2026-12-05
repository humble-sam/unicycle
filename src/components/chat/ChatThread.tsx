import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Send, X, Reply, Pencil, Trash2, Flag, Copy, SmilePlus, Loader2, Ban, MoreVertical, MessageCircle } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { AliasAvatar, AuthorName } from "@/components/identity/Identity";
import { ReportDialog, type ReportTarget } from "@/components/platform/ReportDialog";
import { blockAuthor } from "@/components/platform/PostCard";
import { useI18n } from "@/i18n";
import { api, ApiError } from "@/lib/platform/client";
import type { Message } from "@/lib/platform/types";
import { cn } from "@/lib/utils";
import type { useChat } from "./useChat";

const QUICK = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

function dayLabel(d: Date, t: (k: string) => string) {
  const today = new Date();
  const y = new Date(); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return t("chat.today");
  if (d.toDateString() === y.toDateString()) return t("chat.yesterday");
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** Where a DM context chip points (null = not a link, e.g. a deleted listing). */
function contextHref(c: NonNullable<Message["context"]>): string | null {
  if (c.unavailable) return null;
  if (c.type === "listing") return `/product/${c.id}`;
  if (c.type === "task") return `/freelancing/${c.id}`;
  if (c.type === "freelancer") return `/freelancing/f/${c.id}`;
  if (c.type === "community") return c.communitySlug ? `/c/${c.communitySlug}/chat` : null;
  return `/p/${c.id}`;
}

function Bubble({ m, showAuthor, group, onReply, onEdit, onReport, onMessageSender, canModerate }: {
  m: Message; showAuthor: boolean; group: boolean; onReply: () => void; onEdit: () => void; onReport: () => void;
  onMessageSender?: () => void; canModerate?: boolean;
}) {
  const { t } = useI18n();
  const mine = Boolean(m.author?.isMine);
  const react = async (emoji: string) => {
    const has = m.reactions.find((r) => r.emoji === emoji)?.me;
    try {
      if (has) await api(`/messages/${m.id}/reactions/${encodeURIComponent(emoji)}`, { method: "DELETE" });
      else await api(`/messages/${m.id}/reactions`, { body: { emoji } });
    } catch (e) { toast.error(e instanceof ApiError ? e.message : t("common.errorTitle")); }
  };
  const del = async () => {
    if (!window.confirm("Delete this message?")) return;
    try { await api(`/messages/${m.id}`, { method: "DELETE" }); } catch (e) { toast.error(e instanceof ApiError ? e.message : t("common.errorTitle")); }
  };
  return (
    <li id={`m-${m.id}`} className={cn("flex items-end gap-2", mine ? "justify-end" : "justify-start", group ? "mt-0.5" : "mt-3")}>
      {!mine && (
        <div className="w-8 shrink-0">
          {showAuthor && m.author && (onMessageSender && !m.deleted
            ? <button type="button" onClick={onMessageSender} className="rounded-full" aria-label={`${t("groupMsg.message")} ${m.author.name}`}><AliasAvatar author={m.author} size={32} /></button>
            : <AliasAvatar author={m.author} size={32} />)}
        </div>
      )}
      <div className={cn("group relative min-w-0 max-w-[calc(100%-5rem)] sm:max-w-[70%]", mine && "items-end")}>
        <div className={cn(
          "rounded-2xl px-3 py-2 text-[15px] shadow-sm",
          mine ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md bg-card border",
          m.pending && "opacity-70",
        )}>
          {showAuthor && !mine && m.author && (onMessageSender && !m.deleted
            ? <button type="button" onClick={onMessageSender} className="mb-0.5 block max-w-full text-left text-xs hover:underline"><AuthorName author={m.author} showYou={false} /></button>
            : <div className="mb-0.5 text-xs"><AuthorName author={m.author} showYou={false} /></div>)}
          {mine && showAuthor && m.author?.isAnonymous && <div className="mb-0.5 text-[11px] opacity-80">{t("identity.postedAs", { name: m.author.name })}</div>}
          {m.replyTo && (
            <a href={`#m-${m.replyTo.id}`} className={cn("mb-1 block rounded-lg border-l-4 px-2 py-1 text-xs", mine ? "border-primary-foreground/60 bg-primary-foreground/10" : "border-secondary bg-muted")}>
              {m.replyTo.authorName && <div className="font-semibold">{m.replyTo.authorName}</div>}
              <div className="line-clamp-2 opacity-80">{m.replyTo.snippet}</div>
            </a>
          )}
          {m.context && (
            <div className={cn("mb-1 inline-flex max-w-full items-center rounded-full px-2 py-0.5 text-[11px] font-medium", mine ? "bg-primary-foreground/15" : "bg-muted")}>
              {contextHref(m.context)
                ? <Link to={contextHref(m.context) as string} className="truncate">{m.context.type === "community" ? m.context.title : t("dm.contextChip", { title: m.context.title })}</Link>
                : <span className="truncate italic opacity-80">{m.context.title}</span>}
            </div>
          )}
          {m.deleted ? <p className="italic opacity-70">{t("chat.deleted")}</p> : <p className="whitespace-pre-wrap break-words">{m.body}</p>}
          <div className={cn("mt-0.5 text-right text-[10px]", mine ? "text-primary-foreground/70" : "text-muted-foreground")}>
            {m.editedAt && !m.deleted && <span className="mr-1">edited</span>}{hhmm(m.createdAt)}
          </div>
        </div>
        {m.reactions.length > 0 && (
          <div className={cn("-mt-1 flex flex-wrap gap-1", mine ? "justify-end" : "justify-start")}>
            {m.reactions.map((r) => (
              <button key={r.emoji} type="button" onClick={() => react(r.emoji)} aria-pressed={r.me} aria-label={`${r.emoji} ${r.count}`}
                className={cn("min-h-7 rounded-full border bg-card px-2 text-xs shadow-sm", r.me && "border-secondary")}>{r.emoji} {r.count}</button>
            ))}
          </div>
        )}
        {!m.deleted && !m.pending && (
          <div className={cn("absolute top-0 flex opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100", mine ? "-left-9" : "-right-9")}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted" aria-label="Message actions"><MoreVertical className="h-4 w-4" /></button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align={mine ? "end" : "start"}>
                <div className="flex gap-1 px-1 py-1">
                  {QUICK.map((e) => <button key={e} type="button" onClick={() => react(e)} className="h-9 w-9 rounded-full text-lg hover:bg-muted" aria-label={`React ${e}`}>{e}</button>)}
                </div>
                <DropdownMenuItem onClick={onReply}><Reply className="mr-2 h-4 w-4" />Reply</DropdownMenuItem>
                <DropdownMenuItem onClick={() => { navigator.clipboard.writeText(m.body || ""); toast.success("Copied"); }}><Copy className="mr-2 h-4 w-4" />{t("chat.copy")}</DropdownMenuItem>
                {mine && <DropdownMenuItem onClick={onEdit}><Pencil className="mr-2 h-4 w-4" />Edit</DropdownMenuItem>}
                {(mine || canModerate) && <DropdownMenuItem onClick={del} className="text-destructive"><Trash2 className="mr-2 h-4 w-4" />Delete</DropdownMenuItem>}
                {!mine && onMessageSender && m.author && <DropdownMenuItem onClick={onMessageSender}><MessageCircle className="mr-2 h-4 w-4" />{t("groupMsg.message")}</DropdownMenuItem>}
                {!mine && <DropdownMenuItem onClick={onReport}><Flag className="mr-2 h-4 w-4" />Report</DropdownMenuItem>}
                {!mine && m.author && <DropdownMenuItem onClick={() => blockAuthor("message", m.id, m.author!.name)}><Ban className="mr-2 h-4 w-4" />Block</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>
    </li>
  );
}

/**
 * Message list + composer. `composerTop` renders above the input (e.g. the identity chip); `disabled` replaces the
 * composer with a reason (blocked, read-only, request pending …).
 */
export function ChatThread({ chat, placeholder, composerTop, disabled, canModerate, onSend, empty, onMessageSender }: {
  chat: ReturnType<typeof useChat>;
  /** Group chats: tap a sender (or "Message" in the menu) to DM them — anonymously or by name. */
  onMessageSender?: (m: Message) => void;
  placeholder: string;
  composerTop?: ReactNode;
  disabled?: ReactNode;
  canModerate?: boolean;
  onSend: (body: string, replyTo: Message | null) => Promise<void>;
  empty?: ReactNode;
}) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [busy, setBusy] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const lastTyping = useRef(0);

  const lastId = chat.messages[chat.messages.length - 1]?.id;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [lastId, chat.messages.length]);
  useEffect(() => { atBottom.current = true; }, [chat.loading]);

  const submit = async () => {
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    try {
      if (editing) {
        await api(`/messages/${editing.id}`, { method: "PATCH", body: { body } });
        chat.setMessages((prev) => prev.map((x) => (x.id === editing.id ? { ...x, body, editedAt: new Date().toISOString() } : x)));
        setEditing(null);
      } else {
        atBottom.current = true;
        await onSend(body, replyTo);
        setReplyTo(null);
      }
      setText("");
    } catch (e) {
      if (editing) toast.error(e instanceof ApiError ? e.message : t("common.errorTitle"));
    } finally { setBusy(false); }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={scroller}
        className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-muted/30 px-3 py-3 sm:px-5"
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          if (el.scrollTop < 60 && chat.hasMore) chat.loadOlder();
        }}
        role="log"
        aria-live="polite"
        aria-label="Messages"
      >
        {chat.loading && <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>}
        {!chat.loading && chat.messages.length === 0 && (empty || <p className="py-10 text-center text-sm text-muted-foreground">{t("chat.empty")}</p>)}
        <ul>
          {chat.messages.map((m, i) => {
            const prev = chat.messages[i - 1];
            const newDay = !prev || new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString();
            const sameAuthor = prev && !newDay && prev.author?.handle === m.author?.handle && new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60000;
            return (
              <Fragment key={m.id}>
                {newDay && <li className="my-3 flex justify-center"><span className="rounded-full bg-card px-3 py-1 text-xs text-muted-foreground shadow-sm">{dayLabel(new Date(m.createdAt), t)}</span></li>}
                <Bubble m={m} showAuthor={!sameAuthor} group={Boolean(sameAuthor)} canModerate={canModerate}
                  onReply={() => { setReplyTo(m); setEditing(null); }}
                  onEdit={() => { setEditing(m); setReplyTo(null); setText(m.body || ""); }}
                  onReport={() => setReport({ type: "message", id: String(m.id), label: "message" })}
                  onMessageSender={onMessageSender && !m.author?.isMine && m.author ? () => onMessageSender(m) : undefined} />
              </Fragment>
            );
          })}
        </ul>
        {chat.someoneTyping && <p className="mt-2 text-xs italic text-muted-foreground" aria-live="polite">{t("chat.someoneTyping")}</p>}
      </div>

      <div className="border-t bg-background px-3 pb-[calc(0.375rem+var(--safe-bottom,env(safe-area-inset-bottom,0px)))] pt-2 sm:px-5">
        {disabled ? (
          <div className="py-2 text-center text-sm text-muted-foreground">{disabled}</div>
        ) : (
          <div className="space-y-1.5">
            {composerTop}
            {(replyTo || editing) && (
              <div className="flex items-center gap-2 rounded-xl bg-muted px-3 py-2 text-xs">
                <span className="min-w-0 flex-1 truncate">{editing ? t("chat.editing") : t("chat.replyingTo", { name: replyTo?.author?.name || "" })}{replyTo && `: ${replyTo.body || ""}`}</span>
                <button type="button" className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-background" onClick={() => { setReplyTo(null); if (editing) { setEditing(null); setText(""); } }} aria-label="Cancel"><X className="h-4 w-4" /></button>
              </div>
            )}
            <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
              <label htmlFor="chat-input" className="sr-only">{placeholder}</label>
              <textarea
                id="chat-input"
                rows={1}
                value={text}
                maxLength={4000}
                placeholder={placeholder}
                onChange={(e) => {
                  setText(e.target.value);
                  if (Date.now() - lastTyping.current > 3000) { lastTyping.current = Date.now(); chat.notifyTyping(); }
                }}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && window.matchMedia("(pointer: fine)").matches) { e.preventDefault(); submit(); } }}
                className="max-h-32 min-h-[44px] flex-1 resize-none rounded-2xl border bg-card px-4 py-2.5 text-base outline-none focus:border-ring sm:text-sm"
              />
              <Button type="submit" size="icon" className="h-11 w-11 shrink-0 rounded-full" disabled={busy || !text.trim()} aria-label="Send">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : editing ? <Pencil className="h-4 w-4" /> : <Send className="h-4 w-4" />}
              </Button>
            </form>
            <p className="flex items-start gap-1 text-[11px] leading-snug text-muted-foreground"><SmilePlus className="mt-px h-3 w-3 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{t("chat.textOnly")}</span></p>
          </div>
        )}
      </div>
      <ReportDialog target={report} open={Boolean(report)} onOpenChange={(o) => !o && setReport(null)} />
    </div>
  );
}
