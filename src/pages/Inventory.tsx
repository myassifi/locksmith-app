import { matchesInventorySearch, needsReorder, reorderQuantity, stockLevel } from '@/lib/inventory';
import { formatCurrency } from '@/lib/format';
import { toCsv } from '@/lib/csv';
import { useSearchParams } from 'react-router-dom';
import { useState, useEffect, useMemo, useRef } from 'react';
import { Plus, Search, Package2, AlertCircle, RefreshCw, X, DollarSign, TrendingUp, Package, ShoppingCart, ArrowUpDown, Download, AlertTriangle, Grid3x3, List, FileUp, Copy, Sparkles, MoreHorizontal, History } from 'lucide-react';
import InvoiceUpload from '@/components/invoice/InvoiceUpload';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/hooks/useAuth';
import { toast } from '@/hooks/use-toast';
import { api } from '@/integrations/api/client';
import { useInventorySocket } from '@/hooks/useSocket';
import { InventoryDataTable } from '@/components/inventory/InventoryDataTable';
import { InventoryGridCard } from '@/components/inventory/InventoryGridCard';
import { PageShell } from '@/components/mobile/PageShell';
import { useConfirm } from '@/components/ConfirmDialog';
import { InventoryFilters } from '@/components/inventory/InventoryFilters';

interface InventoryItem {
  id: string;
  version: number;
  item_name?: string;
  sku: string;
  key_type: string;
  quantity: number;
  cost?: number;
  supplier?: string;
  category?: string;
  make?: string;
  model?: string;
  module?: string;
  total_cost_value?: number;
  fcc_id?: string;
  low_stock_threshold?: number;
  year_from?: number;
  year_to?: number;
  created_at?: string;
}

const KEEP_SUPPLIER = '__keep__';

interface FilterState {
  category: string;
  make: string;
  supplier: string;
  priceRange: string;
  stockStatus: string;
  fccId: string;
}

interface InventoryMovement {
  id: string;
  type: string;
  delta: number;
  quantityBefore: number;
  quantityAfter: number;
  reason?: string;
  createdAt: string;
  inventoryItem: { itemName: string; sku?: string };
}

const PRESET_IMPORT_ITEMS: Array<{ sku: string; description: string; quantity: number }> = [
  { sku: 'KB-UNV-TR47', description: 'Flip Remote Key Blade Toyota Style Toy43 TR47 TOYO-15', quantity: 15 },
  { sku: 'KB-UNV-TOY41R', description: 'Flip Remote Blade For Toyota TOY41R', quantity: 11 },
  { sku: 'AC-XHS-SUPCHIP', description: 'Xhorse VVDI Super Chip Transponder XT27A66', quantity: 10 },
  { sku: 'KS-FRD-H92', description: 'Transponder Key Shell For Ford H72 With Chip Holder', quantity: 5 },
  { sku: 'KS-JMA-B111', description: 'JMA Transponder Key Shell For GM with Chip Holder TP00GM-37.P', quantity: 5 },
  { sku: 'KS-NIS-DA34', description: 'Square Head Transponder Key Shell For Nissan NSN14 With Chip Holder', quantity: 5 },
  { sku: 'CR-XHS-XNBU01EN', description: 'Xhorse Wireless Flip Remote Key Buick Style 4 Buttons', quantity: 4 },
  { sku: 'CR-XHS-XNHO00EN', description: 'Xhorse Wireless Flip Remote Key Honda Style 3 Buttons', quantity: 4 },
  { sku: 'CR-AUT-IKEYTY8A4TP', description: 'Autel iKey Universal Smart Key Toyota Style 8A-chipped 4 Button', quantity: 3 },
  { sku: 'CR-XHS-XKHO01EN', description: 'Xhorse Wire Flip Remote Honda Style 3+1 Buttons', quantity: 2 },
  { sku: 'CR-FOB-3B', description: 'Fobik Remote Key For Chrysler Jeep Dodge VW 3 Button', quantity: 2 },
  { sku: 'CR-AUT-CR5TPR', description: 'Autel iKey Universal Smart Key Chrysler Premium Style 5 Button', quantity: 2 },
  { sku: 'CR-JEP-GQ4FOB3B', description: 'Fobik Remote Key for 2014-2019 Jeep Cherokee GQ4-53T', quantity: 2 },
  { sku: 'CR-FOB-4BSED', description: 'Fobik Remote Key For Chrysler Dodge IYZ-C01C 4 Buttons', quantity: 2 },
  { sku: 'CR-XHS-XKBU01EN', description: 'Xhorse Wire Flip Remote Key Buick Style 4 Buttons', quantity: 2 },
  { sku: 'TK-TOY-TOY44DAF', description: 'Transponder Key For Toyota TOY44D With Aftermarket Chip 4D67', quantity: 2 },
  { sku: 'CR-XHS-XKTO02EN', description: 'Xhorse Wire Remote Key Toyota Style Triangle 4 Buttons', quantity: 2 },
  { sku: 'CR-XHS-XKNI00EN', description: 'Xhorse Wire Remote Nissan Style Separate 4 Buttons', quantity: 2 },
  { sku: 'CR-XHS-XKTO12EN', description: 'Xhorse Universal Wired Flip Remote Key 2nd Gen Toyota Style', quantity: 2 },
  { sku: 'RS-TOY-RH15M4BSED', description: 'Remote Head Key Shell For Toyota With Blade TOY43 4 Button', quantity: 2 },
  { sku: 'CR-DOD-56046771AA', description: 'Fobik Remote Key For Dodge Dart M3N32297100 4 Button', quantity: 1 },
  { sku: 'CR-KDY-ZB33-4', description: 'KeyDiy KD Universal Smart Remote Key 4 Button Hyundai Style', quantity: 1 },
  { sku: 'TOOL-FLPTS', description: '6-in-1 Foldable Lock Pick Tool Set', quantity: 1 },
];

function normalizeMaybeNA(value: string | null | undefined) {
  if (!value) return 'n/a';
  const v = value.trim();
  if (!v) return 'n/a';
  if (v.toLowerCase() === 'na') return 'n/a';
  if (v.toLowerCase() === 'n/a') return 'n/a';
  return v;
}

function normalizeCleanText(value: unknown) {
  if (typeof value !== 'string') return '';
  const v = value.trim().replace(/\s+/g, ' ');
  if (!v) return '';
  const lower = v.toLowerCase();
  if (lower === 'na' || lower === 'n/a') return '';
  return v;
}

function normalizeCleanCode(value: unknown) {
  return normalizeCleanText(value).toUpperCase().replace(/\s+/g, '');
}

function isYearRange(value: string) {
  return /^\d{4}\s*-\s*\d{4}$/.test(value.trim());
}

function guessSupplierFromText(sku: string, description: string) {
  const s = `${sku} ${description}`.toLowerCase();
  if (s.includes('xhorse') || s.includes('xhs')) return 'Xhorse';
  if (s.includes('autel') || s.includes('aut')) return 'Autel';
  if (s.includes('jma')) return 'JMA';
  if (s.includes('keydiy') || s.includes('kdy')) return 'Keydiy';
  return 'n/a';
}

function guessMakeFromText(description: string) {
  const s = description.toLowerCase();
  if (s.includes('toyota')) return 'Toyota';
  if (s.includes('ford')) return 'Ford';
  if (s.includes('gm')) return 'GM';
  if (s.includes('nissan')) return 'Nissan';
  if (s.includes('buick')) return 'Buick';
  if (s.includes('honda')) return 'Honda';
  if (s.includes('chrysler')) return 'Chrysler';
  if (s.includes('jeep')) return 'Jeep';
  if (s.includes('dodge')) return 'Dodge';
  if (s.includes('hyundai')) return 'Hyundai';
  if (s.includes('vw') || s.includes('volkswagen')) return 'VW';
  return 'n/a';
}

function guessCategoryFromText(sku: string, description: string) {
  const s = `${sku} ${description}`.toLowerCase();
  if (sku.startsWith('KB-')) return 'Emergency Blades';
  if (sku.startsWith('KS-') || sku.startsWith('RS-')) return 'Shells / Cases';
  if (sku.startsWith('TK-')) return 'Transponder Keys';
  if (sku.startsWith('TOOL-')) return 'Other / Tools / Accessories';
  if (sku.startsWith('AC-')) return 'Other / Tools / Accessories';
  if (s.includes('smart key')) return 'Prox / Smart Keys';
  if (sku.startsWith('CR-') || s.includes('remote')) return 'Remotes';
  return 'Other / Tools / Accessories';
}

function guessKeyTypeFromSku(sku: string, description: string) {
  const s = `${sku} ${description}`.toLowerCase();
  if (sku.startsWith('KB-')) return 'Key Blade';
  if (sku.startsWith('KS-') || sku.startsWith('RS-')) return 'Key Shell';
  if (sku.startsWith('TK-')) return 'Transponder Key';
  if (sku.startsWith('AC-') && s.includes('chip')) return 'Chip';
  if (sku.startsWith('AC-')) return 'Accessory';
  if (sku.startsWith('CR-')) return 'Remote';
  if (sku.startsWith('TOOL-')) return 'Tool';
  return 'n/a';
}

export default function InventoryNew() {
  const { user } = useAuth();
  const { confirm, dialog: confirmDialog } = useConfirm();
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const loadedRef = useRef(false);
  const requestRef = useRef(0);
  const [loadError, setLoadError] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTabState] = useState<'all' | 'out' | 'reorder'>(() => {
    const tab = searchParams.get('tab');
    return tab === 'reorder' || tab === 'out' ? tab : 'all';
  });
  // The tab lives in the URL so the header bell and the back button land on the same view.
  const setActiveTab = (tab: 'all' | 'out' | 'reorder') => {
    setActiveTabState(tab);
    const next = new URLSearchParams(searchParams);
    if (tab === 'all') next.delete('tab'); else next.set('tab', tab);
    setSearchParams(next, { replace: true });
  };
  useEffect(() => {
    const tab = searchParams.get('tab');
    setActiveTabState(tab === 'reorder' || tab === 'out' ? tab : 'all');
  }, [searchParams]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [sortBy, setSortBy] = useState<'name' | 'quantity-high' | 'quantity-low' | 'cost-high' | 'cost-low' | 'low-stock' | 'recently-added'>('name');
  const [duplicateItem, setDuplicateItem] = useState<InventoryItem | null>(null);
  const [duplicateField, setDuplicateField] = useState<'sku' | 'fcc_id' | null>(null);
  const [bulkEditMode, setBulkEditMode] = useState(false);
  const [selectedItems, setSelectedItems] = useState<string[]>([]);
  const bulkSavingRef = useRef(false);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [bulkEditDialogOpen, setBulkEditDialogOpen] = useState(false);
  const [bulkEditData, setBulkEditData] = useState({
    quantity: '',
    supplier: '',
    low_stock_threshold: '',
    action: 'add' as 'add' | 'set' | 'subtract'
  });
  const [searchSuggestions, setSearchSuggestions] = useState<InventoryItem[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('list');
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [importingPreset, setImportingPreset] = useState(false);
  const [cleanDialogOpen, setCleanDialogOpen] = useState(false);
  const [cleaningData, setCleaningData] = useState(false);
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [adjustingItem, setAdjustingItem] = useState<InventoryItem | null>(null);
  const [adjustAmount, setAdjustAmount] = useState('1');
  const [adjustDirection, setAdjustDirection] = useState<'add' | 'remove'>('add');
  const [adjustReason, setAdjustReason] = useState('purchased');
  const [adjustNote, setAdjustNote] = useState('');
  const [adjustSaving, setAdjustSaving] = useState(false);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [reorderListOpen, setReorderListOpen] = useState(false);
  
  const [filters, setFilters] = useState<FilterState>({
    category: 'all',
    make: 'all',
    supplier: 'all',
    priceRange: 'all',
    stockStatus: 'all',
    fccId: '',
  });

  const [formData, setFormData] = useState({
    item_name: '',
    sku: '',
    key_type: '',
    quantity: '',
    cost: '',
    supplier: '',
    category: 'Prox / Smart Keys',
    make: '',
    model: '',
    module: '',
    year_from: '',
    year_to: '',
    fcc_id: '',
    low_stock_threshold: '3',
  });

  // Key Categories
  const keyCategories = [
    'Prox / Smart Keys',
    'Remotes',
    'Remote Head Keys (RHK)',
    'Transponder Keys',
    'Fobik Keys',
    'Flip Key',
    'Emergency Blades',
    'Shells / Cases',
    'Other / Tools / Accessories'
  ];

  const suppliers = [
    'Xhorse', 'Autel', 'KeylessFactory', 'Keydiy', 'GTL',
    'JMA', 'Ilco', 'Silca', 'Advanced Keys', 'Keyline'
  ];

  const vehicleMakes = [
    'Toyota', 'Honda', 'Ford', 'GM', 'Chevrolet', 'Hyundai', 'Kia',
    'Lexus', 'Nissan', 'BMW', 'Mercedes', 'Audi', 'Volkswagen',
    'Subaru', 'Mazda', 'Acura', 'Infiniti', 'Cadillac', 'Lincoln',
    'Jeep', 'Dodge', 'Chrysler', 'Ram', 'Universal'
  ];

  const availableYears = Array.from(
    { length: new Date().getFullYear() + 2 - 1995 },
    (_, i) => 1995 + i
  );

  // Real-time updates via Socket.IO
  useInventorySocket(() => {
    loadInventory();
  });

  useEffect(() => {
    if (user) {
      loadInventory();
    }

    const handleOpenAdd = () => {
      resetForm();
      setDialogOpen(true);
    };

    window.addEventListener('openAddInventory', handleOpenAdd);
    return () => window.removeEventListener('openAddInventory', handleOpenAdd);
  }, [user]);

  useEffect(() => {
    const handleAppRefresh = () => {
      loadInventory();
    };

    window.addEventListener('app:refresh', handleAppRefresh);
    return () => window.removeEventListener('app:refresh', handleAppRefresh);
  }, []);

  const loadInventory = async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    const requestId = ++requestRef.current;
    if (!loadedRef.current) setLoading(true);
    setLoadError(false);
    try {
      const data = await api.getInventory();
      if (requestId !== requestRef.current) return;
      const mapped: InventoryItem[] = (data || []).map((item: any) => ({
        id: item.id,
        version: item.version,
        item_name: item.itemName || item.sku || '',
        sku: item.sku || '',
        key_type: item.keyType || '',
        quantity: item.quantity ?? 0,
        cost: item.cost ?? 0,
        supplier: item.supplier || '',
        category: item.category || '',
        make: item.make || '',
        model: item.model || '',
        module: item.module || '',
        total_cost_value: (item.quantity ?? 0) * (item.cost ?? 0),
        fcc_id: item.fccId || '',
        low_stock_threshold: item.lowStockThreshold ?? 3,
        year_from: item.yearFrom ?? undefined,
        year_to: item.yearTo ?? undefined,
        created_at: item.createdAt,
      }));
      setInventory(mapped);
      loadedRef.current = true;
    } catch (error) {
      if (requestId !== requestRef.current) return;
      setLoadError(true);
      console.error('Load error:', error);
      toast({
        title: "Error",
        description: "Failed to load inventory",
        variant: "destructive"
      });
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  };

  // Calculate inventory stats
  const inventoryStats = useMemo(() => {
    const totalValue = inventory.reduce((sum, item) => {
      return sum + (item.quantity * (item.cost || 0));
    }, 0);
    
    const totalItems = inventory.reduce((sum, item) => sum + item.quantity, 0);
    const avgCost = inventory.length > 0 
      ? inventory.reduce((sum, item) => sum + (item.cost || 0), 0) / inventory.length 
      : 0;
    
    return {
      totalValue,
      totalItems,
      avgCost,
      uniqueSkus: inventory.length,
      lowStock: inventory.filter(i => i.quantity <= (i.low_stock_threshold ?? 3) && i.quantity > 0).length,
      outOfStock: inventory.filter(i => i.quantity === 0).length,
    };
  }, [inventory]);

  const reorderGroups = useMemo(() => {
    const groups = new Map<string, InventoryItem[]>();
    inventory.filter(needsReorder).forEach((item) => {
      const supplier = item.supplier || 'No supplier assigned';
      groups.set(supplier, [...(groups.get(supplier) || []), item]);
    });
    return [...groups.entries()].map(([supplier, items]) => ({
      supplier,
      items,
      estimatedCost: items.reduce((sum, item) => sum + reorderQuantity(item) * (item.cost || 0), 0),
    })).sort((a, b) => a.supplier.localeCompare(b.supplier));
  }, [inventory]);

  const reorderRows = () =>
    reorderGroups.flatMap((group) =>
      group.items.map((item) => ({
        supplier: group.supplier,
        sku: item.sku || '',
        name: item.item_name || item.sku,
        current: item.quantity,
        threshold: item.low_stock_threshold ?? 3,
        need: reorderQuantity(item),
        cost: item.cost || 0,
      }))
    );

  const copyReorderList = async () => {
    try {
      const text = reorderRows()
        .map((r) => `${r.supplier} | ${r.sku} | ${r.name} | order ${r.need} (have ${r.current}, threshold ${r.threshold})`)
        .join('\n');
      await navigator.clipboard.writeText(text);
      toast({ title: 'Reorder list copied', description: `${reorderRows().length} lines, ready to paste into an order.` });
    } catch {
      toast({ title: "Couldn't copy the list", description: 'Your browser blocked the clipboard. Use Download CSV instead.', variant: 'destructive' });
    }
  };

  const downloadReorderList = () => {
    const csv = toCsv([
      ['Supplier', 'SKU', 'Item', 'On hand', 'Threshold', 'Order', 'Unit cost', 'Estimated cost'],
      ...reorderRows().map((r) => [r.supplier, r.sku, r.name, r.current, r.threshold, r.need, r.cost, r.need * r.cost]),
    ]);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `reorder-list-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const cleanPlan = useMemo(() => {
    const changes: Array<{ id: string; sku: string; name: string; updates: Record<string, any> }> = [];
    const skuCounts = new Map<string, number>();

    for (const item of inventory) {
      const normalizedSku = normalizeCleanCode(item.sku);
      if (normalizedSku) {
        skuCounts.set(normalizedSku, (skuCounts.get(normalizedSku) || 0) + 1);
      }
    }

    for (const item of inventory) {
      const updates: Record<string, any> = {};

      const nextSkuRaw = normalizeCleanCode(item.sku);
      const nextSku = isYearRange(nextSkuRaw) ? '' : nextSkuRaw;
      if (nextSku !== normalizeCleanCode(item.sku)) updates.sku = nextSku;

      const nextFcc = normalizeCleanCode(item.fcc_id);
      if (nextFcc !== normalizeCleanCode(item.fcc_id)) updates.fcc_id = nextFcc;

      const nextName = normalizeCleanText(item.item_name) || nextSku || '';
      if (nextName !== normalizeCleanText(item.item_name)) updates.item_name = nextName;

      const nextSupplier = normalizeCleanText(item.supplier);
      if (nextSupplier !== normalizeCleanText(item.supplier)) updates.supplier = nextSupplier;

      const nextCategory = normalizeCleanText(item.category);
      if (nextCategory !== normalizeCleanText(item.category)) updates.category = nextCategory;

      const nextMake = normalizeCleanText(item.make);
      if (nextMake !== normalizeCleanText(item.make)) updates.make = nextMake;

      const nextModel = normalizeCleanText(item.model);
      if (nextModel !== normalizeCleanText(item.model)) updates.model = nextModel;

      const nextModule = normalizeCleanText(item.module);
      if (nextModule !== normalizeCleanText(item.module)) updates.module = nextModule;

      const nextKeyType = normalizeCleanText(item.key_type);
      if (nextKeyType !== normalizeCleanText(item.key_type)) updates.key_type = nextKeyType;

      const touched = Object.keys(updates);
      if (touched.length > 0) {
        changes.push({
          id: item.id,
          sku: item.sku,
          name: item.item_name || '',
          updates
        });
      }
    }

    const duplicateSkus = Array.from(skuCounts.entries())
      .filter(([, count]) => count > 1)
      .map(([sku]) => sku);

    return { changes, duplicateSkus };
  }, [inventory]);

  const applyCleanData = async () => {
    if (cleaningData) return;
    if (cleanPlan.changes.length === 0) {
      toast({ title: 'Nothing to clean', description: 'Your inventory is already clean.' });
      setCleanDialogOpen(false);
      return;
    }

    setCleaningData(true);
    try {
      for (const change of cleanPlan.changes) {
        await api.updateInventoryItem(change.id, change.updates);
      }
      await loadInventory();
      toast({
        title: 'Cleaned',
        description: `Updated ${cleanPlan.changes.length} items`,
      });
      setCleanDialogOpen(false);
    } catch (error) {
      console.error('Clean data error:', error);
      toast({
        title: 'Error',
        description: 'Failed to clean inventory data',
        variant: 'destructive'
      });
    } finally {
      setCleaningData(false);
    }
  };

  // Filter and search logic
  const filteredInventory = useMemo(() => {
    let filtered = [...inventory];

    // Search filter
    if (searchTerm.trim()) {
      filtered = filtered.filter(item => matchesInventorySearch({ ...item }, searchTerm));
    }

    // Tab filter
    if (activeTab !== 'all') {
      filtered = filtered.filter(item => {
        if (activeTab === 'out') return stockLevel(item) === 'out';
        if (activeTab === 'reorder') return needsReorder(item);
        return true;
      });
    }

    // Advanced filters
    if (filters.category !== 'all') {
      filtered = filtered.filter(item => item.category === filters.category);
    }
    if (filters.make !== 'all') {
      filtered = filtered.filter(item => item.make === filters.make);
    }
    if (filters.supplier !== 'all') {
      filtered = filtered.filter(item => item.supplier === filters.supplier);
    }
    if (filters.fccId.trim()) {
      filtered = filtered.filter(item =>
        item.fcc_id?.toLowerCase().includes(filters.fccId.toLowerCase())
      );
    }
    if (filters.priceRange !== 'all') {
      filtered = filtered.filter(item => {
        if (filters.priceRange === 'none') return !item.cost;
        if (!item.cost) return false;
        const cost = item.cost;
        if (filters.priceRange === 'low') return cost < 10;
        if (filters.priceRange === 'medium') return cost >= 10 && cost <= 50;
        if (filters.priceRange === 'high') return cost > 50;
        return true;
      });
    }

    // Apply sorting
    switch (sortBy) {
      case 'name':
        filtered.sort((a, b) => (a.item_name || a.sku).localeCompare(b.item_name || b.sku));
        break;
      case 'quantity-high':
        filtered.sort((a, b) => b.quantity - a.quantity);
        break;
      case 'quantity-low':
        filtered.sort((a, b) => a.quantity - b.quantity);
        break;
      case 'cost-high':
        filtered.sort((a, b) => (b.cost || 0) - (a.cost || 0));
        break;
      case 'cost-low':
        filtered.sort((a, b) => (a.cost || 0) - (b.cost || 0));
        break;
      case 'low-stock':
        filtered.sort((a, b) => {
          const aThreshold = a.low_stock_threshold ?? 3;
          const bThreshold = b.low_stock_threshold ?? 3;
          const aRatio = a.quantity / Math.max(1, aThreshold);
          const bRatio = b.quantity / Math.max(1, bThreshold);
          return aRatio - bRatio;
        });
        break;
      case 'recently-added':
        filtered.sort((a, b) => {
          const aDate = new Date(a.created_at || 0).getTime();
          const bDate = new Date(b.created_at || 0).getTime();
          return bDate - aDate; // Most recent first
        });
        break;
    }

    return filtered;
  }, [inventory, searchTerm, activeTab, filters, sortBy]);

  // Stats
  const stats = useMemo(() => {
    const lowStockItems = inventory.filter(i => i.quantity <= (i.low_stock_threshold ?? 3) && i.quantity > 0);
    const outOfStockItems = inventory.filter(i => i.quantity === 0);
    const reorderItems = inventory.filter(needsReorder);
    
    return {
      all: inventory.length,
      low: lowStockItems.length,
      out: outOfStockItems.length,
      inStock: inventory.filter(i => i.quantity > (i.low_stock_threshold ?? 3)).length,
      reorder: reorderItems.length,
    };
  }, [inventory]);

  // Get unique values for filters
  const uniqueSuppliers = useMemo(() => 
    [...new Set(inventory.map(i => i.supplier).filter(Boolean))],
    [inventory]
  );
  
  const uniqueMakes = useMemo(() =>
    [...new Set(inventory.map(i => i.make).filter(Boolean))],
    [inventory]
  );
  
  const uniqueCategories = useMemo(() =>
    [...new Set(inventory.map(i => i.category).filter(Boolean))],
    [inventory]
  );

  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (filters.category !== 'all') count++;
    if (filters.make !== 'all') count++;
    if (filters.supplier !== 'all') count++;
    if (filters.priceRange !== 'all') count++;
    if (filters.fccId.trim()) count++;
    return count;
  }, [filters]);

  const handleQuantityChange = async (id: string, newQuantity: number) => {
    if (newQuantity < 0) return;

    try {
      await api.updateInventoryItem(id, { quantity: newQuantity });
      
      toast({
        title: "Success",
        description: "Quantity updated",
      });
      await loadInventory();
    } catch (error) {
      console.error('Update error:', error);
      toast({
        title: "Error",
        description: "Failed to update quantity",
        variant: "destructive"
      });
    }
  };

  const openAdjustment = (item: InventoryItem) => {
    setAdjustingItem(item);
    setAdjustAmount('1');
    setAdjustDirection('add');
    setAdjustReason('purchased');
    setAdjustNote('');
  };

  const handleAdjustment = async () => {
    if (!adjustingItem || adjustSaving) return;
    const amount = Number(adjustAmount);
    if (!Number.isInteger(amount) || amount <= 0) {
      toast({ title: 'Enter a positive whole number', variant: 'destructive' });
      return;
    }
    const delta = adjustDirection === 'add' ? amount : -amount;
    setAdjustSaving(true);
    try {
      await api.adjustInventoryItem(adjustingItem.id, { delta, reason: adjustReason, note: adjustNote.trim() || undefined });
      toast({ title: 'Stock updated', description: `${adjustingItem.item_name || adjustingItem.sku}: ${delta > 0 ? '+' : ''}${delta}` });
      setAdjustingItem(null);
      await loadInventory();
    } catch (error) {
      toast({ title: 'Could not adjust stock', description: error instanceof Error ? error.message : 'Please try again', variant: 'destructive' });
    } finally {
      setAdjustSaving(false);
    }
  };

  const openMovementHistory = async () => {
    setHistoryOpen(true);
    try {
      setMovements(await api.getInventoryMovements());
    } catch (error) {
      toast({ title: 'Could not load stock history', description: error instanceof Error ? error.message : 'Please try again', variant: 'destructive' });
    }
  };

  const handleEdit = (item: InventoryItem) => {
    setEditingItem(item);
    setFormData({
      item_name: item.item_name || '',
      sku: item.sku,
      key_type: item.key_type || '',
      quantity: item.quantity.toString(),
      cost: item.cost?.toString() || '',
      supplier: item.supplier || '',
      category: item.category || 'Prox / Smart Keys',
      make: item.make || '',
      model: (item as any).model || '',
      module: item.module || '',
      year_from: item.year_from?.toString() || '',
      year_to: item.year_to?.toString() || '',
      fcc_id: item.fcc_id || '',
      low_stock_threshold: (item.low_stock_threshold ?? 3).toString(),
    });
    setDialogOpen(true);
  };

  const handleDelete = async (id: string) => {
    const item = inventory.find((i) => i.id === id);
    const name = item?.item_name || item?.sku || 'this part';
    const ok = await confirm({
      title: `Delete ${name}?`,
      description: `It leaves your stock list and its ${item?.quantity ?? 0} units are written off. Past jobs and stock history are kept. Importing an invoice with the same SKU brings it back.`,
      confirmLabel: 'Delete part',
      destructive: true,
    });
    if (!ok) return;

    try {
      await api.deleteInventoryItem(id);
      toast({ title: 'Part deleted', description: name });
      await loadInventory();
    } catch (error) {
      console.error('Delete error:', error);
      toast({
        title: "Couldn't delete the part",
        description: error instanceof Error ? error.message : 'Check your connection and try again.',
        variant: 'destructive',
      });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current) return;

    // Final duplicate check before submission
    if (inventory.some(item => item.id !== editingItem?.id && item.sku.trim().toLowerCase() === formData.sku.trim().toLowerCase())) {
      toast({
        title: "Duplicate Detected",
        description: 'An item with this SKU already exists. Use a different SKU or edit the existing item.',
        variant: "destructive"
      });
      return;
    }
    
    if (!formData.item_name.trim() && !formData.sku.trim()) {
      toast({ title: 'Item name or SKU required', variant: 'destructive' });
      return;
    }
    if (!Number.isInteger(Number(formData.quantity)) || Number(formData.quantity) < 0 ||
        !Number.isFinite(Number(formData.cost)) || Number(formData.cost) < 0 ||
        !Number.isInteger(Number(formData.low_stock_threshold)) || Number(formData.low_stock_threshold) < 0 ||
        (formData.year_from && formData.year_to && Number(formData.year_from) > Number(formData.year_to))) {
      toast({ title: 'Check your item details', description: 'Use nonnegative stock and cost values, and an end year after the start year.', variant: 'destructive' });
      return;
    }
    savingRef.current = true;
    setSaving(true);

    try {
      const itemData = {
        ...(editingItem ? { expectedVersion: editingItem.version } : {}),
        itemName: formData.item_name || formData.sku,
        sku: formData.sku,
        keyType: formData.key_type || null,
        quantity: parseInt(formData.quantity),
        cost: formData.cost ? parseFloat(formData.cost) : 0,
        supplier: formData.supplier || null,
        category: formData.category,
        make: formData.make || null,
        model: formData.model || null,
        module: formData.module || null,
        yearFrom: formData.year_from ? parseInt(formData.year_from) : null,
        yearTo: formData.year_to ? parseInt(formData.year_to) : null,
        fccId: formData.fcc_id || null,
        lowStockThreshold: Number(formData.low_stock_threshold),
      };

      if (editingItem) {
        await api.updateInventoryItem(editingItem.id, itemData);
        toast({ title: "Success", description: "Item updated" });
      } else {
        await api.createInventoryItem(itemData);
        toast({ title: "Success", description: "Item added" });
      }

      setDialogOpen(false);
      resetForm();
      await loadInventory();
    } catch (error) {
      console.error('Save error:', error);
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to save item",
        variant: "destructive",
      });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const resetForm = () => {
    setEditingItem(null);
    setDuplicateItem(null);
    setDuplicateField(null);
    setFormData({
      item_name: '',
      sku: '',
      key_type: '',
      quantity: '',
      cost: '',
      supplier: '',
      category: 'Prox / Smart Keys',
      make: '',
      model: '',
      module: '',
      year_from: '',
      year_to: '',
      fcc_id: '',
      low_stock_threshold: '3',
    });
  };

  // Check for duplicate SKU or FCC ID in real-time
  const checkForDuplicate = (field: 'sku' | 'fcc_id', value: string) => {
    if (!value.trim()) {
      setDuplicateItem(null);
      setDuplicateField(null);
      return;
    }

    const duplicate = inventory.find(item => {
      // Skip the item being edited
      if (editingItem && item.id === editingItem.id) return false;
      
      if (field === 'sku') {
        return item.sku.toLowerCase() === value.toLowerCase();
      } else {
        return item.fcc_id?.toLowerCase() === value.toLowerCase();
      }
    });

    if (duplicate) {
      setDuplicateItem(duplicate);
      setDuplicateField(field);
    } else {
      setDuplicateItem(null);
      setDuplicateField(null);
    }
  };

  // Handle updating existing item instead of creating duplicate
  const handleUpdateExisting = () => {
    if (duplicateItem) {
      handleEdit(duplicateItem);
      setDuplicateItem(null);
      setDuplicateField(null);
    }
  };

  const clearFilters = () => {
    setFilters({
      category: 'all',
      make: 'all',
      supplier: 'all',
      priceRange: 'all',
      stockStatus: 'all',
      fccId: '',
    });
  };

  // Bulk edit functions
  const toggleItemSelection = (id: string) => {
    setSelectedItems(prev => 
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (filteredInventory.every(item => selectedItems.includes(item.id))) {
      setSelectedItems([]);
    } else {
      setSelectedItems(filteredInventory.map(item => item.id));
    }
  };

  const handleBulkUpdate = async () => {
    if (selectedItems.length === 0 || bulkSavingRef.current) return;
    bulkSavingRef.current = true;
    setBulkSaving(true);
    try {
      await api.bulkUpdateInventory({
        ids: selectedItems,
        action: bulkEditData.action,
        ...(bulkEditData.quantity !== '' ? { quantity: Number(bulkEditData.quantity) } : {}),
        ...(bulkEditData.supplier ? { supplier: bulkEditData.supplier } : {}),
        ...(bulkEditData.low_stock_threshold !== '' ? { lowStockThreshold: Number(bulkEditData.low_stock_threshold) } : {}),
        versions: Object.fromEntries(inventory.filter(item => selectedItems.includes(item.id)).map(item => [item.id, item.version])),
      });

      toast({
        title: "Success",
        description: `Updated ${selectedItems.length} items`,
      });

      setBulkEditDialogOpen(false);
      setSelectedItems([]);
      setBulkEditMode(false);
      setBulkEditData({ quantity: '', supplier: '', low_stock_threshold: '', action: 'add' });
      await loadInventory();
    } catch (error) {
      console.error('Bulk update error:', error);
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to update items",
        variant: "destructive"
      });
    } finally {
      bulkSavingRef.current = false;
      setBulkSaving(false);
    }
  };

  // Search suggestions with fuzzy matching
  const updateSearchSuggestions = (query: string) => {
    if (!query.trim()) {
      setSearchSuggestions([]);
      setShowSuggestions(false);
      return;
    }

    const search = query.toLowerCase();
    const matches = inventory
      .filter(item => 
        item.item_name?.toLowerCase().includes(search) ||
        item.sku?.toLowerCase().includes(search) ||
        item.fcc_id?.toLowerCase().includes(search) ||
        item.make?.toLowerCase().includes(search) ||
        (item as any).model?.toLowerCase().includes(search) ||
        item.supplier?.toLowerCase().includes(search)
      )
      .slice(0, 5); // Limit to 5 suggestions

    setSearchSuggestions(matches);
    setShowSuggestions(matches.length > 0);
  };

  const handleImportPreset = async () => {
    if (importingPreset) return;
    setImportingPreset(true);
    try {
      let createdCount = 0;
      let updatedCount = 0;

      for (const item of PRESET_IMPORT_ITEMS) {
        const sku = item.sku.trim();
        const description = item.description.trim();
        const qty = Number(item.quantity) || 0;

        const category = normalizeMaybeNA(guessCategoryFromText(sku, description));
        const keyType = normalizeMaybeNA(guessKeyTypeFromSku(sku, description));
        const supplier = normalizeMaybeNA(guessSupplierFromText(sku, description));
        const make = normalizeMaybeNA(guessMakeFromText(description));

        const existing = inventory.find((i) => i.sku?.toLowerCase() === sku.toLowerCase());
        if (existing) {
          const updatePayload: any = { quantity: qty };

          if (!existing.item_name || existing.item_name.toLowerCase() === 'n/a' || existing.item_name === existing.sku) {
            updatePayload.itemName = description;
          }
          if (!existing.category || existing.category.toLowerCase() === 'n/a') {
            updatePayload.category = category;
          }
          if (!existing.supplier || existing.supplier.toLowerCase() === 'n/a') {
            updatePayload.supplier = supplier;
          }
          if (!existing.make || existing.make.toLowerCase() === 'n/a') {
            updatePayload.make = make;
          }
          if (!existing.key_type || existing.key_type.toLowerCase() === 'n/a') {
            updatePayload.keyType = keyType;
          }
          if (!(existing as any).model || String((existing as any).model).toLowerCase() === 'n/a') {
            updatePayload.model = 'n/a';
          }
          if (!existing.module || existing.module.toLowerCase() === 'n/a') {
            updatePayload.module = 'n/a';
          }

          await api.updateInventoryItem(existing.id, updatePayload);
          updatedCount += 1;
        } else {
          await api.createInventoryItem({
            itemName: description,
            sku,
            keyType,
            quantity: qty,
            cost: 0,
            supplier,
            category,
            make,
            model: 'n/a',
            module: 'n/a',
            yearFrom: null,
            yearTo: null,
            fccId: null,
            lowStockThreshold: 3,
          });
          createdCount += 1;
        }
      }

      toast({
        title: 'Import complete',
        description: `Created ${createdCount} items • Updated ${updatedCount} items`,
      });

      setImportDialogOpen(false);
      await loadInventory();
    } catch (error) {
      console.error('Import error:', error);
      toast({
        title: 'Error',
        description: 'Failed to import items',
        variant: 'destructive',
      });
    } finally {
      setImportingPreset(false);
    }
  };

  // Export to CSV
  const exportToCSV = () => {
    try {
      const headers = ['Item Name', 'SKU', 'Category', 'Make', 'Model', 'Year', 'Quantity', 'Cost', 'Total Value', 'Supplier', 'FCC ID'];
      const rows = filteredInventory.map(item => [
        item.item_name || '',
        item.sku,
        item.category || '',
        item.make || '',
        (item as any).model || '',
        item.year_from ? `${item.year_from}${item.year_to ? `-${item.year_to}` : ''}` : '',
        item.quantity,
        item.cost?.toFixed(2) || '0.00',
        ((item.quantity * (item.cost || 0)).toFixed(2)),
        item.supplier || '',
        item.fcc_id || ''
      ]);

      const csvContent = toCsv([headers, ...rows]);

      const blob = new Blob([csvContent], { type: 'text/csv' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `inventory-${new Date().toISOString().split('T')[0]}.csv`;
      a.click();
      window.URL.revokeObjectURL(url);

      toast({
        title: 'Success',
        description: 'Inventory exported to CSV',
      });
    } catch (error) {
      console.error('Export error:', error);
      toast({
        title: 'Error',
        description: 'Failed to export inventory',
        variant: 'destructive'
      });
    }
  };

  return (
    <PageShell
      title="Stock"
      subtitle={
        loading
          ? 'Loading your van…'
          : `${inventory.length} parts · ${inventoryStats.totalItems} units · ${formatCurrency(inventoryStats.totalValue)} at cost`
      }
      actions={
        <>
          {bulkEditMode && selectedItems.length > 0 ? (
            <>
              <Badge variant="secondary" className="gap-1">
                {selectedItems.length} selected
              </Badge>
              <Button
                variant="default"
                size="sm"
                onClick={() => setBulkEditDialogOpen(true)}
                className="gap-2 touch-target"
              >
                <Package className="h-4 w-4" />
                Bulk Edit
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSelectedItems([]);
                  setBulkEditMode(false);
                }}
                className="touch-target"
              >
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Popover open={moreActionsOpen} onOpenChange={setMoreActionsOpen}>
                <PopoverTrigger asChild>
                  <Button variant="outline" size="sm" className="gap-2 touch-target">
                    <MoreHorizontal className="h-4 w-4" />
                    <span className="hidden sm:inline">More Actions</span>
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-56 p-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setBulkEditMode(!bulkEditMode);
                      setSelectedItems([]);
                      setMoreActionsOpen(false);
                    }}
                    className="w-full justify-start gap-2"
                  >
                    <Package className="h-4 w-4" />
                    Bulk Edit
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => { openMovementHistory(); setMoreActionsOpen(false); }}
                    className="w-full justify-start gap-2"
                  >
                    <History className="h-4 w-4" />
                    Stock History
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => { exportToCSV(); setMoreActionsOpen(false); }}
                    className="w-full justify-start gap-2"
                    disabled={inventory.length === 0}
                  >
                    <Download className="h-4 w-4" />
                    Export CSV
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => { setCleanDialogOpen(true); setMoreActionsOpen(false); }}
                    className="w-full justify-start gap-2"
                    disabled={inventory.length === 0}
                  >
                    <Sparkles className="h-4 w-4" />
                    Clean Data
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => { setInvoiceOpen(true); setMoreActionsOpen(false); }}
                    className="w-full justify-start gap-2"
                  >
                    <FileUp className="h-4 w-4" />
                    Import Invoice
                  </Button>
                </PopoverContent>
              </Popover>
              <Button onClick={() => { resetForm(); setDialogOpen(true); }} className="hidden gap-2 md:inline-flex">
                <Plus className="h-4 w-4" />
                <span>Add part</span>
              </Button>
              <InvoiceUpload onComplete={loadInventory} open={invoiceOpen} onOpenChange={setInvoiceOpen} hideTrigger />
            </>
          )}
        </>
      }
      tabs={
        <div className="space-y-3">
          {/* Search, filters, sort */}
          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                type="search"
                aria-label="Search stock"
                placeholder="Search vehicle, SKU, FCC ID or supplier"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="h-11 bg-card pl-10"
              />
            </div>
            <InventoryFilters
              filters={filters}
              onFilterChange={(newFilters) => setFilters({ ...filters, ...newFilters })}
              onReset={clearFilters}
              suppliers={uniqueSuppliers}
              makes={uniqueMakes}
              categories={uniqueCategories}
            />
            <Select value={sortBy} onValueChange={(value: any) => setSortBy(value)}>
              <SelectTrigger className="h-11 w-auto min-w-[170px] gap-2" aria-label="Sort stock">
                <ArrowUpDown className="mr-1 h-4 w-4" aria-hidden />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="name">Name A–Z</SelectItem>
                <SelectItem value="low-stock">Low stock first</SelectItem>
                <SelectItem value="quantity-low">Fewest on hand</SelectItem>
                <SelectItem value="quantity-high">Most on hand</SelectItem>
                <SelectItem value="recently-added">Recently added</SelectItem>
                <SelectItem value="cost-high">Cost: high to low</SelectItem>
                <SelectItem value="cost-low">Cost: low to high</SelectItem>
              </SelectContent>
            </Select>
            <div className="hidden items-center border border-input lg:flex" role="group" aria-label="View">
              <Button
                variant={viewMode === 'grid' ? 'secondary' : 'ghost'}
                size="icon"
                className="h-11 w-11 rounded-none"
                aria-label="Card view"
                aria-pressed={viewMode === 'grid'}
                onClick={() => setViewMode('grid')}
              >
                <Grid3x3 className="h-4 w-4" />
              </Button>
              <Button
                variant={viewMode === 'list' ? 'secondary' : 'ghost'}
                size="icon"
                className="h-11 w-11 rounded-none"
                aria-label="Table view"
                aria-pressed={viewMode === 'list'}
                onClick={() => setViewMode('list')}
              >
                <List className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Active filters: each chip removes itself */}
          {activeFiltersCount > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {([
                ['category', 'Category', filters.category !== 'all' ? filters.category : '', 'all'],
                ['make', 'Make', filters.make !== 'all' ? filters.make : '', 'all'],
                ['supplier', 'Supplier', filters.supplier !== 'all' ? filters.supplier : '', 'all'],
                ['fccId', 'FCC ID', filters.fccId, ''],
              ] as const).filter(([, , value]) => value).map(([key, label, value, empty]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilters({ ...filters, [key]: empty })}
                  aria-label={`Remove ${label} filter: ${value}`}
                  className="inline-flex h-9 items-center gap-1.5 border border-input bg-card px-3 text-sm hover:bg-accent"
                >
                  {label}: {value}
                  <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              ))}
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                Clear all
              </Button>
            </div>
          )}

          {/* Three views of the same list; the counts are the stock summary */}
          <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as typeof activeTab)} className="w-full">
            <TabsList className="h-auto w-full justify-start gap-0 rounded-none border-b border-border bg-transparent p-0">
              {([
                ['all', 'All', stats.all, ''],
                ['reorder', 'Needs reorder', stats.reorder, 'text-warning'],
                ['out', 'Out', stats.out, 'text-destructive'],
              ] as const).map(([value, label, count, tone]) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  className="h-11 gap-2 rounded-none border-b-[3px] border-transparent px-4 font-narrow text-[15px] data-[state=active]:border-primary data-[state=active]:text-foreground data-[state=active]:bg-transparent data-[state=active]:shadow-none"
                >
                  {label}
                  <span className={`tabular-nums ${count > 0 ? tone : ''}`}>{count}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          {activeTab === 'reorder' && stats.reorder > 0 && (
            <div className="plate flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <p className="text-sm">
                <span className="font-medium">{stats.reorder} {stats.reorder === 1 ? 'part' : 'parts'} at or under their threshold</span>
                {stats.out > 0 && <span className="text-muted-foreground">, {stats.out} out</span>}
                <span className="text-muted-foreground">. Grouped by supplier, ready to order.</span>
              </p>
              <Button onClick={() => setReorderListOpen(true)} className="gap-2">
                <ShoppingCart className="h-4 w-4" aria-hidden />
                Reorder list
              </Button>
            </div>
          )}
        </div>
      }
    >
      {/* Content */}
      {loadError && <Alert variant="destructive" className="mb-4"><AlertTitle>Inventory couldn’t refresh</AlertTitle><AlertDescription>Your last loaded items are still shown. <Button variant="link" onClick={loadInventory}>Try again</Button></AlertDescription></Alert>}
      <div className="flex items-center justify-between text-sm text-muted-foreground pb-3" aria-live="polite">
        <span>{filteredInventory.length} of {inventory.length} parts</span>
        <span className="hidden sm:inline">Search by vehicle, part or supplier</span>
      </div>
      {loading ? (
        <div className="space-y-4">
          {[...Array(5)].map((_, i) => (
            <Skeleton key={i} className="h-40 rounded-sm" />
          ))}
        </div>
      ) : filteredInventory.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          {searchTerm || activeFiltersCount > 0 || activeTab !== 'all' ? (
            <>
              <AlertCircle className="h-16 w-16 text-muted-foreground mb-4" />
              <h3 className="text-lg font-medium mb-2">No items match your filters</h3>
              <p className="text-muted-foreground mb-4">Try adjusting your search or filters</p>
              <Button variant="outline" onClick={() => { setSearchTerm(''); clearFilters(); setActiveTab('all'); }} className="touch-target">
                Clear all filters
              </Button>
            </>
          ) : (
            <>
              <Package2 className="h-16 w-16 text-muted-foreground mb-4" />
              <h3 className="text-lg font-medium mb-2">No inventory items yet</h3>
              <p className="text-muted-foreground mb-4">Add your first item to get started</p>
              <Button onClick={() => { resetForm(); setDialogOpen(true); }} className="gap-2 touch-target">
                <Plus className="h-4 w-4" />
                Add Item
              </Button>
            </>
          )}
        </div>
      ) : (
        <>
          {/* Bulk Edit Mode: Select All */}
          {bulkEditMode && filteredInventory.length > 0 && (
            <div className="mb-4 p-3 bg-muted/50 rounded-lg flex items-center gap-3">
              <input
                type="checkbox"
                checked={filteredInventory.every(item => selectedItems.includes(item.id))}
                onChange={toggleSelectAll}
                className="h-5 w-5 accent-[hsl(var(--primary))]"
              />
              <span className="text-sm font-medium">
                {filteredInventory.every(item => selectedItems.includes(item.id)) ? 'Deselect All' : 'Select All'}
                {selectedItems.length > 0 && ` (${selectedItems.length} selected)`}
              </span>
            </div>
          )}

          {viewMode === 'list' && !bulkEditMode ? (
            <div className="hidden lg:block"><InventoryDataTable data={filteredInventory} showReorderNeed={activeTab === 'reorder'} onAdjust={openAdjustment} onEdit={handleEdit} onDelete={handleDelete} /></div>
          ) : null}
          <div className={`grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 ${viewMode === 'list' && !bulkEditMode ? 'lg:hidden' : ''}`}>
            {filteredInventory.map(item => (
              <div key={item.id} className="min-w-0">
                {bulkEditMode && <label className="flex items-center gap-2 py-2 text-sm"><input type="checkbox" checked={selectedItems.includes(item.id)} onChange={() => toggleItemSelection(item.id)} />Select {item.item_name || item.sku}</label>}
                <InventoryGridCard item={item} showReorderNeed={activeTab === 'reorder'} onEdit={handleEdit} onAdjust={openAdjustment} onDelete={handleDelete} />
              </div>
            ))}
          </div>
        </>
      )}

      <Dialog open={cleanDialogOpen} onOpenChange={(open) => { if (!cleaningData) setCleanDialogOpen(open); }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Clean Inventory Data</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="text-sm text-muted-foreground">
              {cleanPlan.changes.length === 0
                ? 'No cleanup needed.'
                : `Will update ${cleanPlan.changes.length} item${cleanPlan.changes.length === 1 ? '' : 's'}.`}
            </div>

            {cleanPlan.duplicateSkus.length > 0 && (
              <Alert>
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Duplicates detected</AlertTitle>
                <AlertDescription>
                  Found {cleanPlan.duplicateSkus.length} duplicate SKU{cleanPlan.duplicateSkus.length === 1 ? '' : 's'}. Cleaning will not merge duplicates.
                </AlertDescription>
              </Alert>
            )}

            {cleanPlan.changes.length > 0 && (
              <div className="border rounded-md overflow-hidden">
                <table className="w-full">
                  <thead className="bg-muted/50">
                    <tr className="text-left text-xs">
                      <th className="p-2 font-medium">SKU</th>
                      <th className="p-2 font-medium">Name</th>
                      <th className="p-2 font-medium">Fixes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cleanPlan.changes.slice(0, 8).map((c) => (
                      <tr key={c.id} className="border-t text-sm">
                        <td className="p-2 font-mono text-xs">{c.sku || '-'}</td>
                        <td className="p-2">{c.name || '-'}</td>
                        <td className="p-2 text-xs text-muted-foreground">{Object.keys(c.updates).join(', ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCleanDialogOpen(false)} disabled={cleaningData} className="touch-target">
                Cancel
              </Button>
              <Button onClick={applyCleanData} disabled={cleaningData || cleanPlan.changes.length === 0} className="touch-target">
                {cleaningData ? 'Cleaning...' : 'Apply'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Add/Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={(open) => { if (saving) return; setDialogOpen(open); if (!open) resetForm(); }}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto p-0">
          <DialogHeader className="px-5 pt-5 pb-4 border-b sm:px-6">
            <DialogTitle className="text-xl">{editingItem ? 'Edit Inventory Item' : 'Add New Inventory Item'}</DialogTitle>
            <DialogDescription>
              Enter vehicle fitment, key identifiers, stock count, and supplier details in one organized workflow.
            </DialogDescription>
          </DialogHeader>
          
          {/* Duplicate Warning Banner */}
          {!editingItem && duplicateItem && (
            <Alert variant="destructive" className="mx-5 mt-5 animate-in slide-in-from-top sm:mx-6">
              <AlertTriangle className="h-5 w-5" />
              <div className="flex-1">
                <AlertTitle>Duplicate {duplicateField === 'sku' ? 'SKU' : 'FCC ID'} Detected!</AlertTitle>
                <AlertDescription>
                  An item with this {duplicateField === 'sku' ? 'SKU' : 'FCC ID'} already exists:
                  <div className="mt-2 p-2 bg-background rounded border">
                    <p className="font-medium">{duplicateItem.item_name || 'Unnamed Item'}</p>
                    <p className="text-sm text-muted-foreground">SKU: {duplicateItem.sku}</p>
                    <p className="text-sm text-muted-foreground">Quantity: {duplicateItem.quantity}</p>
                  </div>
                </AlertDescription>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleUpdateExisting}
                className="ml-2"
              >
                Update Existing
              </Button>
            </Alert>
          )}
          
          <form onSubmit={handleSubmit} className="space-y-0">
            <div className="grid gap-5 px-5 py-5 sm:px-6">
              {/* Section 1: Vehicle Information */}
              <div className="plate space-y-4 p-4">
                <h3 className="font-narrow text-lg font-bold">
                  <span>Fits which vehicles</span>
                </h3>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="stock-field-1">Make (optional)</Label>
                    <Select value={formData.make} onValueChange={(value) => setFormData({ ...formData, make: value })}>
                      <SelectTrigger id="stock-field-1">
                        <SelectValue placeholder="Select make" />
                      </SelectTrigger>
                      <SelectContent>
                        {vehicleMakes.map(make => (
                          <SelectItem key={make} value={make}>{make}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="stock-field-2">Model (optional)</Label>
                    <Input id="stock-field-2"
                      aria-label="Model"
                      value={formData.model}
                      onChange={(e) => setFormData({ ...formData, model: e.target.value })}
                      placeholder="e.g. Civic, F-150"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="stock-field-3">Year From</Label>
                    <Select value={formData.year_from} onValueChange={(value) => setFormData({ ...formData, year_from: value })}>
                      <SelectTrigger id="stock-field-3">
                        <SelectValue placeholder="Year" />
                      </SelectTrigger>
                      <SelectContent>
                        {availableYears.map(year => (
                          <SelectItem key={year} value={year.toString()}>{year}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="stock-field-4">Year To</Label>
                    <Select value={formData.year_to} onValueChange={(value) => setFormData({ ...formData, year_to: value })}>
                      <SelectTrigger id="stock-field-4">
                        <SelectValue placeholder="Year" />
                      </SelectTrigger>
                      <SelectContent>
                        {availableYears.map(year => (
                          <SelectItem key={year} value={year.toString()}>{year}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div>
                  <Label htmlFor="stock-field-5">Item name</Label>
                  <Input id="stock-field-5"
                    aria-label="Item name"
                      value={formData.item_name}
                    onChange={(e) => setFormData({ ...formData, item_name: e.target.value })}
                    placeholder="e.g., Honda Civic 2010 Prox Key"
                    className="bg-background"
                  />
                  <p className="text-xs text-muted-foreground mt-1">Use a recognizable name. Vehicle details are optional for tools and universal parts.</p>
                </div>
              </div>

              {/* Section 2: Key Details */}
              <div className="plate space-y-4 p-4">
                <h3 className="font-narrow text-lg font-bold">
                  <span>Key details</span>
                </h3>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="stock-field-6">Category *</Label>
                    <Select value={formData.category} onValueChange={(value) => setFormData({ ...formData, category: value })}>
                      <SelectTrigger id="stock-field-6">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {keyCategories.map(cat => (
                          <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="stock-field-7">FCC ID</Label>
                    <Input id="stock-field-7"
                      aria-label="FCC ID"
                      value={formData.fcc_id}
                      onChange={(e) => {
                        const value = e.target.value;
                        setFormData({ ...formData, fcc_id: value });

                      }}
                      placeholder="e.g., KR55WK49303"
                      className={duplicateField === 'fcc_id' ? 'border-destructive' : ''}
                    />
                    {duplicateField === 'fcc_id' && duplicateItem && (
                      <p className="text-xs text-destructive mt-1">Already exists: {duplicateItem.item_name}</p>
                    )}
                  </div>
                </div>
                <div>
                  <Label htmlFor="stock-field-8">Chip Type</Label>
                  <Input id="stock-field-8"
                    aria-label="Chip type"
                      value={formData.key_type}
                    onChange={(e) => setFormData({ ...formData, key_type: e.target.value })}
                    placeholder="e.g., ID46, 4D63, MQB"
                  />
                </div>
              </div>

              {/* Section 3: Inventory Information */}
              <div className="plate space-y-4 p-4">
                <h3 className="font-narrow text-lg font-bold">
                  <span>Stock and cost</span>
                </h3>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="stock-field-9">SKU *</Label>
                    <Input id="stock-field-9"
                      aria-label="SKU"
                      value={formData.sku}
                      onChange={(e) => {
                        const value = e.target.value;
                        setFormData({ ...formData, sku: value });
                        checkForDuplicate('sku', value);
                      }}
                      required
                      placeholder="e.g., HO03-PT"
                      className={duplicateField === 'sku' ? 'border-destructive' : ''}
                    />
                    {duplicateField === 'sku' && duplicateItem && (
                      <p className="text-xs text-destructive mt-1">SKU taken</p>
                    )}
                  </div>
                  <div>
                    <Label htmlFor="stock-field-10">Supplier</Label>
                    <Select value={formData.supplier} onValueChange={(value) => setFormData({ ...formData, supplier: value })}>
                      <SelectTrigger id="stock-field-10">
                        <SelectValue placeholder="Select supplier" />
                      </SelectTrigger>
                      <SelectContent>
                        {suppliers.map(supplier => (
                          <SelectItem key={supplier} value={supplier}>{supplier}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <Label htmlFor="stock-field-11">Quantity *</Label>
                    <Input id="stock-field-11"
                      type="number"
                      aria-label="Quantity"
                      value={formData.quantity}
                      onChange={(e) => setFormData({ ...formData, quantity: e.target.value })}
                      required
                      min="0"
                    />
                  </div>
                  <div>
                    <Label htmlFor="stock-field-12">Unit Cost</Label>
                    <Input id="stock-field-12"
                      type="number"
                      step="0.01"
                      aria-label="Unit cost"
                      value={formData.cost}
                      onChange={(e) => setFormData({ ...formData, cost: e.target.value })}
                      placeholder="0.00"
                    />
                  </div>
                  <div>
                    <Label htmlFor="stock-field-13">Low Stock</Label>
                    <Input id="stock-field-13"
                      type="number"
                      aria-label="Low stock threshold"
                      value={formData.low_stock_threshold}
                      onChange={(e) => setFormData({ ...formData, low_stock_threshold: e.target.value })}
                      min="0"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="sticky bottom-0 flex gap-3 border-t bg-background/95 px-5 py-4 backdrop-blur sm:px-6">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={saving} className="flex-1 touch-target">
                Cancel
              </Button>
              <Button type="submit" className="flex-1 touch-target" disabled={saving}>
                {saving ? 'Saving…' : editingItem ? 'Update Item' : 'Add Item'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={reorderListOpen} onOpenChange={setReorderListOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Reorder list</DialogTitle>
            <DialogDescription>Grouped by supplier. Tap Receive stock when an order arrives.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={copyReorderList} className="gap-2" disabled={reorderGroups.length === 0}>
              <Copy className="h-4 w-4" aria-hidden /> Copy list
            </Button>
            <Button variant="outline" onClick={downloadReorderList} className="gap-2" disabled={reorderGroups.length === 0}>
              <Download className="h-4 w-4" aria-hidden /> Download CSV
            </Button>
          </div>
          {reorderGroups.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">Nothing is at or under its threshold. Nothing to order.</p>
          )}
          <div className="space-y-4">
            {reorderGroups.map((group) => (
              <section key={group.supplier} className="plate">
                <div className="flex items-center justify-between border-b border-border bg-muted/50 px-4 py-3">
                  <div><h3 className="font-semibold">{group.supplier}</h3><p className="text-xs text-muted-foreground">{group.items.length} item{group.items.length === 1 ? '' : 's'} · est. ${group.estimatedCost.toFixed(2)}</p></div>
                </div>
                <div className="divide-y">
                  {group.items.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-3 p-4">
                      <div className="min-w-0"><p className="font-medium truncate">{item.item_name || item.sku}</p><p className="text-xs text-muted-foreground">{item.sku || 'No SKU'} · {item.quantity} on hand · order {reorderQuantity(item)}</p></div>
                      <Button size="sm" variant="outline" onClick={() => { setReorderListOpen(false); openAdjustment(item); }}>Receive stock</Button>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!adjustingItem} onOpenChange={(open) => { if (!open && !adjustSaving) setAdjustingItem(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Adjust Stock</DialogTitle>
            <DialogDescription>{adjustingItem?.item_name || adjustingItem?.sku} · {adjustingItem?.quantity ?? 0} currently on hand</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <p id="adjust-direction" className="text-sm font-medium">Direction</p>
              <div role="group" aria-labelledby="adjust-direction" className="grid grid-cols-2 gap-2 mt-1">
                <Button type="button" aria-pressed={adjustDirection === 'add'} variant={adjustDirection === 'add' ? 'default' : 'outline'} onClick={() => { setAdjustDirection('add'); setAdjustReason('purchased'); }}>Add stock</Button>
                <Button type="button" aria-pressed={adjustDirection === 'remove'} variant={adjustDirection === 'remove' ? 'default' : 'outline'} onClick={() => { setAdjustDirection('remove'); setAdjustReason('used'); }}>Remove stock</Button>
              </div>
            </div>
            <div>
              <Label htmlFor="adjust-amount">Quantity</Label>
              <Input id="adjust-amount" type="number" min="1" step="1" value={adjustAmount} onChange={(event) => setAdjustAmount(event.target.value)} />
            </div>
            <div>
              <Label htmlFor="stock-field-14">Reason</Label>
              <Select value={adjustReason} onValueChange={setAdjustReason}>
                <SelectTrigger id="stock-field-14" aria-label="Adjustment reason"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {adjustDirection === 'add' ? <>
                    <SelectItem value="purchased">Purchased</SelectItem>
                    <SelectItem value="returned">Customer return</SelectItem>
                    <SelectItem value="correction">Count correction</SelectItem>
                  </> : <>
                    <SelectItem value="used">Used outside a job</SelectItem>
                    <SelectItem value="damaged">Damaged or lost</SelectItem>
                    <SelectItem value="correction">Count correction</SelectItem>
                  </>}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="adjust-note">Note (optional)</Label>
              <Input id="adjust-note" value={adjustNote} onChange={(event) => setAdjustNote(event.target.value)} placeholder="Invoice, supplier, or explanation" />
            </div>
            <div className="rounded-lg bg-muted p-3 text-sm">
              New quantity: <span className="font-semibold">{Math.max(0, (adjustingItem?.quantity ?? 0) + (adjustDirection === 'add' ? Number(adjustAmount || 0) : -Number(adjustAmount || 0)))}</span>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setAdjustingItem(null)} disabled={adjustSaving}>Cancel</Button>
              <Button className="flex-1" onClick={handleAdjustment} disabled={adjustSaving}>{adjustSaving ? 'Saving…' : 'Save adjustment'}</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Stock Movement History</DialogTitle>
            <DialogDescription>Purchases, corrections, job usage, and restored stock.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {movements.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No stock movements recorded yet.</p> : movements.map((movement) => (
              <div key={movement.id} className="flex items-start justify-between gap-4 rounded-lg border p-3">
                <div className="min-w-0">
                  <p className="font-medium truncate">{movement.inventoryItem.itemName || movement.inventoryItem.sku || 'Inventory item'}</p>
                  <p className="text-xs text-muted-foreground capitalize">{movement.type.replace(/_/g, ' ')} · {movement.reason || 'No note'}</p>
                  <p className="text-xs text-muted-foreground">{new Date(movement.createdAt).toLocaleString()}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className={`font-semibold tabular-nums ${movement.delta > 0 ? 'text-success' : 'text-destructive'}`}>{movement.delta > 0 ? '+' : ''}{movement.delta}</p>
                  <p className="text-xs text-muted-foreground">{movement.quantityBefore} → {movement.quantityAfter}</p>
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={importDialogOpen} onOpenChange={setImportDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Import Inventory List</DialogTitle>
          </DialogHeader>

          <div className="space-y-3">
            <div className="text-sm text-muted-foreground">
              This will add the provided list to your inventory. Unknown fields will be saved as <span className="font-medium">n/a</span>.
            </div>
            <div className="border rounded-lg max-h-64 overflow-y-auto">
              {PRESET_IMPORT_ITEMS.map((it) => (
                <div key={it.sku} className="p-3 border-b last:border-b-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium text-sm truncate">{it.sku}</div>
                      <div className="text-xs text-muted-foreground">{it.description}</div>
                    </div>
                    <Badge variant="secondary" className="shrink-0">Qty: {it.quantity}</Badge>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => setImportDialogOpen(false)}
                disabled={importingPreset}
                className="touch-target"
              >
                Cancel
              </Button>
              <Button
                onClick={handleImportPreset}
                disabled={importingPreset}
                className="gap-2 touch-target"
              >
                <RefreshCw className={`h-4 w-4 ${importingPreset ? 'animate-spin' : ''}`} />
                Import {PRESET_IMPORT_ITEMS.length} Items
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      {/* Bulk Edit Dialog */}
      <Dialog open={bulkEditDialogOpen} onOpenChange={open => { if (!bulkSaving) setBulkEditDialogOpen(open); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit {selectedItems.length} {selectedItems.length === 1 ? 'part' : 'parts'} at once</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <Alert>
              <AlertCircle className="h-4 w-4" />
              <AlertDescription className="text-sm">
                Changes will be applied to all {selectedItems.length} selected items.
              </AlertDescription>
            </Alert>

            <div>
              <Label htmlFor="bulk-action">Change counts by</Label>
              <Select 
                value={bulkEditData.action} 
                onValueChange={(value: 'add' | 'set' | 'subtract') => 
                  setBulkEditData({ ...bulkEditData, action: value })
                }
              >
                <SelectTrigger id="bulk-action">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="add">Add to current quantity</SelectItem>
                  <SelectItem value="set">Set to specific quantity</SelectItem>
                  <SelectItem value="subtract">Subtract from current</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label htmlFor="stock-field-15">Quantity {bulkEditData.action === 'add' ? '(Add)' : bulkEditData.action === 'subtract' ? '(Subtract)' : '(Set To)'}</Label>
              <Input id="stock-field-15"
                type="number"
                value={bulkEditData.quantity}
                onChange={(e) => setBulkEditData({ ...bulkEditData, quantity: e.target.value })}
                placeholder="Leave empty to skip"
                min="0"
              />
            </div>

            {bulkEditData.quantity !== '' && Number.isFinite(Number(bulkEditData.quantity)) && (
              <div className="plate max-h-48 overflow-y-auto">
                <p className="border-b border-border px-3 py-2 text-[13px] font-semibold text-muted-foreground">What will change</p>
                <ul className="divide-y divide-border text-sm">
                  {inventory.filter((item) => selectedItems.includes(item.id)).map((item) => {
                    const q = Number(bulkEditData.quantity);
                    const next = bulkEditData.action === 'add' ? item.quantity + q : bulkEditData.action === 'subtract' ? item.quantity - q : q;
                    return (
                      <li key={item.id} className="flex items-center justify-between gap-3 px-3 py-2">
                        <span className="min-w-0 truncate">{item.item_name || item.sku}</span>
                        <span className={`shrink-0 font-narrow font-semibold tabular-nums ${next < 0 ? 'text-destructive' : ''}`}>
                          {item.quantity} → {next < 0 ? 'not enough' : next}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            <div>
              <Label htmlFor="bulk-supplier">Supplier (optional)</Label>
              <Select 
                value={bulkEditData.supplier || KEEP_SUPPLIER}
                onValueChange={(value) => setBulkEditData({ ...bulkEditData, supplier: value === KEEP_SUPPLIER ? '' : value })}
              >
                <SelectTrigger id="bulk-supplier">
                  <SelectValue placeholder="Select to update supplier" />
                </SelectTrigger>
                <SelectContent>
                  {/* Radix Select throws on an empty-string item value, so "no change" uses a sentinel. */}
                  <SelectItem value={KEEP_SUPPLIER}>Don't change</SelectItem>
                  {suppliers.map(supplier => (
                    <SelectItem key={supplier} value={supplier}>{supplier}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label htmlFor="stock-field-16">Low Stock Threshold (Optional)</Label>
              <Input id="stock-field-16"
                type="number"
                value={bulkEditData.low_stock_threshold}
                onChange={(e) => setBulkEditData({ ...bulkEditData, low_stock_threshold: e.target.value })}
                placeholder="Leave empty to skip"
                min="0"
              />
            </div>

            <div className="flex gap-3 pt-4">
              <Button 
                type="button" 
                variant="outline" 
                onClick={() => setBulkEditDialogOpen(false)}
                className="flex-1"
              >
                Cancel
              </Button>
              <Button 
                onClick={handleBulkUpdate}
                className="flex-1"
                disabled={bulkSaving || (!bulkEditData.quantity && !bulkEditData.supplier && !bulkEditData.low_stock_threshold)}
              >
                Apply to {selectedItems.length} {selectedItems.length === 1 ? 'part' : 'parts'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      {confirmDialog}
    </PageShell>
  );
}
