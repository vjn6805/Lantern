import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { api, formatRelative } from "../api.ts";
import { useAuth } from "../auth.tsx";
import { ErrorNote, Field, Spinner } from "../ui.tsx";

export default function SettingsPage() {
  const { user } = useAuth();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [instName, setInstName] = useState("");
  const [keyName, setKeyName] = useState("");
  const [newKey, setNewKey] = useState<string | null>(null);
  const [hookUrl, setHookUrl] = useState("");
  const [newSecret, setNewSecret] = useState<string | null>(null);
  const [newUser, setNewUser] = useState({ displayName: "", email: "", password: "", role: "student" });
  const [tab, setTab] = useState<"team" | "api" | "webhooks" | "audit">("team");
  const [status, setStatus] = useState<any>(null);

  const load = useCallback(async () => {
    try {
      const [inst, keys, hooks, audit, users, sys] = await Promise.all([
        api("/institution"),
        api("/api-keys"),
        api("/webhooks"),
        api("/audit?limit=80"),
        api("/users"),
        api("/system/status"),
      ]);
      setData({ inst, keys, hooks, audit, users });
      setStatus(sys);
      setInstName((prev) => prev || inst.institution.name);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    if (user?.role === "admin") void load();
  }, [load, user?.role]);

  if (user && user.role !== "admin") return <Navigate to="/app" replace />;
  if (error && !data) return <div className="page"><ErrorNote>{error}</ErrorNote></div>;
  if (!data) return <div className="page"><Spinner label="Loading settings" /></div>;

  const saveInstitution = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/institution", { method: "PATCH", json: { name: instName } });
      setNotice("Institution updated.");
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const createKey = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api("/api-keys", { method: "POST", json: { name: keyName, scopes: ["read", "write"] } });
      setNewKey(res.key);
      setKeyName("");
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const revokeKey = async (id: string) => {
    await api(`/api-keys/${id}`, { method: "DELETE" }).then(load).catch((err) => setError((err as Error).message));
  };

  const createHook = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api("/webhooks", {
        method: "POST",
        json: { url: hookUrl, eventTypes: ["submission.complete", "similarity.complete", "similarity.updated", "ai.complete"] },
      });
      setNewSecret(res.secret);
      setHookUrl("");
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggleHook = async (id: string, active: boolean) => {
    await api(`/webhooks/${id}`, { method: "PATCH", json: { active } }).then(load).catch((err) => setError((err as Error).message));
  };

  const deleteHook = async (id: string) => {
    await api(`/webhooks/${id}`, { method: "DELETE" }).then(load).catch((err) => setError((err as Error).message));
  };

  const createUser = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/users", { method: "POST", json: newUser });
      setNewUser({ displayName: "", email: "", password: "", role: "student" });
      setNotice("User created. Share the password securely.");
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const changeRole = async (id: string, role: string) => {
    await api(`/users/${id}`, { method: "PATCH", json: { role } }).then(load).catch((err) => setError((err as Error).message));
  };

  const inst = data.inst.institution;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="page-eyebrow">Settings</p>
          <h1 className="page-title">Institution administration</h1>
          <p className="page-sub">Join code: <code>{inst.slug}</code> · {data.inst.counts.users} users · {data.inst.counts.courses} courses · {data.inst.counts.submissions} submissions</p>
        </div>
      </header>

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {notice ? <div className="note note-ok">{notice}</div> : null}

      <div className="segmented" role="tablist" aria-label="Settings sections">
        {([["team", "Team"], ["api", "API keys"], ["webhooks", "Webhooks"], ["audit", "Audit log"]] as Array<[typeof tab, string]>).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "team" ? (
        <div className="two-col">
          <section className="section-block">
            <h2 className="block-title">People</h2>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>Name</th><th>Email</th><th>Role</th><th>Joined</th></tr>
                </thead>
                <tbody>
                  {data.users.users.map((u: any) => (
                    <tr key={u.id}>
                      <td><strong>{u.display_name}</strong></td>
                      <td className="small">{u.email}</td>
                      <td>
                        <select value={u.role} onChange={(e) => void changeRole(u.id, e.target.value)} disabled={u.id === user?.id} aria-label={`Role for ${u.display_name}`}>
                          <option value="student">Student</option>
                          <option value="instructor">Instructor</option>
                          <option value="admin">Administrator</option>
                        </select>
                      </td>
                      <td className="muted small">{formatRelative(u.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <form className="panel form-stack" onSubmit={saveInstitution}>
              <h3 className="panel-title">Institution name</h3>
              <div className="field-row">
                <Field label="Name">
                  <input required minLength={2} value={instName} onChange={(e) => setInstName(e.target.value)} />
                </Field>
              </div>
              <button type="submit" className="btn btn-primary" disabled={busy}>Save name</button>
            </form>
          </section>
          <form className="panel form-stack" onSubmit={createUser}>
            <h3 className="panel-title">Create an account</h3>
            <Field label="Full name"><input required value={newUser.displayName} onChange={(e) => setNewUser({ ...newUser, displayName: e.target.value })} /></Field>
            <Field label="Email"><input type="email" required value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} /></Field>
            <Field label="Temporary password" hint="At least 8 characters. Share it through a secure channel."><input type="password" required minLength={8} value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} /></Field>
            <Field label="Role">
              <select value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}>
                <option value="student">Student</option>
                <option value="instructor">Instructor</option>
                <option value="admin">Administrator</option>
              </select>
            </Field>
            <button type="submit" className="btn btn-primary" disabled={busy}>Create account</button>
          </form>
        </div>
      ) : null}

      {tab === "api" ? (
        <div className="two-col">
          <section className="section-block">
            <h2 className="block-title">API keys</h2>
            <p className="muted small">Use a key with the header <code>X-API-Key</code>. Keys act as an institution administrator. The full key is shown only once.</p>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Name</th><th>Prefix</th><th>Scopes</th><th>Last used</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {data.keys.apiKeys.length === 0 ? <tr><td colSpan={6} className="muted">No API keys yet.</td></tr> : null}
                  {data.keys.apiKeys.map((k: any) => (
                    <tr key={k.id}>
                      <td><strong>{k.name}</strong></td>
                      <td><code>{k.key_prefix}…</code></td>
                      <td className="small">{(k.scopes ?? []).join(", ")}</td>
                      <td className="muted small">{k.last_used_at ? formatRelative(k.last_used_at) : "never"}</td>
                      <td>{k.revoked_at ? <span className="status status-bad">Revoked</span> : <span className="status status-ok">Active</span>}</td>
                      <td>{!k.revoked_at ? <button className="btn btn-ghost btn-small" onClick={() => void revokeKey(k.id)}>Revoke</button> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <form className="panel form-stack" onSubmit={createKey}>
              <h3 className="panel-title">New API key</h3>
              <Field label="Name"><input required value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder="LMS integration" /></Field>
              <button type="submit" className="btn btn-primary" disabled={busy}>Create key</button>
              {newKey ? (
                <div className="note note-warn">
                  <strong>Copy this key now.</strong> It will not be shown again.
                  <br />
                  <code className="reveal-key">{newKey}</code>
                </div>
              ) : null}
            </form>
          </section>
          <section className="panel">
            <h3 className="panel-title">Integration flow</h3>
            <ol className="flow-list">
              <li><code>GET /api/v1/features</code> — limits, repositories, events.</li>
              <li><code>POST /api/v1/submissions</code> — multipart: assignmentId, studentId, title, file.</li>
              <li><code>GET /api/v1/submissions/&#123;id&#125;</code> — poll until status is complete.</li>
              <li><code>GET /api/v1/submissions/&#123;id&#125;/similarity</code> — report view as JSON.</li>
              <li><code>GET /api/v1/submissions/&#123;id&#125;/export?format=pdf</code> — PDF, CSV or JSON.</li>
              <li>Webhooks: <code>submission.complete</code>, <code>similarity.complete</code>, <code>similarity.updated</code>, <code>ai.complete</code>.</li>
            </ol>
            <p className="muted small">The full OpenAPI document is at <code>/api/v1/openapi.json</code>.</p>
            {status ? (
              <dl className="kv">
                <div><dt>Jobs queued</dt><dd>{status.jobs.queued}</dd></div>
                <div><dt>Jobs failed</dt><dd>{status.jobs.failed}</dd></div>
                <div><dt>Engine</dt><dd>{status.engine.engineVersion}</dd></div>
                <div><dt>AI baseline</dt><dd>{status.aiModel}</dd></div>
              </dl>
            ) : null}
          </section>
        </div>
      ) : null}

      {tab === "webhooks" ? (
        <div className="two-col">
          <section className="section-block">
            <h2 className="block-title">Webhooks</h2>
            <p className="muted small">Requests are signed with the header <code>X-Lantern-Signature: t=&lt;unix&gt;,v1=&lt;hmac-sha256(secret, "t.body")&gt;</code> and retried with backoff.</p>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Endpoint</th><th>Events</th><th>Deliveries</th><th>Active</th><th /></tr></thead>
                <tbody>
                  {data.hooks.webhooks.length === 0 ? <tr><td colSpan={5} className="muted">No webhooks yet.</td></tr> : null}
                  {data.hooks.webhooks.map((w: any) => (
                    <tr key={w.id}>
                      <td><code className="break">{w.url}</code></td>
                      <td className="small">{(w.event_types ?? []).join(", ")}</td>
                      <td className="small">{w.deliveries} sent{w.failed ? ` · ${w.failed} failed` : ""}</td>
                      <td>
                        <button className="btn btn-ghost btn-small" onClick={() => void toggleHook(w.id, !w.active)}>{w.active ? "Disable" : "Enable"}</button>
                      </td>
                      <td><button className="btn btn-ghost btn-small" onClick={() => void deleteHook(w.id)}>Delete</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <form className="panel form-stack" onSubmit={createHook}>
            <h3 className="panel-title">Register a webhook</h3>
            <Field label="Endpoint URL" hint="Must use https. http is accepted only for localhost during development.">
              <input type="url" required value={hookUrl} onChange={(e) => setHookUrl(e.target.value)} placeholder="https://your-app.example/hooks/lantern" />
            </Field>
            <button type="submit" className="btn btn-primary" disabled={busy}>Register webhook</button>
            {newSecret ? (
              <div className="note note-warn">
                <strong>Signing secret (shown once):</strong>
                <br />
                <code className="reveal-key">{newSecret}</code>
              </div>
            ) : null}
          </form>
        </div>
      ) : null}

      {tab === "audit" ? (
        <section className="section-block">
          <h2 className="block-title">Audit log</h2>
          <p className="muted small">Who did what, in order. Views, exports, filter changes and administrative actions are recorded.</p>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Entity</th><th>Detail</th></tr></thead>
              <tbody>
                {data.audit.entries.map((e: any) => (
                  <tr key={e.id}>
                    <td className="muted small nowrap">{formatRelative(e.created_at)}</td>
                    <td className="small">{e.actor_name ?? "system"}</td>
                    <td><code>{e.action}</code></td>
                    <td className="small muted">{e.entity ?? "—"}</td>
                    <td className="small muted break">{Object.keys(e.detail ?? {}).length ? JSON.stringify(e.detail).slice(0, 120) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
