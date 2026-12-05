import { useEffect, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/shell/Brand";
import { ThemeToggle, LanguageToggle, NotificationBell, GlobalSearch, ProfileAvatarLink } from "@/components/shell/Controls";
import { MobileTabBar } from "@/components/shell/MobileTabBar";
import { NAV_ITEMS, isActive } from "@/components/shell/nav";
import { useSession } from "@/lib/platform/hooks";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

/**
 * Global top bar used by every page (marketplace and community).
 * Signed out: logo, a few text links, two CTAs. Signed in: search, theme, language, bell, profile menu.
 * Sticky with a soft blur once the page scrolls. `transparent` lets the homepage hero show through at the top.
 */
/** hideTabBar: inside an open conversation / group chat the bottom nav is replaced by a back button (like WhatsApp). */
const Header = ({ transparent = false, withSidebar = false, hideTabBar = false, hideOnMobile = false }: { transparent?: boolean; withSidebar?: boolean; hideTabBar?: boolean; hideOnMobile?: boolean }) => {
  const { isSignedIn } = useSession();
  const { t } = useI18n();
  const location = useLocation();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => setOpen(false), [location.pathname]);

  const solid = scrolled || !transparent || open;
  const marketingLinks = [
    { to: "/", label: t("nav.home") },
    { to: "/browse", label: t("nav.marketplace") },
    { to: "/freelancing", label: t("nav.freelancing") },
  ];

  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-full focus:bg-card focus:px-4 focus:py-2 focus:shadow-lg">Skip to content</a>
      <header
        className={cn(
          "sticky top-0 z-50 w-full transition-all duration-300 ease-out-soft",
          hideOnMobile && "hidden lg:block",
          solid ? "surface-glass border-b border-border/60 shadow-[0_1px_0_0_hsl(var(--border)/0.4)]" : "border-b border-transparent bg-transparent",
        )}
      >
        <div className={cn("flex h-16 items-center gap-3 px-4 sm:px-6", !withSidebar && "container")}>
          <Logo className={cn(withSidebar && "lg:hidden")} />

          {isSignedIn ? (
            <>
              <GlobalSearch className="ml-2 hidden max-w-xl flex-1 md:block" />
              <div className="ml-auto flex items-center gap-1">
                <ThemeToggle />
                <LanguageToggle className="hidden sm:inline-flex" />
                <NotificationBell />
                <div className="ml-1"><ProfileAvatarLink /></div>
              </div>
            </>
          ) : (
            <>
              <nav aria-label="Main" className={cn("mx-auto hidden items-center gap-1", withSidebar ? "md:flex lg:hidden" : "md:flex")}>
                {marketingLinks.map((l) => (
                  <NavLink key={l.to} to={l.to} className={({ isActive: a }) => cn("rounded-full px-4 py-2 text-sm font-medium transition-colors hover:bg-foreground/5", a ? "text-foreground" : "text-muted-foreground")}>
                    {l.label}
                  </NavLink>
                ))}
              </nav>
              <div className="ml-auto flex items-center gap-1 md:ml-0">
                <ThemeToggle />
                <LanguageToggle className="hidden sm:inline-flex" />
                <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex"><Link to="/auth">{t("nav.signIn")}</Link></Button>
                <Button asChild size="sm" className="hidden sm:inline-flex"><Link to="/auth?mode=signup">{t("nav.join")}</Link></Button>
                <Button asChild size="sm" className="h-10 sm:hidden"><Link to="/auth">{t("landing.login")}</Link></Button>
              </div>
            </>
          )}
        </div>

        {/* Signed-in pages without the sidebar (marketplace) get a compact link row on desktop. */}
        {isSignedIn && !withSidebar && (
          <nav aria-label="Sections" className="container hidden h-11 items-center gap-1 overflow-x-auto border-t border-border/50 lg:flex">
            {NAV_ITEMS.filter((i) => !["nav.notifications", "nav.profile"].includes(i.key)).map((item) => (
              <Link key={item.key} to={item.to} className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm transition-colors hover:bg-muted", isActive(item, location.pathname) ? "bg-muted font-semibold text-foreground" : "text-muted-foreground")}>
                <item.icon className="h-4 w-4" />{t(item.key)}
              </Link>
            ))}
          </nav>
        )}

        {!isSignedIn && open && (
          <div className="border-t border-border/60 bg-card md:hidden">
            <nav className="container flex flex-col gap-1 py-4" aria-label="Mobile">
              {marketingLinks.map((l) => (
                <Link key={l.to} to={l.to} className="rounded-2xl px-4 py-3 font-medium hover:bg-muted">{l.label}</Link>
              ))}
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Button asChild variant="outline"><Link to="/auth">{t("nav.signIn")}</Link></Button>
                <Button asChild><Link to="/auth?mode=signup">{t("nav.join")}</Link></Button>
              </div>
            </nav>
          </div>
        )}
      </header>
      {!hideTabBar && <MobileTabBar />}
    </>
  );
};

export default Header;
