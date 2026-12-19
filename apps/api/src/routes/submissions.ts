import path from "node:path";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { getDb } from "../db.ts";
import { requireAuth } from "../http.ts";
import { courseRole, submissionAccess } from "../access.ts";
import { createSubmission, ObjectNotFound } from "../services/submissions.ts";
import { getReportView, latestReportId, updateReportSettings, type ReportView } from "../services/similarity.ts";
import { getAiReport } from "../services/ai-service.ts";
import { reportToCsv, reportToJson, reportToPdf } from "../services/export.ts";
import { audit } from "../services/audit.ts";
import { enqueue } from "../services/jobs.ts";
import { SUPPORTED_EXTENSIONS } from "../extract/extract.ts";
import { LIMITS } from "../env.ts";
import { getSourceWithContent } from "../services/corpus-store.ts";

interface UploadInput {
  title: string;
  filename: string;
  buffer: Uint8Array;
  mime: string;
  studentId?: string;
  assignmentId?: string;
}

async function readUpload(req: FastifyRequest): Promise<UploadInput> {
  if (req.isMultipart()) {
    let title = "";
    let studentId: string | undefined;
    let assignmentId: string | undefined;
    let filename = "";
    let mime = "application/octet-stream";
    let buffer: Buffer | null = null;
    const parts = req.parts();
    for await (const part of parts) {
      if (part.type === "file") {
        if (buffer) continue; // only the first file is accepted
        buffer = await part.toBuffer();
        filename = part.filename || "submission.txt";
        mime = part.mimetype || mime;
      } else {
        const value = String(part.value ?? "");
        if (part.fieldname === "title") title = value;
        else if (part.fieldname === "studentId") studentId = value || undefined;
        else if (part.fieldname === "assignmentId") assignmentId = value || undefined;
      }
    }
    if (!buffer || buffer.byteLength === 0) throw new UploadError("file_required", "Attach a file to submit.");
    return { title: title.trim() || path.parse(filename).name || "Untitled submission", filename, buffer, mime, studentId, assignmentId };
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const text = typeof body.text === "string" ? body.text : "";
  if (!text.trim()) throw new UploadError("text_required", "Provide a file or paste text.");
  const title = (typeof body.title === "string" && body.title.trim()) || "Pasted submission";
  const buffer = Buffer.from(text, "utf8");
  return {
    title,
    filename: `${title.replace(/[^\w\- ]+/g, "").slice(0, 60) || "pasted"}.txt`,
    buffer,
    mime: "text/plain",
    studentId: typeof body.studentId === "string" ? body.studentId : undefined,
    assignmentId: typeof body.assignmentId === "string" ? body.assignmentId : undefined,
  };
}

class UploadError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
  }
}

function validateUpload(input: UploadInput): string | null {
  if (input.buffer.byteLength > LIMITS.maxUploadBytes) return "File is larger than 100 MB.";
  if (input.buffer.byteLength === 0) return "File is empty.";
  const ext = path.extname(input.filename).toLowerCase();
  if (!SUPPORTED_EXTENSIONS.includes(ext)) {
    return `File type "${ext || "unknown"}" is not supported. Accepted: ${SUPPORTED_EXTENSIONS.join(", ")}`;
  }
  if (!input.title.trim()) return "Title is required.";
  return null;
}

export async function submissionRoutes(app: FastifyInstance): Promise<void> {
  const db = await getDb();

  async function handleUpload(req: FastifyRequest, reply: any, fixedAssignmentId?: string) {
    const user = requireAuth(req, reply);
    if (!user) return;
    let input: UploadInput;
    try {
      input = await readUpload(req);
    } catch (err) {
      if (err instanceof UploadError) return reply.code(400).send({ error: err.code, message: err.message });
      if ((err as { code?: string }).code === "FST_REQ_FILE_TOO_LARGE") {
        return reply.code(413).send({ error: "file_too_large", message: "File is larger than 100 MB." });
      }
      throw err;
    }
    const assignmentId = fixedAssignmentId ?? input.assignmentId;
    if (!assignmentId) return reply.code(400).send({ error: "assignment_required", message: "assignmentId is required." });
    const assignment = await db.one<{ id: string; course_id: string; institution_id: string }>(
      `select a.id, a.course_id, c.institution_id from assignments a join courses c on c.id = a.course_id where a.id = $1`,
      [assignmentId],
    );
    if (!assignment || assignment.institution_id !== user.institutionId) {
      return reply.code(404).send({ error: "not_found", message: "Assignment not found." });
    }
    const access = await courseRole(db, assignment.course_id, user);
    if (!access) return reply.code(403).send({ error: "forbidden", message: "You are not enrolled in this course." });

    let studentId: string;
    if (access.role === "student") {
      studentId = user.userId!;
    } else {
      studentId = input.studentId ?? "";
      if (!studentId) {
        return reply.code(400).send({ error: "student_required", message: "Select the student this submission belongs to." });
      }
      const enrolled = await db.one(
        "select 1 from enrollments where course_id = $1 and user_id = $2 and role = 'student'",
        [assignment.course_id, studentId],
      );
      if (!enrolled) return reply.code(400).send({ error: "student_not_enrolled", message: "The student is not enrolled in this course." });
    }
    const problem = validateUpload(input);
    if (problem) return reply.code(422).send({ error: "invalid_submission", message: problem });
    try {
      const { id } = await createSubmission(
        db,
        {
          assignmentId,
          studentId,
          title: input.title,
          filename: input.filename,
          buffer: input.buffer,
          mime: input.mime,
        },
        { id: user.userId ?? "api-key", ip: req.ip },
      );
      return reply.code(201).send({ id, submissionId: id, status: "pending" });
    } catch (err) {
      if (err instanceof ObjectNotFound) return reply.code(404).send({ error: "not_found", message: err.message });
      throw err;
    }
  }

  app.post("/assignments/:id/submissions", async (req, reply) => {
    const { id } = req.params as { id: string };
    return handleUpload(req, reply, id);
  });

  // Integration-friendly alias: assignmentId travels in the form body.
  app.post("/submissions", async (req, reply) => handleUpload(req, reply));

  app.get("/submissions/:id", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const access = await submissionAccess(db, id, user);
    if (!access) return reply.code(404).send({ error: "not_found", message: "Submission not found." });
    const sub = await db.one<any>(
      `select s.id, s.assignment_id, s.student_id, s.title, s.original_filename, s.mime, s.size_bytes, s.status,
              s.failure_reason, s.words_total, s.language, s.metadata, s.created_at, s.completed_at, s.version,
              s.deleted_at, u.display_name as student_name
         from submissions s join users u on u.id = s.student_id where s.id = $1`,
      [id],
    );
    const report = await db.one<any>(
      "select id, revision, status, score_pct, matched_words, total_words, created_at, completed_at from reports where submission_id = $1 order by revision desc limit 1",
      [id],
    );
    const ai = await db.one<any>(
      "select band, overall_pct, abstained, eligible, reason, flagged_sentences, total_sentences, model_version from ai_reports where submission_id = $1",
      [id],
    );
    const visible = access.canViewReports;
    return {
      submission: { ...sub, text: undefined },
      canManage: access.canManage,
      canViewReports: visible,
      report: visible && report ? report : null,
      ai: visible && ai ? ai : null,
    };
  });

  async function loadView(req: FastifyRequest, reply: any, submissionId: string, action: string): Promise<ReportView | null> {
    const user = requireAuth(req, reply);
    if (!user) return null;
    const access = await submissionAccess(db, submissionId, user);
    if (!access) {
      reply.code(404).send({ error: "not_found", message: "Submission not found." });
      return null;
    }
    if (!access.canViewReports) {
      reply.code(403).send({ error: "report_hidden", message: "The instructor has not enabled report access for students." });
      return null;
    }
    const reportId = await latestReportId(db, submissionId);
    if (!reportId) {
      reply.code(404).send({ error: "report_not_ready", message: "No similarity report exists yet. If processing is still running, try again shortly." });
      return null;
    }
    const view = await getReportView(db, reportId);
    if (!view) {
      reply.code(404).send({ error: "not_found", message: "Report not found." });
      return null;
    }
    await audit(db, { institutionId: user.institutionId, actorId: user.userId, action, entity: "report", entityId: reportId, ip: req.ip });
    return view;
  }

  async function reportText(submissionId: string): Promise<string> {
    const row = await db.one<{ display_text: string | null }>("select display_text from submissions where id = $1", [submissionId]);
    return row?.display_text ?? "";
  }

  app.get("/submissions/:id/report", async (req, reply) => {
    const { id } = req.params as { id: string };
    const view = await loadView(req, reply, id, "report.viewed");
    if (!view) return;
    return { view, text: await reportText(id) };
  });

  app.get("/reports/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const user = requireAuth(req, reply);
    if (!user) return;
    const report = await db.one<{ submission_id: string }>("select submission_id from reports where id = $1", [id]);
    if (!report) return reply.code(404).send({ error: "not_found", message: "Report not found." });
    const view = await getReportView(db, id);
    if (!view) return reply.code(404).send({ error: "not_found", message: "Report not found." });
    const access = await submissionAccess(db, report.submission_id, user);
    if (!access || !access.canViewReports) return reply.code(404).send({ error: "not_found", message: "Report not found." });
    return { view, text: await reportText(report.submission_id) };
  });

  app.patch("/reports/:id/settings", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const report = await db.one<{ submission_id: string }>("select submission_id from reports where id = $1", [id]);
    if (!report) return reply.code(404).send({ error: "not_found", message: "Report not found." });
    const access = await submissionAccess(db, report.submission_id, user);
    if (!access || !access.canManage) return reply.code(403).send({ error: "forbidden", message: "Only instructors and administrators can change exclusions." });
    const body = z
      .object({
        repositories: z.array(z.string()).optional(),
        excludeQuotes: z.boolean().optional(),
        excludeBibliography: z.boolean().optional(),
        smallMatchWords: z.number().min(0).max(200).optional(),
        excludedSourceIds: z.array(z.string()).optional(),
      })
      .parse(req.body ?? {});
    const view = await updateReportSettings(db, id, body, { id: user.userId ?? "api-key", institutionId: user.institutionId });
    if (!view) return reply.code(404).send({ error: "not_found", message: "Report not found." });
    return { view, text: await reportText(report.submission_id) };
  });

  app.post("/submissions/:id/report/regenerate", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const access = await submissionAccess(db, id, user);
    if (!access || !access.canManage) return reply.code(403).send({ error: "forbidden", message: "Only instructors and administrators can regenerate reports." });
    if (access.submission.status !== "complete") return reply.code(409).send({ error: "not_ready", message: "Submission processing is not complete." });
    await enqueue(db, "run_similarity", { submissionId: id }, { priority: 3 });
    await audit(db, { institutionId: user.institutionId, actorId: user.userId, action: "report.regenerate_requested", entity: "submission", entityId: id, ip: req.ip });
    return reply.code(202).send({ ok: true, status: "queued" });
  });

  // Integration-style aliases
  app.post("/submissions/:id/similarity", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const access = await submissionAccess(db, id, user);
    if (!access) return reply.code(404).send({ error: "not_found", message: "Submission not found." });
    if (access.submission.status !== "complete") return reply.code(409).send({ error: "not_ready", message: "Submission processing is not complete." });
    await enqueue(db, "run_similarity", { submissionId: id }, { priority: 2 });
    return reply.code(202).send({ submission_id: id, status: "queued" });
  });

  app.get("/submissions/:id/similarity", async (req, reply) => {
    const { id } = req.params as { id: string };
    const view = await loadView(req, reply, id, "report.viewed");
    if (!view) return;
    return view;
  });

  app.post("/submissions/:id/similarity/pdf", async (req, reply) => {
    const { id } = req.params as { id: string };
    const view = await loadView(req, reply, id, "report.exported_pdf");
    if (!view) return;
    const text = await reportText(id);
    const ai = await getAiReport(db, id);
    const pdf = await reportToPdf(view, text, ai);
    return reply
      .header("content-type", "application/pdf")
      .header("content-disposition", `attachment; filename="lantern-report-${id.slice(0, 8)}.pdf"`)
      .send(pdf);
  });

  app.get("/submissions/:id/ai", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const access = await submissionAccess(db, id, user);
    if (!access) return reply.code(404).send({ error: "not_found", message: "Submission not found." });
    if (!access.canViewReports) return reply.code(403).send({ error: "report_hidden", message: "Report access is disabled for students." });
    const ai = await getAiReport(db, id);
    if (!ai) return reply.code(404).send({ error: "ai_not_ready", message: "No AI-likeness analysis exists yet." });
    await audit(db, { institutionId: user.institutionId, actorId: user.userId, action: "ai_report.viewed", entity: "submission", entityId: id, ip: req.ip });
    return ai;
  });

  app.get("/submissions/:id/export", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const format = String((req.query as { format?: string }).format ?? "json").toLowerCase();
    const view = await loadView(req, reply, id, `report.exported_${format}`);
    if (!view) return;
    const text = await reportText(id);
    const ai = await getAiReport(db, id);
    if (format === "csv") {
      return reply
        .header("content-type", "text/csv; charset=utf-8")
        .header("content-disposition", `attachment; filename="lantern-report-${id.slice(0, 8)}.csv"`)
        .send(reportToCsv(view, text, ai));
    }
    if (format === "pdf") {
      const pdf = await reportToPdf(view, text, ai);
      return reply
        .header("content-type", "application/pdf")
        .header("content-disposition", `attachment; filename="lantern-report-${id.slice(0, 8)}.pdf"`)
        .send(pdf);
    }
    if (format !== "json") return reply.code(400).send({ error: "bad_format", message: "format must be json, csv or pdf." });
    return reply
      .header("content-type", "application/json; charset=utf-8")
      .header("content-disposition", `attachment; filename="lantern-report-${id.slice(0, 8)}.json"`)
      .send(reportToJson(view, text, ai));
  });

  app.get("/submissions/:id/source/:sourceId", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { id, sourceId } = req.params as { id: string; sourceId: string };
    const access = await submissionAccess(db, id, user);
    if (!access) return reply.code(404).send({ error: "not_found", message: "Submission not found." });
    if (!access.canViewReports) return reply.code(403).send({ error: "forbidden", message: "Report access is disabled for students." });
    const source = await getSourceWithContent(db, sourceId);
    if (!source) return reply.code(404).send({ error: "not_found", message: "Source not found." });
    if (source.institution_id && source.institution_id !== user.institutionId) {
      return reply.code(404).send({ error: "not_found", message: "Source not found." });
    }
    return {
      source: {
        id: source.id,
        title: source.title,
        authors: source.authors,
        url: source.url,
        repository: source.repository,
        publishedAt: source.published_at,
        license: source.license,
        attribution: source.attribution,
        words: source.words_total,
        content: source.content,
      },
    };
  });

  app.delete("/submissions/:id", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const hard = String((req.query as { hard?: string }).hard ?? "false") === "true";
    const access = await submissionAccess(db, id, user);
    if (!access) return reply.code(404).send({ error: "not_found", message: "Submission not found." });
    if (!access.canManage && !access.isOwner) return reply.code(403).send({ error: "forbidden", message: "You cannot delete this submission." });
    if (hard && !access.canManage) return reply.code(403).send({ error: "forbidden", message: "Only instructors and administrators can permanently delete a submission." });
    if (hard) {
      await db.query("delete from sources where repository = 'SUBMITTED_WORK' and external_id = $1", [id]);
      await db.query("delete from submissions where id = $1", [id]);
    } else {
      await db.query("update submissions set deleted_at = now() where id = $1", [id]);
      await db.query("delete from sources where repository = 'SUBMITTED_WORK' and external_id = $1", [id]);
    }
    await audit(db, { institutionId: user.institutionId, actorId: user.userId, action: hard ? "submission.hard_deleted" : "submission.deleted", entity: "submission", entityId: id, ip: req.ip });
    return { ok: true };
  });
}
