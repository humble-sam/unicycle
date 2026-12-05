import { Fragment, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  Briefcase, ShoppingBag, Coffee, Globe, MapPin, GraduationCap, TrendingUp, Sparkles, Users, BadgeCheck,
  Award, Sunrise, PenLine, HeartHandshake, Trophy, ShieldCheck, type LucideIcon, Code2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { mediaSrc } from "@/lib/platform/client";
import type { Accent } from "@/lib/platform/types";

// ---- Accents -------------------------------------------------------------------------------------

export const ACCENT: Record<Accent, { text: string; bg: string; soft: string; ring: string; border: string; dot: string }> = {
  sky: { text: "text-community-sky", bg: "bg-community-sky", soft: "bg-community-sky/10", ring: "ring-community-sky/30", border: "border-community-sky/30", dot: "bg-community-sky" },
  emerald: { text: "text-community-emerald", bg: "bg-community-emerald", soft: "bg-community-emerald/10", ring: "ring-community-emerald/30", border: "border-community-emerald/30", dot: "bg-community-emerald" },
  violet: { text: "text-community-violet", bg: "bg-community-violet", soft: "bg-community-violet/10", ring: "ring-community-violet/30", border: "border-community-violet/30", dot: "bg-community-violet" },
  amber: { text: "text-community-amber", bg: "bg-community-amber", soft: "bg-community-amber/10", ring: "ring-community-amber/30", border: "border-community-amber/30", dot: "bg-community-amber" },
  rose: { text: "text-community-rose", bg: "bg-community-rose", soft: "bg-community-rose/10", ring: "ring-community-rose/30", border: "border-community-rose/30", dot: "bg-community-rose" },
  slate: { text: "text-community-slate", bg: "bg-community-slate", soft: "bg-community-slate/10", ring: "ring-community-slate/30", border: "border-community-slate/30", dot: "bg-community-slate" },
};
export const accentOf = (a?: string | null) => ACCENT[(a as Accent) in ACCENT ? (a as Accent) : "sky"];

const ICONS: Record<string, LucideIcon> = {
  briefcase: Briefcase, "shopping-bag": ShoppingBag, coffee: Coffee, globe: Globe, "map-pin": MapPin,
  "graduation-cap": GraduationCap, "trending-up": TrendingUp, sparkles: Sparkles, users: Users,
  "badge-check": BadgeCheck, award: Award, sunrise: Sunrise, "pen-line": PenLine, "heart-handshake": HeartHandshake,
  trophy: Trophy, "shield-check": ShieldCheck, code: Code2,
};
export const iconFor = (name?: string | null): LucideIcon => (name && ICONS[name]) || Users;

export function CommunityIcon({ icon, accent, size = "md", className }: { icon?: string; accent?: string; size?: "sm" | "md" | "lg"; className?: string }) {
  const Icon = iconFor(icon);
  const a = accentOf(accent);
  const dims = { sm: "h-7 w-7 rounded-lg [&_svg]:h-3.5 [&_svg]:w-3.5", md: "h-10 w-10 rounded-xl [&_svg]:h-5 [&_svg]:w-5", lg: "h-16 w-16 rounded-2xl [&_svg]:h-8 [&_svg]:w-8" }[size];
  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center", a.soft, a.text, dims, className)} aria-hidden="true">
      <Icon />
    </span>
  );
}

// ---- Avatars -------------------------------------------------------------------------------------

const initials = (name?: string | null) => (name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";

export function UserAvatar({ name, src, size = 36, online, className }: { name?: string | null; src?: string | null; size?: number; online?: boolean; className?: string }) {
  const url = mediaSrc(src);
  return (
    <span className={cn("relative inline-flex shrink-0", className)} style={{ width: size, height: size }}>
      {url ? (
        <img src={url} alt="" loading="lazy" className="h-full w-full rounded-full object-cover bg-muted" />
      ) : (
        <span className="flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br from-sky-200 to-indigo-200 font-semibold text-slate-700 dark:from-sky-900 dark:to-indigo-900 dark:text-sky-100" style={{ fontSize: size * 0.38 }} aria-hidden="true">
          {initials(name)}
        </span>
      )}
      {online !== undefined && (
        <span className={cn("absolute bottom-0 right-0 rounded-full border-2 border-card", online ? "bg-success" : "bg-muted-foreground/40")} style={{ width: size * 0.3, height: size * 0.3 }} aria-label={online ? "online" : "offline"} />
      )}
    </span>
  );
}

export function VerifiedBadge({ className }: { className?: string }) {
  return <BadgeCheck className={cn("inline h-4 w-4 text-secondary", className)} aria-label="Verified student" />;
}

export function UserLink({ user, className, anonymous }: { user: { username: string | null; name: string; isVerifiedStudent?: boolean } | null; className?: string; anonymous?: boolean }) {
  if (user && !user.username) return <span className={cn("font-medium text-muted-foreground", className)}>{user.name || "Deleted user"}</span>;
  if (!user) return <span className={cn("font-medium text-muted-foreground", className)}>{anonymous ? "Anonymous" : "[deleted]"}</span>;
  return (
    <Link to={`/u/${user.username}`} className={cn("inline-flex items-center gap-1 font-medium hover:underline", className)}>
      {user.name || user.username}
      {user.isVerifiedStudent && <VerifiedBadge className="h-3.5 w-3.5" />}
    </Link>
  );
}

// ---- Time ------------------------------------------------------------------------------------------

export function timeAgo(iso: string | Date) {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  const s = Math.max(0, Math.round((Date.now() - d.getTime()) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  const days = Math.round(h / 24);
  if (days < 7) return `${days}d`;
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

export function TimeAgo({ date, className }: { date: string; className?: string }) {
  return <time dateTime={date} title={new Date(date).toLocaleString()} className={cn("text-muted-foreground", className)}>{timeAgo(date)}</time>;
}

export const formatINR = (n?: number | null) => (n === null || n === undefined ? "" : n === 0 ? "Free" : `₹${n.toLocaleString("en-IN")}`);
export const compact = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));

// ---- Safe rich text ----------------------------------------------------------------------------------
// A tiny markdown subset rendered as React elements (never HTML strings): **bold**, *italic*, `code`,
// http(s) links, @mentions, line breaks, "- " bullet lists and "> " quotes.

const INLINE = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`|https?:\/\/[^\s<>"')]+|(?<![\w@])@[a-z0-9_]{3,30}\b)/gi;

function renderInline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(INLINE)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push(text.slice(last, idx));
    const tok = m[0];
    const key = `${keyBase}-${i++}`;
    if (tok.startsWith("**")) out.push(<strong key={key}>{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith("`")) out.push(<code key={key} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">{tok.slice(1, -1)}</code>);
    else if (tok.startsWith("*")) out.push(<em key={key}>{tok.slice(1, -1)}</em>);
    else if (tok.startsWith("@")) out.push(<Link key={key} to={`/u/${tok.slice(1).toLowerCase()}`} className="font-medium text-secondary hover:underline">{tok}</Link>);
    else {
      const href = tok.replace(/[.,;:!?]+$/, "");
      out.push(<a key={key} href={href} target="_blank" rel="noopener noreferrer nofollow ugc" className="break-all text-secondary underline-offset-2 hover:underline">{href}</a>);
      if (href.length < tok.length) out.push(tok.slice(href.length));
    }
    last = idx + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function RichText({ text, className, clamp }: { text?: string | null; className?: string; clamp?: boolean }) {
  if (!text) return null;
  const blocks: ReactNode[] = [];
  const lines = text.split(/\r?\n/);
  let list: string[] = [];
  const flushList = () => {
    if (!list.length) return;
    const k = blocks.length;
    blocks.push(<ul key={`ul-${k}`} className="my-1 list-disc pl-5">{list.map((li, j) => <li key={j}>{renderInline(li, `li-${k}-${j}`)}</li>)}</ul>);
    list = [];
  };
  lines.forEach((line, n) => {
    if (/^\s*[-*]\s+/.test(line)) { list.push(line.replace(/^\s*[-*]\s+/, "")); return; }
    flushList();
    if (/^>\s?/.test(line)) blocks.push(<blockquote key={n} className="my-1 border-l-2 border-border pl-3 text-muted-foreground">{renderInline(line.replace(/^>\s?/, ""), `q-${n}`)}</blockquote>);
    else if (line.trim() === "") blocks.push(<div key={n} className="h-2" />);
    else blocks.push(<p key={n}>{renderInline(line, `p-${n}`)}</p>);
  });
  flushList();
  return <div className={cn("space-y-0.5 break-words text-pretty leading-relaxed", clamp && "line-clamp-4", className)}>{blocks.map((b, i) => <Fragment key={i}>{b}</Fragment>)}</div>;
}

// ---- States ------------------------------------------------------------------------------------------

export function EmptyState({ icon: Icon = Sparkles, title, body, action, className }: { icon?: LucideIcon; title: string; body?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-3xl border border-dashed bg-card/50 px-6 py-14 text-center", className)}>
      <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground"><Icon className="h-6 w-6" /></span>
      <h3 className="text-base font-semibold">{title}</h3>
      {body && <div className="mt-1 max-w-sm text-sm text-muted-foreground">{body}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  const message = error instanceof Error ? error.message : "Something went wrong";
  return (
    <div role="alert" className={cn("rounded-3xl border border-destructive/30 bg-destructive/5 px-6 py-8 text-center", className)}>
      <p className="font-medium text-destructive">{message}</p>
      {onRetry && <button type="button" onClick={onRetry} className="mt-3 text-sm font-semibold text-foreground underline underline-offset-4">Try again</button>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-xl bg-muted", className)} aria-hidden="true" />;
}

export function PostSkeleton() {
  return (
    <div className="surface p-5" aria-hidden="true">
      <div className="flex items-center gap-3"><Skeleton className="h-8 w-8 rounded-full" /><Skeleton className="h-3 w-40" /></div>
      <Skeleton className="mt-4 h-5 w-3/4" />
      <Skeleton className="mt-2 h-4 w-full" />
      <Skeleton className="mt-2 h-4 w-2/3" />
    </div>
  );
}

const FLAIR_STYLES: Record<string, string> = {
  sky: "bg-community-sky/10 text-community-sky border-community-sky/25",
  emerald: "bg-community-emerald/10 text-community-emerald border-community-emerald/25",
  violet: "bg-community-violet/10 text-community-violet border-community-violet/25",
  amber: "bg-community-amber/10 text-community-amber border-community-amber/25",
  rose: "bg-community-rose/10 text-community-rose border-community-rose/25",
  slate: "bg-muted text-muted-foreground border-border",
};

export function FlairPill({ flair, className }: { flair: { name: string; color?: string } ; className?: string }) {
  return <span className={cn("pill", FLAIR_STYLES[flair.color || "slate"] || FLAIR_STYLES.slate, className)}>{flair.name}</span>;
}
