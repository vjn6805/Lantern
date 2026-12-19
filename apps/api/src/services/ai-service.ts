/** AI-likeness signal service: stores sentence-level analysis from the engine baseline. */
import crypto from "node:crypto";
import type { Db } from "../db.ts";
import {
  AI_SUPPORTED_LANGUAGES,
  analyseAi,
  tokenize,
  detectLanguage,
  countWords,
  type AiAnalysis,
} from "@lantern/engine";
import { emitEvent } from "./events.ts";

export const AI_MIN_WORDS = 300;
export const AI_MAX_WORDS = 30000;

export interface AiReportView {
  id: string;
  submissionId: string;
  status: string;
  eligible: boolean;
  reason: string | null;
  language: string | null;
  modelVersion: string;
  overallPct: number | null;
  flaggedSentences: number;
  totalSentences: number;
  abstained: boolean;
  band: "none" | "low" | "detected" | "not_eligible";
  limitations: string[];
  sentences: Array<{ index: number; start: number; end: number; score: number; flagged: boolean }>;
  createdAt: string;
}

export async function runAiAnalysis(db: Db, submissionId: string): Promise<AiAnalysis> {
  const sub = await db.one<{
    id: string;
    display_text: string | null;
    language: string | null;
    words_total: number;
    title: string;
    institution_id: string;
  }>(
    `select s.id, s.display_text, s.language, s.words_total, s.title, c.institution_id
       from submissions s
       join assignments a on a.id = s.assignment_id
       join courses c on c.id = a.course_id
      where s.id = $1`,
    [submissionId],
  );
  if (!sub) throw new Error("submission_not_found");
  const text = sub.display_text ?? "";
  const words = sub.words_total || countWords(text);
  const language = sub.language || detectLanguage(text);
  const analysis = analyseAi(text, { language, wordCount: words });

  const existing = await db.one<{ id: string }>("select id from ai_reports where submission_id = $1", [submissionId]);
  const id = existing?.id ?? crypto.randomUUID();
  if (existing) {
    await db.query("delete from ai_reports where id = $1", [id]);
  }
  await db.tx(async (tx) => {
    await tx.query(
      `insert into ai_reports (id, submission_id, status, eligible, reason, language, model_version, overall_pct,
                               flagged_sentences, total_sentences, abstained, band, limitations, completed_at)
       values ($1,$2,'complete',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,now())`,
      [
        id, submissionId, analysis.eligible, analysis.reason, analysis.language, analysis.modelVersion,
        analysis.overallPct, analysis.flaggedSentences, analysis.totalSentences, analysis.abstained,
        analysis.band, JSON.stringify(analysis.limitations),
      ],
    );
    const CHUNK = 300;
    for (let i = 0; i < analysis.sentences.length; i += CHUNK) {
      const chunk = analysis.sentences.slice(i, i + CHUNK);
      const values: string[] = [];
      const args: unknown[] = [];
      chunk.forEach((s, idx) => {
        const b = idx * 6;
        values.push(`($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6})`);
        args.push(id, s.index, s.start, s.end, s.score, s.flagged);
      });
      await tx.query(
        `insert into ai_sentences (ai_report_id, idx, char_start, char_end, score, flagged) values ${values.join(",")}`,
        args,
      );
    }
  });
  await emitEvent(db, sub.institution_id, "ai.complete", {
    submission_id: submissionId,
    ai_report_id: id,
    band: analysis.band,
    overall_pct: analysis.overallPct,
    abstained: analysis.abstained,
    eligible: analysis.eligible,
    model_version: analysis.modelVersion,
  });
  return analysis;
}

export async function getAiReport(db: Db, submissionId: string): Promise<AiReportView | null> {
  const row = await db.one<{
    id: string;
    submission_id: string;
    status: string;
    eligible: boolean;
    reason: string | null;
    language: string | null;
    model_version: string;
    overall_pct: number | null;
    flagged_sentences: number;
    total_sentences: number;
    abstained: boolean;
    band: string;
    limitations: string[];
    created_at: string;
  }>("select * from ai_reports where submission_id = $1", [submissionId]);
  if (!row) return null;
  const sentences = await db.query<{ idx: number; char_start: number; char_end: number; score: number; flagged: boolean }>(
    "select idx, char_start, char_end, score, flagged from ai_sentences where ai_report_id = $1 order by idx asc",
    [row.id],
  );
  return {
    id: row.id,
    submissionId: row.submission_id,
    status: row.status,
    eligible: row.eligible,
    reason: row.reason,
    language: row.language,
    modelVersion: row.model_version,
    overallPct: row.overall_pct,
    flaggedSentences: row.flagged_sentences,
    totalSentences: row.total_sentences,
    abstained: row.abstained,
    band: row.band as AiReportView["band"],
    limitations: row.limitations ?? [],
    sentences: sentences.map((s) => ({
      index: s.idx,
      start: s.char_start,
      end: s.char_end,
      score: s.score,
      flagged: s.flagged,
    })),
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export { AI_SUPPORTED_LANGUAGES, tokenize };
