import { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { getDictionary } from '../i18n/translations';
import { getRememberedEmail, setRememberedEmail } from '../services/realtimeSync';
import { Language, ThemeMode } from '../types/database';
import { checkPasswordStrength } from '../utils/security';
import { TetheredLoginButton } from './TetheredLoginButton';

interface AuthViewProps {
  lang: Language;
  theme: ThemeMode;
  storeName?: string;
  needsSetup?: boolean;
  defaultAdminEmail?: string;
  lockoutReason?: string | null;
  onToggleLang: (lang: Language) => void;
  onToggleTheme: () => void;
  onBackToWelcome?: () => void;
  onSignIn: (email: string, password: string) => Promise<void>;
  onSetupAdmin?: (input: { fullName: string; email: string; password: string }) => Promise<void>;
}

export function AuthView({
  lang,
  theme,
  storeName = 'DP TECHNOLOGY',
  needsSetup = false,
  defaultAdminEmail = '',
  lockoutReason,
  onToggleLang,
  onToggleTheme,
  onBackToWelcome,
  onSignIn,
  onSetupAdmin,
}: AuthViewProps) {
  const t = getDictionary(lang);
  const initialEmail = getRememberedEmail();

  const [fullName, setFullName] = useState('Super Admin');
  const [email, setEmail] = useState(needsSetup ? defaultAdminEmail : initialEmail);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberSession, setRememberSession] = useState(Boolean(initialEmail));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const strength = checkPasswordStrength(password);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (needsSetup && onSetupAdmin) {
      if (!strength.valid) {
        setError(t.auth.passwordStrengthTitle);
        return;
      }
      if (password !== confirmPassword) {
        setError(t.auth.passwordMismatch);
        return;
      }
      setLoading(true);
      try {
        await onSetupAdmin({ fullName: fullName.trim(), email: email.trim(), password });
        setRememberedEmail(email.trim());
      } catch (err) {
        setError(err instanceof Error ? err.message : t.common.errorGeneric);
      } finally {
        setLoading(false);
      }
      return;
    }

    setLoading(true);
    try {
      await onSignIn(email.trim(), password);
      if (rememberSession) {
        setRememberedEmail(email.trim());
      } else {
        setRememberedEmail(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t.auth.invalidCredentials);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Bar with instant EN / SW switcher & Theme toggle */}
      <header className="w-full px-4 sm:px-6 py-4 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800/80 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xs gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {onBackToWelcome && (
            <button
              type="button"
              onClick={onBackToWelcome}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t.welcome.backToWelcome}</span>
            </button>
          )}
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50 truncate">
              {storeName}
            </span>
            <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">·</span>
            <span className="text-xs text-slate-500 dark:text-slate-400 hidden md:inline truncate">
              {t.welcome.staffCardTitle}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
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
                className={`px-2.5 py-1 rounded-md text-xs font-semibold uppercase transition-colors whitespace-nowrap ${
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
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label={theme === 'dark' ? t.header.lightMode : t.header.darkMode}
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Split Enterprise Layout */}
      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left Editorial Retail Security Panel */}
          <div className="hidden lg:flex lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-900 text-slate-100 p-10 flex-col justify-between">
            <div className="space-y-5">
              <div className="inline-flex items-center gap-2 text-xs font-medium text-emerald-400">
                <ShieldCheck className="h-4 w-4" />
                <span>{t.brandSubtitle}</span>
              </div>
              <h2 className="text-3xl font-bold tracking-tight leading-tight text-white [text-wrap:balance]">
                {t.auth.brandPanelHeadline}
              </h2>
              <p className="text-sm text-slate-300 leading-relaxed">
                {t.auth.brandPanelSub}
              </p>
            </div>

            <div className="space-y-4 pt-8 border-t border-slate-800">
              <div className="grid grid-cols-2 gap-4 text-xs">
                <div className="space-y-1">
                  <div className="font-semibold text-white">{t.roles.admin}</div>
                  <div className="text-slate-400">{t.roles.accountant}</div>
                </div>
                <div className="space-y-1">
                  <div className="font-semibold text-white">{t.roles.inventory_registrar}</div>
                  <div className="text-slate-400">
                    {t.roles.cashier} · {t.roles.expense_recorder}
                  </div>
                </div>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                {t.auth.closedSystemNotice}
              </p>
            </div>
          </div>

          {/* Right Closed-Registration Login or First-Run Setup Card */}
          <div className="lg:col-span-6 rounded-[20px] border border-slate-200/90 dark:border-[#222230] bg-white dark:bg-[#14141c] p-7 sm:p-9 flex flex-col justify-between space-y-6 shadow-xl shadow-slate-900/5 dark:shadow-black/50 overflow-visible">
            <div className="space-y-5">
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  {needsSetup ? t.auth.setupTitle : t.welcome.loginCardTitle}
                </h1>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-[#8c8c9e] mt-1.5">
                  {needsSetup ? t.auth.setupSubtitle : t.welcome.loginCardSub}
                </p>
              </div>

              {lockoutReason && !error && !needsSetup && (
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/50 px-3.5 py-3 text-xs text-amber-800 dark:text-amber-300">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{lockoutReason}</span>
                </div>
              )}

              {error && (
                <div className="flex items-start gap-2.5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 px-3.5 py-3 text-xs text-red-700 dark:text-red-300">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {needsSetup && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      {t.auth.fullName}
                    </label>
                    <input
                      required
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#8c8c9e] mb-1.5">
                    {t.auth.email}
                  </label>
                  <input
                    required
                    type="email"
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.co.tz"
                    className="w-full rounded-[10px] border border-slate-200 dark:border-[#2a2a3d] bg-slate-50 dark:bg-[#1e1e2b] px-4 py-3 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#5c5c72] outline-none transition-colors focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#8c8c9e] mb-1.5">
                    {t.auth.password}
                  </label>
                  <div className="relative">
                    <input
                      required
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={needsSetup ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••"
                      className="w-full rounded-[10px] border border-slate-200 dark:border-[#2a2a3d] bg-slate-50 dark:bg-[#1e1e2b] pl-4 pr-11 py-3 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#5c5c72] outline-none transition-colors focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                      aria-label={showPassword ? t.auth.hidePassword : t.auth.showPassword}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {needsSetup && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        {t.auth.confirmPassword}
                      </label>
                      <input
                        required
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="••••••••••"
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                      />
                    </div>

                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-2">
                      <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        {t.auth.passwordStrengthTitle}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                        {[
                          { ok: strength.hasLength, label: t.auth.ruleLength },
                          { ok: strength.hasUpper, label: t.auth.ruleUpper },
                          { ok: strength.hasLower, label: t.auth.ruleLower },
                          { ok: strength.hasNumber, label: t.auth.ruleNumber },
                          { ok: strength.hasSymbol, label: t.auth.ruleSymbol },
                        ].map((rule) => (
                          <div
                            key={rule.label}
                            className={`flex items-center gap-1.5 ${
                              rule.ok
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <Check className={`h-3 w-3 shrink-0 ${rule.ok ? 'opacity-100' : 'opacity-30'}`} />
                            <span>{rule.label}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                )}

                {!needsSetup && (
                  <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rememberSession}
                      onChange={(e) => setRememberSession(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                    />
                    <span>{t.auth.rememberSession}</span>
                  </label>
                )}

                <div className="pt-1">
                  <TetheredLoginButton
                    isReady={
                      needsSetup
                        ? email.trim().length > 3 &&
                          fullName.trim().length > 1 &&
                          strength.valid &&
                          password === confirmPassword
                        : email.trim().length > 3 && password.trim().length > 3
                    }
                    loading={loading}
                    label={needsSetup ? t.auth.setupBtn : t.auth.signInBtn}
                    loadingLabel={needsSetup ? t.auth.settingUp : t.auth.signingIn}
                  />
                </div>
              </form>
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {t.auth.closedSystemNotice}
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
