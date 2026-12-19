# Pocketbook

A personal expense, income, and multi-cashbook tracker built for college students.

## Features

- **Animated Bucket-Splash Login & Persistent Sessions** — Vibrant animated sign-in/sign-up screen with a 1-year sliding `HttpOnly` session so you stay logged in continuously across visits.
- **High-Security Authentication** — Salted `scrypt` password hashing (`timingSafeEqual`), SHA-256 hashed server-side sessions in SQLite, CSRF header/origin verification, rate limiting, security headers, active session management, and security event logs.
- **Exact Integer-Cent Accounting** — Stores all amounts in minor units (paise/cents) so even tiny expenses (`₹5.50`, `₹0.50`) deduct accurately with zero floating-point drift.
- **Dashboard & Accounts** — Displays **Total Balance** (Bank + Cash split), **Income**, **Expenses**, savings rate, safe-to-spend per day, individual account balance cards, 6-cycle trend chart, and spending breakdown donut.
- **Multiple Bank Accounts, Cash & Transfers** — Choose a default bank on sign-up, add more banks/UPI/wallets, track physical cash separately, and record ATM withdrawals or transfers without inflating income/expense totals.
- **Income & Expense Categories** — Defaults tailored for students (`Family`, `Friends`, `SIP`, `Savings`, `Interest`, `Arrear`, `Pocket Money`, `Monthly Amt`, `Others` | `Shopping`, `Food`, `Snacks & Tea`, `Entertainment`, `Clothing`, `Transport`, `Social`, `Others`) plus custom categories.
- **Interactive Calendar & Quick Entry** — Visual calendar picker, student quick presets (`Chai / Tea`, `Canteen Lunch`, `Auto / Bus Fare`, etc.), live source balance preview, and a monthly Calendar view.
- **Printable Cashbook Statements** — Filter by month, cashbook, account, and type (Full / Expenses / Income) with a running balance column, A4 print layout, and formula-injection-safe CSV export.
- **Project, Team & Business Cashbooks** — Separate ledgers with budgets, optional personal-balance linking, per-member contribution tracking for teams, and profit margin for side-hustles.
- **Student Tools** — Monthly expense & savings budgets, per-category caps, **Savings Goals (Piggy Banks)**, **Splits & IOUs** (`Friends owe you` / `You owe friends`), and **Monthly Recurring** bills/allowances.
- **Themes, Accent Colors & Font Sizes** — `Clean Light`, `Warm Paper`, and `Midnight Slate` themes, 4 accents, and 4 font sizes (`14px`–`18px`).

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Recharts, Lucide Icons
- **Backend**: Express 5, TypeScript, Node.js 24 native `node:sqlite` (`DatabaseSync`, WAL mode), Zod

## Quick Start (Local)

```bash
npm install
npm run build
npm start
```

Open `http://localhost:3847`.

### Development

```bash
npm run dev
```

### Tests & Type Check

```bash
npm run typecheck
npm test
```

## Cloud Deployment (Persistent SQLite)

> Pocketbook uses Node 24's built-in SQLite database (`node:sqlite`), so deploy it on a host with a **persistent disk/volume** (not Vercel serverless, which wipes local files on cold starts).

### Option 1: Render (`render.yaml` Blueprint)
1. Go to [render.com](https://render.com) → **New → Blueprint**.
2. Connect `https://github.com/Prajwal1122485/PocketBook`.
3. Render automatically reads `render.yaml`, builds the Node 24 `Dockerfile`, mounts a 1 GB persistent disk at `/var/data`, and sets `POCKETBOOK_DB_PATH=/var/data/pocketbook.sqlite`.
*(Note: Render requires the Starter plan or higher for persistent disks.)*

### Option 2: Railway (`railway.toml`)
1. Go to [railway.app](https://railway.app) → **New Project → Deploy from GitHub repo**.
2. Select `Prajwal1122485/PocketBook` — Railway automatically detects `railway.toml` + `Dockerfile`.
3. Open **Service → Volumes → Add Volume** and mount it to `/var/data`.
4. Set environment variable `POCKETBOOK_DB_PATH=/var/data/pocketbook.sqlite` and `POCKETBOOK_HTTPS=1`.
5. Generate a public domain under **Settings → Networking**.
