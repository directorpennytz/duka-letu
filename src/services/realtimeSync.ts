const REMEMBER_EMAIL_KEY = 'sokoledger_remember_email_v1';
const SYNC_CHANNEL_NAME = 'sokoledger_sync_v1';

export interface SyncBroadcastEvent {
  type: 'DATA_MUTATION';
  senderSessionId: string;
  entity: string;
  actorName: string;
  summaryEn: string;
  summarySw: string;
  timestamp: number;
}

// Strict memory-only session token (never persisted to localStorage or sessionStorage)
let inMemoryAuthToken: string | null = null;
let cachedTabId: string | null = null;

function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sess-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function getInMemoryToken(): string | null {
  return inMemoryAuthToken;
}

export function setInMemoryToken(token: string | null): void {
  inMemoryAuthToken = token;
}

export function getTabSessionId(): string {
  if (cachedTabId) return cachedTabId;
  cachedTabId = createUuid();
  return cachedTabId;
}

export function setTabSessionId(sessionId: string): void {
  if (sessionId) {
    cachedTabId = sessionId;
  }
}

export function getRememberedEmail(): string {
  try {
    return localStorage.getItem(REMEMBER_EMAIL_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setRememberedEmail(email: string | null): void {
  try {
    if (email) {
      localStorage.setItem(REMEMBER_EMAIL_KEY, email.trim().toLowerCase());
    } else {
      localStorage.removeItem(REMEMBER_EMAIL_KEY);
    }
  } catch {
    // ignore storage failures
  }
}

export function broadcastDataMutation(
  entity: string,
  actorName: string,
  summaryEn: string,
  summarySw: string
): void {
  const payload: SyncBroadcastEvent = {
    type: 'DATA_MUTATION',
    senderSessionId: getTabSessionId(),
    entity,
    actorName,
    summaryEn,
    summarySw,
    timestamp: Date.now(),
  };

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
      channel.postMessage(payload);
      channel.close();
    } catch {
      // ignore if unsupported
    }
  }
}

export function subscribeDataSync(
  onSync: (event: SyncBroadcastEvent) => void
): () => void {
  const currentTabId = getTabSessionId();
  let bc: BroadcastChannel | null = null;

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      bc = new BroadcastChannel(SYNC_CHANNEL_NAME);
      bc.onmessage = (msg: MessageEvent<SyncBroadcastEvent>) => {
        if (!msg.data || msg.data.senderSessionId === currentTabId) return;
        onSync(msg.data);
      };
    } catch {
      bc = null;
    }
  }

  return () => {
    if (bc) {
      bc.close();
    }
  };
}
