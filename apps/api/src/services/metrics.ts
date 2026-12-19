/** Simple in-process counters and log events. Replaced by Prometheus/OpenTelemetry in production. */
export const counters: Record<string, number> = {};
let logSink: ((line: string) => void) | null = null;

export function setLogSink(sink: ((line: string) => void) | null): void {
  logSink = sink;
}

export function inc(name: string, by = 1): void {
  counters[name] = (counters[name] ?? 0) + by;
}

export function logEvent(level: "info" | "warn" | "error", message: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, message, ...fields });
  if (logSink) logSink(line);
  else if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
}
