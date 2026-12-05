import { Home, Store, Briefcase, MessageCircle, CalendarDays, Bell, User, type LucideIcon } from "lucide-react";

export interface NavItem { key: string; to: string; icon: LucideIcon; match?: (path: string) => boolean; authOnly?: boolean; guestGated?: boolean }

// Round 2: Explore is gone (redirects to Home → Everything); Freelancing is a main destination.
export const NAV_ITEMS: NavItem[] = [
  { key: "nav.home", to: "/home", icon: Home, match: (p) => p === "/home" || p === "/" || p.startsWith("/c/") || p.startsWith("/p/") },
  { key: "nav.freelancing", to: "/freelancing", icon: Briefcase, match: (p) => p.startsWith("/freelancing"), guestGated: true },
  { key: "nav.marketplace", to: "/browse", icon: Store, match: (p) => p.startsWith("/browse") || p.startsWith("/product") || p === "/sell" || p === "/dashboard" || p.startsWith("/edit/") },
  { key: "nav.messages", to: "/messages", icon: MessageCircle, authOnly: true, guestGated: true },
  { key: "nav.events", to: "/events", icon: CalendarDays },
  { key: "nav.notifications", to: "/notifications", icon: Bell, authOnly: true },
  { key: "nav.profile", to: "/me", icon: User, authOnly: true, guestGated: true, match: (p) => p === "/me" || p === "/settings" || p === "/wishlist" || p === "/saved" },
];

// Bottom tab bar on mobile (signed in and guests): exactly these five.
export const TAB_ITEMS = ["nav.home", "nav.freelancing", "nav.marketplace", "nav.messages", "nav.profile"];

export const isActive = (item: NavItem, path: string) => (item.match ? item.match(path) : path === item.to || path.startsWith(`${item.to}/`));
