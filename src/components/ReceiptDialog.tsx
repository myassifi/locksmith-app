import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Printer, Mail, MessageSquare, Copy, Share2 } from 'lucide-react';
import { formatCurrency, toJobDay } from '@/lib/format';
import { format, isValid } from 'date-fns';
import { useAuth } from '@/hooks/useAuth';
import { toast } from '@/hooks/use-toast';

export interface ReceiptLine {
  name: string;
  quantity: number;
}

interface ReceiptJob {
  id: string;
  customers?: { name: string; phone?: string; email?: string; address?: string };
  /** Human-readable service, e.g. "Smart Key Programming". */
  serviceLabel: string;
  vehicle?: string;
  notes?: string;
  price: number;
  job_date?: string;
  created_at?: string;
  parts?: ReceiptLine[];
  /** Job number, e.g. HW-1004. */
  reference?: string;
  payments?: { amount: number; method: string; paid_at: string }[];
  /** Still owed. More than zero makes this an invoice rather than a receipt. */
  balance?: number;
}

interface ReceiptDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  jobData: ReceiptJob;
}

export function ReceiptDialog({ open, onOpenChange, jobData }: ReceiptDialogProps) {
  const { user } = useAuth();
  const business = user?.businessName || 'Heat Wave Locksmith';
  const customer = jobData.customers || { name: 'Customer' };
  const day = toJobDay(jobData.job_date || jobData.created_at);
  const dateText = isValid(day) ? format(day, 'MMM d, yyyy') : '';
  const number = jobData.reference ?? `HW-${jobData.id.slice(0, 8).toUpperCase()}`;
  const payments = jobData.payments ?? [];
  const balance = jobData.balance ?? 0;
  const kind = balance > 0 ? 'Invoice' : 'Receipt';
  const paymentLines = payments.map((p) => `Paid ${formatCurrency(p.amount)} by ${p.method}, ${format(new Date(p.paid_at), 'MMM d, yyyy')}`);
  const parts = jobData.parts ?? [];

  const receiptText = () =>
    [
      business,
      user?.phone,
      user?.address,
      '',
      `${kind} ${number}`,
      dateText && `Date: ${dateText}`,
      `Customer: ${customer.name}`,
      '',
      `${jobData.serviceLabel}${jobData.vehicle ? `, ${jobData.vehicle}` : ''}`,
      ...parts.map((p) => `  ${p.quantity} × ${p.name}`),
      jobData.notes,
      '',
      `Total: ${formatCurrency(jobData.price)}`,
      ...paymentLines,
      balance > 0 ? `Balance due: ${formatCurrency(balance)}` : 'Balance due: $0.00',
      '',
      'Thank you for your business.',
      user?.phone ? `Questions? Call ${user.phone}.` : '',
    ]
      .filter((line): line is string => typeof line === 'string')
      .join('\n')
      .replace(/\n{3,}/g, '\n\n');

  const phone = customer.phone?.replace(/[^\d+]/g, '');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(receiptText());
      toast({ title: 'Receipt copied', description: 'Paste it into a text or email.' });
    } catch {
      toast({ title: "Couldn't copy the receipt", description: 'Your browser blocked the clipboard. Use Text or Print instead.', variant: 'destructive' });
    }
  };

  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const handleShare = async () => {
    try {
      await navigator.share({ title: `${kind} ${number}`, text: receiptText() });
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') {
        toast({ title: "Couldn't share the receipt", description: 'Try Copy or Text instead.', variant: 'destructive' });
      }
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader className="no-print">
          <DialogTitle>{kind} for {customer.name}</DialogTitle>
          <DialogDescription>Send it by text, email or share. To save a PDF, choose Print, then Save as PDF.</DialogDescription>
        </DialogHeader>

        <div className="print-area space-y-5 border border-border bg-white p-5 text-[#111418]">
          <div className="flex items-start justify-between gap-4 border-b border-[#111418] pb-3">
            <div>
              <p className="font-narrow text-xl font-bold leading-tight sm:text-2xl">{business}</p>
              {user?.phone && <p className="text-sm">{user.phone}</p>}
              {user?.address && <p className="text-sm text-[#4A5560]">{user.address}</p>}
            </div>
            <div className="shrink-0 text-right text-sm">
              <p className="whitespace-nowrap font-narrow font-bold">{kind} {number}</p>
              {dateText && <p className="whitespace-nowrap">{dateText}</p>}
            </div>
          </div>

          <div className="text-sm">
            <p className="text-[#4A5560]">Billed to</p>
            <p className="font-medium">{customer.name}</p>
            {customer.phone && <p>{customer.phone}</p>}
            {customer.address && <p className="text-[#4A5560]">{customer.address}</p>}
          </div>

          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#C9D1CE] text-left text-[#4A5560]">
                <th className="py-1.5 font-normal">Service</th>
                <th className="py-1.5 text-right font-normal">Amount</th>
              </tr>
            </thead>
            <tbody>
              <tr className="align-top">
                <td className="py-2">
                  <p className="font-medium">{jobData.serviceLabel}</p>
                  {jobData.vehicle && <p>{jobData.vehicle}</p>}
                  {parts.length > 0 && (
                    <ul className="mt-1 text-[#4A5560]">
                      {parts.map((p) => (
                        <li key={p.name}>{p.quantity} × {p.name}</li>
                      ))}
                    </ul>
                  )}
                  {jobData.notes && <p className="mt-1 text-[#4A5560]">{jobData.notes}</p>}
                </td>
                <td className="py-2 text-right tabular-nums">{formatCurrency(jobData.price)}</td>
              </tr>
            </tbody>
          </table>

          <div className="flex items-baseline justify-between border-t border-[#111418] pt-3">
            <span className="font-narrow text-lg font-bold">Total</span>
            <span className="font-narrow text-2xl font-bold tabular-nums">{formatCurrency(jobData.price)}</span>
          </div>

          <div className="space-y-1 text-sm">
            {paymentLines.map((line, i) => (
              <p key={i} className="text-[#4A5560]">{line}</p>
            ))}
            <p className="flex justify-between font-semibold">
              <span>Balance due</span>
              <span className="tabular-nums">{formatCurrency(balance)}</span>
            </p>
          </div>

          <p className="text-center text-xs text-[#4A5560]">
            Thank you for your business.{user?.phone ? ` Questions? Call ${user.phone}.` : ''}
          </p>
        </div>

        <div className="no-print grid grid-cols-2 gap-2 sm:flex">
          {phone && (
            <Button asChild className="sm:flex-1">
              <a href={`sms:${phone}${/iPhone|iPad|iPod/.test(navigator.userAgent) ? '&' : '?'}body=${encodeURIComponent(receiptText())}`}>
                <MessageSquare className="mr-2 h-4 w-4" aria-hidden /> Text
              </a>
            </Button>
          )}
          {customer.email && (
            <Button asChild variant="outline" className="sm:flex-1">
              <a href={`mailto:${customer.email}?subject=${encodeURIComponent(`${kind} ${number} from ${business}`)}&body=${encodeURIComponent(receiptText())}`}>
                <Mail className="mr-2 h-4 w-4" aria-hidden /> Email
              </a>
            </Button>
          )}
          {canShare && (
            <Button onClick={handleShare} variant="outline" className="sm:flex-1">
              <Share2 className="mr-2 h-4 w-4" aria-hidden /> Share
            </Button>
          )}
          <Button onClick={handleCopy} variant="outline" className="sm:flex-1">
            <Copy className="mr-2 h-4 w-4" aria-hidden /> Copy
          </Button>
          <Button onClick={() => window.print()} variant="outline" className="sm:flex-1">
            <Printer className="mr-2 h-4 w-4" aria-hidden /> Print
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
