import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { initDatabase } from '../server/db.js';
import { createApp } from '../server/app.js';
import { getCycleForDate } from '../server/cycle.js';

describe('Pocketbook API & Security Suite', () => {
  let server: http.Server;
  let baseUrl: string;
  let cookieA = '';
  let cookieB = '';
  let bankAccId = '';
  let cashAccId = '';
  let personalCbId = '';

  before(async () => {
    const db = await initDatabase(':memory:');
    const app = createApp(db);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  async function req(
    method: string,
    path: string,
    opts?: { body?: unknown; cookie?: string; skipCsrf?: boolean },
  ) {
    const headers: Record<string, string> = {};
    if (!opts?.skipCsrf) headers['X-Requested-With'] = 'Pocketbook';
    if (opts?.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts?.cookie) headers['Cookie'] = opts.cookie;
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const setCookie = res.headers.get('set-cookie');
    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(text);
    } catch {
      // non-json response (CSV)
    }
    return { status: res.status, json, text, setCookie };
  }

  it('calculates custom monthly start cycles accurately', () => {
    const c1 = getCycleForDate('2026-12-10', 5, 0);
    assert.equal(c1.startDate, '2026-12-05');
    assert.equal(c1.endDate, '2027-01-04');

    const c2 = getCycleForDate('2026-12-03', 5, 0);
    assert.equal(c2.startDate, '2026-11-05');
    assert.equal(c2.endDate, '2026-12-04');

    const c3 = getCycleForDate('2026-02-15', 1, 0);
    assert.equal(c3.startDate, '2026-02-01');
    assert.equal(c3.endDate, '2026-02-28');
  });

  it('blocks state-changing API requests missing CSRF header', async () => {
    const res = await req('POST', '/api/auth/login', {
      body: { email: 'a@test.com', password: 'Password123!' },
      skipCsrf: true,
    });
    assert.equal(res.status, 403);
  });

  it('rejects unauthenticated access to protected routes', async () => {
    const res = await req('GET', '/api/dashboard');
    assert.equal(res.status, 401);
  });

  it('signs up User A with default bank + cash wallet + required categories', async () => {
    const res = await req('POST', '/api/auth/signup', {
      body: {
        name: 'Aarav Student',
        email: 'aarav@college.edu',
        password: 'StrongPassword#2026',
        collegeName: 'NIT Campus',
        currency: 'INR',
        monthlyStartDay: 5,
        bankName: 'State Bank of India (SBI)',
        bankLabel: 'SBI Primary',
        bankLast4: '4821',
        bankOpeningBalanceCents: 100000, // ₹1,000.00
        cashOpeningBalanceCents: 25000,  // ₹250.00
      },
    });
    assert.equal(res.status, 201);
    assert.ok(res.setCookie?.includes('HttpOnly'));
    assert.ok(res.setCookie?.includes('Max-Age=31536000'), 'Session cookie should persist continuously for 1 year');
    cookieA = res.setCookie!.split(';')[0];

    const accRes = await req('GET', '/api/accounts', { cookie: cookieA });
    assert.equal(accRes.status, 200);
    assert.equal(accRes.json.totalBalanceCents, 125000);
    assert.equal(accRes.json.bankTotalCents, 100000);
    assert.equal(accRes.json.cashTotalCents, 25000);

    const accounts = accRes.json.accounts as Array<{ id: string; type: string }>;
    bankAccId = accounts.find((a) => a.type === 'bank')!.id;
    cashAccId = accounts.find((a) => a.type === 'cash')!.id;

    const cbRes = await req('GET', '/api/cashbooks', { cookie: cookieA });
    personalCbId = (cbRes.json.cashbooks as Array<{ id: string }>)[0].id;

    // Verify all requested Income & Expense categories exist
    const catRes = await req('GET', '/api/categories', { cookie: cookieA });
    const cats = catRes.json.categories as Array<{ type: string; name: string }>;
    const incNames = cats.filter((c) => c.type === 'income').map((c) => c.name);
    const expNames = cats.filter((c) => c.type === 'expense').map((c) => c.name);
    for (const needed of ['Family', 'Friends', 'SIP', 'Savings', 'Interest', 'Arrear', 'Pocket Money', 'Monthly Amt', 'Others']) {
      assert.ok(incNames.includes(needed), `Missing income category: ${needed}`);
    }
    for (const needed of ['Shopping', 'Food', 'Snacks & Tea', 'Entertainment', 'Clothing', 'Transport', 'Social', 'Others']) {
      assert.ok(expNames.includes(needed), `Missing expense category: ${needed}`);
    }
  });

  it('tracks tiny decimal expenses, income, transfers, and exact source balances', async () => {
    const today = new Date().toISOString().slice(0, 10);

    // Income ₹500 to Bank
    const inc = await req('POST', '/api/transactions', {
      cookie: cookieA,
      body: {
        cashbookId: personalCbId,
        type: 'income',
        amountCents: 50000,
        accountId: bankAccId,
        categoryName: 'Pocket Money',
        title: 'Dad pocket money',
        txDate: today,
      },
    });
    assert.equal(inc.status, 201);

    // Tiny expense ₹5.50 from Cash
    const tiny = await req('POST', '/api/transactions', {
      cookie: cookieA,
      body: {
        cashbookId: personalCbId,
        type: 'expense',
        amountCents: 550,
        accountId: cashAccId,
        categoryName: 'Snacks & Tea',
        title: '=SUM(A1:A2) Chai', // also tests CSV formula-injection guard!
        txDate: today,
      },
    });
    assert.equal(tiny.status, 201);

    // ATM Transfer ₹200 from Bank -> Cash
    const xfer = await req('POST', '/api/transactions', {
      cookie: cookieA,
      body: {
        cashbookId: personalCbId,
        type: 'transfer',
        amountCents: 20000,
        accountId: bankAccId,
        toAccountId: cashAccId,
        title: 'ATM withdrawal',
        txDate: today,
      },
    });
    assert.equal(xfer.status, 201);

    // Verify exact balances:
    // Bank: 1000.00 + 500.00 - 200.00 = 1300.00 (130000)
    // Cash: 250.00 - 5.50 + 200.00 = 444.50 (44450)
    // Total: 1744.50 (174450)
    const accRes = await req('GET', '/api/accounts', { cookie: cookieA });
    assert.equal(accRes.json.bankTotalCents, 130000);
    assert.equal(accRes.json.cashTotalCents, 44450);
    assert.equal(accRes.json.totalBalanceCents, 174450);

    // Verify CSV neutralizes formula injection
    const csvRes = await req('GET', '/api/transactions/export.csv', { cookie: cookieA });
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.text.includes(`"'=SUM(A1:A2) Chai"`));
  });

  it('supports Project, Team, and Business cashbooks independently', async () => {
    const today = new Date().toISOString().slice(0, 10);
    for (const type of ['project', 'team', 'business']) {
      const created = await req('POST', '/api/cashbooks', {
        cookie: cookieA,
        body: {
          name: `Test ${type}`,
          type,
          members: type === 'team' ? ['Aarav', 'Priya'] : [],
          includeInPersonal: false,
        },
      });
      assert.equal(created.status, 201);
      const id = String(created.json.id);

      const entry = await req('POST', '/api/transactions', {
        cookie: cookieA,
        body: {
          cashbookId: id,
          type: 'expense',
          amountCents: 1000,
          accountId: cashAccId,
          title: `${type} item`,
          txDate: today,
          memberName: type === 'team' ? 'Priya' : '',
          affectsBalance: false,
        },
      });
      assert.equal(entry.status, 201);
    }

    // Personal total balance remains untouched because affectsBalance = false!
    const accRes = await req('GET', '/api/accounts', { cookie: cookieA });
    assert.equal(accRes.json.totalBalanceCents, 174450);
  });

  it('enforces strict tenant isolation between users', async () => {
    const signupB = await req('POST', '/api/auth/signup', {
      body: {
        name: 'Other User',
        email: 'other@college.edu',
        password: 'AnotherPassword#99',
        currency: 'USD',
        monthlyStartDay: 1,
        bankName: 'Chase',
      },
    });
    assert.equal(signupB.status, 201);
    cookieB = signupB.setCookie!.split(';')[0];

    const listB = await req('GET', '/api/transactions', { cookie: cookieB });
    assert.equal((listB.json.transactions as unknown[]).length, 0);

    // User B tries to log transaction into User A's cashbook -> blocked!
    const sneak = await req('POST', '/api/transactions', {
      cookie: cookieB,
      body: {
        cashbookId: personalCbId,
        type: 'expense',
        amountCents: 100,
        accountId: bankAccId,
        title: 'Sneaky',
        txDate: '2026-12-19',
      },
    });
    assert.equal(sneak.status, 400);
  });

  it('supports savings goals with tracker integration, splits settle, and recurring log', async () => {
    // Savings goal
    const goal = await req('POST', '/api/goals', {
      cookie: cookieA,
      body: { name: 'Laptop Fund', targetCents: 5000000 },
    });
    assert.equal(goal.status, 201);
    const contrib = await req('POST', `/api/goals/${goal.json.id}/contribute`, {
      cookie: cookieA,
      body: { amountCents: 10000, accountId: bankAccId, addToTracker: true },
    });
    assert.equal(contrib.status, 201);
    assert.equal(contrib.json.savedCents, 10000);

    // Split & settle
    const split = await req('POST', '/api/splits', {
      cookie: cookieA,
      body: { direction: 'owed_to_me', personName: 'Rohan', title: 'Movie', amountCents: 25000 },
    });
    assert.equal(split.status, 201);
    const settled = await req('PATCH', `/api/splits/${split.json.id}`, {
      cookie: cookieA,
      body: { status: 'settled', recordTransaction: true, accountId: cashAccId },
    });
    assert.equal(settled.status, 200);

    // Recurring rule & 1-click log
    const rec = await req('POST', '/api/recurring', {
      cookie: cookieA,
      body: { cashbookId: personalCbId, type: 'expense', title: 'Hostel Mess', amountCents: 300000, accountId: bankAccId, dayOfMonth: 5 },
    });
    assert.equal(rec.status, 201);
    const logged = await req('POST', `/api/recurring/${rec.json.id}/log`, { cookie: cookieA });
    assert.equal(logged.status, 201);

    // Health check reports persistence metadata
    const health = await req('GET', '/api/health');
    assert.equal(health.status, 200);
    assert.ok(health.json.persistence);

    // Dashboard returns smart student insights
    const dash = await req('GET', '/api/dashboard', { cookie: cookieA });
    assert.equal(dash.status, 200);
    assert.ok(dash.json.insights);
  });

  it('supports Primary -> Secondary Expense + PhonePe Savings distribute, income-triggered cycle, and emergency boost', async () => {
    // Add Secondary Expense Bank + PhonePe Savings Vault
    const addExp = await req('POST', '/api/accounts', {
      cookie: cookieA,
      body: { name: 'HDFC Expense', type: 'bank', bankName: 'HDFC', role: 'expense', upiId: 'student@ybl', openingBalanceCents: 0 },
    });
    assert.equal(addExp.status, 201);
    const expAcc = (addExp.json.accounts as Array<{ id: string; role: string }>).find((a) => a.role === 'expense')!;

    const addSav = await req('POST', '/api/accounts', {
      cookie: cookieA,
      body: { name: 'PhonePe Wallet', type: 'wallet', bankName: 'PhonePe', role: 'savings', upiId: 'student-save@ybl', openingBalanceCents: 0 },
    });
    assert.equal(addSav.status, 201);
    const savAcc = (addSav.json.accounts as Array<{ id: string; role: string }>).find((a) => a.role === 'savings')!;

    // Distribute ₹10,000 incoming into ₹4,000 Expense Budget + ₹6,000 PhonePe Savings Vault & start cycle today
    const dist = await req('POST', '/api/money-flow/distribute', {
      cookie: cookieA,
      body: {
        incomeAccountId: bankAccId,
        expenseAccountId: expAcc.id,
        savingsAccountId: savAcc.id,
        recordIncomeCents: 1000000,
        incomeTitle: 'Allowance Received',
        expenseAmountCents: 400000,
        savingsAmountCents: 600000,
        setStrictBudget: true,
        startNewCycle: true,
      },
    });
    assert.equal(dist.status, 201);
    assert.equal((dist.json.user as { cycleMode: string; monthlyExpenseBudgetCents: number }).cycleMode, 'income_triggered');
    assert.equal((dist.json.user as { monthlyExpenseBudgetCents: number }).monthlyExpenseBudgetCents, 400000);
    assert.equal((dist.json.transfers as unknown[]).length, 2);

    // Emergency boost ₹500 from PhonePe Savings Vault -> Expense Account
    const emg = await req('POST', '/api/money-flow/emergency-boost', {
      cookie: cookieA,
      body: {
        amountCents: 50000,
        reason: 'Medical checkup',
        savingsAccountId: savAcc.id,
        expenseAccountId: expAcc.id,
      },
    });
    assert.equal(emg.status, 201);
    assert.equal(emg.json.previousBudgetCents, 400000);
    assert.equal(emg.json.newBudgetCents, 450000);

    // Summary reflects exact balances: Expense Acct = ₹4,500, Savings Vault = ₹5,500, 1 emergency draw logged
    const summary = await req('GET', '/api/money-flow/summary', { cookie: cookieA });
    assert.equal(summary.status, 200);
    assert.equal((summary.json.expenseAccount as { balanceCents: number }).balanceCents, 450000);
    assert.equal((summary.json.savingsAccount as { balanceCents: number }).balanceCents, 550000);
    assert.equal((summary.json.emergencyDraws as unknown[]).length, 1);

    // Blocks emergency boost larger than Savings Vault balance
    const tooBig = await req('POST', '/api/money-flow/emergency-boost', {
      cookie: cookieA,
      body: {
        amountCents: 99999999,
        reason: 'Too large',
        savingsAccountId: savAcc.id,
        expenseAccountId: expAcc.id,
      },
    });
    assert.equal(tooBig.status, 400);

    // Undo Emergency Boost -> budget reverts from 4500 to 4000, Savings Vault reverts to 6000, Expense Acct to 4000!
    const undo1 = await req('POST', '/api/money-flow/undo', { cookie: cookieA });
    assert.equal(undo1.status, 200);
    assert.equal((undo1.json.user as { monthlyExpenseBudgetCents: number }).monthlyExpenseBudgetCents, 400000);
    const afterUndo1 = await req('GET', '/api/money-flow/summary', { cookie: cookieA });
    assert.equal((afterUndo1.json.expenseAccount as { balanceCents: number }).balanceCents, 400000);
    assert.equal((afterUndo1.json.savingsAccount as { balanceCents: number }).balanceCents, 600000);
    assert.equal((afterUndo1.json.emergencyDraws as unknown[]).length, 0);

    // Multi-step undo: Undo Distribute -> reverts Expense Acct & Savings Vault to 0 and budget to 0!
    const undo2 = await req('POST', '/api/money-flow/undo', { cookie: cookieA });
    assert.equal(undo2.status, 200);
    assert.equal((undo2.json.user as { monthlyExpenseBudgetCents: number }).monthlyExpenseBudgetCents, 0);
    const afterUndo2 = await req('GET', '/api/money-flow/summary', { cookie: cookieA });
    assert.equal((afterUndo2.json.expenseAccount as { balanceCents: number }).balanceCents, 0);
    assert.equal((afterUndo2.json.savingsAccount as { balanceCents: number }).balanceCents, 0);
  });
});
