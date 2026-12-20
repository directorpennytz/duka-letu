import { useMemo, useState } from 'react';
import {
  Boxes,
  Calendar,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  Download,
  FileDown,
  FileText,
  Landmark,
  Loader2,
  PackagePlus,
  Receipt,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { formatMoney, getDictionary } from '../i18n/translations';
import {
  Language,
  PermissionKey,
  StaffUser,
} from '../types/database';
import {
  computeReportStats,
  DateFilterMode,
  formatPeriodLabel,
  generatePdfReport,
  getCurrentMonthLocalStr,
  getDaysAgoLocalStr,
  getTodayLocalStr,
  PdfReportData,
  PdfReportType,
  ReportDateFilter,
} from '../utils/pdfReportGenerator';

interface DownloadsPanelProps {
  lang: Language;
  currentStaff: StaffUser;
  permissions: Set<PermissionKey>;
  reportData: PdfReportData;
  onLogExport?: (reportType: PdfReportType, fileName: string, periodLabel: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

interface ReportCatalogItem {
  id: PdfReportType;
  icon: typeof Receipt;
  accent: string;
  titleKey:
    | 'salesTitle'
    | 'inventoryTitle'
    | 'customersTitle'
    | 'debtsTitle'
    | 'expensesTitle'
    | 'purchasingTitle'
    | 'financialTitle';
  descKey:
    | 'salesDesc'
    | 'inventoryDesc'
    | 'customersDesc'
    | 'debtsDesc'
    | 'expensesDesc'
    | 'purchasingDesc'
    | 'financialDesc';
  countLabelKey:
    | 'recordsLabel'
    | 'skusLabel'
    | 'customersLabel'
    | 'debtEntriesLabel'
    | 'ordersLabel';
  amountLabelKey:
    | 'totalSalesLabel'
    | 'stockValueLabel'
    | 'debtTotalLabel'
    | 'totalSpendLabel'
    | 'poValueLabel'
    | 'netProfitLabel';
  isAllowed: (perms: Set<PermissionKey>, isAdmin: boolean) => boolean;
}

const REPORT_CATALOG: ReportCatalogItem[] = [
  {
    id: 'sales',
    icon: Receipt,
    accent: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-900',
    titleKey: 'salesTitle',
    descKey: 'salesDesc',
    countLabelKey: 'recordsLabel',
    amountLabelKey: 'totalSalesLabel',
    isAllowed: (p, a) => a || p.has('sales.view') || p.has('finance.reports'),
  },
  {
    id: 'inventory',
    icon: Boxes,
    accent: 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-900',
    titleKey: 'inventoryTitle',
    descKey: 'inventoryDesc',
    countLabelKey: 'skusLabel',
    amountLabelKey: 'stockValueLabel',
    isAllowed: (p, a) =>
      a || p.has('inventory.view') || p.has('inventory.create') || p.has('inventory.edit') || p.has('finance.reports'),
  },
  {
    id: 'customers',
    icon: Users,
    accent: 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-900',
    titleKey: 'customersTitle',
    descKey: 'customersDesc',
    countLabelKey: 'customersLabel',
    amountLabelKey: 'debtTotalLabel',
    isAllowed: (p, a) => a || p.has('customers.manage') || p.has('finance.reports'),
  },
  {
    id: 'debts',
    icon: Landmark,
    accent: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-900',
    titleKey: 'debtsTitle',
    descKey: 'debtsDesc',
    countLabelKey: 'debtEntriesLabel',
    amountLabelKey: 'debtTotalLabel',
    isAllowed: (p, a) => a || p.has('customers.manage') || p.has('finance.reports'),
  },
  {
    id: 'expenses',
    icon: Wallet,
    accent: 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-900',
    titleKey: 'expensesTitle',
    descKey: 'expensesDesc',
    countLabelKey: 'recordsLabel',
    amountLabelKey: 'totalSpendLabel',
    isAllowed: (p, a) => a || p.has('expenses.view_all') || p.has('expenses.create') || p.has('finance.reports'),
  },
  {
    id: 'purchasing',
    icon: PackagePlus,
    accent: 'text-cyan-600 dark:text-cyan-400 bg-cyan-50 dark:bg-cyan-950/50 border-cyan-200 dark:border-cyan-900',
    titleKey: 'purchasingTitle',
    descKey: 'purchasingDesc',
    countLabelKey: 'ordersLabel',
    amountLabelKey: 'poValueLabel',
    isAllowed: (p, a) => a || p.has('purchasing.manage') || p.has('finance.reports'),
  },
  {
    id: 'financial_summary',
    icon: TrendingUp,
    accent: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-900',
    titleKey: 'financialTitle',
    descKey: 'financialDesc',
    countLabelKey: 'recordsLabel',
    amountLabelKey: 'netProfitLabel',
    isAllowed: (p, a) => a || p.has('finance.view_profit') || p.has('finance.reports'),
  },
];

export function DownloadsPanel({
  lang,
  currentStaff,
  permissions,
  reportData,
  onLogExport,
  onNotify,
}: DownloadsPanelProps) {
  const t = getDictionary(lang);
  const dl = t.settings.downloads;
  const isAdmin = currentStaff.role === 'admin' && currentStaff.is_active;
  const canViewCost = isAdmin || permissions.has('inventory.view_cost');

  const [reportLang, setReportLang] = useState<Language>(lang);
  const [filter, setFilter] = useState<ReportDateFilter>({
    mode: 'month',
    day: getTodayLocalStr(),
    month: getCurrentMonthLocalStr(),
    fromDate: getDaysAgoLocalStr(30),
    toDate: getTodayLocalStr(),
  });
  const [generatingId, setGeneratingId] = useState<PdfReportType | null>(null);
  const [lastDownloaded, setLastDownloaded] = useState<{ type: PdfReportType; fileName: string } | null>(null);

  const availableReports = useMemo(
    () => REPORT_CATALOG.filter((item) => item.isAllowed(permissions, isAdmin)),
    [permissions, isAdmin]
  );

  const stats = useMemo(
    () => computeReportStats(reportData, filter, canViewCost),
    [reportData, filter, canViewCost]
  );

  const periodLabel = useMemo(
    () => formatPeriodLabel(filter, reportLang),
    [filter, reportLang]
  );

  const applyPreset = (preset: 'today' | 'thisMonth' | 'last30' | 'all') => {
    const today = getTodayLocalStr();
    if (preset === 'today') {
      setFilter((prev) => ({ ...prev, mode: 'day', day: today }));
    } else if (preset === 'thisMonth') {
      setFilter((prev) => ({ ...prev, mode: 'month', month: getCurrentMonthLocalStr() }));
    } else if (preset === 'last30') {
      setFilter((prev) => ({ ...prev, mode: 'range', fromDate: getDaysAgoLocalStr(30), toDate: today }));
    } else {
      setFilter((prev) => ({ ...prev, mode: 'all' }));
    }
  };

  const handleDownload = (reportType: PdfReportType) => {
    if (filter.mode === 'day' && !filter.day) {
      onNotify('error', dl.selectDateError);
      return;
    }
    if (filter.mode === 'month' && !filter.month) {
      onNotify('error', dl.selectMonthError);
      return;
    }
    if (filter.mode === 'range' && !filter.fromDate && !filter.toDate) {
      onNotify('error', dl.selectRangeError);
      return;
    }

    setGeneratingId(reportType);
    // Allow React to paint spinner cleanly before synchronous PDF generation
    window.setTimeout(() => {
      try {
        const result = generatePdfReport({
          reportType,
          filter,
          lang: reportLang,
          staffName: currentStaff.full_name,
          canViewCost,
          data: reportData,
        });
        setLastDownloaded({ type: reportType, fileName: result.fileName });
        if (onLogExport) {
          onLogExport(reportType, result.fileName, periodLabel);
        }
        if (result.recordCount === 0) {
          onNotify('info', dl.emptyExportNotice);
        } else {
          onNotify('success', `${dl.downloadSuccess}: ${result.fileName}`);
        }
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
      } finally {
        setGeneratingId(null);
      }
    }, 60);
  };

  const modes: { id: DateFilterMode; label: string; icon: typeof Calendar }[] = [
    { id: 'day', label: dl.modeDay, icon: Calendar },
    { id: 'month', label: dl.modeMonth, icon: CalendarDays },
    { id: 'range', label: dl.modeRange, icon: CalendarRange },
    { id: 'all', label: dl.modeAll, icon: FileText },
  ];

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <FileDown className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {dl.title}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 max-w-2xl">
                {dl.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {dl.pdfLanguage}:
            </span>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5">
              {(['sw', 'en'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setReportLang(code)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    reportLang === code
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {code === 'sw' ? 'Kiswahili' : 'English'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Period Filter Controls */}
        <div className="mt-5 pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="inline-flex flex-wrap gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-1">
              {modes.map((m) => {
                const Icon = m.icon;
                const active = filter.mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setFilter((prev) => ({ ...prev, mode: m.id }))}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-400 mr-1">
                {dl.quickPresets}:
              </span>
              <button
                type="button"
                onClick={() => applyPreset('today')}
                className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                {dl.presetToday}
              </button>
              <button
                type="button"
                onClick={() => applyPreset('thisMonth')}
                className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                {dl.presetThisMonth}
              </button>
              <button
                type="button"
                onClick={() => applyPreset('last30')}
                className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                {dl.presetLast30}
              </button>
              <button
                type="button"
                onClick={() => applyPreset('all')}
                className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                {dl.modeAll}
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end gap-4">
            {filter.mode === 'day' && (
              <div className="w-full sm:w-56">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {dl.chooseDate}
                </label>
                <input
                  type="date"
                  value={filter.day}
                  onChange={(e) => setFilter((prev) => ({ ...prev, day: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            )}

            {filter.mode === 'month' && (
              <div className="w-full sm:w-56">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {dl.chooseMonth}
                </label>
                <input
                  type="month"
                  value={filter.month}
                  onChange={(e) => setFilter((prev) => ({ ...prev, month: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            )}

            {filter.mode === 'range' && (
              <>
                <div className="w-full sm:w-52">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {dl.fromDate}
                  </label>
                  <input
                    type="date"
                    value={filter.fromDate}
                    onChange={(e) => setFilter((prev) => ({ ...prev, fromDate: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="w-full sm:w-52">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {dl.toDate}
                  </label>
                  <input
                    type="date"
                    value={filter.toDate}
                    onChange={(e) => setFilter((prev) => ({ ...prev, toDate: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </>
            )}

            <div className="sm:ml-auto rounded-lg border border-emerald-200/80 dark:border-emerald-900/70 bg-emerald-50/60 dark:bg-emerald-950/30 px-3.5 py-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400">{dl.activePeriod}: </span>
              <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                {periodLabel}
              </span>
            </div>
          </div>

          {lastDownloaded && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/40 px-3.5 py-2 text-xs text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span className="truncate">
                {dl.lastFile}: <strong className="font-mono">{lastDownloaded.fileName}</strong>
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Report Cards Grid */}
      {availableReports.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          {dl.noReportsAllowed}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {availableReports.map((item) => {
            const Icon = item.icon;
            const summary = stats[item.id];
            const isBusy = generatingId === item.id;
            const isEmpty = summary.count === 0;
            const formattedAmount =
              summary.amount !== null
                ? formatMoney(summary.amount, reportData.settings.currency_code)
                : '-';

            return (
              <div
                key={item.id}
                className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 hover:border-emerald-400/70 dark:hover:border-emerald-700 transition-colors"
              >
                <div className="flex items-start gap-3">
                  <div className={`h-10 w-10 rounded-lg border flex items-center justify-center shrink-0 ${item.accent}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-tight">
                      {dl[item.titleKey]}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                      {dl[item.descKey]}
                    </p>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {dl[item.countLabelKey]}
                    </div>
                    <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                      {summary.count}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {dl[item.amountLabelKey]}
                    </div>
                    <div className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 mt-0.5 truncate">
                      {formattedAmount}
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400 dark:text-slate-500">
                    {isEmpty ? dl.noDataInPeriod : dl.formatPdfBadge}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDownload(item.id)}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-600 dark:hover:bg-emerald-500 disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    {isBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                    ) : (
                      <Download className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>{isBusy ? dl.generating : dl.downloadPdfBtn}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Helpful Tip */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
        {dl.inventoryTip}
      </div>
    </div>
  );
}
