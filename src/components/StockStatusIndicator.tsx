import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import { getDictionary } from '../i18n/translations';
import { Language } from '../types/database';

interface StockStatusIndicatorProps {
  stockQuantity: number;
  reorderLevel: number;
  lang: Language;
}

export function StockStatusIndicator({
  stockQuantity,
  reorderLevel,
  lang,
}: StockStatusIndicatorProps) {
  const t = getDictionary(lang).pos;

  if (stockQuantity <= 0) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium bg-red-50 text-red-700 border border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-900 whitespace-nowrap">
        <XCircle className="h-3.5 w-3.5 shrink-0" />
        <span>{t.outOfStock}</span>
      </span>
    );
  }

  if (stockQuantity <= reorderLevel) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900 whitespace-nowrap">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span>{t.lowStock}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900 whitespace-nowrap">
      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
      <span>{t.inStock}</span>
    </span>
  );
}
