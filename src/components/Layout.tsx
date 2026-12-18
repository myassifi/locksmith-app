import { useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { SidebarProvider } from '@/components/ui/sidebar';
import { AppSidebar } from '@/components/AppSidebar';
import { FloatingActionButton } from '@/components/FloatingActionButton';
import { BottomNav } from '@/components/mobile/BottomNav';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { LogOut, Flame, Moon, Sun, RefreshCw, Bell, Settings, BarChart3, CircleUser } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useQueryClient, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { useInventorySocket } from '@/hooks/useSocket';
import { api } from '@/integrations/api/client';
import { needsReorder } from '@/lib/inventory';

interface LayoutProps {
  children: React.ReactNode;
}

const headerButton =
  'inline-flex h-11 min-w-11 items-center justify-center gap-2 rounded-sm px-2 text-shell-foreground transition-colors duration-fast ease-out hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

const menuItem =
  'flex h-11 w-full items-center gap-3 rounded-sm px-3 text-left text-[15px] hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function Layout({ children }: LayoutProps) {
  const { signOut, user } = useAuth();
  const { theme, setTheme } = useTheme();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Same rule as the Stock page: anything at or under its threshold, including zero.
  const { data: reorderCount = 0 } = useQuery({
    queryKey: ['inventory-alerts'],
    queryFn: async () => {
      const items = await api.getInventory();
      return (items || []).filter((i: { quantity: number; low_stock_threshold?: number }) => needsReorder(i)).length;
    },
    staleTime: 60_000,
  });

  useInventorySocket(() => { void queryClient.invalidateQueries({ queryKey: ['inventory-alerts'] }); });

  const handleSignOut = async () => {
    setMenuOpen(false);
    await signOut();
    navigate('/login', { replace: true });
  };

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      window.dispatchEvent(new CustomEvent('app:refresh'));
      await queryClient.invalidateQueries();
    } finally {
      setRefreshing(false);
      setMenuOpen(false);
    }
  };

  return (
    <SidebarProvider>
      <div className="flex min-h-screen w-full bg-background text-foreground">
        <AppSidebar />

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-border bg-shell px-3 text-shell-foreground sm:px-4 lg:px-6">
            <Link to="/" className="flex min-w-0 items-center gap-2 md:hidden">
              <Flame className="h-5 w-5 flex-shrink-0 text-[#F26B2A] fill-[#F26B2A]" aria-hidden />
              <span className="truncate font-narrow text-xl font-bold">Heat Wave</span>
            </Link>
            <span className="hidden font-narrow text-[15px] text-shell-muted md:inline">
              {user?.businessName || 'Heat Wave Locksmith'}
            </span>

            <div className="flex items-center gap-1">
              <Link
                to="/inventory?tab=reorder"
                className={`${headerButton} relative`}
                aria-label={reorderCount > 0 ? `${reorderCount} parts to reorder` : 'Stock: nothing to reorder'}
              >
                <Bell className="h-5 w-5" aria-hidden />
                {reorderCount > 0 && (
                  <span className="absolute right-1 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 font-narrow text-xs font-bold tabular-nums text-primary-foreground">
                    {reorderCount > 99 ? '99+' : reorderCount}
                  </span>
                )}
              </Link>

              <Popover open={menuOpen} onOpenChange={setMenuOpen}>
                <PopoverTrigger asChild>
                  <button type="button" className={headerButton} aria-label="Account menu">
                    <CircleUser className="h-5 w-5" aria-hidden />
                  </button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-64 p-1">
                  <div className="border-b border-border px-3 py-2">
                    <p className="truncate text-sm font-medium">{user?.businessName || 'Heat Wave Locksmith'}</p>
                    <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
                  </div>
                  <div className="py-1">
                    <Link to="/settings" className={menuItem} onClick={() => setMenuOpen(false)}>
                      <Settings className="h-4 w-4" aria-hidden /> Settings
                    </Link>
                    <Link to="/reports" className={`${menuItem} md:hidden`} onClick={() => setMenuOpen(false)}>
                      <BarChart3 className="h-4 w-4" aria-hidden /> Reports
                    </Link>
                    <button type="button" className={menuItem} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
                      {theme === 'dark' ? <Sun className="h-4 w-4" aria-hidden /> : <Moon className="h-4 w-4" aria-hidden />}
                      {theme === 'dark' ? 'Light theme' : 'Dark theme'}
                    </button>
                    <button type="button" className={menuItem} onClick={handleRefresh} disabled={refreshing}>
                      <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden />
                      {refreshing ? 'Refreshing…' : 'Refresh data'}
                    </button>
                  </div>
                  {!user?.loginDisabled && (
                    <div className="border-t border-border py-1">
                      <button type="button" className={`${menuItem} text-destructive`} onClick={handleSignOut}>
                        <LogOut className="h-4 w-4" aria-hidden /> Sign out
                      </button>
                    </div>
                  )}
                </PopoverContent>
              </Popover>
            </div>
          </header>

          <main className="relative flex-1 overflow-x-hidden pb-[calc(6rem+env(safe-area-inset-bottom))] pt-3 md:pb-8 md:pt-6">
            <div className="mx-auto max-w-6xl px-3 sm:px-6 lg:px-8">{children}</div>
          </main>
        </div>

        <BottomNav />
        <FloatingActionButton />
      </div>
    </SidebarProvider>
  );
}
