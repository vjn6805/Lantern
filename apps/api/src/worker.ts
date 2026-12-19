/** Background job worker. Runs embedded in the API (EMBEDDED_WORKER=true) or standalone. */
import { pathToFileURL } from "node:url";
import { getDb, type Db } from "./db.ts";
import { claimNext, markDone, markFailed, recoverStuckJobs, type Job } from "./services/jobs.ts";
import { processSubmission, runAiJob, runSimilarityJob } from "./services/submissions.ts";
import { signWebhook } from "./services/events.ts";
import { env } from "./env.ts";
import { inc, logEvent } from "./services/metrics.ts";

export async function deliverWebhookJob(db: Db, deliveryId: string): Promise<void> {
  const row = await db.one<{
    id: string;
    webhook_id: string;
    event_type: string;
    payload: Record<string, unknown>;
    attempts: number;
    url: string;
    secret: string;
    active: boolean;
  }>(
    `select d.id, d.webhook_id, d.event_type, d.payload, d.attempts, w.url, w.secret, w.active
       from webhook_deliveries d join webhooks w on w.id = d.webhook_id
      where d.id = $1`,
    [deliveryId],
  );
  if (!row) return;
  if (!row.active) {
    await db.query("update webhook_deliveries set status = 'failed', last_error = 'webhook disabled' where id = $1", [deliveryId]);
    return;
  }
  const body = JSON.stringify(row.payload);
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = signWebhook(row.secret, timestamp, body);
  let status: number | null = null;
  let error: string | null = null;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(row.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": "Lantern-Webhook/1.0",
        "x-lantern-signature": signature,
        "x-lantern-event": row.event_type,
        "x-lantern-delivery": deliveryId,
      },
      body,
      signal: controller.signal,
      redirect: "error",
    });
    clearTimeout(timeout);
    status = res.status;
    if (!res.ok) error = `HTTP ${res.status}`;
  } catch (err) {
    error = (err as Error).message || "network error";
  }
  if (!error && status !== null && status >= 200 && status < 300) {
    await db.query(
      "update webhook_deliveries set status = 'delivered', attempts = attempts + 1, last_attempt_at = now(), response_status = $2, last_error = null where id = $1",
      [deliveryId, status],
    );
    inc("webhooks.delivered");
    return;
  }
  await db.query(
    "update webhook_deliveries set attempts = attempts + 1, last_attempt_at = now(), response_status = $2, last_error = $3 where id = $1",
    [deliveryId, status, error],
  );
  throw new Error(`Webhook delivery failed: ${error}`);
}

export async function handleJob(db: Db, job: Job): Promise<void> {
  const payload = job.payload as Record<string, unknown>;
  switch (job.kind) {
    case "extract_submission":
      await processSubmission(db, String(payload.submissionId));
      break;
    case "run_similarity":
      await runSimilarityJob(db, String(payload.submissionId), payload.settings as Record<string, unknown> | undefined);
      break;
    case "run_ai":
      await runAiJob(db, String(payload.submissionId));
      break;
    case "deliver_webhook":
      await deliverWebhookJob(db, String(payload.deliveryId));
      break;
    case "noop":
      break;
    default:
      throw new Error(`Unknown job kind: ${job.kind}`);
  }
}

export async function runJobOnce(db: Db): Promise<boolean> {
  const job = await claimNext(db);
  if (!job) return false;
  try {
    await handleJob(db, job);
    await markDone(db, job.id);
    inc(`jobs.done.${job.kind}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await markFailed(db, job, message);
    inc(`jobs.failed.${job.kind}`);
    logEvent("warn", "job failed", { jobId: job.id, kind: job.kind, attempts: job.attempts, message });
  }
  return true;
}

export interface WorkerHandle {
  stop(): void;
}

/** Process queued jobs until the queue is empty (used by tests, seeding and CLI tools). */
export async function drainJobs(db: Db, maxJobs = 100): Promise<number> {
  let count = 0;
  while (count < maxJobs) {
    const worked = await runJobOnce(db);
    if (!worked) break;
    count += 1;
  }
  return count;
}

/** Start the polling worker loop. Returns a handle with a stop function. */
export function startWorker(db: Db, opts: { pollMs?: number; onIdle?: () => void } = {}): WorkerHandle {
  const pollMs = opts.pollMs ?? 400;
  let stopped = false;
  let timer: NodeJS.Timeout | null = null;
  (async () => {
    await recoverStuckJobs(db).catch(() => 0);
    const loop = async (): Promise<void> => {
      if (stopped) return;
      try {
        const worked = await runJobOnce(db);
        if (!worked) opts.onIdle?.();
        timer = setTimeout(() => void loop(), worked ? 20 : pollMs);
      } catch (err) {
        logEvent("error", "worker loop error", { message: (err as Error).message });
        timer = setTimeout(() => void loop(), pollMs * 2);
      }
    };
    void loop();
  })();
  return {
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const db = await getDb();
  logEvent("info", "worker started", { pid: process.pid, embedded: env.embeddedWorker });
  startWorker(db, { pollMs: 500 });
  const shutdown = async () => {
    logEvent("info", "worker stopping", { pid: process.pid });
    await db.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
