import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, formatDate, formatRelative } from "../api.ts";
import { ErrorNote, Field, Modal, Spinner } from "../ui.tsx";

interface Settings {
  repositories: string[];
  excludeQuotes: boolean;
  excludeBibliography: boolean;
  smallMatchWords: number;
  excludedSourceIds: string[];
  storeInRepository: boolean;
  studentsSeeReports: boolean;
  aiAnalysis: boolean;
}

const DEFAULT_SETTINGS: Settings = {
  repositories: ["INSTITUTION", "PUBLICATION", "SUBMITTED_WORK", "INTERNET", "CROSSREF"],
  excludeQuotes: false,
  excludeBibliography: false,
  smallMatchWords: 8,
  excludedSourceIds: [],
  storeInRepository: true,
  studentsSeeReports: true,
  aiAnalysis: true,
};

export default function CoursePage() {
  const { id } = useParams();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ title: "", instructions: "", dueAt: "", settings: DEFAULT_SETTINGS });
  const [enrollEmail, setEnrollEmail] = useState("");
  const [enrollRole, setEnrollRole] = useState<"student" | "instructor">("student");
  const [enrollNote, setEnrollNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api(`/courses/${id}`));
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error && !data) return <div className="page"><ErrorNote>{error}</ErrorNote></div>;
  if (!data) return <div className="page"><Spinner label="Loading course" /></div>;

  const isStaff = data.myRole !== "student";
  const course = data.course;

  const createAssignment = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/courses/${id}/assignments`, {
        method: "POST",
        json: {
          title: form.title,
          instructions: form.instructions,
          dueAt: form.dueAt ? new Date(form.dueAt).toISOString() : null,
          settings: form.settings,
        },
      });
      setShowNew(false);
      setForm({ title: "", instructions: "", dueAt: "", settings: DEFAULT_SETTINGS });
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const enroll = async (e: FormEvent) => {
    e.preventDefault();
    setEnrollNote(null);
    try {
      await api(`/courses/${id}/enroll`, { method: "POST", json: { email: enrollEmail, role: enrollRole } });
      setEnrollEmail("");
      setEnrollNote("Added to the course.");
      await load();
    } catch (err) {
      setEnrollNote((err as Error).message);
    }
  };

  const removeMember = async (userId: string) => {
    try {
      await api(`/courses/${id}/enrollments/${userId}`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="page">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link to="/app">Dashboard</Link>
        <span aria-hidden="true">/</span>
        <span>{course.name}</span>
      </nav>

      <header className="page-head">
        <div>
          <p className="page-eyebrow">{course.code || "Course"} · {course.term || "No term"}</p>
          <h1 className="page-title">{course.name}</h1>
          <p className="page-sub">Your role in this course: <strong>{data.myRole}</strong></p>
        </div>
        {isStaff ? (
          <button className="btn btn-primary" onClick={() => setShowNew(true)}>
            New assignment
          </button>
        ) : null}
      </header>

      {error ? <ErrorNote>{error}</ErrorNote> : null}

      <section className="section-block">
        <h2 className="block-title">Assignments</h2>
        {data.assignments.length === 0 ? (
          <p className="muted">No assignments yet.{isStaff ? " Create one so students can submit work." : ""}</p>
        ) : (
          <div className="assignment-list">
            {data.assignments.map((a: any) => (
              <Link key={a.id} to={`/app/assignments/${a.id}`} className="assignment-row">
                <div>
                  <h3>{a.title}</h3>
                  <p className="muted">
                    Due {formatDate(a.due_at)} · created {formatRelative(a.created_at)}
                  </p>
                </div>
                <div className="assignment-row-meta">
                  {isStaff ? <span><strong>{a.complete_count}</strong>/{a.submission_count} processed</span> : null}
                  <span className="pill">{a.settings.aiAnalysis ? "AI signal on" : "AI signal off"}</span>
                  <span className="pill">{a.settings.studentsSeeReports ? "Students see reports" : "Reports hidden from students"}</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section className="section-block">
        <h2 className="block-title">People</h2>
        <div className="two-col">
          <ul className="member-list">
            {data.members.map((m: any) => (
              <li key={m.id}>
                <span className="user-avatar small" aria-hidden="true">{m.display_name.slice(0, 1).toUpperCase()}</span>
                <div>
                  <strong>{m.display_name}</strong>
                  <span className="muted">{m.email}</span>
                </div>
                <span className="pill">{m.role}</span>
                {isStaff && m.id !== data.members.find((x: any) => x.role === "instructor")?.id ? (
                  <button className="btn btn-ghost btn-small" onClick={() => removeMember(m.id)}>Remove</button>
                ) : null}
              </li>
            ))}
          </ul>
          {isStaff ? (
            <form className="panel form-stack" onSubmit={enroll}>
              <h3 className="panel-title">Add a person</h3>
              <Field label="Email" hint="The person needs a Lantern account in your institution.">
                <input type="email" required value={enrollEmail} onChange={(e) => setEnrollEmail(e.target.value)} placeholder="student@university.edu" />
              </Field>
              <Field label="Role">
                <select value={enrollRole} onChange={(e) => setEnrollRole(e.target.value as "student" | "instructor")}>
                  <option value="student">Student</option>
                  <option value="instructor">Instructor</option>
                </select>
              </Field>
              {enrollNote ? <p className="muted">{enrollNote}</p> : null}
              <button type="submit" className="btn btn-primary">Add to course</button>
            </form>
          ) : null}
        </div>
      </section>

      {showNew ? (
        <Modal title="New assignment" onClose={() => setShowNew(false)} wide>
          <form className="form-stack" onSubmit={createAssignment}>
            <Field label="Title">
              <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Essay 1: Learning Online" />
            </Field>
            <Field label="Instructions">
              <textarea rows={3} value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} placeholder="What should students write or submit?" />
            </Field>
            <Field label="Due date (optional)">
              <input type="datetime-local" value={form.dueAt} onChange={(e) => setForm({ ...form, dueAt: e.target.value })} />
            </Field>
            <fieldset className="fieldset">
              <legend>Report settings</legend>
              <label className="check-row">
                <input type="checkbox" checked={form.settings.storeInRepository} onChange={(e) => setForm({ ...form, settings: { ...form.settings, storeInRepository: e.target.checked } })} />
                <span>Add submissions to the institution's submitted-work repository after the report is built</span>
              </label>
              <label className="check-row">
                <input type="checkbox" checked={form.settings.studentsSeeReports} onChange={(e) => setForm({ ...form, settings: { ...form.settings, studentsSeeReports: e.target.checked } })} />
                <span>Students can open their own reports</span>
              </label>
              <label className="check-row">
                <input type="checkbox" checked={form.settings.aiAnalysis} onChange={(e) => setForm({ ...form, settings: { ...form.settings, aiAnalysis: e.target.checked } })} />
                <span>Run the AI-likeness signal (300–30,000 words, experimental)</span>
              </label>
              <label className="check-row">
                <input type="checkbox" checked={form.settings.excludeQuotes} onChange={(e) => setForm({ ...form, settings: { ...form.settings, excludeQuotes: e.target.checked } })} />
                <span>Start with quoted passages excluded</span>
              </label>
              <label className="check-row">
                <input type="checkbox" checked={form.settings.excludeBibliography} onChange={(e) => setForm({ ...form, settings: { ...form.settings, excludeBibliography: e.target.checked } })} />
                <span>Start with the reference list excluded</span>
              </label>
            </fieldset>
            <div className="modal-actions">
              <button type="button" className="btn btn-quiet" onClick={() => setShowNew(false)}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Creating…" : "Create assignment"}</button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
