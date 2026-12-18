import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

export interface ConfirmOptions {
  /** Names the thing: "Delete the 2019 Toyota Camry job?" */
  title: string;
  /** States the consequence in plain words. */
  description?: ReactNode;
  /** Verb-first label for the confirming button: "Delete job". */
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
}

/**
 * Promise-based confirmation. Render `dialog` once in the page, then `await confirm({...})`.
 * Resolves true only when the operator presses the named action.
 */
export function useConfirm() {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((value: boolean) => void) | null>(null);

  const confirm = useCallback((next: ConfirmOptions) => {
    setOptions(next);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const settle = (value: boolean) => {
    resolver.current?.(value);
    resolver.current = null;
    setOptions(null);
  };

  const dialog = (
    <Dialog open={!!options} onOpenChange={(open) => { if (!open) settle(false); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{options?.title}</DialogTitle>
          {options?.description && <DialogDescription asChild><div className="text-sm text-muted-foreground">{options.description}</div></DialogDescription>}
        </DialogHeader>
        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={() => settle(false)}>
            {options?.cancelLabel ?? 'Keep it'}
          </Button>
          <Button variant={options?.destructive ? 'destructive' : 'default'} onClick={() => settle(true)} autoFocus>
            {options?.confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );

  return { confirm, dialog };
}
