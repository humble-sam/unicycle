import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { MessageCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { IdentityToggle } from "@/components/identity/Identity";
import { useLoginSheet } from "@/components/auth/LoginSheet";
import { useI18n } from "@/i18n";
import { api, ApiError } from "@/lib/platform/client";
import { useSession } from "@/lib/platform/hooks";
import type { IdentityMode } from "@/lib/platform/types";

export type ChatContext = { type: "post" | "comment" | "listing" | "task" | "freelancer"; id: string };

interface MySettings { settings: { fullName: string; defaultIdentityMode: IdentityMode } }

/** Settings of the signed-in user (default identity mode, display name, …). */
export function useMySettings(enabled = true) {
  const { isSignedIn } = useSession();
  return useQuery({ queryKey: ["me", "settings"], queryFn: () => api<MySettings>("/me/settings"), enabled: enabled && isSignedIn, staleTime: 60000 });
}

/**
 * "Message" button for a post, comment, listing or task. Opens a dialog where I choose how I appear in this chat
 * (anonymous or my name — fixed for the conversation, except a later one-way reveal) and write the first message.
 * The server resolves who receives it from the context; one conversation exists per pair of accounts.
 */
export function StartChatButton({
  context, label, children, variant = "outline", size = "sm", className, defaultMessage = "",
}: {
  context: ChatContext;
  label?: string;
  children?: ReactNode;
  variant?: "default" | "outline" | "ghost" | "secondary";
  size?: "sm" | "default" | "lg";
  className?: string;
  defaultMessage?: string;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { requireAuth } = useLoginSheet();
  const { user: sessionUser } = useSession();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<IdentityMode | null>(null);
  const [body, setBody] = useState(defaultMessage);
  const [busy, setBusy] = useState(false);
  const settings = useMySettings(open);
  const effectiveMode: IdentityMode = mode || settings.data?.settings.defaultIdentityMode || "anonymous";

  const send = async () => {
    if (!body.trim()) return;
    setBusy(true);
    try {
      const r = await api<{ id: string; existing: boolean }>("/conversations/start", { body: { context, mode: effectiveMode, body: body.trim() } });
      setOpen(false);
      setBody(defaultMessage);
      if (r.existing) toast.message(t("dm.addedToExisting"));
      navigate(`/messages/${r.id}`);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t("common.errorTitle"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button type="button" variant={variant} size={size} className={className} onClick={() => { if (requireAuth()) setOpen(true); }}>
        {children || (<><MessageCircle className="h-4 w-4" />{label || t("dm.message")}</>)}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("dm.startTitle")}</DialogTitle>
            <DialogDescription>{t("dm.startBody")}</DialogDescription>
          </DialogHeader>
          <IdentityToggle
            mode={effectiveMode}
            onChange={setMode}
            verb="chat"
            alias={sessionUser?.anonAlias}
            displayName={settings.data?.settings.fullName}
          />
          <p className="text-xs text-muted-foreground">{t("dm.modeFixed")}</p>
          <label className="sr-only" htmlFor="dm-first">{t("dm.firstMessage")}</label>
          <Textarea id="dm-first" value={body} onChange={(e) => setBody(e.target.value)} rows={4} maxLength={4000} placeholder={t("dm.firstMessage")} />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>{t("common.cancel")}</Button>
            <Button onClick={send} disabled={busy || !body.trim()}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{t("common.send")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
