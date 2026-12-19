# Lantern — Phase 2 Progress Report

Status date: 2026-12-19. Everything below was checked on this machine (Windows, Git Bash,
Node 26.12.1, pnpm 12.6.0, no Docker, no PostgreSQL server) unless marked otherwise.

## 1. Milestone status

| ID | Milestone | Status | What was verified | What is missing or unverified |
| --- | --- | --- | --- | --- |
| M0 | Monorepo and tooling | Done | `pnpm build`, `pnpm typecheck` pass for engine, api, web. Engine tests 17/17. | — |
| M1 | Persistence | Done on PGlite | Migration creates all 20 tables; `migrate` runs automatically on server start; API tests use in-memory PGlite. | Not run against a real PostgreSQL server (not installed here). `pg` adapter is unverified at runtime. |
| M2 | Identity and access | Done | Register/login/logout/me, rate limits, roles, API key create/revoke, session cookie flow tested in API tests and browser. | No password reset, email verification or MFA. |
| M3 | Teaching workflow | Done | Courses, enrollments, assignments, access rules, submission creation. Checked in browser as instructor and admin. | No bulk enrolment, CSV import, or LTI. |
| M4 | Document processing | Done | Extraction tests for DOCX, PDF, TXT, RTF, HTML, PPTX, ODT; hidden text and metadata flags; 100 MB and word guards. | No OCR (scanned PDFs give no text). Extraction tested with synthetic fixtures, not with a broad file corpus. |
| M5 | Similarity engine | Done, own parameters | Engine tests: winnowing guarantee, exclusions, grouping, scoring, determinism; seeded essay shows 4 matches in 3 groups, 37%. | Not comparable to Turnitin accuracy; no paraphrase/semantic matching; one 52-bit hash space with accepted collision risk. |
| M6 | Corpus and connectors | Partial | Manual sources, repo listings, connector descriptors, sync job and CLI, corpus page in browser. Connector parsing tested with a mocked `fetch`. | Live sync against Wikimedia/arXiv/OpenAlex/CORE was **not** run here. Crossref/DOAJ are metadata-only by design. No crawl, no publisher full text. |
| M7 | Report experience | Done | Browser check: landing, login, dashboard, course, assignment, report (highlights, source comparison, 5 tabs, exclusion 37%→26% delta, restore), JSON/CSV/PDF export over HTTP. | No automated browser tests; no print stylesheet. |
| M8 | Operations | Partial | Job queue + retries, embedded worker, webhook events/signing/retries, audit log, system status; Dockerfile and docker-compose written. | Docker Compose, separate worker service, MinIO/S3 storage and webhooks against a real listener were **not** run here (no Docker). Redis service in Compose is unused by code. |
| M9 | AI signal and docs | Done (as experimental) | `lantern-stylometry-0.1` with eligibility, abstention and limitations; AI tab renders "No sentence passed the threshold" for the demo essay. Six docs written. | Not a validated AI detector. No benchmark accuracy figures. Admin settings page checked in browser; other admin operations checked by API tests. |

Overall: the product runs end to end as a single-process app on the embedded stack, and
the main user journey was exercised in a real browser. Docker, PostgreSQL and S3 paths
are implemented but not verified on this machine.

## 2. Tests and checks

| Check | Result |
| --- | --- |
| `pnpm --filter @lantern/engine test` | 17/17 passed |
| `pnpm --filter @lantern/api test` (3 files: API, extraction, corpus) | 33/33 passed |
| `pnpm --filter @lantern/engine typecheck` | passed |
| `pnpm --filter @lantern/api typecheck` | passed |
| `pnpm --filter @lantern/web build` (`tsc --noEmit` + Vite) | passed; 63 modules; CSS 35.9 kB, app JS 352 kB gzip 107 kB, three.js chunk 690 kB gzip 177 kB |
| `pnpm --filter @lantern/api build` | passed |
| `GET /api/health` | `{"ok":true,"service":"lantern-api"}` |
| Static serving | hashed JS served as `application/javascript`; missing asset → 404 JSON; SPA route `/app/...` → HTML; unknown `/api/v1/...` → 404 JSON |
| Exports over HTTP | PDF `%PDF-1.3` 200 with `content-disposition`; JSON 200 (13.6 kB); CSV 200 (1.6 kB) |

Web has no automated test suite. Engine and API tests do not cover the React UI.

## 3. Browser verification

Server: `PORT=8787 HOST=127.0.0.1 EMBEDDED_WORKER=true node apps/api/dist/server.js`
serving `apps/web/dist`. Browser: local Chromium preview at 1440×900.

| Page | Observed |
| --- | --- |
| Landing `/` | Hero, constellation, scroll reveals for all 6 sections, engine parameter panel, footer. Only console message: expected 401 from `/auth/me` before login. See `screenshots/landing-full.png`. |
| Login `/login` | Form, demo account buttons fill credentials; instructor sign-in redirects to `/app`. |
| Dashboard `/app` | Seeded course card with counts. See `screenshots/dashboard.png`. |
| Course | Assignment row with status badges, people list, add-person form. See `screenshots/course.png`. |
| Assignment | Submission table: Jordan Lee, 366 words, Ready, 37%, No signal. |
| Report | Document with 4 clickable highlights across 3 colours; Overview dial 37%, groups 0/26.2/4.6/6.6%, coverage list. See `screenshots/report-overview.png`. |
| Source comparison | Click highlight → side-by-side panel with excerpt and highlighted source passage. See `screenshots/report-source-drawer.png`. |
| Sources tab | 3 sources ranked with percentages, licence, Compare/Exclude buttons. |
| Exclusions tab | Toggling "Exclude quoted passages" and applying changed 37% → 26% with delta shown; untoggling restored 37%. |
| Document tab | File metadata and "no flags" state. |
| AI signal tab | 0%, "No sentence passed the threshold", model version, 22 qualifying sentences, limitations text. |
| Corpus `/app/corpus` | Four repository counts and six connector cards with full-text / metadata-only badges. See `screenshots/corpus.png`. |
| Admin settings `/app/settings` | Signed in as `admin@lantern.demo`: join code, counts, team list, tabs, institution name form. |

## 4. Fixes made during verification

1. `Landing.tsx`: SplitText line loop typing error (`HTMLElement` vs `Element`).
2. `ReportPage.tsx`: source comparison panel opened below the fold of the scrollable
   document pane; it now scrolls into view when opened (verified: panel top 491 px in a
   900 px viewport after a highlight click).
3. `apps/api/src/app.ts`: static serving used `wildcard: false`, so after a web rebuild
   the new hashed JS file was answered with `index.html` (wrong MIME). Switched to
   per-request resolution and restricted SPA fallback to HTML-like routes.
4. `packages/engine/tsconfig.json`: missing `allowImportingTsExtensions`, so
   `pnpm -r typecheck` failed for the engine even though its build passed.

## 5. How to run

```bash
pnpm install
pnpm build                                  # engine, web, api
pnpm test                                   # 17 + 33 tests
pnpm --filter @lantern/api start            # http://127.0.0.1:8787  (serves web/dist, PGlite, embedded worker)
# or for development with hot reload:
pnpm dev:api                                # tsx watch, port 8787
pnpm dev:web                                # Vite, port 5173, proxies /api
```

Demo accounts (seeded only when the database is empty and `SEED_DEMO=true`):
`instructor@lantern.demo`, `student@lantern.demo`, `admin@lantern.demo`;
password `lantern-demo-123`; institution join code `demo`.
Data lives in `apps/api/var/pglite` and `apps/api/var/storage` when started from
`apps/api`. Delete them to reset the demo.

With Docker: `cp .env.example .env && docker compose up --build` (not verified here).

## 6. Known issues and limitations

- **No Docker verification.** Compose, the worker image and MinIO/S3 storage were
  written but never started on this machine.
- **No PostgreSQL verification.** Only PGlite was exercised; `pg` behaviour with JSONB,
  timestamps and `uuid` columns is expected to match but is unproven.
- **No live corpus sync.** Network connectors were tested against mocks only. Coverage
  of open sources remains small and is shown per report.
- **AI signal is experimental.** It is an open stylometry heuristic, not a validated
  detector; it can miss machine text and can flag formulaic human writing. No accuracy
  claim is made.
- **Similarity is exact/near-exact token matching.** Paraphrase, translation and
  semantic similarity are not detected. The four match groups are a heuristic.
- **Minor log noise.** During admin API-key tests a warning is logged:
  `audit log write failed invalid input syntax for type uuid: "api-key"`. The action
  still succeeds; the audit row for that target is skipped. Needs an audit target type
  fix.
- **Engine typecheck config was fixed** during verification (`allowImportingTsExtensions`);
  `pnpm -r typecheck` now passes for all three packages.
- **Redis in Compose is unused.** Jobs run from the PostgreSQL `jobs` table.
- **No git repository.** Nothing is committed.
- **Landing page fonts load from Google Fonts.** Offline use falls back to system fonts.
- **Three.js chunk is large** (690 kB raw / 177 kB gzip) and loads only on the landing
  page; it is not code-split away from the app bundle if the same entry is used.

## 7. Remaining work (not in Phase 2)

1. LTI 1.3 launch and grade passback; LMS deep links.
2. OCR for scanned PDFs and image-only submissions; broader extraction fixtures.
3. Semantic/embedding matching and paraphrase detection.
4. Validated AI-writing model (with a public evaluation set) to replace or complement
   the experimental stylometry signal; writing-process replay.
5. Live corpus import at scale: OAI-PMH, curated web crawl, incremental fingerprint
   indexes, partitioned PostgreSQL tables.
6. Email delivery (password reset, notifications), EULA acceptance screen (table exists).
7. Automated browser tests and CI; verify Docker Compose, PostgreSQL, MinIO and Redis-free
   production deployment in a container environment.
8. API reference generated from the partial OpenAPI skeleton (`/api/v1/openapi.json`).
