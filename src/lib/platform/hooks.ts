import { useEffect, useRef, useState, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./client";
import { realtime, type RealtimeEvent, type RealtimeMode } from "./realtime";
import type { PlatformStatus } from "./types";

export interface SessionUser {
  id: string;
  email: string;
  /** false until the user has a mobile number, a college and accepted the Privacy Policy + Disclaimer */
  onboarded?: boolean;
  /** Round 3: what the "Complete your profile" screen still needs */
  missing?: ("phone" | "college" | "profile")[];
  /** Masked mobile number (the full number never reaches the browser) */
  phoneMasked?: string | null;
  /** The user's one permanent anonymous name (only ever sent to its owner) */
  anonAlias?: string | null;
  googleConnected?: boolean;
  profile: {
    full_name?: string; username?: string; avatar_url?: string | null; college?: string | null; college_id?: string | null;
    city?: string | null; city_id?: string | null; default_identity_mode?: "anonymous" | "real"; created_at?: string;
    college_is_other?: boolean;
  };
}

function readSession(): SessionUser | null {
  if (!localStorage.getItem("access_token")) return null;
  try {
    return JSON.parse(localStorage.getItem("user") || "null");
  } catch {
    return null;
  }
}

/** Current signed-in user (from the marketplace auth store), kept in sync across tabs and login/logout. */
export function useSession() {
  const [user, setUser] = useState<SessionUser | null>(readSession);
  useEffect(() => {
    const sync = () => setUser(readSession());
    window.addEventListener("auth:logout", sync);
    window.addEventListener("auth:login", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("auth:logout", sync);
      window.removeEventListener("auth:login", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return { user, isSignedIn: Boolean(user) };
}

/** Subscribe to realtime topics; handler receives every event for those topics. */
export function useRealtime(topics: (string | null | undefined)[], handler: (evt: RealtimeEvent) => void) {
  const ref = useRef(handler);
  ref.current = handler;
  const key = topics.filter(Boolean).sort().join("|");
  useEffect(() => {
    const list = key ? key.split("|") : [];
    if (!list.length) return;
    const wanted = new Set(list);
    const off = realtime.on((evt) => { if (wanted.has(evt.topic)) ref.current(evt); });
    const unsub = realtime.subscribe(list);
    return () => { off(); unsub(); };
  }, [key]);
}

export function useRealtimeMode(): RealtimeMode {
  const [mode, setMode] = useState<RealtimeMode>(realtime.mode);
  useEffect(() => { const off = realtime.onMode(setMode); return () => { off(); }; }, []);
  return mode;
}

export function usePlatformStatus() {
  return useQuery({ queryKey: ["platform-status"], queryFn: () => api<PlatformStatus>("/platform/status"), staleTime: 5 * 60 * 1000 });
}

/** Adds data-revealed when the element scrolls into view (CSS .reveal handles the animation). */
export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!("IntersectionObserver" in window)) { el.dataset.revealed = "true"; return; }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) { (e.target as HTMLElement).dataset.revealed = "true"; io.unobserve(e.target); } });
    }, { rootMargin: "0px 0px -10% 0px", threshold: 0.1 });
    el.classList.add("reveal");
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return ref;
}

/** Debounced value helper for search inputs. */
export function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

export function useInterval(fn: () => void, ms: number | null) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (ms === null) return;
    const t = setInterval(() => ref.current(), ms);
    return () => clearInterval(t);
  }, [ms]);
}

export function useCopy() {
  const [copied, setCopied] = useState(false);
  const copy = useCallback(async (text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ }
  }, []);
  return { copied, copy };
}
