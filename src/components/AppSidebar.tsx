import { Link, useLocation } from 'react-router-dom';
import { Sidebar } from '@/components/ui/sidebar';
import { Flame, Settings } from 'lucide-react';
import { cn } from '@/lib/utils';
import { navItems, isActivePath } from '@/components/nav';

export function AppSidebar() {
  const location = useLocation();
  const linkClass = (active: boolean) =>
    cn(
      'flex h-11 items-center gap-3 rounded-sm px-3 text-[15px] font-medium transition-colors',
      active
        ? 'bg-sidebar-primary text-sidebar-primary-foreground'
        : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
    );

  return (
    <Sidebar>
      <div className="flex h-full flex-col bg-sidebar">
        <div className="flex h-16 items-center border-b border-sidebar-border px-5">
          <Link to="/" className="flex items-center gap-2 text-sidebar-accent-foreground">
            <Flame className="h-6 w-6 text-[#F26B2A] fill-[#F26B2A]" aria-hidden />
            <span className="font-narrow text-xl font-bold">Heat Wave</span>
          </Link>
        </div>
        <nav aria-label="Main" className="flex-1 space-y-1 p-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = isActivePath(location.pathname, item.to);
            return (
              <Link key={item.to} to={item.to} aria-current={active ? 'page' : undefined} className={linkClass(active)}>
                <Icon className="h-5 w-5" aria-hidden />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-sidebar-border p-3">
          <Link
            to="/settings"
            aria-current={isActivePath(location.pathname, '/settings') ? 'page' : undefined}
            className={linkClass(isActivePath(location.pathname, '/settings'))}
          >
            <Settings className="h-5 w-5" aria-hidden />
            Settings
          </Link>
        </div>
      </div>
    </Sidebar>
  );
}
