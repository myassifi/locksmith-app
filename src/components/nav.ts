import { CalendarCheck, Briefcase, Package, Users, BarChart3, type LucideIcon } from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Shown in the phone bottom bar (four places at most). */
  primary: boolean;
}

export const navItems: NavItem[] = [
  { to: '/', label: 'Today', icon: CalendarCheck, primary: true },
  { to: '/jobs', label: 'Jobs', icon: Briefcase, primary: true },
  { to: '/inventory', label: 'Stock', icon: Package, primary: true },
  { to: '/customers', label: 'Customers', icon: Users, primary: true },
  { to: '/reports', label: 'Reports', icon: BarChart3, primary: false },
];

export function isActivePath(current: string, to: string) {
  return to === '/' ? current === '/' : current === to || current.startsWith(`${to}/`);
}
