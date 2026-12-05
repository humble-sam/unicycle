import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Menu, Shield } from 'lucide-react';
import { adminAuthApi } from '@/lib/adminApi';
import { AdminNav, AdminSidebar } from './AdminSidebar';
import { Toaster } from '@/components/ui/sonner';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';

export function AdminLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!adminAuthApi.isAuthenticated()) {
      navigate('/admin/login');
      return;
    }
    // Refresh the stored role so the navigation matches the server's view.
    adminAuthApi.getMe();
    const handleLogout = () => navigate('/admin/login');
    window.addEventListener('admin:logout', handleLogout);
    return () => window.removeEventListener('admin:logout', handleLogout);
  }, [navigate]);

  useEffect(() => {
    if (location.pathname === '/admin' || location.pathname === '/admin/') navigate('/admin/dashboard', { replace: true });
  }, [location.pathname, navigate]);

  return (
    <div className="min-h-[100dvh] overflow-x-hidden bg-muted/40">
      <AdminSidebar />

      {/* Mobile top bar + drawer */}
      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-slate-900 px-2 text-white md:hidden">
        <Button variant="ghost" size="icon" className="h-11 w-11 text-white hover:bg-slate-800" onClick={() => setMenuOpen(true)} aria-label="Open admin menu">
          <Menu className="h-5 w-5" />
        </Button>
        <Shield className="h-5 w-5 text-emerald-400" />
        <span className="font-semibold">UniCycle Admin</span>
      </header>
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className="w-72 max-w-[85vw] border-0 p-0">
          <SheetTitle className="sr-only">Admin menu</SheetTitle>
          <AdminNav onNavigate={() => setMenuOpen(false)} />
        </SheetContent>
      </Sheet>

      <main className="min-w-0 md:ml-64">
        <div className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">
          <Outlet />
        </div>
      </main>
      <Toaster />
    </div>
  );
}
