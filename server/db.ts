import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createId } from './security.js';

export type DbInstance = DatabaseSync;

const DEFAULT_INCOME_CATEGORIES = [
  { name: 'Family', icon: 'home', color: '#1B5E48' },
  { name: 'Friends', icon: 'users', color: '#2D6A7B' },
  { name: 'SIP', icon: 'trending-up', color: '#166534' },
  { name: 'Savings', icon: 'piggy-bank', color: '#0F766E' },
  { name: 'Interest', icon: 'percent', color: '#3F6212' },
  { name: 'Arrear', icon: 'award', color: '#9A6B16' },
  { name: 'Pocket Money', icon: 'wallet', color: '#375A7F' },
  { name: 'Monthly Amt', icon: 'calendar-check', color: '#4B5563' },
  { name: 'Others', icon: 'plus-circle', color: '#64748B' },
];

const DEFAULT_EXPENSE_CATEGORIES = [
  { name: 'Shopping', icon: 'shopping-bag', color: '#9A3412' },
  { name: 'Food', icon: 'utensils', color: '#B45309' },
  { name: 'Snacks & Tea', icon: 'coffee', color: '#A16207' },
  { name: 'Entertainment', icon: 'clapperboard', color: '#7C2D12' },
  { name: 'Clothing', icon: 'shirt', color: '#475569' },
  { name: 'Transport', icon: 'bus', color: '#1D4ED8' },
  { name: 'Social', icon: 'heart-handshake', color: '#9F1239' },
  { name: 'Others', icon: 'circle-ellipsis', color: '#64748B' },
];

export function initDatabase(dbPath?: string): DatabaseSync {
  const resolvedPath =
    dbPath ||
    process.env.POCKETBOOK_DB_PATH ||
    path.join(process.cwd(), 'data', 'pocketbook.sqlite');

  if (resolvedPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const db = new DatabaseSync(resolvedPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      college_name TEXT DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'INR',
      monthly_start_day INTEGER NOT NULL DEFAULT 1,
      theme TEXT NOT NULL DEFAULT 'light',
      accent TEXT NOT NULL DEFAULT 'forest',
      font_size TEXT NOT NULL DEFAULT 'md',
      monthly_expense_budget_cents INTEGER NOT NULL DEFAULT 0,
      monthly_savings_target_cents INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      user_agent TEXT DEFAULT '',
      ip TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS security_events (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      event_type TEXT NOT NULL,
      ip TEXT DEFAULT '',
      details TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('bank', 'cash', 'upi', 'wallet')),
      bank_name TEXT DEFAULT '',
      account_last4 TEXT DEFAULT '',
      opening_balance_cents INTEGER NOT NULL DEFAULT 0,
      is_default INTEGER NOT NULL DEFAULT 0,
      is_archived INTEGER NOT NULL DEFAULT 0,
      color TEXT NOT NULL DEFAULT '#1B5E48',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cashbooks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('personal', 'project', 'team', 'business')),
      description TEXT DEFAULT '',
      budget_cents INTEGER NOT NULL DEFAULT 0,
      target_cents INTEGER NOT NULL DEFAULT 0,
      include_in_personal INTEGER NOT NULL DEFAULT 1,
      members_json TEXT NOT NULL DEFAULT '[]',
      is_archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
      name TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT 'tag',
      color TEXT NOT NULL DEFAULT '#64748B',
      is_system INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      UNIQUE (user_id, type, name),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      cashbook_id TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'transfer')),
      amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
      account_id TEXT NOT NULL,
      to_account_id TEXT,
      category_id TEXT,
      category_name TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      note TEXT DEFAULT '',
      tx_date TEXT NOT NULL,
      tx_time TEXT DEFAULT '12:00',
      member_name TEXT DEFAULT '',
      affects_balance INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (cashbook_id) REFERENCES cashbooks(id) ON DELETE CASCADE,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT,
      FOREIGN KEY (to_account_id) REFERENCES accounts(id) ON DELETE RESTRICT,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS category_budgets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      category_id TEXT NOT NULL,
      limit_cents INTEGER NOT NULL CHECK (limit_cents >= 0),
      updated_at TEXT NOT NULL,
      UNIQUE (user_id, category_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS savings_goals (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      target_cents INTEGER NOT NULL CHECK (target_cents > 0),
      saved_cents INTEGER NOT NULL DEFAULT 0,
      deadline_date TEXT DEFAULT '',
      color TEXT NOT NULL DEFAULT '#1B5E48',
      note TEXT DEFAULT '',
      is_completed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS savings_contributions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      goal_id TEXT NOT NULL,
      account_id TEXT,
      amount_cents INTEGER NOT NULL,
      tx_date TEXT NOT NULL,
      note TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (goal_id) REFERENCES savings_goals(id) ON DELETE CASCADE,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS splits (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      direction TEXT NOT NULL CHECK (direction IN ('owed_to_me', 'i_owe')),
      person_name TEXT NOT NULL,
      title TEXT NOT NULL,
      amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
      tx_date TEXT NOT NULL,
      due_date TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'settled')),
      settled_at TEXT,
      note TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS recurring_rules (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      cashbook_id TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
      title TEXT NOT NULL,
      amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
      account_id TEXT NOT NULL,
      category_id TEXT,
      day_of_month INTEGER NOT NULL DEFAULT 1,
      active INTEGER NOT NULL DEFAULT 1,
      last_logged_cycle TEXT DEFAULT '',
      note TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (cashbook_id) REFERENCES cashbooks(id) ON DELETE CASCADE,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tx_user_date ON transactions(user_id, tx_date DESC);
    CREATE INDEX IF NOT EXISTS idx_tx_user_cashbook ON transactions(user_id, cashbook_id);
    CREATE INDEX IF NOT EXISTS idx_tx_user_account ON transactions(user_id, account_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  `);

  return db;
}

export function seedUserDefaults(
  db: DatabaseSync,
  userId: string,
  options: {
    bankName: string;
    bankLabel: string;
    bankLast4: string;
    bankOpeningCents: number;
    cashOpeningCents: number;
  },
): { personalCashbookId: string; bankAccountId: string; cashAccountId: string } {
  const now = new Date().toISOString();

  // Seed default income & expense categories
  const insertCat = db.prepare(`
    INSERT INTO categories (id, user_id, type, name, icon, color, is_system, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?)
  `);
  DEFAULT_INCOME_CATEGORIES.forEach((cat, idx) => {
    insertCat.run(createId('cat'), userId, 'income', cat.name, cat.icon, cat.color, idx);
  });
  DEFAULT_EXPENSE_CATEGORIES.forEach((cat, idx) => {
    insertCat.run(createId('cat'), userId, 'expense', cat.name, cat.icon, cat.color, idx);
  });

  // Create default bank account selected during signup
  const bankAccountId = createId('acc');
  db.prepare(`
    INSERT INTO accounts (id, user_id, name, type, bank_name, account_last4, opening_balance_cents, is_default, color, sort_order, created_at)
    VALUES (?, ?, ?, 'bank', ?, ?, ?, 1, '#1B5E48', 0, ?)
  `).run(
    bankAccountId,
    userId,
    options.bankLabel.trim() || `${options.bankName} Account`,
    options.bankName.trim(),
    options.bankLast4.trim().slice(-4),
    Math.round(options.bankOpeningCents || 0),
    now,
  );

  // Create dedicated Cash Wallet
  const cashAccountId = createId('acc');
  db.prepare(`
    INSERT INTO accounts (id, user_id, name, type, bank_name, account_last4, opening_balance_cents, is_default, color, sort_order, created_at)
    VALUES (?, ?, 'Cash in Hand', 'cash', 'Physical Cash', '', ?, 0, '#9A6B16', 1, ?)
  `).run(cashAccountId, userId, Math.round(options.cashOpeningCents || 0), now);

  // Create default Personal Cashbook
  const personalCashbookId = createId('cb');
  db.prepare(`
    INSERT INTO cashbooks (id, user_id, name, type, description, include_in_personal, created_at)
    VALUES (?, ?, 'Personal Ledger', 'personal', 'Everyday student income, expenses, and allowance tracking.', 1, ?)
  `).run(personalCashbookId, userId, now);

  return { personalCashbookId, bankAccountId, cashAccountId };
}

export function logSecurityEvent(
  db: DatabaseSync,
  userId: string | null,
  eventType: string,
  ip: string,
  details = '',
): void {
  db.prepare(`
    INSERT INTO security_events (id, user_id, event_type, ip, details, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(createId('sec'), userId, eventType, ip, details, new Date().toISOString());
}
