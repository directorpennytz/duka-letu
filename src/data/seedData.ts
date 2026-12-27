import { ROLE_DEFINITIONS } from '../auth/permissions';
import {
  AuditLog,
  CashShift,
  Category,
  Customer,
  DebtPayment,
  Expense,
  Product,
  PurchaseOrder,
  Sale,
  SaleItem,
  SaleReturn,
  StaffUser,
  StoreSettings,
  Supplier,
} from '../types/database';

export interface DatabaseSnapshot {
  store_settings: StoreSettings;
  staff_users: StaffUser[];
  categories: Category[];
  suppliers: Supplier[];
  products: Product[];
  customers: Customer[];
  sales: Sale[];
  sale_items: SaleItem[];
  sale_returns: SaleReturn[];
  cash_shifts: CashShift[];
  debt_payments: DebtPayment[];
  purchase_orders: PurchaseOrder[];
  expenses: Expense[];
  audit_logs: AuditLog[];
}

export function createEmptySnapshot(): DatabaseSnapshot {
  const store_settings: StoreSettings = {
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
      admin: [...ROLE_DEFINITIONS.admin.defaultPermissions],
      accountant: [...ROLE_DEFINITIONS.accountant.defaultPermissions],
      inventory_registrar: [...ROLE_DEFINITIONS.inventory_registrar.defaultPermissions],
      cashier: [...ROLE_DEFINITIONS.cashier.defaultPermissions],
      expense_recorder: [...ROLE_DEFINITIONS.expense_recorder.defaultPermissions],
    },
    updated_at: new Date().toISOString(),
  };

  return {
    store_settings,
    staff_users: [],
    categories: [],
    suppliers: [],
    products: [],
    customers: [],
    sales: [],
    sale_items: [],
    sale_returns: [],
    cash_shifts: [],
    debt_payments: [],
    purchase_orders: [],
    expenses: [],
    audit_logs: [],
  };
}
