# Pocketbook

A personal expense, income, and multi-cashbook tracker built for college students.

## Features

- **Animated Bucket-Splash Login & Persistent Sessions** — Vibrant animated sign-in/sign-up screen with a 1-year sliding `HttpOnly` session so you stay logged in continuously across visits.
- **High-Security Authentication** — Salted `scrypt` password hashing (`timingSafeEqual`), SHA-256 hashed server-side sessions, CSRF header/origin verification, rate limiting, security headers, active session management, and security event logs.
- **Dual Database Support (PostgreSQL + SQLite)** — Uses permanent cloud **PostgreSQL** whenever `DATABASE_URL` is set (Neon / Supabase / Render Postgres) so data **never resets** on free-tier container restarts, and falls back to built-in **Node 24 SQLite** locally.
- **Exact Integer-Cent Accounting** — Stores all amounts in minor units (paise/cents) so even tiny expenses (`₹5.50`, `₹0.50`) deduct accurately with zero floating-point drift.
- **Animated Mascot, Splash Celebrations & `Ctrl+K` Quick Jump** — Dynamic mascot reacting to your savings health, celebratory splash bursts on income/savings deposits, smart student insights (`Avg / Day`, `Top Category`, `Projected Cycle End`, `Balance Runway`), and a `Ctrl+K` command palette.
- **Dashboard & Accounts** — Displays **Total Balance** (Bank + Cash split), **Income**, **Expenses**, savings rate, safe-to-spend per day, individual account balance cards, 6-cycle trend chart, and spending breakdown donut.
- **Multiple Bank Accounts, Cash & Transfers** — Choose a default bank on sign-up, add more banks/UPI/wallets, track physical cash separately, and record ATM withdrawals or transfers without inflating income/expense totals.
- **Income & Expense Categories** — Defaults tailored for students (`Family`, `Friends`, `SIP`, `Savings`, `Interest`, `Arrear`, `Pocket Money`, `Monthly Amt`, `Others` | `Shopping`, `Food`, `Snacks & Tea`, `Entertainment`, `Clothing`, `Transport`, `Social`, `Others`) plus custom categories.
- **Interactive Calendar & Quick Entry** — Visual calendar picker, student quick presets (`Chai / Tea`, `Canteen Lunch`, `Auto / Bus Fare`, etc.), live source balance preview, and a monthly Calendar view.
- **Printable Cashbook Statements** — Filter by month, cashbook, account, and type (Full / Expenses / Income) with a running balance column, A4 print layout, and formula-injection-safe CSV export.
- **Project, Team & Business Cashbooks** — Separate ledgers with budgets, optional personal-balance linking, per-member contribution tracking for teams, and profit margin for side-hustles.
- **Student Tools** — **Allowance Planner** (calculates exact daily & weekly safe spend after fixed bills + target savings), monthly expense & savings budgets, per-category caps, **Savings Goals (Piggy Banks)**, **Splits & IOUs**, and **Monthly Recurring** entries.
- **Themes, Accent Colors & Font Sizes** — `Clean Light`, `Warm Paper`, and `Midnight Slate` themes, 4 accents, and 4 font sizes (`14px`–`18px`).

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Recharts, Lucide Icons
- **Backend**: Express 5, TypeScript, Node.js 24, PostgreSQL (`pg`) / native `node:sqlite`, Zod

## Permanent Free Deployment on Render + Neon Postgres (Never Loses Data!)

1. Create a **free PostgreSQL database** at [neon.tech](https://neon.tech) (takes ~30 seconds, no credit card needed) and copy the `postgresql://...` connection string.
2. In your **Render Web Service** → **Environment** → **Add Environment Variable**:
   - Key: `DATABASE_URL`
   - Value: your Neon `postgresql://...` connection string
   - Also keep `NODE_ENV=production` and `POCKETBOOK_HTTPS=1`.
3. Click **Save Changes** (Render automatically redeploys).
4. Open **Settings → Security & Privacy** in Pocketbook — the badge will show **`Persistent Cloud` · `PostgreSQL Cloud (Persistent)`**. Your account, login session, banks, cash, and expenses will now survive every restart forever!

## Quick Start (Local)

```bash
npm install
npm run build
npm start
```

Open `http://localhost:3847`.

### Tests & Type Check

```bash
npm run typecheck
npm test
```
