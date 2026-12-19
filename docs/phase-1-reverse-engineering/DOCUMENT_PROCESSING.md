# Document Processing — Upload, Parsing and Pipeline

> Phase 1 · Evidence tags: **VERIFIED / INFERRED / UNKNOWN** · Sources by ID in [SOURCE_REFERENCES.md](SOURCE_REFERENCES.md).
> Diagram: `diagrams/02-submission-processing-flow.mmd`.

## 1. Submission channels (VERIFIED)

| Channel | What happens | Source |
|---------|--------------|--------|
| Turnitin assignment (via LMS LTI or native) | File upload or text paste; EULA if required; submission stored per assignment settings | G57, G81, D05 |
| LMS plugin (Moodle Direct V2 / plagiarism plugin) | Student uploads through Moodle; Turnitin processes and returns similarity | G84, G85 |
| Folder upload (Similarity/SimCheck/iThenticate) | Batch upload; ZIP files allowed on the website (up to 1 GB, 1,000 files); not via TCA | G22 |
| TCA API | Create submission (metadata) → upload file → wait → report | D01, D06, D12 |
| Clarity editor | In-browser composition; document + writing-process events | G74, S01 |
| Draft Coach | Checks inside Google Docs / Word Online; not stored | G70 |

## 2. Accepted file types and limits (VERIFIED)

### Similarity-checkable files (student/instructor assignment with "only similarity-checkable files")
- Size < 100 MB; < 800 pages; ≥ 20 words of extractable text.
- Types: Microsoft Word (.doc, .docx), Corel WordPerfect, HTML, plain text (.txt), Rich Text Format (.rtf), PDF, OpenOffice (.odt), Hangul (.hwp, .hwpx), PowerPoint (.pptx), Google Docs via Google Drive.
- Folder upload additionally lists Excel (.xls/.xlsx), PowerPoint (.ppt/.pptx) with each slide counted as a page.
- Not accepted for similarity: PDF image files, forms/portfolios, files without extractable text (scanned documents unless OCR applied), multi-file documents, PostScript (explicitly excluded when "any file type"). (G20, G21, G22, G24)

### "Allow any file type" assignments
- Any file < 100 MB and < 800 pages that is not PostScript. (G20)

### AI Writing Report
- <.docx, .pdf, .txt, .rtf> only; < 100 MB; 300–30,000 words of long-form prose; supported language. (G32)

### Submission titles / file names
- Certain Unicode characters may be rejected or sanitised. (G20)

## 3. Text extraction behaviour (VERIFIED)

| Format | Turnitin behaviour (documented) |
|--------|--------------------------------|
| .doc / .docx | Word count taken from Microsoft Word's own count; formatting and **hidden text** are parsed; metadata extracted for Document Details/Authorship |
| .pdf | Word count computed by Turnitin's text-extraction system on the **visible text layer**; hidden text, scanned image text (unless OCR is applied) and complex layout elements (columns, tables) may be omitted; metadata author and paper size extracted |
| .txt | Counted by Turnitin extraction; minimal discrepancies |
| Others | Extracted text used; PPTX each slide = page; each file in a ZIP processed if supported |
| CJK | Often counts characters as individual words; punctuation/spacing cause differences |
| Thai / Arabic / others | Internal parsing logic causes variation vs. word processors |

Sources: G23, G11, G12, G22.

Consequences (VERIFIED statements): image-only PDFs fail with "must contain 20 words or more" (G24); hidden text and unusual formatting are parsed and surfaced as Flags in the report; word-count differences between Word and Turnitin are expected and format-dependent.

## 4. Parsed metadata (VERIFIED fields, G11, G12, G50–G53)

From Document Details / Authorship Report:
- Author name (.docx/.pdf; in .docx it is the licence holder name)
- Last modified by (.docx only)
- Page size category: US Letter / A4 / Other / Multiple
- Editing software and version
- File name, submission timestamp
- Creation / last-modified dates, editing time, revision count (Authorship list)
- Hidden text, replaced characters, unusual fonts/colours (e.g., white text), text as graphics
- Spelling variant (US / UK)
- Language
- Template-like phrases associated with contract-cheating sites (independent summary of Document Details; treat template-phrase matching detail as vendor-described)

In Clarity, "Writing Process Data" additionally includes keystrokes, deletions, mouse clicks, session timing, editing actions, AI chat activity and pasted text blocks. (S01, G74, G76)

## 5. Processing pipeline (VERIFIED stages, INFERRED implementation)

```
upload / paste / LTI submission
  │
  ├─ 1. Receive & validate
  │     authn/authz (LTI launch, session, API key)
  │     EULA acceptance check (versioned)
  │     size ≤ 100 MB, pages ≤ 800 (type-dependent), extension allow-list
  │     file-name sanitation, malware scan (INFERRED)
  │     dedupe check (SHA-256 of original + extracted text)
  │
  ├─ 2. Persist original
  │     object storage bucket keyed by tenant/submission; immutable
  │     checksum recorded; audit event
  │
  ├─ 3. Extract
  │     DOCX: XML parts (word/document.xml, headers, footnotes, comments,
  │           core.xml/app.xml custom props), tracked changes, hidden runs
  │     PDF: text layer with per-page glyph positions (PyMuPDF/pdfminer),
  │          metadata info dict, XMP, page boxes; OCR only if enabled
  │     RTF/TXT/HTML: parser + encoding detection
  │     PPTX: per-slide text; XLSX: sheet text; ODT/HWP: converters
  │     Google Doc: export as DOCX/PDF via Drive API (INFERRED)
  │     produce: plain text + structure map (chars → page/paragraph/style)
  │
  ├─ 4. Normalise (two views)
  │     display view: original characters, whitespace, layout
  │     match view: NFKC, quote/dash unification, casefold, whitespace
  │                 collapse, optional hyphenation/ligature repair
  │     keep a char-offset map between match view and display view
  │
  ├─ 5. Count words
  │     language-aware tokenizer; documented counting rule
  │     store total_words + method/version
  │
  ├─ 6. Quality gates
  │     ≥ 20 extractable words (similarity)
  │     300–30,000 words + language in supported set (AI)
  │     reject/flag encrypted PDFs, corrupt archives, empty text
  │
  ├─ 7. Enqueue jobs (idempotent, per submission version)
  │     fingerprint → similarity (if requested)
  │     ai_detect (if licensed/eligible)
  │     metadata/authorship features
  │     optional: add to repository index (per settings)
  │
  └─ 8. Status transitions
        PENDING → COMPLETE / FAILED; notifications via webhook/poll
```

## 6. Resubmission and versioning (VERIFIED)

- Resubmitted or overwritten papers may not generate a new Similarity Report for 24 hours (automatic). (G04)
- Resubmission behaviour depends on assignment settings (e.g., allow resubmissions; latest submission overrides). (G56)
- TCA exposes `SIMILARITY_UPDATED` webhook for report updates and `original_submitted_time` metadata field. (D12)
- Report generation timing (at submission vs due date) can change the similarity score when papers are stored in a repository. (G55)

INFERRED design for our platform: keep every submission version immutable; report tied to version; resubmission creates new version; cooldown configurable per institution (default 24 h) to protect repository integrity.

## 7. Error and edge cases (VERIFIED user-facing errors + INFERRED handling)

| Case | Documented behaviour | Our handling |
|------|----------------------|--------------|
| < 20 words | Error "Your submission must contain 20 words or more" (G24) | 422 with clear message and detected word count |
| Image-only PDF | Rejected for similarity (G24) | Detect zero text layer; suggest OCR opt-in (flag as vendor OCR unknown) |
| > 100 MB / > 800 pages | Rejected (G20) | Pre-flight check in client and server |
| Unsupported type | Rejected when "only checkable files" | Allow-list per assignment setting |
| File name with unsupported Unicode | Warning/errors documented (G20) | Sanitise and store original name |
| Corrupt file / encrypted PDF | Not explicitly documented (UNKNOWN) | Fail job with reason; do not count as zero similarity |
| AI unsupported language | Gray indicator, no report (G33, G38) | Return `not_eligible` with reason code |
| AI < 300 or > 30,000 words | No AI report (G32) | Return `not_eligible` |
| DOCX tracked changes/comments | Metadata/hidden text parsed (G23, G11) | Parse and expose in document details; do not silently strip |
| PDF multi-column/tables | May be omitted from extraction (G23) | Layout-aware extraction (pdfplumber/PyMuPDF blocks); record extraction confidence |

## 8. AI-report eligibility summary (VERIFIED, G32)

| Rule | Value |
|------|-------|
| Max size | < 100 MB |
| Min words | 300 |
| Max words | 30,000 |
| Formats | .docx, .pdf, .txt, .rtf |
| Languages | English, Spanish, Japanese, Arabic, German, Dutch, Turkish, French, Greek (paraphrase: English only) |

## 9. UNKNOWN processing details

- Turnitin's exact parsers and libraries; OCR policy beyond "unless OCR is applied".
- Exactly how text is split into sentences for word counting and AI detection (transformer-specific splitter mentioned for non-English; English splitter UNKNOWN).
- How hidden text is treated in similarity matching (flags exist; matching behaviour not fully documented).
- Internal limits on compressed archives, images inside documents, embedded objects.
- Retention of original files and extracted text (privacy policy says retention varies; no fixed period published).
