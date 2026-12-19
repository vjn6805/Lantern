# Lantern

Lantern is an open-source academic originality platform: a self-hosted alternative to
Turnitin. Teachers create courses and assignments. Students submit essays. Lantern
checks each essay against a corpus of sources, highlights matching passages, shows
which sources match, and exports the report as PDF, JSON or CSV.

Everything runs on your own computer or your own server. There are no paid services
and no account sign-ups needed to start.

> **About the score:** Lantern uses exact and near-exact text matching. It does not
> detect paraphrasing or translation. The AI-writing signal is experimental. Do not
> treat the score as equal to Turnitin. See [Limitations](#limitations).

---

## Table of contents

1. [What you need before you start](#1-what-you-need-before-you-start)
2. [Quick start: run Lantern in 5 steps](#2-quick-start-run-lantern-in-5-steps)
3. [Demo accounts](#3-demo-accounts)
4. [Run in development mode (for coding)](#4-run-in-development-mode-for-coding)
5. [Where everything lives (folder map)](#5-where-everything-lives-folder-map)
6. [Configuration: the `.env` file](#6-configuration-the-env-file)
7. [API keys: which ones you need and where to put them](#7-api-keys-which-ones-you-need-and-where-to-put-them)
8. [Lantern's own API keys (for integrations)](#8-lanterns-own-api-keys-for-integrations)
9. [Add sources to the corpus (optional)](#9-add-sources-to-the-corpus-optional)
10. [Run with Docker](#10-run-with-docker)
11. [Use a real PostgreSQL database](#11-use-a-real-postgresql-database)
12. [Reset, test and check](#12-reset-test-and-check)
13. [Common problems and fixes](#13-common-problems-and-fixes)
14. [How the API is built (for developers)](#14-how-the-api-is-built-for-developers)
15. [More documentation](#15-more-documentation)
16. [Limitations](#limitations)

---

## 1. What you need before you start

| Tool | Why | How to check | Where to get it |
| --- | --- | --- | --- |
| **Node.js 22 or newer** | Runs the app | `node -v` | <https://nodejs.org> (choose "LTS") |
| **pnpm 12** | Installs the project packages | `pnpm -v` | Run `corepack enable` then `corepack prepare pnpm@12.6.0 --activate`. If that fails, run `npm install -g pnpm` |
| **Git** | Downloads the code | `git --version` | <https://git-scm.com> |
| **Docker Desktop** (optional) | One-command server setup | `docker --version` | <https://www.docker.com/products/docker-desktop> |

You do **not** need Docker, PostgreSQL, Redis or any paid account for the normal
local setup. Lantern has a built-in database and stores files in a local folder.

**Windows users:** these steps work in Git Bash, PowerShell or Command Prompt.

---

## 2. Quick start: run Lantern in 5 steps

Copy and run these commands from the project folder.

```bash
# 1. Get the code
git clone https://github.com/vjn6805/Lantern.git
cd Lantern

# 2. Install the packages (one time, takes a minute or two)
pnpm install

# 3. Build the engine, the website and the server
pnpm build

# 4. Start Lantern
pnpm --filter @lantern/api start
```

**5. Open <http://127.0.0.1:8787> in your browser.**

On the first start, Lantern creates its database, loads demo data and starts the
background worker. You should see the landing page. Click **Sign in** and use one of
the [demo accounts](#3-demo-accounts).

To stop the server, press `Ctrl + C` in the terminal.

### What happens on first start

- The database is created in `apps/api/var/pglite`.
- Uploaded files are saved in `apps/api/var/storage`.
- Demo accounts, one course and one sample essay are added **only when the database
  is empty**. On later starts your data is kept.
- The API server also serves the built website on the same port (8787).

---

## 3. Demo accounts

These accounts exist only when `SEED_DEMO=true` (the default) and the database is
empty.

| Role | Email | Password | What they can do |
| --- | --- | --- | --- |
| Instructor | `instructor@lantern.demo` | `lantern-demo-123` | Create courses and assignments, view reports, add corpus sources |
| Student | `student@lantern.demo` | `lantern-demo-123` | Join a course with code `demo`, submit essays |
| Admin | `admin@lantern.demo` | `lantern-demo-123` | Everything above, plus team, settings, API keys, webhooks and audit log |

The demo institution join code is `demo`.

On the login page, three buttons fill the email and password for you.

---

## 4. Run in development mode (for coding)

Use this when you want to change the code and see changes live. Open **two**
terminals in the project folder.

```bash
# Terminal 1: API server (port 8787)
pnpm dev:api

# Terminal 2: website with hot reload (port 5173)
pnpm dev:web
```

Then open <http://127.0.0.1:5173>. The website forwards `/api` calls to the API on
port 8787.

Notes:

- If you change code in `packages/engine`, run `pnpm --filter @lantern/engine build`
  so the API uses the new engine.
- After changing the website, `pnpm --filter @lantern/web build` updates
  `apps/web/dist`, and the running API serves the new files on port 8787 without a
  restart.

### Root commands

| Command | What it does |
| --- | --- |
| `pnpm install` | Install all packages |
| `pnpm build` | Build engine, website and API, in that order |
| `pnpm start` | Start the built API + website on port 8787 |
| `pnpm dev:api` | Start the API with auto-reload |
| `pnpm dev:web` | Start the website dev server on port 5173 |
| `pnpm test` | Run engine tests (17) and API tests (33) |
| `pnpm typecheck` | Check TypeScript types in all packages |
| `pnpm db:migrate` | Create or update database tables |
| `pnpm db:seed` | Add demo data if the database is empty |

---

## 5. Where everything lives (folder map)

```text
Lantern/
├── README.md                  ← this file
├── .env.example               ← settings template. Copy to ".env" to change settings
├── package.json               ← root commands (pnpm build, pnpm test, ...)
├── docker-compose.yml         ← full server stack with PostgreSQL, MinIO and Redis
├── Dockerfile                 ← builds one container image for API and worker
├── apps/
│   ├── api/                   ← the backend server
│   │   ├── src/
│   │   │   ├── server.ts      ← starts the server (migrate + demo seed + listen)
│   │   │   ├── worker.ts      ← background job worker
│   │   │   ├── app.ts         ← registers routes, security headers, serves website
│   │   │   ├── env.ts         ← reads .env and default settings
│   │   │   ├── db.ts          ← database connection (PostgreSQL or PGlite)
│   │   │   ├── routes/        ← API endpoints: auth, courses, submissions, corpus, admin
│   │   │   ├── services/      ← business logic: auth, reports, jobs, webhooks, audit
│   │   │   ├── corpus/        ← external source connectors and sync
│   │   │   ├── extract/       ← text readers for PDF, DOCX, PPTX, ODT, RTF, HTML, TXT
│   │   │   ├── migrations/    ← SQL files that create database tables
│   │   │   └── seed.ts        ← demo data
│   │   ├── test/              ← API tests
│   │   └── var/               ← your data (created at runtime, not in Git)
│   │       ├── pglite/        ← built-in database
│   │       └── storage/       ← uploaded files
│   └── web/                   ← the website (React + Vite)
│       ├── src/
│       │   ├── pages/         ← Landing, Login, Dashboard, Course, Assignment, Report, Corpus, Settings
│       │   ├── components/    ← shared UI parts
│       │   ├── lib/           ← API client and helpers
│       │   └── styles.css     ← all styling
│       └── dist/              ← built website (created by pnpm build)
├── packages/
│   └── engine/                ← matching engine and AI heuristic (no dependencies)
│       ├── src/
│       └── test/
└── docs/
    ├── phase-1-reverse-engineering/   ← research on how similar products work
    └── phase-2/                       ← architecture, plan, decisions, progress, screenshots
```

**Rule of thumb:** put your settings in `.env` at the project root. Do not edit
files in `var/` or `dist/` by hand.

---

## 6. Configuration: the `.env` file

Lantern works with zero configuration. To change a setting:

1. Copy `.env.example` to `.env` in the **project root**:

   ```bash
   cp .env.example .env
   ```

2. Open `.env` in any text editor and change the values you need.
3. Restart the server (`Ctrl + C`, then start again).

The server reads `.env` from the project root, both when you start it from the root
and from `apps/api`. Real environment variables (set in your terminal) win over
`.env`.

### Settings reference

| Setting | Default | What it does |
| --- | --- | --- |
| `DATABASE_URL` | empty | PostgreSQL address. Empty = use the built-in PGlite database |
| `PGLITE_DIR` | `var/pglite` | Where the built-in database keeps its files |
| `APP_URL` | `http://127.0.0.1:5173` | Public address of the website |
| `PORT` | `8787` | Port of the API and website |
| `HOST` | `127.0.0.1` | Network address to listen on. Use `0.0.0.0` to allow other computers |
| `EMBEDDED_WORKER` | `true` | Run background jobs inside the API. `false` = run `pnpm --filter @lantern/api start:worker` separately |
| `STORAGE_DRIVER` | `local` | `local` = save files in a folder. `s3` = save files in S3-compatible storage |
| `STORAGE_LOCAL_DIR` | `var/storage` | Folder for uploaded files when storage is `local` |
| `S3_ENDPOINT` | empty | S3 address, for example `http://localhost:9000` (MinIO) |
| `S3_REGION` | `us-east-1` | S3 region |
| `S3_BUCKET` | `lantern` | Bucket name |
| `S3_ACCESS_KEY` | empty | S3 access key |
| `S3_SECRET_KEY` | empty | S3 secret key |
| `SESSION_TTL_HOURS` | `168` | How long a login lasts (168 hours = 7 days) |
| `WEBHOOK_SIGNING_PEPPER` | `change-me` | Secret used for webhook signing. Change it in production |
| `CORE_API_KEY` | empty | Free key for the CORE corpus connector (optional) |
| `OPENALEX_MAILTO` | empty | Your email for the OpenAlex polite pool (optional) |
| `CROSSREF_MAILTO` | empty | Your email for the Crossref polite pool (optional) |
| `AUTH_RATE_LIMIT_PER_MIN` | `30` | Max login/register attempts per minute per IP address |
| `SEED_DEMO` | `true` | Add demo accounts and demo course when the database is empty |
| `RESUBMISSION_COOLDOWN_HOURS` | `0` | Minimum hours before a student can submit again |
| `LOG_LEVEL` | `warn` | Server log detail: `fatal`, `error`, `warn`, `info`, `debug` |

> **Keep `.env` private.** It is already in `.gitignore`, so Git will not upload it.

---

## 7. API keys: which ones you need and where to put them

**Short answer: you need none.** Lantern runs fully without any external key.

The keys below are optional. Add only the ones you want.

### 7.1 CORE API key (optional, free)

CORE is a search engine for open-access research papers. With a key, Lantern can
import full-text papers from CORE into its corpus.

1. Go to <https://core.ac.uk/services/api>.
2. Click **Get an API key** (or sign up / sign in at <https://core.ac.uk>).
3. Follow the form. Choose the free plan.
4. After you sign in, open your account dashboard. Copy the **API key**.
5. Open `.env` in the project root and add:

   ```env
   CORE_API_KEY=paste-your-key-here
   ```

6. Restart the server.
7. Open **Corpus** in the app (`/app/corpus`). The CORE card now shows
   `Needs CORE_API_KEY: configured`.

### 7.2 OpenAlex and Crossref email (optional, no sign-up)

OpenAlex and Crossref are free research metadata services. They ask for a contact
email so they can reach you if there is a problem. No key is needed.

Add one line to `.env`:

```env
OPENALEX_MAILTO=you@example.org
CROSSREF_MAILTO=you@example.org
```

Use your real email. Restart the server after the change.

> Crossref and DOAJ give metadata only. They cannot add full texts, so their
> sync results are always "skipped". This is expected.

### 7.3 S3 / MinIO file storage keys (optional)

By default, uploaded files are saved in `apps/api/var/storage`. If you want to store
files in S3-compatible storage instead, set these in `.env`:

```env
STORAGE_DRIVER=s3
S3_ENDPOINT=http://localhost:9000
S3_REGION=us-east-1
S3_BUCKET=lantern
S3_ACCESS_KEY=your-access-key
S3_SECRET_KEY=your-secret-key
```

Where to get the keys:

| Provider | Where to get the keys |
| --- | --- |
| **MinIO** (self-hosted, free) | With Docker Compose the values are already set (`lantern` / `lantern-secret`). By hand: start MinIO, open the console at <http://localhost:9001>, sign in, go to **Access Keys** → **Create access key**. Create a bucket named `lantern`. |
| **Cloudflare R2** | Cloudflare dashboard → **R2 Object Storage** → **Manage R2 API Tokens** → **Create API token**. Use the account ID in the endpoint: `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`. |
| **Amazon S3 / other S3** | Your cloud console → **IAM** → **Users** → **Create user** → **Security credentials** → **Create access key**. Create a bucket named `lantern`. |

With Docker Compose these values are already filled in for you. See
[Run with Docker](#10-run-with-docker).

### 7.4 Things that look like keys but are not

- `WEBHOOK_SIGNING_PEPPER`: Lantern does not need an external key. Just put a long
  random text in `.env` for production.
- Webhook secrets: Lantern creates these for you when you add a webhook in
  **Settings → Webhooks**.
- Session login: handled by the server. No key needed.

---

## 8. Lantern's own API keys (for integrations)

If another program (a script, an LMS or a website) should talk to your Lantern
server, create a Lantern API key.

### Create a key in the app

1. Sign in as an admin (`admin@lantern.demo` / `lantern-demo-123`).
2. Go to **Settings** (`/app/settings`).
3. Open the **API keys** tab.
4. Type a name, for example `Library script`, and click **Create key**.
5. **Copy the key now.** It starts with `ltn_`. Lantern shows the full key only once.
   After you close the page, only the short prefix is shown.

To stop access, click **Revoke** next to the key.

### Use the key

Send the key in the `X-API-Key` header (or as `Authorization: Bearer <key>`):

```bash
curl http://127.0.0.1:8787/api/v1/auth/me \
  -H "X-API-Key: ltn_your_key_here"
```

Rules:

- A key belongs to one institution and acts with admin rights in that institution.
- `read` scope: GET requests only. `read, write` scope: all requests.
- Keep keys out of code and Git. Put them in a local file or environment variable.
- Unknown or revoked keys are refused with `401`.

### API base URL and useful endpoints

- Base URL: `http://127.0.0.1:8787/api/v1`
- Health check (no login): `GET http://127.0.0.1:8787/api/health`
- Endpoint list: `GET http://127.0.0.1:8787/api/v1/openapi.json`
- Sign in from a script: `POST /api/v1/auth/login` with `{"email","password"}` returns
  a `lantern_session` cookie.

Example: list courses.

```bash
curl http://127.0.0.1:8787/api/v1/courses \
  -H "X-API-Key: ltn_your_key_here"
```

---

## 9. Add sources to the corpus (optional)

A similarity report compares an essay with the **corpus**: all texts Lantern knows.
You can grow the corpus in three ways.

### 9.1 Add a source in the app

1. Sign in as instructor or admin.
2. Open **Corpus** (`/app/corpus`).
3. Scroll to **Contribute a source**. Fill in a title, optional author, link and
   licence, and paste at least 200 characters of plain text.
4. Tick the consent box and click **Add to repository**.

The source is added to your institutional repository. Only your institution sees it.
It is fingerprinted and ready for the next report. To remove a source, sign in as
admin and click **Remove** in the table.

### 9.2 Sync from an external service

On the same **Corpus** page, open the **Sync from a connector** form. Choose a
connector, type a topic (for example `climate change`) and click
**Fetch up to 3 documents**. Lantern downloads open full texts and adds them to
the corpus with their licence and attribution. The connector cards show which
services are free and which need a key.

Available connectors:

| Connector | Full text? | Needs a key? |
| --- | --- | --- |
| Wikipedia / Wikimedia | Yes | No |
| arXiv | Yes (PDF) | No |
| OpenAlex | Yes, only CC-licensed open PDFs | No (email optional) |
| CORE | Yes | Yes, free `CORE_API_KEY` |
| Crossref | No, metadata only | No (email optional) |
| DOAJ | No, metadata only | No |

### 9.3 Sync from the command line

```bash
# List connectors and whether they are configured
pnpm --filter @lantern/api corpus:sync --list

# Sync 5 items from Wikipedia about "photosynthesis"
pnpm --filter @lantern/api corpus:sync wikimedia "photosynthesis" 5
```

This command reads the same `.env` file.

---

## 10. Run with Docker

Use this if you have Docker Desktop. It starts the database, file storage and the app
together.

```bash
cp .env.example .env
docker compose up --build
```

Then open <http://localhost:8787>.

What starts:

| Service | Address | What it does |
| --- | --- | --- |
| `api` | <http://localhost:8787> | API + built website. Runs database migrations on start |
| `worker` | none | Process essays and similarity reports in the background |
| `db` | `localhost:5432` | PostgreSQL 16 (user `lantern`, password `lantern`, database `lantern`) |
| `minio` | API `localhost:9000`, console <http://localhost:9001> | S3-compatible file storage (`lantern` / `lantern-secret`) |
| `redis` | `localhost:6379` | Present in the stack but **not used** by the current code |

To stop: press `Ctrl + C`. To remove everything, including stored data:
`docker compose down -v`.

> **Note:** The Docker setup is written but was **not tested** on the build machine
> (Docker was not installed there). If something fails, please open an issue with the
> error text.

---

## 11. Use a real PostgreSQL database

The built-in PGlite database is fine for one person, demos and small classes. For a
team or a real deployment, use PostgreSQL.

1. Install PostgreSQL 16 (or use the `db` service from Docker Compose).
2. Create a database and user. Example:

   ```sql
   CREATE USER lantern WITH PASSWORD 'your-password';
   CREATE DATABASE lantern OWNER lantern;
   ```

3. In `.env`, set:

   ```env
   DATABASE_URL=postgres://lantern:your-password@localhost:5432/lantern
   ```

4. Run migrations and start:

   ```bash
   pnpm db:migrate
   pnpm --filter @lantern/api start
   ```

The server runs migrations automatically on every start, so step 4's migrate command
is optional for the standard setup.

---

## 12. Reset, test and check

### Reset the demo data

Stop the server, then delete the data folders:

```bash
rm -rf apps/api/var/pglite apps/api/var/storage
```

The next start creates a fresh database and adds the demo data again.

### Run the tests

```bash
pnpm test        # engine: 17 tests, API: 33 tests
pnpm typecheck   # TypeScript check for all packages
```

The website has no automated tests. Check it by hand in the browser.

### Change the demo or seed data

Demo data lives in `apps/api/src/seed.ts`. To turn off demo data, set
`SEED_DEMO=false` in `.env`.

---

## 13. Common problems and fixes

| Problem | Fix |
| --- | --- |
| `pnpm: command not found` | Run `corepack enable`, then `corepack prepare pnpm@12.6.0 --activate`. Or run `npm install -g pnpm`. |
| `Node.js version is too old` | Install Node.js 22 or newer from <https://nodejs.org>. Check with `node -v`. |
| `EADDRINUSE` / port 8787 is in use | Another copy is already running. Stop it, or set another `PORT` in `.env`, for example `PORT=8788`. |
| Page is blank or shows "404" after `pnpm start` | Run `pnpm build` first. The server needs `apps/web/dist`. |
| API starts but there is no demo data | The database was not empty. Delete `apps/api/var` and start again. |
| Changes in the website do not show | Run `pnpm --filter @lantern/web build`, then reload the page with `Ctrl + F5`. |
| Changes in the engine do not show | Run `pnpm --filter @lantern/engine build`, then restart the API. |
| Upload says "no text could be extracted" | Scanned PDFs contain pictures, not text. Lantern has no OCR. Use a PDF with selectable text or a DOCX file. |
| PDF export opens as text in a script | Use the download button in the app. It sets the right file name and type. |
| Login button does nothing | Check that the API is running on port 8787. In dev mode, open <http://127.0.0.1:5173>, not 8787. |
| Windows PowerShell blocks `pnpm` | Use Git Bash or Command Prompt instead, or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`. |
| Docker build fails | Make sure Docker Desktop is running. Copy the full error into a new issue. |
| Forgot the admin password | No password reset exists yet. Reset the data (`apps/api/var`) or create an admin through the seed. |

---

## 14. How the API is built (for developers)

The API is a Fastify 5 server in `apps/api`, written in TypeScript.

### Add a new endpoint

1. Open the route file in `apps/api/src/routes/`, or make a new file, for example
   `apps/api/src/routes/widgets.ts`:

   ```ts
   import type { FastifyInstance } from "fastify";
   import { requireAuth } from "../http.ts";

   export async function widgetRoutes(app: FastifyInstance): Promise<void> {
     app.get("/widgets", async (req, reply) => {
       const user = requireAuth(req, reply, ["admin", "instructor"]);
       if (!user) return; // requireAuth already sent 401 or 403
       return { widgets: [] };
     });
   }
   ```

2. Register the new file in `apps/api/src/app.ts`, inside the block with the other
   route files:

   ```ts
   await app.register(
     async (api) => {
       await authRoutes(api);
       await courseRoutes(api);
       await submissionRoutes(api);
       await corpusRoutes(api);
       await adminRoutes(api);
       await widgetRoutes(api); // ← add here
     },
     { prefix: "/api/v1" },
   );
   ```

   Every route under this block starts with `/api/v1`.

3. Add the endpoint to the OpenAPI list in `apps/api/src/routes/admin.ts`
   (`openApiDocument`) if other people should see it.

4. Add a test in `apps/api/test/` and run `pnpm --filter @lantern/api test`.

### Where to put new code

| You want to add... | Put the file in... |
| --- | --- |
| A new API URL | `apps/api/src/routes/` and register it in `src/app.ts` |
| Database logic or business rules | `apps/api/src/services/` |
| A new database table or column | A new SQL file in `apps/api/src/migrations/`, e.g. `0002_widgets.sql` |
| A new text file reader | `apps/api/src/extract/` |
| A new external corpus source | `apps/api/src/corpus/connectors.ts`, then add it to the `CONNECTORS` list |
| A new website page | `apps/web/src/pages/` and add the route in `apps/web/src/App.tsx` |
| Matching logic | `packages/engine/src/` (then run the engine build) |

### Rules the API follows

- Every URL starts with `/api/v1`, except `/api/health`.
- Errors look like `{"error": "code", "message": "Human readable text."}`.
- Input is checked with Zod. Bad input returns `400` with details.
- Login uses an httpOnly cookie named `lantern_session`. Scripts can use
  `X-API-Key` instead.
- Roles are `admin`, `instructor` and `student`. Check them with
  `requireAuth(req, reply, ["admin"])`.
- Every important action writes a row to the audit log.
- Long tasks go to the `jobs` table and are handled by the worker (`src/worker.ts`).

---

## 15. More documentation

| File | Contents |
| --- | --- |
| [`docs/phase-2/PROGRESS.md`](docs/phase-2/PROGRESS.md) | Milestone status M0–M9, test results, browser checks, known issues |
| [`docs/phase-2/ARCHITECTURE.md`](docs/phase-2/ARCHITECTURE.md) | How the parts fit together, data flow, security, scaling |
| [`docs/phase-2/TECH_STACK.md`](docs/phase-2/TECH_STACK.md) | Every library and why it is used |
| [`docs/phase-2/CORPUS_STRATEGY.md`](docs/phase-2/CORPUS_STRATEGY.md) | Which sources are used, licences, how syncing works |
| [`docs/phase-2/IMPLEMENTATION_PLAN.md`](docs/phase-2/IMPLEMENTATION_PLAN.md) | The build plan and milestones |
| [`docs/phase-2/DECISIONS.md`](docs/phase-2/DECISIONS.md) | Why each design choice was made |
| [`docs/phase-1-reverse-engineering/`](docs/phase-1-reverse-engineering/) | Research on how existing products work |

---

## Limitations

Lantern is an honest, open project. Know what it does and does not do.

- **No paraphrase detection.** Matching finds the same or almost the same words.
  Rewritten text and translations are not matched.
- **Small corpus by default.** Reports only compare with what is in your corpus.
  Add institutional sources and sync external connectors to get useful coverage.
- **Experimental AI signal.** It is a simple writing-style check, not a trained AI
  detector. It can miss AI text and can flag normal human writing. It makes no
  accuracy claim.
- **No OCR.** Scanned PDFs give no text.
- **No LMS connection (LTI), no password reset emails, no CSV import yet.**
- **Docker and PostgreSQL paths are untested** by the authors so far. The default
  local setup (PGlite + local files) is the one that was tested end to end.

---

## License

Apache-2.0. See the `license` field in `package.json`.
