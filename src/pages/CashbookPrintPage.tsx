import { useEffect, useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { api } from '../lib/api';
import { formatMoney, formatShortDate } from '../lib/format';
import { useApp } from '../context/AuthContext';
import type { Transaction } from '../types';
import { Button, Card, Select } from '../components/ui';
import { AnimatedMoney } from '../components/AnimatedNumber';

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function getMonthRange(ym: string) {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  const label = new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  return { startDate: `${y}-${pad2(m)}-01`, endDate: `${y}-${pad2(m)}-${pad2(last)}`, label };
}

export function CashbookPrintPage() {
  const { user, accounts, cashbooks, filterCashbookId, dataVersion } = useApp();
  const now = new Date();
  const [selectedMonth, setSelectedMonth] = useState(`${now.getFullYear()}-${pad2(now.getMonth() + 1)}`);
  const [cashbookId, setCashbookId] = useState(filterCashbookId || '');
  const [accountId, setAccountId] = useState('');
  const [entryType, setEntryType] = useState<'all' | 'expense' | 'income'>('all');
  const [rows, setRows] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(false);

  const currency = user?.currency || 'INR';
  const range = getMonthRange(selectedMonth);

  useEffect(() => {
    if (filterCashbookId) setCashbookId(filterCashbookId);
  }, [filterCashbookId]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({
      startDate: range.startDate,
      endDate: range.endDate,
      limit: '1000',
    });
    if (cashbookId) params.set('cashbookId', cashbookId);
    if (accountId) params.set('accountId', accountId);
    if (entryType !== 'all') params.set('type', entryType);

    setLoading(true);
    api<{ transactions: Transaction[] }>(`/api/transactions?${params.toString()}`)
      .then((res) => {
        // Chronological order for formal cashbook running balance
        if (active) setRows([...res.transactions].reverse());
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [range.startDate, range.endDate, cashbookId, accountId, entryType, dataVersion]);

  const ledger = useMemo(() => {
    let running = 0;
    let totalIn = 0;
    let totalOut = 0;
    const computed = rows.map((tx) => {
      if (tx.type === 'income') {
        running += tx.amountCents;
        totalIn += tx.amountCents;
      } else if (tx.type === 'expense') {
        running -= tx.amountCents;
        totalOut += tx.amountCents;
      }
      return { ...tx, runningBalanceCents: running };
    });
    return { computed, totalIn, totalOut, net: totalIn - totalOut };
  }, [rows]);

  const selectedCashbook = cashbooks.find((c) => c.id === cashbookId);
  const selectedAccount = accounts.find((a) => a.id === accountId);

  function exportCsv() {
    const params = new URLSearchParams({ startDate: range.startDate, endDate: range.endDate });
    if (cashbookId) params.set('cashbookId', cashbookId);
    if (accountId) params.set('accountId', accountId);
    if (entryType !== 'all') params.set('type', entryType);
    window.open(`/api/transactions/export.csv?${params.toString()}`, '_blank');
  }

  return (
    <div className="space-y-5 animate-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 no-print">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">Cashbook &amp; Print</h1>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5">
            Generate and print clean monthly statements for personal, project, team, or business cashbooks.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={exportCsv}>
            <Download className="w-3.5 h-3.5" /> CSV
          </Button>
          <Button size="sm" onClick={() => window.print()}>
            <Printer className="w-3.5 h-3.5" /> Print Cashbook
          </Button>
        </div>
      </div>

      {/* Controls */}
      <Card className="p-4 no-print">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="block">
            <span className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">Select Month</span>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => e.target.value && setSelectedMonth(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)]"
            />
          </label>
          <Select label="Cashbook" value={cashbookId} onChange={(e) => setCashbookId(e.target.value)}>
            <option value="">All Cashbooks</option>
            {cashbooks.map((cb) => (
              <option key={cb.id} value={cb.id}>
                {cb.name} ({cb.type})
              </option>
            ))}
          </Select>
          <Select label="Account / Cash" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">All Accounts &amp; Cash</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
          <Select label="Report Type" value={entryType} onChange={(e) => setEntryType(e.target.value as 'all' | 'expense' | 'income')}>
            <option value="all">Full Cashbook (Income &amp; Expenses)</option>
            <option value="expense">Expenses Only</option>
            <option value="income">Income Only</option>
          </Select>
        </div>
      </Card>

      {/* Printable formal statement */}
      <Card className="p-6 sm:p-8 print-surface">
        {/* Statement Header */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b-2 border-[var(--ink)]">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-display text-2xl font-semibold text-[var(--ink)]">Pocketbook</span>
              <span className="text-[0.7rem] uppercase tracking-widest text-[var(--ink-muted)] border border-[var(--border-strong)] px-2 py-0.5 rounded">
                Cashbook Statement
              </span>
            </div>
            <p className="text-sm font-medium text-[var(--ink)] mt-2">
              {selectedCashbook ? `${selectedCashbook.name} (${selectedCashbook.type.toUpperCase()})` : 'All Cashbooks Combined'}
            </p>
            <p className="text-xs text-[var(--ink-muted)]">
              Account: {selectedAccount ? selectedAccount.name : 'All Bank Accounts & Cash'} · View:{' '}
              {entryType === 'all' ? 'Income & Expenses' : entryType === 'income' ? 'Income Only' : 'Expenses Only'}
            </p>
          </div>
          <div className="sm:text-right text-xs text-[var(--ink-secondary)]">
            <p className="font-semibold text-[var(--ink)] text-sm">{range.label}</p>
            <p className="mt-1">Holder: {user?.name}</p>
            {user?.collegeName && <p>{user.collegeName}</p>}
            <p className="text-[var(--ink-muted)] mt-1">Printed: {new Date().toLocaleDateString()}</p>
          </div>
        </div>

        {/* Summary totals */}
        <div className="grid grid-cols-3 gap-4 my-5 stagger-children">
          <div className="p-3 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)]">
            <p className="text-[0.68rem] uppercase tracking-wider text-[var(--ink-muted)] font-semibold">Total Cash In</p>
            <p className="font-mono-nums text-base font-semibold text-[var(--income)] mt-0.5"><AnimatedMoney valueCents={ledger.totalIn} currency={currency} /></p>
          </div>
          <div className="p-3 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)]">
            <p className="text-[0.68rem] uppercase tracking-wider text-[var(--ink-muted)] font-semibold">Total Cash Out</p>
            <p className="font-mono-nums text-base font-semibold text-[var(--expense)] mt-0.5"><AnimatedMoney valueCents={ledger.totalOut} currency={currency} /></p>
          </div>
          <div className="p-3 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)]">
            <p className="text-[0.68rem] uppercase tracking-wider text-[var(--ink-muted)] font-semibold">Net Period Balance</p>
            <p className="font-mono-nums text-base font-semibold text-[var(--ink)] mt-0.5">{formatMoney(ledger.net, currency, { showSign: true })}</p>
          </div>
        </div>

        {/* Ledger Table */}
        {loading ? (
          <div className="py-10 text-center text-xs text-[var(--ink-muted)]">Preparing statement...</div>
        ) : ledger.computed.length === 0 ? (
          <div className="py-12 text-center text-xs text-[var(--ink-muted)]">
            No transactions recorded for {range.label} with the selected filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse print-table text-xs">
              <thead>
                <tr className="border-y border-[var(--border-strong)] bg-[var(--surface-muted)] text-[0.68rem] uppercase tracking-wider text-[var(--ink-secondary)]">
                  <th className="py-2 px-2.5 font-semibold">Date</th>
                  <th className="py-2 px-2.5 font-semibold">Particulars / Description</th>
                  <th className="py-2 px-2.5 font-semibold">Category</th>
                  <th className="py-2 px-2.5 font-semibold">Source</th>
                  <th className="py-2 px-2.5 font-semibold text-right">Cash In</th>
                  <th className="py-2 px-2.5 font-semibold text-right">Cash Out</th>
                  <th className="py-2 px-2.5 font-semibold text-right">Running Bal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] stagger-rows">
                {ledger.computed.map((tx) => (
                  <tr key={tx.id}>
                    <td className="py-2 px-2.5 whitespace-nowrap font-mono-nums">{formatShortDate(tx.txDate)}</td>
                    <td className="py-2 px-2.5">
                      <span className="font-medium text-[var(--ink)]">{tx.title}</span>
                      {tx.memberName && <span className="text-[var(--ink-muted)]"> ({tx.memberName})</span>}
                      {tx.note && <span className="block text-[0.68rem] text-[var(--ink-muted)]">{tx.note}</span>}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap">{tx.categoryName}</td>
                    <td className="py-2 px-2.5 whitespace-nowrap">{tx.accountName}</td>
                    <td className="py-2 px-2.5 whitespace-nowrap text-right font-mono-nums text-[var(--income)]">
                      {tx.type === 'income' ? formatMoney(tx.amountCents, currency) : '—'}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap text-right font-mono-nums text-[var(--expense)]">
                      {tx.type === 'expense' ? formatMoney(tx.amountCents, currency) : '—'}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap text-right font-mono-nums font-medium text-[var(--ink)]">
                      {formatMoney(tx.runningBalanceCents, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-[var(--ink)] font-semibold bg-[var(--surface-muted)]/60">
                  <td colSpan={4} className="py-2.5 px-2.5">
                    Totals ({ledger.computed.length} entries)
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-mono-nums text-[var(--income)]">{formatMoney(ledger.totalIn, currency)}</td>
                  <td className="py-2.5 px-2.5 text-right font-mono-nums text-[var(--expense)]">{formatMoney(ledger.totalOut, currency)}</td>
                  <td className="py-2.5 px-2.5 text-right font-mono-nums text-[var(--ink)]">{formatMoney(ledger.net, currency)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {/* Print footer */}
        <div className="print-only mt-12 pt-4 border-t border-zinc-300 flex justify-between text-[10px] text-zinc-600">
          <span>Generated by Pocketbook Personal Ledger</span>
          <span>Authorized Signature: _________________________</span>
        </div>
      </Card>
    </div>
  );
}
