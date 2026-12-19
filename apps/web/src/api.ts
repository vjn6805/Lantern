export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
  }
}

export async function api<T = any>(path: string, opts: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...init } = opts;
  const headers = new Headers(init.headers);
  let body = init.body;
  if (json !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(json);
  }
  const res = await fetch(`/api/v1${path}`, { credentials: "include", ...init, headers, body });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    throw new ApiError(res.status, data?.message || `Request failed (${res.status})`, data?.error);
  }
  return data as T;
}

export async function downloadExport(submissionId: string, format: "json" | "csv" | "pdf"): Promise<void> {
  const res = await fetch(`/api/v1/submissions/${submissionId}/export?format=${format}`, { credentials: "include" });
  if (!res.ok) throw new ApiError(res.status, "Export failed.");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `lantern-report-${submissionId.slice(0, 8)}.${format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function formatRelative(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  const diff = Date.now() - d.getTime();
  const abs = Math.abs(diff);
  const mins = Math.round(abs / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ${diff >= 0 ? "ago" : "from now"}`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ${diff >= 0 ? "ago" : "from now"}`;
  const days = Math.round(hours / 24);
  if (days < 14) return `${days} d ${diff >= 0 ? "ago" : "from now"}`;
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export const REPO_LABELS: Record<string, string> = {
  PUBLICATION: "Publication",
  CROSSREF: "Crossref",
  INSTITUTION: "Institutional repository",
  SUBMITTED_WORK: "Submitted work",
  INTERNET: "Open web",
};

export const GROUP_META: Record<string, { label: string; short: string; colour: string }> = {
  NOT_CITED_OR_QUOTED: { label: "Not cited or quoted", short: "Uncited", colour: "#C24B3A" },
  MISSING_QUOTATIONS: { label: "Missing quotations", short: "No quote marks", colour: "#D98A2B" },
  MISSING_CITATION: { label: "Missing citation", short: "No citation", colour: "#B5A02C" },
  CITED_AND_QUOTED: { label: "Cited and quoted", short: "Cited", colour: "#2E7D5B" },
};
