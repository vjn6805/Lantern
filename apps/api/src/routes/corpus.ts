import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getDb } from "../db.ts";
import { requireAuth } from "../http.ts";
import { audit } from "../services/audit.ts";
import {
  corpusStats,
  deleteSource,
  listSources,
  upsertSource,
} from "../services/corpus-store.ts";
import { connectorSummaries, syncConnector } from "../corpus/sync.ts";

const sourceSchema = z.object({
  title: z.string().min(2).max(300),
  authors: z.string().max(300).optional(),
  url: z.string().url().max(1000).optional().or(z.literal("")),
  license: z.string().max(200).optional(),
  content: z.string().min(200, "A source needs at least 200 characters of text.").max(2_000_000),
  repository: z.enum(["INSTITUTION", "PUBLICATION", "INTERNET"]).optional().default("INSTITUTION"),
});

export async function corpusRoutes(app: FastifyInstance): Promise<void> {
  const db = await getDb();

  app.get("/corpus/sources", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const q = req.query as { repository?: string; search?: string; limit?: string };
    const sources = await listSources(db, {
      repository: q.repository || undefined,
      institutionId: user.institutionId,
      search: q.search || undefined,
      limit: Number(q.limit ?? 100),
    });
    const stats = await corpusStats(db, user.institutionId);
    return { sources, stats };
  });

  app.post("/corpus/sources", async (req, reply) => {
    const user = requireAuth(req, reply, ["admin", "instructor"]);
    if (!user) return;
    const body = sourceSchema.parse(req.body);
    const result = await upsertSource(db, {
      repository: body.repository,
      title: body.title.trim(),
      authors: body.authors?.trim() || null,
      url: body.url || null,
      license: body.license?.trim() || "Institution repository contribution",
      attribution: `${body.authors?.trim() || "Institution contributor"} — added to the institutional repository with consent`,
      content: body.content,
      institutionId: user.institutionId,
      addedBy: user.userId,
    });
    if (!result.created) {
      return reply.code(409).send({ error: "duplicate_source", message: "This text already exists in the repository." });
    }
    await audit(db, { institutionId: user.institutionId, actorId: user.userId, action: "corpus.source_added", entity: "source", entityId: result.source.id, detail: { title: body.title, repository: body.repository, fingerprints: result.fingerprints }, ip: req.ip });
    return reply.code(201).send({ source: result.source, fingerprints: result.fingerprints });
  });

  app.delete("/corpus/sources/:id", async (req, reply) => {
    const user = requireAuth(req, reply, ["admin"]);
    if (!user) return;
    const { id } = req.params as { id: string };
    const source = await db.one<{ id: string; institution_id: string | null; title: string }>("select id, institution_id, title from sources where id = $1", [id]);
    if (!source) return reply.code(404).send({ error: "not_found", message: "Source not found." });
    if (source.institution_id && source.institution_id !== user.institutionId) {
      return reply.code(404).send({ error: "not_found", message: "Source not found." });
    }
    if (source.institution_id === null && user.role !== "admin") {
      return reply.code(403).send({ error: "forbidden", message: "Only administrators can remove shared corpus sources." });
    }
    await deleteSource(db, id);
    await audit(db, { institutionId: user.institutionId, actorId: user.userId, action: "corpus.source_removed", entity: "source", entityId: id, detail: { title: source.title }, ip: req.ip });
    return { ok: true };
  });

  app.get("/corpus/connectors", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const syncs = await db.query(
      "select id, provider, status, query, added, skipped, errors, detail, started_at, completed_at from corpus_syncs order by started_at desc limit 15",
    );
    return { connectors: connectorSummaries(), syncs };
  });

  app.post("/corpus/connectors/:id/sync", async (req, reply) => {
    const user = requireAuth(req, reply, ["admin", "instructor"]);
    if (!user) return;
    const { id } = req.params as { id: string };
    const body = z.object({ query: z.string().min(2).max(200), limit: z.number().min(1).max(10).optional().default(3) }).parse(req.body);
    if (!["wikimedia", "arxiv", "openalex", "core", "crossref", "doaj"].includes(id)) {
      return reply.code(404).send({ error: "not_found", message: "Unknown connector." });
    }
    const result = await syncConnector(db, id, body.query, body.limit);
    await audit(db, { institutionId: user.institutionId, actorId: user.userId, action: "corpus.connector_synced", entity: "connector", entityId: id, detail: { query: body.query, added: result.added, skipped: result.skipped, errors: result.errors, status: result.status }, ip: req.ip });
    return result;
  });
}
