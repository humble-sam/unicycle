import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/platform/client";
import { realtime } from "@/lib/platform/realtime";
import { useRealtime, useSession } from "@/lib/platform/hooks";
import type { IdentityMode, Message } from "@/lib/platform/types";

export type ChatScope = { kind: "channel"; id: string } | { kind: "conversation"; id: string };

const base = (s: ChatScope) => (s.kind === "channel" ? `/channels/${s.id}` : `/conversations/${s.id}`);
export const topicOf = (s: ChatScope) => `${s.kind}:${s.id}`;

interface Page { messages: Message[]; hasMore: boolean }

/**
 * One chat timeline (community chat or DM): paging, realtime merge, optimistic sends, anonymous typing indicator.
 * Round 2: events carry no user ids. My own messages are recognised by `author.isMine` (REST) or by my opaque
 * handles (realtime broadcasts are viewer-neutral). Typing events carry only an opaque token.
 */
export function useChat(scope: ChatScope, opts: { myHandles?: string[]; typingToken?: string; onIdentityUpdated?: () => void } = {}) {
  const { user } = useSession();
  const qc = useQueryClient();
  const [messages, setMessages] = useState<Message[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [typingAt, setTypingAt] = useState(0);
  const tempId = useRef(-1);
  const handles = useRef<string[]>([]);
  handles.current = opts.myHandles || [];
  const scopeKind = scope.kind;
  const scopeId = scope.id;
  const key = `${scopeKind}:${scopeId}`;
  const markedRef = useRef<{ key: string; id: number }>({ key, id: 0 });
  if (markedRef.current.key !== key) markedRef.current = { key, id: 0 };

  const mark = useCallback((m: Message): Message => (
    m.author && !m.author.isMine && handles.current.includes(m.author.handle) ? { ...m, author: { ...m.author, isMine: true } } : m
  ), []);

  const upsert = useCallback((list: Message[]) => {
    setMessages((prev) => {
      const map = new Map(prev.map((m) => [m.id, m]));
      list.forEach((m) => {
        const old = map.get(m.id);
        // Keep "me" flags on reactions from REST data when merging viewer-neutral broadcasts.
        map.set(m.id, mark(old ? { ...old, ...m, reactions: m.reactions.map((r) => ({ ...r, me: old.reactions.find((o) => o.emoji === r.emoji)?.me || r.me })) } : m));
      });
      return [...map.values()].sort((a, b) => (a.id < 0 ? Infinity : a.id) - (b.id < 0 ? Infinity : b.id));
    });
  }, [mark]);

  const reload = useCallback(() => {
    let cancelled = false;
    setLoading(true); setError(null);
    api<Page>(`${base(scope)}/messages`, { query: { limit: 50 } })
      .then((r) => { if (!cancelled) { setMessages(r.messages.map(mark)); setHasMore(r.hasMore); } })
      .catch((e) => !cancelled && setError(e))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [scope, mark]);

  useEffect(() => { setMessages([]); setHasMore(false); return reload(); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadOlder = useCallback(async () => {
    const oldest = messages.find((m) => m.id > 0);
    if (!oldest || !hasMore) return;
    const r = await api<Page>(`${base(scope)}/messages`, { query: { before: oldest.id, limit: 50 } });
    setHasMore(r.hasMore);
    upsert(r.messages);
  }, [messages, hasMore, scope, upsert]);

  useRealtime([topicOf(scope)], (evt) => {
    const p = evt.payload;
    switch (evt.event) {
      case "message": {
        const m = mark(p as Message);
        if (m.author?.isMine) setMessages((prev) => prev.filter((x) => !(x.pending && x.body === m.body)));
        upsert([m]);
        if (!m.author?.isMine) setTypingAt(0);
        break;
      }
      case "message_updated":
        setMessages((prev) => prev.map((x) => (x.id === p.id ? { ...x, body: p.body ?? x.body, editedAt: p.editedAt ?? x.editedAt } : x)));
        break;
      case "message_deleted":
        setMessages((prev) => prev.map((x) => (x.id === p.id ? { ...x, deleted: true, body: null, reactions: [] } : x)));
        break;
      case "reaction":
        // Absolute count for one emoji; my own "me" flag is kept from my own actions.
        setMessages((prev) => prev.map((x) => {
          if (x.id !== p.messageId) return x;
          const list = x.reactions.filter((r) => r.emoji !== p.emoji);
          const old = x.reactions.find((r) => r.emoji === p.emoji);
          if (p.count > 0) list.push({ emoji: p.emoji, count: p.count, me: old?.me || false });
          return { ...x, reactions: list };
        }));
        break;
      case "typing":
        if (p.token && p.token !== opts.typingToken) setTypingAt(Date.now());
        break;
      case "identity_updated":
        opts.onIdentityUpdated?.();
        reload();
        break;
    }
  });

  // "Someone is typing…" expires after 5 s.
  const [, tick] = useState(0);
  useEffect(() => { if (!typingAt) return; const t = setTimeout(() => tick((n) => n + 1), 5000); return () => clearTimeout(t); }, [typingAt]);
  const someoneTyping = typingAt > 0 && Date.now() - typingAt < 5000;

  // Mark the newest message read immediately when visible (survives quick Back taps and refreshes inbox/badge).
  const lastId = [...messages].reverse().find((m) => m.id > 0)?.id || 0;
  useEffect(() => {
    if (!user || !lastId) return;
    const markRead = () => {
      if (document.visibilityState !== "visible") return;
      if (markedRef.current.key === key && markedRef.current.id >= lastId) return;
      markedRef.current = { key, id: lastId };
      // Optimistically clear the unread pill for this thread while the server write completes.
      qc.setQueriesData<{ items: Array<{ id: string; channelId?: string; unread: number }> }>(
        { queryKey: ["inbox"], predicate: (q) => q.queryKey[1] !== "unread" },
        (old) => old?.items
          ? { ...old, items: old.items.map((it) => (it.id === scopeId || it.channelId === scopeId ? { ...it, unread: 0 } : it)) }
          : old,
      );
      api(`${scopeKind === "channel" ? `/channels/${scopeId}` : `/conversations/${scopeId}`}/read`, { body: { messageId: lastId } })
        .then(() => {
          qc.invalidateQueries({ queryKey: ["inbox"] });
          qc.invalidateQueries({ queryKey: ["conversations"] });
        })
        .catch(() => {
          if (markedRef.current.key === key && markedRef.current.id === lastId) markedRef.current.id = 0;
        });
    };
    markRead();
    document.addEventListener("visibilitychange", markRead);
    window.addEventListener("focus", markRead);
    return () => {
      document.removeEventListener("visibilitychange", markRead);
      window.removeEventListener("focus", markRead);
    };
  }, [lastId, user, key, scopeKind, scopeId, qc]);

  const send = useCallback(async (input: { body: string; replyTo?: Message | null; mode?: IdentityMode; author?: Message["author"] }) => {
    if (!user) return;
    const id = tempId.current--;
    const optimistic: Message = {
      id, channelId: scope.kind === "channel" ? scope.id : null, conversationId: scope.kind === "conversation" ? scope.id : null,
      author: input.author || { handle: "me", name: "You", isAnonymous: input.mode === "anonymous", isMine: true },
      type: "text", body: input.body, deleted: false, context: null,
      replyTo: input.replyTo ? { id: input.replyTo.id, authorName: input.replyTo.author?.name, snippet: (input.replyTo.body || "").slice(0, 120) } : null,
      reactions: [], editedAt: null, createdAt: new Date().toISOString(), pending: true,
    };
    upsert([optimistic]);
    try {
      const r = await api<{ message: Message }>(`${base(scope)}/messages`, {
        body: { body: input.body, replyToId: input.replyTo?.id, ...(scope.kind === "channel" ? { mode: input.mode } : {}) },
      });
      setMessages((prev) => prev.filter((m) => m.id !== id));
      upsert([r.message]);
    } catch (e) {
      setMessages((prev) => prev.filter((m) => m.id !== id));
      toast.error(e instanceof ApiError ? e.message : "Message not sent");
      throw e;
    }
  }, [user, scope, upsert]);

  const notifyTyping = useCallback(() => realtime.sendTyping(topicOf(scope)), [scope]);

  return { messages, hasMore, loading, error, loadOlder, send, someoneTyping, notifyTyping, upsert, setMessages, reload };
}
