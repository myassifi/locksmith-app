interface Fitment {
  make?: string | null;
  model?: string | null;
  year_from?: number | null;
  year_to?: number | null;
}

export function yearRange(item: Fitment) {
  if (!item.year_from && !item.year_to) return '';
  if (item.year_from && item.year_to) return item.year_from === item.year_to ? `${item.year_from}` : `${item.year_from}–${item.year_to}`;
  return item.year_from ? `${item.year_from}+` : `up to ${item.year_to}`;
}

/** "Toyota Camry 2018–2023", or "Universal" when the part isn't tied to a vehicle. */
export function fitmentLine(item: Fitment) {
  const text = [item.make, item.model, yearRange(item)].filter(Boolean).join(' ');
  return text || 'Universal';
}
