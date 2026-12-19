import { useState } from 'react';
import { Calculator, Sparkles } from 'lucide-react';
import { api } from '../lib/api';
import { formatMoney, parseAmountToCents } from '../lib/format';
import { useApp } from '../context/AuthContext';
import { Button, Card, Input } from './ui';

export function AllowanceCalculator() {
  const { user, bumpData, toast, triggerSplash } = useApp();
  const currency = user?.currency || 'INR';

  const [allowance, setAllowance] = useState('8000');
  const [fixedBills, setFixedBills] = useState('3500');
  const [savingsPct, setSavingsPct] = useState(20);
  const [busy, setBusy] = useState(false);

  const allowanceCents = parseAmountToCents(allowance);
  const fixedCents = parseAmountToCents(fixedBills);
  const afterBillsCents = Math.max(0, allowanceCents - fixedCents);
  const targetSavingsCents = Math.round((allowanceCents * savingsPct) / 100);
  const spendablePoolCents = Math.max(0, afterBillsCents - targetSavingsCents);
  const dailySafeCents = Math.round(spendablePoolCents / 30);
  const weeklySafeCents = Math.round(spendablePoolCents / 4);

  async function applyToBudget() {
    setBusy(true);
    try {
      await api('/api/budgets', {
        method: 'PUT',
        body: {
          monthlyExpenseBudgetCents: fixedCents + spendablePoolCents,
          monthlySavingsTargetCents: targetSavingsCents,
        },
      });
      bumpData();
      triggerSplash();
      toast('Allowance plan applied to your monthly budget!');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to apply budget', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[var(--ink)] flex items-center gap-2">
            <Calculator className="w-4 h-4 text-[var(--accent)]" /> Student Allowance Planner
          </h2>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5">
            Calculate your exact daily &amp; weekly safe spend after hostel/mess bills and target savings.
          </p>
        </div>
        <Button size="sm" variant="secondary" disabled={busy || allowanceCents <= 0} onClick={() => void applyToBudget()}>
          <Sparkles className="w-3.5 h-3.5" /> Apply Plan
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
        <Input
          label="Monthly Allowance / Income"
          type="number"
          min="0"
          step="100"
          value={allowance}
          onChange={(e) => setAllowance(e.target.value)}
        />
        <Input
          label="Fixed Bills (Hostel, Mess, Bus)"
          type="number"
          min="0"
          step="100"
          value={fixedBills}
          onChange={(e) => setFixedBills(e.target.value)}
        />
        <label className="block">
          <span className="flex justify-between text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
            <span>Target Savings</span>
            <strong className="font-mono-nums text-[var(--accent)]">{savingsPct}%</strong>
          </span>
          <input
            type="range"
            min="0"
            max="60"
            step="5"
            value={savingsPct}
            onChange={(e) => setSavingsPct(Number(e.target.value))}
            className="w-full accent-[var(--accent)] h-2 cursor-pointer"
          />
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 stagger-children">
        <div className="p-3.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/20">
          <p className="text-[0.68rem] uppercase tracking-wider font-semibold text-[var(--accent)]">Safe Daily Spend</p>
          <p className="font-mono-nums text-xl font-semibold text-[var(--accent)] mt-0.5">
            {formatMoney(dailySafeCents, currency, { compact: true })}
          </p>
          <p className="text-[0.68rem] text-[var(--ink-muted)]">for food, tea, outings</p>
        </div>
        <div className="p-3.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)]">
          <p className="text-[0.68rem] uppercase tracking-wider font-semibold text-[var(--ink-muted)]">Safe Weekly Spend</p>
          <p className="font-mono-nums text-xl font-semibold text-[var(--ink)] mt-0.5">
            {formatMoney(weeklySafeCents, currency, { compact: true })}
          </p>
          <p className="text-[0.68rem] text-[var(--ink-muted)]">excluding fixed bills</p>
        </div>
        <div className="p-3.5 rounded-xl bg-[var(--income-soft)] border border-[var(--income)]/20">
          <p className="text-[0.68rem] uppercase tracking-wider font-semibold text-[var(--income)]">Monthly Saved</p>
          <p className="font-mono-nums text-xl font-semibold text-[var(--income)] mt-0.5">
            {formatMoney(targetSavingsCents, currency, { compact: true })}
          </p>
          <p className="text-[0.68rem] text-[var(--ink-muted)]">
            {formatMoney(targetSavingsCents * 12, currency, { compact: true })} / year
          </p>
        </div>
      </div>
    </Card>
  );
}
