import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';

export type DbEngine = 'postgres' | 'sqlite';

export interface DbClient {
  engine: DbEngine;
  isPersistentCloud: boolean;
  dbLocationLabel: string;
  get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]>;
  run(sql: string, ...params: unknown[]): Promise<{ changes: number }>;
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: Omit<DbClient, 'transaction' | 'close' | 'exec'>) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/**
 * Safely converts SQLite-style `?` parameter placeholders to PostgreSQL `$1, $2, ...`
 * while skipping `?` characters inside single-quoted string literals.
 */
function toPgPlaceholders(sql: string): string {
  let out = '';
  let idx = 1;
  let inSingle = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      out += ch;
      if (inSingle && sql[i + 1] === "'") {
        out += "'";
        i++;
      } else {
        inSingle = !inSingle;
      }
      continue;
    }
    if (ch === '?' && !inSingle) {
      out += `$${idx++}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function normalizePgParams(params: unknown[]): unknown[] {
  return params.map((p) => (p === undefined ? null : p));
}

function createSqliteClient(dbPath: string): DbClient {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  const isMemory = dbPath === ':memory:';
  const baseOps = {
    engine: 'sqlite' as const,
    isPersistentCloud: false,
    dbLocationLabel: isMemory ? 'In-Memory SQLite' : `Local SQLite (${path.basename(dbPath)})`,
    async get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined> {
      const row = db.prepare(sql).get(...(normalizePgParams(params) as (string | number | null)[]));
      return row as T | undefined;
    },
    async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]> {
      const rows = db.prepare(sql).all(...(normalizePgParams(params) as (string | number | null)[]));
      return rows as T[];
    },
    async run(sql: string, ...params: unknown[]): Promise<{ changes: number }> {
      const info = db.prepare(sql).run(...(normalizePgParams(params) as (string | number | null)[]));
      return { changes: Number(info.changes || 0) };
    },
  };

  return {
    ...baseOps,
    async exec(sql: string) {
      db.exec(sql);
    },
    async transaction<T>(fn: (tx: Omit<DbClient, 'transaction' | 'close' | 'exec'>) => Promise<T>): Promise<T> {
      db.exec('BEGIN');
      try {
        const result = await fn(baseOps);
        db.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore
        }
        throw err;
      }
    },
    async close() {
      db.close();
    },
  };
}

function createPostgresClient(connectionString: string): DbClient {
  const isLocal = /localhost|127\.0\.0\.1/.test(connectionString);
  const pool = new pg.Pool({
    connectionString,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
  });

  // Prevent unhandled pool errors from crashing the server on idle disconnects
  pool.on('error', (err) => {
    console.error('[Pocketbook PG pool warning]', err.message);
  });

  function makeOps(queryable: { query: (text: string, values?: unknown[]) => Promise<pg.QueryResult> }) {
    return {
      engine: 'postgres' as const,
      isPersistentCloud: true,
      dbLocationLabel: 'PostgreSQL Cloud (Persistent)',
      async get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined> {
        const res = await queryable.query(toPgPlaceholders(sql), normalizePgParams(params));
        return res.rows[0] as T | undefined;
      },
      async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]> {
        const res = await queryable.query(toPgPlaceholders(sql), normalizePgParams(params));
        return res.rows as T[];
      },
      async run(sql: string, ...params: unknown[]): Promise<{ changes: number }> {
        const res = await queryable.query(toPgPlaceholders(sql), normalizePgParams(params));
        return { changes: Number(res.rowCount || 0) };
      },
    };
  }

  const rootOps = makeOps(pool);
  return {
    ...rootOps,
    async exec(sql: string) {
      await pool.query(sql);
    },
    async transaction<T>(fn: (tx: Omit<DbClient, 'transaction' | 'close' | 'exec'>) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(makeOps(client));
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // ignore
        }
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}

export async function createDatabaseClient(options?: { dbPath?: string; databaseUrl?: string }): Promise<DbClient> {
  const databaseUrl = options?.databaseUrl ?? process.env.DATABASE_URL;
  if (databaseUrl && databaseUrl.trim().length > 0) {
    const client = createPostgresClient(databaseUrl.trim());
    // Verify connectivity with a quick ping
    await client.get('SELECT 1 as ok');
    return client;
  }
  const dbPath =
    options?.dbPath ||
    process.env.POCKETBOOK_DB_PATH ||
    path.join(process.cwd(), 'data', 'pocketbook.sqlite');
  return createSqliteClient(dbPath);
}
