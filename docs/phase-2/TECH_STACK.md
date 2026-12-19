# Lantern — Technology Stack

Every component is free and open source. No paid API, no telemetry, no third-party
account is required to run Lantern.

## Runtime and tooling

| Concern | Choice | Version / notes |
| --- | --- | --- |
| Runtime | Node.js | ≥ 22 (verified on Node 26.12.1) |
| Package manager | pnpm workspaces | pnpm 12.6.0; `pnpm-workspace.yaml` allows esbuild build scripts |
| Language | TypeScript, ESM | 5.9; strict; `noUncheckedIndexedAccess` in API |
| Tests | Vitest | 3.2 |
| Dev runner | tsx | 4.19 |
| Build | `tsc -p tsconfig.build.json` (engine, api), Vite 6 (web) | |
| Container | Docker multi-stage on `node:24-alpine` + Docker Compose | Not verified on the development machine (no Docker installed) |

## Backend (`apps/api`)

| Concern | Choice | Notes |
| --- | --- | --- |
| HTTP framework | Fastify 5 | plugins: cookie, multipart, rate-limit, static |
| Validation | Zod 3 | request bodies, query params, env-shaped config |
| Database driver | `pg` 8 for PostgreSQL; `@electric-sql/pglite` when `DATABASE_URL` is empty | one `Db` interface over raw SQL |
| Migrations | Plain SQL in `src/migrations/`, applied by `src/migrate.ts` | idempotent, recorded in `schema_migrations` |
| Job queue | PostgreSQL `jobs` table + worker loop | no Redis at runtime; retries with backoff; `drainJobs` for tests |
| File storage | local filesystem or S3-compatible via `@aws-sdk/client-s3` | MinIO in Compose |
| DOCX | custom ZIP + XML reader (`fflate`) | reads body paragraphs, hidden text, `docProps/core.xml` |
| PDF text | `pdfjs-dist` 5 | text items per page; no OCR |
| PPTX / ODT | custom ZIP + XML (`fflate`) | slide and paragraph text |
| RTF / HTML / TXT / MD | custom parsers | no native dependency |
| PDF export | `pdfkit` 0.16 | real generated PDF summary, not a screenshot |
| Auth | Node `crypto` scrypt, random tokens | no external identity provider |
| Webhooks | HMAC-SHA256 signature | Node `crypto`, delivery via job queue |
| Email | Not implemented | no account emails in Phase 2 |

## Engine (`packages/engine`)

Pure TypeScript, zero runtime dependencies. Tokenization, 52-bit k-gram hashing,
winnowing, exclusion detection, segment chaining, grouping, ranking, scoring, and the
stylometry signal. Built to `dist/` and imported by the API as `@lantern/engine`.

## Frontend (`apps/web`)

| Concern | Choice | Notes |
| --- | --- | --- |
| UI | React 19 | function components and hooks |
| Routing | React Router 7 | `BrowserRouter`, nested `/app` routes |
| Build | Vite 6 + `@vitejs/plugin-react` | dev proxy `/api` → `http://127.0.0.1:8787` |
| Styling | hand-written CSS design system (`src/styles.css`) | no Tailwind or component library |
| Fonts | Fraunces (display), Public Sans (UI) | Google Fonts `<link>` in `index.html` |
| Animation | GSAP 3 + ScrollTrigger + SplitText, Lenis | landing page only; `prefers-reduced-motion` respected |
| 3D | Three.js 0.171 | hero constellation, disposed on unmount |
| Exports from UI | fetch to export endpoints, Blob download | JSON, CSV, PDF |

## Self-hosting stack (`docker-compose.yml`)

| Service | Image | Role |
| --- | --- | --- |
| `db` | `postgres:16-alpine` | primary database |
| `redis` | `redis:7-alpine` | listed in Compose per the Phase 1 stack; **not used by the current code** (jobs live in PostgreSQL) |
| `minio` | `minio/minio` | S3-compatible storage |
| `api` | local `Dockerfile` | migrations + API + serves `apps/web/dist` on port 8787 |
| `worker` | local `Dockerfile` | job worker (`apps/api/dist/worker.js`) |

## Local development without Docker

On a machine without Docker or PostgreSQL, the defaults use embedded PGlite
(`var/pglite`) and local files (`var/storage`), with the worker embedded in the API.
This is the configuration that was used for all verification in PROGRESS.md.

## Deliberate exclusions

- No Tailwind, no UI kit, no icon package: the visual language is custom and small.
- No ORM: explicit SQL keeps PGlite and PostgreSQL behaviour identical and readable.
- No Redis client: the PostgreSQL job table removes an operational dependency.
- No trained ML model or embedded LLM: the AI signal is an open heuristic, so the
  project ships no binary weights and makes no accuracy claim.
