/** Webhook event emission and HMAC signing. */
import crypto from "node:crypto";
import type { Db } from "../db.ts";
import { enqueue } from "./jobs.ts";

export type EventType =
  | "submission.complete"
  | "similarity.complete"
  | "similarity.updated"
  | "ai.complete";

export const EVENT_TYPES: EventType[] = [
  "submission.complete",
  "similarity.complete",
  "similarity.updated",
  "ai.complete",
];

export interface EventPayload {
  id: string;
  type: EventType;
  schema_version: "1.0";
  created_at: string;
  institution_id: string;
  data: Record<string, unknown>;
}

/** Create pending deliveries for every active webhook subscribed to the event. */
export async function emitEvent(
  db: Db,
  institutionId: string | null,
  type: EventType,
  data: Record<string, unknown>,
): Promise<number> {
  if (!institutionId) return 0;
  const webhooks = await db.query<{ id: string }>(
    "select id from webhooks where institution_id = $1 and active = true and $2 = any(event_types)",
    [institutionId, type],
  );
  const payload: EventPayload = {
    id: crypto.randomUUID(),
    type,
    schema_version: "1.0",
    created_at: new Date().toISOString(),
    institution_id: institutionId,
    data,
  };
  for (const wh of webhooks) {
    const delivery = await db.one<{ id: string }>(
      `insert into webhook_deliveries (id, webhook_id, event_type, payload)
       values ($1, $2, $3, $4::jsonb) returning id`,
      [crypto.randomUUID(), wh.id, type, JSON.stringify(payload)],
    );
    await enqueue(db, "deliver_webhook", { deliveryId: delivery!.id }, { maxAttempts: 8 });
  }
  return webhooks.length;
}

/** Signature header: t=<unix seconds>,v1=<hex hmac-sha256(secret, `${t}.${body}`)> */
export function signWebhook(secret: string, timestamp: number, body: string): string {
  const sig = crypto.createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  return `t=${timestamp},v1=${sig}`;
}

export function verifyWebhookSignature(secret: string, header: string, body: string, toleranceSeconds = 300): boolean {
  const parts = Object.fromEntries(
    header.split(",").map((p) => {
      const i = p.indexOf("=");
      return [p.slice(0, i), p.slice(i + 1)];
    }),
  );
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > toleranceSeconds) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  const given = parts.v1 ?? "";
  if (expected.length !== given.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(given));
}
