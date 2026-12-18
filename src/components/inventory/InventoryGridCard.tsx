import { reorderQuantity } from '@/lib/inventory';
import { Button } from '@/components/ui/button';
import { Edit, Trash2, SlidersHorizontal } from 'lucide-react';
import { formatCurrency } from '@/lib/format';
import { StockPill } from '@/components/StockPill';
import { fitmentLine } from '@/components/inventory/fitment';

interface InventoryItem {
  id: string;
  item_name?: string;
  sku: string;
  key_type: string;
  quantity: number;
  cost?: number;
  supplier?: string;
  category?: string;
  make?: string;
  model?: string;
  module?: string;
  total_cost_value?: number;
  fcc_id?: string;
  low_stock_threshold?: number;
  year_from?: number;
  year_to?: number;
  created_at?: string;
}

interface InventoryGridCardProps {
  item: InventoryItem;
  showReorderNeed?: boolean;
  onEdit: (item: InventoryItem) => void;
  onAdjust: (item: InventoryItem) => void;
  onDelete: (id: string) => Promise<void>;
}

/** One catalogue entry: what it fits, how to identify it, and how many are in the van. */
export function InventoryGridCard({ item, showReorderNeed, onEdit, onAdjust, onDelete }: InventoryGridCardProps) {
  const title = item.item_name || item.sku || 'Unnamed part';
  const codes = [
    item.fcc_id && { label: 'FCC ID', value: item.fcc_id },
    item.sku && { label: 'SKU', value: item.sku },
    item.key_type && { label: 'Chip', value: item.key_type },
  ].filter(Boolean) as { label: string; value: string }[];

  return (
    <article className="plate flex h-full flex-col">
      <div className="flex items-start justify-between gap-3 px-4 pt-3">
        <p className="min-w-0 font-narrow text-[15px] font-bold leading-tight">{fitmentLine(item)}</p>
        <StockPill item={item} className="shrink-0" />
      </div>
      <h3 className="px-4 pt-1 text-[15px] leading-snug break-words">{title}</h3>
      {codes.length > 0 && (
        <dl className="mx-4 mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
          {codes.map((c) => (
            <div key={c.label} className="contents">
              <dt className="text-muted-foreground">{c.label}</dt>
              <dd className="font-narrow font-semibold tabular-nums break-all">{c.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="mx-4 mt-2 text-sm text-muted-foreground">
        {formatCurrency(item.cost || 0)} each{item.supplier ? ` · ${item.supplier}` : ''}
      </p>
      {showReorderNeed && (
        <p className="mx-4 mt-1 text-sm font-medium text-warning">Order {reorderQuantity(item)} to get back above {item.low_stock_threshold ?? 3}.</p>
      )}
      <div className="min-h-3 flex-1" aria-hidden />
      <div className="flex items-center gap-1 border-t border-border px-2 py-2">
        <Button variant="outline" className="h-11 flex-1 gap-2" onClick={() => onAdjust(item)}>
          <SlidersHorizontal className="h-4 w-4" aria-hidden />
          Adjust stock
        </Button>
        <Button variant="ghost" size="icon" aria-label={`Edit ${title}`} onClick={() => onEdit(item)}>
          <Edit className="h-4 w-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="text-muted-foreground hover:text-destructive"
          aria-label={`Delete ${title}`}
          onClick={() => onDelete(item.id)}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
    </article>
  );
}
