import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { SplashBurst } from '../components/SplashBurst';
import type { Account, Cashbook, Category, PersistenceMeta, RouteId, Transaction, TxType, User } from '../types';

export interface TxModalDefaults {
  type?: TxType;
  cashbookId?: string;
  accountId?: string;
  txDate?: string;
  editingTx?: Transaction | null;
}

interface ToastItem {
  id: number;
  message: string;
  tone: 'success' | 'error' | 'info';
}

interface AppContextValue {
  user: User | null;
  persistence: PersistenceMeta | null;
  loading: boolean;
  accounts: Account[];
  totalBalanceCents: number;
  bankTotalCents: number;
  cashTotalCents: number;
  cashbooks: Cashbook[];
  categories: Category[];
  route: RouteId;
  setRoute: (r: RouteId) => void;
  filterAccountId: string | null;
  setFilterAccountId: (id: string | null) => void;
  filterCashbookId: string | null;
  setFilterCashbookId: (id: string | null) => void;
  dataVersion: number;
  bumpData: () => void;
  refreshReferenceData: () => Promise<void>;
  setUser: (u: User | null) => void;
  updateProfile: (patch: Partial<User>) => Promise<User>;
  logout: () => Promise<void>;
  openTxModal: (defaults?: TxModalDefaults) => void;
  closeTxModal: () => void;
  txModalOpen: boolean;
  txModalDefaults: TxModalDefaults;
  toast: (message: string, tone?: 'success' | 'error' | 'info') => void;
  triggerSplash: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [persistence, setPersistence] = useState<PersistenceMeta | null>(null);
  const [splashId, setSplashId] = useState(0);
  const [loading, setLoading] = useState(true);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [totalBalanceCents, setTotalBalanceCents] = useState(0);
  const [bankTotalCents, setBankTotalCents] = useState(0);
  const [cashTotalCents, setCashTotalCents] = useState(0);
  const [cashbooks, setCashbooks] = useState<Cashbook[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [route, setRoute] = useState<RouteId>('dashboard');
  const [filterAccountId, setFilterAccountId] = useState<string | null>(null);
  const [filterCashbookId, setFilterCashbookId] = useState<string | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [txModalDefaults, setTxModalDefaults] = useState<TxModalDefaults>({});
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toast = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'success') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  const applyThemeAttributes = useCallback((u: User | null) => {
    const root = document.documentElement;
    root.dataset.theme = u?.theme || 'light';
    root.dataset.accent = u?.accent || 'forest';
    root.dataset.fontSize = u?.fontSize || 'md';
  }, []);

  const setUser = useCallback(
    (u: User | null) => {
      setUserState(u);
      applyThemeAttributes(u);
    },
    [applyThemeAttributes],
  );

  const refreshReferenceData = useCallback(async () => {
    try {
      const [accRes, cbRes, catRes] = await Promise.all([
        api<{ accounts: Account[]; totalBalanceCents: number; bankTotalCents: number; cashTotalCents: number }>('/api/accounts'),
        api<{ cashbooks: Cashbook[] }>('/api/cashbooks'),
        api<{ categories: Category[] }>('/api/categories'),
      ]);
      setAccounts(accRes.accounts);
      setTotalBalanceCents(accRes.totalBalanceCents);
      setBankTotalCents(accRes.bankTotalCents);
      setCashTotalCents(accRes.cashTotalCents);
      setCashbooks(cbRes.cashbooks);
      setCategories(catRes.categories);
    } catch {
      // handled silently on auth loss
    }
  }, []);

  const bumpData = useCallback(() => {
    setDataVersion((v) => v + 1);
    void refreshReferenceData();
  }, [refreshReferenceData]);

  const triggerSplash = useCallback(() => {
    setSplashId((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api<{ user: User; persistence?: PersistenceMeta }>('/api/auth/me');
        if (!cancelled) {
          setUser(res.user);
          if (res.persistence) setPersistence(res.persistence);
          await refreshReferenceData();
        }
      } catch {
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [setUser, refreshReferenceData]);

  // Subtle session keep-alive ping every 10 minutes while tab is active
  useEffect(() => {
    if (!user) return;
    const timer = setInterval(() => {
      api<{ persistence?: PersistenceMeta }>('/api/auth/me')
        .then((res) => {
          if (res.persistence) setPersistence(res.persistence);
        })
        .catch(() => undefined);
    }, 10 * 60 * 1000);
    return () => clearInterval(timer);
  }, [user]);

  const updateProfile = useCallback(
    async (patch: Partial<User>) => {
      const res = await api<{ user: User }>('/api/profile', { method: 'PATCH', body: patch });
      setUser(res.user);
      setDataVersion((v) => v + 1);
      return res.user;
    },
    [setUser],
  );

  const logout = useCallback(async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setUser(null);
    setAccounts([]);
    setCashbooks([]);
    setCategories([]);
    setRoute('dashboard');
  }, [setUser]);

  const openTxModal = useCallback((defaults?: TxModalDefaults) => {
    setTxModalDefaults(defaults || {});
    setTxModalOpen(true);
  }, []);

  const closeTxModal = useCallback(() => {
    setTxModalOpen(false);
    setTxModalDefaults({});
  }, []);

  return (
    <AppContext.Provider
      value={{
        user,
        persistence,
        loading,
        accounts,
        totalBalanceCents,
        bankTotalCents,
        cashTotalCents,
        cashbooks,
        categories,
        route,
        setRoute,
        filterAccountId,
        setFilterAccountId,
        filterCashbookId,
        setFilterCashbookId,
        dataVersion,
        bumpData,
        refreshReferenceData,
        setUser,
        updateProfile,
        logout,
        openTxModal,
        closeTxModal,
        txModalOpen,
        txModalDefaults,
        toast,
        triggerSplash,
      }}
    >
      {children}
      <SplashBurst burstId={splashId} />
      {/* Toast stack */}
      <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-sm no-print pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto toast-slide px-4 py-2.5 rounded-xl border text-sm font-medium shadow-[var(--shadow-md)] flex items-center gap-2 ${
              t.tone === 'error'
                ? 'bg-[var(--expense)] text-white border-transparent'
                : 'bg-[var(--surface)] text-[var(--ink)] border-[var(--border-strong)]'
            }`}
          >
            {t.tone !== 'error' && (
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: t.tone === 'success' ? 'var(--accent)' : 'var(--ink-muted)' }}
              />
            )}
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
