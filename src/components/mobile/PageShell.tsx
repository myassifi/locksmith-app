import { ReactNode } from 'react';

interface PageShellProps {
  children: ReactNode;
  title?: string;
  subtitle?: ReactNode;
  /** Right side of the title row; the page's primary action goes last. */
  actions?: ReactNode;
  tabs?: ReactNode;
}

/** Every page opens the same way: title, one line of context, then its actions. */
export function PageShell({ children, title, subtitle, actions, tabs }: PageShellProps) {
  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
          <div className="min-w-0">
            {title && <h1 className="font-narrow text-2xl font-bold leading-tight sm:text-3xl">{title}</h1>}
            {subtitle && <p className="mt-0.5 text-sm text-muted-foreground">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
        {tabs}
      </div>
      {children}
    </div>
  );
}
