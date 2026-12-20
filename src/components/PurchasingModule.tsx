import { useState } from 'react';
import { CheckCircle2, Clock, PackageCheck, Plus, X, XCircle } from 'lucide-react';
import { formatMoney, getDictionary } from '../i18n/translations';
import { Language, Product, PurchaseOrder, StoreSettings, Supplier } from '../types/database';

interface PurchasingModuleProps {
  lang: Language;
  settings: StoreSettings;
  purchaseOrders: PurchaseOrder[];
  suppliers: Supplier[];
  products: Product[];
  onCreatePo: (input: {
    supplier_id: string;
    product_id: string;
    quantity: number;
    unit_cost: number;
    expected_date: string;
    notes: string;
  }) => Promise<void>;
  onReceivePo: (po: PurchaseOrder) => Promise<void>;
  onCancelPo: (poId: string) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function PurchasingModule({
  lang,
  settings,
  purchaseOrders,
  suppliers,
  products,
  onCreatePo,
  onReceivePo,
  onCancelPo,
  onNotify,
}: PurchasingModuleProps) {
  const t = getDictionary(lang);
  const currency = settings.currency_code;

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    supplier_id: suppliers[0]?.id ?? '',
    product_id: products[0]?.id ?? '',
    quantity: 10,
    unit_cost: products[0]?.buying_price ?? 0,
    expected_date: new Date().toISOString().slice(0, 10),
    notes: '',
  });

  const handleOpenCreate = () => {
    const defaultProd = products[0];
    setForm({
      supplier_id: defaultProd?.supplier_id ?? suppliers[0]?.id ?? '',
      product_id: defaultProd?.id ?? '',
      quantity: 10,
      unit_cost: defaultProd?.buying_price ?? 0,
      expected_date: new Date().toISOString().slice(0, 10),
      notes: '',
    });
    setModalOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.product_id || !form.supplier_id || form.quantity <= 0) return;
    setSaving(true);
    try {
      await onCreatePo(form);
      setModalOpen(false);
      onNotify('success', t.purchasing.poCreated);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setSaving(false);
    }
  };

  const handleReceive = async (po: PurchaseOrder) => {
    try {
      await onReceivePo(po);
      onNotify('success', t.purchasing.poReceived);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    }
  };

  const handleCancel = async (poId: string) => {
    try {
      await onCancelPo(poId);
      onNotify('info', t.purchasing.poCancelled);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    }
  };

  const renderStatus = (status: PurchaseOrder['status']) => {
    if (status === 'received') {
      return (
        <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900">
          <CheckCircle2 className="h-3 w-3" />
          {t.purchasing.statuses.received}
        </span>
      );
    }
    if (status === 'cancelled') {
      return (
        <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700">
          <XCircle className="h-3 w-3" />
          {t.purchasing.statuses.cancelled}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900">
        <Clock className="h-3 w-3" />
        {t.purchasing.statuses.ordered}
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            {t.purchasing.title}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {t.purchasing.subtitle}
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors self-start whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>{t.purchasing.createPo}</span>
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">{t.purchasing.poNumber}</th>
                <th className="py-3 px-4">{t.purchasing.product}</th>
                <th className="py-3 px-4">{t.purchasing.supplier}</th>
                <th className="py-3 px-4 text-right">{t.purchasing.quantity}</th>
                <th className="py-3 px-4 text-right">{t.purchasing.totalCost}</th>
                <th className="py-3 px-4">{t.purchasing.expectedDate}</th>
                <th className="py-3 px-4">{t.purchasing.status}</th>
                <th className="py-3 px-4 text-right">{t.purchasing.actions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {purchaseOrders.map((po) => {
                const prod = products.find((p) => p.id === po.product_id);
                const sup = suppliers.find((s) => s.id === po.supplier_id);
                return (
                  <tr key={po.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {po.po_number}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                      {prod ? (lang === 'sw' ? prod.name_sw : prod.name_en) : '—'}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                      {sup?.name ?? '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{po.quantity}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      {formatMoney(po.total_cost, currency)}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500">{po.expected_date}</td>
                    <td className="py-3 px-4">{renderStatus(po.status)}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {po.status === 'ordered' && (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleReceive(po)}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                          >
                            <PackageCheck className="h-3.5 w-3.5" />
                            <span>{t.purchasing.markReceived}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCancel(po.id)}
                            className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            {t.purchasing.cancelPo}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {purchaseOrders.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-sm text-slate-500">
                    {t.purchasing.noOrders}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold">{t.purchasing.createPo}</h3>
              <button type="button" onClick={() => setModalOpen(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1">{t.purchasing.product}</label>
                <select
                  required
                  value={form.product_id}
                  onChange={(e) => {
                    const p = products.find((item) => item.id === e.target.value);
                    setForm({
                      ...form,
                      product_id: e.target.value,
                      supplier_id: p?.supplier_id ?? form.supplier_id,
                      unit_cost: p?.buying_price ?? form.unit_cost,
                    });
                  }}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="">— {t.purchasing.product} —</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {lang === 'sw' ? p.name_sw : p.name_en} ({p.sku})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t.purchasing.supplier}</label>
                <select
                  required
                  value={form.supplier_id}
                  onChange={(e) => setForm({ ...form, supplier_id: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="">— {t.purchasing.supplier} —</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">{t.purchasing.quantity}</label>
                  <input
                    required
                    type="number"
                    min={1}
                    value={form.quantity}
                    onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {t.purchasing.unitCost} ({currency})
                  </label>
                  <input
                    required
                    type="number"
                    min={0}
                    step="any"
                    value={form.unit_cost}
                    onChange={(e) => setForm({ ...form, unit_cost: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t.purchasing.expectedDate}</label>
                <input
                  required
                  type="date"
                  value={form.expected_date}
                  onChange={(e) => setForm({ ...form, expected_date: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white"
                >
                  {t.purchasing.savePo}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
