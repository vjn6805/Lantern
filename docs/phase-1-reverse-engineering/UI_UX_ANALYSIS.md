# UI / UX Analysis

> Phase 1 · Evidence tags: **VERIFIED / INFERRED / UNKNOWN** · Sources by ID in [SOURCE_REFERENCES.md](SOURCE_REFERENCES.md).
> **Scope note:** no authenticated Turnitin product account was used. Product UI findings come from official Turnitin guides, the product pages, and guide screenshots described in text. The only direct visual/network observation is the REA capture of public marketing pages (E01). Anything not described in the guides is marked UNKNOWN.

## 1. Information architecture (VERIFIED from guides)

```
Institution account
 ├─ Admin / Account settings
 │    ├─ Online grading toggle
 │    ├─ Translated matching toggle
 │    ├─ Originality / AI writing / Authorship settings
 │    └─ Integrations (API scopes & keys, LTI configuration)
 ├─ Classes / Courses (Turnitin-native or LMS-linked)
 │    ├─ Assignment inbox (submissions list)
 │    │    ├─ Columns: Student / Title, Similarity, AI indicator, Grade, ...
 │    │    └─ Actions: Search, Refresh reports, Download, Resync grades,
 │    │                Anonymous grading options, "Submit on behalf" / extensions
 │    ├─ Assignment creation wizard (Standard / Standard Classic / Clarity)
 │    ├─ Grade Book
 │    └─ Rubric Manager, QuickMark Manager
 └─ Authorship (Originality add-on, admin/investigator)
      ├─ Dashboard (priority, flags, prediction score cut-off 0.573)
      └─ Authorship Report (paper-ID based or file upload)
```

## 2. Submission screens (VERIFIED behaviour, UI details partly UNKNOWN)

- Student opens assignment in LMS iframe or Turnitin; sees title, instructions, dates, max points, template download.
- Upload via file picker or drag-and-drop; first submission may require accepting the EULA.
- Digital receipt / confirmation shown after submission (paper ID is referenced in guides as being on the digital receipt, G52).
- Clarity: in-browser editor with writing space; templates; optional AI assistant chat (suggested prompts, select text for feedback), grammar check; AI chat activity recorded in the Writing Report. (G74–G76)
- Draft Coach side panel in Google Docs / Word Online: tabs for Similarity, Citation, Grammar; 3 similarity checks; not stored. (G70–G73)

## 3. Similarity Report anatomy (VERIFIED, G01–G06, G10–G12)

### Legacy/Classic report
- **Similarity toolbar** with the similarity score, layer toggles (similarity layer, grading, etc.) and filter icon.
- **Match Overview side panel**: sources ordered by highest similarity percentage. Each row has a colour and a number; selecting a source highlights the match; arrows jump between matches; expand arrow shows Match Breakdown (all sources for that match, including duplicates).
- **In-document highlights**: colour-coded per source with numbered flags at the start of the match.
- **Source box**: opens on the paper showing the matching text in context of the source; book icon opens the full source; arrows move between matches; close button.
- **Filters and Settings panel**: exclude quotes, exclude bibliography, exclude small matches (by % or word count; minimum 8 words), source exclusions; "Apply Changes" re-renders the report.
- **Document Details panel** (Originality): metadata, spelling, images, flags.

### New / Enhanced report
- **Match Groups tab**: overall similarity split into four groups (Not Cited or Quoted, Missing Quotations, Missing Citation, Cited and Quoted) with coloured highlights and counts.
- **Sources list / All Sources**: ranked source list.
- **Source cards**: side panel shows the student's matching text next to the source text; clicking a highlight focuses the card; can hide the side panel.
- **Match colours**: each match group has its own colour family; source list matches highlight colours.
- Report modes selectable (Match Overview / All Sources / Match Groups view); the similarity percentage does not change between modes. (R02)

### AI Writing Report (VERIFIED, G30–G33)
- Entry from the AI indicator in the inbox (blue % / `*%` / gray).
- Opens in a new tab (pop-ups must be allowed) or integrated panel.
- Overall percentage of qualifying text detected as AI.
- Submission breakdown bar: interactive segments per page; selecting a highlight jumps to the text.
- Sentence-level highlights in blue (single category after Aug 2026).
- Clear notice: independent from similarity; may be inaccurate; not sole basis for action.
- Indicator colours: blue = processed with %; `*%` = 1–19% (no highlights/percentage); gray = not processed (not eligible or predates feature).

### Document Details / Authorship (VERIFIED, G11, G12, G50–G53)
- Metadata list: Author Name, Last Modified By, Paper Size (US Letter / A4 / Other / Multiple), Software, File Name, Submission Timestamp, dates/revision count/editing time.
- Spelling variant (US/UK), hidden text and unusual font/colour warnings, images extracted, template-phrase alerts.
- Authorship Report: comparison across up to 100 recent submissions by the same author; dashboard with Name, Priority (Critical/High/None), Flags count, Last Submission Date, Status, Last Saved By; 50 records per page.

## 4. Report export (VERIFIED, G10)

- Share menu (bottom-left of document viewer) → Download → PDF.
- Notification when ready → "Download PDF".
- PDF = current view snapshot (visible layers) + final page listing sources colour-coded.
- Only individual reports can be downloaded (no bulk download at time of research).
- TCA integrators receive a viewer URL (60 s validity, 1 h session) or generate a PDF through API. (D09)
- Assignment inbox "Download" action downloads selected reports and submission files (instructor). (G58)

## 5. Interaction design patterns worth adopting (INFERRED from observed/documented flows)

| Pattern | Why it works | Our approach |
|---------|--------------|--------------|
| Score first, detail on click | Instructor triages quickly | Inbox row shows badge; click opens side-by-side report |
| Colour + number tags | Links highlight to source list | Deterministic palette capped at N colours; numbered chips; accessible patterns for colour-blind users |
| Match grouping by citation/quote status | Turns raw % into teachable feedback | Same four-group concept, explicitly labelled "heuristic" |
| Source cards with side-by-side context | Lets reviewer judge without leaving report | Two-pane card: "Your text" vs "Source text" |
| Non-destructive filters | Same report, recomputed view | Store base matches; recompute on filter toggle; show delta in score |
| Abstention for low-confidence AI (`*%`) | Reduces over-interpretation | Adopt same idea: report "insufficient evidence" below calibrated threshold |
| Flags and document details | Investigative evidence, not verdict | Separate "anomalies" tab with explanations |
| Persistent limitation notice | Ethical use | Fixed footer in every report + PDF |

## 6. Accessibility and public-site observations (VERIFIED observation)

- Turnitin publishes an accessibility page (help.turnitin.com `Accessibility` article is linked in privacy-policy footer; content not reviewed in detail).
- New Feedback Studio FAQ lists "Accessibility improvements". (G59)
- REA capture: public site uses semantic `h1` headings (two on Similarity page); forms use reCAPTCHA; footer carries privacy/EULA links. Public marketing uses bright card grids, hero video (Brightcove), consent banner (OneTrust).

## 7. Gaps / friction observed in the documented experience (INFERRED)

- No bulk report download (documented). Opportunity: ZIP export with manifests.
- Report PDF is a view snapshot; no structured machine-readable report from the UI. Opportunity: JSON/CSV export in our API.
- Filters change the percentage without a visible diff summary of removed matches. Opportunity: show "score before → after" and list of excluded matches.
- AI result below 20% gives no sentence detail (`*%`). Opportunity: show a confidence distribution without flagging sentences.
- Authorship score (0.573 cut-off) is opaque. Opportunity: publish feature list and weighting, or use transparent rule-based flags.
- Draft Coach limited to 3 checks, no share with instructor. Opportunity: draft history with progress.
- Scanned/image PDFs rejected. Opportunity: optional OCR with clear flag of extraction confidence and privacy notice.
- Multi-language paraphrase detection unavailable. Opportunity: research track with explicit "beta" labelling.

## 8. UI screens to design in Phase 2 (INFERRED backlog)

1. Instructor assignment inbox (submissions table, badges, actions, bulk export).
2. Report viewer: document canvas with highlights; left nav outline; right side panel (Overview / Match Groups / Sources / Document details / AI); toolbar (layers, filters, download).
3. Source comparison card with in-context navigation.
4. Filters dialog with live score delta.
5. AI writing report panel with breakdown bar, sentence list, model version, limitations.
6. Clarity-style writing space (editor, history playback, AI assistant controls) — later phase.
7. Student submission page with receipt, report (if allowed), feedback.
8. Admin: users, courses, feature flags, repositories, API keys, webhooks, retention, audit log.
9. Authorship / investigation view with metadata and side-by-side document comparison.

## 9. UNKNOWN UI details

- Exact visual styling, design system, navigation chrome of current Feedback Studio/Clarity, keyboard shortcuts, responsive breakpoints, dark mode, localisation coverage.
- Exact wording of AI report disclaimers beyond the quoted guidance.
- Exact layout of the new "integrated" AI + similarity experience.
