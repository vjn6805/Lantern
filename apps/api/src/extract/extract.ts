/** Unified document extraction: dispatches by file type and returns text + structure + metadata. */
import path from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { extractDocx, decodeXmlEntities } from "./docx.ts";
import { extractPdf } from "./pdf.ts";

export interface ExtractedDocument {
  format: string;
  text: string;
  metadata: Record<string, unknown>;
  structure: {
    paragraphs?: Array<{ start: number; end: number; style?: string | null; hidden?: boolean }>;
    pageCount?: number;
  };
  warnings: string[];
}

export class ExtractionError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const SUPPORTED_EXTENSIONS = [
  ".docx",
  ".pdf",
  ".txt",
  ".rtf",
  ".html",
  ".htm",
  ".md",
  ".pptx",
  ".odt",
];

function stripRtf(input: string): string {
  let out = "";
  let depth = 0;
  let i = 0;
  let skipGroup = false;
  while (i < input.length) {
    const ch = input[i]!;
    if (ch === "{") {
      depth += 1;
      i += 1;
      if (input.startsWith("{\\*", i - 1)) skipGroup = true;
      continue;
    }
    if (ch === "}") {
      depth -= 1;
      if (depth <= 0) skipGroup = false;
      i += 1;
      continue;
    }
    if (ch === "\\") {
      const rest = input.slice(i + 1);
      const m = /^([a-z]+)(-?\d+)? ?/i.exec(rest);
      if (m) {
        const word = m[1]!.toLowerCase();
        i += 1 + m[0].length;
        if (word === "par" || word === "line") out += "\n";
        else if (word === "tab") out += "\t";
        else if (word === "u") {
          const code = Number(m[2] ?? 0);
          if (code > 0) out += String.fromCharCode(code > 32767 ? code - 65536 : code);
        } else if (["fonttbl", "colortbl", "stylesheet", "info", "pict", "object"].includes(word)) {
          skipGroup = true;
        }
        continue;
      }
      // Escaped character like \{ \} \\
      if (rest.length > 0) {
        const next = rest[0]!;
        if (next === "'") {
          const hex = rest.slice(1, 3);
          out += String.fromCharCode(parseInt(hex, 16));
          i += 4;
          continue;
        }
        if (next === "*") {
          skipGroup = true;
          i += 2;
          continue;
        }
        if (next === "\n" || next === "\r") {
          out += "\n";
          i += 2;
          continue;
        }
        if (!skipGroup) out += next === "~" ? "\u00a0" : next;
        i += 2;
        continue;
      }
    }
    if (!skipGroup && ch !== "\r") out += ch;
    i += 1;
  }
  return out.replace(/\n{3,}/g, "\n\n").trim();
}

function stripHtml(input: string): { text: string; title: string | null } {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(input);
  const body = input
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<(?:br|\/p|\/div|\/h[1-6]|\/li|\/tr)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return {
    text: decodeXmlEntities(body).replace(/[ \t]{2,}/g, " ").replace(/\n\s*\n\s*\n/g, "\n\n").trim(),
    title: titleMatch ? decodeXmlEntities(titleMatch[1]!).trim() : null,
  };
}

function extractPptx(buffer: Uint8Array): { text: string; metadata: Record<string, unknown>; warnings: string[] } {
  const files = unzipSync(buffer);
  const slideNames = Object.keys(files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => {
      const na = Number(/slide(\d+)/.exec(a)?.[1] ?? 0);
      const nb = Number(/slide(\d+)/.exec(b)?.[1] ?? 0);
      return na - nb;
    });
  const parts: string[] = [];
  for (const name of slideNames) {
    const xml = strFromU8(files[name]!);
    const texts: string[] = [];
    const re = /<a:t>([\s\S]*?)<\/a:t>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(xml)) !== null) texts.push(decodeXmlEntities(m[1]!));
    parts.push(texts.join(" "));
  }
  const metadata: Record<string, unknown> = { format: "pptx", slideCount: slideNames.length, pageCount: slideNames.length };
  const core = files["docProps/core.xml"] ? strFromU8(files["docProps/core.xml"]!) : "";
  if (core) {
    const author = /<dc:creator>([\s\S]*?)<\/dc:creator>/.exec(core);
    const last = /<cp:lastModifiedBy>([\s\S]*?)<\/cp:lastModifiedBy>/.exec(core);
    if (author) metadata.author = decodeXmlEntities(author[1]!);
    if (last) metadata.lastModifiedBy = decodeXmlEntities(last[1]!);
  }
  return { text: parts.filter(Boolean).join("\n\n").trim(), metadata, warnings: [] };
}

function extractOdt(buffer: Uint8Array): { text: string; metadata: Record<string, unknown> } {
  const files = unzipSync(buffer);
  const content = files["content.xml"] ? strFromU8(files["content.xml"]!) : "";
  const meta = files["meta.xml"] ? strFromU8(files["meta.xml"]!) : "";
  const paragraphs: string[] = [];
  const re = /<text:p\b[^>]*>([\s\S]*?)<\/text:p>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    const raw = m[1]!.replace(/<text:s[^>]*\/>/g, " ").replace(/<[^>]+>/g, "");
    paragraphs.push(decodeXmlEntities(raw).trim());
  }
  const metadata: Record<string, unknown> = { format: "odt" };
  if (meta) {
    const creator = /<dc:creator>([\s\S]*?)<\/dc:creator>/.exec(meta);
    if (creator) metadata.author = decodeXmlEntities(creator[1]!);
  }
  return { text: paragraphs.filter(Boolean).join("\n"), metadata };
}

function normalizeWhitespace(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\u0000/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export const AI_ELIGIBLE_FORMATS = ["docx", "pdf", "txt", "rtf"];

export async function extractDocument(
  filename: string,
  buffer: Uint8Array,
  mimeType?: string,
): Promise<ExtractedDocument> {
  const ext = path.extname(filename).toLowerCase();
  const format = ext.replace(/^\./, "") || "txt";
  switch (ext) {
    case ".docx": {
      let result;
      try {
        result = extractDocx(buffer);
      } catch (err) {
        throw new ExtractionError("invalid_document", `The DOCX file could not be read: ${(err as Error).message}`);
      }
      const text = normalizeWhitespace(result.text);
      return {
        format: "docx",
        text,
        metadata: result.metadata,
        structure: { paragraphs: result.paragraphs },
        warnings: result.warnings,
      };
    }
    case ".pdf": {
      try {
        const result = await extractPdf(buffer);
        const text = normalizeWhitespace(result.text);
        return {
          format: "pdf",
          text,
          metadata: result.metadata,
          structure: { pageCount: result.pageCount },
          warnings: result.warnings,
        };
      } catch (err) {
        throw new ExtractionError("invalid_document", `The PDF file could not be read: ${(err as Error).message}`);
      }
    }
    case ".txt":
    case ".md": {
      const text = normalizeWhitespace(new TextDecoder("utf-8", { fatal: false }).decode(buffer));
      return {
        format: format === "md" ? "txt" : format,
        text,
        metadata: { format: format === "md" ? "txt" : format, sourceExtension: ext },
        structure: {},
        warnings: [],
      };
    }
    case ".rtf": {
      const raw = new TextDecoder("latin1").decode(buffer);
      const text = normalizeWhitespace(stripRtf(raw));
      return { format: "rtf", text, metadata: { format: "rtf" }, structure: {}, warnings: [] };
    }
    case ".html":
    case ".htm": {
      const raw = new TextDecoder("utf-8", { fatal: false }).decode(buffer);
      const { text, title } = stripHtml(raw);
      return {
        format: "html",
        text: normalizeWhitespace(text),
        metadata: { format: "html", title },
        structure: {},
        warnings: [],
      };
    }
    case ".pptx": {
      try {
        const result = extractPptx(buffer);
        return {
          format: "pptx",
          text: normalizeWhitespace(result.text),
          metadata: result.metadata,
          structure: { pageCount: Number(result.metadata.pageCount ?? 0) },
          warnings: result.warnings,
        };
      } catch (err) {
        throw new ExtractionError("invalid_document", `The PPTX file could not be read: ${(err as Error).message}`);
      }
    }
    case ".odt": {
      try {
        const result = extractOdt(buffer);
        return { format: "odt", text: normalizeWhitespace(result.text), metadata: result.metadata, structure: {}, warnings: [] };
      } catch (err) {
        throw new ExtractionError("invalid_document", `The ODT file could not be read: ${(err as Error).message}`);
      }
    }
    default:
      throw new ExtractionError(
        "unsupported_type",
        `File type "${ext || mimeType || "unknown"}" is not supported for text extraction. Accepted: ${SUPPORTED_EXTENSIONS.join(", ")}`,
      );
  }
}
