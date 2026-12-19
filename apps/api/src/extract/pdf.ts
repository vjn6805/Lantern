/** PDF extraction using pdfjs-dist (text layer only; no OCR). */
import { decodeXmlEntities } from "./docx.ts";

export interface PdfResult {
  text: string;
  pageCount: number;
  metadata: Record<string, unknown>;
  warnings: string[];
}

function pdfDateToIso(value: unknown): string | null {
  if (typeof value !== "string") return null;
  // PDF dates look like D:20240101120000+00'00'
  const m = /^D?:?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(value);
  if (!m) return null;
  const [, y, mo = "01", d = "01", h = "00", mi = "00", s = "00"] = m;
  return `${y}-${mo}-${d}T${h}:${mi}:${s}Z`;
}

export async function extractPdf(buffer: Uint8Array): Promise<PdfResult> {
  // @ts-ignore -- pdfjs-dist ships types for the main entry; legacy build is untyped here.
  const pdfjs: any = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const data = new Uint8Array(buffer);
  const doc = await pdfjs.getDocument({
    data,
    useSystemFonts: false,
    isEvalSupported: false,
    disableFontFace: true,
    verbosity: 0,
  }).promise;

  const pageCount: number = doc.numPages;
  const pageTexts: string[] = [];
  for (let p = 1; p <= pageCount; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    let pageText = "";
    let lastY: number | null = null;
    for (const item of content.items as Array<{ str: string; hasEOL?: boolean; transform?: number[] }>) {
      if (typeof item.str !== "string") continue;
      const y = item.transform ? item.transform[5] : null;
      if (lastY !== null && y !== null && Math.abs((y as number) - lastY) > 4) {
        pageText += "\n";
      }
      pageText += item.str;
      if (item.hasEOL) pageText += "\n";
      else pageText += " ";
      if (y !== null) lastY = y as number;
    }
    pageTexts.push(pageText.replace(/[ \t]+\n/g, "\n").replace(/[ \t]{2,}/g, " ").trim());
    page.cleanup?.();
  }
  await doc.destroy?.();

  const text = pageTexts.join("\n\n").trim();
  const metadata: Record<string, unknown> = { format: "pdf", pageCount };
  const warnings: string[] = [];
  try {
    const meta = await doc.getMetadata?.();
    const info = (meta?.info ?? {}) as Record<string, unknown>;
    if (info.Author) metadata.author = String(info.Author);
    if (info.Title) metadata.title = String(info.Title);
    if (info.Creator) metadata.application = String(info.Creator);
    if (info.Producer) metadata.producer = String(info.Producer);
    if (info.CreationDate) metadata.createdAt = pdfDateToIso(info.CreationDate);
    if (info.ModDate) metadata.modifiedAt = pdfDateToIso(info.ModDate);
  } catch {
    // metadata is optional
  }
  if (text.replace(/\s/g, "").length === 0) {
    warnings.push("No text layer was found. The PDF may be a scanned image.");
  }
  return { text, pageCount, metadata, warnings };
}

/** Decode entities in metadata strings coming from PDFs (no-op for plain text). */
export function cleanPdfString(s: string | null | undefined): string | null {
  return s ? decodeXmlEntities(s).trim() || null : null;
}
