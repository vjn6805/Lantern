/**
 * Linguistic AI-likeness signal — deterministic stylometry baseline.
 *
 * IMPORTANT: This is NOT a validated transformer classifier. It is an open,
 * transparent feature model over sentence windows. It must never be presented
 * as proof of authorship. The report UI and API label it as an estimate.
 *
 * Method (mirrors the documented windowing structure at a high level):
 *   1. Split qualifying prose into sentences.
 *   2. Build overlapping windows of 6 sentences (stride 1).
 *   3. Score each window 0..1 from interpretable stylometric features.
 *   4. Sentence score = mean of window scores covering the sentence.
 *   5. Flag a sentence when score >= sentenceThreshold.
 *   6. If share of flagged sentences is 0 → 0% (no flags); 1–19% → abstain
 *      (report "low" band, no percentage, no highlights); >= 20% → overall %.
 */
import { splitSentences, tokenize } from "./text.ts";

export const AI_MODEL_VERSION = "lantern-stylometry-0.1";

export const AI_SUPPORTED_LANGUAGES = ["en", "es", "de", "fr", "nl", "tr", "pt", "it"];

export interface AiParams {
  windowSentences: number;
  stride: number;
  sentenceThreshold: number;
  /** Document share of flagged sentences needed to display a percentage. */
  displayThreshold: number;
  minWords: number;
  maxWords: number;
}

export const DEFAULT_AI_PARAMS: AiParams = {
  windowSentences: 6,
  stride: 1,
  sentenceThreshold: 0.68,
  displayThreshold: 0.2,
  minWords: 300,
  maxWords: 30000,
};

export interface AiSentence {
  index: number;
  start: number;
  end: number;
  text: string;
  score: number;
  flagged: boolean;
}

export interface AiAnalysis {
  modelVersion: string;
  eligible: boolean;
  reason: string | null;
  language: string | null;
  totalSentences: number;
  flaggedSentences: number;
  /** 0–100 when displayed; null when abstained or not eligible. */
  overallPct: number | null;
  abstained: boolean;
  /** "none" | "low" | "detected" | "not_eligible" */
  band: "none" | "low" | "detected" | "not_eligible";
  sentences: AiSentence[];
  limitations: string[];
}

const AI_LEXICON = [
  "moreover", "furthermore", "additionally", "consequently", "nevertheless", "nonetheless",
  "notably", "importantly", "significantly", "ultimately", "overall", "in conclusion",
  "in summary", "it is important to note", "it is worth noting", "plays a crucial role",
  "plays a vital role", "plays a pivotal role", "delve into", "delves into", "delving into",
  "a nuanced", "nuanced understanding", "multifaceted", "tapestry", "underscores", "underscore",
  "pivotal", "robust", "comprehensive overview", "in today's rapidly evolving", "ever-evolving",
  "leverage", "leveraging", "foster", "fostering", "holistic", "seamless", "seamlessly",
  "paramount", "intricate", "intricacies", "testament to", "navigating the", "landscape of",
  "realm of", "crucial", "vital", "myriad", "profound", "substantial", "facilitate",
  "not only", "but also", "serves as a", "stands as a", "wide range of", "key role",
];

const CONNECTIVE_STARTS = [
  "however", "moreover", "furthermore", "additionally", "consequently", "nevertheless",
  "nonetheless", "notably", "importantly", "ultimately", "overall", "in conclusion",
  "in summary", "firstly", "secondly", "thirdly", "finally", "indeed", "therefore",
  "thus", "meanwhile", "similarly", "conversely",
];

const FUNCTION_WORDS = new Set([
  "the", "of", "and", "to", "in", "a", "is", "that", "for", "it", "as", "was", "with",
  "be", "by", "on", "not", "he", "this", "are", "or", "his", "from", "at", "which", "but",
  "have", "an", "had", "they", "you", "were", "their", "one", "all", "we", "can", "her",
  "has", "there", "been", "if", "more", "when", "will", "would", "who", "so", "no",
]);

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

function stddev(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

interface SentenceFeatures {
  tokens: string[];
  length: number;
  lexiconDensity: number;
  connectiveStart: number;
  commaDensity: number;
  functionRatio: number;
  typeTokenRatio: number;
  longWordRatio: number;
  emDash: number;
}

export function extractSentenceFeatures(sentence: string): SentenceFeatures {
  const toks = tokenize(sentence);
  const words = toks.map((t) => t.norm);
  const length = words.length;
  const lower = sentence.toLowerCase();
  let lexiconHits = 0;
  for (const phrase of AI_LEXICON) {
    if (lower.includes(phrase)) lexiconHits += 1;
  }
  const firstWord = (words[0] ?? "").replace(/[^a-z]/g, "");
  const commas = (sentence.match(/,/g) ?? []).length;
  const emDashes = (sentence.match(/[—–]/g) ?? []).length;
  let functionCount = 0;
  let longWords = 0;
  const unique = new Set<string>();
  for (const w of words) {
    if (FUNCTION_WORDS.has(w)) functionCount += 1;
    if (w.length >= 8) longWords += 1;
    unique.add(w);
  }
  return {
    tokens: words,
    length,
    lexiconDensity: length > 0 ? (lexiconHits / length) * 100 : 0,
    connectiveStart: CONNECTIVE_STARTS.includes(firstWord) ? 1 : 0,
    commaDensity: length > 0 ? commas / length : 0,
    functionRatio: length > 0 ? functionCount / length : 0,
    typeTokenRatio: length > 0 ? unique.size / length : 0,
    longWordRatio: length > 0 ? longWords / length : 0,
    emDash: emDashes,
  };
}

/** Score a window of sentences. Returns 0..1. */
export function scoreWindow(feats: SentenceFeatures[]): number {
  const lens = feats.map((f) => f.length).filter((n) => n > 0);
  if (lens.length === 0) return 0.5;
  const meanLen = lens.reduce((a, b) => a + b, 0) / lens.length;
  const sdLen = stddev(lens);
  const cv = meanLen > 0 ? sdLen / meanLen : 0; // coefficient of variation
  // AI-style text tends to have uniform sentence lengths.
  const uniformity = clamp01(1 - cv / 0.55);
  const lexicon = clamp01(
    feats.reduce((a, f) => a + f.lexiconDensity, 0) / feats.length / 1.6,
  );
  const connective = clamp01(feats.reduce((a, f) => a + f.connectiveStart, 0) / feats.length / 0.35);
  const punctuationUniformity = clamp01(
    1 - stddev(feats.map((f) => f.commaDensity)) / 0.05,
  );
  const functionRatio = feats.reduce((a, f) => a + f.functionRatio, 0) / feats.length;
  const functionScore = clamp01((functionRatio - 0.3) / 0.2);
  const formalWords = clamp01(
    feats.reduce((a, f) => a + f.longWordRatio, 0) / feats.length / 0.45,
  );
  const dash = clamp01(feats.reduce((a, f) => a + f.emDash, 0) / feats.length);
  const diversity = feats.reduce((a, f) => a + f.typeTokenRatio, 0) / feats.length;
  // Very high or very low diversity both look unusual; machine-like mid-high uniform diversity scores up.
  const diversityScore = clamp01(1 - Math.abs(diversity - 0.62) / 0.3);
  // Interpretable linear model (weights sum to 1 in magnitude; documented in the model card).
  const z =
    -3.1 +
    2.6 * uniformity +
    2.2 * lexicon +
    1.5 * connective +
    0.9 * punctuationUniformity +
    0.8 * functionScore +
    0.7 * formalWords +
    0.5 * dash +
    0.7 * diversityScore;
  return clamp01(sigmoid(z));
}

const NON_PROSE_RE = /^(figure|fig\.|table|source:|note:|retrieved from|http|https|www\.|doi)/i;

export function analyseAi(
  text: string,
  opts: Partial<AiParams> & { language?: string | null; wordCount?: number } = {},
): AiAnalysis {
  const params = { ...DEFAULT_AI_PARAMS, ...opts };
  const limitations = [
    "This signal estimates statistical style patterns only. It does not prove who wrote a text.",
    "It is an open stylometry baseline, not a validated detector. Treat it as a prompt for human review.",
    "Formulaic or highly structured human writing can score high. Edited or paraphrased machine text can score low.",
  ];
  const words = opts.wordCount ?? tokenize(text).length;
  const lang = opts.language ?? null;
  if (words < params.minWords) {
    return notEligible("too_short", lang, limitations);
  }
  if (words > params.maxWords) {
    return notEligible("too_long", lang, limitations);
  }
  if (lang && !AI_SUPPORTED_LANGUAGES.includes(lang)) {
    return notEligible("unsupported_language", lang, limitations);
  }

  const spans = splitSentences(text);
  // Keep qualifying prose sentences (at least 4 words, not headings/tables/URLs).
  const qualifying: Array<{ start: number; end: number; text: string; feats: SentenceFeatures }> = [];
  for (const sp of spans) {
    const raw = text.slice(sp.start, sp.end);
    if (NON_PROSE_RE.test(raw.trim())) continue;
    const trimmed = raw.trim();
    if (trimmed.length < 12 || trimmed.split(/\s+/).length < 5) continue;
    const feats = extractSentenceFeatures(raw);
    if (feats.length < 5) continue;
    qualifying.push({ start: sp.start, end: sp.end, text: raw, feats });
  }
  if (qualifying.length < params.windowSentences) {
    return notEligible("too_few_sentences", lang, limitations);
  }

  const n = qualifying.length;
  const W = params.windowSentences;
  const windowScores: number[] = [];
  for (let i = 0; i + W <= n; i += params.stride) {
    windowScores.push(scoreWindow(qualifying.slice(i, i + W).map((q) => q.feats)));
  }
  // Sentence score = mean of window scores that cover the sentence.
  const sums = new Array<number>(n).fill(0);
  const counts = new Array<number>(n).fill(0);
  let wi = 0;
  for (let i = 0; i + W <= n; i += params.stride, wi++) {
    const ws = windowScores[wi]!;
    for (let j = i; j < i + W; j++) {
      sums[j]! += ws;
      counts[j]! += 1;
    }
  }
  const sentences: AiSentence[] = qualifying.map((q, idx) => {
    const score = counts[idx]! > 0 ? sums[idx]! / counts[idx]! : 0;
    return {
      index: idx,
      start: q.start,
      end: q.end,
      text: q.text,
      score: Math.round(score * 1000) / 1000,
      flagged: score >= params.sentenceThreshold,
    };
  });
  const flagged = sentences.filter((s) => s.flagged).length;
  const share = flagged / n;
  if (flagged === 0) {
    return {
      modelVersion: AI_MODEL_VERSION,
      eligible: true,
      reason: null,
      language: lang,
      totalSentences: n,
      flaggedSentences: 0,
      overallPct: 0,
      abstained: false,
      band: "none",
      sentences,
      limitations,
    };
  }
  if (share < params.displayThreshold) {
    return {
      modelVersion: AI_MODEL_VERSION,
      eligible: true,
      reason: "low_share_abstained",
      language: lang,
      totalSentences: n,
      flaggedSentences: flagged,
      overallPct: null,
      abstained: true,
      band: "low",
      // Do not expose sentence flags in the abstention band.
      sentences: sentences.map((s) => ({ ...s, flagged: false })),
      limitations,
    };
  }
  return {
    modelVersion: AI_MODEL_VERSION,
    eligible: true,
    reason: null,
    language: lang,
    totalSentences: n,
    flaggedSentences: flagged,
    overallPct: Math.round(share * 100),
    abstained: false,
    band: "detected",
    sentences,
    limitations,
  };
}

function notEligible(reason: string, language: string | null, limitations: string[]): AiAnalysis {
  return {
    modelVersion: AI_MODEL_VERSION,
    eligible: false,
    reason,
    language,
    totalSentences: 0,
    flaggedSentences: 0,
    overallPct: null,
    abstained: false,
    band: "not_eligible",
    sentences: [],
    limitations,
  };
}
