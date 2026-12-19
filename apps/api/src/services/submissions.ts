/** Submission pipeline: extraction, validation, metadata flags, repository indexing. */
import crypto from "node:crypto";
import type { Db } from "../db.ts";
import { getStorage } from "../storage.ts";
import { extractDocument, ExtractionError, type ExtractedDocument } from "../extract/extract.ts";
import { countWords, detectLanguage } from "@lantern/engine";
import { enqueue } from "./jobs.ts";
import { emitEvent } from "./events.ts";
import { audit } from "./audit.ts";
import { upsertSource } from "./corpus-store.ts";
import { runAiAnalysis, AI_MIN_WORDS, AI_MAX_WORDS } from "./ai-service.ts";
import { buildSimilarityReport, latestReportId, normalizeSettings, type ReportSettings } from "./similarity.ts";
import { logEvent } from "./metrics.ts";

export interface AssignmentSettings extends Partial<ReportSettings> {
  storeInRepository?: boolean;
  studentsSeeReports?: boolean;
  aiAnalysis?: boolean;
}

export const DEFAULT_ASSIGNMENT_SETTINGS: Required<AssignmentSettings> = {
  repositories: ["INSTITUTION", "PUBLICATION", "SUBMITTED_WORK", "INTERNET", "CROSSREF"],
  excludeQuotes: false,
  excludeBibliography: false,
  smallMatchWords: 8,
  excludedSourceIds: [],
  storeInRepository: true,
  studentsSeeReports: true,
  aiAnalysis: true,
};

export function normalizeAssignmentSettings(input: unknown): Required<AssignmentSettings> {
  const raw = (input ?? {}) as AssignmentSettings;
  const report = normalizeSettings(raw);
  return {
    ...report,
    storeInRepository: raw.storeInRepository ?? true,
    studentsSeeReports: raw.studentsSeeReports ?? true,
    aiAnalysis: raw.aiAnalysis ?? true,
  };
}

export interface MetadataFlag {
  kind: string;
  label: string;
  detail: string;
  severity: "info" | "notice" | "warning";
}

export function buildMetadataFlags(
  extracted: ExtractedDocument,
  submitterName: string,
): MetadataFlag[] {
  const flags: MetadataFlag[] = [];
  const m = extracted.metadata as Record<string, unknown>;
  if (extracted.warnings.includes("The document contains hidden text.") || /hidden text/i.test(String(m.warnings ?? ""))) {
    flags.push({
      kind: "hidden_text",
      label: "Hidden text",
      detail: "The file contains text formatted as hidden. It is still compared with sources.",
      severity: "warning",
    });
  }
  const author = typeof m.author === "string" ? m.author.trim() : "";
  if (author && submitterName && author.toLowerCase() !== submitterName.toLowerCase()) {
    flags.push({
      kind: "author_mismatch",
      label: "Author metadata differs from submitter",
      detail: `File author is "${author}", submitter is "${submitterName}". Shared templates or devices also cause this.`,
      severity: "info",
    });
  }
  const created = typeof m.createdAt === "string" ? Date.parse(m.createdAt) : NaN;
  const modified = typeof m.modifiedAt === "string" ? Date.parse(m.modifiedAt) : NaN;
  if (!Number.isNaN(created) && !Number.isNaN(modified) && modified > created) {
    const minutes = Math.round((modified - created) / 60000);
    if (minutes >= 0 && minutes <= 2) {
      flags.push({
        kind: "short_edit_window",
        label: "Very short editing window",
        detail: `The file was created and last modified within ${minutes} minute(s).`,
        severity: "notice",
      });
    }
  }
  if (typeof m.revision === "number" && m.revision <= 1) {
    flags.push({
      kind: "single_revision",
      label: "Single revision",
      detail: "The document reports one revision. This is common for exported or generated files.",
      severity: "info",
    });
  }
  if (extracted.format === "pdf") {
    flags.push({
      kind: "pdf_metadata_limited",
      label: "PDF editing history is not available",
      detail: "PDF files carry limited editing history compared with DOCX files.",
      severity: "info",
    });
  }
  return flags;
}

export async function processSubmission(db: Db, submissionId: string): Promise<void> {
  const sub = await db.one<{
    id: string;
    assignment_id: string;
    student_id: string;
    title: string;
    original_filename: string | null;
    storage_key: string | null;
    status: string;
    words_total: number;
    settings: AssignmentSettings;
    institution_id: string;
    display_name: string;
    student_name: string;
    mime: string | null;
  }>(
    `select s.id, s.assignment_id, s.student_id, s.title, s.original_filename, s.storage_key, s.status,
            s.words_total, a.settings, c.institution_id, u.display_name, u.display_name as student_name, s.mime
       from submissions s
       join assignments a on a.id = s.assignment_id
       join courses c on c.id = a.course_id
       join users u on u.id = s.student_id
      where s.id = $1`,
    [submissionId],
  );
  if (!sub) throw new Error(`submission ${submissionId} not found`);
  await db.query("update submissions set status = 'processing' where id = $1", [submissionId]);

  try {
    if (!sub.storage_key) throw new ExtractionError("missing_file", "No file is attached to this submission.");
    const buffer = await getStorage().get(sub.storage_key);
    const extracted = await extractDocument(sub.original_filename || `${sub.title}.txt`, buffer, sub.mime ?? undefined);
    const words = countWords(extracted.text);
    if (words < 20) {
      await db.query(
        "update submissions set status = 'failed', failure_reason = $2, words_total = $3, display_text = $4, completed_at = now() where id = $1",
        [submissionId, "too_few_words", words, extracted.text],
      );
      return;
    }
    const language = detectLanguage(extracted.text);
    const flags = buildMetadataFlags(extracted, sub.student_name);
    const metadata = { ...extracted.metadata, warnings: extracted.warnings, flags };
    const structure = {
      ...extracted.structure,
      paragraphs: extracted.structure.paragraphs?.map((p) => ({
        start: p.start, end: p.end, style: p.style ?? null, hidden: p.hidden ?? false,
      })),
    };
    await db.query(
      `update submissions
          set status = 'complete', failure_reason = null, words_total = $2, language = $3,
              display_text = $4, structure = $5::jsonb, metadata = $6::jsonb, completed_at = now()
        where id = $1`,
      [submissionId, words, language, extracted.text, JSON.stringify(structure), JSON.stringify(metadata)],
    );

    // Repository indexing happens after the submission's own report is built
    // (see runSimilarityJob) so a submission never matches itself.
    const settings = normalizeAssignmentSettings(sub.settings);

    await emitEvent(db, sub.institution_id, "submission.complete", {
      submission_id: submissionId,
      assignment_id: sub.assignment_id,
      status: "complete",
      words_total: words,
      language,
    });

    // Automatic reports (equivalent to "generate on submission").
    await enqueue(db, "run_similarity", { submissionId, settings }, { priority: 1 });
    if (settings.aiAnalysis) {
      await enqueue(db, "run_ai", { submissionId });
    }
    logEvent("info", "submission processed", { submissionId, words, language });
  } catch (err) {
    const code = err instanceof ExtractionError ? err.code : "processing_error";
    const message = err instanceof Error ? err.message : "Processing failed";
    await db.query(
      "update submissions set status = 'failed', failure_reason = $2, completed_at = now() where id = $1",
      [submissionId, `${code}: ${message}`.slice(0, 1000)],
    );
    logEvent("warn", "submission processing failed", { submissionId, code, message });
    // Do not retry validation errors; rethrow only unexpected failures for job retry.
    if (!(err instanceof ExtractionError)) throw err;
  }
}

export async function runSimilarityJob(db: Db, submissionId: string, settings?: Record<string, unknown>): Promise<void> {
  const sub = await db.one<{ status: string; settings: AssignmentSettings }>(
    `select s.status, a.settings from submissions s join assignments a on a.id = s.assignment_id where s.id = $1`,
    [submissionId],
  );
  if (!sub || sub.status !== "complete") return;
  const eff = normalizeAssignmentSettings({ ...(sub.settings ?? {}), ...(settings ?? {}) });
  await buildSimilarityReport(db, submissionId, eff);
  if (eff.storeInRepository) await indexSubmissionInRepository(db, submissionId);
}

/** Add a processed submission to the institution's submitted-work repository (idempotent). */
async function indexSubmissionInRepository(db: Db, submissionId: string): Promise<void> {
  const sub = await db.one<{
    id: string;
    title: string;
    display_text: string | null;
    student_id: string;
    student_name: string;
    institution_id: string;
  }>(
    `select s.id, s.title, s.display_text, s.student_id, u.display_name as student_name, c.institution_id
       from submissions s
       join assignments a on a.id = s.assignment_id
       join courses c on c.id = a.course_id
       join users u on u.id = s.student_id
      where s.id = $1 and s.deleted_at is null`,
    [submissionId],
  );
  if (!sub || !sub.display_text) return;
  await upsertSource(db, {
    repository: "SUBMITTED_WORK",
    externalId: submissionId,
    url: null,
    title: sub.title,
    authors: sub.student_name,
    publishedAt: new Date(),
    license: "Institution submission (repository use consented by assignment settings)",
    attribution: `Student submission: ${sub.title}`,
    content: sub.display_text,
    institutionId: sub.institution_id,
    addedBy: sub.student_id,
  });
}

/** Build a report revision and then index the submission (used when re-generating a report). */
export async function regenerateReport(db: Db, submissionId: string, settings?: Record<string, unknown>): Promise<void> {
  await runSimilarityJob(db, submissionId, settings);
}

export async function runAiJob(db: Db, submissionId: string): Promise<void> {
  const sub = await db.one<{ status: string; words_total: number }>(
    "select status, words_total from submissions where id = $1",
    [submissionId],
  );
  if (!sub || sub.status !== "complete") return;
  if (sub.words_total < AI_MIN_WORDS || sub.words_total > AI_MAX_WORDS) {
    // Still record a not-eligible report so the UI shows the reason.
    await runAiAnalysis(db, submissionId);
    return;
  }
  await runAiAnalysis(db, submissionId);
}

export interface CreateSubmissionInput {
  assignmentId: string;
  studentId: string;
  title: string;
  filename: string;
  buffer: Uint8Array;
  mime?: string;
}

/** Validate, store the original and enqueue extraction. Returns the new submission id. */
export async function createSubmission(
  db: Db,
  input: CreateSubmissionInput,
  actor: { id: string; ip?: string | null },
): Promise<{ id: string }> {
  const assignment = await db.one<{
    id: string;
    settings: AssignmentSettings;
    institution_id: string;
    course_id: string;
  }>(
    `select a.id, a.settings, c.institution_id, c.id as course_id
       from assignments a join courses c on c.id = a.course_id where a.id = $1`,
    [input.assignmentId],
  );
  if (!assignment) throw new ObjectNotFound("Assignment not found.");
  const id = crypto.randomUUID();
  const sha256 = crypto.createHash("sha256").update(input.buffer).digest("hex");
  const storageKey = `originals/${assignment.institution_id}/${id}/${sha256}`;
  await getStorage().put(storageKey, input.buffer, input.mime);
  await db.query(
    `insert into submissions (id, assignment_id, student_id, title, original_filename, mime, size_bytes, sha256, storage_key, status)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending')`,
    [id, input.assignmentId, input.studentId, input.title.slice(0, 300), input.filename.slice(0, 300), input.mime ?? null, input.buffer.byteLength, sha256, storageKey],
  );
  await audit(db, {
    institutionId: assignment.institution_id,
    actorId: actor.id,
    action: "submission.created",
    entity: "submission",
    entityId: id,
    detail: { assignmentId: input.assignmentId, bytes: input.buffer.byteLength, sha256 },
    ip: actor.ip ?? null,
  });
  await enqueue(db, "extract_submission", { submissionId: id }, { priority: 2 });
  return { id };
}

export class ObjectNotFound extends Error {}
