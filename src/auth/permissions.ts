import { AppModule, Language, PermissionKey, StaffRole, StaffUser, StoreSettings } from '../types/database';

export interface PermissionDefinition {
  key: PermissionKey;
  group: 'pos' | 'inventory' | 'expenses' | 'finance' | 'admin';
  labelEn: string;
  labelSw: string;
  descEn: string;
  descSw: string;
}

export const PERMISSION_CATALOG: PermissionDefinition[] = [
  {
    key: 'pos.sell',
    group: 'pos',
    labelEn: 'Process POS Sales',
    labelSw: 'Kufanya Mauzo (POS)',
    descEn: 'Ring up products, select payment method, and print receipts.',
    descSw: 'Kuchagua bidhaa, kupokea malipo, na kutoa risiti.',
  },
  {
    key: 'pos.discount',
    group: 'pos',
    labelEn: 'Apply Discounts',
    labelSw: 'Kutoa Punguzo la Bei',
    descEn: 'Apply item-level or order-level price discounts at checkout.',
    descSw: 'Kuweka punguzo kwa bidhaa moja au oda nzima.',
  },
  {
    key: 'pos.void',
    group: 'pos',
    labelEn: 'Void / Delete Sales',
    labelSw: 'Kufuta au Kubatilisha Mauzo',
    descEn: 'Void completed transactions or adjust historical sales.',
    descSw: 'Kufuta miamala ya mauzo iliyokamilika.',
  },
  {
    key: 'sales.view',
    group: 'pos',
    labelEn: 'View Sales Ledger',
    labelSw: 'Kuona Historia ya Mauzo',
    descEn: 'Access full sales history and reprint past customer receipts.',
    descSw: 'Kuona rekodi za mauzo yaliyopita na kuchapisha risiti upya.',
  },
  {
    key: 'inventory.view',
    group: 'inventory',
    labelEn: 'View Inventory & Alerts',
    labelSw: 'Kuona Stoo na Tahadhari',
    descEn: 'Browse product catalog, stock counts, and low-stock alerts.',
    descSw: 'Kuona orodha ya bidhaa, idadi stoo, na tahadhari za kuagiza.',
  },
  {
    key: 'inventory.create',
    group: 'inventory',
    labelEn: 'Register Products & Categories',
    labelSw: 'Kusajili Bidhaa na Makundi',
    descEn: 'Add new products, barcodes, categories, and suppliers.',
    descSw: 'Kuongeza bidhaa mpya, msimbo (barcode), makundi, na wasambazaji.',
  },
  {
    key: 'inventory.edit',
    group: 'inventory',
    labelEn: 'Edit Stock & Pricing',
    labelSw: 'Kuhariri Stoo na Bei',
    descEn: 'Update product quantities, selling prices, or delete catalog items.',
    descSw: 'Kubadili idadi ya stoo, bei za kuuza, au kuondoa bidhaa.',
  },
  {
    key: 'inventory.view_cost',
    group: 'inventory',
    labelEn: 'View Buying Costs',
    labelSw: 'Kuona Bei za Ununuzi',
    descEn: 'View wholesale buying prices and inventory cost valuations.',
    descSw: 'Kuona bei za kununulia na thamani ya mtaji stoo.',
  },
  {
    key: 'purchasing.manage',
    group: 'inventory',
    labelEn: 'Purchase Orders & Restocks',
    labelSw: 'Maagizo ya Bidhaa (PO)',
    descEn: 'Issue supplier purchase orders and receive incoming deliveries.',
    descSw: 'Kutoa maagizo kwa wasambazaji na kupokea mizigo stoo.',
  },
  {
    key: 'expenses.create',
    group: 'expenses',
    labelEn: 'Log Business Expenses',
    labelSw: 'Kurekodi Matumizi',
    descEn: 'Record daily operational expenses (rent, utilities, transport).',
    descSw: 'Kurekodi gharama za uendeshaji za kila siku.',
  },
  {
    key: 'expenses.view_all',
    group: 'expenses',
    labelEn: 'View & Delete Expenses',
    labelSw: 'Kuona na Kufuta Matumizi',
    descEn: 'Review full expense ledger, summaries, and delete entries.',
    descSw: 'Kuona daftari lote la matumizi na kufuta rekodi.',
  },
  {
    key: 'finance.view_profit',
    group: 'finance',
    labelEn: 'View Net Profit & Analytics',
    labelSw: 'Kuona Faida Halisi na Chati',
    descEn: 'View Revenue vs. Expenses charts, Net Profit, and margin KPIs.',
    descSw: 'Kuona chati za Mapato dhidi ya Matumizi na Faida Halisi.',
  },
  {
    key: 'finance.reports',
    group: 'finance',
    labelEn: 'Export Financial Reports',
    labelSw: 'Kupakua Ripoti za Fedha',
    descEn: 'Export sales CSV ledgers, tax breakdowns, and financial summaries.',
    descSw: 'Kupakua ripoti za mauzo (CSV), kodi, na muhtasari wa fedha.',
  },
  {
    key: 'customers.manage',
    group: 'finance',
    labelEn: 'Customers & Credit Ledger',
    labelSw: 'Wateja na Madeni',
    descEn: 'Register customers, manage credit limits, and record repayments.',
    descSw: 'Kusajili wateja, kuweka ukomo wa mikopo, na kupokea marejesho.',
  },
  {
    key: 'orders.manage',
    group: 'pos',
    labelEn: 'Manage Customer Orders',
    labelSw: 'Kusimamia Oda za Wateja',
    descEn: 'Receive live delivery order alerts, review items, and update order status.',
    descSw: 'Kupokea taarifa za oda mpya, kukagua bidhaa, na kubadili hali ya oda.',
  },
  {
    key: 'customers.chat',
    group: 'pos',
    labelEn: 'Live Chat with Customers',
    labelSw: 'Kuchati na Wateja',
    descEn: 'Send and receive real-time chat messages with customers on their orders.',
    descSw: 'Kutuma na kupokea ujumbe wa papo kwa papo na wateja kuhusu oda zao.',
  },
  {
    key: 'users.manage',
    group: 'admin',
    labelEn: 'Manage Staff Accounts',
    labelSw: 'Kusimamia Watumiaji',
    descEn: 'Register staff, reset passwords, suspend/block accounts, and set permissions.',
    descSw: 'Kusajili wafanyakazi, kubadili nenosiri, na kusimamisha akaunti.',
  },
  {
    key: 'roles.manage',
    group: 'admin',
    labelEn: 'Configure Roles Matrix',
    labelSw: 'Kusanidi Majukumu',
    descEn: 'Customize default permission templates for each system role.',
    descSw: 'Kuboresha ruhusa za msingi kwa kila wadhifa wa mfumo.',
  },
  {
    key: 'settings.manage',
    group: 'admin',
    labelEn: 'Store & Cloud Settings',
    labelSw: 'Mipangilio ya Duka',
    descEn: 'Configure currency, VAT rate, receipt headers, and Supabase schema.',
    descSw: 'Kuweka sarafu, kodi ya VAT, risiti, na muunganisho wa wingu.',
  },
  {
    key: 'audit.view',
    group: 'admin',
    labelEn: 'View Security Audit Logs',
    labelSw: 'Kuona Kumbukumbu za Ukaguzi',
    descEn: 'Inspect staff actions, permission updates, and blocked attempts.',
    descSw: 'Kukagua matukio yote ya watumiaji na mabadiliko ya ruhusa.',
  },
];

export const ALL_PERMISSIONS: PermissionKey[] = PERMISSION_CATALOG.map((p) => p.key);

export interface RoleDefinition {
  id: StaffRole;
  titleEn: string;
  titleSw: string;
  summaryEn: string;
  summarySw: string;
  defaultPermissions: PermissionKey[];
}

export const ROLE_DEFINITIONS: Record<StaffRole, RoleDefinition> = {
  admin: {
    id: 'admin',
    titleEn: 'Admin',
    titleSw: 'Msimamizi Mkuu',
    summaryEn:
      'Full system control: registers and suspends staff, configures roles & permissions, manages store settings, profits, audit logs, and all operations.',
    summarySw:
      'Udhibiti kamili wa mfumo: husajili na kusimamisha watumiaji, husanidi majukumu na ruhusa, mipangilio ya duka, faida, na kumbukumbu za ukaguzi.',
    defaultPermissions: [...ALL_PERMISSIONS],
  },
  accountant: {
    id: 'accountant',
    titleEn: 'Accountant',
    titleSw: 'Muhasibu',
    summaryEn:
      'Monitors sales ledgers, expenses, customer debts & repayments, supplier purchase orders, tax reports, and net profit analytics.',
    summarySw:
      'Hufuatilia mauzo, matumizi, madeni ya wateja na marejesho, maagizo ya wasambazaji, ripoti za kodi, na uchambuzi wa faida halisi.',
    defaultPermissions: [
      'sales.view',
      'inventory.view',
      'inventory.view_cost',
      'purchasing.manage',
      'expenses.create',
      'expenses.view_all',
      'finance.view_profit',
      'finance.reports',
      'customers.manage',
      'orders.manage',
      'customers.chat',
      'audit.view',
    ],
  },
  inventory_registrar: {
    id: 'inventory_registrar',
    titleEn: 'Inventory Registrar',
    titleSw: 'Msajili wa Bidhaa',
    summaryEn:
      'Registers new products, updates barcodes, categories, and stock quantities, receives supplier deliveries, and monitors low-stock alerts.',
    summarySw:
      'Husajili bidhaa mpya, huhariri msimbo (barcode), makundi, na idadi ya stoo, hupokea mizigo na kufuatilia tahadhari za stoo.',
    defaultPermissions: [
      'inventory.view',
      'inventory.create',
      'inventory.edit',
      'inventory.view_cost',
      'purchasing.manage',
    ],
  },
  cashier: {
    id: 'cashier',
    titleEn: 'Salesperson / Cashier',
    titleSw: 'Muuzaji / Keshia',
    summaryEn:
      'Operates the POS terminal, processes customer sales and discounts, prints receipts, and manages customer credit accounts as permitted.',
    summarySw:
      'Huendesha kituo cha mauzo (POS), hukamilisha mauzo na punguzo, huchapisha risiti, na kusajili wateja au mauzo ya mkopo.',
    defaultPermissions: [
      'pos.sell',
      'pos.discount',
      'sales.view',
      'inventory.view',
      'customers.manage',
      'orders.manage',
      'customers.chat',
    ],
  },
  expense_recorder: {
    id: 'expense_recorder',
    titleEn: 'Expense Recorder',
    titleSw: 'Mrekodi wa Matumizi',
    summaryEn:
      'Logs daily operational shop expenses (rent, utilities, transport, supplies) and reviews expense logs without admin or user controls.',
    summarySw:
      'Hurekodi gharama za uendeshaji za kila siku (pango, umeme, usafiri) na kuona muhtasari wa matumizi bila mipangilio ya mfumo.',
    defaultPermissions: [
      'expenses.create',
      'expenses.view_all',
    ],
  },
};

export const ROLE_ORDER: StaffRole[] = [
  'admin',
  'accountant',
  'inventory_registrar',
  'cashier',
  'expense_recorder',
];

export function getRoleTemplatePermissions(
  role: StaffRole,
  settings?: StoreSettings
): PermissionKey[] {
  if (role === 'admin') {
    return [...ALL_PERMISSIONS];
  }
  const custom = settings?.role_permissions?.[role];
  if (Array.isArray(custom)) {
    return custom;
  }
  return ROLE_DEFINITIONS[role]?.defaultPermissions ?? [];
}

export function resolveUserPermissions(
  user: StaffUser | null | undefined,
  settings?: StoreSettings
): Set<PermissionKey> {
  if (!user || !user.is_active) return new Set<PermissionKey>();
  if (user.role === 'admin') {
    return new Set<PermissionKey>(ALL_PERMISSIONS);
  }
  const perms =
    Array.isArray(user.permissions) && user.permissions.length > 0
      ? user.permissions
      : getRoleTemplatePermissions(user.role, settings);
  return new Set<PermissionKey>(perms);
}

export function hasPermission(
  user: StaffUser | null | undefined,
  permission: PermissionKey,
  settings?: StoreSettings
): boolean {
  return resolveUserPermissions(user, settings).has(permission);
}

export function canAccessModule(
  user: StaffUser | null | undefined,
  module: AppModule,
  settings?: StoreSettings
): boolean {
  const perms = resolveUserPermissions(user, settings);
  if (perms.size === 0) return false;

  switch (module) {
    case 'dashboard':
      // Every active authenticated role sees a role-tailored overview
      return true;
    case 'pos':
      return perms.has('pos.sell');
    case 'sales':
      return perms.has('sales.view') || perms.has('finance.reports');
    case 'orders':
      return perms.has('orders.manage') || perms.has('customers.chat');
    case 'inventory':
      return perms.has('inventory.view') || perms.has('inventory.create') || perms.has('inventory.edit');
    case 'customers':
      return perms.has('customers.manage');
    case 'expenses':
      return perms.has('expenses.create') || perms.has('expenses.view_all');
    case 'purchasing':
      return perms.has('purchasing.manage');
    case 'users':
      return perms.has('users.manage') || perms.has('roles.manage');
    case 'settings':
      return perms.has('settings.manage') || perms.has('audit.view');
    case 'downloads':
      return (
        perms.has('finance.reports') ||
        perms.has('sales.view') ||
        perms.has('inventory.view') ||
        perms.has('inventory.create') ||
        perms.has('inventory.edit') ||
        perms.has('customers.manage') ||
        perms.has('expenses.view_all') ||
        perms.has('expenses.create') ||
        perms.has('purchasing.manage') ||
        perms.has('finance.view_profit') ||
        perms.has('settings.manage')
      );
    case 'profile':
      return true;
    case 'members_sms':
      return true;
    default:
      return false;
  }
}

export function getDefaultModuleForUser(
  user: StaffUser | null | undefined,
  settings?: StoreSettings
): AppModule {
  const perms = resolveUserPermissions(user, settings);
  if (perms.has('finance.view_profit') || perms.has('users.manage')) return 'dashboard';
  if (perms.has('pos.sell')) return 'pos';
  if (perms.has('inventory.create') || perms.has('inventory.edit')) return 'inventory';
  if (perms.has('expenses.create') || perms.has('expenses.view_all')) return 'expenses';
  return 'dashboard';
}

export function getRoleLabel(role: StaffRole, lang: Language): string {
  const def = ROLE_DEFINITIONS[role];
  if (!def) return role;
  return lang === 'sw' ? def.titleSw : def.titleEn;
}
