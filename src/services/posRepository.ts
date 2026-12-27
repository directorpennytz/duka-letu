import { createEmptySnapshot, DatabaseSnapshot } from '../data/seedData';
import { getDictionary } from '../i18n/translations';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  AppModule,
  AuditLog,
  CashShift,
  Category,
  CheckoutPayload,
  Customer,
  DebtPayment,
  Expense,
  Language,
  OnlinePresenceEntry,
  PermissionKey,
  Product,
  PurchaseOrder,
  RefundReason,
  Sale,
  SaleItem,
  SaleReturn,
  DataArchiveFull,
  DataArchiveMetadata,
  ResetScopeKey,
  SecurityStatusSummary,
  StaffRole,
  StaffUser,
  StoreSettings,
  Supplier,
} from '../types/database';
import {
  broadcastDataMutation,
  getInMemoryToken,
  setInMemoryToken,
  setTabSessionId,
} from './realtimeSync';

export interface AuthStatusResponse {
  needsSetup: boolean;
  defaultEmail: string;
  envManaged: boolean;
}

export class ApiAuthError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

function mapErrorMessage(code: string, lang: Language): string {
  const t = getDictionary(lang);
  switch (code) {
    case 'INVALID_CREDENTIALS':
      return t.auth.invalidCredentials;
    case 'RATE_LIMITED':
      return t.auth.rateLimitedError;
    case 'ACCOUNT_SUSPENDED':
      return t.auth.suspendedError;
    case 'SESSION_EXPIRED':
    case 'UNAUTHORIZED':
      return t.auth.sessionExpired;
    case 'SETUP_ALREADY_COMPLETED':
      return t.auth.setupAlreadyCompleted;
    case 'ENV_PASSWORD_MANAGED':
      return t.auth.envManagedNotice;
    case 'WEAK_PASSWORD':
    case 'WEAK_PASSWORD_OR_INVALID_EMAIL':
      return t.auth.passwordStrengthTitle;
    case 'EMAIL_EXISTS':
      return t.users.emailAlreadyExists;
    case 'CUSTOMER_REQUIRED_FOR_CREDIT':
      return t.pos.creditRequiresCustomer;
    case 'CREDIT_LIMIT_EXCEEDED':
      return t.pos.creditLimitExceeded;
    case 'INSUFFICIENT_STOCK':
      return t.pos.stockLimitReached;
    case 'CANNOT_SUSPEND_SELF':
      return t.users.cannotSuspendSelf;
    case 'PROTECTED_USER':
      return t.users.cannotDeleteProtected;
    case 'FORBIDDEN':
    case 'DISCOUNT_FORBIDDEN':
    case 'CREDIT_FORBIDDEN':
      return t.common.noPermission;
    default:
      return t.common.errorGeneric;
  }
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  lang: Language = 'en',
  requireToken = true
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const token = getInMemoryToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  } else if (requireToken) {
    throw new ApiAuthError('SESSION_EXPIRED', mapErrorMessage('SESSION_EXPIRED', lang));
  }

  const res = await fetch(path, {
    ...options,
    headers,
    cache: 'no-store',
  });

  if (!res.ok) {
    let code = 'INTERNAL_ERROR';
    try {
      const data = (await res.json()) as { error?: string };
      if (data && typeof data.error === 'string') {
        code = data.error;
      }
    } catch {
      // ignore non-JSON error body
    }
    const msg = mapErrorMessage(code, lang);
    if (res.status === 401 || code === 'ACCOUNT_SUSPENDED' || code === 'SESSION_EXPIRED') {
      throw new ApiAuthError(code, msg);
    }
    throw new Error(msg);
  }

  return (await res.json()) as T;
}

const SUPABASE_STAFF_SELECT =
  'id, auth_user_id, full_name, email, role, permissions, phone, is_active, is_protected, last_login_at, created_at';

export const posRepository = {
  async getAuthStatus(): Promise<AuthStatusResponse> {
    if (isSupabaseConfigured) {
      return { needsSetup: false, defaultEmail: '', envManaged: false };
    }
    return apiRequest<AuthStatusResponse>('/api/auth/status', { method: 'GET' }, 'en', false);
  },

  async claimInitialAdmin(
    input: { fullName: string; email: string; password: string },
    lang: Language
  ): Promise<StaffUser> {
    const res = await apiRequest<{ token: string; sessionId: string; user: StaffUser }>(
      '/api/auth/setup',
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      lang,
      false
    );
    setInMemoryToken(res.token);
    setTabSessionId(res.sessionId);
    return res.user;
  },

  async authenticateStaff(
    emailInput: string,
    passwordInput: string,
    lang: Language
  ): Promise<StaffUser> {
    const t = getDictionary(lang);
    const normalizedEmail = emailInput.trim().toLowerCase();

    if (!isSupabaseConfigured || !supabase) {
      const res = await apiRequest<{ token: string; sessionId: string; user: StaffUser }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ email: normalizedEmail, password: passwordInput }),
        },
        lang,
        false
      );
      setInMemoryToken(res.token);
      setTabSessionId(res.sessionId);
      return res.user;
    }

    const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password: passwordInput,
    });

    if (authErr || !authData.user) {
      throw new Error(t.auth.invalidCredentials);
    }

    const { data: staffRow, error: staffErr } = await supabase
      .from('staff_users')
      .select(SUPABASE_STAFF_SELECT)
      .ilike('email', normalizedEmail)
      .maybeSingle();

    if (staffErr || !staffRow) {
      await supabase.auth.signOut();
      throw new Error(t.auth.invalidCredentials);
    }

    const staffUser = staffRow as StaffUser;
    if (!staffUser.is_active) {
      await supabase.auth.signOut();
      throw new Error(t.auth.suspendedError);
    }

    const nowIso = new Date().toISOString();
    await supabase
      .from('staff_users')
      .update({ last_login_at: nowIso, auth_user_id: authData.user.id })
      .eq('id', staffUser.id);

    await supabase.from('audit_logs').insert({
      staff_id: staffUser.id,
      staff_name: staffUser.full_name,
      action: 'LOGIN_SUCCESS',
      entity_type: 'auth',
      entity_id: staffUser.id,
      details: `${staffUser.role} signed in`,
    });

    return { ...staffUser, last_login_at: nowIso };
  },

  async logout(): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      const token = getInMemoryToken();
      if (token) {
        try {
          await fetch('/api/auth/logout', {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
          });
        } catch {
          // ignore network errors on logout
        }
      }
      setInMemoryToken(null);
      return;
    }
    await supabase.auth.signOut();
    setInMemoryToken(null);
  },

  async getSyncVersion(lang: Language = 'en'): Promise<number> {
    if (isSupabaseConfigured) return Date.now();
    const res = await apiRequest<{ version: number }>('/api/sync/version', { method: 'GET' }, lang);
    return res.version;
  },

  async heartbeatPresence(
    module: AppModule,
    lang: Language = 'en'
  ): Promise<OnlinePresenceEntry[]> {
    if (isSupabaseConfigured) return [];
    const res = await apiRequest<{ online: OnlinePresenceEntry[] }>(
      '/api/presence',
      { method: 'POST', body: JSON.stringify({ module }) },
      lang
    );
    return res.online ?? [];
  },

  async getSecurityStatus(lang: Language = 'en'): Promise<SecurityStatusSummary> {
    if (isSupabaseConfigured) {
      return {
        mode: 'supabase',
        activeSessionsCount: 1,
        lockedAccountsCount: 0,
        failedLogins24h: 0,
        adminPasscodeFromEnv: false,
        scryptHashingEnabled: true,
        idleLockMinutes: 15,
        rlsRequired: true,
      };
    }
    return apiRequest<SecurityStatusSummary>('/api/security/status', { method: 'GET' }, lang);
  },

  async changeOwnPassword(
    currentPassword: string,
    newPassword: string,
    lang: Language
  ): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      await apiRequest<{ ok: boolean }>(
        '/api/security/change-password',
        {
          method: 'POST',
          body: JSON.stringify({ currentPassword, newPassword }),
        },
        lang
      );
      return;
    }

    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw new Error(error.message);
  },

  async fetchAll(lang: Language = 'en'): Promise<DatabaseSnapshot & { data_version?: number }> {
    if (!isSupabaseConfigured || !supabase) {
      return apiRequest<DatabaseSnapshot & { data_version?: number }>(
        '/api/bootstrap',
        { method: 'GET' },
        lang
      );
    }

    const [
      settingsRes,
      staffRes,
      categoriesRes,
      suppliersRes,
      productsRes,
      customersRes,
      salesRes,
      saleItemsRes,
      returnsRes,
      shiftsRes,
      debtPaymentsRes,
      poRes,
      expensesRes,
      auditRes,
    ] = await Promise.all([
      supabase.from('store_settings').select('*').limit(1).maybeSingle(),
      supabase.from('staff_users').select(SUPABASE_STAFF_SELECT).order('created_at', { ascending: true }),
      supabase.from('categories').select('*').order('name_en', { ascending: true }),
      supabase.from('suppliers').select('*').order('name', { ascending: true }),
      supabase.from('products').select('*').order('name_en', { ascending: true }),
      supabase.from('customers').select('*').order('full_name', { ascending: true }),
      supabase.from('sales').select('*').order('created_at', { ascending: false }).limit(250),
      supabase.from('sale_items').select('*').limit(1000),
      supabase.from('sale_returns').select('*').order('created_at', { ascending: false }).limit(150),
      supabase.from('cash_shifts').select('*').order('opened_at', { ascending: false }).limit(100),
      supabase.from('debt_payments').select('*').order('created_at', { ascending: false }).limit(150),
      supabase.from('purchase_orders').select('*').order('created_at', { ascending: false }).limit(150),
      supabase.from('expenses').select('*').order('expense_date', { ascending: false }).limit(250),
      supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(150),
    ]);

    const firstError = [
      settingsRes.error,
      staffRes.error,
      categoriesRes.error,
      suppliersRes.error,
      productsRes.error,
      customersRes.error,
      salesRes.error,
      saleItemsRes.error,
      debtPaymentsRes.error,
      poRes.error,
      expensesRes.error,
      auditRes.error,
    ].find(Boolean);

    if (firstError) {
      throw new Error(firstError.message);
    }

    const fallback = createEmptySnapshot();
    return {
      store_settings: (settingsRes.data as StoreSettings | null) ?? fallback.store_settings,
      staff_users: (staffRes.data as StaffUser[]) ?? [],
      categories: (categoriesRes.data as Category[]) ?? [],
      suppliers: (suppliersRes.data as Supplier[]) ?? [],
      products: (productsRes.data as Product[]) ?? [],
      customers: (customersRes.data as Customer[]) ?? [],
      sales: (salesRes.data as Sale[]) ?? [],
      sale_items: (saleItemsRes.data as SaleItem[]) ?? [],
      sale_returns: (returnsRes.data as SaleReturn[]) ?? [],
      cash_shifts: (shiftsRes.data as CashShift[]) ?? [],
      debt_payments: (debtPaymentsRes.data as DebtPayment[]) ?? [],
      purchase_orders: (poRes.data as PurchaseOrder[]) ?? [],
      expenses: (expensesRes.data as Expense[]) ?? [],
      audit_logs: (auditRes.data as AuditLog[]) ?? [],
    };
  },

  async logAuditEvent(
    entry: {
      staff_id: string | null;
      staff_name: string;
      action: string;
      entity_type: string;
      entity_id: string;
      details: string;
    },
    lang: Language = 'en'
  ): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      try {
        await apiRequest<{ ok: boolean }>(
          '/api/audit',
          { method: 'POST', body: JSON.stringify(entry) },
          lang
        );
      } catch {
        // non-blocking audit log fallback
      }
      return;
    }
    await supabase.from('audit_logs').insert(entry);
  },

  async completeSale(
    payload: CheckoutPayload,
    lang: Language = 'en'
  ): Promise<{ sale: Sale; items: SaleItem[] }> {
    if (!isSupabaseConfigured || !supabase) {
      const result = await apiRequest<{ sale: Sale; items: SaleItem[] }>(
        '/api/sales',
        {
          method: 'POST',
          body: JSON.stringify({
            items: payload.items.map((i) => ({
              productId: i.product.id,
              quantity: i.quantity,
              discountAmount: i.discountAmount,
            })),
            customerId: payload.customerId,
            discountAmount: payload.discountAmount,
            amountPaid: payload.amountPaid,
            paymentMethod: payload.paymentMethod,
            notes: payload.notes,
          }),
        },
        lang
      );
      broadcastDataMutation(
        'sales',
        payload.staffName,
        `New POS sale ${result.sale.receipt_number}`,
        `Mauzo mapya ${result.sale.receipt_number}`
      );
      return result;
    }

    const receiptNumber = `RCP-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`;
    const paymentStatus: Sale['payment_status'] =
      payload.paymentMethod === 'credit' || payload.amountPaid <= 0
        ? 'credit'
        : payload.balanceDue > 0
          ? 'partial'
          : 'paid';

    const { data: createdSale, error: saleError } = await supabase
      .from('sales')
      .insert({
        receipt_number: receiptNumber,
        customer_id: payload.customerId,
        staff_id: payload.staffId,
        staff_name: payload.staffName,
        subtotal: payload.subtotal,
        discount_amount: payload.discountAmount,
        tax_amount: payload.taxAmount,
        total_amount: payload.totalAmount,
        amount_paid: payload.amountPaid,
        balance_due: payload.balanceDue,
        payment_method: payload.paymentMethod,
        payment_status: paymentStatus,
        notes: payload.notes,
      })
      .select()
      .single();

    if (saleError || !createdSale) {
      throw new Error(saleError?.message ?? 'Failed to create sale record');
    }

    const saleId = (createdSale as Sale).id;
    const itemsToInsert = payload.items.map((item) => ({
      sale_id: saleId,
      product_id: item.product.id,
      product_name_en: item.product.name_en,
      product_name_sw: item.product.name_sw,
      sku: item.product.sku,
      quantity: item.quantity,
      unit_price: item.product.selling_price,
      discount_amount: item.discountAmount,
      line_total: Math.max(0, item.product.selling_price * item.quantity - item.discountAmount),
    }));

    const { data: insertedItems, error: itemsError } = await supabase
      .from('sale_items')
      .insert(itemsToInsert)
      .select();

    if (itemsError) throw new Error(itemsError.message);

    if ((payload.paymentMethod === 'credit' || payload.balanceDue > 0) && payload.customerId) {
      const debtIncrement = payload.balanceDue > 0 ? payload.balanceDue : payload.totalAmount;
      const { data: custData, error: custFetchErr } = await supabase
        .from('customers')
        .select('current_debt')
        .eq('id', payload.customerId)
        .single();
      if (custFetchErr) throw new Error(custFetchErr.message);
      const nextDebt = Number((custData as { current_debt: number }).current_debt || 0) + debtIncrement;
      const { error: custUpdateErr } = await supabase
        .from('customers')
        .update({ current_debt: nextDebt })
        .eq('id', payload.customerId);
      if (custUpdateErr) throw new Error(custUpdateErr.message);
    }

    return { sale: createdSale as Sale, items: (insertedItems as SaleItem[]) ?? [] };
  },

  async processRefund(
    saleId: string,
    payload: {
      reason: RefundReason;
      notes: string;
      restockItems: boolean;
      items: Array<{ sale_item_id: string; quantity: number }>;
    },
    actorName: string,
    lang: Language = 'en'
  ): Promise<{ saleReturn: SaleReturn; sale: Sale }> {
    if (isSupabaseConfigured) {
      throw new Error('Refunds require the hardened server RPC or Supabase Edge Function.');
    }
    const result = await apiRequest<{ saleReturn: SaleReturn; sale: Sale }>(
      `/api/sales/${encodeURIComponent(saleId)}/refund`,
      { method: 'POST', body: JSON.stringify(payload) },
      lang
    );
    broadcastDataMutation(
      'sales',
      actorName,
      `Refund ${result.saleReturn.return_number} processed`,
      `Rejesho ${result.saleReturn.return_number} limekamilika`
    );
    return result;
  },

  async openShift(
    openingFloat: number,
    notes: string,
    actorName: string,
    lang: Language = 'en'
  ): Promise<CashShift> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('cash_shifts')
        .insert({
          shift_number: `SHF-${Date.now().toString().slice(-6)}`,
          staff_name: actorName,
          status: 'open',
          opening_float: openingFloat,
          expected_cash: openingFloat,
          notes,
        })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as CashShift;
    }
    const shift = await apiRequest<CashShift>(
      '/api/shifts/open',
      { method: 'POST', body: JSON.stringify({ openingFloat, notes }) },
      lang
    );
    broadcastDataMutation('cash_shifts', actorName, 'Cash shift opened', 'Zamu ya keshia imefunguliwa');
    return shift;
  },

  async closeShift(
    shiftId: string,
    closingCashCounted: number,
    notes: string,
    actorName: string,
    lang: Language = 'en'
  ): Promise<CashShift> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('cash_shifts')
        .update({
          closing_cash_counted: closingCashCounted,
          status: 'closed',
          closed_at: new Date().toISOString(),
          notes,
        })
        .eq('id', shiftId)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as CashShift;
    }
    const shift = await apiRequest<CashShift>(
      `/api/shifts/${encodeURIComponent(shiftId)}/close`,
      { method: 'POST', body: JSON.stringify({ closingCashCounted, notes }) },
      lang
    );
    broadcastDataMutation('cash_shifts', actorName, 'Cash shift closed', 'Zamu imefungwa');
    return shift;
  },

  async saveProduct(
    productInput: Omit<Product, 'id' | 'created_at'> & { id?: string },
    actor: { id: string | null; name: string },
    lang: Language = 'en'
  ): Promise<Product> {
    if (!isSupabaseConfigured || !supabase) {
      const saved = await apiRequest<Product>(
        '/api/products',
        { method: 'POST', body: JSON.stringify(productInput) },
        lang
      );
      broadcastDataMutation(
        'products',
        actor.name,
        `Inventory updated: ${saved.name_en}`,
        `Stoo imesasishwa: ${saved.name_sw}`
      );
      return saved;
    }

    const payload = {
      sku: productInput.sku,
      barcode: productInput.barcode,
      name_en: productInput.name_en,
      name_sw: productInput.name_sw,
      category_id: productInput.category_id || null,
      supplier_id: productInput.supplier_id || null,
      buying_price: productInput.buying_price,
      selling_price: productInput.selling_price,
      stock_quantity: productInput.stock_quantity,
      reorder_level: productInput.reorder_level,
      unit: productInput.unit,
      batch_number: productInput.batch_number || '',
      expiry_date: productInput.expiry_date || null,
      is_active: productInput.is_active,
    };

    if (productInput.id) {
      const { data, error } = await supabase
        .from('products')
        .update(payload)
        .eq('id', productInput.id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data as Product;
    }

    const { data, error } = await supabase.from('products').insert(payload).select().single();
    if (error) throw new Error(error.message);
    return data as Product;
  },

  async deleteProduct(
    productId: string,
    actor: { id: string | null; name: string },
    lang: Language = 'en'
  ): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      await apiRequest<{ ok: boolean }>(
        `/api/products/${encodeURIComponent(productId)}`,
        { method: 'DELETE' },
        lang
      );
      broadcastDataMutation('products', actor.name, 'Product removed', 'Bidhaa imeondolewa');
      return;
    }
    const { error } = await supabase.from('products').delete().eq('id', productId);
    if (error) throw new Error(error.message);
  },

  async saveCategory(
    input: { name_en: string; name_sw: string; slug: string },
    actorName = 'Staff',
    lang: Language = 'en'
  ): Promise<Category> {
    if (!isSupabaseConfigured || !supabase) {
      const created = await apiRequest<Category>(
        '/api/categories',
        { method: 'POST', body: JSON.stringify(input) },
        lang
      );
      broadcastDataMutation('categories', actorName, 'Category added', 'Kundi limeongezwa');
      return created;
    }
    const { data, error } = await supabase.from('categories').insert(input).select().single();
    if (error) throw new Error(error.message);
    return data as Category;
  },

  async saveSupplier(
    input: Omit<Supplier, 'id' | 'created_at'>,
    actorName = 'Staff',
    lang: Language = 'en'
  ): Promise<Supplier> {
    if (!isSupabaseConfigured || !supabase) {
      const created = await apiRequest<Supplier>(
        '/api/suppliers',
        { method: 'POST', body: JSON.stringify(input) },
        lang
      );
      broadcastDataMutation('suppliers', actorName, 'Supplier added', 'Msambazaji ameongezwa');
      return created;
    }
    const { data, error } = await supabase.from('suppliers').insert(input).select().single();
    if (error) throw new Error(error.message);
    return data as Supplier;
  },

  async saveCustomer(
    input: Omit<Customer, 'id' | 'created_at'>,
    actorName = 'Staff',
    lang: Language = 'en'
  ): Promise<Customer> {
    if (!isSupabaseConfigured || !supabase) {
      const created = await apiRequest<Customer>(
        '/api/customers',
        { method: 'POST', body: JSON.stringify(input) },
        lang
      );
      broadcastDataMutation('customers', actorName, 'Customer added', 'Mteja amesajiliwa');
      return created;
    }
    const { data, error } = await supabase.from('customers').insert(input).select().single();
    if (error) throw new Error(error.message);
    return data as Customer;
  },

  async recordDebtPayment(
    input: {
      customer_id: string;
      sale_id?: string | null;
      amount: number;
      payment_method: DebtPayment['payment_method'];
      notes: string;
      staff_id: string | null;
      staff_name: string;
    },
    lang: Language = 'en'
  ): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      await apiRequest<DebtPayment>(
        '/api/debt-payments',
        { method: 'POST', body: JSON.stringify(input) },
        lang
      );
      broadcastDataMutation(
        'debt_payments',
        input.staff_name,
        'Debt payment recorded',
        'Rejesho la deni limerekodiwa'
      );
      return;
    }

    const { error: dpError } = await supabase.from('debt_payments').insert({
      customer_id: input.customer_id,
      sale_id: input.sale_id || null,
      staff_id: input.staff_id,
      staff_name: input.staff_name,
      amount: input.amount,
      payment_method: input.payment_method,
      notes: input.notes,
    });
    if (dpError) throw new Error(dpError.message);

    const { data: cust, error: custErr } = await supabase
      .from('customers')
      .select('current_debt')
      .eq('id', input.customer_id)
      .single();
    if (custErr) throw new Error(custErr.message);

    const nextDebt = Math.max(0, Number((cust as { current_debt: number }).current_debt) - input.amount);
    const { error: updErr } = await supabase
      .from('customers')
      .update({ current_debt: nextDebt })
      .eq('id', input.customer_id);
    if (updErr) throw new Error(updErr.message);
  },

  async saveExpense(
    input: Omit<Expense, 'id' | 'created_at'>,
    actor: { id: string | null; name: string },
    lang: Language = 'en'
  ): Promise<Expense> {
    if (!isSupabaseConfigured || !supabase) {
      const created = await apiRequest<Expense>(
        '/api/expenses',
        { method: 'POST', body: JSON.stringify(input) },
        lang
      );
      broadcastDataMutation('expenses', actor.name, 'Expense logged', 'Matumizi yamerekodiwa');
      return created;
    }
    const { data, error } = await supabase
      .from('expenses')
      .insert({ ...input, staff_name: actor.name })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data as Expense;
  },

  async deleteExpense(
    expenseId: string,
    actor: { id: string | null; name: string },
    lang: Language = 'en'
  ): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      await apiRequest<{ ok: boolean }>(
        `/api/expenses/${encodeURIComponent(expenseId)}`,
        { method: 'DELETE' },
        lang
      );
      broadcastDataMutation('expenses', actor.name, 'Expense deleted', 'Matumizi yamefutwa');
      return;
    }
    const { error } = await supabase.from('expenses').delete().eq('id', expenseId);
    if (error) throw new Error(error.message);
  },

  async createPurchaseOrder(
    input: {
      supplier_id: string;
      product_id: string;
      quantity: number;
      unit_cost: number;
      expected_date: string;
      notes: string;
    },
    actor: { id: string | null; name: string },
    lang: Language = 'en'
  ): Promise<PurchaseOrder> {
    if (!isSupabaseConfigured || !supabase) {
      const created = await apiRequest<PurchaseOrder>(
        '/api/purchase-orders',
        { method: 'POST', body: JSON.stringify(input) },
        lang
      );
      broadcastDataMutation('purchase_orders', actor.name, 'Purchase order issued', 'Agizo limetumwa');
      return created;
    }

    const poNumber = `PO-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
    const { data, error } = await supabase
      .from('purchase_orders')
      .insert({
        po_number: poNumber,
        supplier_id: input.supplier_id,
        product_id: input.product_id,
        quantity: input.quantity,
        unit_cost: input.unit_cost,
        total_cost: input.quantity * input.unit_cost,
        status: 'ordered',
        expected_date: input.expected_date,
        staff_id: actor.id,
        staff_name: actor.name,
        notes: input.notes,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data as PurchaseOrder;
  },

  async receivePurchaseOrder(
    po: PurchaseOrder,
    actor: { id: string | null; name: string },
    lang: Language = 'en'
  ): Promise<void> {
    if (po.status !== 'ordered') return;
    if (!isSupabaseConfigured || !supabase) {
      await apiRequest<PurchaseOrder>(
        `/api/purchase-orders/${encodeURIComponent(po.id)}/receive`,
        { method: 'POST' },
        lang
      );
      broadcastDataMutation(
        'purchase_orders',
        actor.name,
        `Restock received (${po.po_number})`,
        `Mzigo umepokelewa (${po.po_number})`
      );
      return;
    }

    const { error: poErr } = await supabase
      .from('purchase_orders')
      .update({ status: 'received', received_at: new Date().toISOString() })
      .eq('id', po.id);
    if (poErr) throw new Error(poErr.message);

    const { data: prod, error: prodFetchErr } = await supabase
      .from('products')
      .select('stock_quantity')
      .eq('id', po.product_id)
      .single();
    if (prodFetchErr) throw new Error(prodFetchErr.message);

    const nextQty = Number((prod as { stock_quantity: number }).stock_quantity) + Number(po.quantity);
    const { error: prodUpdErr } = await supabase
      .from('products')
      .update({ stock_quantity: nextQty })
      .eq('id', po.product_id);
    if (prodUpdErr) throw new Error(prodUpdErr.message);
  },

  async cancelPurchaseOrder(
    poId: string,
    actorName = 'Staff',
    lang: Language = 'en'
  ): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      await apiRequest<{ ok: boolean }>(
        `/api/purchase-orders/${encodeURIComponent(poId)}/cancel`,
        { method: 'POST' },
        lang
      );
      broadcastDataMutation('purchase_orders', actorName, 'PO cancelled', 'Agizo limeghairiwa');
      return;
    }
    const { error } = await supabase
      .from('purchase_orders')
      .update({ status: 'cancelled' })
      .eq('id', poId);
    if (error) throw new Error(error.message);
  },

  async saveSettings(
    settings: StoreSettings,
    actor: { id: string | null; name: string },
    lang: Language = 'en'
  ): Promise<StoreSettings> {
    if (!isSupabaseConfigured || !supabase) {
      const updated = await apiRequest<StoreSettings>(
        '/api/settings',
        { method: 'PUT', body: JSON.stringify(settings) },
        lang
      );
      broadcastDataMutation('store_settings', actor.name, 'Settings updated', 'Mipangilio imesasishwa');
      return updated;
    }

    const { data, error } = await supabase
      .from('store_settings')
      .upsert({ ...settings, updated_at: new Date().toISOString() })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data as StoreSettings;
  },

  async saveRolePermissions(
    rolePermissions: Record<StaffRole, PermissionKey[]>,
    actor: { id: string | null; name: string },
    lang: Language = 'en'
  ): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      await apiRequest<{ ok: boolean }>(
        '/api/roles',
        { method: 'PUT', body: JSON.stringify(rolePermissions) },
        lang
      );
      broadcastDataMutation('staff_users', actor.name, 'Role permissions updated', 'Ruhusa zimesasishwa');
      return;
    }

    const { data: currentSettings } = await supabase
      .from('store_settings')
      .select('id')
      .limit(1)
      .maybeSingle();

    if (currentSettings) {
      const { error } = await supabase
        .from('store_settings')
        .update({ role_permissions: rolePermissions, updated_at: new Date().toISOString() })
        .eq('id', (currentSettings as { id: string }).id);
      if (error) throw new Error(error.message);
    }
  },

  async saveStaffUser(
    input: {
      id?: string;
      full_name: string;
      email: string;
      phone: string;
      role: StaffRole;
      is_active: boolean;
      permissions: PermissionKey[];
      password?: string;
    },
    actor: { id: string | null; name: string },
    lang: Language
  ): Promise<StaffUser> {
    if (!isSupabaseConfigured || !supabase) {
      const saved = await apiRequest<StaffUser>(
        '/api/staff',
        { method: 'POST', body: JSON.stringify(input) },
        lang
      );
      broadcastDataMutation(
        'staff_users',
        actor.name,
        `Staff account updated: ${saved.full_name}`,
        `Akaunti imesasishwa: ${saved.full_name}`
      );
      return saved;
    }

    const payload = {
      full_name: input.full_name.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone.trim(),
      role: input.role,
      is_active: input.is_active,
      permissions: input.permissions,
    };

    if (input.id) {
      const { data, error } = await supabase
        .from('staff_users')
        .update(payload)
        .eq('id', input.id)
        .select(SUPABASE_STAFF_SELECT)
        .single();
      if (error) throw new Error(error.message);
      return data as StaffUser;
    }

    const { data, error } = await supabase
      .from('staff_users')
      .insert(payload)
      .select(SUPABASE_STAFF_SELECT)
      .single();
    if (error) throw new Error(error.message);
    return data as StaffUser;
  },

  async toggleStaffStatus(
    user: StaffUser,
    nextActive: boolean,
    actor: { id: string | null; name: string },
    lang: Language = 'en'
  ): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      await apiRequest<{ ok: boolean }>(
        `/api/staff/${encodeURIComponent(user.id)}/status`,
        { method: 'POST', body: JSON.stringify({ is_active: nextActive }) },
        lang
      );
      broadcastDataMutation(
        'staff_users',
        actor.name,
        `${user.full_name} ${nextActive ? 'activated' : 'suspended'}`,
        `${user.full_name} ${nextActive ? 'ameruhusiwa' : 'amesimamishwa'}`
      );
      return;
    }
    const { error } = await supabase
      .from('staff_users')
      .update({ is_active: nextActive })
      .eq('id', user.id);
    if (error) throw new Error(error.message);
  },

  async resetStaffPassword(
    user: StaffUser,
    newPassword: string,
    _actor: { id: string | null; name: string },
    lang: Language = 'en'
  ): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      await apiRequest<{ ok: boolean }>(
        `/api/staff/${encodeURIComponent(user.id)}/reset-password`,
        { method: 'POST', body: JSON.stringify({ newPassword }) },
        lang
      );
      return;
    }
    throw new Error('Password resets in Supabase mode should be issued through Supabase Auth Admin.');
  },

  async deleteStaffUser(
    user: StaffUser,
    actor: { id: string | null; name: string },
    lang: Language = 'en'
  ): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      await apiRequest<{ ok: boolean }>(
        `/api/staff/${encodeURIComponent(user.id)}`,
        { method: 'DELETE' },
        lang
      );
      broadcastDataMutation(
        'staff_users',
        actor.name,
        `Staff user ${user.full_name} removed`,
        `Akaunti ya ${user.full_name} imeondolewa`
      );
      return;
    }
    const { error } = await supabase.from('staff_users').delete().eq('id', user.id);
    if (error) throw new Error(error.message);
  },

  async listDataArchives(lang: Language = 'en'): Promise<DataArchiveMetadata[]> {
    if (isSupabaseConfigured) return [];
    const res = await apiRequest<{ archives: DataArchiveMetadata[] }>(
      '/api/admin/archives',
      { method: 'GET' },
      lang
    );
    return res.archives || [];
  },

  async loadDataArchive(archiveId: string, lang: Language = 'en'): Promise<DataArchiveFull> {
    if (isSupabaseConfigured) throw new Error('Not supported in Supabase mode.');
    const res = await apiRequest<{ archive: DataArchiveFull }>(
      `/api/admin/archives/${encodeURIComponent(archiveId)}`,
      { method: 'GET' },
      lang
    );
    return res.archive;
  },

  async resetSystemDataWithArchive(
    params: {
      scopes: ResetScopeKey[];
      resetType: 'full' | 'partial' | 'backup';
      label: string;
      notes: string;
    },
    lang: Language = 'en'
  ): Promise<DataArchiveMetadata> {
    if (isSupabaseConfigured) throw new Error('Not supported in Supabase mode.');
    const res = await apiRequest<{ archive: DataArchiveMetadata }>(
      '/api/admin/reset',
      {
        method: 'POST',
        body: JSON.stringify({
          scopes: params.scopes,
          resetType: params.resetType,
          label: params.label,
          notes: params.notes,
          confirmation: params.resetType === 'backup' ? 'BACKUP' : 'RESET',
        }),
      },
      lang
    );
    return res.archive;
  },

  async backupDataArchiveOnly(
    params: {
      scopes: ResetScopeKey[];
      label: string;
      notes: string;
    },
    lang: Language = 'en'
  ): Promise<DataArchiveMetadata> {
    return this.resetSystemDataWithArchive(
      { ...params, resetType: 'backup' },
      lang
    );
  },

  async deleteDataArchive(archiveId: string, lang: Language = 'en'): Promise<void> {
    if (isSupabaseConfigured) throw new Error('Not supported in Supabase mode.');
    await apiRequest<{ ok: boolean }>(
      `/api/admin/archives/${encodeURIComponent(archiveId)}`,
      { method: 'DELETE' },
      lang
    );
  },

  async restoreDataArchive(
    params: { archiveId: string; scopes?: ResetScopeKey[] },
    lang: Language = 'en'
  ): Promise<number> {
    if (isSupabaseConfigured) throw new Error('Not supported in Supabase mode.');
    const res = await apiRequest<{ restoredCount: number }>(
      `/api/admin/archives/${encodeURIComponent(params.archiveId)}/restore`,
      {
        method: 'POST',
        body: JSON.stringify({ scopes: params.scopes }),
      },
      lang
    );
    return res.restoredCount || 0;
  },
};
