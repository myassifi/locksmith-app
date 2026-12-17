import { Edit, Trash2, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatCurrency } from '@/lib/format';
import { reorderQuantity } from '@/lib/inventory';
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

interface InventoryDataTableProps {
  data: InventoryItem[];
  showReorderNeed?: boolean;
  onQuantityChange?: (id: string, newQuantity: number) => Promise<void>;
  onAdjust?: (item: InventoryItem) => void;
  onEdit: (item: InventoryItem) => void;
  onDelete: (id: string) => Promise<void>;
}

/** Catalogue-density table for the desktop: hairline rules, the identifiers a locksmith searches by. */
export function InventoryDataTable({ data, showReorderNeed, onAdjust, onEdit, onDelete }: InventoryDataTableProps) {
  const th = 'px-3 py-2 text-left text-[13px] font-semibold text-muted-foreground';
  return (
    <div className="plate overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-foreground/80">
          <tr>
            <th className={th}>Fits</th>
            <th className={th}>Part</th>
            <th className={th}>FCC ID</th>
            <th className={th}>SKU</th>
            <th className={`${th} text-right`}>On hand</th>
            {showReorderNeed && <th className={`${th} text-right`}>Order</th>}
            <th className={`${th} text-right`}>Cost</th>
            <th className={th}>Supplier</th>
            <th className={th}><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {data.map((item) => {
            const title = item.item_name || item.sku || 'Unnamed part';
            return (
              <tr key={item.id} className="border-b border-border last:border-b-0 hover:bg-accent/60">
                <td className="px-3 py-2 font-narrow text-[15px] font-bold">{fitmentLine(item)}</td>
                <td className="px-3 py-2">{title}</td>
                <td className="px-3 py-2 font-narrow font-semibold">{item.fcc_id || '—'}</td>
                <td className="px-3 py-2 font-narrow">{item.sku || '—'}</td>
                <td className="px-3 py-2 text-right"><StockPill item={item} suffix="" /></td>
                {showReorderNeed && <td className="px-3 py-2 text-right font-semibold tabular-nums text-warning">{reorderQuantity(item)}</td>}
                <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(item.cost || 0)}</td>
                <td className="px-3 py-2 text-muted-foreground">{item.supplier || '—'}</td>
                <td className="px-1 py-1">
                  <div className="flex justify-end">
                    {onAdjust && (
                      <Button size="icon" variant="ghost" aria-label={`Adjust stock for ${title}`} onClick={() => onAdjust(item)}>
                        <SlidersHorizontal className="h-4 w-4" />
                      </Button>
                    )}
                    <Button size="icon" variant="ghost" aria-label={`Edit ${title}`} onClick={() => onEdit(item)}>
                      <Edit className="h-4 w-4" />
                    </Button>
                    <Button size="icon" variant="ghost" className="hover:text-destructive" aria-label={`Delete ${title}`} onClick={() => onDelete(item.id)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
