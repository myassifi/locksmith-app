export interface StockItem {
  quantity: number;
  low_stock_threshold?: number | null;
}

export function stockThreshold(item: StockItem) {
  return item.low_stock_threshold ?? 3;
}

export function needsReorder(item: StockItem) {
  return item.quantity <= stockThreshold(item);
}

export type StockLevel = 'ok' | 'low' | 'out';

/** The one stock ramp the whole app uses: out at zero, low at or under the threshold. */
export function stockLevel(item: StockItem): StockLevel {
  if (item.quantity <= 0) return 'out';
  return needsReorder(item) ? 'low' : 'ok';
}

export const stockLevelLabel: Record<StockLevel, string> = { ok: 'In stock', low: 'Low', out: 'Out' };

export function reorderQuantity(item: StockItem) {
  return needsReorder(item) ? stockThreshold(item) + 1 - item.quantity : 0;
}

export function matchesInventorySearch(item: Record<string, unknown>, query: string) {
  const fields = ['item_name', 'sku', 'fcc_id', 'supplier', 'make', 'model', 'key_type', 'module', 'category', 'year_from', 'year_to'];
  const text = fields.map(field => String(item[field] ?? '')).join(' ').toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).every(term => text.includes(term));
}

export interface FitmentData {
  make?: string | null;
  model?: string | null;
  year_from?: number | null;
  year_to?: number | null;
}

export type Fitment = 'fits' | 'possible' | 'no';

const squash = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
const words = (value: string) => ` ${value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;

/**
 * 'fits' only when the part's own data confirms make, model and year. Missing data is never
 * treated as a match: it gives 'possible' (listed, but to be checked). A contradiction gives 'no'.
 */
export function fitment(part: FitmentData, vehicle?: { make?: string; model?: string; year?: string }): Fitment {
  if (!vehicle?.make || !part.make || squash(part.make) !== squash(vehicle.make)) return 'no';
  let confirmed = true;

  const wanted = squash(vehicle.model || '');
  const listed = (part.model || '').split(/[,/;&]+/).map((m) => m.trim()).filter(Boolean);
  if (!wanted || !listed.length) confirmed = false;
  else if (!listed.some((m) => squash(m) === wanted)) {
    // "Camry" against "Camry Hybrid" is worth checking; "Civic" against "Accord" is not.
    const near = listed.some((m) => words(vehicle.model!).includes(words(m)) || words(m).includes(words(vehicle.model!)));
    if (!near) return 'no';
    confirmed = false;
  }

  const year = Number(vehicle.year);
  if (part.year_from && year && year < part.year_from) return 'no';
  if (part.year_to && year && year > part.year_to) return 'no';
  if (!year || (!part.year_from && !part.year_to)) confirmed = false;

  return confirmed ? 'fits' : 'possible';
}
