import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { getDictionary } from '../i18n/translations';
import { Language } from '../types/database';

interface AccessDeniedViewProps {
  lang: Language;
  onReturn: () => void;
}

export function AccessDeniedView({ lang, onReturn }: AccessDeniedViewProps) {
  const t = getDictionary(lang);

  return (
    <div className="max-w-lg mx-auto my-16 rounded-xl border border-red-200 dark:border-red-900 bg-white dark:bg-slate-900 p-8 text-center space-y-4">
      <div className="mx-auto w-11 h-11 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 flex items-center justify-center text-red-600 dark:text-red-400">
        <ShieldAlert className="h-5 w-5" />
      </div>
      <h2 className="text-xl font-bold text-slate-900 dark:text-slate-50">
        {t.guard.accessDeniedTitle}
      </h2>
      <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
        {t.guard.accessDeniedDesc}
      </p>
      <div className="pt-2">
        <button
          type="button"
          onClick={onReturn}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-2 text-xs font-semibold hover:opacity-90 transition-opacity"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{t.guard.returnSafe}</span>
        </button>
      </div>
    </div>
  );
}
