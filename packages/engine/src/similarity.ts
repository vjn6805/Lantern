/** Candidate alignment, overlap resolution and scoring helpers. */
import type { EngineParams } from "./config.ts";
import { REPOSITORY_WEIGHT } from "./config.ts";
import type { Fingerprint } from "./fingerprint.ts";

export interface RawSegment {
  sourceId: string;
  qTokenStart: number;
  qTokenEnd: number; // exclusive
  sTokenStart: number;
  sTokenEnd: number; // exclusive
  tokenCount: number;
  /** Density of shared fingerprints in the span (0..1). Proxy for exactness. */
  exactness: number;
}

export interface SourceInfo {
  id: string;
  repository: string;
  /** ISO date or null. Used for recency tie-breaks. */
  date: string | null;
  title?: string;
}

/**
 * Align one source against the query fingerprints.
 * Hits are grouped by diagonal (sourcePos - queryPos). Consecutive hits on the
 * same diagonal with a gap of at most k + gapTolerance tokens form a chain,
 * which becomes a candidate segment.
 */
export function alignSource(
  queryFps: Fingerprint[],
  sourceFps: Fingerprint[],
  sourceId: string,
  params: Pick<EngineParams, "k" | "gapTolerance" | "minMatchTokens">,
): RawSegment[] {
  const { k, gapTolerance, minMatchTokens } = params;
  if (queryFps.length === 0 || sourceFps.length === 0) return [];
  const byHash = new Map<number, number[]>();
  for (const fp of sourceFps) {
    const list = byHash.get(fp.hash);
    if (list) list.push(fp.pos);
    else byHash.set(fp.hash, [fp.pos]);
  }
  // Group hits by diagonal.
  const diagonals = new Map<number, Array<{ q: number; s: number }>>();
  for (const qfp of queryFps) {
    const positions = byHash.get(qfp.hash);
    if (!positions) continue;
    for (const s of positions) {
      const d = s - qfp.pos;
      const list = diagonals.get(d);
      if (list) list.push({ q: qfp.pos, s });
      else diagonals.set(d, [{ q: qfp.pos, s }]);
    }
  }
  const raw: Array<RawSegment & { qStart: number; diag: number }> = [];
  const maxGap = k + gapTolerance;
  for (const [diag, hits] of diagonals) {
    hits.sort((a, b) => a.q - b.q);
    let chainStart = 0;
    const flush = (endIdx: number) => {
      const first = hits[chainStart]!;
      const last = hits[endIdx]!;
      const qStart = first.q;
      const qEnd = last.q + k;
      const length = qEnd - qStart;
      if (length >= minMatchTokens) {
        const hitCount = endIdx - chainStart + 1;
        const possible = Math.max(1, length - k + 1);
        raw.push({
          sourceId,
          qTokenStart: qStart,
          qTokenEnd: qEnd,
          sTokenStart: first.s,
          sTokenEnd: last.s + k,
          tokenCount: length,
          exactness: Math.min(1, hitCount / possible),
          qStart,
          diag,
        });
      }
    };
    for (let i = 1; i < hits.length; i++) {
      if (hits[i]!.q - hits[i - 1]!.q > maxGap) {
        flush(i - 1);
        chainStart = i;
      }
    }
    flush(hits.length - 1);
  }
  // Merge overlapping/adjacent segments from the same source.
  raw.sort((a, b) => a.qTokenStart - b.qTokenStart || a.sTokenStart - b.sTokenStart);
  const merged: RawSegment[] = [];
  for (const seg of raw) {
    const prev = merged[merged.length - 1];
    if (prev && seg.qTokenStart <= prev.qTokenEnd) {
      const qEnd = Math.max(prev.qTokenEnd, seg.qTokenEnd);
      const sEnd = Math.max(prev.sTokenEnd, seg.sTokenEnd);
      const sStart = Math.min(prev.sTokenStart, seg.sTokenStart);
      prev.qTokenEnd = qEnd;
      prev.sTokenEnd = sEnd;
      prev.sTokenStart = sStart;
      prev.tokenCount = qEnd - prev.qTokenStart;
      prev.exactness = Math.max(prev.exactness, seg.exactness);
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

export interface RankedSegment extends RawSegment {
  rankScore: number;
  repository: string;
  date: string | null;
}

function recencyWeight(date: string | null): number {
  if (!date) return 0;
  const t = Date.parse(date);
  if (Number.isNaN(t)) return 0;
  // Linear decay over ~20 years.
  const years = (Date.now() - t) / (365.25 * 24 * 3600 * 1000);
  return Math.max(0, Math.min(1, 1 - years / 20));
}

export function rankScoreFor(seg: RawSegment, source: SourceInfo): number {
  const weight = REPOSITORY_WEIGHT[source.repository] ?? 0.8;
  return 0.6 * seg.exactness + 0.25 * weight + 0.15 * recencyWeight(source.date);
}

/**
 * Resolve overlapping candidates across sources with a greedy ranking:
 * longer matches win; ties break by exactness, repository weight, recency
 * (publication beats internet; newer crawl wins), then source id for determinism.
 */
export function resolveOverlaps(
  candidates: RawSegment[],
  sources: Map<string, SourceInfo>,
): RankedSegment[] {
  const ranked: RankedSegment[] = candidates.map((seg) => {
    const info = sources.get(seg.sourceId) ?? { id: seg.sourceId, repository: "INTERNET", date: null };
    return {
      ...seg,
      rankScore: rankScoreFor(seg, info),
      repository: info.repository,
      date: info.date,
    };
  });
  ranked.sort((a, b) => {
    if (b.tokenCount !== a.tokenCount) return b.tokenCount - a.tokenCount;
    if (b.exactness !== a.exactness) return b.exactness - a.exactness;
    const wa = REPOSITORY_WEIGHT[a.repository] ?? 0.8;
    const wb = REPOSITORY_WEIGHT[b.repository] ?? 0.8;
    if (wb !== wa) return wb - wa;
    const ta = a.date ? Date.parse(a.date) : 0;
    const tb = b.date ? Date.parse(b.date) : 0;
    if (tb !== ta) return tb - ta;
    return a.sourceId.localeCompare(b.sourceId);
  });
  // Occupied query ranges (tokens). Accept candidates that do not overlap.
  const chosen: RankedSegment[] = [];
  const occupied: Array<[number, number]> = [];
  for (const seg of ranked) {
    const overlaps = occupied.some(([s, e]) => seg.qTokenStart < e && seg.qTokenEnd > s);
    if (overlaps) continue;
    chosen.push(seg);
    occupied.push([seg.qTokenStart, seg.qTokenEnd]);
  }
  chosen.sort((a, b) => a.qTokenStart - b.qTokenStart);
  return chosen;
}

export interface MatchFlags {
  inQuotes: boolean;
  hasCitation: boolean;
  group: MatchGroup;
}

export type MatchGroup = "NOT_CITED_OR_QUOTED" | "MISSING_QUOTATIONS" | "MISSING_CITATION" | "CITED_AND_QUOTED";

export const GROUP_LABELS: Record<MatchGroup, string> = {
  NOT_CITED_OR_QUOTED: "Not cited or quoted",
  MISSING_QUOTATIONS: "Missing quotations",
  MISSING_CITATION: "Missing citation",
  CITED_AND_QUOTED: "Cited and quoted",
};

export function classifyMatch(inQuotes: boolean, hasCitation: boolean): MatchGroup {
  if (inQuotes && hasCitation) return "CITED_AND_QUOTED";
  if (inQuotes) return "MISSING_CITATION";
  if (hasCitation) return "MISSING_QUOTATIONS";
  return "NOT_CITED_OR_QUOTED";
}

export interface ScoreResult {
  matchedWords: number;
  totalWords: number;
  scorePct: number;
  groupCounts: Record<MatchGroup, { matches: number; words: number }>;
}

/** Overall similarity = matched words (after exclusions) / total words × 100. */
export function computeScore(
  matches: Array<{ tokenCount: number; group: MatchGroup }>,
  totalWords: number,
): ScoreResult {
  const groupCounts: Record<MatchGroup, { matches: number; words: number }> = {
    NOT_CITED_OR_QUOTED: { matches: 0, words: 0 },
    MISSING_QUOTATIONS: { matches: 0, words: 0 },
    MISSING_CITATION: { matches: 0, words: 0 },
    CITED_AND_QUOTED: { matches: 0, words: 0 },
  };
  let matchedWords = 0;
  for (const m of matches) {
    matchedWords += m.tokenCount;
    groupCounts[m.group].matches += 1;
    groupCounts[m.group].words += m.tokenCount;
  }
  const scorePct = totalWords > 0 ? Math.round((matchedWords / totalWords) * 100) : 0;
  return { matchedWords, totalWords, scorePct, groupCounts };
}
