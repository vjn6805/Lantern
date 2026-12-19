import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../auth.tsx";
import { ErrorNote, Field, Wordmark } from "../ui.tsx";

function AuthFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-page">
      <div className="auth-panel">
        <Link to="/" className="auth-brand" aria-label="Lantern home">
          <Wordmark />
        </Link>
        {children}
      </div>
      <aside className="auth-aside">
        <p className="auth-quote">“A report that shows where words match also shows where a student has learned to synthesise material.”</p>
        <p className="auth-attrib">From the Lantern demo corpus</p>
      </aside>
    </div>
  );
}

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/app" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(email, password);
      navigate("/app");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const fillDemo = (who: "instructor" | "student" | "admin") => {
    setEmail(`${who}@lantern.demo`);
    setPassword("lantern-demo-123");
    setError(null);
  };

  return (
    <AuthFrame>
      <h1 className="auth-title">Welcome back</h1>
      <p className="auth-sub">Sign in to review submissions, run a check or manage your institution.</p>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <form onSubmit={submit} className="form-stack">
        <Field label="Email">
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@university.edu" />
        </Field>
        <Field label="Password">
          <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" />
        </Field>
        <button className="btn btn-primary btn-full" disabled={busy} type="submit">
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <div className="demo-box">
        <p className="demo-title">Seeded demo accounts</p>
        <p className="demo-sub">Password for all: <code>lantern-demo-123</code></p>
        <div className="demo-buttons">
          <button type="button" className="btn btn-quiet btn-small" onClick={() => fillDemo("instructor")}>Instructor</button>
          <button type="button" className="btn btn-quiet btn-small" onClick={() => fillDemo("student")}>Student</button>
          <button type="button" className="btn btn-quiet btn-small" onClick={() => fillDemo("admin")}>Admin</button>
        </div>
      </div>
      <p className="auth-switch">
        New to Lantern? <Link to="/register">Create an account</Link>
      </p>
    </AuthFrame>
  );
}

export function RegisterPage() {
  const { user, register } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"create" | "join">("create");
  const [form, setForm] = useState({
    displayName: "",
    email: "",
    password: "",
    institutionName: "",
    institutionSlug: "",
    joinRole: "student" as "student" | "instructor",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/app" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await register({
        email: form.email,
        password: form.password,
        displayName: form.displayName,
        ...(mode === "create"
          ? { institutionName: form.institutionName }
          : { institutionSlug: form.institutionSlug, joinRole: form.joinRole }),
      });
      navigate("/app");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthFrame>
      <h1 className="auth-title">Create your account</h1>
      <p className="auth-sub">Start a new institution as its administrator, or join one with its code.</p>
      <div className="segmented" role="tablist" aria-label="Account type">
        <button type="button" role="tab" aria-selected={mode === "create"} className={mode === "create" ? "active" : ""} onClick={() => setMode("create")}>
          New institution
        </button>
        <button type="button" role="tab" aria-selected={mode === "join"} className={mode === "join" ? "active" : ""} onClick={() => setMode("join")}>
          Join an institution
        </button>
      </div>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <form onSubmit={submit} className="form-stack">
        <Field label="Full name">
          <input required value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} placeholder="Jordan Lee" />
        </Field>
        <Field label="Email">
          <input type="email" required autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@university.edu" />
        </Field>
        <Field label="Password" hint="At least 8 characters.">
          <input type="password" required minLength={8} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </Field>
        {mode === "create" ? (
          <Field label="Institution name" hint="You become the administrator. A short join code is generated from the name.">
            <input required minLength={2} value={form.institutionName} onChange={(e) => setForm({ ...form, institutionName: e.target.value })} placeholder="Northfield College" />
          </Field>
        ) : (
          <>
            <Field label="Institution join code" hint="For example: demo">
              <input required value={form.institutionSlug} onChange={(e) => setForm({ ...form, institutionSlug: e.target.value })} placeholder="demo" />
            </Field>
            <Field label="I am joining as">
              <select value={form.joinRole} onChange={(e) => setForm({ ...form, joinRole: e.target.value as "student" | "instructor" })}>
                <option value="student">Student</option>
                <option value="instructor">Instructor</option>
              </select>
            </Field>
          </>
        )}
        <button className="btn btn-primary btn-full" disabled={busy} type="submit">
          {busy ? "Creating account…" : "Create account"}
        </button>
      </form>
      <p className="auth-switch">
        Already have an account? <Link to="/login">Sign in</Link>
      </p>
    </AuthFrame>
  );
}
