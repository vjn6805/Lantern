# Lantern — Phase 2 Implementation Plan

Phase 2 turns the Phase 1 research (`docs/phase-1-reverse-engineering/`) into a working,
self-hostable product. It is an independent build. It shares no code, data or parameters
with any commercial service, and it does not claim Turnitin-equivalent accuracy.

## 1. Goals

1. A working end-to-end originality check: upload a document, extract text, match it
   against an indexed corpus, produce a readable report, let a person adjust exclusions
   and export the evidence.
2. An honest product: published engine parameters, auditable corpus, plain-language
   score explanation, an experimental AI-style signal that abstains, and no wording
   that turns a similarity percentage into a verdict.
3. Self-hosting with free components only: no paid APIs, no required API keys, no
   proprietary services.
4. A codebase another developer can run, test and extend.

## 2. Scope decisions (from Phase 1)

| Phase 1 finding | Phase 2 decision |
| --- | --- |
| Turnitin engine parameters are UNKNOWN (proprietary) | Define our own parameters and publish them (`packages/engine/src/config.ts`, ARCHITECTURE.md). |
| Four match groups (not cited/quoted, missing quotation, missing citation, cited and quoted) | Re-implement as a documented heuristic based on quote spans and nearby citation patterns. |
| Repositories: internet, publications, student papers, institution, Crossref | Keep the five repository labels. Only material Lantern can legally index is stored. |
| Large proprietary archive is the main moat | Do not copy it. Build a small, lawful corpus with open connectors and show coverage per report. |
| AI detection is a classifier over a large private dataset | Do not imitate it. Ship an open stylometry baseline, labelled experimental, with abstention and a word range. |
| LTI, OCR, writing-pattern replay, translated matching | Out of scope for Phase 2; listed as remaining work in PROGRESS.md. |
| PostgreSQL, S3 storage, queue, React UI, Docker Compose | Use exactly these shapes, with a no-Docker developer path (PGlite + local files + Postgres `jobs` table). |

## 3. Milestones

| ID | Milestone | Exit condition |
| --- | --- | --- |
| M0 | Monorepo and tooling | pnpm workspaces, shared TS config, engine builds to `dist/`, engine tests pass. |
| M1 | Persistence | SQL migration creates all tables; adapter runs on `pg` or embedded PGlite; `migrate` CLI is idempotent. |
| M2 | Identity and access | Register/login/logout/me, scrypt passwords, DB-backed sessions, institution roles, API keys, rate limits. |
| M3 | Teaching workflow | Courses, enrollments, assignments, submissions with access checks for instructor/student/admin. |
| M4 | Document processing | DOCX, PDF, TXT, MD, RTF, HTML, PPTX, ODT extraction; metadata and hidden-text metadata flags; 100 MB / word guard. |
| M5 | Similarity engine | Winnowing fingerprints, exclusion masks (quotes, bibliography, short matches), match grouping, source ranking, deterministic scoring. |
| M6 | Corpus and connectors | Manual sources, Wikimedia, arXiv, OpenAlex (CC PDFs only), CORE (optional key), Crossref/DOAJ metadata-only; sync job and CLI. |
| M7 | Report experience | React report viewer: highlights, source comparison, exclusions delta, AI tab, JSON/CSV/PDF export, SPA served by API. |
| M8 | Operations | Background jobs with retry/backoff, webhooks with HMAC and deliveries, audit log, system status, Docker Compose and Dockerfile. |
| M9 | AI signal and docs | Open stylometry baseline with abstention, labelled experimental; six Phase 2 documents and honest status report. |

## 4. Work order and why

1. **Engine first** (`packages/engine`): pure functions, fast tests, no I/O. Everything
   else depends on its shapes.
2. **API second** (`apps/api`): migration, DB adapter, storage, extraction, services,
   routes, worker. Tests use in-memory PGlite and HTTP injection, no server needed.
3. **Web third** (`apps/web`): design system in `styles.css`, shell and pages, built to
   `apps/web/dist`, then served by the API as well as by Vite in dev.
4. **Docs last**: written from what is actually in the repository and verified in the
   browser. No claims beyond what was run.

## 5. Verification plan

- `pnpm test` — engine unit tests and API integration tests.
- `pnpm typecheck` and `pnpm build` — all three packages.
- Start the API with the embedded worker and built web bundle, then check in a real
  browser: landing, login, dashboard, course, assignment, report (highlights, source
  comparison, tabs, exclusion delta), corpus, admin settings.
- Exports checked over HTTP: JSON, CSV, PDF.
- Not verifiable on the development machine: Docker Compose, PostgreSQL server, S3/MinIO,
  live internet corpus sync. These are marked accordingly in PROGRESS.md.

## 6. Deliverables

```
packages/engine/        matching + AI heuristic library
apps/api/               Fastify API, worker, migrations, connectors, seed
apps/web/               React + Vite single-page app
docker-compose.yml      db, redis, minio, api, worker
Dockerfile              multi-stage build
docs/phase-2/           this plan, architecture, stack, corpus, progress, decisions, screenshots
```
