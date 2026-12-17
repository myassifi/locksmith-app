import { stockLevel, type StockItem } from '@/lib/inventory';
import { cn } from '@/lib/utils';
import { RollingNumber } from '@/components/RollingNumber';

const levelClass = { ok: 'stock-ok', low: 'stock-low', out: 'stock-out' } as const;

/**
 * The stock mark used everywhere: outlined count, amber when low, struck through when out.
 * `after` shows the count a pending change would leave ("2 left after this job").
 * The figure rolls when stock changes, so a key leaving the van is visible.
 */
export function StockPill({ item, after, suffix, className }: { item: StockItem; after?: number; suffix?: string; className?: string }) {
  const shown = after ?? item.quantity;
  const level = stockLevel({ ...item, quantity: shown });
  const label = suffix ?? 'in stock';
  // A pending job that uses the last one: say so plainly. It isn't "out of stock" yet, and the job can go ahead.
  if (after !== undefined && shown <= 0 && item.quantity > 0) {
    return (
      <span className={cn('stock-pill border-destructive text-destructive', className)}>
        Last one: <RollingNumber value={0} /> {label}
      </span>
    );
  }
  return (
    <span className={cn(levelClass[level], 'transition-colors duration-base ease-out', className)}>
      {shown <= 0 ? (
        label ? 'Out of stock' : '0'
      ) : (
        <>
          <RollingNumber value={shown} />
          {label && <span>{label}</span>}
        </>
      )}
    </span>
  );
}
