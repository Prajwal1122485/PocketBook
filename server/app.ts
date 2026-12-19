import path from 'node:path';
import fs from 'node:fs';
import express, { type Request, type Response, type NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import { z } from 'zod';
import type { DatabaseSync } from 'node:sqlite';
import { seedUserDefaults, logSecurityEvent } from './db.js';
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
import { getCycleForDate, todayIso } from './cycle.js';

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
    monthlyStartDay: u.monthly_start_day,
    theme: u.theme,
    accent: u.accent,
    fontSize: u.font_size,
    monthlyExpenseBudgetCents: u.monthly_expense_budget_cents,
    monthlySavingsTargetCents: u.monthly_savings_target_cents,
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

const PERSISTENT_SESSION_MS = 365 * 24 * 60 * 60 * 1000; // 1 year sliding persistent login
const SHORT_SESSION_MS = 24 * 60 * 60 * 1000; // 24 hours when unchecked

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

export function createApp(db: DatabaseSync, options?: { staticDir?: string }) {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }
  app.use(securityHeaders);
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use('/api', csrfGuard);

  // Helper: compute account balances for a user
  function getAccountsWithBalances(userId: string) {
    const accounts = db
      .prepare('SELECT * FROM accounts WHERE user_id = ? ORDER BY is_archived ASC, sort_order ASC, created_at ASC')
      .all(userId) as Array<Record<string, unknown>>;

    const txRows = db
      .prepare(`
        SELECT type, amount_cents, account_id, to_account_id, affects_balance
        FROM transactions
        WHERE user_id = ? AND affects_balance = 1
      `)
      .all(userId) as Array<{
      type: string;
      amount_cents: number;
      account_id: string;
      to_account_id: string | null;
      affects_balance: number;
    }>;

    const inflow = new Map<string, number>();
    const outflow = new Map<string, number>();
    for (const tx of txRows) {
      if (tx.type === 'income') {
        inflow.set(tx.account_id, (inflow.get(tx.account_id) || 0) + tx.amount_cents);
      } else if (tx.type === 'expense') {
        outflow.set(tx.account_id, (outflow.get(tx.account_id) || 0) + tx.amount_cents);
      } else if (tx.type === 'transfer' && tx.to_account_id) {
        outflow.set(tx.account_id, (outflow.get(tx.account_id) || 0) + tx.amount_cents);
        inflow.set(tx.to_account_id, (inflow.get(tx.to_account_id) || 0) + tx.amount_cents);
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
      const isArchived = Boolean(acc.is_archived);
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
        isDefault: Boolean(acc.is_default),
        isArchived,
        color: String(acc.color || '#1B5E48'),
        sortOrder: Number(acc.sort_order || 0),
        createdAt: String(acc.created_at),
      };
    });

    return { accounts: enriched, totalBalanceCents, bankTotalCents, cashTotalCents };
  }

  function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (!rawToken || typeof rawToken !== 'string') {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const tokenHash = hashToken(rawToken);
    const session = db
      .prepare('SELECT id, user_id, expires_at FROM sessions WHERE token_hash = ?')
      .get(tokenHash) as { id: string; user_id: string; expires_at: string } | undefined;

    if (!session) {
      clearSessionCookie(res);
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
      return;
    }
    if (new Date(session.expires_at).getTime() <= Date.now()) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(session.id);
      clearSessionCookie(res);
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
      return;
    }

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(session.user_id) as UserRow | undefined;
    if (!user) {
      clearSessionCookie(res);
      res.status(401).json({ error: 'Account not found.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const expiresMs = new Date(session.expires_at).getTime();
    // Sliding expiration: automatically keep persistent sessions alive whenever the user opens the app
    const remainingMs = expiresMs - Date.now();
    if (remainingMs > SHORT_SESSION_MS && remainingMs < PERSISTENT_SESSION_MS - 24 * 60 * 60 * 1000) {
      const renewedExpires = new Date(Date.now() + PERSISTENT_SESSION_MS).toISOString();
      db.prepare('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?').run(nowIso, renewedExpires, session.id);
      setSessionCookie(res, rawToken, PERSISTENT_SESSION_MS, req);
    } else {
      db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(nowIso, session.id);
    }
    req.user = user;
    req.sessionId = session.id;
    next();
  }

  function createSessionForUser(req: Request, res: Response, userId: string, rememberMe: boolean) {
    const maxAgeMs = rememberMe ? PERSISTENT_SESSION_MS : SHORT_SESSION_MS;
    const { rawToken, tokenHash } = createSessionToken();
    const sessionId = createId('ses');
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + maxAgeMs).toISOString();
    const userAgent = String(req.get('user-agent') || '').slice(0, 240);
    const ip = getClientIp(req);

    db.prepare(`
      INSERT INTO sessions (id, user_id, token_hash, user_agent, ip, created_at, last_seen_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(sessionId, userId, tokenHash, userAgent, ip, now, now, expiresAt);

    setSessionCookie(res, rawToken, maxAgeMs, req);
    return sessionId;
  }

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'pocketbook', timestamp: new Date().toISOString() });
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

  app.post('/api/auth/signup', (req, res) => {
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
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const userId = createId('usr');
    const { hash, salt } = hashPassword(data.password);
    const now = new Date().toISOString();

    try {
      db.exec('BEGIN');
      db.prepare(`
        INSERT INTO users (
          id, name, email, password_hash, password_salt, college_name,
          currency, monthly_start_day, theme, accent, font_size, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'light', 'forest', 'md', ?, ?)
      `).run(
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

      seedUserDefaults(db, userId, {
        bankName: data.bankName,
        bankLabel: data.bankLabel || `${data.bankName} Primary`,
        bankLast4: data.bankLast4.replace(/\D/g, '').slice(-4),
        bankOpeningCents: data.bankOpeningBalanceCents,
        cashOpeningCents: data.cashOpeningBalanceCents,
      });

      logSecurityEvent(db, userId, 'signup', ip, `Account created with default bank ${data.bankName}`);
      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      throw err;
    }

    const sessionId = createSessionForUser(req, res, userId, true);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as UserRow;
    res.status(201).json({ user: sanitizeUser(user), sessionId });
  });

  const loginSchema = z.object({
    email: z.string().trim().email('Enter a valid email address'),
    password: z.string().min(1, 'Enter your password').max(128),
    rememberMe: z.boolean().optional().default(true),
  });

  app.post('/api/auth/login', (req, res) => {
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
      logSecurityEvent(db, null, 'login_rate_limited', ip, `Rate limited for ${email}`);
      res.status(429).json({
        error: `Too many failed attempts. Please wait ${rl.retryAfterSeconds} seconds before trying again.`,
      });
      return;
    }

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as UserRow | undefined;
    if (!user || !verifyPassword(parsed.data.password, user.password_hash, user.password_salt)) {
      logSecurityEvent(db, user?.id || null, 'login_failed', ip, `Failed sign-in attempt for ${email}`);
      res.status(401).json({ error: 'Incorrect email or password.' });
      return;
    }

    resetAuthRateLimit(rateKey);
    const sessionId = createSessionForUser(req, res, user.id, parsed.data.rememberMe);
    logSecurityEvent(db, user.id, 'login_success', ip, 'Signed in successfully');
    res.json({ user: sanitizeUser(user), sessionId });
  });

  app.post('/api/auth/logout', (req, res) => {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (rawToken && typeof rawToken === 'string') {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(rawToken));
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.post('/api/auth/logout-all', requireAuth, (req: AuthedRequest, res) => {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(req.user!.id);
    logSecurityEvent(db, req.user!.id, 'logout_all', getClientIp(req), 'Signed out from all devices');
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: sanitizeUser(req.user!), sessionId: req.sessionId });
  });

  app.get('/api/auth/sessions', requireAuth, (req: AuthedRequest, res) => {
    const rows = db
      .prepare('SELECT id, user_agent, ip, created_at, last_seen_at, expires_at FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC')
      .all(req.user!.id) as Array<Record<string, unknown>>;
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

  app.delete('/api/auth/sessions/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    db.prepare('DELETE FROM sessions WHERE id = ? AND user_id = ?').run(id, req.user!.id);
    if (id === req.sessionId) clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/security-events', requireAuth, (req: AuthedRequest, res) => {
    const events = db
      .prepare('SELECT id, event_type, ip, details, created_at FROM security_events WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
      .all(req.user!.id);
    res.json({ events });
  });

  app.post('/api/auth/change-password', requireAuth, (req: AuthedRequest, res) => {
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
    db.prepare('UPDATE users SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?').run(
      hash,
      salt,
      new Date().toISOString(),
      req.user!.id,
    );
    // Revoke all other sessions
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(req.user!.id, req.sessionId!);
    logSecurityEvent(db, req.user!.id, 'password_changed', getClientIp(req), 'Password updated; other sessions revoked');
    res.json({ ok: true });
  });

  app.delete('/api/auth/account', requireAuth, (req: AuthedRequest, res) => {
    const password = String(req.body?.password || '');
    if (!verifyPassword(password, req.user!.password_hash, req.user!.password_salt)) {
      res.status(401).json({ error: 'Password confirmation failed.' });
      return;
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(req.user!.id);
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  // ---------------- PROFILE & PREFERENCES ----------------
  app.patch('/api/profile', requireAuth, (req: AuthedRequest, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(80).optional(),
      collegeName: z.string().trim().max(120).optional(),
      currency: z.enum(CURRENCIES as [string, ...string[]]).optional(),
      monthlyStartDay: z.number().int().min(1).max(28).optional(),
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
    db.prepare(`
      UPDATE users SET
        name = ?, college_name = ?, currency = ?, monthly_start_day = ?,
        theme = ?, accent = ?, font_size = ?,
        monthly_expense_budget_cents = ?, monthly_savings_target_cents = ?, updated_at = ?
      WHERE id = ?
    `).run(
      d.name ?? u.name,
      d.collegeName ?? u.college_name,
      d.currency ?? u.currency,
      d.monthlyStartDay ?? u.monthly_start_day,
      d.theme ?? u.theme,
      d.accent ?? u.accent,
      d.fontSize ?? u.font_size,
      d.monthlyExpenseBudgetCents ?? u.monthly_expense_budget_cents,
      d.monthlySavingsTargetCents ?? u.monthly_savings_target_cents,
      new Date().toISOString(),
      u.id,
    );
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(u.id) as unknown as UserRow;
    res.json({ user: sanitizeUser(updated) });
  });

  // ---------------- ACCOUNTS ----------------
  app.get('/api/accounts', requireAuth, (req: AuthedRequest, res) => {
    res.json(getAccountsWithBalances(req.user!.id));
  });

  app.post('/api/accounts', requireAuth, (req: AuthedRequest, res) => {
    const schema = z.object({
      name: z.string().trim().min(1).max(60),
      type: z.enum(['bank', 'cash', 'upi', 'wallet']),
      bankName: z.string().trim().max(80).optional().default(''),
      accountLast4: z.string().trim().max(4).optional().default(''),
      openingBalanceCents: nonNegCentsSchema.optional().default(0),
      isDefault: z.boolean().optional().default(false),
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
      db.prepare('UPDATE accounts SET is_default = 0 WHERE user_id = ?').run(req.user!.id);
    }
    const countRow = db.prepare('SELECT COUNT(*) as c FROM accounts WHERE user_id = ?').get(req.user!.id) as { c: number };
    db.prepare(`
      INSERT INTO accounts (id, user_id, name, type, bank_name, account_last4, opening_balance_cents, is_default, color, sort_order, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      req.user!.id,
      d.name,
      d.type,
      d.bankName,
      d.accountLast4.replace(/\D/g, '').slice(-4),
      d.openingBalanceCents,
      d.isDefault ? 1 : 0,
      d.color,
      countRow.c,
      new Date().toISOString(),
    );
    res.status(201).json(getAccountsWithBalances(req.user!.id));
  });

  app.patch('/api/accounts/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const existing = db.prepare('SELECT * FROM accounts WHERE id = ? AND user_id = ?').get(id, req.user!.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    const schema = z.object({
      name: z.string().trim().min(1).max(60).optional(),
      bankName: z.string().trim().max(80).optional(),
      accountLast4: z.string().trim().max(4).optional(),
      openingBalanceCents: nonNegCentsSchema.optional(),
      isDefault: z.boolean().optional(),
      isArchived: z.boolean().optional(),
      color: z.string().trim().max(20).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid account update.' });
      return;
    }
    const d = parsed.data;
    if (d.isDefault) {
      db.prepare('UPDATE accounts SET is_default = 0 WHERE user_id = ?').run(req.user!.id);
    }
    db.prepare(`
      UPDATE accounts SET
        name = ?, bank_name = ?, account_last4 = ?, opening_balance_cents = ?,
        is_default = ?, is_archived = ?, color = ?
      WHERE id = ? AND user_id = ?
    `).run(
      d.name ?? String(existing.name),
      d.bankName ?? String(existing.bank_name || ''),
      d.accountLast4 !== undefined ? d.accountLast4.replace(/\D/g, '').slice(-4) : String(existing.account_last4 || ''),
      d.openingBalanceCents ?? Number(existing.opening_balance_cents || 0),
      d.isDefault !== undefined ? (d.isDefault ? 1 : 0) : Number(existing.is_default || 0),
      d.isArchived !== undefined ? (d.isArchived ? 1 : 0) : Number(existing.is_archived || 0),
      d.color ?? String(existing.color || '#1B5E48'),
      id,
      req.user!.id,
    );
    res.json(getAccountsWithBalances(req.user!.id));
  });

  app.delete('/api/accounts/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const used = db
      .prepare('SELECT COUNT(*) as c FROM transactions WHERE user_id = ? AND (account_id = ? OR to_account_id = ?)')
      .get(req.user!.id, id, id) as { c: number };
    if (used.c > 0) {
      res.status(409).json({
        error: 'This account has existing transactions. Archive it instead to preserve your history.',
      });
      return;
    }
    db.prepare('DELETE FROM accounts WHERE id = ? AND user_id = ?').run(id, req.user!.id);
    res.json(getAccountsWithBalances(req.user!.id));
  });

  // ---------------- CASHBOOKS ----------------
  function getCashbooksWithStats(userId: string, typeFilter?: string) {
    const rows = (
      typeFilter
        ? db
            .prepare('SELECT * FROM cashbooks WHERE user_id = ? AND type = ? ORDER BY created_at ASC')
            .all(userId, typeFilter)
        : db.prepare('SELECT * FROM cashbooks WHERE user_id = ? ORDER BY CASE type WHEN \'personal\' THEN 0 ELSE 1 END, created_at ASC').all(userId)
    ) as Array<Record<string, unknown>>;

    const agg = db
      .prepare(`
        SELECT cashbook_id, type, SUM(amount_cents) as total, COUNT(*) as cnt
        FROM transactions
        WHERE user_id = ? AND type IN ('income', 'expense')
        GROUP BY cashbook_id, type
      `)
      .all(userId) as Array<{ cashbook_id: string; type: string; total: number; cnt: number }>;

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
        includeInPersonal: Boolean(cb.include_in_personal),
        members,
        isArchived: Boolean(cb.is_archived),
        incomeCents: st.income,
        expenseCents: st.expense,
        balanceCents: st.income - st.expense,
        entryCount: st.count,
        createdAt: String(cb.created_at),
      };
    });
  }

  app.get('/api/cashbooks', requireAuth, (req: AuthedRequest, res) => {
    const type = typeof req.query.type === 'string' && ['personal', 'project', 'team', 'business'].includes(req.query.type)
      ? req.query.type
      : undefined;
    res.json({ cashbooks: getCashbooksWithStats(req.user!.id, type) });
  });

  app.post('/api/cashbooks', requireAuth, (req: AuthedRequest, res) => {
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
    db.prepare(`
      INSERT INTO cashbooks (id, user_id, name, type, description, budget_cents, target_cents, include_in_personal, members_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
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
    res.status(201).json({ id, cashbooks: getCashbooksWithStats(req.user!.id) });
  });

  app.patch('/api/cashbooks/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const existing = db.prepare('SELECT * FROM cashbooks WHERE id = ? AND user_id = ?').get(id, req.user!.id) as
      | Record<string, unknown>
      | undefined;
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
    db.prepare(`
      UPDATE cashbooks SET
        name = ?, description = ?, budget_cents = ?, target_cents = ?,
        include_in_personal = ?, members_json = ?, is_archived = ?
      WHERE id = ? AND user_id = ?
    `).run(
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
    res.json({ cashbooks: getCashbooksWithStats(req.user!.id) });
  });

  app.delete('/api/cashbooks/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const cb = db.prepare('SELECT type FROM cashbooks WHERE id = ? AND user_id = ?').get(id, req.user!.id) as
      | { type: string }
      | undefined;
    if (!cb) {
      res.status(404).json({ error: 'Cashbook not found.' });
      return;
    }
    if (cb.type === 'personal') {
      res.status(400).json({ error: 'Your default Personal Ledger cannot be deleted.' });
      return;
    }
    db.prepare('DELETE FROM cashbooks WHERE id = ? AND user_id = ?').run(id, req.user!.id);
    res.json({ cashbooks: getCashbooksWithStats(req.user!.id) });
  });

  // ---------------- CATEGORIES ----------------
  app.get('/api/categories', requireAuth, (req: AuthedRequest, res) => {
    const categories = db
      .prepare('SELECT id, type, name, icon, color, is_system, sort_order FROM categories WHERE user_id = ? ORDER BY type, sort_order, name')
      .all(req.user!.id) as Array<Record<string, unknown>>;
    res.json({
      categories: categories.map((c) => ({
        id: String(c.id),
        type: String(c.type),
        name: String(c.name),
        icon: String(c.icon),
        color: String(c.color),
        isSystem: Boolean(c.is_system),
        sortOrder: Number(c.sort_order),
      })),
    });
  });

  app.post('/api/categories', requireAuth, (req: AuthedRequest, res) => {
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
    const exists = db
      .prepare('SELECT id FROM categories WHERE user_id = ? AND type = ? AND lower(name) = lower(?)')
      .get(req.user!.id, parsed.data.type, parsed.data.name);
    if (exists) {
      res.status(409).json({ error: 'Category already exists.' });
      return;
    }
    const id = createId('cat');
    db.prepare(`
      INSERT INTO categories (id, user_id, type, name, icon, color, is_system, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, 0, 99)
    `).run(id, req.user!.id, parsed.data.type, parsed.data.name, parsed.data.icon, parsed.data.color);
    res.status(201).json({ id, name: parsed.data.name, type: parsed.data.type, color: parsed.data.color, icon: parsed.data.icon, isSystem: false });
  });

  app.delete('/api/categories/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const cat = db.prepare('SELECT is_system FROM categories WHERE id = ? AND user_id = ?').get(id, req.user!.id) as
      | { is_system: number }
      | undefined;
    if (!cat) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }
    if (cat.is_system) {
      res.status(400).json({ error: 'Default categories cannot be deleted.' });
      return;
    }
    db.prepare('DELETE FROM categories WHERE id = ? AND user_id = ?').run(id, req.user!.id);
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
      const q = `%${query.search.trim()}%`;
      clauses.push('(t.title LIKE ? OR t.note LIKE ? OR t.category_name LIKE ? OR t.member_name LIKE ?)');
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
      affectsBalance: Boolean(r.affects_balance),
      createdAt: String(r.created_at),
    };
  }

  app.get('/api/transactions', requireAuth, (req: AuthedRequest, res) => {
    const { where, params } = buildTxQuery(req.user!.id, req.query as Record<string, unknown>);
    const limit = Math.min(1000, Math.max(1, Number(req.query.limit || 250)));
    const offset = Math.max(0, Number(req.query.offset || 0));

    const rows = db
      .prepare(`
        SELECT t.*,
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
        LIMIT ? OFFSET ?
      `)
      .all(...params, limit, offset) as Array<Record<string, unknown>>;

    const summary = db
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount_cents ELSE 0 END), 0) as income_cents,
          COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount_cents ELSE 0 END), 0) as expense_cents,
          COUNT(*) as count
        FROM transactions t
        WHERE ${where}
      `)
      .get(...params) as { income_cents: number; expense_cents: number; count: number };

    res.json({
      transactions: rows.map(mapTxRow),
      summary: {
        incomeCents: Number(summary.income_cents || 0),
        expenseCents: Number(summary.expense_cents || 0),
        netCents: Number(summary.income_cents || 0) - Number(summary.expense_cents || 0),
        count: Number(summary.count || 0),
      },
    });
  });

  app.get('/api/transactions/export.csv', requireAuth, (req: AuthedRequest, res) => {
    const { where, params } = buildTxQuery(req.user!.id, req.query as Record<string, unknown>);
    const rows = db
      .prepare(`
        SELECT t.*, a.name as account_name, ta.name as to_account_name, cb.name as cashbook_name
        FROM transactions t
        LEFT JOIN accounts a ON a.id = t.account_id
        LEFT JOIN accounts ta ON ta.id = t.to_account_id
        LEFT JOIN cashbooks cb ON cb.id = t.cashbook_id
        WHERE ${where}
        ORDER BY t.tx_date ASC, t.tx_time ASC
      `)
      .all(...params) as Array<Record<string, unknown>>;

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

  app.post('/api/transactions', requireAuth, (req: AuthedRequest, res) => {
    const parsed = txSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid transaction data.' });
      return;
    }
    const d = parsed.data;
    const cb = db.prepare('SELECT id FROM cashbooks WHERE id = ? AND user_id = ?').get(d.cashbookId, req.user!.id);
    if (!cb) {
      res.status(400).json({ error: 'Selected cashbook does not exist.' });
      return;
    }
    const acc = db.prepare('SELECT id FROM accounts WHERE id = ? AND user_id = ?').get(d.accountId, req.user!.id);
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
      const toAcc = db.prepare('SELECT id FROM accounts WHERE id = ? AND user_id = ?').get(d.toAccountId, req.user!.id);
      if (!toAcc) {
        res.status(400).json({ error: 'Destination account does not exist.' });
        return;
      }
      toAccountId = d.toAccountId;
    }

    let categoryId: string | null = null;
    let categoryName = d.type === 'transfer' ? 'Transfer' : d.categoryName || 'Others';
    if (d.type !== 'transfer' && d.categoryId) {
      const cat = db
        .prepare('SELECT id, name FROM categories WHERE id = ? AND user_id = ?')
        .get(d.categoryId, req.user!.id) as { id: string; name: string } | undefined;
      if (cat) {
        categoryId = cat.id;
        categoryName = cat.name;
      }
    }

    const id = createId('tx');
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO transactions (
        id, user_id, cashbook_id, type, amount_cents, account_id, to_account_id,
        category_id, category_name, title, note, tx_date, tx_time, member_name, affects_balance, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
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

    res.status(201).json({ id, accounts: getAccountsWithBalances(req.user!.id) });
  });

  app.patch('/api/transactions/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const existing = db.prepare('SELECT * FROM transactions WHERE id = ? AND user_id = ?').get(id, req.user!.id) as
      | Record<string, unknown>
      | undefined;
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
    const acc = db.prepare('SELECT id FROM accounts WHERE id = ? AND user_id = ?').get(accountId, req.user!.id);
    if (!acc) {
      res.status(400).json({ error: 'Account not found.' });
      return;
    }
    const cashbookId = d.cashbookId ?? String(existing.cashbook_id);
    const cb = db.prepare('SELECT id FROM cashbooks WHERE id = ? AND user_id = ?').get(cashbookId, req.user!.id);
    if (!cb) {
      res.status(400).json({ error: 'Cashbook not found.' });
      return;
    }
    let categoryId = d.categoryId !== undefined ? d.categoryId : (existing.category_id as string | null);
    let categoryName = d.categoryName ?? String(existing.category_name || 'Others');
    if (type !== 'transfer' && d.categoryId) {
      const cat = db.prepare('SELECT id, name FROM categories WHERE id = ? AND user_id = ?').get(d.categoryId, req.user!.id) as
        | { id: string; name: string }
        | undefined;
      if (cat) {
        categoryId = cat.id;
        categoryName = cat.name;
      }
    }
    if (type === 'transfer') {
      categoryId = null;
      categoryName = 'Transfer';
    }

    db.prepare(`
      UPDATE transactions SET
        cashbook_id = ?, type = ?, amount_cents = ?, account_id = ?, to_account_id = ?,
        category_id = ?, category_name = ?, title = ?, note = ?, tx_date = ?, tx_time = ?,
        member_name = ?, affects_balance = ?, updated_at = ?
      WHERE id = ? AND user_id = ?
    `).run(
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
    res.json({ ok: true, accounts: getAccountsWithBalances(req.user!.id) });
  });

  app.delete('/api/transactions/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    db.prepare('DELETE FROM transactions WHERE id = ? AND user_id = ?').run(id, req.user!.id);
    res.json({ ok: true, accounts: getAccountsWithBalances(req.user!.id) });
  });

  // ---------------- DASHBOARD ----------------
  app.get('/api/dashboard', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const cycleOffset = Number(req.query.cycleOffset || 0);
    const safeOffset = Number.isFinite(cycleOffset) ? Math.max(-36, Math.min(12, Math.trunc(cycleOffset))) : 0;
    const cycle = getCycleForDate(todayIso(), user.monthly_start_day, safeOffset);
    const accountData = getAccountsWithBalances(user.id);

    // Transactions in active cycle (personal OR include_in_personal cashbooks)
    const cycleTotals = db
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount_cents ELSE 0 END), 0) as income_cents,
          COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount_cents ELSE 0 END), 0) as expense_cents,
          COUNT(*) as tx_count
        FROM transactions t
        JOIN cashbooks cb ON cb.id = t.cashbook_id
        WHERE t.user_id = ? AND cb.include_in_personal = 1 AND t.tx_date BETWEEN ? AND ?
      `)
      .get(user.id, cycle.startDate, cycle.endDate) as {
      income_cents: number;
      expense_cents: number;
      tx_count: number;
    };

    const incomeCents = Number(cycleTotals.income_cents || 0);
    const expenseCents = Number(cycleTotals.expense_cents || 0);
    const cycleNetCents = incomeCents - expenseCents;
    const savingsRate = incomeCents > 0 ? Math.round(((incomeCents - expenseCents) / incomeCents) * 100) : 0;

    // Safe to spend per day based on monthly budget (or income minus savings target)
    const effectiveBudgetCents =
      user.monthly_expense_budget_cents > 0
        ? user.monthly_expense_budget_cents
        : Math.max(0, incomeCents - user.monthly_savings_target_cents);
    const budgetRemainingCents = effectiveBudgetCents - expenseCents;
    const safeToSpendPerDayCents =
      cycle.daysRemaining > 0 ? Math.max(0, Math.floor(budgetRemainingCents / cycle.daysRemaining)) : 0;

    // Expense breakdown by category
    const expenseBreakdown = db
      .prepare(`
        SELECT t.category_id, t.category_name, COALESCE(c.color, '#64748B') as color, SUM(t.amount_cents) as total, COUNT(*) as count
        FROM transactions t
        JOIN cashbooks cb ON cb.id = t.cashbook_id
        LEFT JOIN categories c ON c.id = t.category_id
        WHERE t.user_id = ? AND cb.include_in_personal = 1 AND t.type = 'expense' AND t.tx_date BETWEEN ? AND ?
        GROUP BY t.category_name
        ORDER BY total DESC
      `)
      .all(user.id, cycle.startDate, cycle.endDate) as Array<{
      category_id: string | null;
      category_name: string;
      color: string;
      total: number;
      count: number;
    }>;

    // Income breakdown by category
    const incomeBreakdown = db
      .prepare(`
        SELECT t.category_id, t.category_name, COALESCE(c.color, '#1B5E48') as color, SUM(t.amount_cents) as total, COUNT(*) as count
        FROM transactions t
        JOIN cashbooks cb ON cb.id = t.cashbook_id
        LEFT JOIN categories c ON c.id = t.category_id
        WHERE t.user_id = ? AND cb.include_in_personal = 1 AND t.type = 'income' AND t.tx_date BETWEEN ? AND ?
        GROUP BY t.category_name
        ORDER BY total DESC
      `)
      .all(user.id, cycle.startDate, cycle.endDate) as Array<{
      category_id: string | null;
      category_name: string;
      color: string;
      total: number;
      count: number;
    }>;

    // Daily cashflow series for the active cycle
    const dailyRows = db
      .prepare(`
        SELECT t.tx_date,
          SUM(CASE WHEN t.type = 'income' THEN t.amount_cents ELSE 0 END) as income_cents,
          SUM(CASE WHEN t.type = 'expense' THEN t.amount_cents ELSE 0 END) as expense_cents
        FROM transactions t
        JOIN cashbooks cb ON cb.id = t.cashbook_id
        WHERE t.user_id = ? AND cb.include_in_personal = 1 AND t.tx_date BETWEEN ? AND ?
        GROUP BY t.tx_date
        ORDER BY t.tx_date ASC
      `)
      .all(user.id, cycle.startDate, cycle.endDate) as Array<{
      tx_date: string;
      income_cents: number;
      expense_cents: number;
    }>;

    // 6-cycle trend
    const trendSeries = [];
    for (let i = 5; i >= 0; i--) {
      const c = getCycleForDate(todayIso(), user.monthly_start_day, safeOffset - i);
      const t = db
        .prepare(`
          SELECT
            COALESCE(SUM(CASE WHEN tx.type = 'income' THEN tx.amount_cents ELSE 0 END), 0) as inc,
            COALESCE(SUM(CASE WHEN tx.type = 'expense' THEN tx.amount_cents ELSE 0 END), 0) as exp
          FROM transactions tx
          JOIN cashbooks cb ON cb.id = tx.cashbook_id
          WHERE tx.user_id = ? AND cb.include_in_personal = 1 AND tx.tx_date BETWEEN ? AND ?
        `)
        .get(user.id, c.startDate, c.endDate) as { inc: number; exp: number };
      const shortLabel = c.label.split(' ')[0];
      trendSeries.push({
        cycleKey: c.cycleKey,
        label: shortLabel,
        fullLabel: c.label,
        incomeCents: Number(t.inc || 0),
        expenseCents: Number(t.exp || 0),
        netCents: Number(t.inc || 0) - Number(t.exp || 0),
      });
    }

    // Category budgets progress
    const catBudgets = db
      .prepare(`
        SELECT b.category_id, b.limit_cents, c.name, c.color
        FROM category_budgets b
        JOIN categories c ON c.id = b.category_id
        WHERE b.user_id = ? AND b.limit_cents > 0
      `)
      .all(user.id) as Array<{ category_id: string; limit_cents: number; name: string; color: string }>;

    const spentByCatId = new Map<string, number>();
    for (const row of expenseBreakdown) {
      if (row.category_id) spentByCatId.set(row.category_id, Number(row.total || 0));
    }

    const recentRows = db
      .prepare(`
        SELECT t.*, a.name as account_name, a.type as account_type, ta.name as to_account_name,
          cb.name as cashbook_name, cb.type as cashbook_type, c.color as category_color
        FROM transactions t
        LEFT JOIN accounts a ON a.id = t.account_id
        LEFT JOIN accounts ta ON ta.id = t.to_account_id
        LEFT JOIN cashbooks cb ON cb.id = t.cashbook_id
        LEFT JOIN categories c ON c.id = t.category_id
        WHERE t.user_id = ?
        ORDER BY t.tx_date DESC, t.tx_time DESC, t.created_at DESC
        LIMIT 8
      `)
      .all(user.id) as Array<Record<string, unknown>>;

    const goals = db
      .prepare('SELECT id, name, target_cents, saved_cents, deadline_date, color, is_completed FROM savings_goals WHERE user_id = ? ORDER BY is_completed ASC, created_at DESC LIMIT 4')
      .all(user.id);

    const splitsAgg = db
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN direction = 'owed_to_me' AND status = 'open' THEN amount_cents ELSE 0 END), 0) as owed_to_me,
          COALESCE(SUM(CASE WHEN direction = 'i_owe' AND status = 'open' THEN amount_cents ELSE 0 END), 0) as i_owe
        FROM splits WHERE user_id = ?
      `)
      .get(user.id) as { owed_to_me: number; i_owe: number };

    const cashbooks = getCashbooksWithStats(user.id);

    res.json({
      cycle,
      kpis: {
        incomeCents,
        expenseCents,
        cycleNetCents,
        balanceCents: accountData.totalBalanceCents,
        bankTotalCents: accountData.bankTotalCents,
        cashTotalCents: accountData.cashTotalCents,
        savingsRate,
        txCount: Number(cycleTotals.tx_count || 0),
        monthlyExpenseBudgetCents: user.monthly_expense_budget_cents,
        monthlySavingsTargetCents: user.monthly_savings_target_cents,
        budgetRemainingCents,
        safeToSpendPerDayCents,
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
      goals,
      splitsSummary: {
        owedToMeCents: Number(splitsAgg.owed_to_me || 0),
        iOweCents: Number(splitsAgg.i_owe || 0),
      },
      cashbooks,
    });
  });

  // ---------------- BUDGETS ----------------
  app.get('/api/budgets', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const cycle = getCycleForDate(todayIso(), user.monthly_start_day, 0);
    const categories = db
      .prepare("SELECT id, name, color, icon FROM categories WHERE user_id = ? AND type = 'expense' ORDER BY sort_order, name")
      .all(user.id) as Array<{ id: string; name: string; color: string; icon: string }>;

    const limits = db
      .prepare('SELECT category_id, limit_cents FROM category_budgets WHERE user_id = ?')
      .all(user.id) as Array<{ category_id: string; limit_cents: number }>;
    const limitMap = new Map(limits.map((l) => [l.category_id, Number(l.limit_cents)]));

    const spent = db
      .prepare(`
        SELECT t.category_id, SUM(t.amount_cents) as total
        FROM transactions t
        JOIN cashbooks cb ON cb.id = t.cashbook_id
        WHERE t.user_id = ? AND cb.include_in_personal = 1 AND t.type = 'expense' AND t.tx_date BETWEEN ? AND ?
        GROUP BY t.category_id
      `)
      .all(user.id, cycle.startDate, cycle.endDate) as Array<{ category_id: string; total: number }>;
    const spentMap = new Map(spent.map((s) => [s.category_id, Number(s.total)]));

    const totals = db
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount_cents ELSE 0 END), 0) as inc,
          COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount_cents ELSE 0 END), 0) as exp
        FROM transactions t
        JOIN cashbooks cb ON cb.id = t.cashbook_id
        WHERE t.user_id = ? AND cb.include_in_personal = 1 AND t.tx_date BETWEEN ? AND ?
      `)
      .get(user.id, cycle.startDate, cycle.endDate) as { inc: number; exp: number };

    res.json({
      cycle,
      monthlyExpenseBudgetCents: user.monthly_expense_budget_cents,
      monthlySavingsTargetCents: user.monthly_savings_target_cents,
      actualIncomeCents: Number(totals.inc || 0),
      actualExpenseCents: Number(totals.exp || 0),
      actualSavingsCents: Math.max(0, Number(totals.inc || 0) - Number(totals.exp || 0)),
      categoryBudgets: categories.map((c) => ({
        categoryId: c.id,
        name: c.name,
        color: c.color,
        limitCents: limitMap.get(c.id) || 0,
        spentCents: spentMap.get(c.id) || 0,
      })),
    });
  });

  app.put('/api/budgets', requireAuth, (req: AuthedRequest, res) => {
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
      db.prepare(`
        UPDATE users SET
          monthly_expense_budget_cents = COALESCE(?, monthly_expense_budget_cents),
          monthly_savings_target_cents = COALESCE(?, monthly_savings_target_cents),
          updated_at = ?
        WHERE id = ?
      `).run(
        parsed.data.monthlyExpenseBudgetCents ?? null,
        parsed.data.monthlySavingsTargetCents ?? null,
        now,
        req.user!.id,
      );
    }

    const upsert = db.prepare(`
      INSERT INTO category_budgets (id, user_id, category_id, limit_cents, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (user_id, category_id) DO UPDATE SET limit_cents = excluded.limit_cents, updated_at = excluded.updated_at
    `);
    for (const item of parsed.data.categories) {
      const cat = db.prepare('SELECT id FROM categories WHERE id = ? AND user_id = ?').get(item.categoryId, req.user!.id);
      if (cat) {
        upsert.run(createId('bgt'), req.user!.id, item.categoryId, item.limitCents, now);
      }
    }
    res.json({ ok: true });
  });

  // ---------------- SAVINGS GOALS ----------------
  app.get('/api/goals', requireAuth, (req: AuthedRequest, res) => {
    const goals = db
      .prepare('SELECT * FROM savings_goals WHERE user_id = ? ORDER BY is_completed ASC, created_at DESC')
      .all(req.user!.id) as Array<Record<string, unknown>>;
    const contribs = db
      .prepare('SELECT sc.*, a.name as account_name FROM savings_contributions sc LEFT JOIN accounts a ON a.id = sc.account_id WHERE sc.user_id = ? ORDER BY sc.tx_date DESC, sc.created_at DESC')
      .all(req.user!.id) as Array<Record<string, unknown>>;

    res.json({
      goals: goals.map((g) => ({
        id: String(g.id),
        name: String(g.name),
        targetCents: Number(g.target_cents),
        savedCents: Number(g.saved_cents),
        deadlineDate: String(g.deadline_date || ''),
        color: String(g.color || '#1B5E48'),
        note: String(g.note || ''),
        isCompleted: Boolean(g.is_completed),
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

  app.post('/api/goals', requireAuth, (req: AuthedRequest, res) => {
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
    db.prepare(`
      INSERT INTO savings_goals (id, user_id, name, target_cents, saved_cents, deadline_date, color, note, is_completed, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, req.user!.id, d.name, d.targetCents, d.savedCents, d.deadlineDate, d.color, d.note, d.savedCents >= d.targetCents ? 1 : 0, new Date().toISOString());
    res.status(201).json({ id });
  });

  app.post('/api/goals/:id/contribute', requireAuth, (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const goal = db.prepare('SELECT * FROM savings_goals WHERE id = ? AND user_id = ?').get(id, req.user!.id) as
      | Record<string, unknown>
      | undefined;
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

    db.prepare('INSERT INTO savings_contributions (id, user_id, goal_id, account_id, amount_cents, tx_date, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
      createId('sc'),
      req.user!.id,
      id,
      d.accountId || null,
      d.amountCents,
      d.txDate,
      d.note,
      now,
    );
    db.prepare('UPDATE savings_goals SET saved_cents = ?, is_completed = ? WHERE id = ? AND user_id = ?').run(
      newSaved,
      isCompleted,
      id,
      req.user!.id,
    );

    // Optionally add to main tracker under "Savings" income category!
    if (d.addToTracker && d.accountId) {
      const cb = db.prepare("SELECT id FROM cashbooks WHERE user_id = ? AND type = 'personal' LIMIT 1").get(req.user!.id) as
        | { id: string }
        | undefined;
      const cat = db
        .prepare("SELECT id, name FROM categories WHERE user_id = ? AND type = 'income' AND name = 'Savings' LIMIT 1")
        .get(req.user!.id) as { id: string; name: string } | undefined;
      const acc = db.prepare('SELECT id FROM accounts WHERE id = ? AND user_id = ?').get(d.accountId, req.user!.id);
      if (cb && acc) {
        db.prepare(`
          INSERT INTO transactions (
            id, user_id, cashbook_id, type, amount_cents, account_id, category_id, category_name,
            title, note, tx_date, tx_time, affects_balance, created_at, updated_at
          ) VALUES (?, ?, ?, 'income', ?, ?, ?, ?, ?, ?, ?, '12:00', 1, ?, ?)
        `).run(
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

    res.status(201).json({ ok: true, savedCents: newSaved, isCompleted: Boolean(isCompleted) });
  });

  app.delete('/api/goals/:id', requireAuth, (req: AuthedRequest, res) => {
    db.prepare('DELETE FROM savings_goals WHERE id = ? AND user_id = ?').run(String(req.params.id), req.user!.id);
    res.json({ ok: true });
  });

  // ---------------- SPLITS & IOUs ----------------
  app.get('/api/splits', requireAuth, (req: AuthedRequest, res) => {
    const rows = db
      .prepare("SELECT * FROM splits WHERE user_id = ? ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, tx_date DESC, created_at DESC")
      .all(req.user!.id) as Array<Record<string, unknown>>;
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

  app.post('/api/splits', requireAuth, (req: AuthedRequest, res) => {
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
    db.prepare(`
      INSERT INTO splits (id, user_id, direction, person_name, title, amount_cents, tx_date, due_date, status, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)
    `).run(id, req.user!.id, d.direction, d.personName, d.title, d.amountCents, d.txDate, d.dueDate, d.note, new Date().toISOString());
    res.status(201).json({ id });
  });

  app.patch('/api/splits/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const existing = db.prepare('SELECT * FROM splits WHERE id = ? AND user_id = ?').get(id, req.user!.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Split entry not found.' });
      return;
    }
    const status = req.body?.status === 'settled' ? 'settled' : 'open';
    const settledAt = status === 'settled' ? new Date().toISOString() : null;
    db.prepare('UPDATE splits SET status = ?, settled_at = ? WHERE id = ? AND user_id = ?').run(status, settledAt, id, req.user!.id);

    // Optional: automatically record the settlement in transactions
    if (status === 'settled' && req.body?.recordTransaction && typeof req.body?.accountId === 'string') {
      const cb = db.prepare("SELECT id FROM cashbooks WHERE user_id = ? AND type = 'personal' LIMIT 1").get(req.user!.id) as
        | { id: string }
        | undefined;
      const acc = db.prepare('SELECT id FROM accounts WHERE id = ? AND user_id = ?').get(req.body.accountId, req.user!.id);
      if (cb && acc) {
        const txType = existing.direction === 'owed_to_me' ? 'income' : 'expense';
        const catName = existing.direction === 'owed_to_me' ? 'Friends' : 'Social';
        const cat = db.prepare('SELECT id FROM categories WHERE user_id = ? AND type = ? AND name = ? LIMIT 1').get(req.user!.id, txType, catName) as
          | { id: string }
          | undefined;
        const now = new Date().toISOString();
        db.prepare(`
          INSERT INTO transactions (
            id, user_id, cashbook_id, type, amount_cents, account_id, category_id, category_name,
            title, note, tx_date, tx_time, affects_balance, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '12:00', 1, ?, ?)
        `).run(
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

  app.delete('/api/splits/:id', requireAuth, (req: AuthedRequest, res) => {
    db.prepare('DELETE FROM splits WHERE id = ? AND user_id = ?').run(String(req.params.id), req.user!.id);
    res.json({ ok: true });
  });

  // ---------------- RECURRING RULES ----------------
  app.get('/api/recurring', requireAuth, (req: AuthedRequest, res) => {
    const cycle = getCycleForDate(todayIso(), req.user!.monthly_start_day, 0);
    const rows = db
      .prepare(`
        SELECT r.*, a.name as account_name, c.name as category_name, c.color as category_color, cb.name as cashbook_name
        FROM recurring_rules r
        LEFT JOIN accounts a ON a.id = r.account_id
        LEFT JOIN categories c ON c.id = r.category_id
        LEFT JOIN cashbooks cb ON cb.id = r.cashbook_id
        WHERE r.user_id = ?
        ORDER BY r.active DESC, r.day_of_month ASC
      `)
      .all(req.user!.id) as Array<Record<string, unknown>>;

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
        active: Boolean(r.active),
        lastLoggedCycle: String(r.last_logged_cycle || ''),
        loggedThisCycle: String(r.last_logged_cycle || '') === cycle.cycleKey,
        note: String(r.note || ''),
      })),
    });
  });

  app.post('/api/recurring', requireAuth, (req: AuthedRequest, res) => {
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
    db.prepare(`
      INSERT INTO recurring_rules (id, user_id, cashbook_id, type, title, amount_cents, account_id, category_id, day_of_month, active, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(id, req.user!.id, d.cashbookId, d.type, d.title, d.amountCents, d.accountId, d.categoryId || null, d.dayOfMonth, d.note, new Date().toISOString());
    res.status(201).json({ id });
  });

  app.post('/api/recurring/:id/log', requireAuth, (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const rule = db.prepare('SELECT * FROM recurring_rules WHERE id = ? AND user_id = ?').get(id, req.user!.id) as
      | Record<string, unknown>
      | undefined;
    if (!rule) {
      res.status(404).json({ error: 'Recurring rule not found.' });
      return;
    }
    const cycle = getCycleForDate(todayIso(), req.user!.monthly_start_day, 0);
    const cat = rule.category_id
      ? (db.prepare('SELECT name FROM categories WHERE id = ?').get(String(rule.category_id)) as { name: string } | undefined)
      : undefined;
    const now = new Date().toISOString();
    const txId = createId('tx');
    db.prepare(`
      INSERT INTO transactions (
        id, user_id, cashbook_id, type, amount_cents, account_id, category_id, category_name,
        title, note, tx_date, tx_time, affects_balance, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '09:00', 1, ?, ?)
    `).run(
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
    db.prepare('UPDATE recurring_rules SET last_logged_cycle = ? WHERE id = ? AND user_id = ?').run(cycle.cycleKey, id, req.user!.id);
    res.status(201).json({ ok: true, transactionId: txId });
  });

  app.delete('/api/recurring/:id', requireAuth, (req: AuthedRequest, res) => {
    db.prepare('DELETE FROM recurring_rules WHERE id = ? AND user_id = ?').run(String(req.params.id), req.user!.id);
    res.json({ ok: true });
  });

  // ---------------- FULL BACKUP ----------------
  app.get('/api/export/backup.json', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const payload = {
      exportedAt: new Date().toISOString(),
      app: 'Pocketbook',
      profile: sanitizeUser(req.user!),
      accounts: db.prepare('SELECT * FROM accounts WHERE user_id = ?').all(uid),
      cashbooks: db.prepare('SELECT * FROM cashbooks WHERE user_id = ?').all(uid),
      categories: db.prepare('SELECT * FROM categories WHERE user_id = ?').all(uid),
      transactions: db.prepare('SELECT * FROM transactions WHERE user_id = ?').all(uid),
      budgets: db.prepare('SELECT * FROM category_budgets WHERE user_id = ?').all(uid),
      goals: db.prepare('SELECT * FROM savings_goals WHERE user_id = ?').all(uid),
      splits: db.prepare('SELECT * FROM splits WHERE user_id = ?').all(uid),
      recurring: db.prepare('SELECT * FROM recurring_rules WHERE user_id = ?').all(uid),
    };
    logSecurityEvent(db, uid, 'data_export', getClientIp(req), 'Exported JSON backup');
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="pocketbook-backup.json"');
    res.send(JSON.stringify(payload, null, 2));
  });

  // Error handler for unknown /api routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Serve built SPA in production
  const staticDir = options?.staticDir || path.join(process.cwd(), 'dist');
  if (fs.existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(path.join(staticDir, 'index.html'));
    });
  }

  // Global error handler (never leak stack traces)
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[Pocketbook API error]', err.message);
    res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
  });

  return app;
}
