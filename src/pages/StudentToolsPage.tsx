import { useEffect, useState } from 'react';
import { Check, Handshake, Plus, Repeat, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { formatMoney, formatShortDate, parseAmountToCents, todayIso } from '../lib/format';
import { useApp } from '../context/AuthContext';
import type { RecurringRule, SplitEntry } from '../types';
import { Badge, Button, Card, EmptyState, Input, Modal, Select } from '../components/ui';
import { AnimatedMoney } from '../components/AnimatedNumber';

export function StudentToolsPage() {
  const { user, accounts, cashbooks, categories, dataVersion, bumpData, toast } = useApp();
  const currency = user?.currency || 'INR';
  const [tab, setTab] = useState<'splits' | 'recurring'>('splits');

  const [splits, setSplits] = useState<SplitEntry[]>([]);
  const [rules, setRules] = useState<RecurringRule[]>([]);

  // New split modal
  const [splitModal, setSplitModal] = useState(false);
  const [direction, setDirection] = useState<'owed_to_me' | 'i_owe'>('owed_to_me');
  const [personName, setPersonName] = useState('');
  const [splitTitle, setSplitTitle] = useState('');
  const [splitAmount, setSplitAmount] = useState('');
  const [splitDate, setSplitDate] = useState(todayIso());
  const [splitNote, setSplitNote] = useState('');

  // Settle modal
  const [settling, setSettling] = useState<SplitEntry | null>(null);
  const [settleAccountId, setSettleAccountId] = useState('');
  const [recordTx, setRecordTx] = useState(true);

  // New recurring modal
  const [recModal, setRecModal] = useState(false);
  const [recType, setRecType] = useState<'expense' | 'income'>('expense');
  const [recTitle, setRecTitle] = useState('');
  const [recAmount, setRecAmount] = useState('');
  const [recDay, setRecDay] = useState(1);
  const [recAccountId, setRecAccountId] = useState('');
  const [recCategoryId, setRecCategoryId] = useState('');

  const activeAccounts = accounts.filter((a) => !a.isArchived);
  const personalCashbook = cashbooks.find((c) => c.type === 'personal') || cashbooks[0];

  useEffect(() => {
    Promise.all([
      api<{ splits: SplitEntry[] }>('/api/splits'),
      api<{ rules: RecurringRule[] }>('/api/recurring'),
    ])
      .then(([s, r]) => {
        setSplits(s.splits);
        setRules(r.rules);
      })
      .catch(() => undefined);
  }, [dataVersion]);

  async function addSplit(e: React.FormEvent) {
    e.preventDefault();
    const amountCents = parseAmountToCents(splitAmount);
    if (!personName.trim() || !splitTitle.trim() || amountCents <= 0) return;
    await api('/api/splits', {
      method: 'POST',
      body: {
        direction,
        personName: personName.trim(),
        title: splitTitle.trim(),
        amountCents,
        txDate: splitDate,
        note: splitNote.trim(),
      },
    });
    setSplitModal(false);
    setPersonName('');
    setSplitTitle('');
    setSplitAmount('');
    setSplitNote('');
    bumpData();
    toast('Split / IOU added');
  }

  async function confirmSettle(e: React.FormEvent) {
    e.preventDefault();
    if (!settling) return;
    await api(`/api/splits/${settling.id}`, {
      method: 'PATCH',
      body: { status: 'settled', recordTransaction: recordTx, accountId: recordTx ? settleAccountId : undefined },
    });
    setSettling(null);
    bumpData();
    toast('Marked as settled');
  }

  async function deleteSplit(s: SplitEntry) {
    await api(`/api/splits/${s.id}`, { method: 'DELETE' });
    bumpData();
    toast('Split deleted');
  }

  async function addRecurring(e: React.FormEvent) {
    e.preventDefault();
    const amountCents = parseAmountToCents(recAmount);
    if (!recTitle.trim() || amountCents <= 0 || !personalCashbook) return;
    await api('/api/recurring', {
      method: 'POST',
      body: {
        cashbookId: personalCashbook.id,
        type: recType,
        title: recTitle.trim(),
        amountCents,
        accountId: recAccountId || activeAccounts[0]?.id,
        categoryId: recCategoryId || null,
        dayOfMonth: recDay,
      },
    });
    setRecModal(false);
    setRecTitle('');
    setRecAmount('');
    bumpData();
    toast('Recurring item saved');
  }

  async function logRecurring(r: RecurringRule) {
    await api(`/api/recurring/${r.id}/log`, { method: 'POST' });
    bumpData();
    toast(`Logged "${r.title}" for this cycle`);
  }

  async function deleteRecurring(r: RecurringRule) {
    await api(`/api/recurring/${r.id}`, { method: 'DELETE' });
    bumpData();
    toast('Recurring item deleted');
  }

  const owedToMe = splits.filter((s) => s.status === 'open' && s.direction === 'owed_to_me').reduce((a, b) => a + b.amountCents, 0);
  const iOwe = splits.filter((s) => s.status === 'open' && s.direction === 'i_owe').reduce((a, b) => a + b.amountCents, 0);

  return (
    <div className="space-y-5 animate-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">Splits &amp; Recurring</h1>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5">
            Track friend IOUs, hostel splits, and fixed monthly bills or pocket money in one click.
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => {
            if (tab === 'splits') setSplitModal(true);
            else {
              setRecAccountId(activeAccounts.find((a) => a.isDefault)?.id || activeAccounts[0]?.id || '');
              setRecCategoryId(categories.find((c) => c.type === recType)?.id || '');
              setRecModal(true);
            }
          }}
        >
          <Plus className="w-3.5 h-3.5" /> {tab === 'splits' ? 'Add Split / IOU' : 'Add Recurring Item'}
        </Button>
      </div>

      {/* Tabs */}
      <div className="inline-flex p-1 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)]">
        <button
          type="button"
          onClick={() => setTab('splits')}
          className={`flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
            tab === 'splits' ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs' : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
          }`}
        >
          <Handshake className="w-3.5 h-3.5" /> Splits &amp; IOUs
        </button>
        <button
          type="button"
          onClick={() => setTab('recurring')}
          className={`flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
            tab === 'recurring' ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs' : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
          }`}
        >
          <Repeat className="w-3.5 h-3.5" /> Monthly Recurring
        </button>
      </div>

      {tab === 'splits' ? (
        <div key="splits" className="space-y-4 tab-enter">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 stagger-children">
            <Card className="p-4 flex items-center justify-between bg-[var(--income-soft)]/50 border-[var(--income)]/20">
              <span className="text-xs font-medium text-[var(--income)]">Friends owe you</span>
              <span className="font-mono-nums text-lg font-semibold text-[var(--income)]"><AnimatedMoney valueCents={owedToMe} currency={currency} /></span>
            </Card>
            <Card className="p-4 flex items-center justify-between bg-[var(--expense-soft)]/50 border-[var(--expense)]/20">
              <span className="text-xs font-medium text-[var(--expense)]">You owe friends</span>
              <span className="font-mono-nums text-lg font-semibold text-[var(--expense)]"><AnimatedMoney valueCents={iOwe} currency={currency} /></span>
            </Card>
          </div>

          <Card className="overflow-hidden">
            {splits.length === 0 ? (
              <EmptyState
                icon={<Handshake className="w-5 h-5" />}
                title="All settled up!"
                description="Track shared food orders, movie tickets, cab splits, or borrowed cash with roommates."
                action={<Button size="sm" onClick={() => setSplitModal(true)}><Plus className="w-3.5 h-3.5" /> Add split</Button>}
              />
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {splits.map((s) => (
                  <div key={s.id} className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${s.status === 'settled' ? 'opacity-60' : ''}`}>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-[var(--ink)]">{s.personName}</span>
                        <Badge tone={s.direction === 'owed_to_me' ? 'income' : 'expense'}>
                          {s.direction === 'owed_to_me' ? 'Owes you' : 'You owe'}
                        </Badge>
                        {s.status === 'settled' && <Badge tone="neutral">Settled</Badge>}
                      </div>
                      <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                        {s.title} · {formatShortDate(s.txDate)}
                        {s.note ? ` · ${s.note}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`font-mono-nums text-sm font-semibold ${s.direction === 'owed_to_me' ? 'text-[var(--income)]' : 'text-[var(--expense)]'}`}>
                        {formatMoney(s.amountCents, currency)}
                      </span>
                      {s.status === 'open' && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setSettling(s);
                            setSettleAccountId(activeAccounts.find((a) => a.isDefault)?.id || activeAccounts[0]?.id || '');
                            setRecordTx(true);
                          }}
                        >
                          <Check className="w-3.5 h-3.5" /> Settle
                        </Button>
                      )}
                      <button
                        type="button"
                        onClick={() => void deleteSplit(s)}
                        className="p-1.5 text-[var(--ink-muted)] hover:text-[var(--expense)] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : (
        <Card key="recurring" className="overflow-hidden tab-enter">
          {rules.length === 0 ? (
            <EmptyState
              icon={<Repeat className="w-5 h-5" />}
              title="No recurring items yet"
              description="Save Hostel Rent, Mess Fees, Mobile Recharge, SIP, or Monthly Pocket Money to log them in one click every cycle."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  {['Hostel Rent', 'Mess Fee', 'Monthly Pocket Money', 'Mobile Recharge'].map((preset) => (
                    <Button
                      key={preset}
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setRecTitle(preset);
                        setRecType(preset.includes('Pocket') ? 'income' : 'expense');
                        setRecAccountId(activeAccounts[0]?.id || '');
                        setRecModal(true);
                      }}
                    >
                      + {preset}
                    </Button>
                  ))}
                </div>
              }
            />
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {rules.map((r) => (
                <div key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-[var(--ink)]">{r.title}</span>
                      <Badge tone={r.type === 'income' ? 'income' : 'expense'}>{r.type}</Badge>
                      {r.loggedThisCycle && <Badge tone="accent">Logged this cycle</Badge>}
                    </div>
                    <p className="text-xs text-[var(--ink-muted)] mt-0.5">
                      Day {r.dayOfMonth} of month · {r.categoryName} · {r.accountName}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`font-mono-nums text-sm font-semibold ${r.type === 'income' ? 'text-[var(--income)]' : 'text-[var(--expense)]'}`}>
                      {r.type === 'income' ? '+' : '-'}
                      {formatMoney(r.amountCents, currency)}
                    </span>
                    <Button size="sm" variant={r.loggedThisCycle ? 'ghost' : 'secondary'} onClick={() => void logRecurring(r)}>
                      {r.loggedThisCycle ? 'Log again' : 'Log now'}
                    </Button>
                    <button
                      type="button"
                      onClick={() => void deleteRecurring(r)}
                      className="p-1.5 text-[var(--ink-muted)] hover:text-[var(--expense)] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Add Split Modal */}
      <Modal open={splitModal} onClose={() => setSplitModal(false)} title="Add Split / IOU">
        <form onSubmit={addSplit} className="space-y-4">
          <div className="grid grid-cols-2 p-1 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)]">
            <button
              type="button"
              onClick={() => setDirection('owed_to_me')}
              className={`py-2 text-xs font-semibold rounded-lg cursor-pointer ${direction === 'owed_to_me' ? 'bg-[var(--surface)] text-[var(--income)] shadow-xs' : 'text-[var(--ink-muted)]'}`}
            >
              Friend owes me
            </button>
            <button
              type="button"
              onClick={() => setDirection('i_owe')}
              className={`py-2 text-xs font-semibold rounded-lg cursor-pointer ${direction === 'i_owe' ? 'bg-[var(--surface)] text-[var(--expense)] shadow-xs' : 'text-[var(--ink-muted)]'}`}
            >
              I owe friend
            </button>
          </div>
          <Input label="Friend's Name" placeholder="e.g. Rohan" value={personName} onChange={(e) => setPersonName(e.target.value)} required />
          <Input label="For what?" placeholder="e.g. Shared pizza / auto fare" value={splitTitle} onChange={(e) => setSplitTitle(e.target.value)} required />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Amount" type="number" step="0.01" min="0.01" value={splitAmount} onChange={(e) => setSplitAmount(e.target.value)} required />
            <Input label="Date" type="date" value={splitDate} onChange={(e) => setSplitDate(e.target.value)} />
          </div>
          <Input label="Note (optional)" value={splitNote} onChange={(e) => setSplitNote(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
            <Button type="button" variant="ghost" onClick={() => setSplitModal(false)}>Cancel</Button>
            <Button type="submit">Save IOU</Button>
          </div>
        </form>
      </Modal>

      {/* Settle Modal */}
      <Modal open={Boolean(settling)} onClose={() => setSettling(null)} title={`Settle with ${settling?.personName || ''}`}>
        <form onSubmit={confirmSettle} className="space-y-4">
          <p className="text-sm text-[var(--ink)]">
            {settling?.direction === 'owed_to_me' ? 'Received' : 'Paid'}{' '}
            <strong className="font-mono-nums">{formatMoney(settling?.amountCents || 0, currency)}</strong> for {settling?.title}.
          </p>
          <label className="flex items-start gap-2 text-xs text-[var(--ink-secondary)] cursor-pointer bg-[var(--surface-muted)] p-3 rounded-lg border border-[var(--border)]">
            <input type="checkbox" checked={recordTx} onChange={(e) => setRecordTx(e.target.checked)} className="mt-0.5 rounded accent-[var(--accent)]" />
            <span>Automatically record this settlement transaction in my balance.</span>
          </label>
          {recordTx && (
            <Select label="Account / Cash Wallet" value={settleAccountId} onChange={(e) => setSettleAccountId(e.target.value)}>
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name} ({formatMoney(a.balanceCents, currency)})</option>
              ))}
            </Select>
          )}
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
            <Button type="button" variant="ghost" onClick={() => setSettling(null)}>Cancel</Button>
            <Button type="submit">Confirm settled</Button>
          </div>
        </form>
      </Modal>

      {/* Add Recurring Modal */}
      <Modal open={recModal} onClose={() => setRecModal(false)} title="Add Monthly Recurring Entry">
        <form onSubmit={addRecurring} className="space-y-4">
          <Select label="Type" value={recType} onChange={(e) => setRecType(e.target.value as 'expense' | 'income')}>
            <option value="expense">Expense (Bill / Fee / Subscription)</option>
            <option value="income">Income (Allowance / Stipend / SIP)</option>
          </Select>
          <Input label="Title" placeholder="e.g. Hostel Rent / Monthly Allowance" value={recTitle} onChange={(e) => setRecTitle(e.target.value)} required />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Amount" type="number" step="0.01" min="0.01" value={recAmount} onChange={(e) => setRecAmount(e.target.value)} required />
            <Select label="Day of Month" value={recDay} onChange={(e) => setRecDay(Number(e.target.value))}>
              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>Day {d}</option>
              ))}
            </Select>
          </div>
          <Select label="Account / Cash Wallet" value={recAccountId} onChange={(e) => setRecAccountId(e.target.value)}>
            {activeAccounts.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </Select>
          <Select label="Category" value={recCategoryId} onChange={(e) => setRecCategoryId(e.target.value)}>
            {categories.filter((c) => c.type === recType).map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </Select>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
            <Button type="button" variant="ghost" onClick={() => setRecModal(false)}>Cancel</Button>
            <Button type="submit">Save recurring item</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
