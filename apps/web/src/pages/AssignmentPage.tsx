import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, formatDate, formatRelative } from "../api.ts";
import { useAuth } from "../auth.tsx";
import { AiBadge, EmptyState, ErrorNote, Field, ScoreBadge, Spinner } from "../ui.tsx";

export default function AssignmentPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<"file" | "text">("file");
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async (quiet = false) => {
    try {
      const res = await api(`/assignments/${id}`);
      setData(res);
      if (!quiet) setError(null);
    } catch (err) {
      if (!quiet) setError((err as Error).message);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  // Poll while any submission is still processing.
  useEffect(() => {
    if (!data) return;
    const pending = data.submissions.some((s: any) => s.status === "pending" || s.status === "processing");
    if (!pending) return;
    const t = setInterval(() => void load(true), 2500);
    return () => clearInterval(t);
  }, [data, load]);

  if (error && !data) return <div className="page"><ErrorNote>{error}</ErrorNote></div>;
  if (!data) return <div className="page"><Spinner label="Loading assignment" /></div>;

  const isStaff = data.myRole !== "student";
  const a = data.assignment;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      if (mode === "file") {
        if (!file) throw new Error("Choose a file first.");
        const fd = new FormData();
        fd.append("title", title || file.name.replace(/\.[^.]+$/, ""));
        fd.append("file", file);
        await api(`/assignments/${id}/submissions`, { method: "POST", body: fd });
      } else {
        await api(`/assignments/${id}/submissions`, { method: "POST", json: { title: title || "Pasted submission", text } });
      }
      setNotice("Submitted. Processing usually takes a few seconds.");
      setTitle("");
      setText("");
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const regenerate = async (submissionId: string) => {
    try {
      await api(`/submissions/${submissionId}/report/regenerate`, { method: "POST" });
      setNotice("Report regeneration queued.");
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
        <Link to={`/app/courses/${data.course.id}`}>{data.course.name}</Link>
        <span aria-hidden="true">/</span>
        <span>{a.title}</span>
      </nav>

      <header className="page-head">
        <div>
          <p className="page-eyebrow">Assignment · due {formatDate(a.due_at)}</p>
          <h1 className="page-title">{a.title}</h1>
          {a.instructions ? <p className="page-sub">{a.instructions}</p> : null}
        </div>
        {isStaff ? (
          <div className="head-meta">
            <span className="pill">{a.settings.repositories.length} repositories</span>
            <span className="pill">{a.settings.storeInRepository ? "Adds to repository" : "Not stored"}</span>
            <span className="pill">{a.settings.aiAnalysis ? "AI signal on" : "AI signal off"}</span>
          </div>
        ) : null}
      </header>

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {notice ? <div className="note note-ok">{notice}</div> : null}

      {!isStaff ? (
        <section className="panel submit-panel">
          <h2 className="block-title">Submit your work</h2>
          <div className="segmented" role="tablist" aria-label="Submission type">
            <button type="button" role="tab" aria-selected={mode === "file"} className={mode === "file" ? "active" : ""} onClick={() => setMode("file")}>Upload a file</button>
            <button type="button" role="tab" aria-selected={mode === "text"} className={mode === "text" ? "active" : ""} onClick={() => setMode("text")}>Paste text</button>
          </div>
          <form className="form-stack" onSubmit={submit}>
            <Field label="Title">
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Essay 1: Learning Online" />
            </Field>
            {mode === "file" ? (
              <Field label="Document" hint="DOCX, PDF, TXT, RTF, HTML, ODT or PPTX. Up to 100 MB. At least 20 words.">
                <input ref={fileRef} type="file" accept=".docx,.pdf,.txt,.rtf,.html,.htm,.md,.pptx,.odt" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </Field>
            ) : (
              <Field label="Your text" hint="Paste at least 20 words.">
                <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste your essay here…" />
              </Field>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Uploading…" : "Submit for checking"}</button>
          </form>
        </section>
      ) : null}

      <section className="section-block">
        <h2 className="block-title">{isStaff ? "Submissions" : "Your submissions"}</h2>
        {data.submissions.length === 0 ? (
          <EmptyState title={isStaff ? "No submissions yet" : "You have not submitted anything yet"}>
            {isStaff ? "Share the course with your students. They can submit files or paste text." : "Use the form above to submit your first draft."}
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  {isStaff ? <th>Student</th> : null}
                  <th>Submission</th>
                  <th>Status</th>
                  <th>Similarity</th>
                  <th>AI signal</th>
                  <th>Submitted</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {data.submissions.map((s: any) => {
                  const status = s.status;
                  const canOpen = status === "complete" && s.report_id && (isStaff || a.settings.studentsSeeReports);
                  return (
                    <tr key={s.id}>
                      {isStaff ? (
                        <td>
                          <strong>{s.student_name}</strong>
                          <span className="muted block">{s.student_email}</span>
                        </td>
                      ) : null}
                      <td>
                        <strong>{s.title}</strong>
                        <span className="muted block">{s.words_total ? `${s.words_total} words` : s.original_filename}</span>
                      </td>
                      <td>
                        {status === "complete" ? (
                          <span className="status status-ok">Ready</span>
                        ) : status === "failed" ? (
                          <span className="status status-bad" title={s.failure_reason ?? ""}>Not processed</span>
                        ) : (
                          <span className="status status-wait">Processing…</span>
                        )}
                      </td>
                      <td>{status === "complete" ? <ScoreBadge pct={s.score_pct} /> : <span className="muted">—</span>}</td>
                      <td>
                        <AiBadge band={s.ai_band} pct={s.ai_pct} abstained={s.ai_abstained} />
                      </td>
                      <td className="muted">{formatRelative(s.created_at)}</td>
                      <td className="table-actions">
                        {canOpen ? (
                          <Link className="btn btn-primary btn-small" to={`/app/submissions/${s.id}`}>
                            Open report
                          </Link>
                        ) : status === "failed" ? (
                          <span className="muted small" title={s.failure_reason ?? ""}>{s.failure_reason?.includes("too_few_words") ? "Under 20 words" : s.failure_reason?.split(":")[0]}</span>
                        ) : null}
                        {isStaff && status === "complete" ? (
                          <button className="btn btn-ghost btn-small" onClick={() => regenerate(s.id)}>Refresh</button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {user?.role === "student" && a.settings.studentsSeeReports ? (
        <p className="muted small">Reports show the words that match indexed sources. A match is not a finding of plagiarism.</p>
      ) : null}
    </div>
  );
}
