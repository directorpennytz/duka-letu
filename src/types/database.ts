export type Language = 'en' | 'sw';
export type ThemeMode = 'light' | 'dark';

export type StaffRole =
  | 'admin'
  | 'accountant'
  | 'inventory_registrar'
  | 'cashier'
  | 'expense_recorder';

export type PermissionKey =
  | 'pos.sell'
  | 'pos.discount'
  | 'pos.void'
  | 'sales.view'
  | 'inventory.view'
  | 'inventory.create'
  | 'inventory.edit'
  | 'inventory.view_cost'
  | 'purchasing.manage'
  | 'expenses.create'
  | 'expenses.view_all'
  | 'finance.view_profit'
  | 'finance.reports'
  | 'customers.manage'
  | 'orders.manage'
  | 'customers.chat'
  | 'users.manage'
  | 'roles.manage'
  | 'settings.manage'
  | 'audit.view';

export type CurrencyCode = 'TZS' | 'KES' | 'USD' | 'EUR' | 'UGX' | 'GBP';

export type PaymentMethod =
  | 'cash'
  | 'mobile_money'
  | 'card'
  | 'bank_transfer'
  | 'credit';

export type PaymentStatus =
  | 'paid'
  | 'partial'
  | 'credit'
  | 'partial_refund'
  | 'refunded';

export type ExpenseCategory =
  | 'rent'
  | 'utilities'
  | 'salaries'
  | 'restocking'
  | 'transport'
  | 'miscellaneous';

export type PurchaseOrderStatus = 'ordered' | 'received' | 'cancelled';

export type RefundReason =
  | 'damaged'
  | 'wrong_item'
  | 'defective'
  | 'customer_changed_mind'
  | 'other';

export interface StoreSettings {
  id: string;
  store_name: string;
  store_tagline: string;
  currency_code: CurrencyCode;
  tax_rate: number;
  tax_enabled: boolean;
  tax_inclusive?: boolean;
  idle_lock_minutes?: number;
  receipt_header: string;
  receipt_footer_en: string;
  receipt_footer_sw: string;
  address: string;
  phone: string;
  tin_number: string;
  delivery_fee?: number;
  payment_instructions?: string;
  role_permissions?: Record<StaffRole, PermissionKey[]>;
  updated_at: string;
}

export type StaffSex = 'male' | 'female' | 'other' | '';

export interface StaffUser {
  id: string;
  auth_user_id: string | null;
  full_name: string;
  email: string;
  role: StaffRole;
  permissions?: PermissionKey[];
  phone: string;
  sex?: StaffSex;
  age?: number | null;
  date_of_birth?: string;
  avatar_url?: string;
  address?: string;
  bio?: string;
  emergency_contact?: string;
  is_active: boolean;
  is_protected?: boolean;
  has_password?: boolean;
  last_login_at?: string | null;
  created_at: string;
}

export interface OnlinePresenceEntry {
  sessionId: string;
  userId: string;
  fullName: string;
  email?: string;
  role: StaffRole;
  module: AppModule;
  lastSeen: number;
  tabsCount?: number;
}

export interface Category {
  id: string;
  name_en: string;
  name_sw: string;
  slug: string;
  created_at: string;
}

export interface Supplier {
  id: string;
  name: string;
  contact_person: string;
  phone: string;
  email: string;
  address: string;
  created_at: string;
}

export interface Product {
  id: string;
  sku: string;
  barcode: string;
  name_en: string;
  name_sw: string;
  category_id: string;
  supplier_id: string | null;
  buying_price: number;
  selling_price: number;
  stock_quantity: number;
  reorder_level: number;
  unit: string;
  batch_number?: string;
  expiry_date?: string | null;
  has_image?: boolean;
  image_updated_at?: string;
  image_url?: string;
  is_active: boolean;
  created_at: string;
}

export interface Customer {
  id: string;
  full_name: string;
  phone: string;
  email: string;
  address: string;
  credit_limit: number;
  current_debt: number;
  created_at: string;
}

export interface Sale {
  id: string;
  receipt_number: string;
  customer_id: string | null;
  staff_id: string | null;
  staff_name?: string;
  cash_shift_id?: string | null;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
  amount_paid: number;
  balance_due: number;
  refunded_amount?: number;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  notes: string;
  created_at: string;
}

export interface SaleItem {
  id: string;
  sale_id: string;
  product_id: string;
  product_name_en: string;
  product_name_sw: string;
  sku: string;
  quantity: number;
  returned_quantity?: number;
  unit_price: number;
  unit_cost?: number;
  discount_amount: number;
  line_total: number;
}

export interface SaleReturnItem {
  sale_item_id: string;
  product_id: string;
  product_name_en: string;
  product_name_sw: string;
  quantity: number;
  refund_amount: number;
}

export interface SaleReturn {
  id: string;
  return_number: string;
  sale_id: string;
  receipt_number: string;
  staff_id: string | null;
  staff_name: string;
  reason: RefundReason;
  notes: string;
  total_refund: number;
  restock_items: boolean;
  items: SaleReturnItem[];
  created_at: string;
}

export interface CashShift {
  id: string;
  shift_number: string;
  staff_id: string;
  staff_name: string;
  status: 'open' | 'closed';
  opening_float: number;
  closing_cash_counted: number | null;
  expected_cash: number;
  variance: number | null;
  total_cash_sales: number;
  total_mobile_sales: number;
  total_card_sales: number;
  total_bank_sales: number;
  total_credit_sales: number;
  total_refunds: number;
  orders_count: number;
  opened_at: string;
  closed_at: string | null;
  notes: string;
}

export interface DebtPayment {
  id: string;
  customer_id: string;
  sale_id: string | null;
  staff_id: string | null;
  staff_name?: string;
  amount: number;
  payment_method: Exclude<PaymentMethod, 'credit'>;
  notes: string;
  created_at: string;
}

export interface PurchaseOrder {
  id: string;
  po_number: string;
  supplier_id: string;
  product_id: string;
  quantity: number;
  unit_cost: number;
  total_cost: number;
  status: PurchaseOrderStatus;
  expected_date: string;
  received_at: string | null;
  staff_id?: string | null;
  staff_name?: string;
  notes: string;
  created_at: string;
}

export interface Expense {
  id: string;
  category: ExpenseCategory;
  expense_name?: string;
  description: string;
  amount: number;
  payment_method: Exclude<PaymentMethod, 'credit'>;
  recipient_phone?: string;
  expense_date: string;
  staff_id: string | null;
  staff_name?: string;
  notes: string;
  created_at: string;
}

export interface AuditLog {
  id: string;
  staff_id: string | null;
  staff_name: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
  created_at: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
  discountAmount: number;
}

export interface HeldCart {
  id: string;
  label: string;
  items: CartItem[];
  cartDiscount: number;
  customerId: string;
  notes: string;
  savedAt: string;
}

export interface CheckoutPayload {
  items: CartItem[];
  customerId: string | null;
  staffId: string | null;
  staffName: string;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  amountPaid: number;
  balanceDue: number;
  paymentMethod: PaymentMethod;
  notes: string;
}

export interface SecurityStatusSummary {
  mode: 'server' | 'supabase';
  activeSessionsCount: number;
  lockedAccountsCount: number;
  failedLogins24h: number;
  adminPasscodeFromEnv: boolean;
  scryptHashingEnabled: boolean;
  idleLockMinutes: number;
  rlsRequired: boolean;
}

export type AppModule =
  | 'dashboard'
  | 'pos'
  | 'sales'
  | 'orders'
  | 'inventory'
  | 'customers'
  | 'expenses'
  | 'users'
  | 'settings'
  | 'downloads'
  | 'profile'
  | 'members_sms';

export interface StorefrontInfo {
  id: string;
  store_name: string;
  store_tagline: string;
  currency_code: CurrencyCode;
  phone: string;
  address: string;
  delivery_fee?: number;
  payment_instructions?: string;
  updated_at?: string;
}

export interface StorefrontProduct {
  id: string;
  sku: string;
  name_en: string;
  name_sw: string;
  category_id: string;
  category_name_en: string;
  category_name_sw: string;
  selling_price: number;
  stock_quantity: number;
  unit: string;
  has_image?: boolean;
  image_updated_at?: string;
  image_url?: string;
  is_active: boolean;
}

export interface CustomerAccount {
  id: string;
  auth_user_id: string;
  full_name: string;
  email: string;
  phone: string;
  delivery_address: string;
  created_at: string;
}

export type CustomerOrderStatus =
  | 'pending'
  | 'processing'
  | 'in_transit'
  | 'rejected'
  | 'completed';

export interface CustomerOrderItem {
  product_id: string;
  name_en: string;
  name_sw: string;
  sku: string;
  unit: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export type CustomerOrderFulfillmentType = 'delivery' | 'pickup';
export type CustomerOrderPaymentMethod = 'cash' | 'mobile_money' | 'bank_transfer' | 'card';

export interface CustomerOrder {
  id: string;
  order_number: string;
  customer_uid: string;
  customer_name: string;
  customer_phone: string;
  fulfillment_type?: CustomerOrderFulfillmentType;
  delivery_address: string;
  delivery_lat?: number | null;
  delivery_lng?: number | null;
  delivery_place_id?: string;
  delivery_notes: string;
  items: CustomerOrderItem[];
  subtotal_amount?: number;
  delivery_fee?: number;
  total_amount: number;
  currency_code: CurrencyCode;
  payment_method?: CustomerOrderPaymentMethod;
  payment_reference?: string;
  status: CustomerOrderStatus;
  staff_note: string;
  rejection_reason: string;
  handled_by_uid: string;
  handled_by_name: string;
  received_at: string | null;
  sale_id?: string;
  inventory_sale_applied?: boolean;
  inventory_restored?: boolean;
  staff_unread: number;
  customer_unread: number;
  last_message_at: string | null;
  last_message_preview: string;
  created_at: string;
  updated_at: string;
}

export interface OrderMessage {
  id: string;
  order_id: string;
  sender_uid: string;
  sender_name: string;
  sender_role: 'customer' | 'staff';
  text: string;
  created_at: string;
}

export interface StaffDirectoryMember {
  id: string;
  full_name: string;
  role: StaffRole;
  avatar_url?: string;
  is_active: boolean;
}

export type MemberSmsMessageType = 'text' | 'voice';

export interface MemberSmsThread {
  id: string;
  participants: string[];
  uid_low: string;
  uid_high: string;
  unread_low: number;
  unread_high: number;
  last_sender_uid: string;
  last_message_type: MemberSmsMessageType;
  last_message_preview: string;
  last_message_at: string;
  created_at: string;
  updated_at: string;
}

export interface MemberSmsMessage {
  id: string;
  thread_id: string;
  participants: string[];
  sender_uid: string;
  sender_name: string;
  sender_role: StaffRole;
  sender_avatar_url?: string;
  recipient_uid: string;
  message_type: MemberSmsMessageType;
  text: string;
  voice_data_url: string;
  voice_duration_sec: number;
  created_at: string;
}

export type ResetScopeKey =
  | 'sales'
  | 'orders'
  | 'expenses'
  | 'customers'
  | 'inventory'
  | 'purchasing'
  | 'member_sms'
  | 'audit_logs';

export type ArchiveCollectionName =
  | 'sales'
  | 'sale_items'
  | 'sale_returns'
  | 'cash_shifts'
  | 'customer_orders'
  | 'order_messages'
  | 'expenses'
  | 'customers'
  | 'debt_payments'
  | 'products'
  | 'categories'
  | 'suppliers'
  | 'storefront_products'
  | 'product_images'
  | 'purchase_orders'
  | 'member_sms_threads'
  | 'member_sms_messages'
  | 'audit_logs';

export interface DataArchiveMetadata {
  id: string;
  label: string;
  notes: string;
  reset_type: 'full' | 'partial' | 'backup';
  scopes: ResetScopeKey[];
  counts: Partial<Record<ArchiveCollectionName, number>>;
  total_records: number;
  chunk_count: number;
  created_by_uid: string;
  created_by_name: string;
  created_at: string;
}

export interface DataArchiveFull extends DataArchiveMetadata {
  data: Partial<Record<ArchiveCollectionName, Record<string, unknown>[]>>;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}
