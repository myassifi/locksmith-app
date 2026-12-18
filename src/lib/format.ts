export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/**
 * A job date is a calendar day. The server stores it as UTC midnight, so reading the
 * ISO string as an instant shows the previous day west of UTC. Read just the day part.
 */
export function toJobDay(raw: string | null | undefined): Date {
  if (!raw) return new Date(NaN);
  const day = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (day) return new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]));
  return new Date(raw);
}

export function formatNumber(num: number): string {
  return new Intl.NumberFormat('en-US').format(num);
}
