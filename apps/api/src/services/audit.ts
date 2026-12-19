import type { Db } from "../db.ts";

export interface AuditInput {
  institutionId: string | null;
  actorId: string | null;
  action: string;
  entity?: string;
  entityId?: string | null;
  detail?: Record<string, unknown>;
  ip?: string | null;
}

/** Append an entry to the audit log. Audit failures never break the main action. */
export async function audit(db: Db, input: AuditInput): Promise<void> {
  try {
    await db.query(
      `insert into audit_log (institution_id, actor_id, action, entity, entity_id, detail, ip)
       values ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
      [
        input.institutionId,
        input.actorId,
        input.action,
        input.entity ?? null,
        input.entityId ?? null,
        JSON.stringify(input.detail ?? {}),
        input.ip ?? null,
      ],
    );
  } catch (err) {
    console.error("audit log write failed", (err as Error).message);
  }
}
