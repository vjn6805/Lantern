# Lantern — Architecture

## 1. Shape

Lantern is a modular monolith with a separate worker process option.

```
Browser (React SPA)
   │  HTTP (cookie session or X-API-Key)
   ▼
apps/api  Fastify 5 ── routes ── services ── storage (local | S3)
   │                     │            │
   │                     │            └── jobs table ──► worker (embedded or separate)
   │                     ▼                                 │
   │              @lantern/engine (pure TS)                ├─ process_submission
   │                                                       ├─ ai_analysis
   ▼                                                       ├─ corpus_sync
PostgreSQL (or embedded PGlite)                            └─ deliver_webhook
```

- **One deployable unit** for the API, with `EMBEDDED_WORKER=true` by default. Set it to
  `false` and run `apps/api/dist/worker.js` as a second process in production.
- **The API can serve the built web app** (`apps/web/dist`) on the same port, with SPA
  fallback for non-API GET routes that do not look like files.
- **Packages depend one way:** `apps/api → @lantern/engine`. The engine has no I/O and no
  runtime dependencies.

## 2. Repository layout

```
packages/engine/src/
  config.ts       engine parameters and repository weights
  text.ts         tokenization, word/sentence splitting
  fingerprint.ts  52-bit k-gram hashes + winnowing (w=4)
  exclusions.ts   quote span and bibliography detection
  similarity.ts   matching, grouping, ranking, scoring
  ai.ts           open stylometry signal
apps/api/src/
  db.ts           Db interface; pg when DATABASE_URL is set, else PGlite
  migrate.ts      SQL migration runner + CLI
  migrations/0001_init.sql
  storage.ts      local filesystem or S3-compatible object storage
  extract/        docx.ts, pdf.ts (pdfjs-dist), extract.ts (dispatch)
  services/       auth, audit, jobs, events, metrics, corpus-store,
                  similarity, ai-service, submissions, export
  routes/         auth, courses, submissions, corpus, admin
  corpus/         connectors, sync, cli
  app.ts          buildApp(): plugins, auth hook, static web, worker start
  server.ts       process entry
  worker.ts       job loop + drainJobs()
  seed.ts         demo institution, accounts, corpus, course, assignment, essay
apps/web/src/
  styles.css      hand-written design system
  api.ts, auth.tsx, ui.tsx
  components/Constellation.tsx
  pages/          Landing, AuthPages, Dashboard, CoursePage, AssignmentPage,
                  ReportPage, CorpusPage, SettingsPage
```

## 3. Data model (migration `0001_init.sql`)

| Table | Purpose |
| --- | --- |
| `institutions` | Tenant: name, unique join slug, settings (e.g. require EULA). |
| `users` | Account: scrypt password hash, role (`student`, `instructor`, `admin`), institution. |
| `sessions` | Hashed session token, expiry. Cookie `lantern_session` is httpOnly, sameSite lax. |
| `courses`, `enrollments` | Course and per-user role in it. |
| `assignments` | Course, title, brief, due date, settings: repositories, add-to-repository, AI enabled, students-see-reports. |
| `submissions` | Upload or pasted text, stored object key, extracted text, word count, extracted metadata/structure, language, status. |
| `sources` | Corpus document: repository, title, authors, url, licence, attribution, content, word count, content hash. |
| `fingerprints` | Winnowed 52-bit hashes per source (`(hash, source_id, position)`), indexed on hash. |
| `reports` | One similarity report per run: engine version, revision, settings JSONB, analysis JSONB, score fields. |
| `matches` | Stored match segments: offsets, tokens, words, group, source, colour index, excerpt. |
| `ai_reports`, `ai_sentences` | Stylometry run and per-sentence scores. |
| `api_keys`, `webhooks`, `webhook_deliveries` | Machine access and event delivery. |
| `audit_log` | Actor, action, target, metadata. |
| `jobs` | Queue rows: type, payload, status, attempts, `run_after`, last_error. |
| `eula_acceptances` | Per-user acceptance record (schema exists; no EULA screen in Phase 2). |
| `corpus_syncs` | Connector run results and counts. |

Query style is raw SQL with `$n` positions through a small `Db` interface (`query`,
`one`, `exec`, `tx`). PGlite and `pg` both implement it, so tests and production share SQL.

## 4. Request and job flow

1. `POST /api/v1/submissions` (multipart file or JSON text) or
   `POST /api/v1/assignments/:id/submissions`.
2. `createSubmission` extracts text (format by extension), stores the original file,
   records metadata and structure, checks word limits, inserts the submission with status
   `queued`, enqueues `process_submission`, returns 201.
3. Worker runs `process_submission`:
   - `runSimilarityJob`: load source fingerprints from enabled repositories, winnow the
     submission, chain matching hashes within `gapTolerance`, build segments, detect
     quote spans and bibliography, classify group, rank sources, compute score, store
     report and matches.
   - **After** the report is built, the submission is indexed into `SUBMITTED_WORK`
     (if the assignment allows it). Indexing after matching prevents a submission from
     matching itself.
   - `runAiJob` (when enabled): computes the stylometry signal and stores `ai_reports`
     and `ai_sentences`.
   - Emits `similarity.complete`, `submission.complete`, `ai.complete` webhook events.
4. Jobs retry with exponential backoff up to `max_attempts`; failures are stored in
   `jobs.last_error` and visible in `/api/v1/system/status`.

## 5. Similarity engine (our parameters, published)

| Parameter | Value | Meaning |
| --- | --- | --- |
| Engine version | `lantern-sim-0.1.0` | Stored on every report. |
| k | 5 tokens | k-gram length for fingerprints. |
| w | 4 k-grams | Winnowing window; guarantees detection of shared spans ≥ k + w − 1 = 8 tokens. |
| `minMatchTokens` | 5 | Shortest reported segment. |
| `gapTolerance` | 2 tokens | Gaps allowed when chaining hash hits into one segment. |
| Default small-match filter | 8 words | Matches shorter than this are hidden and excluded from the score. |
| Minimum submission | 20 words | Shorter text gets no similarity report. |
| Hash | 52-bit rolling-style hash of normalized tokens | Collisions are possible but rare at this scale; accepted and documented. |

**Normalization:** Unicode normalization, lowercase, punctuation and whitespace
normalized; token = word run. **Exclusions:** quoted spans from quotation marks
(straight and curly) and a detected bibliography section starting at a heading such as
"References", "Bibliography", "Works Cited". Exclusions remove tokens before matching
and remain visible in the analysis JSON.

**Match groups (heuristic, not Turnitin's classifier):**
1. `not_cited_or_quoted` — inside no quote span and no citation marker nearby.
2. `missing_quotation` — quoted in the text but no citation marker nearby.
3. `missing_citation` — cited nearby but not inside quotation marks.
4. `cited_and_quoted` — inside quotation marks with a citation marker in the same or
   adjacent sentence.

Citation markers are author–year patterns, `(Author, 2021)`, `(p. 14)`, `(2021)`,
`et al.`, and `Author (2021)` forms.

**Score:** `round(100 × matched words ÷ total words)` after exclusions are applied.
Excluded sources and filters are stored in `reports.settings`; changing them recalculates
from stored matches without re-running extraction.

**Source ranking:** matched words, then source length, then repository weight
(`PUBLICATION`/`CROSSREF` 0.95, `SUBMITTED_WORK`/`INSTITUTION` 0.9, `INTERNET` 0.8),
then recency.

## 6. AI-likeness signal (`lantern-stylometry-0.1`)

An open, deterministic feature model, not a trained detector.

- Eligibility: 300–30,000 words; language in `en, es, de, fr, nl, tr, pt, it`;
  at least 6 qualifying sentences (≥ 5 tokens, no headings/tables/URLs).
- Windows of 6 sentences, stride 1. Window score = sigmoid of a weighted linear sum of
  eight interpretable features: sentence-length uniformity, AI-lexicon density,
  connective openings, punctuation uniformity, function-word ratio, long-word ratio,
  em/en dashes, lexical diversity.
- Sentence score = mean of covering windows. Flagged when ≥ 0.68.
- Share of flagged sentences < 20% → **abstain** (band `low`, no percentage, no sentence
  flags). 0 flagged → 0%, band `none`. Otherwise overall percentage, band `detected`.
- The report UI shows the model version, evaluated time and limitations, and states that
  it is not evidence of authorship.

## 7. Storage and jobs

- **Storage** (`storage.ts`): `local` writes under `STORAGE_LOCAL_DIR`; `s3` uses
  `@aws-sdk/client-s3` with endpoint, region, bucket and static keys (MinIO works).
- **Jobs**: rows in `jobs`. Claim is an optimistic update of the oldest runnable row.
  Worker polls every 300 ms (`startWorker`). `drainJobs(db)` runs the queue to empty for
  tests and scripts.
- **Webhooks**: events `submission.complete`, `similarity.complete`, `similarity.updated`,
  `ai.complete`. Header `X-Lantern-Signature: t=<unix>,v1=<hex hmac-sha256(secret, "t.body")>`.
  Deliveries retry up to 8 attempts with backoff. Verify with
  `verifyWebhookSignature` in `services/events.ts` (300 s tolerance).

## 8. Security model

- Passwords: scrypt with per-user salt; constant-time compare.
- Sessions: random token, stored as SHA-256 hash; cookie `lantern_session` (httpOnly,
  sameSite lax, secure in production). `SESSION_TTL_HOURS` default 168.
- API keys: `ltn_…`, prefix stored for display, hash stored; `X-API-Key` acts as an
  institution admin. Revocable.
- Auth endpoints rate-limited per IP (`AUTH_RATE_LIMIT_PER_MIN`, default 30).
- Authorization in `access.ts`: course role, assignment access, submission access;
  students see only their own submissions and only when the assignment allows report
  visibility.
- Uploads: size limit 100 MB, extension allow-list, extraction errors returned as 4xx.
- Audit log for material actions (login, uploads, role changes, key and webhook changes).
- Path traversal is avoided in local storage by generating UUID keys.

## 9. Frontend architecture

- React 19 + React Router 7. `AuthProvider` bootstraps from `/auth/me`; protected routes
  redirect to `/login`; admin settings redirect non-admins to `/app`.
- Landing page uses GSAP + ScrollTrigger with SplitText for section reveals, Lenis for
  smooth scroll, and a Three.js constellation of corpus nodes behind the hero. All
  animation respects `prefers-reduced-motion`.
- Dashboard area uses the same design tokens (Fraunces display, Public Sans UI, ink
  navy, amber accent, eight-colour source palette).
- Report page: left document pane with clickable highlight buttons (keyboard accessible),
  source comparison panel that scrolls into view on open, right tab pane with Overview,
  Sources, Exclusions, Document metadata and AI signal. Exclusions show a before → after
  score delta.
- No CSS framework. `styles.css` holds tokens, layout, components and responsive rules.

## 10. Scaling limits (honest)

- Similarity loading reads fingerprints for the requested repositories into memory per
  job. This is fine for tens of thousands of documents; millions need partitioned indexes
  or an ANN/fingerprint index, which is not built.
- PGlite is single-process and intended for development and small demos. Production needs
  PostgreSQL (`DATABASE_URL`).
- No OCR, no semantic embeddings, no paraphrase matching beyond exact/near-exact tokens.
