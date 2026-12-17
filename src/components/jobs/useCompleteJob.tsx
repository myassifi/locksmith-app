import { useCallback } from 'react';
import { api } from '@/integrations/api/client';
import { toast } from '@/hooks/use-toast';
import { ToastAction } from '@/components/ui/toast';
import { useConfirm } from '@/components/ConfirmDialog';
import { formatJobType, partName, vehicleLine, type Job } from '@/lib/jobs';

interface StockLine {
  name: string;
  used: number;
  before: number;
}

/**
 * Completing a job is the moment a key leaves the van. Say exactly what will come out
 * of stock and what will be left, then confirm, then offer Undo.
 */
export function useCompleteJob(onChanged: () => void, onCompleted?: (job: Job) => void) {
  const { confirm, dialog } = useConfirm();

  const complete = useCallback(
    async (job: Job) => {
      let lines: StockLine[] = [];
      if (job.stock_tracked && job.job_inventory?.length) {
        try {
          const stock = (await api.getInventory()) as Array<{ id: string; quantity: number; item_name?: string; sku?: string }>;
          const byId = new Map(stock.map((s) => [s.id, s]));
          lines = job.job_inventory.map((p) => {
            const s = byId.get(p.inventory_id);
            return { name: s?.item_name || partName(p), used: p.quantity_used, before: s?.quantity ?? p.inventory?.quantity ?? 0 };
          });
        } catch {
          lines = job.job_inventory.map((p) => ({ name: partName(p), used: p.quantity_used, before: p.inventory?.quantity ?? 0 }));
        }
      }
      const short = lines.filter((l) => l.used > l.before);
      const who = job.customers?.name ? ` for ${job.customers.name}` : '';
      const what = vehicleLine(job) || formatJobType(job.job_type);

      const ok = await confirm({
        title: `Complete ${what}${who}?`,
        confirmLabel: lines.length ? 'Complete and take from stock' : 'Complete job',
        cancelLabel: 'Not yet',
        description: (
          <div className="space-y-2">
            {lines.length > 0 ? (
              <>
                <p>These parts come out of stock:</p>
                <ul className="plate divide-y divide-border">
                  {lines.map((l, i) => (
                    <li key={l.name} className="flex items-center gap-3 px-3 py-2 text-foreground">
                      <span className="callout" aria-hidden>{i + 1}</span>
                      <span className="min-w-0 flex-1 truncate">{l.used} × {l.name}</span>
                      <span className={`font-narrow font-semibold tabular-nums ${l.used > l.before ? 'text-destructive' : ''}`}>
                        {l.before} → {Math.max(0, l.before - l.used)} left
                      </span>
                    </li>
                  ))}
                </ul>
                {short.length > 0 && (
                  <p className="text-destructive">Stock shows fewer than this job uses. Fix the count on the Stock page first, or the save will be refused.</p>
                )}
              </>
            ) : job.stock_tracked ? (
              <p>No parts are recorded on this job, so stock won't change.</p>
            ) : (
              <p>This is an older job; its parts were counted by hand, so stock won't change.</p>
            )}
          </div>
        ),
      });
      if (!ok) return;

      const previous = job.status;
      try {
        const updated = await api.updateJob(job.id, { expectedVersion: job.version, status: 'completed' });
        onChanged();
        const summary = `${lines.length ? lines.map((l) => `${l.used} × ${l.name}, ${Math.max(0, l.before - l.used)} left`).join('; ') : 'No stock changed'}. Record the payment from its job card.`;
        toast({
          title: 'Job completed',
          description: summary,
          duration: 10000,
          action: (
            <ToastAction
              altText="Undo completing this job"
              onClick={async () => {
                try {
                  await api.updateJob(job.id, { expectedVersion: updated.version, status: previous });
                  toast({ title: 'Undone', description: lines.length ? 'The parts are back in stock.' : 'The job is open again.' });
                } catch (error) {
                  toast({ title: "Couldn't undo", description: error instanceof Error ? error.message : 'Reopen the job from its edit screen.', variant: 'destructive' });
                } finally {
                  onChanged();
                }
              }}
            >
              Undo
            </ToastAction>
          ),
        });
        onCompleted?.({ ...job, status: 'completed', version: updated.version });
      } catch (error) {
        toast({
          title: "Couldn't complete the job",
          description: error instanceof Error ? error.message : 'Check your connection and try again.',
          variant: 'destructive',
        });
      }
    },
    [confirm, onChanged, onCompleted]
  );

  return { complete, completeDialog: dialog };
}
