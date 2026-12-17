import { useEffect, useState } from 'react';
import { format, isValid } from 'date-fns';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from '@/hooks/use-toast';
import { api } from '@/integrations/api/client';
import { formatTime, jobDay, jobRef, type Job } from '@/lib/jobs';

/** Moves an open job to a new day and time without opening the whole form. */
export function RescheduleDialog({ job, onClose, onSaved }: { job: Job | null; onClose: () => void; onSaved: () => void }) {
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!job) return;
    const day = jobDay(job);
    setDate(isValid(day) ? format(day, 'yyyy-MM-dd') : '');
    setTime(job.appointment_time || '');
    setError(null);
  }, [job?.id]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!job) return;
    if (!date) return setError('Choose a date.');
    setSaving(true);
    try {
      await api.updateJob(job.id, { expectedVersion: job.version, jobDate: date, appointmentTime: time || null });
      toast({ title: 'Job rescheduled', description: `${jobRef(job)} is now ${format(new Date(`${date}T12:00`), 'EEE d MMM')}${time ? `, ${formatTime(time)}` : ''}` });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't reschedule. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!job} onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Reschedule {job ? jobRef(job) : ''}</DialogTitle>
          <DialogDescription>{job?.customers?.name ?? 'Pick the new day and time.'}</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="rs-date">Date</Label>
              <Input id="rs-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="rs-time">Time (optional)</Label>
              <Input id="rs-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </div>
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" className="w-full" disabled={saving}>{saving ? 'Saving…' : 'Save new time'}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
