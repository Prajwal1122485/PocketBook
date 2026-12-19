import { useEffect, useState } from 'react';
import { CheckCircle2, PiggyBank, Plus, Save, Target, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { CATEGORY_COLOR_SWATCHES, centsToInput, formatMoney, parseAmountToCents, todayIso } from '../lib/format';
import { useApp } from '../context/AuthContext';
import type { SavingsGoal } from '../types';
import { Badge, Button, Card, Input, Modal, Select } from '../components/ui';
import { AnimatedMoney } from '../components/AnimatedNumber';
import { AllowanceCalculator } from '../components/AllowanceCalculator';

interface BudgetResponse {
  cycle: { label: string; daysRemaining: number };
  monthlyExpenseBudgetCents: number;
  monthlySavingsTargetCents: number;
  actualIncomeCents: number;
  actualExpenseCents: number;
  actualSavingsCents: number;
  categoryBudgets: Array<{ categoryId: string; name: string; color: string; limitCents: number; spentCents: number }>;
}

export function BudgetsPage() {
  const { user, accounts, dataVersion, bumpData, toast, triggerSplash } = useApp();
  const currency = user?.currency || 'INR';

  const [budgetData, setBudgetData] = useState<BudgetResponse | null>(null);
  const [monthlyExpense, setMonthlyExpense] = useState('');
  const [monthlySavings, setMonthlySavings] = useState('');
  const [catLimits, setCatLimits] = useState<Record<string, string>>({});
  const [savingBudget, setSavingBudget] = useState(false);

  const [goals, setGoals] = useState<SavingsGoal[]>([]);
  const [goalModal, setGoalModal] = useState(false);
  const [goalName, setGoalName] = useState('');
  const [goalTarget, setGoalTarget] = useState('');
  const [goalDeadline, setGoalDeadline] = useState('');
  const [goalColor, setGoalColor] = useState('#1B5E48');

  const [contribGoal, setContribGoal] = useState<SavingsGoal | null>(null);
  const [contribAmount, setContribAmount] = useState('');
  const [contribAccountId, setContribAccountId] = useState('');
  const [contribNote, setContribNote] = useState('');
  const [contribAddTracker, setContribAddTracker] = useState(true);

  async function loadAll() {
    const [bRes, gRes] = await Promise.all([
      api<BudgetResponse>('/api/budgets'),
      api<{ goals: SavingsGoal[] }>('/api/goals'),
    ]);
    setBudgetData(bRes);
    setMonthlyExpense(centsToInput(bRes.monthlyExpenseBudgetCents));
    setMonthlySavings(centsToInput(bRes.monthlySavingsTargetCents));
    const map: Record<string, string> = {};
    bRes.categoryBudgets.forEach((c) => {
      map[c.categoryId] = centsToInput(c.limitCents);
    });
    setCatLimits(map);
    setGoals(gRes.goals);
  }

  useEffect(() => {
    loadAll().catch(() => undefined);
  }, [dataVersion]);

  async function saveBudgets(e: React.FormEvent) {
    e.preventDefault();
    if (!budgetData) return;
    setSavingBudget(true);
    try {
      await api('/api/budgets', {
        method: 'PUT',
        body: {
          monthlyExpenseBudgetCents: parseAmountToCents(monthlyExpense),
          monthlySavingsTargetCents: parseAmountToCents(monthlySavings),
          categories: budgetData.categoryBudgets.map((c) => ({
            categoryId: c.categoryId,
            limitCents: parseAmountToCents(catLimits[c.categoryId] || '0'),
          })),
        },
      });
      bumpData();
      toast('Monthly budgets saved');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save budgets', 'error');
    } finally {
      setSavingBudget(false);
    }
  }

  async function createGoal(e: React.FormEvent) {
    e.preventDefault();
    const targetCents = parseAmountToCents(goalTarget);
    if (!goalName.trim() || targetCents <= 0) return;
    try {
      await api('/api/goals', {
        method: 'POST',
        body: { name: goalName.trim(), targetCents, deadlineDate: goalDeadline, color: goalColor },
      });
      setGoalModal(false);
      setGoalName('');
      setGoalTarget('');
      setGoalDeadline('');
      bumpData();
      toast('Savings goal created');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to create goal', 'error');
    }
  }

  async function submitContribution(e: React.FormEvent) {
    e.preventDefault();
    if (!contribGoal) return;
    const amountCents = parseAmountToCents(contribAmount);
    if (amountCents <= 0) return;
    try {
      await api(`/api/goals/${contribGoal.id}/contribute`, {
        method: 'POST',
        body: {
          amountCents,
          accountId: contribAddTracker ? contribAccountId : null,
          txDate: todayIso(),
          note: contribNote.trim(),
          addToTracker: contribAddTracker,
        },
      });
      setContribGoal(null);
      setContribAmount('');
      setContribNote('');
      bumpData();
      triggerSplash();
      toast(contribAddTracker ? 'Saved & added to your tracker!' : 'Savings goal updated!');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to save contribution', 'error');
    }
  }

  async function deleteGoal(g: SavingsGoal) {
    if (!window.confirm(`Delete savings goal "${g.name}"?`)) return;
    await api(`/api/goals/${g.id}`, { method: 'DELETE' });
    bumpData();
    toast('Goal removed');
  }

  const activeAccounts = accounts.filter((a) => !a.isArchived);

  return (
    <div className="space-y-6 animate-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">Budgets &amp; Savings</h1>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5">
            Set monthly spending caps, savings targets, and student piggy-bank goals for {budgetData?.cycle.label || 'this cycle'}.
          </p>
        </div>
        <Button size="sm" onClick={() => setGoalModal(true)}>
          <Plus className="w-3.5 h-3.5" /> New Savings Goal
        </Button>
      </div>

      {/* Monthly Budgets Form */}
      <form onSubmit={saveBudgets}>
        <Card className="p-5 space-y-5">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
            <h2 className="text-sm font-semibold text-[var(--ink)] flex items-center gap-2">
              <Target className="w-4 h-4 text-[var(--accent)]" /> Monthly Targets
            </h2>
            <Button type="submit" size="sm" disabled={savingBudget}>
              <Save className="w-3.5 h-3.5" /> {savingBudget ? 'Saving...' : 'Save budgets'}
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-[var(--surface-muted)]/60 border border-[var(--border)] space-y-3">
              <Input
                label="Monthly Expense Budget Limit"
                type="number"
                step="0.01"
                min="0"
                placeholder="e.g. 6000"
                value={monthlyExpense}
                onChange={(e) => setMonthlyExpense(e.target.value)}
                hint={budgetData ? `Spent this cycle: ${formatMoney(budgetData.actualExpenseCents, currency)}` : undefined}
              />
              {budgetData && budgetData.monthlyExpenseBudgetCents > 0 && (
                <div className="h-2 rounded-full bg-[var(--surface)] overflow-hidden">
                  <div
                    className="h-full rounded-full bar-grow"
                    style={{
                      width: `${Math.min(100, Math.round((budgetData.actualExpenseCents / budgetData.monthlyExpenseBudgetCents) * 100))}%`,
                      backgroundColor:
                        budgetData.actualExpenseCents > budgetData.monthlyExpenseBudgetCents ? 'var(--expense)' : 'var(--accent)',
                    }}
                  />
                </div>
              )}
            </div>

            <div className="p-4 rounded-xl bg-[var(--surface-muted)]/60 border border-[var(--border)] space-y-3">
              <Input
                label="Monthly Savings Target"
                type="number"
                step="0.01"
                min="0"
                placeholder="e.g. 2500"
                value={monthlySavings}
                onChange={(e) => setMonthlySavings(e.target.value)}
                hint={budgetData ? `Net saved this cycle: ${formatMoney(budgetData.actualSavingsCents, currency)}` : undefined}
              />
              {budgetData && budgetData.monthlySavingsTargetCents > 0 && (
                <div className="h-2 rounded-full bg-[var(--surface)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--income)] bar-grow"
                    style={{
                      width: `${Math.min(100, Math.round((budgetData.actualSavingsCents / budgetData.monthlySavingsTargetCents) * 100))}%`,
                    }}
                  />
                </div>
              )}
            </div>
          </div>

          {budgetData && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-3">
                Per-Category Monthly Caps
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {budgetData.categoryBudgets.map((cb) => {
                  const pct = cb.limitCents > 0 ? Math.min(100, Math.round((cb.spentCents / cb.limitCents) * 100)) : 0;
                  const over = cb.limitCents > 0 && cb.spentCents > cb.limitCents;
                  return (
                    <div key={cb.categoryId} className="p-3 rounded-xl border border-[var(--border)] bg-[var(--surface)]">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-semibold text-[var(--ink)] flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: cb.color }} />
                          {cb.name}
                        </span>
                        <span className={`text-[0.68rem] font-mono-nums ${over ? 'text-[var(--expense)] font-semibold' : 'text-[var(--ink-muted)]'}`}>
                          {formatMoney(cb.spentCents, currency, { compact: true })}
                        </span>
                      </div>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="No cap"
                        value={catLimits[cb.categoryId] || ''}
                        onChange={(e) => setCatLimits((prev) => ({ ...prev, [cb.categoryId]: e.target.value }))}
                        className="w-full rounded-md border border-[var(--border-strong)] bg-[var(--surface-muted)]/40 px-2.5 py-1.5 text-xs font-mono-nums text-[var(--ink)] focus:outline-none focus:border-[var(--accent)]"
                      />
                      {cb.limitCents > 0 && (
                        <div className="h-1.5 rounded-full bg-[var(--surface-muted)] overflow-hidden mt-2">
                          <div
                            className="h-full rounded-full bar-grow"
                            style={{ width: `${pct}%`, backgroundColor: over ? 'var(--expense)' : cb.color }}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Card>
      </form>

      {/* Interactive Student Allowance & Daily Safe-Spend Planner */}
      <AllowanceCalculator />

      {/* College Student Savings Goals */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--ink)] flex items-center gap-2">
              <PiggyBank className="w-4 h-4 text-[var(--accent)]" /> Student Savings Goals
            </h2>
            <p className="text-xs text-[var(--ink-muted)]">Save toward a laptop, semester trip, gadget, or emergency fund and add directly to your tracker.</p>
          </div>
        </div>
        {goals.length === 0 ? (
          <Card className="p-8 text-center">
            <p className="text-sm font-medium text-[var(--ink)]">No savings goals yet</p>
            <p className="text-xs text-[var(--ink-muted)] mt-1">Start small — even saving ₹50 a day adds up to ₹1,500 every month.</p>
            <Button size="sm" variant="secondary" className="mt-4" onClick={() => setGoalModal(true)}>
              <Plus className="w-3.5 h-3.5" /> Create your first goal
            </Button>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 stagger-children">
            {goals.map((g) => {
              const pct = Math.min(100, Math.round((g.savedCents / Math.max(1, g.targetCents)) * 100));
              const remaining = Math.max(0, g.targetCents - g.savedCents);
              return (
                <Card key={g.id} className="p-5 card-interactive flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-[var(--ink)] flex items-center gap-1.5">
                          {g.name}
                          {g.isCompleted && <CheckCircle2 className="w-4 h-4 text-[var(--income)]" />}
                        </h3>
                        {g.deadlineDate && <p className="text-[0.7rem] text-[var(--ink-muted)] mt-0.5">Target date: {g.deadlineDate}</p>}
                      </div>
                      <button
                        type="button"
                        onClick={() => void deleteGoal(g)}
                        className="p-1 text-[var(--ink-muted)] hover:text-[var(--expense)] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="mt-4">
                      <div className="flex items-baseline justify-between mb-1.5">
                        <span className="font-mono-nums text-lg font-semibold text-[var(--ink)]">
                          <AnimatedMoney valueCents={g.savedCents} currency={currency} compact />
                        </span>
                        <span className="text-xs text-[var(--ink-muted)] font-mono-nums">
                          of {formatMoney(g.targetCents, currency, { compact: true })} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2.5 rounded-full bg-[var(--surface-muted)] overflow-hidden">
                        <div className="h-full rounded-full bar-grow transition-all" style={{ width: `${pct}%`, backgroundColor: g.color }} />
                      </div>
                      <p className="text-[0.7rem] text-[var(--ink-muted)] mt-1.5">
                        {g.isCompleted ? 'Goal reached!' : `${formatMoney(remaining, currency, { compact: true })} left to save`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-3 border-t border-[var(--border)]">
                    <Badge tone="neutral">{g.contributions.length} deposits</Badge>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setContribGoal(g);
                        setContribAccountId(activeAccounts.find((a) => a.isDefault)?.id || activeAccounts[0]?.id || '');
                        setContribAddTracker(true);
                      }}
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Savings
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Create Goal Modal */}
      <Modal open={goalModal} onClose={() => setGoalModal(false)} title="New Savings Goal">
        <form onSubmit={createGoal} className="space-y-4">
          <Input label="Goal Name" placeholder="e.g. Goa Semester Trip / New Laptop" value={goalName} onChange={(e) => setGoalName(e.target.value)} required />
          <Input label="Target Amount" type="number" step="0.01" min="1" placeholder="15000" value={goalTarget} onChange={(e) => setGoalTarget(e.target.value)} required />
          <Input label="Target Date (optional)" type="date" value={goalDeadline} onChange={(e) => setGoalDeadline(e.target.value)} />
          <div>
            <span className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">Accent</span>
            <div className="flex gap-2">
              {CATEGORY_COLOR_SWATCHES.slice(0, 6).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setGoalColor(c)}
                  className={`w-6 h-6 rounded-full cursor-pointer ${goalColor === c ? 'ring-2 ring-offset-2 ring-[var(--ink)]' : ''}`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
            <Button type="button" variant="ghost" onClick={() => setGoalModal(false)}>Cancel</Button>
            <Button type="submit">Create goal</Button>
          </div>
        </form>
      </Modal>

      {/* Contribute Modal */}
      <Modal
        open={Boolean(contribGoal)}
        onClose={() => setContribGoal(null)}
        title={`Add savings to "${contribGoal?.name || ''}"`}
        subtitle="You can also automatically record this amount in your main Income → Savings tracker."
      >
        <form onSubmit={submitContribution} className="space-y-4">
          <Input label="Amount to save" type="number" step="0.01" min="0.01" autoFocus placeholder="500" value={contribAmount} onChange={(e) => setContribAmount(e.target.value)} required />
          <label className="flex items-start gap-2 text-xs text-[var(--ink-secondary)] cursor-pointer bg-[var(--surface-muted)] p-3 rounded-lg border border-[var(--border)]">
            <input type="checkbox" checked={contribAddTracker} onChange={(e) => setContribAddTracker(e.target.checked)} className="mt-0.5 rounded accent-[var(--accent)]" />
            <span>Also add this amount to my tracker under <strong>Savings</strong> income category.</span>
          </label>
          {contribAddTracker && (
            <Select label="Account / Cash Wallet" value={contribAccountId} onChange={(e) => setContribAccountId(e.target.value)}>
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name} ({formatMoney(a.balanceCents, currency)})</option>
              ))}
            </Select>
          )}
          <Input label="Note (optional)" placeholder="e.g. Saved from weekend outing" value={contribNote} onChange={(e) => setContribNote(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
            <Button type="button" variant="ghost" onClick={() => setContribGoal(null)}>Cancel</Button>
            <Button type="submit">Save deposit</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
