import { useState, useEffect, useMemo } from 'react';
import { Plus, Search, Edit, Trash2, Phone, MessageSquare, MapPin, History, ArrowUpDown, MoreHorizontal, Star, CalendarClock, CalendarX, Briefcase } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/hooks/useAuth';
import { toast } from '@/hooks/use-toast';
import { format, endOfDay, startOfDay, isValid } from 'date-fns';
import { formatCurrency, toJobDay } from '@/lib/format';
import { api } from '@/integrations/api/client';
import { useCustomersSocket } from '@/hooks/useSocket';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PageShell } from '@/components/mobile/PageShell';
import { useConfirm } from '@/components/ConfirmDialog';
import { formatJobType, isDone, mapApiJob, mapsHref, outstanding, smsHref, statusLabel, statusMark, telHref } from '@/lib/jobs';
import { cn } from '@/lib/utils';

interface Customer {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
  created_at: string;
  total_jobs: number;
  total_revenue: number;
  last_job_date?: string | null;
  next_follow_up_at?: string | null;
}

interface HistoryJob {
  id: string;
  job_type: string;
  job_date: string;
  status: string;
  price: number;
  vehicle: string;
  balance: number;
  parts: string;
  job_number?: number | null;
}

type View = 'all' | 'due' | 'repeat' | 'lapsed';

const emptyForm = { name: '', phone: '', email: '', address: '', notes: '' };

const sixMonthsAgo = () => {
  const d = new Date();
  d.setMonth(d.getMonth() - 6);
  return d;
};

const menuItem =
  'flex h-11 w-full items-center gap-3 rounded-sm px-3 text-left text-[15px] hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

export default function Customers() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get('q') ?? '');
  const [sortBy, setSortBy] = useState<'recent' | 'revenue' | 'jobs' | 'name'>('recent');
  const [view, setView] = useState<View>('all');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [formData, setFormData] = useState(emptyForm);
  const [historyFor, setHistoryFor] = useState<Customer | null>(null);
  const [history, setHistory] = useState<HistoryJob[] | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const { confirm, dialog: confirmDialog } = useConfirm();

  const loadCustomers = async () => {
    try {
      const data = await api.getCustomers();
      setCustomers(
        (data || []).map((c: any) => {
          const jobs = c.jobs || [];
          const paidOrDone = jobs.filter((j: any) => isDone(j.status));
          const last = [...jobs].sort((a: any, b: any) => toJobDay(b.jobDate || b.createdAt).getTime() - toJobDay(a.jobDate || a.createdAt).getTime())[0];
          return {
            id: c.id,
            name: c.name,
            phone: c.phone || undefined,
            email: c.email || undefined,
            address: c.address || undefined,
            notes: c.notes || undefined,
            next_follow_up_at: c.nextFollowUpAt ?? null,
            created_at: c.createdAt,
            total_jobs: jobs.length,
            total_revenue: paidOrDone.reduce((sum: number, j: any) => sum + (Number(j.price) || 0), 0),
            last_job_date: last ? last.jobDate || last.createdAt : null,
          } as Customer;
        })
      );
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Unable to load customers.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCustomers();
    const handleOpenAdd = () => openNew();
    const handleAppRefresh = () => void loadCustomers();
    window.addEventListener('openAddCustomer', handleOpenAdd);
    window.addEventListener('app:refresh', handleAppRefresh);
    return () => {
      window.removeEventListener('openAddCustomer', handleOpenAdd);
      window.removeEventListener('app:refresh', handleAppRefresh);
    };
  }, []);

  useCustomersSocket(() => void loadCustomers());

  // ?q= arrives from the Today screen's call-backs list.
  useEffect(() => {
    const q = searchParams.get('q');
    if (q === null) return;
    setSearchTerm(q);
    const next = new URLSearchParams(searchParams);
    next.delete('q');
    setSearchParams(next, { replace: true });
  }, [searchParams]);

  const isDue = (c: Customer) => !!c.next_follow_up_at && new Date(c.next_follow_up_at) <= endOfDay(new Date());

  const counts = useMemo(
    () => ({
      all: customers.length,
      due: customers.filter(isDue).length,
      repeat: customers.filter((c) => c.total_jobs >= 2).length,
      lapsed: customers.filter((c) => c.last_job_date && toJobDay(c.last_job_date) < sixMonthsAgo()).length,
    }),
    [customers]
  );

  const visible = useMemo(() => {
    const terms = searchTerm.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let result = customers.filter((c) => {
      if (view === 'due' && !isDue(c)) return false;
      if (view === 'repeat' && c.total_jobs < 2) return false;
      if (view === 'lapsed' && !(c.last_job_date && toJobDay(c.last_job_date) < sixMonthsAgo())) return false;
      if (!terms.length) return true;
      const text = [c.name, c.phone, c.email, c.address, c.notes].join(' ').toLowerCase();
      return terms.every((t) => text.includes(t));
    });
    result = [...result].sort((a, b) => {
      if (view === 'due') return new Date(a.next_follow_up_at!).getTime() - new Date(b.next_follow_up_at!).getTime();
      switch (sortBy) {
        case 'revenue': return b.total_revenue - a.total_revenue;
        case 'jobs': return b.total_jobs - a.total_jobs;
        case 'name': return a.name.localeCompare(b.name);
        default: {
          const la = a.last_job_date ? toJobDay(a.last_job_date).getTime() : new Date(a.created_at).getTime();
          const lb = b.last_job_date ? toJobDay(b.last_job_date).getTime() : new Date(b.created_at).getTime();
          return lb - la;
        }
      }
    });
    return result;
  }, [customers, view, searchTerm, sortBy]);

  function openNew() {
    setEditingCustomer(null);
    setFormData(emptyForm);
    setDialogOpen(true);
  }

  const handleEdit = (customer: Customer) => {
    setMenuFor(null);
    setEditingCustomer(customer);
    setFormData({
      name: customer.name,
      phone: customer.phone || '',
      email: customer.email || '',
      address: customer.address || '',
      notes: customer.notes || '',
    });
    setDialogOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || saving) return;
    setSaving(true);
    try {
      if (editingCustomer) {
        await api.updateCustomer(editingCustomer.id, formData);
        toast({ title: 'Customer saved', description: formData.name });
        setDialogOpen(false);
        void loadCustomers();
      } else {
        const created = await api.createCustomer(formData);
        setDialogOpen(false);
        toast({ title: 'Customer added', description: `Now add the job for ${formData.name}.` });
        navigate(`/jobs?new=true&customerId=${created.id}`);
      }
    } catch (error) {
      toast({
        title: "Couldn't save the customer",
        description: error instanceof Error ? error.message : 'Your entries are still here. Try again.',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (customer: Customer) => {
    setMenuFor(null);
    const ok = await confirm({
      title: `Delete ${customer.name}?`,
      description:
        customer.total_jobs > 0
          ? `Their ${customer.total_jobs} ${customer.total_jobs === 1 ? 'job stays' : 'jobs stay'} in your records without a customer name. This can't be undone.`
          : "This can't be undone.",
      confirmLabel: 'Delete customer',
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.deleteCustomer(customer.id);
      toast({ title: 'Customer deleted', description: customer.name });
      void loadCustomers();
    } catch (error) {
      toast({ title: "Couldn't delete the customer", description: error instanceof Error ? error.message : 'Try again.', variant: 'destructive' });
    }
  };

  const openHistory = async (customer: Customer) => {
    setMenuFor(null);
    setHistoryFor(customer);
    setHistory(null);
    try {
      const all = await api.getJobs();
      setHistory(
        (all || [])
          .filter((j: any) => j.customerId === customer.id)
          .map((j: any) => ({
            id: j.id,
            job_type: j.jobType,
            job_date: j.jobDate || j.createdAt,
            status: j.status,
            price: Number(j.price) || 0,
            vehicle: [j.vehicleYear, j.vehicleDetails].filter(Boolean).join(' '),
            balance: outstanding(mapApiJob(j)),
            parts: (j.inventory || []).map((l: any) => l.inventoryItem?.itemName).filter(Boolean).join(', '),
            job_number: j.jobNumber,
          }))
          .sort((a: HistoryJob, b: HistoryJob) => toJobDay(b.job_date).getTime() - toJobDay(a.job_date).getTime())
      );
    } catch {
      setHistory([]);
      toast({ title: "Couldn't load their jobs", description: 'Check your connection and try again.', variant: 'destructive' });
    }
  };

  const setFollowUp = async (customer: Customer, days: number | null) => {
    setMenuFor(null);
    const next = days === null ? null : new Date(Date.now() + days * 86_400_000);
    try {
      await api.updateCustomer(customer.id, { nextFollowUpAt: next ? next.toISOString() : null });
      toast({
        title: next ? 'Call-back scheduled' : 'Call-back cleared',
        description: next ? `${customer.name} on ${format(next, 'd MMM yyyy')}` : customer.name,
      });
      void loadCustomers();
    } catch (error) {
      toast({ title: "Couldn't update the call-back", description: error instanceof Error ? error.message : 'Try again.', variant: 'destructive' });
    }
  };

  const askForReview = (customer: Customer) => {
    setMenuFor(null);
    if (!customer.phone) return;
    const reviewUrl = (import.meta.env.VITE_GOOGLE_REVIEW_URL || '').trim();
    const business = user?.businessName || 'Heat Wave Locksmith';
    const message = reviewUrl
      ? `Hi ${customer.name}, thanks for choosing ${business}. If you were happy with the service, could you leave a quick review? ${reviewUrl}`
      : `Hi ${customer.name}, thanks for choosing ${business}. If you were happy with the service, could you leave us a quick review? Reply here and I'll send the link.`;
    window.location.href = smsHref(customer.phone, message);
  };

  const today = startOfDay(new Date());

  return (
    <PageShell
      title="Customers"
      subtitle={loading ? 'Loading…' : `${customers.length} customers · ${counts.due} to call back`}
      actions={
        <Button onClick={openNew} className="hidden gap-2 md:inline-flex">
          <Plus className="h-4 w-4" aria-hidden /> Add customer
        </Button>
      }
      tabs={
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                type="search"
                aria-label="Search customers"
                placeholder="Search name, phone or address"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="h-11 bg-card pl-10"
              />
            </div>
            <Select value={sortBy} onValueChange={(v: typeof sortBy) => setSortBy(v)}>
              <SelectTrigger className="h-11 w-auto min-w-[170px] gap-2" aria-label="Sort customers">
                <ArrowUpDown className="mr-1 h-4 w-4" aria-hidden />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="recent">Most recent job</SelectItem>
                <SelectItem value="name">Name A–Z</SelectItem>
                <SelectItem value="revenue">Most spent</SelectItem>
                <SelectItem value="jobs">Most jobs</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Tabs value={view} onValueChange={(v) => setView(v as View)}>
            <TabsList className="h-auto w-full justify-start gap-0 overflow-x-auto rounded-none border-b border-border bg-transparent p-0 no-scrollbar">
              {([
                ['all', 'All', counts.all],
                ['due', 'Call-backs due', counts.due],
                ['repeat', 'Repeat', counts.repeat],
                ['lapsed', 'Quiet 6+ months', counts.lapsed],
              ] as const).map(([value, label, count]) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  className="h-11 shrink-0 gap-2 rounded-none border-b-[3px] border-transparent px-4 font-narrow text-[15px] data-[state=active]:border-primary data-[state=active]:text-foreground data-[state=active]:bg-transparent data-[state=active]:shadow-none"
                >
                  {label} <span className={cn('tabular-nums', value === 'due' && count > 0 ? 'text-primary' : 'text-muted-foreground')}>{count}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
      }
    >
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" aria-live="polite">
        {loadError && (
          <div role="alert" className="plate flex flex-col gap-3 border-destructive/50 p-4 sm:flex-row sm:items-center sm:justify-between md:col-span-2 xl:col-span-3">
            <p className="text-sm">Couldn't load your customers{customers.length ? ', so this list may be out of date' : ''}. {loadError}</p>
            <Button variant="outline" onClick={() => { setLoading(true); void loadCustomers(); }}>Retry</Button>
          </div>
        )}
        {loading ? (
          [0, 1, 2].map((i) => <Skeleton key={i} className="h-36 rounded-sm" />)
        ) : loadError && customers.length === 0 ? null : visible.length === 0 ? (
          <div className="plate p-6 text-center md:col-span-2 xl:col-span-3">
            {customers.length === 0 ? (
              <>
                <p className="font-narrow text-lg font-bold">No customers yet</p>
                <p className="mt-1 text-sm text-muted-foreground">Add a customer and you'll go straight to their first job.</p>
                <Button onClick={openNew} className="mt-4 gap-2"><Plus className="h-4 w-4" aria-hidden /> Add customer</Button>
              </>
            ) : view === 'due' && !searchTerm ? (
              <p className="text-muted-foreground">Nobody to call back. Set a call-back from a customer's menu.</p>
            ) : (
              <>
                <p className="text-muted-foreground">No customers match {searchTerm ? `“${searchTerm}”` : 'this view'}.</p>
                <Button variant="outline" className="mt-4" onClick={() => { setSearchTerm(''); setView('all'); }}>Show all customers</Button>
              </>
            )}
          </div>
        ) : (
          visible.map((c) => {
            const followUp = c.next_follow_up_at ? new Date(c.next_follow_up_at) : null;
            const lastJob = c.last_job_date ? toJobDay(c.last_job_date) : null;
            return (
              <article key={c.id} className="plate flex flex-col" aria-label={c.name}>
                <div className="px-4 pt-3">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="min-w-0 break-words font-narrow text-xl font-bold leading-tight">{c.name}</h3>
                    {c.total_jobs >= 2 && (
                      <span className="shrink-0 border border-input px-2 py-0.5 font-narrow text-[13px] font-semibold">Repeat</span>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground tabular-nums">
                    {c.total_jobs} {c.total_jobs === 1 ? 'job' : 'jobs'}
                    {c.total_revenue > 0 && ` · ${formatCurrency(c.total_revenue)}`}
                    {lastJob && isValid(lastJob) && ` · last ${format(lastJob, 'd MMM yyyy')}`}
                  </p>
                  {(c.phone || c.address) && (
                    <p className="mt-1 text-sm">
                      {c.phone}
                      {c.phone && c.address ? ' · ' : ''}
                      {c.address && <span className="text-muted-foreground">{c.address}</span>}
                    </p>
                  )}
                  {followUp && (
                    <p className={cn('mt-2 inline-flex items-center gap-1.5 text-sm font-medium', followUp < today ? 'text-destructive' : isDue(c) ? 'text-primary' : 'text-muted-foreground')}>
                      <CalendarClock className="h-4 w-4" aria-hidden />
                      {followUp < today ? `Call back overdue since ${format(followUp, 'd MMM')}` : isDue(c) ? 'Call back today' : `Call back ${format(followUp, 'd MMM')}`}
                    </p>
                  )}
                </div>
                <div className="min-h-3 flex-1" aria-hidden />
                <div className="flex items-center gap-1 border-t border-border px-2 py-2">
                  <Button onClick={() => navigate(`/jobs?new=true&customerId=${c.id}`)} className="flex-1 gap-2 sm:flex-none" aria-label={`New job for ${c.name}`}>
                    <Briefcase className="h-4 w-4" aria-hidden /> New job
                  </Button>
                  <div className="ml-auto flex items-center">
                    {c.phone && (
                      <>
                        <Button asChild variant="ghost" size="icon"><a href={telHref(c.phone)} aria-label={`Call ${c.name}`}><Phone className="h-4 w-4" /></a></Button>
                        <Button asChild variant="ghost" size="icon"><a href={smsHref(c.phone)} aria-label={`Text ${c.name}`}><MessageSquare className="h-4 w-4" /></a></Button>
                      </>
                    )}
                    <Popover open={menuFor === c.id} onOpenChange={(open) => setMenuFor(open ? c.id : null)}>
                      <PopoverTrigger asChild>
                        <Button variant="ghost" size="icon" aria-label={`More for ${c.name}`}><MoreHorizontal className="h-4 w-4" /></Button>
                      </PopoverTrigger>
                      <PopoverContent align="end" className="w-64 p-1">
                        <button type="button" className={menuItem} onClick={() => handleEdit(c)}><Edit className="h-4 w-4" aria-hidden /> Edit details</button>
                        <button type="button" className={menuItem} onClick={() => void openHistory(c)}><History className="h-4 w-4" aria-hidden /> Job history</button>
                        {c.address && (
                          <a className={menuItem} href={mapsHref(c.address)} target="_blank" rel="noopener noreferrer" onClick={() => setMenuFor(null)}>
                            <MapPin className="h-4 w-4" aria-hidden /> Directions
                          </a>
                        )}
                        {c.phone && <button type="button" className={menuItem} onClick={() => askForReview(c)}><Star className="h-4 w-4" aria-hidden /> Ask for a review</button>}
                        <div className="my-1 border-t border-border" />
                        <p className="px-3 pb-1 pt-2 text-[13px] text-muted-foreground">Call back in</p>
                        <div className="grid grid-cols-3 gap-1 px-1 pb-1">
                          {[[30, '30 days'], [90, '3 months'], [180, '6 months']].map(([days, label]) => (
                            <Button key={days} variant="outline" size="sm" onClick={() => void setFollowUp(c, days as number)}>{label}</Button>
                          ))}
                        </div>
                        {followUp && <button type="button" className={menuItem} onClick={() => void setFollowUp(c, null)}><CalendarX className="h-4 w-4" aria-hidden /> Clear call-back</button>}
                        <div className="my-1 border-t border-border" />
                        <button type="button" className={`${menuItem} text-destructive`} onClick={() => void handleDelete(c)}><Trash2 className="h-4 w-4" aria-hidden /> Delete customer</button>
                      </PopoverContent>
                    </Popover>
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={(open) => { if (!saving) setDialogOpen(open); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingCustomer ? `Edit ${editingCustomer.name}` : 'New customer'}</DialogTitle>
            {!editingCustomer && <DialogDescription>After saving you'll go straight to their new job.</DialogDescription>}
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="cust-name">Name</Label>
              <Input id="cust-name" autoComplete="name" required value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="cust-phone">Phone</Label>
                <Input id="cust-phone" type="tel" autoComplete="tel" inputMode="tel" value={formData.phone} onChange={(e) => setFormData({ ...formData, phone: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cust-email">Email</Label>
                <Input id="cust-email" type="email" autoComplete="email" value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="cust-address">Address</Label>
              <Input id="cust-address" autoComplete="street-address" value={formData.address} onChange={(e) => setFormData({ ...formData, address: e.target.value })} placeholder="Where the vehicle usually is" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="cust-notes">Notes</Label>
              <Textarea id="cust-notes" rows={2} value={formData.notes} onChange={(e) => setFormData({ ...formData, notes: e.target.value })} />
            </div>
            <div className="flex gap-2 pt-1">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>Cancel</Button>
              <Button type="submit" className="flex-1" disabled={saving}>
                {saving ? 'Saving…' : editingCustomer ? 'Save customer' : 'Add customer'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!historyFor} onOpenChange={(open) => { if (!open) setHistoryFor(null); }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Jobs for {historyFor?.name}</DialogTitle>
          </DialogHeader>
          {history === null ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : history.length === 0 ? (
            <p className="text-sm text-muted-foreground">No jobs yet.</p>
          ) : (
            <div className="min-w-0 space-y-3">
              <div className="space-y-1 break-words text-sm">
                {historyFor?.phone && <p><span className="text-muted-foreground">Phone </span>{historyFor.phone}</p>}
                {historyFor?.address && <p><span className="text-muted-foreground">Address </span>{historyFor.address}</p>}
                {historyFor?.notes && <p><span className="text-muted-foreground">Notes </span>{historyFor.notes}</p>}
                {history.some((j) => j.vehicle) && (
                  <p><span className="text-muted-foreground">Vehicles </span>{[...new Set(history.map((j) => j.vehicle).filter(Boolean))].join(' · ')}</p>
                )}
                {history.some((j) => j.balance > 0) && (
                  <p className="font-semibold text-warning">
                    Owes {formatCurrency(history.reduce((total, j) => total + Math.round(j.balance * 100), 0) / 100)}
                  </p>
                )}
              </div>
            <ul className="plate divide-y divide-border">
              {history.map((j) => (
                <li key={j.id}>
                  <button
                    type="button"
                    onClick={() => navigate(`/jobs?job=${j.id}`)}
                    className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-accent"
                  >
                    <span className="w-20 shrink-0 font-narrow text-sm font-semibold tabular-nums">{format(toJobDay(j.job_date), 'd MMM yy')}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{j.vehicle || formatJobType(j.job_type)}</span>
                      {j.vehicle && <span className="block truncate text-sm text-muted-foreground">{formatJobType(j.job_type)}</span>}
                      {j.parts && <span className="block truncate text-sm text-muted-foreground">{j.parts}</span>}
                    </span>
                    <span className="text-right">
                      <span className="block tabular-nums">{formatCurrency(j.price)}</span>
                      {j.balance > 0 && <span className="block text-xs text-warning">{formatCurrency(j.balance)} owed</span>}
                      <span className={cn('mt-0.5 inline-block border px-1.5 font-narrow text-xs font-semibold', statusMark[j.status] ?? statusMark.scheduled)}>{statusLabel(j.status)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {confirmDialog}
    </PageShell>
  );
}
