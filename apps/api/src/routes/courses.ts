import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getDb } from "../db.ts";
import { courseRole } from "../access.ts";
import { audit } from "../services/audit.ts";
import { normalizeAssignmentSettings } from "../services/submissions.ts";
import { getAiReport } from "../services/ai-service.ts";
import { latestReportId } from "../services/similarity.ts";
import { requireAuth } from "../http.ts";

const courseSchema = z.object({
  name: z.string().min(2).max(160),
  code: z.string().max(40).optional().default(""),
  term: z.string().max(40).optional().default(""),
});

const assignmentSchema = z.object({
  title: z.string().min(1).max(200),
  instructions: z.string().max(20000).optional().default(""),
  dueAt: z.string().datetime().nullable().optional(),
  settings: z.record(z.unknown()).optional(),
});

export async function courseRoutes(app: FastifyInstance): Promise<void> {
  const db = await getDb();

  app.get("/courses", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    let rows;
    if (user.role === "admin") {
      rows = await db.query(
        `select c.*, (select count(*)::int from assignments a where a.course_id = c.id) as assignment_count,
                (select count(*)::int from enrollments e where e.course_id = c.id and e.role = 'student') as student_count
           from courses c where c.institution_id = $1 order by c.created_at desc`,
        [user.institutionId],
      );
    } else {
      rows = await db.query(
        `select c.*, e.role as my_role,
                (select count(*)::int from assignments a where a.course_id = c.id) as assignment_count,
                (select count(*)::int from enrollments s where s.course_id = c.id and s.role = 'student') as student_count
           from courses c join enrollments e on e.course_id = c.id and e.user_id = $1
          where c.institution_id = $2 order by c.created_at desc`,
        [user.userId, user.institutionId],
      );
    }
    return { courses: rows };
  });

  app.post("/courses", async (req, reply) => {
    const user = requireAuth(req, reply, ["admin", "instructor"]);
    if (!user) return;
    const body = courseSchema.parse(req.body);
    const id = crypto.randomUUID();
    await db.query("insert into courses (id, institution_id, name, code, term, created_by) values ($1,$2,$3,$4,$5,$6)", [
      id, user.institutionId, body.name.trim(), body.code.trim(), body.term.trim(), user.userId,
    ]);
    if (user.userId) {
      await db.query("insert into enrollments (course_id, user_id, role) values ($1,$2,'instructor') on conflict do nothing", [id, user.userId]);
    }
    await audit(db, { institutionId: user.institutionId, actorId: user.userId, action: "course.created", entity: "course", entityId: id, detail: { name: body.name }, ip: req.ip });
    return reply.code(201).send({ course: { id, name: body.name.trim(), code: body.code.trim(), term: body.term.trim() } });
  });

  app.get("/courses/:id", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const access = await courseRole(db, id, user);
    if (!access) return reply.code(404).send({ error: "not_found", message: "Course not found." });
    const members = await db.query(
      `select u.id, u.email, u.display_name, u.role as account_role, e.role, e.created_at
         from enrollments e join users u on u.id = e.user_id
        where e.course_id = $1 order by e.role asc, u.display_name asc`,
      [id],
    );
    const assignments = await db.query(
      `select a.*,
              (select count(*)::int from submissions s where s.assignment_id = a.id and s.deleted_at is null) as submission_count,
              (select count(*)::int from submissions s where s.assignment_id = a.id and s.deleted_at is null and s.status = 'complete') as complete_count
         from assignments a where a.course_id = $1 order by a.created_at desc`,
      [id],
    );
    return {
      course: access.course,
      myRole: access.role,
      members,
      assignments: assignments.map((a: any) => ({ ...a, settings: normalizeAssignmentSettings(a.settings) })),
    };
  });

  app.post("/courses/:id/enroll", async (req, reply) => {
    const user = requireAuth(req, reply, ["admin", "instructor"]);
    if (!user) return;
    const { id } = req.params as { id: string };
    const access = await courseRole(db, id, user);
    if (!access || access.role === "student") return reply.code(404).send({ error: "not_found", message: "Course not found." });
    const body = z.object({ email: z.string().email(), role: z.enum(["student", "instructor"]).default("student") }).parse(req.body);
    const target = await db.one<{ id: string; display_name: string }>(
      "select id, display_name from users where lower(email) = $1 and institution_id = $2",
      [body.email.trim().toLowerCase(), user.institutionId],
    );
    if (!target) {
      return reply.code(404).send({
        error: "user_not_found",
        message: "No account with this email exists in your institution. Ask the person to register first.",
      });
    }
    await db.query(
      "insert into enrollments (course_id, user_id, role) values ($1,$2,$3) on conflict (course_id, user_id) do update set role = excluded.role",
      [id, target.id, body.role],
    );
    await audit(db, { institutionId: user.institutionId, actorId: user.userId, action: "course.enrolled", entity: "course", entityId: id, detail: { userId: target.id, role: body.role }, ip: req.ip });
    return reply.code(201).send({ ok: true, userId: target.id });
  });

  app.delete("/courses/:id/enrollments/:userId", async (req, reply) => {
    const user = requireAuth(req, reply, ["admin", "instructor"]);
    if (!user) return;
    const { id, userId } = req.params as { id: string; userId: string };
    const access = await courseRole(db, id, user);
    if (!access || access.role === "student") return reply.code(404).send({ error: "not_found", message: "Course not found." });
    await db.query("delete from enrollments where course_id = $1 and user_id = $2", [id, userId]);
    await audit(db, { institutionId: user.institutionId, actorId: user.userId, action: "course.unenrolled", entity: "course", entityId: id, detail: { userId }, ip: req.ip });
    return { ok: true };
  });

  app.post("/courses/:id/assignments", async (req, reply) => {
    const user = requireAuth(req, reply, ["admin", "instructor"]);
    if (!user) return;
    const { id } = req.params as { id: string };
    const access = await courseRole(db, id, user);
    if (!access || access.role === "student") return reply.code(404).send({ error: "not_found", message: "Course not found." });
    const body = assignmentSchema.parse(req.body);
    const settings = normalizeAssignmentSettings(body.settings);
    const assignmentId = crypto.randomUUID();
    await db.query(
      `insert into assignments (id, course_id, title, instructions, due_at, settings, created_by)
       values ($1,$2,$3,$4,$5,$6::jsonb,$7)`,
      [assignmentId, id, body.title.trim(), body.instructions, body.dueAt ?? null, JSON.stringify(settings), user.userId],
    );
    await audit(db, { institutionId: user.institutionId, actorId: user.userId, action: "assignment.created", entity: "assignment", entityId: assignmentId, detail: { courseId: id, title: body.title }, ip: req.ip });
    return reply.code(201).send({ assignment: { id: assignmentId, courseId: id, title: body.title.trim(), settings } });
  });

  app.get("/assignments/:id", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { id } = req.params as { id: string };
    const assignment = await db.one<any>("select * from assignments where id = $1", [id]);
    if (!assignment) return reply.code(404).send({ error: "not_found", message: "Assignment not found." });
    const access = await courseRole(db, assignment.course_id, user);
    if (!access) return reply.code(404).send({ error: "not_found", message: "Assignment not found." });
    const settings = normalizeAssignmentSettings(assignment.settings);
    const isStaff = access.role !== "student";
    const course = access.course;
    let submissions: any[] = [];
    if (isStaff) {
      submissions = await db.query(
        `select s.id, s.title, s.original_filename, s.status, s.failure_reason, s.words_total, s.language,
                s.created_at, s.completed_at, s.size_bytes, s.metadata,
                u.id as student_id, u.display_name as student_name, u.email as student_email,
                r.score_pct, r.id as report_id, r.revision as report_revision,
                ai.band as ai_band, ai.overall_pct as ai_pct, ai.abstained as ai_abstained
           from submissions s
           join users u on u.id = s.student_id
           left join lateral (
             select id, score_pct, revision from reports where submission_id = s.id order by revision desc limit 1
           ) r on true
           left join ai_reports ai on ai.submission_id = s.id
          where s.assignment_id = $1 and s.deleted_at is null
          order by s.created_at desc`,
        [id],
      );
    } else {
      submissions = await db.query(
        `select s.id, s.title, s.original_filename, s.status, s.failure_reason, s.words_total, s.language,
                s.created_at, s.completed_at, s.size_bytes, s.metadata,
                r.score_pct, r.id as report_id, r.revision as report_revision,
                ai.band as ai_band, ai.overall_pct as ai_pct, ai.abstained as ai_abstained
           from submissions s
           left join lateral (
             select id, score_pct, revision from reports where submission_id = s.id order by revision desc limit 1
           ) r on true
           left join ai_reports ai on ai.submission_id = s.id
          where s.assignment_id = $1 and s.student_id = $2 and s.deleted_at is null
          order by s.created_at desc`,
        [id, user.userId],
      );
      if (!settings.studentsSeeReports) {
        submissions = submissions.map((s: any) => ({ ...s, score_pct: null, report_id: null, report_revision: null, ai_band: null, ai_pct: null, ai_abstained: null }));
      }
    }
    const roster = isStaff
      ? await db.query(
          `select u.id, u.display_name, u.email from enrollments e join users u on u.id = e.user_id
            where e.course_id = $1 and e.role = 'student' order by u.display_name`,
          [assignment.course_id],
        )
      : [];
    return {
      assignment: { ...assignment, settings },
      course: { id: course.id, name: course.name, code: course.code, term: course.term },
      myRole: access.role,
      submissions,
      roster,
    };
  });

  app.patch("/assignments/:id", async (req, reply) => {
    const user = requireAuth(req, reply, ["admin", "instructor"]);
    if (!user) return;
    const { id } = req.params as { id: string };
    const assignment = await db.one<any>("select * from assignments where id = $1", [id]);
    if (!assignment) return reply.code(404).send({ error: "not_found", message: "Assignment not found." });
    const access = await courseRole(db, assignment.course_id, user);
    if (!access || access.role === "student") return reply.code(404).send({ error: "not_found", message: "Assignment not found." });
    const body = assignmentSchema.partial().parse(req.body);
    const settings = body.settings ? normalizeAssignmentSettings({ ...assignment.settings, ...body.settings }) : normalizeAssignmentSettings(assignment.settings);
    await db.query(
      "update assignments set title = $2, instructions = $3, due_at = $4, settings = $5::jsonb where id = $1",
      [id, body.title?.trim() ?? assignment.title, body.instructions ?? assignment.instructions, body.dueAt === undefined ? assignment.due_at : body.dueAt, JSON.stringify(settings)],
    );
    await audit(db, { institutionId: user.institutionId, actorId: user.userId, action: "assignment.updated", entity: "assignment", entityId: id, detail: { settings }, ip: req.ip });
    return { assignment: { ...assignment, title: body.title?.trim() ?? assignment.title, instructions: body.instructions ?? assignment.instructions, settings } };
  });

  app.get("/users", async (req, reply) => {
    const user = requireAuth(req, reply);
    if (!user) return;
    const { search } = req.query as { search?: string };
    const params: unknown[] = [user.institutionId];
    let where = "institution_id = $1";
    if (search) {
      params.push(`%${search}%`);
      where += ` and (display_name ilike $2 or email ilike $2)`;
    }
    const rows = await db.query(
      `select id, email, display_name, role, status, created_at from users where ${where} order by display_name limit 200`,
      params,
    );
    return { users: rows };
  });

  // Silence unused imports kept for future admin flows.
  void getAiReport;
  void latestReportId;
}
