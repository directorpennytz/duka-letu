import { useEffect, useMemo, useState } from 'react';
import { Download, Lock, Plus, Search, Trash2, X } from 'lucide-react';
import { formatMoney, getDictionary } from '../i18n/translations';
import {
  Expense,
  ExpenseCategory,
  Language,
  StaffUser,
  StoreSettings,
} from '../types/database';
import { downloadSafeCsv } from '../utils/security';
import { StaffVerifiedBadge } from './StaffVerifiedBadge';

interface ExpensesModuleProps {
  lang: Language;
  settings: StoreSettings;
  expenses: Expense[];
  currentStaff: StaffUser;
  staffUsers?: StaffUser[];
  canCreate: boolean;
  canViewAll: boolean;
  canDelete: boolean;
  canExport?: boolean;
  onSaveExpense: (input: Omit<Expense, 'id' | 'created_at'>) => Promise<void>;
  onDeleteExpense: (expenseId: string) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const CUSTOM_NAMES_STORAGE_KEY = 'sokoledger_custom_expense_names_v1';
const CUSTOM_OPTION_VALUE = '__custom__';
const BUILTIN_CATEGORIES: ExpenseCategory[] = [
  'rent',
  'utilities',
  'salaries',
  'restocking',
  'transport',
  'miscellaneous',
];

function loadSavedCustomNames(): string[] {
  try {
    const raw = localStorage.getItem(CUSTOM_NAMES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string')
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

export function ExpensesModule({
  lang,
  settings,
  expenses,
  currentStaff,
  staffUsers = [],
  canCreate,
  canViewAll,
  canDelete,
  canExport = false,
  onSaveExpense,
  onDeleteExpense,
  onNotify,
}: ExpensesModuleProps) {
  const t = getDictionary(lang);
  const currency = settings.currency_code;

  const [query, setQuery] = useState('');
  const [nameFilter, setNameFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedCustomNames, setSavedCustomNames] = useState<string[]>(() =>
    loadSavedCustomNames()
  );

  // Build deduplicated list of selectable expense names:
  // 1) Built-in localized names  2) Every distinct expense_name stored in expenses  3) Local cache
  const expenseNameOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: Array<{ value: string; label: string; category: ExpenseCategory }> = [];

    for (const cat of BUILTIN_CATEGORIES) {
      const label = t.expenses.categories[cat];
      const norm = label.trim().toLowerCase();
      if (!seen.has(norm)) {
        seen.add(norm);
        options.push({ value: `builtin:${cat}`, label, category: cat });
      }
    }

    const addCustomOption = (rawName: string | undefined) => {
      const name = (rawName ?? '').trim();
      if (!name) return;
      const norm = name.toLowerCase();
      if (seen.has(norm)) return;
      seen.add(norm);
      options.push({ value: `custom:${name}`, label: name, category: 'miscellaneous' });
    };

    for (const exp of expenses) {
      addCustomOption(exp.expense_name);
    }
    for (const cached of savedCustomNames) {
      addCustomOption(cached);
    }

    return options;
  }, [t.expenses.categories, expenses, savedCustomNames]);

  // Also cache any custom names discovered from Firestore/server expenses
  useEffect(() => {
    const discovered = expenses
      .map((e) => (e.expense_name ?? '').trim())
      .filter(Boolean);
    if (discovered.length === 0) return;

    setSavedCustomNames((prev) => {
      const seen = new Set(prev.map((s) => s.toLowerCase()));
      let changed = false;
      const next = [...prev];
      for (const name of discovered) {
        const lower = name.toLowerCase();
        // Skip built-in EN/SW labels when caching custom entries
        const isBuiltin = BUILTIN_CATEGORIES.some(
          (cat) => t.expenses.categories[cat].trim().toLowerCase() === lower
        );
        if (!isBuiltin && !seen.has(lower)) {
          seen.add(lower);
          next.push(name);
          changed = true;
        }
      }
      if (changed) {
        try {
          localStorage.setItem(CUSTOM_NAMES_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore storage errors
        }
      }
      return changed ? next : prev;
    });
  }, [expenses, t.expenses.categories]);

  const [form, setForm] = useState({
    expense_date: new Date().toISOString().slice(0, 10),
    selectedOption: 'builtin:utilities',
    customExpenseName: '',
    description: '',
    amount: 0,
    payment_method: 'cash' as Expense['payment_method'],
    recipient_phone: '',
  });

  const isCustomSelected = form.selectedOption === CUSTOM_OPTION_VALUE;

  const scopedExpenses = useMemo(() => {
    if (canViewAll) return expenses;
    return expenses.filter((e) => e.staff_id === currentStaff.id);
  }, [expenses, canViewAll, currentStaff.id]);

  const totals = useMemo(() => {
    const all = scopedExpenses.reduce((s, e) => s + Number(e.amount || 0), 0);
    const monthPrefix = new Date().toISOString().slice(0, 7);
    const month = scopedExpenses
      .filter((e) => e.expense_date.startsWith(monthPrefix))
      .reduce((s, e) => s + Number(e.amount || 0), 0);
    return { all, month };
  }, [scopedExpenses]);

  const getExpenseDisplayName = (exp: Expense) =>
    (exp.expense_name ?? '').trim() || t.expenses.categories[exp.category];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scopedExpenses.filter((e) => {
      if (nameFilter !== 'all') {
        if (nameFilter.startsWith('builtin:')) {
          const cat = nameFilter.slice('builtin:'.length);
          if (e.category !== cat && (e.expense_name ?? '').trim() !== t.expenses.categories[cat as ExpenseCategory]) {
            return false;
          }
        } else if (nameFilter.startsWith('custom:')) {
          const targetName = nameFilter.slice('custom:'.length).toLowerCase();
          if ((e.expense_name ?? '').trim().toLowerCase() !== targetName) {
            return false;
          }
        }
      }
      if (!q) return true;
      return (
        getExpenseDisplayName(e).toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q) ||
        (e.recipient_phone?.toLowerCase().includes(q) ?? false) ||
        (e.staff_name?.toLowerCase().includes(q) ?? false) ||
        e.notes.toLowerCase().includes(q)
      );
    });
  }, [scopedExpenses, query, nameFilter, t.expenses.categories]);

  const persistCustomName = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setSavedCustomNames((prev) => {
      if (prev.some((s) => s.toLowerCase() === trimmed.toLowerCase())) return prev;
      const next = [...prev, trimmed];
      try {
        localStorage.setItem(CUSTOM_NAMES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.description.trim() || form.amount <= 0) return;

    let resolvedCategory: ExpenseCategory = 'miscellaneous';
    let resolvedExpenseName = '';

    if (isCustomSelected) {
      const typed = form.customExpenseName.trim();
      if (!typed) return;
      resolvedExpenseName = typed;
      resolvedCategory = 'miscellaneous';
    } else if (form.selectedOption.startsWith('builtin:')) {
      const cat = form.selectedOption.slice('builtin:'.length) as ExpenseCategory;
      resolvedCategory = BUILTIN_CATEGORIES.includes(cat) ? cat : 'miscellaneous';
      resolvedExpenseName = t.expenses.categories[resolvedCategory];
    } else if (form.selectedOption.startsWith('custom:')) {
      resolvedExpenseName = form.selectedOption.slice('custom:'.length);
      resolvedCategory = 'miscellaneous';
    } else {
      resolvedExpenseName = t.expenses.categories.miscellaneous;
    }

    setSaving(true);
    try {
      await onSaveExpense({
        category: resolvedCategory,
        expense_name: resolvedExpenseName,
        description: form.description.trim(),
        amount: Number(form.amount),
        payment_method: form.payment_method,
        recipient_phone: form.recipient_phone.trim(),
        expense_date: form.expense_date,
        staff_id: currentStaff.id,
        staff_name: currentStaff.full_name,
        notes: '',
      });

      if (isCustomSelected) {
        persistCustomName(resolvedExpenseName);
      }

      setForm({
        expense_date: new Date().toISOString().slice(0, 10),
        selectedOption: isCustomSelected
          ? `custom:${resolvedExpenseName}`
          : form.selectedOption,
        customExpenseName: '',
        description: '',
        amount: 0,
        payment_method: 'cash',
        recipient_phone: '',
      });
      setModalOpen(false);
      onNotify('success', t.expenses.expenseSaved);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await onDeleteExpense(id);
      onNotify('success', t.expenses.expenseDeleted);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            {t.expenses.title}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {t.expenses.subtitle}
          </p>
        </div>

        <div className="flex items-center gap-2 self-start">
          {canExport && (
            <button
              type="button"
              onClick={() =>
                downloadSafeCsv(
                  `expenses-${new Date().toISOString().slice(0, 10)}`,
                  [
                    'Date',
                    'Expense Name',
                    'Description',
                    'Recipient Phone',
                    'Recorded By',
                    'Method',
                    'Amount',
                  ],
                  filtered.map((e) => [
                    e.expense_date,
                    getExpenseDisplayName(e),
                    e.description,
                    e.recipient_phone ?? '',
                    e.staff_name ?? '',
                    e.payment_method,
                    e.amount,
                  ])
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t.expenses.exportCsv}</span>
            </button>
          )}
          {canCreate && (
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>{t.expenses.addExpense}</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t.expenses.totalExpenses}
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-2">
            {formatMoney(totals.all, currency)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t.expenses.thisMonth}
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
            {formatMoney(totals.month, currency)}
          </div>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.expenses.searchPlaceholder}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-4 py-2 text-sm"
          />
        </div>
        <select
          value={nameFilter}
          onChange={(e) => setNameFilter(e.target.value)}
          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
        >
          <option value="all">{t.expenses.allCategories}</option>
          {expenseNameOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">{t.expenses.date}</th>
                <th className="py-3 px-4">{t.expenses.expenseName}</th>
                <th className="py-3 px-4">{t.expenses.description}</th>
                <th className="py-3 px-4">{t.expenses.recipientPhone}</th>
                <th className="py-3 px-4">{t.expenses.recordedBy}</th>
                <th className="py-3 px-4">{t.expenses.method}</th>
                <th className="py-3 px-4 text-right">{t.expenses.amount}</th>
                {canDelete && <th className="py-3 px-4 text-right">{t.inventory.actions}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {filtered.map((exp) => (
                <tr key={exp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {exp.expense_date}
                  </td>
                  <td className="py-3 px-4 text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                    {getExpenseDisplayName(exp)}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {exp.description}
                    </div>
                    {exp.notes && (
                      <div className="text-xs text-slate-500 dark:text-slate-400">{exp.notes}</div>
                    )}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {exp.recipient_phone || '—'}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {exp.staff_name ? (
                      <span className="inline-flex items-center gap-1">
                        <span>{exp.staff_name}</span>
                        <StaffVerifiedBadge
                          role={
                            staffUsers.find((s) => s.id === exp.staff_id)?.role ??
                            (exp.staff_id === currentStaff.id ? currentStaff.role : 'expense_recorder')
                          }
                          size="xs"
                        />
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {t.paymentMethods[exp.payment_method]}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap">
                    {formatMoney(exp.amount, currency)}
                  </td>
                  {canDelete && (
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleDelete(exp.id)}
                        className="inline-flex items-center justify-center rounded-md p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                        aria-label={t.expenses.deleteExpense}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={canDelete ? 8 : 7} className="py-10 text-center text-sm text-slate-500">
                    {t.expenses.noExpenses}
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
              <h3 className="text-base font-semibold">{t.expenses.addExpense}</h3>
              <button type="button" onClick={() => setModalOpen(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              {/* 1. Tarehe (Date) & 2. Jina la Matumizi (Selectable + Auto-saving custom option) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">{t.expenses.date}</label>
                  <input
                    required
                    type="date"
                    value={form.expense_date}
                    onChange={(e) => setForm({ ...form, expense_date: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">{t.expenses.expenseName}</label>
                  <select
                    required
                    value={form.selectedOption}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        selectedOption: e.target.value,
                        customExpenseName:
                          e.target.value === CUSTOM_OPTION_VALUE ? form.customExpenseName : '',
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    {expenseNameOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                    <option value={CUSTOM_OPTION_VALUE}>{t.expenses.addCustomName}</option>
                  </select>
                </div>
              </div>

              {isCustomSelected && (
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {t.expenses.expenseName}
                  </label>
                  <input
                    required
                    autoFocus
                    type="text"
                    maxLength={120}
                    value={form.customExpenseName}
                    onChange={(e) => setForm({ ...form, customExpenseName: e.target.value })}
                    placeholder={t.expenses.customNamePlaceholder}
                    className="w-full rounded-lg border border-emerald-400 dark:border-emerald-700 bg-emerald-50/40 dark:bg-emerald-950/20 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
                  />
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-1">
                    {t.expenses.customNameAddedHint}
                  </p>
                </div>
              )}

              {/* 3. Maelezo (Description) */}
              <div>
                <label className="block text-xs font-medium mb-1">{t.expenses.description}</label>
                <input
                  required
                  type="text"
                  maxLength={200}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>

              {/* 4. Kiasi (Amount) & 5. Njia ya Malipo (Payment Method) */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {t.expenses.amount} ({currency})
                  </label>
                  <input
                    required
                    type="number"
                    min={1}
                    step="any"
                    value={form.amount || ''}
                    onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">{t.expenses.method}</label>
                  <select
                    value={form.payment_method}
                    onChange={(e) =>
                      setForm({ ...form, payment_method: e.target.value as Expense['payment_method'] })
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    <option value="cash">{t.paymentMethods.cash}</option>
                    <option value="mobile_money">{t.paymentMethods.mobile_money}</option>
                    <option value="card">{t.paymentMethods.card}</option>
                    <option value="bank_transfer">{t.paymentMethods.bank_transfer}</option>
                  </select>
                </div>
              </div>

              {/* 6. Namba ya Simu ya Aliyepokea Pesa (Recipient Phone) */}
              <div>
                <label className="block text-xs font-medium mb-1">
                  {t.expenses.recipientPhone}
                </label>
                <input
                  type="tel"
                  maxLength={40}
                  value={form.recipient_phone}
                  onChange={(e) => setForm({ ...form, recipient_phone: e.target.value })}
                  placeholder={t.expenses.recipientPhonePlaceholder}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                />
              </div>

              {/* 7. Aliyerekodi Matumizi (Auto-filled read-only) */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="inline-flex items-center gap-1 text-xs font-medium">
                    <span>{t.expenses.recordedBy}</span>
                    <StaffVerifiedBadge role={currentStaff.role} size="xs" />
                  </label>
                  <span className="text-[11px] text-slate-400">{t.expenses.autoRecordedHint}</span>
                </div>
                <div className="relative">
                  <input
                    type="text"
                    readOnly
                    value={currentStaff.full_name}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/70 pl-3 pr-9 py-2 text-sm text-slate-700 dark:text-slate-200 cursor-not-allowed"
                  />
                  <Lock className="h-3.5 w-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                </div>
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
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {t.expenses.saveExpense}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
