# Technical Architecture Analysis

> Phase 1 · Evidence tags: **VERIFIED / INFERRED / UNKNOWN** · Sources by ID in [SOURCE_REFERENCES.md](SOURCE_REFERENCES.md).
> Read with: `diagrams/01-system-architecture.mmd`, `diagrams/09-end-to-end-data-flow.mmd`, `diagrams/10-phase2-proposed-architecture.mmd`.

## 1. What is publicly observable (VERIFIED)

### 1.1 Product/API surface
- **Turnitin Core API (TCA)**: REST/JSON over HTTPS; per-tenant base URL `https://{tenantName}.turnitin.com/api/v1` (default tenant `app-us`); authenticated with an API key header; integration headers `X-Turnitin-Integration-Name` and `X-Turnitin-Integration-Version`. Version in the contract: `1.0.258`. (D01, D12, D14)
- **Cloud Viewer**: reports are not returned as JSON. The integrator requests a viewer launch URL (`POST /submissions/{id}/viewer-url`), opens it in a browser tab; URL valid 60 seconds, session 1 hour; the viewer can produce a PDF. (D09)
- **Webhooks**: HMAC-signed callbacks with a signing secret; subscribe to `SUBMISSION_COMPLETE`, `SIMILARITY_COMPLETE`, `SIMILARITY_UPDATED`; retried for up to 24 h; integrators should poll every 30 min if no webhook arrives. (D06, D12)
- **EULA handling**: integrators fetch the latest EULA version (`/eula/{version_id}`), show it before submission, accept on behalf of a `user_id` (`POST /eula/{version_id}/accept`), and poll for changes every 24 h. (D05, D12)
- **Feature discovery**: `GET /features-enabled` returns license-dependent flags (`access_options`: NATIVE, CORE_API, DRAFT_COACH; viewer modes; generation settings; view settings). (D11, D12)
- **LTI 1.3 Advantage Complete** (1EdTech certified) with Canvas, Moodle, Blackboard, D2L; Deep Linking for assignment creation; grade passback; roster provisioning. (D02–D04)
- **Moodle plugins**: `mod_turnitintooltwo` (Direct V2) and `plagiarism_turnitin` (plagiarism/integrity plugin). (G84)
- **Turnitin Clarity**: browser composition editor capturing writing-process events (keystrokes, deletions, paste, AI chat activity) — confirmed by privacy policy ("Writing Process Data") and guides. (S01, G74, G75)

### 1.2 Data centres and hosting (VERIFIED statements)
- Hosted in third-party data centres with firewalls and encryption. (S01)
- Support/processing may occur in the US, UK, EU (Netherlands, Germany, Poland, Sweden), Ukraine, Philippines, Australia, India. (S01)
- EU customers may be able to store submissions exclusively in Germany. (S01)
- "International data centers" claimed for TCA. (D01)

### 1.3 Public web front-end observed with REA (VERIFIED, E01)
Controlled headless Chromium visit to `https://www.turnitin.com/` and `https://in.turnitin.com/products/similarity/`:
- 155 network transactions, 107 failed (likely blocked/aborted third-party or lazy assets within the short window), 46 finished.
- Origins: `www.turnitin.com`, `in.turnitin.com`, `cdn.cookielaw.org`, `geolocation.onetrust.com`, `www.googletagmanager.com`, `www.google.com` (reCAPTCHA), `www.gstatic.com`, `players.brightcove.net`, `j.6sc.co`, `fonts.googleapis.com`, `fonts.gstatic.com`.
- Scripts: jQuery (`jquerymin.js`), Bootstrap (`bootstrapmin.js`), Popper, a custom "smartsearch" bundle, card slider, header, forms/newsletter. CSS heavily split into section-level files.
- Page has **two `h1` elements** on the Similarity page (observed by the failed strict locator).
- **Scope limitation**: this describes the public marketing/product pages only. The authenticated application (Feedback Studio, report viewer, Clarity) was not observed; its stack is UNKNOWN.

**INFERRED** from E01: the marketing site is a server-rendered CMS with classic jQuery/Bootstrap components, OneTrust consent, GTM analytics, reCAPTCHA on forms, Brightcove for video, 6sense for visitor intelligence. This is typical of a decoupled marketing stack and says nothing about the core product services.

## 2. Publicly documented pipeline behaviour (VERIFIED)

1. Submission is created and a file uploaded. Upload processing completes when status becomes `COMPLETE` (or webhook).
2. Indexing is optional (`add_to_index` / `IndexingSettings`; `GET /submissions/{id}/index` returns `is_indexed`). A text-only submission (`extract_text_only`) can be indexed but cannot generate a full report or viewer.
3. Report generation is separate from submission: `PUT /submissions/{id}/similarity` with `search_repositories` (enum `INTERNET`, `PUBLICATION`, `SUBMITTED_WORK`, `PRIVATE`, `CROSSREF`, `CROSSREF_POSTED_CONTENT`), `submission_auto_excludes` (list of submission UUIDs), `auto_exclude_self_matching_scope` (`ALL`, `GROUP`, `GROUP_CONTEXT`, `NONE`) and `priority` (boolean).
4. View settings control exclusions (`exclude_quotes`, `exclude_bibliography`, `exclude_small_matches`, etc.) and `viewer` shows the report.
5. PDF report: `POST /submissions/{id}/similarity/pdf` returns a PDF id; status polled; `GET .../pdf/{pdf_id}` downloads.
6. Deletion: soft delete marks `DELETED`; hard delete removes submission info "from Panda and TCA and removes the associated report/index". (D12) — **Panda** is an internal Turnitin service name exposed in the public contract; its role is UNKNOWN (likely the submission/paper store).

## 3. Architecture inference (INFERRED — not Turnitin-confirmed)

Turnitin has not published its internal architecture. The following is a standard architecture that satisfies every documented behaviour. It is a **hypothesis for our Phase 2 design**, not a description of Turnitin's internals.

```
┌────────────── Clients ──────────────┐
│ Turnitin Web UI │ LMS (LTI 1.3)     │
│ Clarity editor  │ TCA integrators   │
│ Draft Coach add-ins                │
└───────────────┬────────────────────┘
                ▼
        API Gateway / AuthN (SSO, LTI launch, API keys, EULA, tenancy)
                │
   ┌────────────┼─────────────┬───────────────┬──────────────┐
   ▼            ▼             ▼               ▼              ▼
Identity    Assignment     Submission      Report         Admin/Config
& Roster    service        service        service        (repos, exclusions,
service     (classes,      (upload,       (viewer URL,   permissions)
            settings)      dedupe,        PDF render,
                           storage)       exports)
   │            │             │               │
   └────────────┴─────────────┴───────────────┘
                ▼
        Job queue / event bus  ──►  Workers
                                     ├─ Extract worker (Tika/LibreOffice/docx/pdf)
                                     ├─ Metadata worker (docx/pdf properties, edits)
                                     ├─ Fingerprint worker (k-gram + winnowing)
                                     ├─ Similarity worker (index query, alignment, scoring)
                                     ├─ AI detector worker (transformer inference, GPU)
                                     ├─ Authorship worker (process + metadata features)
                                     └─ PDF render worker (headless browser)
                                       │
                                       ▼
    ┌─────────────────────────────────────────────────────────────┐
    │ Storage:  Object store (originals, extracted text, PDFs)    │
    │           PostgreSQL (tenants, users, classes, assignments, │
    │             submissions, reports, findings, audit)          │
    │           Search index (fingerprints → doc IDs, inverted)   │
    │           LSH bands table (MinHash candidates)              │
    │           Cache/queue (Redis)                               │
    │           Model store / feature store                       │
    └─────────────────────────────────────────────────────────────┘
                │
        External content pipeline (separate):
        crawler → normalise → dedupe → fingerprints → index
        scholarly feeds (publisher XML, OpenAlex/Crossref/CORE)
        student-paper repository (institution-scoped partitions)
```

### Component evidence mapping
| Component | Evidence | Status |
|-----------|----------|--------|
| Submission/upload + index state | TCA: `/submissions`, `/submissions/{id}/index`, `add_to_index`, `extract_text_only` | VERIFIED endpoints; internals UNKNOWN |
| Separate report generation job | TCA: `PUT /submissions/{id}/similarity` separate from upload; `priority` flag | VERIFIED |
| Text-only indexing mode | `extract_text_only` description | VERIFIED |
| Report/index removal on delete | delete description mentions "report/index" | VERIFIED |
| Internal service "Panda" | delete description | VERIFIED name only |
| Async processing + notifications | webhooks + polling guidance + status enums (`COMPLETE`, `PENDING`, `FAILED`, `DELETED`) | VERIFIED |
| Cloud viewer + PDF | `/viewer-url`, `/similarity/pdf`, PDF status enum `SUCCESS/PENDING/FAILED` | VERIFIED |
| Web-scale corpus | Crawler, 47B web pages, 1.9B student papers, 190M publications (vendor) | VERIFIED as claims |
| GPU inference for AI detection | Transformer classifier per whitepaper | VERIFIED model class; deployment UNKNOWN |

## 4. NLP/ML/retrieval techniques (VERIFIED vs INFERRED)

| Technique | Evidence | Tag |
|-----------|----------|-----|
| Fingerprinting of unique fragments + sequences of fragments | Turnitin blog (2016) | VERIFIED (descriptive) |
| Phrases with assigned IDs compared to database | Product page FAQ | VERIFIED (descriptive) |
| Phrase/string matching of 3–4+ words; keyword analysis; style analysis | Turnitin blog (2016) | VERIFIED (descriptive) |
| Rolling-hash k-grams + winnowing + inverted index | Standard method (Schleimer 2003; Dolos; MOSS; literature review) | INFERRED (Turnitin-specific params UNKNOWN) |
| MinHash/LSH candidate retrieval | Standard method (textreuse, FindMyText) | INFERRED (not attributed to Turnitin) |
| Semantic embeddings / cross-encoders | Open-source approach for paraphrase; Turnitin's product says NLP + strict matching; no confirmation of embedding use | UNKNOWN for Turnitin; INFERRED need for our build |
| Transformer classifier for AI text | AI whitepaper (AIW-2, AIR-1) | VERIFIED |
| Perplexity / burstiness as features | Whitepaper discusses them as concepts, states transformer chosen over hand features | VERIFIED (conceptual), UNKNOWN (implementation) |
| Language classifier to pick AI model | Whitepaper addendum | VERIFIED |
| Authorship prediction score | Dashboard cut-off 0.573 | VERIFIED existence; model UNKNOWN |

## 5. Async processing, jobs, queues (INFERRED pattern)

Documented behaviour requires: durable job records, status transitions (`PENDING → COMPLETE/FAILED`), webhook delivery with retries up to 24 h, polling fallback, priority lane, PDF generation jobs, and report regeneration (`SIMILARITY_UPDATED`). A standard implementation:
- Message broker (SQS/RabbitMQ/Redis Streams/Kafka) with per-stage queues (extract, fingerprint, similarity, ai, pdf).
- Workers idempotent per submission/report id; at-least-once delivery; dead-letter queues.
- Outbox pattern for webhooks; exponential backoff up to 24 h; HMAC signature; replay protection.
- Report versioning: each regeneration produces a new report revision; viewer URL points to latest.

## 6. Scalability considerations (INFERRED)

- Index partitioning: by repository (internet/publications/student/private), language, and time; institutions get isolated partitions for private repositories.
- Candidate retrieval before exact matching (blocking by shared fingerprints/LSH bands) to avoid full scans.
- Deduplication of web pages (boilerplate removal, canonical URL, content hash) to prevent thousands of tiny "Wikipedia mirror" matches (documented problem in R06).
- Hot storage vs archive: extracted text + offsets in DB/index; original files in object storage with lifecycle rules and retention.
- AI inference capacity planning: GPU workers, batching, language-specific models, queue priority.
- Global vs tenant rate limits (HTTP 429 present in contract).

## 7. UNKNOWN items (explicitly not invented)

- Turnitin's internal service topology, languages/frameworks, database engines, index technology.
- Fingerprint unit (word n-gram? character? sentence?), hash function, window size, minimum match length.
- How the index is distributed or what storage engine is used.
- AIW-2/AIR-1 model size, layers, tokenizer, training corpus, threshold values, feature set.
- How the Authorship prediction score is produced.
- Exact crawler architecture and refresh schedule; only vendor figures are public.
- Data-retention durations per data type.
