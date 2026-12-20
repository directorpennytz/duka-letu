import { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Edit2,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  getRoleLabel,
  getRoleTemplatePermissions,
  PERMISSION_CATALOG,
  PermissionDefinition,
  ROLE_DEFINITIONS,
  ROLE_ORDER,
} from '../auth/permissions';
import { getDictionary } from '../i18n/translations';
import { StaffVerifiedBadge } from './StaffVerifiedBadge';
import {
  Language,
  OnlinePresenceEntry,
  PermissionKey,
  StaffRole,
  StaffUser,
  StoreSettings,
} from '../types/database';
import { checkPasswordStrength } from '../utils/security';

interface UserManagementModuleProps {
  lang: Language;
  settings: StoreSettings;
  staffUsers: StaffUser[];
  currentStaff: StaffUser;
  onlineUsers: OnlinePresenceEntry[];
  firebaseMode?: boolean;
  canManageUsers: boolean;
  canManageRoles: boolean;
  onSaveUser: (input: {
    id?: string;
    full_name: string;
    email: string;
    phone: string;
    role: StaffRole;
    is_active: boolean;
    permissions: PermissionKey[];
    password?: string;
  }) => Promise<void>;
  onToggleStatus: (user: StaffUser, nextActive: boolean) => Promise<void>;
  onResetPassword: (user: StaffUser, newPassword: string) => Promise<void>;
  onDeleteUser: (user: StaffUser) => Promise<void>;
  onSaveRoleTemplates: (templates: Record<StaffRole, PermissionKey[]>) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const PERM_GROUPS: PermissionDefinition['group'][] = [
  'pos',
  'inventory',
  'expenses',
  'finance',
  'admin',
];

function randomIndex(max: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % max;
}

function generateTempPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%^&*';
  const all = upper + lower + digits + symbols;

  const chars = [
    upper[randomIndex(upper.length)],
    lower[randomIndex(lower.length)],
    digits[randomIndex(digits.length)],
    symbols[randomIndex(symbols.length)],
  ];
  while (chars.length < 12) {
    chars.push(all[randomIndex(all.length)]);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

export function UserManagementModule({
  lang,
  settings,
  staffUsers,
  currentStaff,
  onlineUsers,
  firebaseMode = false,
  canManageUsers,
  canManageRoles,
  onSaveUser,
  onToggleStatus,
  onResetPassword,
  onDeleteUser,
  onSaveRoleTemplates,
  onNotify,
}: UserManagementModuleProps) {
  const t = getDictionary(lang);
  const isAdminActor = currentStaff.role === 'admin' && currentStaff.is_active;

  const [activeTab, setActiveTab] = useState<'directory' | 'roles'>(
    canManageUsers ? 'directory' : 'roles'
  );
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | StaffRole>('all');

  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<StaffUser | null>(null);
  const [showPass, setShowPass] = useState(false);
  const [saving, setSaving] = useState(false);

  const [resetModalUser, setResetModalUser] = useState<StaffUser | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');

  const [form, setForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    role: 'cashier' as StaffRole,
    is_active: true,
    password: '',
    permissions: getRoleTemplatePermissions('cashier', settings),
  });

  const [roleMatrix, setRoleMatrix] = useState<Record<StaffRole, PermissionKey[]>>(() => ({
    admin: getRoleTemplatePermissions('admin', settings),
    accountant: getRoleTemplatePermissions('accountant', settings),
    inventory_registrar: getRoleTemplatePermissions('inventory_registrar', settings),
    cashier: getRoleTemplatePermissions('cashier', settings),
    expense_recorder: getRoleTemplatePermissions('expense_recorder', settings),
  }));

  useEffect(() => {
    setRoleMatrix({
      admin: getRoleTemplatePermissions('admin', settings),
      accountant: getRoleTemplatePermissions('accountant', settings),
      inventory_registrar: getRoleTemplatePermissions('inventory_registrar', settings),
      cashier: getRoleTemplatePermissions('cashier', settings),
      expense_recorder: getRoleTemplatePermissions('expense_recorder', settings),
    });
  }, [settings]);

  const onlineUserIds = useMemo(
    () => new Set(onlineUsers.map((entry) => entry.userId)),
    [onlineUsers]
  );

  const stats = useMemo(() => {
    const total = staffUsers.length;
    const active = staffUsers.filter((u) => u.is_active).length;
    const suspended = total - active;
    const online = onlineUserIds.size;
    return { total, active, suspended, online };
  }, [staffUsers, onlineUserIds]);

  const filteredStaff = useMemo(() => {
    const q = query.trim().toLowerCase();
    return staffUsers.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.full_name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.phone.toLowerCase().includes(q)
      );
    });
  }, [staffUsers, query, roleFilter]);

  const openRegisterModal = () => {
    setEditingUser(null);
    setShowPass(false);
    setForm({
      full_name: '',
      email: '',
      phone: '',
      role: 'cashier',
      is_active: true,
      password: generateTempPassword(),
      permissions: [...getRoleTemplatePermissions('cashier', settings)],
    });
    setUserModalOpen(true);
  };

  const openEditModal = (user: StaffUser) => {
    setEditingUser(user);
    setShowPass(false);
    setForm({
      full_name: user.full_name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      is_active: user.is_active,
      password: '',
      permissions:
        Array.isArray(user.permissions) && user.permissions.length > 0
          ? [...user.permissions]
          : [...getRoleTemplatePermissions(user.role, settings)],
    });
    setUserModalOpen(true);
  };

  const handleRoleChangeInForm = (nextRole: StaffRole) => {
    setForm((prev) => ({
      ...prev,
      role: nextRole,
      permissions: [...getRoleTemplatePermissions(nextRole, settings)],
    }));
  };

  const toggleFormPermission = (perm: PermissionKey) => {
    setForm((prev) => {
      const exists = prev.permissions.includes(perm);
      return {
        ...prev,
        permissions: exists
          ? prev.permissions.filter((p) => p !== perm)
          : [...prev.permissions, perm],
      };
    });
  };

  const handleSubmitUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.full_name.trim() || !form.email.trim()) return;
    const trimmedPassword = form.password.trim();
    if (!editingUser && !trimmedPassword) return;
    if ((!firebaseMode || !editingUser) && trimmedPassword && !checkPasswordStrength(trimmedPassword).valid) {
      onNotify('error', t.auth.passwordStrengthTitle);
      return;
    }
    setSaving(true);
    try {
      await onSaveUser({
        id: editingUser?.id,
        full_name: form.full_name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        role: form.role,
        is_active: form.is_active,
        permissions: form.permissions,
        ...(trimmedPassword ? { password: trimmedPassword } : {}),
      });
      setUserModalOpen(false);
      onNotify('success', t.users.userSaved);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleUserStatus = async (user: StaffUser) => {
    if (user.id === currentStaff.id && user.is_active) {
      onNotify('error', t.users.cannotSuspendSelf);
      return;
    }
    try {
      await onToggleStatus(user, !user.is_active);
      onNotify('info', user.is_active ? t.users.userSuspended : t.users.userActivated);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    }
  };

  const handleConfirmResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdminActor) {
      onNotify('error', t.auth.adminOnlyPasswordControl);
      return;
    }
    if (!resetModalUser) return;
    if (firebaseMode) {
      setSaving(true);
      try {
        await onResetPassword(resetModalUser, '');
        setResetModalUser(null);
        setResetPasswordValue('');
        onNotify('success', t.auth.resetPasswordEmailSent);
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
      } finally {
        setSaving(false);
      }
      return;
    }
    const trimmed = resetPasswordValue.trim();
    if (!trimmed) return;
    if (!checkPasswordStrength(trimmed).valid) {
      onNotify('error', t.auth.passwordStrengthTitle);
      return;
    }
    setSaving(true);
    try {
      await onResetPassword(resetModalUser, trimmed);
      setResetModalUser(null);
      setResetPasswordValue('');
      onNotify('success', t.users.passwordResetSuccess);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (user: StaffUser) => {
    if (user.is_protected) {
      onNotify('error', t.users.cannotDeleteProtected);
      return;
    }
    try {
      await onDeleteUser(user);
      onNotify('success', t.users.userDeleted);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    }
  };

  const toggleMatrixPermission = (role: StaffRole, perm: PermissionKey) => {
    if (role === 'admin' && (perm === 'users.manage' || perm === 'roles.manage')) {
      return; // Keep Admin locked with user & role control
    }
    setRoleMatrix((prev) => {
      const current = prev[role] ?? [];
      const exists = current.includes(perm);
      return {
        ...prev,
        [role]: exists ? current.filter((p) => p !== perm) : [...current, perm],
      };
    });
  };

  const handleSaveMatrix = async () => {
    setSaving(true);
    try {
      await onSaveRoleTemplates(roleMatrix);
      onNotify('success', t.users.roleTemplatesSaved);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : t.common.errorGeneric);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            {t.users.title}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {t.users.subtitle}
          </p>
        </div>

        {canManageUsers && activeTab === 'directory' && (
          <button
            type="button"
            onClick={openRegisterModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors self-start whitespace-nowrap"
          >
            <UserPlus className="h-4 w-4" />
            <span>{t.users.registerUser}</span>
          </button>
        )}

        {canManageRoles && activeTab === 'roles' && (
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveMatrix}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors self-start whitespace-nowrap"
          >
            <ShieldCheck className="h-4 w-4" />
            <span>{t.users.saveRoleTemplates}</span>
          </button>
        )}
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t.users.totalStaff}
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
            {stats.total}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t.users.activeAccounts}
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-2">
            {stats.active}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t.users.suspendedAccounts}
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-red-600 dark:text-red-400 mt-2">
            {stats.suspended}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t.users.onlineNow}
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
            {stats.online}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
        {canManageUsers && (
          <button
            type="button"
            onClick={() => setActiveTab('directory')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'directory'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {t.users.tabDirectory}
          </button>
        )}
        {canManageRoles && (
          <button
            type="button"
            onClick={() => setActiveTab('roles')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'roles'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {t.users.tabRoles}
          </button>
        )}
      </div>

      {/* TAB 1: Staff Directory */}
      {activeTab === 'directory' && canManageUsers && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.users.searchPlaceholder}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-4 py-2 text-sm"
              />
            </div>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'all' | StaffRole)}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
            >
              <option value="all">{t.users.allRoles}</option>
              {ROLE_ORDER.map((r) => (
                <option key={r} value={r}>
                  {getRoleLabel(r, lang)}
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">{t.users.fullName}</th>
                    <th className="py-3 px-4">{t.users.email}</th>
                    <th className="py-3 px-4">{t.users.roleAssignment}</th>
                    <th className="py-3 px-4">{t.users.accountStatus}</th>
                    <th className="py-3 px-4">{t.users.lastLogin}</th>
                    <th className="py-3 px-4 text-right">{t.inventory.actions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {filteredStaff.map((user) => {
                    const isOnline = onlineUserIds.has(user.id);
                    const permCount = user.permissions?.length ?? getRoleTemplatePermissions(user.role, settings).length;
                    return (
                      <tr key={user.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4">
                          <div className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                            <span>{user.full_name}</span>
                            <StaffVerifiedBadge role={user.role} size="xs" />
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {user.is_protected ? t.users.protectedAdmin : `${permCount} ${t.users.permissionsCount}`}
                            {isOnline ? ` · ${t.header.activeOnline}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono text-xs text-slate-800 dark:text-slate-200">
                            {user.email}
                          </div>
                          {user.phone && (
                            <div className="font-mono text-xs text-slate-500 dark:text-slate-400">
                              {user.phone}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {getRoleLabel(user.role, lang)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {user.is_active ? (
                            <span className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>{t.users.statusActive}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium bg-red-50 text-red-700 border border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-900">
                              <Ban className="h-3.5 w-3.5" />
                              <span>{t.users.statusSuspended}</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {user.last_login_at
                            ? new Intl.DateTimeFormat(lang === 'sw' ? 'sw-TZ' : 'en-GB', {
                                dateStyle: 'short',
                                timeStyle: 'short',
                              }).format(new Date(user.last_login_at))
                            : t.users.neverLoggedIn}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditModal(user)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                              title={t.users.editUser}
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                              <span className="hidden xl:inline">{t.common.edit}</span>
                            </button>
                            {isAdminActor && (
                              <button
                                type="button"
                                onClick={() => {
                                  setResetModalUser(user);
                                  setResetPasswordValue(firebaseMode ? '' : generateTempPassword());
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                                title={t.users.resetPassword}
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {!user.is_protected && (
                              <button
                                type="button"
                                onClick={() => handleToggleUserStatus(user)}
                                className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                                  user.is_active
                                    ? 'border-amber-200 text-amber-800 bg-amber-50 hover:bg-amber-100 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300'
                                    : 'border-emerald-200 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                                }`}
                                title={user.is_active ? t.users.suspendUser : t.users.activateUser}
                              >
                                {user.is_active ? (
                                  <>
                                    <Ban className="h-3.5 w-3.5" />
                                    <span>{t.users.suspendUser}</span>
                                  </>
                                ) : (
                                  <>
                                    <UserCheck className="h-3.5 w-3.5" />
                                    <span>{t.users.activateUser}</span>
                                  </>
                                )}
                              </button>
                            )}
                            {!user.is_protected && (
                              <button
                                type="button"
                                onClick={() => handleDelete(user)}
                                className="inline-flex items-center justify-center rounded-md p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                                title={t.users.deleteUser}
                                aria-label={t.users.deleteUser}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Roles & Permissions Directory */}
      {activeTab === 'roles' && canManageRoles && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {ROLE_ORDER.map((roleId) => {
              const def = ROLE_DEFINITIONS[roleId];
              const count = (roleMatrix[roleId] ?? []).length;
              return (
                <div
                  key={roleId}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                        {lang === 'sw' ? def.titleSw : def.titleEn}
                      </h3>
                      <span className="text-xs font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {count}/{PERMISSION_CATALOG.length}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">
                      {lang === 'sw' ? def.summarySw : def.summaryEn}
                    </p>
                  </div>
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                    {lang === 'sw' ? def.titleEn : def.titleSw} · {count} {t.users.permissionsCount}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.users.rolesMatrixTitle}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {t.users.rolesMatrixSub}
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4 min-w-[240px]">Permission</th>
                    {ROLE_ORDER.map((r) => (
                      <th key={r} className="py-3 px-3 text-center whitespace-nowrap">
                        {getRoleLabel(r, lang)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {PERMISSION_CATALOG.map((perm) => (
                    <tr key={perm.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {lang === 'sw' ? perm.labelSw : perm.labelEn}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {lang === 'sw' ? perm.descSw : perm.descEn}
                        </div>
                      </td>
                      {ROLE_ORDER.map((r) => {
                        const checked = (roleMatrix[r] ?? []).includes(perm.key);
                        const locked =
                          r === 'admin' &&
                          (perm.key === 'users.manage' || perm.key === 'roles.manage');
                        return (
                          <td key={r} className="py-2.5 px-3 text-center">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={locked}
                              onChange={() => toggleMatrixPermission(r, perm.key)}
                              className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600 disabled:opacity-50 cursor-pointer"
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Register / Edit User Modal */}
      {userModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {editingUser ? t.users.editUser : t.users.registerUser}
              </h3>
              <button
                type="button"
                onClick={() => setUserModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitUser} className="p-5 space-y-5 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">{t.users.fullName}</label>
                  <input
                    required
                    type="text"
                    value={form.full_name}
                    onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">{t.users.email}</label>
                  <input
                    required
                    type="email"
                    disabled={Boolean(editingUser?.is_protected)}
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">{t.users.phone}</label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
                {(!firebaseMode || !editingUser) && (
                  <div>
                    <label className="block text-xs font-medium mb-1">{t.users.tempPassword}</label>
                    <div className="flex items-center gap-1.5">
                      <div className="relative flex-1">
                        <input
                          required={!editingUser}
                          type={showPass ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={form.password}
                          onChange={(e) => setForm({ ...form, password: e.target.value })}
                          placeholder={editingUser ? '••••••••' : ''}
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-3 pr-8 py-2 text-sm font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPass((p) => !p)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        >
                          {showPass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setForm({ ...form, password: generateTempPassword() });
                          setShowPass(true);
                        }}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        {t.users.generatePassword}
                      </button>
                    </div>
                    {form.password.trim() && !checkPasswordStrength(form.password.trim()).valid && (
                      <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-1">
                        {t.auth.ruleLength} · {t.auth.ruleUpper} · {t.auth.ruleNumber} · {t.auth.ruleSymbol}
                      </p>
                    )}
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium mb-1">{t.users.roleAssignment}</label>
                  <select
                    disabled={Boolean(editingUser?.is_protected)}
                    value={form.role}
                    onChange={(e) => handleRoleChangeInForm(e.target.value as StaffRole)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
                  >
                    {ROLE_ORDER.map((r) => (
                      <option key={r} value={r}>
                        {getRoleLabel(r, lang)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">{t.users.accountStatus}</label>
                  <select
                    disabled={Boolean(editingUser?.is_protected)}
                    value={form.is_active ? 'active' : 'suspended'}
                    onChange={(e) => setForm({ ...form, is_active: e.target.value === 'active' })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
                  >
                    <option value="active">{t.users.statusActive}</option>
                    <option value="suspended">{t.users.statusSuspended}</option>
                  </select>
                </div>
              </div>

              {/* Role Summary Preview */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 text-xs space-y-1">
                <div className="font-semibold text-slate-800 dark:text-slate-200">
                  {t.users.rolePreview}: {getRoleLabel(form.role, lang)}
                </div>
                <p className="text-slate-600 dark:text-slate-400">
                  {lang === 'sw'
                    ? ROLE_DEFINITIONS[form.role].summarySw
                    : ROLE_DEFINITIONS[form.role].summaryEn}
                </p>
              </div>

              {/* Granular Permission Overrides */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {t.users.granularOverrides}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {t.users.granularHint}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        permissions: [...getRoleTemplatePermissions(prev.role, settings)],
                      }))
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>{t.users.resetToRoleDefault}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {PERM_GROUPS.map((group) => {
                    const items = PERMISSION_CATALOG.filter((p) => p.group === group);
                    return (
                      <div
                        key={group}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2"
                      >
                        <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 border-b border-slate-100 dark:border-slate-800 pb-1.5">
                          {t.users.permGroups[group]}
                        </div>
                        <div className="space-y-1.5">
                          {items.map((perm) => {
                            const checked = form.permissions.includes(perm.key);
                            return (
                              <label
                                key={perm.key}
                                className="flex items-start gap-2 text-xs cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleFormPermission(perm.key)}
                                  className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                                />
                                <span className="text-slate-700 dark:text-slate-300 leading-tight">
                                  {lang === 'sw' ? perm.labelSw : perm.labelEn}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setUserModalOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {t.users.saveUser}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal (Admin Only) */}
      {isAdminActor && resetModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold">
                {t.users.resetPassword} · {resetModalUser.full_name}
              </h3>
              <button type="button" onClick={() => setResetModalUser(null)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleConfirmResetPassword} className="p-5 space-y-4">
              {firebaseMode ? (
                <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
                  <p>{t.auth.sendResetEmailNote}</p>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100">
                    {resetModalUser.email}
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium mb-1">{t.users.newPasswordLabel}</label>
                  <div className="flex items-center gap-2">
                    <input
                      required
                      type="text"
                      value={resetPasswordValue}
                      onChange={(e) => setResetPasswordValue(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setResetPasswordValue(generateTempPassword())}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium"
                    >
                      {t.users.generatePassword}
                    </button>
                  </div>
                  {resetPasswordValue.trim() && !checkPasswordStrength(resetPasswordValue.trim()).valid && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-1">
                      {t.auth.ruleLength} · {t.auth.ruleUpper} · {t.auth.ruleNumber} · {t.auth.ruleSymbol}
                    </p>
                  )}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResetModalUser(null)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white"
                >
                  {firebaseMode ? t.auth.sendResetEmailBtn : t.users.confirmResetPassword}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
