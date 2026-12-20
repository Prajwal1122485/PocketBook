import React from 'react';
import {
  Briefcase,
  CalendarDays,
  FolderKanban,
  Handshake,
  Landmark,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Plus,
  Printer,
  Settings,
  Split,
  Target,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AuthContext';
import { formatMoney } from '../lib/format';
import { AnimatedMoney } from './AnimatedNumber';
import type { RouteId } from '../types';

interface NavGroup {
  label: string;
  items: Array<{ id: RouteId; label: string; icon: React.ReactNode }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [{ id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> }],
  },
  {
    label: 'Money',
    items: [
      { id: 'money-flow', label: 'Money Flow', icon: <Split className="w-4 h-4" /> },
      { id: 'transactions', label: 'Transactions', icon: <ListOrdered className="w-4 h-4" /> },
      { id: 'calendar', label: 'Calendar', icon: <CalendarDays className="w-4 h-4" /> },
      { id: 'accounts', label: 'Accounts & Cash', icon: <Landmark className="w-4 h-4" /> },
      { id: 'cashbook', label: 'Cashbook & Print', icon: <Printer className="w-4 h-4" /> },
    ],
  },
  {
    label: 'Cashbooks',
    items: [
      { id: 'projects', label: 'Project Cashbook', icon: <FolderKanban className="w-4 h-4" /> },
      { id: 'teams', label: 'Team Cashbook', icon: <Users className="w-4 h-4" /> },
      { id: 'business', label: 'Business Cashbook', icon: <Briefcase className="w-4 h-4" /> },
    ],
  },
  {
    label: 'Student Tools',
    items: [
      { id: 'budgets', label: 'Budgets & Savings', icon: <Target className="w-4 h-4" /> },
      { id: 'student-tools', label: 'Splits & Recurring', icon: <Handshake className="w-4 h-4" /> },
    ],
  },
  {
    label: 'System',
    items: [{ id: 'settings', label: 'Settings & Security', icon: <Settings className="w-4 h-4" /> }],
  },
];

export function Sidebar({
  mobileOpen,
  onCloseMobile,
}: {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  const { user, route, setRoute, totalBalanceCents, bankTotalCents, cashTotalCents, logout, openTxModal, setFilterAccountId, setFilterCashbookId } =
    useApp();

  function navigate(id: RouteId) {
    if (id === 'transactions') {
      setFilterAccountId(null);
      setFilterCashbookId(null);
    }
    setRoute(id);
    onCloseMobile();
  }

  const content = (
    <div className="h-full flex flex-col bg-[var(--sidebar-bg)] border-r border-[var(--border)] select-none">
      {/* Brand */}
      <div className="px-4 h-16 flex items-center justify-between border-b border-[var(--border)] shrink-0">
        <button
          type="button"
          onClick={() => navigate('dashboard')}
          className="flex items-center gap-2.5 cursor-pointer"
        >
          <div className="w-7 h-7 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] flex items-center justify-center font-display font-semibold text-base">
            P
          </div>
          <div className="text-left leading-tight">
            <span className="font-display text-base font-medium text-[var(--ink)] block">Pocketbook</span>
          </div>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="lg:hidden p-1.5 rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Live balance card */}
      <div className="px-3.5 pt-3.5 pb-2 shrink-0">
        <button
          type="button"
          onClick={() => navigate('accounts')}
          className="w-full text-left p-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
        >
          <p className="text-[0.66rem] uppercase tracking-wider font-medium text-[var(--ink-muted)]">Total Balance</p>
          <p className="font-mono-nums text-base font-semibold text-[var(--ink)] mt-0.5 truncate">
            <AnimatedMoney valueCents={totalBalanceCents} currency={user?.currency} />
          </p>
          <div className="flex items-center justify-between text-[0.68rem] text-[var(--ink-muted)] mt-2 pt-2 border-t border-[var(--border)]">
            <span>Bank <AnimatedMoney valueCents={bankTotalCents} currency={user?.currency} compact /></span>
            <span>Cash <AnimatedMoney valueCents={cashTotalCents} currency={user?.currency} compact /></span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            onCloseMobile();
            openTxModal({ type: 'expense' });
          }}
          className="mt-2.5 w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] text-xs font-semibold cursor-pointer shadow-xs btn-animated btn-shimmer"
        >
          <Plus className="w-3.5 h-3.5" /> Quick Add Entry
        </button>
      </div>

      {/* Nav links */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-2 space-y-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <p className="px-2.5 mb-1 text-[0.65rem] uppercase tracking-wider font-semibold text-[var(--ink-muted)]">
              {group.label}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = route === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`nav-item-anim w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[0.82rem] font-medium cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] shadow-xs'
                        : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <span className={`nav-icon-anim ${active ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]'}`}>{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* User footer */}
      <div className="p-3 border-t border-[var(--border)] shrink-0">
        <div className="flex items-center justify-between gap-2 px-1">
          <button
            type="button"
            onClick={() => navigate('settings')}
            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
          >
            <div className="w-8 h-8 rounded-full bg-[var(--surface-muted)] border border-[var(--border-strong)] flex items-center justify-center text-xs font-semibold text-[var(--ink)] shrink-0">
              {(user?.name || 'U')
                .split(' ')
                .map((s) => s[0])
                .join('')
                .slice(0, 2)
                .toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--ink)] truncate group-hover:text-[var(--accent)]">{user?.name}</p>
              <p className="text-[0.68rem] text-[var(--ink-muted)] truncate">{user?.collegeName || user?.email}</p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            title="Sign out"
            aria-label="Sign out"
            className="p-1.5 rounded-lg text-[var(--ink-muted)] hover:bg-[var(--expense-soft)] hover:text-[var(--expense)] cursor-pointer transition-colors shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop rail */}
      <aside className="hidden lg:block w-[244px] shrink-0 h-screen sticky top-0 no-print">{content}</aside>
      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex no-print">
          <div className="fixed inset-0 bg-black/40 backdrop-fade" onClick={onCloseMobile} />
          <aside className="relative z-10 w-[264px] max-w-[85vw] h-full shadow-2xl drawer-slide-in">{content}</aside>
        </div>
      )}
    </>
  );
}
