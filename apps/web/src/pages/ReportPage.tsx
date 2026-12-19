import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { api, downloadExport, formatDate, formatRelative, GROUP_META, REPO_LABELS } from "../api.ts";
import { ErrorNote, InfoNote, Spinner } from "../ui.tsx";

type Tab = "overview" | "sources" | "filters" | "document" | "ai";

const REPOSITORIES = ["INSTITUTION", "PUBLICATION", "SUBMITTED_WORK", "INTERNET", "CROSSREF"];

function scoreTone(pct: number): string {
  if (pct === 0) return "#2E7D5B";
  if (pct < 15) return "#3E7C8C";
  if (pct < 40) return "#C97B14";
  return "#B8463A";
}

function ScoreDial({ pct, size = 148 }: { pct: number; size?: number }) {
  const r = size / 2 - 10;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - Math.max(0, Math.min(100, pct)) / 100);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="dial" role="img" aria-label={`Overall similarity ${pct}%`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth="10" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={scoreTone(pct)}
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={offset}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: "stroke-dashoffset 500ms var(--ease-out), stroke 300ms ease" }}
      />
      <text x="50%" y="47%" textAnchor="middle" className="dial-num" fill="var(--ink)">{pct}%</text>
      <text x="50%" y="62%" textAnchor="middle" className="dial-cap" fill="var(--muted)">similarity</text>
    </svg>
  );
}

export default function ReportPage() {
  const { id } = useParams();
  const [view, setView] = useState<any>(null);
  const [text, setText] = useState("");
  const [ai, setAi] = useState<any>(null);
  const [meta, setMeta] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [sourceCache, setSourceCache] = useState<Record<string, any>>({});
  const [compare, setCompare] = useState<{ sourceId: string; matchId: string | null } | null>(null);
  const [sourceLoading, setSourceLoading] = useState(false);
  const [aiLayer, setAiLayer] = useState(false);
  const [draft, setDraft] = useState({ excludeQuotes: false, excludeBibliography: false, smallMatchWords: 8, repositories: [] as string[] });
  const [delta, setDelta] = useState<{ before: number; after: number } | null>(null);
  const [applying, setApplying] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const applyView = useCallback((v: any, t?: string) => {
    setView(v);
    if (t !== undefined) setText(t);
    setDraft({
      excludeQuotes: v.report.settings.excludeQuotes,
      excludeBibliography: v.report.settings.excludeBibliography,
      smallMatchWords: v.report.settings.smallMatchWords,
      repositories: v.report.settings.repositories,
    });
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await api(`/submissions/${id}/report`);
      applyView(res.view, res.text);
      const [aiRes, metaRes] = await Promise.all([
        api(`/submissions/${id}/ai`).catch(() => null),
        api(`/submissions/${id}`).catch(() => null),
      ]);
      setAi(aiRes);
      setMeta(metaRes);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [id, applyView]);

  useEffect(() => {
    void load();
  }, [load]);

  const matches = useMemo(() => (view ? [...view.matches].sort((a: any, b: any) => a.start - b.start) : []), [view]);
  const selectedMatch = useMemo(() => matches.find((m: any) => m.id === selectedMatchId) ?? null, [matches, selectedMatchId]);

  const fetchSource = useCallback(
    async (sourceId: string) => {
      if (sourceCache[sourceId]) return sourceCache[sourceId];
      const res = await api(`/submissions/${id}/source/${sourceId}`);
      setSourceCache((c) => ({ ...c, [sourceId]: res.source }));
      return res.source;
    },
    [id, sourceCache],
  );

  const openMatch = async (m: any) => {
    setSelectedMatchId(m.id);
    setCompare({ sourceId: m.source.id, matchId: m.id });
    setSourceLoading(true);
    try {
      await fetchSource(m.source.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSourceLoading(false);
    }
  };

  const openSource = async (sourceId: string) => {
    const firstMatch = matches.find((m: any) => m.source.id === sourceId) ?? null;
    setSelectedMatchId(firstMatch?.id ?? null);
    setCompare({ sourceId, matchId: firstMatch?.id ?? null });
    setSourceLoading(true);
    try {
      await fetchSource(sourceId);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSourceLoading(false);
    }
  };

  useEffect(() => {
    if (!compare) return;
    const t = setTimeout(() => {
      document.querySelector(".source-drawer")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 120);
    return () => clearTimeout(t);
  }, [compare]);

  const patchSettings = async (patch: Record<string, unknown>, showDelta = true) => {
    if (!view) return;
    setApplying(true);
    setError(null);
    try {
      const before = view.score.pct;
      const res = await api(`/reports/${view.report.id}/settings`, { method: "PATCH", json: patch });
      applyView(res.view, res.text);
      if (showDelta) setDelta({ before, after: res.view.score.pct });
      setNotice("Exclusions updated. The score was recalculated from the stored matches.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setApplying(false);
    }
  };

  const toggleSource = async (sourceId: string) => {
    const current: string[] = view.report.settings.excludedSourceIds;
    const next = current.includes(sourceId) ? current.filter((x) => x !== sourceId) : [...current, sourceId];
    await patchSettings({ excludedSourceIds: next });
  };

  const doExport = async (format: "json" | "csv" | "pdf") => {
    setExporting(format);
    setError(null);
    try {
      await downloadExport(id!, format);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setExporting(null);
    }
  };

  const regenerate = async () => {
    try {
      await api(`/submissions/${id}/report/regenerate`, { method: "POST" });
      setNotice("Report regeneration queued. Refresh in a moment.");
    } catch (err) {
      setError((err as Error).message);
    }
  };

  // Build the document body with similarity highlights and an optional AI overlay.
  const docNodes = useMemo(() => {
    if (!view) return null;
    const aiMarks: Array<{ start: number; end: number }> =
      aiLayer && ai && ai.eligible && !ai.abstained ? ai.sentences.filter((s: any) => s.flagged) : [];
    const bounds = new Set<number>([0, text.length]);
    for (const m of matches) {
      bounds.add(Math.max(0, Math.min(text.length, m.start)));
      bounds.add(Math.max(0, Math.min(text.length, m.end)));
    }
    for (const s of aiMarks) {
      bounds.add(Math.max(0, Math.min(text.length, s.start)));
      bounds.add(Math.max(0, Math.min(text.length, s.end)));
    }
    const points = Array.from(bounds).sort((a, b) => a - b);
    const nodes: ReactNode[] = [];
    for (let i = 0; i < points.length - 1; i++) {
      const s = points[i]!;
      const e = points[i + 1]!;
      if (e <= s) continue;
      const chunk = text.slice(s, e);
      const m = matches.find((x: any) => x.start <= s && x.end >= e);
      const aiHit = aiMarks.some((x) => x.start <= s && x.end >= e);
      if (m) {
        nodes.push(
          <mark
            key={`m-${s}`}
            className={`hl sc-${m.colourIndex % 8}${selectedMatchId === m.id ? " selected" : ""}${aiHit ? " ai-hit" : ""}`}
            onClick={() => void openMatch(m)}
            title={`${m.source.title} · ${m.words} words · ${m.groupLabel}`}
            tabIndex={0}
            onKeyDown={(ev) => {
              if (ev.key === "Enter" || ev.key === " ") void openMatch(m);
            }}
            role="button"
            aria-label={`Match ${m.words} words from ${m.source.title}. ${m.groupLabel}. Open source comparison.`}
          >
            {chunk}
          </mark>,
        );
      } else if (aiHit) {
        nodes.push(
          <span key={`a-${s}`} className="ai-hit">
            {chunk}
          </span>,
        );
      } else {
        nodes.push(chunk);
      }
    }
    return nodes;
  }, [view, text, matches, ai, aiLayer, selectedMatchId]);

  if (error && !view) {
    return (
      <div className="page">
        <ErrorNote>{error}</ErrorNote>
        <p><Link to="/app" className="btn btn-quiet">Back to dashboard</Link></p>
      </div>
    );
  }
  if (!view) {
    return (
      <div className="page">
        <Spinner label="Loading report" />
      </div>
    );
  }

  const score = view.score;
  const selectedSource = compare ? sourceCache[compare.sourceId] : null;
  const selectedMatchForDrawer = compare?.matchId ? matches.find((m: any) => m.id === compare.matchId) : null;

  let sourceExcerpt: { before: string; hit: string; after: string } | null = null;
  if (selectedSource && selectedMatchForDrawer) {
    const excerpt = text.slice(selectedMatchForDrawer.start, selectedMatchForDrawer.end);
    const probe = excerpt.slice(0, Math.min(60, excerpt.length));
    const at = selectedSource.content.toLowerCase().indexOf(probe.toLowerCase());
    if (at !== -1) {
      const start = Math.max(0, at - 220);
      const end = Math.min(selectedSource.content.length, at + excerpt.length + 220);
      sourceExcerpt = {
        before: (start > 0 ? "…" : "") + selectedSource.content.slice(start, at),
        hit: selectedSource.content.slice(at, at + excerpt.length),
        after: selectedSource.content.slice(at + excerpt.length, end) + (end < selectedSource.content.length ? "…" : ""),
      };
    }
  }

  const filtersDirty =
    draft.excludeQuotes !== view.report.settings.excludeQuotes ||
    draft.excludeBibliography !== view.report.settings.excludeBibliography ||
    draft.smallMatchWords !== view.report.settings.smallMatchWords ||
    JSON.stringify([...draft.repositories].sort()) !== JSON.stringify([...view.report.settings.repositories].sort());

  return (
    <div className="report-page">
      <header className="report-top">
        <div className="report-top-left">
          <Link to={`/app/assignments/${view.submission.assignmentId}`} className="back-link">← Assignment</Link>
          <div>
            <h1 className="report-title">{view.submission.title}</h1>
            <p className="report-meta">
              {score.totalWords} words · revision {view.report.revision} · engine {view.report.engineVersion} · {formatDate(view.report.createdAt)}
            </p>
          </div>
        </div>
        <div className="report-actions">
          <div className="export-group" role="group" aria-label="Export report">
            <button className="btn btn-quiet btn-small" onClick={() => void doExport("json")} disabled={exporting !== null}>{exporting === "json" ? "…" : "JSON"}</button>
            <button className="btn btn-quiet btn-small" onClick={() => void doExport("csv")} disabled={exporting !== null}>{exporting === "csv" ? "…" : "CSV"}</button>
            <button className="btn btn-primary btn-small" onClick={() => void doExport("pdf")} disabled={exporting !== null}>{exporting === "pdf" ? "…" : "Download PDF"}</button>
          </div>
          {meta?.canManage ? (
            <button className="btn btn-ghost btn-small" onClick={() => void regenerate()}>Regenerate</button>
          ) : null}
        </div>
      </header>

      {error ? <div className="report-banner"><ErrorNote>{error}</ErrorNote></div> : null}
      {notice ? <div className="report-banner"><InfoNote>{notice}</InfoNote></div> : null}

      <div className="report-body">
        <section className="doc-pane" aria-label="Document with highlights">
          <div className="doc-toolbar">
            <div className="legend">
              {view.sources.slice(0, 6).map((s: any) => (
                <span key={s.id} className="legend-item">
                  <span className={`dot sc-bg-${s.colourIndex % 8}`} aria-hidden="true" />
                  {s.title.length > 34 ? `${s.title.slice(0, 34)}…` : s.title}
                </span>
              ))}
              {view.sources.length === 0 ? <span className="muted small">No matching passages</span> : null}
            </div>
            {ai?.eligible && !ai.abstained && ai.band === "detected" ? (
              <label className="layer-toggle">
                <input type="checkbox" checked={aiLayer} onChange={(e) => setAiLayer(e.target.checked)} />
                <span>Show AI signal layer</span>
              </label>
            ) : null}
          </div>

          <article className="doc-paper">
            <div className="doc-text">{docNodes}</div>
            <footer className="doc-foot">
              Similarity highlights show words that match indexed sources. Colour identifies the source. Click a highlight to compare it with the source text.
            </footer>
          </article>

          {compare ? (
            <div className="source-drawer" aria-label="Source comparison">
              <header className="drawer-head">
                <div>
                  <p className="drawer-kicker">Source comparison</p>
                  {selectedSource ? (
                    <h2>{selectedSource.title}</h2>
                  ) : (
                    <h2>Loading source…</h2>
                  )}
                  {selectedSource ? (
                    <p className="muted small">
                      {selectedSource.authors ? `${selectedSource.authors} · ` : ""}
                      {REPO_LABELS[selectedSource.repository] ?? selectedSource.repository}
                      {selectedSource.license ? ` · ${selectedSource.license}` : ""}
                      {selectedSource.url ? (
                        <>
                          {" · "}
                          <a href={selectedSource.url} target="_blank" rel="noreferrer noopener">Open source page</a>
                        </>
                      ) : null}
                    </p>
                  ) : null}
                </div>
                <button className="btn btn-ghost btn-small" onClick={() => { setCompare(null); setSelectedMatchId(null); }}>Close</button>
              </header>
              {sourceLoading && !selectedSource ? (
                <Spinner label="Loading source text" />
              ) : selectedSource ? (
                <div className="drawer-body">
                  {selectedMatchForDrawer ? (
                    <div className="compare-col">
                      <p className="compare-label">In this submission · {selectedMatchForDrawer.words} words · {selectedMatchForDrawer.groupLabel}</p>
                      <blockquote className={`compare-text hl sc-${selectedMatchForDrawer.colourIndex % 8}`}>
                        {text.slice(selectedMatchForDrawer.start, selectedMatchForDrawer.end)}
                      </blockquote>
                    </div>
                  ) : null}
                  <div className="compare-col">
                    <p className="compare-label">In the source{selectedMatchForDrawer && !sourceExcerpt ? " · matched passage not located verbatim in the stored text" : ""}</p>
                    {sourceExcerpt ? (
                      <blockquote className="compare-text">
                        {sourceExcerpt.before}
                        <mark className="hl sc-plain">{sourceExcerpt.hit}</mark>
                        {sourceExcerpt.after}
                      </blockquote>
                    ) : (
                      <blockquote className="compare-text">{selectedSource.content.slice(0, 900)}{selectedSource.content.length > 900 ? "…" : ""}</blockquote>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>

        <aside className="side-pane" aria-label="Report details">
          <div className="tabs" role="tablist" aria-label="Report sections">
            {(
              [
                ["overview", "Overview"],
                ["sources", `Sources (${view.sources.length})`],
                ["filters", "Exclusions"],
                ["document", "Document"],
                ["ai", "AI signal"],
              ] as Array<[Tab, string]>
            ).map(([key, label]) => (
              <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? "tab active" : "tab"} onClick={() => setTab(key)}>
                {label}
              </button>
            ))}
          </div>

          <div className="tab-body">
            {tab === "overview" ? (
              <>
                <div className="overview-score">
                  <ScoreDial pct={score.pct} />
                  <div className="overview-calc">
                    <p><strong>{score.matchedWords}</strong> matched words</p>
                    <p>÷ <strong>{score.totalWords}</strong> total words</p>
                    <p className="muted small">Rounded to a whole percent. Exclusions are applied first.</p>
                  </div>
                </div>
                <p className="disclaimer">
                  This is a share of matching words, not a judgement. Read the matches with the author and the assignment brief.
                </p>

                <h3 className="side-title">Match groups <span className="muted small">heuristic</span></h3>
                <ul className="group-list">
                  {score.groups.map((g: any) => {
                    const meta = GROUP_META[g.key];
                    return (
                      <li key={g.key} className="group-row">
                        <span className="group-mark" style={{ background: meta?.colour ?? "#888" }} aria-hidden="true" />
                        <div className="group-text">
                          <strong>{g.label}</strong>
                          <span className="muted small">{g.matches} match{g.matches === 1 ? "" : "es"} · {g.words} words</span>
                        </div>
                        <div className="group-bar-wrap" aria-hidden="true">
                          <span className="group-bar" style={{ width: `${Math.min(100, g.pct * 2)}%`, background: meta?.colour ?? "#888" }} />
                        </div>
                        <span className="group-pct">{g.pct}%</span>
                      </li>
                    );
                  })}
                </ul>

                <h3 className="side-title">This report</h3>
                <dl className="kv">
                  <div><dt>Matches shown</dt><dd>{score.includedMatches} of {score.totalMatches}</dd></div>
                  <div><dt>Excluded by filters</dt><dd>{score.excludedMatches}</dd></div>
                  <div><dt>Quoted spans detected</dt><dd>{view.report.analysis.quoteCount}</dd></div>
                  <div><dt>Reference section</dt><dd>{view.report.analysis.bibliography ? "Detected" : "Not detected"}</dd></div>
                  <div><dt>Small-match filter</dt><dd>{view.report.settings.smallMatchWords} words</dd></div>
                  <div><dt>Repositories searched</dt><dd>{view.report.settings.repositories.join(", ")}</dd></div>
                </dl>

                <h3 className="side-title">Corpus coverage</h3>
                <ul className="coverage-list">
                  {view.coverage.repositories.length === 0 ? <li className="muted small">Corpus is empty.</li> : null}
                  {view.coverage.repositories.map((r: any) => (
                    <li key={r.repository}>
                      <span>{REPO_LABELS[r.repository] ?? r.repository}</span>
                      <span className="muted small">{r.documents} documents · {r.words.toLocaleString()} words</span>
                    </li>
                  ))}
                </ul>
                <p className="muted small">{view.coverage.note}</p>
              </>
            ) : null}

            {tab === "sources" ? (
              <>
                {view.sources.length === 0 ? (
                  <p className="muted">No sources matched after the current exclusions.</p>
                ) : (
                  <ol className="source-list">
                    {view.sources.map((s: any) => {
                      const excluded = (view.report.settings.excludedSourceIds as string[]).includes(s.id);
                      return (
                        <li key={s.id} className={`source-card${excluded ? " source-excluded" : ""}`}>
                          <div className="source-head">
                            <span className={`dot sc-bg-${s.colourIndex % 8}`} aria-hidden="true">{s.colourIndex + 1}</span>
                            <div>
                              <strong>{s.title}</strong>
                              <p className="muted small">
                                {REPO_LABELS[s.repository] ?? s.repository}
                                {s.authors ? ` · ${s.authors}` : ""}
                                {s.publishedAt ? ` · ${new Date(s.publishedAt).getFullYear()}` : ""}
                              </p>
                            </div>
                          </div>
                          <div className="source-stats">
                            <span><strong>{s.pct}%</strong> of submission</span>
                            <span>{s.words} words</span>
                            <span>{s.matches} match{s.matches === 1 ? "" : "es"}</span>
                          </div>
                          {s.license ? <p className="muted small">Licence: {s.license}</p> : null}
                          <div className="source-actions">
                            <button className="btn btn-quiet btn-small" onClick={() => void openSource(s.id)}>Compare source</button>
                            <button className="btn btn-ghost btn-small" onClick={() => void toggleSource(s.id)} disabled={applying}>
                              {excluded ? "Include source" : "Exclude source"}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
                <p className="muted small">Sources are ranked by matched words. Length breaks ties first; publications rank above open web pages; newer sources win remaining ties.</p>
              </>
            ) : null}

            {tab === "filters" ? (
              <>
                <p className="muted small">Changes apply to this report only and recalculate the score from the stored matches.</p>
                <fieldset className="fieldset">
                  <legend>Text exclusions</legend>
                  <label className="check-row">
                    <input type="checkbox" checked={draft.excludeQuotes} onChange={(e) => setDraft({ ...draft, excludeQuotes: e.target.checked })} />
                    <span>Exclude quoted passages <span className="muted small">({view.report.analysis.quoteCount} quoted spans detected)</span></span>
                  </label>
                  <label className="check-row">
                    <input type="checkbox" checked={draft.excludeBibliography} onChange={(e) => setDraft({ ...draft, excludeBibliography: e.target.checked })} />
                    <span>Exclude the reference list {view.report.analysis.bibliography ? <span className="muted small">(section detected)</span> : <span className="muted small">(no reference heading detected)</span>}</span>
                  </label>
                </fieldset>
                <fieldset className="fieldset">
                  <legend>Small matches</legend>
                  <label className="field">
                    <span className="field-label">Ignore matches shorter than (words)</span>
                    <input
                      type="number"
                      min={0}
                      max={200}
                      value={draft.smallMatchWords}
                      onChange={(e) => setDraft({ ...draft, smallMatchWords: Math.max(0, Math.min(200, Number(e.target.value) || 0)) })}
                    />
                    <span className="field-hint">Default is 8 words. Set 0 to include every match.</span>
                  </label>
                </fieldset>
                <fieldset className="fieldset">
                  <legend>Repositories to search on regeneration</legend>
                  {REPOSITORIES.map((r) => (
                    <label className="check-row" key={r}>
                      <input
                        type="checkbox"
                        checked={draft.repositories.includes(r)}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            repositories: e.target.checked ? [...draft.repositories, r] : draft.repositories.filter((x) => x !== r),
                          })
                        }
                      />
                      <span>{REPO_LABELS[r] ?? r}</span>
                    </label>
                  ))}
                </fieldset>
                <div className="filter-actions">
                  <button className="btn btn-primary" disabled={!filtersDirty || applying} onClick={() => void patchSettings(draft)}>
                    {applying ? "Recalculating…" : "Apply changes"}
                  </button>
                  {filtersDirty ? (
                    <button
                      className="btn btn-quiet"
                      onClick={() =>
                        setDraft({
                          excludeQuotes: view.report.settings.excludeQuotes,
                          excludeBibliography: view.report.settings.excludeBibliography,
                          smallMatchWords: view.report.settings.smallMatchWords,
                          repositories: view.report.settings.repositories,
                        })
                      }
                    >
                      Reset
                    </button>
                  ) : null}
                </div>
                {delta ? (
                  <div className="delta-card">
                    <p className="delta-label">Score after your last change</p>
                    <p className="delta-nums">
                      <span>{delta.before}%</span>
                      <span aria-hidden="true">→</span>
                      <strong>{delta.after}%</strong>
                    </p>
                  </div>
                ) : null}
                <p className="muted small">Repository changes take effect when the report is regenerated. Regenerate from the top bar.</p>
              </>
            ) : null}

            {tab === "document" ? (
              <DocumentTab meta={meta} view={view} />
            ) : null}

            {tab === "ai" ? (
              !ai ? (
                <p className="muted">No AI-likeness analysis exists for this submission. It may still be processing.</p>
              ) : (
                <>
                  <div className={`ai-hero ai-hero-${ai.band}`}>
                    <p className="ai-hero-num">
                      {ai.band === "not_eligible" ? "Not checked" : ai.band === "low" || ai.abstained ? "*%" : `${ai.overallPct ?? 0}%`}
                    </p>
                    <p className="ai-hero-label">
                      {ai.band === "detected"
                        ? `${ai.flaggedSentences} of ${ai.totalSentences} qualifying sentences above the threshold`
                        : ai.band === "low" || ai.abstained
                          ? "Low signal: below the 20% display threshold, so no percentage and no highlights are shown."
                          : ai.band === "none"
                            ? "No sentence passed the threshold."
                            : notEligibleReason(ai.reason)}
                    </p>
                  </div>
                  {ai.eligible && !ai.abstained && ai.band === "detected" ? (
                    <label className="check-row">
                      <input type="checkbox" checked={aiLayer} onChange={(e) => setAiLayer(e.target.checked)} />
                      <span>Show flagged sentences in the document</span>
                    </label>
                  ) : null}
                  <dl className="kv">
                    <div><dt>Model</dt><dd>{ai.modelVersion}</dd></div>
                    <div><dt>Language</dt><dd>{ai.language ?? "—"}</dd></div>
                    <div><dt>Qualifying sentences</dt><dd>{ai.totalSentences}</dd></div>
                    <div><dt>Evaluated</dt><dd>{formatRelative(ai.createdAt)}</dd></div>
                  </dl>
                  <div className="note note-warn">
                    <strong>Not evidence of authorship.</strong> This estimate measures statistical style patterns in an open baseline model. It is not a validated detector. Use it only as a prompt for a conversation and never as the sole basis for a decision.
                  </div>
                  <h3 className="side-title">Limitations</h3>
                  <ul className="bullet-list">
                    {ai.limitations.map((l: string) => <li key={l}>{l}</li>)}
                  </ul>
                  {ai.eligible && !ai.abstained && ai.sentences.some((s: any) => s.flagged) ? (
                    <details className="sentence-details">
                      <summary>Flagged sentences ({ai.flaggedSentences})</summary>
                      <ol className="sentence-list">
                        {ai.sentences.filter((s: any) => s.flagged).map((s: any) => (
                          <li key={s.index}>
                            <span className="muted small">score {s.score.toFixed(2)}</span>
                            <p>{text.slice(s.start, s.end)}</p>
                          </li>
                        ))}
                      </ol>
                    </details>
                  ) : null}
                </>
              )
            ) : null}
          </div>
        </aside>
      </div>
    </div>
  );
}

function notEligibleReason(reason: string | null): string {
  switch (reason) {
    case "too_short":
      return "The document is shorter than 300 words, the minimum for this analysis.";
    case "too_long":
      return "The document is longer than 30,000 words, the maximum for this analysis.";
    case "unsupported_language":
      return "The detected language is not supported by this model.";
    case "too_few_sentences":
      return "There are too few qualifying sentences for a windowed estimate.";
    default:
      return "The document does not meet the eligibility rules for this analysis.";
  }
}

function DocumentTab({ meta, view }: { meta: any; view: any }) {
  if (!meta?.submission) return <p className="muted">Document details are not available.</p>;
  const s = meta.submission;
  const md = s.metadata ?? {};
  const flags: Array<{ kind: string; label: string; detail: string; severity: string }> = md.flags ?? [];
  const dt = (v: unknown) => (typeof v === "string" && v ? formatDate(v) : "—");
  return (
    <>
      <h3 className="side-title">File</h3>
      <dl className="kv">
        <div><dt>File name</dt><dd>{s.original_filename ?? "Pasted text"}</dd></div>
        <div><dt>Format</dt><dd>{md.format ?? "—"}</dd></div>
        <div><dt>Size</dt><dd>{s.size_bytes ? `${(s.size_bytes / 1024).toFixed(1)} KB` : "—"}</dd></div>
        <div><dt>Words</dt><dd>{s.words_total}</dd></div>
        <div><dt>Language (estimate)</dt><dd>{s.language ?? "—"}</dd></div>
        {md.pageCount ? <div><dt>Pages</dt><dd>{md.pageCount}</dd></div> : null}
      </dl>
      <h3 className="side-title">Embedded properties</h3>
      <dl className="kv">
        <div><dt>Author</dt><dd>{md.author ?? "—"}</dd></div>
        <div><dt>Last modified by</dt><dd>{md.lastModifiedBy ?? "—"}</dd></div>
        <div><dt>Created</dt><dd>{dt(md.createdAt)}</dd></div>
        <div><dt>Modified</dt><dd>{dt(md.modifiedAt)}</dd></div>
        <div><dt>Editing software</dt><dd>{md.application ?? "—"}</dd></div>
        <div><dt>Revision count</dt><dd>{md.revision ?? "—"}</dd></div>
      </dl>
      <h3 className="side-title">Flags <span className="muted small">signals, not conclusions</span></h3>
      {flags.length === 0 ? <p className="muted">No flags were raised for this file.</p> : (
        <ul className="flag-list">
          {flags.map((f) => (
            <li key={f.kind} className={`flag flag-${f.severity}`}>
              <strong>{f.label}</strong>
              <p>{f.detail}</p>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">File properties are easy to change and are shared by templates and devices. Treat flags as questions to ask, not as proof.</p>
      <p className="muted small">Report engine: {view.report.engineVersion}. Hash length {view.report.analysis.params?.k ?? 5}-grams, window {view.report.analysis.params?.w ?? 4}.</p>
    </>
  );
}
