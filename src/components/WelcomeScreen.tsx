import {
  ArrowRight,
  MapPin,
  Moon,
  Phone,
  ShieldCheck,
  ShoppingBag,
  Sun,
} from 'lucide-react';
import { getDictionary } from '../i18n/translations';
import { Language, StorefrontInfo, ThemeMode } from '../types/database';

interface WelcomeScreenProps {
  lang: Language;
  theme: ThemeMode;
  storefront: StorefrontInfo | null;
  onToggleLang: (lang: Language) => void;
  onToggleTheme: () => void;
  onSelectStaff: () => void;
  onSelectCustomer: () => void;
}

export function WelcomeScreen({
  lang,
  theme,
  storefront,
  onToggleLang,
  onToggleTheme,
  onSelectStaff,
  onSelectCustomer,
}: WelcomeScreenProps) {
  const t = getDictionary(lang);
  const storeName = storefront?.store_name?.trim() || 'DP TECHNOLOGY';

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-b from-slate-50 via-white to-emerald-50/35 dark:from-slate-950 dark:via-slate-950 dark:to-emerald-950/20 text-slate-900 dark:text-slate-100">
      {/* Compact Top Bar */}
      <header className="w-full border-b border-slate-200/80 dark:border-slate-800/80 bg-white/85 dark:bg-slate-900/85 backdrop-blur-xs">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-700 text-white flex items-center justify-center font-display font-bold text-xs shadow-xs shrink-0">
              {storeName.slice(0, 2).toUpperCase()}
            </div>
            <span className="font-display text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-slate-50 truncate">
              {storeName}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div
              className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5"
              role="group"
              aria-label="Language switcher"
            >
              {(['en', 'sw'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => onToggleLang(code)}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold uppercase transition-colors duration-200 whitespace-nowrap ${
                    lang === code
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onToggleTheme}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-200"
              aria-label={theme === 'dark' ? t.header.lightMode : t.header.darkMode}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Compact Two-Portal Welcome */}
      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-xl space-y-6">
          <div className="text-center space-y-1.5">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              {t.welcome.headline}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              {t.welcome.subheadline}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-stretch">
            {/* Portal 1: Staff (Rich Forest-Navy Surface) */}
            <div className="group rounded-2xl border border-emerald-800/40 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950 text-slate-100 p-4 sm:p-5 flex flex-col justify-between gap-5 shadow-md shadow-slate-900/15 hover:shadow-lg hover:shadow-emerald-950/25 hover:-translate-y-0.5 transition-all duration-300 ease-out">
              <div className="space-y-3">
                <div className="h-9 w-9 rounded-lg bg-emerald-400/15 border border-emerald-400/30 text-emerald-300 flex items-center justify-center transition-transform duration-300 ease-out group-hover:scale-105">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div className="space-y-1">
                  <h2 className="font-display text-base font-bold tracking-tight text-white">
                    {t.welcome.staffCardTitle}
                  </h2>
                  <p className="text-xs text-slate-300/95 leading-snug">
                    {t.welcome.staffCardSubtitle}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onSelectStaff}
                className="group/btn relative overflow-hidden w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm shadow-emerald-950/30 hover:shadow-md hover:shadow-emerald-500/25 active:scale-[0.98] transition-all duration-300 ease-out cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-400/60 focus:ring-offset-2 focus:ring-offset-slate-900"
              >
                <span className="relative z-10">{t.welcome.staffCardBtn}</span>
                <ArrowRight className="relative z-10 h-4 w-4 transition-transform duration-300 ease-out group-hover/btn:translate-x-1" />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 -translate-x-full group-hover/btn:translate-x-full transition-transform duration-700 ease-out bg-gradient-to-r from-transparent via-white/25 to-transparent"
                />
              </button>
            </div>

            {/* Portal 2: Customers (Soft Mint-Teal Surface) */}
            <div className="group rounded-2xl border border-teal-200/80 dark:border-teal-800/60 bg-gradient-to-br from-white via-emerald-50/45 to-teal-50/80 dark:from-slate-900 dark:via-slate-900 dark:to-teal-950/55 text-slate-900 dark:text-slate-100 p-4 sm:p-5 flex flex-col justify-between gap-5 shadow-md shadow-teal-900/5 hover:shadow-lg hover:shadow-teal-500/15 hover:border-teal-300 dark:hover:border-teal-700 hover:-translate-y-0.5 transition-all duration-300 ease-out">
              <div className="space-y-3">
                <div className="h-9 w-9 rounded-lg bg-teal-600/10 dark:bg-teal-400/15 border border-teal-600/20 dark:border-teal-400/30 text-teal-700 dark:text-teal-300 flex items-center justify-center transition-transform duration-300 ease-out group-hover:scale-105">
                  <ShoppingBag className="h-4 w-4" />
                </div>
                <div className="space-y-1">
                  <h2 className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-50">
                    {t.welcome.customerCardTitle}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-snug">
                    {t.welcome.customerCardSubtitle}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onSelectCustomer}
                className="group/btn relative overflow-hidden w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-teal-700 to-emerald-700 hover:from-teal-600 hover:to-emerald-600 dark:from-teal-600 dark:to-emerald-600 dark:hover:from-teal-500 dark:hover:to-emerald-500 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm shadow-teal-900/15 hover:shadow-md hover:shadow-teal-600/25 active:scale-[0.98] transition-all duration-300 ease-out cursor-pointer focus:outline-none focus:ring-2 focus:ring-teal-500/50 focus:ring-offset-2 dark:focus:ring-offset-slate-900"
              >
                <span className="relative z-10">{t.welcome.customerCardBtn}</span>
                <ArrowRight className="relative z-10 h-4 w-4 transition-transform duration-300 ease-out group-hover/btn:translate-x-1" />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 -translate-x-full group-hover/btn:translate-x-full transition-transform duration-700 ease-out bg-gradient-to-r from-transparent via-white/25 to-transparent"
                />
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200/70 dark:border-slate-800/70 bg-white/60 dark:bg-slate-950/60">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <span>{t.welcome.secureNote}</span>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {storefront?.phone && (
              <span className="inline-flex items-center gap-1">
                <Phone className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                {storefront.phone}
              </span>
            )}
            {storefront?.address && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                {storefront.address}
              </span>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
