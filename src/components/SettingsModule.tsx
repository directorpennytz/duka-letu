import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
} from 'lucide-react';
import {
  DEFAULT_HOME_DELIVERY_FEE,
  SELCOM_ACCOUNT_NAME,
  SELCOM_LIPA_NUMBER,
  SELCOM_PAYMENT_INSTRUCTIONS,
} from '../constants/payment';
import { CURRENCY_CONFIG, getDictionary } from '../i18n/translations';
import { isSupabaseConfigured } from '../lib/supabase';
import {
  AuditLog,
  CurrencyCode,
  Language,
  ResetScopeKey,
  SecurityStatusSummary,
  StaffUser,
  StoreSettings,
} from '../types/database';
import { checkPasswordStrength } from '../utils/security';
import { DataResetArchivePanel } from './DataResetArchivePanel';
import { StaffVerifiedBadge } from './StaffVerifiedBadge';

interface SettingsModuleProps {
  lang: Language;
  settings: StoreSettings;
  auditLogs: AuditLog[];
  staffUsers?: StaffUser[];
  securityStatus?: SecurityStatusSummary | null;
  canManageSettings: boolean;
  canViewAudit: boolean;
  canChangePassword?: boolean;
  isSuperAdmin?: boolean;
  currentStaff?: StaffUser;
  resetCounts?: Record<ResetScopeKey, number>;
  onAfterDataReset?: () => Promise<void>;
  onSaveSettings: (settings: StoreSettings) => Promise<void>;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function SettingsModule({
  lang,
  settings,
  auditLogs,
  staffUsers = [],
  canManageSettings,
  canViewAudit,
  canChangePassword = true,
  isSuperAdmin = false,
  currentStaff,
  resetCounts,
  onAfterDataReset,
  onSaveSettings,
  onChangePassword,
  onNotify,
}: SettingsModuleProps) {
  const t = getDictionary(lang);

  const [activeTab, setActiveTab] = useState<'store' | 'security' | 'audit' | 'reset'>(
    canManageSettings ? 'store' : canChangePassword ? 'security' : 'audit'
  );
  const [form, setForm] = useState<StoreSettings>({
    ...settings,
    delivery_fee:
      Number(settings.delivery_fee ?? 0) > 0
        ? Number(settings.delivery_fee)
        : DEFAULT_HOME_DELIVERY_FEE,
    payment_instructions: SELCOM_PAYMENT_INSTRUCTIONS,
  });

  useEffect(() => {
    setForm({
      ...settings,
      delivery_fee:
        Number(settings.delivery_fee ?? 0) > 0
          ? Number(settings.delivery_fee)
          : DEFAULT_HOME_DELIVERY_FEE,
      payment_instructions: SELCOM_PAYMENT_INSTRUCTIONS,
    });
  }, [settings]);

  const [saving, setSaving] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPass, setShowCurrentPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [changingPass, setChangingPass] = useState(false);

  const strength = checkPasswordStrength(newPassword);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveSettings({
        ...form,
        delivery_fee:
          Number(form.delivery_fee ?? 0) > 0
            ? Number(form.delivery_fee)
            : DEFAULT_HOME_DELIVERY_FEE,
        payment_instructions: SELCOM_PAYMENT_INSTRUCTIONS,
      });
      onNotify('success', t.settings.settingsSaved);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!strength.valid) {
      onNotify('error', t.auth.passwordStrengthTitle);
      return;
    }
    if (newPassword !== confirmNewPassword) {
      onNotify('error', t.auth.passwordMismatch);
      return;
    }
    setChangingPass(true);
    try {
      await onChangePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      onNotify('success', t.settings.passwordUpdated);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setChangingPass(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          {t.settings.title}
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          {t.settings.subtitle}
        </p>
      </div>

      <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
        {canManageSettings && (
          <button
            type="button"
            onClick={() => setActiveTab('store')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'store'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {t.settings.tabStore}
          </button>
        )}
        {canChangePassword && (
          <button
            type="button"
            onClick={() => setActiveTab('security')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'security'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {t.settings.tabSecurity}
          </button>
        )}
        {canViewAudit && (
          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'audit'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {t.settings.tabAudit}
          </button>
        )}
        {isSuperAdmin && currentStaff && resetCounts && onAfterDataReset && (
          <button
            type="button"
            onClick={() => setActiveTab('reset')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'reset'
                ? 'bg-red-600 text-white'
                : 'text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30'
            }`}
          >
            {t.settings.tabReset}
          </button>
        )}
      </div>

      {activeTab === 'store' && canManageSettings && (
        <form
          onSubmit={handleSaveSettings}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 max-w-3xl"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">{t.settings.storeName}</label>
              <input
                required
                type="text"
                value={form.store_name}
                onChange={(e) => setForm({ ...form, store_name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{t.settings.storeTagline}</label>
              <input
                type="text"
                value={form.store_tagline}
                onChange={(e) => setForm({ ...form, store_tagline: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{t.settings.currency}</label>
              <select
                value={form.currency_code}
                onChange={(e) => setForm({ ...form, currency_code: e.target.value as CurrencyCode })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
              >
                {(Object.keys(CURRENCY_CONFIG) as CurrencyCode[]).map((code) => (
                  <option key={code} value={code}>
                    {lang === 'sw' ? CURRENCY_CONFIG[code].labelSw : CURRENCY_CONFIG[code].labelEn}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{t.settings.taxRate}</label>
              <input
                type="number"
                min={0}
                max={100}
                step="0.5"
                value={form.tax_rate}
                onChange={(e) => setForm({ ...form, tax_rate: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div className="sm:col-span-2 space-y-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4">
              <label className="inline-flex items-center gap-2.5 text-sm font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.tax_enabled}
                  onChange={(e) => setForm({ ...form, tax_enabled: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                />
                <span>{t.settings.taxEnabled}</span>
              </label>

              {form.tax_enabled && (
                <div className="pl-6 space-y-1">
                  <label className="inline-flex items-center gap-2.5 text-sm font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(form.tax_inclusive)}
                      onChange={(e) => setForm({ ...form, tax_inclusive: e.target.checked })}
                      className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                    />
                    <span>{t.settings.taxInclusive}</span>
                  </label>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t.settings.taxInclusiveHint}
                  </p>
                </div>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                {t.settings.idleLockMinutes}
              </label>
              <input
                type="number"
                min={5}
                max={120}
                value={form.idle_lock_minutes ?? 15}
                onChange={(e) =>
                  setForm({
                    ...form,
                    idle_lock_minutes: Math.min(120, Math.max(5, Number(e.target.value) || 15)),
                  })
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{t.settings.phone}</label>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{t.settings.tinNumber}</label>
              <input
                type="text"
                value={form.tin_number}
                onChange={(e) => setForm({ ...form, tin_number: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">{t.settings.address}</label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">{t.settings.receiptHeader}</label>
              <input
                type="text"
                value={form.receipt_header}
                onChange={(e) => setForm({ ...form, receipt_header: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{t.settings.receiptFooterEn}</label>
              <textarea
                rows={2}
                value={form.receipt_footer_en}
                onChange={(e) => setForm({ ...form, receipt_footer_en: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{t.settings.receiptFooterSw}</label>
              <textarea
                rows={2}
                value={form.receipt_footer_sw}
                onChange={(e) => setForm({ ...form, receipt_footer_sw: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                {t.settings.deliveryFee} ({form.currency_code})
              </label>
              <input
                type="number"
                min={0}
                max={10000000}
                step="any"
                value={form.delivery_fee ?? DEFAULT_HOME_DELIVERY_FEE}
                onChange={(e) =>
                  setForm({
                    ...form,
                    delivery_fee: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums"
              />
              <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-1">
                {t.settings.deliveryFeeHint}
              </p>
            </div>
            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium mb-1">
                <Lock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>{t.settings.paymentInstructions}</span>
              </label>
              <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 px-3.5 py-2.5 text-xs space-y-1">
                <div className="font-semibold text-emerald-900 dark:text-emerald-200">
                  Selcom Lipa Namba: <span className="font-mono font-bold tracking-wide">{SELCOM_LIPA_NUMBER}</span>
                </div>
                <div className="text-emerald-800 dark:text-emerald-300">
                  {lang === 'sw' ? 'Jina' : 'Name'}: <span className="font-semibold">{SELCOM_ACCOUNT_NAME}</span>
                </div>
                <p className="text-[11px] text-emerald-700/90 dark:text-emerald-300/80 pt-0.5">
                  {t.settings.paymentLockedHint}
                </p>
              </div>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
            >
              {t.settings.saveSettings}
            </button>
          </div>
        </form>
      )}

      {activeTab === 'security' && (
        <div className="space-y-6 max-w-4xl">
          {canChangePassword && (
            <form
              onSubmit={handlePasswordSubmit}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 max-w-xl"
            >
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {t.settings.changePasswordTitle}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {t.settings.changePasswordSub}
                </p>
              </div>

              <div className="space-y-4">
                {!isSupabaseConfigured && (
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      {t.settings.currentPassword}
                    </label>
                    <div className="relative">
                      <input
                        required
                        type={showCurrentPass ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-3 pr-9 py-2 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCurrentPass((p) => !p)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        aria-label={showCurrentPass ? t.auth.hidePassword : t.auth.showPassword}
                      >
                        {showCurrentPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium mb-1">
                    {t.settings.newPassword}
                  </label>
                  <div className="relative">
                    <input
                      required
                      type={showNewPass ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-3 pr-9 py-2 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPass((p) => !p)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      aria-label={showNewPass ? t.auth.hidePassword : t.auth.showPassword}
                    >
                      {showNewPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">
                    {t.settings.confirmNewPassword}
                  </label>
                  <input
                    required
                    type={showNewPass ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                  {confirmNewPassword && newPassword !== confirmNewPassword && (
                    <p className="text-xs text-red-600 dark:text-red-400 mt-1">
                      {t.auth.passwordMismatch}
                    </p>
                  )}
                </div>

                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 space-y-2">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {t.auth.passwordStrengthTitle}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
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
                            ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        <span>{rule.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={changingPass || !strength.valid || newPassword !== confirmNewPassword}
                  className="rounded-lg bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors"
                >
                  {t.settings.updatePasswordBtn}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {activeTab === 'audit' && canViewAudit && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">{t.settings.auditTime}</th>
                  <th className="py-3 px-4">{t.settings.auditUser}</th>
                  <th className="py-3 px-4">{t.settings.auditAction}</th>
                  <th className="py-3 px-4">{t.settings.auditEntity}</th>
                  <th className="py-3 px-4">{t.settings.auditDetails}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                      {new Date(log.created_at).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100">
                      <span className="inline-flex items-center gap-1">
                        <span>{log.staff_name}</span>
                        <StaffVerifiedBadge
                          role={staffUsers.find((s) => s.id === log.staff_id)?.role ?? 'cashier'}
                          size="xs"
                        />
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-emerald-700 dark:text-emerald-400">
                      {log.action}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">
                      {log.entity_type}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 dark:text-slate-300">
                      {log.details}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'reset' &&
        isSuperAdmin &&
        currentStaff &&
        resetCounts &&
        onAfterDataReset && (
          <DataResetArchivePanel
            lang={lang}
            currentStaff={currentStaff}
            counts={resetCounts}
            onAfterChange={onAfterDataReset}
            onNotify={onNotify}
          />
        )}
    </div>
  );
}
