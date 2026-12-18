import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { Preset } from '@/lib/reports';

const presets: [Preset, string][] = [
  ['today', 'Today'],
  ['week', 'This week'],
  ['month', 'This month'],
  ['last_month', 'Last month'],
  ['last_30', 'Last 30 days'],
  ['last_90', 'Last 90 days'],
  ['year', 'This year'],
  ['last_year', 'Last year'],
  ['all', 'All time'],
  ['custom', 'Custom range…'],
];

interface PeriodPickerProps {
  preset: Preset;
  onPreset: (preset: Preset) => void;
  custom: { from: string; to: string };
  onCustom: (custom: { from: string; to: string }) => void;
  /** Today as yyyy-MM-dd; custom dates can't go past it. */
  today: string;
  /** The range being shown, with years. */
  label: string;
  error?: string;
}

/** One place to choose the dates: a preset, or a custom From and To with real date fields. */
export function PeriodPicker({ preset, onPreset, custom, onCustom, today, label, error }: PeriodPickerProps) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="rp-period">Period</Label>
          <Select value={preset} onValueChange={(v) => onPreset(v as Preset)}>
            <SelectTrigger id="rp-period" className="h-11 min-w-[11rem]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {presets.map(([value, text]) => (
                <SelectItem key={value} value={value}>{text}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {preset === 'custom' && (
          <>
            <div className="space-y-1">
              <Label htmlFor="rp-from">From</Label>
              <Input
                id="rp-from"
                type="date"
                max={today}
                value={custom.from}
                onChange={(e) => onCustom({ ...custom, from: e.target.value })}
                aria-invalid={!!error}
                aria-describedby={error ? 'rp-error' : undefined}
                className="h-11 w-44"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="rp-to">To</Label>
              <Input
                id="rp-to"
                type="date"
                max={today}
                min={custom.from || undefined}
                value={custom.to}
                onChange={(e) => onCustom({ ...custom, to: e.target.value })}
                aria-invalid={!!error}
                aria-describedby={error ? 'rp-error' : undefined}
                className="h-11 w-44"
              />
            </div>
          </>
        )}
      </div>
      {error ? (
        <p id="rp-error" role="alert" className="text-sm text-destructive">{error}</p>
      ) : (
        <p className="text-sm font-medium" aria-live="polite">Showing {label}</p>
      )}
    </div>
  );
}
