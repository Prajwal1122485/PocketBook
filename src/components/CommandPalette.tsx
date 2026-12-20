import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  Briefcase,
  CalendarDays,
  Coffee,
  FolderKanban,
  Handshake,
  Landmark,
  LayoutDashboard,
  ListOrdered,
  Moon,
  Printer,
  Search,
  Settings,
  Sun,
  Target,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AuthContext';
import { api } from '../lib/api';
import { todayIso } from '../lib/format';
import type { RouteId } from '../types';

interface PaletteAction {
  id: string;
  label: string;
  group: string;
  keywords: string;
  icon: React.ReactNode;
  run: () => void | Promise<void>;
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, setRoute, openTxModal, updateProfile, accounts, cashbooks, bumpData, toast } = useApp();
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
    }
  }, [open]);

  const actions = useMemo<PaletteAction[]>(() => {
    const defaultAcc = accounts.find((a) => a.isDefault && !a.isArchived) || accounts.find((a) => !a.isArchived);
    const cashAcc = accounts.find((a) => a.type === 'cash' && !a.isArchived) || defaultAcc;
    const personalCb = cashbooks.find((c) => c.type === 'personal') || cashbooks[0];

    const quickLog = async (title: string, amountCents: number) => {
      if (!cashAcc || !personalCb) return;
      try {
        await api('/api/transactions', {
          method: 'POST',
          body: {
            cashbookId: personalCb.id,
            type: 'expense',
            amountCents,
            accountId: cashAcc.id,
            categoryName: title.includes('Chai') || title.includes('Coffee') ? 'Snacks & Tea' : title.includes('Auto') ? 'Transport' : 'Food',
            title,
            txDate: todayIso(),
          },
        });
        bumpData();
        toast(`Quick logged ${title}!`);
        onClose();
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Failed to log', 'error');
      }
    };

    const nav = (id: RouteId, label: string, icon: React.ReactNode, keywords = ''): PaletteAction => ({
      id: `nav-${id}`,
      label: `Go to ${label}`,
      group: 'Navigation',
      keywords: `${label} ${keywords}`.toLowerCase(),
      icon,
      run: () => {
        setRoute(id);
        onClose();
      },
    });

    return [
      {
        id: 'add-exp',
        label: 'Add New Expense',
        group: 'Quick Actions',
        keywords: 'spend buy cost add expense tiny',
        icon: <ArrowUpRight className="w-4 h-4 text-[var(--expense)]" />,
        run: () => {
          onClose();
          openTxModal({ type: 'expense' });
        },
      },
      {
        id: 'add-inc',
        label: 'Add New Income / Pocket Money',
        group: 'Quick Actions',
        keywords: 'earn income family pocket money sip salary savings',
        icon: <ArrowDownLeft className="w-4 h-4 text-[var(--income)]" />,
        run: () => {
          onClose();
          openTxModal({ type: 'income' });
        },
      },
      {
        id: 'add-xfer',
        label: 'Transfer / ATM Cash Withdrawal',
        group: 'Quick Actions',
        keywords: 'transfer atm cash withdraw bank move',
        icon: <ArrowRightLeft className="w-4 h-4" />,
        run: () => {
          onClose();
          openTxModal({ type: 'transfer' });
        },
      },
      {
        id: 'log-chai',
        label: 'Instant Log: Chai / Tea (15)',
        group: 'Student 1-Click',
        keywords: 'tea chai snack instant quick 15',
        icon: <Coffee className="w-4 h-4 text-[#a16207]" />,
        run: () => quickLog('Chai / Tea', 1500),
      },
      {
        id: 'log-lunch',
        label: 'Instant Log: Canteen Lunch (60)',
        group: 'Student 1-Click',
        keywords: 'food canteen lunch meal mess 60',
        icon: <Coffee className="w-4 h-4 text-[#b45309]" />,
        run: () => quickLog('Canteen Lunch', 6000),
      },
      {
        id: 'log-auto',
        label: 'Instant Log: Auto / Bus Fare (30)',
        group: 'Student 1-Click',
        keywords: 'bus auto transport travel 30',
        icon: <Coffee className="w-4 h-4 text-[#1d4ed8]" />,
        run: () => quickLog('Auto / Bus Fare', 3000),
      },
      {
        id: 'toggle-theme',
        label: `Switch to ${user?.theme === 'dark' ? 'Clean Light' : 'Midnight Slate Dark'} Theme`,
        group: 'Preferences',
        keywords: 'theme dark light paper appearance color',
        icon: user?.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />,
        run: () => {
          void updateProfile({ theme: user?.theme === 'dark' ? 'light' : 'dark' });
          onClose();
        },
      },
      nav('dashboard', 'Dashboard', <LayoutDashboard className="w-4 h-4" />, 'home overview balance'),
      nav('money-flow', 'Money Flow (Split & PhonePe QR)', <ArrowRightLeft className="w-4 h-4" />, 'distribute primary secondary wallet phonepe emergency cycle'),
      nav('transactions', 'Transactions', <ListOrdered className="w-4 h-4" />, 'history search filter csv'),
      nav('calendar', 'Calendar', <CalendarDays className="w-4 h-4" />, 'dates daily month'),
      nav('accounts', 'Accounts & Cash', <Landmark className="w-4 h-4" />, 'bank wallet upi sbi hdfc'),
      nav('cashbook', 'Cashbook & Print', <Printer className="w-4 h-4" />, 'print statement pdf report'),
      nav('projects', 'Project Cashbook', <FolderKanban className="w-4 h-4" />, 'hackathon final year mini'),
      nav('teams', 'Team Cashbook', <Users className="w-4 h-4" />, 'club fest hostel group'),
      nav('business', 'Business Cashbook', <Briefcase className="w-4 h-4" />, 'freelance side hustle profit'),
      nav('budgets', 'Budgets & Savings', <Target className="w-4 h-4" />, 'goals piggy bank allowance calculator'),
      nav('student-tools', 'Splits & Recurring', <Handshake className="w-4 h-4" />, 'iou owe rent mess'),
      nav('settings', 'Settings & Security', <Settings className="w-4 h-4" />, 'currency font password backup'),
    ];
  }, [accounts, cashbooks, user?.theme, setRoute, openTxModal, updateProfile, bumpData, toast, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter((a) => a.label.toLowerCase().includes(q) || a.keywords.includes(q) || a.group.toLowerCase().includes(q));
  }, [actions, query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter' && filtered[activeIdx]) {
        e.preventDefault();
        void filtered[activeIdx].run();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, filtered, activeIdx, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[65] flex items-start justify-center pt-[12vh] px-4 bg-black/45 backdrop-blur-[3px] backdrop-fade no-print"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl bg-[var(--surface)] border border-[var(--border-strong)] shadow-2xl overflow-hidden modal-spring">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[var(--border)]">
          <Search className="w-4 h-4 text-[var(--ink-muted)] shrink-0" />
          <input
            autoFocus
            type="text"
            placeholder="Jump anywhere or type 'chai', 'print', 'budget'..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            className="w-full bg-transparent text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none"
          />
          <kbd className="text-[0.65rem] font-mono-nums px-1.5 py-0.5 rounded bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--ink-muted)]">
            ESC
          </kbd>
        </div>
        <div className="max-h-[360px] overflow-y-auto p-2 space-y-0.5">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--ink-muted)]">No matching actions found.</p>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => void item.run()}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left text-xs font-medium cursor-pointer transition-colors ${
                  idx === activeIdx
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className="shrink-0 opacity-85">{item.icon}</span>
                  <span className="truncate">{item.label}</span>
                </span>
                <span className="text-[0.65rem] text-[var(--ink-muted)] shrink-0">{item.group}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
