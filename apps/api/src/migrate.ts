import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getDb } from "./db.ts";
import type { Db } from "./db.ts";

const here = path.dirname(fileURLToPath(import.meta.url));

export function migrationsDir(): string {
  // Works from src (tsx) and dist (compiled) layouts alike.
  const candidates = [path.join(here, "migrations"), path.join(here, "..", "src", "migrations")];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error("migrations directory not found");
}

/** Apply all pending SQL migrations. Idempotent. */
export async function migrate(db: Db): Promise<string[]> {
  await db.exec(`create table if not exists schema_migrations (
    version text primary key,
    applied_at timestamptz not null default now()
  );`);
  const applied = new Set(
    (await db.query<{ version: string }>("select version from schema_migrations")).map((r) => r.version),
  );
  const dir = migrationsDir();
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const newlyApplied: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(dir, file), "utf8");
    await db.exec(sql);
    await db.query("insert into schema_migrations (version) values ($1)", [file]);
    newlyApplied.push(file);
  }
  return newlyApplied;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const db = await getDb();
  const applied = await migrate(db);
  console.log(applied.length ? `Applied migrations: ${applied.join(", ")}` : "Database is up to date.");
  await db.close();
}
