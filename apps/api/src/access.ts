import type { Db } from "./db.ts";

export interface AuthContext {
  userId: string | null;
  institutionId: string;
  email: string;
  displayName: string;
  role: "admin" | "instructor" | "student";
  isApiKey: boolean;
}

export interface CourseRow {
  id: string;
  institution_id: string;
  name: string;
  code: string;
  term: string;
  created_by: string | null;
  created_at: string;
}

export type CourseRole = "admin" | "instructor" | "student";

export async function courseRole(
  db: Db,
  courseId: string,
  user: AuthContext,
): Promise<{ course: CourseRow; role: CourseRole } | null> {
  const course = await db.one<CourseRow>("select * from courses where id = $1", [courseId]);
  if (!course || course.institution_id !== user.institutionId) return null;
  if (user.role === "admin") return { course, role: "admin" };
  if (!user.userId) return null;
  const enr = await db.one<{ role: CourseRole }>(
    "select role from enrollments where course_id = $1 and user_id = $2",
    [courseId, user.userId],
  );
  if (enr) return { course, role: enr.role };
  if (user.role === "instructor" && course.created_by === user.userId) return { course, role: "instructor" };
  return null;
}

export interface SubmissionAccess {
  submission: {
    id: string;
    assignment_id: string;
    student_id: string;
    course_id: string;
    institution_id: string;
    title: string;
    status: string;
    settings: Record<string, unknown>;
    deleted_at: string | null;
  };
  role: CourseRole;
  isOwner: boolean;
  canManage: boolean;
  canViewReports: boolean;
}

export async function submissionAccess(db: Db, submissionId: string, user: AuthContext): Promise<SubmissionAccess | null> {
  const row = await db.one<{
    id: string;
    assignment_id: string;
    student_id: string;
    course_id: string;
    institution_id: string;
    title: string;
    status: string;
    settings: Record<string, unknown>;
    deleted_at: string | null;
  }>(
    `select s.id, s.assignment_id, s.student_id, a.course_id, c.institution_id, s.title, s.status, a.settings, s.deleted_at
       from submissions s
       join assignments a on a.id = s.assignment_id
       join courses c on c.id = a.course_id
      where s.id = $1`,
    [submissionId],
  );
  if (!row || row.institution_id !== user.institutionId) return null;
  if (row.deleted_at && user.role === "student") return null;
  const access = await courseRole(db, row.course_id, user);
  if (!access) return null;
  const isOwner = Boolean(user.userId && row.student_id === user.userId);
  const canManage = access.role === "admin" || access.role === "instructor";
  if (!canManage && !isOwner) return null;
  const studentsSeeReports = (row.settings as { studentsSeeReports?: boolean }).studentsSeeReports ?? true;
  const canViewReports = canManage || (isOwner && studentsSeeReports);
  return {
    submission: {
      id: row.id,
      assignment_id: row.assignment_id,
      student_id: row.student_id,
      course_id: row.course_id,
      institution_id: row.institution_id,
      title: row.title,
      status: row.status,
      settings: row.settings,
      deleted_at: row.deleted_at,
    },
    role: access.role,
    isOwner,
    canManage,
    canViewReports,
  };
}

export function canViewFullSource(role: CourseRole): boolean {
  return role === "admin" || role === "instructor";
}
