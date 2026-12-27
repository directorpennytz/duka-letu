import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  LogOut,
  MapPin,
  MessageSquare,
  Minus,
  Moon,
  Package,
  Phone,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShoppingBag,
  Smartphone,
  Sun,
  Trash2,
  Truck,
  X,
  XCircle,
  ZoomIn,
} from 'lucide-react';
import {
  DEFAULT_HOME_DELIVERY_FEE,
  SELCOM_ACCOUNT_NAME,
  SELCOM_LIPA_NUMBER,
  SELCOM_PAYMENT_LABEL,
} from '../constants/payment';
import { formatMoney, getDictionary } from '../i18n/translations';
import { firestoreRepository } from '../services/firestoreRepository';
import {
  CustomerAccount,
  CustomerOrder,
  CustomerOrderFulfillmentType,
  CustomerOrderItem,
  CustomerOrderPaymentMethod,
  CustomerOrderStatus,
  Language,
  StorefrontInfo,
  StorefrontProduct,
  ThemeMode,
} from '../types/database';
import { sanitizeFilename } from '../utils/security';
import { getSafeProductImageUrl } from '../utils/productImage';
import {
  clampProductQty,
  formatQuantity,
  getUnitMeta,
  roundQty,
} from '../utils/unitHelpers';
import { DeliveryMapCoordinates, DeliveryMapPicker } from './DeliveryMapPicker';
import { OrderChatPanel } from './OrderChatPanel';
import { OfflineIndicator, PWAInstallButton } from './PWAInstallBanner';

interface CustomerPortalViewProps {
  lang: Language;
  theme: ThemeMode;
  storefront: StorefrontInfo | null;
  customer: CustomerAccount | null;
  onToggleLang: (lang: Language) => void;
  onToggleTheme: () => void;
  onBackToWelcome: () => void;
  onCustomerAuthenticated: (account: CustomerAccount) => void;
  onCustomerSignOut: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const PROGRESS_STEPS: CustomerOrderStatus[] = [
  'pending',
  'processing',
  'in_transit',
  'completed',
];

interface ProductCardTheme {
  accentBar: string;
  cardOuter: string;
  imageFrame: string;
  infoBox: string;
  infoDivider: string;
  catText: string;
  skuBadge: string;
  addBtn: string;
  cartRing: string;
  cartRow: string;
  dotColor: string;
}

const PRODUCT_CARD_THEMES: ProductCardTheme[] = [
  {
    accentBar: 'bg-emerald-600 dark:bg-emerald-500',
    cardOuter:
      'bg-emerald-50/80 border-emerald-300 hover:border-emerald-400 dark:bg-emerald-950/30 dark:border-emerald-700/80 dark:hover:border-emerald-500',
    imageFrame: 'border-emerald-200/90 dark:border-emerald-800/70',
    infoBox: 'bg-emerald-100/75 dark:bg-emerald-950/60',
    infoDivider: 'border-emerald-200/90 dark:border-emerald-800/80',
    catText: 'text-emerald-800 dark:text-emerald-300',
    skuBadge:
      'bg-white/90 text-emerald-900 border-emerald-200 dark:bg-emerald-900/60 dark:text-emerald-200 dark:border-emerald-700',
    addBtn: 'bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500',
    cartRing: 'ring-2 ring-emerald-500/70 border-emerald-500',
    cartRow: 'border-l-4 border-l-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/25',
    dotColor: 'bg-emerald-500',
  },
  {
    accentBar: 'bg-blue-600 dark:bg-blue-500',
    cardOuter:
      'bg-blue-50/80 border-blue-300 hover:border-blue-400 dark:bg-blue-950/30 dark:border-blue-700/80 dark:hover:border-blue-500',
    imageFrame: 'border-blue-200/90 dark:border-blue-800/70',
    infoBox: 'bg-blue-100/75 dark:bg-blue-950/60',
    infoDivider: 'border-blue-200/90 dark:border-blue-800/80',
    catText: 'text-blue-800 dark:text-blue-300',
    skuBadge:
      'bg-white/90 text-blue-900 border-blue-200 dark:bg-blue-900/60 dark:text-blue-200 dark:border-blue-700',
    addBtn: 'bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500',
    cartRing: 'ring-2 ring-blue-500/70 border-blue-500',
    cartRow: 'border-l-4 border-l-blue-500 bg-blue-50/40 dark:bg-blue-950/25',
    dotColor: 'bg-blue-500',
  },
  {
    accentBar: 'bg-amber-500 dark:bg-amber-500',
    cardOuter:
      'bg-amber-50/85 border-amber-300 hover:border-amber-400 dark:bg-amber-950/30 dark:border-amber-700/80 dark:hover:border-amber-500',
    imageFrame: 'border-amber-200/90 dark:border-amber-800/70',
    infoBox: 'bg-amber-100/80 dark:bg-amber-950/60',
    infoDivider: 'border-amber-200/90 dark:border-amber-800/80',
    catText: 'text-amber-900 dark:text-amber-300',
    skuBadge:
      'bg-white/90 text-amber-900 border-amber-200 dark:bg-amber-900/60 dark:text-amber-200 dark:border-amber-700',
    addBtn: 'bg-amber-700 hover:bg-amber-800 dark:bg-amber-600 dark:hover:bg-amber-500',
    cartRing: 'ring-2 ring-amber-500/70 border-amber-500',
    cartRow: 'border-l-4 border-l-amber-500 bg-amber-50/40 dark:bg-amber-950/25',
    dotColor: 'bg-amber-500',
  },
  {
    accentBar: 'bg-indigo-600 dark:bg-indigo-500',
    cardOuter:
      'bg-indigo-50/80 border-indigo-300 hover:border-indigo-400 dark:bg-indigo-950/30 dark:border-indigo-700/80 dark:hover:border-indigo-500',
    imageFrame: 'border-indigo-200/90 dark:border-indigo-800/70',
    infoBox: 'bg-indigo-100/75 dark:bg-indigo-950/60',
    infoDivider: 'border-indigo-200/90 dark:border-indigo-800/80',
    catText: 'text-indigo-800 dark:text-indigo-300',
    skuBadge:
      'bg-white/90 text-indigo-900 border-indigo-200 dark:bg-indigo-900/60 dark:text-indigo-200 dark:border-indigo-700',
    addBtn: 'bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500',
    cartRing: 'ring-2 ring-indigo-500/70 border-indigo-500',
    cartRow: 'border-l-4 border-l-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/25',
    dotColor: 'bg-indigo-500',
  },
  {
    accentBar: 'bg-rose-600 dark:bg-rose-500',
    cardOuter:
      'bg-rose-50/80 border-rose-300 hover:border-rose-400 dark:bg-rose-950/30 dark:border-rose-700/80 dark:hover:border-rose-500',
    imageFrame: 'border-rose-200/90 dark:border-rose-800/70',
    infoBox: 'bg-rose-100/75 dark:bg-rose-950/60',
    infoDivider: 'border-rose-200/90 dark:border-rose-800/80',
    catText: 'text-rose-800 dark:text-rose-300',
    skuBadge:
      'bg-white/90 text-rose-900 border-rose-200 dark:bg-rose-900/60 dark:text-rose-200 dark:border-rose-700',
    addBtn: 'bg-rose-700 hover:bg-rose-800 dark:bg-rose-600 dark:hover:bg-rose-500',
    cartRing: 'ring-2 ring-rose-500/70 border-rose-500',
    cartRow: 'border-l-4 border-l-rose-500 bg-rose-50/40 dark:bg-rose-950/25',
    dotColor: 'bg-rose-500',
  },
  {
    accentBar: 'bg-teal-600 dark:bg-teal-500',
    cardOuter:
      'bg-teal-50/80 border-teal-300 hover:border-teal-400 dark:bg-teal-950/30 dark:border-teal-700/80 dark:hover:border-teal-500',
    imageFrame: 'border-teal-200/90 dark:border-teal-800/70',
    infoBox: 'bg-teal-100/75 dark:bg-teal-950/60',
    infoDivider: 'border-teal-200/90 dark:border-teal-800/80',
    catText: 'text-teal-800 dark:text-teal-300',
    skuBadge:
      'bg-white/90 text-teal-900 border-teal-200 dark:bg-teal-900/60 dark:text-teal-200 dark:border-teal-700',
    addBtn: 'bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500',
    cartRing: 'ring-2 ring-teal-500/70 border-teal-500',
    cartRow: 'border-l-4 border-l-teal-500 bg-teal-50/40 dark:bg-teal-950/25',
    dotColor: 'bg-teal-500',
  },
  {
    accentBar: 'bg-violet-600 dark:bg-violet-500',
    cardOuter:
      'bg-violet-50/80 border-violet-300 hover:border-violet-400 dark:bg-violet-950/30 dark:border-violet-700/80 dark:hover:border-violet-500',
    imageFrame: 'border-violet-200/90 dark:border-violet-800/70',
    infoBox: 'bg-violet-100/75 dark:bg-violet-950/60',
    infoDivider: 'border-violet-200/90 dark:border-violet-800/80',
    catText: 'text-violet-800 dark:text-violet-300',
    skuBadge:
      'bg-white/90 text-violet-900 border-violet-200 dark:bg-violet-900/60 dark:text-violet-200 dark:border-violet-700',
    addBtn: 'bg-violet-700 hover:bg-violet-800 dark:bg-violet-600 dark:hover:bg-violet-500',
    cartRing: 'ring-2 ring-violet-500/70 border-violet-500',
    cartRow: 'border-l-4 border-l-violet-500 bg-violet-50/40 dark:bg-violet-950/25',
    dotColor: 'bg-violet-500',
  },
  {
    accentBar: 'bg-orange-600 dark:bg-orange-500',
    cardOuter:
      'bg-orange-50/80 border-orange-300 hover:border-orange-400 dark:bg-orange-950/30 dark:border-orange-700/80 dark:hover:border-orange-500',
    imageFrame: 'border-orange-200/90 dark:border-orange-800/70',
    infoBox: 'bg-orange-100/75 dark:bg-orange-950/60',
    infoDivider: 'border-orange-200/90 dark:border-orange-800/80',
    catText: 'text-orange-800 dark:text-orange-300',
    skuBadge:
      'bg-white/90 text-orange-900 border-orange-200 dark:bg-orange-900/60 dark:text-orange-200 dark:border-orange-700',
    addBtn: 'bg-orange-700 hover:bg-orange-800 dark:bg-orange-600 dark:hover:bg-orange-500',
    cartRing: 'ring-2 ring-orange-500/70 border-orange-500',
    cartRow: 'border-l-4 border-l-orange-500 bg-orange-50/40 dark:bg-orange-950/25',
    dotColor: 'bg-orange-500',
  },
];

export function CustomerPortalView({
  lang,
  theme,
  storefront,
  customer,
  onToggleLang,
  onToggleTheme,
  onBackToWelcome,
  onCustomerAuthenticated,
  onCustomerSignOut,
  onNotify,
}: CustomerPortalViewProps) {
  const t = getDictionary(lang);
  const storeName = storefront?.store_name?.trim() || 'DP TECHNOLOGY';
  const currency = storefront?.currency_code || 'TZS';

  // Auth form state
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Portal view state
  const [activeTab, setActiveTab] = useState<'shop' | 'orders'>('shop');
  const [products, setProducts] = useState<StorefrontProduct[]>([]);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [cart, setCart] = useState<Map<string, { product: StorefrontProduct; quantity: number }>>(
    () => new Map()
  );
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});
  const [budgetDraft, setBudgetDraft] = useState('');
  const [fulfillmentType, setFulfillmentType] = useState<CustomerOrderFulfillmentType>('delivery');
  const [orderAddress, setOrderAddress] = useState('');
  const [deliveryLocation, setDeliveryLocation] = useState<DeliveryMapCoordinates | null>(null);
  const [orderNotes, setOrderNotes] = useState('');
  const [paymentMethod] = useState<CustomerOrderPaymentMethod>('mobile_money');
  const [paymentReference, setPaymentReference] = useState('');
  const [copiedLipa, setCopiedLipa] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);

  // Orders & chat state
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [activeChatOrderId, setActiveChatOrderId] = useState<string | null>(null);
  const [confirmingOrderId, setConfirmingOrderId] = useState<string | null>(null);
  const [cancelTargetOrder, setCancelTargetOrder] = useState<CustomerOrder | null>(null);
  const [cancelReasonDraft, setCancelReasonDraft] = useState('');
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const [receiptOrder, setReceiptOrder] = useState<CustomerOrder | null>(null);
  const [previewProduct, setPreviewProduct] = useState<StorefrontProduct | null>(null);

  useEffect(() => {
    if (!previewProduct) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewProduct(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewProduct]);

  useEffect(() => {
    if (customer && !orderAddress) {
      setOrderAddress(customer.delivery_address || '');
    }
  }, [customer, orderAddress]);

  // Live catalog subscription (public-safe mirror, zero buying_price exposed)
  useEffect(() => {
    if (!customer) return;
    const unsub = firestoreRepository.subscribeStorefrontProducts(
      (list) => setProducts(list),
      () => undefined
    );
    return () => unsub();
  }, [customer]);

  // Live customer orders subscription
  useEffect(() => {
    if (!customer) {
      setOrders([]);
      return;
    }
    const unsub = firestoreRepository.subscribeCustomerOrdersForCustomer(
      customer.id,
      (list) => setOrders(list),
      (err) => onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric)
    );
    return () => unsub();
  }, [customer, onNotify, t.common.errorGeneric]);

  const categories = useMemo(() => {
    const map = new Map<string, { id: string; en: string; sw: string }>();
    for (const p of products) {
      if (p.category_id && (p.category_name_en || p.category_name_sw)) {
        map.set(p.category_id, {
          id: p.category_id,
          en: p.category_name_en || p.category_name_sw,
          sw: p.category_name_sw || p.category_name_en,
        });
      }
    }
    return Array.from(map.values());
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== 'all' && p.category_id !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name_en.toLowerCase().includes(q) ||
        p.name_sw.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q)
      );
    });
  }, [products, search, selectedCategory]);

  // Assign each product a distinct theme index in catalog order so neighboring cards
  // in 2-col and 3-col grids never share the same color, and cart/preview echo the exact card color.
  const productThemeMap = useMemo(() => {
    const map = new Map<string, ProductCardTheme>();
    products.forEach((p, idx) => {
      map.set(p.id, PRODUCT_CARD_THEMES[idx % PRODUCT_CARD_THEMES.length]);
    });
    return map;
  }, [products]);

  const getProductTheme = (productId: string, fallbackIndex = 0): ProductCardTheme =>
    productThemeMap.get(productId) ??
    PRODUCT_CARD_THEMES[fallbackIndex % PRODUCT_CARD_THEMES.length];

  const cartItems = useMemo(() => Array.from(cart.values()), [cart]);
  const cartSubtotal = useMemo(
    () =>
      Math.round(
        cartItems.reduce((sum, entry) => sum + entry.product.selling_price * entry.quantity, 0) *
          100
      ) / 100,
    [cartItems]
  );
  const appliedDeliveryFee = useMemo(() => {
    if (cartItems.length === 0 || fulfillmentType !== 'delivery') return 0;
    const raw = Number(storefront?.delivery_fee ?? 0);
    return Math.max(
      0,
      Math.round((raw > 0 ? raw : DEFAULT_HOME_DELIVERY_FEE) * 100) / 100
    );
  }, [cartItems.length, fulfillmentType, storefront?.delivery_fee]);
  const cartTotal = useMemo(
    () => Math.round((cartSubtotal + appliedDeliveryFee) * 100) / 100,
    [cartSubtotal, appliedDeliveryFee]
  );
  const cartCount = cartItems.length;

  const parsedBudget = useMemo(() => {
    const cleaned = budgetDraft.replace(/,/g, '').trim();
    if (!cleaned) return null;
    const val = Number(cleaned);
    return Number.isFinite(val) && val > 0 ? val : null;
  }, [budgetDraft]);

  const totalUnreadMessages = useMemo(
    () => orders.reduce((sum, o) => sum + Number(o.customer_unread || 0), 0),
    [orders]
  );

  const activeChatOrder = useMemo(
    () => orders.find((o) => o.id === activeChatOrderId) ?? null,
    [orders, activeChatOrderId]
  );

  const removeFromCart = (productId: string) => {
    setCart((prev) => {
      const next = new Map(prev);
      next.delete(productId);
      return next;
    });
    setQtyDrafts((prev) => {
      if (!(productId in prev)) return prev;
      const copy = { ...prev };
      delete copy[productId];
      return copy;
    });
  };

  const setCartQty = (product: StorefrontProduct, rawQty: number) => {
    const meta = getUnitMeta(product.unit, product.selling_price, product.stock_quantity);
    const clamped = clampProductQty(rawQty, meta, product.stock_quantity);
    setCart((prev) => {
      const next = new Map(prev);
      next.set(product.id, { product, quantity: clamped });
      return next;
    });
    setQtyDrafts((prev) => {
      if (!(product.id in prev)) return prev;
      const copy = { ...prev };
      delete copy[product.id];
      return copy;
    });
  };

  const stepCartQty = (product: StorefrontProduct, direction: 1 | -1) => {
    const meta = getUnitMeta(product.unit, product.selling_price, product.stock_quantity);
    const current = cart.get(product.id)?.quantity ?? 0;
    if (current === 0 && direction === 1) {
      const initial = clampProductQty(meta.defaultQty, meta, product.stock_quantity);
      setCartQty(product, initial);
      return;
    }
    const rawNext = roundQty(current + meta.step * direction, meta.allowDecimal);
    if (rawNext <= 0 || rawNext < meta.minQty - 0.0001) {
      removeFromCart(product.id);
      return;
    }
    setCartQty(product, rawNext);
  };

  const handleQtyInputChange = (product: StorefrontProduct, rawValue: string) => {
    setQtyDrafts((prev) => ({ ...prev, [product.id]: rawValue }));
    const cleaned = rawValue.replace(/,/g, '').trim();
    if (!cleaned || cleaned.endsWith('.')) return;
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    const meta = getUnitMeta(product.unit, product.selling_price, product.stock_quantity);
    const rounded = roundQty(parsed, meta.allowDecimal);
    const capped =
      product.stock_quantity > 0
        ? Math.min(rounded, roundQty(product.stock_quantity, meta.allowDecimal))
        : rounded;
    if (capped > 0) {
      setCart((prev) => {
        const next = new Map(prev);
        next.set(product.id, { product, quantity: capped });
        return next;
      });
    }
  };

  const handleQtyInputBlur = (product: StorefrontProduct) => {
    const draft = qtyDrafts[product.id];
    if (draft === undefined) return;
    const cleaned = draft.replace(/,/g, '').trim();
    const parsed = Number(cleaned);
    const meta = getUnitMeta(product.unit, product.selling_price, product.stock_quantity);
    if (!cleaned || !Number.isFinite(parsed) || parsed <= 0) {
      setCartQty(product, meta.minQty);
      return;
    }
    setCartQty(product, parsed);
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      if (authMode === 'register') {
        const account = await firestoreRepository.registerCustomerAccount(
          { fullName, email, phone, deliveryAddress, password },
          lang
        );
        onCustomerAuthenticated(account);
        setOrderAddress(account.delivery_address || '');
      } else {
        const account = await firestoreRepository.signInCustomer(email, password, lang);
        onCustomerAuthenticated(account);
        setOrderAddress(account.delivery_address || '');
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setAuthLoading(false);
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer || cartItems.length === 0) return;
    const pickupAddress =
      storefront?.address?.trim() || t.customerPortal.pickupFallbackAddress;
    const resolvedAddress =
      fulfillmentType === 'pickup' ? pickupAddress : orderAddress.trim();
    if (fulfillmentType === 'delivery' && !resolvedAddress) {
      onNotify('error', t.customerPortal.deliveryAddress);
      return;
    }
    setPlacingOrder(true);
    try {
      const orderItems: CustomerOrderItem[] = cartItems.map(({ product, quantity }) => {
        const lineTotal = Math.round(product.selling_price * quantity * 100) / 100;
        return {
          product_id: product.id,
          name_en: product.name_en,
          name_sw: product.name_sw,
          sku: product.sku,
          unit: product.unit,
          quantity,
          unit_price: product.selling_price,
          line_total: lineTotal,
        };
      });
      const created = await firestoreRepository.createCustomerOrder(
        customer,
        orderItems,
        currency,
        resolvedAddress,
        orderNotes.trim(),
        fulfillmentType,
        fulfillmentType === 'delivery' ? deliveryLocation : null,
        {
          paymentMethod,
          paymentReference: paymentReference.trim(),
          deliveryFee: appliedDeliveryFee,
        }
      );
      setCart(new Map());
      setQtyDrafts({});
      setBudgetDraft('');
      setOrderNotes('');
      setPaymentReference('');
      setActiveTab('orders');
      onNotify(
        'success',
        t.customerPortal.orderPlacedSuccess.replace('{number}', created.order_number)
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setPlacingOrder(false);
    }
  };

  const handleMarkReceived = async (order: CustomerOrder) => {
    setConfirmingOrderId(order.id);
    try {
      await firestoreRepository.markOrderReceived(order.id);
      onNotify(
        'success',
        t.customerPortal.receivedSuccess.replace('{number}', order.order_number)
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setConfirmingOrderId(null);
    }
  };

  const handleReorder = (order: CustomerOrder) => {
    const productById = new Map(products.map((p) => [p.id, p]));
    const nextCart = new Map(cart);
    let added = 0;
    for (const item of order.items) {
      const liveProd = productById.get(item.product_id);
      if (!liveProd || liveProd.stock_quantity <= 0) continue;
      const meta = getUnitMeta(liveProd.unit, liveProd.selling_price, liveProd.stock_quantity);
      const currentQty = nextCart.get(liveProd.id)?.quantity ?? 0;
      const targetQty = clampProductQty(currentQty + item.quantity, meta, liveProd.stock_quantity);
      if (targetQty > 0) {
        nextCart.set(liveProd.id, { product: liveProd, quantity: targetQty });
        added += 1;
      }
    }
    if (added === 0) {
      onNotify('error', t.customerPortal.outOfStock);
      return;
    }
    setCart(nextCart);
    setActiveTab('shop');
    onNotify('success', t.customerPortal.reorderSuccess);
  };

  const handleConfirmCancelOrder = async () => {
    if (!cancelTargetOrder) return;
    setCancellingOrder(true);
    try {
      await firestoreRepository.cancelCustomerOrder(
        cancelTargetOrder.id,
        cancelReasonDraft.trim() || 'Cancelled by customer'
      );
      onNotify(
        'success',
        t.customerPortal.orderCancelledSuccess.replace('{number}', cancelTargetOrder.order_number)
      );
      setCancelTargetOrder(null);
      setCancelReasonDraft('');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setCancellingOrder(false);
    }
  };

  const handleDownloadReceiptTxt = (order: CustomerOrder) => {
    const lines = [
      storeName,
      storefront?.address || '',
      storefront?.phone ? `Tel: ${storefront.phone}` : '',
      '--------------------------------',
      `${t.orders.orderNo}: ${order.order_number}`,
      `${t.orders.customer}: ${order.customer_name} (${order.customer_phone})`,
      `${t.orders.fulfillmentLabel}: ${
        order.fulfillment_type === 'pickup'
          ? t.customerPortal.pickupBadge
          : t.customerPortal.deliveryBadge
      }`,
      `${t.orders.deliveryLocation}: ${order.delivery_address}`,
      `${t.customerPortal.paymentMethodLabel}: ${SELCOM_PAYMENT_LABEL}${
        order.payment_reference ? ` (${order.payment_reference})` : ''
      }`,
      '--------------------------------',
      ...order.items.map(
        (it) =>
          `${formatQuantity(it.quantity)} ${it.unit} x ${
            lang === 'sw' ? it.name_sw : it.name_en
          } = ${formatMoney(it.line_total, order.currency_code)}`
      ),
      '--------------------------------',
      ...(Number(order.delivery_fee || 0) > 0
        ? [
            `${t.customerPortal.subtotalLabel}: ${formatMoney(
              order.subtotal_amount ?? Math.max(0, order.total_amount - Number(order.delivery_fee || 0)),
              order.currency_code
            )}`,
            `${t.customerPortal.deliveryFeeLabel}: ${formatMoney(
              Number(order.delivery_fee || 0),
              order.currency_code
            )}`,
            t.customerPortal.deliveryFeeNote,
          ]
        : []),
      `${t.customerPortal.totalLabel}: ${formatMoney(order.total_amount, order.currency_code)}`,
      '',
    ].filter(Boolean);
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sanitizeFilename(order.order_number)}.txt`;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const formatDateTime = (iso: string | null) => {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleString(lang === 'sw' ? 'sw-TZ' : 'en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  // Unauthenticated Customer Sign-In / Sign-Up View
  if (!customer) {
    return (
      <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        <header className="w-full px-4 sm:px-6 py-4 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800/80 bg-white/85 dark:bg-slate-900/85 backdrop-blur-xs gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackToWelcome}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t.welcome.backToWelcome}</span>
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-display text-base sm:text-lg font-bold tracking-tight truncate">
                {storeName}
              </span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">·</span>
              <span className="text-xs text-slate-500 dark:text-slate-400 hidden md:inline truncate">
                {t.welcome.customerCardTitle}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <OfflineIndicator lang={lang} />
            <PWAInstallButton lang={lang} compact />
            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5">
              {(['en', 'sw'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => onToggleLang(code)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold uppercase transition-colors ${
                    lang === code
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onToggleTheme}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label={theme === 'dark' ? t.header.lightMode : t.header.darkMode}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-4 py-10">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-7 sm:p-8 shadow-sm space-y-6">
            <div className="space-y-1.5">
              <div className="h-11 w-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-400 flex items-center justify-center mb-3">
                <ShoppingBag className="h-5 w-5" />
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight">
                {authMode === 'login'
                  ? t.customerPortal.authTitleLogin
                  : t.customerPortal.authTitleRegister}
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {authMode === 'login'
                  ? t.customerPortal.authSubLogin
                  : t.customerPortal.authSubRegister}
              </p>
            </div>

            <div className="grid grid-cols-2 rounded-lg bg-slate-100 dark:bg-slate-950 p-1 border border-slate-200 dark:border-slate-800">
              {(['login', 'register'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setAuthMode(mode);
                    setAuthError(null);
                  }}
                  className={`py-2 rounded-md text-xs font-semibold transition-colors ${
                    authMode === mode
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {mode === 'login' ? t.customerPortal.tabLogin : t.customerPortal.tabRegister}
                </button>
              ))}
            </div>

            {authError && (
              <div className="flex items-start gap-2.5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 px-3.5 py-3 text-xs text-red-700 dark:text-red-300">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}

            <form onSubmit={handleAuthSubmit} className="space-y-4">
              {authMode === 'register' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      {t.customerPortal.fullName}
                    </label>
                    <input
                      required
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      {t.customerPortal.phone}
                    </label>
                    <input
                      required
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+255 7XX XXX XXX"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      {t.customerPortal.deliveryAddress}
                    </label>
                    <input
                      required
                      type="text"
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder={t.customerPortal.deliveryAddressPlaceholder}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {t.customerPortal.email}
                </label>
                <input
                  required
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {t.customerPortal.password}
                </label>
                <div className="relative">
                  <input
                    required
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    minLength={authMode === 'register' ? 6 : 1}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-3.5 pr-10 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    aria-label={showPassword ? t.auth.hidePassword : t.auth.showPassword}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={authLoading}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 px-4 py-3 text-sm font-semibold text-white transition-colors"
              >
                <ShoppingBag className="h-4 w-4" />
                <span>
                  {authMode === 'register'
                    ? authLoading
                      ? t.customerPortal.creatingAccount
                      : t.customerPortal.registerBtn
                    : authLoading
                      ? t.customerPortal.signingIn
                      : t.customerPortal.signInBtn}
                </span>
              </button>
            </form>
          </div>
        </main>
      </div>
    );
  }

  const hour = new Date().getHours();
  const timeGreeting =
    hour >= 5 && hour < 12
      ? t.customerPortal.greetingMorning
      : hour >= 12 && hour < 17
        ? t.customerPortal.greetingAfternoon
        : t.customerPortal.greetingEvening;

  // Authenticated Customer Portal (Catalog + Delivery Cart + Order Tracking + Live Chat)
  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 divide-y divide-slate-100 dark:divide-slate-800/80">
          {/* Row 1: Greeting + Customer Full Name + Phone Number */}
          <div className="py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="/logo.png"
                alt={storeName}
                className="h-9 w-9 rounded-lg object-cover shrink-0 shadow-xs"
              />
              <div className="min-w-0">
                <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-50 tracking-tight leading-snug">
                  <span className="text-emerald-700 dark:text-emerald-400">{timeGreeting},</span>{' '}
                  <span>{customer.full_name}</span>
                  {customer.phone && (
                    <span className="text-slate-500 dark:text-slate-400 font-mono text-xs sm:text-sm font-semibold">
                      , {customer.phone}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <div className="hidden sm:block text-xs font-semibold text-slate-500 dark:text-slate-400 tracking-wide uppercase truncate">
              {storeName}
            </div>
          </div>

          {/* Row 2: Language Switch, Dark Theme Toggle, and Log Out Button */}
          <div className="py-2 flex items-center justify-between gap-3">
            <span className="sm:hidden text-[11px] font-semibold text-slate-500 dark:text-slate-400 tracking-wide uppercase truncate">
              {storeName}
            </span>
            <div className="flex items-center gap-2 sm:ml-auto">
              <OfflineIndicator lang={lang} />
              <PWAInstallButton lang={lang} compact />
              <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5">
                {(['en', 'sw'] as const).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => onToggleLang(code)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold uppercase transition-colors ${
                      lang === code
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {code}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={onToggleTheme}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                aria-label={theme === 'dark' ? t.header.lightMode : t.header.darkMode}
                title={theme === 'dark' ? t.header.lightMode : t.header.darkMode}
              >
                {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">
                  {theme === 'dark' ? t.header.lightMode : t.header.darkMode}
                </span>
              </button>
              <button
                type="button"
                onClick={onCustomerSignOut}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                title={t.customerPortal.signOutBtn}
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{t.customerPortal.signOutBtn}</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Clean Tab Bar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab('shop')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
              activeTab === 'shop'
                ? 'bg-emerald-600 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <ShoppingBag className="h-4 w-4" />
            <span>{t.customerPortal.shopTab}</span>
            {cartCount > 0 && (
              <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-white/20">
                {cartCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
              activeTab === 'orders'
                ? 'bg-emerald-600 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <ClipboardList className="h-4 w-4" />
            <span>{t.customerPortal.ordersTab}</span>
            <span className="font-mono text-xs opacity-80">({orders.length})</span>
            {totalUnreadMessages > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 text-slate-950 px-2 py-0.5 text-[11px] font-bold">
                <MessageSquare className="h-3 w-3" />
                {totalUnreadMessages}
              </span>
            )}
          </button>
        </div>

        {activeTab === 'shop' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Product Catalog */}
            <div className="lg:col-span-8 space-y-4">
              <div className="space-y-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t.customerPortal.liveCatalogNote}
                </p>
                <div className="flex flex-col sm:flex-row gap-3">
                  <div className="relative flex-1">
                    <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder={t.customerPortal.searchPlaceholder}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                    />
                  </div>
                </div>
              </div>

              {categories.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('all')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                      selectedCategory === 'all'
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {t.customerPortal.allCategories}
                  </button>
                  {categories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategory(cat.id)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                        selectedCategory === cat.id
                          ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {lang === 'sw' ? cat.sw : cat.en}
                    </button>
                  ))}
                </div>
              )}

              {filteredProducts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  {t.customerPortal.liveCatalogEmpty}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
                  {filteredProducts.map((p, idx) => {
                    const meta = getUnitMeta(p.unit, p.selling_price, p.stock_quantity);
                    const inCart = cart.get(p.id)?.quantity ?? 0;
                    const outOfStock = p.stock_quantity <= 0;
                    const displayName = lang === 'sw' ? p.name_sw : p.name_en;
                    const catLabel = lang === 'sw' ? p.category_name_sw : p.category_name_en;
                    const lineCost = Math.round(inCart * p.selling_price * 100) / 100;
                    const safeImg = getSafeProductImageUrl(p.image_url);
                    const cardTheme = getProductTheme(p.id, idx);
                    return (
                      <div
                        key={p.id}
                        className={`rounded-2xl border-2 overflow-hidden flex flex-col justify-between shadow-xs transition-all duration-200 hover:shadow-md ${
                          cardTheme.cardOuter
                        } ${inCart > 0 ? cardTheme.cartRing : ''}`}
                      >
                        {/* Top color-coded identity bar */}
                        <div className={`h-1.5 w-full ${cardTheme.accentBar}`} aria-hidden="true" />

                        {/* Compact normal-sized framed product thumbnail inside this card's own colored border */}
                        <div className="pt-2.5 px-3 flex justify-center">
                          {safeImg ? (
                            <button
                              type="button"
                              onClick={() => setPreviewProduct(p)}
                              className={`group relative h-20 w-20 rounded-xl border bg-white overflow-hidden flex items-center justify-center focus:outline-none shadow-2xs ${cardTheme.imageFrame}`}
                              aria-label={t.customerPortal.viewImage}
                            >
                              <img
                                src={safeImg}
                                alt={displayName}
                                className={`h-full w-full object-contain p-1.5 transition-transform duration-200 group-hover:scale-105 ${
                                  outOfStock ? 'opacity-50 grayscale' : ''
                                }`}
                                loading="lazy"
                              />
                              <span className="absolute bottom-1 right-1 h-5 w-5 rounded-full bg-slate-900/75 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-xs">
                                <ZoomIn className="h-3 w-3" />
                              </span>
                            </button>
                          ) : (
                            <div
                              className={`h-20 w-20 rounded-xl border bg-white/80 dark:bg-slate-900/70 flex flex-col items-center justify-center gap-0.5 text-slate-300 dark:text-slate-600 px-1 text-center ${cardTheme.imageFrame}`}
                            >
                              <Package className="h-6 w-6" />
                              <span className="text-[9px] leading-tight font-medium text-slate-400 dark:text-slate-500">
                                {t.customerPortal.noPhoto}
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Color-coded details & action box uniquely paired with the photo above */}
                        <div
                          className={`mt-2.5 flex-1 flex flex-col justify-between border-t ${cardTheme.infoDivider} ${cardTheme.infoBox}`}
                        >
                          <div className="px-3.5 pt-3 pb-2 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wide uppercase truncate ${cardTheme.catText}`}
                              >
                                <span
                                  className={`h-2 w-2 rounded-full shrink-0 ${cardTheme.dotColor}`}
                                  aria-hidden="true"
                                />
                                <span className="truncate">{catLabel || meta.label}</span>
                              </span>
                              <span
                                className={`font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded border shrink-0 ${cardTheme.skuBadge}`}
                              >
                                {p.sku}
                              </span>
                            </div>

                            <h3 className="text-[15px] font-bold text-slate-900 dark:text-white leading-snug line-clamp-2">
                              {displayName}
                            </h3>

                            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                              <span
                                className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                                  outOfStock ? 'bg-red-500' : 'bg-emerald-500'
                                }`}
                                aria-hidden="true"
                              />
                              <span>
                                {outOfStock
                                  ? t.customerPortal.outOfStock
                                  : `${t.customerPortal.inStock} · ${formatQuantity(p.stock_quantity)} ${meta.label}`}
                              </span>
                            </div>
                          </div>

                          <div
                            className={`space-y-2 px-3.5 py-3 border-t ${cardTheme.infoDivider}`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="font-mono text-[15px] font-extrabold text-slate-900 dark:text-white">
                                {formatMoney(p.selling_price, currency)}{' '}
                                <span className="font-sans text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                  / {meta.label}
                                </span>
                              </div>
                              {inCart <= 0 && (
                                <button
                                  type="button"
                                  disabled={outOfStock}
                                  onClick={() => stepCartQty(p, 1)}
                                  className={`inline-flex items-center gap-1 rounded-lg disabled:opacity-40 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors shrink-0 ${cardTheme.addBtn}`}
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                  <span>{t.customerPortal.addToCart}</span>
                                </button>
                              )}
                            </div>

                            {inCart > 0 && (
                              <div className="space-y-1.5">
                                <div className="flex items-center gap-1.5 rounded-lg border border-white/80 dark:border-slate-700 bg-white/95 dark:bg-slate-900/90 p-1 shadow-xs">
                                  <button
                                    type="button"
                                    onClick={() => stepCartQty(p, -1)}
                                    className="h-7 w-7 rounded-md flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                                    aria-label="Decrease quantity"
                                  >
                                    <Minus className="h-3.5 w-3.5" />
                                  </button>
                                  <div className="flex-1 flex items-center justify-center gap-1 min-w-0">
                                    <input
                                      type="number"
                                      inputMode={meta.allowDecimal ? 'decimal' : 'numeric'}
                                      step={meta.allowDecimal ? 'any' : '1'}
                                      min={meta.minQty}
                                      max={p.stock_quantity > 0 ? p.stock_quantity : undefined}
                                      value={qtyDrafts[p.id] ?? String(inCart)}
                                      onChange={(e) => handleQtyInputChange(p, e.target.value)}
                                      onBlur={() => handleQtyInputBlur(p)}
                                      className="w-full min-w-0 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1 text-center font-mono text-xs font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
                                      aria-label={`${t.customerPortal.qtyLabel} (${meta.label})`}
                                    />
                                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 shrink-0 pr-0.5">
                                      {meta.label}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => stepCartQty(p, 1)}
                                    disabled={inCart >= p.stock_quantity && p.stock_quantity > 0}
                                    className="h-7 w-7 rounded-md flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 shrink-0"
                                    aria-label="Increase quantity"
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                                <div className="flex items-center justify-between text-[11px] font-mono">
                                  <span className="font-sans font-medium text-slate-700 dark:text-slate-300">
                                    {formatQuantity(inCart)} {meta.label}
                                  </span>
                                  <span className="font-bold text-slate-900 dark:text-white">
                                    = {formatMoney(lineCost, currency)}
                                  </span>
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Delivery Basket / Checkout */}
            <aside className="lg:col-span-4 lg:sticky lg:top-24 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                <h2 className="font-display text-base font-bold">{t.customerPortal.cartTitle}</h2>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  {cartCount} {t.customerPortal.itemsLabel}
                </span>
              </div>

              {cartItems.length === 0 ? (
                <div className="py-8 text-center space-y-1.5">
                  <Package className="h-8 w-8 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                    {t.customerPortal.emptyCart}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t.customerPortal.emptyCartHint}
                  </p>
                </div>
              ) : (
                <form onSubmit={handlePlaceOrder} className="space-y-4">
                  <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                    {cartItems.map(({ product, quantity }, idx) => {
                      const meta = getUnitMeta(
                        product.unit,
                        product.selling_price,
                        product.stock_quantity
                      );
                      const lineCost = Math.round(product.selling_price * quantity * 100) / 100;
                      const itemTheme = getProductTheme(product.id, idx);
                      return (
                        <div
                          key={product.id}
                          className={`space-y-1.5 text-xs rounded-lg p-2.5 border border-slate-200/70 dark:border-slate-800 ${itemTheme.cartRow}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="h-9 w-9 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden flex items-center justify-center shrink-0">
                                {getSafeProductImageUrl(product.image_url) ? (
                                  <img
                                    src={getSafeProductImageUrl(product.image_url)}
                                    alt={lang === 'sw' ? product.name_sw : product.name_en}
                                    className="h-full w-full object-contain p-0.5"
                                  />
                                ) : (
                                  <Package className="h-3.5 w-3.5 text-slate-300 dark:text-slate-600" />
                                )}
                              </div>
                              <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {lang === 'sw' ? product.name_sw : product.name_en}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeFromCart(product.id)}
                              className="p-0.5 text-slate-400 hover:text-red-600 shrink-0"
                              aria-label={t.common.delete}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <input
                                type="number"
                                inputMode={meta.allowDecimal ? 'decimal' : 'numeric'}
                                step={meta.allowDecimal ? 'any' : '1'}
                                min={meta.minQty}
                                max={product.stock_quantity > 0 ? product.stock_quantity : undefined}
                                value={qtyDrafts[product.id] ?? String(quantity)}
                                onChange={(e) => handleQtyInputChange(product, e.target.value)}
                                onBlur={() => handleQtyInputBlur(product)}
                                className="w-20 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
                                aria-label={`${t.customerPortal.qtyLabel} (${meta.label})`}
                              />
                              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 shrink-0">
                                {meta.label}
                              </span>
                              <span className="text-[11px] text-slate-400 font-mono truncate">
                                × {formatMoney(product.selling_price, currency)}
                              </span>
                            </div>
                            <span className="font-mono font-bold text-slate-900 dark:text-slate-50 shrink-0">
                              {formatMoney(lineCost, currency)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                      <span>{t.customerPortal.subtotalLabel}</span>
                      <span className="font-mono font-semibold">
                        {formatMoney(cartSubtotal, currency)}
                      </span>
                    </div>
                    {fulfillmentType === 'delivery' && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                          <span>{t.customerPortal.deliveryFeeLabel}</span>
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {formatMoney(appliedDeliveryFee, currency)}+
                          </span>
                        </div>
                        <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/35 px-2.5 py-2 text-[11px] leading-snug text-amber-900 dark:text-amber-200 flex items-start gap-1.5">
                          <Truck className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                          <span>{t.customerPortal.deliveryFeeNote}</span>
                        </div>
                      </div>
                    )}
                    <div className="flex items-center justify-between text-sm font-bold pt-1 border-t border-slate-100 dark:border-slate-800/80">
                      <span>{t.customerPortal.totalLabel}</span>
                      <span className="font-mono text-emerald-700 dark:text-emerald-400">
                        {formatMoney(cartTotal, currency)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
                        {t.customerPortal.budgetLabel}
                      </label>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        value={budgetDraft}
                        onChange={(e) => setBudgetDraft(e.target.value)}
                        placeholder={t.customerPortal.budgetPlaceholder}
                        className="w-32 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1 text-right font-mono text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
                      />
                    </div>
                    {parsedBudget !== null && (
                      <div
                        className={`text-[11px] font-medium flex items-center justify-between rounded-md px-2.5 py-1.5 ${
                          parsedBudget >= cartTotal
                            ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                        }`}
                      >
                        <span>
                          {parsedBudget >= cartTotal
                            ? t.customerPortal.budgetRemaining
                            : t.customerPortal.budgetExceeded}
                        </span>
                        <span className="font-mono font-bold">
                          {formatMoney(Math.abs(parsedBudget - cartTotal), currency)}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      {t.customerPortal.fulfillmentLabel}
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setFulfillmentType('delivery')}
                        className={`flex flex-col items-center justify-center gap-1 rounded-lg border px-2.5 py-2.5 text-xs font-semibold transition-colors ${
                          fulfillmentType === 'delivery'
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-900'
                        }`}
                      >
                        <Truck className="h-4 w-4" />
                        <span className="text-center leading-tight">
                          {t.customerPortal.fulfillmentDelivery}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setFulfillmentType('pickup')}
                        className={`flex flex-col items-center justify-center gap-1 rounded-lg border px-2.5 py-2.5 text-xs font-semibold transition-colors ${
                          fulfillmentType === 'pickup'
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-900'
                        }`}
                      >
                        <Building2 className="h-4 w-4" />
                        <span className="text-center leading-tight">
                          {t.customerPortal.fulfillmentPickup}
                        </span>
                      </button>
                    </div>
                  </div>

                  {fulfillmentType === 'delivery' ? (
                    <div className="space-y-3">
                      <DeliveryMapPicker
                        lang={lang}
                        value={deliveryLocation}
                        onSelectLocation={(coords, suggestedAddress, replaceAddress) => {
                          setDeliveryLocation(coords);
                          if (suggestedAddress) {
                            setOrderAddress((prev) => {
                              const trimmed = prev.trim();
                              const isAutoPin =
                                trimmed.startsWith('Eneo la Ramani (') ||
                                trimmed.startsWith('Map Pin (') ||
                                trimmed.startsWith('Eneo la GPS (') ||
                                trimmed.startsWith('GPS Pin (');
                              if (replaceAddress || !trimmed || isAutoPin) {
                                return suggestedAddress;
                              }
                              return prev;
                            });
                          }
                        }}
                      />

                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          {t.customerPortal.deliveryAddress}
                        </label>
                        <input
                          required
                          type="text"
                          value={orderAddress}
                          onChange={(e) => setOrderAddress(e.target.value)}
                          placeholder={t.customerPortal.deliveryAddressPlaceholder}
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/30 p-3 space-y-1.5 text-xs">
                      <div className="flex items-center gap-1.5 font-semibold text-emerald-900 dark:text-emerald-200">
                        <Building2 className="h-3.5 w-3.5 shrink-0" />
                        <span>{t.customerPortal.pickupLocationLabel}</span>
                      </div>
                      <div className="text-slate-700 dark:text-slate-200 font-medium">
                        {storeName} ·{' '}
                        {storefront?.address?.trim() || t.customerPortal.pickupFallbackAddress}
                      </div>
                      {storefront?.phone && (
                        <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-mono">
                          <Phone className="h-3 w-3 shrink-0" />
                          <span>{storefront.phone}</span>
                        </div>
                      )}
                      <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 leading-relaxed pt-0.5">
                        {t.customerPortal.pickupHint}
                      </p>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {t.customerPortal.deliveryNotes}
                    </label>
                    <textarea
                      rows={2}
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      placeholder={t.customerPortal.deliveryNotesPlaceholder}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                    />
                  </div>

                  {/* Official Payment Account (Selcom Lipa Namba Only) */}
                  <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      {t.customerPortal.paymentMethodLabel}
                    </label>

                    <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/80 dark:bg-emerald-950/35 p-3.5 text-xs space-y-2">
                      <div className="flex items-center gap-1.5 font-semibold text-emerald-900 dark:text-emerald-200">
                        <Smartphone className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <span>{t.customerPortal.paymentInstructionsTitle}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-900 px-3 py-2">
                        <div>
                          <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-medium">
                            Selcom Lipa Namba
                          </div>
                          <div className="font-mono text-base font-bold text-slate-900 dark:text-slate-50 tracking-wider">
                            {SELCOM_LIPA_NUMBER}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(SELCOM_LIPA_NUMBER);
                              setCopiedLipa(true);
                              setTimeout(() => setCopiedLipa(false), 2000);
                            } catch {
                              // ignore clipboard restrictions
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors shrink-0"
                        >
                          {copiedLipa ? (
                            <>
                              <Check className="h-3 w-3" />
                              <span>{t.customerPortal.copiedLipaNumber}</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>{t.customerPortal.copyLipaNumber}</span>
                            </>
                          )}
                        </button>
                      </div>
                      <div className="text-[11px] text-emerald-900 dark:text-emerald-200 flex items-center justify-between">
                        <span className="text-emerald-700 dark:text-emerald-300">
                          {lang === 'sw' ? 'Jina la Akaunti' : 'Account Name'}:
                        </span>
                        <span className="font-bold">{SELCOM_ACCOUNT_NAME}</span>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                        {t.customerPortal.paymentRefLabel}
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        value={paymentReference}
                        onChange={(e) => setPaymentReference(e.target.value)}
                        placeholder={t.customerPortal.paymentRefPlaceholder}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={placingOrder}
                    className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 px-4 py-3 text-sm font-semibold text-white transition-colors"
                  >
                    {placingOrder
                      ? t.customerPortal.placingOrder
                      : t.customerPortal.placeOrderBtn}
                  </button>
                </form>
              )}
            </aside>
          </div>
        ) : (
          /* My Orders Tab with Live Status Tracker, Received Button & Real-Time Chat */
          <div className="space-y-5">
            {orders.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-12 text-center space-y-4">
                <ClipboardList className="h-10 w-10 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {t.customerPortal.noOrdersYet}
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('shop')}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white"
                >
                  <ShoppingBag className="h-4 w-4" />
                  <span>{t.customerPortal.startShoppingBtn}</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className={`${activeChatOrder ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-4`}>
                  {orders.map((order) => {
                    const stepIndex = PROGRESS_STEPS.indexOf(order.status);
                    const isRejected = order.status === 'rejected';
                    const isPickup = order.fulfillment_type === 'pickup';
                    const getStepLabel = (st: CustomerOrderStatus) =>
                      st === 'in_transit' && isPickup
                        ? t.orders.statusReadyPickup
                        : t.orders.statuses[st];
                    const canConfirmReceived =
                      order.status === 'processing' || order.status === 'in_transit';
                    const chatOpen = activeChatOrderId === order.id;

                    return (
                      <article
                        key={order.id}
                        className={`rounded-2xl border bg-white dark:bg-slate-900 p-5 space-y-4 ${
                          chatOpen
                            ? 'border-emerald-500 ring-1 ring-emerald-500/20'
                            : 'border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-50">
                                {order.order_number}
                              </span>
                              <span className="text-slate-300 dark:text-slate-600">·</span>
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                                {order.fulfillment_type === 'pickup' ? (
                                  <>
                                    <Building2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                    <span>{t.customerPortal.pickupBadge}</span>
                                  </>
                                ) : (
                                  <>
                                    <Truck className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                                    <span>{t.customerPortal.deliveryBadge}</span>
                                  </>
                                )}
                              </span>
                              <span className="text-slate-300 dark:text-slate-600">·</span>
                              <span
                                className={`text-xs font-semibold ${
                                  isRejected
                                    ? 'text-red-600 dark:text-red-400'
                                    : order.status === 'completed'
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : order.status === 'in_transit'
                                        ? isPickup
                                          ? 'text-emerald-700 dark:text-emerald-400'
                                          : 'text-blue-700 dark:text-blue-400'
                                        : 'text-amber-700 dark:text-amber-400'
                                }`}
                              >
                                {getStepLabel(order.status)}
                              </span>
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              {formatDateTime(order.created_at)}
                            </div>
                          </div>
                          <div className="font-mono text-base font-bold text-slate-900 dark:text-slate-50">
                            {formatMoney(order.total_amount, order.currency_code)}
                          </div>
                        </div>

                        {/* Status Timeline */}
                        {isRejected ? (
                          <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-red-700 dark:text-red-300">
                            <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
                            <div>
                              <span className="font-semibold">
                                {t.orders.statuses.rejected}
                              </span>
                              {order.rejection_reason && (
                                <span>
                                  {' '}
                                  · {t.customerPortal.rejectionReasonLabel}:{' '}
                                  {order.rejection_reason}
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="grid grid-cols-4 gap-2 pt-1">
                            {PROGRESS_STEPS.map((st, idx) => {
                              const done = stepIndex >= idx;
                              const isCurrent = stepIndex === idx;
                              return (
                                <div key={st} className="space-y-1.5">
                                  <div
                                    className={`h-1.5 rounded-full transition-colors ${
                                      done
                                        ? 'bg-emerald-600'
                                        : 'bg-slate-200 dark:bg-slate-800'
                                    }`}
                                  />
                                    <div
                                      className={`text-[11px] flex items-center gap-1 leading-tight ${
                                        isCurrent
                                          ? 'font-bold text-emerald-700 dark:text-emerald-400'
                                          : done
                                            ? 'font-medium text-slate-700 dark:text-slate-300'
                                            : 'text-slate-400 dark:text-slate-500'
                                      }`}
                                    >
                                      {done && <Check className="h-3 w-3 shrink-0" />}
                                      <span className="truncate">{getStepLabel(st)}</span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                        {/* Pickup Ready Callout */}
                        {isPickup && order.status === 'in_transit' && (
                          <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2 font-medium">
                            <Building2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                            <span>{t.customerPortal.pickupReadyHint}</span>
                          </div>
                        )}

                        {/* Staff Update Note */}
                        {order.staff_note && (
                          <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 px-3.5 py-2 text-xs text-blue-800 dark:text-blue-200 flex items-start gap-2">
                            {isPickup ? (
                              <Building2 className="h-4 w-4 shrink-0 mt-0.5" />
                            ) : (
                              <Truck className="h-4 w-4 shrink-0 mt-0.5" />
                            )}
                            <span>
                              <strong>{t.customerPortal.staffNoteLabel}:</strong> {order.staff_note}
                            </span>
                          </div>
                        )}

                        {/* Items & Delivery Details */}
                        <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex items-start gap-2 min-w-0">
                              {order.fulfillment_type === 'pickup' ? (
                                <Building2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                              ) : (
                                <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
                              )}
                              <span>
                                {order.fulfillment_type === 'pickup'
                                  ? `${t.customerPortal.pickupLocationLabel}: ${order.delivery_address}`
                                  : order.delivery_address}
                              </span>
                            </div>
                            {order.fulfillment_type !== 'pickup' &&
                              order.delivery_lat != null &&
                              order.delivery_lng != null && (
                                <a
                                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                                    `${order.delivery_lat},${order.delivery_lng}`
                                  )}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline shrink-0"
                                >
                                  <MapPin className="h-3 w-3" />
                                  <span>{t.customerPortal.mapOpenLink}</span>
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                          </div>
                          <div className="flex items-start gap-2">
                            <Phone className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
                            <span>{order.customer_phone}</span>
                          </div>
                          <div className="pt-1 space-y-0.5 text-slate-700 dark:text-slate-200">
                            {order.items.map((it, i) => (
                              <div key={`${order.id}-${i}`} className="flex justify-between gap-2">
                                <span className="truncate">
                                  {formatQuantity(it.quantity)} {it.unit} ·{' '}
                                  {lang === 'sw' ? it.name_sw : it.name_en}
                                </span>
                                <span className="font-mono shrink-0">
                                  {formatMoney(it.line_total, order.currency_code)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* Actions: Receipt, Reorder, Cancel Pending, Received Confirmation + Live Chat */}
                        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {order.status === 'completed' && order.received_at
                              ? `${t.customerPortal.deliveredAt}: ${formatDateTime(order.received_at)}`
                              : canConfirmReceived
                                ? isPickup
                                  ? t.customerPortal.pickupReceivedHint
                                  : t.customerPortal.receivedHint
                                : ''}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setReceiptOrder(order)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
                            >
                              <FileText className="h-3.5 w-3.5 text-slate-500" />
                              <span>{t.customerPortal.viewReceiptBtn}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleReorder(order)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
                            >
                              <RotateCcw className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                              <span>{t.customerPortal.reorderBtn}</span>
                            </button>

                            {order.status === 'pending' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setCancelTargetOrder(order);
                                  setCancelReasonDraft('');
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-red-200 dark:border-red-900/70 bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-950/30 px-2.5 py-2 text-xs font-semibold text-red-600 dark:text-red-400"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                <span>{t.customerPortal.cancelOrderBtn}</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() =>
                                setActiveChatOrderId(chatOpen ? null : order.id)
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
                            >
                              <MessageSquare className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                              <span>{t.customerPortal.chatBtn}</span>
                              {order.customer_unread > 0 && (
                                <span className="rounded-full bg-amber-500 text-slate-950 px-1.5 py-0.5 text-[10px] font-bold">
                                  {order.customer_unread}
                                </span>
                              )}
                            </button>

                            {canConfirmReceived && (
                              <button
                                type="button"
                                disabled={confirmingOrderId === order.id}
                                onClick={() => handleMarkReceived(order)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-white"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>
                                  {confirmingOrderId === order.id
                                    ? t.customerPortal.confirmingReceived
                                    : t.customerPortal.markReceivedBtn}
                                </span>
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>

                {/* Live Chat Side Panel */}
                {activeChatOrder && (
                  <div className="lg:col-span-5 lg:sticky lg:top-24">
                    <OrderChatPanel
                      lang={lang}
                      order={activeChatOrder}
                      currentUid={customer.id}
                      currentName={customer.full_name}
                      currentRole="customer"
                      onClose={() => setActiveChatOrderId(null)}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Product Image Preview Modal */}
      {previewProduct && getSafeProductImageUrl(previewProduct.image_url) && (() => {
        const previewTheme = getProductTheme(previewProduct.id);
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setPreviewProduct(null);
            }}
          >
            <div
              className={`w-full max-w-sm rounded-2xl border-2 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden ${previewTheme.cardOuter}`}
            >
              <div className={`h-2 w-full ${previewTheme.accentBar}`} aria-hidden="true" />
              <div
                className={`flex items-center justify-between px-4 py-3 border-b gap-2 ${previewTheme.infoBox} ${previewTheme.infoDivider}`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${previewTheme.dotColor}`}
                      aria-hidden="true"
                    />
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {lang === 'sw' ? previewProduct.name_sw : previewProduct.name_en}
                    </h3>
                  </div>
                  <p className={`text-[11px] font-mono pl-4 ${previewTheme.catText}`}>
                    {previewProduct.sku}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewProduct(null)}
                  aria-label={t.customerPortal.closePreview}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-white/70 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-100 shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="bg-white p-4 flex items-center justify-center h-56">
                <img
                  src={getSafeProductImageUrl(previewProduct.image_url)}
                  alt={lang === 'sw' ? previewProduct.name_sw : previewProduct.name_en}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
              <div
                className={`flex items-center justify-between gap-3 px-4 py-3.5 border-t ${previewTheme.infoBox} ${previewTheme.infoDivider}`}
              >
                <div>
                  <div className="font-mono text-base font-extrabold text-slate-900 dark:text-white">
                    {formatMoney(previewProduct.selling_price, currency)}{' '}
                    <span className="font-sans text-xs font-medium text-slate-600 dark:text-slate-300">
                      / {getUnitMeta(previewProduct.unit, previewProduct.selling_price, previewProduct.stock_quantity).label}
                    </span>
                  </div>
                  <div className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                    {previewProduct.stock_quantity <= 0
                      ? t.customerPortal.outOfStock
                      : `${t.customerPortal.inStock} · ${formatQuantity(previewProduct.stock_quantity)} ${getUnitMeta(previewProduct.unit, previewProduct.selling_price, previewProduct.stock_quantity).label}`}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={previewProduct.stock_quantity <= 0}
                  onClick={() => {
                    stepCartQty(previewProduct, 1);
                    setPreviewProduct(null);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg disabled:opacity-40 px-4 py-2 text-xs font-semibold text-white transition-colors shrink-0 ${previewTheme.addBtn}`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t.customerPortal.addToCart}</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      {/* Cancel Pending Order Confirmation Modal */}
      {cancelTargetOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {t.customerPortal.cancelConfirmTitle} ({cancelTargetOrder.order_number})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {t.customerPortal.cancelConfirmDesc}
                </p>
              </div>
              <button
                type="button"
                disabled={cancellingOrder}
                onClick={() => setCancelTargetOrder(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label={t.common.close}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              type="text"
              maxLength={300}
              disabled={cancellingOrder}
              value={cancelReasonDraft}
              onChange={(e) => setCancelReasonDraft(e.target.value)}
              placeholder={t.customerPortal.cancelReasonPlaceholder}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={cancellingOrder}
                onClick={() => setCancelTargetOrder(null)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                disabled={cancellingOrder}
                onClick={handleConfirmCancelOrder}
                className="rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
              >
                {t.customerPortal.confirmCancelBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customer Order Receipt Modal */}
      {receiptOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {t.customerPortal.receiptTitle}
                </h3>
                <p className="text-xs font-mono text-slate-500">{receiptOrder.order_number}</p>
              </div>
              <button
                type="button"
                onClick={() => setReceiptOrder(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label={t.common.close}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs font-mono max-h-[70vh] overflow-y-auto">
              <div className="text-center space-y-0.5 pb-2 border-b border-dashed border-slate-300 dark:border-slate-700">
                <div className="font-sans text-sm font-bold text-slate-900 dark:text-slate-100">
                  {storeName}
                </div>
                {storefront?.address && (
                  <div className="font-sans text-[11px] text-slate-500">{storefront.address}</div>
                )}
                {storefront?.phone && (
                  <div className="text-[11px] text-slate-500">{storefront.phone}</div>
                )}
              </div>
              <div className="space-y-1 text-slate-600 dark:text-slate-300">
                <div>{receiptOrder.customer_name} · {receiptOrder.customer_phone}</div>
                <div>{formatDateTime(receiptOrder.created_at)}</div>
                <div>{receiptOrder.delivery_address}</div>
                <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                  {t.customerPortal.paymentMethodLabel}: {SELCOM_PAYMENT_LABEL}
                  {receiptOrder.payment_reference ? ` (${receiptOrder.payment_reference})` : ''}
                </div>
              </div>
              <div className="border-t border-b border-dashed border-slate-300 dark:border-slate-700 py-2 space-y-1.5">
                {receiptOrder.items.map((it, i) => (
                  <div key={`${receiptOrder.id}-rcp-${i}`} className="flex justify-between gap-2">
                    <span className="font-sans truncate">
                      {formatQuantity(it.quantity)} {it.unit} × {lang === 'sw' ? it.name_sw : it.name_en}
                    </span>
                    <span className="shrink-0">
                      {formatMoney(it.line_total, receiptOrder.currency_code)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="space-y-1">
                {Number(receiptOrder.delivery_fee || 0) > 0 && (
                  <>
                    <div className="flex justify-between">
                      <span>{t.customerPortal.subtotalLabel}</span>
                      <span>
                        {formatMoney(
                          receiptOrder.subtotal_amount ??
                            Math.max(0, receiptOrder.total_amount - Number(receiptOrder.delivery_fee || 0)),
                          receiptOrder.currency_code
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>{t.customerPortal.deliveryFeeLabel}</span>
                      <span>
                        {formatMoney(Number(receiptOrder.delivery_fee || 0), receiptOrder.currency_code)}
                      </span>
                    </div>
                    <div className="font-sans text-[10px] text-amber-700 dark:text-amber-300 leading-snug pt-0.5">
                      {t.customerPortal.deliveryFeeNote}
                    </div>
                  </>
                )}
                <div className="flex justify-between text-sm font-bold text-slate-900 dark:text-slate-100 pt-1">
                  <span>{t.customerPortal.totalLabel}</span>
                  <span>{formatMoney(receiptOrder.total_amount, receiptOrder.currency_code)}</span>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 px-5 py-3 border-t border-slate-200 dark:border-slate-800 print:hidden">
              <button
                type="button"
                onClick={() => handleDownloadReceiptTxt(receiptOrder)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{t.customerPortal.downloadTxtBtn}</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-semibold text-white"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>{t.customerPortal.printBtn}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
