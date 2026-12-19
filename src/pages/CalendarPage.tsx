import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { api } from '../lib/api';
import { formatFullDate, formatMoney, todayIso } from '../lib/format';
import { useApp } from '../context/AuthContext';
import type { Transaction } from '../types';
import { Button, Card } from '../components/ui';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

export function CalendarPage() {
  const { user, dataVersion, openTxModal } = useApp();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [selectedDate, setSelectedDate] = useState(todayIso());
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);

  const currency = user?.currency || 'INR';
  const startDate = `${year}-${pad2(month + 1)}-01`;
  const lastDay = new Date(year, month + 1, 0).getDate();
  const endDate = `${year}-${pad2(month + 1)}-${pad2(lastDay)}`;

  useEffect(() => {
    let active = true;
    setLoading(true);
    api<{ transactions: Transaction[] }>(`/api/transactions?startDate=${startDate}&endDate=${endDate}&limit=1000`)
      .then((res) => {
        if (active) setTransactions(res.transactions);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [startDate, endDate, dataVersion]);

  const byDate = useMemo(() => {
    const map = new Map<string, { income: number; expense: number; items: Transaction[] }>();
    for (const tx of transactions) {
      const entry = map.get(tx.txDate) || { income: 0, expense: 0, items: [] };
      if (tx.type === 'income') entry.income += tx.amountCents;
      if (tx.type === 'expense') entry.expense += tx.amountCents;
      entry.items.push(tx);
      map.set(tx.txDate, entry);
    }
    return map;
  }, [transactions]);

  const cells = useMemo(() => {
    const firstDow = new Date(year, month, 1).getDay();
    const arr: Array<{ day: number | null; iso: string }> = [];
    for (let i = 0; i < firstDow; i++) arr.push({ day: null, iso: '' });
    for (let d = 1; d <= lastDay; d++) arr.push({ day: d, iso: `${year}-${pad2(month + 1)}-${pad2(d)}` });
    return arr;
  }, [year, month, lastDay]);

  const selectedDayData = byDate.get(selectedDate) || { income: 0, expense: 0, items: [] };
  const today = todayIso();

  function stepMonth(delta: number) {
    const d = new Date(year, month + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth());
  }

  return (
    <div className="space-y-5 animate-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">Calendar</h1>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5">See your daily spending at a glance and add entries directly to any date.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center bg-[var(--surface)] border border-[var(--border)] rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => stepMonth(-1)}
              className="p-1.5 rounded-md hover:bg-[var(--surface-muted)] cursor-pointer text-[var(--ink-secondary)]"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-3 text-xs font-semibold text-[var(--ink)] min-w-[125px] text-center">
              {MONTHS[month]} {year}
            </span>
            <button
              type="button"
              onClick={() => stepMonth(1)}
              className="p-1.5 rounded-md hover:bg-[var(--surface-muted)] cursor-pointer text-[var(--ink-secondary)]"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              const t = new Date();
              setYear(t.getFullYear());
              setMonth(t.getMonth());
              setSelectedDate(todayIso());
            }}
          >
            Today
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-start">
        <Card className="p-4 xl:col-span-2">
          <div className="grid grid-cols-7 gap-1 mb-2">
            {WEEKDAYS.map((w) => (
              <div key={w} className="text-center text-[0.7rem] font-semibold text-[var(--ink-muted)] py-1">
                {w}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {cells.map((cell, idx) => {
              if (cell.day === null) return <div key={`empty-${idx}`} className="h-20 sm:h-24" />;
              const info = byDate.get(cell.iso);
              const isSelected = cell.iso === selectedDate;
              const isToday = cell.iso === today;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => setSelectedDate(cell.iso)}
                  className={`cal-day h-20 sm:h-24 p-2 rounded-xl border text-left flex flex-col justify-between cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)] ring-1 ring-[var(--accent)]'
                      : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-xs font-semibold tabular-nums w-6 h-6 rounded-full flex items-center justify-center ${
                        isToday ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'text-[var(--ink)]'
                      }`}
                    >
                      {cell.day}
                    </span>
                    {info && info.items.length > 0 && (
                      <span className="text-[0.62rem] text-[var(--ink-muted)] font-mono-nums">{info.items.length}</span>
                    )}
                  </div>
                  {info && (
                    <div className="space-y-0.5 text-[0.64rem] font-mono-nums truncate">
                      {info.income > 0 && (
                        <div className="text-[var(--income)] font-medium truncate">
                          +{formatMoney(info.income, currency, { compact: true })}
                        </div>
                      )}
                      {info.expense > 0 && (
                        <div className="text-[var(--expense)] font-medium truncate">
                          -{formatMoney(info.expense, currency, { compact: true })}
                        </div>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </Card>

        {/* Selected day detail panel */}
        <Card key={selectedDate} className="p-5 tab-enter">
          <div className="flex items-start justify-between gap-2 pb-4 border-b border-[var(--border)]">
            <div>
              <p className="text-[0.68rem] uppercase tracking-wider font-semibold text-[var(--ink-muted)]">Selected Date</p>
              <h2 className="text-base font-semibold text-[var(--ink)] mt-0.5">{formatFullDate(selectedDate)}</h2>
            </div>
            <Button size="sm" onClick={() => openTxModal({ type: 'expense', txDate: selectedDate })}>
              <Plus className="w-3.5 h-3.5" /> Add
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-2.5 my-4">
            <div className="p-2.5 rounded-lg bg-[var(--income-soft)]">
              <p className="text-[0.68rem] text-[var(--income)]">Income</p>
              <p className="font-mono-nums text-sm font-semibold text-[var(--income)]">
                {formatMoney(selectedDayData.income, currency)}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-[var(--expense-soft)]">
              <p className="text-[0.68rem] text-[var(--expense)]">Expenses</p>
              <p className="font-mono-nums text-sm font-semibold text-[var(--expense)]">
                {formatMoney(selectedDayData.expense, currency)}
              </p>
            </div>
          </div>

          <div className="space-y-2 max-h-[380px] overflow-y-auto stagger-children">
            {loading ? (
              <div className="py-8 text-center text-xs text-[var(--ink-muted)]">Loading entries...</div>
            ) : selectedDayData.items.length === 0 ? (
              <div className="py-8 text-center">
                <p className="text-xs text-[var(--ink-muted)]">No transactions recorded on this date.</p>
                <div className="flex justify-center gap-2 mt-3">
                  <Button size="sm" variant="secondary" onClick={() => openTxModal({ type: 'expense', txDate: selectedDate })}>
                    + Expense
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => openTxModal({ type: 'income', txDate: selectedDate })}>
                    + Income
                  </Button>
                </div>
              </div>
            ) : (
              selectedDayData.items.map((tx) => (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => openTxModal({ editingTx: tx })}
                  className="w-full text-left p-2.5 rounded-lg border border-[var(--border)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--ink)] truncate">{tx.title}</p>
                    <p className="text-[0.68rem] text-[var(--ink-muted)] truncate">
                      {tx.categoryName} · {tx.accountName}
                    </p>
                  </div>
                  <span
                    className={`font-mono-nums text-xs font-semibold shrink-0 ${
                      tx.type === 'income' ? 'text-[var(--income)]' : tx.type === 'expense' ? 'text-[var(--expense)]' : 'text-[var(--ink-secondary)]'
                    }`}
                  >
                    {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                    {formatMoney(tx.amountCents, currency)}
                  </span>
                </button>
              ))
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
