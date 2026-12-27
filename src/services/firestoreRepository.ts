import {
  EmailAuthProvider,
  User,
  createUserWithEmailAndPassword,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { ALL_PERMISSIONS, resolveUserPermissions } from '../auth/permissions';
import {
  DEFAULT_HOME_DELIVERY_FEE,
  SELCOM_ACCOUNT_NAME,
  SELCOM_LIPA_NUMBER,
  SELCOM_PAYMENT_INSTRUCTIONS,
} from '../constants/payment';
import { createEmptySnapshot, DatabaseSnapshot } from '../data/seedData';
import { getDictionary } from '../i18n/translations';
import {
  auth,
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  getSecondaryAuth,
  handleFirestoreError,
  makeSafeDocId,
  OperationType,
  sanitizeEmailKey,
} from '../lib/firebase';
import {
  AppModule,
  AuditLog,
  CashShift,
  Category,
  CheckoutPayload,
  CurrencyCode,
  Customer,
  CustomerAccount,
  CustomerOrder,
  CustomerOrderFulfillmentType,
  CustomerOrderItem,
  CustomerOrderPaymentMethod,
  CustomerOrderStatus,
  DebtPayment,
  Expense,
  Language,
  MemberSmsMessage,
  MemberSmsThread,
  OnlinePresenceEntry,
  OrderMessage,
  PermissionKey,
  Product,
  ArchiveCollectionName,
  DataArchiveFull,
  DataArchiveMetadata,
  PurchaseOrder,
  RefundReason,
  ResetScopeKey,
  Sale,
  SaleItem,
  SaleReturn,
  SaleReturnItem,
  SecurityStatusSummary,
  StaffDirectoryMember,
  StaffRole,
  StaffSex,
  StaffUser,
  StorefrontInfo,
  StorefrontProduct,
  StoreSettings,
  Supplier,
} from '../types/database';
import {
  chunkRecordsForArchive,
  resolveCollectionsForScopes,
} from '../utils/resetScopes';
import { getSafeAvatarUrl, isSafeAudioDataUrl, isSafeImageDataUrl } from '../utils/security';
import { broadcastDataMutation } from './realtimeSync';

const STORE_SETTINGS_DOC_ID = 'store-01';
export const PRESENCE_HEARTBEAT_MS = 25_000;
export const PRESENCE_STALE_MS = 70_000;

// In-memory cache keyed by productId -> { version, url } so stock updates and re-renders
// never trigger redundant Firestore reads for unchanged product images.
const productImageCache = new Map<string, { version: string; url: string }>();

function getCachedProductImage(productId: string, version?: string): string {
  const entry = productImageCache.get(productId);
  if (!entry) return '';
  if (version && entry.version !== version) return '';
  return entry.url;
}

function setCachedProductImage(productId: string, version: string, url: string): void {
  if (!isSafeImageDataUrl(url)) return;
  productImageCache.set(productId, { version, url });
}

function clearCachedProductImage(productId: string): void {
  productImageCache.delete(productId);
}

async function hydrateWithProductImages<
  T extends { id: string; has_image?: boolean; image_updated_at?: string; image_url?: string }
>(items: T[]): Promise<T[]> {
  const uncached = items.filter(
    (item) => item.has_image && !getCachedProductImage(item.id, item.image_updated_at)
  );

  if (uncached.length > 0) {
    try {
      if (uncached.length <= 5) {
        await Promise.all(
          uncached.map(async (item) => {
            try {
              const snap = await getDoc(doc(db, 'product_images', item.id));
              if (!snap.exists()) return;
              const data = snap.data() as Record<string, unknown>;
              const url = typeof data.image_data_url === 'string' ? data.image_data_url : '';
              if (url && isSafeImageDataUrl(url)) {
                setCachedProductImage(item.id, item.image_updated_at || '', url);
              }
            } catch {
              // Keep product visible without image if single image read fails
            }
          })
        );
      } else {
        const snap = await getDocs(query(collection(db, 'product_images'), limit(500)));
        const byId = new Map<string, string>();
        for (const d of snap.docs) {
          const data = d.data() as Record<string, unknown>;
          const url = typeof data.image_data_url === 'string' ? data.image_data_url : '';
          if (url && isSafeImageDataUrl(url)) {
            byId.set(d.id, url);
          }
        }
        for (const item of uncached) {
          const found = byId.get(item.id);
          if (found) {
            setCachedProductImage(item.id, item.image_updated_at || '', found);
          }
        }
      }
    } catch {
      // Non-fatal: catalog stays usable even if image hydration fails
    }
  }

  return items.map((item) => ({
    ...item,
    image_url: item.has_image ? getCachedProductImage(item.id, item.image_updated_at) : '',
  }));
}

function clip(value: string | null | undefined, max: number): string {
  return (value ?? '').trim().slice(0, max);
}

function clampNum(value: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function stripTimestamps<T extends Record<string, unknown>>(raw: T): T {
  const copy = { ...raw };
  delete copy.createdAt;
  delete copy.updatedAt;
  return copy;
}

function slugify(input: string): string {
  const s = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 72);
  return s || 'category';
}

export class FirebaseAccessDeniedError extends Error {
  constructor(message: string) {
    super(message);
  }
}

function getFirebaseAuthCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string') {
    return (err as { code: string }).code;
  }
  return '';
}

function isPasswordProviderUser(user: User): boolean {
  return user.providerData.some((p) => p.providerId === 'password');
}

export const firestoreRepository = {
  async signInWithEmail(email: string, password: string, lang: Language): Promise<StaffUser> {
    const t = getDictionary(lang);
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !password) {
      throw new FirebaseAccessDeniedError(t.auth.invalidCredentials);
    }

    let cred;
    try {
      cred = await signInWithEmailAndPassword(auth, normalizedEmail, password);
    } catch (err) {
      const code = getFirebaseAuthCode(err);
      if (code === 'auth/operation-not-allowed') {
        throw new FirebaseAccessDeniedError(t.auth.emailPasswordNotEnabled);
      }
      if (code === 'auth/user-disabled') {
        throw new FirebaseAccessDeniedError(t.auth.suspendedError);
      }
      if (code === 'auth/too-many-requests') {
        throw new FirebaseAccessDeniedError(t.auth.rateLimitedError);
      }
      throw new FirebaseAccessDeniedError(t.auth.invalidCredentials);
    }

    return this.ensureStaffProfile(cred.user, lang);
  },

  async changeOwnPassword(
    currentPassword: string,
    newPassword: string,
    actor: StaffUser,
    lang: Language
  ): Promise<void> {
    const t = getDictionary(lang);
    if (actor.role !== 'admin' || !actor.is_active) {
      throw new FirebaseAccessDeniedError(t.auth.adminOnlyPasswordControl);
    }
    const user = auth.currentUser;
    if (!user || !user.email) {
      throw new FirebaseAccessDeniedError(t.auth.sessionExpired);
    }
    try {
      const credential = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, credential);
      await updatePassword(user, newPassword);
    } catch (err) {
      const code = getFirebaseAuthCode(err);
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
        throw new Error(t.auth.invalidCredentials);
      }
      if (code === 'auth/weak-password') {
        throw new Error(t.auth.passwordStrengthTitle);
      }
      throw new Error(err instanceof Error ? err.message : t.common.errorGeneric);
    }
  },

  async sendStaffPasswordReset(
    user: StaffUser,
    actor: StaffUser,
    lang: Language
  ): Promise<void> {
    const t = getDictionary(lang);
    if (actor.role !== 'admin' || !actor.is_active) {
      throw new FirebaseAccessDeniedError(t.auth.adminOnlyPasswordControl);
    }
    const normalizedEmail = user.email.trim().toLowerCase();
    if (!normalizedEmail) {
      throw new Error(t.common.errorGeneric);
    }
    try {
      await sendPasswordResetEmail(auth, normalizedEmail);
    } catch (err) {
      const code = getFirebaseAuthCode(err);
      if (code === 'auth/operation-not-allowed') {
        throw new Error(t.auth.emailPasswordNotEnabled);
      }
      throw new Error(err instanceof Error ? err.message : t.common.errorGeneric);
    }

    await this.logAuditEvent({
      staff_id: actor.id,
      staff_name: actor.full_name,
      action: 'PASSWORD_RESET_SENT',
      entity_type: 'staff_users',
      entity_id: user.id,
      details: `Admin sent password reset link to ${user.full_name} (${normalizedEmail})`,
    });
  },

  async signOut(): Promise<void> {
    await signOut(auth);
  },

  async ensureStaffProfile(user: User, lang: Language): Promise<StaffUser> {
    const t = getDictionary(lang);
    const email = (user.email ?? '').trim().toLowerCase();
    if (!email) {
      await signOut(auth);
      throw new FirebaseAccessDeniedError(t.auth.invalidCredentials);
    }
    if (!isPasswordProviderUser(user)) {
      await signOut(auth);
      throw new FirebaseAccessDeniedError(t.auth.wrongProviderError);
    }

    const staffRef = doc(db, 'staff_users', user.uid);
    let existingSnap;
    try {
      existingSnap = await getDoc(staffRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `staff_users/${user.uid}`);
    }

    const nowIso = new Date().toISOString();

    if (existingSnap.exists()) {
      const existingData = stripTimestamps(existingSnap.data() as Record<string, unknown>) as unknown as StaffUser;
      if (!existingData.is_active) {
        await signOut(auth);
        throw new FirebaseAccessDeniedError(t.auth.suspendedError);
      }
      try {
        await updateDoc(staffRef, {
          last_login_at: nowIso,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `staff_users/${user.uid}`);
      }
      const hydrated = { ...existingData, last_login_at: nowIso };
      this.syncStaffDirectoryMember(hydrated).catch(() => undefined);
      return hydrated;
    }

    // First-time sign-in: allow only verified bootstrapped Admin or Admin-invited staff
    const isBootstrap = email === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
    if (isBootstrap) {
      const adminProfile: Omit<StaffUser, 'last_login_at'> & { last_login_at: string } = {
        id: user.uid,
        auth_user_id: user.uid,
        full_name: clip(user.displayName || 'Store Admin', 120),
        email: clip(email, 160),
        role: 'admin',
        permissions: [...ALL_PERMISSIONS],
        phone: clip(user.phoneNumber || '', 40),
        is_active: true,
        is_protected: true,
        last_login_at: nowIso,
        created_at: nowIso,
      };
      try {
        await setDoc(staffRef, {
          ...adminProfile,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `staff_users/${user.uid}`);
      }

      // Initialize default store settings document on first Admin sign-in if absent
      const settingsRef = doc(db, 'store_settings', STORE_SETTINGS_DOC_ID);
      try {
        const sSnap = await getDoc(settingsRef);
        if (!sSnap.exists()) {
          const empty = createEmptySnapshot().store_settings;
          await setDoc(settingsRef, {
            ...empty,
            id: STORE_SETTINGS_DOC_ID,
            updated_at: nowIso,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `store_settings/${STORE_SETTINGS_DOC_ID}`);
      }

      this.syncStaffDirectoryMember(adminProfile).catch(() => undefined);
      return adminProfile;
    }

    // Check closed-registration staff_invites allowlist
    const inviteKey = sanitizeEmailKey(email);
    const inviteRef = doc(db, 'staff_invites', inviteKey);
    let inviteSnap;
    try {
      inviteSnap = await getDoc(inviteRef);
    } catch {
      await signOut(auth);
      throw new FirebaseAccessDeniedError(t.auth.firebaseNotInvited);
    }

    if (!inviteSnap.exists()) {
      await signOut(auth);
      throw new FirebaseAccessDeniedError(t.auth.firebaseNotInvited);
    }

    const invite = inviteSnap.data() as {
      full_name: string;
      email: string;
      phone: string;
      role: StaffRole;
      permissions: PermissionKey[];
      is_active: boolean;
    };

    if (!invite.is_active) {
      await signOut(auth);
      throw new FirebaseAccessDeniedError(t.auth.suspendedError);
    }

    const staffProfile: StaffUser = {
      id: user.uid,
      auth_user_id: user.uid,
      full_name: clip(invite.full_name || user.displayName || email, 120),
      email: clip(email, 160),
      role: invite.role,
      permissions: invite.permissions,
      phone: clip(invite.phone || '', 40),
      is_active: invite.is_active,
      is_protected: false,
      last_login_at: nowIso,
      created_at: nowIso,
    };

    try {
      await setDoc(staffRef, {
        ...staffProfile,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `staff_users/${user.uid}`);
    }

    this.syncStaffDirectoryMember(staffProfile).catch(() => undefined);
    return staffProfile;
  },

  async fetchAll(currentStaff: StaffUser): Promise<DatabaseSnapshot> {
    const empty = createEmptySnapshot();
    const isAdminUser = currentStaff.role === 'admin' && currentStaff.is_active;

    // Fetch store settings first to accurately resolve role template permissions
    let storeSettings = empty.store_settings;
    try {
      const sSnap = await getDoc(doc(db, 'store_settings', STORE_SETTINGS_DOC_ID));
      if (sSnap.exists()) {
        storeSettings = {
          ...empty.store_settings,
          ...(stripTimestamps(sSnap.data() as Record<string, unknown>) as Partial<StoreSettings>),
          id: STORE_SETTINGS_DOC_ID,
        };
        const rawFee = Number(storeSettings.delivery_fee ?? 0);
        const normalizedFee = rawFee > 0 ? rawFee : DEFAULT_HOME_DELIVERY_FEE;
        const needsPaymentSync =
          storeSettings.payment_instructions !== SELCOM_PAYMENT_INSTRUCTIONS ||
          rawFee <= 0 ||
          storeSettings.store_name.trim() === 'SokoLedger Flagship Mart';
        const nextStoreName =
          storeSettings.store_name.trim() === 'SokoLedger Flagship Mart'
            ? 'DP TECHNOLOGY'
            : storeSettings.store_name;
        if (needsPaymentSync) {
          storeSettings = {
            ...storeSettings,
            store_name: nextStoreName,
            delivery_fee: normalizedFee,
            payment_instructions: SELCOM_PAYMENT_INSTRUCTIONS,
          };
          if (
            isAdminUser ||
            resolveUserPermissions(currentStaff, storeSettings).has('settings.manage')
          ) {
            updateDoc(doc(db, 'store_settings', STORE_SETTINGS_DOC_ID), {
              store_name: nextStoreName,
              delivery_fee: normalizedFee,
              payment_instructions: SELCOM_PAYMENT_INSTRUCTIONS,
              updated_at: new Date().toISOString(),
              updatedAt: serverTimestamp(),
            }).catch(() => undefined);
          }
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `store_settings/${STORE_SETTINGS_DOC_ID}`);
    }

    const perms = resolveUserPermissions(currentStaff, storeSettings);
    const has = (p: PermissionKey) => isAdminUser || perms.has(p);

    const safeList = async <T>(path: string, q: ReturnType<typeof query>): Promise<T[]> => {
      try {
        const snap = await getDocs(q);
        return snap.docs.map(
          (d) => stripTimestamps(d.data() as Record<string, unknown>) as unknown as T
        );
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    };

    const [
      staffUsers,
      staffInvites,
      categories,
      suppliers,
      products,
      customers,
      sales,
      saleItems,
      saleReturns,
      cashShifts,
      debtPayments,
      purchaseOrders,
      expenses,
      auditLogs,
    ] = await Promise.all([
      has('users.manage')
        ? safeList<StaffUser>('staff_users', query(collection(db, 'staff_users'), limit(150)))
        : Promise.resolve([currentStaff]),
      has('users.manage')
        ? safeList<StaffUser & { id: string }>('staff_invites', query(collection(db, 'staff_invites'), limit(150)))
        : Promise.resolve([]),
      safeList<Category>('categories', query(collection(db, 'categories'), orderBy('name_en', 'asc'), limit(150))),
      has('inventory.view') || has('inventory.create') || has('inventory.edit')
        ? safeList<Supplier>('suppliers', query(collection(db, 'suppliers'), orderBy('name', 'asc'), limit(150)))
        : Promise.resolve([]),
      safeList<Product>('products', query(collection(db, 'products'), orderBy('name_en', 'asc'), limit(300))),
      has('customers.manage') || has('pos.sell') || has('sales.view') || has('finance.reports')
        ? safeList<Customer>('customers', query(collection(db, 'customers'), orderBy('full_name', 'asc'), limit(250)))
        : Promise.resolve([]),
      has('sales.view') || has('finance.reports') || has('finance.view_profit')
        ? safeList<Sale>('sales', query(collection(db, 'sales'), orderBy('createdAt', 'desc'), limit(250)))
        : safeList<Sale>(
            'sales',
            query(
              collection(db, 'sales'),
              where('staff_id', '==', currentStaff.id),
              limit(150)
            )
          ),
      has('sales.view') || has('finance.reports') || has('finance.view_profit')
        ? safeList<SaleItem>('sale_items', query(collection(db, 'sale_items'), limit(800)))
        : safeList<SaleItem>(
            'sale_items',
            query(
              collection(db, 'sale_items'),
              where('staff_id', '==', currentStaff.id),
              limit(400)
            )
          ),
      has('sales.view') || has('finance.reports') || has('pos.void')
        ? safeList<SaleReturn>('sale_returns', query(collection(db, 'sale_returns'), orderBy('createdAt', 'desc'), limit(150)))
        : Promise.resolve([]),
      Promise.resolve([] as CashShift[]),
      has('customers.manage') || has('finance.reports')
        ? safeList<DebtPayment>('debt_payments', query(collection(db, 'debt_payments'), orderBy('createdAt', 'desc'), limit(150)))
        : Promise.resolve([]),
      Promise.resolve([] as PurchaseOrder[]),
      has('expenses.view_all') || has('finance.view_profit') || has('finance.reports')
        ? safeList<Expense>('expenses', query(collection(db, 'expenses'), orderBy('createdAt', 'desc'), limit(250)))
        : has('expenses.create')
          ? safeList<Expense>(
              'expenses',
              query(
                collection(db, 'expenses'),
                where('staff_id', '==', currentStaff.id),
                limit(150)
              )
            )
          : Promise.resolve([]),
      has('audit.view')
        ? safeList<AuditLog>('audit_logs', query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(150)))
        : Promise.resolve([]),
    ]);

    // Merge active staff profiles with pending pre-registered invites (deduped by email)
    const staffByEmail = new Map<string, StaffUser>();
    for (const s of staffUsers) {
      staffByEmail.set(s.email.toLowerCase(), s);
    }
    for (const inv of staffInvites) {
      const key = (inv.email ?? '').toLowerCase();
      if (key && !staffByEmail.has(key)) {
        staffByEmail.set(key, {
          id: inv.id,
          auth_user_id: null,
          full_name: inv.full_name,
          email: inv.email,
          role: inv.role,
          permissions: inv.permissions,
          phone: inv.phone ?? '',
          is_active: inv.is_active,
          is_protected: false,
          last_login_at: null,
          created_at: inv.created_at || new Date().toISOString(),
        });
      }
    }

    const hydratedProducts = await hydrateWithProductImages(products);

    // Best-effort backfill of public-safe storefront info & catalog mirrors
    if (has('settings.manage') || isAdminUser) {
      this.syncStorefrontInfo(storeSettings).catch(() => undefined);
    }
    if (has('inventory.create') || has('inventory.edit') || has('inventory.view') || isAdminUser) {
      this.backfillStorefrontProducts(
        hydratedProducts,
        categories,
        isAdminUser || has('inventory.edit')
      ).catch(() => undefined);
    }
    this.syncStaffDirectoryMember(currentStaff).catch(() => undefined);
    if (isAdminUser || has('users.manage')) {
      for (const s of staffUsers) {
        if (s.auth_user_id) {
          this.syncStaffDirectoryMember(s).catch(() => undefined);
        }
      }
    }

    return {
      store_settings: storeSettings,
      staff_users: Array.from(staffByEmail.values()),
      categories,
      suppliers,
      products: hydratedProducts,
      customers,
      sales,
      sale_items: saleItems,
      sale_returns: saleReturns,
      cash_shifts: cashShifts,
      debt_payments: debtPayments,
      purchase_orders: purchaseOrders,
      expenses,
      audit_logs: auditLogs,
    };
  },

  getSecurityStatus(idleLockMinutes = 15): SecurityStatusSummary {
    return {
      mode: 'supabase',
      activeSessionsCount: 1,
      lockedAccountsCount: 0,
      failedLogins24h: 0,
      adminPasscodeFromEnv: false,
      scryptHashingEnabled: true,
      idleLockMinutes,
      rlsRequired: true,
    };
  },

  async logAuditEvent(entry: {
    staff_id: string | null;
    staff_name: string;
    action: string;
    entity_type: string;
    entity_id: string;
    details: string;
  }): Promise<void> {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const id = makeSafeDocId('aud');
    const nowIso = new Date().toISOString();
    try {
      await setDoc(doc(db, 'audit_logs', id), {
        id,
        staff_id: uid,
        staff_name: clip(entry.staff_name || 'Staff', 120),
        action: clip(entry.action, 64),
        entity_type: clip(entry.entity_type, 64),
        entity_id: clip(entry.entity_id || 'system', 128),
        details: clip(entry.details, 400),
        created_at: nowIso,
        createdAt: serverTimestamp(),
      });
    } catch {
      // non-blocking audit log
    }
  },

  async completeSale(
    payload: CheckoutPayload,
    currentStaff: StaffUser,
    settings: StoreSettings,
    activeShift: CashShift | null,
    customers: Customer[]
  ): Promise<{ sale: Sale; items: SaleItem[] }> {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Authentication required');

    const batch = writeBatch(db);
    const saleId = makeSafeDocId('sale');
    const nowIso = new Date().toISOString();
    const receiptNumber = `RCP-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`;

    // Recompute totals cleanly matching UI/tax mode
    let subtotal = 0;
    const computedLines = payload.items.map((item) => {
      const qty = clampNum(item.quantity, 1, 100000);
      const unitPrice = clampNum(item.product.selling_price, 0, 1000000000);
      const itemDisc = clampNum(item.discountAmount, 0, unitPrice * qty);
      const lineTotal = Math.max(0, unitPrice * qty - itemDisc);
      subtotal += lineTotal;
      return { item, qty, unitPrice, itemDisc, lineTotal };
    });

    const cartDiscount = clampNum(payload.discountAmount, 0, subtotal);
    const discountedSubtotal = Math.max(0, subtotal - cartDiscount);
    const rate = settings.tax_enabled ? clampNum(settings.tax_rate, 0, 100) / 100 : 0;
    let taxAmount = 0;
    let totalAmount = discountedSubtotal;
    if (rate > 0) {
      if (settings.tax_inclusive) {
        taxAmount = Math.round((discountedSubtotal - discountedSubtotal / (1 + rate)) * 100) / 100;
        totalAmount = discountedSubtotal;
      } else {
        taxAmount = Math.round(discountedSubtotal * rate * 100) / 100;
        totalAmount = discountedSubtotal + taxAmount;
      }
    }

    const amountPaid = clampNum(
      payload.paymentMethod === 'credit' ? 0 : payload.amountPaid,
      0,
      10000000000
    );
    const balanceDue = Math.max(0, Math.round((totalAmount - amountPaid) * 100) / 100);
    const paymentStatus: Sale['payment_status'] =
      payload.paymentMethod === 'credit' || amountPaid <= 0
        ? 'credit'
        : balanceDue > 0
          ? 'partial'
          : 'paid';

    const saleDoc: Sale = {
      id: saleId,
      receipt_number: receiptNumber,
      customer_id: payload.customerId || null,
      staff_id: uid,
      staff_name: clip(currentStaff.full_name, 120),
      cash_shift_id: activeShift?.id ?? null,
      subtotal,
      discount_amount: cartDiscount,
      tax_amount: taxAmount,
      total_amount: totalAmount,
      amount_paid: amountPaid,
      balance_due: balanceDue,
      refunded_amount: 0,
      payment_method: payload.paymentMethod,
      payment_status: paymentStatus,
      notes: clip(payload.notes, 300),
      created_at: nowIso,
    };

    batch.set(doc(db, 'sales', saleId), {
      ...saleDoc,
      customer_id: saleDoc.customer_id ?? '',
      cash_shift_id: saleDoc.cash_shift_id ?? '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const createdItems: SaleItem[] = [];
    for (const line of computedLines) {
      const itemId = makeSafeDocId('si');
      const saleItem: SaleItem = {
        id: itemId,
        sale_id: saleId,
        product_id: line.item.product.id,
        product_name_en: clip(line.item.product.name_en, 120),
        product_name_sw: clip(line.item.product.name_sw, 120),
        sku: clip(line.item.product.sku, 64),
        quantity: line.qty,
        returned_quantity: 0,
        unit_price: line.unitPrice,
        unit_cost: clampNum(line.item.product.buying_price, 0, 1000000000),
        discount_amount: line.itemDisc,
        line_total: line.lineTotal,
      };
      createdItems.push(saleItem);

      batch.set(doc(db, 'sale_items', itemId), {
        ...saleItem,
        staff_id: uid,
        createdAt: serverTimestamp(),
      });

      const nextStock = Math.max(0, Number(line.item.product.stock_quantity) - line.qty);
      batch.update(doc(db, 'products', line.item.product.id), {
        stock_quantity: nextStock,
        updatedAt: serverTimestamp(),
      });
    }

    if (balanceDue > 0 && payload.customerId) {
      const customer = customers.find((c) => c.id === payload.customerId);
      if (customer) {
        const nextDebt = Math.round((Number(customer.current_debt || 0) + balanceDue) * 100) / 100;
        batch.update(doc(db, 'customers', customer.id), {
          current_debt: nextDebt,
          updatedAt: serverTimestamp(),
        });
      }
    }

    if (activeShift && activeShift.status === 'open') {
      const cashDelta = payload.paymentMethod === 'cash' ? Math.min(amountPaid, totalAmount) : 0;
      const mobileDelta = payload.paymentMethod === 'mobile_money' ? Math.min(amountPaid, totalAmount) : 0;
      const cardDelta = payload.paymentMethod === 'card' ? Math.min(amountPaid, totalAmount) : 0;
      const bankDelta = payload.paymentMethod === 'bank_transfer' ? Math.min(amountPaid, totalAmount) : 0;
      const creditDelta = payload.paymentMethod === 'credit' ? totalAmount : balanceDue;

      batch.update(doc(db, 'cash_shifts', activeShift.id), {
        expected_cash: Number(activeShift.expected_cash || 0) + cashDelta,
        total_cash_sales: Number(activeShift.total_cash_sales || 0) + cashDelta,
        total_mobile_sales: Number(activeShift.total_mobile_sales || 0) + mobileDelta,
        total_card_sales: Number(activeShift.total_card_sales || 0) + cardDelta,
        total_bank_sales: Number(activeShift.total_bank_sales || 0) + bankDelta,
        total_credit_sales: Number(activeShift.total_credit_sales || 0) + creditDelta,
        orders_count: Number(activeShift.orders_count || 0) + 1,
        updatedAt: serverTimestamp(),
      });
    }

    const auditId = makeSafeDocId('aud');
    batch.set(doc(db, 'audit_logs', auditId), {
      id: auditId,
      staff_id: uid,
      staff_name: clip(currentStaff.full_name, 120),
      action: 'SALE_COMPLETED',
      entity_type: 'sales',
      entity_id: saleId,
      details: clip(`${receiptNumber} · ${payload.paymentMethod} · ${totalAmount}`, 400),
      created_at: nowIso,
      createdAt: serverTimestamp(),
    });

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `sales/${saleId}`);
    }

    // Best-effort real-time stock sync to public-safe customer catalog
    const storefrontStockMap = new Map<string, number>();
    for (const line of computedLines) {
      const nextStock = Math.max(0, Number(line.item.product.stock_quantity) - line.qty);
      storefrontStockMap.set(line.item.product.id, nextStock);
    }
    await Promise.all(
      Array.from(storefrontStockMap.entries()).map(([productId, nextStock]) =>
        updateDoc(doc(db, 'storefront_products', productId), {
          stock_quantity: nextStock,
          updatedAt: serverTimestamp(),
        }).catch(() => undefined)
      )
    );

    broadcastDataMutation(
      'sales',
      currentStaff.full_name,
      `New POS sale ${receiptNumber}`,
      `Mauzo mapya ${receiptNumber}`
    );

    return { sale: saleDoc, items: createdItems };
  },

  async processRefund(
    sale: Sale,
    allSaleItems: SaleItem[],
    products: Product[],
    activeShift: CashShift | null,
    payload: {
      reason: RefundReason;
      notes: string;
      restockItems: boolean;
      items: Array<{ sale_item_id: string; quantity: number }>;
    },
    currentStaff: StaffUser
  ): Promise<SaleReturn> {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Authentication required');

    const batch = writeBatch(db);
    const returnId = makeSafeDocId('ret');
    const nowIso = new Date().toISOString();
    const returnNumber = `RET-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`;

    const ratio = sale.subtotal > 0 ? sale.total_amount / sale.subtotal : 1;
    let totalRefund = 0;
    const returnItems: SaleReturnItem[] = [];

    for (const req of payload.items) {
      const si = allSaleItems.find((i) => i.id === req.sale_item_id && i.sale_id === sale.id);
      if (!si) continue;
      const alreadyReturned = Number(si.returned_quantity || 0);
      const maxQty = Math.max(0, Number(si.quantity) - alreadyReturned);
      const qty = Math.min(maxQty, Math.max(0, Math.floor(Number(req.quantity) || 0)));
      if (qty <= 0) continue;

      const unitEffective = (Number(si.line_total) / Number(si.quantity)) * ratio;
      const refundAmount = Math.round(unitEffective * qty * 100) / 100;
      totalRefund += refundAmount;

      returnItems.push({
        sale_item_id: si.id,
        product_id: si.product_id,
        product_name_en: clip(si.product_name_en, 120),
        product_name_sw: clip(si.product_name_sw, 120),
        quantity: qty,
        refund_amount: refundAmount,
      });

      batch.update(doc(db, 'sale_items', si.id), {
        returned_quantity: alreadyReturned + qty,
      });

      if (payload.restockItems) {
        const prod = products.find((p) => p.id === si.product_id);
        if (prod) {
          batch.update(doc(db, 'products', prod.id), {
            stock_quantity: Number(prod.stock_quantity || 0) + qty,
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    if (returnItems.length === 0) {
      throw new Error('No refundable items selected.');
    }

    const nextRefunded = Math.min(
      Number(sale.total_amount),
      Math.round((Number(sale.refunded_amount || 0) + totalRefund) * 100) / 100
    );
    const nextStatus: Sale['payment_status'] =
      nextRefunded >= Number(sale.total_amount) - 0.01 ? 'refunded' : 'partial_refund';

    const saleReturn: SaleReturn = {
      id: returnId,
      return_number: returnNumber,
      sale_id: sale.id,
      receipt_number: sale.receipt_number,
      staff_id: uid,
      staff_name: clip(currentStaff.full_name, 120),
      reason: payload.reason,
      notes: clip(payload.notes, 300),
      total_refund: totalRefund,
      restock_items: payload.restockItems,
      items: returnItems,
      created_at: nowIso,
    };

    batch.set(doc(db, 'sale_returns', returnId), {
      ...saleReturn,
      createdAt: serverTimestamp(),
    });

    batch.update(doc(db, 'sales', sale.id), {
      refunded_amount: nextRefunded,
      payment_status: nextStatus,
      updatedAt: serverTimestamp(),
    });

    if (activeShift && activeShift.status === 'open') {
      const cashRefundDelta = sale.payment_method === 'cash' ? totalRefund : 0;
      batch.update(doc(db, 'cash_shifts', activeShift.id), {
        total_refunds: Number(activeShift.total_refunds || 0) + totalRefund,
        expected_cash: Number(activeShift.expected_cash || 0) - cashRefundDelta,
        updatedAt: serverTimestamp(),
      });
    }

    const auditId = makeSafeDocId('aud');
    batch.set(doc(db, 'audit_logs', auditId), {
      id: auditId,
      staff_id: uid,
      staff_name: clip(currentStaff.full_name, 120),
      action: 'SALE_REFUND',
      entity_type: 'sale_returns',
      entity_id: returnId,
      details: clip(`${returnNumber} for ${sale.receipt_number} · ${totalRefund}`, 400),
      created_at: nowIso,
      createdAt: serverTimestamp(),
    });

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `sale_returns/${returnId}`);
    }

    if (payload.restockItems) {
      const restockMap = new Map<string, number>();
      for (const item of returnItems) {
        const prod = products.find((p) => p.id === item.product_id);
        if (!prod) continue;
        const base = restockMap.get(prod.id) ?? Number(prod.stock_quantity || 0);
        restockMap.set(prod.id, base + item.quantity);
      }
      await Promise.all(
        Array.from(restockMap.entries()).map(([productId, nextStock]) =>
          updateDoc(doc(db, 'storefront_products', productId), {
            stock_quantity: nextStock,
            updatedAt: serverTimestamp(),
          }).catch(() => undefined)
        )
      );
    }

    broadcastDataMutation(
      'sales',
      currentStaff.full_name,
      `Refund ${returnNumber} processed`,
      `Rejesho ${returnNumber} limekamilika`
    );

    return saleReturn;
  },

  async openShift(openingFloat: number, notes: string, currentStaff: StaffUser): Promise<CashShift> {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Authentication required');
    const id = makeSafeDocId('shf');
    const nowIso = new Date().toISOString();
    const floatVal = clampNum(openingFloat, 0, 1000000000);
    const shift: CashShift = {
      id,
      shift_number: `SHF-${String(Date.now()).slice(-6)}`,
      staff_id: uid,
      staff_name: clip(currentStaff.full_name, 120),
      status: 'open',
      opening_float: floatVal,
      closing_cash_counted: null,
      expected_cash: floatVal,
      variance: null,
      total_cash_sales: 0,
      total_mobile_sales: 0,
      total_card_sales: 0,
      total_bank_sales: 0,
      total_credit_sales: 0,
      total_refunds: 0,
      orders_count: 0,
      opened_at: nowIso,
      closed_at: null,
      notes: clip(notes, 300),
    };
    try {
      await setDoc(doc(db, 'cash_shifts', id), {
        ...shift,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `cash_shifts/${id}`);
    }
    return shift;
  },

  async closeShift(
    shift: CashShift,
    closingCashCounted: number,
    notes: string
  ): Promise<CashShift> {
    const counted = clampNum(closingCashCounted, 0, 10000000000);
    const variance = Math.round((counted - Number(shift.expected_cash || 0)) * 100) / 100;
    const nowIso = new Date().toISOString();
    const mergedNotes = clip(notes || shift.notes, 300);

    try {
      await updateDoc(doc(db, 'cash_shifts', shift.id), {
        status: 'closed',
        closing_cash_counted: counted,
        expected_cash: Number(shift.expected_cash || 0),
        variance,
        closed_at: nowIso,
        notes: mergedNotes,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `cash_shifts/${shift.id}`);
    }

    return {
      ...shift,
      status: 'closed',
      closing_cash_counted: counted,
      variance,
      closed_at: nowIso,
      notes: mergedNotes,
    };
  },

  async saveProduct(
    input: Omit<Product, 'id' | 'created_at'> & { id?: string },
    actorName: string
  ): Promise<void> {
    const isEdit = Boolean(input.id);
    const id = input.id || makeSafeDocId('prd');
    const nowIso = new Date().toISOString();

    let hasImage = Boolean(input.has_image);
    let imageUpdatedAt = clip(input.image_updated_at || '', 40);
    let nextImageDataUrl: string | null = null;
    let shouldDeleteImage = false;

    if (input.image_url !== undefined) {
      const candidate = input.image_url.trim();
      if (candidate) {
        if (!isSafeImageDataUrl(candidate)) {
          throw new Error('Invalid product image format or size.');
        }
        const cachedPrev = getCachedProductImage(id, imageUpdatedAt);
        if (!isEdit || !hasImage || candidate !== cachedPrev) {
          nextImageDataUrl = candidate;
          hasImage = true;
          imageUpdatedAt = nowIso;
        }
      } else if (hasImage || isEdit) {
        shouldDeleteImage = true;
        hasImage = false;
        imageUpdatedAt = '';
      }
    }

    const payload = {
      sku: clip(input.sku, 64),
      barcode: clip(input.barcode, 64),
      name_en: clip(input.name_en, 120),
      name_sw: clip(input.name_sw, 120),
      category_id: clip(input.category_id, 128),
      supplier_id: clip(input.supplier_id || '', 128),
      buying_price: clampNum(input.buying_price, 0, 1000000000),
      selling_price: clampNum(input.selling_price, 0, 1000000000),
      stock_quantity: clampNum(input.stock_quantity, 0, 10000000),
      reorder_level: clampNum(input.reorder_level, 0, 10000000),
      unit: clip(input.unit || 'pcs', 32),
      batch_number: clip(input.batch_number, 64),
      expiry_date: clip(input.expiry_date || '', 16),
      has_image: hasImage,
      image_updated_at: imageUpdatedAt,
      is_active: Boolean(input.is_active),
    };

    try {
      if (nextImageDataUrl) {
        await setDoc(doc(db, 'product_images', id), {
          id,
          product_id: id,
          image_data_url: nextImageDataUrl,
          updatedAt: serverTimestamp(),
        });
        setCachedProductImage(id, imageUpdatedAt, nextImageDataUrl);
      } else if (shouldDeleteImage) {
        await deleteDoc(doc(db, 'product_images', id)).catch(() => undefined);
        clearCachedProductImage(id);
      }

      if (isEdit) {
        await updateDoc(doc(db, 'products', id), {
          ...payload,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'products', id), {
          id,
          ...payload,
          created_at: nowIso,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, isEdit ? OperationType.UPDATE : OperationType.CREATE, `products/${id}`);
    }

    await this.syncStorefrontProduct({ id, ...payload }).catch(() => undefined);
    broadcastDataMutation('products', actorName, `Inventory updated: ${payload.name_en}`, `Stoo imesasishwa: ${payload.name_sw}`);
  },

  async deleteProduct(productId: string, actorName: string): Promise<void> {
    try {
      await deleteDoc(doc(db, 'products', productId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `products/${productId}`);
    }
    clearCachedProductImage(productId);
    deleteDoc(doc(db, 'product_images', productId)).catch(() => undefined);
    deleteDoc(doc(db, 'storefront_products', productId)).catch(() => undefined);
    broadcastDataMutation('products', actorName, 'Product removed', 'Bidhaa imeondolewa');
  },

  async saveCategory(input: { name_en: string; name_sw: string; slug: string }, actorName: string): Promise<Category> {
    const id = makeSafeDocId('cat');
    const createdAt = new Date().toISOString();
    const category: Category = {
      id,
      name_en: clip(input.name_en, 80),
      name_sw: clip(input.name_sw, 80),
      slug: slugify(input.slug || input.name_en),
      created_at: createdAt,
    };
    try {
      await setDoc(doc(db, 'categories', id), {
        ...category,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `categories/${id}`);
    }
    broadcastDataMutation('categories', actorName, 'Category added', 'Kundi limeongezwa');
    return category;
  },

  async saveSupplier(input: Omit<Supplier, 'id' | 'created_at'>, actorName: string): Promise<Supplier> {
    const id = makeSafeDocId('sup');
    const createdAt = new Date().toISOString();
    const supplier: Supplier = {
      id,
      name: clip(input.name, 120),
      contact_person: clip(input.contact_person, 120),
      phone: clip(input.phone, 40),
      email: clip(input.email, 160),
      address: clip(input.address, 200),
      created_at: createdAt,
    };
    try {
      await setDoc(doc(db, 'suppliers', id), {
        ...supplier,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `suppliers/${id}`);
    }
    broadcastDataMutation('suppliers', actorName, 'Supplier added', 'Msambazaji ameongezwa');
    return supplier;
  },

  async saveCustomer(input: Omit<Customer, 'id' | 'created_at'>, actorName: string): Promise<Customer> {
    const id = makeSafeDocId('cus');
    const createdAt = new Date().toISOString();
    const customer: Customer = {
      id,
      full_name: clip(input.full_name, 120),
      phone: clip(input.phone, 40),
      email: clip(input.email, 160),
      address: clip(input.address, 200),
      credit_limit: clampNum(input.credit_limit, 0, 10000000000),
      current_debt: clampNum(input.current_debt, 0, 10000000000),
      created_at: createdAt,
    };
    try {
      await setDoc(doc(db, 'customers', id), {
        ...customer,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `customers/${id}`);
    }
    broadcastDataMutation('customers', actorName, 'Customer added', 'Mteja amesajiliwa');
    return customer;
  },

  async recordDebtPayment(
    input: {
      customer_id: string;
      sale_id?: string | null;
      amount: number;
      payment_method: DebtPayment['payment_method'];
      notes: string;
      staff_id: string | null;
      staff_name: string;
    },
    customers: Customer[]
  ): Promise<void> {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Authentication required');
    const customer = customers.find((c) => c.id === input.customer_id);
    if (!customer) throw new Error('Customer not found');

    const batch = writeBatch(db);
    const id = makeSafeDocId('dp');
    const amount = clampNum(input.amount, 0.01, 10000000000);
    const nextDebt = Math.max(0, Math.round((Number(customer.current_debt || 0) - amount) * 100) / 100);
    batch.set(doc(db, 'debt_payments', id), {
      id,
      customer_id: input.customer_id,
      sale_id: clip(input.sale_id || '', 128),
      staff_id: uid,
      staff_name: clip(input.staff_name, 120),
      amount,
      payment_method: input.payment_method,
      notes: clip(input.notes, 300),
      created_at: new Date().toISOString(),
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'customers', customer.id), {
      current_debt: nextDebt,
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `debt_payments/${id}`);
    }
    broadcastDataMutation('debt_payments', input.staff_name, 'Debt payment recorded', 'Rejesho la deni limerekodiwa');
  },

  async saveExpense(input: Omit<Expense, 'id' | 'created_at'>, currentStaff: StaffUser): Promise<void> {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Authentication required');
    const id = makeSafeDocId('exp');
    try {
      await setDoc(doc(db, 'expenses', id), {
        id,
        category: input.category,
        expense_name: clip(input.expense_name, 120),
        description: clip(input.description, 200),
        amount: clampNum(input.amount, 0.01, 10000000000),
        payment_method: input.payment_method,
        recipient_phone: clip(input.recipient_phone, 40),
        expense_date: clip(input.expense_date, 16),
        staff_id: uid,
        staff_name: clip(currentStaff.full_name, 120),
        notes: clip(input.notes, 300),
        created_at: new Date().toISOString(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `expenses/${id}`);
    }
    broadcastDataMutation('expenses', currentStaff.full_name, 'Expense logged', 'Matumizi yamerekodiwa');
  },

  async deleteExpense(expenseId: string, actorName: string): Promise<void> {
    try {
      await deleteDoc(doc(db, 'expenses', expenseId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `expenses/${expenseId}`);
    }
    broadcastDataMutation('expenses', actorName, 'Expense deleted', 'Matumizi yamefutwa');
  },

  async saveSettings(settings: StoreSettings, actorName: string): Promise<void> {
    const ref = doc(db, 'store_settings', STORE_SETTINGS_DOC_ID);
    const payload = {
      id: STORE_SETTINGS_DOC_ID,
      store_name: clip(settings.store_name, 120),
      store_tagline: clip(settings.store_tagline, 160),
      currency_code: settings.currency_code,
      tax_rate: clampNum(settings.tax_rate, 0, 100),
      tax_enabled: Boolean(settings.tax_enabled),
      tax_inclusive: Boolean(settings.tax_inclusive),
      idle_lock_minutes: clampNum(settings.idle_lock_minutes ?? 15, 5, 120),
      receipt_header: clip(settings.receipt_header, 200),
      receipt_footer_en: clip(settings.receipt_footer_en, 300),
      receipt_footer_sw: clip(settings.receipt_footer_sw, 300),
      address: clip(settings.address, 200),
      phone: clip(settings.phone, 40),
      tin_number: clip(settings.tin_number, 60),
      delivery_fee:
        clampNum(settings.delivery_fee ?? 0, 0, 10000000) || DEFAULT_HOME_DELIVERY_FEE,
      payment_instructions: SELCOM_PAYMENT_INSTRUCTIONS,
      updated_at: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    };
    try {
      await updateDoc(ref, payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `store_settings/${STORE_SETTINGS_DOC_ID}`);
    }
    this.syncStorefrontInfo({
      ...settings,
      delivery_fee: payload.delivery_fee,
      payment_instructions: SELCOM_PAYMENT_INSTRUCTIONS,
    }).catch(() => undefined);
    broadcastDataMutation('store_settings', actorName, 'Settings updated', 'Mipangilio imesasishwa');
  },

  async saveRolePermissions(rolePermissions: Record<StaffRole, PermissionKey[]>, actorName: string): Promise<void> {
    const ref = doc(db, 'store_settings', STORE_SETTINGS_DOC_ID);
    try {
      await updateDoc(ref, {
        role_permissions: rolePermissions,
        updated_at: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `store_settings/${STORE_SETTINGS_DOC_ID}`);
    }
    broadcastDataMutation('staff_users', actorName, 'Role permissions updated', 'Ruhusa zimesasishwa');
  },

  async saveStaffUser(
    input: {
      id?: string;
      full_name: string;
      email: string;
      phone: string;
      role: StaffRole;
      is_active: boolean;
      permissions: PermissionKey[];
      password?: string;
    },
    actor: StaffUser,
    lang: Language = 'en'
  ): Promise<void> {
    const t = getDictionary(lang);
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Authentication required');
    const normalizedEmail = input.email.trim().toLowerCase();
    const inviteKey = sanitizeEmailKey(normalizedEmail);
    const inviteRef = doc(db, 'staff_invites', inviteKey);
    const nowIso = new Date().toISOString();

    const isEditing = Boolean(input.id);

    if (!isEditing) {
      const trimmedPassword = (input.password ?? '').trim();
      if (!trimmedPassword) {
        throw new Error(t.auth.passwordStrengthTitle);
      }

      // 1. Provision exact Email/Password account in Firebase Auth via isolated secondary app
      // so the Admin stays signed in.
      const secondaryAuth = await getSecondaryAuth();
      let newUid = '';
      try {
        const cred = await createUserWithEmailAndPassword(
          secondaryAuth,
          normalizedEmail,
          trimmedPassword
        );
        newUid = cred.user.uid;
      } catch (err) {
        const code = getFirebaseAuthCode(err);
        if (code === 'auth/email-already-in-use') {
          throw new Error(t.auth.emailAlreadyRegistered);
        }
        if (code === 'auth/operation-not-allowed') {
          throw new Error(t.auth.emailPasswordNotEnabled);
        }
        if (code === 'auth/weak-password') {
          throw new Error(t.auth.passwordStrengthTitle);
        }
        throw new Error(err instanceof Error ? err.message : t.common.errorGeneric);
      } finally {
        await signOut(secondaryAuth).catch(() => undefined);
      }

      // 2. Write staff_users/{newUid} and staff_invites/{inviteKey} with exact role & permissions
      try {
        await setDoc(doc(db, 'staff_users', newUid), {
          id: newUid,
          auth_user_id: newUid,
          full_name: clip(input.full_name, 120),
          email: clip(normalizedEmail, 160),
          phone: clip(input.phone, 40),
          role: input.role,
          permissions: input.permissions,
          is_active: Boolean(input.is_active),
          is_protected: false,
          created_at: nowIso,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const existingInvite = await getDoc(inviteRef);
        if (existingInvite.exists()) {
          await updateDoc(inviteRef, {
            full_name: clip(input.full_name, 120),
            phone: clip(input.phone, 40),
            role: input.role,
            permissions: input.permissions,
            is_active: Boolean(input.is_active),
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(inviteRef, {
            id: inviteKey,
            full_name: clip(input.full_name, 120),
            email: clip(normalizedEmail, 160),
            phone: clip(input.phone, 40),
            role: input.role,
            permissions: input.permissions,
            is_active: Boolean(input.is_active),
            created_by: uid,
            created_at: nowIso,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        this.syncStaffDirectoryMember({
          id: newUid,
          full_name: clip(input.full_name, 120),
          role: input.role,
          avatar_url: '',
          is_active: Boolean(input.is_active),
        }).catch(() => undefined);
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `staff_users/${newUid}`);
      }

      broadcastDataMutation(
        'staff_users',
        actor.full_name,
        `Staff registered: ${input.full_name}`,
        `Mfanyakazi amesajiliwa: ${input.full_name}`
      );
      return;
    }

    try {
      const existingInvite = await getDoc(inviteRef);
      if (existingInvite.exists()) {
        await updateDoc(inviteRef, {
          full_name: clip(input.full_name, 120),
          phone: clip(input.phone, 40),
          role: input.role,
          permissions: input.permissions,
          is_active: Boolean(input.is_active),
          updatedAt: serverTimestamp(),
        });
      }

      if (input.id && input.id !== inviteKey) {
        const staffRef = doc(db, 'staff_users', input.id);
        const sSnap = await getDoc(staffRef);
        if (sSnap.exists()) {
          await updateDoc(staffRef, {
            full_name: clip(input.full_name, 120),
            phone: clip(input.phone, 40),
            role: input.role,
            permissions: input.permissions,
            is_active: Boolean(input.is_active),
            updatedAt: serverTimestamp(),
          });
          const existingStaff = sSnap.data() as Partial<StaffUser>;
          this.syncStaffDirectoryMember({
            id: input.id,
            full_name: clip(input.full_name, 120),
            role: input.role,
            avatar_url: existingStaff.avatar_url || '',
            is_active: Boolean(input.is_active),
          }).catch(() => undefined);
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `staff_users/${input.id}`);
    }

    broadcastDataMutation(
      'staff_users',
      actor.full_name,
      `Staff updated: ${input.full_name}`,
      `Akaunti imesasishwa: ${input.full_name}`
    );
  },

  async toggleStaffStatus(user: StaffUser, nextActive: boolean, actorName: string): Promise<void> {
    const inviteKey = sanitizeEmailKey(user.email);
    try {
      const invRef = doc(db, 'staff_invites', inviteKey);
      const invSnap = await getDoc(invRef);
      if (invSnap.exists()) {
        await updateDoc(invRef, { is_active: nextActive, updatedAt: serverTimestamp() });
      }
      if (user.auth_user_id) {
        await updateDoc(doc(db, 'staff_users', user.auth_user_id), {
          is_active: nextActive,
          updatedAt: serverTimestamp(),
        });
        this.syncStaffDirectoryMember({
          id: user.auth_user_id,
          full_name: user.full_name,
          role: user.role,
          avatar_url: user.avatar_url || '',
          is_active: nextActive,
        }).catch(() => undefined);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `staff_users/${user.id}`);
    }
    broadcastDataMutation('staff_users', actorName, `${user.full_name} ${nextActive ? 'activated' : 'suspended'}`, `${user.full_name} ${nextActive ? 'ameruhusiwa' : 'amesimamishwa'}`);
  },

  async deleteStaffUser(user: StaffUser, actorName: string): Promise<void> {
    const inviteKey = sanitizeEmailKey(user.email);
    try {
      const invRef = doc(db, 'staff_invites', inviteKey);
      const invSnap = await getDoc(invRef);
      if (invSnap.exists()) {
        await deleteDoc(invRef);
      }
      if (user.auth_user_id) {
        await deleteDoc(doc(db, 'staff_users', user.auth_user_id));
        await deleteDoc(doc(db, 'staff_directory', user.auth_user_id)).catch(() => undefined);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `staff_users/${user.id}`);
    }
    broadcastDataMutation('staff_users', actorName, `Staff removed: ${user.full_name}`, `Akaunti imeondolewa: ${user.full_name}`);
  },

  async updateOwnProfile(
    user: StaffUser,
    input: {
      full_name: string;
      phone: string;
      sex: StaffSex;
      age: number | null;
      date_of_birth: string;
      avatar_url: string;
      address: string;
      bio: string;
      emergency_contact: string;
    }
  ): Promise<StaffUser> {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Authentication required');
    const cleanName = clip(input.full_name, 120);
    if (!cleanName) throw new Error('Full name is required');
    const safeAge =
      input.age !== null && Number.isFinite(input.age)
        ? Math.min(120, Math.max(16, Math.round(input.age)))
        : null;
    const safeSex: StaffSex =
      input.sex === 'male' || input.sex === 'female' || input.sex === 'other'
        ? input.sex
        : '';
    const safeAvatar = getSafeAvatarUrl(input.avatar_url);

    const payload = {
      full_name: cleanName,
      phone: clip(input.phone, 40),
      sex: safeSex,
      age: safeAge,
      date_of_birth: clip(input.date_of_birth, 20),
      avatar_url: safeAvatar,
      address: clip(input.address, 240),
      bio: clip(input.bio, 300),
      emergency_contact: clip(input.emergency_contact, 120),
    };

    try {
      await updateDoc(doc(db, 'staff_users', uid), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `staff_users/${uid}`);
    }

    const updated: StaffUser = {
      ...user,
      ...payload,
    };
    this.syncStaffDirectoryMember(updated).catch(() => undefined);
    broadcastDataMutation(
      'staff_users',
      cleanName,
      `Profile updated: ${cleanName}`,
      `Wasifu umesasishwa: ${cleanName}`
    );
    return updated;
  },

  async syncStaffDirectoryMember(member: {
    id: string;
    full_name: string;
    role: StaffRole;
    avatar_url?: string;
    is_active: boolean;
  }): Promise<void> {
    const uid = auth.currentUser?.uid;
    if (!uid || !member.id) return;
    try {
      await setDoc(doc(db, 'staff_directory', member.id), {
        id: member.id,
        full_name: clip(member.full_name, 120) || 'Staff',
        role: member.role,
        avatar_url: getSafeAvatarUrl(member.avatar_url),
        is_active: Boolean(member.is_active),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking mirror update
    }
  },

  async upsertPresence(sessionId: string, staff: StaffUser, module: AppModule): Promise<void> {
    const uid = auth.currentUser?.uid;
    if (!uid || !sessionId || !staff.is_active) return;
    const safeSessionId = sessionId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
    if (!safeSessionId) return;
    try {
      await setDoc(doc(db, 'online_presence', safeSessionId), {
        id: safeSessionId,
        user_id: uid,
        full_name: clip(staff.full_name, 120) || 'Staff',
        role: staff.role,
        module,
        is_online: true,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-critical background presence heartbeat; ignore transient offline/logout races
    }
  },

  async removePresence(sessionId: string): Promise<void> {
    const uid = auth.currentUser?.uid;
    if (!uid || !sessionId) return;
    const safeSessionId = sessionId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
    if (!safeSessionId) return;
    try {
      await deleteDoc(doc(db, 'online_presence', safeSessionId));
    } catch {
      // Ignore if already removed or session expired
    }
  },

  subscribeOnlinePresence(
    onUpdate: (entries: OnlinePresenceEntry[]) => void,
    onError?: (err: unknown) => void
  ): () => void {
    const q = query(
      collection(db, 'online_presence'),
      where('is_online', '==', true),
      limit(100)
    );
    return onSnapshot(
      q,
      (snap) => {
        const now = Date.now();
        const entries: OnlinePresenceEntry[] = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const rawTs = data.updatedAt;
          const lastSeen =
            rawTs instanceof Timestamp
              ? rawTs.toMillis()
              : rawTs && typeof (rawTs as { toMillis?: () => number }).toMillis === 'function'
                ? (rawTs as { toMillis: () => number }).toMillis()
                : now;
          return {
            sessionId: d.id,
            userId: String(data.user_id || ''),
            fullName: String(data.full_name || 'Staff'),
            role: (data.role as StaffRole) || 'cashier',
            module: (data.module as AppModule) || 'dashboard',
            lastSeen,
          };
        });
        onUpdate(entries);
      },
      (err) => {
        if (onError) onError(err);
      }
    );
  },

  // =========================================================================
  // Public-Safe Storefront Mirroring (NO buying_price, supplier, TIN, or PII)
  // =========================================================================
  async syncStorefrontInfo(settings: StoreSettings): Promise<void> {
    await setDoc(doc(db, 'storefront_info', 'main'), {
      id: 'main',
      store_name: clip(settings.store_name || 'DP TECHNOLOGY', 120),
      store_tagline: clip(settings.store_tagline || '', 160),
      currency_code: settings.currency_code || 'TZS',
      phone: clip(settings.phone || '', 40),
      address: clip(settings.address || '', 200),
      delivery_fee:
        clampNum(settings.delivery_fee ?? 0, 0, 10000000) || DEFAULT_HOME_DELIVERY_FEE,
      payment_instructions: SELCOM_PAYMENT_INSTRUCTIONS,
      updated_at: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  },

  async fetchStorefrontInfo(): Promise<StorefrontInfo | null> {
    try {
      const snap = await getDoc(doc(db, 'storefront_info', 'main'));
      if (!snap.exists()) return null;
      const raw = stripTimestamps(snap.data() as Record<string, unknown>) as unknown as StorefrontInfo;
      return {
        ...raw,
        delivery_fee:
          Number(raw.delivery_fee ?? 0) > 0
            ? Number(raw.delivery_fee)
            : DEFAULT_HOME_DELIVERY_FEE,
        payment_instructions: SELCOM_PAYMENT_INSTRUCTIONS,
      };
    } catch {
      return null;
    }
  },

  async syncStorefrontProduct(
    product: Pick<
      Product,
      | 'id'
      | 'sku'
      | 'name_en'
      | 'name_sw'
      | 'category_id'
      | 'selling_price'
      | 'stock_quantity'
      | 'unit'
      | 'has_image'
      | 'image_updated_at'
      | 'is_active'
    >,
    categories?: Category[]
  ): Promise<void> {
    let catEn = '';
    let catSw = '';
    if (product.category_id && categories && categories.length > 0) {
      const cat = categories.find((c) => c.id === product.category_id);
      if (cat) {
        catEn = clip(cat.name_en, 80);
        catSw = clip(cat.name_sw, 80);
      }
    } else if (product.category_id) {
      try {
        const catSnap = await getDoc(doc(db, 'categories', product.category_id));
        if (catSnap.exists()) {
          const cData = catSnap.data() as Record<string, unknown>;
          catEn = clip(String(cData.name_en || ''), 80);
          catSw = clip(String(cData.name_sw || ''), 80);
        }
      } catch {
        // leave category label empty if unreadable
      }
    }

    await setDoc(doc(db, 'storefront_products', product.id), {
      id: product.id,
      sku: clip(product.sku, 64),
      name_en: clip(product.name_en, 120),
      name_sw: clip(product.name_sw, 120),
      category_id: clip(product.category_id, 128),
      category_name_en: catEn,
      category_name_sw: catSw,
      selling_price: clampNum(product.selling_price, 0, 1000000000),
      stock_quantity: clampNum(product.stock_quantity, 0, 10000000),
      unit: clip(product.unit || 'pcs', 32),
      has_image: Boolean(product.has_image),
      image_updated_at: clip(product.image_updated_at || '', 40),
      is_active: Boolean(product.is_active),
      updatedAt: serverTimestamp(),
    });
  },

  async backfillStorefrontProducts(
    products: Product[],
    categories: Category[],
    canDeleteOrphans = false
  ): Promise<void> {
    const existingSnap = await getDocs(query(collection(db, 'storefront_products'), limit(500)));
    const existingMap = new Map<string, Record<string, unknown>>();
    for (const d of existingSnap.docs) {
      existingMap.set(d.id, d.data() as Record<string, unknown>);
    }

    const catMap = new Map(categories.map((c) => [c.id, c]));
    const productIds = new Set(products.map((p) => p.id));

    type Op =
      | { kind: 'set'; id: string; data: Record<string, unknown> }
      | { kind: 'delete'; id: string };

    const ops: Op[] = [];

    for (const p of products) {
      const cat = catMap.get(p.category_id);
      const next = {
        id: p.id,
        sku: clip(p.sku, 64),
        name_en: clip(p.name_en, 120),
        name_sw: clip(p.name_sw, 120),
        category_id: clip(p.category_id, 128),
        category_name_en: clip(cat?.name_en || '', 80),
        category_name_sw: clip(cat?.name_sw || '', 80),
        selling_price: clampNum(p.selling_price, 0, 1000000000),
        stock_quantity: clampNum(p.stock_quantity, 0, 10000000),
        unit: clip(p.unit || 'pcs', 32),
        has_image: Boolean(p.has_image),
        image_updated_at: clip(p.image_updated_at || '', 40),
        is_active: Boolean(p.is_active),
      };

      const prev = existingMap.get(p.id);
      const changed =
        !prev ||
        String(prev.sku ?? '') !== next.sku ||
        String(prev.name_en ?? '') !== next.name_en ||
        String(prev.name_sw ?? '') !== next.name_sw ||
        String(prev.category_id ?? '') !== next.category_id ||
        String(prev.category_name_en ?? '') !== next.category_name_en ||
        String(prev.category_name_sw ?? '') !== next.category_name_sw ||
        Number(prev.selling_price ?? -1) !== next.selling_price ||
        Number(prev.stock_quantity ?? -1) !== next.stock_quantity ||
        String(prev.unit ?? '') !== next.unit ||
        Boolean(prev.has_image) !== next.has_image ||
        String(prev.image_updated_at ?? '') !== next.image_updated_at ||
        Boolean(prev.is_active) !== next.is_active;

      if (changed) {
        ops.push({ kind: 'set', id: p.id, data: next });
      }
    }

    if (canDeleteOrphans) {
      for (const existingId of existingMap.keys()) {
        if (!productIds.has(existingId)) {
          ops.push({ kind: 'delete', id: existingId });
        }
      }
    }

    if (ops.length === 0) return;

    const CHUNK_SIZE = 400;
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      const slice = ops.slice(i, i + CHUNK_SIZE);
      for (const op of slice) {
        const ref = doc(db, 'storefront_products', op.id);
        if (op.kind === 'set') {
          batch.set(ref, {
            ...op.data,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.delete(ref);
        }
      }
      await batch.commit();
    }
  },

  subscribeStorefrontProducts(
    onUpdate: (items: StorefrontProduct[]) => void,
    onError?: (err: unknown) => void
  ): () => void {
    const q = query(collection(db, 'storefront_products'), limit(500));
    let seq = 0;
    return onSnapshot(
      q,
      (snap) => {
        const mySeq = ++seq;
        const baseItems = snap.docs
          .map((d) => stripTimestamps(d.data() as Record<string, unknown>) as unknown as StorefrontProduct)
          .filter((p) => p.is_active !== false)
          .sort((a, b) => a.name_en.localeCompare(b.name_en));

        // Emit immediately using any cached product images for snappy rendering
        const immediate = baseItems.map((p) => ({
          ...p,
          image_url: p.has_image ? getCachedProductImage(p.id, p.image_updated_at) : '',
        }));
        onUpdate(immediate);

        const hasUncached = baseItems.some(
          (p) => p.has_image && !getCachedProductImage(p.id, p.image_updated_at)
        );
        if (hasUncached) {
          void hydrateWithProductImages(baseItems).then((hydrated) => {
            if (mySeq === seq) onUpdate(hydrated);
          });
        }
      },
      (err) => {
        if (onError) onError(err);
      }
    );
  },

  // =========================================================================
  // Customer Accounts (Self-Registration strictly isolated from staff_users)
  // =========================================================================
  async getCustomerAccount(uid: string): Promise<CustomerAccount | null> {
    try {
      const snap = await getDoc(doc(db, 'customer_accounts', uid));
      if (!snap.exists()) return null;
      return stripTimestamps(snap.data() as Record<string, unknown>) as unknown as CustomerAccount;
    } catch {
      return null;
    }
  },

  async registerCustomerAccount(
    input: {
      fullName: string;
      email: string;
      phone: string;
      deliveryAddress: string;
      password: string;
    },
    lang: Language
  ): Promise<CustomerAccount> {
    const t = getDictionary(lang);
    const normalizedEmail = input.email.trim().toLowerCase();
    if (!normalizedEmail || !input.password || !input.fullName.trim() || !input.phone.trim()) {
      throw new Error(t.customerPortal.fillRequired);
    }

    let cred;
    try {
      cred = await createUserWithEmailAndPassword(auth, normalizedEmail, input.password);
    } catch (err) {
      const code = getFirebaseAuthCode(err);
      if (code === 'auth/email-already-in-use') {
        throw new Error(t.auth.emailAlreadyRegistered);
      }
      if (code === 'auth/weak-password') {
        throw new Error(t.customerPortal.weakPassword);
      }
      if (code === 'auth/operation-not-allowed') {
        throw new Error(t.auth.emailPasswordNotEnabled);
      }
      throw new Error(err instanceof Error ? err.message : t.common.errorGeneric);
    }

    const uid = cred.user.uid;
    const nowIso = new Date().toISOString();
    const account: CustomerAccount = {
      id: uid,
      auth_user_id: uid,
      full_name: clip(input.fullName, 120),
      email: clip(normalizedEmail, 160),
      phone: clip(input.phone, 40),
      delivery_address: clip(input.deliveryAddress, 240),
      created_at: nowIso,
    };

    try {
      await setDoc(doc(db, 'customer_accounts', uid), {
        ...account,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `customer_accounts/${uid}`);
    }

    return account;
  },

  async signInCustomer(email: string, password: string, lang: Language): Promise<CustomerAccount> {
    const t = getDictionary(lang);
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !password) {
      throw new Error(t.auth.invalidCredentials);
    }

    let cred;
    try {
      cred = await signInWithEmailAndPassword(auth, normalizedEmail, password);
    } catch (err) {
      const code = getFirebaseAuthCode(err);
      if (code === 'auth/too-many-requests') {
        throw new Error(t.auth.rateLimitedError);
      }
      throw new Error(t.auth.invalidCredentials);
    }

    const uid = cred.user.uid;
    const existing = await this.getCustomerAccount(uid);
    if (existing) return existing;

    // Ensure staff accounts don't accidentally get turned into customer accounts without warning
    const staffCheck = await getDoc(doc(db, 'staff_users', uid)).catch(() => null);
    if (staffCheck && staffCheck.exists()) {
      await signOut(auth).catch(() => undefined);
      throw new Error(t.customerPortal.useStaffPortalError);
    }

    const nowIso = new Date().toISOString();
    const fallbackProfile: CustomerAccount = {
      id: uid,
      auth_user_id: uid,
      full_name: clip(cred.user.displayName || normalizedEmail.split('@')[0], 120),
      email: clip(normalizedEmail, 160),
      phone: '0000000000',
      delivery_address: '',
      created_at: nowIso,
    };
    await setDoc(doc(db, 'customer_accounts', uid), {
      ...fallbackProfile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return fallbackProfile;
  },

  // =========================================================================
  // Real-Time Customer Delivery Orders
  // =========================================================================
  async createCustomerOrder(
    customer: CustomerAccount,
    items: CustomerOrderItem[],
    currencyCode: CurrencyCode,
    deliveryAddress: string,
    deliveryNotes: string,
    fulfillmentType: CustomerOrderFulfillmentType = 'delivery',
    deliveryLocation?: { lat: number; lng: number; placeId?: string } | null,
    paymentInfo?: {
      paymentMethod?: CustomerOrderPaymentMethod;
      paymentReference?: string;
      deliveryFee?: number;
    }
  ): Promise<CustomerOrder> {
    const id = makeSafeDocId('ord');
    const now = new Date();
    const nowIso = now.toISOString();
    const shortRand = Math.floor(1000 + Math.random() * 9000);
    const orderNumber = `ORD-${now.getFullYear()}-${shortRand}`;
    const safeItems = items.slice(0, 50).map((it) => {
      const quantity = Math.round(clampNum(it.quantity, 0.001, 10000000) * 1000) / 1000;
      const unit_price = clampNum(it.unit_price, 0, 1000000000);
      const line_total = Math.round(clampNum(quantity * unit_price, 0, 10000000000) * 100) / 100;
      return {
        product_id: clip(it.product_id, 128),
        name_en: clip(it.name_en, 120),
        name_sw: clip(it.name_sw, 120),
        sku: clip(it.sku, 64),
        unit: clip(it.unit || 'pcs', 32),
        quantity,
        unit_price,
        line_total,
      };
    });
    const subtotalAmount = Math.round(safeItems.reduce((sum, it) => sum + it.line_total, 0) * 100) / 100;
    const deliveryFee =
      fulfillmentType === 'delivery'
        ? Math.round(
            (clampNum(paymentInfo?.deliveryFee ?? 0, 0, 10000000) || DEFAULT_HOME_DELIVERY_FEE) * 100
          ) / 100
        : 0;
    const totalAmount = Math.max(1, Math.round((subtotalAmount + deliveryFee) * 100) / 100);
    const paymentMethod: CustomerOrderPaymentMethod = 'mobile_money';
    const paymentReference = clip(paymentInfo?.paymentReference ?? '', 120);

    const hasValidCoords =
      fulfillmentType === 'delivery' &&
      deliveryLocation !== undefined &&
      deliveryLocation !== null &&
      Number.isFinite(deliveryLocation.lat) &&
      Number.isFinite(deliveryLocation.lng);

    const order: CustomerOrder = {
      id,
      order_number: orderNumber,
      customer_uid: customer.id,
      customer_name: clip(customer.full_name, 120),
      customer_phone: clip(customer.phone, 40),
      fulfillment_type: fulfillmentType,
      delivery_address: clip(deliveryAddress || customer.delivery_address, 240),
      ...(hasValidCoords && deliveryLocation
        ? {
            delivery_lat: Math.max(
              -90,
              Math.min(90, Math.round(deliveryLocation.lat * 1_000_000) / 1_000_000)
            ),
            delivery_lng: Math.max(
              -180,
              Math.min(180, Math.round(deliveryLocation.lng * 1_000_000) / 1_000_000)
            ),
            ...(deliveryLocation.placeId
              ? { delivery_place_id: clip(deliveryLocation.placeId, 160) }
              : {}),
          }
        : {}),
      delivery_notes: clip(deliveryNotes, 400),
      items: safeItems,
      subtotal_amount: subtotalAmount,
      delivery_fee: deliveryFee,
      total_amount: totalAmount,
      payment_method: paymentMethod,
      payment_reference: paymentReference,
      currency_code: currencyCode,
      status: 'pending',
      staff_note: '',
      rejection_reason: '',
      handled_by_uid: '',
      handled_by_name: '',
      received_at: null,
      staff_unread: 0,
      customer_unread: 0,
      last_message_at: null,
      last_message_preview: '',
      created_at: nowIso,
      updated_at: nowIso,
    };

    try {
      await setDoc(doc(db, 'customer_orders', id), {
        ...order,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `customer_orders/${id}`);
    }

    return order;
  },

  subscribeCustomerOrdersForCustomer(
    customerUid: string,
    onUpdate: (orders: CustomerOrder[]) => void,
    onError?: (err: unknown) => void
  ): () => void {
    const q = query(
      collection(db, 'customer_orders'),
      where('customer_uid', '==', customerUid),
      limit(200)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => stripTimestamps(d.data() as Record<string, unknown>) as unknown as CustomerOrder)
          .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
        onUpdate(list);
      },
      (err) => {
        if (onError) onError(err);
      }
    );
  },

  subscribeAllCustomerOrders(
    onUpdate: (orders: CustomerOrder[]) => void,
    onError?: (err: unknown) => void
  ): () => void {
    const q = query(collection(db, 'customer_orders'), limit(200));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => stripTimestamps(d.data() as Record<string, unknown>) as unknown as CustomerOrder)
          .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
        onUpdate(list);
      },
      (err) => {
        if (onError) onError(err);
      }
    );
  },

  async updateOrderStatus(
    orderId: string,
    nextStatus: CustomerOrderStatus,
    actor: StaffUser,
    opts?: { staffNote?: string; rejectionReason?: string }
  ): Promise<void> {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Authentication required');

    const nowIso = new Date().toISOString();
    const orderRef = doc(db, 'customer_orders', orderId);

    // If rejecting an order that previously generated a sale, gather its sale_item IDs before the transaction
    let relatedSaleItemIds: string[] = [];
    if (nextStatus === 'rejected') {
      try {
        const preSnap = await getDoc(orderRef);
        const preSaleId = preSnap.exists() ? (preSnap.data()?.sale_id as string | undefined) : undefined;
        const alreadyRestored = preSnap.exists() ? Boolean(preSnap.data()?.inventory_restored) : false;
        if (preSaleId && !alreadyRestored) {
          const itemSnaps = await getDocs(
            query(collection(db, 'sale_items'), where('sale_id', '==', preSaleId), limit(100))
          );
          relatedSaleItemIds = itemSnaps.docs.map((d) => d.id);
        }
      } catch {
        relatedSaleItemIds = [];
      }
    }

    let mutationSummary = null as { en: string; sw: string } | null;

    try {
      await runTransaction(db, async (tx) => {
        const orderSnap = await tx.get(orderRef);
        if (!orderSnap.exists()) {
          throw new Error('Order not found');
        }
        const orderData = orderSnap.data() as CustomerOrder;
        const orderItems = Array.isArray(orderData.items) ? orderData.items : [];

        const isActiveFulfillment =
          nextStatus === 'processing' || nextStatus === 'in_transit' || nextStatus === 'completed';
        const shouldApplySaleAndStock =
          isActiveFulfillment && !orderData.inventory_sale_applied && !orderData.sale_id;
        const shouldRestoreOnReject =
          nextStatus === 'rejected' && Boolean(orderData.sale_id) && !orderData.inventory_restored;

        // Group ordered item quantities by product_id
        const qtyByProduct = new Map<string, number>();
        for (const it of orderItems) {
          if (!it?.product_id) continue;
          const q = clampNum(it.quantity, 0.001, 100000);
          qtyByProduct.set(it.product_id, (qtyByProduct.get(it.product_id) ?? 0) + q);
        }
        const productIds = Array.from(qtyByProduct.keys());

        // Perform all Firestore transaction reads BEFORE any writes
        const productSnaps =
          shouldApplySaleAndStock || shouldRestoreOnReject
            ? await Promise.all(productIds.map((pid) => tx.get(doc(db, 'products', pid))))
            : [];
        const storefrontSnaps =
          shouldApplySaleAndStock || shouldRestoreOnReject
            ? await Promise.all(productIds.map((pid) => tx.get(doc(db, 'storefront_products', pid))))
            : [];
        const existingSaleSnap =
          shouldRestoreOnReject && orderData.sale_id
            ? await tx.get(doc(db, 'sales', orderData.sale_id))
            : null;
        const existingSaleItemSnaps =
          shouldRestoreOnReject && relatedSaleItemIds.length > 0
            ? await Promise.all(relatedSaleItemIds.map((sid) => tx.get(doc(db, 'sale_items', sid))))
            : [];

        const orderUpdate: Record<string, unknown> = {
          status: nextStatus,
          handled_by_uid: actor.id,
          handled_by_name: clip(actor.full_name, 120),
          updated_at: nowIso,
          updatedAt: serverTimestamp(),
        };
        if (opts?.staffNote !== undefined) {
          orderUpdate.staff_note = clip(opts.staffNote, 400);
        }
        if (opts?.rejectionReason !== undefined) {
          orderUpdate.rejection_reason = clip(opts.rejectionReason, 400);
        }
        if (nextStatus === 'completed') {
          orderUpdate.received_at = nowIso;
        }

        if (shouldApplySaleAndStock && orderItems.length > 0) {
          const saleId = makeSafeDocId('sale');
          const receiptNumber = clip(orderData.order_number || `ORD-${Date.now()}`, 64);

          const productCostMap = new Map<string, number>();
          for (let i = 0; i < productIds.length; i++) {
            const snap = productSnaps[i];
            if (snap && snap.exists()) {
              productCostMap.set(productIds[i], Number(snap.data()?.buying_price ?? 0));
            }
          }

          let computedSubtotal = 0;
          const preparedItems = orderItems.slice(0, 50).map((it) => {
            const qty = clampNum(it.quantity, 0.001, 100000);
            const unitPrice = clampNum(it.unit_price, 0, 1000000000);
            const unitCost = clampNum(productCostMap.get(it.product_id) ?? 0, 0, 1000000000);
            const lineTotal = clampNum(
              Number.isFinite(Number(it.line_total)) ? Number(it.line_total) : qty * unitPrice,
              0,
              10000000000
            );
            computedSubtotal += lineTotal;
            return {
              id: makeSafeDocId('si'),
              sale_id: saleId,
              product_id: clip(it.product_id, 128),
              staff_id: uid,
              product_name_en: clip(it.name_en || it.name_sw || 'Product', 120),
              product_name_sw: clip(it.name_sw || it.name_en || 'Bidhaa', 120),
              sku: clip(it.sku || it.product_id || 'SKU', 64),
              quantity: qty,
              returned_quantity: 0,
              unit_price: unitPrice,
              unit_cost: unitCost,
              discount_amount: 0,
              line_total: Math.round(lineTotal * 100) / 100,
            };
          });

          const deliveryFee =
            orderData.fulfillment_type === 'pickup'
              ? 0
              : clampNum(orderData.delivery_fee ?? 0, 0, 10000000);
          const totalAmount = Math.round((computedSubtotal + deliveryFee) * 100) / 100;
          const salePaymentMethod = 'mobile_money';
          const noteParts = [
            `Oda ya Mteja: ${orderData.order_number} · ${orderData.customer_name}`,
            `Selcom: ${SELCOM_LIPA_NUMBER} (${SELCOM_ACCOUNT_NAME})`,
          ];
          if (deliveryFee > 0) noteParts.push(`Delivery: ${deliveryFee}`);
          if (orderData.payment_reference) noteParts.push(`Ref: ${orderData.payment_reference}`);

          tx.set(doc(db, 'sales', saleId), {
            id: saleId,
            receipt_number: receiptNumber,
            customer_id: '',
            staff_id: uid,
            staff_name: clip(actor.full_name, 120),
            cash_shift_id: '',
            subtotal: Math.round(computedSubtotal * 100) / 100,
            discount_amount: 0,
            tax_amount: 0,
            total_amount: totalAmount,
            amount_paid: totalAmount,
            balance_due: 0,
            refunded_amount: 0,
            payment_method: salePaymentMethod,
            payment_status: 'paid',
            notes: clip(noteParts.join(' · '), 300),
            created_at: nowIso,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          for (const saleItem of preparedItems) {
            tx.set(doc(db, 'sale_items', saleItem.id), {
              ...saleItem,
              createdAt: serverTimestamp(),
            });
          }

          for (let i = 0; i < productIds.length; i++) {
            const pid = productIds[i];
            const orderedQty = qtyByProduct.get(pid) ?? 0;
            const prodSnap = productSnaps[i];
            const sfSnap = storefrontSnaps[i];

            if (prodSnap && prodSnap.exists()) {
              const currentStock = Number(prodSnap.data()?.stock_quantity ?? 0);
              const nextStock = Math.max(0, Math.round((currentStock - orderedQty) * 1000) / 1000);
              tx.update(doc(db, 'products', pid), {
                stock_quantity: nextStock,
                updatedAt: serverTimestamp(),
              });
              if (sfSnap && sfSnap.exists()) {
                tx.update(doc(db, 'storefront_products', pid), {
                  stock_quantity: nextStock,
                  updatedAt: serverTimestamp(),
                });
              }
            }
          }

          const auditId = makeSafeDocId('aud');
          tx.set(doc(db, 'audit_logs', auditId), {
            id: auditId,
            staff_id: uid,
            staff_name: clip(actor.full_name, 120),
            action: 'SALE_COMPLETED',
            entity_type: 'sales',
            entity_id: saleId,
            details: clip(`${receiptNumber} · Customer Order · ${totalAmount}`, 400),
            created_at: nowIso,
            createdAt: serverTimestamp(),
          });

          orderUpdate.sale_id = saleId;
          orderUpdate.inventory_sale_applied = true;
          mutationSummary = {
            en: `Customer order ${orderData.order_number} recorded as sale & deducted from stock`,
            sw: `Oda ${orderData.order_number} imeingia kwenye mauzo na kupunguza stoo`,
          };
        } else if (shouldRestoreOnReject) {
          if (existingSaleSnap && existingSaleSnap.exists()) {
            const saleData = existingSaleSnap.data();
            if (saleData?.payment_status !== 'refunded') {
              tx.update(existingSaleSnap.ref, {
                refunded_amount: Number(saleData?.total_amount ?? 0),
                payment_status: 'refunded',
                updatedAt: serverTimestamp(),
              });
            }
          }
          for (const siSnap of existingSaleItemSnaps) {
            if (siSnap.exists()) {
              tx.update(siSnap.ref, {
                returned_quantity: Number(siSnap.data()?.quantity ?? 0),
              });
            }
          }
          for (let i = 0; i < productIds.length; i++) {
            const pid = productIds[i];
            const orderedQty = qtyByProduct.get(pid) ?? 0;
            const prodSnap = productSnaps[i];
            const sfSnap = storefrontSnaps[i];
            if (prodSnap && prodSnap.exists()) {
              const currentStock = Number(prodSnap.data()?.stock_quantity ?? 0);
              const nextStock = Math.min(10000000, Math.round((currentStock + orderedQty) * 1000) / 1000);
              tx.update(doc(db, 'products', pid), {
                stock_quantity: nextStock,
                updatedAt: serverTimestamp(),
              });
              if (sfSnap && sfSnap.exists()) {
                tx.update(doc(db, 'storefront_products', pid), {
                  stock_quantity: nextStock,
                  updatedAt: serverTimestamp(),
                });
              }
            }
          }
          orderUpdate.inventory_restored = true;
          mutationSummary = {
            en: `Order ${orderData.order_number} rejected & stock restored`,
            sw: `Oda ${orderData.order_number} imekataliwa na bidhaa zimerudishwa stoo`,
          };
        }

        tx.update(orderRef, orderUpdate);
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `customer_orders/${orderId}`);
    }

    if (mutationSummary) {
      broadcastDataMutation(
        'sales',
        actor.full_name,
        mutationSummary.en,
        mutationSummary.sw
      );
    }
  },

  async markOrderReceived(orderId: string): Promise<void> {
    const nowIso = new Date().toISOString();
    try {
      await updateDoc(doc(db, 'customer_orders', orderId), {
        status: 'completed',
        received_at: nowIso,
        updated_at: nowIso,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `customer_orders/${orderId}`);
    }
  },

  async cancelCustomerOrder(orderId: string, reason = 'Cancelled by customer'): Promise<void> {
    const nowIso = new Date().toISOString();
    try {
      await updateDoc(doc(db, 'customer_orders', orderId), {
        status: 'rejected',
        rejection_reason: clip(reason || 'Cancelled by customer', 400),
        updated_at: nowIso,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `customer_orders/${orderId}`);
    }
  },

  // =========================================================================
  // Real-Time Order Chat (Customer ↔ Permitted Staff)
  // =========================================================================
  subscribeOrderMessages(
    orderId: string,
    onUpdate: (messages: OrderMessage[]) => void,
    onError?: (err: unknown) => void
  ): () => void {
    const q = query(
      collection(db, 'customer_orders', orderId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(200)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map(
          (d) => stripTimestamps(d.data() as Record<string, unknown>) as unknown as OrderMessage
        );
        onUpdate(list);
      },
      (err) => {
        if (onError) onError(err);
      }
    );
  },

  async sendOrderMessage(
    orderId: string,
    senderUid: string,
    senderName: string,
    senderRole: 'customer' | 'staff',
    rawText: string
  ): Promise<void> {
    const text = clip(rawText, 1000);
    if (!text) return;
    const msgId = makeSafeDocId('msg');
    const nowIso = new Date().toISOString();

    try {
      await setDoc(doc(db, 'customer_orders', orderId, 'messages', msgId), {
        id: msgId,
        order_id: orderId,
        sender_uid: senderUid,
        sender_name: clip(senderName, 120) || (senderRole === 'staff' ? 'Staff' : 'Customer'),
        sender_role: senderRole,
        text,
        created_at: nowIso,
        createdAt: serverTimestamp(),
      });

      const orderUpdate: Record<string, unknown> = {
        last_message_at: nowIso,
        last_message_preview: clip(text, 160),
        updated_at: nowIso,
        updatedAt: serverTimestamp(),
      };
      if (senderRole === 'customer') {
        orderUpdate.staff_unread = increment(1);
      } else {
        orderUpdate.customer_unread = increment(1);
      }
      await updateDoc(doc(db, 'customer_orders', orderId), orderUpdate);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `customer_orders/${orderId}/messages/${msgId}`);
    }
  },

  async markOrderChatRead(orderId: string, role: 'customer' | 'staff'): Promise<void> {
    const nowIso = new Date().toISOString();
    try {
      await updateDoc(doc(db, 'customer_orders', orderId), {
        ...(role === 'customer' ? { customer_unread: 0 } : { staff_unread: 0 }),
        updated_at: nowIso,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Ignore transient permission or offline races on read-receipt reset
    }
  },

  // =========================================================================
  // Members SMS (1-to-1 Staff Directory, Text SMS & Voice Notes Only)
  // =========================================================================
  makeMemberThreadId(uidA: string, uidB: string): string {
    const [low, high] = [uidA, uidB].sort();
    return `${low}__${high}`;
  },

  subscribeStaffDirectory(
    onUpdate: (members: StaffDirectoryMember[]) => void,
    onError?: (err: unknown) => void
  ): () => void {
    const q = query(collection(db, 'staff_directory'), limit(200));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map(
            (d) =>
              stripTimestamps(d.data() as Record<string, unknown>) as unknown as StaffDirectoryMember
          )
          .filter((m) => m.is_active !== false)
          .sort((a, b) => (a.full_name || '').localeCompare(b.full_name || ''));
        onUpdate(list);
      },
      (err) => {
        if (onError) onError(err);
      }
    );
  },

  subscribeMemberSmsThreads(
    myUid: string,
    onUpdate: (threads: MemberSmsThread[]) => void,
    onError?: (err: unknown) => void
  ): () => void {
    const q = query(
      collection(db, 'member_sms_threads'),
      where('participants', 'array-contains', myUid),
      limit(200)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map(
            (d) =>
              stripTimestamps(d.data() as Record<string, unknown>) as unknown as MemberSmsThread
          )
          .sort((a, b) => (b.last_message_at || '').localeCompare(a.last_message_at || ''));
        onUpdate(list);
      },
      (err) => {
        if (onError) onError(err);
      }
    );
  },

  subscribeMemberSmsMessages(
    threadId: string,
    myUid: string,
    onUpdate: (messages: MemberSmsMessage[]) => void,
    onError?: (err: unknown) => void
  ): () => void {
    const q = query(
      collection(db, 'member_sms_threads', threadId, 'messages'),
      where('participants', 'array-contains', myUid),
      limit(250)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map(
            (d) =>
              stripTimestamps(d.data() as Record<string, unknown>) as unknown as MemberSmsMessage
          )
          .sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
        onUpdate(list);
      },
      (err) => {
        if (onError) onError(err);
      }
    );
  },

  async sendMemberTextSms(
    sender: StaffUser,
    recipientUid: string,
    rawText: string
  ): Promise<void> {
    const text = clip(rawText, 1000);
    if (!text) return;
    const [uidLow, uidHigh] = [sender.id, recipientUid].sort();
    const threadId = `${uidLow}__${uidHigh}`;
    const participants = [uidLow, uidHigh];
    const msgId = makeSafeDocId('msms');
    const nowIso = new Date().toISOString();

    const msgPayload = {
      id: msgId,
      thread_id: threadId,
      participants,
      sender_uid: sender.id,
      sender_name: clip(sender.full_name, 120) || 'Staff',
      sender_role: sender.role,
      sender_avatar_url: getSafeAvatarUrl(sender.avatar_url),
      recipient_uid: recipientUid,
      message_type: 'text' as const,
      text,
      voice_data_url: '',
      voice_duration_sec: 0,
      created_at: nowIso,
      createdAt: serverTimestamp(),
    };

    const threadRef = doc(db, 'member_sms_threads', threadId);
    const recipientIsLow = recipientUid === uidLow;
    try {
      await setDoc(doc(db, 'member_sms_threads', threadId, 'messages', msgId), msgPayload);

      const existingThread = await getDoc(threadRef);
      if (existingThread.exists()) {
        await updateDoc(threadRef, {
          unread_low: recipientIsLow ? increment(1) : 0,
          unread_high: recipientIsLow ? 0 : increment(1),
          last_sender_uid: sender.id,
          last_message_type: 'text',
          last_message_preview: clip(text, 160),
          last_message_at: nowIso,
          updated_at: nowIso,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(threadRef, {
          id: threadId,
          participants,
          uid_low: uidLow,
          uid_high: uidHigh,
          unread_low: recipientIsLow ? 1 : 0,
          unread_high: recipientIsLow ? 0 : 1,
          last_sender_uid: sender.id,
          last_message_type: 'text',
          last_message_preview: clip(text, 160),
          last_message_at: nowIso,
          created_at: nowIso,
          updated_at: nowIso,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `member_sms_threads/${threadId}/messages/${msgId}`
      );
    }
  },

  async sendMemberVoiceNote(
    sender: StaffUser,
    recipientUid: string,
    voiceDataUrl: string,
    durationSec: number,
    previewLabel = 'Voice note'
  ): Promise<void> {
    if (!isSafeAudioDataUrl(voiceDataUrl)) {
      throw new Error('Invalid voice recording');
    }
    const safeDuration = Math.min(120, Math.max(1, Math.round(durationSec)));
    const [uidLow, uidHigh] = [sender.id, recipientUid].sort();
    const threadId = `${uidLow}__${uidHigh}`;
    const participants = [uidLow, uidHigh];
    const msgId = makeSafeDocId('msms');
    const nowIso = new Date().toISOString();
    const mins = Math.floor(safeDuration / 60);
    const secs = String(safeDuration % 60).padStart(2, '0');
    const preview = clip(`${previewLabel} (${mins}:${secs})`, 160);

    const msgPayload = {
      id: msgId,
      thread_id: threadId,
      participants,
      sender_uid: sender.id,
      sender_name: clip(sender.full_name, 120) || 'Staff',
      sender_role: sender.role,
      sender_avatar_url: getSafeAvatarUrl(sender.avatar_url),
      recipient_uid: recipientUid,
      message_type: 'voice' as const,
      text: '',
      voice_data_url: voiceDataUrl,
      voice_duration_sec: safeDuration,
      created_at: nowIso,
      createdAt: serverTimestamp(),
    };

    const threadRef = doc(db, 'member_sms_threads', threadId);
    const recipientIsLow = recipientUid === uidLow;
    try {
      await setDoc(doc(db, 'member_sms_threads', threadId, 'messages', msgId), msgPayload);

      const existingThread = await getDoc(threadRef);
      if (existingThread.exists()) {
        await updateDoc(threadRef, {
          unread_low: recipientIsLow ? increment(1) : 0,
          unread_high: recipientIsLow ? 0 : increment(1),
          last_sender_uid: sender.id,
          last_message_type: 'voice',
          last_message_preview: preview,
          last_message_at: nowIso,
          updated_at: nowIso,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(threadRef, {
          id: threadId,
          participants,
          uid_low: uidLow,
          uid_high: uidHigh,
          unread_low: recipientIsLow ? 1 : 0,
          unread_high: recipientIsLow ? 0 : 1,
          last_sender_uid: sender.id,
          last_message_type: 'voice',
          last_message_preview: preview,
          last_message_at: nowIso,
          created_at: nowIso,
          updated_at: nowIso,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `member_sms_threads/${threadId}/messages/${msgId}`
      );
    }
  },

  async markMemberThreadRead(thread: MemberSmsThread, myUid: string): Promise<void> {
    const isLow = thread.uid_low === myUid;
    const unreadCount = isLow ? thread.unread_low : thread.unread_high;
    if (!unreadCount) return;

    const nowIso = new Date().toISOString();
    try {
      await updateDoc(doc(db, 'member_sms_threads', thread.id), {
        ...(isLow ? { unread_low: 0 } : { unread_high: 0 }),
        updated_at: nowIso,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Ignore transient permission or offline races
    }
  },

  // =========================================================================
  // ADMIN-ONLY: ARCHIVE, RESET & RESTORE SYSTEM DATA
  // =========================================================================
  async listDataArchives(): Promise<DataArchiveMetadata[]> {
    try {
      const q = query(
        collection(db, 'data_archives'),
        orderBy('created_at', 'desc'),
        limit(100)
      );
      const snap = await getDocs(q);
      return snap.docs.map(
        (d) => stripTimestamps(d.data() as Record<string, unknown>) as unknown as DataArchiveMetadata
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'data_archives');
    }
  },

  async loadDataArchive(archiveId: string): Promise<DataArchiveFull> {
    try {
      const metaSnap = await getDoc(doc(db, 'data_archives', archiveId));
      if (!metaSnap.exists()) {
        throw new Error('Archive not found.');
      }
      const meta = stripTimestamps(
        metaSnap.data() as Record<string, unknown>
      ) as unknown as DataArchiveMetadata;

      const data: Partial<Record<ArchiveCollectionName, Record<string, unknown>[]>> = {};
      let lastChunk: unknown = null;
      for (;;) {
        const q = lastChunk
          ? query(
              collection(db, 'data_archives', archiveId, 'chunks'),
              orderBy(documentId()),
              startAfter(lastChunk),
              limit(200)
            )
          : query(
              collection(db, 'data_archives', archiveId, 'chunks'),
              orderBy(documentId()),
              limit(200)
            );
        const snap = await getDocs(q);
        if (snap.empty) break;

        for (const chunkDoc of snap.docs) {
          const chunkData = chunkDoc.data() as Record<string, unknown>;
          const colName = String(chunkData.collection_name || '') as ArchiveCollectionName;
          const payloadJson = String(chunkData.payload_json || '[]');
          const parsed = JSON.parse(payloadJson) as Record<string, unknown>[];
          if (!data[colName]) data[colName] = [];
          data[colName]!.push(...parsed);
        }

        if (snap.size < 200) break;
        lastChunk = snap.docs[snap.docs.length - 1];
      }

      return { ...meta, data };
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `data_archives/${archiveId}`);
    }
  },

  async resetSystemDataWithArchive(params: {
    actor: StaffUser;
    scopes: ResetScopeKey[];
    resetType: 'full' | 'partial' | 'backup';
    label: string;
    notes: string;
    onProgress?: (step: string) => void;
  }): Promise<DataArchiveMetadata> {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Authentication required.');
    const uniqueScopes = Array.from(new Set(params.scopes));
    if (uniqueScopes.length === 0) {
      throw new Error('Select at least one data group to reset.');
    }

    const fetchCollectionRecords = async (
      colPath: string,
      pageSize: number
    ): Promise<Array<{ id: string; raw: Record<string, unknown> }>> => {
      const results: Array<{ id: string; raw: Record<string, unknown> }> = [];
      let lastSnap: unknown = null;
      for (;;) {
        const q = lastSnap
          ? query(
              collection(db, colPath),
              orderBy(documentId()),
              startAfter(lastSnap),
              limit(pageSize)
            )
          : query(collection(db, colPath), orderBy(documentId()), limit(pageSize));
        const snap = await getDocs(q);
        if (snap.empty) break;
        for (const d of snap.docs) {
          results.push({
            id: d.id,
            raw: stripTimestamps({ id: d.id, ...(d.data() as Record<string, unknown>) }),
          });
        }
        if (snap.size < pageSize) break;
        lastSnap = snap.docs[snap.docs.length - 1];
      }
      return results;
    };

    const targetCollections = resolveCollectionsForScopes(uniqueScopes);
    const archivedData: Partial<Record<ArchiveCollectionName, Record<string, unknown>[]>> = {};
    const counts: Partial<Record<ArchiveCollectionName, number>> = {};
    const deleteTargets: Array<{ path: string; id: string }> = [];

    params.onProgress?.('collecting');

    const topLevelFetchLimits: Partial<Record<ArchiveCollectionName, number>> = {
      categories: 400,
      suppliers: 400,
      products: 400,
      storefront_products: 400,
      product_images: 400,
      customers: 400,
      sales: 400,
      sale_items: 500,
      sale_returns: 400,
      cash_shifts: 400,
      debt_payments: 400,
      purchase_orders: 400,
      expenses: 400,
      customer_orders: 150,
      member_sms_threads: 150,
      audit_logs: 400,
    };

    for (const colName of targetCollections) {
      if (colName === 'order_messages' || colName === 'member_sms_messages') continue;
      const pageSize = topLevelFetchLimits[colName] ?? 300;
      const docs = await fetchCollectionRecords(colName, pageSize);
      archivedData[colName] = docs.map((item) => item.raw);
      counts[colName] = docs.length;

      // Capture nested subcollections before parent deletion
      if (colName === 'customer_orders' && targetCollections.includes('order_messages')) {
        const orderMsgs: Record<string, unknown>[] = [];
        for (const ord of docs) {
          const msgDocs = await fetchCollectionRecords(`customer_orders/${ord.id}/messages`, 150);
          for (const m of msgDocs) {
            orderMsgs.push(m.raw);
            deleteTargets.push({ path: `customer_orders/${ord.id}/messages`, id: m.id });
          }
        }
        archivedData.order_messages = orderMsgs;
        counts.order_messages = orderMsgs.length;
      }

      if (colName === 'member_sms_threads' && targetCollections.includes('member_sms_messages')) {
        const smsMsgs: Record<string, unknown>[] = [];
        for (const th of docs) {
          const msgDocs = await fetchCollectionRecords(`member_sms_threads/${th.id}/messages`, 250);
          for (const m of msgDocs) {
            smsMsgs.push(m.raw);
            deleteTargets.push({ path: `member_sms_threads/${th.id}/messages`, id: m.id });
          }
        }
        archivedData.member_sms_messages = smsMsgs;
        counts.member_sms_messages = smsMsgs.length;
      }
    }

    // Build deletion order: child docs first, then top-level child collections, then parents
    const topDeleteOrder: ArchiveCollectionName[] = [
      'sale_items',
      'sale_returns',
      'debt_payments',
      'purchase_orders',
      'sales',
      'cash_shifts',
      'expenses',
      'customers',
      'product_images',
      'storefront_products',
      'products',
      'categories',
      'suppliers',
      'customer_orders',
      'member_sms_threads',
      'audit_logs',
    ];
    for (const colName of topDeleteOrder) {
      if (!targetCollections.includes(colName)) continue;
      const rows = archivedData[colName] || [];
      for (const row of rows) {
        const rowId = String(row.id || '');
        if (rowId) deleteTargets.push({ path: colName, id: rowId });
      }
    }

    const totalRecords = Object.values(counts).reduce((sum, n) => sum + (n || 0), 0);

    // 1. Write immutable archive metadata & chunked JSON backup BEFORE deleting anything
    params.onProgress?.('archiving');
    const archiveId = makeSafeDocId('arch');
    const nowIso = new Date().toISOString();
    const defaultPrefix =
      params.resetType === 'backup'
        ? 'Manual Backup'
        : params.resetType === 'full'
          ? 'Full Reset'
          : 'Partial Reset';
    const safeLabel =
      clip(params.label, 120) || `${defaultPrefix} ${nowIso.slice(0, 10)}`;
    const safeNotes = clip(params.notes, 300);

    const chunkWrites: Array<{
      id: string;
      collection_name: ArchiveCollectionName;
      chunk_index: number;
      record_count: number;
      payload_json: string;
    }> = [];

    let chunkIndex = 0;
    for (const colName of targetCollections) {
      const rows = archivedData[colName] || [];
      if (rows.length === 0) continue;
      const chunks = chunkRecordsForArchive(rows);
      for (const ch of chunks) {
        chunkWrites.push({
          id: `chk-${String(chunkIndex).padStart(4, '0')}`,
          collection_name: colName,
          chunk_index: chunkIndex,
          record_count: ch.recordCount,
          payload_json: ch.payloadJson,
        });
        chunkIndex += 1;
      }
    }

    const metaPayload: DataArchiveMetadata & { createdAt: ReturnType<typeof serverTimestamp> } = {
      id: archiveId,
      label: safeLabel,
      notes: safeNotes,
      reset_type: params.resetType,
      scopes: uniqueScopes,
      counts,
      total_records: totalRecords,
      chunk_count: chunkWrites.length,
      created_by_uid: uid,
      created_by_name: clip(params.actor.full_name, 120) || 'Admin',
      created_at: nowIso,
      createdAt: serverTimestamp(),
    };

    try {
      await setDoc(doc(db, 'data_archives', archiveId), metaPayload);
      for (const ch of chunkWrites) {
        await setDoc(doc(db, 'data_archives', archiveId, 'chunks', ch.id), {
          id: ch.id,
          archive_id: archiveId,
          collection_name: ch.collection_name,
          chunk_index: ch.chunk_index,
          record_count: ch.record_count,
          payload_json: ch.payload_json,
          createdAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `data_archives/${archiveId}`);
    }

    // 2. Archive committed cleanly — batch-delete live records unless backup-only snapshot
    if (params.resetType !== 'backup') {
      params.onProgress?.('clearing');
      try {
        const BATCH_LIMIT = 350;
        for (let i = 0; i < deleteTargets.length; i += BATCH_LIMIT) {
          const slice = deleteTargets.slice(i, i + BATCH_LIMIT);
          const batch = writeBatch(db);
          for (const t of slice) {
            batch.delete(doc(db, t.path, t.id));
          }
          await batch.commit();
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, 'system_reset');
      }
    }

    // 3. Always leave a fresh audit log referencing the preserved archive
    await this.logAuditEvent({
      staff_id: uid,
      staff_name: clip(params.actor.full_name, 120) || 'Admin',
      action: params.resetType === 'backup' ? 'SYSTEM_BACKUP_CREATED' : 'SYSTEM_DATA_RESET',
      entity_type: 'data_archives',
      entity_id: archiveId,
      details:
        params.resetType === 'backup'
          ? `${safeLabel} (${uniqueScopes.join(', ')}) — ${totalRecords} records backed up`
          : `${safeLabel} (${uniqueScopes.join(', ')}) — ${totalRecords} records archived & cleared`,
    }).catch(() => undefined);

    broadcastDataMutation(
      params.resetType === 'backup' ? 'system_backup' : 'system_reset',
      params.actor.full_name,
      params.resetType === 'backup'
        ? `Manual backup created (${totalRecords} records)`
        : `System data reset & archived (${totalRecords} records)`,
      params.resetType === 'backup'
        ? `Nakala ya akiba imehifadhiwa (rekodi ${totalRecords})`
        : `Taarifa zimehifadhiwa na kurisetwa (rekodi ${totalRecords})`
    );

    const { createdAt: _omit, ...plainMeta } = metaPayload;
    void _omit;
    return plainMeta;
  },

  async backupDataArchiveOnly(params: {
    actor: StaffUser;
    scopes: ResetScopeKey[];
    label: string;
    notes: string;
    onProgress?: (step: string) => void;
  }): Promise<DataArchiveMetadata> {
    return this.resetSystemDataWithArchive({
      ...params,
      resetType: 'backup',
    });
  },

  async deleteDataArchive(archiveId: string, actor: StaffUser): Promise<void> {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Authentication required.');
    try {
      for (;;) {
        const chunkSnap = await getDocs(
          query(collection(db, 'data_archives', archiveId, 'chunks'), limit(300))
        );
        if (chunkSnap.empty) break;
        const batch = writeBatch(db);
        for (const chunkDoc of chunkSnap.docs) {
          batch.delete(chunkDoc.ref);
        }
        await batch.commit();
        if (chunkSnap.size < 300) break;
      }
      await deleteDoc(doc(db, 'data_archives', archiveId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `data_archives/${archiveId}`);
    }
    await this.logAuditEvent({
      staff_id: uid,
      staff_name: clip(actor.full_name, 120) || 'Admin',
      action: 'SYSTEM_ARCHIVE_DELETED',
      entity_type: 'data_archives',
      entity_id: archiveId,
      details: `Deleted archive ${archiveId}`,
    }).catch(() => undefined);
  },

  async restoreDataArchive(params: {
    actor: StaffUser;
    archiveId: string;
    scopes?: ResetScopeKey[];
    onProgress?: (step: string) => void;
  }): Promise<number> {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Authentication required.');

    params.onProgress?.('loading');
    const full = await this.loadDataArchive(params.archiveId);
    const chosenScopes =
      params.scopes && params.scopes.length > 0 ? params.scopes : full.scopes;
    const colsToRestore = resolveCollectionsForScopes(chosenScopes);

    const needsCreatedAt = new Set<ArchiveCollectionName>([
      'categories',
      'suppliers',
      'products',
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
    ]);
    const needsUpdatedAt = new Set<ArchiveCollectionName>([
      'categories',
      'suppliers',
      'products',
      'storefront_products',
      'product_images',
      'customers',
      'sales',
      'cash_shifts',
      'purchase_orders',
      'expenses',
      'customer_orders',
      'member_sms_threads',
    ]);

    params.onProgress?.('restoring');
    let restoredCount = 0;

    try {
      for (const colName of colsToRestore) {
        const rows = full.data[colName] || [];
        if (rows.length === 0) continue;

        const BATCH_LIMIT =
          colName === 'product_images' ? 20 : colName === 'member_sms_messages' ? 50 : 250;
        for (let i = 0; i < rows.length; i += BATCH_LIMIT) {
          const slice = rows.slice(i, i + BATCH_LIMIT);
          const batch = writeBatch(db);
          let hasOp = false;

          for (const rawRow of slice) {
            const cleaned = stripTimestamps(rawRow);
            const recId = String(cleaned.id || '');
            if (!recId) continue;

            const payload: Record<string, unknown> = { ...cleaned };
            if (needsCreatedAt.has(colName)) payload.createdAt = serverTimestamp();
            if (needsUpdatedAt.has(colName)) payload.updatedAt = serverTimestamp();

            let targetRef;
            if (colName === 'order_messages') {
              const orderId = String(cleaned.order_id || '');
              if (!orderId) continue;
              targetRef = doc(db, 'customer_orders', orderId, 'messages', recId);
            } else if (colName === 'member_sms_messages') {
              const threadId = String(cleaned.thread_id || '');
              if (!threadId) continue;
              targetRef = doc(db, 'member_sms_threads', threadId, 'messages', recId);
            } else {
              targetRef = doc(db, colName, recId);
            }

            batch.set(targetRef, payload);
            hasOp = true;
            restoredCount += 1;
          }

          if (hasOp) {
            await batch.commit();
          }
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `data_archives/${params.archiveId}/restore`);
    }

    await this.logAuditEvent({
      staff_id: uid,
      staff_name: clip(params.actor.full_name, 120) || 'Admin',
      action: 'SYSTEM_ARCHIVE_RESTORED',
      entity_type: 'data_archives',
      entity_id: params.archiveId,
      details: `Restored ${restoredCount} records from archive "${full.label}"`,
    }).catch(() => undefined);

    broadcastDataMutation(
      'system_restore',
      params.actor.full_name,
      `Restored ${restoredCount} records from archive`,
      `Rekodi ${restoredCount} zimerejeshwa kutoka kumbukumbu`
    );

    return restoredCount;
  },
};
