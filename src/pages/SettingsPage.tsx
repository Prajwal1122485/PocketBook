import { useEffect, useState } from 'react';
import {
  Download,
  LogOut,
  Palette,
  Plus,
  ShieldCheck,
  Sliders,
  Tag,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { CATEGORY_COLOR_SWATCHES, CURRENCIES, parseUserAgentLabel } from '../lib/format';
import { useApp } from '../context/AuthContext';
import type { AccentMode, FontSizeMode, SessionInfo, ThemeMode } from '../types';
import { Badge, Button, Card, Input, Select } from '../components/ui';

type SettingsTab = 'general' | 'appearance' | 'categories' | 'security';

export function SettingsPage() {
  const { user, persistence, categories, updateProfile, refreshReferenceData, logout, toast } = useApp();
  const [tab, setTab] = useState<SettingsTab>('general');

  // General
  const [name, setName] = useState(user?.name || '');
  const [collegeName, setCollegeName] = useState(user?.collegeName || '');
  const [currency, setCurrency] = useState(user?.currency || 'INR');
  const [monthlyStartDay, setMonthlyStartDay] = useState(user?.monthlyStartDay || 1);
  const [cycleMode, setCycleMode] = useState<'fixed_day' | 'income_triggered'>(user?.cycleMode || 'fixed_day');
  const [savingGeneral, setSavingGeneral] = useState(false);

  // Categories
  const [newCatType, setNewCatType] = useState<'expense' | 'income'>('expense');
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState(CATEGORY_COLOR_SWATCHES[0]);

  // Security
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [events, setEvents] = useState<Array<{ id: string; event_type: string; ip: string; details: string; created_at: string }>>([]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [deletePassword, setDeletePassword] = useState('');

  useEffect(() => {
    if (tab === 'security') {
      Promise.all([
        api<{ sessions: SessionInfo[] }>('/api/auth/sessions'),
        api<{ events: typeof events }>('/api/auth/security-events'),
      ])
        .then(([s, e]) => {
          setSessions(s.sessions);
          setEvents(e.events);
        })
        .catch(() => undefined);
    }
  }, [tab]);

  async function saveGeneral(e: React.FormEvent) {
    e.preventDefault();
    setSavingGeneral(true);
    try {
      await updateProfile({ name: name.trim(), collegeName: collegeName.trim(), currency, monthlyStartDay, cycleMode });
      toast('Preferences saved as default');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save preferences', 'error');
    } finally {
      setSavingGeneral(false);
    }
  }

  async function addCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCatName.trim()) return;
    try {
      await api('/api/categories', { method: 'POST', body: { type: newCatType, name: newCatName.trim(), color: newCatColor } });
      setNewCatName('');
      await refreshReferenceData();
      toast('Custom category added');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not add category', 'error');
    }
  }

  async function deleteCategory(id: string) {
    try {
      await api(`/api/categories/${id}`, { method: 'DELETE' });
      await refreshReferenceData();
      toast('Category deleted');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Cannot delete category', 'error');
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api('/api/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } });
      setCurrentPassword('');
      setNewPassword('');
      toast('Password updated & other sessions signed out');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Password change failed', 'error');
    }
  }

  async function revokeSession(id: string, isCurrent: boolean) {
    await api(`/api/auth/sessions/${id}`, { method: 'DELETE' });
    if (isCurrent) {
      await logout();
      return;
    }
    setSessions((prev) => prev.filter((s) => s.id !== id));
    toast('Session revoked');
  }

  async function logoutAll() {
    await api('/api/auth/logout-all', { method: 'POST' });
    await logout();
  }

  async function deleteAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!window.confirm('Permanently delete your account and all financial records? This cannot be undone.')) return;
    try {
      await api('/api/auth/account', { method: 'DELETE', body: { password: deletePassword } });
      await logout();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Verification failed', 'error');
    }
  }

  const tabs: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    { id: 'general', label: 'General & Defaults', icon: <Sliders className="w-3.5 h-3.5" /> },
    { id: 'appearance', label: 'Themes & Font Size', icon: <Palette className="w-3.5 h-3.5" /> },
    { id: 'categories', label: 'Categories', icon: <Tag className="w-3.5 h-3.5" /> },
    { id: 'security', label: 'Security & Privacy', icon: <ShieldCheck className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="space-y-5 animate-in max-w-4xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">Settings &amp; Security</h1>
        <p className="text-xs text-[var(--ink-muted)] mt-0.5">
          Customize currency, monthly start date, theme, font size, custom categories, and security controls.
        </p>
      </div>

      {/* Tab rail */}
      <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] w-fit">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
              tab === t.id ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs' : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {tab === 'general' && (
        <Card key="general" className="p-6 tab-enter">
          <form onSubmit={saveGeneral} className="space-y-4">
            <h2 className="text-sm font-semibold text-[var(--ink)]">Profile, Default Currency &amp; Monthly Cycle</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input label="Full Name" value={name} onChange={(e) => setName(e.target.value)} required />
              <Input label="College / University" placeholder="Optional" value={collegeName} onChange={(e) => setCollegeName(e.target.value)} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Select label="Default Currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.symbol} {c.code} — {c.name}
                  </option>
                ))}
              </Select>
              <Select label="Monthly Start Date" value={monthlyStartDay} onChange={(e) => setMonthlyStartDay(Number(e.target.value))}>
                {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>
                    Day {d} of every month
                  </option>
                ))}
              </Select>
            </div>
            <Select
              label="Cycle Mode"
              value={cycleMode}
              onChange={(e) => setCycleMode(e.target.value as 'fixed_day' | 'income_triggered')}
            >
              <option value="fixed_day">Fixed Day of Month (resets on the day above)</option>
              <option value="income_triggered">Income-Triggered (new month starts whenever income arrives)</option>
            </Select>
            <p className="text-xs text-[var(--ink-muted)]">
              Tip: If your family sends pocket money on the 5th of each month, set your monthly start date to Day 5 so your budgets and dashboard reset right on allowance day.
            </p>
            <div className="pt-2">
              <Button type="submit" disabled={savingGeneral}>
                {savingGeneral ? 'Saving...' : 'Save as default'}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {tab === 'appearance' && (
        <Card key="appearance" className="p-6 space-y-6 tab-enter">
          <div>
            <h2 className="text-sm font-semibold text-[var(--ink)] mb-1">Theme</h2>
            <p className="text-xs text-[var(--ink-muted)] mb-3">Choose the surface feel that suits your eyes for day or late-night study sessions.</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {([
                { id: 'light' as ThemeMode, label: 'Clean Light', swatch: '#f6f5f1', card: '#ffffff', ink: '#18181b' },
                { id: 'paper' as ThemeMode, label: 'Warm Paper', swatch: '#f2ece0', card: '#fbf8f1', ink: '#241f18' },
                { id: 'dark' as ThemeMode, label: 'Midnight Slate', swatch: '#101214', card: '#171a1e', ink: '#f2f1ec' },
              ]).map((th) => {
                const active = user?.theme === th.id;
                return (
                  <button
                    key={th.id}
                    type="button"
                    onClick={() => void updateProfile({ theme: th.id }).then(() => toast(`${th.label} theme applied`))}
                    className={`card-interactive p-3 rounded-xl border text-left cursor-pointer ${
                      active ? 'border-[var(--accent)] ring-2 ring-[var(--accent-soft)]' : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="h-14 rounded-lg p-2 flex flex-col justify-between border border-black/10" style={{ backgroundColor: th.swatch }}>
                      <div className="w-12 h-2 rounded" style={{ backgroundColor: th.ink, opacity: 0.8 }} />
                      <div className="flex gap-1.5">
                        <div className="flex-1 h-4 rounded" style={{ backgroundColor: th.card }} />
                        <div className="w-8 h-4 rounded" style={{ backgroundColor: th.card }} />
                      </div>
                    </div>
                    <p className="text-xs font-semibold text-[var(--ink)] mt-2">{th.label}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-[var(--border)] pt-5">
            <h2 className="text-sm font-semibold text-[var(--ink)] mb-3">Accent Color</h2>
            <div className="flex flex-wrap gap-2.5">
              {([
                { id: 'forest' as AccentMode, label: 'Forest Green', color: '#1b5e48' },
                { id: 'slate' as AccentMode, label: 'Bank Slate', color: '#2c4c6b' },
                { id: 'terracotta' as AccentMode, label: 'Terracotta', color: '#a64b32' },
                { id: 'ink' as AccentMode, label: 'Minimal Ink', color: '#22252a' },
              ]).map((ac) => (
                <button
                  key={ac.id}
                  type="button"
                  onClick={() => void updateProfile({ accent: ac.id })}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-medium cursor-pointer ${
                    user?.accent === ac.id ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--ink)]' : 'border-[var(--border)] text-[var(--ink-secondary)]'
                  }`}
                >
                  <span className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: ac.color }} />
                  {ac.label}
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-[var(--border)] pt-5">
            <h2 className="text-sm font-semibold text-[var(--ink)] mb-1">Font Size</h2>
            <p className="text-xs text-[var(--ink-muted)] mb-3">Adjust reading comfort across all ledgers, tables, and numbers.</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {([
                { id: 'sm' as FontSizeMode, label: 'Compact', sample: '14px' },
                { id: 'md' as FontSizeMode, label: 'Default', sample: '15px' },
                { id: 'lg' as FontSizeMode, label: 'Large', sample: '16.5px' },
                { id: 'xl' as FontSizeMode, label: 'Extra Large', sample: '18px' },
              ]).map((fs) => (
                <button
                  key={fs.id}
                  type="button"
                  onClick={() => void updateProfile({ fontSize: fs.id })}
                  className={`card-interactive p-3 rounded-xl border text-center cursor-pointer ${
                    user?.fontSize === fs.id ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]' : 'border-[var(--border)] text-[var(--ink-secondary)] hover:bg-[var(--surface-muted)]'
                  }`}
                >
                  <p className="text-sm font-semibold">{fs.label}</p>
                  <p className="text-[0.68rem] opacity-75 font-mono-nums">{fs.sample}</p>
                </button>
              ))}
            </div>
          </div>
        </Card>
      )}

      {tab === 'categories' && (
        <div key="categories" className="space-y-4 tab-enter">
          <Card className="p-5">
            <h2 className="text-sm font-semibold text-[var(--ink)] mb-3">Add Custom Category</h2>
            <form onSubmit={addCategory} className="flex flex-wrap items-end gap-3">
              <div className="w-36">
                <Select label="Type" value={newCatType} onChange={(e) => setNewCatType(e.target.value as 'expense' | 'income')}>
                  <option value="expense">Expense</option>
                  <option value="income">Income</option>
                </Select>
              </div>
              <div className="flex-1 min-w-[180px]">
                <Input label="Category Name" placeholder="e.g. Books, Freelance, Gym" value={newCatName} onChange={(e) => setNewCatName(e.target.value)} required />
              </div>
              <div className="flex items-center gap-1 pb-2">
                {CATEGORY_COLOR_SWATCHES.slice(0, 6).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setNewCatColor(c)}
                    className={`w-5 h-5 rounded-full cursor-pointer ${newCatColor === c ? 'ring-2 ring-offset-1 ring-[var(--ink)]' : ''}`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <Button type="submit">
                <Plus className="w-3.5 h-3.5" /> Add
              </Button>
            </form>
          </Card>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(['income', 'expense'] as const).map((t) => (
              <Card key={t} className="p-5">
                <h3 className="text-sm font-semibold text-[var(--ink)] capitalize mb-3">{t} Categories</h3>
                <div className="space-y-1.5">
                  {categories.filter((c) => c.type === t).map((c) => (
                    <div key={c.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-[var(--surface-muted)]/60 border border-[var(--border)]">
                      <span className="flex items-center gap-2 text-xs font-medium text-[var(--ink)]">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: c.color }} />
                        {c.name}
                      </span>
                      {c.isSystem ? (
                        <Badge tone="neutral">Default</Badge>
                      ) : (
                        <button type="button" onClick={() => void deleteCategory(c.id)} className="text-[var(--ink-muted)] hover:text-[var(--expense)] cursor-pointer">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {tab === 'security' && (
        <div key="security" className="space-y-4 tab-enter">
          <Card className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[var(--ink)] flex items-center gap-2">
                Database Storage Status
                <Badge tone={persistence?.isPersistentCloud ? 'income' : persistence?.ephemeralWarning ? 'expense' : 'accent'}>
                  {persistence?.isPersistentCloud ? 'Persistent Cloud' : persistence?.ephemeralWarning ? 'Ephemeral Warning' : 'Local SQLite'}
                </Badge>
              </h2>
              <p className="text-xs text-[var(--ink-muted)] mt-1">
                Engine: <strong>{persistence?.label || 'Local SQLite'}</strong>
                {persistence?.ephemeralWarning
                  ? ' — Set DATABASE_URL (free Neon / Supabase Postgres) on Render so your data is never wiped when idle.'
                  : persistence?.isPersistentCloud
                    ? ' — Your accounts, passwords, and sessions survive restarts and sleep permanently.'
                    : ' — Saved safely on this computer.'}
              </p>
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="text-sm font-semibold text-[var(--ink)] mb-3">Change Password</h2>
            <form onSubmit={changePassword} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <Input label="Current Password" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required />
              <Input label="New Password (8+ chars)" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required />
              <Button type="submit">Update password</Button>
            </form>
          </Card>

          <Card className="p-5">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm font-semibold text-[var(--ink)]">Active Sessions</h2>
                <p className="text-xs text-[var(--ink-muted)]">Devices currently signed in to your Pocketbook account.</p>
              </div>
              <Button size="sm" variant="outline" onClick={() => void logoutAll()}>
                <LogOut className="w-3.5 h-3.5" /> Sign out everywhere
              </Button>
            </div>
            <div className="space-y-2">
              {sessions.map((s) => (
                <div key={s.id} className="flex items-center justify-between p-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/40 text-xs">
                  <div>
                    <p className="font-semibold text-[var(--ink)] flex items-center gap-2">
                      {parseUserAgentLabel(s.userAgent)}
                      {s.isCurrent && <Badge tone="income">This device</Badge>}
                    </p>
                    <p className="text-[var(--ink-muted)] mt-0.5">
                      IP: {s.ip || 'local'} · Last active {new Date(s.lastSeenAt).toLocaleString()}
                    </p>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => void revokeSession(s.id, s.isCurrent)}>
                    Revoke
                  </Button>
                </div>
              ))}
            </div>
          </Card>

          <Card className="p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[var(--ink)]">Data Backup</h2>
                <p className="text-xs text-[var(--ink-muted)]">Download a complete JSON snapshot of all your accounts, cashbooks, and entries.</p>
              </div>
              <Button size="sm" variant="secondary" onClick={() => window.open('/api/export/backup.json', '_blank')}>
                <Download className="w-3.5 h-3.5" /> Download Backup
              </Button>
            </div>
          </Card>

          {events.length > 0 && (
            <Card className="p-5">
              <h2 className="text-sm font-semibold text-[var(--ink)] mb-2.5">Recent Security Activity</h2>
              <div className="space-y-1.5 max-h-48 overflow-y-auto text-xs">
                {events.map((ev) => (
                  <div key={ev.id} className="flex justify-between gap-2 py-1.5 border-b border-[var(--border)] last:border-none">
                    <span className="text-[var(--ink)]">{ev.details || ev.event_type}</span>
                    <span className="text-[var(--ink-muted)] whitespace-nowrap font-mono-nums">
                      {new Date(ev.created_at).toLocaleDateString()}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <Card className="p-5 border-[var(--expense)]/30">
            <h2 className="text-sm font-semibold text-[var(--expense)] mb-1">Delete Account</h2>
            <p className="text-xs text-[var(--ink-muted)] mb-3">Permanently erase your user profile, bank records, cashbooks, and transactions.</p>
            <form onSubmit={deleteAccount} className="flex flex-wrap gap-2 items-end">
              <div className="flex-1 min-w-[200px]">
                <Input label="Confirm with password" type="password" value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} required />
              </div>
              <Button type="submit" variant="danger">Delete permanently</Button>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}
