import { createId } from './security.js';
import { createDatabaseClient, type DbClient } from './database.js';

export type { DbClient };

export const DEFAULT_INCOME_CATEGORIES = [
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

export const DEFAULT_EXPENSE_CATEGORIES = [
  { name: 'Shopping', icon: 'shopping-bag', color: '#9A3412' },
  { name: 'Food', icon: 'utensils', color: '#B45309' },
  { name: 'Snacks & Tea', icon: 'coffee', color: '#A16207' },
  { name: 'Entertainment', icon: 'clapperboard', color: '#7C2D12' },
  { name: 'Clothing', icon: 'shirt', color: '#475569' },
  { name: 'Transport', icon: 'bus', color: '#1D4ED8' },
  { name: 'Social', icon: 'heart-handshake', color: '#9F1239' },
  { name: 'Others', icon: 'circle-ellipsis', color: '#64748B' },
];

export async function initDatabase(options?: string | { dbPath?: string; databaseUrl?: string }): Promise<DbClient> {
  const opts = typeof options === 'string' ? { dbPath: options } : options;
  const db = await createDatabaseClient(opts);

  // Portable DDL compatible with BOTH PostgreSQL and SQLite!
  // Uses BIGINT on PostgreSQL for safe integer minor units (paise/cents)
  const moneyCol = db.engine === 'postgres' ? 'BIGINT' : 'INTEGER';

  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      college_name TEXT DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'INR',
      monthly_start_day INTEGER NOT NULL DEFAULT 1,
      theme TEXT NOT NULL DEFAULT 'light',
      accent TEXT NOT NULL DEFAULT 'forest',
      font_size TEXT NOT NULL DEFAULT 'md',
      monthly_expense_budget_cents ${moneyCol} NOT NULL DEFAULT 0,
      monthly_savings_target_cents ${moneyCol} NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      user_agent TEXT DEFAULT '',
      ip TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS security_events (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      event_type TEXT NOT NULL,
      ip TEXT DEFAULT '',
      details TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('bank', 'cash', 'upi', 'wallet')),
      bank_name TEXT DEFAULT '',
      account_last4 TEXT DEFAULT '',
      opening_balance_cents ${moneyCol} NOT NULL DEFAULT 0,
      is_default INTEGER NOT NULL DEFAULT 0,
      is_archived INTEGER NOT NULL DEFAULT 0,
      color TEXT NOT NULL DEFAULT '#1B5E48',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cashbooks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('personal', 'project', 'team', 'business')),
      description TEXT DEFAULT '',
      budget_cents ${moneyCol} NOT NULL DEFAULT 0,
      target_cents ${moneyCol} NOT NULL DEFAULT 0,
      include_in_personal INTEGER NOT NULL DEFAULT 1,
      members_json TEXT NOT NULL DEFAULT '[]',
      is_archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
      name TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT 'tag',
      color TEXT NOT NULL DEFAULT '#64748B',
      is_system INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      UNIQUE (user_id, type, name)
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      cashbook_id TEXT NOT NULL REFERENCES cashbooks(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'transfer')),
      amount_cents ${moneyCol} NOT NULL CHECK (amount_cents > 0),
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
      to_account_id TEXT REFERENCES accounts(id) ON DELETE RESTRICT,
      category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
      category_name TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      note TEXT DEFAULT '',
      tx_date TEXT NOT NULL,
      tx_time TEXT DEFAULT '12:00',
      member_name TEXT DEFAULT '',
      affects_balance INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS category_budgets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      limit_cents ${moneyCol} NOT NULL CHECK (limit_cents >= 0),
      updated_at TEXT NOT NULL,
      UNIQUE (user_id, category_id)
    );

    CREATE TABLE IF NOT EXISTS savings_goals (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      target_cents ${moneyCol} NOT NULL CHECK (target_cents > 0),
      saved_cents ${moneyCol} NOT NULL DEFAULT 0,
      deadline_date TEXT DEFAULT '',
      color TEXT NOT NULL DEFAULT '#1B5E48',
      note TEXT DEFAULT '',
      is_completed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS savings_contributions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      goal_id TEXT NOT NULL REFERENCES savings_goals(id) ON DELETE CASCADE,
      account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
      amount_cents ${moneyCol} NOT NULL,
      tx_date TEXT NOT NULL,
      note TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS splits (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      direction TEXT NOT NULL CHECK (direction IN ('owed_to_me', 'i_owe')),
      person_name TEXT NOT NULL,
      title TEXT NOT NULL,
      amount_cents ${moneyCol} NOT NULL CHECK (amount_cents > 0),
      tx_date TEXT NOT NULL,
      due_date TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'settled')),
      settled_at TEXT,
      note TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS recurring_rules (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      cashbook_id TEXT NOT NULL REFERENCES cashbooks(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
      title TEXT NOT NULL,
      amount_cents ${moneyCol} NOT NULL CHECK (amount_cents > 0),
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
      category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
      day_of_month INTEGER NOT NULL DEFAULT 1,
      active INTEGER NOT NULL DEFAULT 1,
      last_logged_cycle TEXT DEFAULT '',
      note TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tx_user_date ON transactions(user_id, tx_date DESC);
    CREATE INDEX IF NOT EXISTS idx_tx_user_cashbook ON transactions(user_id, cashbook_id);
    CREATE INDEX IF NOT EXISTS idx_tx_user_account ON transactions(user_id, account_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS emergency_draws (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      savings_account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
      expense_account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
      amount_cents ${moneyCol} NOT NULL CHECK (amount_cents > 0),
      reason TEXT NOT NULL,
      previous_budget_cents ${moneyCol} NOT NULL DEFAULT 0,
      new_budget_cents ${moneyCol} NOT NULL DEFAULT 0,
      tx_date TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS money_flow_actions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      action_type TEXT NOT NULL,
      label TEXT NOT NULL,
      created_tx_ids_json TEXT NOT NULL DEFAULT '[]',
      emergency_draw_id TEXT,
      prev_budget_cents ${moneyCol} NOT NULL DEFAULT 0,
      prev_savings_target_cents ${moneyCol} NOT NULL DEFAULT 0,
      prev_cycle_mode TEXT NOT NULL DEFAULT 'fixed_day',
      prev_last_cycle_start_date TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
  `);

  // Safe, idempotent migrations for existing PostgreSQL & SQLite databases
  const safeAlter = async (sqlPg: string, sqlSqlite: string) => {
    try {
      await db.exec(db.engine === 'postgres' ? sqlPg : sqlSqlite);
    } catch {
      // Column already exists (SQLite has no ADD COLUMN IF NOT EXISTS)
    }
  };

  await safeAlter(
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS cycle_mode TEXT NOT NULL DEFAULT 'fixed_day';",
    "ALTER TABLE users ADD COLUMN cycle_mode TEXT NOT NULL DEFAULT 'fixed_day';",
  );
  await safeAlter(
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS last_cycle_start_date TEXT NOT NULL DEFAULT '';",
    "ALTER TABLE users ADD COLUMN last_cycle_start_date TEXT NOT NULL DEFAULT '';",
  );
  await safeAlter(
    "ALTER TABLE accounts ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'general';",
    "ALTER TABLE accounts ADD COLUMN role TEXT NOT NULL DEFAULT 'general';",
  );
  await safeAlter(
    "ALTER TABLE accounts ADD COLUMN IF NOT EXISTS upi_id TEXT NOT NULL DEFAULT '';",
    "ALTER TABLE accounts ADD COLUMN upi_id TEXT NOT NULL DEFAULT '';",
  );

  // Assign sensible default role to the user's primary default bank if still 'general'
  await db.run(
    "UPDATE accounts SET role = 'income' WHERE is_default = 1 AND (role IS NULL OR role = 'general')",
  );

  return db;
}

export async function seedUserDefaults(
  tx: Pick<DbClient, 'run'>,
  userId: string,
  options: {
    bankName: string;
    bankLabel: string;
    bankLast4: string;
    bankOpeningCents: number;
    cashOpeningCents: number;
  },
): Promise<{ personalCashbookId: string; bankAccountId: string; cashAccountId: string }> {
  const now = new Date().toISOString();

  for (let idx = 0; idx < DEFAULT_INCOME_CATEGORIES.length; idx++) {
    const cat = DEFAULT_INCOME_CATEGORIES[idx];
    await tx.run(
      `INSERT INTO categories (id, user_id, type, name, icon, color, is_system, sort_order)
       VALUES (?, ?, 'income', ?, ?, ?, 1, ?)`,
      createId('cat'),
      userId,
      cat.name,
      cat.icon,
      cat.color,
      idx,
    );
  }
  for (let idx = 0; idx < DEFAULT_EXPENSE_CATEGORIES.length; idx++) {
    const cat = DEFAULT_EXPENSE_CATEGORIES[idx];
    await tx.run(
      `INSERT INTO categories (id, user_id, type, name, icon, color, is_system, sort_order)
       VALUES (?, ?, 'expense', ?, ?, ?, 1, ?)`,
      createId('cat'),
      userId,
      cat.name,
      cat.icon,
      cat.color,
      idx,
    );
  }

  const bankAccountId = createId('acc');
  await tx.run(
    `INSERT INTO accounts (id, user_id, name, type, bank_name, account_last4, opening_balance_cents, is_default, role, color, sort_order, created_at)
     VALUES (?, ?, ?, 'bank', ?, ?, ?, 1, 'income', '#1B5E48', 0, ?)`,
    bankAccountId,
    userId,
    options.bankLabel.trim() || `${options.bankName} Account`,
    options.bankName.trim(),
    options.bankLast4.trim().slice(-4),
    Math.round(options.bankOpeningCents || 0),
    now,
  );

  const cashAccountId = createId('acc');
  await tx.run(
    `INSERT INTO accounts (id, user_id, name, type, bank_name, account_last4, opening_balance_cents, is_default, color, sort_order, created_at)
     VALUES (?, ?, 'Cash in Hand', 'cash', 'Physical Cash', '', ?, 0, '#9A6B16', 1, ?)`,
    cashAccountId,
    userId,
    Math.round(options.cashOpeningCents || 0),
    now,
  );

  const personalCashbookId = createId('cb');
  await tx.run(
    `INSERT INTO cashbooks (id, user_id, name, type, description, include_in_personal, created_at)
     VALUES (?, ?, 'Personal Ledger', 'personal', 'Everyday student income, expenses, and allowance tracking.', 1, ?)`,
    personalCashbookId,
    userId,
    now,
  );

  return { personalCashbookId, bankAccountId, cashAccountId };
}

export async function logSecurityEvent(
  db: Pick<DbClient, 'run'>,
  userId: string | null,
  eventType: string,
  ip: string,
  details = '',
): Promise<void> {
  await db.run(
    `INSERT INTO security_events (id, user_id, event_type, ip, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    createId('sec'),
    userId,
    eventType,
    ip,
    details,
    new Date().toISOString(),
  );
}
