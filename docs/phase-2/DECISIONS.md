# Lantern — Decisions (ADR log)

Short records of choices made while building Phase 2. Each states the context, the
decision and the consequence.

## D1. TypeScript monorepo with pnpm workspaces
**Context:** Shared matching logic is needed by the API, tests and future tools.
**Decision:** `packages/engine` is a pure TS library built to `dist/`; `apps/api` and
`apps/web` consume it through pnpm workspaces.
**Consequence:** Engine edits need `pnpm --filter @lantern/engine build` before the API
sees them. Engine stays I/O-free and fast to test.

## D2. Own similarity parameters, published
**Context:** Phase 1 could not determine the commercial engine's parameters.
**Decision:** Choose k = 5, w = 4, min match 5 tokens, gap tolerance 2, 52-bit hash,
min submission 20 words, default small-match filter 8 words; store `engineVersion` and
every setting on each report.
**Consequence:** Reports are reproducible and explainable. Results will not match any
other vendor's percentages and must never be described as equivalent.

## D3. PostgreSQL job table instead of Redis queue
**Context:** The Phase 1 stack lists Redis/queue. Requiring Redis adds an operational
dependency and the dev machine has no Docker.
**Decision:** Use a `jobs` table with optimistic claim, retry count and exponential
backoff; worker loop can run embedded or standalone.
**Consequence:** One fewer service is mandatory. Redis remains in docker-compose only as
unused infrastructure. Throughput is modest (hundreds of jobs/minute) and poll-based.

## D4. Embedded PGlite with PostgreSQL-compatible SQL
**Context:** No PostgreSQL server on the development machine; production still needs
PostgreSQL.
**Decision:** A `Db` adapter selects `pg` when `DATABASE_URL` is set and PGlite otherwise;
all code uses raw SQL with `$n` placeholders and JSONB casts.
**Consequence:** The whole product and test suite run without installing a database.
PGlite is single-process and not intended for production load. Real PostgreSQL was not
run on this machine, so SQL is verified only through PGlite.

## D5. Index submissions after their own report
**Context:** Initial runs matched a submission against itself because it was added to
`SUBMITTED_WORK` before matching.
**Decision:** Build the report first, then index the submission (if the assignment
allows it).
**Consequence:** No self-match. A resubmission of the same text by another student will
match the earlier copy.

## D6. Match groups as a transparent heuristic
**Context:** Four match groups mirror published descriptions, but the vendor's classifier
is unknown.
**Decision:** Classify by quote spans (straight and curly quotes) and citation-marker
patterns in the same or adjacent sentence. Label the result "heuristic" in the UI.
**Consequence:** Simple to audit; wrong on unusual citation styles or unquoted
block quotes. It is advisory, not a rule engine.

## D7. Open stylometry signal with abstention
**Context:** Phase 1 analysed the structure of commercial AI detection but its model and
data are not available; copying the marketing claim would be dishonest.
**Decision:** Implement a deterministic, open eight-feature model over 6-sentence windows
(`lantern-stylometry-0.1`). It abstains when fewer than 20% of sentences cross the
threshold, refuses texts outside 300–30,000 words or supported languages, and is labelled
experimental everywhere.
**Consequence:** It may miss machine text and may flag formulaic human writing. It is
not a validated detector and the UI says so. No submission text is used for training.

## D8. AI signal runs only when 300–30,000 words; demo essay shows "No signal"
**Context:** The seeded 366-word demo essay is human-written short prose.
**Decision:** Do not force a percentage. Show "No sentence passed the threshold" with
model details and limitations.
**Consequence:** The demo demonstrates honest abstention rather than an invented score.

## D9. Metadata-only APIs are listed but not indexed
**Context:** Crossref and DOAJ provide metadata, not full text.
**Decision:** List them on the corpus page with a "Metadata only" badge and never insert
them as sources.
**Consequence:** Users see the difference between available metadata and indexable full
text. `CROSSREF` stays a repository label in reports to match the product vocabulary,
with coverage shown as zero documents unless sources are added.

## D10. Local filesystem or S3 for storage
**Context:** Self-hosting may or may not have object storage.
**Decision:** `STORAGE_DRIVER=local` by default; `s3` uses standard S3 API and static
keys, tested against the AWS SDK shape but not against live MinIO here.
**Consequence:** Demo runs need no services; Compose uses MinIO. S3 path was not
exercised on this machine.

## D11. No Tailwind; custom CSS design system
**Context:** The product needs a distinctive editorial look, not a default component
library appearance.
**Decision:** Hand-written `styles.css` with tokens (ink navy, mist, amber, Fraunces and
Public Sans) and semantic component classes.
**Consequence:** Small bundle (36 kB CSS), full control, more CSS to maintain by hand.

## D12. Motion on the landing page only
**Context:** GSAP, ScrollTrigger, SplitText, Lenis and Three.js were requested where
useful; app pages need speed and predictability.
**Decision:** Use them for the marketing landing page; respect
`prefers-reduced-motion`; no animation library inside `/app` pages and no Lenis there
(avoids scroll conflicts with the report panes).
**Consequence:** The landing feels designed; the working UI stays stable under automation.

## D13. Static SPA served by the API with per-request resolution
**Context:** `@fastify/static` with `wildcard: false` registers files that exist at
start-up. After a web rebuild the new hashed JS file returned the SPA HTML (wrong MIME)
until a restart.
**Decision:** Register static with `wildcard: true`, serve `index.html` fallback only for
GET routes that are not under `/api/` and do not look like a file (no extension).
**Consequence:** Web rebuilds are picked up without an API restart; missing assets return
JSON 404 instead of HTML.

## D14. Report exclusions recalculated from stored matches
**Context:** Re-running matching on every filter toggle would be slow and require
re-reading fingerprints.
**Decision:** Store all matches, then filter and rescore in `updateReportSettings` from
stored data; the UI shows the before → after delta.
**Consequence:** Filter changes are instant and do not alter stored evidence. Changing
the repository list only takes effect after "Regenerate", and the UI says so.

## D15. Source comparison opens in the document pane and scrolls into view
**Context:** On first browser check the comparison panel opened below the folded part of
the scrollable document pane, so clicking a highlight looked like a no-op.
**Decision:** Keep the side-by-side panel in the document pane (better width for long
passages) and call `scrollIntoView` when it opens.
**Consequence:** Verified in the browser: the panel is visible after a highlight click.

## D16. Seeds are demo-only and opt-out
**Context:** A reviewer needs to see a real report without preparing data.
**Decision:** Auto-migrate and seed on first start when `SEED_DEMO=true` (default) and the
institution table is empty. Tests disable seeding.
**Consequence:** Anyone can log in as `instructor@lantern.demo` / `lantern-demo-123`.
Production deployments should set `SEED_DEMO=false`.

## D17. No git operations performed
**Context:** The workspace is not a git repository and the user did not ask for commits.
**Decision:** Do not run `git init` or create commits.
**Consequence:** The work is on disk only; the user can initialise and commit when ready.
