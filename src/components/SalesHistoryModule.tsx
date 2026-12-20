import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  FileText,
  RotateCcw,
  Search,
  WalletCards,
  X,
} from 'lucide-react';
import { formatMoney, getDictionary } from '../i18n/translations';
import {
  Customer,
  Language,
  PaymentMethod,
  RefundReason,
  Sale,
  SaleItem,
  SaleReturn,
  StaffUser,
  StoreSettings,
} from '../types/database';
import { downloadSafeCsv } from '../utils/security';
import { ReceiptModal } from './ReceiptModal';
import { StaffVerifiedBadge } from './StaffVerifiedBadge';

interface SalesHistoryModuleProps {
  lang: Language;
  settings: StoreSettings;
  sales: Sale[];
  saleItems: SaleItem[];
  saleReturns: SaleReturn[];
  customers: Customer[];
  staffUsers: StaffUser[];
  canExport: boolean;
  canRefund: boolean;
  onProcessRefund: (
    saleId: string,
    payload: {
      reason: RefundReason;
      notes: string;
      restockItems: boolean;
      items: Array<{ sale_item_id: string; quantity: number }>;
    }
  ) => Promise<void>;
}

export function SalesHistoryModule({
  lang,
  settings,
  sales,
  saleItems,
  saleReturns,
  customers,
  staffUsers,
  canExport,
  canRefund,
  onProcessRefund,
}: SalesHistoryModuleProps) {
  const t = getDictionary(lang);
  const currency = settings.currency_code;

  const [query, setQuery] = useState('');
  const [methodFilter, setMethodFilter] = useState<'all' | PaymentMethod>('all');
  const [activeSale, setActiveSale] = useState<Sale | null>(null);

  const [refundSale, setRefundSale] = useState<Sale | null>(null);
  const [refundReason, setRefundReason] = useState<RefundReason>('damaged');
  const [refundNotes, setRefundNotes] = useState('');
  const [restockItems, setRestockItems] = useState(true);
  const [returnQuantities, setReturnQuantities] = useState<Record<string, number>>({});
  const [submittingRefund, setSubmittingRefund] = useState(false);

  const filteredSales = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sales.filter((sale) => {
      if (methodFilter !== 'all' && sale.payment_method !== methodFilter) return false;
      if (!q) return true;
      const customer = customers.find((c) => c.id === sale.customer_id);
      return (
        sale.receipt_number.toLowerCase().includes(q) ||
        (customer?.full_name.toLowerCase().includes(q) ?? false) ||
        (sale.staff_name?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [sales, customers, query, methodFilter]);

  const handleExportCsv = () => {
    const headers = [
      'Receipt Number',
      'Date',
      'Customer',
      'Processed By',
      'Payment Method',
      'Status',
      'Subtotal',
      'Discount',
      'Tax',
      'Total',
      'Paid',
      'Refunded',
      'Balance Due',
    ];
    const rows = filteredSales.map((s) => {
      const cust = customers.find((c) => c.id === s.customer_id)?.full_name ?? t.pos.walkInCustomer;
      const staffName =
        s.staff_name ?? staffUsers.find((st) => st.id === s.staff_id)?.full_name ?? 'Staff';
      return [
        s.receipt_number,
        s.created_at,
        cust,
        staffName,
        s.payment_method,
        s.payment_status,
        s.subtotal,
        s.discount_amount,
        s.tax_amount,
        s.total_amount,
        s.amount_paid,
        s.refunded_amount ?? 0,
        s.balance_due,
      ];
    });
    downloadSafeCsv(`sales-ledger-${new Date().toISOString().slice(0, 10)}`, headers, rows);
  };

  const openRefundModal = (sale: Sale) => {
    const lines = saleItems.filter((si) => si.sale_id === sale.id);
    const initialQty: Record<string, number> = {};
    for (const line of lines) {
      initialQty[line.id] = 0;
    }
    setReturnQuantities(initialQty);
    setRefundReason('damaged');
    setRefundNotes('');
    setRestockItems(true);
    setRefundSale(sale);
  };

  const handleSubmitRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundSale) return;
    const items = Object.entries(returnQuantities)
      .filter(([, qty]) => qty > 0)
      .map(([sale_item_id, quantity]) => ({ sale_item_id, quantity }));
    if (items.length === 0) return;

    setSubmittingRefund(true);
    try {
      await onProcessRefund(refundSale.id, {
        reason: refundReason,
        notes: refundNotes.trim(),
        restockItems,
        items,
      });
      setRefundSale(null);
    } finally {
      setSubmittingRefund(false);
    }
  };

  const renderStatus = (status: Sale['payment_status']) => {
    if (status === 'paid') {
      return (
        <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900">
          <CheckCircle2 className="h-3 w-3" />
          {t.salesHistory.statusPaid}
        </span>
      );
    }
    if (status === 'partial') {
      return (
        <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900">
          <Clock className="h-3 w-3" />
          {t.salesHistory.statusPartial}
        </span>
      );
    }
    if (status === 'partial_refund') {
      return (
        <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium bg-purple-50 text-purple-700 border border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-900">
          <RotateCcw className="h-3 w-3" />
          {t.salesHistory.statusPartialRefund}
        </span>
      );
    }
    if (status === 'refunded') {
      return (
        <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium bg-slate-100 text-slate-700 border border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700">
          <RotateCcw className="h-3 w-3" />
          {t.salesHistory.statusRefunded}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium bg-red-50 text-red-700 border border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-900">
        <WalletCards className="h-3 w-3" />
        {t.salesHistory.statusCredit}
      </span>
    );
  };

  const refundSaleItems = refundSale
    ? saleItems.filter((si) => si.sale_id === refundSale.id)
    : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            {t.salesHistory.title}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {t.salesHistory.subtitle}
          </p>
        </div>

        {canExport && (
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors self-start whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{t.salesHistory.exportCsv}</span>
          </button>
        )}
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.salesHistory.searchPlaceholder}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-4 py-2 text-sm text-slate-900 dark:text-slate-100"
          />
        </div>
        <select
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value as 'all' | PaymentMethod)}
          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
        >
          <option value="all">{t.salesHistory.allMethods}</option>
          {(Object.keys(t.paymentMethods) as PaymentMethod[]).map((method) => (
            <option key={method} value={method}>
              {t.paymentMethods[method]}
            </option>
          ))}
        </select>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">{t.salesHistory.receipt}</th>
                <th className="py-3 px-4">{t.salesHistory.dateTime}</th>
                <th className="py-3 px-4">{t.salesHistory.customer}</th>
                <th className="py-3 px-4">{t.salesHistory.cashier}</th>
                <th className="py-3 px-4">{t.salesHistory.method}</th>
                <th className="py-3 px-4">{t.salesHistory.status}</th>
                <th className="py-3 px-4 text-right">{t.salesHistory.total}</th>
                <th className="py-3 px-4 text-right">{t.salesHistory.paid}</th>
                <th className="py-3 px-4 text-right">{t.salesHistory.balance}</th>
                <th className="py-3 px-4 text-right">{t.salesHistory.actions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {filteredSales.map((sale) => {
                const cust = customers.find((c) => c.id === sale.customer_id);
                const staffMember =
                  sale.staff_name ??
                  staffUsers.find((st) => st.id === sale.staff_id)?.full_name ??
                  '—';
                const formattedDate = new Intl.DateTimeFormat(lang === 'sw' ? 'sw-TZ' : 'en-GB', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }).format(new Date(sale.created_at));

                return (
                  <tr key={sale.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {sale.receipt_number}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formattedDate}
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-200">
                      {cust?.full_name ?? t.pos.walkInCustomer}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        <span>{staffMember}</span>
                        {staffMember !== '—' && (
                          <StaffVerifiedBadge
                            role={staffUsers.find((st) => st.id === sale.staff_id)?.role ?? 'cashier'}
                            size="xs"
                          />
                        )}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {t.paymentMethods[sale.payment_method]}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">{renderStatus(sale.payment_status)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      <div>{formatMoney(sale.total_amount, currency)}</div>
                      {(sale.refunded_amount ?? 0) > 0 && (
                        <div className="text-[10px] font-normal text-red-600 dark:text-red-400">
                          -{formatMoney(sale.refunded_amount ?? 0, currency)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {formatMoney(sale.amount_paid, currency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                      {sale.balance_due > 0 ? formatMoney(sale.balance_due, currency) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {canRefund && sale.payment_status !== 'refunded' && (
                          <button
                            type="button"
                            onClick={() => openRefundModal(sale)}
                            className="inline-flex items-center gap-1 rounded-md border border-red-200 dark:border-red-900/70 px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>{t.salesHistory.processRefund}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setActiveSale(sale)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          <span>{t.salesHistory.viewReceipt}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredSales.length === 0 && (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-sm text-slate-500">
                    {t.salesHistory.empty}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Returns Ledger */}
      {saleReturns.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.salesHistory.returnsLedgerTitle}
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-slate-500">
                  <th className="py-2.5 px-4">{t.salesHistory.returnNumber}</th>
                  <th className="py-2.5 px-4">{t.salesHistory.receipt}</th>
                  <th className="py-2.5 px-4">{t.salesHistory.refundReason}</th>
                  <th className="py-2.5 px-4">{t.salesHistory.cashier}</th>
                  <th className="py-2.5 px-4 text-right">{t.salesHistory.totalRefunded}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {saleReturns.map((ret) => (
                  <tr key={ret.id}>
                    <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {ret.return_number}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-400">
                      {ret.receipt_number}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300">
                      {t.salesHistory.reasons[ret.reason]}
                      {ret.notes ? ` · ${ret.notes}` : ''}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <span>{ret.staff_name}</span>
                        <StaffVerifiedBadge
                          role={staffUsers.find((st) => st.id === ret.staff_id)?.role ?? 'cashier'}
                          size="xs"
                        />
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono font-semibold text-red-600 dark:text-red-400">
                      -{formatMoney(ret.total_refund, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeSale && (
        <ReceiptModal
          sale={activeSale}
          items={saleItems.filter((item) => item.sale_id === activeSale.id)}
          settings={settings}
          customer={customers.find((c) => c.id === activeSale.customer_id)}
          staff={staffUsers.find((s) => s.id === activeSale.staff_id)}
          lang={lang}
          onClose={() => setActiveSale(null)}
        />
      )}

      {/* Refund / Return Modal */}
      {refundSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <form
            onSubmit={handleSubmitRefund}
            className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {t.salesHistory.refundModalTitle} · {refundSale.receipt_number}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">{t.salesHistory.refundModalSub}</p>
              </div>
              <button
                type="button"
                onClick={() => setRefundSale(null)}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-5 space-y-4">
              <div className="space-y-2">
                {refundSaleItems.map((line) => {
                  const maxReturn = Math.max(0, line.quantity - (line.returned_quantity ?? 0));
                  return (
                    <div
                      key={line.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {lang === 'sw' ? line.product_name_sw : line.product_name_en}
                        </div>
                        <div className="text-xs text-slate-500">
                          {formatMoney(line.unit_price, currency)} · {t.salesHistory.refundableMax}: {maxReturn}
                        </div>
                      </div>
                      <input
                        type="number"
                        min={0}
                        max={maxReturn}
                        disabled={maxReturn <= 0}
                        value={returnQuantities[line.id] ?? 0}
                        onChange={(e) =>
                          setReturnQuantities((prev) => ({
                            ...prev,
                            [line.id]: Math.max(0, Math.min(maxReturn, Number(e.target.value) || 0)),
                          }))
                        }
                        className="w-20 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-right font-mono text-sm"
                      />
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {t.salesHistory.refundReason}
                  </label>
                  <select
                    value={refundReason}
                    onChange={(e) => setRefundReason(e.target.value as RefundReason)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    {(Object.keys(t.salesHistory.reasons) as RefundReason[]).map((reason) => (
                      <option key={reason} value={reason}>
                        {t.salesHistory.reasons[reason]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {t.salesHistory.refundNotes}
                  </label>
                  <input
                    type="text"
                    value={refundNotes}
                    onChange={(e) => setRefundNotes(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={restockItems}
                  onChange={(e) => setRestockItems(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                />
                <span>{t.salesHistory.restockItems}</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 dark:border-slate-800 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setRefundSale(null)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={
                  submittingRefund ||
                  Object.values(returnQuantities).every((q) => !q || q <= 0)
                }
                className="rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
              >
                {t.salesHistory.confirmRefund}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
