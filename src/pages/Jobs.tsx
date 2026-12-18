import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { ReceiptDialog } from '@/components/ReceiptDialog';
import { Plus, Search, ArrowUpDown, CalendarIcon, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Calendar as CalendarComponent } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/integrations/api/client';
import { toast } from '@/hooks/use-toast';
import { format, startOfWeek, endOfWeek, isWithinInterval, isValid, startOfDay, endOfDay } from 'date-fns';
import { toJobDay } from '@/lib/format';
import { InventorySelector } from '@/components/InventorySelector';
import { useAuth } from '@/hooks/useAuth';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useJobsSocket } from '@/hooks/useSocket';
import { PageShell } from '@/components/mobile/PageShell';
import { useConfirm } from '@/components/ConfirmDialog';
import { clearDraft, loadDraft, saveDraft } from '@/lib/drafts';
import { JobCard } from '@/components/jobs/JobCard';
import { PaymentDialog } from '@/components/jobs/PaymentDialog';
import { RescheduleDialog } from '@/components/jobs/RescheduleDialog';
import { formatCurrency } from '@/lib/format';
import { useCompleteJob } from '@/components/jobs/useCompleteJob';
import {
  appointmentAt,
  balanceDue,
  formatJobType,
  jobRef,
  methodLabel,
  outstanding,
  paidAmount,
  paymentStatusLabel,
  isDone,
  isOpen,
  jobDay,
  jobTypes,
  mapApiJob,
  partName,
  statusOptions,
  vehicleLine,
  type Job,
  type JobPart,
} from '@/lib/jobs';

interface Customer {
  id: string;
  name: string;
  phone?: string;
}

const vehicleMakes = [
  'Acura', 'Audi', 'BMW', 'Buick', 'Cadillac', 'Chevrolet', 'Chrysler', 'Dodge', 'Ford', 'GMC', 'Honda', 'Hyundai',
  'Infiniti', 'Jeep', 'Kia', 'Lexus', 'Lincoln', 'Mazda', 'Mercedes', 'Mitsubishi', 'Nissan', 'Ram', 'Subaru',
  'Tesla', 'Toyota', 'Volkswagen', 'Volvo',
];

const emptyForm = () => ({
  customer_id: '',
  job_type: '',
  vehicle_make: '',
  vehicle_model: '',
  vehicle_year: '',
  price: '',
  miles: '',
  job_date: format(new Date(), 'yyyy-MM-dd'),
  appointment_time: '',
  status: 'scheduled',
  notes: '',
});

type JobForm = ReturnType<typeof emptyForm>;


/** Splits "Toyota Camry" into make and model when the first word is a known make. */
function splitVehicle(details: string) {
  const text = (details || '').trim();
  const [first, ...rest] = text.split(/\s+/);
  const make = vehicleMakes.find((m) => m.toLowerCase() === (first || '').toLowerCase());
  return make ? { make, model: rest.join(' ') } : { make: '', model: text };
}

type StatusView = 'all' | 'open' | 'scheduled' | 'in_progress' | 'completed' | 'cancelled';
type PayView = 'all' | 'unpaid' | 'partial' | 'paid';
type SortBy = 'today-first' | 'date-new' | 'date-old' | 'created' | 'price-high' | 'price-low' | 'status';
const statusOrder: Record<string, number> = { in_progress: 0, scheduled: 1, completed: 2, cancelled: 3 };

export default function Jobs() {
  const { user } = useAuth();
  const saveRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [searchParams, setSearchParams] = useSearchParams();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerSelectSearch, setCustomerSelectSearch] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<SortBy>('today-first');
  const [paymentJob, setPaymentJob] = useState<Job | null>(null);
  const [rescheduleJob, setRescheduleJob] = useState<Job | null>(null);
  const navigate = useNavigate();
  // W2: where a new job was started from, so saving returns there; and the card to highlight.
  const returnTo = useRef<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [newCustomerOpen, setNewCustomerOpen] = useState(false);
  const [newCustomer, setNewCustomer] = useState({ name: '', phone: '' });
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [pendingCustomerId, setPendingCustomerId] = useState<string | null>(null);
  useEffect(() => {
    if (!pendingCustomerId || !customers.some((c) => c.id === pendingCustomerId)) return;
    setFormData((prev) => ({ ...prev, customer_id: pendingCustomerId }));
    setPendingCustomerId(null);
  }, [pendingCustomerId, customers]);
  const [receiptJob, setReceiptJob] = useState<Job | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<Job | null>(null);
  const [selectedInventory, setSelectedInventory] = useState<JobPart[]>([]);
  const [formData, setFormData] = useState<JobForm>(emptyForm);
  const snapshot = useRef('');
  const { confirm, dialog: confirmDialog } = useConfirm();

  const loadJobs = useCallback(async () => {
    try {
      const data = await api.getJobs();
      setJobs((data || []).map(mapApiJob));
      setLoadError(null);
    } catch (error) {
      console.error('Error loading jobs:', error);
      setLoadError(error instanceof Error ? error.message : 'Unable to load jobs.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadCustomers = async () => {
    try {
      const data = await api.getCustomers();
      const mapped: Customer[] = (data || []).map((c: any) => ({ id: c.id, name: c.name, phone: c.phone || undefined }));
      mapped.sort((a, b) => (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' }));
      setCustomers(mapped);
    } catch (error) {
      console.error('Error loading customers:', error);
    }
  };

  // Undo has to stay reachable, so the receipt waits on the job card rather than opening over the toast.
  const { complete, completeDialog } = useCompleteJob(() => void loadJobs());

  const formState = () => JSON.stringify({ formData, parts: selectedInventory.map((p) => [p.inventory_id, p.quantity_used]) });
  const isDirty = dialogOpen && snapshot.current !== '' && formState() !== snapshot.current;

  // Keep a new job's draft through an accidental close or a phone call.
  useEffect(() => {
    if (!dialogOpen || editingJob || !isDirty) return;
    saveDraft(user?.id, { formData, selectedInventory });
  }, [dialogOpen, editingJob, isDirty, formData, selectedInventory]);

  const openNewJob = (preset?: Partial<JobForm>) => {
    setEditingJob(null);
    let next = { ...emptyForm(), ...preset };
    let parts: JobPart[] = [];
    const saved = loadDraft<{ formData: Partial<JobForm>; selectedInventory?: JobPart[] }>(user?.id);
    if (saved) {
      next = { ...next, ...saved.formData, ...preset };
      parts = saved.selectedInventory || [];
      toast({ title: 'Draft restored', description: 'Your unsaved job is back where you left it.' });
    }
    setFormData(next);
    setSelectedInventory(parts);
    setNewCustomerOpen(false);
    snapshot.current = JSON.stringify({ formData: emptyForm(), parts: [] });
    setDialogOpen(true);
  };

  const closeDialog = async () => {
    if (saving) return;
    if (isDirty) {
      const discard = await confirm({
        title: editingJob ? 'Discard your changes to this job?' : 'Discard this new job?',
        description: editingJob ? 'The job keeps its last saved details.' : 'What you typed will be lost.',
        confirmLabel: 'Discard',
        cancelLabel: 'Keep editing',
        destructive: true,
      });
      if (!discard) return;
    }
    if (!editingJob) clearDraft(user?.id);
    setDialogOpen(false);
    setEditingJob(null);
    snapshot.current = '';
    if (returnTo.current) {
      const back = returnTo.current;
      returnTo.current = null;
      navigate(back);
    }
  };

  // The highlight on a just-added job fades after a moment.
  useEffect(() => {
    if (!highlightId) return;
    const t = window.setTimeout(() => setHighlightId(null), 2500);
    return () => window.clearTimeout(t);
  }, [highlightId]);

  // W5: add a customer without leaving the job form; the job keeps everything typed so far.
  const createCustomerInline = async () => {
    const name = newCustomer.name.trim();
    if (!name) {
      toast({ title: 'Enter a name', description: "The customer needs at least a name.", variant: 'destructive' });
      return;
    }
    setCreatingCustomer(true);
    try {
      const created = await api.createCustomer({ name, phone: newCustomer.phone.trim() || undefined });
      setCustomers((prev) => [...prev, { id: created.id, name: created.name }].sort((x, y) => x.name.localeCompare(y.name, undefined, { sensitivity: 'base' })));
      // Select it once its option exists; setting both in one render lets the dropdown reset it.
      setPendingCustomerId(created.id);
      setNewCustomer({ name: '', phone: '' });
      setNewCustomerOpen(false);
      toast({ title: 'Customer added', description: name });
    } catch (error) {
      toast({ title: "Couldn't add the customer", description: error instanceof Error ? error.message : 'Try again.', variant: 'destructive' });
    } finally {
      setCreatingCustomer(false);
    }
  };

  useEffect(() => {
    void loadJobs();
    void loadCustomers();
    const handleOpenAdd = () => openNewJob();
    const handleAppRefresh = () => { void loadJobs(); void loadCustomers(); };
    window.addEventListener('openAddJob', handleOpenAdd);
    window.addEventListener('app:refresh', handleAppRefresh);
    return () => {
      window.removeEventListener('openAddJob', handleOpenAdd);
      window.removeEventListener('app:refresh', handleAppRefresh);
    };
  }, []);

  useJobsSocket(() => { void loadJobs(); });

  // ?new=1&customerId=… opens a new job; ?q=… fills the search; ?job=<id> opens that job.
  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    let changed = false;
    const newParam = searchParams.get('new');
    if (newParam === 'true' || newParam === '1') {
      const customerId = searchParams.get('customerId') || searchParams.get('customer');
      returnTo.current = searchParams.get('from') === 'today' ? '/' : null;
      openNewJob(customerId ? { customer_id: customerId } : undefined);
      ['new', 'customerId', 'customer', 'from'].forEach((k) => next.delete(k));
      changed = true;
    }
    const q = searchParams.get('q');
    if (q !== null) {
      setSearchTerm(q);
      next.delete('q');
      changed = true;
    }
    const jobId = searchParams.get('job');
    if (jobId && !loading) {
      const target = jobs.find((j) => j.id === jobId);
      if (target) handleEdit(target);
      else toast({ title: 'Job not found', description: 'It may have been deleted.', variant: 'destructive' });
      next.delete('job');
      changed = true;
    }
    if (changed) setSearchParams(next, { replace: true });
  }, [searchParams, loading, jobs]);

  const vehicleDetails = `${formData.vehicle_make} ${formData.vehicle_model}`.trim();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saveRef.current || !user) return;
    if (!formData.job_type) {
      toast({ title: 'Choose a job type', description: 'Pick what kind of work this was.', variant: 'destructive' });
      return;
    }
    saveRef.current = true;
    setSaving(true);
    try {
      const payload = {
        customerId: formData.customer_id || null,
        jobType: formData.job_type,
        vehicleDetails: vehicleDetails || null,
        vehicleYear: formData.vehicle_year || null,
        price: formData.price ? parseFloat(formData.price) : 0,
        miles: formData.miles ? parseFloat(formData.miles) : 0,
        status: formData.status,
        jobDate: formData.job_date,
        appointmentTime: formData.appointment_time || null,
        notes: formData.notes || '',
        inventory: selectedInventory.map((item) => ({ inventoryItemId: item.inventory_id, quantityUsed: item.quantity_used })),
      };
      if (editingJob) {
        await api.updateJob(editingJob.id, { ...payload, expectedVersion: editingJob.version });
        toast({ title: 'Job saved', description: vehicleDetails || formatJobType(formData.job_type) });
      } else {
        const created = await api.createJob(payload);
        clearDraft(user?.id);
        toast({ title: 'Job added', description: vehicleDetails || formatJobType(formData.job_type) });
        if (created?.id) setHighlightId(created.id);
      }
      snapshot.current = '';
      setDialogOpen(false);
      setEditingJob(null);
      if (!editingJob && returnTo.current) {
        const back = returnTo.current;
        returnTo.current = null;
        navigate(back);
        return;
      }
      void loadJobs();
    } catch (error) {
      console.error('Error saving job:', error);
      toast({
        title: "Couldn't save the job",
        description: error instanceof Error ? error.message : 'Your entries are still here. Try again.',
        variant: 'destructive',
      });
    } finally {
      saveRef.current = false;
      setSaving(false);
    }
  };

  const handleEdit = (job: Job) => {
    const { make, model } = splitVehicle(job.vehicle_lock_details || '');
    const next: JobForm = {
      customer_id: job.customer_id || '',
      job_type: job.job_type,
      vehicle_make: make,
      vehicle_model: model,
      vehicle_year: job.vehicle_year || '',
      price: job.price ? String(job.price) : '',
      miles: job.miles ? String(job.miles) : '',
      job_date: format(toJobDay(job.job_date), 'yyyy-MM-dd'),
      appointment_time: job.appointment_time || '',
      status: job.status,
      notes: job.notes || '',
    };
    const parts = job.job_inventory ?? [];
    setEditingJob(job);
    setFormData(next);
    setSelectedInventory(parts);
    snapshot.current = JSON.stringify({ formData: next, parts: parts.map((p) => [p.inventory_id, p.quantity_used]) });
    setDialogOpen(true);
  };

  const handleDelete = async (job: Job) => {
    const what = vehicleLine(job) || formatJobType(job.job_type);
    const restores = job.stock_tracked && isDone(job.status) && (job.job_inventory?.length ?? 0) > 0;
    const ok = await confirm({
      title: `Delete the ${what} job${job.customers?.name ? ` for ${job.customers.name}` : ''}?`,
      description: restores
        ? `Its parts go back into stock: ${job.job_inventory!.map((p) => `${p.quantity_used} × ${partName(p)}`).join(', ')}. This can't be undone.`
        : "This can't be undone.",
      confirmLabel: 'Delete job',
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.deleteJob(job.id);
      toast({ title: 'Job deleted', description: restores ? 'Its parts are back in stock.' : what });
      void loadJobs();
    } catch (error) {
      toast({ title: "Couldn't delete the job", description: error instanceof Error ? error.message : 'Try again.', variant: 'destructive' });
    }
  };

  const setStatus = async (job: Job, status: string, done: string) => {
    try {
      await api.updateJob(job.id, { expectedVersion: job.version, status });
      toast({ title: done, description: vehicleLine(job) || formatJobType(job.job_type) });
      void loadJobs();
    } catch (error) {
      toast({ title: "Couldn't update the job", description: error instanceof Error ? error.message : 'Try again.', variant: 'destructive' });
    }
  };

  const markAllPaid = async () => {
    const ok = await confirm({
      title: `Mark ${stats.owedCount} completed ${stats.owedCount === 1 ? 'job' : 'jobs'} as paid?`,
      description: (
        <div className="space-y-2">
          <p>This records a full payment of <strong>{formatCurrency(stats.owed)}</strong> in total, one on each completed job that still owes money.</p>
          <p>Each payment is dated the day its job was completed, with the method “not recorded”. Scheduled and in-progress jobs aren't touched. You can remove any payment from its job afterwards.</p>
        </div>
      ),
      confirmLabel: `Mark ${stats.owedCount} as paid`,
      cancelLabel: 'Not now',
    });
    if (!ok) return;
    try {
      const result = await api.markAllPaid();
      toast({ title: 'Marked as paid', description: `${result.count} ${result.count === 1 ? 'job' : 'jobs'}, ${formatCurrency(result.totalCents / 100)}` });
      void loadJobs();
    } catch (error) {
      toast({ title: "Couldn't mark the jobs as paid", description: error instanceof Error ? error.message : 'Nothing was changed. Try again.', variant: 'destructive' });
    }
  };

  const cancelJob = async (job: Job) => {
    const restores = job.stock_tracked && isDone(job.status) && (job.job_inventory?.length ?? 0) > 0;
    const paid = paidAmount(job);
    const ok = await confirm({
      title: `Cancel ${jobRef(job)}?`,
      description: [
        restores ? 'Its parts go back into stock.' : 'Stock is not affected.',
        paid > 0 ? `The ${formatCurrency(paid)} already paid stays on record; refund it separately and remove the payment.` : '',
      ].join(' '),
      confirmLabel: 'Cancel job',
      cancelLabel: 'Keep job',
      destructive: true,
    });
    if (ok) await setStatus(job, 'cancelled', 'Job cancelled');
  };

  // Status view lives in the URL. Older links used ?status=pending|in_progress|completed.
  const statusParam = searchParams.get('status');
  const view: StatusView =
    statusParam === 'open' || statusParam === 'scheduled' || statusParam === 'in_progress' || statusParam === 'completed' || statusParam === 'cancelled'
      ? statusParam
      : statusParam === 'pending' ? 'scheduled' : 'all';
  const payParam = searchParams.get('pay');
  const payView: PayView = payParam === 'unpaid' || payParam === 'partial' || payParam === 'paid' ? payParam : 'all';
  const setParam = (key: 'status' | 'pay', v: string) => {
    const next = new URLSearchParams(searchParams);
    if (v === 'all') next.delete(key); else next.set(key, v);
    setSearchParams(next, { replace: true });
  };
  const showOnly = (values: Record<string, string>) => {
    setSearchTerm('');
    setSearchParams(new URLSearchParams(values), { replace: true });
  };
  const owedOnly = searchParams.get('owed') === '1';
  const whenFilter = searchParams.get('when');
  const fromFilter = searchParams.get('from');
  const toFilter = searchParams.get('to');
  const hasDateFilter = Boolean(whenFilter || fromFilter || toFilter || owedOnly);

  const stats = useMemo(() => {
    const now = new Date();
    const inMonth = (value?: string | null) => {
      if (!value) return false;
      const d = new Date(value);
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    };
    const owed = jobs.filter((j) => outstanding(j) > 0);
    return {
      today: jobs.filter((j) => j.status !== 'cancelled' && jobDay(j).toDateString() === now.toDateString()).length,
      inProgress: jobs.filter((j) => j.status === 'in_progress').length,
      owedCount: owed.length,
      owed: owed.reduce((sum, j) => sum + Math.round(outstanding(j) * 100), 0) / 100,
      // Revenue is what was earned on jobs completed this month; collected is money received this month.
      revenue: jobs.filter((j) => isDone(j.status) && inMonth(j.completed_at)).reduce((sum, j) => sum + (Number(j.price) || 0), 0),
      collected: jobs.flatMap((j) => j.payments).filter((p) => inMonth(p.paid_at)).reduce((sum, p) => sum + Math.round(p.amount * 100), 0) / 100,
    };
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    const terms = searchTerm.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const digits = searchTerm.replace(/\D/g, '');
    const phoneById = new Map(customers.map((c) => [c.id, (c.phone || '').replace(/\D/g, '')]));
    const now = new Date();
    const rangeStart = fromFilter ? startOfDay(toJobDay(fromFilter)) : null;
    const rangeEnd = toFilter || fromFilter ? endOfDay(toJobDay(toFilter || fromFilter || '')) : null;
    const when = (j: Job) => appointmentAt(j).getTime() || 0;
    return jobs
      .filter((job) => {
        if (view === 'open' && !isOpen(job.status)) return false;
        if (view !== 'all' && view !== 'open' && job.status !== view) return false;
        if (payView !== 'all' && (job.status === 'cancelled' || job.payment_status !== payView || !(job.price > 0))) return false;
        if (owedOnly && outstanding(job) <= 0) return false;
        if (terms.length) {
          const phone = phoneById.get(job.customer_id) || (job.customers?.phone || '').replace(/\D/g, '');
          const text = [
            jobRef(job), job.customers?.name, job.customers?.phone, formatJobType(job.job_type), vehicleLine(job), job.notes,
            ...(job.job_inventory ?? []).flatMap((p) => [partName(p), p.inventory?.fcc_id, p.inventory?.sku, p.inventory?.key_type]),
          ].join(' ').toLowerCase();
          const phoneHit = digits.length >= 4 && phone.includes(digits);
          if (!phoneHit && !terms.every((t) => text.includes(t))) return false;
        }
        const d = jobDay(job);
        if (!isValid(d)) return true;
        if (rangeStart && rangeEnd) return d >= rangeStart && d <= rangeEnd;
        if (whenFilter === 'today') return d.toDateString() === now.toDateString();
        if (whenFilter === 'week') return isWithinInterval(d, { start: startOfWeek(now), end: endOfWeek(now) });
        if (whenFilter === 'month') return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
        return true;
      })
      .sort((a, b) => {
        const byWhen = when(b) - when(a) || new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        switch (sortBy) {
          case 'today-first': {
            // Open jobs due today or overdue, then upcoming (soonest first), then finished (newest first).
            const end = endOfDay(now).getTime();
            const rank = (j: Job) => (isOpen(j.status) ? (jobDay(j).getTime() <= end ? 0 : 1) : 2);
            const ra = rank(a);
            const rb = rank(b);
            if (ra !== rb) return ra - rb;
            return ra === 2 ? byWhen : -byWhen;
          }
          case 'date-new': return byWhen;
          case 'date-old': return -byWhen;
          case 'created': return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
          case 'price-high': return (Number(b.price) || 0) - (Number(a.price) || 0);
          case 'price-low': return (Number(a.price) || 0) - (Number(b.price) || 0);
          case 'status': return (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9) || byWhen;
          default: return byWhen;
        }
      });
  }, [jobs, customers, view, payView, owedOnly, searchTerm, whenFilter, fromFilter, toFilter, sortBy]);

  const selectedDate = toJobDay(formData.job_date);

  return (
    <PageShell
      title="Jobs"
      subtitle={loading ? 'Loading…' : `${jobs.filter((j) => isOpen(j.status)).length} open`}
      actions={
        <>
          {!loading && stats.owedCount > 0 && (
            <Button variant="outline" onClick={() => void markAllPaid()} className="gap-2">
              <Wallet className="h-4 w-4" aria-hidden /> Mark {stats.owedCount} as paid
            </Button>
          )}
        <Button onClick={() => openNewJob()} className="hidden gap-2 md:inline-flex">
          <Plus className="h-4 w-4" aria-hidden /> Add job
        </Button>
        </>
      }
      tabs={
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {([
              ["Today's jobs", loading ? '—' : String(stats.today), 'Booked for today', () => showOnly({ when: 'today' })],
              ['In progress', loading ? '—' : String(stats.inProgress), 'Started, not finished', () => showOnly({ status: 'in_progress' })],
              ['Outstanding', loading ? '—' : formatCurrency(stats.owed), `${stats.owedCount} completed ${stats.owedCount === 1 ? 'job' : 'jobs'} owing`, () => showOnly({ owed: '1' })],
              ['Revenue this month', loading ? '—' : formatCurrency(stats.revenue), `${formatCurrency(stats.collected)} collected`, () => showOnly({ status: 'completed' })],
            ] as const).map(([title, value, detail, onClick]) => (
              <button
                key={title}
                type="button"
                onClick={onClick}
                className="plate px-3 py-2 text-left transition-colors duration-fast ease-out hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="block text-[13px] text-muted-foreground">{title}</span>
                <span className="block text-xl font-bold tabular-nums">{value}</span>
                <span className="block truncate text-[13px] text-muted-foreground">{detail}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                type="search"
                aria-label="Search jobs"
                placeholder="Name, phone, vehicle, job #, FCC ID or part"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="h-11 bg-card pl-10"
              />
            </div>
            <Select value={sortBy} onValueChange={(v: SortBy) => setSortBy(v)}>
              <SelectTrigger className="h-11 w-auto min-w-[170px] gap-2" aria-label="Sort jobs">
                <ArrowUpDown className="mr-1 h-4 w-4" aria-hidden />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="today-first">Today first</SelectItem>
                <SelectItem value="date-new">Appointment: newest</SelectItem>
                <SelectItem value="date-old">Appointment: oldest</SelectItem>
                <SelectItem value="created">Recently created</SelectItem>
                <SelectItem value="price-high">Price: high to low</SelectItem>
                <SelectItem value="price-low">Price: low to high</SelectItem>
                <SelectItem value="status">Job status</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-wrap gap-2">
            <Select value={view} onValueChange={(v) => setParam('status', v)}>
              <SelectTrigger className="h-11 w-auto min-w-[150px] flex-1 gap-2 sm:flex-none" aria-label="Filter by job status"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="open">Open (not finished)</SelectItem>
                {statusOptions.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={payView} onValueChange={(v) => setParam('pay', v)}>
              <SelectTrigger className="h-11 w-auto min-w-[150px] flex-1 gap-2 sm:flex-none" aria-label="Filter by payment status"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All payments</SelectItem>
                {(['unpaid', 'partial', 'paid'] as const).map((v) => <SelectItem key={v} value={v}>{paymentStatusLabel[v]}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {hasDateFilter && (
            <div className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">
                Showing {owedOnly ? 'completed jobs with a balance' : whenFilter === 'today' ? "today's jobs" : whenFilter === 'week' ? "this week's jobs" : whenFilter === 'month' ? "this month's jobs" : 'a date range of jobs'}.
              </span>
              <Button variant="ghost" size="sm" onClick={() => { const n = new URLSearchParams(searchParams); ['when', 'from', 'to', 'owed'].forEach((k) => n.delete(k)); setSearchParams(n, { replace: true }); }}>
                Show all
              </Button>
            </div>
          )}
        </div>
      }
    >
      <div className="grid gap-3 lg:grid-cols-2" aria-live="polite">
        {loadError && (
          <div role="alert" className="plate flex flex-col gap-3 border-destructive/50 p-4 sm:flex-row sm:items-center sm:justify-between lg:col-span-2">
            <p className="text-sm">Couldn't load your jobs{jobs.length ? ', so this list may be out of date' : ''}. {loadError}</p>
            <Button variant="outline" onClick={() => { setLoading(true); void loadJobs(); }}>Retry</Button>
          </div>
        )}
        {loading ? (
          [0, 1, 2].map((i) => <Skeleton key={i} className="h-40 rounded-sm" />)
        ) : loadError && jobs.length === 0 ? null : filteredJobs.length === 0 ? (
          <div className="plate p-6 text-center lg:col-span-2">
            {jobs.length === 0 ? (
              <>
                <p className="font-narrow text-lg font-bold">No jobs yet</p>
                <p className="mt-1 text-sm text-muted-foreground">Add the job you're on now: the vehicle, the key it took and the price.</p>
                <Button onClick={() => openNewJob()} className="mt-4 gap-2"><Plus className="h-4 w-4" aria-hidden /> Add job</Button>
              </>
            ) : (
              <>
                <p className="text-muted-foreground">No jobs match {searchTerm ? `“${searchTerm}”` : 'this view'}.</p>
                <Button variant="outline" className="mt-4" onClick={() => { setSearchTerm(''); setSearchParams(new URLSearchParams(), { replace: true }); }}>
                  Show all jobs
                </Button>
              </>
            )}
          </div>
        ) : (
          filteredJobs.map((job) => (
            <JobCard
              key={job.id}
              job={job}
              highlight={job.id === highlightId}
              onStart={(j) => void setStatus(j, 'in_progress', 'Job started')}
              onComplete={complete}
              onPayment={setPaymentJob}
              onReceipt={setReceiptJob}
              onEdit={handleEdit}
              onReschedule={setRescheduleJob}
              onCancel={(j) => void cancelJob(j)}
              onDelete={(j) => void handleDelete(j)}
            />
          ))
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={(open) => { if (!open) void closeDialog(); }}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingJob ? 'Edit job' : 'New job'}</DialogTitle>
            <DialogDescription>
              {editingJob && !editingJob.stock_tracked
                ? 'Older job: its parts were counted by hand, so editing them won’t change stock.'
                : 'Parts come out of stock when the job is completed. Reopening or cancelling puts them back.'}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-5">
            <fieldset className="space-y-3">
              <legend className="font-narrow text-lg font-bold">Vehicle</legend>
              <div className="grid grid-cols-[1fr_1fr_6rem] gap-2">
                <div className="space-y-1">
                  <Label htmlFor="job-make">Make</Label>
                  <Input id="job-make" list="job-makes" autoComplete="off" value={formData.vehicle_make} onChange={(e) => setFormData({ ...formData, vehicle_make: e.target.value })} placeholder="Toyota" />
                  <datalist id="job-makes">{vehicleMakes.map((m) => <option key={m} value={m} />)}</datalist>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="job-model">Model</Label>
                  <Input id="job-model" autoComplete="off" value={formData.vehicle_model} onChange={(e) => setFormData({ ...formData, vehicle_model: e.target.value })} placeholder="Camry" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="job-year">Year</Label>
                  <Input
                    id="job-year"
                    inputMode="numeric"
                    pattern="[0-9]{4}"
                    maxLength={4}
                    value={formData.vehicle_year}
                    onChange={(e) => setFormData({ ...formData, vehicle_year: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                    placeholder="2019"
                  />
                </div>
              </div>
            </fieldset>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="job-type">Job type</Label>
                <Select value={formData.job_type} onValueChange={(value) => setFormData({ ...formData, job_type: value })}>
                  <SelectTrigger id="job-type"><SelectValue placeholder="What was the work?" /></SelectTrigger>
                  <SelectContent>
                    {jobTypes.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <div className="flex items-baseline justify-between">
                  <Label htmlFor="job-customer">Customer</Label>
                  {!newCustomerOpen && (
                    <button type="button" className="text-sm font-medium text-primary hover:underline" onClick={() => setNewCustomerOpen(true)}>
                      + New customer
                    </button>
                  )}
                </div>
                <Select
                  value={formData.customer_id}
                  onValueChange={(value) => setFormData({ ...formData, customer_id: value })}
                  onOpenChange={(open) => { if (!open) setCustomerSelectSearch(''); }}
                >
                  <SelectTrigger id="job-customer"><SelectValue placeholder="Choose a customer" /></SelectTrigger>
                  <SelectContent>
                    <div className="p-2">
                      <Input
                        aria-label="Search customers"
                        placeholder="Search customers"
                        value={customerSelectSearch}
                        onChange={(e) => setCustomerSelectSearch(e.target.value)}
                        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.preventDefault(); }}
                      />
                    </div>
                    {customers
                      .filter((c) => (c.name || '').toLowerCase().includes(customerSelectSearch.toLowerCase()))
                      .map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
                {newCustomerOpen && (
                  <div className="plate mt-2 space-y-2 p-3">
                    <div className="space-y-1">
                      <Label htmlFor="nc-name">New customer's name</Label>
                      <Input id="nc-name" autoComplete="off" value={newCustomer.name} onChange={(e) => setNewCustomer((p) => ({ ...p, name: e.target.value }))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void createCustomerInline(); } }} />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="nc-phone">Phone</Label>
                      <Input id="nc-phone" type="tel" inputMode="tel" autoComplete="off" value={newCustomer.phone} onChange={(e) => setNewCustomer((p) => ({ ...p, phone: e.target.value }))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void createCustomerInline(); } }} />
                    </div>
                    <div className="flex gap-2">
                      <Button type="button" onClick={() => void createCustomerInline()} disabled={creatingCustomer}>
                        {creatingCustomer ? 'Adding…' : 'Add customer'}
                      </Button>
                      <Button type="button" variant="outline" onClick={() => { setNewCustomerOpen(false); setNewCustomer({ name: '', phone: '' }); }} disabled={creatingCustomer}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <InventorySelector
              jobId={editingJob?.id}
              selectedItems={selectedInventory}
              onItemsChange={setSelectedInventory}
              vehicle={{ make: formData.vehicle_make, model: formData.vehicle_model, year: formData.vehicle_year }}
            />

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <Label htmlFor="job-price">Price</Label>
                <Input id="job-price" type="number" inputMode="decimal" step="0.01" min="0" value={formData.price} onChange={(e) => setFormData({ ...formData, price: e.target.value })} placeholder="0.00" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="job-miles">Miles driven</Label>
                <Input id="job-miles" type="number" inputMode="decimal" step="0.1" min="0" value={formData.miles} onChange={(e) => setFormData({ ...formData, miles: e.target.value })} placeholder="0" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="job-status">Status</Label>
                <Select value={formData.status} onValueChange={(value) => setFormData({ ...formData, status: value })}>
                  <SelectTrigger id="job-status"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {statusOptions.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="job-date">Appointment date</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button id="job-date" variant="outline" className="w-full justify-start gap-2 px-3 font-normal">
                      <CalendarIcon className="h-4 w-4" aria-hidden />
                      {isValid(selectedDate) ? format(selectedDate, 'MMM d') : 'Pick a date'}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="end">
                    <CalendarComponent
                      mode="single"
                      selected={isValid(selectedDate) ? selectedDate : undefined}
                      onSelect={(date) => { if (date) setFormData({ ...formData, job_date: format(date, 'yyyy-MM-dd') }); }}
                      initialFocus
                      className="pointer-events-auto p-3"
                    />
                  </PopoverContent>
                </Popover>
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="job-time">Appointment time (optional)</Label>
              <Input id="job-time" type="time" className="w-40" value={formData.appointment_time} onChange={(e) => setFormData({ ...formData, appointment_time: e.target.value })} />
            </div>

            <div className="space-y-1">
              <Label htmlFor="job-notes">Notes</Label>
              <Textarea id="job-notes" value={formData.notes} onChange={(e) => setFormData({ ...formData, notes: e.target.value })} rows={2} placeholder="Anything to remember about this job" />
            </div>

            <div className="sticky bottom-0 -mx-6 flex gap-2 border-t border-border bg-background px-6 py-3">
              {editingJob && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={saving}
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={async () => {
                    const job = editingJob;
                    snapshot.current = '';
                    setDialogOpen(false);
                    setEditingJob(null);
                    await handleDelete(job);
                  }}
                >
                  Delete
                </Button>
              )}
              <Button type="button" variant="outline" disabled={saving} onClick={() => void closeDialog()} className="ml-auto">
                Cancel
              </Button>
              <Button type="submit" disabled={saving} className="min-w-[8rem] flex-1 sm:flex-none">
                {saving ? 'Saving…' : editingJob ? 'Save job' : 'Add job'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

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
      <PaymentDialog job={paymentJob} onClose={() => setPaymentJob(null)} onChanged={() => void loadJobs()} />
      <RescheduleDialog job={rescheduleJob} onClose={() => setRescheduleJob(null)} onSaved={() => void loadJobs()} />
      {confirmDialog}
      {completeDialog}
    </PageShell>
  );
}
