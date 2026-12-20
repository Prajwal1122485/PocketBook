import { useState } from 'react';
import {
  Archive,
  ArrowRightLeft,
  Banknote,
  Building2,
  CreditCard,
  Edit2,
  Plus,
  QrCode,
  Smartphone,
  Star,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { accountTypeLabel, CATEGORY_COLOR_SWATCHES, centsToInput, COMMON_BANKS, formatMoney, parseAmountToCents } from '../lib/format';
import { useApp } from '../context/AuthContext';
import type { Account, AccountRole, AccountType, UpiTransferInstruction } from '../types';
import { Badge, Button, Card, Input, Modal, Select } from '../components/ui';
import { AnimatedMoney } from '../components/AnimatedNumber';
import { UpiTransferModal } from '../components/UpiTransferModal';

export function AccountsPage() {
  const { user, accounts, totalBalanceCents, bankTotalCents, cashTotalCents, bumpData, openTxModal, setRoute, setFilterAccountId, toast } =
    useApp();
  const currency = user?.currency || 'INR';

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('bank');
  const [bankName, setBankName] = useState(COMMON_BANKS[0]);
  const [last4, setLast4] = useState('');
  const [opening, setOpening] = useState('0');
  const [color, setColor] = useState('#1B5E48');
  const [role, setRole] = useState<AccountRole>('general');
  const [upiId, setUpiId] = useState('');
  const [upiPreview, setUpiPreview] = useState<UpiTransferInstruction | null>(null);
  const [isDefault, setIsDefault] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function openNew(defaultType: AccountType = 'bank') {
    setEditing(null);
    setName('');
    setType(defaultType);
    setBankName(defaultType === 'cash' ? 'Physical Cash' : COMMON_BANKS[0]);
    setLast4('');
    setOpening('0');
    setRole(defaultType === 'wallet' ? 'savings' : 'general');
    setUpiId('');
    setColor(defaultType === 'cash' ? '#9A6B16' : '#1B5E48');
    setIsDefault(false);
    setError('');
    setModalOpen(true);
  }

  function openEdit(acc: Account) {
    setEditing(acc);
    setName(acc.name);
    setType(acc.type);
    setBankName(acc.bankName || '');
    setLast4(acc.accountLast4 || '');
    setOpening(centsToInput(acc.openingBalanceCents) || '0');
    setRole(acc.role || 'general');
    setUpiId(acc.upiId || '');
    setColor(acc.color || '#1B5E48');
    setIsDefault(acc.isDefault);
    setError('');
    setModalOpen(true);
  }

  async function saveAccount(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('Enter an account name.');
      return;
    }
    setBusy(true);
    try {
      const payload = {
        name: name.trim(),
        type,
        bankName: bankName.trim(),
        accountLast4: last4.replace(/\D/g, '').slice(-4),
        openingBalanceCents: parseAmountToCents(opening),
        role,
        upiId: upiId.trim(),
        isDefault,
        color,
      };
      if (editing) {
        await api(`/api/accounts/${editing.id}`, { method: 'PATCH', body: payload });
        toast('Account updated');
      } else {
        await api('/api/accounts', { method: 'POST', body: payload });
        toast(`Added ${name.trim()}`);
      }
      bumpData();
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save account.');
    } finally {
      setBusy(false);
    }
  }

  async function setDefault(acc: Account) {
    await api(`/api/accounts/${acc.id}`, { method: 'PATCH', body: { isDefault: true } });
    bumpData();
    toast(`${acc.name} set as default`);
  }

  async function toggleArchive(acc: Account) {
    await api(`/api/accounts/${acc.id}`, { method: 'PATCH', body: { isArchived: !acc.isArchived } });
    bumpData();
    toast(acc.isArchived ? `${acc.name} restored` : `${acc.name} archived`);
  }

  async function removeAccount(acc: Account) {
    if (!window.confirm(`Delete "${acc.name}"?`)) return;
    try {
      await api(`/api/accounts/${acc.id}`, { method: 'DELETE' });
      bumpData();
      toast('Account deleted');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Cannot delete account', 'error');
    }
  }

  function renderIcon(t: AccountType) {
    if (t === 'cash') return <Banknote className="w-5 h-5" />;
    if (t === 'upi') return <Smartphone className="w-5 h-5" />;
    if (t === 'wallet') return <CreditCard className="w-5 h-5" />;
    return <Building2 className="w-5 h-5" />;
  }

  return (
    <div className="space-y-5 animate-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">Accounts &amp; Cash</h1>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5">
            Track individual balances across every bank account, UPI wallet, and cash in hand.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => openTxModal({ type: 'transfer' })}>
            <ArrowRightLeft className="w-3.5 h-3.5" /> Transfer / ATM
          </Button>
          <Button size="sm" onClick={() => openNew('bank')}>
            <Plus className="w-3.5 h-3.5" /> Add Bank / Wallet
          </Button>
        </div>
      </div>

      {/* Combined totals */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 stagger-children">
        <Card className="p-5">
          <p className="text-xs font-medium text-[var(--ink-muted)] uppercase tracking-wider">Combined Total</p>
          <p className="font-mono-nums text-2xl font-semibold text-[var(--ink)] mt-1.5"><AnimatedMoney valueCents={totalBalanceCents} currency={currency} /></p>
          <p className="text-xs text-[var(--ink-muted)] mt-1">{accounts.filter((a) => !a.isArchived).length} active sources</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs font-medium text-[var(--ink-muted)] uppercase tracking-wider">All Bank &amp; Digital</p>
          <p className="font-mono-nums text-2xl font-semibold text-[var(--ink)] mt-1.5"><AnimatedMoney valueCents={bankTotalCents} currency={currency} /></p>
          <p className="text-xs text-[var(--ink-muted)] mt-1">Bank accounts, UPI &amp; wallets</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs font-medium text-[var(--ink-muted)] uppercase tracking-wider">Cash in Hand</p>
          <p className="font-mono-nums text-2xl font-semibold text-[var(--ink)] mt-1.5"><AnimatedMoney valueCents={cashTotalCents} currency={currency} /></p>
          <p className="text-xs text-[var(--ink-muted)] mt-1">Physical cash balance</p>
        </Card>
      </div>

      {/* Account cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 stagger-children">
        {accounts.map((acc) => (
          <Card key={acc.id} className={`p-5 card-interactive ${acc.isArchived ? 'opacity-60' : ''}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-11 h-11 rounded-xl flex items-center justify-center text-white shrink-0"
                  style={{ backgroundColor: acc.color || '#1B5E48' }}
                >
                  {renderIcon(acc.type)}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-semibold text-[var(--ink)] truncate">{acc.name}</h3>
                    {acc.role === 'income' && <Badge tone="accent">Income Hub</Badge>}
                    {acc.role === 'expense' && <Badge tone="expense">Expense Acct</Badge>}
                    {acc.role === 'savings' && <Badge tone="income">Savings Vault</Badge>}
                    {acc.isDefault && <Badge tone="neutral">Default</Badge>}
                    {acc.isArchived && <Badge tone="neutral">Archived</Badge>}
                  </div>
                  <p className="text-xs text-[var(--ink-muted)] truncate mt-0.5">
                    {accountTypeLabel(acc.type)}
                    {acc.bankName && acc.type !== 'cash' ? ` · ${acc.bankName}` : ''}
                    {acc.accountLast4 ? ` ••${acc.accountLast4}` : ''}
                    {acc.upiId ? ` · ${acc.upiId}` : ''}
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[0.65rem] uppercase tracking-wider text-[var(--ink-muted)]">Balance</p>
                <p className="font-mono-nums text-lg font-semibold text-[var(--ink)]">
                  {formatMoney(acc.balanceCents, currency)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-[var(--border)] text-xs">
              <div>
                <p className="text-[var(--ink-muted)] text-[0.68rem]">Opening</p>
                <p className="font-mono-nums font-medium text-[var(--ink)]">{formatMoney(acc.openingBalanceCents, currency, { compact: true })}</p>
              </div>
              <div>
                <p className="text-[var(--ink-muted)] text-[0.68rem]">Inflow</p>
                <p className="font-mono-nums font-medium text-[var(--income)]">+{formatMoney(acc.inflowCents, currency, { compact: true })}</p>
              </div>
              <div>
                <p className="text-[var(--ink-muted)] text-[0.68rem]">Outflow</p>
                <p className="font-mono-nums font-medium text-[var(--expense)]">-{formatMoney(acc.outflowCents, currency, { compact: true })}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 mt-4 pt-3 border-t border-[var(--border)]">
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setFilterAccountId(acc.id);
                    setRoute('transactions');
                  }}
                >
                  Statement
                </Button>
                <Button size="sm" variant="ghost" onClick={() => openTxModal({ type: 'expense', accountId: acc.id })}>
                  + Expense
                </Button>
                <Button size="sm" variant="ghost" onClick={() => openTxModal({ type: 'income', accountId: acc.id })}>
                  + Income
                </Button>
                {acc.type !== 'cash' && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setUpiPreview({
                        label: `Transfer to ${acc.name}`,
                        toAccountName: acc.name,
                        upiId: acc.upiId || '',
                        amountCents: 50000,
                        note: `Pocketbook → ${acc.name}`,
                      })
                    }
                  >
                    <QrCode className="w-3.5 h-3.5" /> UPI
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-1">
                {!acc.isDefault && !acc.isArchived && (
                  <button
                    type="button"
                    onClick={() => void setDefault(acc)}
                    title="Set as default"
                    className="p-1.5 rounded-md text-[var(--ink-muted)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] cursor-pointer"
                  >
                    <Star className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openEdit(acc)}
                  title="Edit"
                  className="p-1.5 rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void toggleArchive(acc)}
                  title={acc.isArchived ? 'Restore' : 'Archive'}
                  className="p-1.5 rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <Archive className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void removeAccount(acc)}
                  title="Delete"
                  className="p-1.5 rounded-md text-[var(--ink-muted)] hover:bg-[var(--expense-soft)] hover:text-[var(--expense)] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </Card>
        ))}
      </div>

      {/* Add / Edit modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Account' : 'Add Bank Account or Wallet'}
        subtitle="Track multiple banks, UPI wallets, or separate cash pouches independently."
      >
        <form onSubmit={saveAccount} className="space-y-4">
          {error && <div className="px-3 py-2 rounded-lg bg-[var(--expense-soft)] text-[var(--expense)] text-xs font-medium">{error}</div>}
          <Select label="Source Type" value={type} onChange={(e) => setType(e.target.value as AccountType)}>
            <option value="bank">Bank Account</option>
            <option value="upi">UPI / Payments Account</option>
            <option value="wallet">Digital Wallet (e.g. PhonePe Wallet)</option>
            <option value="cash">Cash Pouch</option>
          </Select>
          <Input
            label="Account Nickname"
            placeholder={type === 'cash' ? 'e.g. Hostel Desk Cash' : 'e.g. HDFC Student Savings'}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          {type !== 'cash' && (
            <div className="grid grid-cols-3 gap-2.5">
              <div className="col-span-2">
                <Input label="Bank / Provider" list="bank-suggestions" value={bankName} onChange={(e) => setBankName(e.target.value)} />
                <datalist id="bank-suggestions">
                  {COMMON_BANKS.map((b) => (
                    <option key={b} value={b} />
                  ))}
                </datalist>
              </div>
              <Input
                label="Last 4 digits"
                placeholder="1234"
                maxLength={4}
                value={last4}
                onChange={(e) => setLast4(e.target.value.replace(/\D/g, ''))}
              />
            </div>
          )}
          <Input
            label="Opening Balance"
            type="number"
            step="0.01"
            min="0"
            value={opening}
            onChange={(e) => setOpening(e.target.value)}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Select label="Account Role (Money Flow)" value={role} onChange={(e) => setRole(e.target.value as AccountRole)}>
              <option value="general">General Account</option>
              <option value="income">Primary — Income Hub</option>
              <option value="expense">Secondary — Expense Account</option>
              <option value="savings">PhonePe / Savings Vault</option>
            </Select>
            {type !== 'cash' && (
              <Input
                label="UPI ID (optional · for 1-tap PhonePe)"
                placeholder="e.g. yourname@ybl"
                hint="Only used to pre-fill PhonePe / QR transfers. Leave blank if not needed."
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
              />
            )}
          </div>
          <div>
            <span className="block text-xs font-medium text-[var(--ink-secondary)] mb-1.5">Color Tag</span>
            <div className="flex gap-2">
              {CATEGORY_COLOR_SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`w-6 h-6 rounded-full cursor-pointer ${color === c ? 'ring-2 ring-offset-2 ring-[var(--ink)]' : ''}`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-[var(--ink-secondary)] cursor-pointer">
            <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} className="rounded accent-[var(--accent)]" />
            Set as default account for new entries
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
            <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Saving...' : editing ? 'Save changes' : 'Add account'}
            </Button>
          </div>
        </form>
      </Modal>

      <UpiTransferModal
        open={Boolean(upiPreview)}
        onClose={() => setUpiPreview(null)}
        instruction={upiPreview}
        currency={currency}
      />
    </div>
  );
}
