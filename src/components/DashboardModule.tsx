import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowUpRight,
  Lock,
  Package,
  Receipt,
  ShoppingBag,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { formatMoney, getDictionary } from '../i18n/translations';
import {
  AppModule,
  Customer,
  Expense,
  Language,
  PermissionKey,
  Product,
  Sale,
  SaleItem,
  StoreSettings,
} from '../types/database';
import { StockStatusIndicator } from './StockStatusIndicator';

interface DashboardModuleProps {
  lang: Language;
  settings: StoreSettings;
  products: Product[];
  sales: Sale[];
  saleItems: SaleItem[];
  expenses: Expense[];
  customers: Customer[];
  permissions: Set<PermissionKey>;
  onNavigate: (module: AppModule) => void;
}

export function DashboardModule({
  lang,
  settings,
  products,
  sales,
  saleItems,
  expenses,
  customers,
  permissions,
  onNavigate,
}: DashboardModuleProps) {
  const t = getDictionary(lang);
  const currency = settings.currency_code;
  const [periodDays, setPeriodDays] = useState<7 | 14 | 30>(7);

  const canViewProfit = permissions.has('finance.view_profit');
  const canViewCost = permissions.has('inventory.view_cost');
  const canViewInventory = permissions.has('inventory.view');
  const canSell = permissions.has('pos.sell');
  const canViewSales = permissions.has('sales.view') || canSell;
  const canViewExpenses = permissions.has('expenses.view_all') || permissions.has('expenses.create');

  const cutoffDate = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - (periodDays - 1));
    d.setHours(0, 0, 0, 0);
    return d;
  }, [periodDays]);

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const filteredSales = useMemo(
    () => sales.filter((s) => new Date(s.created_at) >= cutoffDate),
    [sales, cutoffDate]
  );

  const filteredExpenses = useMemo(
    () => expenses.filter((e) => new Date(`${e.expense_date}T00:00:00`) >= cutoffDate),
    [expenses, cutoffDate]
  );

  const totalRevenue = useMemo(
    () =>
      filteredSales.reduce(
        (sum, s) => sum + Math.max(0, Number(s.total_amount || 0) - Number(s.refunded_amount || 0)),
        0
      ),
    [filteredSales]
  );

  const totalCogs = useMemo(() => {
    if (!canViewProfit || !canViewCost) return 0;
    const saleIdSet = new Set(filteredSales.map((s) => s.id));
    let sum = 0;
    for (const item of saleItems) {
      if (!saleIdSet.has(item.sale_id)) continue;
      const netQty = Math.max(0, Number(item.quantity || 0) - Number(item.returned_quantity || 0));
      if (netQty <= 0) continue;
      const unitCost = Number(item.unit_cost ?? productMap.get(item.product_id)?.buying_price ?? 0);
      sum += netQty * unitCost;
    }
    return Math.round(sum * 100) / 100;
  }, [canViewProfit, canViewCost, filteredSales, saleItems, productMap]);

  const totalExpenses = useMemo(
    () => filteredExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0),
    [filteredExpenses]
  );

  const grossProfit = canViewCost ? totalRevenue - totalCogs : totalRevenue;
  const grossMarginPct = totalRevenue > 0 ? Math.round((grossProfit / totalRevenue) * 100) : 0;
  const netProfit = grossProfit - totalExpenses;

  const lowStockProducts = useMemo(
    () =>
      products
        .filter((p) => p.is_active && p.stock_quantity <= p.reorder_level)
        .sort((a, b) => a.stock_quantity - b.stock_quantity),
    [products]
  );

  const expiringProducts = useMemo(() => {
    const horizon = Date.now() + 30 * 24 * 60 * 60 * 1000;
    return products
      .filter((p) => {
        if (!p.is_active || !p.expiry_date) return false;
        return new Date(`${p.expiry_date}T23:59:59`).getTime() <= horizon;
      })
      .sort((a, b) => (a.expiry_date ?? '').localeCompare(b.expiry_date ?? ''));
  }, [products]);

  const chartSeries = useMemo(() => {
    const buckets = new Map<string, { dateKey: string; label: string; revenue: number; expenses: number }>();
    const locale = lang === 'sw' ? 'sw-TZ' : 'en-GB';

    for (let i = periodDays - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateKey = d.toISOString().slice(0, 10);
      const label = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(d);
      buckets.set(dateKey, { dateKey, label, revenue: 0, expenses: 0 });
    }

    for (const s of filteredSales) {
      const key = s.created_at.slice(0, 10);
      const bucket = buckets.get(key);
      if (bucket) {
        bucket.revenue += Math.max(0, Number(s.total_amount || 0) - Number(s.refunded_amount || 0));
      }
    }

    for (const e of filteredExpenses) {
      const key = e.expense_date.slice(0, 10);
      const bucket = buckets.get(key);
      if (bucket) {
        bucket.expenses += Number(e.amount || 0);
      }
    }

    return Array.from(buckets.values());
  }, [filteredSales, filteredExpenses, periodDays, lang]);

  const topSellingProducts = useMemo(() => {
    const saleIdSet = new Set(filteredSales.map((s) => s.id));
    const map = new Map<string, { productId: string; name: string; revenue: number; qty: number }>();

    for (const item of saleItems) {
      if (!saleIdSet.has(item.sale_id)) continue;
      const product = products.find((p) => p.id === item.product_id);
      const displayName =
        lang === 'sw'
          ? product?.name_sw ?? item.product_name_sw
          : product?.name_en ?? item.product_name_en;
      const existing = map.get(item.product_id);
      if (existing) {
        existing.revenue += Number(item.line_total || 0);
        existing.qty += Number(item.quantity || 0);
      } else {
        map.set(item.product_id, {
          productId: item.product_id,
          name: displayName,
          revenue: Number(item.line_total || 0),
          qty: Number(item.quantity || 0),
        });
      }
    }

    return Array.from(map.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);
  }, [filteredSales, saleItems, products, lang]);

  const recentSales = useMemo(() => sales.slice(0, 6), [sales]);

  const kpis: Array<{
    label: string;
    value: string;
    subtext?: string;
    icon: typeof TrendingUp;
    tone: string;
  }> = [
    ...(canViewProfit
      ? [
          {
            label: t.dashboard.kpiRevenue,
            value: formatMoney(totalRevenue, currency),
            subtext: t.dashboard.netAfterRefunds,
            icon: TrendingUp,
            tone: 'text-emerald-600 dark:text-emerald-400',
          },
          ...(canViewCost
            ? [
                {
                  label: t.dashboard.kpiCogs,
                  value: formatMoney(totalCogs, currency),
                  subtext: t.dashboard.cogsHint,
                  icon: Package,
                  tone: 'text-slate-600 dark:text-slate-400',
                },
                {
                  label: t.dashboard.kpiGrossProfit,
                  value: formatMoney(grossProfit, currency),
                  subtext: `${t.dashboard.grossMarginSub}: ${grossMarginPct}%`,
                  icon: TrendingUp,
                  tone:
                    grossProfit >= 0
                      ? 'text-teal-600 dark:text-teal-400'
                      : 'text-red-600 dark:text-red-400',
                },
              ]
            : []),
          {
            label: t.dashboard.kpiExpenses,
            value: formatMoney(totalExpenses, currency),
            icon: TrendingDown,
            tone: 'text-amber-600 dark:text-amber-400',
          },
          {
            label: t.dashboard.kpiNetProfit,
            value: formatMoney(netProfit, currency),
            subtext: canViewCost ? t.dashboard.netProfitFormula : undefined,
            icon: Wallet,
            tone: netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400',
          },
        ]
      : canViewExpenses
        ? [
            {
              label: t.dashboard.kpiExpenses,
              value: formatMoney(totalExpenses, currency),
              icon: TrendingDown,
              tone: 'text-amber-600 dark:text-amber-400',
            },
          ]
        : []),
    ...(canViewInventory
      ? [
          {
            label: t.dashboard.kpiLowStock,
            value: String(lowStockProducts.length),
            icon: AlertTriangle,
            tone: lowStockProducts.length > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-600 dark:text-slate-400',
          },
        ]
      : []),
    ...(canViewSales
      ? [
          {
            label: t.dashboard.kpiOrders,
            value: String(filteredSales.length),
            icon: ShoppingBag,
            tone: 'text-slate-700 dark:text-slate-300',
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            {t.dashboard.title}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {t.dashboard.subtitle}
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 self-start">
          {([7, 14, 30] as const).map((days) => {
            const label =
              days === 7 ? t.dashboard.period7d : days === 14 ? t.dashboard.period14d : t.dashboard.period30d;
            const active = periodDays === days;
            return (
              <button
                key={days}
                type="button"
                onClick={() => setPeriodDays(days)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Role-scoped KPI Strip */}
      {kpis.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {kpis.map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div
                key={kpi.label}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                    {kpi.label}
                  </span>
                  <Icon className={`h-4 w-4 shrink-0 ${kpi.tone}`} />
                </div>
                <div>
                  <div className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50 font-mono tabular-nums">
                    {kpi.value}
                  </div>
                  {kpi.subtext && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">
                      {kpi.subtext}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {/* Expiry Watch Strip */}
      {canViewInventory && expiringProducts.length > 0 && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-amber-800 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              <strong>{t.dashboard.expiringAlertTitle}:</strong>{' '}
              {expiringProducts.length} ·{' '}
              {expiringProducts
                .slice(0, 3)
                .map((p) => `${lang === 'sw' ? p.name_sw : p.name_en} (${p.expiry_date})`)
                .join(', ')}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="inline-flex items-center gap-1 font-semibold text-amber-900 dark:text-amber-200 hover:underline whitespace-nowrap self-start"
          >
            <span>{t.dashboard.viewInventory}</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {!canViewProfit && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-400">
          <Lock className="h-4 w-4 text-slate-400 shrink-0" />
          <span>{t.dashboard.restrictedFinanceHint}</span>
        </div>
      )}

      {/* Financial Analytics Charts (Restricted to finance.view_profit) */}
      {canViewProfit && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {t.dashboard.revenueVsExpenses}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {t.dashboard.revenueVsExpensesSub}
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300 shrink-0">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-emerald-600 inline-block" />
                  {t.dashboard.revenue}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-amber-500 inline-block" />
                  {t.dashboard.expenses}
                </span>
              </div>
            </div>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartSeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#059669" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#059669" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="expGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#d97706" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="#d97706" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.2)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    width={64}
                    tickFormatter={(val: number) =>
                      val >= 1000 ? `${Math.round(val / 1000)}k` : String(val)
                    }
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '8px',
                      border: '1px solid rgba(148, 163, 184, 0.3)',
                      backgroundColor: '#0f172a',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                    formatter={(value: unknown, name: unknown) => {
                      const num = Number(value ?? 0);
                      const label =
                        name === 'revenue' ? t.dashboard.revenue : t.dashboard.expenses;
                      return [formatMoney(num, currency), label];
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    stroke="#059669"
                    strokeWidth={2}
                    fill="url(#revGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="expenses"
                    stroke="#d97706"
                    strokeWidth={2}
                    fill="url(#expGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="xl:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col">
            <div className="mb-4">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.dashboard.topProducts}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {t.dashboard.topProductsSub}
              </p>
            </div>

            {topSellingProducts.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400 py-12">
                {t.dashboard.noSalesYet}
              </div>
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={topSellingProducts}
                    layout="vertical"
                    margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.18)" horizontal={false} />
                    <XAxis
                      type="number"
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(val: number) =>
                        val >= 1000 ? `${Math.round(val / 1000)}k` : String(val)
                      }
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={140}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(val: string) =>
                        val.length > 20 ? `${val.slice(0, 19)}…` : val
                      }
                    />
                    <Tooltip
                      contentStyle={{
                        borderRadius: '8px',
                        border: '1px solid rgba(148, 163, 184, 0.3)',
                        backgroundColor: '#0f172a',
                        color: '#f8fafc',
                        fontSize: '12px',
                      }}
                      formatter={(value: unknown) => [formatMoney(Number(value ?? 0), currency), t.dashboard.revenue]}
                    />
                    <Bar dataKey="revenue" fill="#059669" radius={[0, 4, 4, 0]} barSize={22} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bottom Operational Grids */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {canViewInventory && (
          <div
            className={`${
              canViewSales ? 'xl:col-span-5' : 'xl:col-span-12'
            } rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col`}
          >
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {t.dashboard.lowStockList}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {t.dashboard.lowStockSub}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
              >
                <span>{t.dashboard.viewInventory}</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {lowStockProducts.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                {t.dashboard.allHealthy}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {lowStockProducts.slice(0, 6).map((prod) => (
                  <div
                    key={prod.id}
                    className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {lang === 'sw' ? prod.name_sw : prod.name_en}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                        {prod.sku} · {prod.stock_quantity} / {prod.reorder_level} {prod.unit}
                      </div>
                    </div>
                    <StockStatusIndicator
                      stockQuantity={prod.stock_quantity}
                      reorderLevel={prod.reorder_level}
                      lang={lang}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {canViewSales && (
          <div
            className={`${
              canViewInventory ? 'xl:col-span-7' : 'xl:col-span-12'
            } rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col`}
          >
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {t.dashboard.recentSales}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {t.dashboard.recentSalesSub}
                </p>
              </div>
              {canSell && (
                <button
                  type="button"
                  onClick={() => onNavigate('pos')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0"
                >
                  <Receipt className="h-3.5 w-3.5" />
                  <span>{t.dashboard.openPos}</span>
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900">
                    <th className="py-2.5 px-4">{t.salesHistory.receipt}</th>
                    <th className="py-2.5 px-4">{t.salesHistory.customer}</th>
                    <th className="py-2.5 px-4">{t.salesHistory.method}</th>
                    <th className="py-2.5 px-4 text-right">{t.salesHistory.total}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {recentSales.map((sale) => {
                    const cust = customers.find((c) => c.id === sale.customer_id);
                    return (
                      <tr
                        key={sale.id}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-2.5 px-4 font-mono text-xs font-medium text-slate-900 dark:text-slate-100">
                          {sale.receipt_number}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                          {cust?.full_name ?? t.pos.walkInCustomer}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-600 dark:text-slate-400">
                          {t.paymentMethods[sale.payment_method]}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {formatMoney(sale.total_amount, currency)}
                        </td>
                      </tr>
                    );
                  })}
                  {recentSales.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-sm text-slate-500">
                        {t.dashboard.noSalesYet}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
