import { describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import PDFDocument from "pdfkit";
import { extractDocument, ExtractionError } from "../src/extract/extract.ts";
import { buildMetadataFlags } from "../src/services/submissions.ts";

function makeDocx(paragraphs: string[], opts: { hidden?: string } = {}): Uint8Array {
  const p = (text: string, extra = "") => `<w:p><w:pPr><w:pStyle w:val="Normal"/></w:pPr><w:r>${extra}<w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
  const hidden = opts.hidden
    ? `<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>${opts.hidden}</w:t></w:r></w:p>`
    : "";
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs
    .map((t) => p(t))
    .join("")}${hidden}</w:body></w:document>`;
  const core = `<?xml version="1.0" encoding="UTF-8"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/">
<dc:creator>Alex Writer</dc:creator><cp:lastModifiedBy>Alex Writer</cp:lastModifiedBy><cp:revision>3</cp:revision>
<dcterms:created>2026-01-01T10:00:00Z</dcterms:created><dcterms:modified>2026-01-05T12:00:00Z</dcterms:modified></cp:coreProperties>`;
  const app = `<?xml version="1.0" encoding="UTF-8"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Office Word</Application><Pages>2</Pages><Words>40</Words></Properties>`;
  return zipSync({
    "[Content_Types].xml": strToU8(`<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>`),
    "word/document.xml": strToU8(documentXml),
    "docProps/core.xml": strToU8(core),
    "docProps/app.xml": strToU8(app),
  });
}

async function makePdf(text: string): Promise<Uint8Array> {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: "A4", margin: 50 });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(new Uint8Array(Buffer.concat(chunks))));
    doc.fontSize(12).text(text);
    doc.end();
  });
}

describe("document extraction", () => {
  it("extracts DOCX text, paragraphs and metadata", async () => {
    const buf = makeDocx(["First paragraph about libraries.", "Second paragraph about citations."]);
    const res = await extractDocument("essay.docx", buf);
    expect(res.format).toBe("docx");
    expect(res.text).toContain("First paragraph about libraries.");
    expect(res.text).toContain("Second paragraph about citations.");
    expect(res.structure.paragraphs?.length).toBe(2);
    const p = res.structure.paragraphs![0]!;
    expect(res.text.slice(p.start, p.end)).toBe("First paragraph about libraries.");
    expect(res.metadata.author).toBe("Alex Writer");
    expect(res.metadata.lastModifiedBy).toBe("Alex Writer");
    expect(res.metadata.application).toBe("Microsoft Office Word");
    expect(res.metadata.revision).toBe(3);
    expect(res.warnings).toEqual([]);
  });

  it("detects hidden text in DOCX", async () => {
    const buf = makeDocx(["Visible paragraph."], { hidden: "This text is hidden." });
    const res = await extractDocument("essay.docx", buf);
    expect(res.text).toContain("This text is hidden.");
    expect(res.warnings.join(" ")).toContain("hidden text");
    const flags = buildMetadataFlags(res, "Alex Writer");
    expect(flags.some((f) => f.kind === "hidden_text")).toBe(true);
    expect(flags.some((f) => f.kind === "author_mismatch")).toBe(false);
    const flagsOther = buildMetadataFlags(res, "Someone Else");
    expect(flagsOther.some((f) => f.kind === "author_mismatch")).toBe(true);
  });

  it("extracts a PDF text layer", async () => {
    const buf = await makePdf("Digital libraries change how students find sources for their essays. Citation practice matters.");
    const res = await extractDocument("paper.pdf", buf);
    expect(res.format).toBe("pdf");
    expect(res.text).toContain("Digital libraries change how students");
    expect(res.structure.pageCount).toBe(1);
    expect(res.metadata.format).toBe("pdf");
  });

  it("extracts plain text, RTF and HTML", async () => {
    const txt = await extractDocument("notes.txt", new TextEncoder().encode("Plain text with several words to read."));
    expect(txt.text).toBe("Plain text with several words to read.");
    const rtf = await extractDocument("notes.rtf", new TextEncoder().encode("{\\rtf1\\ansi Hello \\b bold\\b0  world\\par Second line}"));
    expect(rtf.text).toContain("Hello");
    expect(rtf.text).toContain("world");
    expect(rtf.text).toContain("Second line");
    const html = await extractDocument("page.html", new TextEncoder().encode("<html><head><title>Page</title><style>p{}</style></head><body><h1>Heading</h1><p>Body text &amp; more.</p></body></html>"));
    expect(html.text).toContain("Heading");
    expect(html.text).toContain("Body text & more.");
    expect(html.metadata.title).toBe("Page");
  });

  it("rejects unsupported types and corrupt files with typed errors", async () => {
    await expect(extractDocument("x.exe", new Uint8Array([1, 2, 3]))).rejects.toBeInstanceOf(ExtractionError);
    await expect(extractDocument("broken.pdf", new Uint8Array([1, 2, 3]))).rejects.toMatchObject({ code: "invalid_document" });
  });
});
