import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { format, isWithinInterval, startOfDay, endOfDay, startOfWeek, endOfWeek, startOfMonth, endOfMonth, subDays, subWeeks, subMonths } from 'date-fns';
import { Button } from '@/components/ui/button';
import { api } from '@/integrations/api/client';
import { formatCurrency } from '@/lib/format';
import { isDone, jobRef, mapApiJob, outstanding, vehicleLine, formatJobType, type Job } from '@/lib/jobs';

type Grain = 'day' | 'week' | 'month';

function periods(grain: Grain) {
  const now = new Date();
  return Array.from({ length: grain === 'day' ? 7 : 6 }, (_, i) => {
    if (grain === 'day') {
      const d = subDays(now, i);
      return { label: format(d, 'EEE d MMM'), start: startOfDay(d), end: endOfDay(d) };
    }
    if (grain === 'week') {
      const d = subWeeks(now, i);
      return { label: `Week of ${format(startOfWeek(d), 'd MMM')}`, start: startOfWeek(d), end: endOfWeek(d) };
    }
    const d = subMonths(now, i);
    return { label: format(d, 'MMM yyyy'), start: startOfMonth(d), end: endOfMonth(d) };
  });
}

const sum = (values: number[]) => values.reduce((total, v) => total + Math.round(v * 100), 0) / 100;

/**
 * Three different money figures, kept apart: earned (price of jobs completed), collected
 * (payments received) and profit (earned minus the parts those jobs used).
 */
export function MoneyPanel() {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [grain, setGrain] = useState<Grain>('day');

  const load = () => {
    setFailed(false);
    api.getJobs().then((data) => setJobs((data || []).map(mapApiJob))).catch(() => setFailed(true));
  };
  useEffect(load, []);

  if (failed) {
    return (
      <div role="alert" className="plate flex items-center justify-between gap-3 p-4 text-sm">
        Couldn't load payments.
        <Button variant="outline" onClick={load}>Retry</Button>
      </div>
    );
  }
  if (!jobs) return <p className="plate p-4 text-sm text-muted-foreground">Loading payments…</p>;

  const done = jobs.filter((j) => isDone(j.status) && j.completed_at);
  const payments = jobs.flatMap((j) => j.payments);
  const rows = periods(grain).map((p) => {
    const inside = (value?: string | null) => !!value && isWithinInterval(new Date(value), p);
    const completed = done.filter((j) => inside(j.completed_at));
    return {
      label: p.label,
      jobs: completed.length,
      earned: sum(completed.map((j) => Number(j.price) || 0)),
      profit: sum(completed.map((j) => (Number(j.price) || 0) - (Number(j.material_cost) || 0))),
      collected: sum(payments.filter((pay) => inside(pay.paid_at)).map((pay) => pay.amount)),
    };
  });
  const owing = jobs.filter((j) => outstanding(j) > 0).sort((a, b) => outstanding(b) - outstanding(a));

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <section className="plate min-w-0 lg:col-span-2" aria-labelledby="money-heading">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2">
          <h2 id="money-heading" className="text-lg font-bold">Earned, collected and profit</h2>
          <div className="flex gap-1" role="group" aria-label="Group by">
            {([['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly']] as const).map(([value, label]) => (
              <Button key={value} size="sm" variant={grain === value ? 'default' : 'outline'} aria-pressed={grain === value} onClick={() => setGrain(value)}>
                {label}
              </Button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] tabular-nums sm:text-sm">
            <thead className="text-muted-foreground">
              <tr>
                <th className="px-2 py-2 text-left font-medium sm:px-4">Period</th>
                <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">Jobs</th>
                <th className="px-2 py-2 text-right font-medium">Earned</th>
                <th className="px-2 py-2 text-right font-medium">Collected</th>
                <th className="px-2 py-2 text-right font-medium sm:px-4">Profit</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label} className="border-t border-border">
                  <td className="px-2 py-2 sm:px-4">{r.label}</td>
                  <td className="hidden px-2 py-2 text-right sm:table-cell">{r.jobs}</td>
                  <td className="px-2 py-2 text-right">{formatCurrency(r.earned)}</td>
                  <td className="px-2 py-2 text-right">{formatCurrency(r.collected)}</td>
                  <td className="px-2 py-2 text-right sm:px-4">{formatCurrency(r.profit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="plate min-w-0" aria-labelledby="owing-heading">
        <div className="border-b border-border px-4 py-3">
          <h2 id="owing-heading" className="text-lg font-bold">Outstanding</h2>
          <p className="text-sm text-muted-foreground tabular-nums">
            {formatCurrency(sum(owing.map(outstanding)))} across {owing.length} completed {owing.length === 1 ? 'job' : 'jobs'}
          </p>
        </div>
        {owing.length === 0 ? (
          <p className="px-4 py-3 text-sm text-muted-foreground">Every completed job is paid.</p>
        ) : (
          <ul className="max-h-80 divide-y divide-border overflow-y-auto">
            {owing.map((j) => (
              <li key={j.id}>
                <Link to={`/jobs?job=${j.id}`} className="flex items-center gap-3 px-4 py-2 text-sm hover:bg-accent">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{j.customers?.name || vehicleLine(j) || formatJobType(j.job_type)}</span>
                    <span className="block truncate text-muted-foreground">{jobRef(j)} · {vehicleLine(j) || formatJobType(j.job_type)}</span>
                  </span>
                  <span className="font-semibold tabular-nums">{formatCurrency(outstanding(j))}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
