/** Quotation, citation and bibliography detection used by exclusions and match groups. */
import type { Span } from "./text.ts";

const QUOTE_PATTERNS: Array<{ open: string; close: string }> = [
  { open: "“", close: "”" },
  { open: "‘", close: "’" },
  { open: "«", close: "»" },
  { open: "„", close: "“" },
  { open: "「", close: "」" },
  { open: "\"", close: "\"" },
];

/** Find quoted spans. Straight double quotes are paired sequentially; block quotes (lines starting with ">") too. */
export function findQuoteSpans(text: string): Span[] {
  const spans: Span[] = [];
  for (const { open, close } of QUOTE_PATTERNS) {
    let idx = 0;
    while (idx < text.length) {
      const s = text.indexOf(open, idx);
      if (s === -1) break;
      // Skip apostrophes for single quotes: opening must be preceded by whitespace/start.
      if (open === "’" && s > 0 && /\p{L}/u.test(text[s - 1]!)) {
        idx = s + 1;
        continue;
      }
      const e = text.indexOf(close, s + open.length);
      if (e === -1) break;
      // Ignore empty or very short pairs for single-char quotes (apostrophes).
      if (e > s + 1) spans.push({ start: s, end: e + close.length });
      idx = e + close.length;
    }
  }
  // Markdown block quotes: consecutive lines starting with ">".
  const lineRe = /^[ \t]*>[^\n]*(?:\n[ \t]*>[^\n]*)*/gm;
  let m: RegExpExecArray | null;
  while ((m = lineRe.exec(text)) !== null) {
    spans.push({ start: m.index, end: m.index + m[0].length });
  }
  return mergeSpans(spans);
}

const BIBLIO_HEADINGS = [
  "references",
  "reference list",
  "bibliography",
  "works cited",
  "literature cited",
  "cited literature",
  "sources cited",
  "referencias",
  "bibliografía",
  "bibliografia",
  "références",
  "bibliographie",
  "literatur",
  "literaturverzeichnis",
  "kaynakça",
  "kaynaklar",
  "referências",
  "参考文献",
  "參考文獻",
  "مراجع",
];

const BIBLIO_STOP_HEADINGS = [
  "appendix",
  "appendices",
  "glossary",
  "acknowledgements",
  "acknowledgments",
  "anexo",
  "apéndice",
  "annexe",
  "anhang",
  "ekler",
];

/**
 * Find the bibliography section. Looks for a heading (own line, optional numbering,
 * optional colon) matching a known references heading, then ends at a stop heading
 * (appendix/glossary/...) or at the end of the document.
 */
export function findBibliographySpan(text: string): Span | null {
  const lines = text.split("\n");
  let offset = 0;
  let startOffset: number | null = null;
  for (const line of lines) {
    const lineStart = offset;
    offset += line.length + 1;
    const cleaned = line
      .trim()
      .replace(/^[\dIVXivx]+[.)]\s*/, "")
      .replace(/[:\s]+$/, "")
      .toLowerCase()
      .trim();
    if (startOffset === null) {
      if (cleaned.length > 0 && cleaned.length <= 40 && BIBLIO_HEADINGS.includes(cleaned)) {
        startOffset = lineStart;
      }
    } else if (cleaned.length > 0 && cleaned.length <= 40 && BIBLIO_STOP_HEADINGS.includes(cleaned)) {
      return { start: startOffset, end: lineStart };
    }
  }
  if (startOffset === null) return null;
  return { start: startOffset, end: text.length };
}

const CITATION_PATTERNS: RegExp[] = [
  /\([A-Z][A-Za-z'’\-]+(?:\s+(?:et al\.?|and\s+[A-Z][A-Za-z'’\-]+|&\s+[A-Z][A-Za-z'’\-]+))?,?\s*(?:19|20)\d{2}[a-z]?(?:,\s*p{1,2}\.\s*\d+(?:[-–]\d+)?)?\)/,
  /\([^()]{0,80}?(?:19|20)\d{2}[a-z]?:\s*\d+(?:[-–]\d+)?\)/,
  /\[\d{1,3}(?:\s*[,–\-]\s*\d{1,3})*\]/,
  /\b[A-Z][A-Za-z'’\-]+\s+(?:et al\.?\s+)?\((?:19|20)\d{2}[a-z]?\)/,
  /\b(?:19|20)\d{2}\)\s*$/,
  /doi:\s*10\.\d{4,9}\/\S+/i,
  /https?:\/\/\S+/i,
];

/**
 * Does the text span [start, end) contain or sit next to a citation?
 * Checks the match text plus a small window around it.
 */
export function hasCitationMarker(text: string, start: number, end: number, window = 80): boolean {
  const a = Math.max(0, start - window);
  const b = Math.min(text.length, end + window);
  const region = text.slice(a, b);
  return CITATION_PATTERNS.some((re) => re.test(region));
}

export function mergeSpans(spans: Span[]): Span[] {
  if (spans.length <= 1) return spans.slice();
  const sorted = spans.slice().sort((x, y) => x.start - y.start || x.end - y.end);
  const out: Span[] = [sorted[0]!];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i]!;
    const last = out[out.length - 1]!;
    if (cur.start <= last.end) {
      last.end = Math.max(last.end, cur.end);
    } else {
      out.push({ ...cur });
    }
  }
  return out;
}

/** Fraction of [start, end) covered by any span in `spans`. */
export function coverage(spans: Span[], start: number, end: number): number {
  if (end <= start) return 0;
  let covered = 0;
  for (const s of spans) {
    const a = Math.max(start, s.start);
    const b = Math.min(end, s.end);
    if (b > a) covered += b - a;
  }
  return Math.min(1, covered / (end - start));
}
