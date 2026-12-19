import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, NavLink, Outlet, useNavigate } from "react-router-dom";
import { api, formatDate, REPO_LABELS } from "../api.ts";
import { useAuth } from "../auth.tsx";
import { EmptyState, ErrorNote, Field, Modal, Spinner, Wordmark } from "../ui.tsx";

export function AppShell() {
  const { user, loading, logout } = useAuth();
  const navigate = useNavigate();

  if (loading) {
    return (
      <div className="page-center">
        <Spinner label="Loading your workspace" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;

  const roleLabel = user.role === "admin" ? "Administrator" : user.role === "instructor" ? "Instructor" : "Student";

  return (
    <div className="shell">
      <header className="topbar">
        <Link to="/app" className="topbar-brand" aria-label="Lantern dashboard">
          <Wordmark />
        </Link>
        <nav className="topbar-nav" aria-label="Main">
          <NavLink to="/app" end>Dashboard</NavLink>
          <NavLink to="/app/corpus">Corpus</NavLink>
          {user.role === "admin" ? <NavLink to="/app/settings">Settings</NavLink> : null}
        </nav>
        <div className="topbar-user">
          <span className="user-chip" title={`${user.email} · ${user.institutionName ?? ""}`}>
            <span className="user-avatar" aria-hidden="true">{user.displayName.slice(0, 1).toUpperCase()}</span>
            <span className="user-meta">
              <strong>{user.displayName}</strong>
              <span>{roleLabel}{user.institutionName ? ` · ${user.institutionName}` : ""}</span>
            </span>
          </span>
          <button
            className="btn btn-quiet btn-small"
            onClick={async () => {
              await logout();
              navigate("/");
            }}
          >
            Sign out
          </button>
        </div>
      </header>
      <main className="shell-main">
        <Outlet />
      </main>
    </div>
  );
}

interface CourseRow {
  id: string;
  name: string;
  code: string;
  term: string;
  created_at: string;
  my_role?: string;
  assignment_count: number;
  student_count: number;
}

export function DashboardPage() {
  const { user } = useAuth();
  const [courses, setCourses] = useState<CourseRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [form, setForm] = useState({ name: "", code: "", term: "" });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api<{ courses: CourseRow[] }>("/courses");
      setCourses(res.courses);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const canCreate = user?.role === "admin" || user?.role === "instructor";

  const createCourse = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/courses", { method: "POST", json: form });
      setShowNew(false);
      setForm({ name: "", code: "", term: "" });
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="page-eyebrow">{user?.role === "student" ? "Your courses" : "Workspace"}</p>
          <h1 className="page-title">{user?.role === "student" ? "Your courses" : "Courses"}</h1>
          <p className="page-sub">
            {user?.role === "student"
              ? "Open a course to see its assignments and submit your work."
              : "Open a course to manage assignments, submissions and reports."}
          </p>
        </div>
        {canCreate ? (
          <button className="btn btn-primary" onClick={() => setShowNew(true)}>
            New course
          </button>
        ) : null}
      </header>

      {error ? <ErrorNote>{error}</ErrorNote> : null}

      {!courses ? (
        <Spinner label="Loading courses" />
      ) : courses.length === 0 ? (
        <EmptyState title={canCreate ? "No courses yet" : "You are not enrolled in a course yet"}>
          {canCreate
            ? "Create your first course, then add an assignment and enroll students by email."
            : "Ask your instructor for the course link, or check that you joined the right institution."}
        </EmptyState>
      ) : (
        <div className="course-grid">
          {courses.map((c) => (
            <Link to={`/app/courses/${c.id}`} className="course-card" key={c.id}>
              <div className="course-card-top">
                <span className="course-code">{c.code || "Course"}</span>
                {c.my_role ? <span className="pill">{c.my_role}</span> : null}
              </div>
              <h2>{c.name}</h2>
              <p className="course-term">{c.term || "No term set"}</p>
              <div className="course-stats">
                <span><strong>{c.assignment_count}</strong> assignments</span>
                <span><strong>{c.student_count}</strong> students</span>
              </div>
              <span className="course-open">Open course</span>
            </Link>
          ))}
        </div>
      )}

      {showNew ? (
        <Modal title="New course" onClose={() => setShowNew(false)}>
          <form className="form-stack" onSubmit={createCourse}>
            <Field label="Course name">
              <input required minLength={2} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Academic Writing 101" />
            </Field>
            <div className="field-row">
              <Field label="Code">
                <input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="AW101" />
              </Field>
              <Field label="Term">
                <input value={form.term} onChange={(e) => setForm({ ...form, term: e.target.value })} placeholder="Autumn 2026" />
              </Field>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-quiet" onClick={() => setShowNew(false)}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Creating…" : "Create course"}</button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}

export function repoLabel(repo: string): string {
  return REPO_LABELS[repo] ?? repo;
}

export { formatDate };
