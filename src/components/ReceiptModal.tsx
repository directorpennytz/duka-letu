import { Download, Printer, X } from 'lucide-react';
import { SELCOM_ACCOUNT_NAME, SELCOM_LIPA_NUMBER, SELCOM_PAYMENT_LABEL } from '../constants/payment';
import { formatMoney, getDictionary } from '../i18n/translations';
import { Customer, Language, Sale, SaleItem, StaffUser, StoreSettings } from '../types/database';
import { sanitizeFilename } from '../utils/security';

interface ReceiptModalProps {
  sale: Sale;
  items: SaleItem[];
  settings: StoreSettings;
  customer?: Customer;
  staff?: StaffUser;
  lang: Language;
  onClose: () => void;
  actionLabel?: string;
}

export function ReceiptModal({
  sale,
  items,
  settings,
  customer,
  staff,
  lang,
  onClose,
  actionLabel,
}: ReceiptModalProps) {
  const t = getDictionary(lang);
  const currency = settings.currency_code;

  const formattedDate = new Intl.DateTimeFormat(lang === 'sw' ? 'sw-TZ' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(sale.created_at));

  const handleDownloadTxt = () => {
    const line = '----------------------------------------';
    const rows = [
      settings.store_name.toUpperCase(),
      settings.address,
      `${settings.phone} | ${t.pos.tinLabel}: ${settings.tin_number}`,
      line,
      t.pos.receiptTitle.toUpperCase(),
      `${t.pos.receiptNo}: ${sale.receipt_number}`,
      `${t.pos.date}: ${formattedDate}`,
      `${t.pos.cashier}: ${staff?.full_name ?? 'Staff'}`,
      `${t.pos.customer}: ${customer?.full_name ?? t.pos.walkInCustomer}`,
      line,
      ...items.map((item) => {
        const name = lang === 'sw' ? item.product_name_sw : item.product_name_en;
        return `${name}\n  ${item.quantity} x ${formatMoney(item.unit_price, currency)} = ${formatMoney(item.line_total, currency)}`;
      }),
      line,
      `${t.pos.subtotal}: ${formatMoney(sale.subtotal, currency)}`,
      ...(sale.discount_amount > 0 ? [`${t.pos.discount}: -${formatMoney(sale.discount_amount, currency)}`] : []),
      `${t.pos.tax} (${settings.tax_rate}%): ${formatMoney(sale.tax_amount, currency)}`,
      `${t.pos.total}: ${formatMoney(sale.total_amount, currency)}`,
      `${t.pos.paymentMethod}: ${t.paymentMethods[sale.payment_method]}`,
      `Selcom Lipa Namba: ${SELCOM_LIPA_NUMBER} (${SELCOM_ACCOUNT_NAME})`,
      `${t.pos.paidLabel}: ${formatMoney(sale.amount_paid, currency)}`,
      ...(sale.balance_due > 0 ? [`${t.pos.balanceLabel}: ${formatMoney(sale.balance_due, currency)}`] : []),
      line,
      lang === 'sw' ? settings.receipt_footer_sw : settings.receipt_footer_en,
    ];

    const blob = new Blob([rows.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sanitizeFilename(sale.receipt_number)}.txt`;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t.pos.receiptTitle}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label={t.common.close}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 bg-slate-50 dark:bg-slate-950/60">
          <div
            id="printable-receipt"
            className="mx-auto max-w-[340px] rounded-lg border border-slate-200 bg-white p-5 text-slate-900 font-mono text-xs shadow-xs"
          >
            <div className="text-center border-b border-dashed border-slate-300 pb-3">
              <div className="text-sm font-bold tracking-tight font-display text-slate-900">
                {settings.store_name}
              </div>
              <div className="text-[11px] text-slate-600 mt-0.5">{settings.address}</div>
              <div className="text-[11px] text-slate-600">{settings.phone}</div>
              {settings.tin_number && (
                <div className="text-[11px] text-slate-600">
                  {t.pos.tinLabel}: {settings.tin_number}
                </div>
              )}
              {settings.receipt_header && (
                <div className="mt-1.5 text-[11px] font-medium text-slate-700">
                  {settings.receipt_header}
                </div>
              )}
            </div>

            <div className="py-2.5 border-b border-dashed border-slate-300 space-y-1 text-[11px]">
              <div className="flex justify-between">
                <span className="text-slate-500">{t.pos.receiptNo}:</span>
                <span className="font-semibold">{sale.receipt_number}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{t.pos.date}:</span>
                <span>{formattedDate}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{t.pos.cashier}:</span>
                <span>{staff?.full_name ?? 'Staff'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{t.pos.customer}:</span>
                <span>{customer?.full_name ?? t.pos.walkInCustomer}</span>
              </div>
            </div>

            <div className="py-2.5 border-b border-dashed border-slate-300">
              <div className="grid grid-cols-12 text-[10px] font-semibold text-slate-500 pb-1.5">
                <span className="col-span-6">{t.pos.item}</span>
                <span className="col-span-2 text-right">{t.pos.qty}</span>
                <span className="col-span-4 text-right">{t.pos.amount}</span>
              </div>
              <div className="space-y-2">
                {items.map((item) => (
                  <div key={item.id} className="grid grid-cols-12 items-start gap-1">
                    <div className="col-span-6 leading-tight">
                      <div className="font-medium text-slate-900">
                        {lang === 'sw' ? item.product_name_sw : item.product_name_en}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        @ {formatMoney(item.unit_price, currency)}
                      </div>
                    </div>
                    <div className="col-span-2 text-right tabular-nums">{item.quantity}</div>
                    <div className="col-span-4 text-right font-medium tabular-nums">
                      {formatMoney(item.line_total, currency)}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="py-2.5 border-b border-dashed border-slate-300 space-y-1">
              <div className="flex justify-between text-slate-600">
                <span>{t.pos.subtotal}</span>
                <span className="tabular-nums">{formatMoney(sale.subtotal, currency)}</span>
              </div>
              {sale.discount_amount > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>{t.pos.discount}</span>
                  <span className="tabular-nums">-{formatMoney(sale.discount_amount, currency)}</span>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <span>
                  {settings.tax_inclusive ? t.pos.taxInclusive : t.pos.tax} ({settings.tax_enabled ? `${settings.tax_rate}%` : '0%'})
                </span>
                <span className="tabular-nums">{formatMoney(sale.tax_amount, currency)}</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-slate-900 pt-1 border-t border-slate-200">
                <span>{t.pos.total}</span>
                <span className="tabular-nums">{formatMoney(sale.total_amount, currency)}</span>
              </div>
            </div>

            <div className="py-2.5 space-y-1 text-[11px]">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">{t.pos.paymentMethod}</span>
                <span className="font-medium text-right">{SELCOM_PAYMENT_LABEL}</span>
              </div>
              <div className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[10px] text-slate-700 text-center">
                <strong>Selcom Lipa Namba:</strong> {SELCOM_LIPA_NUMBER} · {SELCOM_ACCOUNT_NAME}
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{t.pos.paidLabel}</span>
                <span className="tabular-nums font-medium">{formatMoney(sale.amount_paid, currency)}</span>
              </div>
              {(sale.refunded_amount ?? 0) > 0 && (
                <div className="flex justify-between text-red-700 font-semibold">
                  <span>{t.pos.refundedLabel}</span>
                  <span className="tabular-nums">-{formatMoney(sale.refunded_amount ?? 0, currency)}</span>
                </div>
              )}
              {sale.balance_due > 0 && (
                <div className="flex justify-between text-red-700 font-semibold">
                  <span>{t.pos.balanceLabel}</span>
                  <span className="tabular-nums">{formatMoney(sale.balance_due, currency)}</span>
                </div>
              )}
            </div>

            <div className="pt-2.5 border-t border-dashed border-slate-300 text-center text-[10px] text-slate-500 leading-relaxed">
              {lang === 'sw' ? settings.receipt_footer_sw : settings.receipt_footer_en}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 px-5 py-3.5 bg-white dark:bg-slate-900">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>{t.pos.printReceipt}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadTxt}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t.pos.downloadReceipt}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors whitespace-nowrap"
          >
            {actionLabel ?? t.common.close}
          </button>
        </div>
      </div>
    </div>
  );
}
