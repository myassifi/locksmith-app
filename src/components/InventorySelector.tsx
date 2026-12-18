import { useEffect, useMemo, useState } from 'react';
import { Plus, Minus, X, Search, PackagePlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/hooks/use-toast';
import { api } from '@/integrations/api/client';
import { fitment, matchesInventorySearch } from '@/lib/inventory';
import { formatCurrency } from '@/lib/format';
import { StockPill } from '@/components/StockPill';
import { RollingNumber } from '@/components/RollingNumber';
import { fitmentLine } from '@/components/inventory/fitment';

interface InventoryItem {
  id: string;
  item_name?: string;
  sku: string;
  key_type: string;
  quantity: number;
  cost?: number;
  category?: string;
  make?: string;
  model?: string;
  module?: string;
  fcc_id?: string;
  supplier?: string;
  year_from?: number;
  year_to?: number;
  low_stock_threshold?: number;
}

interface JobInventoryItem {
  inventory_id: string;
  quantity_used: number;
  unit_cost?: number;
  total_cost?: number;
  inventory?: {
    id: string;
    sku: string;
    key_type: string;
    quantity: number;
    cost?: number;
    category?: string;
    brand?: string;
  };
}

export interface JobVehicle {
  make?: string;
  model?: string;
  year?: string;
}

interface InventorySelectorProps {
  jobId?: string;
  selectedItems: JobInventoryItem[];
  onItemsChange: (items: JobInventoryItem[]) => void;
  /** The job's vehicle; parts that fit it are listed first. */
  vehicle?: JobVehicle;
}

const emptyNewPart = { itemName: '', sku: '', fccId: '', make: '', quantity: '1', cost: '' };

/** Parts used on a job: an inline catalogue lookup, not a stack of dialogs. */
export function InventorySelector({ selectedItems, onItemsChange, vehicle }: InventorySelectorProps) {
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [showNewPart, setShowNewPart] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newPart, setNewPart] = useState(emptyNewPart);

  const loadInventory = async () => {
    setLoading(true);
    try {
      const data = await api.getInventory();
      setInventory(
        (data || []).map((item: any) => ({
          id: item.id,
          item_name: item.itemName || item.item_name || item.sku || '',
          sku: item.sku || '',
          key_type: item.keyType || item.key_type || '',
          quantity: item.quantity ?? 0,
          cost: item.cost ?? 0,
          category: item.category || '',
          make: item.make || '',
          model: item.model || '',
          module: item.module || '',
          fcc_id: item.fccId || item.fcc_id || '',
          supplier: item.supplier || '',
          year_from: item.yearFrom ?? item.year_from ?? undefined,
          year_to: item.yearTo ?? item.year_to ?? undefined,
          low_stock_threshold: item.lowStockThreshold ?? item.low_stock_threshold ?? undefined,
        }))
      );
      setLoadFailed(false);
    } catch (error) {
      console.error('Error loading inventory:', error);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadInventory();
  }, []);

  const byId = useMemo(() => new Map(inventory.map((i) => [i.id, i])), [inventory]);

  const results = useMemo(() => {
    const query = searchTerm.trim();
    const pool = query
      ? inventory.filter((item) => matchesInventorySearch({ ...item }, query))
      : inventory.filter((item) => fitment(item, vehicle) !== 'no');
    return [...pool]
      .sort((a, b) => Number(fitment(b, vehicle) === 'fits') - Number(fitment(a, vehicle) === 'fits') || (a.item_name || '').localeCompare(b.item_name || ''))
      .slice(0, 12);
  }, [inventory, searchTerm, vehicle]);

  const addPart = (item: InventoryItem) => {
    if (selectedItems.some((si) => si.inventory_id === item.id)) return;
    onItemsChange([
      ...selectedItems,
      { inventory_id: item.id, quantity_used: 1, unit_cost: item.cost || 0, total_cost: item.cost || 0, inventory: item },
    ]);
  };

  // W1: the key is in the van even though the count says 0. Record one as purchased and use it,
  // instead of creating a duplicate part.
  const [restocking, setRestocking] = useState<string | null>(null);
  const restockAndUse = async (item: InventoryItem) => {
    setRestocking(item.id);
    try {
      await api.adjustInventoryItem(item.id, { delta: 1, reason: 'purchased', note: 'Added from a job: key was in the van' });
      await loadInventory();
      addPart({ ...item, quantity: item.quantity + 1 });
      toast({ title: 'Added 1 to stock and to this job', description: item.item_name || item.sku });
    } catch (error) {
      toast({
        title: "Couldn't update the stock count",
        description: error instanceof Error ? error.message : 'Try again, or adjust it on the Stock page.',
        variant: 'destructive',
      });
    } finally {
      setRestocking(null);
    }
  };

  const updateQuantity = (inventoryId: string, next: number) => {
    if (!Number.isInteger(next)) return;
    if (next <= 0) return removePart(inventoryId);
    onItemsChange(
      selectedItems.map((item) =>
        item.inventory_id === inventoryId ? { ...item, quantity_used: next, total_cost: (item.unit_cost || 0) * next } : item
      )
    );
  };

  const removePart = (inventoryId: string) => onItemsChange(selectedItems.filter((item) => item.inventory_id !== inventoryId));

  const createPart = async () => {
    const name = (newPart.itemName || newPart.sku).trim();
    const quantity = parseInt(newPart.quantity || '0', 10);
    if (!name) {
      toast({ title: 'Name the part', description: 'Enter a part name or at least its SKU.', variant: 'destructive' });
      return;
    }
    if (!Number.isFinite(quantity) || quantity < 1) {
      toast({ title: 'Check the quantity', description: 'Enter at least 1 so the part can go on this job.', variant: 'destructive' });
      return;
    }
    setCreating(true);
    try {
      const created = await api.createInventoryItem({
        itemName: name,
        sku: newPart.sku.trim() || null,
        fccId: newPart.fccId.trim() || null,
        make: newPart.make.trim() || vehicle?.make || null,
        quantity,
        cost: newPart.cost ? parseFloat(newPart.cost) : 0,
      });
      await loadInventory();
      addPart({
        id: created.id,
        item_name: created.item_name || created.itemName || name,
        sku: created.sku || '',
        key_type: created.key_type || created.keyType || '',
        quantity: created.quantity ?? quantity,
        cost: created.cost ?? 0,
        fcc_id: created.fcc_id || created.fccId || '',
        make: created.make || '',
      });
      setNewPart(emptyNewPart);
      setShowNewPart(false);
      toast({ title: 'Part added to stock and to this job', description: name });
    } catch (error) {
      console.error('Error creating inventory item:', error);
      toast({ title: "Couldn't add the part", description: error instanceof Error ? error.message : 'Try again.', variant: 'destructive' });
    } finally {
      setCreating(false);
    }
  };

  const totalMaterialCost = selectedItems.reduce((sum, item) => sum + (item.total_cost || 0), 0);

  return (
    <section aria-labelledby="parts-heading" className="space-y-3">
      <div className="flex items-baseline justify-between">
        <h3 id="parts-heading" className="font-narrow text-lg font-bold">Parts used</h3>
        {selectedItems.length > 0 && (
          <span className="text-sm text-muted-foreground tabular-nums">{formatCurrency(totalMaterialCost)} in parts</span>
        )}
      </div>

      {/* Selected parts, each with its callout number */}
      {selectedItems.length > 0 && (
        <ol className="plate divide-y divide-border">
          {selectedItems.map((sel, index) => {
            const stock = byId.get(sel.inventory_id);
            const name = stock?.item_name || (sel.inventory as any)?.item_name || sel.inventory?.sku || 'Part';
            const available = stock?.quantity ?? sel.inventory?.quantity ?? 0;
            return (
              <li key={sel.inventory_id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                <span className="callout" aria-hidden>{index + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{name}</p>
                  <p className="text-sm text-muted-foreground">
                    {stock?.fcc_id ? `${stock.fcc_id} · ` : ''}
                    {available} in stock{sel.quantity_used > available ? ' · not enough for this job' : ''}
                  </p>
                </div>
                <div className="flex items-center" role="group" aria-label={`Quantity of ${name}`}>
                  <Button variant="outline" size="icon" aria-label={`One fewer ${name}`} onClick={() => updateQuantity(sel.inventory_id, sel.quantity_used - 1)}>
                    <Minus className="h-4 w-4" />
                  </Button>
                  <span className="w-9 text-center font-narrow text-lg font-bold" aria-live="polite"><RollingNumber value={sel.quantity_used} /></span>
                  <Button variant="outline" size="icon" aria-label={`One more ${name}`} onClick={() => updateQuantity(sel.inventory_id, sel.quantity_used + 1)}>
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
                <span className="w-20 text-right text-sm tabular-nums">{formatCurrency(sel.total_cost || 0)}</span>
                <Button variant="ghost" size="icon" aria-label={`Remove ${name} from this job`} className="hover:text-destructive" onClick={() => removePart(sel.inventory_id)}>
                  <X className="h-4 w-4" />
                </Button>
              </li>
            );
          })}
        </ol>
      )}

      {/* Lookup */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            aria-label="Find a part"
            placeholder={vehicle?.make ? `Find a part (showing ${vehicle.make} matches)` : 'Find a part: vehicle, FCC ID or SKU'}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
            className="h-11 pl-10"
          />
        </div>

        {loadFailed ? (
          <p className="text-sm text-destructive">
            Couldn't load your stock. <button type="button" className="underline" onClick={() => void loadInventory()}>Retry</button>
          </p>
        ) : loading && inventory.length === 0 ? (
          <p className="text-sm text-muted-foreground">Loading stock…</p>
        ) : results.length > 0 ? (
          <ul className="plate max-h-72 divide-y divide-border overflow-y-auto" aria-label="Matching parts">
            {results.map((item) => {
              const chosen = selectedItems.some((si) => si.inventory_id === item.id);
              const out = item.quantity <= 0;
              const details = (
                <div className="min-w-0 flex-1">
                  <p className="font-narrow text-[15px] font-bold leading-tight">
                    {fitmentLine(item)}
                    {fitment(item, vehicle) === 'fits' && <span className="ml-2 font-sans text-xs font-semibold text-success">Fits this vehicle</span>}
                    {fitment(item, vehicle) === 'possible' && <span className="ml-2 font-sans text-xs font-semibold text-warning">Check fitment</span>}
                  </p>
                  <p className="truncate text-sm">{item.item_name || item.sku}</p>
                  <p className="text-xs text-muted-foreground">
                    {[item.fcc_id, item.sku, item.cost ? `${formatCurrency(item.cost)} each` : ''].filter(Boolean).join(' · ')}
                  </p>
                </div>
              );
              if (out && !chosen) {
                return (
                  <li key={item.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                    {details}
                    <StockPill item={item} />
                    <Button
                      variant="outline"
                      className="w-full sm:w-auto"
                      disabled={restocking === item.id}
                      onClick={() => void restockAndUse(item)}
                      aria-label={`Have one in the van? Add 1 ${item.item_name || item.sku} to stock and use it on this job`}
                    >
                      {restocking === item.id ? 'Adding…' : 'Have one? Add 1 to stock and use it'}
                    </Button>
                  </li>
                );
              }
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => addPart(item)}
                    disabled={chosen}
                    aria-label={chosen ? `${item.item_name || item.sku}, already on this job` : `Add ${item.item_name || item.sku} to this job`}
                    className="flex w-full items-center gap-3 px-3 py-2 text-left transition-colors duration-fast ease-out hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default disabled:opacity-60"
                  >
                    {details}
                    <StockPill item={item} />
                    <span className="w-14 text-right text-sm font-medium text-primary">{chosen ? 'Added' : 'Add'}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : searchTerm.trim() ? (
          <p className="text-sm text-muted-foreground">No part matches “{searchTerm.trim()}”. If it's not in your stock list yet, add it as a new part below.</p>
        ) : (
          <p className="text-sm text-muted-foreground">
            {vehicle?.make ? `Nothing in stock is listed for this ${vehicle.make}. Search for another part.` : 'Search your stock to add the key or parts this job used.'}
          </p>
        )}
      </div>

      {/* A part that isn't in stock yet, added inline (no nested form) */}
      {showNewPart ? (
        <div className="plate space-y-3 p-3">
          <p className="font-narrow text-[15px] font-bold">New part: added to your stock list and to this job</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="np-name">Part name</Label>
              <Input id="np-name" value={newPart.itemName} onChange={(e) => setNewPart((p) => ({ ...p, itemName: e.target.value }))} placeholder="e.g. Toyota 4-button smart key" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="np-fcc">FCC ID</Label>
              <Input id="np-fcc" value={newPart.fccId} onChange={(e) => setNewPart((p) => ({ ...p, fccId: e.target.value }))} placeholder="e.g. HYQ14FBA" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="np-sku">SKU</Label>
              <Input id="np-sku" value={newPart.sku} onChange={(e) => setNewPart((p) => ({ ...p, sku: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="np-qty">Units in stock</Label>
              <Input id="np-qty" type="number" inputMode="numeric" min={1} value={newPart.quantity} onChange={(e) => setNewPart((p) => ({ ...p, quantity: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="np-cost">Cost each</Label>
              <Input id="np-cost" type="number" inputMode="decimal" step="0.01" min={0} value={newPart.cost} onChange={(e) => setNewPart((p) => ({ ...p, cost: e.target.value }))} placeholder="0.00" />
            </div>
          </div>
          <div className="flex gap-2">
            <Button onClick={createPart} disabled={creating} className="flex-1 sm:flex-none">
              {creating ? 'Adding…' : 'Add part'}
            </Button>
            <Button variant="outline" onClick={() => { setShowNewPart(false); setNewPart(emptyNewPart); }} disabled={creating}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="ghost" className="gap-2 px-2" onClick={() => setShowNewPart(true)}>
          <PackagePlus className="h-4 w-4" aria-hidden />
          New part (not in your stock list)
        </Button>
      )}
    </section>
  );
}
