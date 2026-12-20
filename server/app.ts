import path from 'node:path';
import fs from 'node:fs';
import express, { type Request, type Response, type NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import { z } from 'zod';
import { seedUserDefaults, logSecurityEvent, type DbClient } from './db.js';
import {
  hashPassword,
  verifyPassword,
  createSessionToken,
  hashToken,
  createId,
  evaluatePasswordStrength,
  checkAuthRateLimit,
  resetAuthRateLimit,
  securityHeaders,
  csrfGuard,
  csvEscape,
  getClientIp,
} from './security.js';
import { getActiveCycleForUser, getCycleForDate, todayIso } from './cycle.js';

export const SESSION_COOKIE_NAME = 'pb_session';

interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  password_salt: string;
  college_name: string;
  currency: string;
  monthly_start_day: number;
  cycle_mode: string;
  last_cycle_start_date: string;
  theme: string;
  accent: string;
  font_size: string;
  monthly_expense_budget_cents: number;
  monthly_savings_target_cents: number;
  created_at: string;
  updated_at: string;
}

interface AuthedRequest extends Request {
  user?: UserRow;
  sessionId?: string;
}

function sanitizeUser(u: UserRow) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    collegeName: u.college_name || '',
    currency: u.currency,
    monthlyStartDay: Number(u.monthly_start_day || 1),
    cycleMode: (u.cycle_mode === 'income_triggered' ? 'income_triggered' : 'fixed_day') as 'fixed_day' | 'income_triggered',
    lastCycleStartDate: String(u.last_cycle_start_date || ''),
    theme: u.theme,
    accent: u.accent,
    fontSize: u.font_size,
    monthlyExpenseBudgetCents: Number(u.monthly_expense_budget_cents || 0),
    monthlySavingsTargetCents: Number(u.monthly_savings_target_cents || 0),
    createdAt: u.created_at,
  };
}

function isSecureRequest(req?: Request): boolean {
  if (process.env.POCKETBOOK_HTTPS === '1') return true;
  if (!req) return false;
  if (req.secure) return true;
  const proto = req.get('x-forwarded-proto');
  return typeof proto === 'string' && proto.split(',')[0].trim() === 'https';
}

function setSessionCookie(res: Response, rawToken: string, maxAgeMs: number, req?: Request): void {
  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    path: '/',
    maxAge: maxAgeMs,
    expires: new Date(Date.now() + maxAgeMs),
  });
}

const PERSISTENT_SESSION_MS = 365 * 24 * 60 * 60 * 1000;
const SHORT_SESSION_MS = 24 * 60 * 60 * 1000;

function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
  });
}

const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AUD', 'CAD', 'SGD', 'AED', 'JPY', 'BDT', 'PKR', 'NPR', 'LKR', 'MYR'];
const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format');
const positiveCentsSchema = z.number().int().positive().max(10_000_000_000);
const nonNegCentsSchema = z.number().int().min(0).max(10_000_000_000);

export function createApp(db: DbClient, options?: { staticDir?: string }) {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }
  app.use(securityHeaders);
  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());
  app.use('/api', csrfGuard);

  function getPersistenceMeta() {
    const ephemeralWarning = Boolean(process.env.RENDER && !db.isPersistentCloud && !process.env.POCKETBOOK_DISK_MOUNTED);
    return {
      engine: db.engine,
      isPersistentCloud: db.isPersistentCloud,
      label: db.dbLocationLabel,
      ephemeralWarning,
    };
  }

  async function getAccountsWithBalances(userId: string) {
    const accounts = await db.all<Record<string, unknown>>(
      'SELECT * FROM accounts WHERE user_id = ? ORDER BY is_archived ASC, sort_order ASC, created_at ASC',
      userId,
    );

    const txRows = await db.all<{
      type: string;
      amount_cents: number | string;
      account_id: string;
      to_account_id: string | null;
      affects_balance: number;
    }>(
      `SELECT type, amount_cents, account_id, to_account_id, affects_balance
       FROM transactions
       WHERE user_id = ? AND affects_balance = 1`,
      userId,
    );

    const inflow = new Map<string, number>();
    const outflow = new Map<string, number>();
    for (const tx of txRows) {
      const amt = Number(tx.amount_cents || 0);
      if (tx.type === 'income') {
        inflow.set(tx.account_id, (inflow.get(tx.account_id) || 0) + amt);
      } else if (tx.type === 'expense') {
        outflow.set(tx.account_id, (outflow.get(tx.account_id) || 0) + amt);
      } else if (tx.type === 'transfer' && tx.to_account_id) {
        outflow.set(tx.account_id, (outflow.get(tx.account_id) || 0) + amt);
        inflow.set(tx.to_account_id, (inflow.get(tx.to_account_id) || 0) + amt);
      }
    }

    let totalBalanceCents = 0;
    let bankTotalCents = 0;
    let cashTotalCents = 0;

    const enriched = accounts.map((acc) => {
      const id = String(acc.id);
      const opening = Number(acc.opening_balance_cents) || 0;
      const inc = inflow.get(id) || 0;
      const out = outflow.get(id) || 0;
      const balanceCents = opening + inc - out;
      const isArchived = Boolean(Number(acc.is_archived || 0));
      if (!isArchived) {
        totalBalanceCents += balanceCents;
        if (acc.type === 'cash') cashTotalCents += balanceCents;
        else bankTotalCents += balanceCents;
      }
      return {
        id,
        name: String(acc.name),
        type: String(acc.type),
        bankName: String(acc.bank_name || ''),
        accountLast4: String(acc.account_last4 || ''),
        openingBalanceCents: opening,
        inflowCents: inc,
        outflowCents: out,
        balanceCents,
        isDefault: Boolean(Number(acc.is_default || 0)),
        isArchived,
        role: (['income', 'expense', 'savings', 'general'].includes(String(acc.role || '')) ? String(acc.role) : 'general') as
          | 'income'
          | 'expense'
          | 'savings'
          | 'general',
        upiId: String(acc.upi_id || ''),
        color: String(acc.color || '#1B5E48'),
        sortOrder: Number(acc.sort_order || 0),
        createdAt: String(acc.created_at),
      };
    });

    return { accounts: enriched, totalBalanceCents, bankTotalCents, cashTotalCents };
  }

  async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (!rawToken || typeof rawToken !== 'string') {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const tokenHash = hashToken(rawToken);
    const session = await db.get<{ id: string; user_id: string; expires_at: string }>(
      'SELECT id, user_id, expires_at FROM sessions WHERE token_hash = ?',
      tokenHash,
    );

    if (!session) {
      clearSessionCookie(res);
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
      return;
    }
    const expiresMs = new Date(session.expires_at).getTime();
    if (expiresMs <= Date.now()) {
      await db.run('DELETE FROM sessions WHERE id = ?', session.id);
      clearSessionCookie(res);
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
      return;
    }

    const user = await db.get<UserRow>('SELECT * FROM users WHERE id = ?', session.user_id);
    if (!user) {
      clearSessionCookie(res);
      res.status(401).json({ error: 'Account not found.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const remainingMs = expiresMs - Date.now();
    if (remainingMs > SHORT_SESSION_MS && remainingMs < PERSISTENT_SESSION_MS - 24 * 60 * 60 * 1000) {
      const renewedExpires = new Date(Date.now() + PERSISTENT_SESSION_MS).toISOString();
      await db.run('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?', nowIso, renewedExpires, session.id);
      setSessionCookie(res, rawToken, PERSISTENT_SESSION_MS, req);
    } else {
      await db.run('UPDATE sessions SET last_seen_at = ? WHERE id = ?', nowIso, session.id);
    }
    req.user = user;
    req.sessionId = session.id;
    next();
  }

  async function createSessionForUser(req: Request, res: Response, userId: string, rememberMe: boolean) {
    const maxAgeMs = rememberMe ? PERSISTENT_SESSION_MS : SHORT_SESSION_MS;
    const { rawToken, tokenHash } = createSessionToken();
    const sessionId = createId('ses');
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + maxAgeMs).toISOString();
    const userAgent = String(req.get('user-agent') || '').slice(0, 240);
    const ip = getClientIp(req);

    await db.run(
      `INSERT INTO sessions (id, user_id, token_hash, user_agent, ip, created_at, last_seen_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      sessionId,
      userId,
      tokenHash,
      userAgent,
      ip,
      now,
      now,
      expiresAt,
    );

    setSessionCookie(res, rawToken, maxAgeMs, req);
    return sessionId;
  }

  // Health check (also reports persistence status so Render/ops can verify DB)
  app.get('/api/health', async (_req, res) => {
    try {
      await db.get('SELECT 1 as ok');
      res.json({
        ok: true,
        service: 'pocketbook',
        timestamp: new Date().toISOString(),
        persistence: getPersistenceMeta(),
      });
    } catch {
      res.status(503).json({ ok: false, error: 'Database unavailable' });
    }
  });

  // ---------------- AUTH ROUTES ----------------
  const signupSchema = z.object({
    name: z.string().trim().min(2, 'Enter your full name').max(80),
    email: z.string().trim().email('Enter a valid email address').max(140),
    password: z.string().min(8, 'Password must be at least 8 characters').max(128),
    collegeName: z.string().trim().max(120).optional().default(''),
    currency: z.enum(CURRENCIES as [string, ...string[]]).default('INR'),
    monthlyStartDay: z.number().int().min(1).max(28).default(1),
    bankName: z.string().trim().min(2, 'Select or enter your default bank').max(80),
    bankLabel: z.string().trim().max(80).optional().default(''),
    bankLast4: z.string().trim().max(4).optional().default(''),
    bankOpeningBalanceCents: nonNegCentsSchema.optional().default(0),
    cashOpeningBalanceCents: nonNegCentsSchema.optional().default(0),
  });

  app.post('/api/auth/signup', async (req, res) => {
    const ip = getClientIp(req);
    const rl = checkAuthRateLimit(`signup:${ip}`, 15, 15 * 60 * 1000);
    if (!rl.allowed) {
      res.status(429).json({ error: `Too many attempts. Try again in ${rl.retryAfterSeconds}s.` });
      return;
    }

    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid signup data.' });
      return;
    }
    const data = parsed.data;
    const strength = evaluatePasswordStrength(data.password);
    if (!strength.valid) {
      res.status(400).json({ error: 'Password is too weak. Use at least 8 characters with letters and numbers/symbols.' });
      return;
    }

    const email = data.email.toLowerCase();
    const existing = await db.get('SELECT id FROM users WHERE LOWER(email) = LOWER(?)', email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const userId = createId('usr');
    const { hash, salt } = hashPassword(data.password);
    const now = new Date().toISOString();

    await db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO users (
          id, name, email, password_hash, password_salt, college_name,
          currency, monthly_start_day, theme, accent, font_size, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'light', 'forest', 'md', ?, ?)`,
        userId,
        data.name,
        email,
        hash,
        salt,
        data.collegeName,
        data.currency,
        data.monthlyStartDay,
        now,
        now,
      );

      await seedUserDefaults(tx, userId, {
        bankName: data.bankName,
        bankLabel: data.bankLabel || `${data.bankName} Primary`,
        bankLast4: data.bankLast4.replace(/\D/g, '').slice(-4),
        bankOpeningCents: data.bankOpeningBalanceCents,
        cashOpeningCents: data.cashOpeningBalanceCents,
      });

      await logSecurityEvent(tx, userId, 'signup', ip, `Account created with default bank ${data.bankName}`);
    });

    const sessionId = await createSessionForUser(req, res, userId, true);
    const user = (await db.get<UserRow>('SELECT * FROM users WHERE id = ?', userId))!;
    res.status(201).json({ user: sanitizeUser(user), sessionId, persistence: getPersistenceMeta() });
  });

  const loginSchema = z.object({
    email: z.string().trim().email('Enter a valid email address'),
    password: z.string().min(1, 'Enter your password').max(128),
    rememberMe: z.boolean().optional().default(true),
  });

  app.post('/api/auth/login', async (req, res) => {
    const ip = getClientIp(req);
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid login details.' });
      return;
    }
    const email = parsed.data.email.toLowerCase();
    const rateKey = `login:${ip}:${email}`;
    const rl = checkAuthRateLimit(rateKey, 8, 15 * 60 * 1000);
    if (!rl.allowed) {
      await logSecurityEvent(db, null, 'login_rate_limited', ip, `Rate limited for ${email}`);
      res.status(429).json({
        error: `Too many failed attempts. Please wait ${rl.retryAfterSeconds} seconds before trying again.`,
      });
      return;
    }

    const user = await db.get<UserRow>('SELECT * FROM users WHERE LOWER(email) = LOWER(?)', email);
    if (!user || !verifyPassword(parsed.data.password, user.password_hash, user.password_salt)) {
      await logSecurityEvent(db, user?.id || null, 'login_failed', ip, `Failed sign-in attempt for ${email}`);
      res.status(401).json({ error: 'Incorrect email or password.' });
      return;
    }

    resetAuthRateLimit(rateKey);
    const sessionId = await createSessionForUser(req, res, user.id, parsed.data.rememberMe);
    await logSecurityEvent(db, user.id, 'login_success', ip, 'Signed in successfully');
    res.json({ user: sanitizeUser(user), sessionId, persistence: getPersistenceMeta() });
  });

  app.post('/api/auth/logout', async (req, res) => {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (rawToken && typeof rawToken === 'string') {
      await db.run('DELETE FROM sessions WHERE token_hash = ?', hashToken(rawToken));
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.post('/api/auth/logout-all', requireAuth, async (req: AuthedRequest, res) => {
    await db.run('DELETE FROM sessions WHERE user_id = ?', req.user!.id);
    await logSecurityEvent(db, req.user!.id, 'logout_all', getClientIp(req), 'Signed out from all devices');
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: sanitizeUser(req.user!), sessionId: req.sessionId, persistence: getPersistenceMeta() });
  });

  app.get('/api/auth/sessions', requireAuth, async (req: AuthedRequest, res) => {
    const rows = await db.all<Record<string, unknown>>(
      'SELECT id, user_agent, ip, created_at, last_seen_at, expires_at FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC',
      req.user!.id,
    );
    res.json({
      sessions: rows.map((r) => ({
        id: r.id,
        userAgent: r.user_agent,
        ip: r.ip,
        createdAt: r.created_at,
        lastSeenAt: r.last_seen_at,
        expiresAt: r.expires_at,
        isCurrent: r.id === req.sessionId,
      })),
    });
  });

  app.delete('/api/auth/sessions/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    await db.run('DELETE FROM sessions WHERE id = ? AND user_id = ?', id, req.user!.id);
    if (id === req.sessionId) clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/security-events', requireAuth, async (req: AuthedRequest, res) => {
    const events = await db.all(
      'SELECT id, event_type, ip, details, created_at FROM security_events WHERE user_id = ? ORDER BY created_at DESC LIMIT 30',
      req.user!.id,
    );
    res.json({ events });
  });

  app.post('/api/auth/change-password', requireAuth, async (req: AuthedRequest, res) => {
    const schema = z.object({
      currentPassword: z.string().min(1),
      newPassword: z.string().min(8).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide current password and a new password (8+ chars).' });
      return;
    }
    if (!verifyPassword(parsed.data.currentPassword, req.user!.password_hash, req.user!.password_salt)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    const strength = evaluatePasswordStrength(parsed.data.newPassword);
    if (!strength.valid) {
      res.status(400).json({ error: 'New password is too weak. Mix letters, numbers, or symbols.' });
      return;
    }
    const { hash, salt } = hashPassword(parsed.data.newPassword);
    await db.run(
      'UPDATE users SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?',
      hash,
      salt,
      new Date().toISOString(),
      req.user!.id,
    );
    await db.run('DELETE FROM sessions WHERE user_id = ? AND id != ?', req.user!.id, req.sessionId!);
    await logSecurityEvent(db, req.user!.id, 'password_changed', getClientIp(req), 'Password updated; other sessions revoked');
    res.json({ ok: true });
  });

  app.delete('/api/auth/account', requireAuth, async (req: AuthedRequest, res) => {
    const password = String(req.body?.password || '');
    if (!verifyPassword(password, req.user!.password_hash, req.user!.password_salt)) {
      res.status(401).json({ error: 'Password confirmation failed.' });
      return;
    }
    await db.run('DELETE FROM users WHERE id = ?', req.user!.id);
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  // ---------------- PROFILE & PREFERENCES ----------------
  app.patch('/api/profile', requireAuth, async (req: AuthedRequest, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(80).optional(),
      collegeName: z.string().trim().max(120).optional(),
      currency: z.enum(CURRENCIES as [string, ...string[]]).optional(),
      monthlyStartDay: z.number().int().min(1).max(28).optional(),
      cycleMode: z.enum(['fixed_day', 'income_triggered']).optional(),
      lastCycleStartDate: z.string().regex(/^$|^\d{4}-\d{2}-\d{2}$/).optional(),
      theme: z.enum(['light', 'paper', 'dark']).optional(),
      accent: z.enum(['forest', 'slate', 'terracotta', 'ink']).optional(),
      fontSize: z.enum(['sm', 'md', 'lg', 'xl']).optional(),
      monthlyExpenseBudgetCents: nonNegCentsSchema.optional(),
      monthlySavingsTargetCents: nonNegCentsSchema.optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update.' });
      return;
    }
    const d = parsed.data;
    const u = req.user!;
    await db.run(
      `UPDATE users SET
        name = ?, college_name = ?, currency = ?, monthly_start_day = ?,
        cycle_mode = ?, last_cycle_start_date = ?,
        theme = ?, accent = ?, font_size = ?,
        monthly_expense_budget_cents = ?, monthly_savings_target_cents = ?, updated_at = ?
      WHERE id = ?`,
      d.name ?? u.name,
      d.collegeName ?? u.college_name,
      d.currency ?? u.currency,
      d.monthlyStartDay ?? Number(u.monthly_start_day),
      d.cycleMode ?? (u.cycle_mode || 'fixed_day'),
      d.lastCycleStartDate ?? String(u.last_cycle_start_date || ''),
      d.theme ?? u.theme,
      d.accent ?? u.accent,
      d.fontSize ?? u.font_size,
      d.monthlyExpenseBudgetCents ?? Number(u.monthly_expense_budget_cents || 0),
      d.monthlySavingsTargetCents ?? Number(u.monthly_savings_target_cents || 0),
      new Date().toISOString(),
      u.id,
    );
    const updated = (await db.get<UserRow>('SELECT * FROM users WHERE id = ?', u.id))!;
    res.json({ user: sanitizeUser(updated) });
  });

  // ---------------- ACCOUNTS ----------------
  app.get('/api/accounts', requireAuth, async (req: AuthedRequest, res) => {
    res.json(await getAccountsWithBalances(req.user!.id));
  });

  app.post('/api/accounts', requireAuth, async (req: AuthedRequest, res) => {
    const schema = z.object({
      name: z.string().trim().min(1).max(60),
      type: z.enum(['bank', 'cash', 'upi', 'wallet']),
      bankName: z.string().trim().max(80).optional().default(''),
      accountLast4: z.string().trim().max(4).optional().default(''),
      openingBalanceCents: nonNegCentsSchema.optional().default(0),
      isDefault: z.boolean().optional().default(false),
      role: z.enum(['income', 'expense', 'savings', 'general']).optional().default('general'),
      upiId: z.string().trim().max(100).optional().default(''),
      color: z.string().trim().max(20).optional().default('#1B5E48'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid account details.' });
      return;
    }
    const d = parsed.data;
    const id = createId('acc');
    if (d.isDefault) {
      await db.run('UPDATE accounts SET is_default = 0 WHERE user_id = ?', req.user!.id);
    }
    if (d.role !== 'general') {
      await db.run('UPDATE accounts SET role = ? WHERE user_id = ? AND role = ?', 'general', req.user!.id, d.role);
    }
    const countRow = await db.get<{ c: number | string }>('SELECT COUNT(*) as c FROM accounts WHERE user_id = ?', req.user!.id);
    await db.run(
      `INSERT INTO accounts (id, user_id, name, type, bank_name, account_last4, opening_balance_cents, is_default, role, upi_id, color, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      req.user!.id,
      d.name,
      d.type,
      d.bankName,
      d.accountLast4.replace(/\D/g, '').slice(-4),
      d.openingBalanceCents,
      d.isDefault ? 1 : 0,
      d.role,
      d.upiId,
      d.color,
      Number(countRow?.c || 0),
      new Date().toISOString(),
    );
    res.status(201).json(await getAccountsWithBalances(req.user!.id));
  });

  app.patch('/api/accounts/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const existing = await db.get<Record<string, unknown>>('SELECT * FROM accounts WHERE id = ? AND user_id = ?', id, req.user!.id);
    if (!existing) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    const schema = z.object({
      name: z.string().trim().min(1).max(60).optional(),
      type: z.enum(['bank', 'cash', 'upi', 'wallet']).optional(),
      bankName: z.string().trim().max(80).optional(),
      accountLast4: z.string().trim().max(4).optional(),
      openingBalanceCents: nonNegCentsSchema.optional(),
      isDefault: z.boolean().optional(),
      isArchived: z.boolean().optional(),
      role: z.enum(['income', 'expense', 'savings', 'general']).optional(),
      upiId: z.string().trim().max(100).optional(),
      color: z.string().trim().max(20).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid account update.' });
      return;
    }
    const d = parsed.data;
    if (d.isDefault) {
      await db.run('UPDATE accounts SET is_default = 0 WHERE user_id = ?', req.user!.id);
    }
    if (d.role && d.role !== 'general') {
      await db.run('UPDATE accounts SET role = ? WHERE user_id = ? AND role = ? AND id != ?', 'general', req.user!.id, d.role, id);
    }
    await db.run(
      `UPDATE accounts SET
        name = ?, type = ?, bank_name = ?, account_last4 = ?, opening_balance_cents = ?,
        is_default = ?, is_archived = ?, role = ?, upi_id = ?, color = ?
       WHERE id = ? AND user_id = ?`,
      d.name ?? String(existing.name),
      d.type ?? String(existing.type),
      d.bankName ?? String(existing.bank_name || ''),
      d.accountLast4 !== undefined ? d.accountLast4.replace(/\D/g, '').slice(-4) : String(existing.account_last4 || ''),
      d.openingBalanceCents ?? Number(existing.opening_balance_cents || 0),
      d.isDefault !== undefined ? (d.isDefault ? 1 : 0) : Number(existing.is_default || 0),
      d.isArchived !== undefined ? (d.isArchived ? 1 : 0) : Number(existing.is_archived || 0),
      d.role ?? String(existing.role || 'general'),
      d.upiId ?? String(existing.upi_id || ''),
      d.color ?? String(existing.color || '#1B5E48'),
      id,
      req.user!.id,
    );
    res.json(await getAccountsWithBalances(req.user!.id));
  });

  app.delete('/api/accounts/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const used = await db.get<{ c: number | string }>(
      'SELECT COUNT(*) as c FROM transactions WHERE user_id = ? AND (account_id = ? OR to_account_id = ?)',
      req.user!.id,
      id,
      id,
    );
    if (Number(used?.c || 0) > 0) {
      res.status(409).json({ error: 'This account has existing transactions. Archive it instead to preserve your history.' });
      return;
    }
    await db.run('DELETE FROM accounts WHERE id = ? AND user_id = ?', id, req.user!.id);
    res.json(await getAccountsWithBalances(req.user!.id));
  });

  // ---------------- CASHBOOKS ----------------
  async function getCashbooksWithStats(userId: string, typeFilter?: string) {
    const rows = typeFilter
      ? await db.all<Record<string, unknown>>('SELECT * FROM cashbooks WHERE user_id = ? AND type = ? ORDER BY created_at ASC', userId, typeFilter)
      : await db.all<Record<string, unknown>>(
          "SELECT * FROM cashbooks WHERE user_id = ? ORDER BY CASE type WHEN 'personal' THEN 0 ELSE 1 END, created_at ASC",
          userId,
        );

    const agg = await db.all<{ cashbook_id: string; type: string; total: number | string; cnt: number | string }>(
      `SELECT cashbook_id, type, SUM(amount_cents) as total, COUNT(*) as cnt
       FROM transactions
       WHERE user_id = ? AND type IN ('income', 'expense')
       GROUP BY cashbook_id, type`,
      userId,
    );

    const map = new Map<string, { income: number; expense: number; count: number }>();
    for (const r of agg) {
      const entry = map.get(r.cashbook_id) || { income: 0, expense: 0, count: 0 };
      if (r.type === 'income') entry.income += Number(r.total || 0);
      if (r.type === 'expense') entry.expense += Number(r.total || 0);
      entry.count += Number(r.cnt || 0);
      map.set(r.cashbook_id, entry);
    }

    return rows.map((cb) => {
      const id = String(cb.id);
      const st = map.get(id) || { income: 0, expense: 0, count: 0 };
      let members: string[] = [];
      try {
        members = JSON.parse(String(cb.members_json || '[]'));
      } catch {
        members = [];
      }
      return {
        id,
        name: String(cb.name),
        type: String(cb.type),
        description: String(cb.description || ''),
        budgetCents: Number(cb.budget_cents || 0),
        targetCents: Number(cb.target_cents || 0),
        includeInPersonal: Boolean(Number(cb.include_in_personal || 0)),
        members,
        isArchived: Boolean(Number(cb.is_archived || 0)),
        incomeCents: st.income,
        expenseCents: st.expense,
        balanceCents: st.income - st.expense,
        entryCount: st.count,
        createdAt: String(cb.created_at),
      };
    });
  }

  app.get('/api/cashbooks', requireAuth, async (req: AuthedRequest, res) => {
    const type =
      typeof req.query.type === 'string' && ['personal', 'project', 'team', 'business'].includes(req.query.type)
        ? req.query.type
        : undefined;
    res.json({ cashbooks: await getCashbooksWithStats(req.user!.id, type) });
  });

  app.post('/api/cashbooks', requireAuth, async (req: AuthedRequest, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(80),
      type: z.enum(['project', 'team', 'business']),
      description: z.string().trim().max(240).optional().default(''),
      budgetCents: nonNegCentsSchema.optional().default(0),
      targetCents: nonNegCentsSchema.optional().default(0),
      includeInPersonal: z.boolean().optional().default(false),
      members: z.array(z.string().trim().min(1).max(40)).max(50).optional().default([]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid cashbook details.' });
      return;
    }
    const d = parsed.data;
    const id = createId('cb');
    await db.run(
      `INSERT INTO cashbooks (id, user_id, name, type, description, budget_cents, target_cents, include_in_personal, members_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      req.user!.id,
      d.name,
      d.type,
      d.description,
      d.budgetCents,
      d.targetCents,
      d.includeInPersonal ? 1 : 0,
      JSON.stringify(d.members),
      new Date().toISOString(),
    );
    res.status(201).json({ id, cashbooks: await getCashbooksWithStats(req.user!.id) });
  });

  app.patch('/api/cashbooks/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const existing = await db.get<Record<string, unknown>>('SELECT * FROM cashbooks WHERE id = ? AND user_id = ?', id, req.user!.id);
    if (!existing) {
      res.status(404).json({ error: 'Cashbook not found.' });
      return;
    }
    const schema = z.object({
      name: z.string().trim().min(2).max(80).optional(),
      description: z.string().trim().max(240).optional(),
      budgetCents: nonNegCentsSchema.optional(),
      targetCents: nonNegCentsSchema.optional(),
      includeInPersonal: z.boolean().optional(),
      members: z.array(z.string().trim().min(1).max(40)).max(50).optional(),
      isArchived: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update.' });
      return;
    }
    const d = parsed.data;
    await db.run(
      `UPDATE cashbooks SET
        name = ?, description = ?, budget_cents = ?, target_cents = ?,
        include_in_personal = ?, members_json = ?, is_archived = ?
       WHERE id = ? AND user_id = ?`,
      d.name ?? String(existing.name),
      d.description ?? String(existing.description || ''),
      d.budgetCents ?? Number(existing.budget_cents || 0),
      d.targetCents ?? Number(existing.target_cents || 0),
      d.includeInPersonal !== undefined ? (d.includeInPersonal ? 1 : 0) : Number(existing.include_in_personal || 0),
      d.members !== undefined ? JSON.stringify(d.members) : String(existing.members_json || '[]'),
      d.isArchived !== undefined ? (d.isArchived ? 1 : 0) : Number(existing.is_archived || 0),
      id,
      req.user!.id,
    );
    res.json({ cashbooks: await getCashbooksWithStats(req.user!.id) });
  });

  app.delete('/api/cashbooks/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const cb = await db.get<{ type: string }>('SELECT type FROM cashbooks WHERE id = ? AND user_id = ?', id, req.user!.id);
    if (!cb) {
      res.status(404).json({ error: 'Cashbook not found.' });
      return;
    }
    if (cb.type === 'personal') {
      res.status(400).json({ error: 'Your default Personal Ledger cannot be deleted.' });
      return;
    }
    await db.run('DELETE FROM cashbooks WHERE id = ? AND user_id = ?', id, req.user!.id);
    res.json({ cashbooks: await getCashbooksWithStats(req.user!.id) });
  });

  // ---------------- CATEGORIES ----------------
  app.get('/api/categories', requireAuth, async (req: AuthedRequest, res) => {
    const categories = await db.all<Record<string, unknown>>(
      'SELECT id, type, name, icon, color, is_system, sort_order FROM categories WHERE user_id = ? ORDER BY type, sort_order, name',
      req.user!.id,
    );
    res.json({
      categories: categories.map((c) => ({
        id: String(c.id),
        type: String(c.type),
        name: String(c.name),
        icon: String(c.icon),
        color: String(c.color),
        isSystem: Boolean(Number(c.is_system || 0)),
        sortOrder: Number(c.sort_order),
      })),
    });
  });

  app.post('/api/categories', requireAuth, async (req: AuthedRequest, res) => {
    const schema = z.object({
      type: z.enum(['income', 'expense']),
      name: z.string().trim().min(1).max(40),
      color: z.string().trim().max(20).optional().default('#475569'),
      icon: z.string().trim().max(30).optional().default('tag'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid category.' });
      return;
    }
    const exists = await db.get(
      'SELECT id FROM categories WHERE user_id = ? AND type = ? AND LOWER(name) = LOWER(?)',
      req.user!.id,
      parsed.data.type,
      parsed.data.name,
    );
    if (exists) {
      res.status(409).json({ error: 'Category already exists.' });
      return;
    }
    const id = createId('cat');
    await db.run(
      `INSERT INTO categories (id, user_id, type, name, icon, color, is_system, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, 0, 99)`,
      id,
      req.user!.id,
      parsed.data.type,
      parsed.data.name,
      parsed.data.icon,
      parsed.data.color,
    );
    res.status(201).json({ id, name: parsed.data.name, type: parsed.data.type, color: parsed.data.color, icon: parsed.data.icon, isSystem: false });
  });

  app.delete('/api/categories/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const cat = await db.get<{ is_system: number }>('SELECT is_system FROM categories WHERE id = ? AND user_id = ?', id, req.user!.id);
    if (!cat) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }
    if (Number(cat.is_system || 0)) {
      res.status(400).json({ error: 'Default categories cannot be deleted.' });
      return;
    }
    await db.run('DELETE FROM categories WHERE id = ? AND user_id = ?', id, req.user!.id);
    res.json({ ok: true });
  });

  // ---------------- TRANSACTIONS ----------------
  function buildTxQuery(userId: string, query: Record<string, unknown>) {
    const clauses = ['t.user_id = ?'];
    const params: (string | number)[] = [userId];

    if (typeof query.cashbookId === 'string' && query.cashbookId) {
      clauses.push('t.cashbook_id = ?');
      params.push(query.cashbookId);
    }
    if (typeof query.accountId === 'string' && query.accountId) {
      clauses.push('(t.account_id = ? OR t.to_account_id = ?)');
      params.push(query.accountId, query.accountId);
    }
    if (typeof query.categoryId === 'string' && query.categoryId) {
      clauses.push('t.category_id = ?');
      params.push(query.categoryId);
    }
    if (typeof query.type === 'string' && ['income', 'expense', 'transfer'].includes(query.type)) {
      clauses.push('t.type = ?');
      params.push(query.type);
    }
    if (typeof query.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.startDate)) {
      clauses.push('t.tx_date >= ?');
      params.push(query.startDate);
    }
    if (typeof query.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.endDate)) {
      clauses.push('t.tx_date <= ?');
      params.push(query.endDate);
    }
    if (typeof query.search === 'string' && query.search.trim()) {
      const q = `%${query.search.trim().toLowerCase()}%`;
      clauses.push('(LOWER(t.title) LIKE ? OR LOWER(t.note) LIKE ? OR LOWER(t.category_name) LIKE ? OR LOWER(t.member_name) LIKE ?)');
      params.push(q, q, q, q);
    }
    return { where: clauses.join(' AND '), params };
  }

  function mapTxRow(r: Record<string, unknown>) {
    return {
      id: String(r.id),
      cashbookId: String(r.cashbook_id),
      cashbookName: String(r.cashbook_name || ''),
      cashbookType: String(r.cashbook_type || 'personal'),
      type: String(r.type),
      amountCents: Number(r.amount_cents),
      accountId: String(r.account_id),
      accountName: String(r.account_name || ''),
      accountType: String(r.account_type || ''),
      toAccountId: r.to_account_id ? String(r.to_account_id) : null,
      toAccountName: r.to_account_name ? String(r.to_account_name) : null,
      categoryId: r.category_id ? String(r.category_id) : null,
      categoryName: String(r.category_name || ''),
      categoryColor: String(r.category_color || '#64748B'),
      title: String(r.title),
      note: String(r.note || ''),
      txDate: String(r.tx_date),
      txTime: String(r.tx_time || '12:00'),
      memberName: String(r.member_name || ''),
      affectsBalance: Boolean(Number(r.affects_balance ?? 1)),
      createdAt: String(r.created_at),
    };
  }

  app.get('/api/transactions', requireAuth, async (req: AuthedRequest, res) => {
    const { where, params } = buildTxQuery(req.user!.id, req.query as Record<string, unknown>);
    const limit = Math.min(1000, Math.max(1, Number(req.query.limit || 250)));
    const offset = Math.max(0, Number(req.query.offset || 0));

    const rows = await db.all<Record<string, unknown>>(
      `SELECT t.*,
         a.name as account_name, a.type as account_type,
         ta.name as to_account_name,
         cb.name as cashbook_name, cb.type as cashbook_type,
         c.color as category_color
       FROM transactions t
       LEFT JOIN accounts a ON a.id = t.account_id
       LEFT JOIN accounts ta ON ta.id = t.to_account_id
       LEFT JOIN cashbooks cb ON cb.id = t.cashbook_id
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE ${where}
       ORDER BY t.tx_date DESC, t.tx_time DESC, t.created_at DESC
       LIMIT ? OFFSET ?`,
      ...params,
      limit,
      offset,
    );

    const summary = await db.get<{ income_cents: number | string; expense_cents: number | string; count: number | string }>(
      `SELECT
         COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount_cents ELSE 0 END), 0) as income_cents,
         COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount_cents ELSE 0 END), 0) as expense_cents,
         COUNT(*) as count
       FROM transactions t
       WHERE ${where}`,
      ...params,
    );

    res.json({
      transactions: rows.map(mapTxRow),
      summary: {
        incomeCents: Number(summary?.income_cents || 0),
        expenseCents: Number(summary?.expense_cents || 0),
        netCents: Number(summary?.income_cents || 0) - Number(summary?.expense_cents || 0),
        count: Number(summary?.count || 0),
      },
    });
  });

  app.get('/api/transactions/export.csv', requireAuth, async (req: AuthedRequest, res) => {
    const { where, params } = buildTxQuery(req.user!.id, req.query as Record<string, unknown>);
    const rows = await db.all<Record<string, unknown>>(
      `SELECT t.*, a.name as account_name, ta.name as to_account_name, cb.name as cashbook_name
       FROM transactions t
       LEFT JOIN accounts a ON a.id = t.account_id
       LEFT JOIN accounts ta ON ta.id = t.to_account_id
       LEFT JOIN cashbooks cb ON cb.id = t.cashbook_id
       WHERE ${where}
       ORDER BY t.tx_date ASC, t.tx_time ASC`,
      ...params,
    );

    const header = ['Date', 'Time', 'Type', 'Title', 'Category', 'Amount', 'Currency', 'Source Account', 'To Account', 'Cashbook', 'Member', 'Note'];
    const lines = [header.map(csvEscape).join(',')];
    for (const r of rows) {
      lines.push(
        [
          r.tx_date,
          r.tx_time,
          r.type,
          r.title,
          r.category_name,
          (Number(r.amount_cents) / 100).toFixed(2),
          req.user!.currency,
          r.account_name,
          r.to_account_name || '',
          r.cashbook_name,
          r.member_name || '',
          r.note || '',
        ]
          .map((v) => csvEscape(v as string | number | null | undefined))
          .join(','),
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="pocketbook-cashbook.csv"');
    res.send(lines.join('\r\n'));
  });

  const txSchema = z.object({
    cashbookId: z.string().min(1),
    type: z.enum(['income', 'expense', 'transfer']),
    amountCents: positiveCentsSchema,
    accountId: z.string().min(1),
    toAccountId: z.string().optional().nullable(),
    categoryId: z.string().optional().nullable(),
    categoryName: z.string().trim().max(40).optional(),
    title: z.string().trim().min(1, 'Enter a short description').max(100),
    note: z.string().trim().max(400).optional().default(''),
    txDate: isoDateSchema,
    txTime: z.string().regex(/^\d{2}:\d{2}$/).optional().default('12:00'),
    memberName: z.string().trim().max(60).optional().default(''),
    affectsBalance: z.boolean().optional().default(true),
  });

  app.post('/api/transactions', requireAuth, async (req: AuthedRequest, res) => {
    const parsed = txSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid transaction data.' });
      return;
    }
    const d = parsed.data;
    const cb = await db.get('SELECT id FROM cashbooks WHERE id = ? AND user_id = ?', d.cashbookId, req.user!.id);
    if (!cb) {
      res.status(400).json({ error: 'Selected cashbook does not exist.' });
      return;
    }
    const acc = await db.get('SELECT id FROM accounts WHERE id = ? AND user_id = ?', d.accountId, req.user!.id);
    if (!acc) {
      res.status(400).json({ error: 'Selected account does not exist.' });
      return;
    }
    let toAccountId: string | null = null;
    if (d.type === 'transfer') {
      if (!d.toAccountId || d.toAccountId === d.accountId) {
        res.status(400).json({ error: 'Select a different destination account for a transfer.' });
        return;
      }
      const toAcc = await db.get('SELECT id FROM accounts WHERE id = ? AND user_id = ?', d.toAccountId, req.user!.id);
      if (!toAcc) {
        res.status(400).json({ error: 'Destination account does not exist.' });
        return;
      }
      toAccountId = d.toAccountId;
    }

    let categoryId: string | null = null;
    let categoryName = d.type === 'transfer' ? 'Transfer' : d.categoryName || 'Others';
    if (d.type !== 'transfer' && d.categoryId) {
      const cat = await db.get<{ id: string; name: string }>('SELECT id, name FROM categories WHERE id = ? AND user_id = ?', d.categoryId, req.user!.id);
      if (cat) {
        categoryId = cat.id;
        categoryName = cat.name;
      }
    }

    const id = createId('tx');
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO transactions (
        id, user_id, cashbook_id, type, amount_cents, account_id, to_account_id,
        category_id, category_name, title, note, tx_date, tx_time, member_name, affects_balance, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      req.user!.id,
      d.cashbookId,
      d.type,
      d.amountCents,
      d.accountId,
      toAccountId,
      categoryId,
      categoryName,
      d.title,
      d.note,
      d.txDate,
      d.txTime,
      d.memberName,
      d.affectsBalance ? 1 : 0,
      now,
      now,
    );

    res.status(201).json({ id, accounts: await getAccountsWithBalances(req.user!.id) });
  });

  app.patch('/api/transactions/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const existing = await db.get<Record<string, unknown>>('SELECT * FROM transactions WHERE id = ? AND user_id = ?', id, req.user!.id);
    if (!existing) {
      res.status(404).json({ error: 'Transaction not found.' });
      return;
    }
    const parsed = txSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid transaction update.' });
      return;
    }
    const d = parsed.data;
    const type = d.type ?? String(existing.type);
    const accountId = d.accountId ?? String(existing.account_id);
    const acc = await db.get('SELECT id FROM accounts WHERE id = ? AND user_id = ?', accountId, req.user!.id);
    if (!acc) {
      res.status(400).json({ error: 'Account not found.' });
      return;
    }
    const cashbookId = d.cashbookId ?? String(existing.cashbook_id);
    const cb = await db.get('SELECT id FROM cashbooks WHERE id = ? AND user_id = ?', cashbookId, req.user!.id);
    if (!cb) {
      res.status(400).json({ error: 'Cashbook not found.' });
      return;
    }
    let categoryId = d.categoryId !== undefined ? d.categoryId : (existing.category_id as string | null);
    let categoryName = d.categoryName ?? String(existing.category_name || 'Others');
    if (type !== 'transfer' && d.categoryId) {
      const cat = await db.get<{ id: string; name: string }>('SELECT id, name FROM categories WHERE id = ? AND user_id = ?', d.categoryId, req.user!.id);
      if (cat) {
        categoryId = cat.id;
        categoryName = cat.name;
      }
    }
    if (type === 'transfer') {
      categoryId = null;
      categoryName = 'Transfer';
    }

    await db.run(
      `UPDATE transactions SET
        cashbook_id = ?, type = ?, amount_cents = ?, account_id = ?, to_account_id = ?,
        category_id = ?, category_name = ?, title = ?, note = ?, tx_date = ?, tx_time = ?,
        member_name = ?, affects_balance = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      cashbookId,
      type,
      d.amountCents ?? Number(existing.amount_cents),
      accountId,
      type === 'transfer' ? (d.toAccountId ?? (existing.to_account_id as string | null)) : null,
      categoryId,
      categoryName,
      d.title ?? String(existing.title),
      d.note ?? String(existing.note || ''),
      d.txDate ?? String(existing.tx_date),
      d.txTime ?? String(existing.tx_time || '12:00'),
      d.memberName ?? String(existing.member_name || ''),
      d.affectsBalance !== undefined ? (d.affectsBalance ? 1 : 0) : Number(existing.affects_balance ?? 1),
      new Date().toISOString(),
      id,
      req.user!.id,
    );
    res.json({ ok: true, accounts: await getAccountsWithBalances(req.user!.id) });
  });

  app.delete('/api/transactions/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    await db.run('DELETE FROM transactions WHERE id = ? AND user_id = ?', id, req.user!.id);
    res.json({ ok: true, accounts: await getAccountsWithBalances(req.user!.id) });
  });

  // ---------------- DASHBOARD + SMART STUDENT INSIGHTS ----------------
  app.get('/api/dashboard', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const cycleOffset = Number(req.query.cycleOffset || 0);
    const safeOffset = Number.isFinite(cycleOffset) ? Math.max(-36, Math.min(12, Math.trunc(cycleOffset))) : 0;
    const cycle = getActiveCycleForUser(user.cycle_mode, user.last_cycle_start_date, Number(user.monthly_start_day || 1), safeOffset);
    const accountData = await getAccountsWithBalances(user.id);

    const cycleTotals = await db.get<{ income_cents: number | string; expense_cents: number | string; tx_count: number | string }>(
      `SELECT
         COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount_cents ELSE 0 END), 0) as income_cents,
         COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount_cents ELSE 0 END), 0) as expense_cents,
         COUNT(*) as tx_count
       FROM transactions t
       JOIN cashbooks cb ON cb.id = t.cashbook_id
       WHERE t.user_id = ? AND cb.include_in_personal = 1 AND t.tx_date BETWEEN ? AND ?`,
      user.id,
      cycle.startDate,
      cycle.endDate,
    );

    const incomeCents = Number(cycleTotals?.income_cents || 0);
    const expenseCents = Number(cycleTotals?.expense_cents || 0);
    const cycleNetCents = incomeCents - expenseCents;
    const savingsRate = incomeCents > 0 ? Math.round(((incomeCents - expenseCents) / incomeCents) * 100) : 0;

    const monthlyBudgetCents = Number(user.monthly_expense_budget_cents || 0);
    const monthlySavingsTargetCents = Number(user.monthly_savings_target_cents || 0);

    const effectiveBudgetCents =
      monthlyBudgetCents > 0 ? monthlyBudgetCents : Math.max(0, incomeCents - monthlySavingsTargetCents);
    const budgetRemainingCents = effectiveBudgetCents - expenseCents;
    const safeToSpendPerDayCents =
      cycle.daysRemaining > 0 ? Math.max(0, Math.floor(budgetRemainingCents / cycle.daysRemaining)) : 0;

    const expenseBreakdown = await db.all<{
      category_id: string | null;
      category_name: string;
      color: string;
      total: number | string;
      count: number | string;
    }>(
      `SELECT MAX(t.category_id) as category_id, t.category_name, COALESCE(MAX(c.color), '#64748B') as color,
              SUM(t.amount_cents) as total, COUNT(*) as count
       FROM transactions t
       JOIN cashbooks cb ON cb.id = t.cashbook_id
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.user_id = ? AND cb.include_in_personal = 1 AND t.type = 'expense' AND t.tx_date BETWEEN ? AND ?
       GROUP BY t.category_name
       ORDER BY total DESC`,
      user.id,
      cycle.startDate,
      cycle.endDate,
    );

    const incomeBreakdown = await db.all<{
      category_id: string | null;
      category_name: string;
      color: string;
      total: number | string;
      count: number | string;
    }>(
      `SELECT MAX(t.category_id) as category_id, t.category_name, COALESCE(MAX(c.color), '#1B5E48') as color,
              SUM(t.amount_cents) as total, COUNT(*) as count
       FROM transactions t
       JOIN cashbooks cb ON cb.id = t.cashbook_id
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.user_id = ? AND cb.include_in_personal = 1 AND t.type = 'income' AND t.tx_date BETWEEN ? AND ?
       GROUP BY t.category_name
       ORDER BY total DESC`,
      user.id,
      cycle.startDate,
      cycle.endDate,
    );

    const dailyRows = await db.all<{ tx_date: string; income_cents: number | string; expense_cents: number | string }>(
      `SELECT t.tx_date,
         SUM(CASE WHEN t.type = 'income' THEN t.amount_cents ELSE 0 END) as income_cents,
         SUM(CASE WHEN t.type = 'expense' THEN t.amount_cents ELSE 0 END) as expense_cents
       FROM transactions t
       JOIN cashbooks cb ON cb.id = t.cashbook_id
       WHERE t.user_id = ? AND cb.include_in_personal = 1 AND t.tx_date BETWEEN ? AND ?
       GROUP BY t.tx_date
       ORDER BY t.tx_date ASC`,
      user.id,
      cycle.startDate,
      cycle.endDate,
    );

    const trendSeries = [];
    for (let i = 5; i >= 0; i--) {
      const c = getCycleForDate(todayIso(), Number(user.monthly_start_day || 1), safeOffset - i);
      const t = await db.get<{ inc: number | string; exp: number | string }>(
        `SELECT
           COALESCE(SUM(CASE WHEN tx.type = 'income' THEN tx.amount_cents ELSE 0 END), 0) as inc,
           COALESCE(SUM(CASE WHEN tx.type = 'expense' THEN tx.amount_cents ELSE 0 END), 0) as exp
         FROM transactions tx
         JOIN cashbooks cb ON cb.id = tx.cashbook_id
         WHERE tx.user_id = ? AND cb.include_in_personal = 1 AND tx.tx_date BETWEEN ? AND ?`,
        user.id,
        c.startDate,
        c.endDate,
      );
      trendSeries.push({
        cycleKey: c.cycleKey,
        label: c.label.split(' ')[0],
        fullLabel: c.label,
        incomeCents: Number(t?.inc || 0),
        expenseCents: Number(t?.exp || 0),
        netCents: Number(t?.inc || 0) - Number(t?.exp || 0),
      });
    }

    const catBudgets = await db.all<{ category_id: string; limit_cents: number | string; name: string; color: string }>(
      `SELECT b.category_id, b.limit_cents, c.name, c.color
       FROM category_budgets b
       JOIN categories c ON c.id = b.category_id
       WHERE b.user_id = ? AND b.limit_cents > 0`,
      user.id,
    );

    const spentByCatId = new Map<string, number>();
    for (const row of expenseBreakdown) {
      if (row.category_id) spentByCatId.set(row.category_id, Number(row.total || 0));
    }

    const recentRows = await db.all<Record<string, unknown>>(
      `SELECT t.*, a.name as account_name, a.type as account_type, ta.name as to_account_name,
         cb.name as cashbook_name, cb.type as cashbook_type, c.color as category_color
       FROM transactions t
       LEFT JOIN accounts a ON a.id = t.account_id
       LEFT JOIN accounts ta ON ta.id = t.to_account_id
       LEFT JOIN cashbooks cb ON cb.id = t.cashbook_id
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.user_id = ?
       ORDER BY t.tx_date DESC, t.tx_time DESC, t.created_at DESC
       LIMIT 8`,
      user.id,
    );

    const goals = await db.all<Record<string, unknown>>(
      'SELECT id, name, target_cents, saved_cents, deadline_date, color, is_completed FROM savings_goals WHERE user_id = ? ORDER BY is_completed ASC, created_at DESC LIMIT 4',
      user.id,
    );

    const splitsAgg = await db.get<{ owed_to_me: number | string; i_owe: number | string }>(
      `SELECT
         COALESCE(SUM(CASE WHEN direction = 'owed_to_me' AND status = 'open' THEN amount_cents ELSE 0 END), 0) as owed_to_me,
         COALESCE(SUM(CASE WHEN direction = 'i_owe' AND status = 'open' THEN amount_cents ELSE 0 END), 0) as i_owe
       FROM splits WHERE user_id = ?`,
      user.id,
    );

    const cashbooks = await getCashbooksWithStats(user.id);

    // Smart College Student Insights
    const avgDailySpendCents = cycle.daysElapsed > 0 ? Math.round(expenseCents / cycle.daysElapsed) : 0;
    const projectedSpendCents = avgDailySpendCents * cycle.daysTotal;
    const projectedMonthEndBalanceCents = accountData.totalBalanceCents - avgDailySpendCents * Math.max(0, cycle.daysRemaining);
    const runwayDays = avgDailySpendCents > 0 ? Math.floor(accountData.totalBalanceCents / avgDailySpendCents) : null;
    const topCategory = expenseBreakdown[0]
      ? {
          name: expenseBreakdown[0].category_name,
          amountCents: Number(expenseBreakdown[0].total),
          sharePct: expenseCents > 0 ? Math.round((Number(expenseBreakdown[0].total) / expenseCents) * 100) : 0,
        }
      : null;

    res.json({
      cycle,
      persistence: getPersistenceMeta(),
      kpis: {
        incomeCents,
        expenseCents,
        cycleNetCents,
        balanceCents: accountData.totalBalanceCents,
        bankTotalCents: accountData.bankTotalCents,
        cashTotalCents: accountData.cashTotalCents,
        savingsRate,
        txCount: Number(cycleTotals?.tx_count || 0),
        monthlyExpenseBudgetCents: monthlyBudgetCents,
        monthlySavingsTargetCents,
        budgetRemainingCents,
        safeToSpendPerDayCents,
      },
      insights: {
        avgDailySpendCents,
        projectedSpendCents,
        projectedMonthEndBalanceCents,
        runwayDays,
        topCategory,
        healthMood:
          monthlyBudgetCents > 0 && expenseCents > monthlyBudgetCents
            ? 'alert'
            : savingsRate >= 30 && incomeCents > 0
              ? 'great'
              : expenseCents > incomeCents && incomeCents > 0
                ? 'caution'
                : 'steady',
      },
      accounts: accountData.accounts,
      expenseBreakdown: expenseBreakdown.map((r) => ({
        categoryId: r.category_id,
        name: r.category_name,
        color: r.color,
        amountCents: Number(r.total),
        count: Number(r.count),
      })),
      incomeBreakdown: incomeBreakdown.map((r) => ({
        categoryId: r.category_id,
        name: r.category_name,
        color: r.color,
        amountCents: Number(r.total),
        count: Number(r.count),
      })),
      dailySeries: dailyRows.map((r) => ({
        date: r.tx_date,
        incomeCents: Number(r.income_cents),
        expenseCents: Number(r.expense_cents),
      })),
      trendSeries,
      categoryBudgets: catBudgets.map((b) => ({
        categoryId: b.category_id,
        name: b.name,
        color: b.color,
        limitCents: Number(b.limit_cents),
        spentCents: spentByCatId.get(b.category_id) || 0,
      })),
      recentTransactions: recentRows.map(mapTxRow),
      goals: goals.map((g) => ({
        id: String(g.id),
        name: String(g.name),
        target_cents: Number(g.target_cents),
        saved_cents: Number(g.saved_cents),
        deadline_date: String(g.deadline_date || ''),
        color: String(g.color || '#1B5E48'),
        is_completed: Number(g.is_completed || 0),
      })),
      splitsSummary: {
        owedToMeCents: Number(splitsAgg?.owed_to_me || 0),
        iOweCents: Number(splitsAgg?.i_owe || 0),
      },
      cashbooks,
    });
  });

  // ---------------- BUDGETS ----------------
  app.get('/api/budgets', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const cycle = getActiveCycleForUser(user.cycle_mode, user.last_cycle_start_date, Number(user.monthly_start_day || 1), 0);
    const categories = await db.all<{ id: string; name: string; color: string; icon: string }>(
      "SELECT id, name, color, icon FROM categories WHERE user_id = ? AND type = 'expense' ORDER BY sort_order, name",
      user.id,
    );

    const limits = await db.all<{ category_id: string; limit_cents: number | string }>(
      'SELECT category_id, limit_cents FROM category_budgets WHERE user_id = ?',
      user.id,
    );
    const limitMap = new Map(limits.map((l) => [l.category_id, Number(l.limit_cents)]));

    const spent = await db.all<{ category_id: string; total: number | string }>(
      `SELECT t.category_id, SUM(t.amount_cents) as total
       FROM transactions t
       JOIN cashbooks cb ON cb.id = t.cashbook_id
       WHERE t.user_id = ? AND cb.include_in_personal = 1 AND t.type = 'expense' AND t.tx_date BETWEEN ? AND ?
       GROUP BY t.category_id`,
      user.id,
      cycle.startDate,
      cycle.endDate,
    );
    const spentMap = new Map(spent.map((s) => [s.category_id, Number(s.total)]));

    const totals = await db.get<{ inc: number | string; exp: number | string }>(
      `SELECT
         COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount_cents ELSE 0 END), 0) as inc,
         COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount_cents ELSE 0 END), 0) as exp
       FROM transactions t
       JOIN cashbooks cb ON cb.id = t.cashbook_id
       WHERE t.user_id = ? AND cb.include_in_personal = 1 AND t.tx_date BETWEEN ? AND ?`,
      user.id,
      cycle.startDate,
      cycle.endDate,
    );

    res.json({
      cycle,
      monthlyExpenseBudgetCents: Number(user.monthly_expense_budget_cents || 0),
      monthlySavingsTargetCents: Number(user.monthly_savings_target_cents || 0),
      actualIncomeCents: Number(totals?.inc || 0),
      actualExpenseCents: Number(totals?.exp || 0),
      actualSavingsCents: Math.max(0, Number(totals?.inc || 0) - Number(totals?.exp || 0)),
      categoryBudgets: categories.map((c) => ({
        categoryId: c.id,
        name: c.name,
        color: c.color,
        limitCents: limitMap.get(c.id) || 0,
        spentCents: spentMap.get(c.id) || 0,
      })),
    });
  });

  app.put('/api/budgets', requireAuth, async (req: AuthedRequest, res) => {
    const schema = z.object({
      monthlyExpenseBudgetCents: nonNegCentsSchema.optional(),
      monthlySavingsTargetCents: nonNegCentsSchema.optional(),
      categories: z
        .array(z.object({ categoryId: z.string().min(1), limitCents: nonNegCentsSchema }))
        .optional()
        .default([]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid budget settings.' });
      return;
    }
    const now = new Date().toISOString();
    if (parsed.data.monthlyExpenseBudgetCents !== undefined || parsed.data.monthlySavingsTargetCents !== undefined) {
      await db.run(
        `UPDATE users SET
          monthly_expense_budget_cents = COALESCE(?, monthly_expense_budget_cents),
          monthly_savings_target_cents = COALESCE(?, monthly_savings_target_cents),
          updated_at = ?
         WHERE id = ?`,
        parsed.data.monthlyExpenseBudgetCents ?? null,
        parsed.data.monthlySavingsTargetCents ?? null,
        now,
        req.user!.id,
      );
    }

    for (const item of parsed.data.categories) {
      const cat = await db.get('SELECT id FROM categories WHERE id = ? AND user_id = ?', item.categoryId, req.user!.id);
      if (cat) {
        await db.run(
          `INSERT INTO category_budgets (id, user_id, category_id, limit_cents, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (user_id, category_id) DO UPDATE SET limit_cents = EXCLUDED.limit_cents, updated_at = EXCLUDED.updated_at`,
          createId('bgt'),
          req.user!.id,
          item.categoryId,
          item.limitCents,
          now,
        );
      }
    }
    res.json({ ok: true });
  });

  // ---------------- SAVINGS GOALS ----------------
  app.get('/api/goals', requireAuth, async (req: AuthedRequest, res) => {
    const goals = await db.all<Record<string, unknown>>(
      'SELECT * FROM savings_goals WHERE user_id = ? ORDER BY is_completed ASC, created_at DESC',
      req.user!.id,
    );
    const contribs = await db.all<Record<string, unknown>>(
      `SELECT sc.*, a.name as account_name
       FROM savings_contributions sc
       LEFT JOIN accounts a ON a.id = sc.account_id
       WHERE sc.user_id = ?
       ORDER BY sc.tx_date DESC, sc.created_at DESC`,
      req.user!.id,
    );

    res.json({
      goals: goals.map((g) => ({
        id: String(g.id),
        name: String(g.name),
        targetCents: Number(g.target_cents),
        savedCents: Number(g.saved_cents),
        deadlineDate: String(g.deadline_date || ''),
        color: String(g.color || '#1B5E48'),
        note: String(g.note || ''),
        isCompleted: Boolean(Number(g.is_completed || 0)),
        createdAt: String(g.created_at),
        contributions: contribs
          .filter((c) => c.goal_id === g.id)
          .map((c) => ({
            id: String(c.id),
            amountCents: Number(c.amount_cents),
            txDate: String(c.tx_date),
            note: String(c.note || ''),
            accountName: c.account_name ? String(c.account_name) : null,
          })),
      })),
    });
  });

  app.post('/api/goals', requireAuth, async (req: AuthedRequest, res) => {
    const schema = z.object({
      name: z.string().trim().min(1).max(60),
      targetCents: positiveCentsSchema,
      savedCents: nonNegCentsSchema.optional().default(0),
      deadlineDate: z.string().optional().default(''),
      color: z.string().optional().default('#1B5E48'),
      note: z.string().trim().max(200).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid savings goal.' });
      return;
    }
    const d = parsed.data;
    const id = createId('gol');
    await db.run(
      `INSERT INTO savings_goals (id, user_id, name, target_cents, saved_cents, deadline_date, color, note, is_completed, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      req.user!.id,
      d.name,
      d.targetCents,
      d.savedCents,
      d.deadlineDate,
      d.color,
      d.note,
      d.savedCents >= d.targetCents ? 1 : 0,
      new Date().toISOString(),
    );
    res.status(201).json({ id });
  });

  app.post('/api/goals/:id/contribute', requireAuth, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const goal = await db.get<Record<string, unknown>>('SELECT * FROM savings_goals WHERE id = ? AND user_id = ?', id, req.user!.id);
    if (!goal) {
      res.status(404).json({ error: 'Savings goal not found.' });
      return;
    }
    const schema = z.object({
      amountCents: positiveCentsSchema,
      accountId: z.string().optional().nullable(),
      txDate: isoDateSchema.optional().default(todayIso()),
      note: z.string().trim().max(180).optional().default(''),
      addToTracker: z.boolean().optional().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid contribution.' });
      return;
    }
    const d = parsed.data;
    const now = new Date().toISOString();
    const newSaved = Number(goal.saved_cents) + d.amountCents;
    const isCompleted = newSaved >= Number(goal.target_cents) ? 1 : 0;

    await db.transaction(async (tx) => {
      await tx.run(
        'INSERT INTO savings_contributions (id, user_id, goal_id, account_id, amount_cents, tx_date, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        createId('sc'),
        req.user!.id,
        id,
        d.accountId || null,
        d.amountCents,
        d.txDate,
        d.note,
        now,
      );
      await tx.run('UPDATE savings_goals SET saved_cents = ?, is_completed = ? WHERE id = ? AND user_id = ?', newSaved, isCompleted, id, req.user!.id);

      if (d.addToTracker && d.accountId) {
        const cb = await tx.get<{ id: string }>("SELECT id FROM cashbooks WHERE user_id = ? AND type = 'personal' LIMIT 1", req.user!.id);
        const cat = await tx.get<{ id: string; name: string }>(
          "SELECT id, name FROM categories WHERE user_id = ? AND type = 'income' AND name = 'Savings' LIMIT 1",
          req.user!.id,
        );
        const acc = await tx.get('SELECT id FROM accounts WHERE id = ? AND user_id = ?', d.accountId, req.user!.id);
        if (cb && acc) {
          await tx.run(
            `INSERT INTO transactions (
              id, user_id, cashbook_id, type, amount_cents, account_id, category_id, category_name,
              title, note, tx_date, tx_time, affects_balance, created_at, updated_at
            ) VALUES (?, ?, ?, 'income', ?, ?, ?, ?, ?, ?, ?, '12:00', 1, ?, ?)`,
            createId('tx'),
            req.user!.id,
            cb.id,
            d.amountCents,
            d.accountId,
            cat?.id || null,
            cat?.name || 'Savings',
            `Saved: ${String(goal.name)}`,
            d.note || 'Added from savings goal tracker',
            d.txDate,
            now,
            now,
          );
        }
      }
    });

    res.status(201).json({ ok: true, savedCents: newSaved, isCompleted: Boolean(isCompleted) });
  });

  app.delete('/api/goals/:id', requireAuth, async (req: AuthedRequest, res) => {
    await db.run('DELETE FROM savings_goals WHERE id = ? AND user_id = ?', String(req.params.id), req.user!.id);
    res.json({ ok: true });
  });

  // ---------------- SPLITS & IOUs ----------------
  app.get('/api/splits', requireAuth, async (req: AuthedRequest, res) => {
    const rows = await db.all<Record<string, unknown>>(
      "SELECT * FROM splits WHERE user_id = ? ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, tx_date DESC, created_at DESC",
      req.user!.id,
    );
    res.json({
      splits: rows.map((r) => ({
        id: String(r.id),
        direction: String(r.direction),
        personName: String(r.person_name),
        title: String(r.title),
        amountCents: Number(r.amount_cents),
        txDate: String(r.tx_date),
        dueDate: String(r.due_date || ''),
        status: String(r.status),
        settledAt: r.settled_at ? String(r.settled_at) : null,
        note: String(r.note || ''),
      })),
    });
  });

  app.post('/api/splits', requireAuth, async (req: AuthedRequest, res) => {
    const schema = z.object({
      direction: z.enum(['owed_to_me', 'i_owe']),
      personName: z.string().trim().min(1).max(60),
      title: z.string().trim().min(1).max(100),
      amountCents: positiveCentsSchema,
      txDate: isoDateSchema.default(todayIso()),
      dueDate: z.string().optional().default(''),
      note: z.string().trim().max(200).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid split entry.' });
      return;
    }
    const d = parsed.data;
    const id = createId('spl');
    await db.run(
      `INSERT INTO splits (id, user_id, direction, person_name, title, amount_cents, tx_date, due_date, status, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
      id,
      req.user!.id,
      d.direction,
      d.personName,
      d.title,
      d.amountCents,
      d.txDate,
      d.dueDate,
      d.note,
      new Date().toISOString(),
    );
    res.status(201).json({ id });
  });

  app.patch('/api/splits/:id', requireAuth, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const existing = await db.get<Record<string, unknown>>('SELECT * FROM splits WHERE id = ? AND user_id = ?', id, req.user!.id);
    if (!existing) {
      res.status(404).json({ error: 'Split entry not found.' });
      return;
    }
    const status = req.body?.status === 'settled' ? 'settled' : 'open';
    const settledAt = status === 'settled' ? new Date().toISOString() : null;
    await db.run('UPDATE splits SET status = ?, settled_at = ? WHERE id = ? AND user_id = ?', status, settledAt, id, req.user!.id);

    if (status === 'settled' && req.body?.recordTransaction && typeof req.body?.accountId === 'string') {
      const cb = await db.get<{ id: string }>("SELECT id FROM cashbooks WHERE user_id = ? AND type = 'personal' LIMIT 1", req.user!.id);
      const acc = await db.get('SELECT id FROM accounts WHERE id = ? AND user_id = ?', req.body.accountId, req.user!.id);
      if (cb && acc) {
        const txType = existing.direction === 'owed_to_me' ? 'income' : 'expense';
        const catName = existing.direction === 'owed_to_me' ? 'Friends' : 'Social';
        const cat = await db.get<{ id: string }>(
          'SELECT id FROM categories WHERE user_id = ? AND type = ? AND name = ? LIMIT 1',
          req.user!.id,
          txType,
          catName,
        );
        const now = new Date().toISOString();
        await db.run(
          `INSERT INTO transactions (
            id, user_id, cashbook_id, type, amount_cents, account_id, category_id, category_name,
            title, note, tx_date, tx_time, affects_balance, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '12:00', 1, ?, ?)`,
          createId('tx'),
          req.user!.id,
          cb.id,
          txType,
          Number(existing.amount_cents),
          req.body.accountId,
          cat?.id || null,
          catName,
          `Settled: ${String(existing.person_name)} (${String(existing.title)})`,
          String(existing.note || ''),
          todayIso(),
          now,
          now,
        );
      }
    }
    res.json({ ok: true });
  });

  app.delete('/api/splits/:id', requireAuth, async (req: AuthedRequest, res) => {
    await db.run('DELETE FROM splits WHERE id = ? AND user_id = ?', String(req.params.id), req.user!.id);
    res.json({ ok: true });
  });

  // ---------------- RECURRING RULES ----------------
  app.get('/api/recurring', requireAuth, async (req: AuthedRequest, res) => {
    const cycle = getCycleForDate(todayIso(), Number(req.user!.monthly_start_day || 1), 0);
    const rows = await db.all<Record<string, unknown>>(
      `SELECT r.*, a.name as account_name, c.name as category_name, c.color as category_color, cb.name as cashbook_name
       FROM recurring_rules r
       LEFT JOIN accounts a ON a.id = r.account_id
       LEFT JOIN categories c ON c.id = r.category_id
       LEFT JOIN cashbooks cb ON cb.id = r.cashbook_id
       WHERE r.user_id = ?
       ORDER BY r.active DESC, r.day_of_month ASC`,
      req.user!.id,
    );

    res.json({
      currentCycleKey: cycle.cycleKey,
      rules: rows.map((r) => ({
        id: String(r.id),
        cashbookId: String(r.cashbook_id),
        cashbookName: String(r.cashbook_name || ''),
        type: String(r.type),
        title: String(r.title),
        amountCents: Number(r.amount_cents),
        accountId: String(r.account_id),
        accountName: String(r.account_name || ''),
        categoryId: r.category_id ? String(r.category_id) : null,
        categoryName: String(r.category_name || 'Others'),
        categoryColor: String(r.category_color || '#64748B'),
        dayOfMonth: Number(r.day_of_month),
        active: Boolean(Number(r.active || 0)),
        lastLoggedCycle: String(r.last_logged_cycle || ''),
        loggedThisCycle: String(r.last_logged_cycle || '') === cycle.cycleKey,
        note: String(r.note || ''),
      })),
    });
  });

  app.post('/api/recurring', requireAuth, async (req: AuthedRequest, res) => {
    const schema = z.object({
      cashbookId: z.string().min(1),
      type: z.enum(['income', 'expense']),
      title: z.string().trim().min(1).max(80),
      amountCents: positiveCentsSchema,
      accountId: z.string().min(1),
      categoryId: z.string().optional().nullable(),
      dayOfMonth: z.number().int().min(1).max(28).default(1),
      note: z.string().trim().max(200).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid recurring entry.' });
      return;
    }
    const d = parsed.data;
    const id = createId('rec');
    await db.run(
      `INSERT INTO recurring_rules (id, user_id, cashbook_id, type, title, amount_cents, account_id, category_id, day_of_month, active, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      id,
      req.user!.id,
      d.cashbookId,
      d.type,
      d.title,
      d.amountCents,
      d.accountId,
      d.categoryId || null,
      d.dayOfMonth,
      d.note,
      new Date().toISOString(),
    );
    res.status(201).json({ id });
  });

  app.post('/api/recurring/:id/log', requireAuth, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const rule = await db.get<Record<string, unknown>>('SELECT * FROM recurring_rules WHERE id = ? AND user_id = ?', id, req.user!.id);
    if (!rule) {
      res.status(404).json({ error: 'Recurring rule not found.' });
      return;
    }
    const cycle = getCycleForDate(todayIso(), Number(req.user!.monthly_start_day || 1), 0);
    const cat = rule.category_id
      ? await db.get<{ name: string }>('SELECT name FROM categories WHERE id = ?', String(rule.category_id))
      : undefined;
    const now = new Date().toISOString();
    const txId = createId('tx');
    await db.run(
      `INSERT INTO transactions (
        id, user_id, cashbook_id, type, amount_cents, account_id, category_id, category_name,
        title, note, tx_date, tx_time, affects_balance, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '09:00', 1, ?, ?)`,
      txId,
      req.user!.id,
      String(rule.cashbook_id),
      String(rule.type),
      Number(rule.amount_cents),
      String(rule.account_id),
      rule.category_id ? String(rule.category_id) : null,
      cat?.name || 'Others',
      String(rule.title),
      String(rule.note || 'Logged from recurring schedule'),
      todayIso(),
      now,
      now,
    );
    await db.run('UPDATE recurring_rules SET last_logged_cycle = ? WHERE id = ? AND user_id = ?', cycle.cycleKey, id, req.user!.id);
    res.status(201).json({ ok: true, transactionId: txId });
  });

  app.delete('/api/recurring/:id', requireAuth, async (req: AuthedRequest, res) => {
    await db.run('DELETE FROM recurring_rules WHERE id = ? AND user_id = ?', String(req.params.id), req.user!.id);
    res.json({ ok: true });
  });

  // ---------------- MONEY FLOW (Income Hub → Expense + PhonePe Savings Vault) ----------------
  app.get('/api/money-flow/summary', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const cycle = getActiveCycleForUser(user.cycle_mode, user.last_cycle_start_date, Number(user.monthly_start_day || 1), 0);
    const accountData = await getAccountsWithBalances(user.id);
    const active = accountData.accounts.filter((a) => !a.isArchived);

    const incomeAccount = active.find((a) => a.role === 'income') || active.find((a) => a.isDefault) || active[0] || null;
    const expenseAccount = active.find((a) => a.role === 'expense') || active.find((a) => a.id !== incomeAccount?.id && a.type === 'bank') || null;
    const savingsAccount = active.find((a) => a.role === 'savings') || active.find((a) => a.type === 'wallet' && a.id !== incomeAccount?.id && a.id !== expenseAccount?.id) || null;

    const cycleTotals = await db.get<{ inc: number | string; exp: number | string }>(
      `SELECT
         COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount_cents ELSE 0 END), 0) as inc,
         COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount_cents ELSE 0 END), 0) as exp
       FROM transactions t
       JOIN cashbooks cb ON cb.id = t.cashbook_id
       WHERE t.user_id = ? AND cb.include_in_personal = 1 AND t.tx_date BETWEEN ? AND ?`,
      user.id,
      cycle.startDate,
      cycle.endDate,
    );

    const draws = await db.all<Record<string, unknown>>(
      `SELECT d.*, sa.name as savings_name, ea.name as expense_name
       FROM emergency_draws d
       LEFT JOIN accounts sa ON sa.id = d.savings_account_id
       LEFT JOIN accounts ea ON ea.id = d.expense_account_id
       WHERE d.user_id = ?
       ORDER BY d.created_at DESC
       LIMIT 20`,
      user.id,
    );

    const strictBudgetCents = Number(user.monthly_expense_budget_cents || 0);
    const spentCents = Number(cycleTotals?.exp || 0);

    const lastActionRow = await db.get<Record<string, unknown>>(
      'SELECT id, action_type, label, created_at FROM money_flow_actions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1',
      user.id,
    );
    const undoCountRow = await db.get<{ c: number | string }>(
      'SELECT COUNT(*) as c FROM money_flow_actions WHERE user_id = ?',
      user.id,
    );

    res.json({
      cycle,
      cycleMode: user.cycle_mode === 'income_triggered' ? 'income_triggered' : 'fixed_day',
      lastCycleStartDate: String(user.last_cycle_start_date || ''),
      incomeAccount,
      expenseAccount,
      savingsAccount,
      accounts: active,
      strictBudgetCents,
      savingsTargetCents: Number(user.monthly_savings_target_cents || 0),
      cycleIncomeCents: Number(cycleTotals?.inc || 0),
      cycleExpenseCents: spentCents,
      budgetRemainingCents: strictBudgetCents - spentCents,
      totalBalanceCents: accountData.totalBalanceCents,
      lastAction: lastActionRow
        ? {
            id: String(lastActionRow.id),
            actionType: String(lastActionRow.action_type),
            label: String(lastActionRow.label),
            createdAt: String(lastActionRow.created_at),
          }
        : null,
      undoCount: Number(undoCountRow?.c || 0),
      emergencyDraws: draws.map((d) => ({
        id: String(d.id),
        amountCents: Number(d.amount_cents),
        reason: String(d.reason),
        previousBudgetCents: Number(d.previous_budget_cents),
        newBudgetCents: Number(d.new_budget_cents),
        savingsName: String(d.savings_name || 'Savings Vault'),
        expenseName: String(d.expense_name || 'Expense Account'),
        txDate: String(d.tx_date),
        createdAt: String(d.created_at),
      })),
    });
  });

  app.post('/api/money-flow/start-cycle', requireAuth, async (req: AuthedRequest, res) => {
    const startDate = typeof req.body?.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.startDate)
      ? req.body.startDate
      : todayIso();
    const prev = req.user!;
    const now = new Date().toISOString();
    await db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO money_flow_actions (
          id, user_id, action_type, label, created_tx_ids_json,
          prev_budget_cents, prev_savings_target_cents, prev_cycle_mode, prev_last_cycle_start_date, created_at
        ) VALUES (?, ?, 'start_cycle', ?, '[]', ?, ?, ?, ?, ?)`,
        createId('mfa'),
        prev.id,
        `Started new cycle (${startDate})`,
        Number(prev.monthly_expense_budget_cents || 0),
        Number(prev.monthly_savings_target_cents || 0),
        prev.cycle_mode || 'fixed_day',
        String(prev.last_cycle_start_date || ''),
        now,
      );
      await tx.run(
        "UPDATE users SET cycle_mode = 'income_triggered', last_cycle_start_date = ?, updated_at = ? WHERE id = ?",
        startDate,
        now,
        prev.id,
      );
    });
    const updated = (await db.get<UserRow>('SELECT * FROM users WHERE id = ?', req.user!.id))!;
    res.json({ user: sanitizeUser(updated), cycle: getActiveCycleForUser('income_triggered', startDate, Number(updated.monthly_start_day || 1), 0) });
  });

  app.post('/api/money-flow/distribute', requireAuth, async (req: AuthedRequest, res) => {
    const schema = z.object({
      incomeAccountId: z.string().min(1),
      expenseAccountId: z.string().optional().nullable(),
      savingsAccountId: z.string().optional().nullable(),
      expenseAmountCents: nonNegCentsSchema.default(0),
      savingsAmountCents: nonNegCentsSchema.default(0),
      setStrictBudget: z.boolean().optional().default(true),
      startNewCycle: z.boolean().optional().default(false),
      recordIncomeCents: nonNegCentsSchema.optional().default(0),
      incomeTitle: z.string().trim().max(100).optional().default('Income Received'),
      txDate: isoDateSchema.default(todayIso()),
      note: z.string().trim().max(240).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid distribution details.' });
      return;
    }
    const d = parsed.data;
    if (d.expenseAmountCents <= 0 && d.savingsAmountCents <= 0 && d.recordIncomeCents <= 0) {
      res.status(400).json({ error: 'Enter an expense budget or savings amount to distribute.' });
      return;
    }

    const incAcc = await db.get<Record<string, unknown>>('SELECT * FROM accounts WHERE id = ? AND user_id = ?', d.incomeAccountId, req.user!.id);
    if (!incAcc) {
      res.status(400).json({ error: 'Primary Income Account not found.' });
      return;
    }
    const cb = await db.get<{ id: string }>("SELECT id FROM cashbooks WHERE user_id = ? AND type = 'personal' LIMIT 1", req.user!.id);
    if (!cb) {
      res.status(400).json({ error: 'Personal ledger not found.' });
      return;
    }

    const expAcc = d.expenseAccountId
      ? await db.get<Record<string, unknown>>('SELECT * FROM accounts WHERE id = ? AND user_id = ?', d.expenseAccountId, req.user!.id)
      : undefined;
    const savAcc = d.savingsAccountId
      ? await db.get<Record<string, unknown>>('SELECT * FROM accounts WHERE id = ? AND user_id = ?', d.savingsAccountId, req.user!.id)
      : undefined;

    if (d.expenseAmountCents > 0 && (!expAcc || expAcc.id === incAcc.id)) {
      res.status(400).json({ error: 'Select a separate Secondary Expense Account for spending transfer.' });
      return;
    }
    if (d.savingsAmountCents > 0 && (!savAcc || savAcc.id === incAcc.id)) {
      res.status(400).json({ error: 'Select a separate Savings Wallet (e.g. PhonePe Wallet) for savings.' });
      return;
    }

    const now = new Date().toISOString();
    const prev = req.user!;
    const createdTxIds: string[] = [];
    const transfers: Array<{ label: string; toAccountName: string; upiId: string; amountCents: number; note: string }> = [];

    await db.transaction(async (tx) => {
      // Optional: also log the incoming money right into Primary Account
      if (d.recordIncomeCents > 0) {
        const cat = await tx.get<{ id: string; name: string }>(
          "SELECT id, name FROM categories WHERE user_id = ? AND type = 'income' AND name IN ('Monthly Amt', 'Pocket Money', 'Family') LIMIT 1",
          req.user!.id,
        );
        const incTxId = createId('tx');
        createdTxIds.push(incTxId);
        await tx.run(
          `INSERT INTO transactions (
            id, user_id, cashbook_id, type, amount_cents, account_id, category_id, category_name,
            title, note, tx_date, tx_time, affects_balance, created_at, updated_at
          ) VALUES (?, ?, ?, 'income', ?, ?, ?, ?, ?, ?, ?, '10:00', 1, ?, ?)`,
          incTxId,
          req.user!.id,
          cb.id,
          d.recordIncomeCents,
          String(incAcc.id),
          cat?.id || null,
          cat?.name || 'Monthly Amt',
          d.incomeTitle || 'Income Received',
          d.note || 'Logged & distributed via Money Flow',
          d.txDate,
          now,
          now,
        );
      }

      if (d.expenseAmountCents > 0 && expAcc) {
        const expTxId = createId('tx');
        createdTxIds.push(expTxId);
        await tx.run(
          `INSERT INTO transactions (
            id, user_id, cashbook_id, type, amount_cents, account_id, to_account_id,
            category_name, title, note, tx_date, tx_time, affects_balance, created_at, updated_at
          ) VALUES (?, ?, ?, 'transfer', ?, ?, ?, 'Transfer', ?, ?, ?, '10:05', 1, ?, ?)`,
          expTxId,
          req.user!.id,
          cb.id,
          d.expenseAmountCents,
          String(incAcc.id),
          String(expAcc.id),
          `Monthly budget → ${String(expAcc.name)}`,
          d.note || 'Strict spending allocation from Primary Account',
          d.txDate,
          now,
          now,
        );
        transfers.push({
          label: 'Send Spending Budget',
          toAccountName: String(expAcc.name),
          upiId: String(expAcc.upi_id || ''),
          amountCents: d.expenseAmountCents,
          note: `Monthly Expense Budget (${d.txDate})`,
        });
      }

      if (d.savingsAmountCents > 0 && savAcc) {
        const savTxId = createId('tx');
        createdTxIds.push(savTxId);
        await tx.run(
          `INSERT INTO transactions (
            id, user_id, cashbook_id, type, amount_cents, account_id, to_account_id,
            category_name, title, note, tx_date, tx_time, affects_balance, created_at, updated_at
          ) VALUES (?, ?, ?, 'transfer', ?, ?, ?, 'Transfer', ?, ?, ?, '10:10', 1, ?, ?)`,
          savTxId,
          req.user!.id,
          cb.id,
          d.savingsAmountCents,
          String(incAcc.id),
          String(savAcc.id),
          `Saved → ${String(savAcc.name)}`,
          d.note || 'Auto-allocated savings to wallet',
          d.txDate,
          now,
          now,
        );
        transfers.push({
          label: 'Save to Wallet',
          toAccountName: String(savAcc.name),
          upiId: String(savAcc.upi_id || ''),
          amountCents: d.savingsAmountCents,
          note: `Pocketbook Savings (${d.txDate})`,
        });
      }

      const parts: string[] = [];
      if (d.expenseAmountCents > 0) parts.push(`${(d.expenseAmountCents / 100).toFixed(0)} budget`);
      if (d.savingsAmountCents > 0) parts.push(`${(d.savingsAmountCents / 100).toFixed(0)} savings`);
      if (d.recordIncomeCents > 0) parts.push(`+${(d.recordIncomeCents / 100).toFixed(0)} income`);

      await tx.run(
        `INSERT INTO money_flow_actions (
          id, user_id, action_type, label, created_tx_ids_json,
          prev_budget_cents, prev_savings_target_cents, prev_cycle_mode, prev_last_cycle_start_date, created_at
        ) VALUES (?, ?, 'distribute', ?, ?, ?, ?, ?, ?, ?)`,
        createId('mfa'),
        prev.id,
        `Distributed (${parts.join(', ')})`,
        JSON.stringify(createdTxIds),
        Number(prev.monthly_expense_budget_cents || 0),
        Number(prev.monthly_savings_target_cents || 0),
        prev.cycle_mode || 'fixed_day',
        String(prev.last_cycle_start_date || ''),
        now,
      );

      if (d.setStrictBudget && d.expenseAmountCents > 0) {
        await tx.run(
          'UPDATE users SET monthly_expense_budget_cents = ?, monthly_savings_target_cents = ?, updated_at = ? WHERE id = ?',
          d.expenseAmountCents,
          d.savingsAmountCents,
          now,
          req.user!.id,
        );
      }
      if (d.startNewCycle) {
        await tx.run(
          "UPDATE users SET cycle_mode = 'income_triggered', last_cycle_start_date = ?, updated_at = ? WHERE id = ?",
          d.txDate,
          now,
          req.user!.id,
        );
      }
    });

    const updatedUser = (await db.get<UserRow>('SELECT * FROM users WHERE id = ?', req.user!.id))!;
    res.status(201).json({
      ok: true,
      user: sanitizeUser(updatedUser),
      accounts: await getAccountsWithBalances(req.user!.id),
      transfers,
    });
  });

  app.post('/api/money-flow/emergency-boost', requireAuth, async (req: AuthedRequest, res) => {
    const schema = z.object({
      amountCents: positiveCentsSchema,
      reason: z.string().trim().min(2, 'Enter a short emergency reason').max(140),
      savingsAccountId: z.string().min(1),
      expenseAccountId: z.string().min(1),
      txDate: isoDateSchema.default(todayIso()),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid emergency request.' });
      return;
    }
    const d = parsed.data;
    if (d.savingsAccountId === d.expenseAccountId) {
      res.status(400).json({ error: 'Savings Vault and Expense Account must be different accounts.' });
      return;
    }

    const accountData = await getAccountsWithBalances(req.user!.id);
    const savAcc = accountData.accounts.find((a) => a.id === d.savingsAccountId);
    const expAcc = accountData.accounts.find((a) => a.id === d.expenseAccountId);
    if (!savAcc || !expAcc) {
      res.status(404).json({ error: 'Selected account not found.' });
      return;
    }
    if (savAcc.balanceCents < d.amountCents) {
      res.status(400).json({
        error: `Not enough balance in ${savAcc.name} (available: ${(savAcc.balanceCents / 100).toFixed(2)}).`,
      });
      return;
    }

    const cb = await db.get<{ id: string }>("SELECT id FROM cashbooks WHERE user_id = ? AND type = 'personal' LIMIT 1", req.user!.id);
    if (!cb) {
      res.status(400).json({ error: 'Personal ledger not found.' });
      return;
    }

    const prevBudget = Number(req.user!.monthly_expense_budget_cents || 0);
    const newBudget = prevBudget + d.amountCents;
    const now = new Date().toISOString();
    const prev = req.user!;
    const emgTxId = createId('tx');
    const emgDrawId = createId('emg');

    await db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO transactions (
          id, user_id, cashbook_id, type, amount_cents, account_id, to_account_id,
          category_name, title, note, tx_date, tx_time, affects_balance, created_at, updated_at
        ) VALUES (?, ?, ?, 'transfer', ?, ?, ?, 'Transfer', ?, ?, ?, '12:00', 1, ?, ?)`,
        emgTxId,
        req.user!.id,
        cb.id,
        d.amountCents,
        savAcc.id,
        expAcc.id,
        `Emergency Boost: ${d.reason}`,
        `Deducted from ${savAcc.name} to expand strict spending budget`,
        d.txDate,
        now,
        now,
      );

      await tx.run(
        'UPDATE users SET monthly_expense_budget_cents = ?, updated_at = ? WHERE id = ?',
        newBudget,
        now,
        req.user!.id,
      );

      await tx.run(
        `INSERT INTO emergency_draws (
          id, user_id, savings_account_id, expense_account_id, amount_cents, reason,
          previous_budget_cents, new_budget_cents, tx_date, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        emgDrawId,
        req.user!.id,
        savAcc.id,
        expAcc.id,
        d.amountCents,
        d.reason,
        prevBudget,
        newBudget,
        d.txDate,
        now,
      );

      await tx.run(
        `INSERT INTO money_flow_actions (
          id, user_id, action_type, label, created_tx_ids_json, emergency_draw_id,
          prev_budget_cents, prev_savings_target_cents, prev_cycle_mode, prev_last_cycle_start_date, created_at
        ) VALUES (?, ?, 'emergency_boost', ?, ?, ?, ?, ?, ?, ?, ?)`,
        createId('mfa'),
        prev.id,
        `Emergency Boost (${(d.amountCents / 100).toFixed(0)}): ${d.reason}`,
        JSON.stringify([emgTxId]),
        emgDrawId,
        prevBudget,
        Number(prev.monthly_savings_target_cents || 0),
        prev.cycle_mode || 'fixed_day',
        String(prev.last_cycle_start_date || ''),
        now,
      );
      await logSecurityEvent(tx, req.user!.id, 'emergency_budget_boost', getClientIp(req), `Emergency boost of ${d.amountCents / 100}: ${d.reason}`);
    });

    const updatedUser = (await db.get<UserRow>('SELECT * FROM users WHERE id = ?', req.user!.id))!;
    res.status(201).json({
      ok: true,
      user: sanitizeUser(updatedUser),
      accounts: await getAccountsWithBalances(req.user!.id),
      previousBudgetCents: prevBudget,
      newBudgetCents: newBudget,
      upiTransfer: {
        label: 'Move Emergency Funds',
        toAccountName: expAcc.name,
        upiId: expAcc.upiId || '',
        amountCents: d.amountCents,
        note: `Emergency: ${d.reason}`,
      },
    });
  });

  // Undo / reset to previous state in Money Flow (supports multi-step undo stack!)
  app.post('/api/money-flow/undo', requireAuth, async (req: AuthedRequest, res) => {
    const last = await db.get<Record<string, unknown>>(
      'SELECT * FROM money_flow_actions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1',
      req.user!.id,
    );
    if (!last) {
      res.status(404).json({ error: 'No previous Money Flow action to undo.' });
      return;
    }

    let txIds: string[] = [];
    try {
      txIds = JSON.parse(String(last.created_tx_ids_json || '[]'));
    } catch {
      txIds = [];
    }

    await db.transaction(async (tx) => {
      for (const txId of txIds) {
        await tx.run('DELETE FROM transactions WHERE id = ? AND user_id = ?', txId, req.user!.id);
      }
      if (last.emergency_draw_id) {
        await tx.run('DELETE FROM emergency_draws WHERE id = ? AND user_id = ?', String(last.emergency_draw_id), req.user!.id);
      }
      await tx.run(
        `UPDATE users SET
          monthly_expense_budget_cents = ?,
          monthly_savings_target_cents = ?,
          cycle_mode = ?,
          last_cycle_start_date = ?,
          updated_at = ?
         WHERE id = ?`,
        Number(last.prev_budget_cents || 0),
        Number(last.prev_savings_target_cents || 0),
        String(last.prev_cycle_mode || 'fixed_day'),
        String(last.prev_last_cycle_start_date || ''),
        new Date().toISOString(),
        req.user!.id,
      );
      await tx.run('DELETE FROM money_flow_actions WHERE id = ? AND user_id = ?', String(last.id), req.user!.id);
      await logSecurityEvent(tx, req.user!.id, 'money_flow_undo', getClientIp(req), `Reverted: ${String(last.label)}`);
    });

    const updatedUser = (await db.get<UserRow>('SELECT * FROM users WHERE id = ?', req.user!.id))!;
    res.json({
      ok: true,
      undoneLabel: String(last.label),
      user: sanitizeUser(updatedUser),
      accounts: await getAccountsWithBalances(req.user!.id),
    });
  });

  // ---------------- FULL BACKUP EXPORT ----------------
  app.get('/api/export/backup.json', requireAuth, async (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const payload = {
      exportedAt: new Date().toISOString(),
      app: 'Pocketbook',
      profile: sanitizeUser(req.user!),
      accounts: await db.all('SELECT * FROM accounts WHERE user_id = ?', uid),
      cashbooks: await db.all('SELECT * FROM cashbooks WHERE user_id = ?', uid),
      categories: await db.all('SELECT * FROM categories WHERE user_id = ?', uid),
      transactions: await db.all('SELECT * FROM transactions WHERE user_id = ?', uid),
      budgets: await db.all('SELECT * FROM category_budgets WHERE user_id = ?', uid),
      goals: await db.all('SELECT * FROM savings_goals WHERE user_id = ?', uid),
      splits: await db.all('SELECT * FROM splits WHERE user_id = ?', uid),
      recurring: await db.all('SELECT * FROM recurring_rules WHERE user_id = ?', uid),
    };
    await logSecurityEvent(db, uid, 'data_export', getClientIp(req), 'Exported JSON backup');
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="pocketbook-backup.json"');
    res.send(JSON.stringify(payload, null, 2));
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  const staticDir = options?.staticDir || path.join(process.cwd(), 'dist');
  if (fs.existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(path.join(staticDir, 'index.html'));
    });
  }

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[Pocketbook API error]', err.message);
    res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
  });

  return app;
}
