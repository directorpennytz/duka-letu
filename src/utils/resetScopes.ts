import { ArchiveCollectionName, ResetScopeKey } from '../types/database';

export const ALL_RESET_SCOPES: ResetScopeKey[] = [
  'sales',
  'orders',
  'expenses',
  'customers',
  'inventory',
  'purchasing',
  'member_sms',
  'audit_logs',
];

export const RESET_SCOPE_COLLECTIONS: Record<ResetScopeKey, ArchiveCollectionName[]> = {
  sales: ['sales', 'sale_items', 'sale_returns', 'cash_shifts'],
  orders: ['customer_orders', 'order_messages'],
  expenses: ['expenses'],
  customers: ['customers', 'debt_payments'],
  inventory: ['categories', 'suppliers', 'products', 'storefront_products', 'product_images'],
  purchasing: ['purchase_orders'],
  member_sms: ['member_sms_threads', 'member_sms_messages'],
  audit_logs: ['audit_logs'],
};

/**
 * Restore order puts parent collections before child collections so cross-document
 * references (e.g. sale_items -> sales) remain valid during restore.
 */
export const ARCHIVE_RESTORE_ORDER: ArchiveCollectionName[] = [
  'categories',
  'suppliers',
  'products',
  'storefront_products',
  'product_images',
  'customers',
  'sales',
  'sale_items',
  'sale_returns',
  'cash_shifts',
  'debt_payments',
  'purchase_orders',
  'expenses',
  'customer_orders',
  'order_messages',
  'member_sms_threads',
  'member_sms_messages',
  'audit_logs',
];

export function resolveCollectionsForScopes(scopes: ResetScopeKey[]): ArchiveCollectionName[] {
  const unique = new Set<ArchiveCollectionName>();
  for (const scope of scopes) {
    const cols = RESET_SCOPE_COLLECTIONS[scope];
    if (cols) {
      for (const c of cols) unique.add(c);
    }
  }
  return ARCHIVE_RESTORE_ORDER.filter((c) => unique.has(c));
}

/**
 * Splits an array of JSON-serializable records into bounded string chunks so every
 * Firestore archive chunk stays comfortably below the 1 MiB document size limit.
 */
export function chunkRecordsForArchive(
  records: Record<string, unknown>[],
  maxBytes = 480000,
  maxItems = 250
): Array<{ recordCount: number; payloadJson: string }> {
  const chunks: Array<{ recordCount: number; payloadJson: string }> = [];
  if (records.length === 0) return chunks;

  let current: Record<string, unknown>[] = [];
  let currentSize = 2; // "[]"

  for (const rec of records) {
    const serialized = JSON.stringify(rec);
    const entrySize = serialized.length + (current.length > 0 ? 1 : 0);
    if (
      current.length > 0 &&
      (current.length >= maxItems || currentSize + entrySize > maxBytes)
    ) {
      chunks.push({
        recordCount: current.length,
        payloadJson: JSON.stringify(current),
      });
      current = [rec];
      currentSize = 2 + serialized.length;
    } else {
      current.push(rec);
      currentSize += entrySize;
    }
  }

  if (current.length > 0) {
    chunks.push({
      recordCount: current.length,
      payloadJson: JSON.stringify(current),
    });
  }

  return chunks;
}

/**
 * Triggers a safe browser download of an archive JSON file.
 */
export function downloadJsonFile(filename: string, payload: unknown): void {
  const safeName = `${filename.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'archive'}.json`;
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
