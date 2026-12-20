export type ThemeMode = 'light' | 'paper' | 'dark';
export type AccentMode = 'forest' | 'slate' | 'terracotta' | 'ink';
export type FontSizeMode = 'sm' | 'md' | 'lg' | 'xl';
export type AccountType = 'bank' | 'cash' | 'upi' | 'wallet';
export type AccountRole = 'income' | 'expense' | 'savings' | 'general';
export type CashbookType = 'personal' | 'project' | 'team' | 'business';
export type TxType = 'income' | 'expense' | 'transfer';

export interface User {
  id: string;
  name: string;
  email: string;
  collegeName: string;
  currency: string;
  monthlyStartDay: number;
  cycleMode?: 'fixed_day' | 'income_triggered';
  lastCycleStartDate?: string;
  theme: ThemeMode;
  accent: AccentMode;
  fontSize: FontSizeMode;
  monthlyExpenseBudgetCents: number;
  monthlySavingsTargetCents: number;
  createdAt: string;
}

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  bankName: string;
  accountLast4: string;
  openingBalanceCents: number;
  inflowCents: number;
  outflowCents: number;
  balanceCents: number;
  isDefault: boolean;
  isArchived: boolean;
  role?: AccountRole;
  upiId?: string;
  color: string;
  sortOrder: number;
  createdAt: string;
}

export interface Cashbook {
  id: string;
  name: string;
  type: CashbookType;
  description: string;
  budgetCents: number;
  targetCents: number;
  includeInPersonal: boolean;
  members: string[];
  isArchived: boolean;
  incomeCents: number;
  expenseCents: number;
  balanceCents: number;
  entryCount: number;
  createdAt: string;
}

export interface Category {
  id: string;
  type: 'income' | 'expense';
  name: string;
  icon: string;
  color: string;
  isSystem: boolean;
  sortOrder: number;
}

export interface Transaction {
  id: string;
  cashbookId: string;
  cashbookName: string;
  cashbookType: CashbookType;
  type: TxType;
  amountCents: number;
  accountId: string;
  accountName: string;
  accountType: AccountType;
  toAccountId: string | null;
  toAccountName: string | null;
  categoryId: string | null;
  categoryName: string;
  categoryColor: string;
  title: string;
  note: string;
  txDate: string;
  txTime: string;
  memberName: string;
  affectsBalance: boolean;
  createdAt: string;
}

export interface CycleRange {
  startDate: string;
  endDate: string;
  cycleKey: string;
  label: string;
  daysTotal: number;
  daysElapsed: number;
  daysRemaining: number;
}

export interface PersistenceMeta {
  engine: 'postgres' | 'sqlite';
  isPersistentCloud: boolean;
  label: string;
  ephemeralWarning: boolean;
}

export interface StudentInsights {
  avgDailySpendCents: number;
  projectedSpendCents: number;
  projectedMonthEndBalanceCents: number;
  runwayDays: number | null;
  topCategory: { name: string; amountCents: number; sharePct: number } | null;
  healthMood: 'great' | 'steady' | 'caution' | 'alert';
}

export interface DashboardData {
  cycle: CycleRange;
  persistence?: PersistenceMeta;
  insights?: StudentInsights;
  kpis: {
    incomeCents: number;
    expenseCents: number;
    cycleNetCents: number;
    balanceCents: number;
    bankTotalCents: number;
    cashTotalCents: number;
    savingsRate: number;
    txCount: number;
    monthlyExpenseBudgetCents: number;
    monthlySavingsTargetCents: number;
    budgetRemainingCents: number;
    safeToSpendPerDayCents: number;
  };
  accounts: Account[];
  expenseBreakdown: Array<{ categoryId: string | null; name: string; color: string; amountCents: number; count: number }>;
  incomeBreakdown: Array<{ categoryId: string | null; name: string; color: string; amountCents: number; count: number }>;
  dailySeries: Array<{ date: string; incomeCents: number; expenseCents: number }>;
  trendSeries: Array<{ cycleKey: string; label: string; fullLabel: string; incomeCents: number; expenseCents: number; netCents: number }>;
  categoryBudgets: Array<{ categoryId: string; name: string; color: string; limitCents: number; spentCents: number }>;
  recentTransactions: Transaction[];
  goals: Array<{ id: string; name: string; target_cents: number; saved_cents: number; deadline_date: string; color: string; is_completed: number }>;
  splitsSummary: { owedToMeCents: number; iOweCents: number };
  cashbooks: Cashbook[];
}

export interface SavingsGoal {
  id: string;
  name: string;
  targetCents: number;
  savedCents: number;
  deadlineDate: string;
  color: string;
  note: string;
  isCompleted: boolean;
  createdAt: string;
  contributions: Array<{ id: string; amountCents: number; txDate: string; note: string; accountName: string | null }>;
}

export interface SplitEntry {
  id: string;
  direction: 'owed_to_me' | 'i_owe';
  personName: string;
  title: string;
  amountCents: number;
  txDate: string;
  dueDate: string;
  status: 'open' | 'settled';
  settledAt: string | null;
  note: string;
}

export interface RecurringRule {
  id: string;
  cashbookId: string;
  cashbookName: string;
  type: 'income' | 'expense';
  title: string;
  amountCents: number;
  accountId: string;
  accountName: string;
  categoryId: string | null;
  categoryName: string;
  categoryColor: string;
  dayOfMonth: number;
  active: boolean;
  lastLoggedCycle: string;
  loggedThisCycle: boolean;
  note: string;
}

export interface SessionInfo {
  id: string;
  userAgent: string;
  ip: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface UpiTransferInstruction {
  label: string;
  toAccountName: string;
  upiId: string;
  amountCents: number;
  note: string;
}

export interface MoneyFlowSummary {
  cycle: CycleRange;
  cycleMode: 'fixed_day' | 'income_triggered';
  lastCycleStartDate: string;
  incomeAccount: Account | null;
  expenseAccount: Account | null;
  savingsAccount: Account | null;
  accounts: Account[];
  strictBudgetCents: number;
  savingsTargetCents: number;
  cycleIncomeCents: number;
  cycleExpenseCents: number;
  budgetRemainingCents: number;
  totalBalanceCents: number;
  lastAction?: {
    id: string;
    actionType: string;
    label: string;
    createdAt: string;
  } | null;
  undoCount?: number;
  emergencyDraws: Array<{
    id: string;
    amountCents: number;
    reason: string;
    previousBudgetCents: number;
    newBudgetCents: number;
    savingsName: string;
    expenseName: string;
    txDate: string;
    createdAt: string;
  }>;
}

export type RouteId =
  | 'dashboard'
  | 'money-flow'
  | 'transactions'
  | 'calendar'
  | 'accounts'
  | 'cashbook'
  | 'projects'
  | 'teams'
  | 'business'
  | 'budgets'
  | 'student-tools'
  | 'settings';
