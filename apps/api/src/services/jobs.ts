/** Durable Postgres-backed job queue. Idempotent workers, at-least-once delivery, retry with backoff. */
import type { Db } from "../db.ts";

export interface Job {
  id: number;
  kind: string;
  payload: Record<string, unknown>;
  attempts: number;
  max_attempts: number;
  priority: number;
}

export interface EnqueueOptions {
  priority?: number;
  maxAttempts?: number;
  runAfter?: Date;
}

export async function enqueue(
  db: Db,
  kind: string,
  payload: Record<string, unknown>,
  opts: EnqueueOptions = {},
): Promise<number> {
  const row = await db.one<{ id: number }>(
    `insert into jobs (kind, payload, priority, max_attempts, run_after)
     values ($1, $2::jsonb, $3, $4, $5)
     returning id`,
    [
      kind,
      JSON.stringify(payload),
      opts.priority ?? 0,
      opts.maxAttempts ?? 3,
      opts.runAfter ?? new Date(),
    ],
  );
  return Number(row!.id);
}

/** Claim the next runnable job with optimistic locking (safe for multiple workers). */
export async function claimNext(db: Db): Promise<Job | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const candidate = await db.one<{ id: number }>(
      `select id from jobs
        where status = 'queued' and run_after <= now()
        order by priority desc, id asc
        limit 1`,
    );
    if (!candidate) return null;
    const claimed = await db.one<Job>(
      `update jobs
          set status = 'running', attempts = attempts + 1, locked_at = now(), updated_at = now()
        where id = $1 and status = 'queued'
        returning id, kind, payload, attempts, max_attempts, priority`,
      [candidate.id],
    );
    if (claimed) {
      return { ...claimed, id: Number(claimed.id) };
    }
  }
  return null;
}

export async function markDone(db: Db, jobId: number): Promise<void> {
  await db.query("update jobs set status = 'done', updated_at = now(), last_error = null where id = $1", [jobId]);
}

export async function markFailed(db: Db, job: Job, error: string): Promise<void> {
  const retry = job.attempts < job.max_attempts;
  if (retry) {
    const backoffMs = Math.min(15 * 60 * 1000, 2000 * 2 ** job.attempts);
    await db.query(
      `update jobs
          set status = 'queued', last_error = $2, run_after = now() + ($3 || ' milliseconds')::interval,
              locked_at = null, updated_at = now()
        where id = $1`,
      [job.id, error.slice(0, 2000), String(backoffMs)],
    );
  } else {
    await db.query(
      "update jobs set status = 'failed', last_error = $2, updated_at = now() where id = $1",
      [job.id, error.slice(0, 2000)],
    );
  }
}

/** Reset jobs that were running when a worker crashed (locked for more than 10 minutes). */
export async function recoverStuckJobs(db: Db): Promise<number> {
  const rows = await db.query<{ id: number }>(
    `update jobs set status = 'queued', locked_at = null, updated_at = now()
      where status = 'running' and locked_at < now() - interval '10 minutes'
      returning id`,
  );
  return rows.length;
}

export async function jobStats(db: Db): Promise<Record<string, number>> {
  const rows = await db.query<{ status: string; count: string }>(
    "select status, count(*)::text as count from jobs group by status",
  );
  const out: Record<string, number> = { queued: 0, running: 0, done: 0, failed: 0 };
  for (const r of rows) out[r.status] = Number(r.count);
  return out;
}
