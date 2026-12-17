import { Link, useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { navItems, isActivePath } from '@/components/nav';

export function BottomNav() {
  const location = useLocation();

  return (
    <nav
      aria-label="Main"
      className="fixed bottom-0 left-0 right-0 z-50 border-t border-border bg-card md:hidden pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid h-16 grid-cols-4">
        {navItems.filter((item) => item.primary).map((item) => {
          const Icon = item.icon;
          const active = isActivePath(location.pathname, item.to);
          return (
            <Link
              key={item.to}
              to={item.to}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex flex-col items-center justify-center gap-0.5 border-t-[3px] font-narrow text-[13px] font-semibold transition-colors',
                active ? 'border-primary text-primary' : 'border-transparent text-muted-foreground'
              )}
            >
              <Icon className="h-5 w-5" aria-hidden />
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
