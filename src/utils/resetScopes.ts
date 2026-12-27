import { ArchiveCollectionName, DataArchiveFull, ResetScopeKey } from '../types/database';
import { sanitizeFilename, toSafeCsvCell } from './security';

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
  const safeName = `${sanitizeFilename(filename)}.json`;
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

/**
 * Flattens an archive snapshot into a formula-injection-safe CSV spreadsheet download.
 */
export function downloadArchiveCsv(archive: DataArchiveFull): void {
  const safeFile = `${sanitizeFilename(archive.label || archive.id)}.csv`;
  const allKeys = new Set<string>();
  const flattenedRows: Array<{ collection: string; row: Record<string, unknown> }> = [];

  for (const colName of ARCHIVE_RESTORE_ORDER) {
    const rows = archive.data[colName] || [];
    for (const row of rows) {
      flattenedRows.push({ collection: colName, row });
      for (const k of Object.keys(row)) {
        if (k !== 'image_data_url' && k !== 'audio_data_url') {
          allKeys.add(k);
        }
      }
    }
  }

  const orderedKeys = ['id', ...Array.from(allKeys).filter((k) => k !== 'id').sort()];
  const headers = ['_archive_collection', ...orderedKeys];

  const lines: string[] = [
    headers.map(toSafeCsvCell).join(','),
    ...flattenedRows.map(({ collection, row }) => {
      const cells = [
        toSafeCsvCell(collection),
        ...orderedKeys.map((k) => {
          const v = row[k];
          if (v === null || v === undefined) return toSafeCsvCell('');
          if (typeof v === 'object') return toSafeCsvCell(JSON.stringify(v));
          return toSafeCsvCell(v);
        }),
      ];
      return cells.join(',');
    }),
  ];

  const blob = new Blob([`\uFEFF${lines.join('\n')}`], {
    type: 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeFile;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
