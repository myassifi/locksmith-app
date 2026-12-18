import { toJobDay } from '@/lib/format';

export interface JobPart {
  inventory_id: string;
  quantity_used: number;
  unit_cost?: number;
  total_cost?: number;
  inventory?: {
    id: string;
    key_type: string;
    sku: string;
    quantity: number;
    cost?: number;
    category?: string;
    brand?: string;
    item_name?: string;
    fcc_id?: string;
  };
}

export interface Job {
  id: string;
  version: number;
  stock_tracked: boolean;
  customer_id: string;
  job_type: string;
  vehicle_lock_details?: string;
  vehicle_year?: string;
  price: number;
  miles?: number;
  material_cost?: number;
  job_date: string;
  status: JobStatus | string;
  notes?: string;
  created_at: string;
  updated_at?: string;
  job_number?: number | null;
  /** Wall-clock "HH:mm" on the job date; no timezone, like the date itself. */
  appointment_time?: string | null;
  completed_at?: string | null;
  payment_status: PaymentStatus;
  /** Payments that count. */
  payments: Payment[];
  /** Removed payments, kept for the record; they never count. */
  voided_payments: Payment[];
  customers?: { name: string; phone?: string; address?: string; email?: string };
  job_inventory?: JobPart[];
}

export type JobStatus = 'scheduled' | 'in_progress' | 'completed' | 'cancelled';
export type PaymentStatus = 'unpaid' | 'partial' | 'paid';

export interface Payment {
  id: string;
  amount: number;
  method: string;
  note?: string | null;
  paid_at: string;
  reference?: string | null;
  voided_at?: string | null;
  void_reason?: string | null;
}

export const paymentMethods = [
  { value: 'cash', label: 'Cash' },
  { value: 'card', label: 'Card' },
  { value: 'zelle', label: 'Zelle' },
  { value: 'venmo', label: 'Venmo' },
  { value: 'cashapp', label: 'Cash App' },
  { value: 'check', label: 'Check' },
  { value: 'other', label: 'Other' },
];
export const methodLabel = (method: string) =>
  paymentMethods.find((m) => m.value === method)?.label ?? (method === 'unrecorded' ? 'Method not recorded' : method);

export const jobTypes = [
  { value: 'spare_key', label: 'Spare key' },
  { value: 'all_keys_lost', label: 'All keys lost' },
  { value: 'smart_key_programming', label: 'Smart key programming' },
  { value: 'car_unlock', label: 'Car unlock' },
  { value: 'house_rekey', label: 'House rekey' },
  { value: 'lock_repair', label: 'Lock repair' },
  { value: 'lock_installation', label: 'Lock installation' },
  { value: 'other', label: 'Other' },
];

export const statusOptions: { value: JobStatus; label: string }[] = [
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

/** Printed status marks: outline at rest, filled when done, struck through when cancelled. */
export const statusMark: Record<string, string> = {
  scheduled: 'border-input text-foreground',
  in_progress: 'border-primary text-primary',
  completed: 'border-success bg-success text-success-foreground',
  cancelled: 'border-input text-muted-foreground line-through',
};

export const isDone = (status: string) => status === 'completed';
export const isOpen = (status: string) => status === 'scheduled' || status === 'in_progress';

export const paymentStatusLabel: Record<PaymentStatus, string> = { unpaid: 'Unpaid', partial: 'Partially paid', paid: 'Paid' };
export const paymentMark: Record<PaymentStatus, string> = {
  unpaid: 'border-warning text-warning',
  partial: 'border-warning text-warning',
  paid: 'border-success bg-success text-success-foreground',
};

/** Money is summed in cents so partial payments never leave a stray fraction. */
export const paidAmount = (job: Pick<Job, 'payments'>) => job.payments.reduce((sum, p) => sum + Math.round(p.amount * 100), 0) / 100;
export const balanceDue = (job: Pick<Job, 'payments' | 'price' | 'status'>) =>
  job.status === 'cancelled' ? 0 : Math.max(0, Math.round((Number(job.price) || 0) * 100) - Math.round(paidAmount(job) * 100)) / 100;
/** What counts as outstanding: finished work that hasn't been paid for. */
export const outstanding = (job: Job) => (isDone(job.status) ? balanceDue(job) : 0);

export const formatTime = (time?: string | null) => {
  if (!time) return '';
  const [h, m] = time.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

/** The appointment as a local moment; without a time it lasts until the end of its day. */
export function appointmentAt(job: Pick<Job, 'job_date' | 'created_at' | 'appointment_time'>) {
  const day = toJobDay(job.job_date || job.created_at);
  const [h, m] = (job.appointment_time || '23:59').split(':').map(Number);
  day.setHours(h, m, 0, 0);
  return day;
}
export const isOverdue = (job: Job, now = new Date()) => isOpen(job.status) && appointmentAt(job) < now;

export const jobRef = (job: Pick<Job, 'job_number' | 'id'>) => (job.job_number ? `HW-${job.job_number}` : `HW-${job.id.slice(0, 8).toUpperCase()}`);

export const formatJobType = (type: string) => jobTypes.find((jt) => jt.value === type)?.label || type.replace(/_/g, ' ');
export const statusLabel = (status: string) => statusOptions.find((s) => s.value === status)?.label || status.replace(/_/g, ' ');

/** "2019 Toyota Camry": year first, as a locksmith says it. */
export const vehicleLine = (job: Pick<Job, 'vehicle_lock_details' | 'vehicle_year'>) =>
  [job.vehicle_year, job.vehicle_lock_details].filter(Boolean).join(' ').trim();

export const partName = (part: JobPart) => part.inventory?.item_name || part.inventory?.sku || 'Part';

export const jobDay = (job: Pick<Job, 'job_date' | 'created_at'>) => toJobDay(job.job_date || job.created_at);

const mapPayment = (p: any): Payment => ({
  id: p.id,
  amount: p.amountCents / 100,
  method: p.method,
  note: p.note,
  paid_at: p.paidAt,
  reference: p.reference,
  voided_at: p.voidedAt,
  void_reason: p.voidReason,
});

export function mapApiJob(job: any): Job {
  return {
    id: job.id,
    version: job.version,
    stock_tracked: job.stockTracked,
    customer_id: job.customerId,
    job_type: job.jobType,
    vehicle_lock_details: job.vehicleDetails || '',
    vehicle_year: job.vehicleYear || '',
    job_inventory: (job.inventory || []).map((link: any) => {
      const unit = job.stockTracked ? link.unitCost : link.inventoryItem?.cost ?? 0;
      return {
        inventory_id: link.inventoryItemId,
        quantity_used: link.quantityUsed,
        unit_cost: unit,
        total_cost: unit * link.quantityUsed,
        inventory: link.inventoryItem
          ? {
              ...link.inventoryItem,
              key_type: link.inventoryItem.keyType,
              sku: link.inventoryItem.sku || '',
              item_name: link.inventoryItem.itemName || link.inventoryItem.sku || '',
              fcc_id: link.inventoryItem.fccId || '',
            }
          : undefined,
      };
    }),
    price: job.price ?? 0,
    miles: job.miles ?? 0,
    material_cost: job.materialCost ?? 0,
    job_date: job.jobDate,
    status: job.status,
    notes: job.notes || '',
    created_at: job.createdAt,
    updated_at: job.updatedAt || job.createdAt,
    job_number: job.jobNumber,
    appointment_time: job.appointmentTime,
    completed_at: job.completedAt,
    payment_status: job.paymentStatus || 'unpaid',
    payments: (job.payments || []).filter((p: any) => !p.voidedAt).map(mapPayment),
    voided_payments: (job.payments || []).filter((p: any) => p.voidedAt).map(mapPayment),
    customers: job.customer
      ? {
          name: job.customer.name,
          phone: job.customer.phone || undefined,
          address: job.customer.address || undefined,
          email: job.customer.email || undefined,
        }
      : undefined,
  };
}

export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;
export const smsHref = (phone: string, body?: string) => {
  const n = phone.replace(/[^\d+]/g, '');
  if (!body) return `sms:${n}`;
  const sep = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent) ? '&' : '?';
  return `sms:${n}${sep}body=${encodeURIComponent(body)}`;
};
export const mapsHref = (address: string) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;
