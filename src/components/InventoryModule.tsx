import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Download,
  Edit2,
  FolderPlus,
  ImagePlus,
  Loader2,
  Package,
  Plus,
  Search,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { formatMoney, getDictionary } from '../i18n/translations';
import { Category, Language, Product, StoreSettings, Supplier } from '../types/database';
import { getSafeProductImageUrl, processProductImageFile } from '../utils/productImage';
import { downloadSafeCsv } from '../utils/security';
import { playScanBeep } from '../utils/soundAlerts';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { StockStatusIndicator } from './StockStatusIndicator';

interface InventoryModuleProps {
  lang: Language;
  settings: StoreSettings;
  products: Product[];
  categories: Category[];
  suppliers: Supplier[];
  canCreate: boolean;
  canEdit: boolean;
  canViewCost: boolean;
  canExport?: boolean;
  onSaveProduct: (input: Omit<Product, 'id' | 'created_at'> & { id?: string }) => Promise<void>;
  onDeleteProduct: (productId: string) => Promise<void>;
  onSaveCategory: (input: { name_en: string; name_sw: string; slug: string }) => Promise<Category>;
  onSaveSupplier: (input: Omit<Supplier, 'id' | 'created_at'>) => Promise<Supplier>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const CUSTOM_OPTION_VALUE = '__custom__';
const CUSTOM_UNITS_STORAGE_KEY = 'sokoledger_custom_units_v1';
const BUILTIN_UNITS = [
  'pcs',
  'kg',
  'g',
  'l',
  'ml',
  'box',
  'pack',
  'carton',
  'bag',
  'bottle',
  'dozen',
  'pair',
  'meter',
  'roll',
  'set',
];

function loadSavedCustomUnits(): string[] {
  try {
    const raw = localStorage.getItem(CUSTOM_UNITS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string')
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

function makeCategorySlug(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 72);
  return cleaned || `category-${Date.now().toString(36)}`;
}

const INPUT_CLASS =
  'w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-500';

const CUSTOM_INPUT_CLASS =
  'w-full rounded-lg border border-emerald-400 dark:border-emerald-700 bg-emerald-50/40 dark:bg-emerald-950/20 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/30';

export function InventoryModule({
  lang,
  settings,
  products,
  categories,
  suppliers,
  canCreate,
  canEdit,
  canViewCost,
  canExport = false,
  onSaveProduct,
  onDeleteProduct,
  onSaveCategory,
  onSaveSupplier,
  onNotify,
}: InventoryModuleProps) {
  const t = getDictionary(lang);
  const currency = settings.currency_code;

  const [activeTab, setActiveTab] = useState<'products' | 'categories' | 'suppliers'>('products');
  const [query, setQuery] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'in' | 'low' | 'out' | 'expiring'>('all');

  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [processingImage, setProcessingImage] = useState(false);
  const [isDraggingImage, setIsDraggingImage] = useState(false);
  const [savedCustomUnits, setSavedCustomUnits] = useState<string[]>(() => loadSavedCustomUnits());
  const [scannerTarget, setScannerTarget] = useState<'search' | 'barcode' | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const [prodForm, setProdForm] = useState({
    name_en: '',
    name_sw: '',
    sku: '',
    barcode: '',
    category_id: '',
    customCategoryName: '',
    supplier_id: '',
    customSupplierName: '',
    customSupplierPhone: '',
    buying_price: '',
    selling_price: '',
    stock_quantity: '',
    reorder_level: '5',
    unit: 'pcs',
    customUnitName: '',
    batch_number: '',
    expiry_date: '',
    image_url: '',
    imageTouched: false,
  });

  const [catForm, setCatForm] = useState({ name_en: '', name_sw: '', slug: '' });
  const [supForm, setSupForm] = useState({
    name: '',
    contact_person: '',
    phone: '',
    email: '',
    address: '',
  });

  // Close open modals on Escape key
  useEffect(() => {
    if (!productModalOpen && !categoryModalOpen && !supplierModalOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setProductModalOpen(false);
        setCategoryModalOpen(false);
        setSupplierModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [productModalOpen, categoryModalOpen, supplierModalOpen]);

  // Discover any custom units already stored on products and cache them locally
  useEffect(() => {
    const discovered = products.map((p) => (p.unit ?? '').trim()).filter(Boolean);
    if (discovered.length === 0) return;
    setSavedCustomUnits((prev) => {
      const seen = new Set(prev.map((u) => u.toLowerCase()));
      let changed = false;
      const next = [...prev];
      for (const u of discovered) {
        const lower = u.toLowerCase();
        const isBuiltin = BUILTIN_UNITS.some((b) => b.toLowerCase() === lower);
        if (!isBuiltin && !seen.has(lower)) {
          seen.add(lower);
          next.push(u);
          changed = true;
        }
      }
      if (changed) {
        try {
          localStorage.setItem(CUSTOM_UNITS_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore storage errors
        }
      }
      return changed ? next : prev;
    });
  }, [products]);

  const unitOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    const addUnit = (raw: string | undefined) => {
      const val = (raw ?? '').trim();
      if (!val) return;
      const lower = val.toLowerCase();
      if (seen.has(lower)) return;
      seen.add(lower);
      list.push(val);
    };
    for (const u of BUILTIN_UNITS) addUnit(u);
    for (const p of products) addUnit(p.unit);
    for (const u of savedCustomUnits) addUnit(u);
    return list;
  }, [products, savedCustomUnits]);

  const persistCustomUnit = (unit: string) => {
    const trimmed = unit.trim();
    if (!trimmed) return;
    setSavedCustomUnits((prev) => {
      const lower = trimmed.toLowerCase();
      if (
        BUILTIN_UNITS.some((b) => b.toLowerCase() === lower) ||
        prev.some((u) => u.toLowerCase() === lower)
      ) {
        return prev;
      }
      const next = [...prev, trimmed];
      try {
        localStorage.setItem(CUSTOM_UNITS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const summary = useMemo(() => {
    const active = products.filter((p) => p.is_active);
    const costValue = active.reduce((s, p) => s + Number(p.buying_price) * Number(p.stock_quantity), 0);
    const retailValue = active.reduce((s, p) => s + Number(p.selling_price) * Number(p.stock_quantity), 0);
    const lowOrOut = active.filter((p) => p.stock_quantity <= p.reorder_level).length;
    return { count: active.length, costValue, retailValue, lowOrOut };
  }, [products]);

  const getExpiryState = (expiryDate?: string | null): 'expired' | 'soon' | 'ok' => {
    if (!expiryDate) return 'ok';
    const expTime = new Date(`${expiryDate}T23:59:59`).getTime();
    const now = Date.now();
    if (expTime < now) return 'expired';
    if (expTime - now <= 30 * 24 * 60 * 60 * 1000) return 'soon';
    return 'ok';
  };

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((p) => {
      if (stockFilter === 'out' && p.stock_quantity > 0) return false;
      if (stockFilter === 'low' && (p.stock_quantity <= 0 || p.stock_quantity > p.reorder_level)) return false;
      if (stockFilter === 'in' && p.stock_quantity <= p.reorder_level) return false;
      if (stockFilter === 'expiring' && getExpiryState(p.expiry_date) === 'ok') return false;
      if (!q) return true;
      return (
        p.name_en.toLowerCase().includes(q) ||
        p.name_sw.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        (p.batch_number?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [products, query, stockFilter]);

  const handleExportCsv = () => {
    const headers = [
      'SKU',
      'Barcode',
      'Name (EN)',
      'Name (SW)',
      ...(canViewCost ? ['Buying Price'] : []),
      'Selling Price',
      'Stock Qty',
      'Reorder Level',
      'Unit',
      'Batch #',
      'Expiry Date',
    ];
    const rows = filteredProducts.map((p) => [
      p.sku,
      p.barcode,
      p.name_en,
      p.name_sw,
      ...(canViewCost ? [p.buying_price] : []),
      p.selling_price,
      p.stock_quantity,
      p.reorder_level,
      p.unit,
      p.batch_number ?? '',
      p.expiry_date ?? '',
    ]);
    downloadSafeCsv(`inventory-${new Date().toISOString().slice(0, 10)}`, headers, rows);
  };

  const openAddProduct = () => {
    setEditingProduct(null);
    setProdForm({
      name_en: '',
      name_sw: '',
      sku: `SKU-${Math.floor(1000 + Math.random() * 9000)}`,
      barcode: '',
      category_id: categories[0]?.id ?? '',
      customCategoryName: '',
      supplier_id: '',
      customSupplierName: '',
      customSupplierPhone: '',
      buying_price: '',
      selling_price: '',
      stock_quantity: '',
      reorder_level: '5',
      unit: 'pcs',
      customUnitName: '',
      batch_number: '',
      expiry_date: '',
      image_url: '',
      imageTouched: false,
    });
    setProcessingImage(false);
    setIsDraggingImage(false);
    setProductModalOpen(true);
  };

  const openEditProduct = (prod: Product) => {
    setEditingProduct(prod);
    setProdForm({
      name_en: prod.name_en,
      name_sw: prod.name_sw,
      sku: prod.sku,
      barcode: prod.barcode,
      category_id: prod.category_id || '',
      customCategoryName: '',
      supplier_id: prod.supplier_id ?? '',
      customSupplierName: '',
      customSupplierPhone: '',
      buying_price: prod.buying_price ? String(prod.buying_price) : '',
      selling_price: prod.selling_price ? String(prod.selling_price) : '',
      stock_quantity: prod.stock_quantity ? String(prod.stock_quantity) : '0',
      reorder_level: String(prod.reorder_level ?? 0),
      unit: prod.unit || 'pcs',
      customUnitName: '',
      batch_number: prod.batch_number ?? '',
      expiry_date: prod.expiry_date ?? '',
      image_url: getSafeProductImageUrl(prod.image_url),
      imageTouched: false,
    });
    setProcessingImage(false);
    setIsDraggingImage(false);
    setProductModalOpen(true);
  };

  const handleProductImageSelect = async (file: File | undefined) => {
    if (!file) return;
    setProcessingImage(true);
    try {
      const optimized = await processProductImageFile(file);
      setProdForm((prev) => ({
        ...prev,
        image_url: optimized,
        imageTouched: true,
      }));
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      onNotify(
        'error',
        code === 'TOO_LARGE_AFTER_COMPRESS'
          ? t.inventory.photoTooLargeError
          : t.inventory.photoInvalidError
      );
    } finally {
      setProcessingImage(false);
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawEn = prodForm.name_en.trim();
    const rawSw = prodForm.name_sw.trim();
    const finalNameEn = rawEn || rawSw;
    const finalNameSw = rawSw || rawEn;
    if (!finalNameEn || !prodForm.sku.trim()) {
      onNotify('error', t.inventory.nameRequiredError);
      return;
    }

    const isCustomCategory = prodForm.category_id === CUSTOM_OPTION_VALUE;
    const isCustomSupplier = prodForm.supplier_id === CUSTOM_OPTION_VALUE;
    const isCustomUnit = prodForm.unit === CUSTOM_OPTION_VALUE;

    if (isCustomCategory && !prodForm.customCategoryName.trim()) {
      onNotify('error', t.common.required);
      return;
    }
    if (isCustomSupplier && !prodForm.customSupplierName.trim()) {
      onNotify('error', t.common.required);
      return;
    }
    if (isCustomUnit && !prodForm.customUnitName.trim()) {
      onNotify('error', t.common.required);
      return;
    }

    setSaving(true);
    try {
      // 1) Resolve or auto-create Category so it appears in the dropdown permanently
      let resolvedCategoryId = isCustomCategory ? '' : prodForm.category_id;
      if (isCustomCategory) {
        const typedCat = prodForm.customCategoryName.trim();
        const lower = typedCat.toLowerCase();
        const existingCat = categories.find(
          (c) => c.name_en.trim().toLowerCase() === lower || c.name_sw.trim().toLowerCase() === lower
        );
        if (existingCat) {
          resolvedCategoryId = existingCat.id;
        } else {
          const createdCat = await onSaveCategory({
            name_en: typedCat,
            name_sw: typedCat,
            slug: makeCategorySlug(typedCat),
          });
          resolvedCategoryId = createdCat.id;
        }
      }

      // 2) Resolve or auto-create Supplier so it appears in the dropdown permanently
      let resolvedSupplierId: string | null = isCustomSupplier
        ? null
        : prodForm.supplier_id || null;
      if (isCustomSupplier) {
        const typedSup = prodForm.customSupplierName.trim();
        const lower = typedSup.toLowerCase();
        const existingSup = suppliers.find((s) => s.name.trim().toLowerCase() === lower);
        if (existingSup) {
          resolvedSupplierId = existingSup.id;
        } else {
          const createdSup = await onSaveSupplier({
            name: typedSup,
            contact_person: '',
            phone: prodForm.customSupplierPhone.trim(),
            email: '',
            address: '',
          });
          resolvedSupplierId = createdSup.id;
        }
      }

      // 3) Resolve & cache custom Unit so it appears in the dropdown next time
      const resolvedUnit = (isCustomUnit ? prodForm.customUnitName : prodForm.unit).trim() || 'pcs';
      if (isCustomUnit) {
        persistCustomUnit(resolvedUnit);
      }

      await onSaveProduct({
        id: editingProduct?.id,
        name_en: finalNameEn,
        name_sw: finalNameSw,
        sku: prodForm.sku.trim(),
        barcode: prodForm.barcode.trim(),
        category_id: resolvedCategoryId,
        supplier_id: resolvedSupplierId,
        buying_price: Math.max(0, Number(prodForm.buying_price) || 0),
        selling_price: Math.max(0, Number(prodForm.selling_price) || 0),
        stock_quantity: Math.max(0, Math.round(Number(prodForm.stock_quantity) || 0)),
        reorder_level: Math.max(0, Math.round(Number(prodForm.reorder_level) || 0)),
        unit: resolvedUnit,
        batch_number: prodForm.batch_number.trim(),
        expiry_date: prodForm.expiry_date.trim() || null,
        has_image: editingProduct?.has_image,
        image_updated_at: editingProduct?.image_updated_at,
        ...(prodForm.imageTouched ? { image_url: prodForm.image_url } : {}),
        is_active: true,
      });
      setProductModalOpen(false);
      onNotify('success', t.inventory.productSaved);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProduct = async (productId: string) => {
    try {
      await onDeleteProduct(productId);
      onNotify('success', t.inventory.productDeleted);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawEn = catForm.name_en.trim();
    const rawSw = catForm.name_sw.trim();
    const finalEn = rawEn || rawSw;
    const finalSw = rawSw || rawEn;
    if (!finalEn) return;
    setSaving(true);
    try {
      const slug = catForm.slug.trim() ? makeCategorySlug(catForm.slug) : makeCategorySlug(finalEn);
      await onSaveCategory({
        name_en: finalEn,
        name_sw: finalSw,
        slug,
      });
      setCatForm({ name_en: '', name_sw: '', slug: '' });
      setCategoryModalOpen(false);
      onNotify('success', t.inventory.categorySaved);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supForm.name.trim()) return;
    setSaving(true);
    try {
      await onSaveSupplier({
        name: supForm.name.trim(),
        contact_person: supForm.contact_person.trim(),
        phone: supForm.phone.trim(),
        email: supForm.email.trim(),
        address: supForm.address.trim(),
      });
      setSupForm({ name: '', contact_person: '', phone: '', email: '', address: '' });
      setSupplierModalOpen(false);
      onNotify('success', t.inventory.supplierSaved);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setSaving(false);
    }
  };

  const isCustomCategorySelected = prodForm.category_id === CUSTOM_OPTION_VALUE;
  const isCustomSupplierSelected = prodForm.supplier_id === CUSTOM_OPTION_VALUE;
  const isCustomUnitSelected = prodForm.unit === CUSTOM_OPTION_VALUE;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            {t.inventory.title}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {t.inventory.subtitle}
          </p>
        </div>

        <div className="flex items-center gap-2 self-start">
          {canExport && activeTab === 'products' && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t.inventory.exportCsv}</span>
            </button>
          )}
          {canCreate && activeTab === 'products' && (
            <button
              type="button"
              onClick={openAddProduct}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>{t.inventory.addProduct}</span>
            </button>
          )}
          {canCreate && activeTab === 'categories' && (
            <button
              type="button"
              onClick={() => setCategoryModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors whitespace-nowrap"
            >
              <FolderPlus className="h-4 w-4" />
              <span>{t.inventory.addCategory}</span>
            </button>
          )}
          {canCreate && activeTab === 'suppliers' && (
            <button
              type="button"
              onClick={() => setSupplierModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors whitespace-nowrap"
            >
              <Truck className="h-4 w-4" />
              <span>{t.inventory.addSupplier}</span>
            </button>
          )}
        </div>
      </div>

      {/* Valuation KPIs */}
      <div
        className={`grid grid-cols-1 sm:grid-cols-2 ${
          canViewCost ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
        } gap-4`}
      >
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t.inventory.totalSkus}
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
            {summary.count}
          </div>
        </div>
        {canViewCost && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {t.inventory.inventoryValue}
            </div>
            <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
              {formatMoney(summary.costValue, currency)}
            </div>
          </div>
        )}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t.inventory.retailValue}
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-2">
            {formatMoney(summary.retailValue, currency)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t.inventory.lowOrOut}
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-2">
            {summary.lowOrOut}
          </div>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
        {(
          [
            { id: 'products', label: t.inventory.tabProducts },
            { id: 'categories', label: t.inventory.tabCategories },
            { id: 'suppliers', label: t.inventory.tabSuppliers },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'products' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex flex-1 items-center gap-2">
              <div className="relative flex-1">
                <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t.inventory.searchPlaceholder}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-4 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <button
                type="button"
                onClick={() => setScannerTarget('search')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors shrink-0"
                title={t.scanner.title}
              >
                <Camera className="h-4 w-4" />
                <span>{t.scanner.scanBtn}</span>
              </button>
            </div>
            <select
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value as 'all' | 'in' | 'low' | 'out' | 'expiring')}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
            >
              <option value="all">{t.inventory.allStatus}</option>
              <option value="in">{t.pos.inStock}</option>
              <option value="low">{t.pos.lowStock}</option>
              <option value="out">{t.pos.outOfStock}</option>
              <option value="expiring">{t.inventory.filterExpiring}</option>
            </select>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">{t.pos.item}</th>
                    <th className="py-3 px-4">{t.inventory.category}</th>
                    {canViewCost && (
                      <th className="py-3 px-4 text-right">{t.inventory.buyingPrice}</th>
                    )}
                    <th className="py-3 px-4 text-right">{t.inventory.sellingPrice}</th>
                    {canViewCost && (
                      <th className="py-3 px-4 text-right">{t.inventory.margin}</th>
                    )}
                    <th className="py-3 px-4 text-right">{t.inventory.stockQty}</th>
                    <th className="py-3 px-4">{t.inventory.status}</th>
                    {canEdit && (
                      <th className="py-3 px-4 text-right">{t.inventory.actions}</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {filteredProducts.map((prod) => {
                    const cat = categories.find((c) => c.id === prod.category_id);
                    const sup = suppliers.find((s) => s.id === prod.supplier_id);
                    const expState = getExpiryState(prod.expiry_date);
                    const marginPct =
                      prod.selling_price > 0
                        ? Math.round(((prod.selling_price - prod.buying_price) / prod.selling_price) * 100)
                        : 0;
                    return (
                      <tr key={prod.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="h-11 w-11 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden flex items-center justify-center shrink-0">
                              {getSafeProductImageUrl(prod.image_url) ? (
                                <img
                                  src={getSafeProductImageUrl(prod.image_url)}
                                  alt={lang === 'sw' ? prod.name_sw : prod.name_en}
                                  className="h-full w-full object-contain p-0.5"
                                  loading="lazy"
                                />
                              ) : (
                                <Package className="h-4 w-4 text-slate-300 dark:text-slate-600" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                                {lang === 'sw' ? prod.name_sw : prod.name_en}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                                {prod.sku}
                                {prod.barcode ? ` · ${prod.barcode}` : ''}
                                {prod.batch_number ? ` · ${prod.batch_number}` : ''}
                                {sup ? ` · ${sup.name}` : ''}
                              </div>
                          {prod.expiry_date && (
                            <div
                              className={`text-[11px] font-medium mt-0.5 ${
                                expState === 'expired'
                                  ? 'text-red-600 dark:text-red-400'
                                  : expState === 'soon'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-slate-400'
                              }`}
                            >
                              {expState === 'expired'
                                ? `${t.inventory.expired}: ${prod.expiry_date}`
                                : expState === 'soon'
                                  ? `${t.inventory.expiringSoon}: ${prod.expiry_date}`
                                  : prod.expiry_date}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                          {cat ? (lang === 'sw' ? cat.name_sw : cat.name_en) : '—'}
                        </td>
                        {canViewCost && (
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                            {formatMoney(prod.buying_price, currency)}
                          </td>
                        )}
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {formatMoney(prod.selling_price, currency)}
                        </td>
                        {canViewCost && (
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-emerald-700 dark:text-emerald-400">
                            {marginPct}%
                          </td>
                        )}
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {prod.stock_quantity} <span className="text-xs text-slate-400">{prod.unit}</span>
                        </td>
                        <td className="py-3 px-4">
                          <StockStatusIndicator
                            stockQuantity={prod.stock_quantity}
                            reorderLevel={prod.reorder_level}
                            lang={lang}
                          />
                        </td>
                        {canEdit && (
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openEditProduct(prod)}
                              className="inline-flex items-center justify-center rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 mr-1"
                              aria-label={t.common.edit}
                            >
                              <Edit2 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteProduct(prod.id)}
                              className="inline-flex items-center justify-center rounded-md p-1.5 text-slate-500 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600"
                              aria-label={t.common.delete}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  {filteredProducts.length === 0 && (
                    <tr>
                      <td
                        colSpan={5 + (canViewCost ? 2 : 0) + (canEdit ? 1 : 0)}
                        className="py-10 text-center text-sm text-slate-500"
                      >
                        {t.inventory.noProducts}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'categories' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">{t.inventory.categoryNameEn}</th>
                  <th className="py-3 px-4">{t.inventory.categoryNameSw}</th>
                  <th className="py-3 px-4">{t.inventory.categorySlug}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {categories.map((cat) => (
                  <tr key={cat.id}>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">{cat.name_en}</td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{cat.name_sw}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500">{cat.slug}</td>
                  </tr>
                ))}
                {categories.length === 0 && (
                  <tr>
                    <td colSpan={3} className="py-10 text-center text-sm text-slate-500">
                      {t.inventory.noCategories}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'suppliers' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">{t.inventory.supplierName}</th>
                  <th className="py-3 px-4">{t.inventory.contactPerson}</th>
                  <th className="py-3 px-4">{t.inventory.phone}</th>
                  <th className="py-3 px-4">{t.inventory.email}</th>
                  <th className="py-3 px-4">{t.inventory.address}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {suppliers.map((sup) => (
                  <tr key={sup.id}>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">{sup.name}</td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{sup.contact_person || '—'}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">{sup.phone || '—'}</td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">{sup.email || '—'}</td>
                    <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400">{sup.address || '—'}</td>
                  </tr>
                ))}
                {suppliers.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-sm text-slate-500">
                      {t.inventory.noSuppliers}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Product Modal */}
      {productModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setProductModalOpen(false);
          }}
        >
          <div className="w-full max-w-xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {editingProduct ? t.inventory.editProduct : t.inventory.addProduct}
              </h3>
              <button
                type="button"
                onClick={() => setProductModalOpen(false)}
                aria-label={t.common.close}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveProduct} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              {/* Product Photo Upload */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                    {t.inventory.photoLabel}
                  </span>
                  <span className="text-[11px] text-slate-400 dark:text-slate-500">
                    {t.inventory.photoOptional}
                  </span>
                </div>
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    void handleProductImageSelect(file);
                  }}
                />
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingImage(true);
                  }}
                  onDragLeave={() => setIsDraggingImage(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDraggingImage(false);
                    const file = e.dataTransfer.files?.[0];
                    void handleProductImageSelect(file);
                  }}
                  className={`rounded-xl border border-dashed p-3 transition-colors ${
                    isDraggingImage
                      ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                      : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3.5">
                    <button
                      type="button"
                      onClick={() => imageInputRef.current?.click()}
                      disabled={processingImage}
                      className="h-24 w-24 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden flex items-center justify-center shrink-0 hover:border-emerald-500 transition-colors"
                      aria-label={prodForm.image_url ? t.inventory.photoChange : t.inventory.photoUpload}
                    >
                      {processingImage ? (
                        <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
                      ) : getSafeProductImageUrl(prodForm.image_url) ? (
                        <img
                          src={getSafeProductImageUrl(prodForm.image_url)}
                          alt={prodForm.name_sw || prodForm.name_en || t.inventory.photoLabel}
                          className="h-full w-full object-contain p-1"
                        />
                      ) : (
                        <ImagePlus className="h-7 w-7 text-slate-300 dark:text-slate-600" />
                      )}
                    </button>

                    <div className="flex-1 min-w-0 space-y-2">
                      <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                        {processingImage ? t.inventory.photoProcessing : t.inventory.photoDropHint}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => imageInputRef.current?.click()}
                          disabled={processingImage}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors disabled:opacity-60"
                        >
                          <ImagePlus className="h-3.5 w-3.5" />
                          <span>
                            {prodForm.image_url ? t.inventory.photoChange : t.inventory.photoUpload}
                          </span>
                        </button>
                        {prodForm.image_url && (
                          <button
                            type="button"
                            disabled={processingImage}
                            onClick={() =>
                              setProdForm((prev) => ({
                                ...prev,
                                image_url: '',
                                imageTouched: true,
                              }))
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-950/40 px-2.5 py-1.5 text-xs font-semibold text-red-600 dark:text-red-400 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>{t.inventory.photoRemove}</span>
                          </button>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 dark:text-slate-500">
                        {t.inventory.photoHint}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {t.inventory.nameEn}
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={prodForm.name_en}
                    onChange={(e) => setProdForm({ ...prodForm, name_en: e.target.value })}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {t.inventory.nameSw}
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={prodForm.name_sw}
                    onChange={(e) => setProdForm({ ...prodForm, name_sw: e.target.value })}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {t.inventory.sku}
                  </label>
                  <input
                    required
                    type="text"
                    maxLength={64}
                    value={prodForm.sku}
                    onChange={(e) => setProdForm({ ...prodForm, sku: e.target.value })}
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {t.inventory.barcode}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={64}
                      value={prodForm.barcode}
                      onChange={(e) => setProdForm({ ...prodForm, barcode: e.target.value })}
                      className={`${INPUT_CLASS} font-mono flex-1`}
                    />
                    <button
                      type="button"
                      onClick={() => setScannerTarget('barcode')}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-2.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors shrink-0"
                      title={t.scanner.title}
                    >
                      <Camera className="h-4 w-4" />
                      <span>{t.scanner.scanBtn}</span>
                    </button>
                  </div>
                </div>

                {/* Category Select with Inline Custom Add */}
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {t.inventory.category}
                  </label>
                  <select
                    value={prodForm.category_id}
                    onChange={(e) =>
                      setProdForm({
                        ...prodForm,
                        category_id: e.target.value,
                        customCategoryName:
                          e.target.value === CUSTOM_OPTION_VALUE ? prodForm.customCategoryName : '',
                      })
                    }
                    className={INPUT_CLASS}
                  >
                    <option value="">{t.inventory.selectCategory}</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {lang === 'sw' ? cat.name_sw : cat.name_en}
                      </option>
                    ))}
                    <option value={CUSTOM_OPTION_VALUE}>{t.inventory.addCustomCategory}</option>
                  </select>
                </div>

                {/* Supplier Select with Inline Custom Add */}
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {t.inventory.supplier}
                  </label>
                  <select
                    value={prodForm.supplier_id}
                    onChange={(e) =>
                      setProdForm({
                        ...prodForm,
                        supplier_id: e.target.value,
                        customSupplierName:
                          e.target.value === CUSTOM_OPTION_VALUE ? prodForm.customSupplierName : '',
                        customSupplierPhone:
                          e.target.value === CUSTOM_OPTION_VALUE ? prodForm.customSupplierPhone : '',
                      })
                    }
                    className={INPUT_CLASS}
                  >
                    <option value="">{t.inventory.selectSupplier}</option>
                    {suppliers.map((sup) => (
                      <option key={sup.id} value={sup.id}>
                        {sup.name}
                      </option>
                    ))}
                    <option value={CUSTOM_OPTION_VALUE}>{t.inventory.addCustomSupplier}</option>
                  </select>
                </div>

                {/* Inline New Category Input */}
                {isCustomCategorySelected && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-emerald-700 dark:text-emerald-400 mb-1">
                      {t.inventory.addCategory}
                    </label>
                    <input
                      required
                      autoFocus
                      type="text"
                      maxLength={80}
                      value={prodForm.customCategoryName}
                      onChange={(e) =>
                        setProdForm({ ...prodForm, customCategoryName: e.target.value })
                      }
                      placeholder={t.inventory.customCategoryPlaceholder}
                      className={CUSTOM_INPUT_CLASS}
                    />
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-1">
                      {t.inventory.customCategoryAddedHint}
                    </p>
                  </div>
                )}

                {/* Inline New Supplier Inputs */}
                {isCustomSupplierSelected && (
                  <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-emerald-700 dark:text-emerald-400 mb-1">
                        {t.inventory.supplierName}
                      </label>
                      <input
                        required
                        autoFocus
                        type="text"
                        maxLength={120}
                        value={prodForm.customSupplierName}
                        onChange={(e) =>
                          setProdForm({ ...prodForm, customSupplierName: e.target.value })
                        }
                        placeholder={t.inventory.customSupplierPlaceholder}
                        className={CUSTOM_INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-700 dark:text-emerald-400 mb-1">
                        {t.inventory.phone}
                      </label>
                      <input
                        type="tel"
                        maxLength={40}
                        value={prodForm.customSupplierPhone}
                        onChange={(e) =>
                          setProdForm({ ...prodForm, customSupplierPhone: e.target.value })
                        }
                        placeholder={t.inventory.customSupplierPhonePlaceholder}
                        className={`${CUSTOM_INPUT_CLASS} font-mono`}
                      />
                    </div>
                    <p className="sm:col-span-2 text-[11px] text-emerald-700 dark:text-emerald-400 -mt-1">
                      {t.inventory.customSupplierAddedHint}
                    </p>
                  </div>
                )}

                {canViewCost && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      {t.inventory.buyingPrice} ({currency})
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      placeholder="0"
                      value={prodForm.buying_price}
                      onChange={(e) => setProdForm({ ...prodForm, buying_price: e.target.value })}
                      className={`${INPUT_CLASS} font-mono tabular-nums`}
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {t.inventory.sellingPrice} ({currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="0"
                    value={prodForm.selling_price}
                    onChange={(e) => setProdForm({ ...prodForm, selling_price: e.target.value })}
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {t.inventory.stockQty}
                  </label>
                  <input
                    type="number"
                    min={0}
                    placeholder="0"
                    value={prodForm.stock_quantity}
                    onChange={(e) => setProdForm({ ...prodForm, stock_quantity: e.target.value })}
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {t.inventory.reorderLevel}
                  </label>
                  <input
                    type="number"
                    min={0}
                    placeholder="5"
                    value={prodForm.reorder_level}
                    onChange={(e) => setProdForm({ ...prodForm, reorder_level: e.target.value })}
                    className={`${INPUT_CLASS} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {t.inventory.batchNumber}
                  </label>
                  <input
                    type="text"
                    maxLength={64}
                    value={prodForm.batch_number}
                    onChange={(e) => setProdForm({ ...prodForm, batch_number: e.target.value })}
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {t.inventory.expiryDate}
                  </label>
                  <div className="relative">
                    <input
                      type="date"
                      value={prodForm.expiry_date}
                      onChange={(e) => setProdForm({ ...prodForm, expiry_date: e.target.value })}
                      className={`${INPUT_CLASS} ${prodForm.expiry_date ? 'pr-8' : ''}`}
                    />
                    {prodForm.expiry_date && (
                      <button
                        type="button"
                        onClick={() => setProdForm({ ...prodForm, expiry_date: '' })}
                        aria-label={t.inventory.clearDate}
                        title={t.inventory.clearDate}
                        className="absolute right-8 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Unit Select with Inline Custom Add */}
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {t.inventory.unit}
                  </label>
                  <select
                    value={prodForm.unit}
                    onChange={(e) =>
                      setProdForm({
                        ...prodForm,
                        unit: e.target.value,
                        customUnitName:
                          e.target.value === CUSTOM_OPTION_VALUE ? prodForm.customUnitName : '',
                      })
                    }
                    className={INPUT_CLASS}
                  >
                    {unitOptions.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                    <option value={CUSTOM_OPTION_VALUE}>{t.inventory.addCustomUnit}</option>
                  </select>
                  {isCustomUnitSelected && (
                    <div className="mt-2">
                      <input
                        required
                        autoFocus
                        type="text"
                        maxLength={32}
                        value={prodForm.customUnitName}
                        onChange={(e) => setProdForm({ ...prodForm, customUnitName: e.target.value })}
                        placeholder={t.inventory.customUnitPlaceholder}
                        className={CUSTOM_INPUT_CLASS}
                      />
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-1">
                        {t.inventory.customUnitAddedHint}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setProductModalOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={saving || processingImage}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {t.inventory.saveProduct}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Category Modal */}
      {categoryModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCategoryModalOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.inventory.addCategory}
              </h3>
              <button
                type="button"
                onClick={() => setCategoryModalOpen(false)}
                aria-label={t.common.close}
              >
                <X className="h-4 w-4 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200" />
              </button>
            </div>
            <form onSubmit={handleSaveCategory} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t.inventory.categoryNameEn}
                </label>
                <input
                  required
                  type="text"
                  maxLength={80}
                  value={catForm.name_en}
                  onChange={(e) => setCatForm({ ...catForm, name_en: e.target.value })}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t.inventory.categoryNameSw}
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={catForm.name_sw}
                  onChange={(e) => setCatForm({ ...catForm, name_sw: e.target.value })}
                  className={INPUT_CLASS}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCategoryModalOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {t.common.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Supplier Modal */}
      {supplierModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSupplierModalOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.inventory.addSupplier}
              </h3>
              <button
                type="button"
                onClick={() => setSupplierModalOpen(false)}
                aria-label={t.common.close}
              >
                <X className="h-4 w-4 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200" />
              </button>
            </div>
            <form onSubmit={handleSaveSupplier} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t.inventory.supplierName}
                </label>
                <input
                  required
                  type="text"
                  maxLength={120}
                  value={supForm.name}
                  onChange={(e) => setSupForm({ ...supForm, name: e.target.value })}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t.inventory.contactPerson}
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={supForm.contact_person}
                  onChange={(e) => setSupForm({ ...supForm, contact_person: e.target.value })}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t.inventory.phone}
                </label>
                <input
                  type="tel"
                  maxLength={40}
                  value={supForm.phone}
                  onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })}
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t.inventory.email}
                </label>
                <input
                  type="email"
                  maxLength={160}
                  value={supForm.email}
                  onChange={(e) => setSupForm({ ...supForm, email: e.target.value })}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t.inventory.address}
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={supForm.address}
                  onChange={(e) => setSupForm({ ...supForm, address: e.target.value })}
                  className={INPUT_CLASS}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSupplierModalOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {t.common.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <BarcodeScannerModal
        open={scannerTarget !== null}
        lang={lang}
        onClose={() => setScannerTarget(null)}
        onDetected={(code) => {
          playScanBeep();
          if (scannerTarget === 'barcode') {
            setProdForm((prev) => ({ ...prev, barcode: code.slice(0, 64) }));
          } else {
            setQuery(code);
          }
        }}
      />
    </div>
  );
}
