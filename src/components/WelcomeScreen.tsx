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
import { OfflineIndicator, PWAInstallButton } from './PWAInstallBanner';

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
    <div className="min-h-screen flex flex-col bg-gradient-to-b from-slate-50 via-white to-emerald-50/40 dark:from-[#0d0d12] dark:via-[#0d0d12] dark:to-[#0f1716] text-slate-900 dark:text-slate-100 relative overflow-x-clip">
      {/* Subtle Ambient Accent Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 right-1/4 h-72 w-72 rounded-full bg-emerald-400/12 dark:bg-emerald-500/10 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-8 -left-16 h-64 w-64 rounded-full bg-teal-400/12 dark:bg-teal-500/10 blur-3xl"
      />

      {/* Compact Top Bar */}
      <header className="relative z-10 w-full border-b border-slate-200/80 dark:border-[#222230] bg-white/85 dark:bg-[#0d0d12]/80 backdrop-blur-md">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/logo.png"
              alt={storeName}
              className="h-8 w-8 rounded-lg object-cover shadow-xs shrink-0"
            />
            <span className="font-display text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-white truncate">
              {storeName}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <OfflineIndicator lang={lang} />
            <PWAInstallButton lang={lang} compact />
            <div
              className="inline-flex items-center rounded-lg border border-slate-200 dark:border-[#2a2a3d] bg-slate-50 dark:bg-[#14141c] p-0.5"
              role="group"
              aria-label="Language switcher"
            >
              {(['en', 'sw'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => onToggleLang(code)}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold uppercase transition-colors duration-200 whitespace-nowrap cursor-pointer ${
                    lang === code
                      ? 'bg-slate-900 text-white dark:bg-emerald-500 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onToggleTheme}
              className="rounded-lg border border-slate-200 dark:border-[#2a2a3d] bg-white dark:bg-[#14141c] p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1e1e2b] transition-colors duration-200 cursor-pointer"
              aria-label={theme === 'dark' ? t.header.lightMode : t.header.darkMode}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Compact Two-Portal Selector */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-xl space-y-6">
          <div className="text-center space-y-1.5">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
              {t.welcome.headline}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-[#8c8c9e]">
              {t.welcome.subheadline}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-stretch">
            {/* Box 1: System Operators */}
            <div className="group rounded-2xl border border-slate-800/70 dark:border-[#222230] bg-gradient-to-br from-slate-900 via-[#14141c] to-emerald-950/90 text-white p-5 flex flex-col justify-between gap-5 shadow-lg shadow-slate-900/15 dark:shadow-black/45 hover:border-emerald-500/50 hover:-translate-y-0.5 transition-all duration-200">
              <div className="space-y-3">
                <div className="h-10 w-10 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 flex items-center justify-center transition-transform duration-200 group-hover:scale-105">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div className="space-y-1">
                  <h2 className="font-display text-base font-bold tracking-tight text-white">
                    {t.welcome.staffCardTitle}
                  </h2>
                  <p className="text-xs text-slate-300/90 leading-snug">
                    {t.welcome.staffCardSubtitle}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onSelectStaff}
                className="group/btn w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-emerald-950/30 active:scale-[0.98] transition-all duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <span>{t.welcome.staffCardBtn}</span>
                <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover/btn:translate-x-0.5" />
              </button>
            </div>

            {/* Box 2: Customer Orders */}
            <div className="group rounded-2xl border border-sky-200/90 dark:border-sky-900/55 bg-gradient-to-br from-sky-50 via-blue-50/80 to-sky-100/65 dark:from-[#121c29] dark:via-[#111926] dark:to-[#132236] text-slate-900 dark:text-white p-5 flex flex-col justify-between gap-5 shadow-lg shadow-sky-900/5 dark:shadow-black/45 hover:border-sky-300 dark:hover:border-sky-500/50 hover:-translate-y-0.5 transition-all duration-200">
              <div className="space-y-3">
                <div className="h-10 w-10 rounded-xl bg-sky-500/12 dark:bg-sky-400/15 border border-sky-500/25 dark:border-sky-400/30 text-sky-700 dark:text-sky-300 flex items-center justify-center transition-transform duration-200 group-hover:scale-105">
                  <ShoppingBag className="h-5 w-5" />
                </div>
                <div className="space-y-1">
                  <h2 className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white">
                    {t.welcome.customerCardTitle}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-sky-100/70 leading-snug">
                    {t.welcome.customerCardSubtitle}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onSelectCustomer}
                className="group/btn w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-sky-900/15 active:scale-[0.98] transition-all duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              >
                <span>{t.welcome.customerCardBtn}</span>
                <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover/btn:translate-x-0.5" />
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* Quiet Footer */}
      <footer className="relative z-10 border-t border-slate-200/70 dark:border-[#222230] bg-white/60 dark:bg-[#0d0d12]/70">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-[11px] text-slate-500 dark:text-[#8c8c9e]">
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
