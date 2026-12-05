/**
 * Realtime client: WebSocket at /ws first; if it cannot connect (e.g. the host does not proxy WebSockets) it
 * falls back to HTTP long-polling automatically. Subscriptions are reference-counted, so components can
 * subscribe/unsubscribe freely. The connection mode is exposed so the UI can show it honestly.
 */
import { api, getToken, WS_URL } from "./client";

export interface RealtimeEvent<T = any> { id: number; topic: string; event: string; payload: T }
type Listener = (evt: RealtimeEvent) => void;
export type RealtimeMode = "connecting" | "websocket" | "polling" | "offline";

class RealtimeClient {
  private ws: WebSocket | null = null;
  private refs = new Map<string, number>();
  private listeners = new Set<Listener>();
  private modeListeners = new Set<(m: RealtimeMode) => void>();
  private cursor = 0;
  private wsFailures = 0;
  private polling = false;
  private pollAbort: AbortController | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private started = false;
  private token: string | null = null;
  mode: RealtimeMode = "offline";

  private setMode(m: RealtimeMode) {
    this.mode = m;
    this.modeListeners.forEach((fn) => fn(m));
  }

  onMode(fn: (m: RealtimeMode) => void) {
    this.modeListeners.add(fn);
    fn(this.mode);
    return () => this.modeListeners.delete(fn);
  }

  on(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(evt: RealtimeEvent) {
    if (evt.id > this.cursor) this.cursor = evt.id;
    this.listeners.forEach((fn) => {
      try { fn(evt); } catch (e) { console.error(e); }
    });
  }

  get topics() {
    return [...this.refs.keys()];
  }

  subscribe(topics: string[]) {
    const added: string[] = [];
    for (const t of topics) {
      const n = this.refs.get(t) || 0;
      this.refs.set(t, n + 1);
      if (n === 0) added.push(t);
    }
    if (added.length) {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: "subscribe", topics: added, cursor: this.cursor }));
      else if (this.polling) this.restartPoll();
    }
    this.ensureStarted();
    return () => this.unsubscribe(topics);
  }

  private unsubscribe(topics: string[]) {
    const removed: string[] = [];
    for (const t of topics) {
      const n = (this.refs.get(t) || 1) - 1;
      if (n <= 0) { this.refs.delete(t); removed.push(t); } else this.refs.set(t, n);
    }
    if (removed.length && this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: "unsubscribe", topics: removed }));
  }

  sendTyping(topic: string) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: "typing", topic }));
    else if (getToken()) api("/realtime/typing", { body: { topic } }).catch(() => {});
  }

  private ensureStarted() {
    if (this.started) return;
    this.started = true;
    this.connect();
  }

  /** Call after login/logout so the connection re-authenticates. */
  reset() {
    this.stop();
    if (this.refs.size || getToken()) { this.started = true; this.connect(); }
  }

  private stop() {
    this.started = false;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.polling = false;
    this.pollAbort?.abort();
    if (this.ws) { this.ws.onclose = null; this.ws.close(); this.ws = null; }
    this.setMode("offline");
  }

  private wsAllowed: boolean | null = null;

  private async connect() {
    this.token = getToken();
    // The server says whether WebSockets can work on this host (e.g. shared hosting that strips Upgrade headers).
    if (this.wsAllowed === null) {
      try { this.wsAllowed = (await api<{ websocket: boolean }>("/realtime/status")).websocket; } catch { this.wsAllowed = true; }
    }
    // Guests have nothing private to receive; poll public topics only if something is subscribed.
    if (!this.token || !this.wsAllowed || this.wsFailures >= 2 || typeof WebSocket === "undefined") return this.startPolling();
    this.setMode("connecting");
    let opened = false;
    const ws = new WebSocket(WS_URL);
    this.ws = ws;
    const failTimer = setTimeout(() => { if (!opened) ws.close(); }, 6000);
    ws.onopen = () => {
      opened = true;
      clearTimeout(failTimer);
      ws.send(JSON.stringify({ type: "auth", token: this.token }));
    };
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.type === "ready") {
        this.wsFailures = 0;
        this.setMode("websocket");
        if (!this.cursor) this.cursor = msg.cursor;
        const topics = this.topics;
        if (topics.length) ws.send(JSON.stringify({ type: "subscribe", topics, cursor: this.cursor }));
        this.pingTimer = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "ping" })), 25000);
      } else if (msg.type === "event") {
        this.emit(msg);
      }
    };
    ws.onclose = (e) => {
      clearTimeout(failTimer);
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.ws = null;
      if (!this.started) return;
      if (e.code === 4003) return this.startPolling(); // bad token: polling will surface the auth error
      if (!opened || this.mode !== "websocket") this.wsFailures += 1;
      if (this.wsFailures >= 2) return this.startPolling();
      this.setMode("connecting");
      this.retryTimer = setTimeout(() => this.connect(), 1500 * (this.wsFailures + 1));
    };
    ws.onerror = () => { /* handled by onclose */ };
  }

  private startPolling() {
    if (this.polling) return;
    this.polling = true;
    this.setMode("polling");
    this.pollLoop();
  }

  private restartPoll() {
    this.pollAbort?.abort();
  }

  private async pollLoop() {
    let backoff = 1000;
    let handshaken = false;
    while (this.polling) {
      const topics = this.topics.filter((t) => !t.startsWith("user:"));
      if (!getToken() && topics.length === 0) { await new Promise((r) => setTimeout(r, 3000)); continue; }
      this.pollAbort = new AbortController();
      try {
        const query: Record<string, string | number> = { topics: topics.join(",") };
        if (handshaken || this.cursor) query.cursor = this.cursor;
        const startedAt = Date.now();
        const res = await api<{ events: RealtimeEvent[]; cursor: number; topics?: string[] }>("/realtime/poll", { query, signal: this.pollAbort.signal });
        handshaken = true;
        res.events.forEach((e) => this.emit(e));
        this.cursor = Math.max(this.cursor, res.cursor);
        backoff = 1000;
        if (this.mode !== "polling") this.setMode("polling");
        // Guard against tight polling when the server returns immediately with no authorized topics
        // (e.g. stale/expired token in storage) or empty instant responses.
        if (Array.isArray(res.topics) && res.topics.length === 0) {
          await new Promise((r) => setTimeout(r, 5000));
        } else if (res.events.length === 0 && Date.now() - startedAt < 500) {
          await new Promise((r) => setTimeout(r, 1000));
        }
      } catch (e: any) {
        if (e?.name === "AbortError") continue;
        this.setMode("offline");
        await new Promise((r) => setTimeout(r, backoff));
        backoff = Math.min(backoff * 2, 30000);
      }
    }
  }
}

export const realtime = new RealtimeClient();

window.addEventListener("auth:logout", () => realtime.reset());
window.addEventListener("auth:login", () => realtime.reset());
