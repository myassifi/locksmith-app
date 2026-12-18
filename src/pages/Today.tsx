import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { format, isBefore, isValid, endOfDay, startOfDay } from 'date-fns';
import { Edit, MapPin, MessageSquare, Phone, Plus, ShoppingCart } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { PageShell } from '@/components/mobile/PageShell';
import { StockPill } from '@/components/StockPill';
import { JobCard } from '@/components/jobs/JobCard';
import { useCompleteJob } from '@/components/jobs/useCompleteJob';
import { ReceiptDialog } from '@/components/ReceiptDialog';
import { api } from '@/integrations/api/client';
import { toast } from '@/hooks/use-toast';
import { useInventorySocket, useJobsSocket } from '@/hooks/useSocket';
import { needsReorder } from '@/lib/inventory';
import { formatCurrency } from '@/lib/format';
import {
  appointmentAt,
  balanceDue,
  formatJobType,
  formatTime,
  isOverdue,
  jobRef,
  methodLabel,
  outstanding,
  isOpen,
  jobDay,
  mapApiJob,
  mapsHref,
  partName,
  smsHref,
  telHref,
  vehicleLine,
  type Job,
} from '@/lib/jobs';

interface StockRow {
  id: string;
  quantity: number;
  low_stock_threshold?: number;
  supplier?: string;
  item_name?: string;
  sku?: string;
}

interface FollowUp {
  id: string;
  name: string;
  phone?: string;
  due: Date;
}

export default function Today() {
  const navigate = useNavigate();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [stock, setStock] = useState<StockRow[]>([]);
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [receiptJob, setReceiptJob] = useState<Job | null>(null);

  const load = useCallback(async () => {
    try {
      const [jobData, stockData, customerData] = await Promise.all([api.getJobs(), api.getInventory(), api.getCustomers()]);
      setJobs((jobData || []).map(mapApiJob));
      setStock((stockData || []) as StockRow[]);
      const end = endOfDay(new Date());
      setFollowUps(
        (customerData || [])
          .filter((c: any) => c.nextFollowUpAt && isBefore(new Date(c.nextFollowUpAt), end))
          .map((c: any) => ({ id: c.id, name: c.name, phone: c.phone || undefined, due: new Date(c.nextFollowUpAt) }))
          .sort((a: FollowUp, b: FollowUp) => a.due.getTime() - b.due.getTime())
      );
      setFailed(false);
    } catch (error) {
      console.error('Today load failed:', error);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const refresh = () => void load();
    window.addEventListener('app:refresh', refresh);
    return () => window.removeEventListener('app:refresh', refresh);
  }, [load]);
  useJobsSocket(() => void load());
  useInventorySocket(() => void load());

  // Undo has to stay reachable, so the receipt waits on the job card rather than opening over the toast.
  const { complete, completeDialog } = useCompleteJob(() => void load());

  const startJob = async (job: Job) => {
    try {
      await api.updateJob(job.id, { expectedVersion: job.version, status: 'in_progress' });
      void load();
    } catch (error) {
      toast({ title: "Couldn't start the job", description: error instanceof Error ? error.message : 'Try again.', variant: 'destructive' });
    }
  };

  const stockById = useMemo(() => new Map(stock.map((s) => [s.id, s])), [stock]);

  // Open work, oldest day first: what's overdue or due today leads, then what's coming.
  const openJobs = useMemo(
    () =>
      jobs
        .filter((j) => isOpen(j.status))
        .sort((a, b) => appointmentAt(a).getTime() - appointmentAt(b).getTime() || new Date(a.created_at).getTime() - new Date(b.created_at).getTime()),
    [jobs]
  );
  const todayEnd = endOfDay(new Date());
  const dueNow = openJobs.filter((j) => !isValid(jobDay(j)) || jobDay(j) <= todayEnd);
  const later = openJobs.filter((j) => isValid(jobDay(j)) && jobDay(j) > todayEnd).slice(0, 5);
  const next = dueNow[0] ?? later[0];
  const firstNextId = useRef<string | null | undefined>(undefined);
  if (!loading && firstNextId.current === undefined) firstNextId.current = next?.id ?? null;
  const nextChanged = !!next && firstNextId.current !== undefined && next.id !== firstNextId.current;
  const restToday = dueNow.filter((j) => j !== next);
  const upcoming = later.filter((j) => j !== next);
  const unpaid = jobs.filter((j) => outstanding(j) > 0);
  const unpaidTotal = unpaid.reduce((sum, j) => sum + Math.round(outstanding(j) * 100), 0) / 100;

  const reorder = stock.filter((s) => needsReorder(s));
  const suppliers = [...new Set(reorder.map((s) => s.supplier || 'no supplier'))];

  const now = new Date();

  return (
    <PageShell
      title="Today"
      subtitle={`${format(now, 'EEEE d MMMM')}${loading ? '' : dueNow.length > 0 ? ` · ${dueNow.length} ${dueNow.length === 1 ? 'job' : 'jobs'} to do` : next ? ` · nothing due today · next: ${format(jobDay(next), 'EEE d MMM')}` : ' · nothing booked'}`}
      actions={
        <Button asChild className="gap-2">
          <Link to="/jobs?new=1&from=today"><Plus className="h-4 w-4" aria-hidden /> Add job</Link>
        </Button>
      }
    >
      {failed && (
        <div role="alert" className="plate flex flex-wrap items-center justify-between gap-3 border-destructive/50 p-4">
          <p className="text-sm">Couldn't load today's work. Check your connection.</p>
          <Button variant="outline" onClick={() => { setLoading(true); void load(); }}>Retry</Button>
        </div>
      )}

      {reorder.length > 0 && (
        <Link
          to="/inventory?tab=reorder"
          className="plate flex items-center gap-3 px-4 py-3 text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-primary" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="font-medium">{reorder.length} {reorder.length === 1 ? 'part' : 'parts'} to reorder</span>
            <span className="text-muted-foreground"> from {suppliers.slice(0, 2).join(', ')}{suppliers.length > 2 ? ` and ${suppliers.length - 2} more` : ''}</span>
          </span>
          <ShoppingCart className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        </Link>
      )}

      {loading ? (
        <Skeleton className="h-72 rounded-sm" />
      ) : next ? (
        <NextJob
          key={next.id}
          arrive={nextChanged}
          job={next}
          position={dueNow.includes(next) ? `Job 1 of ${dueNow.length}` : `Next up · ${format(jobDay(next), 'EEE d MMM')}`}
          overdue={isOverdue(next, now)}
          stockById={stockById}
          onComplete={complete}
        />
      ) : !failed ? (
        <section className="plate p-6 text-center">
          <p className="font-narrow text-xl font-bold">No open jobs</p>
          <p className="mt-1 text-sm text-muted-foreground">When a call comes in, add the job here: the vehicle, the key and the price.</p>
          <Button asChild className="mt-4 gap-2"><Link to="/jobs?new=1&from=today"><Plus className="h-4 w-4" aria-hidden /> Add job</Link></Button>
        </section>
      ) : null}

      {restToday.length > 0 && (
        <section aria-labelledby="rest-today" className="space-y-2">
          <h2 id="rest-today" className="font-narrow text-lg font-bold">Also today</h2>
          <div className="grid gap-3 lg:grid-cols-2">
            {restToday.map((job) => (
              <JobCard
                key={job.id}
                job={job}
                onStart={(j) => void startJob(j)}
                onComplete={complete}
                onPayment={() => navigate(`/jobs?job=${job.id}`)}
                onReceipt={setReceiptJob}
                onEdit={() => navigate(`/jobs?job=${job.id}`)}
                onReschedule={() => navigate(`/jobs?job=${job.id}`)}
                onCancel={() => navigate(`/jobs?job=${job.id}`)}
                onDelete={() => navigate(`/jobs?job=${job.id}`)}
              />
            ))}
          </div>
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <section aria-labelledby="callbacks" className="space-y-2">
          <h2 id="callbacks" className="font-narrow text-lg font-bold">Call-backs due</h2>
          {followUps.length === 0 ? (
            <p className="plate px-4 py-3 text-sm text-muted-foreground">Nobody to call back today.</p>
          ) : (
            <ul className="plate divide-y divide-border">
              {followUps.slice(0, 6).map((f) => (
                <li key={f.id} className="flex items-center gap-2 px-3 py-2">
                  <Link to={`/customers?q=${encodeURIComponent(f.name)}`} className="min-w-0 flex-1 hover:underline">
                    <p className="truncate font-medium">{f.name}</p>
                    <p className={`text-sm ${f.due < startOfDay(now) ? 'text-destructive' : 'text-muted-foreground'}`}>
                      {f.due < startOfDay(now) ? `Overdue since ${format(f.due, 'd MMM')}` : 'Due today'}
                    </p>
                  </Link>
                  {f.phone && (
                    <>
                      <Button asChild variant="ghost" size="icon"><a href={telHref(f.phone)} aria-label={`Call ${f.name}`}><Phone className="h-4 w-4" /></a></Button>
                      <Button asChild variant="ghost" size="icon"><a href={smsHref(f.phone)} aria-label={`Text ${f.name}`}><MessageSquare className="h-4 w-4" /></a></Button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="coming-up" className="space-y-2">
          <h2 id="coming-up" className="font-narrow text-lg font-bold">Coming up</h2>
          {upcoming.length === 0 ? (
            <p className="plate px-4 py-3 text-sm text-muted-foreground">Nothing booked after today.</p>
          ) : (
            <ul className="plate divide-y divide-border">
              {upcoming.map((job) => (
                <li key={job.id}>
                  <Link to={`/jobs?job=${job.id}`} className="flex items-center gap-3 px-3 py-2 hover:bg-accent">
                    <span className="w-16 shrink-0 font-narrow text-sm font-semibold tabular-nums">{format(jobDay(job), 'EEE d')}</span>
                    <span className="min-w-0 flex-1 truncate">
                      <span className="font-medium">{vehicleLine(job) || formatJobType(job.job_type)}</span>
                      {job.customers?.name && <span className="text-muted-foreground"> · {job.customers.name}</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {unpaid.length > 0 && (
            <Link to="/jobs?owed=1" className="plate flex items-center justify-between px-4 py-3 text-sm hover:bg-accent">
              <span><span className="font-medium">{unpaid.length} completed {unpaid.length === 1 ? 'job' : 'jobs'} with a balance</span></span>
              <span className="font-narrow font-bold tabular-nums">{formatCurrency(unpaidTotal)}</span>
            </Link>
          )}
        </section>
      </div>

      {receiptJob && (
        <ReceiptDialog
          open={!!receiptJob}
          onOpenChange={(open) => { if (!open) setReceiptJob(null); }}
          jobData={{
            id: receiptJob.id,
            customers: receiptJob.customers,
            serviceLabel: formatJobType(receiptJob.job_type),
            vehicle: vehicleLine(receiptJob),
            notes: receiptJob.notes,
            price: Number(receiptJob.price) || 0,
            job_date: receiptJob.job_date,
            created_at: receiptJob.created_at,
            reference: jobRef(receiptJob),
            balance: balanceDue(receiptJob),
            payments: receiptJob.payments.map((p) => ({ amount: p.amount, method: methodLabel(p.method), paid_at: p.paid_at })),
            parts: (receiptJob.job_inventory ?? []).map((p) => ({ name: partName(p), quantity: p.quantity_used })),
          }}
        />
      )}
      {completeDialog}
    </PageShell>
  );
}

/** The catalogue plate: the job you're on, filling the phone screen, with Complete in thumb reach. */
function NextJob({
  job,
  arrive,
  position,
  overdue,
  stockById,
  onComplete,
}: {
  job: Job;
  /** True when this plate replaces one the operator just completed. */
  arrive: boolean;
  position: string;
  overdue: boolean;
  stockById: Map<string, StockRow>;
  onComplete: (job: Job) => void;
}) {
  const vehicle = vehicleLine(job);
  const parts = job.job_inventory ?? [];
  const customer = job.customers;

  return (
    <section aria-label="Next job" className={`plate ${arrive ? 'animate-plate-in' : ''}`}>
      <div className="flex items-center justify-between border-b border-border px-4 py-2 text-sm">
        <span className={overdue ? 'font-medium text-destructive' : 'text-muted-foreground'}>
          {overdue ? `Overdue · ${format(jobDay(job), 'EEE d MMM')}` : 'Next'}
        </span>
        <span className="font-narrow font-bold">
          {job.appointment_time ? `${formatTime(job.appointment_time)} · ` : ''}
          {position}
        </span>
      </div>

      <div className="px-4 pt-3">
        <h2 className="font-narrow text-3xl font-bold leading-none break-words">{vehicle || formatJobType(job.job_type)}</h2>
        <p className="mt-1 text-[15px] text-muted-foreground">{vehicle ? formatJobType(job.job_type) : 'No vehicle recorded'}</p>
      </div>

      {parts.length > 0 ? (
        <ol className="mx-4 mt-3 space-y-2">
          {parts.map((p, i) => {
            const s = stockById.get(p.inventory_id);
            return (
              <li key={p.inventory_id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span
                  className={`callout ${arrive ? 'animate-ink' : ''}`}
                  style={arrive ? { animationDelay: `${120 + i * 60}ms` } : undefined}
                  aria-hidden
                >
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="font-narrow text-lg font-bold">{p.inventory?.fcc_id || partName(p)}</span>
                  {p.inventory?.fcc_id && <span className="block truncate text-sm text-muted-foreground">{p.quantity_used} × {partName(p)}</span>}
                  {!p.inventory?.fcc_id && <span className="text-sm text-muted-foreground"> × {p.quantity_used}</span>}
                </span>
                {s && <StockPill item={s} after={s.quantity - p.quantity_used} suffix="left after this job" />}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="mx-4 mt-3 text-sm text-muted-foreground">No parts on this job yet. Add the key from Edit if it took one.</p>
      )}

      {customer && (
        <div className="mx-4 mt-4 flex items-baseline justify-between gap-3 border-t border-border pt-3">
          <p className="font-medium">{customer.name}</p>
          {customer.address && <p className="truncate text-sm text-muted-foreground">{customer.address}</p>}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 p-4">
        {customer?.phone ? (
          <Button asChild variant="outline" className="h-12 gap-2 border-primary text-primary">
            <a href={telHref(customer.phone)}><Phone className="h-4 w-4" aria-hidden /> Call</a>
          </Button>
        ) : (
          <Button variant="outline" className="h-12" disabled>No phone</Button>
        )}
        {customer?.address ? (
          <Button asChild variant="outline" className="h-12 gap-2 border-primary text-primary">
            <a href={mapsHref(customer.address)} target="_blank" rel="noopener noreferrer"><MapPin className="h-4 w-4" aria-hidden /> Directions</a>
          </Button>
        ) : (
          <Button asChild variant="outline" className="h-12 gap-2">
            <Link to={`/jobs?job=${job.id}`}><Edit className="h-4 w-4" aria-hidden /> Edit job</Link>
          </Button>
        )}
        <Button onClick={() => onComplete(job)} className="col-span-2 h-14 text-lg font-semibold">
          {parts.length ? `Complete · take ${parts.reduce((n, p) => n + p.quantity_used, 0)} from stock` : 'Complete job'}
        </Button>
      </div>
    </section>
  );
}
