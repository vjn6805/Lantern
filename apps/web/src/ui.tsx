import type { ReactNode } from "react";

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="brand-mark">
      <rect width="32" height="32" rx="8" fill="var(--ink)" />
      <path d="M16 5v4M9.5 8.5l2.8 2.8M22.5 8.5l-2.8 2.8" stroke="var(--amber)" strokeWidth="2" strokeLinecap="round" />
      <rect x="10.5" y="13" width="11" height="14" rx="2.5" fill="var(--amber)" />
      <rect x="13" y="16" width="6" height="8" rx="1" fill="#FFF4DC" />
    </svg>
  );
}

export function Wordmark({ light = false }: { light?: boolean }) {
  return (
    <span className={`wordmark${light ? " wordmark-light" : ""}`}>
      <BrandMark size={26} />
      <span>Lantern</span>
    </span>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <span className="spinner-wrap" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <p className="empty-title">{title}</p>
      {children ? <div className="empty-body">{children}</div> : null}
    </div>
  );
}

export function ScoreBadge({ pct }: { pct: number | null | undefined }) {
  if (pct === null || pct === undefined) return <span className="score-badge score-none">—</span>;
  const tone = pct === 0 ? "score-zero" : pct < 15 ? "score-low" : pct < 40 ? "score-mid" : "score-high";
  return <span className={`score-badge ${tone}`}>{pct}%</span>;
}

export function AiBadge({ band, pct, abstained }: { band: string | null | undefined; pct?: number | null; abstained?: boolean }) {
  if (!band) return <span className="ai-badge ai-none">—</span>;
  if (band === "not_eligible") return <span className="ai-badge ai-none">Not checked</span>;
  if (band === "none") return <span className="ai-badge ai-zero">No signal</span>;
  if (band === "low" || abstained) return <span className="ai-badge ai-low">Low signal</span>;
  return <span className="ai-badge ai-strong">{pct ?? 0}%</span>;
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <div className="note note-error" role="alert">
      {children}
    </div>
  );
}

export function InfoNote({ children }: { children: ReactNode }) {
  return <div className="note note-info">{children}</div>;
}

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className={`modal${wide ? " modal-wide" : ""}`} onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <h2>{title}</h2>
          <button className="btn btn-ghost btn-small" onClick={onClose} aria-label="Close dialog">
            Close
          </button>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle-track" aria-hidden="true">
        <span className="toggle-thumb" />
      </span>
      <span>{label}</span>
    </label>
  );
}
