import { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowRightLeft,
  ArrowUpRight,
  Banknote,
  Briefcase,
  Building2,
  ChevronLeft,
  ChevronRight,
  FolderKanban,
  Handshake,
  Plus,
  Printer,
  Target,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { formatMoney, formatShortDate } from '../lib/format';
import { useApp } from '../context/AuthContext';
import type { DashboardData } from '../types';
import { Badge, Button, Card, EmptyState } from '../components/ui';
import { AnimatedMoney } from '../components/AnimatedNumber';
import { PocketMascot } from '../components/PocketMascot';

export function DashboardPage() {
  const { user, dataVersion, openTxModal, setRoute, setFilterAccountId, setFilterCashbookId } = useApp();
  const [cycleOffset, setCycleOffset] = useState(0);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await api<DashboardData>(`/api/dashboard?cycleOffset=${cycleOffset}`);
        if (active) setData(res);
      } catch {
        // handled silently
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [cycleOffset, dataVersion]);

  const currency = user?.currency || 'INR';

  if (loading || !data) {
    return (
      <div className="space-y-4 animate-in">
        <div className="h-8 w-64 skeleton-shimmer rounded-lg" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-32 skeleton-shimmer border border-[var(--border)] rounded-xl" />
          ))}
        </div>
        <div className="h-72 skeleton-shimmer border border-[var(--border)] rounded-xl" />
      </div>
    );
  }

  const { kpis, cycle, accounts, expenseBreakdown, trendSeries, recentTransactions, goals, splitsSummary, cashbooks, insights, persistence } = data;
  const activeAccounts = accounts.filter((a) => !a.isArchived);
  const budgetPct =
    kpis.monthlyExpenseBudgetCents > 0
      ? Math.min(100, Math.round((kpis.expenseCents / kpis.monthlyExpenseBudgetCents) * 100))
      : 0;
  const overBudget = kpis.monthlyExpenseBudgetCents > 0 && kpis.expenseCents > kpis.monthlyExpenseBudgetCents;

  const specializedBooks = {
    project: cashbooks.filter((c) => c.type === 'project'),
    team: cashbooks.filter((c) => c.type === 'team'),
    business: cashbooks.filter((c) => c.type === 'business'),
  };

  return (
    <div className="space-y-6 animate-in">
      {/* Warning if running on Render without persistent DATABASE_URL */}
      {persistence?.ephemeralWarning && (
        <div className="p-3.5 rounded-xl bg-[var(--warn-soft)] border border-[var(--warn)]/30 text-xs text-[var(--warn)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span>
            <strong>Action needed for permanent storage:</strong> Render free tier wipes local SQLite files when idle.
            Set a free <code>DATABASE_URL</code> (Neon or Supabase Postgres) in Render Environment Variables to save all accounts forever.
          </span>
        </div>
      )}

      {/* Modern Hero Welcome Banner with Animated Mascot */}
      <Card className="p-5 sm:p-6 hero-card-glow flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0 relative z-10">
          <PocketMascot mood={insights?.healthMood || 'steady'} />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[0.7rem] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                {insights?.healthMood === 'great'
                  ? 'Saving Strong'
                  : insights?.healthMood === 'alert'
                    ? 'Over Budget'
                    : insights?.healthMood === 'caution'
                      ? 'Watch Spending'
                      : cycleOffset === 0
                        ? 'Current Cycle'
                        : 'Past Cycle'}
              </span>
              {persistence?.isPersistentCloud && (
                <span className="inline-flex items-center gap-1 text-[0.68rem] font-medium text-[var(--income)]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--income)] animate-pulse" />
                  Cloud Saved
                </span>
              )}
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)] mt-1 truncate">
              Good to see you, {user?.name.split(' ')[0]}
            </h1>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              {insights?.healthMood === 'great'
                ? `Awesome pace — you're saving ${kpis.savingsRate}% of your income this cycle!`
                : insights?.healthMood === 'alert'
                  ? `You've crossed your monthly budget cap. Let's review your top categories.`
                  : insights?.topCategory
                    ? `Top spend: ${insights.topCategory.name} (${insights.topCategory.sharePct}%) · Cycle starts day ${user?.monthlyStartDay || 1}`
                    : `Cycle starts day ${user?.monthlyStartDay || 1} · Log even tiny ₹5 expenses in 1 click.`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 relative z-10 shrink-0">
          <div className="inline-flex items-center bg-[var(--surface)] border border-[var(--border)] rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setCycleOffset((o) => o - 1)}
              aria-label="Previous cycle"
              className="p-1.5 rounded-md hover:bg-[var(--surface-muted)] text-[var(--ink-secondary)] cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2.5 text-xs font-medium text-[var(--ink)] whitespace-nowrap">{cycle.label}</span>
            <button
              type="button"
              onClick={() => setCycleOffset((o) => Math.min(1, o + 1))}
              aria-label="Next cycle"
              className="p-1.5 rounded-md hover:bg-[var(--surface-muted)] text-[var(--ink-secondary)] cursor-pointer disabled:opacity-40"
              disabled={cycleOffset >= 1}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          {cycleOffset !== 0 && (
            <Button size="sm" variant="secondary" onClick={() => setCycleOffset(0)}>
              Today
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => setRoute('cashbook')}>
            <Printer className="w-3.5 h-3.5" /> Print
          </Button>
        </div>
      </Card>

      {/* FRONT INTERFACE HERO: Balance, Income, Expenses */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 stagger-children">
        <Card className="p-5 relative overflow-hidden">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-[var(--ink-muted)] uppercase tracking-wider">Total Balance</p>
              <p className="font-mono-nums text-3xl font-semibold text-[var(--ink)] mt-2 tracking-tight">
                <AnimatedMoney valueCents={kpis.balanceCents} currency={currency} />
              </p>
            </div>
            <div className="w-9 h-9 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center float-slow">
              <Wallet className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-center gap-3 mt-4 pt-3 border-t border-[var(--border)] text-xs text-[var(--ink-secondary)]">
            <span className="flex items-center gap-1">
              <Building2 className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
              Bank: <strong className="font-mono-nums text-[var(--ink)]"><AnimatedMoney valueCents={kpis.bankTotalCents} currency={currency} compact /></strong>
            </span>
            <span className="text-[var(--border-strong)]">•</span>
            <span className="flex items-center gap-1">
              <Banknote className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
              Cash: <strong className="font-mono-nums text-[var(--ink)]"><AnimatedMoney valueCents={kpis.cashTotalCents} currency={currency} compact /></strong>
            </span>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-[var(--ink-muted)] uppercase tracking-wider">Income (Cycle)</p>
              <p className="font-mono-nums text-3xl font-semibold text-[var(--income)] mt-2 tracking-tight">
                <AnimatedMoney valueCents={kpis.incomeCents} currency={currency} />
              </p>
            </div>
            <div className="w-9 h-9 rounded-lg bg-[var(--income-soft)] text-[var(--income)] flex items-center justify-center">
              <ArrowDownLeft className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-center justify-between mt-4 pt-3 border-t border-[var(--border)] text-xs">
            <span className="text-[var(--ink-muted)]">
              Savings rate:{' '}
              <strong className={kpis.savingsRate >= 0 ? 'text-[var(--income)]' : 'text-[var(--expense)]'}>
                {kpis.savingsRate}%
              </strong>
            </span>
            <button
              type="button"
              onClick={() => openTxModal({ type: 'income' })}
              className="font-medium text-[var(--accent)] hover:underline cursor-pointer"
            >
              + Add income
            </button>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-[var(--ink-muted)] uppercase tracking-wider">Expenses (Cycle)</p>
              <p className="font-mono-nums text-3xl font-semibold text-[var(--expense)] mt-2 tracking-tight">
                <AnimatedMoney valueCents={kpis.expenseCents} currency={currency} />
              </p>
            </div>
            <div className="w-9 h-9 rounded-lg bg-[var(--expense-soft)] text-[var(--expense)] flex items-center justify-center">
              <ArrowUpRight className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 mt-4 pt-3 border-t border-[var(--border)] text-xs">
            <span className="text-[var(--ink-muted)] truncate">
              {cycle.daysRemaining > 0 ? (
                <>
                  Safe/day:{' '}
                  <strong className="font-mono-nums text-[var(--ink)]">
                    {formatMoney(kpis.safeToSpendPerDayCents, currency, { compact: true })}
                  </strong>{' '}
                  <span className="whitespace-nowrap">· {cycle.daysRemaining}d left</span>
                </>
              ) : (
                `${kpis.txCount} entries this cycle`
              )}
            </span>
            <button
              type="button"
              onClick={() => openTxModal({ type: 'expense' })}
              className="font-medium text-[var(--accent)] hover:underline cursor-pointer whitespace-nowrap shrink-0"
            >
              + Add expense
            </button>
          </div>
        </Card>
      </div>

      {/* Smart Student Insights Strip */}
      {insights && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 stagger-children">
          <Card className="p-3.5">
            <p className="text-[0.68rem] uppercase tracking-wider text-[var(--ink-muted)] font-semibold">Avg Spend / Day</p>
            <p className="font-mono-nums text-base font-semibold text-[var(--ink)] mt-1">
              <AnimatedMoney valueCents={insights.avgDailySpendCents} currency={currency} compact />
            </p>
          </Card>
          <Card className="p-3.5">
            <p className="text-[0.68rem] uppercase tracking-wider text-[var(--ink-muted)] font-semibold">Top Category</p>
            <p className="text-base font-semibold text-[var(--ink)] mt-1 truncate">
              {insights.topCategory ? `${insights.topCategory.name} (${insights.topCategory.sharePct}%)` : '—'}
            </p>
          </Card>
          <Card className="p-3.5">
            <p className="text-[0.68rem] uppercase tracking-wider text-[var(--ink-muted)] font-semibold">Projected Cycle End</p>
            <p className="font-mono-nums text-base font-semibold text-[var(--ink)] mt-1">
              <AnimatedMoney valueCents={insights.projectedMonthEndBalanceCents} currency={currency} compact />
            </p>
          </Card>
          <Card className="p-3.5">
            <p className="text-[0.68rem] uppercase tracking-wider text-[var(--ink-muted)] font-semibold">Balance Runway</p>
            <p className="font-mono-nums text-base font-semibold text-[var(--ink)] mt-1">
              {insights.runwayDays === null ? '∞ days' : `~${insights.runwayDays} days`}
            </p>
          </Card>
        </div>
      )}

      {/* Individual Source Balances (Bank Accounts & Cash) */}
      <div>
        <div className="flex items-center justify-between mb-2.5">
          <h2 className="text-sm font-semibold text-[var(--ink)]">Accounts &amp; Cash Balances</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openTxModal({ type: 'transfer' })}
              className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--accent)] flex items-center gap-1 cursor-pointer"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" /> Transfer / ATM
            </button>
            <span className="text-[var(--border-strong)]">|</span>
            <button
              type="button"
              onClick={() => setRoute('accounts')}
              className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
            >
              Manage accounts
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 stagger-children">
          {activeAccounts.map((acc) => (
            <Card
              key={acc.id}
              onClick={() => {
                setFilterAccountId(acc.id);
                setFilterCashbookId(null);
                setRoute('transactions');
              }}
              className="p-4 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center text-white shrink-0 transition-transform duration-200"
                  style={{ backgroundColor: acc.color || '#1B5E48' }}
                >
                  {acc.type === 'cash' ? <Banknote className="w-4 h-4" /> : <Building2 className="w-4 h-4" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[var(--ink)] truncate">{acc.name}</p>
                  <p className="text-[0.7rem] text-[var(--ink-muted)] truncate flex items-center gap-1.5">
                    <span className="truncate">
                      {acc.type === 'cash'
                        ? 'Physical Cash'
                        : `${acc.bankName || 'Bank'}${acc.accountLast4 ? ` ••${acc.accountLast4}` : ''}`}
                    </span>
                    {acc.isDefault && (
                      <span className="text-[0.6rem] font-semibold px-1.5 py-0.2 bg-[var(--accent-soft)] text-[var(--accent)] rounded shrink-0">
                        Default
                      </span>
                    )}
                  </p>
                </div>
              </div>
              <p className="font-mono-nums text-sm font-semibold text-[var(--ink)] shrink-0">
                <AnimatedMoney valueCents={acc.balanceCents} currency={currency} compact />
              </p>
            </Card>
          ))}
        </div>
      </div>

      {/* Budget Progress Strip (only if user configured or CTA) */}
      <Card className="p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--ink)]">Monthly Budget &amp; Savings Check</h2>
            <p className="text-xs text-[var(--ink-muted)]">
              {kpis.monthlyExpenseBudgetCents > 0
                ? `${formatMoney(kpis.expenseCents, currency)} spent of ${formatMoney(kpis.monthlyExpenseBudgetCents, currency)} monthly limit`
                : 'Set a monthly expense cap and savings target to unlock safe-to-spend daily pacing.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => setRoute('money-flow')}>
              <ArrowRightLeft className="w-3.5 h-3.5" /> Distribute / Emergency
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setRoute('budgets')}>
              <Target className="w-3.5 h-3.5" />
              {kpis.monthlyExpenseBudgetCents > 0 ? 'Adjust budgets' : 'Set monthly budget'}
            </Button>
          </div>
        </div>
        {kpis.monthlyExpenseBudgetCents > 0 && (
          <div>
            <div className="h-2.5 w-full rounded-full bg-[var(--surface-muted)] overflow-hidden">
              <div
                className="h-full rounded-full bar-grow transition-all duration-500"
                style={{
                  width: `${budgetPct}%`,
                  backgroundColor: overBudget ? 'var(--expense)' : budgetPct > 80 ? 'var(--warn)' : 'var(--accent)',
                }}
              />
            </div>
            <div className="flex items-center justify-between text-xs mt-2">
              <span className={overBudget ? 'text-[var(--expense)] font-medium' : 'text-[var(--ink-secondary)]'}>
                {overBudget
                  ? `Over budget by ${formatMoney(kpis.expenseCents - kpis.monthlyExpenseBudgetCents, currency)}`
                  : `${formatMoney(kpis.monthlyExpenseBudgetCents - kpis.expenseCents, currency)} remaining (${100 - budgetPct}%)`}
              </span>
              {kpis.monthlySavingsTargetCents > 0 && (
                <span className="text-[var(--ink-muted)]">
                  Savings goal: <strong className="text-[var(--ink)] font-mono-nums">{formatMoney(Math.max(0, kpis.cycleNetCents), currency, { compact: true })}</strong> /{' '}
                  {formatMoney(kpis.monthlySavingsTargetCents, currency, { compact: true })}
                </span>
              )}
            </div>
          </div>
        )}
      </Card>

      {/* Analytics Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 stagger-children">
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-[var(--ink)]">Income vs Expenses Trend</h2>
              <p className="text-xs text-[var(--ink-muted)]">Last 6 monthly cycles</p>
            </div>
            <div className="flex items-center gap-3 text-[0.7rem] text-[var(--ink-secondary)]">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[var(--income)]" /> Income
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[var(--expense)]" /> Expense
              </span>
            </div>
          </div>
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trendSeries.map((t) => ({ ...t, income: t.incomeCents / 100, expense: t.expenseCents / 100 }))} barGap={4}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: 'var(--ink-muted)', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: 'var(--ink-muted)', fontSize: 11 }} axisLine={false} tickLine={false} width={52} />
                <Tooltip
                  cursor={{ fill: 'var(--surface-muted)', opacity: 0.6 }}
                  contentStyle={{
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--border-strong)',
                    borderRadius: 10,
                    fontSize: 12,
                    color: 'var(--ink)',
                  }}
                  formatter={(value: number) => formatMoney(Math.round(value * 100), currency)}
                />
                <Bar dataKey="income" name="Income" fill="#1b7a4f" radius={[4, 4, 0, 0]} maxBarSize={26} />
                <Bar dataKey="expense" name="Expenses" fill="#c24136" radius={[4, 4, 0, 0]} maxBarSize={26} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <div className="mb-3">
            <h2 className="text-sm font-semibold text-[var(--ink)]">Spending by Category</h2>
            <p className="text-xs text-[var(--ink-muted)]">{cycle.label}</p>
          </div>
          {expenseBreakdown.length === 0 ? (
            <div className="h-[210px] flex flex-col items-center justify-center text-center">
              <p className="text-xs text-[var(--ink-muted)]">No expenses logged in this cycle yet.</p>
              <Button size="sm" variant="secondary" className="mt-3" onClick={() => openTxModal({ type: 'expense' })}>
                <Plus className="w-3.5 h-3.5" /> Add first expense
              </Button>
            </div>
          ) : (
            <div>
              <div className="h-[150px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={expenseBreakdown}
                      dataKey="amountCents"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={44}
                      outerRadius={68}
                      paddingAngle={2}
                      stroke="none"
                    >
                      {expenseBreakdown.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--surface)',
                        borderColor: 'var(--border-strong)',
                        borderRadius: 10,
                        fontSize: 12,
                        color: 'var(--ink)',
                      }}
                      formatter={(val: number) => formatMoney(val, currency)}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-1.5 mt-2">
                {expenseBreakdown.slice(0, 4).map((item) => (
                  <div key={item.name} className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 text-[var(--ink-secondary)] truncate">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                      {item.name}
                    </span>
                    <span className="font-mono-nums font-medium text-[var(--ink)]">
                      {formatMoney(item.amountCents, currency, { compact: true })}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* Recent Transactions + Student Glance Sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2 overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[var(--ink)]">Recent Entries</h2>
              <p className="text-xs text-[var(--ink-muted)]">Latest transactions across accounts &amp; cash</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setFilterAccountId(null);
                setFilterCashbookId(null);
                setRoute('transactions');
              }}
              className="text-xs font-medium text-[var(--accent)] hover:underline flex items-center gap-1 cursor-pointer"
            >
              View all <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {recentTransactions.length === 0 ? (
            <EmptyState
              icon={<Wallet className="w-5 h-5" />}
              title="No entries yet"
              description="Start tracking your pocket money, canteen snacks, hostel expenses, or savings."
              action={
                <Button size="sm" onClick={() => openTxModal({ type: 'expense' })}>
                  <Plus className="w-3.5 h-3.5" /> Add first entry
                </Button>
              }
            />
          ) : (
            <div className="divide-y divide-[var(--border)] stagger-children">
              {recentTransactions.map((tx) => (
                <div
                  key={tx.id}
                  onClick={() => openTxModal({ editingTx: tx })}
                  className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-[var(--surface-muted)]/60 cursor-pointer row-hover"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-xs font-semibold"
                      style={{
                        backgroundColor:
                          tx.type === 'income'
                            ? 'var(--income-soft)'
                            : tx.type === 'expense'
                              ? 'var(--expense-soft)'
                              : 'var(--neutral-soft)',
                        color:
                          tx.type === 'income'
                            ? 'var(--income)'
                            : tx.type === 'expense'
                              ? 'var(--expense)'
                              : 'var(--ink-secondary)',
                      }}
                    >
                      {tx.type === 'income' ? (
                        <ArrowDownLeft className="w-4 h-4" />
                      ) : tx.type === 'expense' ? (
                        <ArrowUpRight className="w-4 h-4" />
                      ) : (
                        <ArrowRightLeft className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[var(--ink)] truncate">{tx.title}</p>
                      <p className="text-[0.7rem] text-[var(--ink-muted)] truncate">
                        {tx.categoryName} · {tx.accountName}
                        {tx.type === 'transfer' && tx.toAccountName ? ` → ${tx.toAccountName}` : ''} · {formatShortDate(tx.txDate)}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`font-mono-nums text-sm font-semibold ${
                        tx.type === 'income'
                          ? 'text-[var(--income)]'
                          : tx.type === 'expense'
                            ? 'text-[var(--expense)]'
                            : 'text-[var(--ink-secondary)]'
                      }`}
                    >
                      {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                      {formatMoney(tx.amountCents, currency)}
                    </p>
                    {tx.cashbookType !== 'personal' && <Badge tone="neutral">{tx.cashbookName}</Badge>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Right column: Student tools & specialized cashbooks */}
        <div className="space-y-4">
          {/* Splits / Friends Owe */}
          <Card className="p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)] flex items-center gap-1.5">
                <Handshake className="w-3.5 h-3.5" /> Splits &amp; IOUs
              </h3>
              <button
                type="button"
                onClick={() => setRoute('student-tools')}
                className="text-xs text-[var(--accent)] hover:underline cursor-pointer"
              >
                Open
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-2.5 rounded-lg bg-[var(--income-soft)]">
                <p className="text-[0.68rem] text-[var(--income)]">Friends owe you</p>
                <p className="font-mono-nums text-sm font-semibold text-[var(--income)] mt-0.5">
                  {formatMoney(splitsSummary.owedToMeCents, currency, { compact: true })}
                </p>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--expense-soft)]">
                <p className="text-[0.68rem] text-[var(--expense)]">You owe friends</p>
                <p className="font-mono-nums text-sm font-semibold text-[var(--expense)] mt-0.5">
                  {formatMoney(splitsSummary.iOweCents, currency, { compact: true })}
                </p>
              </div>
            </div>
          </Card>

          {/* Savings Goals */}
          <Card className="p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)] flex items-center gap-1.5">
                <Target className="w-3.5 h-3.5" /> Savings Goals
              </h3>
              <button
                type="button"
                onClick={() => setRoute('budgets')}
                className="text-xs text-[var(--accent)] hover:underline cursor-pointer"
              >
                Manage
              </button>
            </div>
            {goals.length === 0 ? (
              <p className="text-xs text-[var(--ink-muted)]">
                Create a goal (Trip, Laptop, Emergency Fund) to save steadily every month.
              </p>
            ) : (
              <div className="space-y-2.5">
                {goals.map((g) => {
                  const pct = Math.min(100, Math.round((g.saved_cents / Math.max(1, g.target_cents)) * 100));
                  return (
                    <div key={g.id}>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="font-medium text-[var(--ink)] truncate">{g.name}</span>
                        <span className="font-mono-nums text-[var(--ink-muted)]">{pct}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[var(--surface-muted)] overflow-hidden">
                        <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: g.color || 'var(--accent)' }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Project / Team / Business Cashbooks */}
          <Card className="p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-2.5">
              Dedicated Cashbooks
            </h3>
            <div className="space-y-1.5">
              {[
                { id: 'projects' as const, label: 'Project Cashbooks', count: specializedBooks.project.length, icon: <FolderKanban className="w-4 h-4" /> },
                { id: 'teams' as const, label: 'Team Cashbooks', count: specializedBooks.team.length, icon: <Users className="w-4 h-4" /> },
                { id: 'business' as const, label: 'Business Cashbooks', count: specializedBooks.business.length, icon: <Briefcase className="w-4 h-4" /> },
              ].map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setRoute(b.id)}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg hover:bg-[var(--surface-muted)] transition-colors cursor-pointer text-xs"
                >
                  <span className="flex items-center gap-2 font-medium text-[var(--ink)]">
                    <span className="text-[var(--ink-muted)]">{b.icon}</span>
                    {b.label}
                  </span>
                  <Badge tone="neutral">{b.count}</Badge>
                </button>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
