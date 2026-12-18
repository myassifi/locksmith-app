import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatCurrency } from '@/lib/format';
import type { ChartRange, MonthPoint } from '@/lib/reports';

const ranges: [ChartRange, string][] = [
  ['last_6', 'Last 6 months'],
  ['last_12', 'Last 12 months'],
  ['year', 'This year'],
  ['last_year', 'Last year'],
];

/** Month on the first line, year under it, so the year is never guessed. */
function Tick({ x, y, payload, compact }: { x?: number; y?: number; payload?: { value: string }; compact?: boolean }) {
  const [month, fullYear] = (payload?.value ?? '').split(' ');
  // On a phone, 12 four-digit years don't fit side by side, so they shorten to ’26.
  const year = compact && fullYear ? `’${fullYear.slice(2)}` : fullYear;
  return (
    <g transform={`translate(${x},${y})`}>
      <text dy={14} textAnchor="middle" className="fill-foreground text-[12px]">{month}</text>
      <text dy={28} textAnchor="middle" className="fill-muted-foreground text-[11px]">{year}</text>
    </g>
  );
}

function Hover({ active, payload }: { active?: boolean; payload?: { payload: MonthPoint }[] }) {
  const point = active ? payload?.[0]?.payload : undefined;
  if (!point) return null;
  return (
    <div className="plate p-3 text-sm tabular-nums shadow-md">
      <p className="mb-1 font-semibold">{point.full}</p>
      <p>Earned {formatCurrency(point.earned)}</p>
      <p>Collected {formatCurrency(point.collected)}</p>
      <p>Profit {formatCurrency(point.profit)}</p>
      <p className="text-muted-foreground">{point.jobs} {point.jobs === 1 ? 'job' : 'jobs'}</p>
    </div>
  );
}

export function MonthlyChart({ points, range, onRange }: { points: MonthPoint[]; range: ChartRange; onRange: (range: ChartRange) => void }) {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640);
  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const total = points.reduce((sum, p) => sum + Math.round(p.earned * 100), 0) / 100;
  return (
    <section className="plate min-w-0" aria-labelledby="monthly-heading">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2">
        <div>
          <h2 id="monthly-heading" className="text-lg font-bold">Month by month</h2>
          <p className="text-sm text-muted-foreground tabular-nums">{formatCurrency(total)} earned across these {points.length} months</p>
        </div>
        <Select value={range} onValueChange={(v) => onRange(v as ChartRange)}>
          <SelectTrigger className="h-11 w-auto min-w-[10.5rem] gap-2" aria-label="Months shown">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ranges.map(([value, label]) => (
              <SelectItem key={value} value={value}>{label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="px-2 pb-3 pt-4" role="img" aria-label={`Earned and collected for ${points.map((p) => p.label).join(', ')}. The same figures are in the table below.`}>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={points} margin={{ top: 4, right: 8, left: 0, bottom: 16 }} barGap={2}>
              <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey="label" tick={<Tick compact={narrow && points.length > 6} />} interval={0} axisLine={false} tickLine={false} height={44} />
              <YAxis tickFormatter={(v: number) => (v >= 1000 ? `$${v / 1000}k` : `$${v}`)} axisLine={false} tickLine={false} width={48} tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }} />
              <Tooltip content={<Hover />} cursor={{ fill: 'hsl(var(--accent))' }} />
              <Bar dataKey="earned" name="Earned" fill="hsl(var(--primary))" radius={[2, 2, 0, 0]} />
              <Bar dataKey="collected" name="Collected" fill="hsl(var(--success))" radius={[2, 2, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="mt-1 flex justify-center gap-4 text-sm text-muted-foreground">
          <span className="flex items-center gap-1.5"><span className="h-3 w-3 bg-primary" aria-hidden /> Earned</span>
          <span className="flex items-center gap-1.5"><span className="h-3 w-3 bg-success" aria-hidden /> Collected</span>
        </p>
      </div>
    </section>
  );
}
