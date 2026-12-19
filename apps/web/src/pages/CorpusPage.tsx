import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, formatRelative } from "../api.ts";
import { useAuth } from "../auth.tsx";
import { EmptyState, ErrorNote, Field, Spinner } from "../ui.tsx";

const REPO_LABELS: Record<string, string> = {
  PUBLICATION: "Publications",
  INSTITUTION: "Institutional repository",
  SUBMITTED_WORK: "Submitted work",
  INTERNET: "Open web",
  CROSSREF: "Crossref",
};

export default function CorpusPage() {
  const { user } = useAuth();
  const [data, setData] = useState<any>(null);
  const [connectorData, setConnectorData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [syncProvider, setSyncProvider] = useState("wikimedia");
  const [syncQuery, setSyncQuery] = useState("");
  const [syncResult, setSyncResult] = useState<any>(null);
  const [search, setSearch] = useState("");
  const [sourceForm, setSourceForm] = useState({ title: "", authors: "", url: "", license: "", content: "" });

  const load = useCallback(async () => {
    try {
      const [sources, connectors] = await Promise.all([
        api(`/corpus/sources?limit=200${search ? `&search=${encodeURIComponent(search)}` : ""}`),
        api(`/corpus/connectors`),
      ]);
      setData(sources);
      setConnectorData(connectors);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [search]);

  useEffect(() => {
    void load();
  }, [load]);

  const canContribute = user?.role === "admin" || user?.role === "instructor";

  const sync = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSyncResult(null);
    try {
      const connector = connectorData?.connectors.find((c: any) => c.id === syncProvider);
      const res = await api(`/corpus/connectors/${syncProvider}/sync`, { method: "POST", json: { query: syncQuery, limit: connector?.providesFullText ? 3 : 3 } });
      setSyncResult(res);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const addSource = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api("/corpus/sources", { method: "POST", json: sourceForm });
      setNotice("Source added and indexed. It is available to reports in your institution.");
      setSourceForm({ title: "", authors: "", url: "", license: "", content: "" });
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const removeSource = async (id: string) => {
    if (!window.confirm("Remove this source from the corpus? Existing reports keep their stored matches.")) return;
    try {
      await api(`/corpus/sources/${id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (error && !data) return <div className="page"><ErrorNote>{error}</ErrorNote></div>;
  if (!data) return <div className="page"><Spinner label="Loading corpus" /></div>;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="page-eyebrow">Corpus</p>
          <h1 className="page-title">Where comparisons come from</h1>
          <p className="page-sub">
            Reports compare writing only with the sources below. Every source keeps its URL, licence and attribution.
          </p>
        </div>
      </header>

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {notice ? <div className="note note-ok">{notice}</div> : null}

      <section className="stat-row">
        {data.stats.map((s: any) => (
          <div className="stat-card" key={s.repository}>
            <span className="stat-label">{REPO_LABELS[s.repository] ?? s.repository}</span>
            <strong className="stat-num">{s.documents.toLocaleString()}</strong>
            <span className="muted small">{s.words.toLocaleString()} words indexed</span>
          </div>
        ))}
        {data.stats.length === 0 ? <p className="muted">The corpus is empty. Add a source or sync a connector.</p> : null}
      </section>

      <section className="section-block">
        <h2 className="block-title">Open corpus connectors</h2>
        <p className="muted">Free sources only. Metadata-only APIs are listed honestly and never indexed as full text.</p>
        <div className="connector-grid">
          {connectorData?.connectors.map((c: any) => (
            <article className={`connector-card${c.providesFullText ? "" : " connector-meta"}`} key={c.id}>
              <header>
                <h3>{c.name}</h3>
                <span className={`pill ${c.providesFullText ? "pill-ok" : "pill-warn"}`}>{c.providesFullText ? "Full text" : "Metadata only"}</span>
              </header>
              <p>{c.description}</p>
              <p className="muted small">{c.licenseNote}</p>
              <p className="muted small">
                {c.requiresKey ? `Needs ${c.requiresKey}: ${c.configured ? "configured" : "not set"}` : "No key needed"}
                {" · "}
                <a href={c.homepage} target="_blank" rel="noreferrer noopener">API documentation</a>
              </p>
            </article>
          ))}
        </div>

        {canContribute ? (
          <form className="panel sync-form" onSubmit={sync}>
            <h3 className="panel-title">Sync from a connector</h3>
            <div className="field-row">
              <Field label="Connector">
                <select value={syncProvider} onChange={(e) => setSyncProvider(e.target.value)}>
                  {connectorData?.connectors.map((c: any) => (
                    <option key={c.id} value={c.id}>{c.name}{c.providesFullText ? "" : " (metadata only)"}</option>
                  ))}
                </select>
              </Field>
              <Field label="Search topic">
                <input required minLength={2} value={syncQuery} onChange={(e) => setSyncQuery(e.target.value)} placeholder="academic integrity" />
              </Field>
            </div>
            <button className="btn btn-primary" disabled={busy} type="submit">{busy ? "Syncing…" : "Fetch up to 3 documents"}</button>
            <p className="muted small">Fetches open documents, extracts text and adds fingerprints. Large PDFs may take a few seconds.</p>
            {syncResult ? (
              <div className={`sync-result ${syncResult.status === "failed" ? "sync-failed" : ""}`}>
                <p>
                  <strong>{syncResult.status === "complete" ? "Sync complete" : "Sync failed"}</strong>: {syncResult.added} added, {syncResult.skipped} skipped, {syncResult.errors} errors.
                  {syncResult.message ? ` ${syncResult.message}` : ""}
                </p>
                <ul>
                  {syncResult.items?.map((it: any, i: number) => (
                    <li key={i}><span className={`status ${it.status === "added" ? "status-ok" : it.status === "error" ? "status-bad" : "status-wait"}`}>{it.status}</span> {it.title} <span className="muted small">— {it.note}</span></li>
                  ))}
                </ul>
              </div>
            ) : null}
          </form>
        ) : null}

        {connectorData?.syncs?.length ? (
          <details className="sync-history">
            <summary>Recent sync runs ({connectorData.syncs.length})</summary>
            <ul>
              {connectorData.syncs.map((s: any) => (
                <li key={s.id}>
                  <span className={`status ${s.status === "complete" ? "status-ok" : s.status === "failed" ? "status-bad" : "status-wait"}`}>{s.status}</span>
                  {" "}{s.provider} · “{s.query}” · {s.added} added, {s.skipped} skipped · {formatRelative(s.started_at)}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      <section className="section-block">
        <div className="block-head">
          <h2 className="block-title">Institutional repository</h2>
          <input className="search-input" type="search" placeholder="Search titles, authors, links" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search sources" />
        </div>

        {canContribute ? (
          <form className="panel form-stack" onSubmit={addSource}>
            <h3 className="panel-title">Contribute a source</h3>
            <p className="muted small">Add a paper, policy or teaching text that your institution has the right to store. Consent confirms that the text may be used for comparison.</p>
            <div className="field-row">
              <Field label="Title">
                <input required minLength={2} value={sourceForm.title} onChange={(e) => setSourceForm({ ...sourceForm, title: e.target.value })} />
              </Field>
              <Field label="Authors or owner">
                <input value={sourceForm.authors} onChange={(e) => setSourceForm({ ...sourceForm, authors: e.target.value })} />
              </Field>
            </div>
            <div className="field-row">
              <Field label="Source URL (optional)">
                <input type="url" value={sourceForm.url} onChange={(e) => setSourceForm({ ...sourceForm, url: e.target.value })} placeholder="https://" />
              </Field>
              <Field label="Licence or permission">
                <input value={sourceForm.license} onChange={(e) => setSourceForm({ ...sourceForm, license: e.target.value })} placeholder="CC BY 4.0, or 'Institution permission'" />
              </Field>
            </div>
            <Field label="Full text" hint="At least 200 characters. Plain text only.">
              <textarea required minLength={200} rows={5} value={sourceForm.content} onChange={(e) => setSourceForm({ ...sourceForm, content: e.target.value })} />
            </Field>
            <label className="check-row">
              <input type="checkbox" required />
              <span>We have the right to store this text and use it for similarity comparison.</span>
            </label>
            <button className="btn btn-primary" disabled={busy} type="submit">{busy ? "Indexing…" : "Add to repository"}</button>
          </form>
        ) : null}

        {data.sources.length === 0 ? (
          <EmptyState title="No sources found">Add a source or sync a connector to grow the corpus.</EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Source</th>
                  <th>Repository</th>
                  <th>Licence</th>
                  <th>Words</th>
                  <th>Added</th>
                  {user?.role === "admin" ? <th aria-label="Actions" /> : null}
                </tr>
              </thead>
              <tbody>
                {data.sources.map((s: any) => (
                  <tr key={s.id}>
                    <td>
                      <strong>{s.title}</strong>
                      <span className="muted block small">{s.authors ? `${s.authors} · ` : ""}{s.url ?? "no link"}</span>
                    </td>
                    <td><span className="pill">{REPO_LABELS[s.repository] ?? s.repository}</span></td>
                    <td className="small">{s.license ?? "—"}</td>
                    <td>{s.words_total.toLocaleString()}</td>
                    <td className="muted small">{formatRelative(s.created_at)}</td>
                    {user?.role === "admin" ? (
                      <td>
                        <button className="btn btn-ghost btn-small" onClick={() => void removeSource(s.id)}>Remove</button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
