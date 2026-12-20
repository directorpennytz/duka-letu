import { useEffect, useMemo, useState } from 'react';
import { Banknote, CheckCircle2, History, Plus, Search, X } from 'lucide-react';
import { formatMoney, getDictionary } from '../i18n/translations';
import {
  Customer,
  DebtPayment,
  Language,
  Sale,
  StaffUser,
  StoreSettings,
} from '../types/database';

interface CustomersModuleProps {
  lang: Language;
  settings: StoreSettings;
  customers: Customer[];
  debtPayments: DebtPayment[];
  sales?: Sale[];
  currentStaff: StaffUser;
  onSaveCustomer: (input: Omit<Customer, 'id' | 'created_at'>) => Promise<Customer>;
  onRecordDebtPayment: (input: {
    customer_id: string;
    sale_id?: string | null;
    amount: number;
    payment_method: DebtPayment['payment_method'];
    notes: string;
    staff_id: string | null;
    staff_name: string;
  }) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const INPUT_CLASS =
  'w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-500';

export function CustomersModule({
  lang,
  settings,
  customers,
  debtPayments,
  sales = [],
  currentStaff,
  onSaveCustomer,
  onRecordDebtPayment,
  onNotify,
}: CustomersModuleProps) {
  const t = getDictionary(lang);
  const currency = settings.currency_code;

  const [query, setQuery] = useState('');
  const [debtFilter, setDebtFilter] = useState<'all' | 'debt'>('all');
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [paymentCustomer, setPaymentCustomer] = useState<Customer | null>(null);
  const [historyCustomerId, setHistoryCustomerId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [custForm, setCustForm] = useState({
    full_name: '',
    phone: '',
    email: '',
    address: '',
    credit_limit: '',
  });

  const [payForm, setPayForm] = useState({
    amountStr: '',
    sale_id: '',
    payment_method: 'mobile_money' as DebtPayment['payment_method'],
    notes: '',
  });

  useEffect(() => {
    if (!customerModalOpen && !paymentCustomer && !historyCustomerId) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCustomerModalOpen(false);
        setPaymentCustomer(null);
        setHistoryCustomerId(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [customerModalOpen, paymentCustomer, historyCustomerId]);

  const stats = useMemo(() => {
    const totalReceivables = customers.reduce((s, c) => s + Number(c.current_debt || 0), 0);
    const withDebt = customers.filter((c) => Number(c.current_debt) > 0).length;
    return { totalReceivables, withDebt };
  }, [customers]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return customers.filter((c) => {
      if (debtFilter === 'debt' && Number(c.current_debt || 0) <= 0) return false;
      if (!q) return true;
      return (
        c.full_name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q)
      );
    });
  }, [customers, query, debtFilter]);

  const getCustomerCreditSales = (customerId: string) =>
    sales
      .filter(
        (s) =>
          s.customer_id === customerId &&
          (Number(s.balance_due || 0) > 0 || s.payment_method === 'credit' || s.payment_status === 'partial')
      )
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

  const getCustomerPayments = (customerId: string) =>
    debtPayments
      .filter((dp) => dp.customer_id === customerId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

  const historyCustomer = useMemo(
    () => (historyCustomerId ? customers.find((c) => c.id === historyCustomerId) ?? null : null),
    [historyCustomerId, customers]
  );

  const historySales = useMemo(
    () => (historyCustomer ? getCustomerCreditSales(historyCustomer.id) : []),
    [historyCustomer, sales]
  );

  const historyPayments = useMemo(
    () => (historyCustomer ? getCustomerPayments(historyCustomer.id) : []),
    [historyCustomer, debtPayments]
  );

  const paymentCustomerSales = useMemo(
    () => (paymentCustomer ? getCustomerCreditSales(paymentCustomer.id) : []),
    [paymentCustomer, sales]
  );

  const parsedPayAmount = Math.max(0, Number(payForm.amountStr) || 0);
  const effectivePayAmount = paymentCustomer
    ? Math.min(Number(paymentCustomer.current_debt || 0), parsedPayAmount)
    : 0;
  const remainingAfterPayment = paymentCustomer
    ? Math.max(
        0,
        Math.round((Number(paymentCustomer.current_debt || 0) - effectivePayAmount) * 100) / 100
      )
    : 0;

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!custForm.full_name.trim()) return;
    setSaving(true);
    try {
      await onSaveCustomer({
        full_name: custForm.full_name.trim(),
        phone: custForm.phone.trim(),
        email: custForm.email.trim(),
        address: custForm.address.trim(),
        credit_limit: Math.max(0, Number(custForm.credit_limit) || 0),
        current_debt: 0,
      });
      setCustForm({ full_name: '', phone: '', email: '', address: '', credit_limit: '' });
      setCustomerModalOpen(false);
      onNotify('success', t.customers.customerSaved);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setSaving(false);
    }
  };

  const openPaymentModal = (customer: Customer, linkedSaleId = '') => {
    setPaymentCustomer(customer);
    setPayForm({
      amountStr: '',
      sale_id: linkedSaleId,
      payment_method: 'mobile_money',
      notes: '',
    });
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentCustomer || effectivePayAmount <= 0) return;
    const clearsDebt = remainingAfterPayment <= 0.005;
    setSaving(true);
    try {
      await onRecordDebtPayment({
        customer_id: paymentCustomer.id,
        sale_id: payForm.sale_id || null,
        amount: Math.round(effectivePayAmount * 100) / 100,
        payment_method: payForm.payment_method,
        notes: payForm.notes.trim(),
        staff_id: currentStaff.id,
        staff_name: currentStaff.full_name,
      });
      setPaymentCustomer(null);
      onNotify(
        'success',
        clearsDebt ? t.customers.debtClearedNotice : t.customers.paymentRecorded
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            {t.customers.title}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {t.customers.subtitle}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCustomerModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors self-start whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>{t.customers.addCustomer}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t.customers.totalReceivables}
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-2">
            {formatMoney(stats.totalReceivables, currency)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t.customers.accountsWithDebt}
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
            {stats.withDebt}
          </div>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.customers.searchPlaceholder}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-4 py-2 text-sm text-slate-900 dark:text-slate-100"
          />
        </div>
        <select
          value={debtFilter}
          onChange={(e) => setDebtFilter(e.target.value as 'all' | 'debt')}
          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
        >
          <option value="all">{t.customers.filterAll}</option>
          <option value="debt">{t.customers.filterWithDebt}</option>
        </select>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">{t.customers.fullName}</th>
                <th className="py-3 px-4">{t.customers.phone}</th>
                <th className="py-3 px-4 text-right">{t.customers.creditLimit}</th>
                <th className="py-3 px-4 text-right">{t.customers.currentDebt}</th>
                <th className="py-3 px-4 text-right">{t.inventory.actions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {filtered.map((cust) => {
                const creditSalesCount = getCustomerCreditSales(cust.id).length;
                const paymentsCount = getCustomerPayments(cust.id).length;
                return (
                  <tr key={cust.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{cust.full_name}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {cust.address || cust.email}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">
                      {cust.phone || '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {cust.credit_limit > 0
                        ? formatMoney(cust.credit_limit, currency)
                        : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      {cust.current_debt > 0 ? (
                        <span className="text-amber-700 dark:text-amber-400">
                          {formatMoney(cust.current_debt, currency)}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {t.customers.clearBalance}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {(creditSalesCount > 0 || paymentsCount > 0 || cust.current_debt > 0) && (
                          <button
                            type="button"
                            onClick={() => setHistoryCustomerId(cust.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                          >
                            <History className="h-3.5 w-3.5" />
                            <span>{t.customers.viewHistory}</span>
                          </button>
                        )}
                        {cust.current_debt > 0 && (
                          <button
                            type="button"
                            onClick={() => openPaymentModal(cust)}
                            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 transition-colors whitespace-nowrap"
                          >
                            <Banknote className="h-3.5 w-3.5" />
                            <span>{t.customers.recordPayment}</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-sm text-slate-500">
                    {t.customers.noCustomers}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Debt Repayments History */}
      {debtPayments.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.customers.recentPayments}
            </h2>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
            {debtPayments.slice(0, 15).map((dp) => {
              const cust = customers.find((c) => c.id === dp.customer_id);
              const linkedSale = dp.sale_id ? sales.find((s) => s.id === dp.sale_id) : undefined;
              return (
                <div key={dp.id} className="flex items-center justify-between px-5 py-3 gap-3">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {cust?.full_name ?? 'Customer'}
                      {linkedSale && (
                        <span className="ml-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          ({t.customers.receiptRef}: {linkedSale.receipt_number})
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {t.paymentMethods[dp.payment_method]}
                      {dp.staff_name ? ` · ${t.customers.receivedBy}: ${dp.staff_name}` : ''}
                      {dp.notes ? ` · ${dp.notes}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                      +{formatMoney(dp.amount, currency)}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono">
                      {dp.created_at.slice(0, 10)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Add Customer Modal */}
      {customerModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCustomerModalOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.customers.addCustomer}
              </h3>
              <button
                type="button"
                onClick={() => setCustomerModalOpen(false)}
                aria-label={t.common.close}
              >
                <X className="h-4 w-4 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200" />
              </button>
            </div>
            <form onSubmit={handleSaveCustomer} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t.customers.fullName}
                </label>
                <input
                  required
                  type="text"
                  maxLength={120}
                  value={custForm.full_name}
                  onChange={(e) => setCustForm({ ...custForm, full_name: e.target.value })}
                  className={INPUT_CLASS}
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
                  value={custForm.phone}
                  onChange={(e) => setCustForm({ ...custForm, phone: e.target.value })}
                  className={`${INPUT_CLASS} font-mono`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t.customers.email}
                </label>
                <input
                  type="email"
                  maxLength={160}
                  value={custForm.email}
                  onChange={(e) => setCustForm({ ...custForm, email: e.target.value })}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t.customers.address}
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={custForm.address}
                  onChange={(e) => setCustForm({ ...custForm, address: e.target.value })}
                  className={INPUT_CLASS}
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
                  value={custForm.credit_limit}
                  onChange={(e) => setCustForm({ ...custForm, credit_limit: e.target.value })}
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCustomerModalOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {t.customers.saveCustomer}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Debt & Installment History Modal */}
      {historyCustomer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setHistoryCustomerId(null);
          }}
        >
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {t.customers.debtHistoryTitle} · {historyCustomer.full_name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                  {historyCustomer.phone || '—'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryCustomerId(null)}
                aria-label={t.common.close}
              >
                <X className="h-4 w-4 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200" />
              </button>
            </div>

            <div className="overflow-y-auto p-5 space-y-5">
              {/* Current Balance Summary */}
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-4 py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {t.customers.currentDebt}
                  </div>
                  <div
                    className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${
                      historyCustomer.current_debt > 0
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {historyCustomer.current_debt > 0
                      ? formatMoney(historyCustomer.current_debt, currency)
                      : t.customers.clearBalance}
                  </div>
                </div>
                {historyCustomer.current_debt > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = historyCustomer;
                      setHistoryCustomerId(null);
                      openPaymentModal(target);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
                  >
                    <Banknote className="h-3.5 w-3.5" />
                    <span>{t.customers.recordPayment}</span>
                  </button>
                )}
              </div>

              {/* Partial & Credit Purchases */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  {t.customers.creditSalesTitle}
                </h4>
                {historySales.length === 0 ? (
                  <p className="text-xs text-slate-500 py-3">{t.customers.noCreditSales}</p>
                ) : (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                          <th className="py-2 px-3">{t.salesHistory.receipt}</th>
                          <th className="py-2 px-3">{t.expenses.date}</th>
                          <th className="py-2 px-3 text-right">{t.salesHistory.total}</th>
                          <th className="py-2 px-3 text-right">{t.customers.initialPaid}</th>
                          <th className="py-2 px-3 text-right">{t.customers.initialDebt}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {historySales.map((s) => (
                          <tr key={s.id}>
                            <td className="py-2 px-3 font-mono font-medium text-slate-900 dark:text-slate-100">
                              {s.receipt_number}
                            </td>
                            <td className="py-2 px-3 font-mono text-slate-500">
                              {s.created_at.slice(0, 10)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {formatMoney(s.total_amount, currency)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                              {formatMoney(s.amount_paid, currency)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-amber-700 dark:text-amber-400">
                              {formatMoney(s.balance_due, currency)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Installment Payments */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  {t.customers.recentPayments}
                </h4>
                {historyPayments.length === 0 ? (
                  <p className="text-xs text-slate-500 py-3">{t.customers.noPaymentsYet}</p>
                ) : (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                    {historyPayments.map((dp) => {
                      const linked = dp.sale_id
                        ? historySales.find((s) => s.id === dp.sale_id)
                        : undefined;
                      return (
                        <div key={dp.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {t.paymentMethods[dp.payment_method]}
                              {linked && (
                                <span className="ml-2 font-mono text-slate-500">
                                  · {linked.receipt_number}
                                </span>
                              )}
                            </div>
                            <div className="text-slate-500 dark:text-slate-400">
                              {dp.staff_name ? `${t.customers.receivedBy}: ${dp.staff_name}` : ''}
                              {dp.notes ? ` · ${dp.notes}` : ''}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                              +{formatMoney(dp.amount, currency)}
                            </div>
                            <div className="font-mono text-[11px] text-slate-400">
                              {dp.created_at.slice(0, 10)}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Installment Debt Payment Modal */}
      {paymentCustomer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPaymentCustomer(null);
          }}
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.customers.recordPayment} · {paymentCustomer.full_name}
              </h3>
              <button
                type="button"
                onClick={() => setPaymentCustomer(null)}
                aria-label={t.common.close}
              >
                <X className="h-4 w-4 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200" />
              </button>
            </div>
            <form onSubmit={handleRecordPayment} className="p-5 space-y-4">
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 flex justify-between text-sm">
                <span className="text-slate-500 dark:text-slate-400">{t.customers.currentDebt}</span>
                <span className="font-mono tabular-nums font-bold text-amber-600 dark:text-amber-400">
                  {formatMoney(paymentCustomer.current_debt, currency)}
                </span>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    {t.customers.paymentAmount} ({currency})
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setPayForm({
                        ...payForm,
                        amountStr: String(paymentCustomer.current_debt),
                      })
                    }
                    className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                  >
                    {t.customers.payFull}
                  </button>
                </div>
                <input
                  required
                  autoFocus
                  type="number"
                  min={1}
                  max={paymentCustomer.current_debt}
                  step="any"
                  placeholder={String(paymentCustomer.current_debt)}
                  value={payForm.amountStr}
                  onChange={(e) => setPayForm({ ...payForm, amountStr: e.target.value })}
                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  {t.customers.installmentHint}
                </p>
              </div>

              {parsedPayAmount > 0 && (
                <div
                  className={`rounded-lg border px-3.5 py-2 flex items-center justify-between text-xs font-medium ${
                    remainingAfterPayment <= 0.005
                      ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                      : 'border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200'
                  }`}
                >
                  <span>{t.customers.remainingAfterPayment}</span>
                  <span className="font-mono tabular-nums font-bold">
                    {remainingAfterPayment <= 0.005
                      ? t.customers.debtWillBeCleared
                      : formatMoney(remainingAfterPayment, currency)}
                  </span>
                </div>
              )}

              {paymentCustomerSales.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {t.customers.linkReceiptOptional}
                  </label>
                  <select
                    value={payForm.sale_id}
                    onChange={(e) => setPayForm({ ...payForm, sale_id: e.target.value })}
                    className={INPUT_CLASS}
                  >
                    <option value="">{t.customers.generalDebtBalance}</option>
                    {paymentCustomerSales.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.receipt_number} ({s.created_at.slice(0, 10)}) — {formatMoney(s.balance_due, currency)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t.customers.paymentMethod}
                </label>
                <select
                  value={payForm.payment_method}
                  onChange={(e) =>
                    setPayForm({
                      ...payForm,
                      payment_method: e.target.value as DebtPayment['payment_method'],
                    })
                  }
                  className={INPUT_CLASS}
                >
                  <option value="cash">{t.paymentMethods.cash}</option>
                  <option value="mobile_money">{t.paymentMethods.mobile_money}</option>
                  <option value="card">{t.paymentMethods.card}</option>
                  <option value="bank_transfer">{t.paymentMethods.bank_transfer}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t.customers.paymentNotes}
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={payForm.notes}
                  onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })}
                  className={INPUT_CLASS}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPaymentCustomer(null)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={saving || effectivePayAmount <= 0}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {t.customers.submitPayment}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
