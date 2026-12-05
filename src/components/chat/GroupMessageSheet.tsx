import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { EyeOff, Flag, Loader2, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { AliasAvatar, AuthorName } from "@/components/identity/Identity";
import { ReportDialog } from "@/components/platform/ReportDialog";
import { useI18n } from "@/i18n";
import { api, ApiError } from "@/lib/platform/client";
import { useSession } from "@/lib/platform/hooks";
import type { IdentityMode, Message } from "@/lib/platform/types";

/**
 * Message someone from a community group chat (round 3, change 3). Opens from a bubble's sender name / avatar or the
 * "Message" item. Step 1: Message anonymously | Message with my name | Report. Step 2: a first message.
 * The server resolves the recipient from the chat message (never a user id), applies blocks, DM privacy, message
 * requests and the one-conversation-per-pair rule, and adds a "from <community> chat" chip. No member list exists.
 */
export function GroupMessageSheet({ message, communityName, onClose }: { message: Message | null; communityName: string; onClose: () => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { user } = useSession();
  const [mode, setMode] = useState<IdentityMode | null>(null);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [reporting, setReporting] = useState(false);
  const open = Boolean(message) && !reporting;
  const close = () => { setMode(null); setBody(""); onClose(); };

  const send = async () => {
    if (!message || !mode || !body.trim()) return;
    setBusy(true);
    try {
      const r = await api<{ id: string }>("/conversations/start", {
        method: "POST", body: { context: { type: "chat_message", id: message.id }, mode, body: body.trim() },
      });
      toast.success(t("groupMsg.sent"));
      close();
      navigate(`/messages/${r.id}`);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t("common.errorTitle"));
    } finally { setBusy(false); }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => { if (!o) close(); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex min-w-0 items-center gap-2">
              {message?.author && <AliasAvatar author={message.author} size={28} />}
              <span className="min-w-0 truncate">{t("groupMsg.title", { name: message?.author?.name || "" })}</span>
            </DialogTitle>
            <DialogDescription>{t("groupMsg.fromChat", { community: communityName })}</DialogDescription>
          </DialogHeader>
          {message?.author && <div className="text-sm"><AuthorName author={message.author} showYou={false} /></div>}
          {!mode ? (
            <div className="grid gap-2">
              <Button variant="outline" className="h-12 justify-start gap-3" onClick={() => setMode("anonymous")}>
                <EyeOff className="h-4 w-4" />
                <span className="min-w-0 truncate">{t("groupMsg.messageAnon")}{user?.anonAlias ? ` · ${user.anonAlias}` : ""}</span>
              </Button>
              <Button variant="outline" className="h-12 justify-start gap-3" onClick={() => setMode("real")}>
                <UserRound className="h-4 w-4" />
                <span className="min-w-0 truncate">{t("groupMsg.messageNamed")}{user?.profile?.full_name ? ` · ${user.profile.full_name}` : ""}</span>
              </Button>
              <Button variant="ghost" className="h-12 justify-start gap-3 text-destructive" onClick={() => setReporting(true)}>
                <Flag className="h-4 w-4" />{t("groupMsg.report")}
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                {mode === "anonymous" ? t("alias.chip", { name: user?.anonAlias || t("identity.anonymous") }) : t("identity.chatAs", { name: user?.profile?.full_name || "" })} · {t("dm.modeFixed")}
              </p>
              <label className="sr-only" htmlFor="group-dm-first">{t("groupMsg.firstMessage")}</label>
              <Textarea id="group-dm-first" autoFocus rows={3} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} placeholder={t("groupMsg.firstMessage")} />
              <DialogFooter className="gap-2 sm:gap-0">
                <Button variant="ghost" onClick={() => setMode(null)}>{t("common.back")}</Button>
                <Button onClick={send} disabled={busy || !body.trim()}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{t("groupMsg.send")}</Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <ReportDialog
        target={message && reporting ? { type: "message", id: String(message.id), label: "message" } : null}
        open={reporting}
        onOpenChange={(o) => { if (!o) { setReporting(false); close(); } }}
      />
    </>
  );
}
