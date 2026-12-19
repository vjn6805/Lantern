/** Similarity report building, filtering and viewer payload. */
import crypto from "node:crypto";
import type { Db } from "../db.ts";
import {
  DEFAULT_ENGINE_PARAMS,
  GROUP_LABELS,
  ALL_REPOSITORIES,
  alignSource,
  classifyMatch,
  computeScore,
  coverage,
  findBibliographySpan,
  findQuoteSpans,
  fingerprintTokens,
  hasCitationMarker,
  resolveOverlaps,
  tokenize,
  type MatchGroup,
  type RawSegment,
  type SourceInfo,
  type Span,
} from "@lantern/engine";
import { lookupPostings, corpusStats } from "./corpus-store.ts";
import { emitEvent } from "./events.ts";
import { audit } from "./audit.ts";

export interface ReportSettings {
  repositories: string[];
  excludeQuotes: boolean;
  excludeBibliography: boolean;
  smallMatchWords: number;
  excludedSourceIds: string[];
}

export const DEFAULT_REPORT_SETTINGS: ReportSettings = {
  repositories: [...ALL_REPOSITORIES],
  excludeQuotes: false,
  excludeBibliography: false,
  smallMatchWords: DEFAULT_ENGINE_PARAMS.defaultSmallMatchWords,
  excludedSourceIds: [],
};

export function normalizeSettings(input: Partial<ReportSettings> | null | undefined): ReportSettings {
  const s = { ...DEFAULT_REPORT_SETTINGS, ...(input ?? {}) };
  const repos = Array.isArray(s.repositories)
    ? s.repositories.filter((r) => (ALL_REPOSITORIES as string[]).includes(r))
    : DEFAULT_REPORT_SETTINGS.repositories;
  const small = Number(s.smallMatchWords);
  return {
    repositories: repos.length > 0 ? repos : [...ALL_REPOSITORIES],
    excludeQuotes: Boolean(s.excludeQuotes),
    excludeBibliography: Boolean(s.excludeBibliography),
    smallMatchWords: Number.isFinite(small) ? Math.max(0, Math.min(200, Math.round(small))) : 8,
    excludedSourceIds: Array.isArray(s.excludedSourceIds) ? s.excludedSourceIds.filter((x) => typeof x === "string") : [],
  };
}

interface SubmissionRow {
  id: string;
  assignment_id: string;
  student_id: string;
  title: string;
  status: string;
  display_text: string | null;
  words_total: number;
  language: string | null;
}

export class SimilarityError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface AnalysisInfo {
  quotes: Span[];
  bibliography: Span | null;
  params: { k: number; w: number; minMatchTokens: number; gapTolerance: number; engineVersion: string };
}

/** Build a new similarity report revision for a submission. Stored matches are unfiltered. */
export async function buildSimilarityReport(
  db: Db,
  submissionId: string,
  rawSettings: Partial<ReportSettings> = {},
): Promise<{ reportId: string; revision: number; scorePct: number; matchedWords: number }> {
  const sub = await db.one<SubmissionRow>(
    `select id, assignment_id, student_id, title, status, display_text, words_total, language
       from submissions where id = $1 and deleted_at is null`,
    [submissionId],
  );
  if (!sub) throw new SimilarityError("submission_not_found", "Submission not found.");
  if (sub.status !== "complete") throw new SimilarityError("submission_not_ready", "Submission has not finished processing.");
  const text = sub.display_text ?? "";
  const totalWords = sub.words_total;
  if (totalWords < DEFAULT_ENGINE_PARAMS.minSubmissionWords) {
    throw new SimilarityError(
      "insufficient_words",
      `The submission must contain at least ${DEFAULT_ENGINE_PARAMS.minSubmissionWords} words of extractable text.`,
    );
  }
  const settings = normalizeSettings(rawSettings);
  const assignment = await db.one<{ institution_id: string }>(
    `select c.institution_id from assignments a join courses c on c.id = a.course_id where a.id = $1`,
    [sub.assignment_id],
  );
  const institutionId = assignment?.institution_id ?? null;

  const params = DEFAULT_ENGINE_PARAMS;
  const tokens = tokenize(text);
  const queryFps = fingerprintTokens(tokens, params.k, params.w);
  const { postings, sharedCounts } = await lookupPostings(db, queryFps, settings.repositories, institutionId);

  const candidateIds = Array.from(sharedCounts.entries())
    .filter(([, shared]) => shared >= 2)
    .map(([id]) => id);

  const sourceRows = candidateIds.length
    ? await db.query<{ id: string; repository: string; published_at: string | null; title: string }>(
        "select id, repository, published_at, title from sources where id = any($1::uuid[])",
        [`{${candidateIds.join(",")}}`],
      )
    : [];
  const sources = new Map<string, SourceInfo>();
  for (const r of sourceRows) {
    sources.set(r.id, { id: r.id, repository: r.repository, date: r.published_at ? new Date(r.published_at).toISOString() : null, title: r.title });
  }
  const segments: RawSegment[] = [];
  for (const [sourceId, srcFps] of postings) {
    if (!sources.has(sourceId)) continue;
    segments.push(...alignSource(queryFps, srcFps, sourceId, params));
  }
  const chosen = resolveOverlaps(segments, sources);

  const analysis: AnalysisInfo = {
    quotes: findQuoteSpans(text),
    bibliography: findBibliographySpan(text),
    params: { k: params.k, w: params.w, minMatchTokens: params.minMatchTokens, gapTolerance: params.gapTolerance, engineVersion: params.engineVersion },
  };

  interface BuiltMatch {
    id: string;
    sourceId: string;
    queryStart: number;
    queryEnd: number;
    tokenCount: number;
    sourceStart: number;
    sourceEnd: number;
    exactness: number;
    inQuotes: boolean;
    hasCitation: boolean;
    group: MatchGroup;
    rankScore: number;
  }
  const built: BuiltMatch[] = [];
  for (const seg of chosen) {
    const first = tokens[seg.qTokenStart];
    const last = tokens[seg.qTokenEnd - 1];
    if (!first || !last) continue;
    const qStart = first.start;
    const qEnd = last.end;
    const inQuotes = coverage(analysis.quotes, qStart, qEnd) >= 0.6;
    const hasCitation = hasCitationMarker(text, qStart, qEnd);
    built.push({
      id: crypto.randomUUID(),
      sourceId: seg.sourceId,
      queryStart: qStart,
      queryEnd: qEnd,
      tokenCount: seg.tokenCount,
      sourceStart: seg.sTokenStart,
      sourceEnd: seg.sTokenEnd,
      exactness: Math.round(seg.exactness * 1000) / 1000,
      inQuotes,
      hasCitation,
      group: classifyMatch(inQuotes, hasCitation),
      rankScore: Math.round(seg.rankScore * 1000) / 1000,
    });
  }

  const effective = filterMatches(built, settings, analysis);
  const score = computeScore(
    effective.map((m) => ({ tokenCount: m.tokenCount, group: m.group })),
    totalWords,
  );

  const revisionRow = await db.one<{ max: string | null }>(
    "select max(revision)::text as max from reports where submission_id = $1",
    [submissionId],
  );
  const revision = Number(revisionRow?.max ?? 0) + 1;
  const reportId = crypto.randomUUID();

  await db.tx(async (tx) => {
    await tx.query(
      `insert into reports (id, submission_id, status, revision, settings, analysis, score_pct, matched_words, total_words, engine_version, completed_at)
       values ($1,$2,'complete',$3,$4::jsonb,$5::jsonb,$6,$7,$8,$9,now())`,
      [
        reportId,
        submissionId,
        revision,
        JSON.stringify(settings),
        JSON.stringify(analysis),
        score.scorePct,
        score.matchedWords,
        totalWords,
        params.engineVersion,
      ],
    );
    const CHUNK = 200;
    for (let i = 0; i < built.length; i += CHUNK) {
      const chunk = built.slice(i, i + CHUNK);
      const values: string[] = [];
      const args: unknown[] = [];
      chunk.forEach((m, idx) => {
        const b = idx * 13;
        values.push(
          `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},$${b + 9},$${b + 10},$${b + 11},$${b + 12},$${b + 13})`,
        );
        args.push(
          m.id, reportId, m.sourceId, m.queryStart, m.queryEnd, m.tokenCount, m.sourceStart, m.sourceEnd,
          m.exactness, m.inQuotes, m.hasCitation, m.group, m.rankScore,
        );
      });
      await tx.query(
        `insert into matches (id, report_id, source_id, query_start, query_end, token_count, source_start, source_end, exactness, in_quotes, has_citation, group_label, rank_score)
         values ${values.join(",")}`,
        args,
      );
    }
  });

  await emitEvent(db, institutionId, "similarity.complete", {
    submission_id: submissionId,
    report_id: reportId,
    revision,
    score_pct: score.scorePct,
    matched_words: score.matchedWords,
    total_words: totalWords,
  });
  return { reportId, revision, scorePct: score.scorePct, matchedWords: score.matchedWords };
}

interface StoredMatch {
  id: string;
  sourceId: string;
  queryStart: number;
  queryEnd: number;
  tokenCount: number;
  inQuotes: boolean;
  hasCitation: boolean;
  group: MatchGroup;
  rankScore: number;
}

export function filterMatches<T extends StoredMatch>(matches: T[], settings: ReportSettings, analysis: Pick<AnalysisInfo, "bibliography">): T[] {
  const excludedSources = new Set(settings.excludedSourceIds);
  const bib = analysis.bibliography;
  return matches.filter((m) => {
    if (excludedSources.has(m.sourceId)) return false;
    if (settings.excludeQuotes && m.inQuotes) return false;
    if (settings.excludeBibliography && bib && m.queryStart >= bib.start && m.queryEnd <= bib.end) return false;
    if (m.tokenCount < settings.smallMatchWords) return false;
    return true;
  });
}

export interface ReportView {
  report: {
    id: string;
    status: string;
    revision: number;
    settings: ReportSettings;
    engineVersion: string | null;
    createdAt: string;
    completedAt: string | null;
    analysis: { bibliography: Span | null; quoteCount: number; params: AnalysisInfo["params"] | null };
  };
  submission: {
    id: string;
    assignmentId: string;
    title: string;
    wordsTotal: number;
    language: string | null;
    createdAt: string;
  };
  score: {
    pct: number;
    matchedWords: number;
    totalWords: number;
    excludedMatches: number;
    includedMatches: number;
    totalMatches: number;
    groups: Array<{ key: MatchGroup; label: string; matches: number; words: number; pct: number }>;
  };
  matches: Array<{
    id: string;
    start: number;
    end: number;
    words: number;
    group: MatchGroup;
    groupLabel: string;
    inQuotes: boolean;
    hasCitation: boolean;
    exactness: number;
    rankScore: number;
    source: {
      id: string;
      title: string;
      url: string | null;
      authors: string | null;
      publishedAt: string | null;
      repository: string;
      license: string | null;
      attribution: string | null;
    };
    colourIndex: number;
  }>;
  sources: Array<{
    id: string;
    title: string;
    url: string | null;
    authors: string | null;
    publishedAt: string | null;
    repository: string;
    license: string | null;
    attribution: string | null;
    words: number;
    matches: number;
    pct: number;
    colourIndex: number;
    excluded: boolean;
  }>;
  coverage: {
    repositories: Array<{ repository: string; documents: number; words: number }>;
    note: string;
  };
}

export async function getReportView(db: Db, reportId: string): Promise<ReportView | null> {
  const report = await db.one<{
    id: string;
    submission_id: string;
    status: string;
    revision: number;
    settings: ReportSettings;
    analysis: AnalysisInfo & { params: AnalysisInfo["params"] | null };
    engine_version: string | null;
    created_at: string;
    completed_at: string | null;
  }>("select * from reports where id = $1", [reportId]);
  if (!report) return null;
  const sub = await db.one<{
    id: string;
    assignment_id: string;
    title: string;
    words_total: number;
    language: string | null;
    created_at: string;
    institution_id: string;
  }>(
    `select s.id, s.assignment_id, s.title, s.words_total, s.language, s.created_at, c.institution_id
       from submissions s join assignments a on a.id = s.assignment_id join courses c on c.id = a.course_id
      where s.id = $1`,
    [report.submission_id],
  );
  if (!sub) return null;
  const settings = normalizeSettings(report.settings);
  const analysis = (report.analysis ?? { quotes: [], bibliography: null, params: null }) as AnalysisInfo;

  const rows = await db.query<{
    id: string;
    source_id: string;
    query_start: number;
    query_end: number;
    token_count: number;
    in_quotes: boolean;
    has_citation: boolean;
    group_label: MatchGroup;
    rank_score: number;
    title: string;
    url: string | null;
    authors: string | null;
    published_at: string | null;
    repository: string;
    license: string | null;
    attribution: string | null;
  }>(
    `select m.id, m.source_id, m.query_start, m.query_end, m.token_count, m.in_quotes, m.has_citation,
            m.group_label, m.rank_score, s.title, s.url, s.authors, s.published_at, s.repository, s.license, s.attribution
       from matches m join sources s on s.id = m.source_id
      where m.report_id = $1
      order by m.query_start asc`,
    [reportId],
  );
  const all: StoredMatch[] = rows.map((r) => ({
    id: r.id,
    sourceId: r.source_id,
    queryStart: r.query_start,
    queryEnd: r.query_end,
    tokenCount: r.token_count,
    inQuotes: r.in_quotes,
    hasCitation: r.has_citation,
    group: r.group_label,
    rankScore: r.rank_score,
  }));
  const included = filterMatches(all, settings, analysis);
  const includedIds = new Set(included.map((m) => m.id));
  const score = computeScore(
    included.map((m) => ({ tokenCount: m.tokenCount, group: m.group })),
    sub.words_total,
  );

  const sourceMap = new Map<string, ReportView["sources"][number]>();
  for (const m of included) {
    const row = rows.find((r) => r.id === m.id)!;
    let src = sourceMap.get(m.sourceId);
    if (!src) {
      src = {
        id: m.sourceId,
        title: row.title,
        url: row.url,
        authors: row.authors,
        publishedAt: row.published_at ? new Date(row.published_at).toISOString() : null,
        repository: row.repository,
        license: row.license,
        attribution: row.attribution,
        words: 0,
        matches: 0,
        pct: 0,
        colourIndex: 0,
        excluded: false,
      };
      sourceMap.set(m.sourceId, src);
    }
    src.words += m.tokenCount;
    src.matches += 1;
  }
  const sources = Array.from(sourceMap.values()).sort((a, b) => b.words - a.words || a.title.localeCompare(b.title));
  sources.forEach((s, i) => {
    s.colourIndex = i;
    s.pct = sub.words_total > 0 ? Math.round((s.words / sub.words_total) * 1000) / 10 : 0;
  });

  // Sources excluded by settings still appear in the side panel (marked excluded) if they have stored matches.
  const knownExcluded = new Set(
    rows.filter((r) => !includedIds.has(r.id) && settings.excludedSourceIds.includes(r.source_id)).map((r) => r.source_id),
  );
  for (const sid of knownExcluded) {
    if (sourceMap.has(sid)) continue;
    const row = rows.find((r) => r.source_id === sid)!;
    sources.push({
      id: sid,
      title: row.title,
      url: row.url,
      authors: row.authors,
      publishedAt: row.published_at ? new Date(row.published_at).toISOString() : null,
      repository: row.repository,
      license: row.license,
      attribution: row.attribution,
      words: 0,
      matches: 0,
      pct: 0,
      colourIndex: sources.length,
      excluded: true,
    });
  }
  // Stable colour indices for the report view.
  sources.forEach((s, i) => (s.colourIndex = i));
  const colourBySource = new Map(sources.map((s) => [s.id, s.colourIndex]));

  const rowById = new Map(rows.map((r) => [r.id, r]));
  const matches: ReportView["matches"] = included.map((m) => {
    const row = rowById.get(m.id)!;
    return {
      id: m.id,
      start: m.queryStart,
      end: m.queryEnd,
      words: m.tokenCount,
      group: m.group,
      groupLabel: GROUP_LABELS[m.group],
      inQuotes: m.inQuotes,
      hasCitation: m.hasCitation,
      exactness: row.rank_score,
      rankScore: m.rankScore,
      source: {
        id: m.sourceId,
        title: row.title,
        url: row.url,
        authors: row.authors,
        publishedAt: row.published_at ? new Date(row.published_at).toISOString() : null,
        repository: row.repository,
        license: row.license,
        attribution: row.attribution,
      },
      colourIndex: colourBySource.get(m.sourceId) ?? 0,
    };
  });

  const repoStats = await corpusStats(db, sub.institution_id);
  const engineParams = analysis.params ?? null;

  const totalWords = sub.words_total;
  const groups = (Object.keys(GROUP_LABELS) as MatchGroup[]).map((key) => ({
    key,
    label: GROUP_LABELS[key],
    matches: score.groupCounts[key].matches,
    words: score.groupCounts[key].words,
    pct: totalWords > 0 ? Math.round((score.groupCounts[key].words / totalWords) * 1000) / 10 : 0,
  }));

  return {
    report: {
      id: report.id,
      status: report.status,
      revision: report.revision,
      settings,
      engineVersion: report.engine_version,
      createdAt: new Date(report.created_at).toISOString(),
      completedAt: report.completed_at ? new Date(report.completed_at).toISOString() : null,
      analysis: {
        bibliography: analysis.bibliography ?? null,
        quoteCount: (analysis.quotes ?? []).length,
        params: engineParams,
      },
    },
    submission: {
      id: sub.id,
      assignmentId: sub.assignment_id,
      title: sub.title,
      wordsTotal: sub.words_total,
      language: sub.language,
      createdAt: new Date(sub.created_at).toISOString(),
    },
    score: {
      pct: score.scorePct,
      matchedWords: score.matchedWords,
      totalWords,
      excludedMatches: all.length - included.length,
      includedMatches: included.length,
      totalMatches: all.length,
      groups,
    },
    matches,
    sources,
    coverage: {
      repositories: repoStats,
      note: "Lantern compares submissions only with sources indexed in its own corpus. Coverage is smaller than commercial archives and is listed above for transparency.",
    },
  };
}

export async function updateReportSettings(
  db: Db,
  reportId: string,
  patch: Partial<ReportSettings>,
  actor: { id: string; institutionId: string | null },
): Promise<ReportView | null> {
  const report = await db.one<{ submission_id: string; settings: ReportSettings }>(
    "select submission_id, settings from reports where id = $1",
    [reportId],
  );
  if (!report) return null;
  const merged = normalizeSettings({ ...normalizeSettings(report.settings), ...patch });
  const view = await getReportView(db, reportId);
  if (!view) return null;
  // Compute new score after filter change.
  const stored = await db.query<{
    id: string;
    source_id: string;
    query_start: number;
    query_end: number;
    token_count: number;
    in_quotes: boolean;
    has_citation: boolean;
    group_label: MatchGroup;
  }>("select id, source_id, query_start, query_end, token_count, in_quotes, has_citation, group_label from matches where report_id = $1", [reportId]);
  const analysis = await db.one<{ analysis: AnalysisInfo }>("select analysis from reports where id = $1", [reportId]);
  const kept = filterMatches(
    stored.map((r) => ({
      id: r.id, sourceId: r.source_id, queryStart: r.query_start, queryEnd: r.query_end,
      tokenCount: r.token_count, inQuotes: r.in_quotes, hasCitation: r.has_citation, group: r.group_label, rankScore: 0,
    })),
    merged,
    analysis?.analysis ?? ({ bibliography: null, quotes: [], params: null } as unknown as AnalysisInfo),
  );
  const sub = await db.one<{ words_total: number }>("select words_total from submissions where id = $1", [report.submission_id]);
  const score = computeScore(kept.map((m) => ({ tokenCount: m.tokenCount, group: m.group })), sub?.words_total ?? 0);
  await db.query(
    "update reports set settings = $2::jsonb, score_pct = $3, matched_words = $4 where id = $1",
    [reportId, JSON.stringify(merged), score.scorePct, score.matchedWords],
  );
  await audit(db, {
    institutionId: actor.institutionId,
    actorId: actor.id,
    action: "report.filters_updated",
    entity: "report",
    entityId: reportId,
    detail: { before: view.score.pct, after: score.scorePct, settings: merged },
  });
  await emitEvent(db, actor.institutionId, "similarity.updated", {
    submission_id: report.submission_id,
    report_id: reportId,
    score_pct: score.scorePct,
    matched_words: score.matchedWords,
  });
  return getReportView(db, reportId);
}

export async function latestReportId(db: Db, submissionId: string): Promise<string | null> {
  const row = await db.one<{ id: string }>(
    "select id from reports where submission_id = $1 order by revision desc limit 1",
    [submissionId],
  );
  return row?.id ?? null;
}
