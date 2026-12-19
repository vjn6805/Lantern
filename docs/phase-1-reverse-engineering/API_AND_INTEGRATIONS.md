# API & Integrations Research

> Phase 1 · Evidence tags: **VERIFIED / INFERRED / UNKNOWN** · Sources by ID in [SOURCE_REFERENCES.md](SOURCE_REFERENCES.md).
> Diagram: `diagrams/07-api-integration-architecture.mmd`.

## 1. Turnitin Core API (TCA) — VERIFIED contract summary

### 1.1 Basics
| Property | Value | Source |
|----------|-------|--------|
| Style | REST, JSON | D01, D09 |
| Base URL | `https://{tenantName}.turnitin.com/api/v1` (default `app-us`) | D12 |
| Auth | API key header (integration scope created in Admin Console → Integrations) | D01, D12, D14 |
| Integration headers | `X-Turnitin-Integration-Name`, `X-Turnitin-Integration-Version` | D12, D14 |
| Version | OpenAPI `1.0.258` at time of research | D12 |
| Rate limiting | HTTP 429 `RateLimitError` responses present on endpoints; numeric limits not retrieved | D12 |
| Products | Similarity (with/without Originality) and iThenticate 2.0; Crossref Similarity Check | D01 |
| Certification | Integrations undergo a partner certification review | D08 |

### 1.2 Endpoint groups (from OpenAPI tags and client docs)
| Tag | Representative endpoints | Purpose |
|-----|--------------------------|---------|
| Features | `GET /features-enabled` | License/feature flags: `product_name`, `access_options` (NATIVE, CORE_API, DRAFT_COACH), viewer modes, generation/view settings, `tenant.require_eula` |
| EULA | `GET /eula/{version_id}`, `GET /eula/{version_id}/view`, `POST /eula/{version_id}/accept`, `GET /eula/{version_id}/accept/{user_id}` | Fetch latest version (`latest`), show text, accept on behalf of `user_id`, query acceptance |
| Submission | `POST /submissions`, upload file to submission, `GET /submissions/{id}`, delete (`?hard=true|false`), recover | Create submission with metadata, upload, retrieve, delete |
| Index | `GET /submissions/{id}/index` | `is_indexed` state |
| Similarity | `PUT /submissions/{id}/similarity`, `GET /submissions/{id}/similarity`, `POST /submissions/{id}/viewer-url`, `POST /submissions/{id}/similarity/pdf`, `GET /submissions/{id}/similarity/pdf/{pdf_id}` | Generate report, fetch report info, open Cloud Viewer, generate/download PDF |
| Webhook | `GET/POST /webhooks`, `GET/PATCH/DELETE /webhooks/{id}` | Register and manage callbacks; creation returns `signing_secret` |
| Groups | `GET/PUT /groups/{group_id}`, group attachments | Groups/group contexts for template exclusion and ownership |

### 1.3 Request payloads (VERIFIED field names from contract excerpts)
**Submission creation** (`POST /submissions`):
- submission `owner`, `title`, `submitter`, `owners`
- `metadata`: `submitter` (user), `owners[]`, `group`, `group_context`, `original_submitted_time`, `custom` (string JSON)
- `eula`: `accepted_timestamp`, `language`, `version`
- `extract_text_only` (boolean) — text-only submission can be indexed but not viewed/reported
- `indexing_settings.add_to_index` (boolean)

**Similarity generation** (`PUT /submissions/{id}/similarity`):
- `search_repositories`: `INTERNET | PUBLICATION | SUBMITTED_WORK | PRIVATE | CROSSREF | CROSSREF_POSTED_CONTENT` (required)
- `submission_auto_excludes`: UUID list
- `auto_exclude_self_matching_scope`: `ALL | GROUP | GROUP_CONTEXT | NONE`
- `priority`: boolean
- view settings: `exclude_quotes`, `exclude_bibliography`, `exclude_small_matches`, repository toggles (license-dependent; default small-match threshold 8 words)

**Viewer URL** (`POST /submissions/{id}/viewer-url`):
- `viewer_default_permission_set` (required) — predefined roles with permissions
- `viewer_permissions` (optional overrides), e.g. `may_view_submission_full_source`, `may_view_document_details_panel`
- URL valid **60 seconds**, viewer session timeout **one hour** (D09)

**Webhooks**:
- `event_types`: `SUBMISSION_COMPLETE`, `SIMILARITY_COMPLETE`, `SIMILARITY_UPDATED`
- `WebhookWithSecret.signing_secret` returned on creation
- Delivery retried up to **24 hours**; no replay after that; poll equivalent endpoints every 30 minutes if callback missing (D06)

**Submission status values**: `COMPLETE`, `DELETED`, etc.; PDF status `SUCCESS | PENDING | FAILED`; report status `COMPLETE` (D12)

### 1.4 Integration workflow (VERIFIED)
```
0. GET /features-enabled                 (license discovery, require_eula)
1. EULA (if required): GET latest → show → POST accept {user_id}
2. POST /submissions {title, owner, metadata, eula}  → submission id
3. Upload file to submission             → processing starts
4. Wait: webhook SUBMISSION_COMPLETE  or  poll GET /submissions/{id}
5. PUT /submissions/{id}/similarity {search_repositories,...}
6. Wait: webhook SIMILARITY_COMPLETE  or poll
7. POST /submissions/{id}/viewer-url     → open Cloud Viewer (URL valid 60s)
   and/or POST /submissions/{id}/similarity/pdf → poll → download PDF
```
(D01, D06, D09, D12)

### 1.5 Best practices published by Turnitin (VERIFIED, D05–D08)
- Store the EULA HTML on your servers; poll `latest` every 24 h.
- Expose integration settings for repositories, indexing (`add_to_index`), visibility and exclusions.
- Implement retry/backoff and polling fallback for webhooks.
- Handle all repositories unless justified; document `submission_auto_excludes` and self-match scope.
- Use priority only when the workflow requires it.
- Certification review checks: EULA flow, polling, repositories, excludes, priority, view settings, error handling, retry process.

## 2. LTI 1.3 / LMS integrations — VERIFIED

| Item | Detail | Source |
|------|--------|--------|
| Certification | Feedback Studio is 1EdTech certified **LTI Advantage Complete** (LTI 1.3) | D02 |
| Live platforms | Canvas, Moodle, Blackboard, D2L (Brightspace) | D04 |
| Required workflows | Deep Linking (assignment creation inside LMS iframe or new window), instructor, student, grading (AGS), registration/deployment, roster (NRPS) | D03 |
| Grade passback | Grade sync to LMS gradebook; "Resync grades" from assignment inbox | G58, D03 |
| Email updates | LTI 1.3 does not update user emails after rostering | D04 |
| Field split | Canvas: Title/Start/Due owned by Canvas; Instructions/Max Grade/Feedback Release by Turnitin (per quickstart table) | G82 |
| Moodle plugins | Direct V2 (`mod_turnitintooltwo`) and plagiarism plugin (`plagiarism_turnitin`); supported Moodle 4.5–5.3 at time of research | G84 |
| Legacy | LTI 1.1 still referenced for upgrades; integration release notes exist | G80 |

### Deep Linking instructor flow (VERIFIED, D03)
1. Instructor chooses "Turnitin" in the LMS course content.
2. LMS sends LTI Deep Linking launch to Turnitin.
3. Turnitin assignment creation UI appears in iframe; instructor selects assignment type, sets title, instructions, dates, points, settings.
4. Turnitin returns a Deep Linking response with content item(s); LMS creates the assignment link.
5. Student launch opens the Turnitin assignment (submission UI) in the LMS; after submission, reports open in Feedback Studio within the LMS context.

### Architecture for our LTI tool (INFERRED)
- Use a certified LTI 1.3 library (e.g., `ltijs` for Node, `ims-lti`/`pylti1p3` for Python) implementing OIDC launch, Deep Linking 2.0, AGS (Assignment & Grade Services), NRPS (Names & Role Provisioning).
- Maintain registrations per LMS platform (`iss`, `client_id`, `deployment_id`, public keys/JWKS).
- Map LMS `context_id` → course, `resource_link_id` → assignment, `user_id`/`sub` → user.
- Support multiple assignments per course; validate `lineitem` for grade passback.
- Moodle plugin/plagiarism plugin optional later (PHP).

## 3. Other integration mechanisms (VERIFIED/INFERRED)

| Mechanism | Evidence | Tag |
|-----------|----------|-----|
| Google Drive / Google Docs submission | "Google Docs via Google Drive" listed as supported | VERIFIED (G20) |
| Draft Coach add-ins | Google Workspace add-on and Microsoft Word add-in (Office Add-in) | VERIFIED (G70–G72) |
| Brightcove video / marketing integrations | Public site only (REA E01) | VERIFIED observation (not product) |
| Single sign-on (SAML/SSO) | Not covered in public TCA docs retrieved; institution accounts use unique tenant URL and email activation | UNKNOWN (SSO details) |
| LTI 1.1 | Supported historically; upgrades guidance exists | VERIFIED (G80) |
| Partner directory / integration programme | turnitin.com/partners/partners-directory | VERIFIED link (D01 banner) |

## 4. Proposed open-source API design (INFERRED — for Phase 2)

### 4.1 REST endpoints (v1)
```
POST   /api/v1/submissions                    create submission (multipart or JSON + upload URL)
GET    /api/v1/submissions/{id}
POST   /api/v1/submissions/{id}/file          upload file
POST   /api/v1/submissions/{id}/similarity    request report {repositories, exclusions, priority}
GET    /api/v1/submissions/{id}/similarity    status/payload (matches, scores, sources)
GET    /api/v1/submissions/{id}/viewer-url    short-lived signed viewer URL
POST   /api/v1/submissions/{id}/similarity/pdf request PDF → pdf_id
GET    /api/v1/reports/{id}/pdf/{pdf_id}      download PDF
GET    /api/v1/submissions/{id}/ai            AI report status/payload (if enabled)
DELETE /api/v1/submissions/{id}?hard=false    soft/hard delete
GET    /api/v1/features                       license/feature discovery + EULA requirement
GET    /api/v1/eula/latest                    EULA version + HTML
POST   /api/v1/eula/{version}/accept          record acceptance {user_id, language}
CRUD   /api/v1/webhooks                       register callbacks (returns signing secret)
```
Design rules:
- OpenAPI 3.1 spec as source of truth; generate clients.
- Idempotency keys on POST; ETags on GET.
- Signed viewer URLs (JWT, single-use, short TTL); viewer sessions via httpOnly cookies.
- Webhooks: HMAC-SHA256 signature `t=timestamp,v1=hex`, replay window, exponential retry up to 24 h, event log for replay.
- Status enums mirror documented ones: `PENDING | COMPLETE | FAILED | DELETED`.
- Rate limit headers; per-tenant quotas.

### 4.2 Events
`submission.complete`, `similarity.complete`, `similarity.updated`, `ai.complete`, `export.ready` — payload versioned (`schema_version`).

## 5. UNKNOWN items
- Exact TCA endpoint paths for upload/PDF download beyond those cited; exact rate-limit numbers.
- Turnitin SSO details and admin console APIs (not public in retrieved docs).
- Whether TCA exposes an AI-report endpoint (not present in retrieved excerpts; AI report appears within viewer/UI; treat as UNKNOWN).
- Webhook payload schemas beyond "same payload as Get Submission Info / Get Similarity Report Info" (D06).
