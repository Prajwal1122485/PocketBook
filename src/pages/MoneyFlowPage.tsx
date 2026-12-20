import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Landmark,
  PiggyBank,
  Plus,
  QrCode,
  ShieldCheck,
  Sparkles,
  Undo2,
  Wallet,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatMoney, formatShortDate, parseAmountToCents, todayIso } from '../lib/format';
import { useApp } from '../context/AuthContext';
import type { MoneyFlowSummary, UpiTransferInstruction, User } from '../types';
import { Badge, Button, Card, Input, Modal, Select } from '../components/ui';
import { AnimatedMoney } from '../components/AnimatedNumber';
import { UpiTransferModal } from '../components/UpiTransferModal';

export function MoneyFlowPage() {
  const { user, dataVersion, bumpData, setUser, setRoute, toast, triggerSplash } = useApp();
  const currency = user?.currency || 'INR';

  const [data, setData] = useState<MoneyFlowSummary | null>(null);
  const [loading, setLoading] = useState(true);

  // Distribute form state
  const [recordNewIncome, setRecordNewIncome] = useState(false);
  const [incomingAmount, setIncomingAmount] = useState('');
  const [incomeTitle, setIncomeTitle] = useState('Monthly Allowance / Income');
  const [expenseBudgetInput, setExpenseBudgetInput] = useState('');
  const [savingsInput, setSavingsInput] = useState('');
  const [expenseAccId, setExpenseAccId] = useState('');
  const [savingsAccId, setSavingsAccId] = useState('');
  const [setStrictBudget, setSetStrictBudget] = useState(true);
  const [startNewCycle, setStartNewCycle] = useState(true);
  const [note, setNote] = useState('');
  const [busyDistribute, setBusyDistribute] = useState(false);

  // Post-transfer UPI launcher results
  const [recentUpiTransfers, setRecentUpiTransfers] = useState<UpiTransferInstruction[]>([]);
  const [activeUpi, setActiveUpi] = useState<UpiTransferInstruction | null>(null);

  // Emergency Boost modal
  const [emergencyOpen, setEmergencyOpen] = useState(false);
  const [emgAmount, setEmgAmount] = useState('');
  const [emgReason, setEmgReason] = useState('');
  const [emgBusy, setEmgBusy] = useState(false);
  const [undoBusy, setUndoBusy] = useState(false);

  async function loadSummary() {
    try {
      const res = await api<MoneyFlowSummary>('/api/money-flow/summary');
      setData(res);
      setExpenseAccId((prev) => prev || res.expenseAccount?.id || '');
      setSavingsAccId((prev) => prev || res.savingsAccount?.id || '');
    } catch {
      // handled silently
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadSummary();
  }, [dataVersion]);

  const poolCents = recordNewIncome
    ? (data?.incomeAccount?.balanceCents || 0) + parseAmountToCents(incomingAmount)
    : data?.incomeAccount?.balanceCents || 0;

  const expenseAllocCents = parseAmountToCents(expenseBudgetInput);
  const savingsAllocCents = savingsInput.trim()
    ? parseAmountToCents(savingsInput)
    : Math.max(0, poolCents - expenseAllocCents);

  function autoSplitRestToSavings(val: string) {
    setExpenseBudgetInput(val);
    const expCents = parseAmountToCents(val);
    const rest = Math.max(0, poolCents - expCents);
    setSavingsInput(rest > 0 ? (rest / 100).toFixed(rest % 100 === 0 ? 0 : 2) : '');
  }

  async function handleDistribute(e: React.FormEvent) {
    e.preventDefault();
    if (!data?.incomeAccount) {
      toast('Add a Primary Income Account first under Accounts & Cash.', 'error');
      return;
    }
    if (expenseAllocCents <= 0 && savingsAllocCents <= 0) {
      toast('Enter your spending budget or savings amount.', 'error');
      return;
    }
    setBusyDistribute(true);
    try {
      const res = await api<{ user: User; transfers: UpiTransferInstruction[] }>('/api/money-flow/distribute', {
        method: 'POST',
        body: {
          incomeAccountId: data.incomeAccount.id,
          expenseAccountId: expenseAllocCents > 0 ? expenseAccId || null : null,
          savingsAccountId: savingsAllocCents > 0 ? savingsAccId || null : null,
          expenseAmountCents: expenseAllocCents,
          savingsAmountCents: savingsAllocCents,
          setStrictBudget,
          startNewCycle,
          recordIncomeCents: recordNewIncome ? parseAmountToCents(incomingAmount) : 0,
          incomeTitle: incomeTitle.trim() || 'Income Received',
          txDate: todayIso(),
          note: note.trim(),
        },
      });
      setUser(res.user);
      setRecentUpiTransfers(res.transfers || []);
      setIncomingAmount('');
      setExpenseBudgetInput('');
      setSavingsInput('');
      setNote('');
      setRecordNewIncome(false);
      bumpData();
      triggerSplash();
      toast('Money distributed! Tap PhonePe / UPI below to transfer the real cash.');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to distribute money', 'error');
    } finally {
      setBusyDistribute(false);
    }
  }

  async function handleStartNewCycle() {
    try {
      const res = await api<{ user: User }>('/api/money-flow/start-cycle', {
        method: 'POST',
        body: { startDate: todayIso() },
      });
      setUser(res.user);
      bumpData();
      triggerSplash();
      toast('New income-triggered cycle started today!');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not start cycle', 'error');
    }
  }

  async function handleEmergencyBoost(e: React.FormEvent) {
    e.preventDefault();
    if (!data?.savingsAccount || !data?.expenseAccount) {
      toast('Assign both a Savings Vault and an Expense Account first.', 'error');
      return;
    }
    const amtCents = parseAmountToCents(emgAmount);
    if (amtCents <= 0) {
      toast('Enter a valid emergency amount.', 'error');
      return;
    }
    setEmgBusy(true);
    try {
      const res = await api<{ user: User; upiTransfer: UpiTransferInstruction }>('/api/money-flow/emergency-boost', {
        method: 'POST',
        body: {
          amountCents: amtCents,
          reason: emgReason.trim(),
          savingsAccountId: data.savingsAccount.id,
          expenseAccountId: data.expenseAccount.id,
          txDate: todayIso(),
        },
      });
      setUser(res.user);
      setEmergencyOpen(false);
      setEmgAmount('');
      setEmgReason('');
      bumpData();
      toast('Emergency budget boosted & deducted from Savings Vault.');
      setActiveUpi(res.upiTransfer);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Emergency boost failed', 'error');
    } finally {
      setEmgBusy(false);
    }
  }

  async function handleUndoLastAction() {
    if (!data?.lastAction) return;
    if (!window.confirm(`Reset & undo this action?\n\n"${data.lastAction.label}"\n\nAll balances, budget limits, and cycle dates from this action will revert cleanly.`)) {
      return;
    }
    setUndoBusy(true);
    try {
      const res = await api<{ undoneLabel: string; user: User }>('/api/money-flow/undo', {
        method: 'POST',
      });
      setUser(res.user);
      setRecentUpiTransfers([]);
      bumpData();
      toast(`Undid: ${res.undoneLabel}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to undo previous action', 'error');
    } finally {
      setUndoBusy(false);
    }
  }

  if (loading || !data) {
    return (
      <div className="space-y-4 animate-in">
        <div className="h-8 w-64 skeleton-shimmer rounded-lg" />
        <div className="h-44 skeleton-shimmer rounded-xl" />
        <div className="h-64 skeleton-shimmer rounded-xl" />
      </div>
    );
  }

  const missingSecondary = !data.expenseAccount;
  const missingSavings = !data.savingsAccount;
  const emgCents = parseAmountToCents(emgAmount);
  const budgetPct = data.strictBudgetCents > 0 ? Math.min(100, Math.round((data.cycleExpenseCents / data.strictBudgetCents) * 100)) : 0;
  const overBudget = data.strictBudgetCents > 0 && data.cycleExpenseCents > data.strictBudgetCents;

  return (
    <div className="space-y-6 animate-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">Money Flow</h1>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5 max-w-2xl">
            Split incoming money from your <strong>Primary (Income) Account</strong> into your <strong>Secondary (Expense) Account</strong> and <strong>PhonePe Savings Vault</strong>, start flexible cycles whenever money arrives, and trigger emergency boosts safely.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={!data.lastAction || undoBusy}
            onClick={() => void handleUndoLastAction()}
            title={data.lastAction ? `Undo: ${data.lastAction.label}` : 'No previous action to undo'}
          >
            <Undo2 className="w-3.5 h-3.5" />
            {undoBusy ? 'Reverting...' : 'Undo Last Action'}
            {(data.undoCount || 0) > 0 && (
              <span className="text-[0.65rem] font-mono-nums px-1.5 py-0.2 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                {data.undoCount}
              </span>
            )}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setRoute('accounts')}>
            Setup Roles &amp; UPI IDs
          </Button>
          <Button
            size="sm"
            variant="danger"
            onClick={() => {
              setEmgAmount('');
              setEmgReason('');
              setEmergencyOpen(true);
            }}
          >
            <AlertTriangle className="w-3.5 h-3.5" /> Emergency Boost
          </Button>
        </div>
      </div>

      {/* Undo previous action strip */}
      {data.lastAction && (
        <div className="px-4 py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs tab-enter">
          <span className="text-[var(--ink-secondary)] flex items-center gap-2 min-w-0">
            <Undo2 className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
            <span className="truncate">
              Last action: <strong className="text-[var(--ink)]">{data.lastAction.label}</strong>
            </span>
          </span>
          <button
            type="button"
            disabled={undoBusy}
            onClick={() => void handleUndoLastAction()}
            className="font-semibold text-[var(--accent)] hover:underline cursor-pointer shrink-0 text-left sm:text-right"
          >
            Reset to previous state
          </button>
        </div>
      )}

      {/* Missing setup guidance */}
      {(missingSecondary || missingSavings) && (
        <Card className="p-4 bg-[var(--warn-soft)] border-[var(--warn)]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-[var(--warn)]">
            <strong>Complete your 3-bucket setup:</strong>{' '}
            {missingSecondary && 'Add your Secondary Expense Bank Account (role: Expense Account). '}
            {missingSavings && 'Add your PhonePe Wallet (role: Savings Vault). '}
            Once assigned, 1-click splitting and Emergency Boost work seamlessly!
          </div>
          <Button size="sm" variant="secondary" onClick={() => setRoute('accounts')}>
            <Plus className="w-3.5 h-3.5" /> Add Accounts
          </Button>
        </Card>
      )}

      {/* Visual 3-Bucket Flow */}
      <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr_auto_1fr] gap-3 items-center stagger-children">
        <Card className="p-5 hero-card-glow">
          <div className="flex items-center justify-between">
            <Badge tone="accent">Primary · Income Hub</Badge>
            <Landmark className="w-4 h-4 text-[var(--accent)]" />
          </div>
          <p className="text-sm font-semibold text-[var(--ink)] mt-2 truncate">{data.incomeAccount?.name || 'Not assigned'}</p>
          <p className="font-mono-nums text-2xl font-semibold text-[var(--ink)] mt-1">
            <AnimatedMoney valueCents={data.incomeAccount?.balanceCents || 0} currency={currency} />
          </p>
          <p className="text-[0.7rem] text-[var(--ink-muted)] mt-1 truncate">
            {data.incomeAccount?.upiId ? `UPI: ${data.incomeAccount.upiId}` : 'Receives all incoming money'}
          </p>
        </Card>

        <div className="hidden md:flex justify-center text-[var(--ink-muted)]">
          <ArrowRight className="w-5 h-5" />
        </div>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <Badge tone="expense">Secondary · Expense</Badge>
            <Wallet className="w-4 h-4 text-[var(--expense)]" />
          </div>
          <p className="text-sm font-semibold text-[var(--ink)] mt-2 truncate">{data.expenseAccount?.name || 'Add Secondary Bank'}</p>
          <p className="font-mono-nums text-2xl font-semibold text-[var(--ink)] mt-1">
            <AnimatedMoney valueCents={data.expenseAccount?.balanceCents || 0} currency={currency} />
          </p>
          <div className="flex items-center justify-between mt-2">
            <span className="text-[0.7rem] text-[var(--ink-muted)] truncate">
              {data.expenseAccount?.upiId || 'Mandatory spend account'}
            </span>
            {data.expenseAccount && (
              <button
                type="button"
                onClick={() =>
                  setActiveUpi({
                    label: 'Send to Expense Account',
                    toAccountName: data.expenseAccount!.name,
                    upiId: data.expenseAccount!.upiId || '',
                    amountCents: Math.max(10000, data.strictBudgetCents),
                    note: 'Pocketbook Expense Budget',
                  })
                }
                className="text-[0.7rem] font-semibold text-[var(--accent)] hover:underline flex items-center gap-1 cursor-pointer shrink-0"
              >
                <QrCode className="w-3 h-3" /> UPI / QR
              </button>
            )}
          </div>
        </Card>

        <div className="hidden md:flex justify-center text-[var(--ink-muted)]">
          <ArrowRight className="w-5 h-5" />
        </div>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <Badge tone="income">PhonePe · Savings Vault</Badge>
            <PiggyBank className="w-4 h-4 text-[var(--income)]" />
          </div>
          <p className="text-sm font-semibold text-[var(--ink)] mt-2 truncate">{data.savingsAccount?.name || 'Add PhonePe Wallet'}</p>
          <p className="font-mono-nums text-2xl font-semibold text-[var(--income)] mt-1">
            <AnimatedMoney valueCents={data.savingsAccount?.balanceCents || 0} currency={currency} />
          </p>
          <div className="flex items-center justify-between mt-2">
            <span className="text-[0.7rem] text-[var(--ink-muted)] truncate">
              {data.savingsAccount?.upiId || 'Protected savings vault'}
            </span>
            {data.savingsAccount && (
              <button
                type="button"
                onClick={() =>
                  setActiveUpi({
                    label: 'Save to PhonePe Wallet',
                    toAccountName: data.savingsAccount!.name,
                    upiId: data.savingsAccount!.upiId || '',
                    amountCents: Math.max(10000, data.savingsTargetCents),
                    note: 'Pocketbook Savings',
                  })
                }
                className="text-[0.7rem] font-semibold text-[var(--accent)] hover:underline flex items-center gap-1 cursor-pointer shrink-0"
              >
                <QrCode className="w-3 h-3" /> UPI / QR
              </button>
            )}
          </div>
        </Card>
      </div>

      {/* Flexible Income-Triggered Cycle Bar */}
      <Card className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
            <CalendarClock className="w-4 h-4" />
          </div>
          <div>
            <p className="text-sm font-semibold text-[var(--ink)] flex items-center gap-2 flex-wrap">
              Active Cycle: {data.cycle.label}
              <Badge tone={data.cycleMode === 'income_triggered' ? 'income' : 'neutral'}>
                {data.cycleMode === 'income_triggered' ? 'Income-Triggered' : `Fixed Day ${user?.monthlyStartDay || 1}`}
              </Badge>
            </p>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              No fixed salary date? Tap <strong>Start New Cycle Today</strong> whenever your money arrives — your new month starts right on that day!
            </p>
          </div>
        </div>
        <Button size="sm" variant="secondary" onClick={() => void handleStartNewCycle()} className="shrink-0">
          Start New Cycle Today
        </Button>
      </Card>

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
        {/* Smart Income Distributor */}
        <Card className="p-5 sm:p-6 lg:col-span-2">
          <div className="flex items-center justify-between pb-3 mb-4 border-b border-[var(--border)]">
            <div>
              <h2 className="text-base font-semibold text-[var(--ink)] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--accent)]" /> Distribute Income &amp; Set Strict Budget
              </h2>
              <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                Pick how much you're strictly allowed to spend — the rest moves automatically into your Savings Vault.
              </p>
            </div>
          </div>

          <form onSubmit={handleDistribute} className="space-y-4">
            <label className="flex items-center gap-2 text-xs font-medium text-[var(--ink-secondary)] cursor-pointer bg-[var(--surface-muted)] px-3 py-2.5 rounded-lg border border-[var(--border)]">
              <input
                type="checkbox"
                checked={recordNewIncome}
                onChange={(e) => setRecordNewIncome(e.target.checked)}
                className="rounded accent-[var(--accent)]"
              />
              Also record newly received income into {data.incomeAccount?.name || 'Primary Account'} right now
            </label>

            {recordNewIncome && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 tab-enter">
                <Input
                  label="New Income Amount Received"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="e.g. 10000"
                  value={incomingAmount}
                  onChange={(e) => setIncomingAmount(e.target.value)}
                  required
                />
                <Input
                  label="Income Label"
                  placeholder="e.g. Pocket Money / Stipend"
                  value={incomeTitle}
                  onChange={(e) => setIncomeTitle(e.target.value)}
                />
              </div>
            )}

            <div className="p-3 rounded-lg bg-[var(--surface-muted)]/60 border border-[var(--border)] flex items-center justify-between text-xs">
              <span className="text-[var(--ink-secondary)]">Available pool in Primary Account</span>
              <strong className="font-mono-nums text-sm text-[var(--ink)]">{formatMoney(poolCents, currency)}</strong>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Strict Spending Budget (to Expense Account)"
                type="number"
                step="0.01"
                min="0"
                placeholder="e.g. 4000"
                value={expenseBudgetInput}
                onChange={(e) => autoSplitRestToSavings(e.target.value)}
              />
              <Input
                label="Save to Wallet (auto-calculates remainder)"
                type="number"
                step="0.01"
                min="0"
                placeholder="Remaining goes here"
                value={savingsInput}
                onChange={(e) => setSavingsInput(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select label="Destination Expense Account" value={expenseAccId} onChange={(e) => setExpenseAccId(e.target.value)}>
                <option value="">Skip expense transfer</option>
                {data.accounts
                  .filter((a) => a.id !== data.incomeAccount?.id)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({formatMoney(a.balanceCents, currency, { compact: true })})
                    </option>
                  ))}
              </Select>
              <Select label="Destination Savings Vault (PhonePe)" value={savingsAccId} onChange={(e) => setSavingsAccId(e.target.value)}>
                <option value="">Skip savings transfer</option>
                {data.accounts
                  .filter((a) => a.id !== data.incomeAccount?.id)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({formatMoney(a.balanceCents, currency, { compact: true })})
                    </option>
                  ))}
              </Select>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3 text-xs text-[var(--ink-secondary)]">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={setStrictBudget} onChange={(e) => setSetStrictBudget(e.target.checked)} className="rounded accent-[var(--accent)]" />
                Lock this as my strict spending budget cap
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={startNewCycle} onChange={(e) => setStartNewCycle(e.target.checked)} className="rounded accent-[var(--accent)]" />
                Start a fresh monthly cycle today
              </label>
            </div>

            <Input label="Note (optional)" placeholder="e.g. Dec allowance distribution" value={note} onChange={(e) => setNote(e.target.value)} />

            <Button type="submit" size="lg" className="w-full" disabled={busyDistribute || !data.incomeAccount}>
              {busyDistribute ? 'Distributing...' : 'Record Transfers & Open PhonePe QR'}
            </Button>
          </form>

          {/* Post-distribution 1-tap PhonePe / UPI cards */}
          {recentUpiTransfers.length > 0 && (
            <div className="mt-5 pt-4 border-t border-[var(--border)] space-y-2.5 tab-enter">
              <p className="text-xs font-semibold text-[var(--ink)]">Now move the real money securely via PhonePe / UPI:</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {recentUpiTransfers.map((tr, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setActiveUpi(tr)}
                    className="card-interactive p-3.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] text-left cursor-pointer flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="text-xs font-semibold text-[var(--accent)]">{tr.label}</p>
                      <p className="text-[0.7rem] text-[var(--ink-secondary)] mt-0.5">
                        {formatMoney(tr.amountCents, currency)} → {tr.toAccountName}
                      </p>
                    </div>
                    <QrCode className="w-5 h-5 text-[var(--accent)] shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </Card>

        {/* Right column: Strict Budget Status + Emergency Log + Security Note */}
        <div className="space-y-4">
          <Card className="p-5">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-semibold text-[var(--ink)]">Strict Spend Monitor</h3>
              <Badge tone={overBudget ? 'expense' : budgetPct >= 80 ? 'warn' : 'income'}>
                {data.strictBudgetCents > 0 ? (overBudget ? 'Over Cap' : `${budgetPct}% used`) : 'Unset'}
              </Badge>
            </div>
            {data.strictBudgetCents > 0 ? (
              <>
                <p className="font-mono-nums text-2xl font-semibold text-[var(--ink)]">
                  {formatMoney(Math.max(0, data.strictBudgetCents - data.cycleExpenseCents), currency)}
                </p>
                <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                  left of {formatMoney(data.strictBudgetCents, currency)} strict cap
                </p>
                <div className="h-2.5 rounded-full bg-[var(--surface-muted)] overflow-hidden mt-3">
                  <div
                    className="h-full rounded-full bar-grow"
                    style={{
                      width: `${budgetPct}%`,
                      backgroundColor: overBudget ? 'var(--expense)' : budgetPct >= 80 ? 'var(--warn)' : 'var(--accent)',
                    }}
                  />
                </div>
              </>
            ) : (
              <p className="text-xs text-[var(--ink-muted)]">Distribute your income on the left to lock your strict spending cap.</p>
            )}
            <Button
              size="sm"
              variant="outline"
              className="w-full mt-4"
              onClick={() => setEmergencyOpen(true)}
            >
              <AlertTriangle className="w-3.5 h-3.5 text-[var(--expense)]" /> Need Emergency Funds?
            </Button>
          </Card>

          <Card className="p-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-2.5">
              Emergency Draw History
            </h3>
            {data.emergencyDraws.length === 0 ? (
              <p className="text-xs text-[var(--ink-muted)]">Zero emergency withdrawals — your savings vault is untouched! 🎉</p>
            ) : (
              <div className="space-y-2.5 max-h-56 overflow-y-auto">
                {data.emergencyDraws.map((d) => (
                  <div key={d.id} className="p-2.5 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] text-xs">
                    <div className="flex justify-between font-semibold text-[var(--ink)]">
                      <span className="truncate">{d.reason}</span>
                      <span className="font-mono-nums text-[var(--expense)] shrink-0 ml-2">-{formatMoney(d.amountCents, currency, { compact: true })}</span>
                    </div>
                    <p className="text-[0.68rem] text-[var(--ink-muted)] mt-1">
                      {formatShortDate(d.txDate)} · Budget {formatMoney(d.previousBudgetCents, currency, { compact: true })} → {formatMoney(d.newBudgetCents, currency, { compact: true })}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-4 bg-[var(--surface-muted)]/60">
            <div className="flex items-start gap-2.5 text-[0.72rem] text-[var(--ink-secondary)] leading-relaxed">
              <ShieldCheck className="w-4 h-4 text-[var(--income)] shrink-0 mt-0.5" />
              <span>
                <strong>About PhonePe API access:</strong> PhonePe does not offer a public API for personal bank-to-wallet auto-debits (RBI requires your UPI PIN for every transfer). Pocketbook uses <strong>1-tap UPI deep-links &amp; QR codes</strong> so you stay 100% secure and in control while keeping your ledger synced automatically.
              </span>
            </div>
          </Card>
        </div>
      </div>

      {/* Emergency Boost Modal */}
      <Modal
        open={emergencyOpen}
        onClose={() => setEmergencyOpen(false)}
        title="Emergency Budget Boost"
        subtitle="Increases your strict spending budget and deducts the exact amount from your Savings Vault."
      >
        <form onSubmit={handleEmergencyBoost} className="space-y-4">
          <div className="p-3 rounded-xl bg-[var(--warn-soft)] border border-[var(--warn)]/30 text-xs text-[var(--warn)]">
            Every emergency boost is permanently recorded and deducted from <strong>{data.savingsAccount?.name || 'Savings Vault'}</strong>.
          </div>

          <Input
            label="Emergency Amount Needed"
            type="number"
            step="0.01"
            min="1"
            autoFocus
            placeholder="e.g. 500"
            value={emgAmount}
            onChange={(e) => setEmgAmount(e.target.value)}
            required
          />
          <Input
            label="Reason for Emergency *"
            placeholder="e.g. Medical checkup, exam fee, laptop repair"
            value={emgReason}
            onChange={(e) => setEmgReason(e.target.value)}
            required
          />

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="p-3 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)]">
              <p className="text-[var(--ink-muted)] text-[0.68rem]">Strict Budget</p>
              <p className="font-mono-nums font-semibold text-[var(--ink)] mt-0.5">
                {formatMoney(data.strictBudgetCents, currency, { compact: true })} →{' '}
                {formatMoney(data.strictBudgetCents + emgCents, currency, { compact: true })}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)]">
              <p className="text-[var(--ink-muted)] text-[0.68rem]">Savings Vault</p>
              <p className="font-mono-nums font-semibold text-[var(--expense)] mt-0.5">
                {formatMoney(data.savingsAccount?.balanceCents || 0, currency, { compact: true })} →{' '}
                {formatMoney(Math.max(0, (data.savingsAccount?.balanceCents || 0) - emgCents), currency, { compact: true })}
              </p>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
            <Button type="button" variant="ghost" onClick={() => setEmergencyOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" disabled={emgBusy}>
              {emgBusy ? 'Processing...' : 'Approve Emergency Boost'}
            </Button>
          </div>
        </form>
      </Modal>

      <UpiTransferModal
        open={Boolean(activeUpi)}
        onClose={() => setActiveUpi(null)}
        instruction={activeUpi}
        currency={currency}
      />
    </div>
  );
}
