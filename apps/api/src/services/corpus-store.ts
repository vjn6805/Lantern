/** Corpus storage: source documents, fingerprint indexing and lookup. */
import crypto from "node:crypto";
import type { Db } from "../db.ts";
import {
  DEFAULT_ENGINE_PARAMS,
  countWords,
  fingerprintTokens,
  tokenize,
  type Fingerprint,
} from "@lantern/engine";

export interface NewSourceInput {
  repository: string;
  externalId?: string | null;
  url?: string | null;
  title: string;
  authors?: string | null;
  publishedAt?: string | Date | null;
  license?: string | null;
  attribution?: string | null;
  content: string;
  institutionId?: string | null;
  addedBy?: string | null;
}

export interface SourceRecord {
  id: string;
  repository: string;
  external_id: string | null;
  url: string | null;
  title: string;
  authors: string | null;
  published_at: string | null;
  license: string | null;
  attribution: string | null;
  content_hash: string;
  words_total: number;
  institution_id: string | null;
  added_by: string | null;
  created_at: string;
  updated_at: string;
  content?: string;
}

export function contentHash(content: string): string {
  const normalised = content.replace(/\s+/g, " ").trim().toLowerCase();
  return crypto.createHash("sha256").update(normalised).digest("hex");
}

/** Insert fingerprint rows for a source. Replaces existing fingerprints for that source. */
export async function indexSourceFingerprints(db: Db, sourceId: string, content: string): Promise<number> {
  const tokens = tokenize(content);
  const fps = fingerprintTokens(tokens, DEFAULT_ENGINE_PARAMS.k, DEFAULT_ENGINE_PARAMS.w);
  await db.query("delete from fingerprints where source_id = $1", [sourceId]);
  const CHUNK = 500;
  for (let i = 0; i < fps.length; i += CHUNK) {
    const chunk = fps.slice(i, i + CHUNK);
    const values: string[] = [];
    const params: unknown[] = [];
    chunk.forEach((fp, idx) => {
      values.push(`($${idx * 3 + 1}, $${idx * 3 + 2}, $${idx * 3 + 3})`);
      params.push(fp.hash, sourceId, fp.pos);
    });
    await db.query(`insert into fingerprints (hash, source_id, pos) values ${values.join(",")}`, params);
  }
  return fps.length;
}

export async function upsertSource(
  db: Db,
  input: NewSourceInput,
): Promise<{ source: SourceRecord; created: boolean; fingerprints: number }> {
  const hash = contentHash(input.content);
  const existing = await db.one<SourceRecord>(
    "select * from sources where repository = $1 and content_hash = $2",
    [input.repository, hash],
  );
  if (existing) return { source: existing, created: false, fingerprints: 0 };
  const id = crypto.randomUUID();
  const words = countWords(input.content);
  const published =
    input.publishedAt instanceof Date
      ? input.publishedAt.toISOString()
      : input.publishedAt ?? null;
  const row = await db.one<SourceRecord>(
    `insert into sources (id, repository, external_id, url, title, authors, published_at, license, attribution,
                          content_hash, words_total, content, institution_id, added_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     returning *`,
    [
      id,
      input.repository,
      input.externalId ?? null,
      input.url ?? null,
      input.title.slice(0, 500),
      input.authors ?? null,
      published,
      input.license ?? null,
      input.attribution ?? null,
      hash,
      words,
      input.content,
      input.institutionId ?? null,
      input.addedBy ?? null,
    ],
  );
  const fps = await indexSourceFingerprints(db, id, input.content);
  return { source: row!, created: true, fingerprints: fps };
}

export interface SourceFilters {
  repository?: string;
  institutionId?: string;
  search?: string;
  limit?: number;
}

export async function listSources(db: Db, filters: SourceFilters = {}): Promise<SourceRecord[]> {
  const where: string[] = ["(institution_id is null or institution_id = $1)"];
  const params: unknown[] = [filters.institutionId ?? null];
  if (filters.repository) {
    params.push(filters.repository);
    where.push(`repository = $${params.length}`);
  }
  if (filters.search) {
    params.push(`%${filters.search}%`);
    where.push(`(title ilike $${params.length} or authors ilike $${params.length} or url ilike $${params.length})`);
  }
  params.push(Math.min(filters.limit ?? 100, 500));
  const rows = await db.query<SourceRecord>(
    `select id, repository, external_id, url, title, authors, published_at, license, attribution,
            content_hash, words_total, institution_id, added_by, created_at, updated_at,
            left(content, 600) as content
       from sources
      where ${where.join(" and ")}
      order by created_at desc
      limit $${params.length}`,
    params,
  );
  return rows;
}

export async function getSourceWithContent(db: Db, sourceId: string): Promise<SourceRecord | null> {
  return db.one<SourceRecord>("select * from sources where id = $1", [sourceId]);
}

export async function deleteSource(db: Db, sourceId: string): Promise<void> {
  await db.query("delete from sources where id = $1", [sourceId]);
}

export async function corpusStats(db: Db, institutionId: string | null): Promise<Array<{ repository: string; documents: number; words: number }>> {
  const rows = await db.query<{ repository: string; documents: string; words: string }>(
    `select repository, count(*)::text as documents, coalesce(sum(words_total), 0)::text as words
       from sources
      where institution_id is null or institution_id = $1
      group by repository
      order by repository`,
    [institutionId],
  );
  return rows.map((r) => ({ repository: r.repository, documents: Number(r.documents), words: Number(r.words) }));
}

export interface CorpusQueryResult {
  postings: Map<string, Fingerprint[]>;
  sharedCounts: Map<string, number>;
}

/** Look up postings for query fingerprints in allowed repositories, limited to tenant-visible sources. */
export async function lookupPostings(
  db: Db,
  fps: Fingerprint[],
  repositories: string[],
  institutionId: string | null,
): Promise<CorpusQueryResult> {
  const postings = new Map<string, Fingerprint[]>();
  const sharedCounts = new Map<string, number>();
  if (fps.length === 0 || repositories.length === 0) return { postings, sharedCounts };
  const uniqueHashes = Array.from(new Set(fps.map((f) => f.hash)));
  const CHUNK = 700;
  const seenPerSource = new Map<string, Set<number>>();
  for (let i = 0; i < uniqueHashes.length; i += CHUNK) {
    const chunk = uniqueHashes.slice(i, i + CHUNK);
    const rows = await db.query<{ hash: string; source_id: string; pos: number }>(
      `select f.hash::text as hash, f.source_id, f.pos
         from fingerprints f
         join sources s on s.id = f.source_id
        where f.hash = any($1::bigint[])
          and s.repository = any($2::text[])
          and (s.institution_id is null or s.institution_id = $3)`,
      [`{${chunk.join(",")}}`, `{${repositories.join(",")}}`, institutionId],
    );
    for (const r of rows) {
      const list = postings.get(r.source_id);
      const fp = { hash: Number(r.hash), pos: r.pos };
      if (list) list.push(fp);
      else postings.set(r.source_id, [fp]);
      const seen = seenPerSource.get(r.source_id) ?? new Set<number>();
      seen.add(fp.hash);
      seenPerSource.set(r.source_id, seen);
    }
  }
  for (const [sourceId, seen] of seenPerSource) sharedCounts.set(sourceId, seen.size);
  return { postings, sharedCounts };
}
