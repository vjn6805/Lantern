import { env } from "./env.ts";

export interface Db {
  readonly dialect: "pglite" | "pg";
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  one<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  exec(sql: string): Promise<void>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

function wrapPglite(pg: any): Db {
  const db: Db = {
    dialect: "pglite",
    async query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      const res = await pg.query(sql, params);
      return (res.rows ?? []) as T[];
    },
    async one<T>(sql: string, params: unknown[] = []): Promise<T | null> {
      const rows = await db.query<T>(sql, params);
      return rows[0] ?? null;
    },
    async exec(sql: string): Promise<void> {
      await pg.exec(sql);
    },
    async tx<T>(fn: (d: Db) => Promise<T>): Promise<T> {
      // PGlite is single-connection: run the callback directly.
      return fn(db);
    },
    async close() {
      await pg.close();
    },
  };
  return db;
}

function wrapPg(pool: any, client?: any): Db {
  const runner = client ?? pool;
  const db: Db = {
    dialect: "pg",
    async query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      const res = await runner.query(sql, params);
      return (res.rows ?? []) as T[];
    },
    async one<T>(sql: string, params: unknown[] = []): Promise<T | null> {
      const rows = await db.query<T>(sql, params);
      return rows[0] ?? null;
    },
    async exec(sql: string): Promise<void> {
      await runner.query(sql);
    },
    async tx<T>(fn: (d: Db) => Promise<T>): Promise<T> {
      if (client) return fn(db);
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        const result = await fn(wrapPg(pool, c));
        await c.query("COMMIT");
        return result;
      } catch (err) {
        await c.query("ROLLBACK").catch(() => undefined);
        throw err;
      } finally {
        c.release();
      }
    },
    async close() {
      if (client) return;
      await pool.end();
    },
  };
  return db;
}

let cached: Db | null = null;

/** Create (or reuse) the database adapter. PGlite when DATABASE_URL is empty, else PostgreSQL. */
export async function getDb(): Promise<Db> {
  if (cached) return cached;
  if (env.databaseUrl) {
    const pg = await import("pg");
    const Pool = pg.default.Pool;
    const pool = new Pool({ connectionString: env.databaseUrl, max: 10 });
    cached = wrapPg(pool);
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const fs = await import("node:fs");
    const path = await import("node:path");
    const dir = path.resolve(env.pgliteDir);
    fs.mkdirSync(dir, { recursive: true });
    const pg = new PGlite(dir);
    await pg.waitReady;
    cached = wrapPglite(pg);
  }
  return cached;
}

/** In-memory database for tests (PGlite, no disk). */
export async function createMemoryDb(): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = new PGlite();
  await pg.waitReady;
  return wrapPglite(pg);
}

export function setDb(db: Db): void {
  cached = db;
}
