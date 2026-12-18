// Report maths. Pure functions with no imports, so they can be tested on their own.
// Three different money figures, never mixed:
//   earned    = price of jobs completed in the period
//   collected = payments received in the period (for any job)
//   profit    = earned minus the parts cost of those same jobs (no operating expenses are tracked)

export interface ReportPayment {
  amount: number;
  paid_at: string;
  method?: string;
}

export interface ReportJob {
  id: string;
  status: string;
  price: number;
  material_cost?: number;
  job_type: string;
  completed_at?: string | null;
  payments: ReportPayment[];
}

export type Preset = 'today' | 'week' | 'month' | 'last_month' | 'last_30' | 'last_90' | 'year' | 'last_year' | 'all' | 'custom';
export type Grain = 'day' | 'week' | 'month';

export interface Period {
  start: Date;
  end: Date;
  /** With the year, e.g. "Dec 1 – Dec 18, 2026". */
  label: string;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const startOfWeek = (d: Date) => addDays(startOfDay(d), -d.getDay());
const startOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
const endOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
const addMonths = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth() + n, 1);

export const fmtDate = (d: Date) => `${MON[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
const fmtShort = (d: Date) => `${MON[d.getMonth()]} ${d.getDate()}`;

function rangeLabel(start: Date, end: Date) {
  if (start.toDateString() === end.toDateString()) return fmtDate(start);
  return start.getFullYear() === end.getFullYear() ? `${fmtShort(start)} – ${fmtDate(end)}` : `${fmtDate(start)} – ${fmtDate(end)}`;
}

/** "2026-12-18" as a local calendar day, or null if it isn't a real date. */
export function parseDay(value?: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d : null;
}

export function resolvePeriod(preset: Preset, custom: { from?: string; to?: string } | undefined, now: Date, earliest?: Date | null): Period | null {
  const today = startOfDay(now);
  const make = (start: Date, end: Date, label?: string): Period => ({ start, end, label: label ?? rangeLabel(start, end) });
  switch (preset) {
    case 'today': return make(today, endOfDay(now));
    case 'week': return make(startOfWeek(now), endOfDay(addDays(startOfWeek(now), 6)));
    case 'month': return make(startOfMonth(now), endOfMonth(now), `${MONTH[now.getMonth()]} ${now.getFullYear()}`);
    case 'last_month': {
      const first = addMonths(now, -1);
      return make(first, endOfMonth(first), `${MONTH[first.getMonth()]} ${first.getFullYear()}`);
    }
    case 'last_30': return make(addDays(today, -29), endOfDay(now));
    case 'last_90': return make(addDays(today, -89), endOfDay(now));
    case 'year': return make(new Date(now.getFullYear(), 0, 1), endOfDay(new Date(now.getFullYear(), 11, 31)), String(now.getFullYear()));
    case 'last_year': return make(new Date(now.getFullYear() - 1, 0, 1), endOfDay(new Date(now.getFullYear() - 1, 11, 31)), String(now.getFullYear() - 1));
    case 'all': {
      const start = earliest ? startOfDay(earliest) : today;
      return make(start, endOfDay(now), `All time, since ${fmtDate(start)}`);
    }
    case 'custom': {
      const from = parseDay(custom?.from);
      const to = parseDay(custom?.to);
      if (!from || !to || from > to) return null;
      return make(from, endOfDay(to));
    }
  }
}

const within = (value: string | null | undefined, p: { start: Date; end: Date }) => {
  if (!value) return false;
  const t = new Date(value).getTime();
  return t >= p.start.getTime() && t <= p.end.getTime();
};
const cents = (n: number) => Math.round((Number(n) || 0) * 100);
const sumCents = (values: number[]) => values.reduce((total, v) => total + cents(v), 0);

export interface Totals {
  jobs: number;
  earned: number;
  parts: number;
  profit: number;
  collected: number;
  average: number;
}

export function summarize(jobs: ReportJob[], p: { start: Date; end: Date }): Totals {
  const done = jobs.filter((j) => j.status === 'completed' && within(j.completed_at, p));
  const earned = sumCents(done.map((j) => j.price));
  const parts = sumCents(done.map((j) => j.material_cost ?? 0));
  const collected = sumCents(jobs.flatMap((j) => j.payments).filter((pay) => within(pay.paid_at, p)).map((pay) => pay.amount));
  return { jobs: done.length, earned: earned / 100, parts: parts / 100, profit: (earned - parts) / 100, collected: collected / 100, average: done.length ? earned / 100 / done.length : 0 };
}

/** Completed jobs that still owe money, biggest first. Right now, not tied to a period. */
export function owedNow<T extends ReportJob>(jobs: T[]): { job: T; owed: number }[] {
  return jobs
    .filter((j) => j.status === 'completed')
    .map((job) => ({ job, owed: Math.max(0, cents(job.price) - sumCents(job.payments.map((p) => p.amount))) / 100 }))
    .filter((entry) => entry.owed > 0)
    .sort((a, b) => b.owed - a.owed);
}

/**
 * Payments the app recorded itself ("not recorded") that are dated well after their job was completed,
 * which pulls money collected in the past into today's reports.
 */
export function lateAutoPayments(jobs: ReportJob[]) {
  let count = 0;
  let total = 0;
  for (const job of jobs) {
    if (!job.completed_at) continue;
    const done = new Date(job.completed_at).getTime();
    for (const p of job.payments) {
      if (p.method === 'unrecorded' && new Date(p.paid_at).getTime() > done + 36 * 3600 * 1000) {
        count += 1;
        total += cents(p.amount);
      }
    }
  }
  return { count, total: total / 100 };
}

export function earliestDate(jobs: ReportJob[]): Date | null {
  const times = jobs.flatMap((j) => [j.completed_at, ...j.payments.map((p) => p.paid_at)]).filter(Boolean).map((v) => new Date(v as string).getTime());
  return times.length ? new Date(Math.min(...times)) : null;
}

export function autoGrain(p: { start: Date; end: Date }): Grain {
  const days = Math.ceil((p.end.getTime() - p.start.getTime()) / 86_400_000);
  return days <= 35 ? 'day' : days <= 140 ? 'week' : 'month';
}

export interface Row extends Totals {
  key: string;
  label: string;
}

export function bucketize(jobs: ReportJob[], p: Period, grain: Grain): Row[] {
  const rows: Row[] = [];
  let cursor = grain === 'day' ? startOfDay(p.start) : grain === 'week' ? startOfWeek(p.start) : startOfMonth(p.start);
  for (let guard = 0; cursor <= p.end && guard < 1000; guard++) {
    const next = grain === 'day' ? addDays(cursor, 1) : grain === 'week' ? addDays(cursor, 7) : addMonths(cursor, 1);
    // Clip to the chosen period so the first and last buckets never count days outside it.
    const span = { start: cursor < p.start ? p.start : cursor, end: new Date(Math.min(next.getTime() - 1, p.end.getTime())) };
    const last = new Date(next.getTime() - 1);
    const label =
      grain === 'day' ? `${WEEKDAY[cursor.getDay()]} ${fmtDate(cursor)}`
      : grain === 'week' ? rangeLabel(span.start, startOfDay(span.end))
      : `${MONTH[cursor.getMonth()]} ${cursor.getFullYear()}`;
    rows.push({ key: `${grain}-${cursor.getTime()}`, label, ...summarize(jobs, span) });
    void last;
    cursor = next;
  }
  return rows;
}

export interface MonthPoint extends Totals {
  key: string;
  /** "Jul 2026" */
  label: string;
  full: string;
}

export function monthlySeries(jobs: ReportJob[], first: Date, count: number): MonthPoint[] {
  const start = startOfMonth(first);
  return Array.from({ length: count }, (_, i) => {
    const m = addMonths(start, i);
    return { key: `${m.getFullYear()}-${m.getMonth()}`, label: `${MON[m.getMonth()]} ${m.getFullYear()}`, full: `${MONTH[m.getMonth()]} ${m.getFullYear()}`, ...summarize(jobs, { start: m, end: endOfMonth(m) }) };
  });
}

export type ChartRange = 'last_6' | 'last_12' | 'year' | 'last_year';

export function chartWindow(range: ChartRange, now: Date): { first: Date; count: number } {
  switch (range) {
    case 'last_6': return { first: addMonths(now, -5), count: 6 };
    case 'last_12': return { first: addMonths(now, -11), count: 12 };
    case 'year': return { first: new Date(now.getFullYear(), 0, 1), count: 12 };
    case 'last_year': return { first: new Date(now.getFullYear() - 1, 0, 1), count: 12 };
  }
}

export function byService(jobs: ReportJob[], p: { start: Date; end: Date }) {
  const groups = new Map<string, ReportJob[]>();
  for (const j of jobs.filter((job) => job.status === 'completed' && within(job.completed_at, p))) {
    groups.set(j.job_type, [...(groups.get(j.job_type) ?? []), j]);
  }
  return [...groups.entries()]
    .map(([type, list]) => ({ type, ...summarize(list, p) }))
    .sort((a, b) => b.earned - a.earned);
}
