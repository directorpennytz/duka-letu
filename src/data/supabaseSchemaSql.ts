export const SUPABASE_SCHEMA_SQL = `-- DP TECHNOLOGY — Duka Kiganjani Mwako — Hardened PostgreSQL Schema, RLS Policies & Triggers
-- Run this in your Supabase SQL Editor
-- Security note: Passwords are managed exclusively by Supabase Auth (auth.users).
-- Never store plaintext passwords in public tables.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS store_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_name TEXT NOT NULL DEFAULT 'DP TECHNOLOGY',
  store_tagline TEXT NOT NULL DEFAULT 'Modern Retail & Wholesale Supply',
  currency_code TEXT NOT NULL DEFAULT 'TZS',
  tax_rate NUMERIC(5,2) NOT NULL DEFAULT 18.00 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  tax_enabled BOOLEAN NOT NULL DEFAULT true,
  tax_inclusive BOOLEAN NOT NULL DEFAULT false,
  idle_lock_minutes INTEGER NOT NULL DEFAULT 15 CHECK (idle_lock_minutes >= 5 AND idle_lock_minutes <= 120),
  receipt_header TEXT DEFAULT 'Karibu Tena · Welcome Again',
  receipt_footer_en TEXT DEFAULT 'Thank you for shopping with us. Keep receipt for exchanges within 7 days.',
  receipt_footer_sw TEXT DEFAULT 'Asante kwa kununua nasi. Tunza risiti kwa mabadilishano ndani ya siku 7.',
  address TEXT DEFAULT 'Samora Avenue, Dar es Salaam',
  phone TEXT DEFAULT '+255 714 550 820',
  tin_number TEXT DEFAULT 'TIN-104-882-910',
  role_permissions JSONB DEFAULT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS staff_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'accountant', 'inventory_registrar', 'cashier', 'expense_recorder')),
  permissions JSONB DEFAULT NULL,
  phone TEXT DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_protected BOOLEAN NOT NULL DEFAULT false,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed primary Super Admin profile (pair with your Supabase Auth account)
INSERT INTO staff_users (full_name, email, role, phone, is_active, is_protected)
VALUES ('Super Admin', 'info@admin.co.tz', 'admin', '+255 714 000 001', true, true)
ON CONFLICT (email) DO NOTHING;

CREATE TABLE IF NOT EXISTS categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name_en TEXT NOT NULL,
  name_sw TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  contact_person TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  address TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku TEXT UNIQUE NOT NULL,
  barcode TEXT DEFAULT '',
  name_en TEXT NOT NULL,
  name_sw TEXT NOT NULL,
  category_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  buying_price NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (buying_price >= 0),
  selling_price NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (selling_price >= 0),
  stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  reorder_level INTEGER NOT NULL DEFAULT 5 CHECK (reorder_level >= 0),
  unit TEXT NOT NULL DEFAULT 'pcs',
  batch_number TEXT DEFAULT '',
  expiry_date DATE DEFAULT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  address TEXT DEFAULT '',
  credit_limit NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
  current_debt NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (current_debt >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cash_shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_number TEXT UNIQUE NOT NULL,
  staff_id UUID NOT NULL REFERENCES staff_users(id) ON DELETE RESTRICT,
  staff_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  opening_float NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (opening_float >= 0),
  closing_cash_counted NUMERIC(12,2),
  expected_cash NUMERIC(12,2) NOT NULL DEFAULT 0,
  variance NUMERIC(12,2),
  total_cash_sales NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_mobile_sales NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_card_sales NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_bank_sales NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_credit_sales NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_refunds NUMERIC(12,2) NOT NULL DEFAULT 0,
  orders_count INTEGER NOT NULL DEFAULT 0,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at TIMESTAMPTZ,
  notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number TEXT UNIQUE NOT NULL,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  staff_id UUID REFERENCES staff_users(id) ON DELETE SET NULL,
  staff_name TEXT DEFAULT '',
  cash_shift_id UUID REFERENCES cash_shifts(id) ON DELETE SET NULL,
  subtotal NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  total_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  amount_paid NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  balance_due NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (balance_due >= 0),
  refunded_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (refunded_amount >= 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'mobile_money', 'card', 'bank_transfer', 'credit')),
  payment_status TEXT NOT NULL CHECK (payment_status IN ('paid', 'partial', 'credit', 'partial_refund', 'refunded')),
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sale_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  product_name_en TEXT NOT NULL,
  product_name_sw TEXT NOT NULL,
  sku TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  returned_quantity INTEGER NOT NULL DEFAULT 0 CHECK (returned_quantity >= 0),
  unit_price NUMERIC(12,2) NOT NULL CHECK (unit_price >= 0),
  discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  line_total NUMERIC(12,2) NOT NULL CHECK (line_total >= 0)
);

CREATE TABLE IF NOT EXISTS sale_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  return_number TEXT UNIQUE NOT NULL,
  sale_id UUID NOT NULL REFERENCES sales(id) ON DELETE RESTRICT,
  receipt_number TEXT NOT NULL,
  staff_id UUID REFERENCES staff_users(id) ON DELETE SET NULL,
  staff_name TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('damaged', 'wrong_item', 'defective', 'customer_changed_mind', 'other')),
  notes TEXT DEFAULT '',
  total_refund NUMERIC(12,2) NOT NULL CHECK (total_refund > 0),
  restock_items BOOLEAN NOT NULL DEFAULT true,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Atomic stock deduction trigger (blocks overselling race conditions)
CREATE OR REPLACE FUNCTION fn_reduce_stock_on_sale()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.product_id IS NOT NULL THEN
    UPDATE products
    SET stock_quantity = stock_quantity - NEW.quantity
    WHERE id = NEW.product_id AND stock_quantity >= NEW.quantity;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Insufficient stock for product %', NEW.product_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trigger_reduce_stock ON sale_items;
CREATE TRIGGER trigger_reduce_stock
AFTER INSERT ON sale_items
FOR EACH ROW
EXECUTE FUNCTION fn_reduce_stock_on_sale();

CREATE TABLE IF NOT EXISTS debt_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  sale_id UUID REFERENCES sales(id) ON DELETE SET NULL,
  staff_id UUID REFERENCES staff_users(id) ON DELETE SET NULL,
  staff_name TEXT DEFAULT '',
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'mobile_money', 'card', 'bank_transfer')),
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  po_number TEXT UNIQUE NOT NULL,
  supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_cost NUMERIC(12,2) NOT NULL CHECK (unit_cost >= 0),
  total_cost NUMERIC(12,2) NOT NULL CHECK (total_cost >= 0),
  status TEXT NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered', 'received', 'cancelled')),
  expected_date DATE NOT NULL DEFAULT CURRENT_DATE,
  received_at TIMESTAMPTZ,
  staff_id UUID REFERENCES staff_users(id) ON DELETE SET NULL,
  staff_name TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category TEXT NOT NULL CHECK (category IN ('rent', 'utilities', 'salaries', 'restocking', 'transport', 'miscellaneous')),
  description TEXT NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'mobile_money', 'card', 'bank_transfer')),
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  staff_id UUID REFERENCES staff_users(id) ON DELETE SET NULL,
  staff_name TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id UUID REFERENCES staff_users(id) ON DELETE SET NULL,
  staff_name TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT DEFAULT '',
  details TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =====================================================================
-- ROW-LEVEL SECURITY (RLS) — STRICT ZERO-TRUST ACCESS CONTROL
-- =====================================================================
CREATE OR REPLACE FUNCTION public.is_active_staff()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.staff_users
    WHERE (auth_user_id = auth.uid() OR LOWER(email) = LOWER(COALESCE(auth.jwt() ->> 'email', '')))
      AND is_active = true
  );
$$ LANGUAGE sql SECURITY DEFINER STABLE;

CREATE OR REPLACE FUNCTION public.current_staff_role()
RETURNS TEXT AS $$
  SELECT role FROM public.staff_users
  WHERE (auth_user_id = auth.uid() OR LOWER(email) = LOWER(COALESCE(auth.jwt() ->> 'email', '')))
    AND is_active = true
  LIMIT 1;
$$ LANGUAGE sql SECURITY DEFINER STABLE;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN AS $$
  SELECT public.current_staff_role() = 'admin';
$$ LANGUAGE sql SECURITY DEFINER STABLE;

CREATE OR REPLACE FUNCTION public.has_staff_permission(perm_key TEXT)
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.staff_users
    WHERE (auth_user_id = auth.uid() OR LOWER(email) = LOWER(COALESCE(auth.jwt() ->> 'email', '')))
      AND is_active = true
      AND (role = 'admin' OR permissions ? perm_key)
  );
$$ LANGUAGE sql SECURITY DEFINER STABLE;

-- Enable RLS on EVERY table
ALTER TABLE store_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE sale_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE sale_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE debt_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- store_settings
CREATE POLICY settings_select ON store_settings FOR SELECT USING (public.is_active_staff());
CREATE POLICY settings_write ON store_settings FOR ALL USING (public.has_staff_permission('settings.manage')) WITH CHECK (public.has_staff_permission('settings.manage'));

-- staff_users (only Admin manages staff; users may read own row)
CREATE POLICY staff_select ON staff_users FOR SELECT USING (
  public.is_active_staff() AND (
    public.has_staff_permission('users.manage')
    OR auth_user_id = auth.uid()
    OR LOWER(email) = LOWER(COALESCE(auth.jwt() ->> 'email', ''))
  )
);
CREATE POLICY staff_write ON staff_users FOR ALL USING (public.has_staff_permission('users.manage')) WITH CHECK (public.has_staff_permission('users.manage'));

-- categories & suppliers
CREATE POLICY categories_select ON categories FOR SELECT USING (public.is_active_staff());
CREATE POLICY categories_write ON categories FOR ALL USING (public.has_staff_permission('inventory.create') OR public.has_staff_permission('inventory.edit')) WITH CHECK (public.has_staff_permission('inventory.create') OR public.has_staff_permission('inventory.edit'));
CREATE POLICY suppliers_select ON suppliers FOR SELECT USING (public.is_active_staff());
CREATE POLICY suppliers_write ON suppliers FOR ALL USING (public.has_staff_permission('inventory.create') OR public.has_staff_permission('purchasing.manage')) WITH CHECK (public.has_staff_permission('inventory.create') OR public.has_staff_permission('purchasing.manage'));

-- products
CREATE POLICY products_select ON products FOR SELECT USING (public.is_active_staff());
CREATE POLICY products_insert ON products FOR INSERT WITH CHECK (public.has_staff_permission('inventory.create'));
CREATE POLICY products_update ON products FOR UPDATE USING (public.has_staff_permission('inventory.edit') OR public.has_staff_permission('purchasing.manage'));
CREATE POLICY products_delete ON products FOR DELETE USING (public.has_staff_permission('inventory.edit'));

-- customers & debt_payments
CREATE POLICY customers_select ON customers FOR SELECT USING (public.has_staff_permission('customers.manage') OR public.has_staff_permission('pos.sell') OR public.has_staff_permission('sales.view'));
CREATE POLICY customers_write ON customers FOR ALL USING (public.has_staff_permission('customers.manage')) WITH CHECK (public.has_staff_permission('customers.manage'));
CREATE POLICY debt_payments_select ON debt_payments FOR SELECT USING (public.has_staff_permission('customers.manage') OR public.has_staff_permission('finance.view_profit'));
CREATE POLICY debt_payments_insert ON debt_payments FOR INSERT WITH CHECK (public.has_staff_permission('customers.manage'));

-- cash_shifts
CREATE POLICY shifts_select ON cash_shifts FOR SELECT USING (public.has_staff_permission('pos.sell') OR public.has_staff_permission('finance.view_profit') OR public.has_staff_permission('sales.view'));
CREATE POLICY shifts_write ON cash_shifts FOR ALL USING (public.has_staff_permission('pos.sell') OR public.has_staff_permission('finance.view_profit')) WITH CHECK (public.has_staff_permission('pos.sell') OR public.has_staff_permission('finance.view_profit'));

-- sales, sale_items, sale_returns
CREATE POLICY sales_select ON sales FOR SELECT USING (public.has_staff_permission('sales.view') OR public.has_staff_permission('finance.reports') OR public.has_staff_permission('pos.sell'));
CREATE POLICY sales_insert ON sales FOR INSERT WITH CHECK (public.has_staff_permission('pos.sell'));
CREATE POLICY sales_update ON sales FOR UPDATE USING (public.has_staff_permission('pos.void'));
CREATE POLICY sale_items_select ON sale_items FOR SELECT USING (public.has_staff_permission('sales.view') OR public.has_staff_permission('finance.reports') OR public.has_staff_permission('pos.sell'));
CREATE POLICY sale_items_insert ON sale_items FOR INSERT WITH CHECK (public.has_staff_permission('pos.sell'));
CREATE POLICY sale_returns_select ON sale_returns FOR SELECT USING (public.has_staff_permission('sales.view') OR public.has_staff_permission('pos.void') OR public.has_staff_permission('finance.reports'));
CREATE POLICY sale_returns_insert ON sale_returns FOR INSERT WITH CHECK (public.has_staff_permission('pos.void'));

-- purchase_orders
CREATE POLICY po_select ON purchase_orders FOR SELECT USING (public.has_staff_permission('purchasing.manage') OR public.has_staff_permission('finance.view_profit'));
CREATE POLICY po_write ON purchase_orders FOR ALL USING (public.has_staff_permission('purchasing.manage')) WITH CHECK (public.has_staff_permission('purchasing.manage'));

-- expenses
CREATE POLICY expenses_select ON expenses FOR SELECT USING (public.has_staff_permission('expenses.view_all') OR public.has_staff_permission('expenses.create'));
CREATE POLICY expenses_insert ON expenses FOR INSERT WITH CHECK (public.has_staff_permission('expenses.create'));
CREATE POLICY expenses_delete ON expenses FOR DELETE USING (public.has_staff_permission('expenses.view_all'));

-- audit_logs (APPEND-ONLY: Nobody can UPDATE or DELETE logs!)
CREATE POLICY audit_select ON audit_logs FOR SELECT USING (public.has_staff_permission('audit.view'));
CREATE POLICY audit_insert ON audit_logs FOR INSERT WITH CHECK (public.is_active_staff());
`;
