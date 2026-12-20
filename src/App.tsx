import { useEffect, useState } from 'react';
import { Menu, Moon, Plus, Search, Sun } from 'lucide-react';
import { AppProvider, useApp } from './context/AuthContext';
import { AuthScreen } from './components/AuthScreen';
import { Sidebar } from './components/Sidebar';
import { TransactionModal } from './components/TransactionModal';
import { CommandPalette } from './components/CommandPalette';
import { DashboardPage } from './pages/DashboardPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { CalendarPage } from './pages/CalendarPage';
import { AccountsPage } from './pages/AccountsPage';
import { CashbookPrintPage } from './pages/CashbookPrintPage';
import { SpecializedCashbooksPage } from './pages/SpecializedCashbooksPage';
import { BudgetsPage } from './pages/BudgetsPage';
import { StudentToolsPage } from './pages/StudentToolsPage';
import { SettingsPage } from './pages/SettingsPage';
import { MoneyFlowPage } from './pages/MoneyFlowPage';
import { Button } from './components/ui';

function AppShell() {
  const { user, loading, route, openTxModal, updateProfile } = useApp();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg)]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] flex items-center justify-center font-display font-semibold text-xl animate-pulse">
            P
          </div>
          <p className="text-xs text-[var(--ink-muted)]">Loading Pocketbook...</p>
        </div>
      </div>
    );
  }

  if (!user) return <AuthScreen />;

  const renderPage = () => {
    switch (route) {
      case 'dashboard':
        return <DashboardPage />;
      case 'money-flow':
        return <MoneyFlowPage />;
      case 'transactions':
        return <TransactionsPage />;
      case 'calendar':
        return <CalendarPage />;
      case 'accounts':
        return <AccountsPage />;
      case 'cashbook':
        return <CashbookPrintPage />;
      case 'projects':
        return <SpecializedCashbooksPage kind="project" />;
      case 'teams':
        return <SpecializedCashbooksPage kind="team" />;
      case 'business':
        return <SpecializedCashbooksPage kind="business" />;
      case 'budgets':
        return <BudgetsPage />;
      case 'student-tools':
        return <StudentToolsPage />;
      case 'settings':
        return <SettingsPage />;
      default:
        return <DashboardPage />;
    }
  };

  function toggleDarkMode() {
    if (!user) return;
    const next = user.theme === 'dark' ? 'light' : 'dark';
    void updateProfile({ theme: next });
  }

  return (
    <div className="min-h-screen flex bg-[var(--bg)] text-[var(--ink)] relative overflow-x-clip">
      {/* Subtle drifting ambient glow behind content */}
      <div className="app-aurora fixed inset-0 pointer-events-none z-0 no-print" aria-hidden="true" />

      <Sidebar mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)} />

      <div className="flex-1 min-w-0 flex flex-col relative z-10">
        {/* Top utility bar */}
        <header className="sticky top-0 z-20 h-14 bg-[var(--bg)]/80 backdrop-blur-md border-b border-[var(--border)] px-4 sm:px-6 flex items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-1.5 rounded-lg text-[var(--ink-secondary)] hover:bg-[var(--surface-muted)] cursor-pointer btn-animated"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="lg:hidden font-display text-base font-medium text-[var(--ink)]">Pocketbook</span>
            <span className="hidden sm:inline-flex items-center text-[0.72rem] font-medium px-2.5 py-1 rounded-full bg-[var(--surface)]/90 border border-[var(--border)] text-[var(--ink-secondary)] transition-all">
              {user.currency} · Cycle starts day {user.monthlyStartDay}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="hidden md:inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--surface)]/85 border border-[var(--border)] text-xs text-[var(--ink-muted)] hover:border-[var(--border-strong)] hover:text-[var(--ink)] cursor-pointer btn-animated"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Quick jump...</span>
              <kbd className="text-[0.62rem] font-mono-nums px-1.5 py-0.5 rounded bg-[var(--surface-muted)] border border-[var(--border)]">
                Ctrl+K
              </kbd>
            </button>
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              aria-label="Quick search"
              className="md:hidden p-2 rounded-lg text-[var(--ink-secondary)] hover:bg-[var(--surface-muted)] cursor-pointer btn-animated"
            >
              <Search className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={toggleDarkMode}
              title={user.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              aria-label="Toggle theme"
              className="p-2 rounded-lg text-[var(--ink-secondary)] hover:bg-[var(--surface-muted)] cursor-pointer btn-animated"
            >
              <span key={user.theme} className="inline-flex theme-icon-spin">
                {user.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </span>
            </button>
            <Button size="sm" onClick={() => openTxModal({ type: 'expense' })}>
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Add Entry</span>
            </Button>
          </div>
        </header>

        {/* Main page container with smooth transition on every route switch */}
        <main key={route} className="flex-1 w-full max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-6 animate-in">
          {renderPage()}
        </main>
      </div>

      <TransactionModal />
      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}
