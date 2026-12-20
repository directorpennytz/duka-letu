import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatMoney, getDictionary } from '../i18n/translations';
import {
  Category,
  Customer,
  DebtPayment,
  Expense,
  Language,
  PaymentMethod,
  Product,
  PurchaseOrder,
  Sale,
  SaleItem,
  StoreSettings,
  Supplier,
} from '../types/database';

export type PdfReportType =
  | 'sales'
  | 'inventory'
  | 'customers'
  | 'debts'
  | 'expenses'
  | 'purchasing'
  | 'financial_summary';

export type DateFilterMode = 'day' | 'month' | 'range' | 'all';

export interface ReportDateFilter {
  mode: DateFilterMode;
  day: string; // YYYY-MM-DD
  month: string; // YYYY-MM
  fromDate: string; // YYYY-MM-DD
  toDate: string; // YYYY-MM-DD
}

export interface PdfReportData {
  settings: StoreSettings;
  categories: Category[];
  suppliers: Supplier[];
  products: Product[];
  customers: Customer[];
  sales: Sale[];
  saleItems: SaleItem[];
  debtPayments: DebtPayment[];
  purchaseOrders: PurchaseOrder[];
  expenses: Expense[];
}

export interface PdfGenerationOptions {
  reportType: PdfReportType;
  filter: ReportDateFilter;
  lang: Language;
  staffName: string;
  canViewCost: boolean;
  data: PdfReportData;
}

export interface ReportCardSummary {
  count: number;
  amount: number | null;
  secondaryNote?: string;
}

interface KpiBox {
  label: string;
  value: string;
  accent?: 'emerald' | 'slate' | 'amber' | 'red' | 'blue';
}

const SLATE_900: [number, number, number] = [15, 23, 42];
const SLATE_700: [number, number, number] = [51, 65, 85];
const SLATE_500: [number, number, number] = [100, 116, 139];
const SLATE_200: [number, number, number] = [226, 232, 240];
const SLATE_50: [number, number, number] = [248, 250, 252];
const EMERALD_700: [number, number, number] = [4, 120, 87];
const EMERALD_600: [number, number, number] = [5, 150, 105];
const EMERALD_50: [number, number, number] = [236, 253, 245];
const AMBER_600: [number, number, number] = [217, 119, 6];
const RED_600: [number, number, number] = [220, 38, 38];
const BLUE_600: [number, number, number] = [37, 99, 235];

const MONTHS_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const MONTHS_SW = [
  'Januari', 'Februari', 'Machi', 'Aprili', 'Mei', 'Juni',
  'Julai', 'Agosti', 'Septemba', 'Oktoba', 'Novemba', 'Desemba',
];

export function getTodayLocalStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentMonthLocalStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function getDaysAgoLocalStr(days: number): string {
  const dt = new Date();
  dt.setDate(dt.getDate() - days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function toLocalDateKey(value: string | null | undefined): string {
  if (!value) return '';
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return trimmed.slice(0, 10);
  }
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, '0');
  const d = String(parsed.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatShortDate(value: string | null | undefined, lang: Language): string {
  const key = toLocalDateKey(value);
  if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return '-';
  const [y, m, d] = key.split('-');
  return lang === 'sw' ? `${d}/${m}/${y}` : `${d}/${m}/${y}`;
}

export function matchesDateFilter(
  dateValue: string | null | undefined,
  filter: ReportDateFilter
): boolean {
  if (filter.mode === 'all') return true;
  const key = toLocalDateKey(dateValue);
  if (!key) return false;

  if (filter.mode === 'day') {
    return Boolean(filter.day) && key === filter.day;
  }
  if (filter.mode === 'month') {
    return Boolean(filter.month) && key.startsWith(filter.month);
  }
  if (filter.mode === 'range') {
    const start = filter.fromDate && filter.toDate
      ? (filter.fromDate <= filter.toDate ? filter.fromDate : filter.toDate)
      : filter.fromDate;
    const end = filter.fromDate && filter.toDate
      ? (filter.fromDate <= filter.toDate ? filter.toDate : filter.fromDate)
      : filter.toDate;
    if (start && key < start) return false;
    if (end && key > end) return false;
    return true;
  }
  return true;
}

export function formatPeriodLabel(filter: ReportDateFilter, lang: Language): string {
  if (filter.mode === 'all') {
    return lang === 'sw' ? 'Muda Wote' : 'All Time';
  }
  if (filter.mode === 'day') {
    if (!filter.day) return lang === 'sw' ? 'Tarehe Haijachaguliwa' : 'No Date Selected';
    const [y, m, d] = filter.day.split('-');
    const monthIdx = Math.max(0, Math.min(11, Number(m) - 1));
    const mName = lang === 'sw' ? MONTHS_SW[monthIdx] : MONTHS_EN[monthIdx];
    return lang === 'sw' ? `Tarehe: ${Number(d)} ${mName} ${y}` : `Date: ${mName} ${Number(d)}, ${y}`;
  }
  if (filter.mode === 'month') {
    if (!filter.month) return lang === 'sw' ? 'Mwezi Haujachaguliwa' : 'No Month Selected';
    const [y, m] = filter.month.split('-');
    const monthIdx = Math.max(0, Math.min(11, Number(m) - 1));
    const mName = lang === 'sw' ? MONTHS_SW[monthIdx] : MONTHS_EN[monthIdx];
    return lang === 'sw' ? `Mwezi: ${mName} ${y}` : `Month: ${mName} ${y}`;
  }
  const start = filter.fromDate && filter.toDate
    ? (filter.fromDate <= filter.toDate ? filter.fromDate : filter.toDate)
    : filter.fromDate;
  const end = filter.fromDate && filter.toDate
    ? (filter.fromDate <= filter.toDate ? filter.toDate : filter.fromDate)
    : filter.toDate;
  const sLabel = start ? formatShortDate(start, lang) : '...';
  const eLabel = end ? formatShortDate(end, lang) : '...';
  return lang === 'sw' ? `Kipindi: ${sLabel} - ${eLabel}` : `Period: ${sLabel} - ${eLabel}`;
}

function getPeriodFileSlug(filter: ReportDateFilter): string {
  if (filter.mode === 'all') return 'All';
  if (filter.mode === 'day') return filter.day || getTodayLocalStr();
  if (filter.mode === 'month') return filter.month || getCurrentMonthLocalStr();
  const s = filter.fromDate || 'start';
  const e = filter.toDate || 'end';
  return `${s}_to_${e}`;
}

function getPaymentMethodLabel(method: PaymentMethod, lang: Language): string {
  const t = getDictionary(lang);
  return t.paymentMethods[method] ?? method;
}

function sanitizeFileSegment(raw: string): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'Report';
}

function getReportTitle(type: PdfReportType, lang: Language): string {
  if (lang === 'sw') {
    switch (type) {
      case 'sales': return 'TAARIFA ZA MAUZO NA HISTORIA';
      case 'inventory': return 'RIPOTI YA STOO NA BIDHAA';
      case 'customers': return 'ORODHA YA WATEJA';
      case 'debts': return 'RIPOTI YA MADENI NA MALIPO YA AWAMU';
      case 'expenses': return 'RIPOTI YA MATUMIZI YA BIASHARA';
      case 'purchasing': return 'RIPOTI YA MAAGIZO YA BIDHAA (PO)';
      case 'financial_summary': return 'MUHTASARI WA FEDHA (FAIDA NA HASARA)';
    }
  }
  switch (type) {
    case 'sales': return 'SALES REPORT & HISTORY';
    case 'inventory': return 'INVENTORY & STOCK VALUATION';
    case 'customers': return 'CUSTOMERS DIRECTORY';
    case 'debts': return 'CUSTOMER DEBTS & REPAYMENTS';
    case 'expenses': return 'OPERATIONAL EXPENSES REPORT';
    case 'purchasing': return 'PURCHASE ORDERS REPORT';
    case 'financial_summary': return 'FINANCIAL SUMMARY (P&L)';
  }
}

function getReportFileLabel(type: PdfReportType, lang: Language): string {
  if (lang === 'sw') {
    switch (type) {
      case 'sales': return 'Mauzo';
      case 'inventory': return 'Stoo-na-Bidhaa';
      case 'customers': return 'Wateja';
      case 'debts': return 'Madeni-na-Malipo';
      case 'expenses': return 'Matumizi';
      case 'purchasing': return 'Maagizo-PO';
      case 'financial_summary': return 'Muhtasari-wa-Fedha';
    }
  }
  switch (type) {
    case 'sales': return 'Sales-Report';
    case 'inventory': return 'Inventory-Stock';
    case 'customers': return 'Customers';
    case 'debts': return 'Debts-Repayments';
    case 'expenses': return 'Expenses';
    case 'purchasing': return 'Purchase-Orders';
    case 'financial_summary': return 'Financial-Summary';
  }
}

function getLastAutoTableY(doc: jsPDF, fallback: number): number {
  const maybe = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
  return typeof maybe?.finalY === 'number' ? maybe.finalY : fallback;
}

function drawExecutiveHeader(
  doc: jsPDF,
  settings: StoreSettings,
  title: string,
  periodLabel: string,
  lang: Language
): number {
  const pageW = doc.internal.pageSize.getWidth();
  const headerH = 30;

  // Deep slate letterhead banner
  doc.setFillColor(...SLATE_900);
  doc.rect(0, 0, pageW, headerH, 'F');

  // Emerald accent strip
  doc.setFillColor(...EMERALD_600);
  doc.rect(0, headerH, pageW, 1.6, 'F');

  // Store identity (left)
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text((settings.store_name || 'DP TECHNOLOGY').toUpperCase(), 14, 11.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(203, 213, 225);
  const subParts: string[] = [];
  if (settings.address) subParts.push(settings.address);
  if (settings.phone) subParts.push(settings.phone);
  if (settings.tin_number) subParts.push(`TIN: ${settings.tin_number}`);
  if (settings.store_tagline) {
    doc.text(settings.store_tagline, 14, 17);
    doc.text(subParts.join('  |  '), 14, 22.5);
  } else if (subParts.length > 0) {
    doc.text(subParts.join('  |  '), 14, 18.5);
  }

  // Report title & period (right)
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(title, pageW - 14, 11.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(110, 231, 183);
  doc.text(periodLabel, pageW - 14, 18, { align: 'right' });

  const nowStr = new Date().toLocaleString(lang === 'sw' ? 'sw-TZ' : 'en-GB', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `${lang === 'sw' ? 'Imetolewa' : 'Generated'}: ${nowStr}`,
    pageW - 14,
    23.5,
    { align: 'right' }
  );

  return headerH + 8;
}

function drawKpiStrip(doc: jsPDF, boxes: KpiBox[], startY: number): number {
  if (boxes.length === 0) return startY;
  const pageW = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const gap = 4;
  const totalW = pageW - marginX * 2;
  const cardW = (totalW - gap * (boxes.length - 1)) / boxes.length;
  const cardH = 18;

  boxes.forEach((box, idx) => {
    const x = marginX + idx * (cardW + gap);
    doc.setFillColor(...SLATE_50);
    doc.setDrawColor(...SLATE_200);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, startY, cardW, cardH, 1.8, 1.8, 'FD');

    const accentColor =
      box.accent === 'emerald'
        ? EMERALD_600
        : box.accent === 'amber'
          ? AMBER_600
          : box.accent === 'red'
            ? RED_600
            : box.accent === 'blue'
              ? BLUE_600
              : SLATE_700;
    doc.setFillColor(...accentColor);
    doc.rect(x, startY, cardW, 1.4, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(...SLATE_500);
    doc.text(box.label.toUpperCase(), x + 3.5, startY + 6.5, { maxWidth: cardW - 7 });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...SLATE_900);
    doc.text(box.value, x + 3.5, startY + 13.5, { maxWidth: cardW - 7 });
  });

  return startY + cardH + 6;
}

function drawSectionHeading(doc: jsPDF, text: string, y: number): number {
  const pageH = doc.internal.pageSize.getHeight();
  let curY = y;
  if (curY > pageH - 36) {
    doc.addPage();
    curY = 18;
  }
  doc.setFillColor(...EMERALD_600);
  doc.rect(14, curY - 3.3, 1.5, 4.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...SLATE_900);
  doc.text(text, 18, curY);
  return curY + 3.5;
}

function drawEmptyNotice(doc: jsPDF, text: string, y: number): number {
  const pageW = doc.internal.pageSize.getWidth();
  doc.setFillColor(...SLATE_50);
  doc.setDrawColor(...SLATE_200);
  doc.roundedRect(14, y, pageW - 28, 12, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_500);
  doc.text(text, pageW / 2, y + 7.2, { align: 'center' });
  return y + 18;
}

function applyFooters(doc: jsPDF, settings: StoreSettings, staffName: string, lang: Language): void {
  const totalPages = doc.getNumberOfPages();
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();

  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(...SLATE_200);
    doc.setLineWidth(0.3);
    doc.line(14, pageH - 12, pageW - 14, pageH - 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...SLATE_500);
    const leftText = `${settings.store_name || 'DP TECHNOLOGY'}  |  ${
      lang === 'sw' ? 'Imetengenezwa na' : 'Prepared by'
    }: ${staffName}`;
    doc.text(leftText, 14, pageH - 7.5);

    const pageText = lang === 'sw' ? `Ukurasa ${i} / ${totalPages}` : `Page ${i} / ${totalPages}`;
    doc.setFont('helvetica', 'bold');
    doc.text(pageText, pageW - 14, pageH - 7.5, { align: 'right' });
  }
}

function baseTableStyles() {
  return {
    styles: {
      font: 'helvetica' as const,
      fontSize: 8,
      cellPadding: 2.6,
      textColor: SLATE_700,
      lineColor: SLATE_200,
      lineWidth: 0.2,
      overflow: 'linebreak' as const,
    },
    headStyles: {
      fillColor: SLATE_900,
      textColor: [255, 255, 255] as [number, number, number],
      fontStyle: 'bold' as const,
      fontSize: 7.5,
      cellPadding: 3,
    },
    alternateRowStyles: {
      fillColor: SLATE_50,
    },
    footStyles: {
      fillColor: EMERALD_50,
      textColor: EMERALD_700,
      fontStyle: 'bold' as const,
      fontSize: 8,
      cellPadding: 2.8,
      lineColor: EMERALD_600,
      lineWidth: 0.3,
    },
    margin: { left: 14, right: 14, bottom: 18 },
  };
}

export function computeReportStats(
  data: PdfReportData,
  filter: ReportDateFilter,
  canViewCost: boolean
): Record<PdfReportType, ReportCardSummary> {
  const filteredSales = data.sales.filter((s) => matchesDateFilter(s.created_at, filter));
  const salesTotal = filteredSales.reduce(
    (sum, s) => sum + Math.max(0, Number(s.total_amount || 0) - Number(s.refunded_amount || 0)),
    0
  );

  const filteredProducts = data.products.filter((p) =>
    filter.mode === 'all' ? true : matchesDateFilter(p.created_at, filter)
  );
  const stockValue = filteredProducts.reduce(
    (sum, p) =>
      sum + Number(p.stock_quantity || 0) * Number(canViewCost ? p.buying_price || 0 : p.selling_price || 0),
    0
  );

  const filteredCustomers = data.customers.filter((c) =>
    filter.mode === 'all' ? true : matchesDateFilter(c.created_at, filter)
  );
  const customerDebtTotal = filteredCustomers.reduce((sum, c) => sum + Number(c.current_debt || 0), 0);

  const debtors = data.customers.filter((c) => Number(c.current_debt || 0) > 0);
  const totalOutstandingDebt = debtors.reduce((sum, c) => sum + Number(c.current_debt || 0), 0);
  const filteredRepayments = data.debtPayments.filter((dp) => matchesDateFilter(dp.created_at, filter));
  const totalRepaid = filteredRepayments.reduce((sum, dp) => sum + Number(dp.amount || 0), 0);

  const filteredExpenses = data.expenses.filter((e) =>
    matchesDateFilter(e.expense_date || e.created_at, filter)
  );
  const expensesTotal = filteredExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);

  const filteredPos = data.purchaseOrders.filter((po) =>
    matchesDateFilter(po.created_at || po.expected_date, filter)
  );
  const posTotal = filteredPos.reduce((sum, po) => sum + Number(po.total_cost || 0), 0);

  const netProfitApprox = salesTotal - expensesTotal;

  return {
    sales: { count: filteredSales.length, amount: salesTotal },
    inventory: { count: filteredProducts.length, amount: stockValue },
    customers: { count: filteredCustomers.length, amount: customerDebtTotal },
    debts: {
      count: debtors.length + filteredRepayments.length,
      amount: totalOutstandingDebt,
      secondaryNote: totalRepaid > 0 ? `+${formatMoney(totalRepaid, data.settings.currency_code)}` : undefined,
    },
    expenses: { count: filteredExpenses.length, amount: expensesTotal },
    purchasing: { count: filteredPos.length, amount: posTotal },
    financial_summary: {
      count: filteredSales.length + filteredExpenses.length,
      amount: netProfitApprox,
    },
  };
}

export function generatePdfReport(options: PdfGenerationOptions): { fileName: string; recordCount: number } {
  const { reportType, filter, lang, staffName, canViewCost, data } = options;
  const { settings } = data;
  const cur = settings.currency_code;
  const t = getDictionary(lang);
  const money = (v: number) => formatMoney(v, cur);

  const isLandscape =
    reportType === 'sales' ||
    reportType === 'inventory' ||
    reportType === 'debts' ||
    reportType === 'expenses' ||
    reportType === 'purchasing' ||
    reportType === 'customers';

  const doc = new jsPDF({
    orientation: isLandscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const periodLabel = formatPeriodLabel(filter, lang);
  let y = drawExecutiveHeader(doc, settings, getReportTitle(reportType, lang), periodLabel, lang);
  let recordCount = 0;

  const customerMap = new Map(data.customers.map((c) => [c.id, c]));
  const categoryMap = new Map(data.categories.map((c) => [c.id, c]));
  const supplierMap = new Map(data.suppliers.map((s) => [s.id, s]));
  const productMap = new Map(data.products.map((p) => [p.id, p]));
  const saleMap = new Map(data.sales.map((s) => [s.id, s]));

  if (reportType === 'sales') {
    const rows = data.sales
      .filter((s) => matchesDateFilter(s.created_at, filter))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    recordCount = rows.length;

    const gross = rows.reduce((s, r) => s + Number(r.total_amount || 0), 0);
    const paid = rows.reduce((s, r) => s + Number(r.amount_paid || 0), 0);
    const due = rows.reduce((s, r) => s + Number(r.balance_due || 0), 0);
    const refunds = rows.reduce((s, r) => s + Number(r.refunded_amount || 0), 0);

    y = drawKpiStrip(
      doc,
      [
        { label: lang === 'sw' ? 'Idadi ya Risiti' : 'Total Receipts', value: String(rows.length), accent: 'slate' },
        { label: lang === 'sw' ? 'Jumla ya Mauzo' : 'Gross Sales', value: money(gross), accent: 'emerald' },
        { label: lang === 'sw' ? 'Pesa Zilizokusanywa' : 'Collected', value: money(paid), accent: 'blue' },
        { label: lang === 'sw' ? 'Salio la Mkopo' : 'Balance Due', value: money(due), accent: due > 0 ? 'amber' : 'slate' },
        { label: lang === 'sw' ? 'Marejesho (Refunds)' : 'Refunds', value: money(refunds), accent: refunds > 0 ? 'red' : 'slate' },
      ],
      y
    );

    if (rows.length === 0) {
      drawEmptyNotice(doc, lang === 'sw' ? 'Hakuna mauzo katika kipindi hiki.' : 'No sales found for this period.', y);
    } else {
      const statusLabel = (s: string) => {
        if (lang === 'sw') {
          if (s === 'paid') return 'Imelipwa';
          if (s === 'partial') return 'Nusu Malipo';
          if (s === 'credit') return 'Mkopo';
          if (s === 'partial_refund') return 'Rejesho Nusu';
          if (s === 'refunded') return 'Imerudishwa';
        }
        return s.replace('_', ' ');
      };

      autoTable(doc, {
        ...baseTableStyles(),
        startY: y,
        head: [[
          lang === 'sw' ? 'Risiti #' : 'Receipt #',
          lang === 'sw' ? 'Tarehe' : 'Date',
          lang === 'sw' ? 'Mteja' : 'Customer',
          lang === 'sw' ? 'Muuzaji' : 'Staff',
          lang === 'sw' ? 'Njia' : 'Method',
          lang === 'sw' ? 'Hali' : 'Status',
          lang === 'sw' ? 'Jumla' : 'Total',
          lang === 'sw' ? 'Imelipwa' : 'Paid',
          lang === 'sw' ? 'Deni' : 'Balance',
        ]],
        body: rows.map((r) => [
          r.receipt_number,
          formatShortDate(r.created_at, lang),
          r.customer_id ? customerMap.get(r.customer_id)?.full_name || '-' : (lang === 'sw' ? 'Mteja wa Kawaida' : 'Walk-in'),
          r.staff_name || '-',
          getPaymentMethodLabel(r.payment_method, lang),
          statusLabel(r.payment_status),
          money(r.total_amount),
          money(r.amount_paid),
          money(r.balance_due),
        ]),
        foot: [[
          lang === 'sw' ? 'JUMLA' : 'TOTAL',
          `${rows.length}`,
          '', '', '', '',
          money(gross),
          money(paid),
          money(due),
        ]],
        columnStyles: {
          6: { halign: 'right' },
          7: { halign: 'right' },
          8: { halign: 'right' },
        },
      });
    }
  } else if (reportType === 'inventory') {
    const rows = data.products
      .filter((p) => (filter.mode === 'all' ? true : matchesDateFilter(p.created_at, filter)))
      .sort((a, b) => (lang === 'sw' ? a.name_sw : a.name_en).localeCompare(lang === 'sw' ? b.name_sw : b.name_en));
    recordCount = rows.length;

    const totalUnits = rows.reduce((s, p) => s + Number(p.stock_quantity || 0), 0);
    const lowCount = rows.filter((p) => p.stock_quantity <= p.reorder_level).length;
    const retailVal = rows.reduce((s, p) => s + Number(p.stock_quantity || 0) * Number(p.selling_price || 0), 0);
    const costVal = rows.reduce((s, p) => s + Number(p.stock_quantity || 0) * Number(p.buying_price || 0), 0);

    const kpis: KpiBox[] = [
      { label: lang === 'sw' ? 'Aina za Bidhaa' : 'Total SKUs', value: String(rows.length), accent: 'slate' },
      { label: lang === 'sw' ? 'Jumla ya Vipande' : 'Units in Stock', value: totalUnits.toLocaleString(), accent: 'blue' },
      { label: lang === 'sw' ? 'Bidhaa Chache / Zimeisha' : 'Low / Out of Stock', value: String(lowCount), accent: lowCount > 0 ? 'amber' : 'emerald' },
      { label: lang === 'sw' ? 'Thamani ya Mauzo' : 'Retail Value', value: money(retailVal), accent: 'emerald' },
    ];
    if (canViewCost) {
      kpis.push({ label: lang === 'sw' ? 'Thamani ya Mtaji' : 'Cost Valuation', value: money(costVal), accent: 'slate' });
    }
    y = drawKpiStrip(doc, kpis, y);

    if (rows.length === 0) {
      drawEmptyNotice(doc, lang === 'sw' ? 'Hakuna bidhaa katika kipindi hiki.' : 'No products found for this period.', y);
    } else {
      const head = [
        'SKU',
        lang === 'sw' ? 'Jina la Bidhaa' : 'Product Name',
        lang === 'sw' ? 'Kundi' : 'Category',
        lang === 'sw' ? 'Stoo' : 'Qty',
        lang === 'sw' ? 'Kipimo' : 'Unit',
        lang === 'sw' ? 'Kiwango' : 'Reorder',
        ...(canViewCost ? [lang === 'sw' ? 'Bei Kununua' : 'Buying'] : []),
        lang === 'sw' ? 'Bei Kuuza' : 'Selling',
        lang === 'sw' ? 'Thamani' : 'Value',
        lang === 'sw' ? 'Hali' : 'Status',
      ];

      const body = rows.map((p) => {
        const cat = categoryMap.get(p.category_id);
        const catLabel = cat ? (lang === 'sw' ? cat.name_sw : cat.name_en) : '-';
        const status =
          p.stock_quantity <= 0
            ? (lang === 'sw' ? 'Imekwisha' : 'Out of Stock')
            : p.stock_quantity <= p.reorder_level
              ? (lang === 'sw' ? 'Chache' : 'Low Stock')
              : (lang === 'sw' ? 'Inapatikana' : 'In Stock');
        return [
          p.sku,
          lang === 'sw' ? p.name_sw || p.name_en : p.name_en || p.name_sw,
          catLabel,
          String(p.stock_quantity),
          p.unit,
          String(p.reorder_level),
          ...(canViewCost ? [money(p.buying_price)] : []),
          money(p.selling_price),
          money(p.stock_quantity * p.selling_price),
          status,
        ];
      });

      const foot = [
        lang === 'sw' ? 'JUMLA' : 'TOTAL',
        `${rows.length}`,
        '',
        totalUnits.toLocaleString(),
        '',
        '',
        ...(canViewCost ? [money(costVal)] : []),
        '',
        money(retailVal),
        '',
      ];

      const colStyles: Record<number, { halign: 'right' }> = {
        3: { halign: 'right' },
        5: { halign: 'right' },
      };
      if (canViewCost) {
        colStyles[6] = { halign: 'right' };
        colStyles[7] = { halign: 'right' };
        colStyles[8] = { halign: 'right' };
      } else {
        colStyles[6] = { halign: 'right' };
        colStyles[7] = { halign: 'right' };
      }

      autoTable(doc, {
        ...baseTableStyles(),
        startY: y,
        head: [head],
        body,
        foot: [foot],
        columnStyles: colStyles,
      });
    }
  } else if (reportType === 'customers') {
    const rows = data.customers
      .filter((c) => (filter.mode === 'all' ? true : matchesDateFilter(c.created_at, filter)))
      .sort((a, b) => b.current_debt - a.current_debt || a.full_name.localeCompare(b.full_name));
    recordCount = rows.length;

    const withDebt = rows.filter((c) => c.current_debt > 0).length;
    const totalLimit = rows.reduce((s, c) => s + Number(c.credit_limit || 0), 0);
    const totalDebt = rows.reduce((s, c) => s + Number(c.current_debt || 0), 0);

    y = drawKpiStrip(
      doc,
      [
        { label: lang === 'sw' ? 'Jumla ya Wateja' : 'Total Customers', value: String(rows.length), accent: 'slate' },
        { label: lang === 'sw' ? 'Wenye Madeni' : 'With Debt', value: String(withDebt), accent: withDebt > 0 ? 'amber' : 'emerald' },
        { label: lang === 'sw' ? 'Jumla ya Ukomo' : 'Credit Limits', value: money(totalLimit), accent: 'blue' },
        { label: lang === 'sw' ? 'Jumla ya Madeni' : 'Outstanding Debt', value: money(totalDebt), accent: totalDebt > 0 ? 'red' : 'emerald' },
      ],
      y
    );

    if (rows.length === 0) {
      drawEmptyNotice(doc, lang === 'sw' ? 'Hakuna wateja katika kipindi hiki.' : 'No customers found for this period.', y);
    } else {
      autoTable(doc, {
        ...baseTableStyles(),
        startY: y,
        head: [[
          lang === 'sw' ? 'Jina Kamili' : 'Full Name',
          lang === 'sw' ? 'Simu' : 'Phone',
          lang === 'sw' ? 'Barua Pepe' : 'Email',
          lang === 'sw' ? 'Anwani' : 'Address',
          lang === 'sw' ? 'Ukomo wa Mkopo' : 'Credit Limit',
          lang === 'sw' ? 'Deni la Sasa' : 'Current Debt',
          lang === 'sw' ? 'Tarehe' : 'Joined',
        ]],
        body: rows.map((c) => [
          c.full_name,
          c.phone || '-',
          c.email || '-',
          c.address || '-',
          c.credit_limit > 0 ? money(c.credit_limit) : (lang === 'sw' ? 'Bila Ukomo' : 'Unlimited'),
          money(c.current_debt),
          formatShortDate(c.created_at, lang),
        ]),
        foot: [[
          lang === 'sw' ? 'JUMLA' : 'TOTAL',
          `${rows.length}`,
          '', '',
          money(totalLimit),
          money(totalDebt),
          '',
        ]],
        columnStyles: {
          4: { halign: 'right' },
          5: { halign: 'right' },
        },
      });
    }
  } else if (reportType === 'debts') {
    const debtors = data.customers
      .filter((c) => Number(c.current_debt || 0) > 0)
      .sort((a, b) => b.current_debt - a.current_debt);
    const repayments = data.debtPayments
      .filter((dp) => matchesDateFilter(dp.created_at, filter))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    const creditSales = data.sales
      .filter(
        (s) =>
          matchesDateFilter(s.created_at, filter) &&
          (Number(s.balance_due || 0) > 0 || s.payment_status === 'credit' || s.payment_status === 'partial')
      )
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    recordCount = debtors.length + repayments.length;

    const totalDebt = debtors.reduce((s, c) => s + Number(c.current_debt || 0), 0);
    const totalRepaid = repayments.reduce((s, dp) => s + Number(dp.amount || 0), 0);
    const totalCreditIssued = creditSales.reduce((s, r) => s + Number(r.balance_due || 0), 0);

    y = drawKpiStrip(
      doc,
      [
        { label: lang === 'sw' ? 'Wateja Wenye Deni' : 'Active Debtors', value: String(debtors.length), accent: 'amber' },
        { label: lang === 'sw' ? 'Jumla ya Madeni Sasa' : 'Current Debt Balance', value: money(totalDebt), accent: 'red' },
        { label: lang === 'sw' ? 'Malipo ya Awamu' : 'Repayments Received', value: money(totalRepaid), accent: 'emerald' },
        { label: lang === 'sw' ? 'Mikopo Mipya (Kipindi)' : 'New Credit Issued', value: money(totalCreditIssued), accent: 'blue' },
      ],
      y
    );

    // Section A: Current Outstanding Debtors
    y = drawSectionHeading(
      doc,
      lang === 'sw' ? 'A. Wateja Wenye Madeni Sasa' : 'A. Current Outstanding Customer Balances',
      y
    );
    if (debtors.length === 0) {
      y = drawEmptyNotice(doc, lang === 'sw' ? 'Hakuna mteja mwenye deni kwa sasa.' : 'No customers currently have debt.', y);
    } else {
      autoTable(doc, {
        ...baseTableStyles(),
        startY: y,
        head: [[
          lang === 'sw' ? 'Mteja' : 'Customer',
          lang === 'sw' ? 'Simu' : 'Phone',
          lang === 'sw' ? 'Ukomo wa Mkopo' : 'Credit Limit',
          lang === 'sw' ? 'Deni Linalodaiwa' : 'Outstanding Debt',
          lang === 'sw' ? 'Sehemu (%)' : 'Share (%)',
        ]],
        body: debtors.map((c) => [
          c.full_name,
          c.phone || '-',
          c.credit_limit > 0 ? money(c.credit_limit) : (lang === 'sw' ? 'Bila Ukomo' : 'Unlimited'),
          money(c.current_debt),
          totalDebt > 0 ? `${((c.current_debt / totalDebt) * 100).toFixed(1)}%` : '0%',
        ]),
        foot: [[
          lang === 'sw' ? 'JUMLA' : 'TOTAL',
          `${debtors.length}`,
          '',
          money(totalDebt),
          '100%',
        ]],
        columnStyles: {
          2: { halign: 'right' },
          3: { halign: 'right' },
          4: { halign: 'right' },
        },
      });
      y = getLastAutoTableY(doc, y) + 8;
    }

    // Section B: Repayments in selected period
    y = drawSectionHeading(
      doc,
      lang === 'sw' ? 'B. Historia ya Malipo ya Awamu' : 'B. Installment Debt Repayments',
      y
    );
    if (repayments.length === 0) {
      y = drawEmptyNotice(doc, lang === 'sw' ? 'Hakuna malipo ya madeni katika kipindi hiki.' : 'No debt repayments recorded in this period.', y);
    } else {
      autoTable(doc, {
        ...baseTableStyles(),
        startY: y,
        head: [[
          lang === 'sw' ? 'Tarehe' : 'Date',
          lang === 'sw' ? 'Mteja' : 'Customer',
          lang === 'sw' ? 'Risiti #' : 'Receipt #',
          lang === 'sw' ? 'Njia' : 'Method',
          lang === 'sw' ? 'Aliyepokea' : 'Received By',
          lang === 'sw' ? 'Maelezo' : 'Notes',
          lang === 'sw' ? 'Kiasi' : 'Amount',
        ]],
        body: repayments.map((dp) => [
          formatShortDate(dp.created_at, lang),
          customerMap.get(dp.customer_id)?.full_name || '-',
          dp.sale_id ? saleMap.get(dp.sale_id)?.receipt_number || '-' : '-',
          getPaymentMethodLabel(dp.payment_method, lang),
          dp.staff_name || '-',
          dp.notes || '-',
          money(dp.amount),
        ]),
        foot: [[
          lang === 'sw' ? 'JUMLA' : 'TOTAL',
          `${repayments.length}`,
          '', '', '', '',
          money(totalRepaid),
        ]],
        columnStyles: {
          6: { halign: 'right' },
        },
      });
      y = getLastAutoTableY(doc, y) + 8;
    }

    // Section C: Credit & Partial Sales in selected period
    y = drawSectionHeading(
      doc,
      lang === 'sw' ? 'C. Mauzo ya Mkopo na Nusu Malipo' : 'C. Credit & Partial-Payment Sales',
      y
    );
    if (creditSales.length === 0) {
      drawEmptyNotice(doc, lang === 'sw' ? 'Hakuna mauzo ya mkopo katika kipindi hiki.' : 'No credit or partial sales in this period.', y);
    } else {
      autoTable(doc, {
        ...baseTableStyles(),
        startY: y,
        head: [[
          lang === 'sw' ? 'Risiti #' : 'Receipt #',
          lang === 'sw' ? 'Tarehe' : 'Date',
          lang === 'sw' ? 'Mteja' : 'Customer',
          lang === 'sw' ? 'Jumla ya Oda' : 'Order Total',
          lang === 'sw' ? 'Imelipwa POS' : 'Paid at POS',
          lang === 'sw' ? 'Deni la Awali' : 'Initial Debt',
        ]],
        body: creditSales.map((s) => [
          s.receipt_number,
          formatShortDate(s.created_at, lang),
          s.customer_id ? customerMap.get(s.customer_id)?.full_name || '-' : '-',
          money(s.total_amount),
          money(s.amount_paid),
          money(s.balance_due),
        ]),
        foot: [[
          lang === 'sw' ? 'JUMLA' : 'TOTAL',
          `${creditSales.length}`,
          '',
          money(creditSales.reduce((acc, s) => acc + Number(s.total_amount || 0), 0)),
          money(creditSales.reduce((acc, s) => acc + Number(s.amount_paid || 0), 0)),
          money(totalCreditIssued),
        ]],
        columnStyles: {
          3: { halign: 'right' },
          4: { halign: 'right' },
          5: { halign: 'right' },
        },
      });
    }
  } else if (reportType === 'expenses') {
    const rows = data.expenses
      .filter((e) => matchesDateFilter(e.expense_date || e.created_at, filter))
      .sort((a, b) => (b.expense_date || b.created_at).localeCompare(a.expense_date || a.created_at));
    recordCount = rows.length;

    const totalSpend = rows.reduce((s, e) => s + Number(e.amount || 0), 0);
    const largest = rows.reduce((m, e) => Math.max(m, Number(e.amount || 0)), 0);
    const average = rows.length > 0 ? totalSpend / rows.length : 0;

    y = drawKpiStrip(
      doc,
      [
        { label: lang === 'sw' ? 'Idadi ya Matumizi' : 'Expense Entries', value: String(rows.length), accent: 'slate' },
        { label: lang === 'sw' ? 'Jumla ya Matumizi' : 'Total Spend', value: money(totalSpend), accent: 'red' },
        { label: lang === 'sw' ? 'Matumizi Makubwa' : 'Largest Entry', value: money(largest), accent: 'amber' },
        { label: lang === 'sw' ? 'Wastani' : 'Average Entry', value: money(average), accent: 'blue' },
      ],
      y
    );

    if (rows.length === 0) {
      drawEmptyNotice(doc, lang === 'sw' ? 'Hakuna matumizi katika kipindi hiki.' : 'No expenses found for this period.', y);
    } else {
      autoTable(doc, {
        ...baseTableStyles(),
        startY: y,
        head: [[
          lang === 'sw' ? 'Tarehe' : 'Date',
          lang === 'sw' ? 'Jina / Kundi' : 'Expense / Category',
          lang === 'sw' ? 'Maelezo' : 'Description',
          lang === 'sw' ? 'Njia' : 'Method',
          lang === 'sw' ? 'Simu Mpokeaji' : 'Recipient Phone',
          lang === 'sw' ? 'Aliyerekodi' : 'Recorded By',
          lang === 'sw' ? 'Kiasi' : 'Amount',
        ]],
        body: rows.map((e) => [
          formatShortDate(e.expense_date || e.created_at, lang),
          e.expense_name || t.expenses.categories[e.category] || e.category,
          e.description || '-',
          getPaymentMethodLabel(e.payment_method, lang),
          e.recipient_phone || '-',
          e.staff_name || '-',
          money(e.amount),
        ]),
        foot: [[
          lang === 'sw' ? 'JUMLA' : 'TOTAL',
          `${rows.length}`,
          '', '', '', '',
          money(totalSpend),
        ]],
        columnStyles: {
          6: { halign: 'right' },
        },
      });
    }
  } else if (reportType === 'purchasing') {
    const rows = data.purchaseOrders
      .filter((po) => matchesDateFilter(po.created_at || po.expected_date, filter))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    recordCount = rows.length;

    const totalCost = rows.reduce((s, po) => s + Number(po.total_cost || 0), 0);
    const orderedCount = rows.filter((po) => po.status === 'ordered').length;
    const receivedCount = rows.filter((po) => po.status === 'received').length;

    y = drawKpiStrip(
      doc,
      [
        { label: lang === 'sw' ? 'Jumla ya Maagizo' : 'Total Orders', value: String(rows.length), accent: 'slate' },
        { label: lang === 'sw' ? 'Yaliyoagizwa' : 'Pending / Ordered', value: String(orderedCount), accent: 'amber' },
        { label: lang === 'sw' ? 'Yaliyopokelewa' : 'Received', value: String(receivedCount), accent: 'emerald' },
        { label: lang === 'sw' ? 'Jumla ya Gharama' : 'Total PO Value', value: money(totalCost), accent: 'blue' },
      ],
      y
    );

    if (rows.length === 0) {
      drawEmptyNotice(doc, lang === 'sw' ? 'Hakuna maagizo ya bidhaa katika kipindi hiki.' : 'No purchase orders found for this period.', y);
    } else {
      autoTable(doc, {
        ...baseTableStyles(),
        startY: y,
        head: [[
          'PO #',
          lang === 'sw' ? 'Tarehe' : 'Date',
          lang === 'sw' ? 'Msambazaji' : 'Supplier',
          lang === 'sw' ? 'Bidhaa' : 'Product',
          lang === 'sw' ? 'Idadi' : 'Qty',
          lang === 'sw' ? 'Gharama Moja' : 'Unit Cost',
          lang === 'sw' ? 'Jumla' : 'Total Cost',
          lang === 'sw' ? 'Hali' : 'Status',
          lang === 'sw' ? 'Inatarajiwa' : 'Expected',
        ]],
        body: rows.map((po) => {
          const prod = productMap.get(po.product_id);
          const prodName = prod ? (lang === 'sw' ? prod.name_sw || prod.name_en : prod.name_en || prod.name_sw) : '-';
          return [
            po.po_number,
            formatShortDate(po.created_at, lang),
            supplierMap.get(po.supplier_id)?.name || '-',
            prodName,
            String(po.quantity),
            money(po.unit_cost),
            money(po.total_cost),
            t.purchasing.statuses[po.status] || po.status,
            formatShortDate(po.expected_date, lang),
          ];
        }),
        foot: [[
          lang === 'sw' ? 'JUMLA' : 'TOTAL',
          `${rows.length}`,
          '', '',
          String(rows.reduce((s, po) => s + Number(po.quantity || 0), 0)),
          '',
          money(totalCost),
          '', '',
        ]],
        columnStyles: {
          4: { halign: 'right' },
          5: { halign: 'right' },
          6: { halign: 'right' },
        },
      });
    }
  } else if (reportType === 'financial_summary') {
    const fSales = data.sales.filter((s) => matchesDateFilter(s.created_at, filter));
    const fExpenses = data.expenses.filter((e) => matchesDateFilter(e.expense_date || e.created_at, filter));
    const fRepayments = data.debtPayments.filter((dp) => matchesDateFilter(dp.created_at, filter));
    recordCount = fSales.length + fExpenses.length + fRepayments.length;

    const grossRevenue = fSales.reduce((s, r) => s + Number(r.total_amount || 0), 0);
    const totalRefunds = fSales.reduce((s, r) => s + Number(r.refunded_amount || 0), 0);
    const netRevenue = Math.max(0, grossRevenue - totalRefunds);
    const totalTax = fSales.reduce((s, r) => s + Number(r.tax_amount || 0), 0);
    const totalDiscounts = fSales.reduce((s, r) => s + Number(r.discount_amount || 0), 0);
    const totalExpenses = fExpenses.reduce((s, e) => s + Number(e.amount || 0), 0);
    const totalDebtCollected = fRepayments.reduce((s, dp) => s + Number(dp.amount || 0), 0);
    const totalCreditIssued = fSales.reduce((s, r) => s + Number(r.balance_due || 0), 0);

    // Estimate COGS using saleItems & product buying_price when cost access allowed
    let cogs = 0;
    if (canViewCost) {
      const fSaleIds = new Set(fSales.map((s) => s.id));
      for (const item of data.saleItems) {
        if (!fSaleIds.has(item.sale_id)) continue;
        const prod = productMap.get(item.product_id);
        const netQty = Math.max(0, Number(item.quantity || 0) - Number(item.returned_quantity || 0));
        cogs += netQty * Number(prod?.buying_price || 0);
      }
    }
    const grossProfit = canViewCost ? netRevenue - cogs : netRevenue;
    const netProfit = grossProfit - totalExpenses;

    y = drawKpiStrip(
      doc,
      [
        { label: lang === 'sw' ? 'Mapato Halisi' : 'Net Revenue', value: money(netRevenue), accent: 'emerald' },
        { label: lang === 'sw' ? 'Jumla ya Matumizi' : 'Expenses', value: money(totalExpenses), accent: 'red' },
        {
          label: lang === 'sw' ? (canViewCost ? 'Faida Halisi' : 'Ziada ya Fedha') : (canViewCost ? 'Net Profit' : 'Net Surplus'),
          value: money(netProfit),
          accent: netProfit >= 0 ? 'emerald' : 'red',
        },
        { label: lang === 'sw' ? 'Malipo ya Madeni' : 'Debt Collected', value: money(totalDebtCollected), accent: 'blue' },
      ],
      y
    );

    // Income statement table
    y = drawSectionHeading(doc, lang === 'sw' ? 'A. Taarifa ya Mapato na Matumizi' : 'A. Income & Expense Statement', y);
    const incomeBody: [string, string][] = [
      [lang === 'sw' ? 'Jumla ya Mauzo (Gross Sales)' : 'Gross Sales Revenue', money(grossRevenue)],
      [lang === 'sw' ? 'Punguzo Zilizotolewa (Discounts)' : 'Discounts Allowed', money(totalDiscounts)],
      [lang === 'sw' ? 'Marejesho (Refunds)' : 'Sales Returns & Refunds', `-${money(totalRefunds)}`],
      [lang === 'sw' ? 'Mapato Halisi (Net Revenue)' : 'Net Sales Revenue', money(netRevenue)],
      [lang === 'sw' ? 'Kodi ya VAT iliyokusanywa' : 'Estimated Tax / VAT Included', money(totalTax)],
    ];
    if (canViewCost) {
      incomeBody.push([lang === 'sw' ? 'Gharama za Bidhaa (COGS)' : 'Cost of Goods Sold (COGS)', `-${money(cogs)}`]);
      incomeBody.push([lang === 'sw' ? 'Faida ya Awali (Gross Profit)' : 'Gross Profit', money(grossProfit)]);
    }
    incomeBody.push([lang === 'sw' ? 'Matumizi ya Uendeshaji' : 'Operating Expenses', `-${money(totalExpenses)}`]);
    incomeBody.push([lang === 'sw' ? 'Mikopo Mipya Iliyotolewa' : 'New Credit Sales Issued', money(totalCreditIssued)]);
    incomeBody.push([lang === 'sw' ? 'Marejesho ya Madeni Yaliyokusanywa' : 'Debt Repayments Collected', money(totalDebtCollected)]);

    autoTable(doc, {
      ...baseTableStyles(),
      startY: y,
      head: [[lang === 'sw' ? 'Kipengele' : 'Line Item', lang === 'sw' ? 'Kiasi' : 'Amount']],
      body: incomeBody,
      foot: [[
        lang === 'sw' ? (canViewCost ? 'FAIDA HALISI (NET PROFIT)' : 'ZIADA HALISI') : (canViewCost ? 'NET PROFIT' : 'NET SURPLUS'),
        money(netProfit),
      ]],
      columnStyles: {
        1: { halign: 'right' },
      },
    });
    y = getLastAutoTableY(doc, y) + 8;

    // Payment method breakdown
    y = drawSectionHeading(doc, lang === 'sw' ? 'B. Mgawanyo wa Njia za Malipo (Mauzo)' : 'B. Sales Breakdown by Payment Method', y);
    const byMethod = new Map<PaymentMethod, { count: number; total: number }>();
    for (const s of fSales) {
      const prev = byMethod.get(s.payment_method) ?? { count: 0, total: 0 };
      byMethod.set(s.payment_method, { count: prev.count + 1, total: prev.total + Number(s.amount_paid || 0) });
    }
    const methodRows = Array.from(byMethod.entries());
    if (methodRows.length === 0) {
      y = drawEmptyNotice(doc, lang === 'sw' ? 'Hakuna miamala katika kipindi hiki.' : 'No sales transactions in this period.', y);
    } else {
      autoTable(doc, {
        ...baseTableStyles(),
        startY: y,
        head: [[lang === 'sw' ? 'Njia ya Malipo' : 'Payment Method', lang === 'sw' ? 'Idadi' : 'Orders', lang === 'sw' ? 'Imelipwa' : 'Collected']],
        body: methodRows.map(([m, info]) => [getPaymentMethodLabel(m, lang), String(info.count), money(info.total)]),
        columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' } },
      });
      y = getLastAutoTableY(doc, y) + 8;
    }

    // Expense breakdown by name/category
    y = drawSectionHeading(doc, lang === 'sw' ? 'C. Mgawanyo wa Matumizi' : 'C. Expense Breakdown', y);
    const byExp = new Map<string, { count: number; total: number }>();
    for (const e of fExpenses) {
      const key = e.expense_name || t.expenses.categories[e.category] || e.category;
      const prev = byExp.get(key) ?? { count: 0, total: 0 };
      byExp.set(key, { count: prev.count + 1, total: prev.total + Number(e.amount || 0) });
    }
    const expRows = Array.from(byExp.entries()).sort((a, b) => b[1].total - a[1].total);
    if (expRows.length === 0) {
      drawEmptyNotice(doc, lang === 'sw' ? 'Hakuna matumizi katika kipindi hiki.' : 'No expenses recorded in this period.', y);
    } else {
      autoTable(doc, {
        ...baseTableStyles(),
        startY: y,
        head: [[lang === 'sw' ? 'Aina ya Matumizi' : 'Expense Item', lang === 'sw' ? 'Idadi' : 'Entries', lang === 'sw' ? 'Kiasi' : 'Amount']],
        body: expRows.map(([label, info]) => [label, String(info.count), money(info.total)]),
        foot: [[lang === 'sw' ? 'JUMLA' : 'TOTAL', String(fExpenses.length), money(totalExpenses)]],
        columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' } },
      });
    }
  }

  applyFooters(doc, settings, staffName, lang);

  const fileName = `${sanitizeFileSegment(settings.store_name || 'DP-TECHNOLOGY')}_${getReportFileLabel(reportType, lang)}_${getPeriodFileSlug(filter)}.pdf`;
  doc.save(fileName);

  return { fileName, recordCount };
}
