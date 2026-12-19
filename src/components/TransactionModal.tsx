import { useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, Banknote, Building2, Plus, Sparkles } from 'lucide-react';
import { api } from '../lib/api';
import {
  CATEGORY_COLOR_SWATCHES,
  centsToInput,
  currentTimeHHMM,
  formatMoney,
  getCurrencyMeta,
  parseAmountToCents,
  STUDENT_QUICK_PRESETS,
  todayIso,
} from '../lib/format';
import { useApp } from '../context/AuthContext';
import type { Category, TxType } from '../types';
import { DatePicker } from './DatePicker';
import { Button, Input, Modal, Select } from './ui';

export function TransactionModal() {
  const {
    user,
    accounts,
    cashbooks,
    categories,
    txModalOpen,
    txModalDefaults,
    closeTxModal,
    bumpData,
    refreshReferenceData,
    toast,
    triggerSplash,
  } = useApp();

  const editing = txModalDefaults.editingTx || null;
  const activeAccounts = useMemo(() => accounts.filter((a) => !a.isArchived), [accounts]);
  const defaultAccount = useMemo(
    () => activeAccounts.find((a) => a.isDefault) || activeAccounts[0],
    [activeAccounts],
  );
  const personalCashbook = useMemo(
    () => cashbooks.find((c) => c.type === 'personal') || cashbooks[0],
    [cashbooks],
  );

  const [type, setType] = useState<TxType>('expense');
  const [amount, setAmount] = useState('');
  const [title, setTitle] = useState('');
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [cashbookId, setCashbookId] = useState('');
  const [txDate, setTxDate] = useState(todayIso());
  const [txTime, setTxTime] = useState(currentTimeHHMM());
  const [note, setNote] = useState('');
  const [memberName, setMemberName] = useState('');
  const [affectsBalance, setAffectsBalance] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Inline custom category creation
  const [showNewCat, setShowNewCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState(CATEGORY_COLOR_SWATCHES[0]);

  useEffect(() => {
    if (!txModalOpen) return;
    setError('');
    setShowNewCat(false);
    setNewCatName('');
    if (editing) {
      setType(editing.type);
      setAmount(centsToInput(editing.amountCents));
      setTitle(editing.title);
      setAccountId(editing.accountId);
      setToAccountId(editing.toAccountId || '');
      setCategoryId(editing.categoryId || '');
      setCashbookId(editing.cashbookId);
      setTxDate(editing.txDate);
      setTxTime(editing.txTime || '12:00');
      setNote(editing.note || '');
      setMemberName(editing.memberName || '');
      setAffectsBalance(editing.affectsBalance);
    } else {
      const nextType = txModalDefaults.type || 'expense';
      setType(nextType);
      setAmount('');
      setTitle('');
      const chosenAcc = txModalDefaults.accountId || defaultAccount?.id || '';
      setAccountId(chosenAcc);
      const otherAcc = activeAccounts.find((a) => a.id !== chosenAcc);
      setToAccountId(otherAcc?.id || '');
      const chosenCb = txModalDefaults.cashbookId || personalCashbook?.id || '';
      setCashbookId(chosenCb);
      const cbObj = cashbooks.find((c) => c.id === chosenCb);
      setAffectsBalance(cbObj ? cbObj.includeInPersonal || cbObj.type === 'personal' : true);
      setTxDate(txModalDefaults.txDate || todayIso());
      setTxTime(currentTimeHHMM());
      setNote('');
      setMemberName('');
      const firstCat = categories.find((c) => c.type === (nextType === 'income' ? 'income' : 'expense'));
      setCategoryId(firstCat?.id || '');
    }
  }, [txModalOpen, editing, txModalDefaults, defaultAccount, activeAccounts, personalCashbook, cashbooks, categories]);

  const filteredCategories = useMemo(
    () => categories.filter((c) => c.type === (type === 'income' ? 'income' : 'expense')),
    [categories, type],
  );

  // Keep valid category selected when toggling expense <-> income
  useEffect(() => {
    if (type === 'transfer') return;
    if (!filteredCategories.some((c) => c.id === categoryId)) {
      setCategoryId(filteredCategories[0]?.id || '');
    }
  }, [type, filteredCategories, categoryId]);

  const selectedCashbook = cashbooks.find((c) => c.id === cashbookId);
  const selectedAccount = accounts.find((a) => a.id === accountId);
  const currencyMeta = getCurrencyMeta(user?.currency || 'INR');

  async function handleCreateCategory() {
    if (!newCatName.trim()) return;
    try {
      const created = await api<Category>('/api/categories', {
        method: 'POST',
        body: {
          type: type === 'income' ? 'income' : 'expense',
          name: newCatName.trim(),
          color: newCatColor,
        },
      });
      await refreshReferenceData();
      setCategoryId(created.id);
      setNewCatName('');
      setShowNewCat(false);
      toast(`Category "${created.name}" added`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add category');
    }
  }

  function applyPreset(preset: (typeof STUDENT_QUICK_PRESETS)[number]) {
    setType('expense');
    setTitle(preset.title);
    setAmount(String(preset.amount));
    const matched = categories.find((c) => c.type === 'expense' && c.name.toLowerCase() === preset.category.toLowerCase());
    if (matched) setCategoryId(matched.id);
  }

  async function saveEntry(addAnother = false) {
    setError('');
    const amountCents = parseAmountToCents(amount);
    if (amountCents <= 0) {
      setError('Enter a valid amount greater than 0.');
      return;
    }
    if (!title.trim()) {
      setError(type === 'transfer' ? 'Add a label (e.g. ATM Withdrawal).' : 'Enter a short description (e.g. Morning Tea).');
      return;
    }
    if (!accountId) {
      setError('Select a bank account or cash wallet.');
      return;
    }
    if (type === 'transfer' && (!toAccountId || toAccountId === accountId)) {
      setError('Pick a different destination account for the transfer.');
      return;
    }
    if (!cashbookId) {
      setError('Select a cashbook.');
      return;
    }

    setBusy(true);
    try {
      const chosenCat = filteredCategories.find((c) => c.id === categoryId);
      const body = {
        cashbookId,
        type,
        amountCents,
        accountId,
        toAccountId: type === 'transfer' ? toAccountId : null,
        categoryId: type === 'transfer' ? null : chosenCat?.id || null,
        categoryName: type === 'transfer' ? 'Transfer' : chosenCat?.name || 'Others',
        title: title.trim(),
        note: note.trim(),
        txDate,
        txTime,
        memberName: memberName.trim(),
        affectsBalance,
      };
      if (editing) {
        await api(`/api/transactions/${editing.id}`, { method: 'PATCH', body });
        toast('Entry updated');
      } else {
        await api('/api/transactions', { method: 'POST', body });
        if (type === 'income') triggerSplash();
        toast(
          type === 'income'
            ? `Added ${formatMoney(amountCents, user?.currency)} income`
            : type === 'transfer'
              ? `Transferred ${formatMoney(amountCents, user?.currency)}`
              : `Logged ${formatMoney(amountCents, user?.currency)} expense`,
        );
      }
      bumpData();
      if (addAnother && !editing) {
        setAmount('');
        setTitle('');
        setNote('');
      } else {
        closeTxModal();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save entry.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={txModalOpen}
      onClose={closeTxModal}
      title={editing ? 'Edit Entry' : 'Add Entry'}
      subtitle="Log even tiny expenses (₹5 tea, ₹10 print) and pick the exact source account or cash."
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        {/* Segmented type switcher */}
        <div className="grid grid-cols-3 p-1 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)]">
          {(['expense', 'income', 'transfer'] as TxType[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setType(t)}
              className={`py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer capitalize flex items-center justify-center gap-1.5 ${
                type === t
                  ? t === 'expense'
                    ? 'bg-[var(--surface)] text-[var(--expense)] shadow-xs'
                    : t === 'income'
                      ? 'bg-[var(--surface)] text-[var(--income)] shadow-xs'
                      : 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {t === 'transfer' && <ArrowRightLeft className="w-3.5 h-3.5" />}
              {t}
            </button>
          ))}
        </div>

        {/* College student quick presets for tiny expenses */}
        {!editing && type === 'expense' && (
          <div>
            <p className="text-[0.68rem] text-[var(--ink-muted)] mb-1.5 flex items-center gap-1">
              <Sparkles className="w-3 h-3" /> Quick student presets
            </p>
            <div className="flex flex-wrap gap-1.5">
              {STUDENT_QUICK_PRESETS.map((p) => (
                <button
                  key={p.title}
                  type="button"
                  onClick={() => applyPreset(p)}
                  className="text-[0.72rem] px-2.5 py-1 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] hover:border-[var(--accent)] hover:text-[var(--accent)] text-[var(--ink-secondary)] cursor-pointer transition-colors"
                >
                  {p.title} · <span className="font-mono-nums">{currencyMeta.symbol}{p.amount}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {error && (
          <div className="px-3 py-2 rounded-lg bg-[var(--expense-soft)] text-[var(--expense)] text-xs font-medium">
            {error}
          </div>
        )}

        {/* Amount & Title */}
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">
              Amount ({currencyMeta.code})
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-base font-semibold text-[var(--ink-muted)]">
                {currencyMeta.symbol}
              </span>
              <input
                type="number"
                step="0.01"
                min="0.01"
                autoFocus
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] pl-8 pr-3 py-2 text-lg font-semibold font-mono-nums text-[var(--ink)] focus:outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]"
              />
            </div>
          </div>
          <div className="sm:col-span-3">
            <Input
              label={type === 'transfer' ? 'Transfer label' : 'Description'}
              placeholder={
                type === 'income'
                  ? 'e.g. Monthly pocket money from Dad'
                  : type === 'transfer'
                    ? 'e.g. ATM cash withdrawal'
                    : 'e.g. Canteen tea & samosa'
              }
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
        </div>

        {/* Source & Destination Account */}
        <div className={`grid grid-cols-1 ${type === 'transfer' ? 'sm:grid-cols-2' : ''} gap-3`}>
          <div>
            <Select
              label={
                type === 'income'
                  ? 'Deposit to (Bank / Cash)'
                  : type === 'transfer'
                    ? 'From Account / Cash'
                    : 'Deducted from (Bank / Cash)'
              }
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
            >
              {activeAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.type === 'cash' ? '💵' : '🏦'} {acc.name} ({formatMoney(acc.balanceCents, user?.currency)})
                </option>
              ))}
            </Select>
            {selectedAccount && (
              <p className="text-[0.7rem] text-[var(--ink-muted)] mt-1 flex items-center gap-1.5">
                {selectedAccount.type === 'cash' ? <Banknote className="w-3 h-3" /> : <Building2 className="w-3 h-3" />}
                Current balance:{' '}
                <span className="font-mono-nums font-medium text-[var(--ink-secondary)]">
                  {formatMoney(selectedAccount.balanceCents, user?.currency)}
                </span>
              </p>
            )}
          </div>

          {type === 'transfer' && (
            <Select label="To Account / Cash" value={toAccountId} onChange={(e) => setToAccountId(e.target.value)}>
              {activeAccounts
                .filter((a) => a.id !== accountId)
                .map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.type === 'cash' ? '💵' : '🏦'} {acc.name} ({formatMoney(acc.balanceCents, user?.currency)})
                  </option>
                ))}
            </Select>
          )}
        </div>

        {/* Category Picker with Inline Custom Category */}
        {type !== 'transfer' && (
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-medium text-[var(--ink-secondary)]">
                {type === 'income' ? 'Income Source Category' : 'Expense Category'}
              </span>
              <button
                type="button"
                onClick={() => setShowNewCat((v) => !v)}
                className="text-[0.7rem] font-medium text-[var(--accent)] hover:underline flex items-center gap-0.5 cursor-pointer"
              >
                <Plus className="w-3 h-3" /> New category
              </button>
            </div>

            {showNewCat && (
              <div className="mb-2.5 p-2.5 rounded-lg bg-[var(--surface-muted)] border border-[var(--border)] flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  placeholder="Custom category name"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  className="flex-1 min-w-[140px] rounded-md border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                />
                <div className="flex items-center gap-1">
                  {CATEGORY_COLOR_SWATCHES.slice(0, 6).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setNewCatColor(c)}
                      className={`w-4 h-4 rounded-full cursor-pointer ${newCatColor === c ? 'ring-2 ring-offset-1 ring-[var(--ink)]' : ''}`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                <Button type="button" size="sm" onClick={handleCreateCategory}>
                  Add
                </Button>
              </div>
            )}

            <div className="flex flex-wrap gap-1.5">
              {filteredCategories.map((cat) => {
                const active = cat.id === categoryId;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryId(cat.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-all ${
                      active
                        ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]'
                        : 'bg-[var(--surface)] border-[var(--border)] text-[var(--ink-secondary)] hover:bg-[var(--surface-muted)]'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: cat.color }} />
                    {cat.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Calendar DatePicker + Time */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
          <div className="sm:col-span-2">
            <DatePicker value={txDate} onChange={setTxDate} label="Date (Calendar)" />
          </div>
          <Input label="Time" type="time" value={txTime} onChange={(e) => setTxTime(e.target.value)} />
        </div>

        {/* Cashbook & Team Member */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select
            label="Cashbook"
            value={cashbookId}
            onChange={(e) => {
              const id = e.target.value;
              setCashbookId(id);
              const cb = cashbooks.find((c) => c.id === id);
              if (cb) setAffectsBalance(cb.includeInPersonal || cb.type === 'personal');
            }}
          >
            {cashbooks.map((cb) => (
              <option key={cb.id} value={cb.id}>
                {cb.name} ({cb.type})
              </option>
            ))}
          </Select>

          {selectedCashbook?.type === 'team' ? (
            <Input
              label="Team member name"
              placeholder={selectedCashbook.members[0] || 'Who paid / contributed?'}
              list="team-member-list"
              value={memberName}
              onChange={(e) => setMemberName(e.target.value)}
            />
          ) : (
            <Input label="Note (optional)" placeholder="Receipt ref, place, split info..." value={note} onChange={(e) => setNote(e.target.value)} />
          )}
        </div>

        {selectedCashbook?.type === 'team' && (
          <>
            <datalist id="team-member-list">
              {selectedCashbook.members.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
            <Input label="Note (optional)" placeholder="Receipt details..." value={note} onChange={(e) => setNote(e.target.value)} />
          </>
        )}

        {selectedCashbook && selectedCashbook.type !== 'personal' && (
          <label className="flex items-start gap-2 text-xs text-[var(--ink-secondary)] bg-[var(--surface-muted)] p-2.5 rounded-lg border border-[var(--border)] cursor-pointer">
            <input
              type="checkbox"
              checked={affectsBalance}
              onChange={(e) => setAffectsBalance(e.target.checked)}
              className="mt-0.5 rounded accent-[var(--accent)]"
            />
            <span>
              Update selected personal account balance ({selectedAccount?.name || 'source'}). Uncheck if tracking
              external club/project funds separately.
            </span>
          </label>
        )}

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-[var(--border)]">
          <Button type="button" variant="ghost" onClick={closeTxModal}>
            Cancel
          </Button>
          {!editing && (
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void saveEntry(true)}>
              Save &amp; add another
            </Button>
          )}
          <Button type="button" disabled={busy} onClick={() => void saveEntry(false)}>
            {busy ? 'Saving...' : editing ? 'Save changes' : 'Save entry'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
