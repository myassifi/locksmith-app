import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { PageShell } from '@/components/mobile/PageShell';
import { useConfirm } from '@/components/ConfirmDialog';
import { PeriodPicker } from '@/components/reports/PeriodPicker';
import { MonthlyChart } from '@/components/reports/MonthlyChart';
import { api } from '@/integrations/api/client';
import { toast } from '@/hooks/use-toast';
import { useJobsSocket } from '@/hooks/useSocket';
import { formatCurrency } from '@/lib/format';
import { toCsv } from '@/lib/csv';
import { formatJobType, jobRef, mapApiJob, vehicleLine, type Job } from '@/lib/jobs';
import {
  autoGrain,
  bucketize,
  byService,
  chartWindow,
  earliestDate,
  lateAutoPayments,
  monthlySeries,
  owedNow,
  resolvePeriod,
  summarize,
  type ChartRange,
  type Grain,
  type Preset,
} from '@/lib/reports';
import { cn } from '@/lib/utils';

const grains: [Grain, string][] = [['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly']];

function Stat({ title, value, detail, tone }: { title: string; value: string; detail?: string; tone?: string }) {
  return (
    <div className="plate px-3 py-2">
      <p className="text-[13px] text-muted-foreground">{title}</p>
      <p className={cn('text-xl font-bold tabular-nums', tone)}>{value}</p>
      {detail && <p className="truncate text-[13px] text-muted-foreground">{detail}</p>}
    </div>
  );
}

export default function Reports() {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [stockValue, setStockValue] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [preset, setPreset] = useState<Preset>('month');
  const todayText = format(new Date(), 'yyyy-MM-dd');
  const [custom, setCustom] = useState({ from: format(new Date(new Date().getFullYear(), new Date().getMonth(), 1), 'yyyy-MM-dd'), to: todayText });
  const [grain, setGrain] = useState<'auto' | Grain>('auto');
  const [chartRange, setChartRange] = useState<ChartRange>('last_12');
  const { confirm, dialog: confirmDialog } = useConfirm();

  const load = useCallback(async () => {
    try {
      const [jobData, stock] = await Promise.all([api.getJobs(), api.getInventory().catch(() => null)]);
      setJobs((jobData || []).map(mapApiJob));
      setStockValue(stock ? (stock as { quantity: number; cost?: number }[]).reduce((sum, i) => sum + Math.round((i.quantity || 0) * (i.cost || 0) * 100), 0) / 100 : null);
      setFailed(false);
    } catch (error) {
      console.error('Reports load failed:', error);
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
    const refresh = () => void load();
    window.addEventListener('app:refresh', refresh);
    return () => window.removeEventListener('app:refresh', refresh);
  }, [load]);
  useJobsSocket(() => void load());

  const period = useMemo(
    () => resolvePeriod(preset, custom, new Date(), jobs ? earliestDate(jobs) : null),
    [preset, custom, jobs]
  );

  const customError =
    preset === 'custom' && !period
      ? !custom.from || !custom.to
        ? 'Choose both a From and a To date.'
        : custom.from > custom.to
          ? 'The From date has to be on or before the To date.'
          : 'One of those dates is not a real date.'
      : undefined;

  const data = useMemo(() => {
    if (!jobs || !period) return null;
    const effective = grain === 'auto' ? autoGrain(period) : grain;
    const all = bucketize(jobs, period, effective);
    const rows = all.filter((r) => r.jobs || r.earned || r.collected || r.parts);
    return {
      effective,
      totals: summarize(jobs, period),
      rows,
      hidden: all.length - rows.length,
      services: byService(jobs, period),
      owing: owedNow(jobs),
    };
  }, [jobs, period, grain]);

  const chart = useMemo(() => {
    if (!jobs) return [];
    const w = chartWindow(chartRange, new Date());
    return monthlySeries(jobs, w.first, w.count);
  }, [jobs, chartRange]);

  const late = useMemo(() => (jobs ? lateAutoPayments(jobs) : { count: 0, total: 0 }), [jobs]);
  const [redating, setRedating] = useState(false);
  const redate = async () => {
    const ok = await confirm({
      title: `Move ${late.count} ${late.count === 1 ? 'payment' : 'payments'} back to when ${late.count === 1 ? 'its job was' : 'the jobs were'} done?`,
      description: `${formatCurrency(late.total)} was recorded with the method “not recorded” but dated after those jobs were completed, so it shows as collected later than it really was. Each one moves to the day its job was completed. Payments you entered yourself aren't touched.`,
      confirmLabel: 'Move them',
      cancelLabel: 'Not now',
    });
    if (!ok) return;
    setRedating(true);
    try {
      const result = await api.redateBulkPayments();
      toast({ title: 'Payments re-dated', description: `${result.count} moved, ${formatCurrency(result.totalCents / 100)}` });
      await load();
    } catch (error) {
      toast({ title: "Couldn't move the payments", description: error instanceof Error ? error.message : 'Nothing was changed. Try again.', variant: 'destructive' });
    } finally {
      setRedating(false);
    }
  };

  const owedTotal = data ? data.owing.reduce((sum, e) => sum + Math.round(e.owed * 100), 0) / 100 : 0;
  const unit = data?.effective === 'day' ? 'days' : data?.effective === 'week' ? 'weeks' : 'months';

  const exportCsv = () => {
    if (!data || !period) return;
    try {
      const t = data.totals;
      const csv = toCsv([
        ['Heat Wave Locksmith report'],
        ['Period', period.label],
        ['Generated', format(new Date(), 'MMM d, yyyy h:mm a')],
        [],
        ['SUMMARY'],
        ['Jobs completed', t.jobs],
        ['Earned (price of jobs completed)', t.earned.toFixed(2)],
        ['Collected (payments received)', t.collected.toFixed(2)],
        ['Parts cost', t.parts.toFixed(2)],
        ['Gross profit (earned minus parts)', t.profit.toFixed(2)],
        ['Owed right now (all completed jobs)', owedTotal.toFixed(2)],
        [],
        [`BY ${data.effective.toUpperCase()}`],
        ['Period', 'Jobs', 'Earned', 'Collected', 'Parts cost', 'Profit'],
        ...data.rows.map((r) => [r.label, r.jobs, r.earned.toFixed(2), r.collected.toFixed(2), r.parts.toFixed(2), r.profit.toFixed(2)]),
        [],
        ['BY SERVICE'],
        ['Service', 'Jobs', 'Earned', 'Parts cost', 'Profit'],
        ...data.services.map((s) => [formatJobType(s.type), s.jobs, s.earned.toFixed(2), s.parts.toFixed(2), s.profit.toFixed(2)]),
        [],
        ['OWED RIGHT NOW'],
        ['Job', 'Customer', 'Vehicle', 'Owed'],
        ...data.owing.map(({ job, owed }) => [jobRef(job as Job), (job as Job).customers?.name ?? '', vehicleLine(job as Job), owed.toFixed(2)]),
      ]);
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `heatwave-report-${todayText}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast({ title: 'Report downloaded', description: period.label });
    } catch {
      toast({ title: "Couldn't export the report", description: 'Try again.', variant: 'destructive' });
    }
  };

  return (
    <PageShell
      title="Reports"
      subtitle="Earned, collected and profit, from your jobs and payments."
      actions={
        <Button variant="outline" onClick={exportCsv} disabled={!data} className="gap-2">
          <Download className="h-4 w-4" aria-hidden /> Export CSV
        </Button>
      }
      tabs={<PeriodPicker preset={preset} onPreset={setPreset} custom={custom} onCustom={setCustom} today={todayText} label={period?.label ?? ''} error={customError} />}
    >
      {failed && (
        <div role="alert" className="plate flex items-center justify-between gap-3 border-destructive/50 p-4 text-sm">
          Couldn't load your reports. Check your connection.
          <Button variant="outline" onClick={() => void load()}>Retry</Button>
        </div>
      )}

      {late.count > 0 && (
        <div role="status" className="plate flex flex-wrap items-center justify-between gap-3 border-warning/60 p-4 text-sm">
          <p className="min-w-0 flex-1">
            <span className="font-semibold">{late.count} {late.count === 1 ? 'payment' : 'payments'} ({formatCurrency(late.total)}) {late.count === 1 ? 'is' : 'are'} dated after the job was done.</span>{' '}
            That makes old money look collected recently.
          </p>
          <Button onClick={() => void redate()} disabled={redating}>{redating ? 'Moving…' : 'Fix the dates'}</Button>
        </div>
      )}

      {!jobs && !failed && (
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-3 xl:grid-cols-6">
          {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-20 rounded-sm" />)}
        </div>
      )}

      {data && period && (
        <>
          <section aria-label={`Totals for ${period.label}`} className="space-y-2">
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-3 xl:grid-cols-6">
              <Stat title="Earned" value={formatCurrency(data.totals.earned)} detail={`${data.totals.jobs} ${data.totals.jobs === 1 ? 'job' : 'jobs'} completed`} />
              <Stat title="Collected" value={formatCurrency(data.totals.collected)} detail="Payments received" />
              <Stat title="Parts cost" value={formatCurrency(data.totals.parts)} detail="On those jobs" />
              <Stat title="Gross profit" value={formatCurrency(data.totals.profit)} detail={data.totals.earned > 0 ? `${Math.round((data.totals.profit / data.totals.earned) * 100)}% margin` : 'Earned minus parts'} tone={data.totals.profit < 0 ? 'text-destructive' : undefined} />
              <Stat title="Average job" value={formatCurrency(data.totals.average)} detail="Earned per completed job" />
              <Stat title="Owed right now" value={formatCurrency(owedTotal)} detail={`${data.owing.length} completed ${data.owing.length === 1 ? 'job' : 'jobs'}, any date`} tone={owedTotal > 0 ? 'text-warning' : undefined} />
            </div>
            <p className="text-sm text-muted-foreground">
              Earned is the price of jobs completed in this period. Collected is money received in it, which can be for older jobs. Operating expenses aren't tracked yet, so this is gross profit, not net.
              {stockValue !== null && <> Stock on hand: {formatCurrency(stockValue)} at cost.</>}
            </p>
          </section>

          <section className="plate min-w-0" aria-labelledby="breakdown-heading">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2">
              <h2 id="breakdown-heading" className="text-lg font-bold">By {data.effective}</h2>
              <div className="flex gap-1" role="group" aria-label="Group by">
                {grains.map(([value, label]) => (
                  <Button key={value} size="sm" variant={data.effective === value ? 'default' : 'outline'} aria-pressed={data.effective === value} onClick={() => setGrain(value)}>
                    {label}
                  </Button>
                ))}
              </div>
            </div>
            {data.rows.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-muted-foreground">No jobs completed and no payments received in this period.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[13px] tabular-nums sm:text-sm">
                  <thead className="text-muted-foreground">
                    <tr>
                      <th className="px-2 py-2 text-left font-medium sm:px-4">Period</th>
                      <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">Jobs</th>
                      <th className="px-2 py-2 text-right font-medium">Earned</th>
                      <th className="px-2 py-2 text-right font-medium">Collected</th>
                      <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">Parts</th>
                      <th className="px-2 py-2 text-right font-medium sm:px-4">Profit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((r) => (
                      <tr key={r.key} className="border-t border-border">
                        <td className="px-2 py-2 sm:px-4">
                          {/* The weekday is dropped on phones so all the money columns fit; the date and year stay. */}
                          <span className="sm:hidden">{r.label.replace(/^[A-Z][a-z]{2} (?=[A-Z])/, '')}</span>
                          <span className="hidden sm:inline">{r.label}</span>
                        </td>
                        <td className="hidden px-2 py-2 text-right sm:table-cell">{r.jobs}</td>
                        <td className="px-2 py-2 text-right">{formatCurrency(r.earned)}</td>
                        <td className="px-2 py-2 text-right">{formatCurrency(r.collected)}</td>
                        <td className="hidden px-2 py-2 text-right sm:table-cell">{formatCurrency(r.parts)}</td>
                        <td className="px-2 py-2 text-right sm:px-4">{formatCurrency(r.profit)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-foreground/70 font-semibold">
                      <td className="px-2 py-2 sm:px-4">Total</td>
                      <td className="hidden px-2 py-2 text-right sm:table-cell">{data.totals.jobs}</td>
                      <td className="px-2 py-2 text-right">{formatCurrency(data.totals.earned)}</td>
                      <td className="px-2 py-2 text-right">{formatCurrency(data.totals.collected)}</td>
                      <td className="hidden px-2 py-2 text-right sm:table-cell">{formatCurrency(data.totals.parts)}</td>
                      <td className="px-2 py-2 text-right sm:px-4">{formatCurrency(data.totals.profit)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
            {data.hidden > 0 && data.rows.length > 0 && (
              <p className="border-t border-border px-4 py-2 text-[13px] text-muted-foreground">{data.hidden} empty {unit} not shown.</p>
            )}
          </section>

          <MonthlyChart points={chart} range={chartRange} onRange={setChartRange} />

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="plate min-w-0" aria-labelledby="service-heading">
              <h2 id="service-heading" className="border-b border-border px-4 py-3 text-lg font-bold">By service</h2>
              {data.services.length === 0 ? (
                <p className="px-4 py-3 text-sm text-muted-foreground">No completed jobs in this period.</p>
              ) : (
                <table className="w-full text-[13px] tabular-nums sm:text-sm">
                  <thead className="text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 text-left font-medium">Service</th>
                      <th className="px-2 py-2 text-right font-medium">Jobs</th>
                      <th className="px-2 py-2 text-right font-medium">Earned</th>
                      <th className="px-4 py-2 text-right font-medium">Profit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.services.map((s) => (
                      <tr key={s.type} className="border-t border-border">
                        <td className="px-4 py-2">{formatJobType(s.type)}</td>
                        <td className="px-2 py-2 text-right">{s.jobs}</td>
                        <td className="px-2 py-2 text-right">{formatCurrency(s.earned)}</td>
                        <td className="px-4 py-2 text-right">{formatCurrency(s.profit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="plate min-w-0" aria-labelledby="owing-heading">
              <div className="border-b border-border px-4 py-3">
                <h2 id="owing-heading" className="text-lg font-bold">Owed right now</h2>
                <p className="text-sm text-muted-foreground tabular-nums">
                  {formatCurrency(owedTotal)} across {data.owing.length} completed {data.owing.length === 1 ? 'job' : 'jobs'}
                </p>
              </div>
              {data.owing.length === 0 ? (
                <p className="px-4 py-3 text-sm text-muted-foreground">Every completed job is paid.</p>
              ) : (
                <ul className="max-h-80 divide-y divide-border overflow-y-auto">
                  {data.owing.map(({ job, owed }) => {
                    const j = job as Job;
                    return (
                      <li key={j.id}>
                        <Link to={`/jobs?job=${j.id}`} className="flex items-center gap-3 px-4 py-2 text-sm hover:bg-accent">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">{j.customers?.name || vehicleLine(j) || formatJobType(j.job_type)}</span>
                            <span className="block truncate text-muted-foreground">{jobRef(j)} · {vehicleLine(j) || formatJobType(j.job_type)}</span>
                          </span>
                          <span className="font-semibold tabular-nums">{formatCurrency(owed)}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
      {confirmDialog}
    </PageShell>
  );
}
