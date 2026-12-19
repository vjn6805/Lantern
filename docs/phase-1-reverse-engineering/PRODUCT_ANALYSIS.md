# Product & Workflow Analysis

> Phase 1 · Evidence tags: **VERIFIED / INFERRED / UNKNOWN** · Sources referenced by ID from [SOURCE_REFERENCES.md](SOURCE_REFERENCES.md).

## 1. Product map (VERIFIED)

| Layer | Product | Purpose | Sources |
|-------|---------|---------|---------|
| Core | **Turnitin Feedback Studio** | Assignment inbox, similarity, grading & feedback, rubrics/QuickMarks, anonymous grading, extensions, multipart assignments, integrated originality insights | P4, G54, G57, G59 |
| Core | **Turnitin Similarity** (a.k.a. Originality Check) | Similarity checking product; folder-based upload for individual checking | P2, P3, G22 |
| Add-on | **Turnitin Originality** | AI writing detection, AI paraphrasing/bypassing detection, Authorship Report, document metadata | P6, G50–G53 |
| Add-on | **Turnitin Clarity** | In-browser composition space; process history ("Writing Report"), configurable AI assistant, grammar check, multipart checkpoints | P5, G74–G76 |
| Add-on | **Draft Coach** | Student-side Google Docs / Word Online add-in: similarity (3 checks), citation check, grammar guide | G70–G73 |
| Adjacent | **iThenticate / iThenticate 2.0** | Publisher/researcher similarity against the same style of corpus; Crossref Similarity Check | P7, P8 |
| Adjacent | **Gradescope, ExamSoft** | Assessment/grading and exam integrity (outside scope of the originality engine) | P1 |

## 2. Assignment types (VERIFIED)

Current assignment picker names (after 2026 renames, G35):

| Type | Similarity Report | Grading | PeerMark | Notes |
|------|-------------------|---------|----------|-------|
| **Standard** | Enhanced Similarity Report | Enhanced grading tools | No | Flags, AI writing (license), anonymous grading, translated matching (license), individual extensions |
| **Standard (Classic)** | Classic Similarity Report | Classic tools | Yes | Legacy experience |
| **Clarity** | Similarity + AI Writing reports (license) | Writing Report + Feedback Studio | — | Composition space, AI assistant, grammar, multipart checkpoints |

Source: G54, G74, G75, G35.

## 3. How a document enters the platform (VERIFIED pathways)

1. **LMS assignment submission** — student submits through the LMS (Canvas, Moodle, Blackboard, D2L, Brightspace etc.) using LTI 1.1/1.3 or the Moodle Direct V2 / plagiarism plugin. (G80–G85, D02–D04)
2. **Turnitin assignment inbox** — student opens the Turnitin assignment in the LMS or Turnitin interface, uploads a file or pastes text, accepts the EULA if required. (G57, G81, D05)
3. **Direct submission / Quick Submit** — instructor or administrator submits a file into an assignment on the student's behalf. (G52 mentions Quick Submit non-enrolled students)
4. **Folder upload (Similarity / SimCheck / iThenticate)** — user uploads files or a ZIP (up to 1 GB / 1,000 files) to a folder; each file generates a report. (G22)
5. **Turnitin Core API** — `POST /submissions` (metadata) → upload file → processing → `PUT /submissions/{id}/similarity`. (D01, D06, D12)
6. **Clarity writing space** — student composes in-browser; submission is the document plus process events. (G74)
7. **Draft Coach** — draft is checked inside Google Docs / Word Online and is **not** stored or submitted. (G70)

Submission settings the instructor controls (VERIFIED, G55, G56):
- repositories to compare against (global student paper repository, institution repository, internet, publications; or "do not store");
- report timing: at submission vs on due date;
- allow any file type vs only similarity-checkable file types;
- student submission settings (resubmission rules);
- optional exclusions and report visibility to students;
- rubric, max points, start/due/feedback release dates.

## 4. What happens after submission (VERIFIED behaviour, INFERRED internals)

```
accept file
  → validate size/pages/type/word count/EULA
  → extract text (and metadata)
  → compute word count on extracted text
  → store original + extracted text
  → enqueue similarity job (+ AI job when licensed and eligible)
  → similarity report generated (immediately or at due date)
  → AI writing report generated (if eligible)
  → results shown in assignment inbox (score, indicator colour) and report viewer
  → student access controlled by instructor settings; feedback release date gates grades/feedback (not similarity visibility)
```

Verified details:
- Submissions with fewer than 20 extractable words fail for similarity; fewer than 300 words fail AI detection. (G20, G24, G32)
- Resubmitted/overwritten papers may not generate a new Similarity Report for 24 hours (automatic delay to prevent abuse of the repository). (G04)
- Report timing can change the result when submissions are stored in a repository, because other submissions may be added. (G55)
- Webhooks `SUBMISSION_COMPLETE`, `SIMILARITY_COMPLETE`, `SIMILARITY_UPDATED` notify API integrators. (D06, D12)
- Report viewer is the "Cloud Viewer"; viewer URL is valid for 60 seconds and the session times out after one hour. (D09)

UNKNOWN: internal queue, worker layout, database technology, crawl schedule, exact retry/parallelism.

## 5. Roles and permissions (VERIFIED from guides + API contract)

| Role | What they can do | Evidence |
|------|------------------|----------|
| **Student / Learner** | Submit to assignments; view own Similarity Report if instructor allows; view feedback after release date; use Draft Coach / Clarity writing space; accept EULA | G02, G04, G57, G70, G74, D12 (`LEARNER`) |
| **Instructor** | Create classes and assignments; configure repositories, exclusions, report timing, rubric; view all submissions and reports; grade, QuickMarks, rubrics, comments; grant extensions; submit on behalf; resync grades | G55–G58, G59, D12 (`INSTRUCTOR`) |
| **Teaching Assistant** | Typically grading/feedback role under instructor umbrella (role listed in educator data) | S01, D12 (`EDITOR`/`INSTRUCTOR` variants) |
| **Administrator** | Institution account settings (online grading, translated matching, Originality features); create API integration scopes and keys; authors/investigators can run Authorship reports; manage users/classes depending on deployment | G53, G60, D01, D05 |
| **Investigator (Authorship)** | Generate Authorship Reports by paper ID or file upload; compare up to 100 recent submissions; view Dashboard with priority/flags | G50–G53 |
| **External API integrator** | Acts on behalf of users identified by `user_id` in metadata; roles enum `INSTRUCTOR, LEARNER, EDITOR, USER, APPLICANT, ADMINISTRATOR, UNDEFINED`; viewer permission presets | D07, D12 |

Viewer permission model (TCA, VERIFIED): the viewer launch URL accepts `viewer_default_permission_set` and optional `viewer_permissions` overrides, e.g. `may_view_submission_full_source`, `may_view_document_details_panel`. This maps to "Institution Source Text Visibility" settings. (D07)

Diagram: `diagrams/06-roles-permissions.mmd`.

## 6. Similarity Report presentation (VERIFIED)

### Two report generations
- **Classic / Feedback Studio Similarity Report**: Match Overview (numeric list ordered by % of submission matched), Match Breakdown, source box with in-context source preview, numbered colour-coded flags on the highlighted text.
- **Enhanced / New Similarity Report**: Match Groups tab (four citation/quote categories), Sources list, source cards that show the matching student text vs source text in the side panel, Document Details panel.

### Match groups (VERIFIED, G01, G05)
| Group | Colour intent | Criteria |
|-------|---------------|----------|
| Not Cited or Quoted | red/orange | Match with no quotation marks and no citation |
| Missing Quotations | orange/yellow | Cited, but exact text without quotation marks |
| Missing Citation | yellow/green | In quotation marks, but no citation |
| Cited and Quoted | green | Quotation marks + citation |

### Filters and exclusions (VERIFIED, G07–G09, D11)
- Exclude quotes (quotation marks / block quotes)
- Exclude bibliography (algorithm detects reference section; fallback lists of beginning/terminating phrases in English; common phrases for other languages)
- Exclude small matches — by word count (minimum threshold 8 words, default 8) or by percentage
- Exclude sources by type / exclude specific sources (report-side)
- Exclusions recalculate the overall similarity score and the report (G07, G08, R02)

### Overall similarity
`similarity % = (matching words in report after exclusions ÷ total words in document) × 100`. A document can show 0–100. (G03, G04, R02)

### AI writing presentation (VERIFIED, G30–G33, G36)
- AI indicator in the inbox: blue with percentage (≥20% and processed), `*%` for 1–19%, gray if not processed.
- Report view: overall percentage, submission breakdown bar, interactive highlights, category breakdown.
- As of 4 Aug 2026: a single blue "AI-generated" highlight replaces the earlier blue (AI-generated only) + purple (AI-generated + paraphrased) scheme.
- Highlights and sidebar show qualifying prose sentences; non-qualifying content (title pages, references, short fragments) is not scored.

## 7. Download and sharing (VERIFIED, G10)
- Individual report download as PDF (no bulk download).
- PDF reflects the currently visible layers (similarity layer, AI layer, etc.).
- PDF contains: a snapshot of the report view, the highlighted text, and a final page listing sources colour-coded to the highlights.
- Sharing via viewer link for integrators (TCA viewer URL) and LMS integration; in-product "Share" menu.

## 8. End-to-end instructor workflow (VERIFIED flow, summarised)

1. Administrator licenses the product and configures account settings (repositories, translated matching, online grading, Originality, API scopes).
2. Instructor creates a class (Turnitin-native) or adds a Turnitin assignment from the LMS via LTI Deep Linking.
3. Instructor sets title, instructions, dates, max points, repositories, report timing, exclusions, rubric, anonymous grading, extensions.
4. Students submit files (or write in Clarity). EULA shown when required.
5. Reports generate (on submit or due date). Inbox shows similarity % and AI indicator.
6. Instructor/student opens report: reviews match groups, sources, source cards, document details, applies filters, reviews AI highlights.
7. Instructor grades and comments in Feedback Studio, or investigators escalate to an Authorship Report.
8. Instructor exports PDF or shares; grades sync back to LMS gradebook.

## 9. UNKNOWN product details
- Exact pricing and packaging per institution.
- Internal limits (number of concurrent reports, queue priority) beyond the visible "priority" flag in TCA.
- How the AI indicator is computed in Clarity (paste-card >300-word rule is documented; details of the model integration are not).
- How the Authorship "prediction score" (0.573 cut-off) is computed.
