import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getDb } from "../db.ts";
import { requireAuth } from "../http.ts";
import { audit } from "../services/audit.ts";
import { generateApiKey, hashPassword } from "../services/auth.ts";
import { EVENT_TYPES } from "../services/events.ts";
import { jobStats } from "../services/jobs.ts";
import { corpusStats } from "../services/corpus-store.ts";
import { counters } from "../services/metrics.ts";
import { DEFAULT_ENGINE_PARAMS, AI_MODEL_VERSION } from "@lantern/engine";
import { LIMITS } from "../env.ts";

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  const db = await getDb();

  app.get("/institution", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const inst = await db.one<any>("select id, name, slug, settings, created_at from institutions where id = $1", [user.institutionId]);
    const counts = await db.one<any>(
      `select
         (select count(*)::int from users where institution_id = $1) as users,
         (select count(*)::int from courses where institution_id = $1) as courses,
         (select count(*)::int from submissions s join assignments a on a.id = s.assignment_id join courses c on c.id = a.course_id where c.institution_id = $1 and s.deleted_at is null) as submissions`,
      [user.institutionId],
    );
    return { institution: inst, counts };
  });

  app.patch("/institution", async (req, reply) => {
    const user = requireAuth(req, reply, ["admin"]);
    if (!user) return;
    const body = z
      .object({
        name: z.string().min(2).max(160).optional(),
        settings: z.record(z.unknown()).optional(),
      })
      .parse(req.body ?? {});
    const current = await db.one<{ settings: Record<string, unknown>; name: string }>(
      "select name, settings from institutions where id = $1",
      [user.institutionId],
    );
    const nextSettings = { ...(current?.settings ?? {}), ...(body.settings ?? {}) };
    await db.query("update institutions set name = $2, settings = $3::jsonb where id = $1", [
      user.institutionId,
      body.name?.trim() ?? current?.name,
      JSON.stringify(nextSettings),
    ]);
    await audit(db, { institutionId: user.institutionId, actorId: user.userId, action: "institution.updated", entity: "institution", entityId: user.institutionId, detail: { settings: body.settings ?? {} }, ip: req.ip });
    return { ok: true, settings: nextSettings };
  });

  app.post("/users", async (req, reply) => {
    const user = requireAuth(req, reply, ["admin"]);
    if (!user) return;
    const body = z
      .object({
        email: z.string().email(),
        displayName: z.string().min(1).max(120),
        password: z.string().min(8).max(200),
        role: z.enum(["admin", "instructor", "student"]),
      })
      .parse(req.body);
    const email = body.email.trim().toLowerCase();
    const existing = await db.one("select id from users where lower(email) = $1", [email]);
    if (existing) return reply.code(409).send({ error: "email_in_use", message: "An account with this email already exists." });
    const id = crypto.randomUUID();
    await db.query(
      "insert into users (id, institution_id, email, password_hash, display_name, role) values ($1,$2,$3,$4,$5,$6)",
      [id, user.institutionId, email, await hashPassword(body.password), body.displayName.trim(), body.role],
    );
    await audit(db, { institutionId: user.institutionId, actorId: user.userId, action: "user.created", entity: "user", entityId: id, detail: { role: body.role }, ip: req.ip });
    return reply.code(201).send({ user: { id, email, displayName: body.displayName.trim(), role: body.role } });
  });

  app.patch("/users/:id", async (req, reply) => {
    const user = requireAuth(req, reply, ["admin"]);
    if (!user) return;
    const { id } = req.params as { id: string };
    const body = z.object({ role: z.enum(["admin", "instructor", "student"]).optional(), status: z.enum(["active", "disabled"]).optional() }).parse(req.body ?? {});
    const target = await db.one<{ id: string }>("select id from users where id = $1 and institution_id = $2", [id, user.institutionId]);
    if (!target) return reply.code(404).send({ error: "not_found", message: "User not found." });
    if (id === user.userId && body.role && body.role !== "admin") {
      return reply.code(400).send({ error: "cannot_demote_self", message: "You cannot remove your own administrator role." });
    }
    if (body.role) await db.query("update users set role = $2 where id = $1", [id, body.role]);
    if (body.status) {
      await db.query("update users set status = $2 where id = $1", [id, body.status]);
      if (body.status === "disabled") await db.query("delete from sessions where user_id = $1", [id]);
    }
    await audit(db, { institutionId: user.institutionId, actorId: user.userId, action: "user.updated", entity: "user", entityId: id, detail: body, ip: req.ip });
    return { ok: true };
  });

  // ---- API keys ----
  app.get("/api-keys", async (req, reply) => {
    const user = requireAuth(req, reply, ["admin"]);
    if (!user) return;
    const rows = await db.query(
      "select id, name, key_prefix, scopes, last_used_at, revoked_at, created_at from api_keys where institution_id = $1 order by created_at desc",
      [user.institutionId],
    );
    return { apiKeys: rows };
  });

  app.post("/api-keys", async (req, reply) => {
    const user = requireAuth(req, reply, ["admin"]);
    if (!user) return;
    const body = z.object({ name: z.string().min(1).max(100), scopes: z.array(z.enum(["read", "write"])).optional().default(["read", "write"]) }).parse(req.body);
    const key = generateApiKey();
    const id = crypto.randomUUID();
    await db.query(
      "insert into api_keys (id, institution_id, name, key_prefix, key_hash, scopes, created_by) values ($1,$2,$3,$4,$5,$6,$7)",
      [id, user.institutionId, body.name.trim(), key.prefix, key.hash, `{${body.scopes.join(",")}}`, user.userId],
    );
    await audit(db, { institutionId: user.institutionId, actorId: user.userId, action: "api_key.created", entity: "api_key", entityId: id, detail: { name: body.name }, ip: req.ip });
    return reply.code(201).send({ apiKey: { id, name: body.name.trim(), prefix: key.prefix, scopes: body.scopes }, key: key.plain });
  });

  app.delete("/api-keys/:id", async (req, reply) => {
    const user = requireAuth(req, reply, ["admin"]);
    if (!user) return;
    const { id } = req.params as { id: string };
    await db.query("update api_keys set revoked_at = now() where id = $1 and institution_id = $2", [id, user.institutionId]);
    await audit(db, { institutionId: user.institutionId, actorId: user.userId, action: "api_key.revoked", entity: "api_key", entityId: id, ip: req.ip });
    return { ok: true };
  });

  // ---- Webhooks ----
  app.get("/webhooks", async (req, reply) => {
    const user = requireAuth(req, reply, ["admin"]);
    if (!user) return;
    const rows = await db.query(
      `select w.id, w.url, w.event_types, w.active, w.created_at,
              (select count(*)::int from webhook_deliveries d where d.webhook_id = w.id) as deliveries,
              (select count(*)::int from webhook_deliveries d where d.webhook_id = w.id and d.status = 'failed') as failed
         from webhooks w where w.institution_id = $1 order by w.created_at desc`,
      [user.institutionId],
    );
    return { webhooks: rows, eventTypes: EVENT_TYPES };
  });

  app.post("/webhooks", async (req, reply) => {
    const user = requireAuth(req, reply, ["admin"]);
    if (!user) return;
    const body = z
      .object({
        url: z.string().url().max(2000).refine((u) => u.startsWith("https://") || u.startsWith("http://localhost") || u.startsWith("http://127.0.0.1"), "URL must use https (http is allowed only for localhost)."),
        eventTypes: z.array(z.enum(EVENT_TYPES as [string, ...string[]])).min(1),
      })
      .parse(req.body);
    const id = crypto.randomUUID();
    const secret = `whsec_${crypto.randomBytes(24).toString("hex")}`;
    await db.query("insert into webhooks (id, institution_id, url, event_types, secret) values ($1,$2,$3,$4,$5)", [
      id, user.institutionId, body.url, `{${body.eventTypes.join(",")}}`, secret,
    ]);
    await audit(db, { institutionId: user.institutionId, actorId: user.userId, action: "webhook.created", entity: "webhook", entityId: id, detail: { url: body.url, eventTypes: body.eventTypes }, ip: req.ip });
    return reply.code(201).send({ webhook: { id, url: body.url, eventTypes: body.eventTypes, active: true }, secret });
  });

  app.patch("/webhooks/:id", async (req, reply) => {
    const user = requireAuth(req, reply, ["admin"]);
    if (!user) return;
    const { id } = req.params as { id: string };
    const body = z.object({ active: z.boolean() }).parse(req.body ?? {});
    await db.query("update webhooks set active = $2 where id = $1 and institution_id = $3", [id, body.active, user.institutionId]);
    await audit(db, { institutionId: user.institutionId, actorId: user.userId, action: "webhook.updated", entity: "webhook", entityId: id, detail: body, ip: req.ip });
    return { ok: true };
  });

  app.delete("/webhooks/:id", async (req, reply) => {
    const user = requireAuth(req, reply, ["admin"]);
    if (!user) return;
    const { id } = req.params as { id: string };
    await db.query("delete from webhooks where id = $1 and institution_id = $2", [id, user.institutionId]);
    await audit(db, { institutionId: user.institutionId, actorId: user.userId, action: "webhook.deleted", entity: "webhook", entityId: id, ip: req.ip });
    return { ok: true };
  });

  app.get("/audit", async (req, reply) => {
    const user = requireAuth(req, reply, ["admin"]);
    if (!user) return;
    const limit = Math.min(Number((req.query as { limit?: string }).limit ?? 100), 500);
    const rows = await db.query(
      `select l.id, l.action, l.entity, l.entity_id, l.detail, l.created_at,
              u.display_name as actor_name, u.email as actor_email
         from audit_log l left join users u on u.id = l.actor_id
        where l.institution_id = $1 order by l.id desc limit $2`,
      [user.institutionId, limit],
    );
    return { entries: rows };
  });

  app.get("/features", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    return {
      product_name: "Lantern",
      engine_version: DEFAULT_ENGINE_PARAMS.engineVersion,
      ai_model_version: AI_MODEL_VERSION,
      repositories: ["INTERNET", "PUBLICATION", "SUBMITTED_WORK", "INSTITUTION", "CROSSREF"],
      limits: {
        max_upload_bytes: LIMITS.maxUploadBytes,
        min_words_similarity: LIMITS.minWordsSimilarity,
        default_small_match_words: DEFAULT_ENGINE_PARAMS.defaultSmallMatchWords,
        ai_min_words: 300,
        ai_max_words: 30000,
      },
      exports: ["json", "csv", "pdf"],
      webhook_events: EVENT_TYPES,
    };
  });

  app.get("/system/status", async (req, reply) => {
    const user = requireAuth(req, reply, ["admin"]);
    if (!user) return;
    return {
      jobs: await jobStats(db),
      corpus: await corpusStats(db, user.institutionId),
      counters,
      engine: DEFAULT_ENGINE_PARAMS,
      aiModel: AI_MODEL_VERSION,
    };
  });

  // (valid endpoint list documented in OpenAPI served by /api/v1/openapi.json)
  app.get("/openapi.json", async (_req, reply) => {
    return reply.header("content-type", "application/json").send(openApiDocument());
  });
}

function openApiDocument() {
  return {
    openapi: "3.1.0",
    info: { title: "Lantern API", version: "1.0.0", description: "Open-source academic originality platform REST API." },
    servers: [{ url: "/api/v1" }],
    components: {
      securitySchemes: {
        cookieAuth: { type: "apiKey", in: "cookie", name: "lantern_session" },
        apiKey: { type: "apiKey", in: "header", name: "X-API-Key" },
      },
    },
    security: [{ cookieAuth: [] }, { apiKey: [] }],
    paths: {
      "/auth/register": { post: { summary: "Create an institution or join one", tags: ["Auth"] } },
      "/auth/login": { post: { summary: "Sign in (sets session cookie)", tags: ["Auth"] } },
      "/auth/me": { get: { summary: "Current user", tags: ["Auth"] } },
      "/features": { get: { summary: "Feature discovery and limits", tags: ["System"] } },
      "/courses": { get: { summary: "List visible courses", tags: ["Courses"] }, post: { summary: "Create a course", tags: ["Courses"] } },
      "/courses/{id}": { get: { summary: "Course detail", tags: ["Courses"] } },
      "/courses/{id}/enroll": { post: { summary: "Enroll a user by email", tags: ["Courses"] } },
      "/courses/{id}/assignments": { post: { summary: "Create an assignment", tags: ["Assignments"] } },
      "/assignments/{id}": { get: { summary: "Assignment with submissions", tags: ["Assignments"] }, patch: { summary: "Update assignment", tags: ["Assignments"] } },
      "/submissions": { post: { summary: "Create a submission (multipart: assignmentId, studentId?, title, file)", tags: ["Submissions"] } },
      "/submissions/{id}": { get: { summary: "Submission status", tags: ["Submissions"] }, delete: { summary: "Delete submission (?hard=true)", tags: ["Submissions"] } },
      "/submissions/{id}/similarity": { get: { summary: "Similarity report view", tags: ["Similarity"] }, post: { summary: "Queue a similarity report", tags: ["Similarity"] } },
      "/submissions/{id}/similarity/pdf": { post: { summary: "Download report PDF", tags: ["Similarity"] } },
      "/submissions/{id}/report": { get: { summary: "Latest report view + text", tags: ["Similarity"] } },
      "/reports/{id}/settings": { patch: { summary: "Change exclusions and recompute the score", tags: ["Similarity"] } },
      "/submissions/{id}/ai": { get: { summary: "AI-likeness signal (experimental)", tags: ["AI"] } },
      "/submissions/{id}/export": { get: { summary: "Export report (?format=json|csv|pdf)", tags: ["Similarity"] } },
      "/corpus/sources": { get: { summary: "List corpus sources", tags: ["Corpus"] }, post: { summary: "Add an institutional repository source", tags: ["Corpus"] } },
      "/corpus/connectors": { get: { summary: "List external corpus connectors", tags: ["Corpus"] } },
      "/corpus/connectors/{id}/sync": { post: { summary: "Sync from a connector", tags: ["Corpus"] } },
      "/api-keys": { get: { summary: "List API keys", tags: ["Admin"] }, post: { summary: "Create API key", tags: ["Admin"] } },
      "/webhooks": { get: { summary: "List webhooks", tags: ["Admin"] }, post: { summary: "Register webhook", tags: ["Admin"] } },
      "/audit": { get: { summary: "Audit log", tags: ["Admin"] } },
      "/system/status": { get: { summary: "Queue, corpus and engine status", tags: ["Admin"] } },
    },
  };
}
