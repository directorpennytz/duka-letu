import { useState } from 'react';
import { Download, Share, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { getDictionary } from '../i18n/translations';
import { Language } from '../types/database';

interface PWAInstallButtonProps {
  lang: Language;
  compact?: boolean;
}

export function PWAInstallButton({ lang, compact = false }: PWAInstallButtonProps) {
  const { canInstall, hasNativePrompt, isIosSafari, promptInstall } = usePWAInstall();
  const [iosHelpOpen, setIosHelpOpen] = useState(false);
  const t = getDictionary(lang);

  if (!canInstall) return null;

  const handleClick = async () => {
    if (hasNativePrompt) {
      await promptInstall();
    } else if (isIosSafari) {
      setIosHelpOpen(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors whitespace-nowrap shrink-0"
        title={t.pwa.installTitle}
        aria-label={t.pwa.installBtn}
      >
        <Download className="h-3.5 w-3.5" />
        <span className={compact ? 'hidden sm:inline' : ''}>{t.pwa.installBtn}</span>
      </button>

      {iosHelpOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          onClick={() => setIosHelpOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t.pwa.installTitle}
            className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <img
                  src="/logo.png"
                  alt="DP TECHNOLOGY"
                  className="h-10 w-10 rounded-xl object-cover shadow-xs shrink-0"
                />
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {t.pwa.installTitle}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t.pwa.installSub}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIosHelpOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label={t.common.close}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 text-xs text-slate-700 dark:text-slate-200">
              <Share className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>{t.pwa.iosHint}</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

interface OfflineIndicatorProps {
  lang: Language;
}

export function OfflineIndicator({ lang }: OfflineIndicatorProps) {
  const { isOnline } = usePWAInstall();
  const t = getDictionary(lang);

  if (isOnline) return null;

  return (
    <div
      role="status"
      title={t.pwa.offlineBanner}
      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-200 whitespace-nowrap shrink-0"
    >
      <WifiOff className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
      <span className="hidden sm:inline">{t.pwa.offlineBadge}</span>
    </div>
  );
}
