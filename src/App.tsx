import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Boxes,
  CheckCircle2,
  ClipboardList,
  FileDown,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Receipt,
  RefreshCw,
  Settings,
  ShoppingCart,
  Sun,
  User,
  UserCog,
  Users,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import {
  canAccessModule,
  getDefaultModuleForUser,
  getRoleLabel,
  resolveUserPermissions,
} from './auth/permissions';
import { AccessDeniedView } from './components/AccessDeniedView';
import { AuthView } from './components/AuthView';
import { CustomerPortalView } from './components/CustomerPortalView';
import { CustomersModule } from './components/CustomersModule';
import { DashboardModule } from './components/DashboardModule';
import { DownloadsPanel } from './components/DownloadsPanel';
import { ExpensesModule } from './components/ExpensesModule';
import { InventoryModule } from './components/InventoryModule';
import { MembersSmsModule } from './components/MembersSmsModule';
import { OrdersModule } from './components/OrdersModule';
import { PosTerminalModule } from './components/PosTerminalModule';
import { ProfileModule, ProfileUpdateInput } from './components/ProfileModule';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallBanner';
import { SalesHistoryModule } from './components/SalesHistoryModule';
import { SettingsModule } from './components/SettingsModule';
import { StaffVerifiedBadge } from './components/StaffVerifiedBadge';
import { ToastContainer } from './components/ToastContainer';
import { UserManagementModule } from './components/UserManagementModule';
import { WelcomeScreen } from './components/WelcomeScreen';
import { createEmptySnapshot, DatabaseSnapshot } from './data/seedData';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { getDictionary } from './i18n/translations';
import { auth, db, isFirebaseConfigured, testConnection } from './lib/firebase';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import {
  FirebaseAccessDeniedError,
  firestoreRepository,
  PRESENCE_HEARTBEAT_MS,
  PRESENCE_STALE_MS,
} from './services/firestoreRepository';
import { ApiAuthError, posRepository } from './services/posRepository';
import {
  getTabSessionId,
  setInMemoryToken,
  subscribeDataSync,
} from './services/realtimeSync';
import {
  AppModule,
  CheckoutPayload,
  Customer,
  CustomerAccount,
  CustomerOrder,
  DebtPayment,
  Expense,
  Language,
  MemberSmsThread,
  OnlinePresenceEntry,
  PermissionKey,
  Product,
  RefundReason,
  SecurityStatusSummary,
  StaffDirectoryMember,
  StaffRole,
  StaffUser,
  StorefrontInfo,
  StoreSettings,
  Supplier,
  ThemeMode,
  ToastMessage,
} from './types/database';
import { getSafeAvatarUrl } from './utils/security';
import {
  isSoundMuted,
  playNewMessageChime,
  playNewOrderChime,
  setSoundMuted,
} from './utils/soundAlerts';

const UI_PREFS_KEY = 'sokopay_pos_ui_prefs_v1';

export default function App() {
  const [lang, setLang] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem(UI_PREFS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { lang?: Language };
        if (parsed.lang === 'sw' || parsed.lang === 'en') return parsed.lang;
      }
    } catch {
      // ignore
    }
    return 'en';
  });

  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(UI_PREFS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { theme?: ThemeMode };
        if (parsed.theme === 'dark' || parsed.theme === 'light') return parsed.theme;
      }
    } catch {
      // ignore
    }
    return 'light';
  });

  const [activeModule, setActiveModule] = useState<AppModule>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [snapshot, setSnapshot] = useState<DatabaseSnapshot>(() => createEmptySnapshot());
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  // Memory-only authenticated session state
  const [authReady, setAuthReady] = useState(false);
  const [portalMode, setPortalMode] = useState<'welcome' | 'staff' | 'customer'>('welcome');
  const [storefront, setStorefront] = useState<StorefrontInfo | null>(null);
  const [currentStaff, setCurrentStaff] = useState<StaffUser | null>(null);
  const [currentCustomer, setCurrentCustomer] = useState<CustomerAccount | null>(null);
  const [customerOrders, setCustomerOrders] = useState<CustomerOrder[]>([]);
  const [staffDirectory, setStaffDirectory] = useState<StaffDirectoryMember[]>([]);
  const [memberSmsThreads, setMemberSmsThreads] = useState<MemberSmsThread[]>([]);
  const [supabaseEmail, setSupabaseEmail] = useState<string | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [defaultAdminEmail, setDefaultAdminEmail] = useState('info@admin.co.tz');
  const [lockoutReason, setLockoutReason] = useState<string | null>(null);
  const [securityStatus, setSecurityStatus] = useState<SecurityStatusSummary | null>(null);

  const [onlineUsers, setOnlineUsers] = useState<OnlinePresenceEntry[]>([]);
  const [presenceNow, setPresenceNow] = useState<number>(() => Date.now());
  const [onlinePopoverOpen, setOnlinePopoverOpen] = useState(false);
  const onlinePopoverRef = useRef<HTMLDivElement | null>(null);
  const onlineMobileDialogRef = useRef<HTMLDivElement | null>(null);
  const lastUnauthorizedAuditRef = useRef<string | null>(null);
  const dataVersionRef = useRef<number>(0);
  const currentStaffRef = useRef<StaffUser | null>(null);
  const portalModeRef = useRef<'welcome' | 'staff' | 'customer'>('welcome');
  const seenOrderIdsRef = useRef<Set<string>>(new Set());
  const customerOrdersRef = useRef<CustomerOrder[]>([]);
  const ordersInitializedRef = useRef<boolean>(false);
  const activeModuleRef = useRef<AppModule>(activeModule);
  const lastPresenceModuleRef = useRef<AppModule | null>(null);
  const langRef = useRef<Language>(lang);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);
  const [soundMuted, setSoundMutedState] = useState<boolean>(() => isSoundMuted());
  const smsInitializedRef = useRef<boolean>(false);
  const prevSmsUnreadRef = useRef<number>(0);
  const t = getDictionary(lang);
  const currentTabId = getTabSessionId();

  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  useEffect(() => {
    currentStaffRef.current = currentStaff;
  }, [currentStaff]);

  useEffect(() => {
    portalModeRef.current = portalMode;
  }, [portalMode]);

  useEffect(() => {
    activeModuleRef.current = activeModule;
  }, [activeModule]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    document.documentElement.lang = lang;
    const appTitle =
      lang === 'sw'
        ? 'DP TECHNOLOGY — Duka Kiganjani Mwako'
        : 'DP TECHNOLOGY — Shop in Your Hands';
    document.title = appTitle;
    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) ogTitle.setAttribute('content', appTitle);
    const manifestLink = document.querySelector('link[rel="manifest"]');
    if (manifestLink) {
      manifestLink.setAttribute(
        'href',
        lang === 'sw' ? '/manifest-sw.webmanifest' : '/manifest-en.webmanifest'
      );
    }
    try {
      localStorage.setItem(UI_PREFS_KEY, JSON.stringify({ lang, theme }));
    } catch {
      // ignore
    }
  }, [lang, theme]);

  const notify = useCallback((type: ToastMessage['type'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const forceSessionLock = useCallback((reason: string | null) => {
    setInMemoryToken(null);
    currentStaffRef.current = null;
    setCurrentStaff(null);
    setSupabaseEmail(null);
    setOnlineUsers([]);
    setOnlinePopoverOpen(false);
    setSecurityStatus(null);
    setSnapshot(createEmptySnapshot());
    setLockoutReason(reason);
  }, []);

  const loadData = useCallback(
    async (
      showSpinner = false,
      overrideStaff?: StaffUser
    ): Promise<DatabaseSnapshot | null> => {
      if (showSpinner) setSyncing(true);
      try {
        if (isFirebaseConfigured) {
          const activeStaff = overrideStaff ?? currentStaffRef.current;
          if (!activeStaff) return null;
          const next = await firestoreRepository.fetchAll(activeStaff);
          setSnapshot(next);
          return next;
        }
        const next = await posRepository.fetchAll(lang);
        setSnapshot(next);
        if (typeof next.data_version === 'number') {
          dataVersionRef.current = next.data_version;
        }
        return next;
      } catch (err) {
        if (err instanceof ApiAuthError) {
          forceSessionLock(err.message);
          return null;
        }
        notify('error', err instanceof Error ? err.message : t.common.errorGeneric);
        return null;
      } finally {
        setLoading(false);
        setSyncing(false);
      }
    },
    [forceSessionLock, lang, notify, t.common.errorGeneric]
  );

  // Initial auth bootstrap (never loads protected data before authentication)
  useEffect(() => {
    let mounted = true;
    if (isFirebaseConfigured) {
      firestoreRepository
        .fetchStorefrontInfo()
        .then((info) => {
          if (mounted && info) setStorefront(info);
        })
        .catch(() => undefined);

      testConnection().catch((err) => {
        if (!mounted) return;
        notify('error', err instanceof Error ? err.message : t.common.errorGeneric);
      });

      const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
        if (!mounted) return;
        if (!fbUser) {
          currentStaffRef.current = null;
          setCurrentStaff(null);
          setCurrentCustomer(null);
          setCustomerOrders([]);
          setSnapshot(createEmptySnapshot());
          setAuthReady(true);
          setLoading(false);
          return;
        }
        if (!fbUser.providerData.some((p) => p.providerId === 'password')) {
          await firestoreRepository.signOut().catch(() => undefined);
          forceSessionLock(null);
          setCurrentCustomer(null);
          setAuthReady(true);
          setLoading(false);
          return;
        }

        // Route Customer Portal users cleanly without touching staff_users
        if (portalModeRef.current === 'customer') {
          try {
            const cust = await firestoreRepository.getCustomerAccount(fbUser.uid);
            if (!mounted) return;
            if (cust) {
              currentStaffRef.current = null;
              setCurrentStaff(null);
              setCurrentCustomer(cust);
              setLockoutReason(null);
            }
          } finally {
            if (mounted) {
              setAuthReady(true);
              setLoading(false);
            }
          }
          return;
        }

        // On fresh reload (welcome mode), restore customer session if present
        if (portalModeRef.current === 'welcome') {
          const existingCust = await firestoreRepository
            .getCustomerAccount(fbUser.uid)
            .catch(() => null);
          if (!mounted) return;
          if (existingCust) {
            currentStaffRef.current = null;
            setCurrentStaff(null);
            setCurrentCustomer(existingCust);
            setPortalMode('customer');
            setAuthReady(true);
            setLoading(false);
            return;
          }
        }

        try {
          const hadStaff = Boolean(currentStaffRef.current);
          const staffProfile = await firestoreRepository.ensureStaffProfile(
            fbUser,
            langRef.current
          );
          if (!mounted) return;
          setCurrentCustomer(null);
          currentStaffRef.current = staffProfile;
          setCurrentStaff(staffProfile);
          setPortalMode('staff');
          setLockoutReason(null);
          const nextSnapshot = await loadData(false, staffProfile);
          if (!mounted) return;
          if (!hadStaff && nextSnapshot) {
            setActiveModule(
              getDefaultModuleForUser(staffProfile, nextSnapshot.store_settings)
            );
          }
        } catch (err) {
          if (!mounted) return;
          if (err instanceof FirebaseAccessDeniedError) {
            forceSessionLock(err.message);
          } else {
            notify('error', err instanceof Error ? err.message : t.common.errorGeneric);
          }
        } finally {
          if (mounted) {
            setAuthReady(true);
            setLoading(false);
          }
        }
      });

      return () => {
        mounted = false;
        unsubscribe();
      };
    }

    if (!isSupabaseConfigured || !supabase) {
      posRepository
        .getAuthStatus()
        .then((status) => {
          if (!mounted) return;
          setNeedsSetup(status.needsSetup);
          if (status.defaultEmail) setDefaultAdminEmail(status.defaultEmail);
        })
        .catch(() => undefined)
        .finally(() => {
          if (!mounted) return;
          setAuthReady(true);
          setLoading(false);
        });
      return () => {
        mounted = false;
      };
    }

    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      const email = data.session?.user?.email ?? null;
      setSupabaseEmail(email);
      setAuthReady(true);
      if (email) {
        loadData(false).then((next) => {
          if (!mounted || !next) return;
          const matched = next.staff_users.find(
            (s) => s.email.toLowerCase() === email.toLowerCase()
          );
          if (matched && matched.is_active) {
            setCurrentStaff(matched);
          } else {
            supabase?.auth.signOut().catch(() => undefined);
            forceSessionLock(matched ? t.auth.lockedOutSuspended : t.auth.unregisteredError);
          }
        });
      } else {
        setLoading(false);
      }
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      const email = session?.user?.email ?? null;
      setSupabaseEmail(email);
      if (!email) {
        setCurrentStaff(null);
      }
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [
    forceSessionLock,
    loadData,
    notify,
    t.auth.lockedOutSuspended,
    t.auth.unregisteredError,
    t.common.errorGeneric,
  ]);

  // Keep currentStaff synced with live staff_users updates (Supabase / server mode)
  useEffect(() => {
    if (isFirebaseConfigured) return;
    if (!currentStaff) return;
    if (snapshot.staff_users.length === 0) return;

    const matched = snapshot.staff_users.find(
      (s) =>
        s.id === currentStaff.id ||
        (supabaseEmail && s.email.toLowerCase() === supabaseEmail.toLowerCase())
    );

    if (!matched || !matched.is_active) {
      if (isSupabaseConfigured && supabase) {
        supabase.auth.signOut().catch(() => undefined);
      }
      forceSessionLock(!matched ? t.auth.unregisteredError : t.auth.lockedOutSuspended);
      return;
    }

    const permsChanged =
      JSON.stringify(matched.permissions ?? []) !== JSON.stringify(currentStaff.permissions ?? []);
    const profileChanged =
      matched.phone !== currentStaff.phone ||
      (matched.sex ?? '') !== (currentStaff.sex ?? '') ||
      (matched.age ?? null) !== (currentStaff.age ?? null) ||
      (matched.date_of_birth ?? '') !== (currentStaff.date_of_birth ?? '') ||
      (matched.avatar_url ?? '') !== (currentStaff.avatar_url ?? '') ||
      (matched.address ?? '') !== (currentStaff.address ?? '') ||
      (matched.bio ?? '') !== (currentStaff.bio ?? '') ||
      (matched.emergency_contact ?? '') !== (currentStaff.emergency_contact ?? '');
    if (
      matched.role !== currentStaff.role ||
      matched.full_name !== currentStaff.full_name ||
      permsChanged ||
      profileChanged
    ) {
      setCurrentStaff(matched);
    }
  }, [
    snapshot.staff_users,
    currentStaff,
    supabaseEmail,
    forceSessionLock,
    t.auth.unregisteredError,
    t.auth.lockedOutSuspended,
  ]);

  const isAuthenticated = Boolean(currentStaff && currentStaff.is_active);

  // Real-time multi-tab sync (BroadcastChannel notifications)
  useEffect(() => {
    if (!isAuthenticated) return;

    const unsubscribe = subscribeDataSync((event) => {
      loadData(false);
      const summary = lang === 'sw' ? event.summarySw : event.summaryEn;
      if (summary) {
        notify('info', `${t.sync.liveUpdatePrefix}: ${summary}`);
      }
    });

    return unsubscribe;
  }, [isAuthenticated, lang, loadData, notify, t.sync.liveUpdatePrefix]);

  // Live Firebase revocation / role-change listener on current staff profile only
  useEffect(() => {
    if (!isFirebaseConfigured || !isAuthenticated || !currentStaff?.id) return;
    const unsub = onSnapshot(
      doc(db, 'staff_users', currentStaff.id),
      (snap) => {
        if (!snap.exists()) {
          firestoreRepository.signOut().catch(() => undefined);
          forceSessionLock(t.auth.unregisteredError);
          return;
        }
        const raw = snap.data() as Record<string, unknown>;
        const matched: StaffUser = {
          ...(raw as unknown as StaffUser),
          id: snap.id,
        };
        if (!matched.is_active) {
          firestoreRepository.signOut().catch(() => undefined);
          forceSessionLock(t.auth.lockedOutSuspended);
          return;
        }
        const prev = currentStaffRef.current;
        const permsChanged =
          JSON.stringify(matched.permissions ?? []) !==
          JSON.stringify(prev?.permissions ?? []);
        const profileChanged =
          matched.phone !== prev?.phone ||
          (matched.sex ?? '') !== (prev?.sex ?? '') ||
          (matched.age ?? null) !== (prev?.age ?? null) ||
          (matched.date_of_birth ?? '') !== (prev?.date_of_birth ?? '') ||
          (matched.avatar_url ?? '') !== (prev?.avatar_url ?? '') ||
          (matched.address ?? '') !== (prev?.address ?? '') ||
          (matched.bio ?? '') !== (prev?.bio ?? '') ||
          (matched.emergency_contact ?? '') !== (prev?.emergency_contact ?? '');
        if (
          matched.role !== prev?.role ||
          matched.full_name !== prev?.full_name ||
          permsChanged ||
          profileChanged
        ) {
          currentStaffRef.current = matched;
          setCurrentStaff(matched);
        }
      },
      (err) => {
        notify('error', err.message);
      }
    );
    return () => unsub();
  }, [
    isAuthenticated,
    currentStaff?.id,
    forceSessionLock,
    notify,
    t.auth.unregisteredError,
    t.auth.lockedOutSuspended,
  ]);

  // Server sync version polling (non-Supabase, non-Firebase hardened server mode)
  useEffect(() => {
    if (!isAuthenticated || isSupabaseConfigured || isFirebaseConfigured) return;

    const timer = window.setInterval(async () => {
      try {
        const version = await posRepository.getSyncVersion(lang);
        if (version > dataVersionRef.current) {
          dataVersionRef.current = version;
          await loadData(false);
        }
      } catch (err) {
        if (err instanceof ApiAuthError) {
          forceSessionLock(err.message);
        }
      }
    }, 4000);

    return () => window.clearInterval(timer);
  }, [isAuthenticated, lang, loadData, forceSessionLock]);

  // Supabase Realtime sync across all core tables
  useEffect(() => {
    if (isFirebaseConfigured || !isSupabaseConfigured || !supabase || !isAuthenticated) return;

    const tables = [
      'products',
      'sales',
      'sale_items',
      'sale_returns',
      'expenses',
      'customers',
      'debt_payments',
      'staff_users',
      'store_settings',
      'audit_logs',
    ];

    let channel = supabase.channel('sokoledger-realtime');
    for (const table of tables) {
      channel = channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table },
        () => {
          loadData(false);
        }
      );
    }
    channel.subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [isAuthenticated, loadData]);

  // Real-time active staff presence (Firebase Firestore or Server-backed)
  const currentStaffId = currentStaff?.id ?? '';
  const currentStaffName = currentStaff?.full_name ?? '';
  const currentStaffRole = currentStaff?.role ?? '';

  useEffect(() => {
    if (!isAuthenticated || !currentStaffId) {
      setOnlineUsers([]);
      lastPresenceModuleRef.current = null;
      return;
    }

    if (isFirebaseConfigured) {
      const staffObj = currentStaffRef.current;
      if (!staffObj) return;

      const sendBeat = () => {
        const latest = currentStaffRef.current;
        if (!latest) return;
        lastPresenceModuleRef.current = activeModuleRef.current;
        firestoreRepository
          .upsertPresence(currentTabId, latest, activeModuleRef.current)
          .catch(() => undefined);
      };

      const unsub = firestoreRepository.subscribeOnlinePresence(
        (entries) => {
          setOnlineUsers(entries);
          setPresenceNow(Date.now());
        },
        () => {
          // Silently ignore transient listener teardown during sign-out
        }
      );

      sendBeat();

      const heartbeatTimer = window.setInterval(() => {
        if (document.visibilityState !== 'hidden') {
          sendBeat();
        }
      }, PRESENCE_HEARTBEAT_MS);

      const staleTickTimer = window.setInterval(() => {
        setPresenceNow(Date.now());
      }, 15_000);

      const handleVisibility = () => {
        if (document.visibilityState === 'visible') {
          sendBeat();
          setPresenceNow(Date.now());
        }
      };

      const handleUnload = () => {
        firestoreRepository.removePresence(currentTabId).catch(() => undefined);
      };

      document.addEventListener('visibilitychange', handleVisibility);
      window.addEventListener('pagehide', handleUnload);
      window.addEventListener('beforeunload', handleUnload);

      return () => {
        unsub();
        window.clearInterval(heartbeatTimer);
        window.clearInterval(staleTickTimer);
        document.removeEventListener('visibilitychange', handleVisibility);
        window.removeEventListener('pagehide', handleUnload);
        window.removeEventListener('beforeunload', handleUnload);
      };
    }

    if (isSupabaseConfigured) {
      setOnlineUsers([]);
      return;
    }

    let active = true;
    const beat = async () => {
      try {
        const list = await posRepository.heartbeatPresence(activeModuleRef.current, lang);
        if (active) {
          setOnlineUsers(list);
          setPresenceNow(Date.now());
        }
      } catch (err) {
        if (active && err instanceof ApiAuthError) {
          forceSessionLock(err.message);
        }
      }
    };

    beat();
    const timer = window.setInterval(beat, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isAuthenticated, currentStaffId, currentStaffName, currentStaffRole, currentTabId, lang, forceSessionLock]);

  // Update active module in Firebase presence without resetting the live subscription
  useEffect(() => {
    if (!isAuthenticated || !isFirebaseConfigured || !currentStaffRef.current) return;
    if (lastPresenceModuleRef.current === activeModule) return;
    lastPresenceModuleRef.current = activeModule;
    firestoreRepository
      .upsertPresence(currentTabId, currentStaffRef.current, activeModule)
      .catch(() => undefined);
  }, [isAuthenticated, activeModule, currentTabId]);

  // Idle terminal auto-lock timer
  useEffect(() => {
    if (!isAuthenticated) return;
    const minutes = Math.min(120, Math.max(5, snapshot.store_settings.idle_lock_minutes ?? 15));
    const timeoutMs = minutes * 60 * 1000;
    let timerId = 0;

    const triggerLock = () => {
      if (isFirebaseConfigured) {
        firestoreRepository
          .removePresence(currentTabId)
          .catch(() => undefined)
          .finally(() => {
            firestoreRepository.signOut().catch(() => undefined);
          });
      } else {
        posRepository.logout().catch(() => undefined);
      }
      forceSessionLock(t.header.lockedNotice);
    };

    const resetTimer = () => {
      window.clearTimeout(timerId);
      timerId = window.setTimeout(triggerLock, timeoutMs);
    };

    const events: (keyof WindowEventMap)[] = [
      'mousemove',
      'keydown',
      'pointerdown',
      'touchstart',
    ];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    resetTimer();

    return () => {
      window.clearTimeout(timerId);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [isAuthenticated, snapshot.store_settings.idle_lock_minutes, forceSessionLock, t.header.lockedNotice, currentTabId]);

  // Close online staff popover on outside click or Escape key
  useEffect(() => {
    if (!onlinePopoverOpen) return;
    const handleClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (onlinePopoverRef.current?.contains(target)) return;
      if (onlineMobileDialogRef.current?.contains(target)) return;
      setOnlinePopoverOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOnlinePopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [onlinePopoverOpen]);

  // Deduplicate active online sessions by userId so count reflects unique people online
  const visibleOnlineUsers = useMemo(() => {
    const fresh = isFirebaseConfigured
      ? onlineUsers.filter(
          (entry) =>
            entry.sessionId === currentTabId ||
            presenceNow - entry.lastSeen <= PRESENCE_STALE_MS
        )
      : onlineUsers;

    const byUser = new Map<string, OnlinePresenceEntry>();
    for (const entry of fresh) {
      const key = entry.userId || entry.sessionId;
      const existing = byUser.get(key);
      if (!existing) {
        byUser.set(key, { ...entry, tabsCount: 1 });
      } else {
        const tabsCount = (existing.tabsCount ?? 1) + 1;
        const preferIncoming =
          entry.sessionId === currentTabId ||
          (existing.sessionId !== currentTabId && entry.lastSeen >= existing.lastSeen);
        byUser.set(key, {
          ...(preferIncoming ? entry : existing),
          tabsCount,
        });
      }
    }

    const myId = currentStaff?.id ?? '';
    return Array.from(byUser.values()).sort((a, b) => {
      if (a.userId === myId && b.userId !== myId) return -1;
      if (b.userId === myId && a.userId !== myId) return 1;
      return a.fullName.localeCompare(b.fullName);
    });
  }, [onlineUsers, presenceNow, currentTabId, currentStaff?.id]);

  const userPermissions = useMemo(
    () => resolveUserPermissions(currentStaff, snapshot.store_settings),
    [currentStaff, snapshot.store_settings]
  );

  const canManageOrders = userPermissions.has('orders.manage');
  const canChatWithCustomers = userPermissions.has('customers.chat');

  // Real-time Customer Orders listener + instant incoming order toast notifications for permitted staff
  useEffect(() => {
    if (
      !isFirebaseConfigured ||
      !isAuthenticated ||
      (!canManageOrders && !canChatWithCustomers)
    ) {
      setCustomerOrders([]);
      customerOrdersRef.current = [];
      seenOrderIdsRef.current = new Set();
      ordersInitializedRef.current = false;
      return;
    }

    const unsub = firestoreRepository.subscribeAllCustomerOrders(
      (list) => {
        if (!ordersInitializedRef.current) {
          seenOrderIdsRef.current = new Set(list.map((o) => o.id));
          ordersInitializedRef.current = true;
        } else {
          let remoteInventoryChanged = false;
          for (const order of list) {
            if (!seenOrderIdsRef.current.has(order.id)) {
              seenOrderIdsRef.current.add(order.id);
              if (order.inventory_sale_applied || order.inventory_restored) {
                remoteInventoryChanged = true;
              }
              if (order.status === 'pending') {
                const dict = getDictionary(langRef.current);
                playNewOrderChime();
                notify(
                  'info',
                  dict.orders.newOrderToast
                    .replace('{number}', order.order_number)
                    .replace('{name}', order.customer_name)
                );
              }
            } else if (order.inventory_sale_applied || order.inventory_restored) {
              const prev = customerOrdersRef.current.find((o) => o.id === order.id);
              if (
                prev &&
                ((!prev.inventory_sale_applied && order.inventory_sale_applied) ||
                  (!prev.inventory_restored && order.inventory_restored))
              ) {
                remoteInventoryChanged = true;
              }
            }
          }
          if (remoteInventoryChanged) {
            loadData(false).catch(() => undefined);
          }
        }
        customerOrdersRef.current = list;
        setCustomerOrders(list);
      },
      () => undefined
    );

    return () => unsub();
  }, [isAuthenticated, canManageOrders, canChatWithCustomers, notify, loadData]);

  const pendingOrdersCount = useMemo(
    () => customerOrders.filter((o) => o.status === 'pending').length,
    [customerOrders]
  );

  const ordersAlertCount = useMemo(() => {
    let total = 0;
    for (const o of customerOrders) {
      if (o.status === 'pending') total += 1;
      else if (canChatWithCustomers && o.staff_unread > 0) total += 1;
    }
    return total;
  }, [customerOrders, canChatWithCustomers]);

  // Real-time Staff Directory & Members SMS unread threads listener
  useEffect(() => {
    if (!isFirebaseConfigured || !isAuthenticated || !currentStaff?.id) {
      setStaffDirectory([]);
      setMemberSmsThreads([]);
      return;
    }

    const unsubDir = firestoreRepository.subscribeStaffDirectory(
      (members) => setStaffDirectory(members),
      () => undefined
    );
    const unsubThreads = firestoreRepository.subscribeMemberSmsThreads(
      currentStaff.id,
      (threads) => setMemberSmsThreads(threads),
      () => undefined
    );

    return () => {
      unsubDir();
      unsubThreads();
    };
  }, [isAuthenticated, currentStaff?.id]);

  const membersSmsUnread = useMemo(() => {
    if (!currentStaff?.id) return 0;
    let total = 0;
    for (const th of memberSmsThreads) {
      total += th.uid_low === currentStaff.id ? th.unread_low : th.unread_high;
    }
    return total;
  }, [memberSmsThreads, currentStaff?.id]);

  useEffect(() => {
    if (!isAuthenticated || !currentStaff?.id) {
      smsInitializedRef.current = false;
      prevSmsUnreadRef.current = 0;
      return;
    }
    if (!smsInitializedRef.current) {
      if (memberSmsThreads.length > 0) {
        smsInitializedRef.current = true;
        prevSmsUnreadRef.current = membersSmsUnread;
      }
      return;
    }
    if (membersSmsUnread > prevSmsUnreadRef.current) {
      playNewMessageChime();
    }
    prevSmsUnreadRef.current = membersSmsUnread;
  }, [isAuthenticated, currentStaff?.id, memberSmsThreads.length, membersSmsUnread]);

  const toggleSoundMute = useCallback(() => {
    setSoundMutedState((prev) => {
      const next = !prev;
      setSoundMuted(next);
      return next;
    });
  }, []);

  const allNavItems: { id: AppModule; label: string; icon: typeof LayoutDashboard }[] = useMemo(
    () => [
      { id: 'dashboard', label: t.nav.dashboard, icon: LayoutDashboard },
      { id: 'orders', label: t.nav.orders, icon: ClipboardList },
      { id: 'pos', label: t.nav.pos, icon: ShoppingCart },
      { id: 'sales', label: t.nav.sales, icon: Receipt },
      { id: 'inventory', label: t.nav.inventory, icon: Boxes },
      { id: 'customers', label: t.nav.customers, icon: Users },
      { id: 'expenses', label: t.nav.expenses, icon: Wallet },
      { id: 'users', label: t.nav.users, icon: UserCog },
      { id: 'settings', label: t.nav.settings, icon: Settings },
      { id: 'downloads', label: t.nav.downloads, icon: FileDown },
      { id: 'profile', label: t.nav.profile, icon: User },
      { id: 'members_sms', label: t.nav.membersSms, icon: MessageSquare },
    ],
    [t.nav]
  );

  const navItems = useMemo(
    () =>
      allNavItems.filter((item) =>
        canAccessModule(currentStaff, item.id, snapshot.store_settings)
      ),
    [allNavItems, currentStaff, snapshot.store_settings]
  );

  const canViewActiveModule = useMemo(
    () => canAccessModule(currentStaff, activeModule, snapshot.store_settings),
    [currentStaff, activeModule, snapshot.store_settings]
  );

  // Fetch security posture summary when viewing Settings & Security
  useEffect(() => {
    if (!isAuthenticated || activeModule !== 'settings') return;
    if (!userPermissions.has('settings.manage') && !userPermissions.has('audit.view')) {
      setSecurityStatus(null);
      return;
    }
    if (isFirebaseConfigured) {
      setSecurityStatus(
        firestoreRepository.getSecurityStatus(snapshot.store_settings.idle_lock_minutes ?? 15)
      );
      return;
    }
    let mounted = true;
    posRepository
      .getSecurityStatus(lang)
      .then((status) => {
        if (mounted) setSecurityStatus(status);
      })
      .catch(() => {
        if (mounted) setSecurityStatus(null);
      });
    return () => {
      mounted = false;
    };
  }, [
    isAuthenticated,
    activeModule,
    userPermissions,
    lang,
    snapshot.store_settings.idle_lock_minutes,
  ]);

  // Audit unauthorized access attempts once per restricted module transition
  useEffect(() => {
    if (!isAuthenticated || !currentStaff || canViewActiveModule) {
      lastUnauthorizedAuditRef.current = null;
      return;
    }

    const auditKey = `${currentStaff.id}:${activeModule}`;
    if (lastUnauthorizedAuditRef.current === auditKey) return;
    lastUnauthorizedAuditRef.current = auditKey;

    const entry = {
      staff_id: currentStaff.id,
      staff_name: currentStaff.full_name,
      action: 'UNAUTHORIZED_ATTEMPT',
      entity_type: 'module_guard',
      entity_id: activeModule,
      details: `${currentStaff.full_name} (${currentStaff.role}) denied access to ${activeModule}`,
    };

    if (isFirebaseConfigured) {
      firestoreRepository.logAuditEvent(entry).catch(() => undefined);
    } else {
      posRepository.logAuditEvent(entry, lang).catch(() => undefined);
    }
  }, [isAuthenticated, currentStaff, canViewActiveModule, activeModule, lang]);

  const handleSignIn = async (email: string, password: string) => {
    if (isFirebaseConfigured) {
      const staffUser = await firestoreRepository.signInWithEmail(email, password, lang);
      setLockoutReason(null);
      currentStaffRef.current = staffUser;
      setCurrentStaff(staffUser);
      const nextSnapshot = await loadData(false, staffUser);
      const defaultMod = getDefaultModuleForUser(
        staffUser,
        nextSnapshot?.store_settings ?? snapshot.store_settings
      );
      setActiveModule(defaultMod);
      notify('success', `${t.auth.welcomeBack}, ${staffUser.full_name}`);
      return;
    }

    const staffUser = await posRepository.authenticateStaff(email, password, lang);
    setLockoutReason(null);
    setCurrentStaff(staffUser);
    if (isSupabaseConfigured) {
      setSupabaseEmail(staffUser.email);
    }

    const nextSnapshot = await loadData(false);
    const defaultMod = getDefaultModuleForUser(
      staffUser,
      nextSnapshot?.store_settings ?? snapshot.store_settings
    );
    setActiveModule(defaultMod);
    notify('success', `${t.auth.welcomeBack}, ${staffUser.full_name}`);
  };

  const handleSetupAdmin = async (input: {
    fullName: string;
    email: string;
    password: string;
  }) => {
    const staffUser = await posRepository.claimInitialAdmin(input, lang);
    setNeedsSetup(false);
    setLockoutReason(null);
    setCurrentStaff(staffUser);
    const nextSnapshot = await loadData(false);
    const defaultMod = getDefaultModuleForUser(
      staffUser,
      nextSnapshot?.store_settings ?? snapshot.store_settings
    );
    setActiveModule(defaultMod);
    notify('success', `${t.auth.welcomeBack}, ${staffUser.full_name}`);
  };

  const handleSignOut = async () => {
    if (isFirebaseConfigured) {
      await firestoreRepository.removePresence(currentTabId).catch(() => undefined);
      await firestoreRepository.signOut();
    } else {
      await posRepository.logout();
    }
    forceSessionLock(null);
    setCurrentCustomer(null);
    setCustomerOrders([]);
    setPortalMode('welcome');
  };

  const handleCustomerSignOut = async () => {
    if (isFirebaseConfigured) {
      await firestoreRepository.signOut().catch(() => undefined);
    }
    setCurrentCustomer(null);
    setPortalMode('welcome');
  };

  const handleLockTerminal = async () => {
    if (isFirebaseConfigured) {
      await firestoreRepository.removePresence(currentTabId).catch(() => undefined);
      await firestoreRepository.signOut();
    } else {
      await posRepository.logout();
    }
    forceSessionLock(t.header.lockedNotice);
  };

  // Mutation handlers
  const actor = currentStaff
    ? { id: currentStaff.id, name: currentStaff.full_name }
    : { id: null, name: 'Staff' };

  const runMutation = async <T,>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof ApiAuthError) {
        forceSessionLock(err.message);
      }
      throw err;
    }
  };

  const handleCompleteSale = async (payload: CheckoutPayload) => {
    const result = await runMutation(() =>
      isFirebaseConfigured && currentStaff
        ? firestoreRepository.completeSale(
            payload,
            currentStaff,
            snapshot.store_settings,
            null,
            snapshot.customers
          )
        : posRepository.completeSale(payload, lang)
    );
    await loadData(false);
    return result;
  };

  const handleProcessRefund = async (
    saleId: string,
    payload: {
      reason: RefundReason;
      notes: string;
      restockItems: boolean;
      items: Array<{ sale_item_id: string; quantity: number }>;
    }
  ) => {
    await runMutation(async () => {
      if (isFirebaseConfigured && currentStaff) {
        const sale = snapshot.sales.find((s) => s.id === saleId);
        if (!sale) throw new Error(t.common.errorGeneric);
        await firestoreRepository.processRefund(
          sale,
          snapshot.sale_items,
          snapshot.products,
          null,
          payload,
          currentStaff
        );
        return;
      }
      await posRepository.processRefund(saleId, payload, actor.name, lang);
    });
    await loadData(false);
  };

  const handleSaveProduct = async (
    input: Omit<Product, 'id' | 'created_at'> & { id?: string }
  ) => {
    await runMutation(async () => {
      if (isFirebaseConfigured) {
        await firestoreRepository.saveProduct(input, actor.name);
        return;
      }
      await posRepository.saveProduct(input, actor, lang);
    });
    await loadData(false);
  };

  const handleDeleteProduct = async (productId: string) => {
    await runMutation(() =>
      isFirebaseConfigured
        ? firestoreRepository.deleteProduct(productId, actor.name)
        : posRepository.deleteProduct(productId, actor, lang)
    );
    await loadData(false);
  };

  const handleSaveCategory = async (input: { name_en: string; name_sw: string; slug: string }) => {
    const created = await runMutation(() =>
      isFirebaseConfigured
        ? firestoreRepository.saveCategory(input, actor.name)
        : posRepository.saveCategory(input, actor.name, lang)
    );
    await loadData(false);
    return created;
  };

  const handleSaveSupplier = async (input: Omit<Supplier, 'id' | 'created_at'>) => {
    const created = await runMutation(() =>
      isFirebaseConfigured
        ? firestoreRepository.saveSupplier(input, actor.name)
        : posRepository.saveSupplier(input, actor.name, lang)
    );
    await loadData(false);
    return created;
  };

  const handleSaveCustomer = async (input: Omit<Customer, 'id' | 'created_at'>) => {
    const created = await runMutation(() =>
      isFirebaseConfigured
        ? firestoreRepository.saveCustomer(input, actor.name)
        : posRepository.saveCustomer(input, actor.name, lang)
    );
    await loadData(false);
    return created;
  };

  const handleRecordDebtPayment = async (input: {
    customer_id: string;
    sale_id?: string | null;
    amount: number;
    payment_method: DebtPayment['payment_method'];
    notes: string;
    staff_id: string | null;
    staff_name: string;
  }) => {
    await runMutation(() =>
      isFirebaseConfigured
        ? firestoreRepository.recordDebtPayment(input, snapshot.customers)
        : posRepository.recordDebtPayment(input, lang)
    );
    await loadData(false);
  };

  const handleSaveExpense = async (input: Omit<Expense, 'id' | 'created_at'>) => {
    await runMutation(async () => {
      if (isFirebaseConfigured && currentStaff) {
        await firestoreRepository.saveExpense(input, currentStaff);
        return;
      }
      await posRepository.saveExpense(input, actor, lang);
    });
    await loadData(false);
  };

  const handleDeleteExpense = async (expenseId: string) => {
    await runMutation(() =>
      isFirebaseConfigured
        ? firestoreRepository.deleteExpense(expenseId, actor.name)
        : posRepository.deleteExpense(expenseId, actor, lang)
    );
    await loadData(false);
  };

  const handleSaveSettings = async (nextSettings: StoreSettings) => {
    await runMutation(async () => {
      if (isFirebaseConfigured) {
        await firestoreRepository.saveSettings(nextSettings, actor.name);
        return;
      }
      await posRepository.saveSettings(nextSettings, actor, lang);
    });
    setStorefront((prev) => ({
      id: prev?.id || 'main',
      store_name: nextSettings.store_name || prev?.store_name || 'DP TECHNOLOGY',
      store_tagline: nextSettings.store_tagline || prev?.store_tagline || '',
      currency_code: nextSettings.currency_code || prev?.currency_code || 'TZS',
      phone: nextSettings.phone || prev?.phone || '',
      address: nextSettings.address || prev?.address || '',
      delivery_fee:
        Number(nextSettings.delivery_fee ?? 0) > 0
          ? Number(nextSettings.delivery_fee)
          : 10000,
      payment_instructions: 'Selcom Lipa Namba: 70105879 · Jina: Penius Nkungu',
      updated_at: new Date().toISOString(),
    }));
    await loadData(false);
  };

  const handleChangeOwnPassword = async (currentPassword: string, newPassword: string) => {
    if (!currentStaff || currentStaff.role !== 'admin' || !currentStaff.is_active) {
      throw new Error(t.auth.adminOnlyPasswordControl);
    }
    await runMutation(async () => {
      if (isFirebaseConfigured) {
        await firestoreRepository.changeOwnPassword(
          currentPassword,
          newPassword,
          currentStaff,
          lang
        );
        return;
      }
      await posRepository.changeOwnPassword(currentPassword, newPassword, lang);
    });
  };

  const handleSaveStaffUser = async (input: {
    id?: string;
    full_name: string;
    email: string;
    phone: string;
    role: StaffRole;
    is_active: boolean;
    permissions: PermissionKey[];
    password?: string;
  }) => {
    await runMutation(async () => {
      if (isFirebaseConfigured && currentStaff) {
        await firestoreRepository.saveStaffUser(input, currentStaff, lang);
        return;
      }
      await posRepository.saveStaffUser(input, actor, lang);
    });
    await loadData(false);
  };

  const handleToggleStaffStatus = async (user: StaffUser, nextActive: boolean) => {
    await runMutation(() =>
      isFirebaseConfigured
        ? firestoreRepository.toggleStaffStatus(user, nextActive, actor.name)
        : posRepository.toggleStaffStatus(user, nextActive, actor, lang)
    );
    await loadData(false);
  };

  const handleResetStaffPassword = async (user: StaffUser, newPassword: string) => {
    if (!currentStaff || currentStaff.role !== 'admin' || !currentStaff.is_active) {
      throw new Error(t.auth.adminOnlyPasswordControl);
    }
    await runMutation(async () => {
      if (isFirebaseConfigured) {
        await firestoreRepository.sendStaffPasswordReset(user, currentStaff, lang);
        return;
      }
      await posRepository.resetStaffPassword(user, newPassword, actor, lang);
    });
    await loadData(false);
  };

  const handleDeleteStaffUser = async (user: StaffUser) => {
    await runMutation(() =>
      isFirebaseConfigured
        ? firestoreRepository.deleteStaffUser(user, actor.name)
        : posRepository.deleteStaffUser(user, actor, lang)
    );
    await loadData(false);
  };

  const handleSaveRoleTemplates = async (templates: Record<StaffRole, PermissionKey[]>) => {
    await runMutation(() =>
      isFirebaseConfigured
        ? firestoreRepository.saveRolePermissions(templates, actor.name)
        : posRepository.saveRolePermissions(templates, actor, lang)
    );
    await loadData(false);
  };

  const handleUpdateOwnProfile = async (input: ProfileUpdateInput) => {
    if (!currentStaff) return;
    if (isFirebaseConfigured) {
      const updated = await runMutation(() =>
        firestoreRepository.updateOwnProfile(currentStaff, input)
      );
      currentStaffRef.current = updated;
      setCurrentStaff(updated);
      setSnapshot((prev) => ({
        ...prev,
        staff_users: prev.staff_users.map((u) => (u.id === updated.id ? { ...u, ...updated } : u)),
      }));
      firestoreRepository
        .upsertPresence(currentTabId, updated, activeModuleRef.current)
        .catch(() => undefined);
      return;
    }

    // Local/non-Firebase fallback updates active session immediately
    const updated: StaffUser = {
      ...currentStaff,
      ...input,
    };
    currentStaffRef.current = updated;
    setCurrentStaff(updated);
    setSnapshot((prev) => ({
      ...prev,
      staff_users: prev.staff_users.map((u) => (u.id === updated.id ? { ...u, ...updated } : u)),
    }));
  };

  const mapsQuotaBanner = mapsQuotaExceeded ? (
    <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
      <span>
        Google Maps Platform quota reached. If you are the app owner, visit{' '}
        <a
          href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
          target="_blank"
          rel="noopener noreferrer"
          className="underline font-semibold text-amber-950 hover:text-amber-800"
        >
          maps developer site
        </a>{' '}
        for instructions to update your account.
      </span>
    </div>
  ) : null;

  // Show loading state cleanly while auth or initial database snapshot resolves
  if (!authReady || loading) {
    return (
      <>
        {mapsQuotaBanner}
        <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 gap-3">
          <div className="h-8 w-8 rounded-full border-2 border-emerald-600 border-t-transparent animate-spin" />
          <p className="text-xs font-medium">{t.common.loading}</p>
        </div>
      </>
    );
  }

  // Customer Portal (authenticated public shopper — zero staff/cost access)
  if (currentCustomer && !isAuthenticated) {
    return (
      <>
        {mapsQuotaBanner}
        <CustomerPortalView
          lang={lang}
          theme={theme}
          storefront={storefront}
          customer={currentCustomer}
          onToggleLang={setLang}
          onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          onBackToWelcome={() => setPortalMode('welcome')}
          onCustomerAuthenticated={(acct) => setCurrentCustomer(acct)}
          onCustomerSignOut={handleCustomerSignOut}
          onNotify={notify}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  // Two-Portal Welcome Screen & Portal-Specific Authentication Gates
  if (!isAuthenticated || !currentStaff) {
    if (portalMode === 'welcome') {
      return (
        <>
          {mapsQuotaBanner}
          <WelcomeScreen
            lang={lang}
            theme={theme}
            storefront={storefront}
            onToggleLang={setLang}
            onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            onSelectStaff={() => {
              setLockoutReason(null);
              setPortalMode('staff');
            }}
            onSelectCustomer={() => {
              setLockoutReason(null);
              setPortalMode('customer');
            }}
          />
          <ToastContainer toasts={toasts} onDismiss={dismissToast} />
        </>
      );
    }

    if (portalMode === 'customer') {
      return (
        <>
          {mapsQuotaBanner}
          <CustomerPortalView
            lang={lang}
            theme={theme}
            storefront={storefront}
            customer={null}
            onToggleLang={setLang}
            onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            onBackToWelcome={() => setPortalMode('welcome')}
            onCustomerAuthenticated={(acct) => {
              setCurrentCustomer(acct);
              setPortalMode('customer');
            }}
            onCustomerSignOut={handleCustomerSignOut}
            onNotify={notify}
          />
          <ToastContainer toasts={toasts} onDismiss={dismissToast} />
        </>
      );
    }

    return (
      <>
        {mapsQuotaBanner}
        <AuthView
          lang={lang}
          theme={theme}
          storeName={storefront?.store_name || 'DP TECHNOLOGY'}
          needsSetup={needsSetup}
          defaultAdminEmail={defaultAdminEmail}
          lockoutReason={lockoutReason}
          onToggleLang={setLang}
          onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          onBackToWelcome={() => setPortalMode('welcome')}
          onSignIn={handleSignIn}
          onSetupAdmin={handleSetupAdmin}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const activeNavLabel = navItems.find((n) => n.id === activeModule)?.label ?? t.nav.dashboard;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {mapsQuotaBanner}
      <div className="flex-1 flex min-w-0">
      {/* Mobile Sidebar Backdrop */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Left Sidebar Navigation */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col justify-between transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div>
          <div className="h-16 px-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="/logo.png"
                alt={snapshot.store_settings.store_name}
                className="h-8 w-8 rounded-lg object-cover shrink-0 shadow-xs"
              />
              <div className="min-w-0">
                <div className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-50 truncate">
                  {snapshot.store_settings.store_name}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {t.brandSubtitle}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="lg:hidden p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              aria-label="Close navigation"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <nav className="p-3 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeModule === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveModule(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-50'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate flex-1 text-left">
                    {item.id === 'orders' && pendingOrdersCount > 0
                      ? `${item.label} (${pendingOrdersCount})`
                      : item.id === 'members_sms' && membersSmsUnread > 0
                        ? `${item.label} (${membersSmsUnread})`
                        : item.label}
                  </span>
                  {item.id === 'orders' && ordersAlertCount > 0 && (
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${
                        active ? 'bg-white' : 'bg-amber-500'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  {item.id === 'members_sms' && membersSmsUnread > 0 && (
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${
                        active ? 'bg-white' : 'bg-emerald-500'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Authenticated Staff Session Footer */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {isFirebaseConfigured
              ? t.header.firebaseLive
              : isSupabaseConfigured
                ? t.header.supabaseLive
                : t.header.sandboxMode}
            <span aria-hidden="true"> · </span>
            <span className="font-mono">{snapshot.store_settings.currency_code}</span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveModule('profile');
                setMobileNavOpen(false);
              }}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-lg p-1 -m-1 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors"
              title={t.nav.profile}
            >
              {getSafeAvatarUrl(currentStaff.avatar_url) ? (
                <img
                  src={getSafeAvatarUrl(currentStaff.avatar_url)}
                  alt={currentStaff.full_name}
                  className="h-8 w-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                />
              ) : (
                <div className="h-8 w-8 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900 flex items-center justify-center text-xs font-bold shrink-0">
                  {currentStaff.full_name
                    .trim()
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((w) => w[0] || '')
                    .join('')
                    .toUpperCase() || '?'}
                </div>
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-1 text-xs font-semibold text-slate-900 dark:text-slate-100 min-w-0">
                  <span className="truncate">{currentStaff.full_name}</span>
                  <StaffVerifiedBadge role={currentStaff.role} size="xs" />
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {getRoleLabel(currentStaff.role, lang)}
                </div>
              </div>
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="rounded-lg border border-slate-200 dark:border-slate-700 p-2 text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors shrink-0"
              title={t.header.signOut}
              aria-label={t.header.signOut}
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Operator Identity Row */}
        <div className="sticky top-0 z-20 h-9 border-b border-slate-200/90 dark:border-slate-800 bg-gradient-to-r from-slate-50 via-white to-emerald-50/45 dark:from-slate-950 dark:via-slate-900 dark:to-emerald-950/30 px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0 text-xs">
            {getSafeAvatarUrl(currentStaff.avatar_url) ? (
              <img
                src={getSafeAvatarUrl(currentStaff.avatar_url)}
                alt=""
                className="h-5 w-5 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
            ) : (
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
            )}
            <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-slate-100 truncate">
              <span className="truncate">{currentStaff.full_name}</span>
              <StaffVerifiedBadge role={currentStaff.role} size="xs" />
            </span>
            <span className="text-slate-300 dark:text-slate-600 shrink-0" aria-hidden="true">
              -
            </span>
            <span className="font-medium text-emerald-700 dark:text-emerald-400 truncate">
              {getRoleLabel(currentStaff.role, lang)}
            </span>
          </div>
          <span className="hidden sm:inline font-mono text-[10px] uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500 shrink-0">
            {snapshot.store_settings.store_name}
          </span>
        </div>

        {/* Top Bar */}
        <header className="sticky top-9 z-30 h-16 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden rounded-lg border border-slate-200 dark:border-slate-800 p-2 text-slate-600 dark:text-slate-300"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 dark:text-slate-500 hidden sm:inline whitespace-nowrap">
                {snapshot.store_settings.store_name}
              </span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">/</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {activeNavLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Live Sync Indicator */}
            <div
              className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/40 px-2.5 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 whitespace-nowrap"
              title={t.header.syncedLive}
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>{t.header.syncedLive}</span>
            </div>

            {/* Active Staff Online Indicator + Popover */}
            <div className="relative" ref={onlinePopoverRef}>
              <button
                type="button"
                onClick={() => setOnlinePopoverOpen((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  onlinePopoverOpen
                    ? 'border-emerald-400 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                title={t.header.onlineTooltip}
                aria-label={`${t.header.activeOnline}: ${visibleOnlineUsers.length}`}
                aria-expanded={onlinePopoverOpen}
              >
                <span className="relative flex h-2 w-2 shrink-0">
                  {visibleOnlineUsers.length > 0 && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  )}
                  <span
                    className={`relative inline-flex rounded-full h-2 w-2 ${
                      visibleOnlineUsers.length > 0 ? 'bg-emerald-500' : 'bg-slate-400'
                    }`}
                  />
                </span>
                <Users className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="hidden xl:inline">{t.header.activeOnline}</span>
                <span className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                  {visibleOnlineUsers.length}
                </span>
              </button>

              {onlinePopoverOpen && (
                <div
                  role="dialog"
                  aria-label={t.header.activeOnline}
                  className="hidden md:flex flex-col absolute right-0 top-full mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl z-50 overflow-hidden max-h-96"
                >
                  <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 bg-slate-50/70 dark:bg-slate-950/50">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {t.header.activeOnline}
                      </span>
                    </div>
                    <span className="text-xs font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                      {visibleOnlineUsers.length} {t.header.onlineCountLabel}
                    </span>
                  </div>
                  <div className="overflow-y-auto overscroll-contain divide-y divide-slate-100 dark:divide-slate-800">
                    {visibleOnlineUsers.map((entry) => {
                      const isCurrentUser =
                        entry.userId === currentStaff.id || entry.sessionId === currentTabId;
                      return (
                        <div
                          key={entry.userId || entry.sessionId}
                          className="px-4 py-3 flex items-start gap-2.5"
                        >
                          <span className="mt-1.5 h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1 text-xs font-semibold text-slate-900 dark:text-slate-100 break-words leading-snug">
                              <span>{entry.fullName}</span>
                              <StaffVerifiedBadge role={entry.role} size="xs" />
                              {isCurrentUser && (
                                <span className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                                  ({t.header.youTag})
                                </span>
                              )}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                              <span>
                                {getRoleLabel(entry.role, lang)}
                                {(entry.tabsCount ?? 1) > 1
                                  ? ` · ${entry.tabsCount} ${t.header.tabsOpen}`
                                  : ''}
                              </span>
                              <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">•</span>
                              <span className="font-medium text-slate-700 dark:text-slate-300">
                                {t.nav[entry.module] ?? entry.module}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    {visibleOnlineUsers.length === 0 && (
                      <div className="px-4 py-5 text-center text-xs text-slate-500 dark:text-slate-400">
                        {t.header.noUsersOnline}
                      </div>
                    )}
                    {visibleOnlineUsers.length === 1 && (
                      <div className="px-4 py-2.5 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/30">
                        {t.header.noOtherOnline}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <OfflineIndicator lang={lang} />
            <PWAInstallButton lang={lang} compact />

            {/* Sound Alerts Mute / Unmute Toggle */}
            <button
              type="button"
              onClick={toggleSoundMute}
              className={`rounded-lg border p-2 transition-colors ${
                soundMuted
                  ? 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  : 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
              }`}
              title={soundMuted ? t.header.unmuteAlerts : t.header.muteAlerts}
              aria-label={soundMuted ? t.header.unmuteAlerts : t.header.muteAlerts}
            >
              {soundMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>

            {/* Instant EN / SW Language Switcher */}
            <div
              className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5"
              role="group"
              aria-label="Language switcher"
            >
              {(['en', 'sw'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLang(code)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold uppercase transition-colors whitespace-nowrap shrink-0 ${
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
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title={theme === 'dark' ? t.header.lightMode : t.header.darkMode}
              aria-label={theme === 'dark' ? t.header.lightMode : t.header.darkMode}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={handleLockTerminal}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-amber-700 hover:border-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 dark:hover:text-amber-300 transition-colors whitespace-nowrap"
              title={t.header.lockTerminal}
              aria-label={t.header.lockTerminal}
            >
              <Lock className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">{t.header.lockTerminal}</span>
            </button>

            <button
              type="button"
              onClick={() => loadData(true)}
              disabled={syncing}
              className="hidden sm:inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title={t.header.refresh}
              aria-label={t.header.refresh}
            >
              <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
            </button>

            {activeModule !== 'pos' && userPermissions.has('pos.sell') && (
              <button
                type="button"
                onClick={() => setActiveModule('pos')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
              >
                <ShoppingCart className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t.header.newSale}</span>
              </button>
            )}
          </div>
        </header>

        {/* Mobile & Small Tablet Online Users Modal (rendered outside backdrop-blur header so fixed spans full viewport) */}
        {onlinePopoverOpen && (
          <div className="md:hidden">
            <div
              className="fixed inset-0 bg-slate-950/40 backdrop-blur-[1px] z-40"
              onClick={() => setOnlinePopoverOpen(false)}
              aria-hidden="true"
            />
            <div
              ref={onlineMobileDialogRef}
              role="dialog"
              aria-modal="true"
              aria-label={t.header.activeOnline}
              className="fixed left-3 right-3 top-[72px] max-w-md mx-auto z-50 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[75vh]"
            >
              <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 bg-slate-50 dark:bg-slate-950/60">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shrink-0" />
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {t.header.activeOnline}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                    {visibleOnlineUsers.length} {t.header.onlineCountLabel}
                  </span>
                  <button
                    type="button"
                    onClick={() => setOnlinePopoverOpen(false)}
                    className="rounded-lg p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                    aria-label={t.common.close}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="overflow-y-auto overscroll-contain divide-y divide-slate-100 dark:divide-slate-800">
                {visibleOnlineUsers.map((entry) => {
                  const isCurrentUser =
                    entry.userId === currentStaff.id || entry.sessionId === currentTabId;
                  return (
                    <div
                      key={entry.userId || entry.sessionId}
                      className="px-4 py-3.5 flex items-start gap-3"
                    >
                      <span className="mt-1.5 h-2.5 w-2.5 rounded-full bg-emerald-500 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100 break-words leading-snug">
                          <span>{entry.fullName}</span>
                          <StaffVerifiedBadge role={entry.role} size="sm" />
                          {isCurrentUser && (
                            <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                              ({t.header.youTag})
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                          <span>
                            {getRoleLabel(entry.role, lang)}
                            {(entry.tabsCount ?? 1) > 1
                              ? ` · ${entry.tabsCount} ${t.header.tabsOpen}`
                              : ''}
                          </span>
                          <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">•</span>
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {t.nav[entry.module] ?? entry.module}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {visibleOnlineUsers.length === 0 && (
                  <div className="px-4 py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                    {t.header.noUsersOnline}
                  </div>
                )}
                {visibleOnlineUsers.length === 1 && (
                  <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/30">
                    {t.header.noOtherOnline}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {!canViewActiveModule ? (
            <AccessDeniedView
              lang={lang}
              onReturn={() =>
                setActiveModule(getDefaultModuleForUser(currentStaff, snapshot.store_settings))
              }
            />
          ) : (
            <>
              {activeModule === 'dashboard' && (
                <DashboardModule
                  lang={lang}
                  settings={snapshot.store_settings}
                  products={snapshot.products}
                  sales={snapshot.sales}
                  saleItems={snapshot.sale_items}
                  expenses={snapshot.expenses}
                  customers={snapshot.customers}
                  permissions={userPermissions}
                  onNavigate={setActiveModule}
                />
              )}

              {activeModule === 'pos' && (
                <PosTerminalModule
                  lang={lang}
                  settings={snapshot.store_settings}
                  categories={snapshot.categories}
                  products={snapshot.products}
                  customers={snapshot.customers}
                  currentStaff={currentStaff}
                  canDiscount={userPermissions.has('pos.discount')}
                  canCreditSale={userPermissions.has('customers.manage')}
                  canCreateCustomer={userPermissions.has('customers.manage')}
                  onCompleteSale={handleCompleteSale}
                  onSaveCustomer={handleSaveCustomer}
                  onNotify={notify}
                />
              )}

              {activeModule === 'sales' && (
                <SalesHistoryModule
                  lang={lang}
                  settings={snapshot.store_settings}
                  sales={snapshot.sales}
                  saleItems={snapshot.sale_items}
                  saleReturns={snapshot.sale_returns}
                  customers={snapshot.customers}
                  staffUsers={snapshot.staff_users}
                  canExport={userPermissions.has('finance.reports')}
                  canRefund={userPermissions.has('pos.void')}
                  onProcessRefund={handleProcessRefund}
                />
              )}

              {activeModule === 'orders' && (
                <OrdersModule
                  lang={lang}
                  orders={customerOrders}
                  currentStaff={currentStaff}
                  staffUsers={snapshot.staff_users}
                  canManage={canManageOrders}
                  canChat={canChatWithCustomers}
                  onOrderProcessed={async () => {
                    await loadData(false);
                  }}
                  onNotify={notify}
                />
              )}

              {activeModule === 'inventory' && (
                <InventoryModule
                  lang={lang}
                  settings={snapshot.store_settings}
                  products={snapshot.products}
                  categories={snapshot.categories}
                  suppliers={snapshot.suppliers}
                  canCreate={userPermissions.has('inventory.create')}
                  canEdit={userPermissions.has('inventory.edit')}
                  canViewCost={userPermissions.has('inventory.view_cost')}
                  canExport={
                    userPermissions.has('finance.reports') ||
                    userPermissions.has('inventory.edit')
                  }
                  onSaveProduct={handleSaveProduct}
                  onDeleteProduct={handleDeleteProduct}
                  onSaveCategory={handleSaveCategory}
                  onSaveSupplier={handleSaveSupplier}
                  onNotify={notify}
                />
              )}

              {activeModule === 'customers' && (
                <CustomersModule
                  lang={lang}
                  settings={snapshot.store_settings}
                  customers={snapshot.customers}
                  debtPayments={snapshot.debt_payments}
                  sales={snapshot.sales}
                  currentStaff={currentStaff}
                  onSaveCustomer={handleSaveCustomer}
                  onRecordDebtPayment={handleRecordDebtPayment}
                  onNotify={notify}
                />
              )}

              {activeModule === 'expenses' && (
                <ExpensesModule
                  lang={lang}
                  settings={snapshot.store_settings}
                  expenses={snapshot.expenses}
                  currentStaff={currentStaff}
                  staffUsers={snapshot.staff_users}
                  canCreate={userPermissions.has('expenses.create')}
                  canViewAll={userPermissions.has('expenses.view_all')}
                  canDelete={userPermissions.has('expenses.view_all')}
                  canExport={
                    userPermissions.has('finance.reports') ||
                    userPermissions.has('expenses.view_all')
                  }
                  onSaveExpense={handleSaveExpense}
                  onDeleteExpense={handleDeleteExpense}
                  onNotify={notify}
                />
              )}

              {activeModule === 'users' && (
                <UserManagementModule
                  lang={lang}
                  settings={snapshot.store_settings}
                  staffUsers={snapshot.staff_users}
                  currentStaff={currentStaff}
                  onlineUsers={visibleOnlineUsers}
                  firebaseMode={isFirebaseConfigured}
                  canManageUsers={userPermissions.has('users.manage')}
                  canManageRoles={userPermissions.has('roles.manage')}
                  onSaveUser={handleSaveStaffUser}
                  onToggleStatus={handleToggleStaffStatus}
                  onResetPassword={handleResetStaffPassword}
                  onDeleteUser={handleDeleteStaffUser}
                  onSaveRoleTemplates={handleSaveRoleTemplates}
                  onNotify={notify}
                />
              )}

              {activeModule === 'settings' && (
                <SettingsModule
                  lang={lang}
                  settings={snapshot.store_settings}
                  auditLogs={snapshot.audit_logs}
                  staffUsers={snapshot.staff_users}
                  securityStatus={securityStatus}
                  canManageSettings={userPermissions.has('settings.manage')}
                  canViewAudit={userPermissions.has('audit.view')}
                  canChangePassword={currentStaff.role === 'admin' && currentStaff.is_active}
                  isSuperAdmin={currentStaff.role === 'admin' && currentStaff.is_active}
                  currentStaff={currentStaff}
                  resetCounts={{
                    sales:
                      snapshot.sales.length +
                      snapshot.sale_items.length +
                      snapshot.sale_returns.length +
                      snapshot.cash_shifts.length,
                    orders: customerOrders.length,
                    expenses: snapshot.expenses.length,
                    customers: snapshot.customers.length + snapshot.debt_payments.length,
                    inventory:
                      snapshot.products.length +
                      snapshot.categories.length +
                      snapshot.suppliers.length,
                    purchasing: snapshot.purchase_orders.length,
                    member_sms: memberSmsThreads.length,
                    audit_logs: snapshot.audit_logs.length,
                  }}
                  onAfterDataReset={async () => {
                    await loadData(true);
                  }}
                  onSaveSettings={handleSaveSettings}
                  onChangePassword={handleChangeOwnPassword}
                  onNotify={notify}
                />
              )}

              {activeModule === 'downloads' && (
                <div className="space-y-6">
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
                      {t.settings.downloads.title}
                    </h1>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                      {t.settings.downloads.subtitle}
                    </p>
                  </div>
                  <DownloadsPanel
                    lang={lang}
                    currentStaff={currentStaff}
                    permissions={userPermissions}
                    reportData={{
                      settings: snapshot.store_settings,
                      categories: snapshot.categories,
                      suppliers: snapshot.suppliers,
                      products: snapshot.products,
                      customers: snapshot.customers,
                      sales: snapshot.sales,
                      saleItems: snapshot.sale_items,
                      debtPayments: snapshot.debt_payments,
                      expenses: snapshot.expenses,
                    }}
                    onLogExport={(reportType, fileName, periodLabel) => {
                      const entry = {
                        staff_id: currentStaff.id,
                        staff_name: currentStaff.full_name,
                        action: 'PDF_EXPORTED',
                        entity_type: 'reports',
                        entity_id: reportType,
                        details: `Downloaded ${fileName} (${periodLabel})`,
                      };
                      if (isFirebaseConfigured) {
                        firestoreRepository.logAuditEvent(entry).catch(() => undefined);
                      } else {
                        posRepository.logAuditEvent(entry, lang).catch(() => undefined);
                      }
                    }}
                    onNotify={notify}
                  />
                </div>
              )}

              {activeModule === 'profile' && (
                <ProfileModule
                  lang={lang}
                  currentStaff={currentStaff}
                  onSaveProfile={handleUpdateOwnProfile}
                  onNotify={notify}
                />
              )}

              {activeModule === 'members_sms' && (
                <MembersSmsModule
                  lang={lang}
                  currentStaff={currentStaff}
                  staffUsers={snapshot.staff_users}
                  directoryMembers={staffDirectory}
                  threads={memberSmsThreads}
                  onlineUsers={visibleOnlineUsers}
                  onNotify={notify}
                />
              )}
            </>
          )}
        </main>
      </div>
      </div>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
