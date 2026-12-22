import { initializeApp, getApps } from 'firebase/app';
import { getAuth, inMemoryPersistence, setPersistence } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId || '';
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId || '';

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.projectId &&
    firebaseConfig.firestoreDatabaseId &&
    firebaseConfig.projectId !== 'remixed-project-id'
);

export const BOOTSTRAP_ADMIN_EMAIL = 'directorpenny.tz@gmail.com';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);

export const auth = getAuth(app);

// Secondary isolated Auth instance used exclusively by Admin to create Email/Password staff accounts
// without signing the Admin out of their active session.
const SECONDARY_APP_NAME = 'sokoledger-admin-provisioner';
export async function getSecondaryAuth() {
  const existing = getApps().find((a) => a.name === SECONDARY_APP_NAME);
  const secondaryApp = existing ?? initializeApp(firebaseConfig, SECONDARY_APP_NAME);
  const secondaryAuth = getAuth(secondaryApp);
  await setPersistence(secondaryAuth, inMemoryPersistence);
  return secondaryAuth;
}

// CRITICAL: Pass the dedicated named database ID explicitly so this app stays isolated.
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  _operationType: OperationType,
  _path: string | null
): never {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const lower = raw.toLowerCase();
  if (lower.includes('permission') || lower.includes('missing or insufficient')) {
    throw new Error('Access denied. You do not have permission for this action.');
  }
  if (lower.includes('offline') || lower.includes('network')) {
    throw new Error('Connection lost. Please check your internet and try again.');
  }
  if (lower.includes('quota')) {
    throw new Error('Service limit reached. Please try again later.');
  }
  throw new Error('Unable to complete the request securely. Please try again.');
}

export function sanitizeEmailKey(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '_')
    .slice(0, 128);
}

export function makeSafeDocId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, '')
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

let connectionTested = false;

export async function testConnection(): Promise<void> {
  if (!isFirebaseConfigured || connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      throw new Error('Firebase Firestore client is offline. Please verify configuration.');
    }
    // Permission denied on test/connection confirms live connectivity against hardened rules.
  }
}
