import React, { useState, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { 
  AlertCircle, 
  FileUp, 
  Loader2, 
  PackageCheck, 
  CheckCircle2, 
  Trash2, 
} from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { api } from '@/integrations/api/client';

interface InvoiceItem {
  sku: string;
  description: string;
  price: number;
  quantity: number;
  total: number;
  supplier: string;
  category: string;
}

interface InvoiceUploadProps {
  onComplete: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
}

export default function InvoiceUpload({ onComplete, open: controlledOpen, onOpenChange, hideTrigger }: InvoiceUploadProps) {
  const importRef = useRef(false);
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [parsedItems, setParsedItems] = useState<InvoiceItem[]>([]);
  const [error, setError] = useState('');
  const [step, setStep] = useState<'upload' | 'review' | 'success'>('upload');
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const isOpen = isControlled ? controlledOpen : internalOpen;
  const setIsOpen = (open: boolean) => {
    if (!isControlled) setInternalOpen(open);
    onOpenChange?.(open);
  };
  const [importingItems, setImportingItems] = useState(false);
  // On-hand count by SKU, so review can say which lines top up existing parts and which add new ones.
  const [stockBySku, setStockBySku] = useState<Map<string, number>>(new Map());

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile && selectedFile.type === 'application/pdf') {
      setFile(selectedFile);
      setError('');
    } else if (selectedFile) {
      setError('Please select a PDF file');
      setFile(null);
    }
  };

  const handleUpload = async () => {
    if (!file) return;
    
    setLoading(true);
    setError('');
    
    const formData = new FormData();
    formData.append('invoice', file);
    
    try {
      const [response, stock] = await Promise.all([api.importInvoice(file), api.getInventory().catch(() => [])]);
      setStockBySku(new Map((stock || []).filter((i: any) => i.sku).map((i: any) => [String(i.sku).trim().toUpperCase(), i.quantity ?? 0])));
      setParsedItems(response.items || []);
      setStep('review');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to parse invoice';
      setError(message);
      console.error('Invoice parse error:', err);
    } finally {
      setLoading(false);
    }
  };

  const lineIsValid = (item: InvoiceItem) =>
    item.sku.trim() !== '' &&
    item.description.trim() !== '' &&
    Number.isFinite(item.price) && item.price >= 0 &&
    Number.isInteger(item.quantity) && item.quantity > 0;
  const invalidCount = parsedItems.filter((item) => !lineIsValid(item)).length;
  const lineTotal = (item: InvoiceItem) => (lineIsValid(item) ? item.price * item.quantity : 0);

  const handleConfirm = async () => {
    if (invalidCount > 0) {
      setError(`Fix ${invalidCount} highlighted ${invalidCount === 1 ? 'line' : 'lines'} first: each needs a SKU, a description, a price and a quantity of at least 1.`);
      return;
    }
    if (importRef.current) return;
    importRef.current = true;
    setImportingItems(true);
    
    try {
      await api.bulkAddInvoiceItems(parsedItems);
      setStep('success');
      toast({
        title: 'Invoice imported',
        description: `${parsedItems.length} lines added to stock.`,
      });
      setTimeout(() => {
        resetState();
        onComplete();
      }, 2000);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to add items to inventory';
      setError(message);
      console.error('Import error:', err);
    } finally {
      importRef.current = false;
      setImportingItems(false);
    }
  };

  const handleEdit = (index: number, field: keyof InvoiceItem, value: string | number) => {
    setParsedItems((prev) =>
      prev.map((item, i) => (i === index ? ({ ...item, [field]: value } as InvoiceItem) : item))
    );
  };

  const handleRemove = (index: number) => {
    setParsedItems(parsedItems.filter((_, i) => i !== index));
  };

  const resetState = () => {
    setIsOpen(false);
    setFile(null);
    setParsedItems([]);
    setError('');
    setStep('upload');
    setLoading(false);
    setImportingItems(false);
  };

  return (
    <>
      {!hideTrigger && (
        <Button 
          variant="outline"
          size="sm"
          onClick={() => setIsOpen(true)}
          className="gap-2 touch-target"
        >
          <FileUp className="h-4 w-4" />
          <span className="hidden sm:inline">Import Invoice</span>
        </Button>
      )}

      <Dialog open={isOpen} onOpenChange={(open) => {
        if (loading || importingItems) return;
        if (!open) {
          resetState();
        }
        setIsOpen(open);
      }}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle>
              {step === 'upload' && 'Import Invoice'}
              {step === 'review' && 'Review Invoice Items'}
              {step === 'success' && 'Import Complete'}
            </DialogTitle>
          </DialogHeader>

          {/* UPLOAD VIEW */}
          {step === 'upload' && (
            <div className="space-y-6 py-4">
              <div
                className="bg-muted/30 border border-dashed border-muted-foreground/25 rounded-lg p-8 text-center"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped?.type === 'application/pdf') { setFile(dropped); setError(''); }
                  else if (dropped) { setError('Please drop a PDF file'); setFile(null); }
                }}
              >
                <input
                  type="file"
                  accept=".pdf"
                  onChange={handleFileChange}
                  id="invoice-file"
                  className="peer sr-only"
                />
                <label
                  htmlFor="invoice-file"
                  className="flex flex-col items-center justify-center space-y-4 cursor-pointer rounded-md peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2"
                >
                  <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center">
                    <FileUp className="h-6 w-6 text-primary" />
                  </div>
                  <div>
                    <p className="font-medium text-base">
                      {file ? file.name : 'Choose PDF Invoice'}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Select a PDF invoice from Key4, Transponder Island or other suppliers
                    </p>
                  </div>
                </label>
              </div>

              {error && (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}

              <div className="flex justify-end space-x-2">
                <Button
                  variant="outline"
                  onClick={() => setIsOpen(false)}
                  className="touch-target"
                >
                  Cancel
                </Button>
                <Button
                  onClick={handleUpload}
                  disabled={!file || loading}
                  className="touch-target"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Parsing...
                    </>
                  ) : (
                    'Parse Invoice'
                  )}
                </Button>
              </div>
            </div>
          )}

          {/* REVIEW VIEW */}
          {step === 'review' && (
            <div className="flex flex-col overflow-hidden h-full">
              <div className="text-sm text-muted-foreground mb-3 flex justify-between">
                <div>
                  {parsedItems.length} lines ·{' '}
                  {parsedItems.filter((i) => stockBySku.has(i.sku.trim().toUpperCase())).length} top up existing parts ·{' '}
                  {parsedItems.filter((i) => !stockBySku.has(i.sku.trim().toUpperCase())).length} new
                </div>
                <div className="font-medium">
                  Total Value: ${parsedItems.reduce((sum, item) => sum + lineTotal(item), 0).toFixed(2)}
                </div>
              </div>

              <div className="flex-1 overflow-auto border border-border">
                <table className="w-full min-w-[640px]">
                  <thead className="bg-muted/50 sticky top-0">
                    <tr className="text-left text-xs">
                      <th className="p-2 font-medium">SKU</th>
                      <th className="p-2 font-medium">Description</th>
                      <th className="p-2 font-medium">Price</th>
                      <th className="p-2 font-medium">Qty</th>
                      <th className="p-2 font-medium">Total</th>
                      <th className="p-2 font-medium">Stock after import</th>
                      <th className="p-2 font-medium">Category</th>
                      <th className="p-2 font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsedItems.map((item, index) => (
                      <tr key={index} className={`border-b text-sm ${lineIsValid(item) ? '' : 'bg-destructive/5'}`}>
                        <td className="p-2">
                          <Input
                            size={15}
                            value={item.sku}
                            onChange={(e) => handleEdit(index, 'sku', e.target.value)}
                            aria-label={`SKU, line ${index + 1}`}
                            aria-invalid={item.sku.trim() === ''}
                            className="h-8 text-xs aria-[invalid=true]:border-destructive"
                          />
                        </td>
                        <td className="p-2">
                          <Input
                            value={item.description}
                            onChange={(e) => handleEdit(index, 'description', e.target.value)}
                            aria-label={`Description, line ${index + 1}`}
                            aria-invalid={item.description.trim() === ''}
                            className="h-8 text-xs aria-[invalid=true]:border-destructive"
                          />
                        </td>
                        <td className="p-2">
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            value={Number.isFinite(item.price) ? item.price : ''}
                            onChange={(e) => handleEdit(index, 'price', e.target.value === '' ? NaN : parseFloat(e.target.value))}
                            aria-label={`Unit price, line ${index + 1}`}
                            aria-invalid={!Number.isFinite(item.price) || item.price < 0}
                            className="h-8 w-20 text-xs aria-[invalid=true]:border-destructive"
                          />
                        </td>
                        <td className="p-2">
                          <Input
                            type="number"
                            min="1"
                            step="1"
                            value={Number.isFinite(item.quantity) ? item.quantity : ''}
                            onChange={(e) => handleEdit(index, 'quantity', e.target.value === '' ? NaN : parseInt(e.target.value, 10))}
                            aria-label={`Quantity, line ${index + 1}`}
                            aria-invalid={!Number.isInteger(item.quantity) || item.quantity < 1}
                            className="h-8 w-16 text-xs aria-[invalid=true]:border-destructive"
                          />
                        </td>
                        <td className="p-2 tabular-nums">
                          {lineIsValid(item) ? `$${lineTotal(item).toFixed(2)}` : '—'}
                        </td>
                        <td className="p-2 text-xs">
                          {(() => {
                            const have = stockBySku.get(item.sku.trim().toUpperCase());
                            const add = Number.isInteger(item.quantity) && item.quantity > 0 ? item.quantity : 0;
                            return have === undefined
                              ? <span className="font-semibold">New part · {add}</span>
                              : <span className="tabular-nums">Existing · {have} → {have + add}</span>;
                          })()}
                        </td>
                        <td className="p-2">
                          <Badge variant="secondary" className="text-xs">
                            {item.category}
                          </Badge>
                        </td>
                        <td className="p-2">
                          <Button 
                            variant="ghost" 
                            size="sm" 
                            onClick={() => handleRemove(index)}
                            aria-label={`Remove line ${index + 1}${item.sku ? ` (${item.sku})` : ''}`}
                            className="h-8 w-8 p-0"
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {error && (
                <Alert variant="destructive" className="mt-3">
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}

              <div className="flex justify-end space-x-2 mt-4">
                <Button
                  variant="outline"
                  onClick={() => setStep('upload')}
                  className="touch-target"
                >
                  Back
                </Button>
                <Button
                  onClick={handleConfirm}
                  disabled={importingItems || parsedItems.length === 0}
                  className="touch-target"
                >
                  {importingItems ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Importing...
                    </>
                  ) : (
                    <>
                      <PackageCheck className="h-4 w-4 mr-2" />
                      Import {parsedItems.length} Items
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}

          {/* SUCCESS VIEW */}
          {step === 'success' && (
            <div className="py-8 text-center space-y-4">
              <div className="h-16 w-16 rounded-full bg-success/10 mx-auto flex items-center justify-center">
                <CheckCircle2 className="h-8 w-8 text-success" />
              </div>
              <div>
                <h3 className="text-lg font-medium">Import Complete</h3>
                <p className="text-muted-foreground">
                  {parsedItems.length} items have been added to your inventory
                </p>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
