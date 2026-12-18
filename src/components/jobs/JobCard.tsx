import { useEffect, useRef, useState } from 'react';
import { format, isValid } from 'date-fns';
import { Ban, CalendarClock, Edit, MapPin, MessageSquare, MoreHorizontal, Phone, Receipt, Trash2, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { formatCurrency } from '@/lib/format';
import {
  balanceDue,
  formatJobType,
  formatTime,
  isDone,
  isOpen,
  isOverdue,
  jobDay,
  jobRef,
  mapsHref,
  partName,
  paymentMark,
  paymentStatusLabel,
  smsHref,
  statusLabel,
  statusMark,
  telHref,
  vehicleLine,
  type Job,
} from '@/lib/jobs';
import { cn } from '@/lib/utils';

export interface JobActions {
  onStart: (job: Job) => void;
  onComplete: (job: Job) => void;
  onPayment: (job: Job) => void;
  onReceipt: (job: Job) => void;
  onEdit: (job: Job) => void;
  onReschedule: (job: Job) => void;
  onCancel: (job: Job) => void;
  onDelete: (job: Job) => void;
}

interface JobCardProps extends JobActions {
  job: Job;
  /** Just added: scroll into view and mark it for a moment. */
  highlight?: boolean;
}

const menuItem =
  'flex h-11 w-full items-center gap-3 rounded-sm px-3 text-left text-[15px] hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const mark = 'shrink-0 border px-2 py-0.5 font-narrow text-[13px] font-semibold';

/** One job as a plate: when, who and what; the parts it takes; the money; then only the actions that make sense now. */
export function JobCard({ job, highlight, onStart, onComplete, onPayment, onReceipt, onEdit, onReschedule, onCancel, onDelete }: JobCardProps) {
  const ref = useRef<HTMLElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    if (highlight) ref.current?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [highlight]);

  const vehicle = vehicleLine(job);
  const day = jobDay(job);
  const overdue = isOverdue(job);
  const parts = job.job_inventory ?? [];
  const price = Number(job.price) || 0;
  const cost = Number(job.material_cost) || 0;
  const balance = balanceDue(job);
  const customer = job.customers;
  const label = `${vehicle || formatJobType(job.job_type)}${customer?.name ? ` for ${customer.name}` : ''}`;
  const canTakePayment = job.status !== 'cancelled' && balance > 0;
  const pick = (action: (job: Job) => void) => () => {
    setMenuOpen(false);
    action(job);
  };

  return (
    <article
      ref={ref}
      className={cn('plate flex flex-col transition-shadow duration-slow ease-out', overdue && 'border-destructive/60', highlight && 'ring-2 ring-primary')}
      aria-label={label}
    >
      <header className="flex items-start justify-between gap-3 px-4 pt-3">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground tabular-nums">
            {jobRef(job)} · {isValid(day) ? format(day, 'EEE d MMM') : ''}
            {job.appointment_time && <span className="whitespace-nowrap">, {formatTime(job.appointment_time)}</span>}
            {overdue && <span className="ml-2 font-semibold text-destructive">Overdue</span>}
          </p>
          <h3 className="font-narrow text-xl font-bold leading-tight break-words">{vehicle || formatJobType(job.job_type)}</h3>
          <p className="text-sm">
            {vehicle ? `${formatJobType(job.job_type)}${customer?.name ? ' · ' : ''}` : ''}
            {customer?.name && <span className="font-medium">{customer.name}</span>}
          </p>
        </div>
        <span className={cn(mark, statusMark[job.status] ?? statusMark.scheduled)}>{statusLabel(job.status)}</span>
      </header>

      {parts.length > 0 && (
        <ol className="mx-4 mt-3 space-y-1" aria-label="Keys and parts">
          {parts.map((p, i) => {
            const codes = [p.inventory?.fcc_id && `FCC ${p.inventory.fcc_id}`, p.inventory?.key_type, p.inventory?.sku].filter(Boolean).join(' · ');
            return (
              <li key={p.inventory_id} className="flex items-start gap-2 text-sm">
                <span className="callout" aria-hidden>{i + 1}</span>
                <span className="min-w-0">
                  <span className="block">{p.quantity_used} × {partName(p)}</span>
                  {codes && <span className="block break-words text-muted-foreground">{codes}</span>}
                </span>
              </li>
            );
          })}
        </ol>
      )}

      <dl className="mx-4 mt-3 grid grid-cols-3 gap-2 text-sm tabular-nums">
        <div>
          <dt className="text-muted-foreground">Price</dt>
          <dd className="font-semibold">{price > 0 ? formatCurrency(price) : 'Not set'}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Parts cost</dt>
          <dd>{formatCurrency(cost)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{isDone(job.status) ? 'Profit' : 'Est. profit'}</dt>
          <dd>{price > 0 && job.status !== 'cancelled' ? formatCurrency(price - cost) : '—'}</dd>
        </div>
      </dl>

      {job.status !== 'cancelled' && price > 0 && (
        <p className="mx-4 mt-2 flex flex-wrap items-center gap-2 text-sm">
          <span className={cn(mark, paymentMark[job.payment_status])}>{paymentStatusLabel[job.payment_status]}</span>
          {balance > 0 ? (
            <span className="tabular-nums">
              <span className="font-semibold">{formatCurrency(balance)}</span> <span className="text-muted-foreground">balance</span>
            </span>
          ) : (
            <span className="text-muted-foreground">Nothing owed</span>
          )}
        </p>
      )}
      {job.notes && <p className="mx-4 mt-2 text-sm text-muted-foreground">{job.notes}</p>}

      <div className="min-h-3 flex-1" aria-hidden />
      <footer className="flex flex-wrap items-center gap-2 border-t border-border px-2 py-2">
        {job.status === 'scheduled' && (
          <Button variant="outline" onClick={() => onStart(job)} aria-label={`Start ${label}`}>
            Start job
          </Button>
        )}
        {isOpen(job.status) && (
          <Button onClick={() => onComplete(job)} className="flex-1 sm:flex-none" aria-label={`Complete ${label}`}>
            Complete job
          </Button>
        )}
        {isDone(job.status) && canTakePayment && (
          <Button onClick={() => onPayment(job)} className="flex-1 gap-2 sm:flex-none" aria-label={`Record payment for ${label}`}>
            <Wallet className="h-4 w-4" aria-hidden /> Record payment
          </Button>
        )}
        {isDone(job.status) && (
          <Button variant="outline" onClick={() => onReceipt(job)} className="gap-2" aria-label={`${balance > 0 ? 'Invoice' : 'Receipt'} for ${label}`}>
            <Receipt className="h-4 w-4" aria-hidden /> {balance > 0 ? 'Invoice' : 'Receipt'}
          </Button>
        )}
        <div className="ml-auto flex items-center">
          {customer?.phone && (
            <>
              <Button asChild variant="ghost" size="icon">
                <a href={telHref(customer.phone)} aria-label={`Call ${customer.name}`}><Phone className="h-4 w-4" /></a>
              </Button>
              <Button asChild variant="ghost" size="icon">
                <a href={smsHref(customer.phone)} aria-label={`Message ${customer.name}`}><MessageSquare className="h-4 w-4" /></a>
              </Button>
            </>
          )}
          {customer?.address && (
            <Button asChild variant="ghost" size="icon">
              <a href={mapsHref(customer.address)} target="_blank" rel="noopener noreferrer" aria-label={`Open location for ${customer.name}`}>
                <MapPin className="h-4 w-4" />
              </a>
            </Button>
          )}
          <Button variant="ghost" size="icon" onClick={() => onEdit(job)} aria-label={`Edit ${label}`}>
            <Edit className="h-4 w-4" />
          </Button>
          <Popover open={menuOpen} onOpenChange={setMenuOpen}>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`More actions for ${label}`}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-56 p-1">
              {isOpen(job.status) && (
                <button type="button" className={menuItem} onClick={pick(onReschedule)}>
                  <CalendarClock className="h-4 w-4" aria-hidden /> Reschedule
                </button>
              )}
              {canTakePayment && !isDone(job.status) && (
                <button type="button" className={menuItem} onClick={pick(onPayment)}>
                  <Wallet className="h-4 w-4" aria-hidden /> Take a deposit
                </button>
              )}
              {job.payments.length + job.voided_payments.length > 0 && (
                <button type="button" className={menuItem} onClick={pick(onPayment)}>
                  <Wallet className="h-4 w-4" aria-hidden /> Payment history
                </button>
              )}
              {job.status !== 'cancelled' && (
                <button type="button" className={menuItem} onClick={pick(onCancel)}>
                  <Ban className="h-4 w-4" aria-hidden /> Cancel job
                </button>
              )}
              <button type="button" className={`${menuItem} text-destructive`} onClick={pick(onDelete)}>
                <Trash2 className="h-4 w-4" aria-hidden /> Delete job
              </button>
            </PopoverContent>
          </Popover>
        </div>
      </footer>
    </article>
  );
}
