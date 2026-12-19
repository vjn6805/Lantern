/** Report exports: JSON, CSV and PDF. */
import PDFDocument from "pdfkit";
import type { ReportView } from "./similarity.ts";

export function reportToJson(view: ReportView, text: string, ai: unknown): string {
  return JSON.stringify(
    {
      schema: "lantern.report.v1",
      generated_at: new Date().toISOString(),
      score: view.score,
      report: view.report,
      submission: { ...view.submission, text },
      matches: view.matches,
      sources: view.sources,
      coverage: view.coverage,
      ai_report: ai,
      disclaimer:
        "The similarity percentage is the share of words that match indexed sources. It is not a finding of plagiarism. Exclusions and source coverage affect the score.",
    },
    null,
    2,
  );
}

function csvEscape(value: unknown): string {
  const s = value === null || value === undefined ? "" : String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function reportToCsv(view: ReportView, text: string, ai: unknown): string {
  const rows: string[][] = [];
  rows.push(["section", "field", "value"]);
  rows.push(["summary", "submission_title", view.submission.title]);
  rows.push(["summary", "similarity_pct", String(view.score.pct)]);
  rows.push(["summary", "matched_words", String(view.score.matchedWords)]);
  rows.push(["summary", "total_words", String(view.score.totalWords)]);
  rows.push(["summary", "engine_version", view.report.engineVersion ?? ""]);
  rows.push(["summary", "exclude_quotes", String(view.report.settings.excludeQuotes)]);
  rows.push(["summary", "exclude_bibliography", String(view.report.settings.excludeBibliography)]);
  rows.push(["summary", "small_match_words", String(view.report.settings.smallMatchWords)]);
  const aiPct = (ai as { overallPct?: number | null; band?: string } | null)?.overallPct;
  rows.push(["ai_signal", "band", String((ai as { band?: string } | null)?.band ?? "not_available")]);
  rows.push(["ai_signal", "overall_pct", aiPct === null || aiPct === undefined ? "" : String(aiPct)]);
  rows.push(["section", "source_title", "source_url", "repository", "group", "words", "match_start", "match_end", "excerpt"]);
  for (const m of view.matches) {
    rows.push([
      "match",
      m.source.title,
      m.source.url ?? "",
      m.source.repository,
      m.groupLabel,
      String(m.words),
      String(m.start),
      String(m.end),
      text.slice(m.start, Math.min(m.end, m.start + 200)).replace(/\s+/g, " "),
    ]);
  }
  return rows.map((r) => r.map(csvEscape).join(",")).join("\r\n");
}

/** Text-based PDF summary report with score, groups, sources and match excerpts. */
export async function reportToPdf(view: ReportView, text: string, ai: unknown): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: "A4", margin: 52, info: { Title: `Lantern report — ${view.submission.title}`, Author: "Lantern" } });
      const chunks: Buffer[] = [];
      doc.on("data", (c: Buffer) => chunks.push(c));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);

      const width = doc.page.width - 104;
      doc.font("Helvetica-Bold").fontSize(20).fillColor("#14172b").text("Lantern originality report");
      doc.moveDown(0.3);
      doc.font("Helvetica").fontSize(10).fillColor("#5b6078").text(`Submission: ${view.submission.title}`);
      doc.text(`Report revision ${view.report.revision} · generated ${new Date().toISOString().slice(0, 10)} · engine ${view.report.engineVersion ?? "n/a"}`);
      doc.moveDown(1);

      doc.fillColor("#14172b").font("Helvetica-Bold").fontSize(38).text(`${view.score.pct}%`);
      doc.font("Helvetica").fontSize(10).fillColor("#5b6078").text("Overall similarity: matched words divided by total words after exclusions");
      doc.text(`${view.score.matchedWords} of ${view.score.totalWords} words match indexed sources · ${view.score.includedMatches} of ${view.score.totalMatches} matches included`);
      doc.moveDown(0.8);

      doc.fillColor("#14172b").font("Helvetica-Bold").fontSize(12).text("Match groups (heuristic)");
      doc.font("Helvetica").fontSize(10).fillColor("#33384f");
      for (const g of view.score.groups) {
        doc.text(`• ${g.label}: ${g.matches} match(es), ${g.words} word(s) (${g.pct}%)`);
      }
      doc.moveDown(0.8);

      doc.fillColor("#14172b").font("Helvetica-Bold").fontSize(12).text("Sources");
      doc.font("Helvetica").fontSize(9).fillColor("#33384f");
      if (view.sources.length === 0) doc.text("No matching sources were found in the indexed corpus.");
      view.sources.forEach((s, i) => {
        doc.text(`${i + 1}. ${s.title} — ${s.repository}${s.url ? ` — ${s.url}` : ""}`);
        doc.fillColor("#5b6078").text(`    ${s.words} matched word(s) (${s.pct}%) across ${s.matches} match(es)${s.authors ? ` · ${s.authors}` : ""}${s.license ? ` · ${s.license}` : ""}`);
        doc.fillColor("#33384f");
        doc.moveDown(0.2);
      });
      doc.moveDown(0.8);

      if (ai && typeof ai === "object") {
        const a = ai as { band?: string; overallPct?: number | null; modelVersion?: string; abstained?: boolean; flaggedSentences?: number; totalSentences?: number };
        doc.fillColor("#14172b").font("Helvetica-Bold").fontSize(12).text("AI-likeness signal (separate analysis, experimental)");
        doc.font("Helvetica").fontSize(9).fillColor("#33384f");
        const line = a.abstained || a.band === "low"
          ? "Low signal: below the display threshold, so no percentage and no sentence highlights are shown."
          : a.band === "not_eligible"
            ? "Not processed: the submission did not meet the eligibility rules."
            : `Overall estimate: ${a.overallPct ?? 0}% of qualifying sentences (${a.flaggedSentences ?? 0} of ${a.totalSentences ?? 0}).`;
        doc.text(line);
        doc.fillColor("#5b6078").text(`Model: ${a.modelVersion ?? "n/a"}. This estimate does not prove who wrote the text. Use it only as a starting point for review.`);
        doc.moveDown(0.8);
      }

      doc.addPage();
      doc.fillColor("#14172b").font("Helvetica-Bold").fontSize(13).text("Matches");
      doc.moveDown(0.4);
      const matches = view.matches.slice(0, 80);
      doc.font("Helvetica").fontSize(9);
      if (matches.length === 0) doc.text("No matches after exclusions.");
      for (const m of matches) {
        const excerpt = text.slice(m.start, Math.min(m.end, m.start + 320)).replace(/\s+/g, " ");
        doc.fillColor("#14172b").font("Helvetica-Bold").text(`${m.source.title} (${m.source.repository})`);
        doc.font("Helvetica").fillColor("#33384f").text(`${m.words} words · ${m.groupLabel} · characters ${m.start}–${m.end}`);
        doc.fillColor("#5b6078").text(`"${excerpt}${m.end - m.start > 320 ? "…" : ""}"`);
        doc.moveDown(0.35);
      }
      if (view.matches.length > 80) doc.text(`… and ${view.matches.length - 80} more matches. Export JSON or CSV for the full list.`);

      doc.moveDown(1);
      doc.font("Helvetica").fontSize(8).fillColor("#5b6078").text(
        view.coverage.note,
        { width },
      );
      doc.text("This report is a similarity and style signal, not a verdict. Interpret it with the author and the assignment context.", { width });
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
