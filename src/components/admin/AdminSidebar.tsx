import { Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, Users, Package, Database, LogOut, Shield, Settings, FileText, Flag, UserCog, MessagesSquare,
  ShieldAlert, BarChart3, Megaphone, GraduationCap, Briefcase, UserRoundSearch,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { adminAuthApi, hasRole, type AdminRole } from '@/lib/adminApi';
import { Button } from '@/components/ui/button';

// Minimum role per page mirrors the backend permission matrix (docs/ADMIN_AUDIT.md).
// Removed in round 2: Sellers (merged into Users/Marketplace), Verification, College domains.
const sections: { title: string; items: { name: string; href: string; icon: typeof Users; min: AdminRole }[] }[] = [
  { title: 'Overview', items: [
    { name: 'Dashboard', href: '/admin/dashboard', icon: LayoutDashboard, min: 'moderator' },
    { name: 'Analytics', href: '/admin/analytics', icon: BarChart3, min: 'moderator' },
  ] },
  { title: 'Moderation', items: [
    { name: 'Reports', href: '/admin/reports', icon: Flag, min: 'moderator' },
    { name: 'Content & logs', href: '/admin/moderation', icon: ShieldAlert, min: 'moderator' },
  ] },
  { title: 'Platform', items: [
    { name: 'Communities', href: '/admin/communities', icon: MessagesSquare, min: 'moderator' },
    { name: 'Marketplace', href: '/admin/products', icon: Package, min: 'moderator' },
    { name: 'Freelancing', href: '/admin/tasks', icon: Briefcase, min: 'moderator' },
    { name: 'Freelancer profiles', href: '/admin/freelancers', icon: UserRoundSearch, min: 'moderator' },
    { name: 'Colleges & cities', href: '/admin/colleges', icon: GraduationCap, min: 'moderator' },
    { name: 'College suggestions', href: '/admin/college-suggestions', icon: GraduationCap, min: 'moderator' },
    { name: 'Announcements', href: '/admin/announcements', icon: Megaphone, min: 'moderator' },
  ] },
  { title: 'Administration', items: [
    { name: 'Users', href: '/admin/users', icon: Users, min: 'admin' },
    { name: 'Settings', href: '/admin/settings', icon: Settings, min: 'admin' },
    { name: 'Activity logs', href: '/admin/activity-logs', icon: FileText, min: 'admin' },
    { name: 'Admins', href: '/admin/admins', icon: UserCog, min: 'super_admin' },
    { name: 'Database', href: '/admin/database', icon: Database, min: 'super_admin' },
  ] },
];

const formatRole = (role: string) => role.split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

/** Navigation list, used by the desktop sidebar and the mobile drawer. */
export function AdminNav({ onNavigate }: { onNavigate?: () => void }) {
  const location = useLocation();
  const admin = adminAuthApi.getSession()?.admin;

  const handleLogout = async () => {
    await adminAuthApi.logout();
    window.dispatchEvent(new CustomEvent('admin:logout'));
  };

  return (
    <div className="flex h-full flex-col bg-slate-900 text-white">
      <div className="flex items-center gap-3 border-b border-slate-700 p-5">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500"><Shield className="h-6 w-6 text-white" /></div>
        <div>
          <p className="text-lg font-bold">UniCycle</p>
          <p className="text-xs text-slate-400">Admin Portal</p>
        </div>
      </div>

      <nav className="flex-1 space-y-4 overflow-y-auto p-3" aria-label="Admin">
        {sections.map((s) => {
          const items = s.items.filter((i) => hasRole(admin, i.min));
          if (!items.length) return null;
          return (
            <div key={s.title}>
              <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{s.title}</p>
              {items.map((item) => {
                const isActive = location.pathname === item.href || location.pathname.startsWith(`${item.href}/`);
                return (
                  <Link key={item.href} to={item.href} onClick={onNavigate} aria-current={isActive ? 'page' : undefined}
                    className={cn('flex min-h-[44px] items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors',
                      isActive ? 'bg-emerald-500/20 text-emerald-400' : 'text-slate-300 hover:bg-slate-800 hover:text-white')}>
                    <item.icon className="h-5 w-5 shrink-0" />{item.name}
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>

      <div className="border-t border-slate-700 p-3">
        <div className="rounded-lg bg-slate-800 px-3 py-2">
          <p className="truncate text-sm font-medium">{admin?.fullName || 'Admin'}</p>
          <p className="text-xs text-slate-400">{formatRole(admin?.role || 'admin')}</p>
        </div>
        <Button variant="ghost" onClick={handleLogout} className="mt-2 h-11 w-full justify-start gap-3 text-slate-300 hover:bg-slate-800 hover:text-white">
          <LogOut className="h-5 w-5" />Sign out
        </Button>
      </div>
    </div>
  );
}

/** Fixed sidebar on desktop (md+). */
export function AdminSidebar() {
  return (
    <aside className="fixed inset-y-0 left-0 hidden w-64 md:block">
      <AdminNav />
    </aside>
  );
}
