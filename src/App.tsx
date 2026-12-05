import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, useLocation, useNavigate, Navigate, useParams } from "react-router-dom";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { ThemeProvider } from "next-themes";
import { I18nProvider } from "./i18n";
import { useSession } from "./lib/platform/hooks";
import { authApi } from "./lib/api";
import { LoginSheetProvider } from "./components/auth/LoginSheet";
import Index from "./pages/Index";
import NotFound from "./pages/NotFound";
import MaintenancePage from "./pages/MaintenancePage";
import ErrorBoundary from "./components/ErrorBoundary";

const AuthPage = lazy(() => import("./pages/AuthPage"));
const OnboardingPage = lazy(() => import("./pages/OnboardingPage"));
const SellPage = lazy(() => import("./pages/SellPage"));
const NewFlatPage = lazy(() => import("./pages/NewFlatPage"));
const BrowsePage = lazy(() => import("./pages/BrowsePage"));
const ProductDetailPage = lazy(() => import("./pages/ProductDetailPage"));
const EditProductPage = lazy(() => import("./pages/EditProductPage"));
const TermsPage = lazy(() => import("./pages/TermsPage"));
const PrivacyPage = lazy(() => import("./pages/PrivacyPage"));
const DisclaimerPage = lazy(() => import("./pages/DisclaimerPage"));
const AboutPage = lazy(() => import("./pages/AboutPage"));
const SafetyPage = lazy(() => import("./pages/SafetyPage"));
const AmbassadorsPage = lazy(() => import("./pages/AmbassadorsPage"));
const HelpPage = lazy(() => import("./pages/HelpPage"));

// Community, chat, DMs, freelancing, profile
const HomeFeedPage = lazy(() => import("./pages/HomeFeedPage"));
const NotificationsPage = lazy(() => import("./pages/NotificationsPage"));
const SearchPage = lazy(() => import("./pages/SearchPage"));
const MessagesPage = lazy(() => import("./pages/MessagesPage"));
const EventsPage = lazy(() => import("./pages/EventsPage"));
const EventDetailPage = lazy(() => import("./pages/EventsPage").then((m) => ({ default: m.EventDetailPage })));
const MePage = lazy(() => import("./pages/MePage"));
const SettingsPage = lazy(() => import("./pages/SettingsPage"));
const InvitePage = lazy(() => import("./pages/InvitePage"));
const FreelancingPage = lazy(() => import("./pages/FreelancingPage"));
const NewTaskPage = lazy(() => import("./pages/NewTaskPage"));
const TaskDetailPage = lazy(() => import("./pages/TaskDetailPage"));
const FreelancerProfilePage = lazy(() => import("./pages/FreelancerProfilePage"));
const AdminFreelancers = lazy(() => import("./pages/admin/AdminFreelancers"));
const AdminCollegeSuggestions = lazy(() => import("./pages/admin/AdminRound3").then((m) => ({ default: m.AdminCollegeSuggestions })));
const AdminDuplicatePhones = lazy(() => import("./pages/admin/AdminRound3").then((m) => ({ default: m.AdminDuplicatePhones })));
const CommunityLayout = lazy(() => import("./pages/community/CommunityLayout"));
const CommunityPosts = lazy(() => import("./pages/community/CommunityPosts"));
const CommunityChat = lazy(() => import("./pages/community/CommunityChat"));
const CommunityEvents = lazy(() => import("./pages/community/CommunityEvents"));
const CommunityAbout = lazy(() => import("./pages/community/CommunityAbout"));
const CommunityMod = lazy(() => import("./pages/community/CommunityMod"));
const CommunitySettings = lazy(() => import("./pages/community/CommunitySettings"));
const PostPage = lazy(() => import("./pages/community/PostPage"));
const SubmitPage = lazy(() => import("./pages/community/SubmitPage"));

// Admin
const AdminLayout = lazy(() => import("./components/admin/AdminLayout").then((m) => ({ default: m.AdminLayout })));
const AdminLoginPage = lazy(() => import("./pages/admin/AdminLoginPage"));
const admin = (name: string) => lazy(() => import("./pages/admin/AdminPages").then((m) => ({ default: (m as unknown as Record<string, () => JSX.Element>)[name] })));
const A = {
  Dashboard: admin("AdminDashboard"), Analytics: admin("AdminAnalytics"), Reports: admin("AdminReports"), Moderation: admin("AdminModeration"),
  Communities: admin("AdminCommunities"), Products: admin("AdminProducts"), Tasks: admin("AdminTasks"), Colleges: admin("AdminColleges"),
  Announcements: admin("AdminAnnouncements"), Users: admin("AdminUsers"), UserDetail: admin("AdminUserDetail"), Settings: admin("AdminSettings"),
  ActivityLogs: admin("AdminActivityLogs"), Admins: admin("AdminAdmins"), Database: admin("AdminDatabase"),
};

const PageFallback = () => (
  <div className="flex min-h-[60vh] items-center justify-center" role="status" aria-label="Loading">
    <div className="h-8 w-8 animate-spin rounded-full border-4 border-secondary border-t-transparent" />
  </div>
);

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 15000, refetchOnWindowFocus: false } } });

// Round 3: "Community Chat" (formerly "Campus Lounge") is now "Coding Community"; the server also redirects old slugs.
const OldSlugRedirect = () => {
  const { "*": rest } = useParams();
  return <Navigate to={`/c/coding-community${rest ? `/${rest}` : ""}`} replace />;
};

// Non-blocking maintenance check (the API itself also enforces maintenance with 503s). Fails open.
const MaintenanceCheck = ({ children }: { children: ReactNode }) => {
  const location = useLocation();
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const response = await fetch(`${import.meta.env.VITE_API_URL || (import.meta.env.PROD ? "/api" : "http://localhost:3000/api")}/admin/settings/public/status`);
        if (response.ok && !cancelled) setMaintenanceMode((await response.json()).maintenance_mode === true);
      } catch {
        if (!cancelled) setMaintenanceMode(false);
      }
    };
    check();
    const t = setInterval(check, 5 * 60 * 1000);
    return () => { cancelled = true; clearInterval(t); };
  }, []);
  if (maintenanceMode && !location.pathname.startsWith("/admin")) return <MaintenancePage />;
  return <>{children}</>;
};

/**
 * Signed-in users without a college must finish onboarding (the API answers 403 ONBOARDING_REQUIRED otherwise).
 * Legal pages stay reachable so people can read what they consent to.
 */
const OPEN_PATHS = /^\/(onboarding|privacy|disclaimer|terms|auth|admin|maintenance)(\/|$)/;
const OnboardingGate = ({ children }: { children: ReactNode }) => {
  const { user } = useSession();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  useEffect(() => { if (user) authApi.getUser().catch(() => {}); }, [user?.id]); // refresh the stored session once
  useEffect(() => {
    const go = () => { if (!OPEN_PATHS.test(window.location.pathname)) navigate(`/onboarding?next=${encodeURIComponent(window.location.pathname)}`, { replace: true }); };
    window.addEventListener("auth:onboarding", go);
    return () => window.removeEventListener("auth:onboarding", go);
  }, [navigate]);
  if (user && user.onboarded === false && !OPEN_PATHS.test(pathname)) {
    return <Navigate to={`/onboarding?next=${encodeURIComponent(pathname + search)}`} replace />;
  }
  return <>{children}</>;
};

const App = () => (
  <ErrorBoundary>
  <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange storageKey="unicycle.theme">
  <I18nProvider>
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <LoginSheetProvider>
        <MaintenanceCheck>
        <OnboardingGate>
          <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/" element={<Index />} />
            <Route path="/auth" element={<AuthPage />} />
            <Route path="/onboarding" element={<OnboardingPage />} />
            <Route path="/terms" element={<TermsPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/disclaimer" element={<DisclaimerPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/safety" element={<SafetyPage />} />
            <Route path="/ambassadors" element={<AmbassadorsPage />} />
            <Route path="/maintenance" element={<MaintenancePage />} />
            <Route path="/help" element={<HelpPage />} />

            {/* Marketplace */}
            <Route path="/browse" element={<BrowsePage />} />
            <Route path="/sell" element={<SellPage />} />
            <Route path="/sell/flat" element={<NewFlatPage />} />
            <Route path="/dashboard" element={<Navigate to="/browse?mine=1" replace />} />
            <Route path="/product/:id" element={<ProductDetailPage />} />
            <Route path="/products/:id" element={<ProductDetailPage />} />
            <Route path="/edit/:id" element={<EditProductPage />} />

            {/* Freelancing */}
            <Route path="/freelancing" element={<FreelancingPage />} />
            <Route path="/freelancing/new" element={<NewTaskPage />} />
            <Route path="/freelancing/f/:id" element={<FreelancerProfilePage />} />
            <Route path="/freelancing/:taskId" element={<TaskDetailPage />} />

            {/* Communities, chat, DMs, profile */}
            <Route path="/home" element={<HomeFeedPage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/messages" element={<MessagesPage />} />
            <Route path="/messages/:conversationId" element={<MessagesPage />} />
            <Route path="/events" element={<EventsPage />} />
            <Route path="/events/:eventId" element={<EventDetailPage />} />
            <Route path="/me" element={<MePage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/invite/:token" element={<InvitePage />} />
            <Route path="/submit" element={<SubmitPage />} />
            <Route path="/p/:postId" element={<PostPage />} />
            <Route path="/c/campus-lounge/*" element={<OldSlugRedirect />} />
            <Route path="/c/community-chat/*" element={<OldSlugRedirect />} />
            {/* Renamed in round 3: Buy & Sell community -> Coding Community. */}
            <Route path="/c/buy-sell/*" element={<OldSlugRedirect />} />
            <Route path="/c/:slug/p/:postId" element={<PostPage />} />
            <Route path="/c/:slug/submit" element={<SubmitPage />} />
            <Route path="/c/:slug/chat/*" element={<CommunityLayout bare />}>
              <Route path="*" element={<CommunityChat />} />
            </Route>
            <Route path="/c/:slug" element={<CommunityLayout />}>
              <Route index element={<CommunityPosts />} />
              <Route path="events" element={<CommunityEvents />} />
              <Route path="about" element={<CommunityAbout />} />
              <Route path="mod" element={<CommunityMod />} />
              <Route path="settings" element={<CommunitySettings />} />
            </Route>

            {/* Removed in round 2 → redirects */}
            <Route path="/explore" element={<Navigate to="/home?tab=everything" replace />} />
            <Route path="/communities" element={<Navigate to="/home?tab=everything" replace />} />
            <Route path="/saved" element={<Navigate to="/me?tab=saved" replace />} />
            <Route path="/wishlist" element={<Navigate to="/me?tab=wishlist" replace />} />
            <Route path="/profile" element={<Navigate to="/me" replace />} />
            <Route path="/u/:username" element={<Navigate to="/home" replace />} />

            {/* Admin */}
            <Route path="/admin/login" element={<AdminLoginPage />} />
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<Navigate to="/admin/dashboard" replace />} />
              <Route path="dashboard" element={<A.Dashboard />} />
              <Route path="analytics" element={<A.Analytics />} />
              <Route path="reports" element={<A.Reports />} />
              <Route path="moderation" element={<A.Moderation />} />
              <Route path="communities" element={<A.Communities />} />
              <Route path="products" element={<A.Products />} />
              <Route path="tasks" element={<A.Tasks />} />
              <Route path="freelancers" element={<AdminFreelancers />} />
              <Route path="college-suggestions" element={<AdminCollegeSuggestions />} />
              <Route path="duplicate-phones" element={<AdminDuplicatePhones />} />
              <Route path="colleges" element={<A.Colleges />} />
              <Route path="announcements" element={<A.Announcements />} />
              <Route path="users" element={<A.Users />} />
              <Route path="users/:id" element={<A.UserDetail />} />
              <Route path="settings" element={<A.Settings />} />
              <Route path="activity-logs" element={<A.ActivityLogs />} />
              <Route path="admins" element={<A.Admins />} />
              <Route path="database" element={<A.Database />} />
            </Route>

            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
        </OnboardingGate>
        </MaintenanceCheck>
        </LoginSheetProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
  </I18nProvider>
  </ThemeProvider>
  </ErrorBoundary>
);

export default App;
