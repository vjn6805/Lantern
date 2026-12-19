/** Text tokenisation, sentence splitting, word counting and language hints. */

export interface Span {
  start: number;
  end: number;
}

export interface Token {
  /** Normalised matching form (NFKC, lower-case). */
  norm: string;
  /** Original surface text. */
  raw: string;
  start: number;
  end: number;
}

const WORD_RE = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;

/** CJK ideographs and kana are tokenised per character (no spaces between words). */
function isCjk(ch: string): boolean {
  const cp = ch.codePointAt(0) ?? 0;
  return (
    (cp >= 0x3040 && cp <= 0x30ff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xac00 && cp <= 0xd7af)
  );
}

export function normalizeToken(raw: string): string {
  return raw.normalize("NFKC").toLowerCase().replace(/[’]/g, "'");
}

/** Tokenise text into words with character offsets into the original string. */
export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  // First split out CJK characters so each becomes its own token while keeping offsets.
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i]!;
    if (isCjk(ch)) {
      tokens.push({ norm: ch, raw: ch, start: i, end: i + 1 });
      i += 1;
      continue;
    }
    // Try a word match anchored at i (skip non-word characters one by one).
    WORD_RE.lastIndex = i;
    const m = WORD_RE.exec(text);
    if (m && m.index === i) {
      tokens.push({
        norm: normalizeToken(m[0]),
        raw: m[0],
        start: i,
        end: i + m[0].length,
      });
      i += m[0].length;
    } else {
      i += 1;
    }
  }
  return tokens;
}

export function countWords(text: string): number {
  return tokenize(text).length;
}

const SENTENCE_BOUNDARY = /([.!?…]+["'”’)\]]*|\n+)\s*/;

/** Split text into sentence spans. Handles common abbreviations and decimal numbers. */
export function splitSentences(text: string): Span[] {
  const spans: Span[] = [];
  const abbreviations = new Set([
    "mr", "mrs", "ms", "dr", "prof", "sr", "jr", "st", "vs", "etc", "e.g", "i.e",
    "fig", "eq", "no", "vol", "pp", "al", "inc", "ltd", "cf", "ca", "approx",
  ]);
  let start = 0;
  let i = 0;
  const n = text.length;
  const pushSpan = (s: number, e: number) => {
    // Trim whitespace from both sides.
    let a = s;
    let b = e;
    while (a < b && /\s/.test(text[a]!)) a++;
    while (b > a && /\s/.test(text[b - 1]!)) b--;
    if (b - a > 0) spans.push({ start: a, end: b });
  };
  while (i < n) {
    const ch = text[i]!;
    if (ch === "\n") {
      // Paragraph break: end the sentence if the current chunk has content.
      pushSpan(start, i);
      i += 1;
      while (i < n && /\s/.test(text[i]!)) i++;
      start = i;
      continue;
    }
    if (ch === "." || ch === "!" || ch === "?" || ch === "…") {
      // Consume a run of terminal punctuation and closing quotes/brackets.
      let j = i;
      while (j < n && /[.!?…"'”’)\]]/.test(text[j]!)) j++;
      const next = text[j];
      const endOfText = j >= n;
      const followedBySpace = endOfText || /\s/.test(next ?? "");
      if (!followedBySpace) {
        i = j;
        continue;
      }
      // Abbreviation / decimal guard: look at the word before the period.
      const before = text.slice(Math.max(start, i - 10), i);
      const wordMatch = /([A-Za-z][A-Za-z.]*)$/.exec(before);
      const word = (wordMatch?.[1] ?? "").toLowerCase().replace(/\.+$/, "");
      const isDecimal = ch === "." && /\d/.test(text[i - 1] ?? "") && /\d/.test(text[j] ?? "");
      const isAbbrev = ch === "." && abbreviations.has(word);
      const isInitial = ch === "." && /^[a-z]$/i.test(word) && word.length === 1;
      if (isDecimal || isAbbrev || isInitial) {
        i = j;
        continue;
      }
      pushSpan(start, j);
      i = j;
      while (i < n && /[ \t]/.test(text[i]!)) i++;
      start = i;
      continue;
    }
    i += 1;
  }
  pushSpan(start, n);
  return spans;
}

const STOPWORDS: Record<string, string[]> = {
  en: ["the", "and", "of", "to", "in", "is", "that", "for", "it", "as", "with", "on", "this", "be", "are", "was", "by", "or", "from", "at"],
  es: ["el", "la", "de", "que", "y", "en", "los", "se", "del", "las", "un", "por", "con", "una", "para", "es", "al", "como", "más", "pero"],
  de: ["der", "die", "und", "das", "den", "von", "zu", "mit", "sich", "des", "auf", "für", "ist", "im", "dem", "nicht", "ein", "eine", "als", "auch"],
  fr: ["le", "la", "les", "de", "des", "et", "en", "un", "une", "du", "que", "est", "pour", "dans", "qui", "au", "aux", "avec", "ce", "sur"],
  nl: ["de", "het", "een", "van", "en", "in", "is", "dat", "op", "te", "voor", "met", "die", "niet", "zijn", "aan", "er", "om", "als", "maar"],
  tr: ["ve", "bir", "bu", "da", "de", "için", "ile", "olarak", "çok", "daha", "gibi", "ne", "var", "olan", "en", "kadar", "sonra", "ama", "her", "ise"],
  pt: ["de", "a", "o", "que", "e", "do", "da", "em", "um", "para", "com", "não", "uma", "os", "no", "se", "na", "por", "mais", "como"],
  it: ["di", "e", "il", "la", "che", "a", "per", "un", "in", "non", "una", "del", "con", "le", "da", "si", "sono", "come", "anche", "più"],
};

/** Very small stop-word language detector. Returns an ISO 639-1 code or "und". */
export function detectLanguage(text: string): string {
  const tokens = tokenize(text.slice(0, 20000)).map((t) => t.norm);
  if (tokens.length === 0) return "und";
  const counts = new Map<string, number>();
  for (const t of tokens) counts.set(t, (counts.get(t) ?? 0) + 1);
  let best = "en";
  let bestScore = 0;
  for (const [lang, words] of Object.entries(STOPWORDS)) {
    let score = 0;
    for (const w of words) score += counts.get(w) ?? 0;
    if (score > bestScore) {
      bestScore = score;
      best = lang;
    }
  }
  return bestScore / tokens.length < 0.08 ? "und" : best;
}
