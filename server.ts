import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';

type StaffRole =
  | 'admin'
  | 'accountant'
  | 'inventory_registrar'
  | 'cashier'
  | 'expense_recorder';

type PermissionKey =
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

type CurrencyCode = 'TZS' | 'KES' | 'USD' | 'EUR' | 'UGX' | 'GBP';
type PaymentMethod = 'cash' | 'mobile_money' | 'card' | 'bank_transfer' | 'credit';
type PaymentStatus = 'paid' | 'partial' | 'credit' | 'partial_refund' | 'refunded';
type ExpenseCategory = 'rent' | 'utilities' | 'salaries' | 'restocking' | 'transport' | 'miscellaneous';
type RefundReason = 'damaged' | 'wrong_item' | 'defective' | 'customer_changed_mind' | 'other';

interface StoredStaffUser {
  id: string;
  auth_user_id: string | null;
  full_name: string;
  email: string;
  password_hash: string; // scrypt "salt:derivedHex" — NEVER returned to client
  role: StaffRole;
  permissions: PermissionKey[];
  phone: string;
  is_active: boolean;
  is_protected: boolean;
  last_login_at: string | null;
  created_at: string;
}

interface StoreSettings {
  id: string;
  store_name: string;
  store_tagline: string;
  currency_code: CurrencyCode;
  tax_rate: number;
  tax_enabled: boolean;
  tax_inclusive: boolean;
  idle_lock_minutes: number;
  receipt_header: string;
  receipt_footer_en: string;
  receipt_footer_sw: string;
  address: string;
  phone: string;
  tin_number: string;
  delivery_fee?: number;
  payment_instructions?: string;
  role_permissions: Record<StaffRole, PermissionKey[]>;
  updated_at: string;
}

interface ServerStore {
  data_version: number;
  admin_claimed: boolean;
  store_settings: StoreSettings;
  staff_users: StoredStaffUser[];
  categories: Array<{ id: string; name_en: string; name_sw: string; slug: string; created_at: string }>;
  suppliers: Array<{ id: string; name: string; contact_person: string; phone: string; email: string; address: string; created_at: string }>;
  products: Array<{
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
    batch_number: string;
    expiry_date: string | null;
    has_image?: boolean;
    image_updated_at?: string;
    image_url?: string;
    is_active: boolean;
    created_at: string;
  }>;
  customers: Array<{
    id: string;
    full_name: string;
    phone: string;
    email: string;
    address: string;
    credit_limit: number;
    current_debt: number;
    created_at: string;
  }>;
  sales: Array<{
    id: string;
    receipt_number: string;
    customer_id: string | null;
    staff_id: string | null;
    staff_name: string;
    cash_shift_id: string | null;
    subtotal: number;
    discount_amount: number;
    tax_amount: number;
    total_amount: number;
    amount_paid: number;
    balance_due: number;
    refunded_amount: number;
    payment_method: PaymentMethod;
    payment_status: PaymentStatus;
    notes: string;
    created_at: string;
  }>;
  sale_items: Array<{
    id: string;
    sale_id: string;
    product_id: string;
    product_name_en: string;
    product_name_sw: string;
    sku: string;
    quantity: number;
    returned_quantity: number;
    unit_price: number;
    unit_cost?: number;
    discount_amount: number;
    line_total: number;
  }>;
  sale_returns: Array<{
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
    items: Array<{
      sale_item_id: string;
      product_id: string;
      product_name_en: string;
      product_name_sw: string;
      quantity: number;
      refund_amount: number;
    }>;
    created_at: string;
  }>;
  cash_shifts: Array<{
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
  }>;
  debt_payments: Array<{
    id: string;
    customer_id: string;
    sale_id: string | null;
    staff_id: string | null;
    staff_name: string;
    amount: number;
    payment_method: Exclude<PaymentMethod, 'credit'>;
    notes: string;
    created_at: string;
  }>;
  purchase_orders: Array<{
    id: string;
    po_number: string;
    supplier_id: string;
    product_id: string;
    quantity: number;
    unit_cost: number;
    total_cost: number;
    status: 'ordered' | 'received' | 'cancelled';
    expected_date: string;
    received_at: string | null;
    staff_id: string | null;
    staff_name: string;
    notes: string;
    created_at: string;
  }>;
  expenses: Array<{
    id: string;
    category: ExpenseCategory;
    expense_name?: string;
    description: string;
    amount: number;
    payment_method: Exclude<PaymentMethod, 'credit'>;
    recipient_phone?: string;
    expense_date: string;
    staff_id: string | null;
    staff_name: string;
    notes: string;
    created_at: string;
  }>;
  audit_logs: Array<{
    id: string;
    staff_id: string | null;
    staff_name: string;
    action: string;
    entity_type: string;
    entity_id: string;
    details: string;
    created_at: string;
  }>;
  data_archives?: Array<{
    id: string;
    label: string;
    notes: string;
    reset_type: 'full' | 'partial' | 'backup';
    scopes: string[];
    counts: Record<string, number>;
    total_records: number;
    chunk_count: number;
    created_by_uid: string;
    created_by_name: string;
    created_at: string;
    data: Record<string, Record<string, unknown>[]>;
  }>;
}

interface SessionRecord {
  token: string;
  userId: string;
  sessionId: string;
  createdAt: number;
  lastActivityAt: number;
  expiresAt: number;
  module: string;
}

interface RateLimitBucket {
  failures: number;
  firstFailureAt: number;
  lockedUntil: number;
}

const ALL_PERMISSIONS: PermissionKey[] = [
  'pos.sell',
  'pos.discount',
  'pos.void',
  'sales.view',
  'inventory.view',
  'inventory.create',
  'inventory.edit',
  'inventory.view_cost',
  'purchasing.manage',
  'expenses.create',
  'expenses.view_all',
  'finance.view_profit',
  'finance.reports',
  'customers.manage',
  'orders.manage',
  'customers.chat',
  'users.manage',
  'roles.manage',
  'settings.manage',
  'audit.view',
];

const DEFAULT_ROLE_PERMISSIONS: Record<StaffRole, PermissionKey[]> = {
  admin: [...ALL_PERMISSIONS],
  accountant: [
    'sales.view',
    'inventory.view',
    'inventory.view_cost',
    'purchasing.manage',
    'expenses.create',
    'expenses.view_all',
    'finance.view_profit',
    'finance.reports',
    'customers.manage',
    'orders.manage',
    'customers.chat',
    'audit.view',
  ],
  inventory_registrar: [
    'inventory.view',
    'inventory.create',
    'inventory.edit',
    'inventory.view_cost',
    'purchasing.manage',
  ],
  cashier: [
    'pos.sell',
    'pos.discount',
    'sales.view',
    'inventory.view',
    'customers.manage',
    'orders.manage',
    'customers.chat',
  ],
  expense_recorder: ['expenses.create', 'expenses.view_all'],
};

const VALID_ROLES: StaffRole[] = ['admin', 'accountant', 'inventory_registrar', 'cashier', 'expense_recorder'];
const VALID_CURRENCIES: CurrencyCode[] = ['TZS', 'KES', 'USD', 'EUR', 'UGX', 'GBP'];
const VALID_PAYMENT_METHODS: PaymentMethod[] = ['cash', 'mobile_money', 'card', 'bank_transfer', 'credit'];
const VALID_EXPENSE_CATEGORIES: ExpenseCategory[] = ['rent', 'utilities', 'salaries', 'restocking', 'transport', 'miscellaneous'];
const VALID_REFUND_REASONS: RefundReason[] = ['damaged', 'wrong_item', 'defective', 'customer_changed_mind', 'other'];

// Security constants
const DATA_DIR = path.resolve(process.cwd(), '.data');
const DATA_FILE = path.join(DATA_DIR, 'store.json');
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours max lifetime
const MAX_LOGIN_FAILURES = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
const PRESENCE_TTL_MS = 20 * 1000;

const ENV_ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'info@admin.co.tz').trim().toLowerCase();
const ENV_ADMIN_PASSCODE = (process.env.ADMIN_BOOTSTRAP_PASSCODE || '').trim();

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  if (typeof password !== 'string' || password.length === 0 || password.length > 128) return false;
  if (!storedHash || !storedHash.includes(':')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const expectedBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = crypto.scryptSync(password, salt, expectedBuf.length);
    if (expectedBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, derivedBuf);
  } catch {
    return false;
  }
}

const ENV_ADMIN_HASH = ENV_ADMIN_PASSCODE ? hashPassword(ENV_ADMIN_PASSCODE) : '';

function isStrongPassword(password: string): boolean {
  if (typeof password !== 'string' || password.length < 10 || password.length > 128) return false;
  const checks = [
    /[A-Z]/.test(password),
    /[a-z]/.test(password),
    /[0-9]/.test(password),
    /[^A-Za-z0-9]/.test(password),
  ];
  return checks.filter(Boolean).length >= 3;
}

function cleanStr(val: unknown, maxLen = 200): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function cleanNum(val: unknown, min = 0, max = 1_000_000_000_000): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function cleanInt(val: unknown, min = 0, max = 1_000_000_000): number {
  return Math.round(cleanNum(val, min, max));
}

function safeId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

const PARAM_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ALLOWED_CLIENT_AUDIT_ACTIONS = new Set([
  'EXPORT_PDF',
  'EXPORT_CSV',
  'PRINT_RECEIPT',
  'ACCESS_DENIED',
  'MODULE_VIEW',
]);
const MAX_RATE_LIMIT_ENTRIES = 5000;
const API_WINDOW_MS = 60 * 1000;
const API_MAX_REQ_PER_WINDOW = 180;
const apiRequestCounters = new Map<string, { count: number; resetAt: number }>();

function isValidParamId(val: unknown): val is string {
  return typeof val === 'string' && PARAM_ID_RE.test(val);
}

function pruneMapCap<K, V>(map: Map<K, V>, maxEntries: number): void {
  if (map.size <= maxEntries) return;
  const excess = map.size - maxEntries;
  let removed = 0;
  for (const key of map.keys()) {
    map.delete(key);
    removed += 1;
    if (removed >= excess) break;
  }
}

function checkApiRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const bucket = apiRequestCounters.get(ip);
  if (!bucket || now >= bucket.resetAt) {
    if (apiRequestCounters.size >= MAX_RATE_LIMIT_ENTRIES) {
      for (const [k, v] of apiRequestCounters.entries()) {
        if (now >= v.resetAt) apiRequestCounters.delete(k);
      }
      pruneMapCap(apiRequestCounters, MAX_RATE_LIMIT_ENTRIES - 1);
    }
    apiRequestCounters.set(ip, { count: 1, resetAt: now + API_WINDOW_MS });
    return { allowed: true, retryAfterSec: 0 };
  }
  bucket.count += 1;
  if (bucket.count > API_MAX_REQ_PER_WINDOW) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function daysAgoIso(days: number, hour = 11): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, 20, 0, 0);
  return d.toISOString();
}

function daysAgoDate(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

function createInitialServerStore(): ServerStore {
  return {
    data_version: 1,
    admin_claimed: false,
    store_settings: {
      id: 'store-01',
      store_name: 'DP TECHNOLOGY',
      store_tagline: 'Modern Retail & Wholesale Supply',
      currency_code: 'TZS',
      tax_rate: 18,
      tax_enabled: true,
      tax_inclusive: false,
      idle_lock_minutes: 15,
      receipt_header: 'Karibu Tena · Welcome Again',
      receipt_footer_en: 'Thank you for shopping with us. Keep receipt for exchanges within 7 days.',
      receipt_footer_sw: 'Asante kwa kununua nasi. Tunza risiti kwa mabadilishano ndani ya siku 7.',
      address: 'Samora Avenue, Plot 42, Dar es Salaam',
      phone: '+255 714 550 820',
      tin_number: 'TIN-104-882-910',
      delivery_fee: 10000,
      payment_instructions: 'Selcom Lipa Namba: 70105879 · Jina: Penius Nkungu',
      role_permissions: {
        admin: [...DEFAULT_ROLE_PERMISSIONS.admin],
        accountant: [...DEFAULT_ROLE_PERMISSIONS.accountant],
        inventory_registrar: [...DEFAULT_ROLE_PERMISSIONS.inventory_registrar],
        cashier: [...DEFAULT_ROLE_PERMISSIONS.cashier],
        expense_recorder: [...DEFAULT_ROLE_PERMISSIONS.expense_recorder],
      },
      updated_at: daysAgoIso(1),
    },
    // No plaintext passwords seeded! Admin sets password via first-run claim or ADMIN_BOOTSTRAP_PASSCODE secret.
    staff_users: [
      {
        id: 'staff-admin',
        auth_user_id: null,
        full_name: 'Super Admin',
        email: ENV_ADMIN_EMAIL,
        password_hash: '',
        role: 'admin',
        permissions: [...DEFAULT_ROLE_PERMISSIONS.admin],
        phone: '+255 714 000 001',
        is_active: true,
        is_protected: true,
        last_login_at: null,
        created_at: daysAgoIso(90),
      },
    ],
    categories: [
      { id: 'cat-bev', name_en: 'Beverages & Coffee', name_sw: 'Vinywaji na Kahawa', slug: 'beverages', created_at: daysAgoIso(50) },
      { id: 'cat-staples', name_en: 'Grains & Pantry', name_sw: 'Nafaka na Chakula', slug: 'grains-pantry', created_at: daysAgoIso(50) },
      { id: 'cat-dairy', name_en: 'Dairy & Bakery', name_sw: 'Maziwa na Mikate', slug: 'dairy-bakery', created_at: daysAgoIso(50) },
      { id: 'cat-home', name_en: 'Home & Personal Care', name_sw: 'Usafi na Nyumbani', slug: 'home-care', created_at: daysAgoIso(50) },
      { id: 'cat-elec', name_en: 'Mobile & Accessories', name_sw: 'Simu na Vifaa', slug: 'electronics', created_at: daysAgoIso(50) },
    ],
    suppliers: [
      {
        id: 'sup-kilimanjaro',
        name: 'Kilimanjaro Foods & Beverages Ltd',
        contact_person: 'Grace Mollel',
        phone: '+255 755 201 890',
        email: 'orders@kilimanjarofoods.co.tz',
        address: 'Arusha Industrial Area',
        created_at: daysAgoIso(45),
      },
      {
        id: 'sup-pwani',
        name: 'Pwani Wholesale Distributors',
        contact_person: 'Salim Bakari',
        phone: '+255 712 409 300',
        email: 'supply@pwaniwholesale.co.tz',
        address: 'Kariakoo Market District, Dar es Salaam',
        created_at: daysAgoIso(45),
      },
      {
        id: 'sup-eastafrica',
        name: 'East Africa Tech Imports',
        contact_person: 'Kelvin Ochieng',
        phone: '+254 722 814 550',
        email: 'b2b@eatechimports.com',
        address: 'Mombasa Road Logistics Hub',
        created_at: daysAgoIso(40),
      },
    ],
    products: [
      { id: 'prod-1', sku: 'SKU-1001', barcode: '620100100101', name_en: 'Kilimanjaro Arabica Coffee 500g', name_sw: 'Kahawa ya Arabika Kilimanjaro 500g', category_id: 'cat-bev', supplier_id: 'sup-kilimanjaro', buying_price: 11500, selling_price: 16500, stock_quantity: 42, reorder_level: 10, unit: 'pack', batch_number: 'KLM-26A', expiry_date: daysAgoDate(-180), is_active: true, created_at: daysAgoIso(40) },
      { id: 'prod-2', sku: 'SKU-1002', barcode: '620100100102', name_en: 'Pure Cane Sugar 2kg', name_sw: 'Sukari ya Miwa 2kg', category_id: 'cat-staples', supplier_id: 'sup-pwani', buying_price: 5400, selling_price: 7200, stock_quantity: 8, reorder_level: 15, unit: 'bag', batch_number: 'SGR-104', expiry_date: daysAgoDate(-240), is_active: true, created_at: daysAgoIso(40) },
      { id: 'prod-3', sku: 'SKU-1003', barcode: '620100100103', name_en: 'Basmati Aromatic Rice 5kg', name_sw: 'Mchele wa Basmati 5kg', category_id: 'cat-staples', supplier_id: 'sup-pwani', buying_price: 16000, selling_price: 22000, stock_quantity: 28, reorder_level: 8, unit: 'bag', batch_number: 'RCE-882', expiry_date: daysAgoDate(-300), is_active: true, created_at: daysAgoIso(38) },
      { id: 'prod-4', sku: 'SKU-1004', barcode: '620100100104', name_en: 'Fresh UHT Whole Milk 1L', name_sw: 'Maziwa Halisi ya UHT 1L', category_id: 'cat-dairy', supplier_id: 'sup-kilimanjaro', buying_price: 2600, selling_price: 3800, stock_quantity: 64, reorder_level: 20, unit: 'carton', batch_number: 'MLK-09B', expiry_date: daysAgoDate(-14), is_active: true, created_at: daysAgoIso(35) },
      { id: 'prod-5', sku: 'SKU-1005', barcode: '620100100105', name_en: 'Sunflower Cooking Oil 3L', name_sw: 'Mafuta ya Kupikia ya Alizeti 3L', category_id: 'cat-staples', supplier_id: 'sup-pwani', buying_price: 14500, selling_price: 19500, stock_quantity: 5, reorder_level: 10, unit: 'bottle', batch_number: 'OIL-33', expiry_date: daysAgoDate(-120), is_active: true, created_at: daysAgoIso(32) },
      { id: 'prod-6', sku: 'SKU-1006', barcode: '620100100106', name_en: 'USB-C Fast Charger 30W', name_sw: 'Chaja ya Haraka USB-C 30W', category_id: 'cat-elec', supplier_id: 'sup-eastafrica', buying_price: 22000, selling_price: 35000, stock_quantity: 19, reorder_level: 6, unit: 'pcs', batch_number: 'TCH-30W', expiry_date: null, is_active: true, created_at: daysAgoIso(28) },
      { id: 'prod-7', sku: 'SKU-1007', barcode: '620100100107', name_en: 'Herbal Bath Soap (4-Pack)', name_sw: 'Sabuni ya Kuogea ya Mimea (Pakiti 4)', category_id: 'cat-home', supplier_id: 'sup-pwani', buying_price: 4200, selling_price: 6500, stock_quantity: 0, reorder_level: 12, unit: 'pack', batch_number: 'SOP-12', expiry_date: daysAgoDate(-360), is_active: true, created_at: daysAgoIso(25) },
      { id: 'prod-8', sku: 'SKU-1008', barcode: '620100100108', name_en: 'Mango & Passion Juice 1L', name_sw: 'Juisi ya Embe na Pesheni 1L', category_id: 'cat-bev', supplier_id: 'sup-kilimanjaro', buying_price: 2900, selling_price: 4500, stock_quantity: 37, reorder_level: 12, unit: 'bottle', batch_number: 'JUC-19', expiry_date: daysAgoDate(-20), is_active: true, created_at: daysAgoIso(22) },
      { id: 'prod-9', sku: 'SKU-1009', barcode: '620100100109', name_en: 'Multipurpose Laundry Detergent 2kg', name_sw: 'Sabuni ya Unga ya Kufulia 2kg', category_id: 'cat-home', supplier_id: 'sup-pwani', buying_price: 6800, selling_price: 9800, stock_quantity: 23, reorder_level: 8, unit: 'bag', batch_number: 'DET-04', expiry_date: null, is_active: true, created_at: daysAgoIso(20) },
      { id: 'prod-10', sku: 'SKU-1010', barcode: '620100100110', name_en: 'Artisan Whole Wheat Loaf', name_sw: 'Mkate wa Ngano Kamili', category_id: 'cat-dairy', supplier_id: 'sup-kilimanjaro', buying_price: 1800, selling_price: 2800, stock_quantity: 6, reorder_level: 10, unit: 'loaf', batch_number: 'BKR-D4', expiry_date: daysAgoDate(-3), is_active: true, created_at: daysAgoIso(18) },
      { id: 'prod-11', sku: 'SKU-1011', barcode: '620100100111', name_en: 'Wireless Earbuds Pro', name_sw: 'Visikilizaji Bila Waya Pro', category_id: 'cat-elec', supplier_id: 'sup-eastafrica', buying_price: 42000, selling_price: 65000, stock_quantity: 11, reorder_level: 4, unit: 'box', batch_number: 'AUD-55', expiry_date: null, is_active: true, created_at: daysAgoIso(16) },
      { id: 'prod-12', sku: 'SKU-1012', barcode: '620100100112', name_en: 'Spiced Chai Tea Leaves 250g', name_sw: 'Majani ya Chai ya Viungo 250g', category_id: 'cat-bev', supplier_id: 'sup-kilimanjaro', buying_price: 3500, selling_price: 5500, stock_quantity: 31, reorder_level: 10, unit: 'pack', batch_number: 'TEA-07', expiry_date: daysAgoDate(-200), is_active: true, created_at: daysAgoIso(14) },
    ],
    customers: [
      { id: 'cust-1', full_name: 'Baraka Enterprises', phone: '+255 718 441 902', email: 'accounts@barakaent.co.tz', address: 'Kinondoni B, Dar es Salaam', credit_limit: 500000, current_debt: 118000, created_at: daysAgoIso(35) },
      { id: 'cust-2', full_name: 'Fatuma Juma', phone: '+255 762 908 112', email: 'fatuma.j@gmail.com', address: 'Mikocheni A, Dar es Salaam', credit_limit: 250000, current_debt: 42480, created_at: daysAgoIso(28) },
      { id: 'cust-3', full_name: 'Kibo Cafe & Bistro', phone: '+255 754 119 887', email: 'kitchen@kibocafe.co.tz', address: 'Oysterbay, Dar es Salaam', credit_limit: 800000, current_debt: 0, created_at: daysAgoIso(20) },
    ],
    sales: [
      { id: 'sale-1', receipt_number: 'RCP-2026-0101', customer_id: 'cust-3', staff_id: 'staff-admin', staff_name: 'Super Admin', cash_shift_id: null, subtotal: 132000, discount_amount: 0, tax_amount: 23760, total_amount: 155760, amount_paid: 155760, balance_due: 0, refunded_amount: 0, payment_method: 'mobile_money', payment_status: 'paid', notes: 'Weekly coffee & milk order', created_at: daysAgoIso(6, 10) },
      { id: 'sale-2', receipt_number: 'RCP-2026-0102', customer_id: 'cust-1', staff_id: 'staff-admin', staff_name: 'Super Admin', cash_shift_id: null, subtotal: 100000, discount_amount: 0, tax_amount: 18000, total_amount: 118000, amount_paid: 0, balance_due: 118000, refunded_amount: 0, payment_method: 'credit', payment_status: 'credit', notes: 'Net-14 corporate credit', created_at: daysAgoIso(5, 14) },
      { id: 'sale-3', receipt_number: 'RCP-2026-0103', customer_id: null, staff_id: 'staff-admin', staff_name: 'Super Admin', cash_shift_id: null, subtotal: 135000, discount_amount: 5000, tax_amount: 23400, total_amount: 153400, amount_paid: 153400, balance_due: 0, refunded_amount: 0, payment_method: 'card', payment_status: 'paid', notes: '', created_at: daysAgoIso(4, 16) },
      { id: 'sale-4', receipt_number: 'RCP-2026-0104', customer_id: 'cust-2', staff_id: 'staff-admin', staff_name: 'Super Admin', cash_shift_id: null, subtotal: 66000, discount_amount: 0, tax_amount: 11880, total_amount: 77880, amount_paid: 35400, balance_due: 42480, refunded_amount: 0, payment_method: 'cash', payment_status: 'partial', notes: 'Balance to be cleared Friday', created_at: daysAgoIso(3, 12) },
      { id: 'sale-5', receipt_number: 'RCP-2026-0105', customer_id: null, staff_id: 'staff-admin', staff_name: 'Super Admin', cash_shift_id: null, subtotal: 94500, discount_amount: 0, tax_amount: 17010, total_amount: 111510, amount_paid: 111510, balance_due: 0, refunded_amount: 0, payment_method: 'mobile_money', payment_status: 'paid', notes: '', created_at: daysAgoIso(2, 15) },
      { id: 'sale-6', receipt_number: 'RCP-2026-0106', customer_id: 'cust-3', staff_id: 'staff-admin', staff_name: 'Super Admin', cash_shift_id: null, subtotal: 158000, discount_amount: 8000, tax_amount: 27000, total_amount: 177000, amount_paid: 177000, balance_due: 0, refunded_amount: 0, payment_method: 'bank_transfer', payment_status: 'paid', notes: 'Bulk pantry supply', created_at: daysAgoIso(1, 11) },
      { id: 'sale-7', receipt_number: 'RCP-2026-0107', customer_id: null, staff_id: 'staff-admin', staff_name: 'Super Admin', cash_shift_id: null, subtotal: 81500, discount_amount: 0, tax_amount: 14670, total_amount: 96170, amount_paid: 96170, balance_due: 0, refunded_amount: 0, payment_method: 'cash', payment_status: 'paid', notes: '', created_at: daysAgoIso(0, 9) },
    ],
    sale_items: [
      { id: 'si-1', sale_id: 'sale-1', product_id: 'prod-1', product_name_en: 'Kilimanjaro Arabica Coffee 500g', product_name_sw: 'Kahawa ya Arabika Kilimanjaro 500g', sku: 'SKU-1001', quantity: 6, returned_quantity: 0, unit_price: 16500, discount_amount: 0, line_total: 99000 },
      { id: 'si-2', sale_id: 'sale-1', product_id: 'prod-4', product_name_en: 'Fresh UHT Whole Milk 1L', product_name_sw: 'Maziwa Halisi ya UHT 1L', sku: 'SKU-1004', quantity: 8, returned_quantity: 0, unit_price: 3800, discount_amount: 0, line_total: 30400 },
      { id: 'si-3', sale_id: 'sale-1', product_id: 'prod-12', product_name_en: 'Spiced Chai Tea Leaves 250g', product_name_sw: 'Majani ya Chai ya Viungo 250g', sku: 'SKU-1012', quantity: 1, returned_quantity: 0, unit_price: 5500, discount_amount: 2900, line_total: 2600 },
      { id: 'si-4', sale_id: 'sale-2', product_id: 'prod-3', product_name_en: 'Basmati Aromatic Rice 5kg', product_name_sw: 'Mchele wa Basmati 5kg', sku: 'SKU-1003', quantity: 3, returned_quantity: 0, unit_price: 22000, discount_amount: 0, line_total: 66000 },
      { id: 'si-5', sale_id: 'sale-2', product_id: 'prod-5', product_name_en: 'Sunflower Cooking Oil 3L', product_name_sw: 'Mafuta ya Kupikia ya Alizeti 3L', sku: 'SKU-1005', quantity: 2, returned_quantity: 0, unit_price: 19500, discount_amount: 5000, line_total: 34000 },
      { id: 'si-6', sale_id: 'sale-3', product_id: 'prod-11', product_name_en: 'Wireless Earbuds Pro', product_name_sw: 'Visikilizaji Bila Waya Pro', sku: 'SKU-1011', quantity: 1, returned_quantity: 0, unit_price: 65000, discount_amount: 0, line_total: 65000 },
      { id: 'si-7', sale_id: 'sale-3', product_id: 'prod-6', product_name_en: 'USB-C Fast Charger 30W', product_name_sw: 'Chaja ya Haraka USB-C 30W', sku: 'SKU-1006', quantity: 2, returned_quantity: 0, unit_price: 35000, discount_amount: 0, line_total: 70000 },
      { id: 'si-8', sale_id: 'sale-4', product_id: 'prod-3', product_name_en: 'Basmati Aromatic Rice 5kg', product_name_sw: 'Mchele wa Basmati 5kg', sku: 'SKU-1003', quantity: 3, returned_quantity: 0, unit_price: 22000, discount_amount: 0, line_total: 66000 },
      { id: 'si-9', sale_id: 'sale-5', product_id: 'prod-1', product_name_en: 'Kilimanjaro Arabica Coffee 500g', product_name_sw: 'Kahawa ya Arabika Kilimanjaro 500g', sku: 'SKU-1001', quantity: 3, returned_quantity: 0, unit_price: 16500, discount_amount: 0, line_total: 49500 },
      { id: 'si-10', sale_id: 'sale-5', product_id: 'prod-8', product_name_en: 'Mango & Passion Juice 1L', product_name_sw: 'Juisi ya Embe na Pesheni 1L', sku: 'SKU-1008', quantity: 10, returned_quantity: 0, unit_price: 4500, discount_amount: 0, line_total: 45000 },
      { id: 'si-11', sale_id: 'sale-6', product_id: 'prod-3', product_name_en: 'Basmati Aromatic Rice 5kg', product_name_sw: 'Mchele wa Basmati 5kg', sku: 'SKU-1003', quantity: 5, returned_quantity: 0, unit_price: 22000, discount_amount: 0, line_total: 110000 },
      { id: 'si-12', sale_id: 'sale-6', product_id: 'prod-9', product_name_en: 'Multipurpose Laundry Detergent 2kg', product_name_sw: 'Sabuni ya Unga ya Kufulia 2kg', sku: 'SKU-1009', quantity: 4, returned_quantity: 0, unit_price: 9800, discount_amount: 0, line_total: 39200 },
      { id: 'si-13', sale_id: 'sale-6', product_id: 'prod-2', product_name_en: 'Pure Cane Sugar 2kg', product_name_sw: 'Sukari ya Miwa 2kg', sku: 'SKU-1002', quantity: 1, returned_quantity: 0, unit_price: 7200, discount_amount: 0, line_total: 7200 },
      { id: 'si-14', sale_id: 'sale-7', product_id: 'prod-6', product_name_en: 'USB-C Fast Charger 30W', product_name_sw: 'Chaja ya Haraka USB-C 30W', sku: 'SKU-1006', quantity: 2, returned_quantity: 0, unit_price: 35000, discount_amount: 0, line_total: 70000 },
      { id: 'si-15', sale_id: 'sale-7', product_id: 'prod-12', product_name_en: 'Spiced Chai Tea Leaves 250g', product_name_sw: 'Majani ya Chai ya Viungo 250g', sku: 'SKU-1012', quantity: 2, returned_quantity: 0, unit_price: 5500, discount_amount: 0, line_total: 11000 },
    ],
    sale_returns: [],
    cash_shifts: [],
    debt_payments: [
      { id: 'dp-1', customer_id: 'cust-1', sale_id: null, staff_id: 'staff-admin', staff_name: 'Super Admin', amount: 45000, payment_method: 'mobile_money', notes: 'M-Pesa Ref MP99281K', created_at: daysAgoIso(3, 10) },
    ],
    purchase_orders: [
      { id: 'po-1', po_number: 'PO-2026-041', supplier_id: 'sup-pwani', product_id: 'prod-7', quantity: 30, unit_cost: 4200, total_cost: 126000, status: 'ordered', expected_date: daysAgoDate(-2), received_at: null, staff_id: 'staff-admin', staff_name: 'Super Admin', notes: 'Urgent restock for out-of-stock bath soap', created_at: daysAgoIso(1, 9) },
      { id: 'po-2', po_number: 'PO-2026-040', supplier_id: 'sup-kilimanjaro', product_id: 'prod-1', quantity: 25, unit_cost: 11500, total_cost: 287500, status: 'received', expected_date: daysAgoDate(3), received_at: daysAgoIso(3, 15), staff_id: 'staff-admin', staff_name: 'Super Admin', notes: 'Verified batch #KLM-99', created_at: daysAgoIso(6, 8) },
    ],
    expenses: [
      { id: 'exp-1', category: 'rent', description: 'Monthly Shop Lease — Samora Branch', amount: 180000, payment_method: 'bank_transfer', expense_date: daysAgoDate(6), staff_id: 'staff-admin', staff_name: 'Super Admin', notes: 'Invoice #RENT-12', created_at: daysAgoIso(6, 9) },
      { id: 'exp-2', category: 'utilities', description: 'TANESCO Prepaid Electricity & Water', amount: 42000, payment_method: 'mobile_money', expense_date: daysAgoDate(4), staff_id: 'staff-admin', staff_name: 'Super Admin', notes: 'LUKU Token #4419', created_at: daysAgoIso(4, 11) },
      { id: 'exp-3', category: 'transport', description: 'Kariakoo Wholesale Delivery Van', amount: 28000, payment_method: 'cash', expense_date: daysAgoDate(2), staff_id: 'staff-admin', staff_name: 'Super Admin', notes: 'Rice & oil delivery haul', created_at: daysAgoIso(2, 13) },
      { id: 'exp-4', category: 'miscellaneous', description: 'Thermal Receipt Paper Rolls (20x)', amount: 16500, payment_method: 'cash', expense_date: daysAgoDate(1), staff_id: 'staff-admin', staff_name: 'Super Admin', notes: '80mm POS printer rolls', created_at: daysAgoIso(1, 16) },
    ],
    audit_logs: [
      { id: 'aud-1', staff_id: 'staff-admin', staff_name: 'System Security', action: 'SYSTEM_HARDENED', entity_type: 'security', entity_id: 'store-01', details: 'Initialized server-side salted scrypt auth and strict RBAC enforcement', created_at: daysAgoIso(0, 8) },
    ],
  };
}

function loadStore(): ServerStore {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<ServerStore>;
      const fallback = createInitialServerStore();
      return {
        ...fallback,
        ...parsed,
        store_settings: { ...fallback.store_settings, ...(parsed.store_settings ?? {}) },
        sale_returns: Array.isArray(parsed.sale_returns) ? parsed.sale_returns : [],
        cash_shifts: Array.isArray(parsed.cash_shifts) ? parsed.cash_shifts : [],
      };
    }
  } catch {
    // Recreate clean store if missing or unreadable
  }
  const initial = createInitialServerStore();
  saveStore(initial);
  return initial;
}

function saveStore(next: ServerStore): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
  const tmpFile = `${DATA_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpFile, DATA_FILE);
}

const store = loadStore();
const sessions = new Map<string, SessionRecord>();
const rateLimits = new Map<string, RateLimitBucket>();

function bumpVersion(): void {
  store.data_version += 1;
}

function pushAudit(
  staffId: string | null,
  staffName: string,
  action: string,
  entityType: string,
  entityId: string,
  details: string
): void {
  store.audit_logs.unshift({
    id: safeId('aud'),
    staff_id: staffId,
    staff_name: cleanStr(staffName, 120) || 'System',
    action: cleanStr(action, 64),
    entity_type: cleanStr(entityType, 64),
    entity_id: cleanStr(entityId, 120),
    details: cleanStr(details, 400),
    created_at: new Date().toISOString(),
  });
  if (store.audit_logs.length > 500) {
    store.audit_logs.length = 500;
  }
}

function sanitizeStaffUser(u: StoredStaffUser) {
  return {
    id: u.id,
    auth_user_id: u.auth_user_id,
    full_name: u.full_name,
    email: u.email,
    role: u.role,
    permissions: u.permissions,
    phone: u.phone,
    is_active: u.is_active,
    is_protected: u.is_protected,
    has_password: Boolean(u.password_hash) || (u.is_protected && Boolean(ENV_ADMIN_HASH)),
    last_login_at: u.last_login_at,
    created_at: u.created_at,
  };
}

function getEffectivePermissions(user: StoredStaffUser): Set<PermissionKey> {
  if (!user.is_active) return new Set<PermissionKey>();
  if (user.role === 'admin') return new Set<PermissionKey>(ALL_PERMISSIONS);
  const perms =
    Array.isArray(user.permissions) && user.permissions.length > 0
      ? user.permissions
      : store.store_settings.role_permissions[user.role] ?? DEFAULT_ROLE_PERMISSIONS[user.role] ?? [];
  return new Set<PermissionKey>(perms);
}

function revokeUserSessions(userId: string, exceptToken?: string): void {
  for (const [token, sess] of sessions.entries()) {
    if (sess.userId === userId && token !== exceptToken) {
      sessions.delete(token);
    }
  }
}

function pruneExpiredSessions(): void {
  const now = Date.now();
  const idleMs = cleanInt(store.store_settings.idle_lock_minutes, 5, 120) * 60 * 1000;
  for (const [token, sess] of sessions.entries()) {
    if (now > sess.expiresAt || now - sess.lastActivityAt > idleMs) {
      sessions.delete(token);
    }
  }
}

function checkRateLimit(key: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const bucket = rateLimits.get(key);
  if (!bucket) return { allowed: true, retryAfterSec: 0 };
  if (bucket.lockedUntil > now) {
    return { allowed: false, retryAfterSec: Math.ceil((bucket.lockedUntil - now) / 1000) };
  }
  if (now - bucket.firstFailureAt > LOCKOUT_DURATION_MS) {
    rateLimits.delete(key);
    return { allowed: true, retryAfterSec: 0 };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function recordLoginFailure(key: string): boolean {
  const now = Date.now();
  const existing = rateLimits.get(key);
  if (!existing || now - existing.firstFailureAt > LOCKOUT_DURATION_MS) {
    if (rateLimits.size >= MAX_RATE_LIMIT_ENTRIES) {
      for (const [k, v] of rateLimits.entries()) {
        if (v.lockedUntil <= now && now - v.firstFailureAt > LOCKOUT_DURATION_MS) {
          rateLimits.delete(k);
        }
      }
      pruneMapCap(rateLimits, MAX_RATE_LIMIT_ENTRIES - 1);
    }
    rateLimits.set(key, { failures: 1, firstFailureAt: now, lockedUntil: 0 });
    return false;
  }
  existing.failures += 1;
  if (existing.failures >= MAX_LOGIN_FAILURES) {
    existing.lockedUntil = now + LOCKOUT_DURATION_MS;
    return true;
  }
  return false;
}

function clearLoginFailures(key: string): void {
  rateLimits.delete(key);
}

function getClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'local';
}

function recalculateShiftTotals(shiftId: string): void {
  const shift = store.cash_shifts.find((s) => s.id === shiftId);
  if (!shift) return;
  const shiftSales = store.sales.filter((s) => s.cash_shift_id === shiftId);
  let cash = 0;
  let mobile = 0;
  let card = 0;
  let bank = 0;
  let credit = 0;
  let refunds = 0;

  for (const s of shiftSales) {
    const netPaid = Math.max(0, Number(s.amount_paid || 0));
    refunds += Number(s.refunded_amount || 0);
    if (s.payment_method === 'cash') cash += netPaid;
    else if (s.payment_method === 'mobile_money') mobile += netPaid;
    else if (s.payment_method === 'card') card += netPaid;
    else if (s.payment_method === 'bank_transfer') bank += netPaid;
    if (s.payment_method === 'credit' || s.balance_due > 0) credit += Number(s.balance_due || 0);
  }

  shift.total_cash_sales = Math.round(cash * 100) / 100;
  shift.total_mobile_sales = Math.round(mobile * 100) / 100;
  shift.total_card_sales = Math.round(card * 100) / 100;
  shift.total_bank_sales = Math.round(bank * 100) / 100;
  shift.total_credit_sales = Math.round(credit * 100) / 100;
  shift.total_refunds = Math.round(refunds * 100) / 100;
  shift.orders_count = shiftSales.length;
  shift.expected_cash = Math.max(0, Math.round((shift.opening_float + cash - refunds) * 100) / 100);
}

function buildScopedBootstrap(user: StoredStaffUser) {
  const perms = getEffectivePermissions(user);
  const canViewCost = perms.has('inventory.view_cost');
  const canManageUsers = perms.has('users.manage') || perms.has('roles.manage');
  const canViewSales = perms.has('sales.view') || perms.has('finance.reports') || perms.has('pos.sell');
  const canViewExpenses = perms.has('expenses.view_all') || perms.has('expenses.create');
  const canViewCustomers = perms.has('customers.manage') || perms.has('pos.sell') || perms.has('sales.view');
  const canViewPurchasing = perms.has('purchasing.manage') || perms.has('finance.view_profit');
  const canViewAudit = perms.has('audit.view');
  const canViewProfit = perms.has('finance.view_profit');

  const scopedProducts = store.products.map((p) => ({
    ...p,
    buying_price: canViewCost ? p.buying_price : 0,
  }));

  const scopedStaff = canManageUsers
    ? store.staff_users.map(sanitizeStaffUser)
    : store.staff_users.map((u) => ({
        id: u.id,
        auth_user_id: null,
        full_name: u.full_name,
        email: u.id === user.id ? u.email : '',
        role: u.role,
        permissions: u.id === user.id ? u.permissions : undefined,
        phone: u.id === user.id ? u.phone : '',
        is_active: u.is_active,
        is_protected: u.is_protected,
        last_login_at: u.id === user.id ? u.last_login_at : null,
        created_at: u.created_at,
      }));

  // Refresh open shifts calculations dynamically
  for (const sh of store.cash_shifts) {
    if (sh.status === 'open') recalculateShiftTotals(sh.id);
  }

  return {
    data_version: store.data_version,
    store_settings: store.store_settings,
    staff_users: scopedStaff,
    categories: store.categories,
    suppliers: store.suppliers,
    products: scopedProducts,
    customers: canViewCustomers ? store.customers : [],
    sales: canViewSales ? store.sales : [],
    sale_items: canViewSales ? store.sale_items : [],
    sale_returns: canViewSales ? store.sale_returns : [],
    cash_shifts: canViewSales || canViewProfit ? store.cash_shifts : [],
    debt_payments: canViewCustomers || canViewProfit ? store.debt_payments : [],
    purchase_orders: canViewPurchasing ? store.purchase_orders : [],
    expenses: canViewExpenses
      ? perms.has('expenses.view_all')
        ? store.expenses
        : store.expenses.filter((e) => e.staff_id === user.id)
      : [],
    audit_logs: canViewAudit ? store.audit_logs : [],
  };
}

interface AuthedRequest extends Request {
  authUser?: StoredStaffUser;
  authSession?: SessionRecord;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  pruneExpiredSessions();
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'UNAUTHORIZED' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const session = sessions.get(token);
  if (!session) {
    res.status(401).json({ error: 'SESSION_EXPIRED' });
    return;
  }
  const user = store.staff_users.find((u) => u.id === session.userId);
  if (!user || !user.is_active) {
    sessions.delete(token);
    res.status(403).json({ error: 'ACCOUNT_SUSPENDED' });
    return;
  }
  session.lastActivityAt = Date.now();
  req.authUser = user;
  req.authSession = session;
  next();
}

function requirePerm(req: AuthedRequest, res: Response, ...needed: PermissionKey[]): boolean {
  const user = req.authUser;
  if (!user) {
    res.status(401).json({ error: 'UNAUTHORIZED' });
    return false;
  }
  const perms = getEffectivePermissions(user);
  if (needed.some((p) => perms.has(p))) return true;
  pushAudit(user.id, user.full_name, 'UNAUTHORIZED_ATTEMPT', 'api_guard', req.path, `Denied ${needed.join(' | ')} on ${req.method} ${req.path}`);
  saveStore(store);
  res.status(403).json({ error: 'FORBIDDEN' });
  return false;
}

function isAdminSetupRequired(): boolean {
  if (ENV_ADMIN_HASH) return false;
  if (store.admin_claimed) return false;
  const admin = store.staff_users.find((u) => u.is_protected);
  return !admin || !admin.password_hash;
}

function createServerApp() {
  const app = express();
  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' || fs.existsSync(path.join(distDir, 'index.html'));
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Hardened HTTP response headers (iframe-compatible for preview)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(), payment=(), usb=()');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self' https: data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://maps.googleapis.com https://maps.gstatic.com https://*.firebaseapp.com https://apis.google.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://maps.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; media-src 'self' data: blob:; connect-src 'self' https: wss:; object-src 'none'; base-uri 'self'; form-action 'self';"
    );
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
    }
    next();
  });

  // Block direct access to hidden/internal paths and encoded traversal
  app.use((req, res, next) => {
    let decoded = '';
    try {
      decoded = decodeURIComponent(req.path).toLowerCase();
    } catch {
      res.status(400).end();
      return;
    }
    const normalized = path.posix.normalize(decoded);
    const blockedPrefixes = [
      '/.data',
      '/.env',
      '/.git',
      '/server.ts',
      '/firestore.rules',
      '/firebase-blueprint.json',
      '/firebase-applet-config.json',
      '/security_spec.md',
      '/walkthrough.md',
      '/package.json',
      '/bun.lock',
      '/tsconfig.json',
      '/vite.config.ts',
      '/eslint.config.mjs',
    ];
    if (
      decoded.includes('..') ||
      decoded.includes('\0') ||
      /\/\.[^/]/.test(decoded) ||
      blockedPrefixes.some((b) => normalized === b || normalized.startsWith(`${b}/`)) ||
      (isProd && (normalized === '/src' || normalized.startsWith('/src/')))
    ) {
      res.status(404).end();
      return;
    }
    next();
  });

  // Global per-IP rate limiting for API routes
  app.use('/api', (req, res, next) => {
    const rl = checkApiRateLimit(getClientIp(req));
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      res.status(429).json({ error: 'RATE_LIMITED', retryAfterSec: rl.retryAfterSec });
      return;
    }
    next();
  });

  app.use(express.json({ limit: '256kb' }));

  // =========================================================
  // AUTH ROUTES (Closed Registration + First-Run Admin Claim)
  // =========================================================
  app.get('/api/auth/status', (_req, res) => {
    res.json({
      needsSetup: isAdminSetupRequired(),
    });
  });

  app.post('/api/auth/setup', (req, res) => {
    if (!isAdminSetupRequired()) {
      res.status(409).json({ error: 'SETUP_ALREADY_COMPLETED' });
      return;
    }
    const ip = getClientIp(req);
    const limit = checkRateLimit(`setup:${ip}`);
    if (!limit.allowed) {
      res.status(429).json({ error: 'RATE_LIMITED', retryAfterSec: limit.retryAfterSec });
      return;
    }

    const email = cleanStr(req.body?.email, 160).toLowerCase();
    const fullName = cleanStr(req.body?.fullName, 120) || 'Super Admin';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !EMAIL_RE.test(email) || !isStrongPassword(password)) {
      recordLoginFailure(`setup:${ip}`);
      res.status(400).json({ error: 'WEAK_PASSWORD_OR_INVALID_EMAIL' });
      return;
    }

    let admin = store.staff_users.find((u) => u.is_protected);
    const nowIso = new Date().toISOString();
    const hashed = hashPassword(password);

    if (admin) {
      admin.email = email;
      admin.full_name = fullName;
      admin.password_hash = hashed;
      admin.role = 'admin';
      admin.permissions = [...ALL_PERMISSIONS];
      admin.is_active = true;
      admin.last_login_at = nowIso;
    } else {
      admin = {
        id: 'staff-admin',
        auth_user_id: null,
        full_name: fullName,
        email,
        password_hash: hashed,
        role: 'admin',
        permissions: [...ALL_PERMISSIONS],
        phone: '',
        is_active: true,
        is_protected: true,
        last_login_at: nowIso,
        created_at: nowIso,
      };
      store.staff_users.unshift(admin);
    }

    store.admin_claimed = true;
    pushAudit(admin.id, admin.full_name, 'INITIAL_ADMIN_CLAIMED', 'security', admin.id, 'Primary Super Admin credentials securely configured (scrypt)');
    bumpVersion();
    saveStore(store);

    const token = crypto.randomBytes(32).toString('base64url');
    const sessionId = crypto.randomUUID();
    const now = Date.now();
    sessions.set(token, {
      token,
      userId: admin.id,
      sessionId,
      createdAt: now,
      lastActivityAt: now,
      expiresAt: now + SESSION_TTL_MS,
      module: 'dashboard',
    });

    res.status(201).json({
      token,
      sessionId,
      user: sanitizeStaffUser(admin),
    });
  });

  app.post('/api/auth/login', (req, res) => {
    pruneExpiredSessions();
    const ip = getClientIp(req);
    const email = cleanStr(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const limitKey = `${ip}:${email || 'unknown'}`;

    const ipLimit = checkRateLimit(`ip:${ip}`);
    if (!ipLimit.allowed) {
      res.status(429).json({ error: 'RATE_LIMITED', retryAfterSec: ipLimit.retryAfterSec });
      return;
    }
    const acctLimit = checkRateLimit(limitKey);
    if (!acctLimit.allowed) {
      res.status(429).json({ error: 'RATE_LIMITED', retryAfterSec: acctLimit.retryAfterSec });
      return;
    }

    if (!email || !password || password.length > 128) {
      res.status(401).json({ error: 'INVALID_CREDENTIALS' });
      return;
    }

    const user = store.staff_users.find((u) => u.email.toLowerCase() === email);
    let passwordMatches = false;

    if (user) {
      // Configured environment passcode always overrides claimed fallback hash for primary admin
      if (user.is_protected && ENV_ADMIN_HASH) {
        passwordMatches = verifyPassword(password, ENV_ADMIN_HASH);
      } else if (user.password_hash) {
        passwordMatches = verifyPassword(password, user.password_hash);
      }
    } else {
      // Perform dummy scrypt work to mitigate timing-based account enumeration
      crypto.scryptSync(password.slice(0, 128), '0123456789abcdef0123456789abcdef', 64);
    }

    if (!user || !passwordMatches) {
      const locked = recordLoginFailure(limitKey);
      if (locked) recordLoginFailure(`ip:${ip}`);
      pushAudit(user?.id ?? null, email || 'Unknown', locked ? 'ACCOUNT_LOCKED_OUT' : 'LOGIN_FAILED', 'auth', user?.id ?? 'unknown', `Failed sign-in attempt from ${ip}`);
      saveStore(store);
      res.status(locked ? 429 : 401).json({
        error: locked ? 'RATE_LIMITED' : 'INVALID_CREDENTIALS',
        ...(locked ? { retryAfterSec: Math.ceil(LOCKOUT_DURATION_MS / 1000) } : {}),
      });
      return;
    }

    if (!user.is_active) {
      pushAudit(user.id, user.full_name, 'LOGIN_REJECTED_SUSPENDED', 'auth', user.id, 'Suspended account attempted sign-in');
      saveStore(store);
      res.status(403).json({ error: 'ACCOUNT_SUSPENDED' });
      return;
    }

    clearLoginFailures(limitKey);
    user.last_login_at = new Date().toISOString();
    pushAudit(user.id, user.full_name, 'LOGIN_SUCCESS', 'auth', user.id, `${user.role} signed in`);
    saveStore(store);

    const token = crypto.randomBytes(32).toString('base64url');
    const sessionId = crypto.randomUUID();
    const now = Date.now();
    sessions.set(token, {
      token,
      userId: user.id,
      sessionId,
      createdAt: now,
      lastActivityAt: now,
      expiresAt: now + SESSION_TTL_MS,
      module: 'dashboard',
    });

    res.json({
      token,
      sessionId,
      user: sanitizeStaffUser(user),
    });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.authSession) {
      sessions.delete(req.authSession.token);
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: sanitizeStaffUser(req.authUser!) });
  });

  app.get('/api/sync/version', requireAuth, (_req, res) => {
    res.json({ version: store.data_version });
  });

  app.get('/api/bootstrap', requireAuth, (req: AuthedRequest, res) => {
    res.json(buildScopedBootstrap(req.authUser!));
  });

  app.post('/api/audit', requireAuth, (req: AuthedRequest, res) => {
    const action = cleanStr(req.body?.action, 64).toUpperCase();
    if (!ALLOWED_CLIENT_AUDIT_ACTIONS.has(action)) {
      res.status(400).json({ error: 'INVALID_AUDIT_ACTION' });
      return;
    }
    const entityType = cleanStr(req.body?.entity_type, 64) || 'app';
    const entityId = cleanStr(req.body?.entity_id, 120);
    const details = cleanStr(req.body?.details, 350);
    pushAudit(req.authUser!.id, req.authUser!.full_name, action, entityType, entityId, details);
    saveStore(store);
    res.json({ ok: true });
  });

  // Presence heartbeat
  app.post('/api/presence', requireAuth, (req: AuthedRequest, res) => {
    const mod = cleanStr(req.body?.module, 40) || 'dashboard';
    if (req.authSession) {
      req.authSession.module = mod;
      req.authSession.lastActivityAt = Date.now();
    }
    const now = Date.now();
    const canSeeEmails = getEffectivePermissions(req.authUser!).has('users.manage');
    const online = Array.from(sessions.values())
      .filter((s) => now - s.lastActivityAt <= PRESENCE_TTL_MS + 5_000)
      .map((s) => {
        const u = store.staff_users.find((st) => st.id === s.userId);
        if (!u) return null;
        return {
          sessionId: s.sessionId,
          userId: u.id,
          fullName: u.full_name,
          email: canSeeEmails ? u.email : '',
          role: u.role,
          module: s.module,
          lastSeen: s.lastActivityAt,
        };
      })
      .filter(Boolean);
    res.json({ online });
  });

  // Security overview & self password change
  app.get('/api/security/status', requireAuth, (req: AuthedRequest, res) => {
    if (req.authUser!.role !== 'admin') {
      res.status(403).json({ error: 'FORBIDDEN' });
      return;
    }
    pruneExpiredSessions();
    const now = Date.now();
    const dayAgo = now - 24 * 60 * 60 * 1000;
    const failed24h = store.audit_logs.filter(
      (a) =>
        (a.action === 'LOGIN_FAILED' || a.action === 'ACCOUNT_LOCKED_OUT') &&
        new Date(a.created_at).getTime() >= dayAgo
    ).length;
    const lockedCount = Array.from(rateLimits.values()).filter((b) => b.lockedUntil > now).length;
    res.json({
      mode: 'server',
      activeSessionsCount: sessions.size,
      lockedAccountsCount: lockedCount,
      failedLogins24h: failed24h,
      idleLockMinutes: store.store_settings.idle_lock_minutes,
    });
  });

  app.post('/api/security/change-password', requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    if (user.role !== 'admin') {
      pushAudit(user.id, user.full_name, 'UNAUTHORIZED_ATTEMPT', 'security', user.id, 'Non-admin attempted password change');
      saveStore(store);
      res.status(403).json({ error: 'FORBIDDEN' });
      return;
    }
    if (user.is_protected && ENV_ADMIN_HASH) {
      res.status(400).json({ error: 'ENV_PASSWORD_MANAGED' });
      return;
    }
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (currentPassword.length > 128 || !verifyPassword(currentPassword, user.password_hash)) {
      res.status(401).json({ error: 'INVALID_CREDENTIALS' });
      return;
    }
    if (!isStrongPassword(newPassword)) {
      res.status(400).json({ error: 'WEAK_PASSWORD' });
      return;
    }
    user.password_hash = hashPassword(newPassword);
    revokeUserSessions(user.id, req.authSession?.token);
    pushAudit(user.id, user.full_name, 'PASSWORD_CHANGED', 'security', user.id, 'User changed own password');
    saveStore(store);
    res.json({ ok: true });
  });

  // =========================================================
  // AUTHORITATIVE POS CHECKOUT (Server-side totals & stock!)
  // =========================================================
  app.post('/api/sales', requireAuth, (req: AuthedRequest, res) => {
    if (!requirePerm(req, res, 'pos.sell')) return;
    const user = req.authUser!;
    const perms = getEffectivePermissions(user);

    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length === 0 || rawItems.length > 200) {
      res.status(400).json({ error: 'EMPTY_CART' });
      return;
    }

    const paymentMethod = VALID_PAYMENT_METHODS.includes(req.body?.paymentMethod)
      ? (req.body.paymentMethod as PaymentMethod)
      : 'cash';
    const customerId = cleanStr(req.body?.customerId, 120) || null;
    const notes = cleanStr(req.body?.notes, 300);
    const requestedOrderDiscount = cleanNum(req.body?.discountAmount, 0);

    if (requestedOrderDiscount > 0 && !perms.has('pos.discount')) {
      res.status(403).json({ error: 'DISCOUNT_FORBIDDEN' });
      return;
    }
    if (paymentMethod === 'credit' && !perms.has('customers.manage')) {
      res.status(403).json({ error: 'CREDIT_FORBIDDEN' });
      return;
    }

    // Validate stock and recompute every line strictly from server catalog
    const preparedLines: Array<{
      product: ServerStore['products'][number];
      quantity: number;
      discountAmount: number;
      lineTotal: number;
    }> = [];

    for (const raw of rawItems) {
      const pid = cleanStr(raw?.product?.id ?? raw?.productId, 120);
      const qty = cleanInt(raw?.quantity, 1, 100000);
      const prod = store.products.find((p) => p.id === pid && p.is_active);
      if (!prod) {
        res.status(400).json({ error: 'PRODUCT_NOT_FOUND' });
        return;
      }
      if (prod.stock_quantity < qty) {
        res.status(409).json({ error: 'INSUFFICIENT_STOCK', product: prod.name_en });
        return;
      }
      const itemDisc = cleanNum(raw?.discountAmount, 0);
      if (itemDisc > 0 && !perms.has('pos.discount')) {
        res.status(403).json({ error: 'DISCOUNT_FORBIDDEN' });
        return;
      }
      const gross = prod.selling_price * qty;
      const safeDisc = Math.min(gross, itemDisc);
      preparedLines.push({
        product: prod,
        quantity: qty,
        discountAmount: safeDisc,
        lineTotal: Math.max(0, gross - safeDisc),
      });
    }

    const subtotal = Math.round(preparedLines.reduce((s, l) => s + l.lineTotal, 0) * 100) / 100;
    const safeOrderDiscount = Math.min(subtotal, requestedOrderDiscount);
    const discountedAmount = Math.max(0, subtotal - safeOrderDiscount);
    const rate = store.store_settings.tax_enabled ? cleanNum(store.store_settings.tax_rate, 0, 100) / 100 : 0;

    let taxAmount = 0;
    let totalAmount = discountedAmount;
    if (rate > 0) {
      if (store.store_settings.tax_inclusive) {
        taxAmount = Math.round((discountedAmount - discountedAmount / (1 + rate)) * 100) / 100;
        totalAmount = Math.round(discountedAmount * 100) / 100;
      } else {
        taxAmount = Math.round(discountedAmount * rate * 100) / 100;
        totalAmount = Math.round((discountedAmount + taxAmount) * 100) / 100;
      }
    }

    const requestedPaid = paymentMethod === 'credit' ? 0 : cleanNum(req.body?.amountPaid, 0, totalAmount);
    const amountPaid = Math.min(totalAmount, requestedPaid);
    const balanceDue = Math.max(0, Math.round((totalAmount - amountPaid) * 100) / 100);

    if ((paymentMethod === 'credit' || balanceDue > 0) && !customerId) {
      res.status(400).json({ error: 'CUSTOMER_REQUIRED_FOR_CREDIT' });
      return;
    }

    let customer = customerId ? store.customers.find((c) => c.id === customerId) : undefined;
    if ((paymentMethod === 'credit' || balanceDue > 0) && customer && customer.credit_limit > 0) {
      if (customer.current_debt + balanceDue > customer.credit_limit) {
        res.status(409).json({ error: 'CREDIT_LIMIT_EXCEEDED' });
        return;
      }
    }

    const activeShift = store.cash_shifts.find((s) => s.staff_id === user.id && s.status === 'open');
    const receiptNumber = `RCP-${new Date().getFullYear()}-${crypto.randomInt(100000, 999999)}`;
    const paymentStatus: PaymentStatus =
      paymentMethod === 'credit' || amountPaid <= 0
        ? 'credit'
        : balanceDue > 0
          ? 'partial'
          : 'paid';

    const sale = {
      id: safeId('sale'),
      receipt_number: receiptNumber,
      customer_id: customer?.id ?? null,
      staff_id: user.id,
      staff_name: user.full_name,
      cash_shift_id: activeShift?.id ?? null,
      subtotal,
      discount_amount: safeOrderDiscount,
      tax_amount: taxAmount,
      total_amount: totalAmount,
      amount_paid: amountPaid,
      balance_due: balanceDue,
      refunded_amount: 0,
      payment_method: paymentMethod,
      payment_status: paymentStatus,
      notes,
      created_at: new Date().toISOString(),
    };

    const saleItems = preparedLines.map((line) => {
      line.product.stock_quantity = Math.max(0, line.product.stock_quantity - line.quantity);
      return {
        id: safeId('si'),
        sale_id: sale.id,
        product_id: line.product.id,
        product_name_en: line.product.name_en,
        product_name_sw: line.product.name_sw,
        sku: line.product.sku,
        quantity: line.quantity,
        returned_quantity: 0,
        unit_price: line.product.selling_price,
        unit_cost: line.product.buying_price,
        discount_amount: line.discountAmount,
        line_total: line.lineTotal,
      };
    });

    if (balanceDue > 0 && customer) {
      customer.current_debt = Math.round((customer.current_debt + balanceDue) * 100) / 100;
    }

    store.sales.unshift(sale);
    store.sale_items.push(...saleItems);
    if (activeShift) recalculateShiftTotals(activeShift.id);
    pushAudit(user.id, user.full_name, 'CREATE_SALE', 'sales', sale.id, `Completed ${paymentMethod} order ${receiptNumber} (${totalAmount})`);
    bumpVersion();
    saveStore(store);

    res.status(201).json({ sale, items: saleItems });
  });

  // =========================================================
  // SALES RETURNS & REFUNDS (pos.void required)
  // =========================================================
  app.post('/api/sales/:id/refund', requireAuth, (req: AuthedRequest, res) => {
    if (!requirePerm(req, res, 'pos.void')) return;
    if (!isValidParamId(req.params.id)) {
      res.status(400).json({ error: 'INVALID_ID' });
      return;
    }
    const user = req.authUser!;
    const sale = store.sales.find((s) => s.id === req.params.id);
    if (!sale) {
      res.status(404).json({ error: 'SALE_NOT_FOUND' });
      return;
    }
    if (sale.payment_status === 'refunded') {
      res.status(409).json({ error: 'ALREADY_REFUNDED' });
      return;
    }

    const reason: RefundReason = VALID_REFUND_REASONS.includes(req.body?.reason)
      ? (req.body.reason as RefundReason)
      : 'customer_changed_mind';
    const notes = cleanStr(req.body?.notes, 300);
    const restockItems = Boolean(req.body?.restockItems ?? true);
    const reqItems = Array.isArray(req.body?.items) ? req.body.items : [];

    const saleItems = store.sale_items.filter((si) => si.sale_id === sale.id);
    const returnLines: ServerStore['sale_returns'][number]['items'] = [];
    let totalRefund = 0;

    for (const ri of reqItems) {
      const siId = cleanStr(ri?.sale_item_id, 120);
      const qty = cleanInt(ri?.quantity, 0, 100000);
      if (qty <= 0) continue;
      const si = saleItems.find((item) => item.id === siId);
      if (!si) continue;
      const remaining = si.quantity - (si.returned_quantity || 0);
      const safeQty = Math.min(remaining, qty);
      if (safeQty <= 0) continue;

      const proportionalUnit = si.quantity > 0 ? si.line_total / si.quantity : si.unit_price;
      const lineRefund = Math.round(proportionalUnit * safeQty * 100) / 100;
      si.returned_quantity = (si.returned_quantity || 0) + safeQty;
      totalRefund += lineRefund;

      if (restockItems) {
        const prod = store.products.find((p) => p.id === si.product_id);
        if (prod) prod.stock_quantity += safeQty;
      }

      returnLines.push({
        sale_item_id: si.id,
        product_id: si.product_id,
        product_name_en: si.product_name_en,
        product_name_sw: si.product_name_sw,
        quantity: safeQty,
        refund_amount: lineRefund,
      });
    }

    if (returnLines.length === 0 || totalRefund <= 0) {
      res.status(400).json({ error: 'NO_RETURN_ITEMS' });
      return;
    }

    // Scale order-level discount and tax proportionally from the original sale totals
    if (sale.subtotal > 0) {
      const effectiveFactor = sale.total_amount / sale.subtotal;
      totalRefund = Math.round(totalRefund * effectiveFactor * 100) / 100;
    }
    const maxRefundable = Math.max(0, sale.total_amount - (sale.refunded_amount || 0));
    totalRefund = Math.min(maxRefundable, totalRefund);

    const ret = {
      id: safeId('ret'),
      return_number: `RET-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`,
      sale_id: sale.id,
      receipt_number: sale.receipt_number,
      staff_id: user.id,
      staff_name: user.full_name,
      reason,
      notes,
      total_refund: totalRefund,
      restock_items: restockItems,
      items: returnLines,
      created_at: new Date().toISOString(),
    };

    sale.refunded_amount = Math.round(((sale.refunded_amount || 0) + totalRefund) * 100) / 100;
    const allReturned = saleItems.every((si) => (si.returned_quantity || 0) >= si.quantity);
    sale.payment_status = allReturned || sale.refunded_amount >= sale.total_amount ? 'refunded' : 'partial_refund';

    if (sale.balance_due > 0 && sale.customer_id) {
      const cust = store.customers.find((c) => c.id === sale.customer_id);
      if (cust) {
        const debtReduction = Math.min(cust.current_debt, Math.min(sale.balance_due, totalRefund));
        cust.current_debt = Math.max(0, Math.round((cust.current_debt - debtReduction) * 100) / 100);
        sale.balance_due = Math.max(0, Math.round((sale.balance_due - debtReduction) * 100) / 100);
      }
    }

    if (sale.cash_shift_id) recalculateShiftTotals(sale.cash_shift_id);

    store.sale_returns.unshift(ret);
    pushAudit(user.id, user.full_name, 'PROCESS_REFUND', 'sales', sale.id, `${ret.return_number} refunded ${totalRefund} on ${sale.receipt_number} (${reason})`);
    bumpVersion();
    saveStore(store);

    res.status(201).json({ saleReturn: ret, sale });
  });

  // =========================================================
  // CASH REGISTER SHIFTS (Opening Float / Z-Report)
  // =========================================================
  app.post('/api/shifts/open', requireAuth, (req: AuthedRequest, res) => {
    if (!requirePerm(req, res, 'pos.sell')) return;
    const user = req.authUser!;
    const existing = store.cash_shifts.find((s) => s.staff_id === user.id && s.status === 'open');
    if (existing) {
      res.status(409).json({ error: 'SHIFT_ALREADY_OPEN' });
      return;
    }
    const openingFloat = cleanNum(req.body?.openingFloat, 0);
    const notes = cleanStr(req.body?.notes, 250);
    const shift = {
      id: safeId('shf'),
      shift_number: `SHF-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${crypto.randomInt(100, 999)}`,
      staff_id: user.id,
      staff_name: user.full_name,
      status: 'open' as const,
      opening_float: openingFloat,
      closing_cash_counted: null,
      expected_cash: openingFloat,
      variance: null,
      total_cash_sales: 0,
      total_mobile_sales: 0,
      total_card_sales: 0,
      total_bank_sales: 0,
      total_credit_sales: 0,
      total_refunds: 0,
      orders_count: 0,
      opened_at: new Date().toISOString(),
      closed_at: null,
      notes,
    };
    store.cash_shifts.unshift(shift);
    pushAudit(user.id, user.full_name, 'OPEN_SHIFT', 'cash_shifts', shift.id, `Opened ${shift.shift_number} with float ${openingFloat}`);
    bumpVersion();
    saveStore(store);
    res.status(201).json(shift);
  });

  app.post('/api/shifts/:id/close', requireAuth, (req: AuthedRequest, res) => {
    if (!requirePerm(req, res, 'pos.sell', 'finance.view_profit')) return;
    if (!isValidParamId(req.params.id)) {
      res.status(400).json({ error: 'INVALID_ID' });
      return;
    }
    const user = req.authUser!;
    const shift = store.cash_shifts.find((s) => s.id === req.params.id);
    if (!shift || shift.status === 'closed') {
      res.status(404).json({ error: 'SHIFT_NOT_FOUND' });
      return;
    }
    if (shift.staff_id !== user.id && !getEffectivePermissions(user).has('finance.view_profit')) {
      res.status(403).json({ error: 'FORBIDDEN' });
      return;
    }
    recalculateShiftTotals(shift.id);
    const counted = cleanNum(req.body?.closingCashCounted, 0);
    const notes = cleanStr(req.body?.notes, 250);
    shift.closing_cash_counted = counted;
    shift.variance = Math.round((counted - shift.expected_cash) * 100) / 100;
    shift.status = 'closed';
    shift.closed_at = new Date().toISOString();
    if (notes) shift.notes = notes;
    pushAudit(user.id, user.full_name, 'CLOSE_SHIFT', 'cash_shifts', shift.id, `Closed ${shift.shift_number} (counted=${counted}, expected=${shift.expected_cash}, variance=${shift.variance})`);
    bumpVersion();
    saveStore(store);
    res.json(shift);
  });

  // =========================================================
  // INVENTORY, CATEGORIES & SUPPLIERS
  // =========================================================
  app.post('/api/products', requireAuth, (req: AuthedRequest, res) => {
    const isEdit = Boolean(req.body?.id);
    if (!requirePerm(req, res, isEdit ? 'inventory.edit' : 'inventory.create')) return;
    const user = req.authUser!;
    const perms = getEffectivePermissions(user);

    const nameEn = cleanStr(req.body?.name_en, 160);
    const nameSw = cleanStr(req.body?.name_sw, 160) || nameEn;
    const sku = cleanStr(req.body?.sku, 64);
    if (!nameEn || !sku) {
      res.status(400).json({ error: 'INVALID_PRODUCT' });
      return;
    }

    const rawExpiry = cleanStr(req.body?.expiry_date, 20);
    const expiryDate = rawExpiry && /^\d{4}-\d{2}-\d{2}$/.test(rawExpiry) ? rawExpiry : null;
    const rawImage = typeof req.body?.image_url === 'string' ? req.body.image_url.trim() : undefined;
    const safeImageRe = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
    const hasValidNewImage =
      rawImage !== undefined &&
      rawImage !== '' &&
      rawImage.length <= 200000 &&
      safeImageRe.test(rawImage);
    const imageRemoved = rawImage === '';

    if (isEdit) {
      const target = store.products.find((p) => p.id === req.body.id);
      if (!target) {
        res.status(404).json({ error: 'PRODUCT_NOT_FOUND' });
        return;
      }
      target.name_en = nameEn;
      target.name_sw = nameSw;
      target.sku = sku;
      target.barcode = cleanStr(req.body?.barcode, 64);
      target.category_id = cleanStr(req.body?.category_id, 100);
      target.supplier_id = cleanStr(req.body?.supplier_id, 100) || null;
      if (perms.has('inventory.view_cost')) {
        target.buying_price = cleanNum(req.body?.buying_price, 0);
      }
      target.selling_price = cleanNum(req.body?.selling_price, 0);
      target.stock_quantity = cleanInt(req.body?.stock_quantity, 0);
      target.reorder_level = cleanInt(req.body?.reorder_level, 0);
      target.unit = cleanStr(req.body?.unit, 24) || 'pcs';
      target.batch_number = cleanStr(req.body?.batch_number, 64);
      target.expiry_date = expiryDate;
      if (hasValidNewImage && rawImage) {
        target.image_url = rawImage;
        target.has_image = true;
        target.image_updated_at = new Date().toISOString();
      } else if (imageRemoved) {
        target.image_url = '';
        target.has_image = false;
        target.image_updated_at = '';
      }
      pushAudit(user.id, user.full_name, 'UPDATE_PRODUCT', 'products', target.id, `Updated ${target.name_en} (${target.sku})`);
      bumpVersion();
      saveStore(store);
      res.json(target);
      return;
    }

    const nowIso = new Date().toISOString();
    const created = {
      id: safeId('prod'),
      name_en: nameEn,
      name_sw: nameSw,
      sku,
      barcode: cleanStr(req.body?.barcode, 64),
      category_id: cleanStr(req.body?.category_id, 100),
      supplier_id: cleanStr(req.body?.supplier_id, 100) || null,
      buying_price: perms.has('inventory.view_cost') ? cleanNum(req.body?.buying_price, 0) : 0,
      selling_price: cleanNum(req.body?.selling_price, 0),
      stock_quantity: cleanInt(req.body?.stock_quantity, 0),
      reorder_level: cleanInt(req.body?.reorder_level, 0),
      unit: cleanStr(req.body?.unit, 24) || 'pcs',
      batch_number: cleanStr(req.body?.batch_number, 64),
      expiry_date: expiryDate,
      has_image: Boolean(hasValidNewImage),
      image_updated_at: hasValidNewImage ? nowIso : '',
      image_url: hasValidNewImage && rawImage ? rawImage : '',
      is_active: true,
      created_at: nowIso,
    };
    store.products.unshift(created);
    pushAudit(user.id, user.full_name, 'CREATE_PRODUCT', 'products', created.id, `Created ${created.name_en} (${created.sku})`);
    bumpVersion();
    saveStore(store);
    res.status(201).json(created);
  });

  app.delete('/api/products/:id', requireAuth, (req: AuthedRequest, res) => {
    if (!requirePerm(req, res, 'inventory.edit')) return;
    if (!isValidParamId(req.params.id)) {
      res.status(400).json({ error: 'INVALID_ID' });
      return;
    }
    const user = req.authUser!;
    const target = store.products.find((p) => p.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    store.products = store.products.filter((p) => p.id !== req.params.id);
    pushAudit(user.id, user.full_name, 'DELETE_PRODUCT', 'products', req.params.id, `Removed product ${target.name_en}`);
    bumpVersion();
    saveStore(store);
    res.json({ ok: true });
  });

  app.post('/api/categories', requireAuth, (req: AuthedRequest, res) => {
    if (!requirePerm(req, res, 'inventory.create', 'inventory.edit')) return;
    const nameEn = cleanStr(req.body?.name_en, 100);
    if (!nameEn) {
      res.status(400).json({ error: 'INVALID_CATEGORY' });
      return;
    }
    const rawSlug = cleanStr(req.body?.slug, 64) || nameEn.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    const created = {
      id: safeId('cat'),
      name_en: nameEn,
      name_sw: cleanStr(req.body?.name_sw, 100) || nameEn,
      slug: rawSlug || 'category',
      created_at: new Date().toISOString(),
    };
    store.categories.push(created);
    bumpVersion();
    saveStore(store);
    res.status(201).json(created);
  });

  app.post('/api/suppliers', requireAuth, (req: AuthedRequest, res) => {
    if (!requirePerm(req, res, 'inventory.create', 'purchasing.manage')) return;
    const name = cleanStr(req.body?.name, 140);
    if (!name) {
      res.status(400).json({ error: 'INVALID_SUPPLIER' });
      return;
    }
    const created = {
      id: safeId('sup'),
      name,
      contact_person: cleanStr(req.body?.contact_person, 120),
      phone: cleanStr(req.body?.phone, 40),
      email: cleanStr(req.body?.email, 120),
      address: cleanStr(req.body?.address, 200),
      created_at: new Date().toISOString(),
    };
    store.suppliers.push(created);
    bumpVersion();
    saveStore(store);
    res.status(201).json(created);
  });

  // =========================================================
  // CUSTOMERS & DEBT REPAYMENTS
  // =========================================================
  app.post('/api/customers', requireAuth, (req: AuthedRequest, res) => {
    if (!requirePerm(req, res, 'customers.manage')) return;
    const fullName = cleanStr(req.body?.full_name, 140);
    if (!fullName) {
      res.status(400).json({ error: 'INVALID_CUSTOMER' });
      return;
    }
    const created = {
      id: safeId('cust'),
      full_name: fullName,
      phone: cleanStr(req.body?.phone, 40),
      email: cleanStr(req.body?.email, 120),
      address: cleanStr(req.body?.address, 200),
      credit_limit: cleanNum(req.body?.credit_limit, 0),
      current_debt: 0,
      created_at: new Date().toISOString(),
    };
    store.customers.push(created);
    bumpVersion();
    saveStore(store);
    res.status(201).json(created);
  });

  app.post('/api/debt-payments', requireAuth, (req: AuthedRequest, res) => {
    if (!requirePerm(req, res, 'customers.manage')) return;
    const user = req.authUser!;
    const customer = store.customers.find((c) => c.id === cleanStr(req.body?.customer_id, 120));
    if (!customer) {
      res.status(404).json({ error: 'CUSTOMER_NOT_FOUND' });
      return;
    }
    const amount = cleanNum(req.body?.amount, 0.01, customer.current_debt);
    if (customer.current_debt <= 0 || amount <= 0) {
      res.status(400).json({ error: 'INVALID_AMOUNT' });
      return;
    }
    const method = ['cash', 'mobile_money', 'card', 'bank_transfer'].includes(req.body?.payment_method)
      ? (req.body.payment_method as Exclude<PaymentMethod, 'credit'>)
      : 'cash';
    customer.current_debt = Math.max(0, Math.round((customer.current_debt - amount) * 100) / 100);
    const saleId = cleanStr(req.body?.sale_id, 120) || null;
    const validSaleId =
      saleId && store.sales.some((s) => s.id === saleId && s.customer_id === customer.id)
        ? saleId
        : null;
    const payment = {
      id: safeId('dp'),
      customer_id: customer.id,
      sale_id: validSaleId,
      staff_id: user.id,
      staff_name: user.full_name,
      amount,
      payment_method: method,
      notes: cleanStr(req.body?.notes, 250),
      created_at: new Date().toISOString(),
    };
    store.debt_payments.unshift(payment);
    pushAudit(user.id, user.full_name, 'DEBT_PAYMENT', 'debt_payments', customer.id, `Recorded ${amount} for ${customer.full_name}`);
    bumpVersion();
    saveStore(store);
    res.status(201).json(payment);
  });

  // =========================================================
  // EXPENSES
  // =========================================================
  app.post('/api/expenses', requireAuth, (req: AuthedRequest, res) => {
    if (!requirePerm(req, res, 'expenses.create')) return;
    const user = req.authUser!;
    const description = cleanStr(req.body?.description, 200);
    const amount = cleanNum(req.body?.amount, 0);
    if (!description || amount <= 0) {
      res.status(400).json({ error: 'INVALID_EXPENSE' });
      return;
    }
    const category: ExpenseCategory = VALID_EXPENSE_CATEGORIES.includes(req.body?.category)
      ? (req.body.category as ExpenseCategory)
      : 'miscellaneous';
    const method = ['cash', 'mobile_money', 'card', 'bank_transfer'].includes(req.body?.payment_method)
      ? (req.body.payment_method as Exclude<PaymentMethod, 'credit'>)
      : 'cash';
    const rawDate = cleanStr(req.body?.expense_date, 20);
    const expenseDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : new Date().toISOString().slice(0, 10);

    const created = {
      id: safeId('exp'),
      category,
      expense_name: cleanStr(req.body?.expense_name, 120),
      description,
      amount,
      payment_method: method,
      recipient_phone: cleanStr(req.body?.recipient_phone, 40),
      expense_date: expenseDate,
      staff_id: user.id,
      staff_name: user.full_name,
      notes: cleanStr(req.body?.notes, 300),
      created_at: new Date().toISOString(),
    };
    store.expenses.unshift(created);
    pushAudit(user.id, user.full_name, 'CREATE_EXPENSE', 'expenses', created.id, `${created.expense_name || category}: ${description} (${amount})`);
    bumpVersion();
    saveStore(store);
    res.status(201).json(created);
  });

  app.delete('/api/expenses/:id', requireAuth, (req: AuthedRequest, res) => {
    if (!requirePerm(req, res, 'expenses.view_all')) return;
    if (!isValidParamId(req.params.id)) {
      res.status(400).json({ error: 'INVALID_ID' });
      return;
    }
    const user = req.authUser!;
    store.expenses = store.expenses.filter((e) => e.id !== req.params.id);
    pushAudit(user.id, user.full_name, 'DELETE_EXPENSE', 'expenses', req.params.id, `Deleted expense ${req.params.id}`);
    bumpVersion();
    saveStore(store);
    res.json({ ok: true });
  });

  // =========================================================
  // PURCHASE ORDERS
  // =========================================================
  app.post('/api/purchase-orders', requireAuth, (req: AuthedRequest, res) => {
    if (!requirePerm(req, res, 'purchasing.manage')) return;
    const user = req.authUser!;
    const prod = store.products.find((p) => p.id === cleanStr(req.body?.product_id, 120));
    const sup = store.suppliers.find((s) => s.id === cleanStr(req.body?.supplier_id, 120));
    const quantity = cleanInt(req.body?.quantity, 1, 1000000);
    const unitCost = cleanNum(req.body?.unit_cost, 0);
    if (!prod || !sup) {
      res.status(400).json({ error: 'INVALID_PO' });
      return;
    }
    const created = {
      id: safeId('po'),
      po_number: `PO-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`,
      supplier_id: sup.id,
      product_id: prod.id,
      quantity,
      unit_cost: unitCost,
      total_cost: Math.round(quantity * unitCost * 100) / 100,
      status: 'ordered' as const,
      expected_date: cleanStr(req.body?.expected_date, 20) || new Date().toISOString().slice(0, 10),
      received_at: null,
      staff_id: user.id,
      staff_name: user.full_name,
      notes: cleanStr(req.body?.notes, 250),
      created_at: new Date().toISOString(),
    };
    store.purchase_orders.unshift(created);
    pushAudit(user.id, user.full_name, 'CREATE_PO', 'purchase_orders', created.id, `Issued ${created.po_number}`);
    bumpVersion();
    saveStore(store);
    res.status(201).json(created);
  });

  app.post('/api/purchase-orders/:id/receive', requireAuth, (req: AuthedRequest, res) => {
    if (!requirePerm(req, res, 'purchasing.manage')) return;
    if (!isValidParamId(req.params.id)) {
      res.status(400).json({ error: 'INVALID_ID' });
      return;
    }
    const user = req.authUser!;
    const po = store.purchase_orders.find((p) => p.id === req.params.id);
    if (!po || po.status !== 'ordered') {
      res.status(409).json({ error: 'PO_NOT_RECEIVABLE' });
      return;
    }
    po.status = 'received';
    po.received_at = new Date().toISOString();
    const prod = store.products.find((p) => p.id === po.product_id);
    if (prod) prod.stock_quantity += po.quantity;
    pushAudit(user.id, user.full_name, 'RECEIVE_PO', 'purchase_orders', po.id, `Received ${po.po_number} (+${po.quantity})`);
    bumpVersion();
    saveStore(store);
    res.json(po);
  });

  app.post('/api/purchase-orders/:id/cancel', requireAuth, (req: AuthedRequest, res) => {
    if (!requirePerm(req, res, 'purchasing.manage')) return;
    if (!isValidParamId(req.params.id)) {
      res.status(400).json({ error: 'INVALID_ID' });
      return;
    }
    const po = store.purchase_orders.find((p) => p.id === req.params.id);
    if (po && po.status === 'ordered') {
      po.status = 'cancelled';
      bumpVersion();
      saveStore(store);
    }
    res.json({ ok: true });
  });

  // =========================================================
  // SETTINGS, ROLES & STAFF USER MANAGEMENT
  // =========================================================
  app.put('/api/settings', requireAuth, (req: AuthedRequest, res) => {
    if (!requirePerm(req, res, 'settings.manage')) return;
    const user = req.authUser!;
    const currency: CurrencyCode = VALID_CURRENCIES.includes(req.body?.currency_code)
      ? (req.body.currency_code as CurrencyCode)
      : store.store_settings.currency_code;

    store.store_settings = {
      ...store.store_settings,
      store_name: cleanStr(req.body?.store_name, 120) || store.store_settings.store_name,
      store_tagline: cleanStr(req.body?.store_tagline, 160),
      currency_code: currency,
      tax_rate: cleanNum(req.body?.tax_rate, 0, 100),
      tax_enabled: Boolean(req.body?.tax_enabled),
      tax_inclusive: Boolean(req.body?.tax_inclusive),
      idle_lock_minutes: cleanInt(req.body?.idle_lock_minutes, 5, 120),
      receipt_header: cleanStr(req.body?.receipt_header, 160),
      receipt_footer_en: cleanStr(req.body?.receipt_footer_en, 300),
      receipt_footer_sw: cleanStr(req.body?.receipt_footer_sw, 300),
      address: cleanStr(req.body?.address, 200),
      phone: cleanStr(req.body?.phone, 40),
      tin_number: cleanStr(req.body?.tin_number, 64),
      delivery_fee: cleanNum(req.body?.delivery_fee, 0, 10000000) || 10000,
      payment_instructions: 'Selcom Lipa Namba: 70105879 · Jina: Penius Nkungu',
      updated_at: new Date().toISOString(),
    };
    pushAudit(user.id, user.full_name, 'UPDATE_SETTINGS', 'store_settings', store.store_settings.id, `Updated ${currency}, VAT ${store.store_settings.tax_rate}%`);
    bumpVersion();
    saveStore(store);
    res.json(store.store_settings);
  });

  app.put('/api/roles', requireAuth, (req: AuthedRequest, res) => {
    if (!requirePerm(req, res, 'roles.manage')) return;
    const user = req.authUser!;
    const nextMatrix = {} as Record<StaffRole, PermissionKey[]>;
    for (const role of VALID_ROLES) {
      const incoming = Array.isArray(req.body?.[role]) ? (req.body[role] as string[]) : DEFAULT_ROLE_PERMISSIONS[role];
      const filtered = incoming.filter((p): p is PermissionKey => ALL_PERMISSIONS.includes(p as PermissionKey));
      if (role === 'admin') {
        const set = new Set<PermissionKey>(filtered);
        set.add('users.manage');
        set.add('roles.manage');
        nextMatrix[role] = Array.from(set);
      } else {
        nextMatrix[role] = filtered;
      }
    }
    store.store_settings.role_permissions = nextMatrix;
    store.store_settings.updated_at = new Date().toISOString();
    pushAudit(user.id, user.full_name, 'UPDATE_ROLE_PERMISSIONS', 'store_settings', 'role_permissions', 'Updated RBAC role templates');
    bumpVersion();
    saveStore(store);
    res.json({ ok: true });
  });

  app.post('/api/staff', requireAuth, (req: AuthedRequest, res) => {
    if (!requirePerm(req, res, 'users.manage')) return;
    const actor = req.authUser!;
    const actorIsAdmin = actor.role === 'admin';
    const id = cleanStr(req.body?.id, 120) || undefined;
    const fullName = cleanStr(req.body?.full_name, 120);
    const email = cleanStr(req.body?.email, 160).toLowerCase();
    const role: StaffRole = VALID_ROLES.includes(req.body?.role) ? (req.body.role as StaffRole) : 'cashier';
    const rawPass = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    const permissions = Array.isArray(req.body?.permissions)
      ? (req.body.permissions as string[]).filter((p): p is PermissionKey => ALL_PERMISSIONS.includes(p as PermissionKey))
      : [...DEFAULT_ROLE_PERMISSIONS[role]];

    if (!fullName || !email || !EMAIL_RE.test(email)) {
      res.status(400).json({ error: 'INVALID_USER' });
      return;
    }
    if (id && !isValidParamId(id)) {
      res.status(400).json({ error: 'INVALID_ID' });
      return;
    }
    const PRIVILEGED_PERMS: PermissionKey[] = ['users.manage', 'roles.manage', 'settings.manage'];
    if (!actorIsAdmin && (role === 'admin' || permissions.some((p) => PRIVILEGED_PERMS.includes(p)))) {
      pushAudit(actor.id, actor.full_name, 'UNAUTHORIZED_ATTEMPT', 'staff_users', id || 'new', 'Non-admin attempted privilege escalation');
      saveStore(store);
      res.status(403).json({ error: 'FORBIDDEN' });
      return;
    }

    const dup = store.staff_users.find((u) => u.email.toLowerCase() === email && u.id !== id);
    if (dup) {
      res.status(409).json({ error: 'EMAIL_EXISTS' });
      return;
    }

    if (id) {
      const target = store.staff_users.find((u) => u.id === id);
      if (!target) {
        res.status(404).json({ error: 'USER_NOT_FOUND' });
        return;
      }
      if (!actorIsAdmin && target.role === 'admin') {
        res.status(403).json({ error: 'FORBIDDEN' });
        return;
      }
      target.full_name = fullName;
      if (!target.is_protected) {
        target.email = email;
        target.role = role;
        target.is_active = Boolean(req.body?.is_active);
      }
      target.phone = cleanStr(req.body?.phone, 40);
      target.permissions = permissions;
      if (rawPass) {
        if (!actorIsAdmin) {
          res.status(403).json({ error: 'FORBIDDEN' });
          return;
        }
        if (!isStrongPassword(rawPass)) {
          res.status(400).json({ error: 'WEAK_PASSWORD' });
          return;
        }
        target.password_hash = hashPassword(rawPass);
        revokeUserSessions(target.id);
      }
      if (!target.is_active) revokeUserSessions(target.id);
      pushAudit(actor.id, actor.full_name, 'UPDATE_STAFF_USER', 'staff_users', target.id, `Updated ${target.full_name} (${target.role})`);
      bumpVersion();
      saveStore(store);
      res.json(sanitizeStaffUser(target));
      return;
    }

    if (!rawPass || !isStrongPassword(rawPass)) {
      res.status(400).json({ error: 'WEAK_PASSWORD' });
      return;
    }

    const created: StoredStaffUser = {
      id: safeId('staff'),
      auth_user_id: null,
      full_name: fullName,
      email,
      password_hash: hashPassword(rawPass),
      role,
      permissions,
      phone: cleanStr(req.body?.phone, 40),
      is_active: Boolean(req.body?.is_active ?? true),
      is_protected: false,
      last_login_at: null,
      created_at: new Date().toISOString(),
    };
    store.staff_users.push(created);
    pushAudit(actor.id, actor.full_name, 'REGISTER_STAFF_USER', 'staff_users', created.id, `Registered ${created.full_name} (${created.role})`);
    bumpVersion();
    saveStore(store);
    res.status(201).json(sanitizeStaffUser(created));
  });

  app.post('/api/staff/:id/status', requireAuth, (req: AuthedRequest, res) => {
    if (!requirePerm(req, res, 'users.manage')) return;
    if (!isValidParamId(req.params.id)) {
      res.status(400).json({ error: 'INVALID_ID' });
      return;
    }
    const actor = req.authUser!;
    const target = store.staff_users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'USER_NOT_FOUND' });
      return;
    }
    if (actor.role !== 'admin' && target.role === 'admin') {
      res.status(403).json({ error: 'FORBIDDEN' });
      return;
    }
    const nextActive = Boolean(req.body?.is_active);
    if (target.is_protected && !nextActive) {
      res.status(400).json({ error: 'PROTECTED_USER' });
      return;
    }
    if (target.id === actor.id && !nextActive) {
      res.status(400).json({ error: 'CANNOT_SUSPEND_SELF' });
      return;
    }
    target.is_active = nextActive;
    if (!nextActive) revokeUserSessions(target.id);
    pushAudit(actor.id, actor.full_name, nextActive ? 'ACTIVATE_STAFF_USER' : 'SUSPEND_STAFF_USER', 'staff_users', target.id, `${nextActive ? 'Activated' : 'Suspended'} ${target.full_name}`);
    bumpVersion();
    saveStore(store);
    res.json({ ok: true });
  });

  app.post('/api/staff/:id/reset-password', requireAuth, (req: AuthedRequest, res) => {
    const actor = req.authUser!;
    if (actor.role !== 'admin') {
      pushAudit(actor.id, actor.full_name, 'UNAUTHORIZED_ATTEMPT', 'staff_users', cleanStr(req.params.id, 120), 'Non-admin attempted staff password reset');
      saveStore(store);
      res.status(403).json({ error: 'FORBIDDEN' });
      return;
    }
    if (!isValidParamId(req.params.id)) {
      res.status(400).json({ error: 'INVALID_ID' });
      return;
    }
    const target = store.staff_users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'USER_NOT_FOUND' });
      return;
    }
    if (target.is_protected && ENV_ADMIN_HASH) {
      res.status(400).json({ error: 'ENV_PASSWORD_MANAGED' });
      return;
    }
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword.trim() : '';
    if (!isStrongPassword(newPassword)) {
      res.status(400).json({ error: 'WEAK_PASSWORD' });
      return;
    }
    target.password_hash = hashPassword(newPassword);
    revokeUserSessions(target.id);
    pushAudit(actor.id, actor.full_name, 'RESET_STAFF_PASSWORD', 'staff_users', target.id, `Reset password for ${target.full_name}`);
    bumpVersion();
    saveStore(store);
    res.json({ ok: true });
  });

  app.delete('/api/staff/:id', requireAuth, (req: AuthedRequest, res) => {
    if (!requirePerm(req, res, 'users.manage')) return;
    if (!isValidParamId(req.params.id)) {
      res.status(400).json({ error: 'INVALID_ID' });
      return;
    }
    const actor = req.authUser!;
    const target = store.staff_users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'USER_NOT_FOUND' });
      return;
    }
    if (actor.role !== 'admin' && target.role === 'admin') {
      res.status(403).json({ error: 'FORBIDDEN' });
      return;
    }
    if (target.id === actor.id) {
      res.status(400).json({ error: 'CANNOT_DELETE_SELF' });
      return;
    }
    if (target.is_protected) {
      res.status(400).json({ error: 'PROTECTED_USER' });
      return;
    }
    store.staff_users = store.staff_users.filter((u) => u.id !== target.id);
    revokeUserSessions(target.id);
    pushAudit(actor.id, actor.full_name, 'DELETE_STAFF_USER', 'staff_users', target.id, `Deleted ${target.full_name}`);
    bumpVersion();
    saveStore(store);
    res.json({ ok: true });
  });

  // =========================================================
  // ADMIN-ONLY DATA RESET, ARCHIVE & RESTORE
  // =========================================================
  const SERVER_RESET_MAP: Record<string, Array<keyof ServerStore>> = {
    sales: ['sales', 'sale_items', 'sale_returns', 'cash_shifts'],
    expenses: ['expenses'],
    customers: ['customers', 'debt_payments'],
    inventory: ['categories', 'suppliers', 'products'],
    purchasing: ['purchase_orders'],
    audit_logs: ['audit_logs'],
  };

  app.get('/api/admin/archives', requireAuth, (req: AuthedRequest, res) => {
    if (req.authUser!.role !== 'admin') {
      res.status(403).json({ error: 'FORBIDDEN' });
      return;
    }
    const list = (store.data_archives || []).map((a) => {
      const { data: _omit, ...meta } = a;
      void _omit;
      return meta;
    });
    res.json({ archives: list });
  });

  app.get('/api/admin/archives/:id', requireAuth, (req: AuthedRequest, res) => {
    if (req.authUser!.role !== 'admin') {
      res.status(403).json({ error: 'FORBIDDEN' });
      return;
    }
    if (!isValidParamId(req.params.id)) {
      res.status(400).json({ error: 'INVALID_ID' });
      return;
    }
    const arch = (store.data_archives || []).find((a) => a.id === req.params.id);
    if (!arch) {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    res.json({ archive: arch });
  });

  app.post('/api/admin/reset', requireAuth, (req: AuthedRequest, res) => {
    const actor = req.authUser!;
    if (actor.role !== 'admin') {
      pushAudit(actor.id, actor.full_name, 'UNAUTHORIZED_ATTEMPT', 'data_archives', 'reset', 'Non-admin attempted system reset');
      saveStore(store);
      res.status(403).json({ error: 'FORBIDDEN' });
      return;
    }
    const rawResetType = req.body?.resetType;
    const resetType: 'full' | 'partial' | 'backup' =
      rawResetType === 'backup' ? 'backup' : rawResetType === 'full' ? 'full' : 'partial';

    if (resetType !== 'backup' && req.body?.confirmation !== 'RESET') {
      res.status(400).json({ error: 'CONFIRMATION_REQUIRED' });
      return;
    }
    const requested = Array.isArray(req.body?.scopes)
      ? (req.body.scopes as string[]).filter((s) => typeof s === 'string' && s.length <= 32)
      : [];
    const validScopes = Array.from(new Set(requested.filter((s) => s in SERVER_RESET_MAP || s === 'orders' || s === 'member_sms')));
    if (validScopes.length === 0) {
      res.status(400).json({ error: 'NO_SCOPES_SELECTED' });
      return;
    }

    const nowIso = new Date().toISOString();
    const defaultPrefix =
      resetType === 'backup' ? 'Manual Backup' : resetType === 'full' ? 'Full Reset' : 'Partial Reset';
    const label = cleanStr(req.body?.label, 120) || `${defaultPrefix} ${nowIso.slice(0, 10)}`;
    const notes = cleanStr(req.body?.notes, 300);

    const archivedData: Record<string, Record<string, unknown>[]> = {};
    const counts: Record<string, number> = {};
    let totalRecords = 0;

    const mutableStore = store as unknown as Record<string, unknown[]>;
    for (const scope of validScopes) {
      const cols = SERVER_RESET_MAP[scope] || [];
      for (const col of cols) {
        const arr = Array.isArray(mutableStore[col]) ? [...mutableStore[col]] : [];
        archivedData[col] = JSON.parse(JSON.stringify(arr)) as Record<string, unknown>[];
        counts[col] = arr.length;
        totalRecords += arr.length;
      }
    }

    const archiveEntry = {
      id: safeId('arch'),
      label,
      notes,
      reset_type: resetType,
      scopes: validScopes,
      counts,
      total_records: totalRecords,
      chunk_count: totalRecords > 0 ? 1 : 0,
      created_by_uid: actor.id,
      created_by_name: actor.full_name,
      created_at: nowIso,
      data: archivedData,
    };

    if (!store.data_archives) store.data_archives = [];
    store.data_archives.unshift(archiveEntry);

    if (resetType !== 'backup') {
      for (const scope of validScopes) {
        const cols = SERVER_RESET_MAP[scope] || [];
        for (const col of cols) {
          if (Array.isArray(mutableStore[col])) {
            mutableStore[col] = [];
          }
        }
      }
    }

    pushAudit(
      actor.id,
      actor.full_name,
      resetType === 'backup' ? 'SYSTEM_BACKUP_CREATED' : 'SYSTEM_DATA_RESET',
      'data_archives',
      archiveEntry.id,
      resetType === 'backup'
        ? `${label} (${validScopes.join(', ')}) — ${totalRecords} records backed up`
        : `${label} (${validScopes.join(', ')}) — ${totalRecords} records archived & cleared`
    );
    bumpVersion();
    saveStore(store);

    const { data: _omit, ...meta } = archiveEntry;
    void _omit;
    res.status(201).json({ archive: meta });
  });

  app.post('/api/admin/archives/:id/restore', requireAuth, (req: AuthedRequest, res) => {
    const actor = req.authUser!;
    if (actor.role !== 'admin') {
      res.status(403).json({ error: 'FORBIDDEN' });
      return;
    }
    if (!isValidParamId(req.params.id)) {
      res.status(400).json({ error: 'INVALID_ID' });
      return;
    }
    const arch = (store.data_archives || []).find((a) => a.id === req.params.id);
    if (!arch) {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    const chosenScopes =
      Array.isArray(req.body?.scopes) && req.body.scopes.length > 0
        ? (req.body.scopes as string[]).filter((s) => s in SERVER_RESET_MAP)
        : arch.scopes.filter((s) => s in SERVER_RESET_MAP);

    const mutableStore = store as unknown as Record<string, Array<Record<string, unknown>>>;
    let restoredCount = 0;

    for (const scope of chosenScopes) {
      const cols = SERVER_RESET_MAP[scope] || [];
      for (const col of cols) {
        const incomingRows = arch.data[col];
        if (!Array.isArray(incomingRows) || incomingRows.length === 0) continue;
        const current = Array.isArray(mutableStore[col]) ? [...mutableStore[col]] : [];
        const byId = new Map<string, Record<string, unknown>>();
        for (const r of current) {
          if (typeof r.id === 'string') byId.set(r.id, r);
        }
        for (const r of incomingRows) {
          if (typeof r.id === 'string') {
            byId.set(r.id, r);
            restoredCount += 1;
          }
        }
        mutableStore[col] = Array.from(byId.values());
      }
    }

    pushAudit(actor.id, actor.full_name, 'SYSTEM_ARCHIVE_RESTORED', 'data_archives', arch.id, `Restored ${restoredCount} records from "${arch.label}"`);
    bumpVersion();
    saveStore(store);
    res.json({ restoredCount });
  });

  app.delete('/api/admin/archives/:id', requireAuth, (req: AuthedRequest, res) => {
    const actor = req.authUser!;
    if (actor.role !== 'admin') {
      res.status(403).json({ error: 'FORBIDDEN' });
      return;
    }
    if (!isValidParamId(req.params.id)) {
      res.status(400).json({ error: 'INVALID_ID' });
      return;
    }
    const existing = store.data_archives || [];
    const target = existing.find((a) => a.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    store.data_archives = existing.filter((a) => a.id !== req.params.id);
    pushAudit(actor.id, actor.full_name, 'SYSTEM_ARCHIVE_DELETED', 'data_archives', target.id, `Deleted archive "${target.label}"`);
    bumpVersion();
    saveStore(store);
    res.json({ ok: true });
  });

  // Safe API 404 & global error handler (never leaks stack traces)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'NOT_FOUND' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError) {
      res.status(400).json({ error: 'INVALID_JSON' });
      return;
    }
    res.status(500).json({ error: 'INTERNAL_ERROR' });
  });

  return app;
}

async function start(): Promise<void> {
  const port = Number(process.env.PORT || 3000);
  const app = createServerApp();
  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' || fs.existsSync(path.join(distDir, 'index.html'));

  if (!isProd) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const noCachePaths = new Set(['/', '/index.html', '/sw.js', '/registerSW.js']);
    app.use((req, res, next) => {
      const p = req.path;
      if (noCachePaths.has(p) || p.endsWith('.webmanifest')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
      }
      next();
    });
    app.use(
      express.static(distDir, {
        dotfiles: 'deny',
        index: false,
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'registerSW.js' ||
            base.endsWith('.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    process.stdout.write(`DP TECHNOLOGY — Duka Kiganjani Mwako server running on http://0.0.0.0:${port}\n`);
  });
}

start();
