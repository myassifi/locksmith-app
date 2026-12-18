import { useEffect, useRef, useState } from 'react';
import { format } from 'date-fns';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useConfirm } from '@/components/ConfirmDialog';
import { toast } from '@/hooks/use-toast';
import { api } from '@/integrations/api/client';
import { formatCurrency } from '@/lib/format';
import { balanceDue, jobRef, mapApiJob, methodLabel, paidAmount, paymentMethods, vehicleLine, formatJobType, type Job, type Payment } from '@/lib/jobs';

interface PaymentDialogProps {
  job: Job | null;
  onClose: () => void;
  onChanged: (job: Job) => void;
}

/** Records full or partial payments against one job and lists what's been taken. */
export function PaymentDialog({ job, onClose, onChanged }: PaymentDialogProps) {
  const [current, setCurrent] = useState<Job | null>(job);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [note, setNote] = useState('');
  const [reference, setReference] = useState('');
  const today = () => format(new Date(), 'yyyy-MM-dd');
  // Finishing a job is when the money is collected, so a finished job defaults to the day it was completed.
  const defaultDay = () => {
    const done = job?.completed_at ? format(new Date(job.completed_at), 'yyyy-MM-dd') : null;
    return done && done < today() ? done : today();
  };
  const [paidOn, setPaidOn] = useState(defaultDay);
  const reason = useRef('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { confirm, dialog } = useConfirm();

  useEffect(() => {
    setCurrent(job);
    setAmount(job && balanceDue(job) > 0 ? balanceDue(job).toFixed(2) : '');
    setNote('');
    setReference('');
    setPaidOn(defaultDay());
    setError(null);
  }, [job?.id]);

  if (!current) return null;
  const balance = balanceDue(current);

  const apply = (raw: unknown) => {
    const next = mapApiJob(raw);
    setCurrent(next);
    setAmount(balanceDue(next) > 0 ? balanceDue(next).toFixed(2) : '');
    onChanged(next);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) return setError('Enter an amount more than zero.');
    if (Math.round(value * 100) > Math.round(balance * 100)) return setError(`Only ${formatCurrency(balance)} is still owed.`);
    setError(null);
    setSaving(true);
    try {
      apply(await api.addPayment(current.id, {
        amount: value,
        method,
        note: note.trim() || undefined,
        reference: reference.trim() || undefined,
        // Today keeps the exact time; another day is sent as a date.
        paidAt: paidOn && paidOn !== today() ? paidOn : undefined,
      }));
      setNote('');
      setReference('');
      setPaidOn(defaultDay());
      toast({ title: 'Payment recorded', description: `${formatCurrency(value)} by ${methodLabel(method)}` });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't record the payment. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (payment: Payment) => {
    reason.current = '';
    const ok = await confirm({
      title: `Remove the ${formatCurrency(payment.amount)} payment?`,
      description: (
        <div className="space-y-2">
          <p>The balance goes back up. The payment stays in the history, marked as removed.</p>
          <div className="space-y-1">
            <Label htmlFor="void-reason">Why? (optional)</Label>
            <Input id="void-reason" placeholder="Bounced check, entered twice…" onChange={(e) => { reason.current = e.target.value; }} />
          </div>
        </div>
      ),
      confirmLabel: 'Remove payment',
      destructive: true,
    });
    if (!ok) return;
    try {
      apply(await api.removePayment(current.id, payment.id, reason.current.trim() || undefined));
      toast({ title: 'Payment removed', description: formatCurrency(payment.amount) });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove the payment. Try again.");
    }
  };

  return (
    <>
      <Dialog open={!!job} onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Payments for {jobRef(current)}</DialogTitle>
            <DialogDescription>
              {vehicleLine(current) || formatJobType(current.job_type)}
              {current.customers?.name ? ` · ${current.customers.name}` : ''}
            </DialogDescription>
          </DialogHeader>

          <dl className="plate grid grid-cols-3 gap-2 p-3 text-sm tabular-nums">
            <div><dt className="text-muted-foreground">Price</dt><dd className="font-semibold">{formatCurrency(current.price)}</dd></div>
            <div><dt className="text-muted-foreground">Paid</dt><dd className="font-semibold">{formatCurrency(paidAmount(current))}</dd></div>
            <div><dt className="text-muted-foreground">Balance</dt><dd className={`font-semibold ${balance > 0 ? 'text-warning' : 'text-success'}`}>{formatCurrency(balance)}</dd></div>
          </dl>

          {current.payments.length > 0 && (
            <ul className="plate divide-y divide-border" aria-label="Payments taken">
              {current.payments.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-3 py-1 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold tabular-nums">{formatCurrency(p.amount)}</span> · {methodLabel(p.method)}
                    <span className="block text-muted-foreground">{format(new Date(p.paid_at), 'd MMM yyyy')}{p.reference ? ` · Ref ${p.reference}` : ''}{p.note ? ` · ${p.note}` : ''}</span>
                  </span>
                  <Button variant="ghost" size="icon" aria-label={`Remove ${formatCurrency(p.amount)} payment`} onClick={() => void remove(p)}>
                    <X className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}

          {current.voided_payments.length > 0 && (
            <ul className="space-y-1 text-sm text-muted-foreground" aria-label="Removed payments">
              {current.voided_payments.map((p) => (
                <li key={p.id}>
                  <span className="line-through">{formatCurrency(p.amount)} · {methodLabel(p.method)} · {format(new Date(p.paid_at), 'd MMM yyyy')}</span>
                  {' '}Removed {p.voided_at ? format(new Date(p.voided_at), 'd MMM') : ''}{p.void_reason ? `: ${p.void_reason}` : ''}
                </li>
              ))}
            </ul>
          )}

          {balance > 0 && current.status !== 'cancelled' ? (
            <form onSubmit={save} className="space-y-3" noValidate>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="pay-amount">Amount</Label>
                  <Input id="pay-amount" type="number" inputMode="decimal" step="0.01" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!!error} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="pay-method">Method</Label>
                  <Select value={method} onValueChange={setMethod}>
                    <SelectTrigger id="pay-method"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {paymentMethods.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="pay-date">Date received</Label>
                  <Input id="pay-date" type="date" max={today()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="pay-ref">Reference (optional)</Label>
                  <Input id="pay-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Check or confirmation #" />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="pay-note">Note (optional)</Label>
                <Input id="pay-note" value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <Button type="submit" className="h-12 w-full" disabled={saving}>{saving ? 'Saving…' : 'Record payment'}</Button>
            </form>
          ) : (
            <>
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <p className="text-sm text-muted-foreground">{current.status === 'cancelled' ? "Cancelled jobs can't take payments." : 'Paid in full.'}</p>
            </>
          )}
        </DialogContent>
      </Dialog>
      {dialog}
    </>
  );
}
