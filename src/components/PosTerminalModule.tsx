import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Minus,
  Package,
  PauseCircle,
  Plus,
  Search,
  ShoppingCart,
  Smartphone,
  Trash2,
  UserCheck,
  UserPlus,
  WalletCards,
  X,
} from 'lucide-react';
import { SELCOM_ACCOUNT_NAME, SELCOM_LIPA_NUMBER } from '../constants/payment';
import { formatMoney, getDictionary } from '../i18n/translations';
import {
  CartItem,
  Category,
  CheckoutPayload,
  Customer,
  HeldCart,
  Language,
  PaymentMethod,
  Product,
  Sale,
  SaleItem,
  StaffUser,
  StoreSettings,
} from '../types/database';
import { getSafeProductImageUrl } from '../utils/productImage';
import { playScanBeep } from '../utils/soundAlerts';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { ReceiptModal } from './ReceiptModal';
import { StockStatusIndicator } from './StockStatusIndicator';

interface PosTerminalModuleProps {
  lang: Language;
  settings: StoreSettings;
  categories: Category[];
  products: Product[];
  customers: Customer[];
  currentStaff: StaffUser;
  canDiscount: boolean;
  canCreditSale: boolean;
  canCreateCustomer?: boolean;
  onCompleteSale: (payload: CheckoutPayload) => Promise<{ sale: Sale; items: SaleItem[] }>;
  onSaveCustomer?: (input: Omit<Customer, 'id' | 'created_at'>) => Promise<Customer>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function PosTerminalModule({
  lang,
  settings,
  categories,
  products,
  customers,
  currentStaff,
  canDiscount,
  canCreditSale,
  canCreateCustomer = false,
  onCompleteSale,
  onSaveCustomer,
  onNotify,
}: PosTerminalModuleProps) {
  const t = getDictionary(lang);
  const currency = settings.currency_code;

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [heldCarts, setHeldCarts] = useState<HeldCart[]>([]);
  const [showHeldPanel, setShowHeldPanel] = useState(false);
  const [cartDiscount, setCartDiscount] = useState<number>(0);
  const [customerId, setCustomerId] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('mobile_money');
  const [customAmountPaid, setCustomAmountPaid] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [quickCustomerOpen, setQuickCustomerOpen] = useState(false);
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [newCustomerForm, setNewCustomerForm] = useState({
    full_name: '',
    phone: '',
    credit_limit: '',
  });

  const [completedReceipt, setCompletedReceipt] = useState<{
    sale: Sale;
    items: SaleItem[];
    customer?: Customer;
  } | null>(null);

  const activeProducts = useMemo(() => products.filter((p) => p.is_active), [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeProducts.filter((prod) => {
      const matchesCat = selectedCategoryId === 'all' || prod.category_id === selectedCategoryId;
      if (!matchesCat) return false;
      if (!q) return true;
      return (
        prod.name_en.toLowerCase().includes(q) ||
        prod.name_sw.toLowerCase().includes(q) ||
        prod.sku.toLowerCase().includes(q) ||
        prod.barcode.toLowerCase().includes(q)
      );
    });
  }, [activeProducts, selectedCategoryId, searchQuery]);

  const addToCart = (product: Product) => {
    if (product.stock_quantity <= 0) return;
    setCart((prev) => {
      const existing = prev.find((item) => item.product.id === product.id);
      if (existing) {
        if (existing.quantity >= product.stock_quantity) {
          onNotify('info', t.pos.stockLimitReached);
          return prev;
        }
        return prev.map((item) =>
          item.product.id === product.id
            ? { ...item, quantity: item.quantity + 1 }
            : item
        );
      }
      return [...prev, { product, quantity: 1, discountAmount: 0 }];
    });
  };

  const handleBarcodeEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return;
    const exactMatch = activeProducts.find(
      (p) => p.barcode.toLowerCase() === q || p.sku.toLowerCase() === q
    );
    if (exactMatch && exactMatch.stock_quantity > 0) {
      addToCart(exactMatch);
      playScanBeep();
      setSearchQuery('');
    }
  };

  const handleCameraScanDetected = (code: string) => {
    const cleaned = code.trim();
    const q = cleaned.toLowerCase();
    if (!q) return;
    const exactMatch = activeProducts.find(
      (p) => p.barcode.toLowerCase() === q || p.sku.toLowerCase() === q
    );
    if (exactMatch) {
      if (exactMatch.stock_quantity <= 0) {
        onNotify('info', t.pos.outOfStock);
        setSearchQuery(cleaned);
        return;
      }
      addToCart(exactMatch);
      playScanBeep();
      const prodName = lang === 'sw' ? exactMatch.name_sw : exactMatch.name_en;
      onNotify('success', t.scanner.scannedSuccess.replace('{name}', prodName));
      setSearchQuery('');
    } else {
      playScanBeep();
      setSearchQuery(cleaned);
      onNotify('info', t.scanner.notFound.replace('{code}', cleaned));
    }
  };

  const updateCartQuantity = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.product.id !== productId) return item;
          const nextQty = item.quantity + delta;
          if (nextQty <= 0) return null;
          if (nextQty > item.product.stock_quantity) {
            onNotify('info', t.pos.stockLimitReached);
            return item;
          }
          return { ...item, quantity: nextQty };
        })
        .filter((item): item is CartItem => item !== null)
    );
  };

  const updateItemDiscount = (productId: string, value: number) => {
    setCart((prev) =>
      prev.map((item) => {
        if (item.product.id !== productId) return item;
        const maxDiscount = item.product.selling_price * item.quantity;
        const safeDiscount = Math.max(0, Math.min(maxDiscount, Number.isFinite(value) ? value : 0));
        return { ...item, discountAmount: safeDiscount };
      })
    );
  };

  const removeFromCart = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const clearCart = () => {
    setCart([]);
    setCartDiscount(0);
    setCustomAmountPaid('');
    setNotes('');
  };

  const holdCurrentCart = () => {
    if (cart.length === 0) return;
    const customer = customers.find((c) => c.id === customerId);
    const label = customer?.full_name ?? `#${heldCarts.length + 1}`;
    const entry: HeldCart = {
      id: `hold-${Date.now()}`,
      label,
      items: cart,
      cartDiscount,
      customerId,
      notes,
      savedAt: new Date().toISOString(),
    };
    setHeldCarts((prev) => [entry, ...prev]);
    clearCart();
    setCustomerId('');
    onNotify('info', t.pos.cartHeld);
  };

  const resumeHeldCart = (held: HeldCart) => {
    setCart(held.items);
    setCartDiscount(held.cartDiscount);
    setCustomerId(held.customerId);
    setNotes(held.notes);
    setHeldCarts((prev) => prev.filter((item) => item.id !== held.id));
    setShowHeldPanel(false);
    onNotify('success', t.pos.cartResumed);
  };

  const totals = useMemo(() => {
    const subtotal = cart.reduce(
      (sum, item) => sum + Math.max(0, item.product.selling_price * item.quantity - item.discountAmount),
      0
    );
    const safeOrderDiscount = Math.max(0, Math.min(subtotal, cartDiscount || 0));
    const discountedAmount = Math.max(0, subtotal - safeOrderDiscount);
    const taxRate = settings.tax_enabled ? Number(settings.tax_rate || 0) / 100 : 0;

    let taxAmount = 0;
    let totalAmount = discountedAmount;
    if (taxRate > 0) {
      if (settings.tax_inclusive) {
        taxAmount = Math.round((discountedAmount - discountedAmount / (1 + taxRate)) * 100) / 100;
        totalAmount = Math.round(discountedAmount * 100) / 100;
      } else {
        taxAmount = Math.round(discountedAmount * taxRate * 100) / 100;
        totalAmount = Math.round((discountedAmount + taxAmount) * 100) / 100;
      }
    }

    const parsedTendered =
      paymentMethod === 'credit'
        ? 0
        : customAmountPaid.trim() === ''
          ? totalAmount
          : Math.max(0, Number(customAmountPaid) || 0);

    const amountPaid = Math.min(totalAmount, parsedTendered);
    const changeDue = Math.max(0, parsedTendered - totalAmount);
    const balanceDue = Math.max(0, Math.round((totalAmount - amountPaid) * 100) / 100);

    return {
      subtotal,
      orderDiscount: safeOrderDiscount,
      taxAmount,
      totalAmount,
      amountPaid,
      changeDue,
      balanceDue,
      parsedTendered,
    };
  }, [cart, cartDiscount, settings, paymentMethod, customAmountPaid]);

  const handleCheckout = async () => {
    if (cart.length === 0 || submitting) return;

    const needsCustomer = paymentMethod === 'credit' || totals.balanceDue > 0;
    if (needsCustomer && !customerId) {
      onNotify('error', t.pos.creditRequiresCustomer);
      return;
    }

    const selectedCustomer = customers.find((c) => c.id === customerId);
    if (needsCustomer && selectedCustomer && selectedCustomer.credit_limit > 0) {
      const projectedDebt = Number(selectedCustomer.current_debt) + totals.balanceDue;
      if (projectedDebt > Number(selectedCustomer.credit_limit)) {
        onNotify('error', t.pos.creditLimitExceeded);
        return;
      }
    }

    setSubmitting(true);
    try {
      const result = await onCompleteSale({
        items: cart,
        customerId: customerId || null,
        staffId: currentStaff.id,
        staffName: currentStaff.full_name,
        subtotal: totals.subtotal,
        discountAmount: totals.orderDiscount,
        taxAmount: totals.taxAmount,
        totalAmount: totals.totalAmount,
        amountPaid: totals.amountPaid,
        balanceDue: totals.balanceDue,
        paymentMethod,
        notes,
      });

      setCompletedReceipt({
        sale: result.sale,
        items: result.items,
        customer: selectedCustomer,
      });
      const recordedDebt = totals.balanceDue;
      clearCart();
      setCustomerId('');
      setPaymentMethod('mobile_money');
      if (recordedDebt > 0) {
        onNotify(
          'success',
          t.pos.saleDebtSentSuccess.replace('{amount}', formatMoney(recordedDebt, currency))
        );
      } else {
        onNotify('success', t.pos.saleSuccess);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : t.pos.saleError;
      onNotify('error', `${t.pos.saleError} (${msg})`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveCustomer || !newCustomerForm.full_name.trim()) return;
    setSavingCustomer(true);
    try {
      const created = await onSaveCustomer({
        full_name: newCustomerForm.full_name.trim(),
        phone: newCustomerForm.phone.trim(),
        email: '',
        address: '',
        credit_limit: Math.max(0, Number(newCustomerForm.credit_limit) || 0),
        current_debt: 0,
      });
      setCustomerId(created.id);
      setNewCustomerForm({ full_name: '', phone: '', credit_limit: '' });
      setQuickCustomerOpen(false);
      onNotify('success', t.customers.customerSaved);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setSavingCustomer(false);
    }
  };

  const paymentOptions: { id: PaymentMethod; icon: typeof Smartphone }[] = [
    { id: 'mobile_money', icon: Smartphone },
    { id: 'credit', icon: WalletCards },
  ];

  // Keyboard shortcuts: F2 or / focuses search, F9 completes checkout, Esc closes held panel / clears receipt
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (e.key === 'F2' || (e.key === '/' && !inInput)) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'F9' && cart.length > 0 && !submitting) {
        e.preventDefault();
        handleCheckout();
      } else if (e.key === 'Escape') {
        if (quickCustomerOpen) setQuickCustomerOpen(false);
        else if (completedReceipt) setCompletedReceipt(null);
        else if (showHeldPanel) setShowHeldPanel(false);
        else if (searchQuery) setSearchQuery('');
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            {t.pos.title}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {t.pos.subtitle} · <span className="font-mono text-xs">{t.pos.shortcutsHint}</span>
          </p>
        </div>

        <div className="flex items-center gap-2 self-start">
          <button
            type="button"
            onClick={() => setShowHeldPanel((p) => !p)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <PauseCircle className="h-3.5 w-3.5 text-amber-600" />
            <span>
              {t.pos.heldOrders} ({heldCarts.length})
            </span>
          </button>
        </div>
      </div>

      {showHeldPanel && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
          {heldCarts.length === 0 ? (
            <p className="text-xs text-slate-500">{t.pos.noHeldOrders}</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {heldCarts.map((held) => (
                <div
                  key={held.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {held.label}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {held.items.reduce((s, i) => s + i.quantity, 0)} {t.pos.qty} ·{' '}
                      {new Date(held.savedAt).toLocaleTimeString()}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => resumeHeldCart(held)}
                      className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                    >
                      {t.pos.resumeOrder}
                    </button>
                    <button
                      type="button"
                      onClick={() => setHeldCarts((prev) => prev.filter((item) => item.id !== held.id))}
                      className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] text-slate-600 dark:text-slate-300"
                    >
                      {t.pos.removeHeld}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Catalog Panel */}
        <div className="lg:col-span-7 space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={handleBarcodeEnter}
                  placeholder={t.pos.searchPlaceholder}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                />
              </div>
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-3.5 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors shrink-0"
                title={t.scanner.title}
              >
                <Camera className="h-4 w-4" />
                <span>{t.scanner.scanBtn}</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setSelectedCategoryId('all')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  selectedCategoryId === 'all'
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {t.pos.allCategories}
              </button>
              {categories.map((cat) => {
                const active = selectedCategoryId === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategoryId(cat.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {lang === 'sw' ? cat.name_sw : cat.name_en}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {filteredProducts.map((prod) => {
              const outOfStock = prod.stock_quantity <= 0;
              const inCartQty = cart.find((c) => c.product.id === prod.id)?.quantity ?? 0;
              const displayName = lang === 'sw' ? prod.name_sw : prod.name_en;
              const category = categories.find((c) => c.id === prod.category_id);

              return (
                <button
                  key={prod.id}
                  type="button"
                  disabled={outOfStock}
                  onClick={() => addToCart(prod)}
                  className={`text-left rounded-xl border p-4 transition-all flex flex-col justify-between gap-3 ${
                    outOfStock
                      ? 'border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/50 opacity-60 cursor-not-allowed'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-500 dark:hover:border-emerald-500 hover:shadow-xs active:scale-[0.99]'
                  }`}
                >
                  <div className="flex items-start gap-2.5 w-full">
                    <div className="h-10 w-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden flex items-center justify-center shrink-0">
                      {getSafeProductImageUrl(prod.image_url) ? (
                        <img
                          src={getSafeProductImageUrl(prod.image_url)}
                          alt={displayName}
                          className="h-full w-full object-contain p-0.5"
                          loading="lazy"
                        />
                      ) : (
                        <Package className="h-4 w-4 text-slate-300 dark:text-slate-600" />
                      )}
                    </div>
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {category ? (lang === 'sw' ? category.name_sw : category.name_en) : prod.unit}
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono">{prod.sku}</span>
                      </div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2">
                        {displayName}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-end justify-between gap-2 w-full pt-1 border-t border-slate-100 dark:border-slate-800">
                    <div>
                      <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                        {formatMoney(prod.selling_price, currency)}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {prod.stock_quantity} {prod.unit}
                        {inCartQty > 0 ? ` (${inCartQty})` : ''}
                      </div>
                    </div>
                    <StockStatusIndicator
                      stockQuantity={prod.stock_quantity}
                      reorderLevel={prod.reorder_level}
                      lang={lang}
                    />
                  </div>
                </button>
              );
            })}
            {filteredProducts.length === 0 && (
              <div className="col-span-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
                {t.inventory.noProducts}
              </div>
            )}
          </div>
        </div>

        {/* Cart & Checkout Panel */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden sticky top-20">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <ShoppingCart className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.pos.cartTitle}
              </h2>
              {cart.length > 0 && (
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  ({cart.reduce((s, c) => s + c.quantity, 0)})
                </span>
              )}
            </div>
            {cart.length > 0 && (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={holdCurrentCart}
                  className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline whitespace-nowrap"
                >
                  {t.pos.holdCart}
                </button>
                <button
                  type="button"
                  onClick={clearCart}
                  className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline"
                >
                  {t.pos.clearCart}
                </button>
              </div>
            )}
          </div>

          <div className="p-5 space-y-4">
            {/* Customer selector with quick-add customer button */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>{t.pos.selectCustomer}</span>
                </label>
                {canCreateCustomer && onSaveCustomer && (
                  <button
                    type="button"
                    onClick={() => setQuickCustomerOpen(true)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>{t.pos.quickAddCustomer}</span>
                  </button>
                )}
              </div>
              <select
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className={`w-full rounded-lg border bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 ${
                  (paymentMethod === 'credit' || totals.balanceDue > 0) && !customerId
                    ? 'border-amber-500 ring-1 ring-amber-500/40'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                <option value="">{t.pos.walkInCustomer}</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.full_name} ({c.phone})
                    {c.current_debt > 0 ? ` — ${formatMoney(c.current_debt, currency)}` : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Cart Items */}
            {cart.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 py-10 px-4 text-center">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  {t.pos.emptyCart}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {t.pos.emptyCartHint}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto pr-1">
                {cart.map((item) => {
                  const name = lang === 'sw' ? item.product.name_sw : item.product.name_en;
                  const lineTotal = Math.max(
                    0,
                    item.product.selling_price * item.quantity - item.discountAmount
                  );
                  return (
                    <div key={item.product.id} className="py-2.5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {name}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                            {formatMoney(item.product.selling_price, currency)} × {item.quantity}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                            {formatMoney(lineTotal, currency)}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeFromCart(item.product.id)}
                            className="text-slate-400 hover:text-red-600 p-1"
                            aria-label={t.common.delete}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-3">
                        <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                          <button
                            type="button"
                            onClick={() => updateCartQuantity(item.product.id, -1)}
                            className="px-2 py-1 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="px-2.5 text-xs font-mono tabular-nums font-medium">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateCartQuantity(item.product.id, 1)}
                            className="px-2 py-1 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                            aria-label="Increase quantity"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>

                        {canDiscount && (
                          <div className="flex items-center gap-1.5">
                            <label className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {t.pos.itemDiscount}:
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={item.discountAmount || ''}
                              placeholder="0"
                              onChange={(e) =>
                                updateItemDiscount(item.product.id, Number(e.target.value))
                              }
                              className="w-20 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1 text-right text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Totals & Tax Breakdown */}
            <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2 text-sm">
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                <span>{t.pos.subtotal}</span>
                <span className="font-mono tabular-nums">{formatMoney(totals.subtotal, currency)}</span>
              </div>

              {canDiscount && (
                <div className="flex items-center justify-between gap-3 text-slate-600 dark:text-slate-400">
                  <span>{t.pos.cartDiscount}</span>
                  <input
                    type="number"
                    min={0}
                    value={cartDiscount || ''}
                    placeholder="0"
                    onChange={(e) => setCartDiscount(Math.max(0, Number(e.target.value) || 0))}
                    className="w-28 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-right text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                <span>
                  {settings.tax_inclusive ? t.pos.taxInclusive : t.pos.taxExclusive} ({settings.tax_enabled ? `${settings.tax_rate}%` : '0%'})
                </span>
                <span className="font-mono tabular-nums">{formatMoney(totals.taxAmount, currency)}</span>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800 text-base font-bold text-slate-900 dark:text-slate-50">
                <span>{t.pos.total}</span>
                <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatMoney(totals.totalAmount, currency)}
                </span>
              </div>
            </div>

            {/* Payment Method Grid */}
            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                {t.pos.paymentMethod}
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {paymentOptions
                  .filter((opt) => canCreditSale || opt.id !== 'credit')
                  .map((opt) => {
                  const Icon = opt.icon;
                  const active = paymentMethod === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setPaymentMethod(opt.id);
                        if (opt.id === 'credit') {
                          setCustomAmountPaid('0');
                        } else {
                          setCustomAmountPaid('');
                        }
                      }}
                      className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors text-left ${
                        active
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-500'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{t.paymentMethods[opt.id]}</span>
                    </button>
                  );
                })}
              </div>
              <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 px-3 py-2 text-[11px] flex items-center justify-between gap-2">
                <span className="font-semibold text-emerald-900 dark:text-emerald-200">
                  Selcom Lipa Namba: <span className="font-mono font-bold">{SELCOM_LIPA_NUMBER}</span>
                </span>
                <span className="font-medium text-emerald-800 dark:text-emerald-300 truncate">
                  {SELCOM_ACCOUNT_NAME}
                </span>
              </div>
            </div>

            {/* Amount Tendered & Change/Balance */}
            {paymentMethod !== 'credit' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {t.pos.amountPaid}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={customAmountPaid}
                    onChange={(e) => setCustomAmountPaid(e.target.value)}
                    placeholder={String(totals.totalAmount)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 flex flex-col justify-center">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {totals.balanceDue > 0 ? t.pos.balanceDue : t.pos.changeDue}
                  </span>
                  <span
                    className={`text-sm font-bold font-mono tabular-nums ${
                      totals.balanceDue > 0
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {formatMoney(
                      totals.balanceDue > 0 ? totals.balanceDue : totals.changeDue,
                      currency
                    )}
                  </span>
                </div>
              </div>
            )}

            {/* Partial / Credit debt routing notice */}
            {(paymentMethod === 'credit' || totals.balanceDue > 0) && cart.length > 0 && (
              <div
                className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${
                  customerId
                    ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                    : 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                }`}
              >
                {customerId
                  ? t.pos.partialDebtNotice.replace(
                      '{name}',
                      customers.find((c) => c.id === customerId)?.full_name ?? ''
                    )
                  : t.pos.partialSelectCustomerHint}
              </div>
            )}

            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t.pos.orderNotes}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />

            <button
              type="button"
              disabled={cart.length === 0 || submitting}
              onClick={handleCheckout}
              className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 px-4 py-3 text-sm font-semibold text-white transition-colors"
            >
              {submitting ? t.pos.processingSale : t.pos.completeSale}
            </button>
          </div>
        </div>
      </div>

      {completedReceipt && (
        <ReceiptModal
          sale={completedReceipt.sale}
          items={completedReceipt.items}
          settings={settings}
          customer={completedReceipt.customer}
          staff={currentStaff}
          lang={lang}
          onClose={() => setCompletedReceipt(null)}
          actionLabel={t.pos.newTransaction}
        />
      )}

      {/* Quick Add Customer Modal inside POS (preserves cart) */}
      {quickCustomerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setQuickCustomerOpen(false);
          }}
        >
          <div className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.customers.addCustomer}
              </h3>
              <button
                type="button"
                onClick={() => setQuickCustomerOpen(false)}
                aria-label={t.common.close}
              >
                <X className="h-4 w-4 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200" />
              </button>
            </div>
            <form onSubmit={handleQuickCreateCustomer} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t.customers.fullName}
                </label>
                <input
                  required
                  autoFocus
                  type="text"
                  maxLength={120}
                  value={newCustomerForm.full_name}
                  onChange={(e) =>
                    setNewCustomerForm({ ...newCustomerForm, full_name: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t.customers.phone}
                </label>
                <input
                  required
                  type="tel"
                  maxLength={40}
                  value={newCustomerForm.phone}
                  onChange={(e) =>
                    setNewCustomerForm({ ...newCustomerForm, phone: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    {t.customers.creditLimit} ({currency})
                  </label>
                  <span className="text-[11px] text-slate-400">{t.pos.unlimitedCreditHint}</span>
                </div>
                <input
                  type="number"
                  min={0}
                  placeholder="0"
                  value={newCustomerForm.credit_limit}
                  onChange={(e) =>
                    setNewCustomerForm({ ...newCustomerForm, credit_limit: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setQuickCustomerOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={savingCustomer}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {t.customers.saveCustomer}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <BarcodeScannerModal
        open={scannerOpen}
        lang={lang}
        onClose={() => setScannerOpen(false)}
        onDetected={handleCameraScanDetected}
      />
    </div>
  );
}
