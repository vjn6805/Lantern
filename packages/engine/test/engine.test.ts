import { describe, expect, it } from "vitest";
import {
  alignSource,
  analyseAi,
  classifyMatch,
  computeScore,
  countWords,
  detectLanguage,
  findBibliographySpan,
  findQuoteSpans,
  fingerprintTokens,
  hasCitationMarker,
  resolveOverlaps,
  splitSentences,
  tokenize,
  winnow,
} from "../src/index.ts";

const SOURCE_TEXT = `
The rapid expansion of online learning platforms has transformed how universities design and deliver courses.
Instructors now combine recorded lectures, interactive exercises and continuous assessment to support students who study at a distance.
However, this shift also raises important questions about how institutions verify that the work submitted by students is their own.
A growing number of faculties therefore adopt text comparison tools that highlight passages shared with published sources.
Students benefit when these tools are paired with clear guidance about quotation, citation and academic conventions.
Teachers benefit when reports are easy to read and when scores are explained in plain language rather than presented as verdicts.
`;

describe("text utilities", () => {
  it("tokenises words with character offsets", () => {
    const text = "Hello, world! It's a test.";
    const tokens = tokenize(text);
    expect(tokens.map((t) => t.raw)).toEqual(["Hello", "world", "It's", "a", "test"]);
    expect(text.slice(tokens[0]!.start, tokens[0]!.end)).toBe("Hello");
    expect(countWords(text)).toBe(5);
  });

  it("splits sentences and keeps abbreviations intact", () => {
    const text = "Dr. Smith wrote a paper. It was published in 2020. The value was 3.14 exactly!";
    const sentences = splitSentences(text).map((s) => text.slice(s.start, s.end));
    expect(sentences.length).toBe(3);
    expect(sentences[0]).toBe("Dr. Smith wrote a paper.");
    expect(sentences[2]).toContain("3.14");
  });

  it("detects English and Spanish stop-word languages", () => {
    expect(detectLanguage(SOURCE_TEXT)).toBe("en");
    expect(detectLanguage("El aprendizaje en línea ha transformado la forma en que las universidades diseñan los cursos y las evaluaciones de los estudiantes.")).toBe("es");
  });
});

describe("winnowing guarantee", () => {
  it("shares a fingerprint for any common span of k + w - 1 tokens", () => {
    const k = 5;
    const w = 4;
    const a = tokenize("alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu");
    const b = tokenize("prefix words alpha beta gamma delta epsilon zeta eta theta iota suffix end");
    const fa = fingerprintTokens(a, k, w);
    const fb = fingerprintTokens(b, k, w);
    const hashesA = new Set(fa.map((f) => f.hash));
    const common = fb.filter((f) => hashesA.has(f.hash));
    expect(common.length).toBeGreaterThan(0);
  });

  it("winnow emits the minimum of each window (rightmost on ties)", () => {
    expect(winnow([3, 1, 2, 1, 5], 2)).toEqual([
      { hash: 1, pos: 1 },
      { hash: 1, pos: 3 },
    ]);
  });
});

describe("alignment and scoring", () => {
  const params = { k: 5, w: 4, minMatchTokens: 5, gapTolerance: 2 };
  const sourceFps = fingerprintTokens(tokenize(SOURCE_TEXT), params.k, params.w);

  it("finds a verbatim copy and computes offsets", () => {
    const query =
      "My introduction is original. " +
      "The rapid expansion of online learning platforms has transformed how universities design and deliver courses. " +
      "My conclusion is also original.";
    const qTokens = tokenize(query);
    const qFps = fingerprintTokens(qTokens, params.k, params.w);
    const segs = alignSource(qFps, sourceFps, "src-1", params);
    expect(segs.length).toBe(1);
    const seg = segs[0]!;
    // Winnowing anchors on selected fingerprints, so edges of the span can be trimmed by a few tokens.
    expect(seg.tokenCount).toBeGreaterThanOrEqual(10);
    const copied = qTokens.slice(seg.qTokenStart, seg.qTokenEnd).map((t) => t.norm).join(" ");
    expect(copied).toContain("expansion of online learning platforms has transformed");
  });

  it("finds nothing for different text", () => {
    const query = "Completely unrelated sentence about gardening, tomatoes and summer rain in the countryside.";
    const qFps = fingerprintTokens(tokenize(query), params.k, params.w);
    expect(alignSource(qFps, sourceFps, "src-1", params)).toEqual([]);
  });

  it("score is matched words divided by total words", () => {
    const score = computeScore(
      [
        { tokenCount: 10, group: "NOT_CITED_OR_QUOTED" },
        { tokenCount: 5, group: "CITED_AND_QUOTED" },
      ],
      100,
    );
    expect(score.matchedWords).toBe(15);
    expect(score.scorePct).toBe(15);
    expect(score.groupCounts.CITED_AND_QUOTED.words).toBe(5);
  });

  it("prefers longer matches and applies repository tie-breaks", () => {
    const sources = new Map([
      ["web", { id: "web", repository: "INTERNET", date: "2025-01-01" }],
      ["pub", { id: "pub", repository: "PUBLICATION", date: "2020-01-01" }],
    ]);
    const chosen = resolveOverlaps(
      [
        { sourceId: "web", qTokenStart: 0, qTokenEnd: 10, sTokenStart: 0, sTokenEnd: 10, tokenCount: 10, exactness: 1 },
        { sourceId: "pub", qTokenStart: 0, qTokenEnd: 10, sTokenStart: 5, sTokenEnd: 15, tokenCount: 10, exactness: 1 },
        { sourceId: "web", qTokenStart: 20, qTokenEnd: 35, sTokenStart: 0, sTokenEnd: 15, tokenCount: 15, exactness: 1 },
      ],
      sources,
    );
    expect(chosen.map((c) => c.sourceId)).toEqual(["pub", "web"]);
  });

  it("classifies the four match groups", () => {
    expect(classifyMatch(false, false)).toBe("NOT_CITED_OR_QUOTED");
    expect(classifyMatch(false, true)).toBe("MISSING_QUOTATIONS");
    expect(classifyMatch(true, false)).toBe("MISSING_CITATION");
    expect(classifyMatch(true, true)).toBe("CITED_AND_QUOTED");
  });
});

describe("exclusions", () => {
  it("finds curly and straight quoted spans", () => {
    const text = 'She said “this is a quotation” and then "another one" here.';
    const spans = findQuoteSpans(text);
    expect(spans.length).toBe(2);
    expect(text.slice(spans[0]!.start, spans[0]!.end)).toContain("this is a quotation");
  });

  it("finds a bibliography section and stops at the appendix", () => {
    const text = [
      "Introduction",
      "Body text with a claim (Smith, 2020).",
      "References",
      "Smith, J. (2020). A title. Journal, 1(1), 1-10.",
      "Doe, A. (2019). Another title. Press.",
      "Appendix",
      "Extra material.",
    ].join("\n");
    const span = findBibliographySpan(text);
    expect(span).not.toBeNull();
    const bib = text.slice(span!.start, span!.end);
    expect(bib).toContain("Smith, J.");
    expect(bib).not.toContain("Extra material");
  });

  it("detects citation markers near a span", () => {
    const text = "As noted earlier (Smith, 2020), the effect is strong. Other text follows here.";
    expect(hasCitationMarker(text, 0, 20)).toBe(true);
    const plain = "Completely plain sentence with no reference at all in it.";
    expect(hasCitationMarker(plain, 0, 30)).toBe(false);
  });
});

describe("AI stylometry baseline", () => {
  const humanText = Array.from({ length: 40 }, (_, i) => {
    const variants = [
      `We tried the new method on ${i + 3} samples and the results were mixed, to be honest.`,
      `Why did the second run fail? Nobody in the lab could say for sure.`,
      `The numbers moved around a lot between weeks, especially after the power cut.`,
      `A short note.`,
      `I think the main issue is that our labels were noisy, and we fixed only half of them before the deadline.`,
    ];
    return variants[i % variants.length]!;
  }).join(" ");

  const formulaicText = Array.from({ length: 40 }, (_, i) => {
    const variants = [
      `Moreover, this factor plays a crucial role in shaping the overall landscape of the phenomenon under discussion in section ${i + 1}.`,
      `Furthermore, it is important to note that a comprehensive overview reveals significant and nuanced patterns across the dataset.`,
      `Additionally, these findings underscore the pivotal nature of robust frameworks in fostering a holistic understanding.`,
      `Consequently, the evidence serves as a testament to the intricate interplay between the variables analysed here.`,
    ];
    return variants[i % variants.length]!;
  }).join(" ");

  it("abstains or skips short documents", () => {
    const result = analyseAi("This is a short document. It has very few words.", { language: "en" });
    expect(result.eligible).toBe(false);
    expect(result.reason).toBe("too_short");
    expect(result.band).toBe("not_eligible");
  });

  it("skips unsupported languages", () => {
    const result = analyseAi("word ".repeat(400), { language: "xx" });
    expect(result.eligible).toBe(false);
    expect(result.reason).toBe("unsupported_language");
  });

  it("scores formulaic uniform text higher than varied human-like text", () => {
    const human = analyseAi(humanText, { language: "en", wordCount: countWords(humanText) });
    const formulaic = analyseAi(formulaicText, { language: "en", wordCount: countWords(formulaicText) });
    expect(human.eligible).toBe(true);
    expect(formulaic.eligible).toBe(true);
    const mean = (r: typeof human) =>
      r.sentences.reduce((a, s) => a + s.score, 0) / Math.max(1, r.sentences.length);
    expect(mean(formulaic)).toBeGreaterThan(mean(human));
    expect(formulaic.overallPct === null || formulaic.overallPct >= 20).toBe(true);
    expect(human.abstained || human.overallPct === 0 || (human.overallPct ?? 0) < 50).toBe(true);
  });

  it("never flags sentences in the abstention band", () => {
    const result = analyseAi(formulaicText, { language: "en", wordCount: countWords(formulaicText) });
    if (result.abstained) {
      expect(result.overallPct).toBeNull();
      expect(result.sentences.every((s) => !s.flagged)).toBe(true);
    }
  });
});
