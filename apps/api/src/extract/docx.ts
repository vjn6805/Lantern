/** DOCX extraction: text, paragraphs, hidden runs, tracked changes and core metadata. */
import { unzipSync, strFromU8 } from "fflate";

export interface Paragraph {
  start: number;
  end: number;
  style: string | null;
  hidden: boolean;
}

export interface DocxResult {
  text: string;
  paragraphs: Paragraph[];
  hiddenText: boolean;
  metadata: Record<string, unknown>;
  warnings: string[];
}

export function decodeXmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, "&");
}

function xmlTag(xml: string, tag: string): string | null {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`);
  const m = re.exec(xml);
  return m ? decodeXmlEntities(m[1]!) : null;
}

function parseRun(runXml: string): { text: string; hidden: boolean } {
  const rPrMatch = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(runXml);
  const hidden = Boolean(rPrMatch && /<w:vanish\b/.test(rPrMatch[1]!));
  let text = "";
  const tokenRe = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>|<w:cr\b[^>]*\/>/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(runXml)) !== null) {
    if (m[1] !== undefined) text += decodeXmlEntities(m[1]);
    else if (m[0].startsWith("<w:tab")) text += "\t";
    else text += "\n";
  }
  return { text, hidden };
}

export function extractDocx(buffer: Uint8Array): DocxResult {
  const files = unzipSync(buffer);
  const documentXml = files["word/document.xml"] ? strFromU8(files["word/document.xml"]!) : null;
  if (!documentXml) throw new Error("Not a valid DOCX file: word/document.xml is missing");

  const paragraphs: Paragraph[] = [];
  let text = "";
  let hiddenText = false;
  const paraRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let pm: RegExpExecArray | null;
  const rawParagraphs: Array<{ text: string; style: string | null; hidden: boolean }> = [];
  while ((pm = paraRe.exec(documentXml)) !== null) {
    const body = pm[1]!;
    // Tracked deletions are recorded but not counted as visible text.
    const withoutDeleted = body.replace(/<w:del\b[^>]*>[\s\S]*?<\/w:del>/g, "");
    let paraText = "";
    let paraHidden = false;
    const runRe = /<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g;
    let rm: RegExpExecArray | null;
    while ((rm = runRe.exec(withoutDeleted)) !== null) {
      const run = parseRun(rm[1]!);
      if (run.text.length > 0 && run.hidden) paraHidden = true;
      paraText += run.text;
    }
    const styleMatch = /<w:pStyle\s+w:val="([^"]+)"/.exec(body);
    const numbering = /<w:numPr\b/.test(body);
    let style = styleMatch ? styleMatch[1]! : null;
    if (!style && numbering) style = "list";
    if (paraHidden && paraText.trim().length > 0) hiddenText = true;
    rawParagraphs.push({ text: paraText, style, hidden: paraHidden });
    // Table cells and paragraphs end with a newline.
    if (rawParagraphs.length > 0) text += "\n";
    const start = text.length;
    text += paraText;
    paragraphs.push({ start, end: text.length, style, hidden: paraHidden });
  }
  const normalizedText = text.replace(/\n{3,}/g, "\n\n").trim();
  // Recompute paragraph offsets after the trim/replace (best-effort: rebuild from normalized text).
  const finalParagraphs: Paragraph[] = [];
  {
    let offset = 0;
    for (const rp of rawParagraphs) {
      const cleaned = rp.text;
      const start = normalizedText.indexOf(cleaned, offset);
      if (cleaned.length === 0) continue;
      if (start === -1) continue;
      finalParagraphs.push({ start, end: start + cleaned.length, style: rp.style, hidden: rp.hidden });
      offset = start + cleaned.length;
    }
  }

  const metadata: Record<string, unknown> = {};
  const core = files["docProps/core.xml"] ? strFromU8(files["docProps/core.xml"]!) : "";
  if (core) {
    metadata.author = xmlTag(core, "dc:creator");
    metadata.lastModifiedBy = xmlTag(core, "cp:lastModifiedBy");
    metadata.title = xmlTag(core, "dc:title");
    metadata.createdAt = xmlTag(core, "dcterms:created");
    metadata.modifiedAt = xmlTag(core, "dcterms:modified");
    const rev = xmlTag(core, "cp:revision");
    metadata.revision = rev ? Number(rev) : null;
  }
  const app = files["docProps/app.xml"] ? strFromU8(files["docProps/app.xml"]!) : "";
  if (app) {
    metadata.application = xmlTag(app, "Application");
    metadata.appVersion = xmlTag(app, "AppVersion");
    metadata.wordCountReported = xmlTag(app, "Words") ? Number(xmlTag(app, "Words")) : null;
    metadata.pageCount = xmlTag(app, "Pages") ? Number(xmlTag(app, "Pages")) : null;
  }
  metadata.format = "docx";
  const warnings: string[] = [];
  if (hiddenText) warnings.push("The document contains hidden text.");
  if (/<w:ins\b/.test(documentXml)) warnings.push("The document contains tracked insertions.");
  if (paragraphs.some((p) => p.style && /heading/i.test(p.style))) metadata.hasHeadings = true;
  return { text: normalizedText, paragraphs: finalParagraphs, hiddenText, metadata, warnings };
}
