import { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  Edit2,
  FolderKanban,
  Plus,
  Printer,
  Trash2,
  Users,
} from 'lucide-react';
import { api } from '../lib/api';
import { centsToInput, formatMoney, formatShortDate, parseAmountToCents } from '../lib/format';
import { useApp } from '../context/AuthContext';
import type { Cashbook, Transaction } from '../types';
import { Badge, Button, Card, EmptyState, Input, Modal } from '../components/ui';
import { AnimatedMoney } from '../components/AnimatedNumber';

const CONFIG = {
  project: {
    title: 'Project Cashbook',
    subtitle: 'Track budgets, hardware, printing, APIs, and reimbursements for academic or hackathon projects.',
    icon: <FolderKanban className="w-5 h-5" />,
    singular: 'Project',
    placeholder: 'e.g. Final Year IoT Project',
    suggestions: ['Mini Project', 'Final Year Project', 'Hackathon Budget'],
    inLabel: 'Funds / Grants',
    outLabel: 'Project Spend',
  },
  team: {
    title: 'Team Cashbook',
    subtitle: 'Manage shared club, fest, sports team, or hostel group collections and expenses by member.',
    icon: <Users className="w-5 h-5" />,
    singular: 'Team Book',
    placeholder: 'e.g. Tech Fest Robotics Team',
    suggestions: ['Coding Club', 'Hostel Wing Fund', 'College Trip Group'],
    inLabel: 'Member Pool / In',
    outLabel: 'Shared Spend',
  },
  business: {
    title: 'Business Cashbook',
    subtitle: 'Track freelancing, tutoring, reselling, or campus side-hustle revenue, costs, and net profit.',
    icon: <Briefcase className="w-5 h-5" />,
    singular: 'Business Book',
    placeholder: 'e.g. Freelance Design Studio',
    suggestions: ['Freelance Projects', 'Tutoring Side Hustle', 'Campus Merch Store'],
    inLabel: 'Revenue',
    outLabel: 'Operating Cost',
  },
};

export function SpecializedCashbooksPage({ kind }: { kind: 'project' | 'team' | 'business' }) {
  const { user, cashbooks, dataVersion, bumpData, openTxModal, setFilterCashbookId, setRoute, toast } = useApp();
  const cfg = CONFIG[kind];
  const currency = user?.currency || 'INR';

  const books = useMemo(() => cashbooks.filter((c) => c.type === kind), [cashbooks, kind]);
  const [activeId, setActiveId] = useState<string>('');
  const [entries, setEntries] = useState<Transaction[]>([]);
  const [loadingEntries, setLoadingEntries] = useState(false);

  // Create / edit cashbook modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Cashbook | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [budget, setBudget] = useState('');
  const [membersRaw, setMembersRaw] = useState('');
  const [includeInPersonal, setIncludeInPersonal] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!books.some((b) => b.id === activeId)) {
      setActiveId(books[0]?.id || '');
    }
  }, [books, activeId]);

  const activeBook = books.find((b) => b.id === activeId) || null;

  useEffect(() => {
    if (!activeBook) {
      setEntries([]);
      return;
    }
    let alive = true;
    setLoadingEntries(true);
    api<{ transactions: Transaction[] }>(`/api/transactions?cashbookId=${activeBook.id}&limit=300`)
      .then((res) => {
        if (alive) setEntries(res.transactions);
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoadingEntries(false);
      });
    return () => {
      alive = false;
    };
  }, [activeBook?.id, dataVersion]);

  function openCreate(suggestedName = '') {
    setEditing(null);
    setName(suggestedName);
    setDescription('');
    setBudget('');
    setMembersRaw('');
    setIncludeInPersonal(false);
    setModalOpen(true);
  }

  function openEdit(cb: Cashbook) {
    setEditing(cb);
    setName(cb.name);
    setDescription(cb.description);
    setBudget(centsToInput(cb.budgetCents));
    setMembersRaw(cb.members.join(', '));
    setIncludeInPersonal(cb.includeInPersonal);
    setModalOpen(true);
  }

  async function saveBook(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const members = membersRaw
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean);
      const body = {
        name: name.trim(),
        type: kind,
        description: description.trim(),
        budgetCents: parseAmountToCents(budget),
        members,
        includeInPersonal,
      };
      if (editing) {
        await api(`/api/cashbooks/${editing.id}`, { method: 'PATCH', body });
        toast(`${cfg.singular} updated`);
      } else {
        const res = await api<{ id: string }>('/api/cashbooks', { method: 'POST', body });
        setActiveId(res.id);
        toast(`${cfg.singular} created`);
      }
      bumpData();
      setModalOpen(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save cashbook', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function deleteBook(cb: Cashbook) {
    if (!window.confirm(`Delete "${cb.name}" and all its entries? This cannot be undone.`)) return;
    try {
      await api(`/api/cashbooks/${cb.id}`, { method: 'DELETE' });
      bumpData();
      toast('Cashbook deleted');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to delete', 'error');
    }
  }

  async function deleteEntry(tx: Transaction) {
    if (!window.confirm(`Delete "${tx.title}"?`)) return;
    await api(`/api/transactions/${tx.id}`, { method: 'DELETE' });
    bumpData();
    toast('Entry deleted');
  }

  // Team member summary
  const memberStats = useMemo(() => {
    if (kind !== 'team') return [];
    const map = new Map<string, { paid: number; contributed: number }>();
    for (const tx of entries) {
      const key = tx.memberName.trim() || 'Unassigned';
      const cur = map.get(key) || { paid: 0, contributed: 0 };
      if (tx.type === 'income') cur.contributed += tx.amountCents;
      if (tx.type === 'expense') cur.paid += tx.amountCents;
      map.set(key, cur);
    }
    return Array.from(map.entries()).map(([member, st]) => ({ member, ...st }));
  }, [entries, kind]);

  const profitMargin =
    kind === 'business' && activeBook && activeBook.incomeCents > 0
      ? Math.round(((activeBook.incomeCents - activeBook.expenseCents) / activeBook.incomeCents) * 100)
      : 0;

  return (
    <div className="space-y-5 animate-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">{cfg.title}</h1>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5 max-w-xl">{cfg.subtitle}</p>
        </div>
        <Button size="sm" onClick={() => openCreate()}>
          <Plus className="w-3.5 h-3.5" /> New {cfg.singular}
        </Button>
      </div>

      {books.length === 0 ? (
        <Card className="p-8">
          <EmptyState
            icon={cfg.icon}
            title={`No ${cfg.title.toLowerCase()} yet`}
            description={`Create your first ${cfg.singular.toLowerCase()} to separate funds, track every tiny cost, and print clean statements.`}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                {cfg.suggestions.map((s) => (
                  <Button key={s} size="sm" variant="secondary" onClick={() => openCreate(s)}>
                    <Plus className="w-3.5 h-3.5" /> {s}
                  </Button>
                ))}
              </div>
            }
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 items-start">
          {/* Book selector list */}
          <div className="space-y-2">
            {books.map((cb) => {
              const active = cb.id === activeBook?.id;
              return (
                <button
                  key={cb.id}
                  type="button"
                  onClick={() => setActiveId(cb.id)}
                  className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-soft)] border-[var(--accent)]'
                      : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className={`text-sm font-semibold truncate ${active ? 'text-[var(--accent)]' : 'text-[var(--ink)]'}`}>
                      {cb.name}
                    </p>
                    <Badge tone="neutral">{cb.entryCount}</Badge>
                  </div>
                  <p className="font-mono-nums text-xs font-medium text-[var(--ink-secondary)] mt-1.5">
                    {formatMoney(cb.balanceCents, currency, { showSign: true })}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Active book workspace */}
          {activeBook && (
            <div className="lg:col-span-3 space-y-4">
              <Card className="p-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-[var(--border)]">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-lg font-semibold text-[var(--ink)]">{activeBook.name}</h2>
                      {activeBook.includeInPersonal && <Badge tone="accent">Included in personal totals</Badge>}
                    </div>
                    {activeBook.description && <p className="text-xs text-[var(--ink-muted)] mt-0.5">{activeBook.description}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setFilterCashbookId(activeBook.id);
                        setRoute('cashbook');
                      }}
                    >
                      <Printer className="w-3.5 h-3.5" /> Print
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => openEdit(activeBook)}>
                      <Edit2 className="w-3.5 h-3.5" />
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void deleteBook(activeBook)}>
                      <Trash2 className="w-3.5 h-3.5 text-[var(--expense)]" />
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4 stagger-children">
                  <div className="p-3.5 rounded-xl bg-[var(--income-soft)]">
                    <p className="text-[0.68rem] uppercase tracking-wider font-semibold text-[var(--income)]">{cfg.inLabel}</p>
                    <p className="font-mono-nums text-xl font-semibold text-[var(--income)] mt-1">
                      <AnimatedMoney valueCents={activeBook.incomeCents} currency={currency} />
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[var(--expense-soft)]">
                    <p className="text-[0.68rem] uppercase tracking-wider font-semibold text-[var(--expense)]">{cfg.outLabel}</p>
                    <p className="font-mono-nums text-xl font-semibold text-[var(--expense)] mt-1">
                      <AnimatedMoney valueCents={activeBook.expenseCents} currency={currency} />
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)]">
                    <p className="text-[0.68rem] uppercase tracking-wider font-semibold text-[var(--ink-muted)]">
                      {kind === 'business' ? `Net Profit (${profitMargin}%)` : 'Cashbook Balance'}
                    </p>
                    <p className="font-mono-nums text-xl font-semibold text-[var(--ink)] mt-1">
                      {formatMoney(activeBook.balanceCents, currency, { showSign: true })}
                    </p>
                  </div>
                </div>

                {activeBook.budgetCents > 0 && (
                  <div className="mt-4">
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-[var(--ink-muted)]">Budget utilization</span>
                      <span className="font-mono-nums text-[var(--ink)]">
                        {formatMoney(activeBook.expenseCents, currency, { compact: true })} / {formatMoney(activeBook.budgetCents, currency, { compact: true })}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--surface-muted)] overflow-hidden">
                      <div
                        className="h-full rounded-full bar-grow"
                        style={{
                          width: `${Math.min(100, Math.round((activeBook.expenseCents / activeBook.budgetCents) * 100))}%`,
                          backgroundColor: activeBook.expenseCents > activeBook.budgetCents ? 'var(--expense)' : 'var(--accent)',
                        }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 mt-4 pt-4 border-t border-[var(--border)]">
                  <Button size="sm" onClick={() => openTxModal({ type: 'expense', cashbookId: activeBook.id })}>
                    <Plus className="w-3.5 h-3.5" /> Add {kind === 'business' ? 'Cost' : 'Expense'}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => openTxModal({ type: 'income', cashbookId: activeBook.id })}>
                    <Plus className="w-3.5 h-3.5" /> Add {kind === 'business' ? 'Revenue' : 'Funds / Income'}
                  </Button>
                </div>
              </Card>

              {/* Team member breakdown */}
              {kind === 'team' && memberStats.length > 0 && (
                <Card className="p-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-3">Member Breakdown</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                    {memberStats.map((m) => (
                      <div key={m.member} className="p-3 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] text-xs">
                        <p className="font-semibold text-[var(--ink)]">{m.member}</p>
                        <div className="flex justify-between mt-1.5 text-[0.7rem]">
                          <span className="text-[var(--income)] font-mono-nums">In: {formatMoney(m.contributed, currency, { compact: true })}</span>
                          <span className="text-[var(--expense)] font-mono-nums">Out: {formatMoney(m.paid, currency, { compact: true })}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>
              )}

              {/* Entries table */}
              <Card className="overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[var(--border)]">
                  <h3 className="text-sm font-semibold text-[var(--ink)]">Ledger Entries</h3>
                </div>
                {loadingEntries ? (
                  <div className="p-8 text-center text-xs text-[var(--ink-muted)]">Loading entries...</div>
                ) : entries.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[var(--ink-muted)]">
                    No entries in {activeBook.name} yet. Click above to add your first one.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-[var(--border)] bg-[var(--surface-muted)]/60 text-[0.68rem] uppercase tracking-wider text-[var(--ink-muted)]">
                          <th className="py-2.5 px-4">Date</th>
                          <th className="py-2.5 px-4">Description</th>
                          {kind === 'team' && <th className="py-2.5 px-4">Member</th>}
                          <th className="py-2.5 px-4">Source</th>
                          <th className="py-2.5 px-4 text-right">Amount</th>
                          <th className="py-2.5 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)] stagger-rows">
                        {entries.map((tx) => (
                          <tr key={tx.id} className="hover:bg-[var(--surface-muted)]/40">
                            <td className="py-2.5 px-4 text-xs whitespace-nowrap text-[var(--ink-secondary)]">{formatShortDate(tx.txDate)}</td>
                            <td className="py-2.5 px-4">
                              <p className="font-medium text-[var(--ink)]">{tx.title}</p>
                              <p className="text-[0.7rem] text-[var(--ink-muted)]">{tx.categoryName}{tx.note ? ` · ${tx.note}` : ''}</p>
                            </td>
                            {kind === 'team' && <td className="py-2.5 px-4 text-xs text-[var(--ink-secondary)]">{tx.memberName || '—'}</td>}
                            <td className="py-2.5 px-4 text-xs text-[var(--ink-secondary)] whitespace-nowrap">
                              {tx.accountName}
                              {!tx.affectsBalance && <span className="ml-1 text-[0.65rem] text-[var(--ink-muted)]">(external)</span>}
                            </td>
                            <td
                              className={`py-2.5 px-4 text-right font-mono-nums font-semibold whitespace-nowrap ${
                                tx.type === 'income' ? 'text-[var(--income)]' : 'text-[var(--expense)]'
                              }`}
                            >
                              {tx.type === 'income' ? '+' : '-'}
                              {formatMoney(tx.amountCents, currency)}
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => openTxModal({ editingTx: tx })}
                                className="p-1.5 rounded text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void deleteEntry(tx)}
                                className="p-1.5 rounded text-[var(--ink-muted)] hover:text-[var(--expense)] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </div>
          )}
        </div>
      )}

      {/* Create / Edit modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit ${cfg.singular}` : `Create ${cfg.singular}`}
      >
        <form onSubmit={saveBook} className="space-y-4">
          <Input label="Name" placeholder={cfg.placeholder} value={name} onChange={(e) => setName(e.target.value)} required />
          <Input
            label="Description (optional)"
            placeholder="Short note about what this cashbook tracks"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <Input
            label="Budget / Expense Cap (optional)"
            type="number"
            step="0.01"
            min="0"
            placeholder="0.00"
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
          />
          {kind === 'team' && (
            <Input
              label="Team Members (comma separated)"
              placeholder="e.g. Aarav, Priya, Rohan, Kabir"
              value={membersRaw}
              onChange={(e) => setMembersRaw(e.target.value)}
            />
          )}
          <label className="flex items-start gap-2 text-xs text-[var(--ink-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={includeInPersonal}
              onChange={(e) => setIncludeInPersonal(e.target.checked)}
              className="mt-0.5 rounded accent-[var(--accent)]"
            />
            <span>Include this cashbook's income &amp; expenses in my personal dashboard cycle totals.</span>
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
            <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Saving...' : editing ? 'Save changes' : `Create ${cfg.singular}`}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
