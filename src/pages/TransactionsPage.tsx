import { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  Download,
  Edit2,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatMoney, formatShortDate } from '../lib/format';
import { useApp } from '../context/AuthContext';
import type { Transaction } from '../types';
import { Badge, Button, Card, EmptyState, Select } from '../components/ui';
import { AnimatedMoney } from '../components/AnimatedNumber';

export function TransactionsPage() {
  const {
    user,
    accounts,
    cashbooks,
    categories,
    dataVersion,
    bumpData,
    openTxModal,
    filterAccountId,
    setFilterAccountId,
    filterCashbookId,
    setFilterCashbookId,
    toast,
  } = useApp();

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [summary, setSummary] = useState({ incomeCents: 0, expenseCents: 0, netCents: 0, count: 0 });
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const currency = user?.currency || 'INR';

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (filterAccountId) params.set('accountId', filterAccountId);
    if (filterCashbookId) params.set('cashbookId', filterCashbookId);
    if (typeFilter) params.set('type', typeFilter);
    if (categoryId) params.set('categoryId', categoryId);
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    if (search.trim()) params.set('search', search.trim());

    setLoading(true);
    api<{ transactions: Transaction[]; summary: typeof summary }>(`/api/transactions?${params.toString()}`)
      .then((res) => {
        if (active) {
          setTransactions(res.transactions);
          setSummary(res.summary);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [filterAccountId, filterCashbookId, typeFilter, categoryId, startDate, endDate, search, dataVersion]);

  function exportCsv() {
    const params = new URLSearchParams();
    if (filterAccountId) params.set('accountId', filterAccountId);
    if (filterCashbookId) params.set('cashbookId', filterCashbookId);
    if (typeFilter) params.set('type', typeFilter);
    if (categoryId) params.set('categoryId', categoryId);
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    if (search.trim()) params.set('search', search.trim());
    window.open(`/api/transactions/export.csv?${params.toString()}`, '_blank');
  }

  async function handleDelete(tx: Transaction) {
    if (!window.confirm(`Delete "${tx.title}" (${formatMoney(tx.amountCents, currency)})?`)) return;
    try {
      await api(`/api/transactions/${tx.id}`, { method: 'DELETE' });
      bumpData();
      toast('Entry deleted');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to delete', 'error');
    }
  }

  const hasFilters = Boolean(filterAccountId || filterCashbookId || typeFilter || categoryId || startDate || endDate || search.trim());

  return (
    <div className="space-y-5 animate-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">Transactions</h1>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5">Search, filter, edit, or export every income, expense, and transfer.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={exportCsv}>
            <Download className="w-3.5 h-3.5" /> Export CSV
          </Button>
          <Button size="sm" onClick={() => openTxModal({ type: 'expense', accountId: filterAccountId || undefined, cashbookId: filterCashbookId || undefined })}>
            <Plus className="w-3.5 h-3.5" /> Add entry
          </Button>
        </div>
      </div>

      {/* Summary strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 stagger-children">
        <Card className="px-4 py-3 flex items-center justify-between">
          <span className="text-xs text-[var(--ink-muted)]">Filtered Income</span>
          <span className="font-mono-nums text-sm font-semibold text-[var(--income)]"><AnimatedMoney valueCents={summary.incomeCents} currency={currency} /></span>
        </Card>
        <Card className="px-4 py-3 flex items-center justify-between">
          <span className="text-xs text-[var(--ink-muted)]">Filtered Expenses</span>
          <span className="font-mono-nums text-sm font-semibold text-[var(--expense)]"><AnimatedMoney valueCents={summary.expenseCents} currency={currency} /></span>
        </Card>
        <Card className="px-4 py-3 flex items-center justify-between">
          <span className="text-xs text-[var(--ink-muted)]">Net ({summary.count} entries)</span>
          <span className={`font-mono-nums text-sm font-semibold ${summary.netCents >= 0 ? 'text-[var(--income)]' : 'text-[var(--expense)]'}`}>
            {formatMoney(summary.netCents, currency, { showSign: true })}
          </span>
        </Card>
      </div>

      {/* Filter bar */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-[var(--ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search title, note, category, member..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] pl-9 pr-3 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
          <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="">All types</option>
            <option value="expense">Expenses</option>
            <option value="income">Income</option>
            <option value="transfer">Transfers</option>
          </Select>
          <Select value={filterAccountId || ''} onChange={(e) => setFilterAccountId(e.target.value || null)}>
            <option value="">All accounts &amp; cash</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
          <Select value={filterCashbookId || ''} onChange={(e) => setFilterCashbookId(e.target.value || null)}>
            <option value="">All cashbooks</option>
            {cashbooks.map((cb) => (
              <option key={cb.id} value={cb.id}>
                {cb.name}
              </option>
            ))}
          </Select>
          <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">All categories</option>
            <optgroup label="Expense">
              {categories
                .filter((c) => c.type === 'expense')
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </optgroup>
            <optgroup label="Income">
              {categories
                .filter((c) => c.type === 'income')
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </optgroup>
          </Select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-3 border-t border-[var(--border)]">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-secondary)]">
            <span>From</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--ink)]"
            />
            <span>to</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--ink)]"
            />
          </div>
          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setTypeFilter('');
                setCategoryId('');
                setStartDate('');
                setEndDate('');
                setFilterAccountId(null);
                setFilterCashbookId(null);
              }}
              className="text-xs font-medium text-[var(--accent)] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" /> Clear filters
            </button>
          )}
        </div>
      </Card>

      {/* Table */}
      <Card className="overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-[var(--ink-muted)]">Loading entries...</div>
        ) : transactions.length === 0 ? (
          <EmptyState
            icon={<Search className="w-5 h-5" />}
            title="No matching entries"
            description="Try clearing filters or log a new income, expense, or transfer."
            action={
              <Button size="sm" onClick={() => openTxModal({ type: 'expense' })}>
                <Plus className="w-3.5 h-3.5" /> Add entry
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-muted)]/60 text-[0.68rem] uppercase tracking-wider text-[var(--ink-muted)]">
                  <th className="py-2.5 px-4 font-semibold">Date</th>
                  <th className="py-2.5 px-4 font-semibold">Description</th>
                  <th className="py-2.5 px-4 font-semibold">Category</th>
                  <th className="py-2.5 px-4 font-semibold">Account / Source</th>
                  <th className="py-2.5 px-4 font-semibold">Cashbook</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Amount</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] text-sm stagger-rows">
                {transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-[var(--surface-muted)]/40 transition-colors">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="text-xs font-medium text-[var(--ink)]">{formatShortDate(tx.txDate)}</div>
                      <div className="text-[0.68rem] text-[var(--ink-muted)] font-mono-nums">{tx.txTime}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-6 h-6 rounded-md flex items-center justify-center shrink-0"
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
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                          ) : tx.type === 'expense' ? (
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          ) : (
                            <ArrowRightLeft className="w-3.5 h-3.5" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="font-medium text-[var(--ink)] truncate max-w-[260px]">{tx.title}</p>
                          {(tx.note || tx.memberName) && (
                            <p className="text-[0.7rem] text-[var(--ink-muted)] truncate max-w-[260px]">
                              {tx.memberName ? `By ${tx.memberName}` : ''}
                              {tx.memberName && tx.note ? ' · ' : ''}
                              {tx.note}
                            </p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: tx.categoryColor }} />
                        {tx.categoryName}
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-xs text-[var(--ink-secondary)]">
                      {tx.accountName}
                      {tx.type === 'transfer' && tx.toAccountName ? ` → ${tx.toAccountName}` : ''}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <Badge tone={tx.cashbookType === 'personal' ? 'neutral' : 'accent'}>{tx.cashbookName}</Badge>
                    </td>
                    <td
                      className={`py-3 px-4 whitespace-nowrap text-right font-mono-nums font-semibold ${
                        tx.type === 'income'
                          ? 'text-[var(--income)]'
                          : tx.type === 'expense'
                            ? 'text-[var(--expense)]'
                            : 'text-[var(--ink-secondary)]'
                      }`}
                    >
                      {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                      {formatMoney(tx.amountCents, currency)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openTxModal({ editingTx: tx })}
                          title="Edit"
                          aria-label="Edit entry"
                          className="p-1.5 rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] cursor-pointer"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(tx)}
                          title="Delete"
                          aria-label="Delete entry"
                          className="p-1.5 rounded-md text-[var(--ink-muted)] hover:bg-[var(--expense-soft)] hover:text-[var(--expense)] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
