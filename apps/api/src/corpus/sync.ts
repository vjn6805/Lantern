import crypto from "node:crypto";
import type { Db } from "../db.ts";
import { upsertSource } from "../services/corpus-store.ts";
import { env } from "../env.ts";
import {
  CONNECTORS,
  defaultConnectorContext,
  fetchFullText,
  getConnector,
  type ConnectorContext,
} from "./connectors.ts";

export interface SyncResult {
  syncId: string;
  provider: string;
  status: "complete" | "failed";
  query: string;
  added: number;
  skipped: number;
  errors: number;
  items: Array<{ title: string; status: "added" | "duplicate" | "skipped" | "error"; note: string }>;
  message?: string;
}

export async function syncConnector(
  db: Db,
  providerId: string,
  query: string,
  limit: number,
  ctxOverrides: Partial<ConnectorContext> = {},
): Promise<SyncResult> {
  const connector = getConnector(providerId);
  const syncId = crypto.randomUUID();
  if (!connector) throw new Error(`Unknown connector: ${providerId}`);
  const ctx = defaultConnectorContext({
    mailto: env.openalexMailto || env.crossrefMailto,
    coreKey: env.coreApiKey,
    ...ctxOverrides,
  });
  await db.query("insert into corpus_syncs (id, provider, status, query) values ($1,$2,'running',$3)", [syncId, providerId, query]);
  const items: SyncResult["items"] = [];
  let added = 0;
  let skipped = 0;
  let errors = 0;
  try {
    if (!connector.isConfigured(ctx)) {
      throw new Error(`${connector.name} is not configured. Set ${connector.requiresKey ?? "the required key"} in the environment.`);
    }
    const candidates = await connector.search(query, Math.max(1, Math.min(limit, 10)), ctx);
    for (const c of candidates) {
      if (!connector.providesFullText) {
        skipped += 1;
        items.push({ title: c.title, status: "skipped", note: c.note ?? "metadata only" });
        continue;
      }
      try {
        let text = c.fullText;
        if (!text && c.fullTextUrl) {
          const fetched = await fetchFullText(c.fullTextUrl, ctx);
          text = fetched?.text ?? null;
        }
        if (!text || text.trim().length < 200) {
          skipped += 1;
          items.push({ title: c.title, status: "skipped", note: c.note ?? "no usable full text" });
          continue;
        }
        const result = await upsertSource(db, {
          repository: connector.repository,
          externalId: c.externalId,
          url: c.url,
          title: c.title,
          authors: c.authors,
          publishedAt: c.publishedAt,
          license: c.license,
          attribution: c.attribution,
          content: text,
          institutionId: null,
        });
        if (result.created) {
          added += 1;
          items.push({ title: c.title, status: "added", note: `${result.fingerprints} fingerprints · ${c.license ?? "licence not stated"}` });
        } else {
          skipped += 1;
          items.push({ title: c.title, status: "duplicate", note: "already indexed" });
        }
      } catch (err) {
        errors += 1;
        items.push({ title: c.title, status: "error", note: (err as Error).message.slice(0, 200) });
      }
    }
    await db.query(
      "update corpus_syncs set status = 'complete', added = $2, skipped = $3, errors = $4, detail = $5::jsonb, completed_at = now() where id = $1",
      [syncId, added, skipped, errors, JSON.stringify({ items })],
    );
    return { syncId, provider: providerId, status: "complete", query, added, skipped, errors, items };
  } catch (err) {
    const message = (err as Error).message;
    await db.query(
      "update corpus_syncs set status = 'failed', added = $2, skipped = $3, errors = $4, detail = $5::jsonb, completed_at = now() where id = $1",
      [syncId, added, skipped, errors + 1, JSON.stringify({ items, error: message })],
    );
    return { syncId, provider: providerId, status: "failed", query, added, skipped, errors: errors + 1, items, message };
  }
}

export function connectorSummaries(ctxOverrides: Partial<ConnectorContext> = {}) {
  const ctx = defaultConnectorContext({
    mailto: env.openalexMailto || env.crossrefMailto,
    coreKey: env.coreApiKey,
    ...ctxOverrides,
  });
  return CONNECTORS.map((c) => ({
    id: c.id,
    name: c.name,
    homepage: c.homepage,
    description: c.description,
    providesFullText: c.providesFullText,
    requiresKey: c.requiresKey,
    configured: c.isConfigured(ctx),
    licenseNote: c.licenseNote,
    repository: c.repository,
  }));
}
